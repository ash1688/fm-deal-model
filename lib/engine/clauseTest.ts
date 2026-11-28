import { median, nice, parseMoney } from "./format";
import { ClauseOfferRecord, ClauseTestRecord, CounterOffer, normaliseCounter } from "../types";

/**
 * Release clause test (plan: release-clause-test.md in mdvault). Test 1 asks whether there's any wiggle room
 * around the clause R; Test 2 finds where it is. Meeting R in cash forces an accept, so there's no control offer.
 */

export type ClauseStep = "1a" | "1b" | "1c" | "2A" | "2B" | "2C";
export const TEST1_STEPS = ["1a", "1b", "1c"] as const;
export const TEST2_STEPS: { step: ClauseStep; label: string }[] = [
  { step: "2A", label: "2A · how far under R (cash)" },
  { step: "2B", label: "2B · how much structure at R" },
  { step: "2C", label: "2C · under R and structured" },
];

/** Clauses above this are skipped (user, 2026-11-28): swap the player as the plan says. */
export const MAX_CLAUSE = 150_000_000;

/** The draw from the plan (seed 20261128): slot = club's finishing position last season. */
export const CLAUSE_DRAW: { slot: number; position: string; status: string }[] = [
  { slot: 1, position: "GK", status: "Star Player" },
  { slot: 2, position: "CB", status: "Impact Sub" },
  { slot: 3, position: "W", status: "Fringe Player" },
  { slot: 4, position: "ST", status: "Important Player" },
  { slot: 5, position: "FB", status: "Squad Player" },
  { slot: 6, position: "FB", status: "Breakthrough Prospect" },
  { slot: 7, position: "AM", status: "Future Prospect" },
  { slot: 8, position: "CM", status: "Squad Player" },
  { slot: 9, position: "DM", status: "Fringe Player" },
  { slot: 10, position: "W", status: "Regular Starter" },
];

export interface PlannedOffer {
  step: (typeof TEST1_STEPS)[number];
  what: string;
  upfront: number;
  instalments: number;
  addons: number;
}

/** Test 1's three offers for a clause of R, in amounts FM lets you type. */
export function plannedTest1(R: number): PlannedOffer[] {
  const half = nice(R / 2);
  const eighty = nice(R * 0.8);
  return [
    { step: "1a", what: "95% of R, cash up front", upfront: nice(R * 0.95), instalments: 0, addons: 0 },
    { step: "1b", what: "R: half up front, half in instalments over 3 years", upfront: half, instalments: R - half, addons: 0 },
    { step: "1c", what: "R: 80% up front, 20% after 50 league apps", upfront: eighty, instalments: 0, addons: R - eighty },
  ];
}

/** room = accepted · partial = countered with something better for us than R up front · none = R up front or rejected. */
export type Room = "room" | "partial" | "none" | "unknown";

export const ROOM_LABEL: Record<Room, string> = { room: "Room", partial: "Room, partly", none: "No room", unknown: "Counter not entered" };

export function counterOf(o: ClauseOfferRecord): CounterOffer | null {
  if (!o.counter) return null;
  try {
    return normaliseCounter(JSON.parse(o.counter));
  } catch {
    return null;
  }
}

export function roomOf(o: ClauseOfferRecord, R: number | null): Room {
  if (o.answer === "accepted") return "room";
  if (o.answer === "rejected") return "none";
  const c = counterOf(o);
  if (!c || !R) return "unknown";
  // Their counter asks for the whole clause in cash (anything on top only makes it worse): no room.
  return c.upfront >= R * 0.995 && c.instalments === 0 ? "none" : "partial";
}

const RANK: Record<Room, number> = { none: 0, unknown: 1, partial: 2, room: 3 };
const best = (rooms: Room[]): Room | null => (rooms.length ? rooms.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : null);

export interface ClausePlayerSummary {
  /** Latest offer recorded for each Test 1 step. */
  test1: Record<(typeof TEST1_STEPS)[number], { offer: ClauseOfferRecord; room: Room } | null>;
  /** From 1a. */
  roomUnder: Room | null;
  /** Best of 1b and 1c. */
  roomStructure: Room | null;
  /** Lowest accepted cash-only offer, if any came in under R. */
  C: number | null;
  cRatio: number | null;
  /** Accepted offers worth R in total: the smallest up-front share, and the biggest add-on share. */
  minUpfrontShare: number | null;
  maxAddonShare: number | null;
  /** 2A: the next cash figure to try by halving, or null once the floor is found (or there's nothing to halve). */
  next2A: number | null;
  floorFound: boolean;
  test1Done: boolean;
}

