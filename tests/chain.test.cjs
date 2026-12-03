const assert = require("node:assert/strict");
const { harness } = require("./harness.cjs");

const HOSTS = { "api.groq.com": "groq", "generativelanguage.googleapis.com": "gemini" };
const fail = status => ({ ok: false, status, headers: new Headers(), text: async () => "error", clone() { return this; } });
const gemini = text => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
const chat = content => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
function setup(env, handler) {
  const hits = [];
  const fetch = async (url, options) => {
    const provider = HOSTS[new URL(url).host];
    const model = provider === "gemini" ? decodeURIComponent(new URL(url).pathname.split("/models/")[1].split(":")[0]) : JSON.parse(options.body).model;
    hits.push(model); return handler(provider, model, options);
  };
  const llm = harness([], { realLLM: true, globals: { fetch, AbortSignal, Headers, URL, setTimeout, process: { env } } }).load("lib/llm/index.ts");
  return { hits, llm, call: () => llm.callChain(llm.freeProviderChain(), { systemPrompt: "s", userPrompt: "u", responseFormat: "json" }) };
}
const keys = { GEMINI_API_KEY: "m", GROQ_API_KEY: "g" };

(async () => {
  { // Default order: Gemini Flash, then Flash-Lite, then Groq. Quota-hit models are skipped next time.
    const t = setup(keys, (p, model) => model === "gemini-3.8-flash" ? fail(429) : p === "gemini" ? gemini('{"ok":1}') : chat('{"ok":1}'));
    assert.equal((await t.call()).modelUsed, "gemini-3.5-flash-lite");
    assert.deepEqual(t.hits, ["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
    await t.call(); assert.deepEqual(t.hits.slice(2), ["gemini-3.5-flash-lite"]);
  }
  { // Both Gemini models down: Groq answers.
    const t = setup(keys, p => p === "gemini" ? fail(429) : chat('{"ok":1}'));
    assert.equal((await t.call()).providerUsed, "groq");
  }
  { // Env overrides model names; a renamed model (404) falls through.
    const t = setup({ ...keys, GEMINI_MODEL: "gemini-x" }, (p, model) => model === "gemini-x" ? fail(404) : gemini('{"ok":1}'));
    assert.equal((await t.call()).modelUsed, "gemini-3.5-flash-lite"); assert.equal(t.hits[0], "gemini-x");
  }
  { // Auto and the old "collaborative" both use the chain; a named provider is used alone.
    const { llm } = setup(keys, () => chat("{}"));
    assert.equal(llm.targetsFor("auto").length, 3); assert.equal(llm.targetsFor("collaborative").length, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(llm.targetsFor("groq", "m"))), [{ provider: "groq", model: "m" }]);
    assert.equal(llm.parseMode("collaborative"), "auto");
  }
  { // Only Groq configured: Gemini is never called.
    const t = setup({ GROQ_API_KEY: "g" }, () => chat('{"ok":1}'));
    assert.equal((await t.call()).providerUsed, "groq"); assert.equal(t.hits.length, 1);
  }
  await assert.rejects(setup({}, () => chat("{}")).call(), /API_KEY environment variable is not set/);
  console.log("Free model chain, per-model cooldown and overrides passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
