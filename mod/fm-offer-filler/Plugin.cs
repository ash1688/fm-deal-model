using System;
using System.Collections.Generic;
using System.Linq;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using FM.GamePlugin;
using HarmonyLib;
using SI.Core;
using SI.Interop;
using Il2CppList = Il2CppSystem.Collections.Generic.List<FM.GamePlugin.ChannelData>;

namespace FmOfferFiller;

/// Prototype: a "Use tool's bid" button on FM27's transfer offer screen.
/// Off unless Enabled = true in BepInEx/config/fmdealmodel.offerfiller.cfg. Filling also needs
/// ThrowawaySave = true and Mode = Fee or Full. You always press Make Offer yourself.
[BepInPlugin(Guid, "FM Offer Filler", "0.1.0")]
public class Plugin : BasePlugin
{
    public const string Guid = "fmdealmodel.offerfiller";

    internal static ManualLogSource L;
    internal static ConfigEntry<bool> Enabled, ThrowawaySave, RequireLearnedTypes, DumpPanel;
    internal static ConfigEntry<string> Mode, Currency;
    internal static ConfigEntry<int> RecheckFrames, WaitFrames, SellOnLockValue;
    internal static ConfigEntry<bool> LockSellOn;

    public override void Load()
    {
        L = Log;
        Enabled = Config.Bind("General", "Enabled", false,
            "Master switch. Off by default: nothing is hooked or added to the game while false.");
        ThrowawaySave = Config.Bind("Safety", "ThrowawaySave", false,
            "Set true only while a throwaway test save is loaded. Never on the shared online men's save. " +
            "While false the button only logs and checks the clipboard; it never fills anything.");
        Mode = Config.Bind("General", "Mode", "LogOnly",
            new ConfigDescription("LogOnly: the button logs and checks the clipboard bid. Fee: also sets the fee. " +
                                  "Full: fee, then instalments, add-ons and sell-on.",
                                  new AcceptableValueList<string>("LogOnly", "Fee", "Full")));
        RequireLearnedTypes = Config.Bind("Safety", "RequireLearnedTypes", true,
            "Only send a value once FM itself has been seen sending that kind of value this session " +
            "(type one fee by hand, add one clause of each kind by hand), so the plugin copies FM's own number types.");
        DumpPanel = Config.Bind("Debug", "DumpPanel", true, "Log the offer panel's elements (names, classes, text) once per offer.");
        Currency = Config.Bind("General", "Currency", "£", "Currency symbol for the display text sent alongside values.");
        RecheckFrames = Config.Bind("Debug", "RecheckFrames", 30, "Re-check the button every N frames (FM resets styles).");
        LockSellOn = Config.Bind("General", "LockSellOn", true,
            "After setting the sell-on %, mark that clause non-negotiable (event 121).");
        SellOnLockValue = Config.Bind("Debug", "SellOnLockValue", 2,
            "Value sent with event 121 to lock the sell-on clause. FM sent 2 by hand 139 times (usually right after setting " +
            "sell-on) and 3 five times; which one means locked is still to confirm in game.");
        WaitFrames = Config.Bind("Debug", "WaitFrames", 180, "How long to wait for FM to answer an added clause before giving up.");

        if (!Enabled.Value)
        {
            Log.LogInfo("FM Offer Filler is off (Enabled = false). Nothing hooked.");
            return;
        }

        State.LoadTypes();
        var h = new Harmony(Guid);
        h.PatchAll(typeof(Hooks));
        foreach (var m in h.GetPatchedMethods())
            Log.LogInfo($"Patched {m.DeclaringType?.Name}.{m.Name}");
        AddComponent<Driver>();
        Log.LogInfo($"FM Offer Filler on. Mode={Mode.Value} ThrowawaySave={ThrowawaySave.Value}");
    }

    // ---- shared helpers -------------------------------------------------------------------

    /// FM property and reference IDs are four-letter codes packed into a uint ('Pers', 'CCsv'...).
    internal static string Code(uint v)
    {
        var b = new[] { (char)(v >> 24), (char)((v >> 16) & 0xFF), (char)((v >> 8) & 0xFF), (char)(v & 0xFF) };
        return b.All(c => c >= 0x20 && c < 0x7F) ? new string(b) : v.ToString();
    }

    internal static uint FourCC(string s) => ((uint)s[0] << 24) | ((uint)s[1] << 16) | ((uint)s[2] << 8) | s[3];

    internal static string RefType(InteropReference r) => r == null ? "" : Safe(() => r.GetIl2CppType().Name);

