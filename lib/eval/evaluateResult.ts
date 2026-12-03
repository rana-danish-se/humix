import type { PipelineResult } from "@/lib/llm/types";
import { validateComment } from "@/lib/agent/commentGenerator";
import type { TestCase } from "./testCases";

// Contract checks are separate from a human's judgment of conversation quality.
export function evaluateResult(tc: TestCase, result: PipelineResult): string[] {
  const failures: string[] = [];
  if (result.status !== tc.expectedStatus) failures.push(`Expected ${tc.expectedStatus}, got ${result.status}`);
  if (result.status === "PASS") {
    if (result.comments.length !== 3) failures.push(`Expected three comments, got ${result.comments.length}`);
    if (new Set(result.comments.map(c => c.text.trim().toLowerCase())).size !== result.comments.length) failures.push("Duplicate comments");
    for (const comment of result.comments) {
      const issues = validateComment(comment.text, tc.postText, tc.userReaction || "", tc.platform).issues;
      if (issues.length) failures.push(`Comment ${comment.id}: ${issues.join(", ")}`);
      for (const phrase of tc.prohibitKeywords || []) {
        if (comment.text.toLowerCase().includes(phrase.toLowerCase())) failures.push(`Prohibited phrase: ${phrase}`);
      }
    }
    if (tc.expectedLocale && result.metadata.locale !== tc.expectedLocale) failures.push(`Expected ${tc.expectedLocale} register, got ${result.metadata.locale}`);
  } else if (result.comments.length) failures.push("Rejected result exposed comments");
  return failures;
}
