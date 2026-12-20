# FM Deal Maker

**Website: [ash1688.github.io/fm-deal-model](https://ash1688.github.io/fm-deal-model/)**: what it does, how to get started, and the optional FM27 mods.

Brighton-style transfer valuation and deal structuring for Football Manager. Feed it a player and it estimates what the selling AI will want, then builds opening, target and walk-away offers out of up-front cash, instalments, add-on clauses and sell-on. Every bid you log is saved with a full snapshot, so over time the model calibrates itself to your save and suggests changes to its own multipliers.

It runs on your own machine. Nothing leaves it unless you turn on AI screenshot reading, and then only the screenshots you paste go to the provider you chose.

Free and open source under the [MIT licence](LICENSE). The repository is called `fm-deal-model`; the app calls itself FM Deal Maker.

## Run it

You need [Node.js](https://nodejs.org) (the LTS version is fine, 20 or newer). Then:

**Windows:** download or clone this folder and double-click `run.cmd`. The first run installs and builds, which takes a minute or two. After that it starts in a few seconds and opens http://localhost:3000 in your browser. Keep the window open while you use the app.

**macOS / Linux:**

```bash
./run.sh
```

**By hand**, if you'd rather:

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

To use a different port, set `PORT` before running the script (`set PORT=3100` on Windows, `PORT=3100 ./run.sh` elsewhere).

**Updating:** pull or download the new version over the top and run it again. The run scripts rebuild automatically when the source has changed.

**Developing:** `npm run dev` for hot reload on http://localhost:3000, `npm run typecheck` for a type check.

## Your data

Each FM save has its own database, chosen with the "Save" picker in the nav. The women's save lives at `data/fm.db` and the men's at `data/fm-mens.db`, created on first run. Back a save up by copying its file. Settings, saved players, the bid log and the calibration all live in there. Set `FM_DB_PATH` or `FM_MENS_DB_PATH` to keep a database somewhere else.

## Pages

| Page | What it does |
|---|---|
| **Evaluate** | Four screenshot slots (Profile, Career apps & rating, Eligibility, Agent talks). Each one is read with its own prompt and merged into the form, or you type the player in by hand. The **Recent** button shows your newest Steam and Snipping Tool screenshots, so you can pick them without opening Explorer. A profile read also estimates the player's current ability (CA) from their attributes. Edit anything, and the price and deal update as you type. Log a bid straight from an offer card. |
| **Players** | Saved players with current prices and their last bid outcome. Paste the club's counter and get told whether to take it, meet halfway or walk. |
| **Bid log** | Every bid you've logged and how it went. |
| **Insights** | Calibration per league, acceptance rate per tier, suggested multiplier changes with one-click Apply, and an optional AI review of the whole log. |
| **CA model** | The current-ability estimate behind Evaluate: how accurate it is for each position, bulk reading of profiles, and labelling many players at once from a player-database screenshot with the CA column showing. It starts from a published weight table and learns FM's own weights from every real CA you give it. |
| **DOF evaluate** | Record your Director of Football's suggested bid for a saved player and the club's answer. Save the game, send the DOF's bid, note the reply, then reload and bid the model's way from Evaluate. DOF bids are kept apart from the bid log, so they never move calibration or prices. |
| **DOF test** | Puts each DOF bid next to the model's bid for the same player, to see which one pays less for deals that close, and gives a verdict. Results from the first run (sealed A/B pairs) are kept below. |
| **Clause test** | An experiment on release clauses in a men's save (La Liga). Test 1 asks whether a club will take anything under the clause (95% in cash, half in instalments, or 20% in add-ons). Test 2 finds how much room there is. Nothing here goes in the bid log. |
| **Settings** | AI provider, deal assumptions and the raw pricing multipliers. |

## AI screenshot reading (optional)

The pricing never uses AI. AI does two jobs only: reading FM screenshots into the form, which needs a vision model, and the optional review of your bid log. Without it you type the player's details in yourself and everything else works the same.

Pick a provider on the Settings page:

- **Anthropic (Claude):** copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`. The default model is Claude Sonnet 5.5; a full four-screenshot read costs a few pence. Claude Max, Ultra and Team subscribers get monthly API credits that more than cover it. Restart the app after editing `.env.local`.
- **Local, free, offline:** any server that speaks the OpenAI `/v1/chat/completions` API with a vision model.
  - Ollama: `ollama pull qwen2.5vl`, base URL `http://localhost:11434/v1`
  - LM Studio: load a vision model and start the server, base URL `http://localhost:1234/v1`
  - llama.cpp server, vLLM and OpenRouter work the same way.

Keys live in `.env.local`, never in the database, and that file is ignored by git.

To add a different kind of backend, implement `AIProvider` (`complete` and `vision`) in `lib/ai/` and register it in `lib/ai/index.ts`.

## Use your Claude subscription instead (MCP)

No API key or credits? Connect the app to Claude Desktop or Claude Code, and the screenshot reading runs on your Pro or Max subscription instead. Cursor, LM Studio and any other app that supports local MCP servers work the same way.

It runs entirely on your computer. The chat app starts a small server from `mcp/server.mjs`, and that server talks to FM Deal Maker on localhost. Nothing to host and no key needed.

1. Start FM Deal Maker as usual (`run.cmd` / `run.sh`) and leave it running.
2. Run once:
   ```
   npm run mcp:install
   ```
   This adds the server to Claude Desktop's config (the old file is kept as `claude_desktop_config.json.bak`) and prints the one-line command for Claude Code. If the app runs on a port other than 3000, add it: `npm run mcp:install -- --url http://localhost:3001`.
3. Quit Claude Desktop fully (system tray too) and reopen it.

Then, in a chat: *"Read my last 4 FM screenshots, save the player and tell me what to offer."* Or attach the screenshots yourself.

The tools: `reading_guide` (the same reading rules the app's own AI uses, served from `/api/agent/guide`), `recent_screenshots` (the newest shots from your Steam / Windows screenshot folders), `list_players`, `get_player`, `save_player` (creates a player, or merges a later screen into an existing one), `evaluate_player`, `log_bid`, `list_saves` and `switch_save`.

ChatGPT can't use it: its connectors only take a remote HTTPS server, not a local one.

## How the pricing works

All in `lib/engine/` and fully deterministic.

1. **Base:** the midpoint of FM's displayed value range.
2. **Factors:** squad status at the club, contract months left, selling club finances, transfer listed or wants to leave, age and potential gap, form (average rating), and 20+ caps. Each is a multiplier in `ModelConfig`.
3. **Calibration:** a per-league multiplier learned from your bid log. Counters count as exact prices, accepted bids as ceilings, and rejected bids as floors. It needs 3+ bids, and falls back to all leagues.
4. **Club price hint:** if the agent or club says "would accept around £X", the price anchors on that (70% weight by default, tunable).
5. **Band:** the spread widens as scout knowledge drops.
6. **Release clause and loan option:** a release clause at or under the walk-away price becomes the walk-away price, so trigger it rather than negotiate. A clause above the top of the value range is ignored. In the La Liga test, every club with a clause like that sold at its own valuation instead. A loan with an option to buy caps the price at the option fee.
7. **Deal:** the guaranteed share goes up when the selling club is short of money. Add-ons are sized on the assumption that the AI credits them at 50% of face value (`addOnCredit`) and instalments at 90%. Goals clauses only go to midfielders and attackers, because FM has no clean-sheet clause. Defenders and keepers get appearances and caps instead. Appearance thresholds follow the role you'd give the player and the league games per season for the save (22 for the women's save, 38 for the men's, editable in Settings), and every threshold is snapped to the options FM's offer screen actually has (10–50 league appearances, 10–50 league goals, 1/5/10/20 international appearances). A "Max thresholds" tick (on by default) puts the appearance and goal clauses at FM's top option of 50, so they either never trigger or take two seasons or more. An optional per-league-appearance fee (500–5K a game for the first 10–50 games, the sweetener small clubs ask for on youngsters) can be ticked on or off above the offer cards. Sell-on is 15% for squad players and 0% for trading assets.

## How the tuning works

Each logged bid stores the player profile, every factor applied, the offer and the outcome. Insights **re-prices every old bid with the current config**, so changing a multiplier never makes the history stale. It then:

- works out the league calibration
- compares bids that share a factor (for example "Key player") with the rest. If they consistently need more or less, it suggests a new multiplier for that factor.
- checks whether add-on-heavy bids fail more often than cash-heavy ones at the same price, and nudges `addOnCredit` if they do
- reports how close deals closed to the club's price hint

## Files

```
lib/engine/valuation.ts   price model + flags
lib/engine/deal.ts        offer builder (clauses, instalments, sell-on) + FM's clause option lists
lib/engine/calibration.ts bid re-pricing + league calibration
lib/engine/insights.ts    factor suggestions + apply
lib/engine/trial.ts       DOF-vs-model test scoring
lib/caService.ts          CA estimate from attributes, learned per position
lib/steamShots.ts         finds recent Steam / Snipping Tool screenshots
lib/ai/                   provider interface, Anthropic, OpenAI-compatible, prompts
mcp/server.mjs            MCP server for Claude Desktop / Code (wraps the app's HTTP API)
mcp/install.mjs           npm run mcp:install
lib/db.ts                 SQLite schema + queries (one connection per save)
lib/saves.ts              The saves, their database paths and the active one
components/Evaluator.tsx  main form + results
components/SteamPicker.tsx the Recent screenshot picker
scripts/needs-build.cjs   tells run.cmd / run.sh whether to rebuild
```

## Notes

- Built for a women's save first, so the interface says "her". It works just the same for a men's save; use the Save picker.
- This is a hobby tool, not affiliated with Sports Interactive or SEGA. Football Manager is their trademark.
