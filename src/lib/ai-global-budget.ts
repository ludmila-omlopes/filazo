import { Prisma, type PrismaClient } from "@prisma/client";
import { abuseBucketKey, abuseTable } from "./abuse-limits.ts";
import { prisma } from "./prisma.ts";

// Suggested starting point, not a measured value. Override it per environment
// with AI_GLOBAL_DAILY_SPEND_LIMIT_USD.
export const DEFAULT_AI_GLOBAL_DAILY_SPEND_LIMIT_USD = 0.5;
// Keeps the micro-dollar counter inside PostgreSQL's 32-bit integer range.
const MAX_LIMIT_USD = 1000;
const MAX_COUNTER = 2_147_483_647;
const MICROS_PER_USD = 1_000_000;
const DAY_SECONDS = 24 * 60 * 60;

type QueryDb = Pick<PrismaClient, "$queryRaw">;
type ExecuteDb = Pick<PrismaClient, "$executeRaw">;

export function getAiGlobalDailySpendLimitUsd(
  rawValue = process.env.AI_GLOBAL_DAILY_SPEND_LIMIT_USD,
) {
  if (!rawValue?.trim()) return DEFAULT_AI_GLOBAL_DAILY_SPEND_LIMIT_USD;
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.min(parsed, MAX_LIMIT_USD)
    : DEFAULT_AI_GLOBAL_DAILY_SPEND_LIMIT_USD;
}

export function aiGlobalLimitMessage(locale: string) {
  return locale === "pt-BR"
    ? "O filazo atingiu o limite diário de IA, que é compartilhado por todas as pessoas. Os recursos de IA voltam às 00:00 UTC (21h em Brasília). O resto do app continua funcionando."
    : "filazo has reached its daily AI limit, which everyone shares. AI features come back at 00:00 UTC. The rest of the app keeps working.";
}

export function aiGlobalBudgetKey(now: Date) {
  return abuseBucketKey(
    { name: "ai-global-spend", limit: 1, windowSeconds: DAY_SECONDS },
    now.toISOString().slice(0, 10),
  );
}

/**
 * Adds an estimated cost to today's shared counter, or returns null when it
 * does not fit. One atomic statement on one row: no cross-user aggregation, and
 * parallel requests cannot pass the cap together. Storage errors are thrown, so
 * callers do not reach the AI provider without a recorded charge.
 */
export async function chargeAiGlobalBudget(
  usd: number,
  now = new Date(),
  db: QueryDb = prisma,
): Promise<{ key: string } | null> {
  const cost = Math.max(1, Math.ceil(usd * MICROS_PER_USD));
  const limit = Math.floor(getAiGlobalDailySpendLimitUsd() * MICROS_PER_USD);
  if (cost > limit) return null;

  const key = aiGlobalBudgetKey(now);
  const expiresAt = new Date(now);
  expiresAt.setUTCHours(24, 0, 0, 0);
  const rows = await db.$queryRaw<{ key: string }[]>(Prisma.sql`
    INSERT INTO ${abuseTable()} AS bucket ("key", "count", "expiresAt")
    VALUES (${key}, ${cost}, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET "count" = bucket."count" + ${cost}
    WHERE bucket."count" <= ${limit - cost}
    RETURNING "key"
  `);
  return rows.length ? { key } : null;
}

/** Replaces an estimate with the reported cost on the day it was charged. */
export async function settleAiGlobalBudget(
  key: string,
  estimatedUsd: number,
  actualUsd: number,
  db: ExecuteDb = prisma,
) {
  const delta = Math.round((actualUsd - estimatedUsd) * MICROS_PER_USD);
  if (!Number.isFinite(delta) || delta === 0) return;
  await db.$executeRaw(Prisma.sql`
    UPDATE ${abuseTable()}
    SET "count" = GREATEST(0, LEAST("count"::bigint + ${delta}::bigint, ${MAX_COUNTER}))::integer
    WHERE "key" = ${key}
  `);
}
