// Checks that the model names in the free chain exist for your keys. Uses no generation quota.
// Run: npm run check:models
import { readFile } from "node:fs/promises";

const env = { ...process.env };
try {
  for (const line of (await readFile(".env.local", "utf8")).split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (match && !env[match[1]]) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
} catch { console.log("No .env.local found. Using the shell environment."); }

const chain = [env.GEMINI_MODEL || "gemini-3.8-flash", env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite"];
let ok = true;

if (!env.GEMINI_API_KEY) { console.log("✗ GEMINI_API_KEY is missing. Get one free at https://aistudio.google.com/apikey"); ok = false; }
else {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": env.GEMINI_API_KEY } });
  if (!res.ok) { console.log(`✗ Gemini key rejected (HTTP ${res.status}). Create a new key in Google AI Studio.`); ok = false; }
  else {
    const names = ((await res.json()).models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => m.name.replace(/^models\//, ""));
    for (const model of chain) {
      if (names.includes(model)) console.log(`✓ Gemini model available: ${model}`);
      else { console.log(`✗ Gemini model not found: ${model}`); ok = false; }
    }
    const flash = names.filter(n => /flash/.test(n) && !/image|tts|audio|live|exp/.test(n));
    console.log("  Flash models on your key:", flash.join(", ") || "none");
    if (!ok) console.log("  Put the right names in .env.local as GEMINI_MODEL=... and GEMINI_FALLBACK_MODEL=...");
    console.log("  Free daily limits per model: https://aistudio.google.com/rate-limit");
  }
}

if (!env.GROQ_API_KEY) console.log("! GROQ_API_KEY is missing. Optional, but it's the last free backup: https://console.groq.com/keys");
else {
  const res = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` } });
  const model = env.GROQ_MODEL || "openai/gpt-oss-120b";
  if (!res.ok) { console.log(`✗ Groq key rejected (HTTP ${res.status}).`); ok = false; }
  else if (((await res.json()).data || []).some(m => m.id === model)) console.log(`✓ Groq backup available: ${model}`);
  else { console.log(`✗ Groq model not found: ${model}`); ok = false; }
}

console.log(ok ? "\nAll set." : "\nFix the ✗ lines above, then run this again.");
if (!ok) process.exitCode = 1;
