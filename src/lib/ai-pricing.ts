import { setAiModelRates, type AiModelRates } from "./ai-estimates.ts";
import { getOpenAiConfig, type OpenAiConfig } from "./openai.ts";

const PRICE_API = "https://openrouter.ai/api/v1/model";
const REFRESH_SECONDS = 24 * 60 * 60;
const RETRY_MS = 10 * 60 * 1000;
const MAX_USD_PER_MILLION = 10_000;

let cached: { model: string; expiresAt: number } | null = null;
let pending: { model: string; request: Promise<void> } | null = null;

function perMillion(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const usd = Number(value) * 1_000_000;
  // Negative prices mark routers whose price depends on the chosen model.
  return Number.isFinite(usd) && usd >= 0 && usd <= MAX_USD_PER_MILLION
    ? Number(usd.toFixed(6))
    : null;
}

export function parseModelRates(payload: unknown): AiModelRates | null {
  const pricing = (payload as { data?: { pricing?: Record<string, unknown> } } | null)
    ?.data?.pricing;
  const input = perMillion(pricing?.prompt);
  const output = perMillion(pricing?.completion);
  return input === null || output === null
    ? null
    : { inputUsdPerMillionTokens: input, outputUsdPerMillionTokens: output };
}

export async function fetchModelRates(
  config: OpenAiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<AiModelRates | null> {
  const id = config.model.includes("/") ? config.model : `openai/${config.model}`;
  const path = id.split("/").map(encodeURIComponent).join("/");
  // The key only goes to OpenRouter when it is already used there.
  const sendKey = new URL(config.baseUrl).hostname === "openrouter.ai";
  const response = await fetchImpl(`${PRICE_API}/${path}`, {
    headers: sendKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
    signal: AbortSignal.timeout(3_000),
    // Shared between server instances, so each one does not ask again.
    next: { revalidate: REFRESH_SECONDS },
  } as RequestInit);
  if (!response.ok) throw new Error(`Price lookup returned status ${response.status}.`);
  return parseModelRates(await response.json());
}

/**
 * Loads the configured model's current price before any cost is estimated.
 * Never throws: without a price, the last known or default rates stay in use.
 */
export async function refreshAiModelRates(
  config = getOpenAiConfig(),
  fetchImpl?: typeof fetch,
  now = Date.now(),
): Promise<void> {
  if (!config) return;
  const { model } = config;
  if (cached?.model === model && cached.expiresAt > now) return;
  if (pending?.model === model) return pending.request;

  const request = (async () => {
    let rates: AiModelRates | null = null;
    try {
      rates = await fetchModelRates(config, fetchImpl);
    } catch {
      // Handled below, together with a response that has no usable price.
    }
    if (rates) setAiModelRates(rates);
    else {
      if (cached?.model !== model) setAiModelRates(null);
      console.warn("AI model price unavailable; keeping the previous rates.", { model });
    }
    cached = { model, expiresAt: now + (rates ? REFRESH_SECONDS * 1000 : RETRY_MS) };
  })().finally(() => {
    pending = null;
  });
  pending = { model, request };
  return request;
}
