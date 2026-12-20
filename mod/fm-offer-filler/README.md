# FM Offer Filler (prototype)

Adds a **Use tool's bid** button next to **Make Offer** on FM27's transfer offer screen. You press
**Copy bid** on an offer card in Deal Maker (Evaluate page or player page). Then the button in FM reads
that JSON from the clipboard and fills the offer. You always press Make Offer yourself.

This plugin is separate from `fm-event-logger`, which it doesn't change. Keep the logger installed while
testing, because its CSV shows every call this plugin makes.

## Install

```
dotnet build -c Release
copy bin\Release\FmOfferFiller.dll "<FM27>\BepInEx\plugins\FmOfferFiller\"
```

On first launch FM writes `BepInEx\config\fmdealmodel.offerfiller.cfg`. It starts with everything off.

| Setting | Default | Meaning |
|---|---|---|
| `General.Enabled` | false | Master switch. While it is false, nothing is hooked or added. |
| `General.Mode` | LogOnly | `LogOnly`: the click logs the clipboard and checks the bid. `Fee`: also sets the fee. `Full`: fee, then instalments, add-ons and sell-on. |
| `Safety.ThrowawaySave` | false | Filling only happens while this is true. **Only set it with a throwaway save loaded, never the shared online men's save.** |
| `Safety.RequireLearnedTypes` | true | The plugin sends a kind of value only after FM has sent one like it this session, so it copies FM's own number types (see below). |
| `Debug.DumpPanel` | true | Logs the offer panel's elements once per offer. |
| `Debug.RecheckFrames` | 30 | Re-checks the button every N frames, because FM resets styles. |
| `Debug.WaitFrames` | 180 | How long to wait for FM to answer an added clause. |

The feature turns itself off after 3 errors, which covers frame steps and clicks. Restart FM to turn it back on.

## How it works

1. **Hooks** (Harmony prefixes, record only): `OpenChannels` and `PerformChannelActions` record the
   offer's edit session reference. They also record each clause reference (TOES, Clsi) and its money box's
   `CCsv` channel key. `SendEvent` (122/124/126) and `UpdateChannelData` (CCsv) record which number type
   FM uses for `ptvl`.
2. **Frame step** (`Driver.Update`, never inside a hook): after `OpenChannels` fires for
   `TransferOfferEditSessionReference`, it finds the panel by climbing from "Current Offer" until it holds
   "Base Details" and "Current Transfer Budget Cost". It logs the panel tree, then inserts its own purple block, sized from Make Offer's resolved height, padding and font,
   (button + message) **before and outside** FM's Make Offer widget. FM's Make Offer is a clickable
   `BindingExpect.speakto-widget-hover-cursor` wrapper, and the first build put our button inside it, so clicks
   submitted the offer. The plugin now climbs to the outermost clickable wrapper and inserts beside it, with a 40px
   gap. It also stops pointer and click events on its own elements from bubbling up to FM. The block is checked
   again every N frames and removed when the panel goes away.
3. **Click**: reads `GUIUtility.systemCopyBuffer` and parses it with System.Text.Json. Nothing is filled if:
   - the JSON doesn't parse, or `fmdm` is missing;
   - the `player` doesn't match the "(Name)" in the offer header (case, spacing and accents are ignored);
   - the mode is LogOnly;
   - ThrowawaySave is off.
4. **Fill**: one call per frame, fee first.
   - **Fee**: `UpdateChannelData(ChannelAction(cash CCsv key, UpdateChannelData, additionalKey), {ptvl=fee qvJ6="£140K"})`.
     The additionalKey is the last one FM itself used on that key, or 0 if FM hasn't used one yet.
   - **Each clause**: first `SendEvent 122` on the edit session with `{ptvl=code qvJ6=label}`. Then it waits
     for FM's new clause reference. Then `124` (instalment count or sell-on %), `126` (games or goals), and
     a CCsv write for the amount.
   - Clause codes: `In12`, `falC`, `faiC`, `fagC`, `1853059184` (sell-on).
   - Instalments: the count is months ÷ 12, because FM's clause is "Instalments (12 monthly)". So 24 months
     becomes 2 instalments, matching what the logger saw.

Full mode refuses the whole bid, and fills nothing, if any of these is true:
- it has a Per League Appearance add-on (its code isn't captured yet);
- the instalment months don't divide by 12;
- the offer already shows any clauses.

## Test plan (throwaway save)

1. **Button + clipboard.** Set `Enabled = true`. Leave Mode on LogOnly. Open an offer.
   - Check: the button appears next to Make Offer.
   - Check: the log shows `--- offer panel ---` and `--- Make Offer row ---`.
   - Press Copy bid in Deal Maker, then the button. Check: the log shows `Clipboard: {...}` and `Bid: ...`,
     and the message says "Read …'s bid".
   - Copy some other text and click again. Check: it says "not JSON".
   - Copy a bid for a different player. Check: it says "this offer is for …".
2. **Fee.** Load a throwaway save. Set `ThrowawaySave = true` and `Mode = Fee`. Type any fee by hand once
   (the log says `Learned: FM sends fee values as System.…`). Then click the button. Check: the fee box shows
   the bid's fee, and the logger CSV has a `CCsv` channel line with that value on Clsi 1667330920.
3. **Full.** Set `Mode = Full`. Add one clause by hand, set its games, and set a sell-on % so all three
   types are learned. Then remove those clauses and click the button.

## Status

The plugin compiles against FM27's interop. **It has not been run in game yet.** Every step above still
needs testing; record what works here.

| Step | Status |
|---|---|
| Panel found + tree logged | works |
| Button inserted, clicks, removed when panel closes | works, but v1 sat inside Make Offer (clicks submitted the offer); moved outside, retest pending |
| Clipboard read + JSON checks | works in game (bad JSON and wrong player refused) |
| Fee fill | **works** (2026-12-20, throwaway save): £60K → £120K. Values are `SI.Core.DynamicNumber:SignedWhole`, saved in `fmdealmodel.offerfiller.types.txt`. Typing a fee only fires event 73 (validate), so learning needs the dropdown or +/- |
| Existing-clause guard | **works** (refuses with "Remove existing clauses first") |
| Clause add / primary / threshold / amount | **works** (2026-12-20, Nildén Opening bid: In12 2 × £45K, 50 games £84K, 10 caps £45.5K, sell-on 15%). FM's footer total is the sum rounded to FM's money steps (£339.5K shows as £350K) |
| Sell-on lock (event 121, value 2) | **works**: 2 = locked, 0 = unlocked (bare DynamicNumber, learned from one padlock click) |
| Per League Appearance | code 1718643779. FM's own calls captured and match the plugin (126 `{ptvl=40 qvJ6=40 games}`, then a CCsv write of the per-game fee). Full fill with a per-app bid still untested |
