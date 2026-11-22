// Builds reports/dof-test-results.pptx from reports/dof-results.json.
// Usage: NODE_PATH=<folder with pptxgenjs> node reports/build-dof-deck.js [applyThemePath]
const path = require("path");
const fs = require("fs");
const pptxgen = require("pptxgenjs");

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "dof-results.json"), "utf8")).players;
const OUT = path.join(__dirname, "dof-test-results.pptx");

const THEME = {
  name: "Transfer Window",
  headFontFace: "Calibri",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "16161F", lt1: "FFFFFF", dk2: "2B2D42", lt2: "F1F2F6",
    accent1: "C8102E", accent2: "6C3CE1", accent3: "F2A900", accent4: "2E9E6A", accent5: "8D99AE", accent6: "3A86FF",
    hlink: "6C3CE1", folHlink: "8D99AE",
  },
};
const HEX = THEME.colors;

// ---------- numbers ----------
const money = (n) => {
  if (n >= 1e6) return "£" + (+(n / 1e6).toFixed(2)).toString() + "M";
  if (n >= 1e3) return "£" + (+(n / 1e3).toFixed(1)).toString() + "K";
  return "£" + n;
};
const sum = (a) => a.reduce((x, y) => x + y, 0);
const rows = DATA.map((p) => {
  const addonTotal = sum(p.addons.map((a) => a[1]));
  const guaranteed = p.upfront + p.instalments;
  const mid = (p.fmLow + p.fmHigh) / 2;
  return { ...p, addonTotal, guaranteed, headline: guaranteed + addonTotal, mid, gPct: guaranteed / mid };
});
const men = rows.filter((r) => r.save === "mens");
const women = rows.filter((r) => r.save === "women");
const RESULT = { accepted: "Accepted", countered: "Countered", "rejected-then-countered": "Rejected, then countered" };
const outright = rows.filter((r) => r.result === "accepted").length;
const countered = rows.length - outright;
const bad = rows.filter((r) => r.tone === "bad").length;
const pct = (x) => Math.round(x * 100) + "%";
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------- deck ----------
const pres = new pptxgen();
pres.layout = "LAYOUT_16x9"; // 10 x 5.625
pres.title = "DOF vs Deal Model";
pres.author = "FM Deal Model";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;

pres.defineSlideMaster({
  title: "Dark title",
  background: { color: C.text1 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 1.6, w: 8.8, h: 1.2, fontSize: 44, bold: true, color: C.background1, valign: "bottom", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.6, y: 2.95, w: 8.8, h: 1.2, fontSize: 18, color: C.accent5, valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "Title only",
  background: { color: C.background1 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.5, y: 0.3, w: 9, h: 0.7, fontSize: 30, bold: true, color: C.text1, valign: "middle", margin: 0 }, text: "" } },
    { text: { text: "DOF vs Deal Model", options: { x: 0.5, y: 5.2, w: 6, h: 0.3, fontSize: 10, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 9.0, y: 5.2, w: 0.5, h: 0.3, fontSize: 10, color: C.accent5, align: "right" },
});

const TITLE = "Title only";

// 1. Title
pres.addSection({ title: "Results" });
let s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Results" });
s.addText("DOF vs Deal Model", { placeholder: "title" });
s.addText("Hudson's suggestion against the model's target · 20 transfers across the men's and women's saves · 22 Nov 2026", { placeholder: "body" });
s.addNotes("Hudson's (DOF) suggested offer sent as-is for 20 players, one bid each, counters accepted. The model's offers for the same players come next, from the same save.");

// 2. Headline stats
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Results" });
s.addText("All 20 closed, but the DOF called half overpriced", { placeholder: "title" });
const stats = [
  ["20 / 20", "deals closed", C.accent4],
  [`${outright} · ${countered}`, "accepted outright · countered", C.accent2],
  [`${bad} of 20`, "where the DOF said the price was too high", C.accent1],
];
stats.forEach(([big, small, col], i) => {
  const x = 0.5 + i * 3.05;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.3, w: 2.85, h: 2.0, rectRadius: 0.12, fill: { color: C.background2 }, line: { type: "none" }, objectName: `stat-card-${i + 1}` });
  s.addText(big, { x: x + 0.2, y: 1.45, w: 2.45, h: 1.0, fontSize: 44, bold: true, color: col, margin: 0, isTextBox: true, objectName: `stat-big-${i + 1}` });
  s.addText(small, { x: x + 0.2, y: 2.45, w: 2.45, h: 0.7, fontSize: 14, color: C.text2, margin: 0, valign: "top", isTextBox: true, objectName: `stat-label-${i + 1}` });
});
s.addText(
  [
    { text: "Guaranteed cash paid: ", options: { bold: true } },
    { text: `men's ${money(sum(men.map((r) => r.guaranteed)))} (median ${pct(median(men.map((r) => r.gPct)))} of FM value) · women's ${money(sum(women.map((r) => r.guaranteed)))} (median ${pct(median(women.map((r) => r.gPct)))} of FM value). ` },
    { text: "Guaranteed = up-front fee + instalments; FM value = midpoint of the range FM shows." },
  ],
  { x: 0.5, y: 3.6, w: 9, h: 1.2, fontSize: 14, color: C.text2, margin: 0, valign: "top", isTextBox: true, objectName: "guaranteed-summary" },
);

