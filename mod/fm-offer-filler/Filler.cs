using System;
using System.Collections.Generic;
using System.Linq;
using SI.Core;

namespace FmOfferFiller;

/// Fills the offer by replaying the calls the event logger recorded when the offer was built by hand:
///   fee      UpdateChannelData on the cash clause's CCsv channel, {ptvl=amount qvJ6="£140K"}
///   clause   SendEvent 122 on the edit session, {ptvl=type code qvJ6=label}; FM answers with a new clause reference
///   primary  SendEvent 124 on that clause (instalment count, sell-on %)
///   threshold SendEvent 126 on that clause (games, goals)
///   amount   UpdateChannelData on that clause's CCsv channel
/// Fee first, then clauses. One call per frame. Never presses Make Offer.
internal class Filler
{
    public bool Finished;
    public string Result = "";

    readonly List<(string name, Func<bool> run)> steps = new();
    int index, waited;

    const uint Cash = 1667330920;        // 'cash'
    const uint Instalments = 1231958322; // 'In12', instalments (12 monthly)
    const uint LeagueApps = 1717660739;  // 'falC'
    const uint IntlApps = 1717659971;    // 'faiC'
    const uint LeagueGoals = 1717659459; // 'fagC'
    const uint SellOn = 1853059184;      // percentage of profit from next sale
    const uint PerApp = 1718643779;      // per league appearance (from the logger CSVs)
    // Instalments (6 monthly) is 1231959661; not used, Deal Maker bids are 12-monthly.

    static readonly Dictionary<uint, string> Labels = new()
    {
        [Instalments] = "Instalments (12 monthly)",
        [LeagueApps] = "After League Appearances",
        [IntlApps] = "After International Appearances",
        [LeagueGoals] = "Minimum League Goals",
        [SellOn] = "Percentage Of Profit From Next Sale",
        [PerApp] = "Per League Appearance",
    };

    static readonly Dictionary<string, string> Defaults = new()
    {
        ["fee"] = "System.Int64", ["e122"] = "System.UInt32", ["e124"] = "System.Int32", ["e126"] = "System.Int32",
    };

    /// Null and a reason if the bid can't be filled exactly as given.
    internal static Filler Plan(Bid bid, bool full, List<string> screen, out string error)
    {
        error = null;
        var f = new Filler();
        var toes = State.CurrentToes;
        if (State.Game == null || State.EditSession == null || toes < 0) { error = "Reopen the offer first."; return null; }

        // Every value kind we will send must have been seen from FM first (unless switched off).
        var need = new List<string> { "fee" };
        if (full)
        {
            if (bid.InstalmentTotal > 0 || bid.AddOns.Count > 0 || bid.SellOnPct > 0) need.Add("e122");
            if (bid.InstalmentTotal > 0 || bid.SellOnPct > 0) need.Add("e124");
            if (bid.AddOns.Count > 0) need.Add("e126");
        }
        if (Plugin.RequireLearnedTypes.Value)
        {
            var missing = need.Where(s => !State.Types.ContainsKey(s)).ToList();
            if (missing.Count > 0)
            {
                error = "First, by hand: " +
                        string.Join(", ", missing.Select(s => s switch
                        {
                            "fee" => "pick a fee from the dropdown once",
                            "e122" => "add any clause",
                            "e124" => "set instalments or sell-on %",
                            _ => "set a clause's games",
                        })) + ".";
                return null;
            }
        }

        f.Add("fee", () => f.WriteMoney(State.Find(toes, Cash), bid.Fee, "fee"));
        if (!full)
        {
            f.Result = $"Fee set to {Ui.Money(bid.Fee)}. Check it.";
            return f;
        }

        // Full fill: everything must be fillable before anything is sent.
        foreach (var a in bid.AddOns)
            if (a.Kind == "perApp")
            {
                // amount is the TOTAL (per game x games); FM's box takes the per-game fee. Use the bid's own
                // perGame (already on FM's steps); without it, only accept an exact split, never round here.
                if (a.Threshold <= 0) { error = "Per-app add-on has no games."; return null; }
                if (a.PerGame <= 0 && a.Amount % a.Threshold == 0) a.PerGame = a.Amount / a.Threshold;
                if (a.PerGame <= 0) { error = "Per-app add-on has no per-game fee."; return null; }
                if (a.PerGame * a.Threshold != a.Amount) { error = "Per-app fee x games doesn't match total."; return null; }
            }
            else if (a.Kind != "perApp" && a.Kind != "apps" && a.Kind != "goals" && a.Kind != "intl") { error = $"Unknown add-on kind '{a.Kind}'."; return null; }
        if (bid.InstalmentTotal > 0 && (bid.InstalmentMonths <= 0 || bid.InstalmentMonths % 12 != 0))
        { error = $"{bid.InstalmentMonths}-month instalments don't fit FM."; return null; }
        var existing = Labels.Values.Append("Instalments").Append("Per League Appearance").Distinct().Where(l => screen.Any(t => t.StartsWith(l, StringComparison.OrdinalIgnoreCase))).ToList();
        if (existing.Count > 0) { error = "Remove existing clauses first."; return null; }

        if (bid.InstalmentTotal > 0)
        {
            var count = bid.InstalmentMonths / 12;
            f.AddClause(toes, Instalments,
                primary: (count, $"{count} Instalments ({Ui.Money(bid.InstalmentTotal / count)} each)"),
                threshold: null, amount: bid.InstalmentTotal);
        }
        foreach (var a in bid.AddOns)
        {
            if (a.Kind == "perApp")
            {
                // Unverified shape: games via 126 like the other add-ons, and the money box holds the
                // per-game fee (FM's box allows 1K-1M a game). Check against the logger CSV.
                f.AddClause(toes, PerApp, primary: null, threshold: (a.Threshold, $"{a.Threshold} games"), amount: a.PerGame);
                continue;
            }
            var (code, unit) = a.Kind switch { "apps" => (LeagueApps, "games"), "goals" => (LeagueGoals, "goals"), _ => (IntlApps, "games") };
            f.AddClause(toes, code, primary: null, threshold: (a.Threshold, $"{a.Threshold} {unit}"), amount: a.Amount);
        }
        var lockNote = "";
        if (bid.SellOnPct > 0)
        {
            var sellOn = f.AddClause(toes, SellOn, primary: (bid.SellOnPct, $"{bid.SellOnPct}%"), threshold: null, amount: 0);
            if (Plugin.LockSellOn.Value)
            {
                if (State.Types.ContainsKey("e121"))
                    f.Add("lock sell-on", () => { Send(121, Checked(sellOn()), Raw("e121", Plugin.SellOnLockValue.Value)); return true; });
                else
                    lockNote = " Lock sell-on by hand (not learned yet).";
            }
        }

        f.Result = "Bid filled. Check every line." + lockNote;
        return f;
    }

