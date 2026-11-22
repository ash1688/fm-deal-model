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
pres.title = "DOF vs Deal Model: DOF results";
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
    { text: { text: "DOF vs Deal Model · DOF results", options: { x: 0.5, y: 5.2, w: 6, h: 0.3, fontSize: 10, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 9.0, y: 5.2, w: 0.5, h: 0.3, fontSize: 10, color: C.accent5, align: "right" },
});

const TITLE = "Title only";

// 1. Title
pres.addSection({ title: "Results" });
let s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Results" });
s.addText("DOF vs Deal Model", { placeholder: "title" });
s.addText("Part 1: what the Director of Football paid · 20 transfers across the men's and women's saves · 22 Nov 2026", { placeholder: "body" });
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
  ["Budget", "Transfer budgets were £43.3M (men's) and £200K (women's); 6 of 10 up-front fees in each save were above that. FM let the offers go through, so the model's bids should be sent the same way."],
];
flags.forEach(([h, b], i) => {
  const y = 1.15 + i * 1.3;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.5, y, w: 9, h: 1.15, rectRadius: 0.1, fill: { color: C.background2 }, line: { type: "none" }, objectName: `flag-card-${i + 1}` });
  s.addText([{ text: h, options: { bold: true, fontSize: 16, color: C.text1, breakLine: true } }, { text: b, options: { fontSize: 14, color: C.text2 } }], { x: 0.75, y: y + 0.1, w: 8.5, h: 0.95, margin: 0, valign: "top", isTextBox: true, objectName: `flag-text-${i + 1}` });
});

// 8. Next
s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Results" });
s.addText("Next: the model's offers", { placeholder: "title" });
s.addText("Reload the save from before these bids, send the model's target for the same 20 players, and compare guaranteed cash on the deals both sides closed.", { placeholder: "body" });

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

(async () => {
  await pres.writeFile({ fileName: OUT });
  const applyPath = process.argv[2];
  if (applyPath) await require(applyPath).applyTheme(OUT, THEME);
  console.log("wrote", OUT);
  console.log(JSON.stringify({ outright, countered, bad, menG: sum(men.map((r) => r.guaranteed)), womenG: sum(women.map((r) => r.guaranteed)), menMed: median(men.map((r) => r.gPct)), womenMed: median(women.map((r) => r.gPct)) }));
})();
