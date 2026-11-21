import { PlayerInput, normalisePlayer } from "../types";
import { parseMoney, parseMoneyRange } from "../engine/format";

/**
 * Parses the file FM writes from Print Screen > Web Page (Ctrl+P on a table view).
 * Build a custom view with the columns you want; anything recognised below is mapped.
 */

const COLS: { key: string; test: RegExp }[] = [
  { key: "name", test: /^(name|player)$/i },
  { key: "age", test: /^age$/i },
  { key: "position", test: /^(position|pos|best pos)$/i },
  { key: "club", test: /^club$/i },
  { key: "league", test: /^(division|league|based)$/i },
  { key: "nationality", test: /^(nat|nationality|nation)$/i },
  { key: "value", test: /(transfer value|^value$|est\.? value|^tv$)/i },
  { key: "asking", test: /(asking price|release clause|min fee)/i },
  { key: "wage", test: /^wage/i },
  { key: "expires", test: /(expires|contract expiry|contract end|^contract$)/i },
  { key: "caps", test: /(int caps|^caps$)/i },
  { key: "intGoals", test: /(int goals|int gls)/i },
  { key: "apps", test: /^(apps|appearances)$/i },
  { key: "goals", test: /^(gls|goals)$/i },
  { key: "rating", test: /^(av rat|average rating|avg rating)$/i },
  { key: "workRate", test: /^(wor|work rate)$/i },
  { key: "determination", test: /^(det|determination)$/i },
  { key: "knowledge", test: /(knowledge|scouted)/i },
];

function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&pound;/g, "£")
    .replace(/&euro;/g, "€")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(Number(d)))
    .replace(/\s+/g, " ")
    .trim();
}

function midpoint(s: string): number | null {
  const m = s.match(/(\d+)\s*-\s*(\d+)/);
  if (m) return (Number(m[1]) + Number(m[2])) / 2;
  const n = Number(s.replace(/[^0-9.]/g, ""));
  return s.trim() && Number.isFinite(n) ? n : null;
}

/** "30/6/2027" or "30.6.2027" -> months between gameDate and that date. */
function monthsUntil(s: string, gameDate: Date | null): number | null {
  if (!gameDate) return null;
  const m = s.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const months = (d.getFullYear() - gameDate.getFullYear()) * 12 + (d.getMonth() - gameDate.getMonth());
  return Math.max(0, months);
}

export interface ImportResult {
  players: PlayerInput[];
  columns: string[];
  unmapped: string[];
}

export function parseFmHtml(html: string, gameDate: Date | null, league = ""): ImportResult {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
    [...r[1].matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[2])),
  );
  if (rows.length < 2) return { players: [], columns: [], unmapped: [] };

  const header = rows[0];
  const map = header.map((h) => COLS.find((c) => c.test.test(h))?.key ?? null);
  const unmapped = header.filter((_h, i) => !map[i] && header[i]);

  const players = rows
    .slice(1)
    .filter((r) => r.some((c) => c))
    .map((r) => {
      const get = (k: string) => {
        const i = map.indexOf(k);
        return i >= 0 ? r[i] ?? "" : "";
      };
      const value = get("value") ? parseMoneyRange(get("value")) : { low: null, high: null };
      const askingText = get("asking");
      return normalisePlayer({
        name: get("name"),
        age: get("age"),
        nationality: get("nationality"),
        club: get("club"),
        league: get("league") || league,
        position: get("position"),
        valueLow: value.low,
        valueHigh: value.high,
        releaseClause: askingText ? parseMoney(askingText) : null,
        wage: get("wage") ? parseMoney(get("wage")) : null,
        contractMonthsLeft: monthsUntil(get("expires"), gameDate),
        intlCaps: get("caps"),
        intlGoals: get("intGoals"),
        lastSeasonApps: get("apps") ? midpoint(get("apps").split("(")[0]) : null,
        lastSeasonGoals: get("goals"),
        lastSeasonRating: get("rating"),
        workRate: get("workRate") ? midpoint(get("workRate")) : null,
        determination: get("determination") ? midpoint(get("determination")) : null,
        scoutKnowledge: get("knowledge") ? midpoint(get("knowledge")) : null,
      });
    })
    .filter((p) => p.name);

  return { players, columns: header, unmapped };
}
