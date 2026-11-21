import { NextResponse } from "next/server";
import { ProviderError } from "./ai/provider";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(e: unknown, status = 400) {
  const msg = e instanceof Error ? e.message : String(e);
  return NextResponse.json({ error: msg }, { status: e instanceof ProviderError ? 502 : status });
}
