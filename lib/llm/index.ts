import { DEFAULT_MODELS, LLMHttpError, LLMProvider, LLMRequest, LLMResponse, PipelineMode } from "./types";
import { callOpenRouter } from "./openrouter";
import { callGemini } from "./gemini";
import { callGroq } from "./groq";

const KEY_NAMES: Record<LLMProvider, string> = {
  groq: "GROQ_API_KEY", gemini: "GEMINI_API_KEY", openrouter: "OPENROUTER_API_KEY",
};
const CALLERS: Record<LLMProvider, (request: LLMRequest, model: string) => Promise<LLMResponse>> = {
  groq: callGroq, gemini: callGemini, openrouter: callOpenRouter,
};
// Who takes over, in order, when a provider fails.
const FALLBACK_ORDER: Record<LLMProvider, LLMProvider[]> = {
  groq: ["gemini", "openrouter"], gemini: ["groq", "openrouter"], openrouter: ["gemini", "groq"],
};
const hasKey = (provider: LLMProvider) => Boolean(process.env[KEY_NAMES[provider]]?.trim());

// Free tiers rate-limit by the minute. A limited provider is skipped until its window
// passes, so later calls go straight to one that can answer.
const coolingUntil = new Map<LLMProvider, number>();
function noteFailure(provider: LLMProvider, error: unknown) {
  if (!(error instanceof LLMHttpError)) return;
  if (error.status === 429) coolingUntil.set(provider, Date.now() + (error.retryAfterMs ?? 30000));
  if (error.status === 402) coolingUntil.set(provider, Date.now() + 5 * 60000);
}

// Worth one more try on the same provider: a server hiccup, a dropped connection or malformed JSON.
// Rate limits, timeouts and rejected keys are not: move to the next provider at once.
function isRetryableError(error: unknown): boolean {
  if (error instanceof LLMHttpError) return error.status >= 500;
  return error instanceof Error && error.name !== "TimeoutError" &&
    (error.message === "Invalid JSON model response" || /ETIMEDOUT|ECONNRESET|fetch failed/i.test(error.message));
}

async function callProvider(provider: LLMProvider, model: string, request: LLMRequest, attempts: number): Promise<LLMResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await CALLERS[provider](request, model);
      if (request.responseFormat === "json" &&
          (response.parsedJson === undefined || response.parsedJson === null || typeof response.parsedJson !== "object")) {
        throw new Error("Invalid JSON model response");
      }
      coolingUntil.delete(provider);
      return response;
    } catch (error) {
      lastError = error;
      if (!isRetryableError(error) || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  noteFailure(provider, lastError);
  throw lastError;
}

export async function callModel(
  provider: LLMProvider = "groq",
  model: string = DEFAULT_MODELS.groq,
  request: LLMRequest,
  retries: number = 2
): Promise<LLMResponse> {
  const configured = [{ provider, model }, ...FALLBACK_ORDER[provider].map(next => ({ provider: next, model: DEFAULT_MODELS[next] }))]
    .filter(target => hasKey(target.provider));
  if (!configured.length) throw new Error(`${KEY_NAMES[provider]} environment variable is not set`);
  const now = Date.now();
  const ready = configured.filter(target => (coolingUntil.get(target.provider) ?? 0) <= now);
  // If every provider is cooling down, trying is still better than failing outright.
  const targets = ready.length ? ready : configured;

  const errors: unknown[] = [];
  for (const target of targets) {
    try {
      return await callProvider(target.provider, target.model, request, Math.max(1, retries));
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  throw new AggregateError(errors, "Multiple model providers failed");
}

export interface ModelTarget { provider: LLMProvider; model: string }

/**
 * Free-tier chain for drafting, best writer first. Model names can be changed in the
 * hosting environment without touching code (Google renames Flash models often).
 * Gemini quotas are per model, so Flash-Lite is a separate, much larger daily budget.
 */
export function freeProviderChain(): ModelTarget[] {
  return [
    { provider: "gemini", model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini },
    { provider: "gemini", model: process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite" },
    { provider: "groq", model: process.env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq },
  ];
}

// A model that hit its free quota (or no longer exists) is skipped for a while
// instead of failing on every request. Keyed by model: Gemini limits are per model.
const modelCooldown = new Map<string, number>();
export function resetCooldowns() { modelCooldown.clear(); coolingUntil.clear(); }

/** Tries each target once, in order. Fails over at once: no waiting on a busy free tier. */
export async function callChain(targets: ModelTarget[], request: LLMRequest): Promise<LLMResponse> {
  const usable = targets.filter(target => hasKey(target.provider));
  if (!usable.length) throw new Error(`${KEY_NAMES[targets[0]?.provider || "gemini"]} environment variable is not set`);
  const now = Date.now();
  const ready = usable.filter(t => (modelCooldown.get(t.provider + ":" + t.model) ?? 0) <= now);
  const errors: unknown[] = [];
  for (const target of ready.length ? ready : usable) {
    try {
      return await callProvider(target.provider, target.model, request, 1);
    } catch (error) {
      errors.push(error);
      if (error instanceof LLMHttpError && (error.status === 429 || error.status === 404)) {
        modelCooldown.set(target.provider + ":" + target.model, Date.now() + Math.max(error.retryAfterMs ?? 0, 15 * 60000));
      }
    }
  }
  if (errors.length === 1) throw errors[0];
  throw new AggregateError(errors, "Multiple model providers failed");
}

export function parseMode(provider: unknown): PipelineMode {
  return provider === "groq" || provider === "gemini" || provider === "openrouter" ? provider : "auto";
}

export function targetsFor(mode: PipelineMode, model?: string): ModelTarget[] {
  if (mode === "auto" || mode === "collaborative") return freeProviderChain();
  return [{ provider: mode, model: model?.trim() || DEFAULT_MODELS[mode] }];
}

export { callGroq, checkGroqPromptGuard } from "./groq";
export { callGemini } from "./gemini";
export { callOpenRouter } from "./openrouter";
export * from "./types";
