const BASE_URL = (Deno.env.get("LLM_BASE_URL") ?? "https://api.groq.com/openai/v1").replace(/\/$/, "");
const API_KEY = Deno.env.get("LLM_API_KEY") ?? "";
const MODEL = Deno.env.get("LLM_MODEL") ?? "openai/gpt-oss-120b";
const SUGGEST_MODEL = Deno.env.get("SUGGEST_MODEL") ?? "openai/gpt-oss-20b";
const FALLBACK_MODEL = Deno.env.get("LLM_FALLBACK_MODEL") ?? "openai/gpt-oss-20b";
const EFFORT = Deno.env.get("LLM_REASONING_EFFORT") ?? "low";
const OPENAI_KEY = Deno.env.get("OPENAI_API_KEY");
// Models offered under OpenAI in Settings; the first is the default, both as the OpenAI model and as the model used
// when the primary provider hits its rate limit. Override with the OPENAI_MODELS secret (comma-separated). Only the
// low-cost "-mini" and "-nano" models are accepted.
const OPENAI_MODELS = (Deno.env.get("OPENAI_MODELS") ??
  "gpt-5.4-mini,gpt-5.4-nano,gpt-4.1-mini,gpt-4.1-nano,gpt-4o-mini")
  .split(",").map((m) => m.trim()).filter((m) => m && /-(mini|nano)\b/.test(m));
if (!OPENAI_MODELS.length) OPENAI_MODELS.push("gpt-4.1-mini");
// GPT-5 and o-series models reason before answering: they reject a custom temperature, take a reasoning effort
// instead, and count their reasoning toward the token limit.
const OPENAI_EFFORT = Deno.env.get("OPENAI_REASONING_EFFORT") ?? "low";
const isReasoningModel = (m: string) => /^(gpt-5|o\d)/.test(m);
const REASONING_HEADROOM = 2500;
export const modelCatalog = {
  primaryLabel: new URL(BASE_URL).hostname === "api.groq.com" ? "Groq" : "Configured provider",
  primary: [...new Set([MODEL, SUGGEST_MODEL, FALLBACK_MODEL])],
  openai: OPENAI_KEY ? OPENAI_MODELS : [],
};

type Msg = { role: "system" | "user" | "assistant"; content: string };
type Options = { temperature?: number; maxTokens?: number; continuation?: boolean; onModel?: (model: string) => void };

/** OpenAI for the batch jobs (analysis coding, video discovery), kept on the model they have always used so their
 * output stays comparable; the configured provider when OpenAI is unavailable. */
export function batchModels() {
  return selectModels({ provider: "openai", openai: "gpt-4.1-mini" }) ?? selectModels({ provider: "openai" }) ?? selectModels(null);
}

// A request keeps its fallback for subsequent calls (e.g. video explanations).
export function selectModels(settings: unknown) {
  if (settings != null && (typeof settings !== "object" || Array.isArray(settings))) return null;
  const s = (settings ?? {}) as Record<string, unknown>;
  const provider = s.provider ?? "primary";
  const primary = s.primary ?? "default";
  const openai = s.openai ?? OPENAI_MODELS[0];
  if ((provider !== "primary" && provider !== "openai") ||
      (provider === "openai" && !OPENAI_KEY) ||
      typeof primary !== "string" || (primary !== "default" && !modelCatalog.primary.includes(primary)) ||
      typeof openai !== "string" || !OPENAI_MODELS.includes(openai)) return null;

  const openaiModel: string = openai;
  let useOpenAI = provider === "openai";
  let usePrimaryFallback = false;
  const primaryModel = primary === "default" ? MODEL : primary;
  const continuationModel = primary === "default" ? SUGGEST_MODEL : primary;
  const mainModel = useOpenAI ? openaiModel : primaryModel;
  async function chatJSON<T>(messages: Msg[], opts: Options = {}): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      let model = opts.continuation ? continuationModel : primaryModel;
      if (usePrimaryFallback) model = FALLBACK_MODEL;
      if (useOpenAI) model = openaiModel;
      const apiKey = useOpenAI ? OPENAI_KEY : API_KEY;
      let res: Response;
      try {
        res = await fetch((useOpenAI ? "https://api.openai.com/v1" : BASE_URL) + "/chat/completions", {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model, messages,
            ...(useOpenAI && isReasoningModel(model) ? {} : { temperature: opts.temperature ?? 0.6 }),
            response_format: { type: "json_object" },
            ...(useOpenAI ? (isReasoningModel(model)
              ? { max_completion_tokens: (opts.maxTokens ?? 1500) + REASONING_HEADROOM, reasoning_effort: OPENAI_EFFORT }
              : { max_completion_tokens: opts.maxTokens ?? 1500 }) : {
              max_tokens: opts.maxTokens ?? 1500,
              ...(EFFORT !== "none" ? { reasoning_effort: EFFORT } : {}),
            }),
          }),
        });
      } catch (err) {
        lastErr = err;
        continue;
      }
      if (!res.ok) {
        lastErr = new Error(`Model ${model} returned HTTP ${res.status}`);
        if (!useOpenAI && res.status === 429 && OPENAI_KEY) {
          useOpenAI = true;
          // Give the fallback a chance even when the last primary attempt hit its limit.
          attempt = -1;
          continue;
        }
        if (res.status === 429 && attempt < 2) {
          const body = await res.text();
          const wait = Number(res.headers.get("retry-after")) || Number(body.match(/try again in ([\d.]+)s/i)?.[1]) || 3;
          if (!useOpenAI && model !== FALLBACK_MODEL && (/per day|TPD|RPD|try again in \d+m/i.test(body) || wait > 30)) {
            usePrimaryFallback = true;
          } else {
            await new Promise(r => setTimeout(r, Math.min(12, wait + 0.5) * 1000));
          }
          continue;
        }
        if (res.status >= 500) continue;
        // Groq answers 400 "json_validate_failed" when the model's output wasn't valid JSON; a retry usually works.
        if (res.status === 400) {
          const body = await res.text().catch(() => "");
          if (/json_validate_failed|failed to generate json/i.test(body)) {
            lastErr = new Error(`Model ${model} returned invalid JSON (HTTP 400)`);
            continue;
          }
          console.warn(`HTTP 400 from ${model}: ${body.slice(0, 300)}`);
        }
        throw lastErr;
      }
      try {
        const data = await res.json();
        const result = parseJSON<T>(data?.choices?.[0]?.message?.content ?? "");
        opts.onModel?.(model);
        return result;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }
  return { mainModel, chatJSON };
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
