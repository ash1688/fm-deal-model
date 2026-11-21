# FM Deal Model

Brighton-style transfer valuation and deal structuring for Football Manager. Feed it a player and it estimates what the selling AI will want, then builds opening, target and walk-away offers out of up-front cash, instalments, add-on clauses and sell-on. Every bid you log is saved with a full snapshot, so over time the model calibrates itself and suggests changes to its own multipliers.

Next.js 16 + TypeScript + SQLite (one local file, no database server).

## Run it

```bash
npm install
cp .env.example .env.local    # optional – only needed for AI screenshot reading
npm run dev                   # http://localhost:3000
```

Each FM save has its own database, chosen with the "Save" picker in the nav. The women's save is created at `data/fm.db` on first run (set `FM_DB_PATH` to keep it somewhere else); the men's save sits next to it as `data/fm-mens.db` (or `FM_MENS_DB_PATH`). Back a save up by copying its file. The active save is remembered in `data/active-save.json`.

## Pages

| Page | What it does |
|---|---|
| **Evaluate** | Four screenshot slots (Profile, Career apps & rating, Eligibility, Agent talks). Each one is read with its own prompt and merged into the form. Edit anything, and the price and deal update as you type. Log a bid straight from an offer card. |
| **Players** | Saved players with current prices and their last bid outcome. |
| **Shortlist import** | Upload FM's Ctrl+P → Web Page export of a shortlist or search view to get a quick price on every row. |
| **Bid log** | Every bid you've logged and how it went. |
| **Insights** | Calibration per league, acceptance rate per tier, suggested multiplier changes with one-click Apply, and an optional AI review of the whole log. |
| **Settings** | AI provider, deal assumptions and the raw pricing multipliers. |

## How the pricing works

All in `lib/engine/` and fully deterministic. AI is never used for pricing.

1. **Base:** the midpoint of FM's displayed value range.
2. **Factors:** squad status at her club, contract months left, selling club finances, transfer listed or wants to leave, age and potential gap, form (average rating), and 20+ caps. Each is a multiplier in `ModelConfig`.
3. **Calibration:** a per-league multiplier learned from your bid log. Counters count as exact prices, accepted bids as ceilings, and rejected bids as floors. It needs 3+ bids, and falls back to all leagues.
4. **Club price hint:** if the agent or club says "would accept around £X", the price anchors on that (70% weight by default, tunable).
5. **Band:** the spread widens as scout knowledge drops.
6. **Deal:** the guaranteed share goes up when the selling club is short of money. Add-ons are sized on the assumption that the AI credits them at 50% of face value (`addOnCredit`) and instalments at 90%. Goals clauses only go to midfielders and attackers, because FM has no clean-sheet clause. Defenders and keepers get appearances and caps instead. Appearance thresholds follow the role you'd give her and the league games per season for the save (22 for the women's save, 38 for the men's, editable in Settings), and every threshold is snapped to the options FM's offer screen actually has (10–50 league appearances, 10–50 league goals, 1/5/10/20 international appearances). A "Max thresholds" tick (on by default) puts the appearance and goal clauses at FM's top option of 50, so they either never trigger or take two seasons or more. An optional per-league-appearance fee (500–5K a game for her first 10–50 games, the sweetener small clubs ask for on youngsters) can be ticked on or off above the offer cards. Sell-on is 15% for squad players and 0% for trading assets.

## How the tuning works

Each logged bid stores the player profile, every factor applied, the offer and the outcome. Insights **re-prices every old bid with the current config**, so changing a multiplier never makes the history stale. It then:

- works out the league calibration
- compares bids that share a factor (for example "Key player") with the rest. If they consistently need more or less, it suggests a new multiplier for that factor.
- checks whether add-on-heavy bids fail more often than cash-heavy ones at the same price, and nudges `addOnCredit` if they do
- reports how close deals closed to the club's price hint

## Adding a local AI

AI does two jobs: reading screenshots, which needs a vision model, and reviewing the bid log. Pick a provider in Settings:

- **Anthropic:** set `ANTHROPIC_API_KEY` in `.env.local`.
- **OpenAI-compatible:** works with any server that speaks `/v1/chat/completions`.
  - Ollama: `ollama pull qwen2.5vl`, base URL `http://localhost:11434/v1`
  - LM Studio: load a vision model and start the server, base URL `http://localhost:1234/v1`
  - llama.cpp server, vLLM and OpenRouter work the same way.

To add a different kind of backend, implement `AIProvider` (`complete` and `vision`) in `lib/ai/` and register it in `lib/ai/index.ts`.

## Files

```
lib/engine/valuation.ts   price model + flags
lib/engine/deal.ts        offer builder (clauses, instalments, sell-on)
lib/engine/calibration.ts bid re-pricing + league calibration
lib/engine/insights.ts    factor suggestions + apply
lib/ai/                   provider interface, Anthropic, OpenAI-compatible, prompts
lib/import/fmHtml.ts      FM "Print to Web Page" parser
lib/db.ts                 SQLite schema + queries (one connection per save)
lib/saves.ts              The saves, their database paths and the active one
components/Evaluator.tsx  main form + results
```