// 3-4. Tables
function table(list, save) {
  const sl = pres.addSlide({ masterName: TITLE, sectionTitle: "Results" });
  const g = sum(list.map((r) => r.guaranteed));
  sl.addText(`${save}: ${money(g)} guaranteed across 10 deals`, { placeholder: "title" });
  const head = ["Player", "Club", "FM value", "Result", "Guaranteed", "Headline", "vs FM mid"].map((t) => ({
    text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 } },
  }));
  const body = list.map((r) => [
    r.player, r.club, `${money(r.fmLow)}–${money(r.fmHigh)}`, RESULT[r.result], money(r.guaranteed), money(r.headline),
    { text: pct(r.gPct), options: { bold: true, color: r.gPct > 1 ? HEX.accent1 : HEX.accent4 } },
  ]);
  sl.addTable([head, ...body], {
    x: 0.5, y: 1.15, w: 9, colW: [1.75, 1.6, 1.3, 1.55, 0.95, 0.95, 0.9],
    fontSize: 11, fontFace: THEME.bodyFontFace, color: HEX.dk1, rowH: 0.33,
    border: { type: "solid", pt: 0.5, color: "D9DBE3" }, valign: "middle", margin: 0.05, objectName: `${save}-table`,
  });
  sl.addNotes("Guaranteed = up-front fee + instalments. Headline adds every add-on at full value (per-appearance fees counted for all games). vs FM mid = guaranteed / midpoint of FM's value range; red is above it.");
}
table(men, "Men's");
table(women, "Women's");

// 5. Chart
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Results" });
s.addText("Guaranteed cash as a share of FM value", { placeholder: "title" });
const chartOpts = (t, col) => ({
  showTitle: true, title: t, titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
  barDir: "bar", chartColors: [col], showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0%",
  dataLabelFontSize: 10, dataLabelColor: HEX.dk2, dataLabelFontFace: "+mn-lt",
  valAxisHidden: true, valAxisMinVal: 0, valAxisMaxVal: 1.6, valGridLine: { style: "none" }, catGridLine: { style: "none" },
  catAxisLabelColor: HEX.dk2, catAxisLabelFontSize: 10, catAxisLabelFontFace: "+mn-lt", catAxisOrientation: "maxMin",
  showLegend: false,
});
s.addChart(pres.charts.BAR, [{ name: "Men's", labels: men.map((r) => r.player), values: men.map((r) => Math.round(r.gPct * 100) / 100) }], { x: 0.4, y: 1.1, w: 4.5, h: 3.9, ...chartOpts("Men's save", HEX.accent2), objectName: "mens-chart" });
s.addChart(pres.charts.BAR, [{ name: "Women's", labels: women.map((r) => r.player), values: women.map((r) => Math.round(r.gPct * 100) / 100) }], { x: 5.1, y: 1.1, w: 4.5, h: 3.9, ...chartOpts("Women's save", HEX.accent1), objectName: "womens-chart" });
s.addNotes("100% = the midpoint of FM's transfer value range. Tomori (Casciavit) is the stand-out: £14.4M guaranteed against a £10.45M midpoint.");

