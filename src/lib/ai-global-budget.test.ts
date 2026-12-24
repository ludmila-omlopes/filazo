import assert from "node:assert/strict";
import test from "node:test";
import {
  aiGlobalLimitMessage,
  chargeAiGlobalBudget,
  DEFAULT_AI_GLOBAL_DAILY_SPEND_LIMIT_USD,
  getAiGlobalDailySpendLimitUsd,
} from "./ai-global-budget.ts";

test("the shared cap is configurable and ignores invalid values", () => {
  assert.equal(getAiGlobalDailySpendLimitUsd("2.5"), 2.5);
  assert.equal(getAiGlobalDailySpendLimitUsd("0"), 0);
  assert.equal(getAiGlobalDailySpendLimitUsd("999999"), 1000);
  for (const invalid of ["", " ", "abc", "-1", "Infinity"]) {
    assert.equal(getAiGlobalDailySpendLimitUsd(invalid), DEFAULT_AI_GLOBAL_DAILY_SPEND_LIMIT_USD);
  }
});

test("a call that can never fit is refused without a query", async () => {
  const previous = process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD;
  process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD = "0";
  try {
    const db = { $queryRaw: () => { throw new Error("unexpected query"); } };
    assert.equal(await chargeAiGlobalBudget(0.001, new Date(), db as never), null);
  } finally {
    if (previous === undefined) delete process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD;
    else process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD = previous;
  }
});

test("the message explains the shared limit and when it resets", () => {
  assert.match(aiGlobalLimitMessage("pt-BR"), /compartilhado.*21h em Brasília/);
  assert.match(aiGlobalLimitMessage("en"), /everyone shares.*00:00 UTC/);
});