    internal static string RefId(InteropReference r) => r == null ? "" : Safe(() => r.GetPersistentIdentity());

    /// "1131180905:0,1131180920:-1,..." -> { "Clsi": "1231958322", "Clix": "-1", ... }
    internal static Dictionary<string, string> Parts(string raw)
    {
        var d = new Dictionary<string, string>();
        foreach (var p in raw.Split(','))
        {
            var kv = p.Split(':');
            if (kv.Length != 2) continue;
            var k = uint.TryParse(kv[0], out var u) ? Code(u) : kv[0].Trim();
            d[k] = kv[1].Trim();
        }
        return d;
    }

    internal static string Safe(Func<string> f)
    {
        try { return f() ?? ""; } catch { return ""; }
    }
}

/// One clause of the offer being edited, as FM's screen subscribes to it.
internal class ClauseInfo
{
    public InteropReference Ref;
    public string RefId;
    public long Toes;
    public uint Clsi;
    public int Clix;
    public long Seq;        // when this reference was last seen
    public ulong CcsvKey;   // channel key of its money box (CCsv), 0 if not seen yet
    public long KeySeq;
}

/// What the hooks have learned. Written by the hooks, read by the Driver (both on FM's main thread).
internal static class State
{
    internal static GamePlugin Game;
    internal static InteropReference EditSession;
    internal static string EditSessionId = "";
    internal static volatile bool OfferOpened;
    internal static long CurrentToes = -1;
    internal static long Seq;
    internal static int Busy; // >0 while the filler is calling FM, so hooks know the call is ours

    internal static readonly Dictionary<(long, uint, int), ClauseInfo> Clauses = new();
    internal static readonly Dictionary<ulong, ClauseInfo> KeyOwner = new();
    internal static readonly Dictionary<ulong, ulong> AdditionalKey = new();

    /// Number type FM used for 'ptvl' in each kind of value: "fee" (CCsv), "e122", "e124", "e126".
    internal static readonly Dictionary<string, string> Types = new();

    /// For events whose value is a bare number, not a {ptvl=..} record (121 negotiation lock).
    internal static void LearnRaw(string slot, TypedValue v)
    {
        try
        {
            var t = v?.DataType?.FullName;
            if (string.IsNullOrEmpty(t)) return;
            if (t == "SI.Core.DynamicNumber")
                t += ":" + Plugin.Safe(() => v.Get().Unbox<DynamicNumber>().Kind.ToString());
            Plugin.L.LogInfo($"FM sent {slot} = {Plugin.Safe(() => v.AsString())}");
            if (!Types.TryGetValue(slot, out var old) || old != t)
            {
                Types[slot] = t;
                Plugin.L.LogInfo($"Learned: FM sends {slot} values as {t}");
                SaveTypes();
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"Learn {slot} failed: {e.Message}"); }
    }

    /// Learned types survive restarts: BepInEx/config/fmdealmodel.offerfiller.types.txt, one "slot=type" a line.
    static string TypesFile => System.IO.Path.Combine(BepInEx.Paths.ConfigPath, "fmdealmodel.offerfiller.types.txt");

    internal static void LoadTypes()
    {
        try
        {
            if (!System.IO.File.Exists(TypesFile)) return;
            foreach (var line in System.IO.File.ReadAllLines(TypesFile))
            {
                var i = line.IndexOf('=');
                if (i > 0) Types[line.Substring(0, i).Trim()] = line.Substring(i + 1).Trim();
            }
            Plugin.L.LogInfo("Loaded learned types: " + string.Join(", ", Types.Select(kv => kv.Key + "=" + kv.Value)));
        }
        catch (Exception e) { Plugin.L.LogWarning($"Load types failed: {e.Message}"); }
    }

    static void SaveTypes()
    {
        try { System.IO.File.WriteAllLines(TypesFile, Types.Select(kv => kv.Key + "=" + kv.Value)); }
        catch (Exception e) { Plugin.L.LogWarning($"Save types failed: {e.Message}"); }
    }

    internal static ClauseInfo Find(long toes, uint clsi) =>
        Clauses.Values.Where(c => c.Toes == toes && c.Clsi == clsi).OrderByDescending(c => c.Seq).FirstOrDefault();

