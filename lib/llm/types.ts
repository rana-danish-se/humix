export type LLMProvider = "groq" | "gemini" | "openrouter";
/** "auto" walks the free provider chain. "collaborative" is the old name for it. A provider name forces that provider. */
export type PipelineMode = LLMProvider | "auto" | "collaborative";
export type PlatformType = "LinkedIn" | "Reddit" | "Facebook";
export type Locale = "auto" | "UK" | "US";
export type ResolvedLocale = "UK" | "US" | "neutral";
export interface LLMRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "json" | "text";
}
export interface LLMResponse {
  text: string;
  // Provider payloads are validated at each application boundary.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parsedJson?: any;
  providerUsed: LLMProvider;
  modelUsed: string;
}
export const DEFAULT_MODELS: Record<LLMProvider, string> = {
  groq: "openai/gpt-oss-120b",
  gemini: "gemini-3.8-flash",
  openrouter: "nvidia/nemotron-3-ultra-550b-a55b:free",
};
export class LLMHttpError extends Error {
  constructor(public status: number, message: string, public retryAfterMs?: number) {
    super(message);
    this.name = "LLMHttpError";
  }
}
export interface WritingContext {
  voiceSamples?: string[];
  recentComments?: string[];
  authorContext?: string;
  // Standing true facts the user saved about themselves. Evidence for firsthand claims.
  profileFacts?: string;
  // Author's English. "auto" guesses from the post's spelling.
  locale?: Locale;
}
export interface PostAnalysisResult {
  coreIdea: string;
  tone: string;
  intent: string;
  missingContext: string;
  // Short warning for sensitive posts (loss, layoffs, illness, politics, heated disputes).
  caution?: string;
}
export const COMMENT_ANGLES = ["question", "insight", "practical", "challenge", "humor", "support"] as const;
export type CommentAngle = typeof COMMENT_ANGLES[number];
export interface CommentOption {
  id: number;
  angle: CommentAngle;
  text: string;
  anchor: string;
  contribution: string;
}
export interface RejectedDraft {
  text: string;
  issues: string[];
}
export interface CandidateBatch {
  analysis: PostAnalysisResult;
  candidates: CommentOption[];
  skipReason: string;
}
export const QUALITY_CHECKS = [
  "understandsPost", "addsValue", "notGeneric", "toneFits", "naturalVoice",
  "noUnsupportedClaims", "noFabricatedExperience", "fairChallenge", "questionNotAnswered",
  "noPromotion", "respectsUserContext", "notRepetitive",
] as const;
export interface CandidateReview {
  id: number;
  checks: Record<typeof QUALITY_CHECKS[number], boolean>;
  reasons: string[];
  grounding: Array<{
    claim: string;
    kind: "post" | "personal" | "inference" | "question" | "humor" | "reaction";
    evidenceQuote: string;
  }>;
}
export interface BatchReview {
  reviews: CandidateReview[];
  selectedIds: number[];
  distinct: boolean;
  summary: string;
}
export interface LLMStepDebug {
  stepIndex: number;
  stepName: string;
  systemPrompt: string;
  userPrompt: string;
  rawResponseText: string;
  parsedOutput: unknown;
  executionTimeMs: number;
  providerUsed?: LLMProvider;
  modelUsed?: string;
}
export interface PipelineResult {
  status: "PASS" | "SKIP" | "REGENERATE";
  comments: CommentOption[];
  analysis?: PostAnalysisResult;
  message: string;
  review?: BatchReview;
  // Drafts the local checks threw out, shown under "Details".
  rejected: RejectedDraft[];
  stepDebugLogs: LLMStepDebug[];
  promptGuard?: { status: "checked" | "unavailable"; isAttack: boolean; score: number };
  metadata: {
    platform: PlatformType;
    pipelineMode: PipelineMode;
    locale?: ResolvedLocale;
    playful?: boolean;
    providerUsed?: LLMProvider;
    modelUsed?: string;
    criticProviderUsed?: LLMProvider;
    criticModelUsed?: string;
    executionTimeMs: number;
    attempts: number;
  };
}

export const REPLY_MOVES = ["answer", "thanks", "question", "add", "agree", "lighten"] as const;
export type ReplyMove = typeof REPLY_MOVES[number];
export interface ReplyOption {
  id: number;
  move: ReplyMove;
  text: string;
  anchor: string;
  note: string;
}
export interface ReplyAnalysis {
  gist: string;
  tone: string;
  likeIsEnough: boolean;
  // A fact only the user can supply, e.g. when the other person asked about them.
  needsInput: string;
  caution: string;
}
export interface ReplyThreadInput {
  post: string;
  myComment: string;
  theirReply: string;
  earlierThread?: string;
}
export interface ReplyResult {
  status: "PASS" | "SKIP" | "REGENERATE";
  replies: ReplyOption[];
  analysis?: ReplyAnalysis;
  message: string;
  stepDebugLogs: LLMStepDebug[];
  promptGuard?: { status: "checked" | "unavailable"; isAttack: boolean; score: number };
  metadata: {
    platform: PlatformType;
    providerUsed?: LLMProvider;
    modelUsed?: string;
    executionTimeMs: number;
    attempts: number;
  };
}