// 6. Counters
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Results" });
const ctr = rows.filter((r) => r.result !== "accepted");
s.addText("When clubs countered, they asked for add-ons", { placeholder: "title" });
const cards = [
  [`${ctr.length} counters`, `${ctr.filter((r) => r.save === "mens").length} men's, ${ctr.filter((r) => r.save === "women").length} women's. All accepted as they stood.`],
  ["Fee mostly kept", "6 of 8 kept the DOF's up-front fee. Fudalla's and Crosthwaite's went up."],
  ["Clauses added", "50-game thresholds, per-appearance fees, caps and goals clauses."],
];
cards.forEach(([h, b], i) => {
  const y = 1.2 + i * 1.25;
  s.addShape(pres.shapes.OVAL, { x: 0.5, y: y + 0.12, w: 0.55, h: 0.55, fill: { color: [C.accent2, C.accent3, C.accent1][i] }, line: { type: "none" }, objectName: `counter-dot-${i + 1}` });
  s.addText(String(i + 1), { x: 0.5, y: y + 0.12, w: 0.55, h: 0.55, fontSize: 18, bold: true, color: C.background1, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: `counter-num-${i + 1}` });
  s.addText([{ text: h, options: { bold: true, fontSize: 18, color: C.text1, breakLine: true } }, { text: b, options: { fontSize: 14, color: C.text2 } }], { x: 1.3, y, w: 4.0, h: 1.0, margin: 0, valign: "top", isTextBox: true, objectName: `counter-text-${i + 1}` });
});
const ctrRows = [["Player", "Countered to (headline)"].map((t) => ({ text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 } } })), ...ctr.map((r) => [r.player, money(r.headline)])];
s.addTable(ctrRows, { x: 5.7, y: 1.2, w: 3.8, colW: [2.2, 1.6], fontSize: 12, fontFace: THEME.bodyFontFace, color: HEX.dk1, rowH: 0.36, border: { type: "solid", pt: 0.5, color: "D9DBE3" }, margin: 0.06, objectName: "counter-table" });

// 7. Flags
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Results" });
s.addText("Rules and caveats for the model's side", { placeholder: "title" });
const flags = [
  ["Camara and N'Dicka count as closed", "The DOF's bid was turned down first; the same offer sent again drew a counter, which was accepted. Rule for both sides: if the club counters after resending the same offer, accept it and the deal counts as closed."],
  ["Counters hide the DOF's clause figures", "For the 8 countered deals the screenshot shows the club's final terms, so his original clause amounts aren't recorded. Guaranteed cash paid is unaffected."],
  ["Budget", "Transfer budgets were £43.3M (men's) and £200K (women's); 6 of 10 up-front fees in each save were above that. FM let the offers go through, and the model's went in the same way."],
];
flags.forEach(([h, b], i) => {
  const y = 1.15 + i * 1.3;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.5, y, w: 9, h: 1.15, rectRadius: 0.1, fill: { color: C.background2 }, line: { type: "none" }, objectName: `flag-card-${i + 1}` });
  s.addText([{ text: h, options: { bold: true, fontSize: 16, color: C.text1, breakLine: true } }, { text: b, options: { fontSize: 14, color: C.text2 } }], { x: 0.75, y: y + 0.1, w: 8.5, h: 0.95, margin: 0, valign: "top", isTextBox: true, objectName: `flag-text-${i + 1}` });
});

// ---------- Part 2: model vs DOF ----------
const MODEL = JSON.parse(fs.readFileSync(path.join(__dirname, "model-results.json"), "utf8")).players;
const calc = (o) => {
  const addonTotal = sum(o.addons.map((a) => a[1]));
  const guaranteed = o.upfront + o.instalments;
  return { ...o, addonTotal, guaranteed, headline: guaranteed + addonTotal };
};
const pairs = rows.map((d) => ({ d, m: MODEL[d.player] ? calc(MODEL[d.player]) : null }));
const closed = (x) => x && x.result !== "failed";
const pairStats = (save) => {
  const list = pairs.filter((p) => p.d.save === save);
  const done = list.filter((p) => p.m);
  const matched = done.filter((p) => closed(p.m));
  const dG = sum(matched.map((p) => p.d.guaranteed)), mG = sum(matched.map((p) => p.m.guaranteed));
  const dH = sum(matched.map((p) => p.d.headline)), mH = sum(matched.map((p) => p.m.headline));
  return {
    list, done, matched, dG, mG, dH, mH, saved: dG - mG, savedPct: (dG - mG) / dG,
    medianSave: median(matched.map((p) => (p.d.guaranteed - p.m.guaranteed) / p.d.guaranteed)),
    cheaper: matched.filter((p) => p.m.guaranteed < p.d.guaranteed).length,
    modelClosed: matched.length, pending: list.length - done.length,
  };
};
const SM = pairStats("mens"), SW = pairStats("women");
const signed = (n) => (n < 0 ? "−" : "+") + money(Math.abs(n));
const MRESULT = { ...RESULT, failed: "No deal" };

