import type { Clause } from "../types";

/** The bracket after a clause: "(20 games)", "(10 goals)", "(5 caps)" or "(first 10 games · £1.5K a game)". */
export function clauseDetail(c: Clause, currency = "£"): string {
  if (c.threshold === null) return "";
  if (c.kind === "perApp") return ` (first ${c.threshold} games · ${money(c.perGame ?? c.amount / c.threshold, currency)} a game)`;
  const unit = c.kind === "goals" ? "goals" : c.kind === "caps" ? "caps" : "games";
  return ` (${c.threshold} ${unit})`;
}

/**
 * The steps FM's offer boxes move in, checked in game: from `from` upward the
 * box goes up by `step`. Highest tier first.
 */
const FM_STEPS: { from: number; step: number }[] = [
  { from: 50_000_000, step: 1_000_000 },
  { from: 20_000_000, step: 500_000 },
  { from: 5_000_000, step: 250_000 },
  { from: 1_000_000, step: 100_000 },
  { from: 250_000, step: 25_000 },
  { from: 100_000, step: 5_000 },
  { from: 50_000, step: 1_000 },
  { from: 20_000, step: 500 },
  { from: 5_000, step: 250 },
  { from: 1_000, step: 100 },
  { from: 500, step: 25 },
  { from: 100, step: 10 },
  { from: 10, step: 5 },
  { from: 0, step: 1 },
];

/** Round to the nearest amount FM lets you type (halfway rounds up). */
export function nice(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const { step } = FM_STEPS.find((t) => n >= t.from)!;
  return Math.round(n / step) * step;
}

export function money(n: number | null | undefined, currency = "£"): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${currency}${trim(abs / 1_000_000)}M`;
  if (abs >= 1_000) return `${sign}${currency}${trim(abs / 1_000)}K`;
  return `${sign}${currency}${Math.round(abs)}`;
}

function trim(x: number): string {
  // Two decimals below 100 so FM steps like £11.25M or £12.25K show exactly.
  return x >= 100 ? x.toFixed(0) : x.toFixed(2).replace(/\.?0+$/, "");
}

/** Parse FM money strings: "£45K", "£1.2M", "€500", "£45K - £60K", "Not for sale". */
export function parseMoney(s: string): number | null {
  const m = s.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)\s*([kKmMbB])?/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = (m[2] || "").toLowerCase();
  return unit === "k" ? n * 1e3 : unit === "m" ? n * 1e6 : unit === "b" ? n * 1e9 : n;
}

export function parseMoneyRange(s: string): { low: number | null; high: number | null } {
  const parts = s.split(/\s+-\s+|–|—| to /).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) return { low: parseMoney(parts[0]), high: parseMoney(parts[1]) };
  const v = parseMoney(s);
  return { low: v, high: v };
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const round2 = (x: number) => Math.round(x * 100) / 100;
export const round05 = (x: number) => Math.round(x * 20) / 20;
