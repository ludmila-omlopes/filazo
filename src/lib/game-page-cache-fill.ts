import { prisma } from "@/lib/prisma";
import { fillVisitorPage } from "@/lib/game-detail-cache";

// Each worker window checks one quarter of the catalog, so every game is
// checked once a day. Checking also marks the copy as recently used, which
// keeps Vercel from evicting it first.
const WINDOWS_PER_DAY = 4;
// Workers refresh games just before this runs; look back one full window.
const RECENT_WRITE_MS = 6.5 * 60 * 60_000;
const RECENT_GAMES_LIMIT = 2_000;
// Bounds database transfer (Neon bills it) if the cache cannot hold the whole
// catalog and keeps evicting. An empty cache then takes a few days to fill.
export const MAX_REBUILDS_PER_WINDOW = 2_500;
const FILL_CONCURRENCY = 8;

function windowIndex(now: Date) {
  return Math.floor(now.getUTCHours() / (24 / WINDOWS_PER_DAY));
}

/** All queries for the slugs run up front; games already stored need none after that. */
async function readSlugsToCheck(now: Date) {
  const recentlyWritten = { gte: new Date(now.getTime() - RECENT_WRITE_MS) };
  const [recent, total] = await Promise.all([
    prisma.game.findMany({
      where: { OR: [
        { updatedAt: recentlyWritten },
        // Related games are stored on the provider link, not on the game row.
        { providerLinks: { some: { provider: "IGDB", updatedAt: recentlyWritten } } },
      ] },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: { slug: true },
      take: RECENT_GAMES_LIMIT,
    }),
    prisma.game.count(),
  ]);
  const size = Math.ceil(total / WINDOWS_PER_DAY);
  const quarter = size ? await prisma.game.findMany({
    orderBy: { id: "asc" }, select: { slug: true }, skip: windowIndex(now) * size, take: size,
  }) : [];
  return [...new Set([...recent, ...quarter].map(game => game.slug))];
}

/**
 * Stores missing visitor copies of game pages while the database is already
 * awake for the worker window, so signed-out visits between windows do not
 * wake it.
 */
export async function fillGamePageCache({ now = new Date(), deadline }: { now?: Date; deadline: number }) {
  const slugs = await readSlugsToCheck(now);
  let next = 0;
  let rebuilt = 0;
  let failed = 0;
  async function work() {
    while (next < slugs.length && rebuilt < MAX_REBUILDS_PER_WINDOW && Date.now() < deadline) {
      const slug = slugs[next++];
      try {
        if (await fillVisitorPage(slug)) rebuilt++;
      } catch {
        // The database is probably unavailable; do not repeat it for every game.
        if (++failed >= FILL_CONCURRENCY) return;
      }
    }
  }
  await Promise.all(Array.from({ length: FILL_CONCURRENCY }, work));
  return { selected: slugs.length, checked: next, rebuilt, failed };
}