pres.addSection({ title: "Model vs DOF" });
s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Model vs DOF" });
s.addText("Part 2: the model's offers", { placeholder: "title" });
s.addText("Same players, same save reloaded. The model's target, one bid, counters accepted.", { placeholder: "body" });

// Headline
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Model vs DOF" });
s.addText("The model paid less guaranteed cash on most deals", { placeholder: "title" });
const allMatched = SM.matched.length + SW.matched.length;
const cards2 = [
  [`${pct(SM.savedPct)}`, `less guaranteed cash, men's (${money(SM.saved)} on ${SM.matched.length} deals)`, C.accent4],
  [`${pct(SW.savedPct)}`, `less guaranteed cash, women's (${money(SW.saved)} on ${SW.matched.length} deals)`, C.accent4],
  [`${SM.cheaper + SW.cheaper} of ${allMatched}`, "deals where the model paid less up front + instalments", C.accent2],
];
cards2.forEach(([big, small, col], i) => {
  const x = 0.5 + i * 3.05;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.2, w: 2.85, h: 2.0, rectRadius: 0.12, fill: { color: C.background2 }, line: { type: "none" }, objectName: `m-stat-card-${i + 1}` });
  s.addText(big, { x: x + 0.2, y: 1.35, w: 2.45, h: 1.0, fontSize: 44, bold: true, color: col, margin: 0, isTextBox: true, objectName: `m-stat-big-${i + 1}` });
  s.addText(small, { x: x + 0.2, y: 2.35, w: 2.45, h: 0.75, fontSize: 14, color: C.text2, margin: 0, valign: "top", isTextBox: true, objectName: `m-stat-label-${i + 1}` });
});
// A turn-down then a counter on the resent offer counts twice. Camara's mistyped first model attempt is left out.
const pushbacks = (list) => sum(list.filter(Boolean).map((x) => ({ countered: 1, "rejected-then-countered": 2, failed: 1 })[x.result] || 0));
const pendingNote = SM.pending + SW.pending ? ` ${SM.pending + SW.pending} model offer still to come.` : "";
s.addText(
  [
    { text: "Deals closed: ", options: { bold: true } },
    { text: `model ${SM.modelClosed + SW.modelClosed} of ${SM.done.length + SW.done.length}, DOF 20 of 20.${pendingNote} ` },
    { text: "But on headline value the model's deals were bigger: ", options: { bold: true } },
    { text: `clubs added clauses when they countered (men's ${money(SM.mH)} vs ${money(SM.dH)}, women's ${money(SW.mH)} vs ${money(SW.dH)}). ` },
    { text: "Club pushbacks ", options: { bold: true } },
    { text: `(every turn-down and counter): men's DOF ${pushbacks(SM.list.map((p) => p.d))}, model ${pushbacks(SM.list.map((p) => p.m))}; women's DOF ${pushbacks(SW.list.map((p) => p.d))}, model ${pushbacks(SW.list.map((p) => p.m))}. Neither side was spot on.` },
  ],
  { x: 0.5, y: 3.45, w: 9, h: 1.4, fontSize: 14, color: C.text2, margin: 0, valign: "top", isTextBox: true, objectName: "m-summary" },
);
s.addNotes("Guaranteed = up-front fee + instalments, the fair comparison set in the plan. Headline adds every add-on at full value; most will not all trigger. Matched = both sides closed.");

