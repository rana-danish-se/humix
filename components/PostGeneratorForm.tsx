"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale, PipelineMode, PipelineResult, PlatformType } from "@/lib/llm/types";
import { EVAL_TEST_CASES } from "@/lib/eval/testCases";
import ReplyForm, { type ReplyThread } from "./ReplyForm";

const MODELS: Record<Exclude<PipelineMode, "auto" | "collaborative">, string[]> = {
  gemini: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
  openrouter: ["nvidia/nemotron-3-ultra-550b-a55b:free", "nvidia/nemotron-3-super-120b-a12b:free"],
};
const ANGLES = { question: "A question", insight: "Adds a thought", practical: "Practical", challenge: "Fair challenge", humor: "Plays along", support: "Warm" };
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60";
const storageKey = "humix-writing-v1";
const PICKS_SENT_AS_VOICE = 8;
const PICKS_KEPT = 12;
const emptyThread: ReplyThread = { post: "", myComment: "", theirReply: "", earlier: "", context: "" };
const TABS = { generate: "New comment", reply: "Reply to a reply", checks: "Quality checks" } as const;
const splitSamples = (text: string) => text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);

export default function PostGeneratorForm() {
  const [post, setPost] = useState("");
  const [context, setContext] = useState("");
  const [authorContext, setAuthorContext] = useState("");
  const [samples, setSamples] = useState("");
  const [facts, setFacts] = useState("");
  const [thread, setThread] = useState<ReplyThread>(emptyThread);
  const [recent, setRecent] = useState<string[]>([]);
  const [platform, setPlatform] = useState<PlatformType>("LinkedIn");
  const [locale, setLocale] = useState<Locale>("auto");
  const [provider, setProvider] = useState<PipelineMode>("auto");
  const [model, setModel] = useState(MODELS.gemini[0]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const [tab, setTab] = useState<keyof typeof TABS>("generate");
  const [running, setRunning] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, { passed?: boolean; failureReasons?: string[]; error?: string }>>({});
  const requestRef = useRef<AbortController | null>(null);
  const incomingRef = useRef("");
  const [incomingRun, setIncomingRun] = useState(0);

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (value && typeof value.samples === "string" && Array.isArray(value.recent)) {
        // Restore browser-only preferences after hydration.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSamples(value.samples.slice(0, 3500));
        setRecent(value.recent.filter((s: unknown) => typeof s === "string" && s.length <= 700).slice(0, 12));
        if (typeof value.facts === "string") setFacts(value.facts.slice(0, 1500));
        if (value.locale === "UK" || value.locale === "US") setLocale(value.locale);
      }
    } catch { /* Storage may be disabled; generation still works. */ }
    // A post sent by the browser extension arrives as #post=...
    const readHash = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const incoming = hash.get("post");
      if (!incoming) return;
      const p = hash.get("platform");
      if (p === "Reddit" || p === "Facebook" || p === "LinkedIn") setPlatform(p);
      // Keep the post out of the address bar and browser history.
      history.replaceState(null, "", window.location.pathname);
      incomingRef.current = incoming.slice(0, 16000);
      setTab("generate");
      setPost(incomingRef.current);
      setIncomingRun(n => n + 1);
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => { window.removeEventListener("hashchange", readHash); requestRef.current?.abort(); };
  }, []);

  function savePreferences(nextSamples: string, nextRecent: string[], nextFacts = facts, nextLocale = locale) {
    try { localStorage.setItem(storageKey, JSON.stringify({ samples: nextSamples, recent: nextRecent, facts: nextFacts, locale: nextLocale })); }
    catch { setNotice("Browser storage is unavailable. Your preferences work for this session."); }
  }
  function remember(text: string) {
    const next = [text, ...recent.filter(c => c !== text)].slice(0, PICKS_KEPT);
    setRecent(next);
    savePreferences(samples, next);
  }
  async function copy(id: number, original: string) {
    const text = (edits[id] ?? original).trim();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      // Copied and edited comments are how Humix learns the user's voice. No warm-up needed.
      remember(text);
      // Ready for the follow-up: if they answer, the reply tab already has the post and this comment.
      setThread({ ...emptyThread, post, myComment: text });
      setNotice(text !== original.trim() ? "Copied your edited version. Humix learns from the edit. Paste it yourself." : "Copied. Paste it on the post yourself.");
    } catch { setNotice("Clipboard access failed. Select the comment text and copy it manually."); }
  }

  const generate = useCallback(async (postText: string) => {
    if (!postText.trim()) return;
    const manual = splitSamples(samples).filter(s => s.length <= 700).slice(0, 4);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true); setError(""); setNotice(""); setCopied(null); setResult(null); setEdits({});
    try {
      const response = await fetch("/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ post: postText, context, authorContext, profileFacts: facts, locale, platform,
          voiceSamples: [...manual, ...recent].slice(0, PICKS_SENT_AS_VOICE), recentComments: recent.slice(0, PICKS_KEPT),
          provider, model: provider === "auto" ? undefined : model }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not generate comments.");
      setResult(data);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Connection failed. Try again.");
    } finally {
      if (requestRef.current === controller) setLoading(false);
    }
  }, [samples, recent, context, authorContext, facts, locale, platform, provider, model]);

  // A post sent from the extension generates straight away, once per send.
  const lastRun = useRef(0);
  useEffect(() => {
    if (incomingRun > lastRun.current && incomingRef.current) {
      lastRun.current = incomingRun;
      void generate(incomingRef.current);
    }
  }, [incomingRun, generate]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void generate(post);
  }

  async function runCheck(id: string) {
    setRunning(id);
    try {
      const response = await fetch("/api/eval", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testCaseId: id, provider, model: provider === "auto" ? undefined : model }) });
      const data = await response.json();
      setChecks(previous => ({ ...previous, [id]: response.ok ? data : { error: data.error || "Check failed" } }));
    } catch { setChecks(previous => ({ ...previous, [id]: { error: "Could not reach the server." } })); }
    finally { setRunning(null); }
  }

  return <div className="space-y-6">
    <div className="flex gap-2" aria-label="Workspace">
      {(Object.keys(TABS) as Array<keyof typeof TABS>).map(item => <button key={item} type="button" onClick={() => setTab(item)}
        aria-pressed={tab === item} className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer ${tab === item ? "bg-indigo-600 text-white" : "bg-white text-slate-600 border border-slate-200"}`}>
        {TABS[item]}
      </button>)}
    </div>

    {tab === "generate" ? <>
      <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm space-y-5">
        <fieldset disabled={loading} className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="post" className="font-semibold text-slate-900">The post you want to reply to</label>
            <div className="flex gap-2">
              <select aria-label="Author's English" value={locale} onChange={e => { const v = e.target.value as Locale; setLocale(v); savePreferences(samples, recent, facts, v); }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="auto">English: auto</option><option value="UK">UK English</option><option value="US">US English</option>
              </select>
              <select aria-label="Platform" value={platform} onChange={e => setPlatform(e.target.value as PlatformType)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option>LinkedIn</option><option>Reddit</option><option>Facebook</option>
              </select>
            </div>
          </div>
          <textarea id="post" required maxLength={16000} rows={7} value={post} onChange={e => setPost(e.target.value)} className={inputClass}
            onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void generate(post); } }}
            placeholder="Paste the post, or select it on LinkedIn and press Alt+Shift+H with the Humix extension. If an image matters, describe it." />
          <div>
            <label htmlFor="context" className="block text-sm font-semibold mb-2">Your take or relevant experience <span className="font-normal text-slate-400">· optional</span></label>
            <textarea id="context" rows={2} maxLength={3000} value={context} onChange={e => setContext(e.target.value)} className={inputClass}
              placeholder="Have a view already? Add it here. Otherwise, just the post is enough." />
          </div>
          <details className="rounded-xl border border-slate-200 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Make it sound more like you{facts.trim() ? "" : " · add your facts once"}</summary>
            <div className="space-y-4 mt-4">
              <div><label htmlFor="facts" className="block text-sm font-medium mb-2">True facts about you <span className="font-normal text-slate-400">· saved, used only when they fit</span></label>
                <textarea id="facts" value={facts} maxLength={1500} rows={4} onChange={e => setFacts(e.target.value)} onBlur={() => savePreferences(samples, recent)} className={inputClass}
                  placeholder={"One real fact per line, in your own words. For example:\nI'm a software engineering student.\nI started a small web studio this year.\nI built websites for a friend's marketing agency."} />
                <p className="text-xs text-slate-500 mt-2">A comment can only mention your experience if it is written here or in “Your take”. Nothing else about you is ever made up.</p>
              </div>
              <div><label htmlFor="samples" className="block text-sm font-medium mb-2">Extra writing samples <span className="font-normal text-slate-400">· optional</span></label>
                <textarea id="samples" value={samples} maxLength={3500} rows={4} onChange={e => setSamples(e.target.value)} className={inputClass} placeholder="Not needed. Humix learns from the comments you copy and edit. Separate samples with a blank line." />
              </div>
              <div><label htmlFor="author" className="block text-sm font-medium mb-2">Who are you replying to?</label>
                <input id="author" value={authorContext} maxLength={1000} onChange={e => setAuthorContext(e.target.value)} className={inputClass} placeholder="e.g. A founder I haven't spoken with yet; keep it friendly and direct." />
              </div>
              <p className="text-xs text-slate-500">Writing samples and your last 12 copied comments are saved in this browser, along with your facts, and sent with requests to match your voice and avoid repetition.</p>
              <button type="button" onClick={() => { setSamples(""); setRecent([]); savePreferences("", []); setNotice("Saved writing samples and comment history cleared. Your facts were kept."); }} className="text-xs text-indigo-700 underline cursor-pointer">Clear saved samples and history ({recent.length} comments)</button>
            </div>
          </details>
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-500">Model settings</summary>
            <div className="flex flex-wrap gap-3 mt-3">
              <select aria-label="AI provider" className="rounded-lg border border-slate-300 p-2" value={provider} onChange={e => {
                const value = e.target.value as PipelineMode; setProvider(value); if (value !== "auto" && value !== "collaborative") setModel(MODELS[value][0]);
              }}><option value="auto">Automatic (free: Gemini, then Groq)</option><option value="gemini">Gemini only</option><option value="groq">Groq only</option><option value="openrouter">OpenRouter only</option></select>
              {provider !== "auto" && provider !== "collaborative" && <select aria-label="AI model" className="max-w-full rounded-lg border border-slate-300 p-2" value={model} onChange={e => setModel(e.target.value)}>
                {MODELS[provider].map(item => <option key={item}>{item}</option>)}
              </select>}
            </div>
          </details>
        </fieldset>
        <button type="submit" disabled={loading || !post.trim()} className="w-full rounded-xl bg-indigo-600 px-5 py-3.5 text-white font-semibold hover:bg-indigo-700 disabled:bg-slate-300 cursor-pointer disabled:cursor-wait">
          {loading ? "Reading the post and drafting…" : "Get 3 comments"}
        </button>
      </form>
      {error && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="text-sm text-indigo-700">{notice}</p>}
      {result && <section aria-label="Generated comments" className="space-y-4">
        {result.analysis && <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 mb-2">The post at a glance</p>
          <p className="text-sm leading-relaxed text-slate-800">{result.analysis.coreIdea}</p>
          <p className="text-xs text-slate-500 mt-2">{result.analysis.tone} · {result.metadata.locale === "UK" || result.metadata.locale === "US" ? `${result.metadata.locale} English` : "plain English"}</p>
        </div>}
        {result.analysis?.caution && <p role="note" className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900"><span className="font-semibold">Careful with this one: </span>{result.analysis.caution} Skipping, or just reacting, is a fine choice.</p>}
        <div><h2 className="text-xl font-bold">{result.status === "PASS" ? `Your top ${result.comments.length} comment${result.comments.length === 1 ? "" : "s"}` : "This set needs more context or another try"}</h2>
          <p className="text-sm text-slate-500 mt-1">{result.message}</p></div>
        {result.comments.map((comment, index) => <article key={comment.id} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">{index + 1}</span>
              <h3 className="font-semibold text-sm">{ANGLES[comment.angle]}</h3></div>
            {index === 0 && <span className="text-xs text-indigo-600">Top pick</span>}
          </div>
          <textarea aria-label={`Comment ${index + 1}`} value={edits[comment.id] ?? comment.text} rows={Math.max(2, Math.ceil((edits[comment.id] ?? comment.text).length / 70))}
            onChange={e => setEdits(previous => ({ ...previous, [comment.id]: e.target.value }))}
            className="w-full resize-y rounded-lg border border-transparent bg-slate-50 p-3 text-base leading-relaxed focus:border-indigo-300 focus:outline-none" />
          <div className="mt-3 flex justify-between gap-4 items-end"><p className="text-xs text-slate-500 leading-relaxed">{comment.contribution}</p>
            <button type="button" onClick={() => copy(comment.id, comment.text)} className="shrink-0 rounded-lg bg-indigo-50 text-indigo-700 px-4 py-2 text-sm font-semibold hover:bg-indigo-100 cursor-pointer">{copied === comment.id ? "Copied ✓" : "Copy"}</button>
          </div>
        </article>)}
        <details className="text-xs text-slate-500"><summary className="cursor-pointer">Details · {(result.metadata.executionTimeMs / 1000).toFixed(1)}s</summary>
          <p className="my-3">Model: {result.metadata.modelUsed || "Not run"} · Calls: {result.metadata.attempts}. Input check: {result.promptGuard?.status || "Not run"}. You always post it yourself.</p>
          {result.rejected?.length > 0 && <div className="space-y-2"><p className="font-semibold">Drafts the checks threw out</p>
            {result.rejected.map((r, i) => <p key={i}><span className="text-slate-700">{r.text}</span> <span className="text-rose-600">({r.issues.join(", ")})</span></p>)}</div>}
          {result.stepDebugLogs.map(step => <details key={step.stepIndex} className="mt-3"><summary className="cursor-pointer">{step.stepName}</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-100 p-3">{JSON.stringify(step.parsedOutput, null, 2)}</pre></details>)}
        </details>
      </section>}
    </> : tab === "reply" ? <ReplyForm thread={thread} onThreadChange={setThread} platform={platform} provider={provider} model={model}
        voiceSamples={splitSamples(samples).slice(0, 5)} recentComments={recent} profileFacts={facts} authorContext={authorContext} onCopied={remember} />
    : <section className="space-y-4">
      <h2 className="text-xl font-bold">Quality checks</h2>
      <p className="text-sm text-slate-500">Live checks use your configured model providers. Each check uses your free quota. They check the rules, not whether a comment is good.</p>
      {EVAL_TEST_CASES.map(tc => <article key={tc.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="font-semibold text-sm">{tc.name}</h3><p className="text-xs text-slate-500">{tc.notes}</p>
        <div className="flex gap-3"><button type="button" disabled={running !== null} onClick={() => runCheck(tc.id)} className="text-sm text-indigo-700 cursor-pointer disabled:text-slate-400">{running === tc.id ? "Checking…" : "Run check"}</button>
          <button type="button" onClick={() => { setPost(tc.postText); setContext(tc.userReaction || ""); setAuthorContext(""); setPlatform(tc.platform); setResult(null); setError(""); setTab("generate"); }} className="text-sm text-slate-600 cursor-pointer">Try this post</button></div>
        {checks[tc.id] && <p role="status" className={`text-xs ${checks[tc.id].passed ? "text-emerald-700" : "text-rose-700"}`}>{checks[tc.id].error || (checks[tc.id].passed ? "Contract checks passed" : checks[tc.id].failureReasons?.join("; "))}</p>}
      </article>)}
    </section>}
  </div>;
}
