import fs from "node:fs";
import { NextResponse } from "next/server";
import { fail, ok } from "@/lib/http";
import { getInfo, listShots, resolveShot } from "@/lib/steamShots";

/**
 * GET /api/steam-shots            → folders being read plus the newest screenshots in them
 * GET /api/steam-shots?file=<key> → the image itself (&thumb=1 for Steam's small copy)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("file");
  if (key) {
    const hit = resolveShot(key, url.searchParams.get("thumb") === "1");
    if (!hit) return fail(new Error("No such screenshot."), 404);
    const bytes = new Uint8Array(fs.readFileSync(hit.file));
    return new NextResponse(bytes, {
      headers: { "content-type": hit.type, "cache-control": "private, max-age=60" },
    });
  }
  const info = getInfo();
  return ok({ ...info, available: info.folders.length > 0, shots: listShots() });
}