export function summariseClausePlayer(t: ClauseTestRecord, offers: ClauseOfferRecord[]): ClausePlayerSummary {
  const R = t.clause && t.clause > 0 ? t.clause : null;
  const latest = (step: string) => {
    const o = offers.filter((x) => x.step === step).pop();
    return o ? { offer: o, room: roomOf(o, R) } : null;
  };
  const test1 = { "1a": latest("1a"), "1b": latest("1b"), "1c": latest("1c") };
  const roomUnder = test1["1a"]?.room ?? null;
  const roomStructure = best([test1["1b"]?.room, test1["1c"]?.room].filter((r): r is Room => !!r));

  const cash = offers.filter((o) => o.instalments === 0 && o.addons === 0 && (!R || o.upfront < R));
  const accepted = cash.filter((o) => o.answer === "accepted").map((o) => o.upfront);
  const lo0 = accepted.length ? Math.min(...accepted) : null;
  const refused = cash.filter((o) => o.answer !== "accepted" && (lo0 === null || o.upfront < lo0)).map((o) => o.upfront);
  const hi = refused.length ? Math.max(...refused) : null;
  // Nothing under R accepted but something refused: R in cash is a forced accept, so R is the upper anchor.
  const lo = lo0 ?? (R && hi !== null ? R : null);
  const valueTop = valueRangeTop(t.value_text);

  let next2A: number | null = null;
  let floorFound = false;
  if (lo !== null && R) {
    if (hi === null) {
      // Nothing refused yet. Jump to the top of his value range if that's under what they've taken
      // (Cabrera: 95% accepted, floor 6%); otherwise double the gap below R.
      next2A = valueTop && valueTop < lo * 0.95 ? nice(valueTop) : nice(Math.max(R - 2 * (R - lo), lo / 2));
      if (next2A >= lo) next2A = null;
    } else {
      const mid = nice((lo + hi) / 2);
      if (mid <= hi || mid >= lo) floorFound = true;
      else next2A = mid;
    }
  }

  const atR = offers.filter((o) => o.answer === "accepted" && R && o.upfront + o.instalments + o.addons >= R * 0.995);
  const ups = atR.filter((o) => o.instalments > 0 || o.addons > 0).map((o) => o.upfront / R!);
  const adds = atR.filter((o) => o.addons > 0).map((o) => o.addons / R!);

  return {
    test1,
    roomUnder,
    roomStructure,
    C: lo0 ?? (floorFound ? lo : null),
    cRatio: (lo0 ?? (floorFound ? lo : null)) !== null && R ? (lo0 ?? lo)! / R : null,
    minUpfrontShare: ups.length ? Math.min(...ups) : null,
    maxAddonShare: adds.length ? Math.max(...adds) : null,
    next2A,
    floorFound,
    test1Done: TEST1_STEPS.every((s) => test1[s] && test1[s]!.room !== "unknown"),
  };
}

/** "£62M–£102M" → 102M. The last money figure in the value text, or null. */
export function valueRangeTop(text: string): number | null {
  const all = text.match(/[\d.]+\s*[kKmM]?/g);
  if (!all) return null;
  const n = parseMoney(all[all.length - 1]);
  return n && n > 0 ? n : null;
}

export interface ClauseOverall {
  players: number;
  test1Done: number;
  roomUnder: number;
  roomStructure: number;
  noRoomAtAll: number;
  medianCRatio: number | null;
}

export function summariseClauseTest(rows: { s: ClausePlayerSummary }[]): ClauseOverall {
  const done = rows.filter((r) => r.s.test1Done);
  const has = (r: Room | null) => r === "room" || r === "partial";
  const ratios = rows.map((r) => r.s.cRatio).filter((x): x is number => x !== null);
  return {
    players: rows.length,
    test1Done: done.length,
    roomUnder: done.filter((r) => has(r.s.roomUnder)).length,
    roomStructure: done.filter((r) => has(r.s.roomStructure)).length,
    noRoomAtAll: done.filter((r) => !has(r.s.roomUnder) && !has(r.s.roomStructure)).length,
    medianCRatio: ratios.length ? median(ratios) : null,
  };
}
