// Minimal client for any OpenAI-compatible chat endpoint.
// Switch providers by changing three secrets, with no code change needed:
//   Groq        LLM_BASE_URL=https://api.groq.com/openai/v1
//   OpenRouter  LLM_BASE_URL=https://openrouter.ai/api/v1
//   GitHub      LLM_BASE_URL=https://models.github.ai/inference
//   Cloudflare  LLM_BASE_URL=https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1
//   Local       LLM_BASE_URL=http://host.docker.internal:11434/v1   (Ollama, for `supabase functions serve`)

const BASE_URL = (Deno.env.get("LLM_BASE_URL") ?? "https://api.groq.com/openai/v1").replace(/\/$/, "");
const API_KEY = Deno.env.get("LLM_API_KEY") ?? "";
export const MODEL = Deno.env.get("LLM_MODEL") ?? "openai/gpt-oss-120b";
// Reasoning models (gpt-oss, Qwen3) think before answering, and that thinking uses up max_tokens.
// "low" keeps replies fast. Set LLM_REASONING_EFFORT=none for providers/models that reject the field.
const REASONING_EFFORT = Deno.env.get("LLM_REASONING_EFFORT") ?? "low";

type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function chatJSON<T>(messages: Msg[], opts: { temperature?: number; maxTokens?: number } = {}): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
        },
        body: JSON.stringify({
          model: MODEL,
          messages,
          temperature: opts.temperature ?? 0.6,
          max_tokens: opts.maxTokens ?? 1500,
          response_format: { type: "json_object" },
          ...(REASONING_EFFORT !== "none" ? { reasoning_effort: REASONING_EFFORT } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        // 429 = free-tier rate limit; wait briefly and retry once.
        if (res.status === 429 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 300)}`);
      }
      const data = await res.json();
      const text: string = data?.choices?.[0]?.message?.content ?? "";
      return parseJSON<T>(text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function parseJSON<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    // Some models wrap JSON in prose or code fences; take the outermost {...}.
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1)) as T;
    throw new Error(`Model did not return JSON: ${text.slice(0, 200)}`);
  }
}
