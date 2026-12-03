import { NextResponse } from "next/server";
import { evaluateResult } from "@/lib/eval/evaluateResult";
import { EVAL_TEST_CASES } from "@/lib/eval/testCases";
import { runCommentIntelligencePipeline } from "@/lib/agent/pipeline";
import { parseMode } from "@/lib/llm";

// Up to three free models may be tried in a row; give Vercel enough time.
export const maxDuration = 60;
export async function GET() {
  return NextResponse.json({ testCases: EVAL_TEST_CASES });
}

export async function POST(request: Request) {
  try {
    const { testCaseId, provider, model } = await request.json();
    const tc = EVAL_TEST_CASES.find((t) => t.id === testCaseId);
    if (!tc) return NextResponse.json({ error: "Test case not found" }, { status: 404 });
    const result = await runCommentIntelligencePipeline(tc.postText, tc.platform, tc.userReaction, parseMode(provider),
      typeof model === "string" ? model : undefined, tc.writingContext);
    const failureReasons = evaluateResult(tc, result);
    return NextResponse.json({ testCase: tc, pipelineResult: result, passed: failureReasons.length === 0, failureReasons });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Evaluation execution failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
