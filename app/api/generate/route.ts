import { NextResponse } from "next/server";
import { runCommentIntelligencePipeline } from "@/lib/agent/pipeline";
import { parseMode, type PlatformType } from "@/lib/llm";
import { modelErrorResponse, validWritingLists } from "@/lib/api/modelErrors";

// Up to three free models may be tried in a row; give Vercel enough time.
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    let body;
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: "Send a valid JSON request." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    const { post, platform, context = "", provider, model, voiceSamples = [], recentComments = [], authorContext = "", profileFacts = "", locale = "auto" } = body;

    if (!post || typeof post !== "string" || !post.trim()) {
      return NextResponse.json(
        { error: "Social post content is required." },
        { status: 400 }
      );
    }

    if (post.length > 16000 || typeof context !== "string" || context.length > 3000 ||
        typeof authorContext !== "string" || authorContext.length > 1000 ||
        (model !== undefined && (typeof model !== "string" || model.length > 150)) ||
        typeof profileFacts !== "string" || profileFacts.length > 1500 ||
        !["auto", "UK", "US"].includes(locale) ||
        !validWritingLists(voiceSamples, recentComments)) {
      return NextResponse.json(
        { error: "Some input is invalid or too long. Shorten it and try again.", code: "INVALID_INPUT" },
        { status: 400 }
      );
    }

    const platformName: PlatformType =
      platform === "Reddit" || platform === "Facebook" ? platform : "LinkedIn";

    const selectedProvider = parseMode(provider);
    const selectedModel = typeof model === "string" && model.trim() ? model : undefined;

    const result = await runCommentIntelligencePipeline(
      post.trim(),
      platformName,
      context,
      selectedProvider,
      selectedModel,
      { voiceSamples, recentComments, authorContext, profileFacts, locale }
    );

    return NextResponse.json(result);
  } catch (error: unknown) {
    console.error("Error in /api/generate:", error);
    return modelErrorResponse(error);
  }
}
