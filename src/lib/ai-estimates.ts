export type AiEstimateConfig = {
  charsPerToken: number;
  inputTokensPerCall: number;
  inputUsdPerMillionTokens: number;
  outputUsdPerMillionTokens: number;
};

export type AiModelRates = Pick<
  AiEstimateConfig,
  "inputUsdPerMillionTokens" | "outputUsdPerMillionTokens"
>;

// Used only until the current price loads: the default model's list price.
const FALLBACK_RATES: AiModelRates = {
  inputUsdPerMillionTokens: 0.75,
  outputUsdPerMillionTokens: 4.5,
};

let modelRates: AiModelRates | null = null;

export function setAiModelRates(rates: AiModelRates | null) {
  modelRates = rates;
}

function readPositiveNumberEnv(name: string, fallback: number) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getAiEstimateConfig(): AiEstimateConfig {
  return {
    charsPerToken: readPositiveNumberEnv("AI_ESTIMATED_CHARS_PER_TOKEN", 4),
    inputTokensPerCall: readPositiveNumberEnv(
      "AI_ESTIMATED_INPUT_TOKENS_PER_CALL",
      readPositiveNumberEnv("AI_ESTIMATED_INPUT_TOKENS_PER_UNIT", 1500),
    ),
    inputUsdPerMillionTokens: readPositiveNumberEnv(
      "AI_ESTIMATED_INPUT_USD_PER_1M_TOKENS",
      (modelRates ?? FALLBACK_RATES).inputUsdPerMillionTokens,
    ),
    outputUsdPerMillionTokens: readPositiveNumberEnv(
      "AI_ESTIMATED_OUTPUT_USD_PER_1M_TOKENS",
      (modelRates ?? FALLBACK_RATES).outputUsdPerMillionTokens,
    ),
  };
}

export function estimateTokensFromText(
  value: string,
  config = getAiEstimateConfig(),
) {
  return Math.max(1, Math.ceil(value.length / config.charsPerToken));
}

export function estimateTokensFromValue(
  value: unknown,
  config = getAiEstimateConfig(),
) {
  return estimateTokensFromText(JSON.stringify(value ?? ""), config);
}

export function estimateAiCostUsd({
  config = getAiEstimateConfig(),
  inputTokens = 0,
  outputTokens = 0,
}: {
  config?: AiEstimateConfig;
  inputTokens?: number;
  outputTokens?: number;
}) {
  return (
    (inputTokens / 1_000_000) * config.inputUsdPerMillionTokens +
    (outputTokens / 1_000_000) * config.outputUsdPerMillionTokens
  );
}
