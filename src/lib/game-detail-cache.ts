import "server-only";

import { gunzipSync, gzipSync } from "node:zlib";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { publicGameTag } from "@/lib/public-game-cache";
import {
  readGameExperience,
  readPublicGameDetail,
  readRelatedGames,
  type PublicGameDetail,
} from "@/lib/game-detail-queries";

// This app does not enable Cache Components; use its existing Data Cache API.
// Keep HTML dynamic: sessions, locale, journals and library state are not shared.
//
// Signed-in members already query the database on every request (the layout
// loads their account), so their public copy is at most five minutes old.
// Anonymous visits are mostly crawlers spread over the whole day, and any one
// that reaches the database keeps Neon from scaling to zero. Their copy never
// expires by time: writers call revalidateGamePage(), and the scheduled fill
// (game-page-cache-fill.ts) or the next visit rebuilds it.
//
// Vercel evicts the least recently used copies once its storage limit is
// reached, so a visitor copy is a single compressed entry for the whole page.
const MEMBER_CACHE_SECONDS = 300;
type Audience = "member" | "visitor";
type RelatedGame = Awaited<ReturnType<typeof readRelatedGames>>[number];
type VisitorPage = { game: PublicGameDetail; related: RelatedGame[] };
class MissingPublicGame extends Error {}
/** The page can be shown once, but must not be stored without its related games. */
class IncompleteVisitorPage extends Error {
  constructor(readonly page: string) { super("Related games are unavailable."); }
}

/**
 * unstable_cache puts the loader's source in the cache key. Minified source
 * can differ between the page, the cron route and each deploy, which would
 * make the scheduled fill write copies that no visit finds. A fixed name keeps
 * the key equal; bump the version in the key when the stored shape changes.
 */
function namedLoader<A extends unknown[], T>(name: string, load: (...args: A) => Promise<T>) {
  return Object.assign((...args: A) => load(...args), { toString: () => name });
}

function cacheOptions(slug: string, audience: Audience) {
  return {
    revalidate: audience === "member" ? MEMBER_CACHE_SECONDS : false,
    tags: [publicGameTag(slug)],
  } satisfies Parameters<typeof unstable_cache>[2];
}

async function nullableGame<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof MissingPublicGame) return null;
    throw error;
  }
}

async function loadPublicGame(slug: string) {
  const game = await readPublicGameDetail(prisma, slug);
  // Do not persist a 404: a subsequent import may create this canonical slug.
  if (!game) throw new MissingPublicGame();
  return JSON.stringify(game);
}

/** Everything a signed-out visit shows. `onLoad` reports reads that reach the database. */
async function loadVisitorPage(slug: string, onLoad?: () => void) {
  onLoad?.();
  const game = await readPublicGameDetail(prisma, slug);
  if (!game) throw new MissingPublicGame();
  try {
    return packPage({ game, related: await readRelatedGames(prisma, { id: game.id, genres: null }) });
  } catch (error) {
    // Discovery links are optional: show the page now and retry on the next visit.
    console.error("Could not load related games.", error);
    throw new IncompleteVisitorPage(packPage({ game, related: [] }));
  }
}

function packPage(page: VisitorPage) {
  return gzipSync(JSON.stringify(page)).toString("base64");
}

async function readVisitorPage(slug: string, onLoad?: () => void) {
  const load = namedLoader("loadVisitorPage", (key: string) => loadVisitorPage(key, onLoad));
  return unstable_cache(load, ["public-game-page-visitor-v1"], cacheOptions(slug, "visitor"))(slug);
}

function restorePublicGame(game: PublicGameDetail): PublicGameDetail {
  // Restore Prisma dates only at known schema fields; provider JSON and parsed
  // marketplace/review snapshots keep their original ISO strings.
  const date = (value: Date) => new Date(value as unknown as string);
  const optionalDate = (value: Date | null) => value === null ? null : date(value);
  return {
    ...game,
    releaseDate: optionalDate(game.releaseDate),
    completionModelCheckedAt: optionalDate(game.completionModelCheckedAt),
    igdbCheckedAt: optionalDate(game.igdbCheckedAt),
    hltbUpdatedAt: optionalDate(game.hltbUpdatedAt),
    hltbCheckedAt: optionalDate(game.hltbCheckedAt),
    metacriticUpdatedAt: optionalDate(game.metacriticUpdatedAt),
    metacriticCheckedAt: optionalDate(game.metacriticCheckedAt),
    upcomingReleasesCheckedAt: optionalDate(game.upcomingReleasesCheckedAt),
    createdAt: date(game.createdAt),
    updatedAt: date(game.updatedAt),
    providerLinks: game.providerLinks.map(link => ({
      ...link,
      storyAchievementCheckedAt: optionalDate(link.storyAchievementCheckedAt),
      createdAt: date(link.createdAt),
      updatedAt: date(link.updatedAt),
    })),
  };
}

const getVisitorPage = cache((slug: string) => nullableGame(async () => {
  const packed = await readVisitorPage(slug).catch((error: unknown) => {
    if (error instanceof IncompleteVisitorPage) return error.page;
    throw error;
  });
  const page: VisitorPage = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString("utf8"));
  return { ...page, game: restorePublicGame(page.game) };
}));

const getMemberGame = cache((slug: string) => nullableGame(async () => {
  const read = unstable_cache(loadPublicGame, ["public-game-detail-member-v2"], cacheOptions(slug, "member"));
  return restorePublicGame(JSON.parse(await read(slug)));
}));

/** Only the public part is shared; every visit reads fresh user-scoped state. */
export async function getCachedGameDetail(slug: string, userId: string | null) {
  const game = userId ? await getMemberGame(slug) : (await getVisitorPage(slug))?.game;
  return game ? { ...game, ...await readGameExperience(prisma, game.id, userId) } : null;
}

// Metadata and related games are the same for everyone and change only when
// the game is written, so members use the visitor copy for them too. Reading
// it for the metadata also means the copy is stored before the page streams:
// Next.js does not wait for cache writes started inside a Suspense boundary.
export async function getCachedGameMetadata(slug: string) {
  return (await getVisitorPage(slug))?.game ?? null;
}

export async function getCachedRelatedGames(game: { slug: string }) {
  return (await getVisitorPage(game.slug))?.related ?? [];
}

/**
 * Makes sure the visitor copy exists. A stored copy costs one cache read and
 * no query; returns true when it had to be rebuilt from the database.
 */
export async function fillVisitorPage(slug: string) {
  let loaded = false;
  await nullableGame(() => readVisitorPage(slug, () => { loaded = true; }));
  return loaded;
}