    void Add(string name, Func<bool> run) => steps.Add((name, run));

    /// Add a clause, wait for FM's new clause reference, then set its values.
    Func<ClauseInfo> AddClause(long toes, uint code, (long v, string text)? primary, (long v, string text)? threshold, long amount)
    {
        var label = Labels[code];
        long sentAt = 0;
        ClauseInfo clause = null;
        Add($"add {label}", () =>
        {
            sentAt = State.Seq;
            Send(122, State.EditSession, Value("e122", code, label));
            return true;
        });
        Add($"wait for {label}", () =>
        {
            var c = State.Find(toes, code);
            if (c == null || c.Seq <= sentAt) return Wait($"FM didn't add {label}");
            clause = c;
            return true;
        });
        if (primary is { } p)
            Add($"{label} value", () => { Send(124, Checked(clause), Value("e124", p.v, p.text)); return true; });
        if (threshold is { } t)
            Add($"{label} threshold", () => { Send(126, Checked(clause), Value("e126", t.v, t.text)); return true; });
        if (amount > 0)
            Add($"{label} amount", () =>
            {
                if (clause.CcsvKey == 0 || !State.KeyOwner.TryGetValue(clause.CcsvKey, out var o) || o != clause)
                    return Wait($"no money box for {label}");
                return WriteMoney(clause, amount, label);
            });
        return () => clause;
    }

    internal void Step()
    {
        if (Finished) return;
        if (index >= steps.Count) { Finished = true; return; }
        var (name, run) = steps[index];
        if (run())
        {
            Plugin.L.LogInfo($"Fill step done: {name}");
            index++;
            waited = 0;
            if (index >= steps.Count) Finished = true;
        }
    }

    /// Keep waiting this frame; give up after WaitFrames.
    bool Wait(string why)
    {
        if (++waited < Plugin.WaitFrames.Value) return false;
        Finished = true;
        Result = $"Stopped: {why}. Part filled.";
        index = steps.Count;
        return false;
    }