function compareTable(st, save) {
  const sl = pres.addSlide({ masterName: TITLE, sectionTitle: "Model vs DOF" });
  sl.addText(`${save}: ${signed(-st.saved)} guaranteed vs the DOF`, { placeholder: "title" });
  const head = ["Player", "DOF guaranteed", "Model guaranteed", "Difference", "DOF headline", "Model headline", "Model result"].map((t) => ({
    text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 } },
  }));
  const body = st.list.map(({ d, m }) => {
    if (!m) return [d.player, money(d.guaranteed), "to come", "", money(d.headline), "", ""];
    const ok = closed(m);
    const diff = m.guaranteed - d.guaranteed;
    return [
      d.player, money(d.guaranteed), ok ? money(m.guaranteed) : "–",
      ok ? { text: signed(diff), options: { bold: true, color: diff <= 0 ? HEX.accent4 : HEX.accent1 } } : { text: "no deal", options: { color: HEX.accent1 } },
      money(d.headline), ok ? money(m.headline) : "–", MRESULT[m.result],
    ];
  });
  sl.addTable([head, ...body], {
    x: 0.5, y: 1.15, w: 9, colW: [1.75, 1.1, 1.15, 1.05, 1.05, 1.1, 1.8],
    fontSize: 11, fontFace: THEME.bodyFontFace, color: HEX.dk1, rowH: 0.33,
    border: { type: "solid", pt: 0.5, color: "D9DBE3" }, valign: "middle", margin: 0.05, objectName: `${save}-compare`,
  });
  sl.addNotes("Difference = model guaranteed minus DOF guaranteed; green means the model paid less.");
}
compareTable(SM, "Men's");
compareTable(SW, "Women's");

// Chart: saving per player
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Model vs DOF" });
s.addText("Guaranteed saving against the DOF, player by player", { placeholder: "title" });
const savingChart = (st, t, x, name) => {
  const m = st.matched;
  const vals = m.map((p) => Math.round(((p.d.guaranteed - p.m.guaranteed) / p.d.guaranteed) * 100) / 100);
  s.addChart(pres.charts.BAR, [
    { name: "Model cheaper", labels: m.map((p) => p.d.player), values: vals.map((v) => (v > 0 ? v : 0)) },
    { name: "Model dearer", labels: m.map((p) => p.d.player), values: vals.map((v) => (v < 0 ? v : 0)) },
  ], {
    x, y: 1.1, w: 4.5, h: 3.9, barDir: "bar", barGrouping: "stacked", chartColors: [HEX.accent4, HEX.accent1],
    showTitle: true, title: t, titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "ctr", dataLabelFormatCode: "0%;-0%;", dataLabelFontSize: 10, dataLabelColor: HEX.lt1, dataLabelFontFace: "+mn-lt",
    valAxisHidden: true, valAxisMinVal: -0.5, valAxisMaxVal: 0.5, valGridLine: { style: "none" }, catGridLine: { style: "none" },
    catAxisLabelColor: HEX.dk2, catAxisLabelFontSize: 10, catAxisLabelFontFace: "+mn-lt", catAxisOrientation: "maxMin", catAxisLabelPos: "low",
    showLegend: false, objectName: name,
  });
};
savingChart(SM, "Men's save", 0.4, "mens-saving-chart");
savingChart(SW, "Women's save", 5.1, "womens-saving-chart");
s.addNotes("Share of the DOF's guaranteed cash the model saved (green) or overspent (red), on deals both sides closed.");

// What went wrong
s = pres.addSlide({ masterName: TITLE, sectionTitle: "Model vs DOF" });
s.addText("Where the model lost, and what to watch", { placeholder: "title" });
const lessons = [
  ["Low bids drew big counters", "Koné (+£28.5M) and Mitchell (+£8.75M): the model bid well under value, the club countered high, and accepting it cost more than the DOF paid."],
  ["Cheaper fees, bigger add-ons", `Clubs answered the model's low fees with clauses. Camara: £3M less guaranteed than the DOF, but £22M more in add-ons. On headline value the model's matched deals came to ${money(SM.mH)} against ${money(SM.dH)} (men's).`],
  ["Kubo: club agreed, board blocked it", "The accepted counter came to £104M, over his £90M release clause. Counted as closed; the model should cap bids at a known release clause."],
];
lessons.forEach(([h, b], i) => {
  const y = 1.15 + i * 1.3;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.5, y, w: 9, h: 1.15, rectRadius: 0.1, fill: { color: C.background2 }, line: { type: "none" }, objectName: `lesson-card-${i + 1}` });
  s.addText([{ text: h, options: { bold: true, fontSize: 16, color: C.text1, breakLine: true } }, { text: b, options: { fontSize: 14, color: C.text2 } }], { x: 0.75, y: y + 0.1, w: 8.5, h: 0.95, margin: 0, valign: "top", isTextBox: true, objectName: `lesson-text-${i + 1}` });
});
s.addNotes("The model's bids were priced on the Evaluate page with the real bid log's calibration, which moved as each bid was logged, not the frozen test calibration. Per-appearance fees were on, as the DOF test page also prices them.");

