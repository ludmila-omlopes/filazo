import assert from "node:assert/strict";
import test from "node:test";
import { getAiEstimateConfig } from "./ai-estimates.ts";
import { fetchModelRates, parseModelRates, refreshAiModelRates } from "./ai-pricing.ts";
import type { OpenAiConfig } from "./openai.ts";

delete process.env.AI_ESTIMATED_INPUT_USD_PER_1M_TOKENS;
delete process.env.AI_ESTIMATED_OUTPUT_USD_PER_1M_TOKENS;

const config: OpenAiConfig = {
  apiKey: "secret", baseUrl: "https://openrouter.ai/api/v1",
  model: "openai/gpt-5.4-mini", provider: "openrouter",
};
const priced = (prompt: string, completion: string) =>
  Response.json({ data: { pricing: { prompt, completion } } });
const rates = () => {
  const { inputUsdPerMillionTokens, outputUsdPerMillionTokens } = getAiEstimateConfig();
  return [inputUsdPerMillionTokens, outputUsdPerMillionTokens];
};

test("per-token prices become USD per million tokens; unusable prices are refused", () => {
  const parse = (prompt: unknown, completion: unknown) => parseModelRates({ data: { pricing: { prompt, completion } } });
  assert.deepEqual(parse("0.00000075", "0.0000045"), { inputUsdPerMillionTokens: 0.75, outputUsdPerMillionTokens: 4.5 });
  assert.deepEqual(parse("0", "0"), { inputUsdPerMillionTokens: 0, outputUsdPerMillionTokens: 0 });
  assert.equal(parse("-1", "-1"), null);
  assert.equal(parse("", "0.1"), null);
  assert.equal(parseModelRates({}), null);
  assert.equal(parseModelRates(null), null);
});

test("an OpenAI key is never sent to the price service", async () => {
  const seen: Array<{ url: string; auth: string | null }> = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
    return priced("0.000001", "0.000002");
  };
  await fetchModelRates({ ...config, model: "gpt-5.4-mini", baseUrl: "https://api.openai.com/v1", provider: "openai" }, fetchImpl);
  await fetchModelRates(config, fetchImpl);
  assert.deepEqual(seen, [
    { url: "https://openrouter.ai/api/v1/model/openai/gpt-5.4-mini", auth: null },
    { url: "https://openrouter.ai/api/v1/model/openai/gpt-5.4-mini", auth: "Bearer secret" },
  ]);
});

test("prices refresh daily, survive an outage and follow a model change", async () => {
  let calls = 0;
  let respond = () => priced("0.000002", "0.000008");
  const fetchImpl: typeof fetch = async () => { calls += 1; return respond(); };
  const day = 24 * 60 * 60 * 1000;
  const fallback = rates();

  await Promise.all([refreshAiModelRates(config, fetchImpl, 0), refreshAiModelRates(config, fetchImpl, 0)]);
  await refreshAiModelRates(config, fetchImpl, day - 1);
  assert.equal(calls, 1);
  assert.deepEqual(rates(), [2, 8]);

  respond = () => new Response("down", { status: 500 });
  await refreshAiModelRates(config, fetchImpl, day);
  assert.equal(calls, 2);
  assert.deepEqual(rates(), [2, 8]);

  await refreshAiModelRates({ ...config, model: "vendor/other" }, fetchImpl, day);
  assert.deepEqual(rates(), fallback);

  respond = () => priced("0.000003", "0.000009");
  await refreshAiModelRates({ ...config, model: "vendor/other" }, fetchImpl, day + 10 * 60 * 1000);
  assert.deepEqual(rates(), [3, 9]);
});