    bool WriteMoney(ClauseInfo c, long amount, string what)
    {
        if (c == null || c.CcsvKey == 0 || !State.KeyOwner.TryGetValue(c.CcsvKey, out var owner) || owner != c)
            return Wait($"couldn't find the {what} box");
        Checked(c);
        var action = new FM.GamePlugin.ChannelAction(new SI.Bindable.Bindings.Key(c.CcsvKey),
            FM.GamePlugin.ChannelActionMode.UpdateChannelData,
            State.AdditionalKey.TryGetValue(c.CcsvKey, out var ak) ? ak : 0);
        var v = Value("fee", amount, Ui.Money(amount));
        Plugin.L.LogInfo($"UpdateChannelData key={action.key} additionalKey={action.additionalKey} {Plugin.Code(c.Clsi)} = {amount}");
        State.Busy++;
        try { State.Game.UpdateChannelData(action, v); }
        finally { State.Busy--; }
        return true;
    }

    static void Send(uint ev, SI.Interop.InteropReference to, TypedValue v)
    {
        Plugin.L.LogInfo($"SendEvent {ev} to {Plugin.RefType(to)} {Plugin.RefId(to)}");
        State.Busy++;
        try { State.Game.SendEvent(ev, to, v); }
        finally { State.Busy--; }
    }

    /// The clause's reference, refusing if FM has reused the object for something else since.
    static SI.Interop.InteropReference Checked(ClauseInfo c)
    {
        var now = Plugin.RefId(c.Ref);
        if (now != c.RefId) throw new InvalidOperationException($"Clause reference changed ({c.RefId} -> {now})");
        return c.Ref;
    }

    /// A bare number (no record), in the type FM used for this event.
    static TypedValue Raw(string slot, long v)
    {
        var type = State.Types[slot];
        return type.StartsWith("SI.Core.DynamicNumber") ? Dynamic(type, v) : type switch
        {
            "System.Int32" => TypedValue.Create(checked((int)v)),
            "System.Int64" => TypedValue.Create(v),
            "System.UInt32" => TypedValue.Create(checked((uint)v)),
            "System.Byte" => TypedValue.Create(checked((byte)v)),
            _ => throw new InvalidOperationException($"Don't know how to send {slot} as {type}"),
        };
    }

    /// FM27's own number box: a DynamicNumber of the same kind FM used, boxed into a TypedValue.
    static TypedValue Dynamic(string type, long v)
    {
        var kind = type.Contains(':') ? type.Substring(type.IndexOf(':') + 1) : "";
        if (kind == "") kind = "SignedWhole";
        var dn = new DynamicNumber();
        switch (kind)
        {
            case "SignedWhole": dn.Set(v); break;
            case "UnsignedWhole": dn.Set(checked((ulong)v)); break;
            case "FloatingPoint": dn.Set((double)v); break;
            default: throw new InvalidOperationException($"Don't know DynamicNumber kind '{kind}'");
        }
        var tv = TypedValue.CreateFromBoxed(dn.BoxIl2CppObject());
        var made = tv?.DataType?.FullName ?? "null";
        if (made != "SI.Core.DynamicNumber") throw new InvalidOperationException($"Built a {made}, not a DynamicNumber");
        Plugin.L.LogInfo($"Built DynamicNumber {kind} {v} -> {Plugin.Safe(() => tv.AsString())}");
        return tv;
    }

    /// {ptvl=v qvJ6=text}, with ptvl in the number type FM itself used for this kind of value.
    static TypedValue Value(string slot, long v, string text)
    {
        var type = State.Types.TryGetValue(slot, out var t) ? t : Defaults[slot];
        TypedValue n = type.StartsWith("SI.Core.DynamicNumber") ? Dynamic(type, v) : type switch
        {
            "System.Int64" => TypedValue.Create(v),
            "System.Int32" => TypedValue.Create(checked((int)v)),
            "System.UInt32" => TypedValue.Create(checked((uint)v)),
            "System.UInt64" => TypedValue.Create(checked((ulong)v)),
            "System.Double" => TypedValue.Create((double)v),
            "System.Single" => TypedValue.Create((float)v),
            "System.Int16" => TypedValue.Create(checked((short)v)),
            _ => throw new InvalidOperationException($"Don't know how to send {slot} as {type}"),
        };
        var rec = new Record();
        rec.Add(Plugin.FourCC("ptvl"), n);
        rec.Add(Plugin.FourCC("qvJ6"), TypedValue.Create(text));
        var tv = TypedValue.CreateFromBoxed(rec);
        var made = tv?.DataType?.Name ?? "null";
        if (made != "Record") throw new InvalidOperationException($"Built a {made}, not a Record");
        return tv;
    }
}
