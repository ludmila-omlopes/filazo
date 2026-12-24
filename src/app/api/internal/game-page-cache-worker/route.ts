import { fillGamePageCache } from "@/lib/game-page-cache-fill";
import { hasInternalWorkerAuth } from "@/lib/internal-worker-auth";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasInternalWorkerAuth(request)) return new Response(null, { status: 401 });
  try {
    const result = await fillGamePageCache({ deadline: Date.now() + 240_000 });
    // A high rebuilt count day after day means the cache is evicting copies.
    console.info("Game page cache fill finished.", result);
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
