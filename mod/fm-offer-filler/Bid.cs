using System;
using System.Collections.Generic;
using System.Text.Json;

namespace FmOfferFiller;

/// A Deal Maker bid read from the clipboard. Built by lib/engine/bidJson.ts in the app.
internal class Bid
{
    public string Player = "", Club = "";
    public long Fee;
    public long InstalmentTotal;
    public int InstalmentMonths;
    public readonly List<AddOn> AddOns = new();
    public int SellOnPct;

    internal class AddOn
    {
        public string Kind;
        public int Threshold;
        public long Amount;
        public long PerGame; // perApp only: fee for each league appearance
    }

    /// Null and a reason if the text isn't a usable Deal Maker bid. Never guesses a missing figure.
    internal static Bid Parse(string text, out string error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(text)) { error = "Clipboard empty – Copy bid first."; return null; }
        JsonDocument doc;
        try { doc = JsonDocument.Parse(text.Trim()); }
        catch (JsonException) { error = "Not a Deal Maker bid."; return null; }

        using (doc)
        {
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("fmdm", out var v) || v.ValueKind != JsonValueKind.Number)
            { error = "Not a Deal Maker bid (no fmdm)."; return null; }
            if (v.GetInt32() != 1) { error = $"Unknown Deal Maker bid version {v.GetInt32()}."; return null; }

            var b = new Bid();
            try
            {
                b.Player = r.GetProperty("player").GetString() ?? "";
                b.Club = r.TryGetProperty("club", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : "";
                b.Fee = r.GetProperty("fee").GetInt64();
                if (r.TryGetProperty("instalments", out var ins) && ins.ValueKind == JsonValueKind.Object)
                {
                    b.InstalmentTotal = ins.GetProperty("total").GetInt64();
                    b.InstalmentMonths = ins.GetProperty("months").GetInt32();
                }
                if (r.TryGetProperty("addons", out var adds) && adds.ValueKind == JsonValueKind.Array)
                    foreach (var a in adds.EnumerateArray())
                        b.AddOns.Add(new AddOn
                        {
                            Kind = a.GetProperty("kind").GetString(),
                            Threshold = a.GetProperty("threshold").GetInt32(),
                            Amount = a.GetProperty("amount").GetInt64(),
                            PerGame = a.TryGetProperty("perGame", out var pg) && pg.ValueKind == JsonValueKind.Number ? pg.GetInt64() : 0,
                        });
                b.SellOnPct = r.TryGetProperty("sellOnPct", out var s) && s.ValueKind == JsonValueKind.Number ? s.GetInt32() : 0;
            }
            catch (Exception e) when (e is KeyNotFoundException || e is InvalidOperationException || e is FormatException)
            {
                error = "Bid has a bad or missing figure.";
                return null;
            }

            if (string.IsNullOrWhiteSpace(b.Player)) { error = "Bid has no player name."; return null; }
            if (b.Fee < 0) { error = "Bid has a negative fee."; return null; }
            return b;
        }
    }

    public override string ToString()
    {
        var parts = new List<string> { $"player={Player}", $"club={Club}", $"fee={Fee}" };
        if (InstalmentTotal > 0) parts.Add($"instalments={InstalmentTotal}/{InstalmentMonths}m");
        foreach (var a in AddOns) parts.Add($"{a.Kind}@{a.Threshold}={a.Amount}");
        if (SellOnPct > 0) parts.Add($"sellOn={SellOnPct}%");
        return string.Join(" ", parts);
    }
}