// Verdict
const closeOk = 20 - (SM.modelClosed + SW.modelClosed + SM.pending + SW.pending) <= 1;
const medOk = SM.medianSave >= 0.1 && SW.medianSave >= 0.1;
s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Model vs DOF" });
s.addText(closeOk && medOk ? "Verdict: the model passes" : "Verdict: not a pass yet", { placeholder: "title" });
s.addText(
  `Pass mark: close rate within one of the DOF (${closeOk ? "met" : "missed"}) and a 10%+ median saving (men's ${pct(SM.medianSave)}, women's ${pct(SW.medianSave)}). Guaranteed cash only; the model's deals carry more add-ons.`,
  { placeholder: "body" },
);

// Appendix: clause detail
pres.addSection({ title: "Appendix" });
function detail(list, save) {
  const sl = pres.addSlide({ masterName: TITLE, sectionTitle: "Appendix" });
  sl.addText(`${save}: full terms paid`, { placeholder: "title" });
  const head = ["Player", "Up front", "Instalments", "Add-ons", "Sell-on"].map((t) => ({ text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 } } }));
  const body = list.map((r) => [
    r.player, money(r.upfront), r.instalments ? `${money(r.instalments)} (${r.instalmentNote})` : "–",
    r.addons.map((a) => `${money(a[1])} ${a[0].replace(/^£[\d.]+K per/, "per")}`).join("; "),
    (r.sellOn || "–").replace("of profit on next sale", "of profit").replace("of next sale", "next sale"),
  ]);
  sl.addTable([head, ...body], { x: 0.5, y: 1.1, w: 9, colW: [1.5, 0.8, 1.4, 4.2, 1.1], fontSize: 10, fontFace: THEME.bodyFontFace, color: HEX.dk1, rowH: 0.34, border: { type: "solid", pt: 0.5, color: "D9DBE3" }, valign: "middle", margin: 0.04, objectName: `${save}-detail` });
  sl.addNotes("Source: FM offer screens in images/DOF. Per-appearance fees are shown as their total for the games listed.");
}
detail(men, "Men's");
detail(women, "Women's");
const modelRows = (save) => pairs.filter((p) => p.d.save === save && p.m).map((p) => ({ ...p.m, player: p.d.player }));
const short = (l) => l.replace(/^£[\d.]+K? per league app/, "per app").replace("After ", "").replace("league apps", "lg apps").replace("intl apps", "caps").replace("league goals", "goals").replace("Award bonuses (3)", "3 award bonuses");
function detailModel(list, save) {
  const sl = pres.addSlide({ masterName: TITLE, sectionTitle: "Appendix" });
  sl.addText(`${save}: model's final terms`, { placeholder: "title" });
  const head = ["Player", "Up front", "Instalments", "Add-ons", "Result"].map((t) => ({ text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 } } }));
  const body = list.map((r) => [
    r.player, money(r.upfront), `${money(r.instalments)} (${r.instalmentNote})`,
    r.addons.map((a) => `${money(a[1])} ${short(a[0])}`).join("; "), r.result === "rejected-then-countered" ? "Resent, countered" : MRESULT[r.result],
  ]);
  sl.addTable([head, ...body], { x: 0.5, y: 1.1, w: 9, colW: [1.45, 0.75, 1.35, 4.25, 1.2], fontSize: 10, fontFace: THEME.bodyFontFace, color: HEX.dk1, rowH: 0.34, border: { type: "solid", pt: 0.5, color: "D9DBE3" }, valign: "middle", margin: 0.04, objectName: `${save}-model-detail` });
  sl.addNotes("Source: FM offer screens in images/Model. Every model deal also had a 15% sell-on.");
}
detailModel(modelRows("mens"), "Men's");
detailModel(modelRows("women"), "Women's");

(async () => {
  await pres.writeFile({ fileName: OUT });
  const applyPath = process.argv[2];
  if (applyPath) await require(applyPath).applyTheme(OUT, THEME);
  console.log("wrote", OUT);
  console.log(JSON.stringify({ outright, countered, bad, menG: sum(men.map((r) => r.guaranteed)), womenG: sum(women.map((r) => r.guaranteed)), menMed: median(men.map((r) => r.gPct)), womenMed: median(women.map((r) => r.gPct)) }));
})();
