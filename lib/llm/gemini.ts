import { DEFAULT_MODELS, LLMRequest, LLMResponse } from "./types";
import { httpError, parseModelJson, REQUEST_TIMEOUT_MS } from "./shared";

export async function callGemini(request: LLMRequest, model: string = DEFAULT_MODELS.gemini): Promise<LLMResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY environment variable is not set");
  const modelName = model?.trim() || DEFAULT_MODELS.gemini;

  const generationConfig: Record<string, unknown> = {
    temperature: request.temperature ?? 0.2,
    maxOutputTokens: Math.min(Math.max(request.maxTokens ?? 1200, 128), 4500),
  };
  // Short comments don't need deep reasoning. Low thinking keeps replies fast.
  if (/gemini-3/.test(modelName)) generationConfig.thinkingConfig = { thinkingLevel: "low" };
  if (request.responseFormat === "json") generationConfig.responseMimeType = "application/json";
  const requestBody: Record<string, unknown> = { contents: [{ parts: [{ text: request.userPrompt }] }], generationConfig };
  if (request.systemPrompt?.trim()) requestBody.systemInstruction = { parts: [{ text: request.systemPrompt }] };

  // The key travels in a header so it never appears in URLs or request logs.
  const send = (name: string) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  // Falling back to another model is the caller's job (callChain / callModel).
  let response = await send(modelName);
  if (!response.ok && response.status === 400 && generationConfig.thinkingConfig) {
    // Some models reject the thinking setting. Retry once without it.
    const errorText = await response.clone().text().catch(() => "");
    if (/thinking/i.test(errorText)) {
      delete generationConfig.thinkingConfig;
      response = await send(modelName);
    }
  }
  if (!response.ok) throw await httpError(response, "Gemini");

  const data = await response.json();
  const parts = (data.candidates?.[0]?.content?.parts || []) as Array<{ text?: string; thought?: boolean }>;
  // Thinking models return thought parts first; the answer is every remaining text part.
  const rawText = parts.filter(p => p.text && !p.thought).map(p => p.text).join("") || parts[0]?.text || "";

  return {
    text: rawText,
    parsedJson: request.responseFormat === "json" ? parseModelJson(rawText, "Gemini") : undefined,
    providerUsed: "gemini",
    modelUsed: modelName,
  };
}
