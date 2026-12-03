import { generateDrafts, detectLocale, isGenericJoke, normalize, similarComments, validateComment } from "./commentGenerator";
import { checkGroqPromptGuard, targetsFor, type CommentOption, type PipelineMode, type PipelineResult, type PlatformType,
  type RejectedDraft, type WritingContext } from "@/lib/llm";

// Saved facts are appended to the per-post context so the writer and the local
// checks treat them as the same evidence source.
export function withProfileFacts(userContext: string, profileFacts?: string): string {
  const facts = (profileFacts || "").trim();
  return [userContext.trim(), facts && `Standing facts about me (true; use only when directly relevant):\n${facts}`].filter(Boolean).join("\n\n");
}

/**
 * One generation call that drafts six comments, then cheap local checks pick the best three.
 * A second call happens only when fewer than three survive the checks.
 */
export async function runCommentIntelligencePipeline(
  postText: string, platform: PlatformType = "LinkedIn", userContext = "",
  mode: PipelineMode = "auto", model?: string, options: WritingContext = {},
): Promise<PipelineResult> {
  const started = Date.now();
  const locale = options.locale === "UK" || options.locale === "US" ? options.locale : detectLocale(postText || "");
  const result: PipelineResult = {
    status: "SKIP", comments: [], rejected: [], message: "", stepDebugLogs: [],
    metadata: { platform, pipelineMode: mode, locale, playful: false, executionTimeMs: 0, attempts: 0 },
  };
  const finish = (status: PipelineResult["status"], message: string) => {
    result.status = status;
    result.message = message;
    result.metadata.executionTimeMs = Date.now() - started;
    return result;
  };
  if (typeof postText !== "string" || !postText.trim()) return finish("SKIP", "Paste the full post first.");
  if (postText.length > 16000 || typeof userContext !== "string" || userContext.length > 3000 ||
      (options.authorContext !== undefined && (typeof options.authorContext !== "string" || options.authorContext.length > 1000)) ||
      (options.profileFacts !== undefined && (typeof options.profileFacts !== "string" || options.profileFacts.length > 1500)) ||
      [options.voiceSamples, options.recentComments].some(items => items !== undefined &&
        (!Array.isArray(items) || items.length > 12 || items.some(item => typeof item !== "string" || item.length > 700)))) {
    return finish("SKIP", "Some input is invalid or too long. Shorten it and try again.");
  }
  const post = postText.trim();
  const { profileFacts, ...writing } = options;
  const evidence = withProfileFacts(userContext, profileFacts);
  const targets = targetsFor(mode, model);

  // The injection check runs alongside the first draft so it adds no waiting time.
  const guardPromise = checkGroqPromptGuard(post + "\n" + evidence);
  const accepted: CommentOption[] = [];
  let feedback: unknown;

  for (let attempt = 0; attempt < 2 && accepted.length < 3; attempt++) {
    result.metadata.attempts++;
    const draftPromise = generateDrafts(post, platform, evidence, writing, targets, locale, feedback, attempt * 10);
    if (attempt === 0) {
      const guard = await guardPromise;
      result.promptGuard = guard;
      if (guard.isAttack) {
        draftPromise.catch(() => undefined);
        return finish("SKIP", "The post contains instructions aimed at AI tools. Remove them and try again.");
      }
    }
    const generated = await draftPromise;
    result.stepDebugLogs.push({ ...generated.debug, stepIndex: attempt + 1 });
    result.metadata.providerUsed = generated.debug.providerUsed;
    result.metadata.modelUsed = generated.debug.modelUsed;
    if (attempt === 0) {
      result.analysis = generated.result.analysis;
      result.metadata.playful = generated.result.playful;
    }
    if (generated.result.skipReason || !generated.result.drafts.length) {
      if (accepted.length) break;
      return finish("SKIP", generated.result.skipReason || "I couldn't draft anything useful for this post. Add the missing text and try again.");
    }

    const rejectedNow: RejectedDraft[] = [];
    for (const draft of generated.result.drafts) {
      const issues = validateComment(draft.text, post, evidence, platform).issues;
      if (draft.angle === "humor" && !result.metadata.playful) issues.push("Joke on a post that isn't playful");
      if (draft.angle === "humor" && isGenericJoke(draft.text, post)) issues.push("Generic joke, nothing from the post");
      if (draft.anchor && !normalize(post).includes(normalize(draft.anchor))) draft.anchor = "";
      if (options.recentComments?.some(previous => similarComments(previous, draft.text))) issues.push("Repeats a recent comment");
      if (accepted.some(other => similarComments(other.text, draft.text))) issues.push("Same idea as another option");
      if (issues.length) rejectedNow.push({ text: draft.text, issues });
      else if (accepted.length < 3) accepted.push(draft);
    }
    result.rejected.push(...rejectedNow);
    feedback = {
      alreadyChosen: accepted.map(c => c.text),
      rejected: rejectedNow,
      instruction: `Write ${Math.max(3 - accepted.length, 1) + 2} NEW drafts with different ideas from alreadyChosen. Fix the listed problems, don't rephrase rejected drafts.`,
    };
  }

  result.comments = accepted;
  if (accepted.length === 3) return finish("PASS", "Three ways to join in. Pick one, tweak a word if you like, then copy.");
  if (accepted.length) return finish("PASS", `Only ${accepted.length} option${accepted.length === 1 ? "" : "s"} passed the checks this time. Try again for more.`);
  return finish("REGENERATE", "None of the drafts passed the checks. Try again, or add a line about your own take.");
}
