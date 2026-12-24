import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { markAiBudgetUsed, reserveAiBudget } from "../../src/lib/ai-budget.ts";
import { aiGlobalBudgetKey, chargeAiGlobalBudget } from "../../src/lib/ai-global-budget.ts";

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.match(url.searchParams.get("schema") ?? "", /^steam_sync_test_[a-f0-9]{16}$/);
  // Fixed rates: 1000 input tokens cost USD 0.001.
  process.env.AI_ESTIMATED_INPUT_USD_PER_1M_TOKENS = "1";
  process.env.AI_ESTIMATED_OUTPUT_USD_PER_1M_TOKENS = "1";
  process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD = "0.007";
  const db = new PrismaClient({ log: ["error"] });
  const otherWorker = new PrismaClient({ log: ["error"] });
  const now = new Date();
  const count = async (at = now) =>
    (await db.abuseLimitBucket.findUnique({ where: { key: aiGlobalBudgetKey(at) } }))?.count ?? 0;
  try {
    const parallelDay = new Date("2001-01-01T12:00:00Z");
    const charges = await Promise.all(Array.from({ length: 30 }, (_, index) =>
      chargeAiGlobalBudget(0.001, parallelDay, index % 2 ? db : otherWorker)));
    assert.equal(charges.filter(Boolean).length, 7);
    assert.equal(await count(parallelDay), 7000);
    assert.ok(await chargeAiGlobalBudget(0.001, new Date("2001-01-02T00:00:00Z"), db));

    const [first, second] = await Promise.all(["one", "two"].map((name) =>
      db.user.create({ data: { displayName: `ai-cap-${name}` } })));
    const reserve = (userId: string, tokens: number) => reserveAiBudget({
      feature: "assistant_summary", estimatedInputTokens: tokens, now, userId,
    });

    const a = await reserve(first.id, 3000);
    assert.ok(a.allowed);
    assert.ok((await reserve(second.id, 4000)).allowed);
    assert.equal(await count(), 7000);

    const blocked = await reserve(second.id, 1000);
    assert.ok(!blocked.allowed);
    assert.equal(blocked.reason, "GLOBAL_DAILY_SPEND_LIMIT");
    // The refused request leaves the person's own allowance untouched.
    assert.equal(await db.assistantRun.count({ where: { userId: second.id } }), 1);

    // Reported usage replaces the estimate exactly once.
    await markAiBudgetUsed(a.reservation, { inputTokens: 1000, outputTokens: 0, totalTokens: 1000 });
    await markAiBudgetUsed(a.reservation, { inputTokens: 1000, outputTokens: 0, totalTokens: 1000 });
    assert.equal(await count(), 5000);
    assert.ok((await reserve(second.id, 2000)).allowed);

    // A personal refusal never touches the shared counter.
    process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD = "100";
    const personal = await reserve(first.id, 5_000_000);
    assert.ok(!personal.allowed);
    assert.equal(personal.reason, "USER_DAILY_SPEND_LIMIT");
    assert.equal(await count(), 7000);
    console.log("PASS shared AI cap: concurrency, daily reset, cross-user limit, refund, settlement and personal-limit order.");
  } finally {
    await Promise.all([db.$disconnect(), otherWorker.$disconnect()]);
  }
}

main().catch((error) => {
  console.error("Shared AI cap database checks failed.", error);
  process.exitCode = 1;
});