    internal static void Learn(string slot, TypedValue v)
    {
        try
        {
            var rec = v?.Get()?.TryCast<Record>();
            if (rec == null) return;
            if (!rec.TryGetValue(Plugin.FourCC("ptvl"), out var p) || p == null) return;
            var t = p.DataType?.FullName;
            if (string.IsNullOrEmpty(t)) return;
            // FM27 sends numbers as a DynamicNumber struct; remember which kind (SignedWhole...) too.
            if (t == "SI.Core.DynamicNumber")
                t += ":" + Plugin.Safe(() => p.Get().Unbox<DynamicNumber>().Kind.ToString());
            if (!Types.TryGetValue(slot, out var old) || old != t)
            {
                Types[slot] = t;
                Plugin.L.LogInfo($"Learned: FM sends {slot} values as {t}");
                SaveTypes();
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"Learn {slot} failed: {e.Message}"); }
    }
}

[HarmonyPatch]
static class Hooks
{
    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.SendEvent),
                  new[] { typeof(uint), typeof(InteropReference), typeof(TypedValue) })]
    [HarmonyPrefix]
    static void SendEvent(GamePlugin __instance, uint __0, InteropReference __1, TypedValue __2)
    {
        try
        {
            State.Game = __instance;
            if (__0 == 122 || __0 == 124 || __0 == 126) State.Learn("e" + __0, __2);
            if (__0 == 121) State.LearnRaw("e121", __2);
        }
        catch (Exception e) { Plugin.L.LogWarning($"SendEvent hook: {e.Message}"); }
    }

    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.OpenChannels))]
    [HarmonyPrefix]
    static void OpenChannels(GamePlugin __instance, InteropReference __0, Il2CppList __1)
    {
        State.Game = __instance;
        Remember(__0, __1);
    }

    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.PerformChannelActions))]
    [HarmonyPrefix]
    static void PerformChannelActions(
        GamePlugin __instance,
        Il2CppSystem.Collections.Generic.List<ChannelAction> __0,
        Il2CppSystem.Collections.Generic.List<Il2CppSystem.ValueTuple<int, TypedValue, InteropReference, Il2CppList>> __1)
    {
        try
        {
            State.Game = __instance;
            if (__1 == null) return;
            for (var i = 0; i < __1.Count; i++)
            {
                var t = __1[i];
                Remember(t.Item3, t.Item4);
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"PerformChannelActions hook: {e.Message}"); }
    }

    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.UpdateChannelData))]
    [HarmonyPrefix]
    static void UpdateChannelData(GamePlugin __instance, ChannelAction __0, TypedValue __1)
    {
        try
        {
            State.Game = __instance;
            if (!State.KeyOwner.TryGetValue(__0.key, out var c)) return;
            if (c.CcsvKey != __0.key) return;
            State.AdditionalKey[__0.key] = __0.additionalKey;
            State.Learn("fee", __1);
            if (State.Busy == 0)
                Plugin.L.LogInfo($"FM wrote CCsv on {Plugin.Code(c.Clsi)}: key={__0.key} mode={__0.mode} additionalKey={__0.additionalKey}");
        }
        catch (Exception e) { Plugin.L.LogWarning($"UpdateChannelData hook: {e.Message}"); }
    }

    static void Remember(InteropReference r, Il2CppList list)
    {
        try
        {
            if (r == null) return;
            var type = Plugin.RefType(r);
            if (type == "TransferOfferEditSessionReference")
            {
                State.EditSession = r;
                State.EditSessionId = Plugin.RefId(r);
                State.OfferOpened = true; // the Driver scans on its next frame, never inside this hook
                return;
            }
            if (type != "TransferOfferClauseReference") return;

            var id = Plugin.RefId(r);
            var p = Plugin.Parts(id);
            if (!p.TryGetValue("TOES", out var toesS) || !long.TryParse(toesS, out var toes)) return;
            if (!p.TryGetValue("Clsi", out var clsiS) || !uint.TryParse(clsiS, out var clsi)) return;
            var clix = p.TryGetValue("Clix", out var clixS) && int.TryParse(clixS, out var x) ? x : 0;

            var k = (toes, clsi, clix);
            if (!State.Clauses.TryGetValue(k, out var c)) State.Clauses[k] = c = new ClauseInfo { Toes = toes, Clsi = clsi, Clix = clix };
            c.Ref = r;
            c.RefId = id;
            c.Seq = ++State.Seq;
            State.CurrentToes = toes;

            if (list == null) return;
            for (var i = 0; i < list.Count; i++)
            {
                var ch = list[i];
                if (Plugin.Code(ch.property) != "CCsv") continue;
                c.CcsvKey = ch.key;
                c.KeySeq = State.Seq;
                State.KeyOwner[ch.key] = c;
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"Channel map failed: {e.Message}"); }
    }
}
