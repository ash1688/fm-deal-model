using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Text;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using FM.GamePlugin;
using HarmonyLib;
using Il2CppInterop.Runtime.InteropTypes;
using SI.Core;
using SI.Interop;
using DateTime = System.DateTime;
using Il2CppList = Il2CppSystem.Collections.Generic.List<FM.GamePlugin.ChannelData>;

namespace FmEventLogger;

[BepInPlugin(Guid, "FM Event Logger", "0.2.1")]
public class Plugin : BasePlugin
{
    public const string Guid = "fmdealmodel.eventlogger";

    internal static ManualLogSource L;
    static StreamWriter writer;
    static readonly object Gate = new();

    // Channel key -> what it points at ("TransferOfferEditSessionReference.Fee "), learned from OpenChannels.
    internal static readonly ConcurrentDictionary<ulong, (string RefType, string RefId, string Prop)> Channels = new();

    public override void Load()
    {
        L = Log;
        var dir = Path.Combine(Paths.BepInExRootPath, "fm-event-log");
        Directory.CreateDirectory(dir);
        var file = Path.Combine(dir, $"events-{DateTime.Now:yyyyMMdd-HHmmss}.csv");
        writer = new StreamWriter(file) { AutoFlush = true };
        writer.WriteLine("time,kind,id,name,ref_type,ref_identity,value");

        var h = new Harmony(Guid);
        h.PatchAll(typeof(Patches));
        foreach (var m in h.GetPatchedMethods())
            Log.LogInfo($"Patched {m.DeclaringType?.Name}.{m.Name}");
        Log.LogInfo($"Logging FM events to {file}");
    }

    internal static void Write(string kind, string id, string name, string refType, string refId, string value)
    {
        var line = string.Join(",", DateTime.Now.ToString("HH:mm:ss.fff"), kind, id,
                               Csv(name), Csv(refType), Csv(refId), Csv(value));
        lock (Gate) writer.WriteLine(line);
    }

    // ---- formatting helpers -------------------------------------------------------------

    /// FM property and reference IDs are four-letter codes packed into a uint ('Pers', 'Cbyc'...).
    internal static string Code(uint v)
    {
        var b = new[] { (char)(v >> 24), (char)((v >> 16) & 0xFF), (char)((v >> 8) & 0xFF), (char)(v & 0xFF) };
        return b.All(c => c >= 0x20 && c < 0x7F) ? new string(b) : v.ToString();
    }

    internal static string RefType(InteropReference r) => r == null ? "" : Safe(() => r.GetIl2CppType().Name);

    internal static string RefId(InteropReference r)
    {
        if (r == null) return "";
        var raw = Safe(() => r.GetPersistentIdentity());
        // "1198877028:762056,1348825715:16786525" -> "Guid:762056 Pers:16786525"
        return string.Join(" ", raw.Split(',').Select(p =>
        {
            var kv = p.Split(':');
            return kv.Length == 2 && uint.TryParse(kv[0], out var k) ? $"{Code(k)}:{kv[1]}" : p;
        }));
    }

    /// Render a TypedValue. Records (property bags) are unpacked one level deep as Code=value pairs.
    internal static string Value(TypedValue v, int depth = 0)
    {
        if (v == null) return "";
        if (Safe(() => v.IsNull.ToString()) == "True") return "";

        Il2CppObjectBase obj = null;
        try { obj = v.Get(); } catch { }
        var record = obj?.TryCast<Record>();
        if (record != null && depth < 2)
        {
            var sb = new StringBuilder("{");
            try
            {
                var e = record.GetEnumerator();
                var first = true;
                while (e.MoveNext())
                {
                    var kv = e.Current;
                    if (!first) sb.Append(' ');
                    first = false;
                    sb.Append(Code(kv.Key)).Append('=').Append(Value(kv.Value, depth + 1));
                }
            }
            catch (Exception ex) { sb.Append("!" + ex.GetType().Name); }
            return sb.Append('}').ToString();
        }

        var ir = obj?.TryCast<InteropReference>();
        if (ir != null) return $"<{RefType(ir)} {RefId(ir)}>";

        return Safe(() => v.AsString());
    }

    internal static string Safe(Func<string> f)
    {
        try { return f() ?? ""; } catch { return ""; }
    }

    static string Csv(string s) =>
        s.IndexOfAny(new[] { ',', '"', '\n', '\r' }) < 0 ? s : "\"" + s.Replace("\"", "\"\"") + "\"";
}

[HarmonyPatch]
static class Patches
{
    static bool IsTransfer(string refType) => refType.StartsWith("Transfer") || refType.Contains("TransferOffer");

    // Every UI action the game is told about (add clause, accept, send...).
    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.SendEvent),
                  new[] { typeof(uint), typeof(InteropReference), typeof(TypedValue) })]
    [HarmonyPrefix]
    static void SendEvent(uint __0, InteropReference __1, TypedValue __2)
    {
        try
        {
            var name = Enum.GetName(typeof(InteropEventIDs), Enum.ToObject(typeof(InteropEventIDs), __0)) ?? "";
            var value = Plugin.Value(__2);
            Plugin.Write("event", __0.ToString(), name, Plugin.RefType(__1), Plugin.RefId(__1), value);
        }
        catch (Exception e) { Plugin.L.LogWarning($"SendEvent log failed ({__0}): {e.Message}"); }
    }

    // Screens subscribe to properties of an object; remember which key means which property.
    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.OpenChannels))]
    [HarmonyPrefix]
    static void OpenChannels(InteropReference __0, Il2CppList __1) => Remember(__0, __1);

    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.PerformChannelActions))]
    [HarmonyPrefix]
    static void PerformChannelActions(
        Il2CppSystem.Collections.Generic.List<ChannelAction> __0,
        Il2CppSystem.Collections.Generic.List<Il2CppSystem.ValueTuple<int, TypedValue, InteropReference, Il2CppList>> __1)
    {
        try
        {
            if (__1 == null) return;
            for (var i = 0; i < __1.Count; i++)
            {
                var t = __1[i];
                Remember(t.Item3, t.Item4);
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"PerformChannelActions map failed: {e.Message}"); }
    }

    static void Remember(InteropReference r, Il2CppList list)
    {
        try
        {
            if (r == null || list == null) return;
            var type = Plugin.RefType(r);
            var id = Plugin.RefId(r);
            for (var i = 0; i < list.Count; i++)
            {
                var c = list[i];
                Plugin.Channels[c.key] = (type, id, Plugin.Code(c.property));
            }
        }
        catch (Exception e) { Plugin.L.LogWarning($"Channel map failed: {e.Message}"); }
    }

    // A value written to a channel (fee box, instalments...). Only transfer screens are logged.
    [HarmonyPatch(typeof(GamePlugin), nameof(GamePlugin.UpdateChannelData))]
    [HarmonyPrefix]
    static void UpdateChannelData(ChannelAction __0, TypedValue __1)
    {
        try
        {
            if (!Plugin.Channels.TryGetValue(__0.key, out var ch))
                return;
            if (!IsTransfer(ch.RefType)) return;
            Plugin.Write("channel", __0.key.ToString(), ch.Prop + " (" + __0.mode + ")", ch.RefType, ch.RefId,
                         Plugin.Value(__1));
        }
        catch (Exception e) { Plugin.L.LogWarning($"UpdateChannelData log failed: {e.Message}"); }
    }
}
