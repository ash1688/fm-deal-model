using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Il2CppInterop.Runtime;
using UnityEngine.UIElements;

namespace FmOfferFiller;

/// Plain reads of FM's UI Toolkit tree, the same way the logger's OfferSnapshot does it. No hooks.
internal static class Ui
{
    /// The document root and the offer panel: climb from "Current Offer" until "Base Details" and
    /// "Current Transfer Budget Cost" are both inside. Nulls if no offer panel is on screen.
    internal static (VisualElement root, VisualElement panel) FindOfferPanel()
    {
        var docs = UnityEngine.Resources.FindObjectsOfTypeAll(Il2CppType.Of<UIDocument>());
        foreach (var o in docs)
        {
            var doc = o.TryCast<UIDocument>();
            if (doc == null) continue;
            VisualElement root = null;
            try { root = doc.rootVisualElement; } catch { }
            if (root == null) continue;

            var anchor = Find(root, "Current Offer");
            if (anchor == null) continue;

            var panel = anchor;
            var ok = false;
            for (var i = 0; i < 15 && panel.parent != null; i++)
            {
                panel = panel.parent;
                if (Find(panel, "Base Details") != null && FindStarts(panel, "Current Transfer Budget Cost") != null) { ok = true; break; }
            }
            if (ok) return (root, panel);
        }
        return (null, null);
    }

    internal static bool Visible(VisualElement e)
    {
        try
        {
            if (!e.visible) return false;
            return e.resolvedStyle.display != DisplayStyle.None;
        }
        catch { return true; }
    }

    internal static string TextOf(VisualElement e)
    {
        var t = e.TryCast<TextElement>();
        if (t == null) return null;
        try { return t.text; } catch { return null; }
    }

    internal static VisualElement Find(VisualElement e, string text) => Search(e, s => s == text);
    internal static VisualElement FindStarts(VisualElement e, string prefix) => Search(e, s => s.StartsWith(prefix));

    static VisualElement Search(VisualElement e, Func<string, bool> match, int depth = 0)
    {
        if (e == null || depth > 60 || !Visible(e)) return null;
        var t = TextOf(e);
        if (t != null && match(Markup.Replace(t, "").Trim())) return e;
        var h = e.hierarchy;
        var n = h.childCount;
        for (var i = 0; i < n; i++)
        {
            var hit = Search(h[i], match, depth + 1);
            if (hit != null) return hit;
        }
        return null;
    }

    internal static List<string> Texts(VisualElement panel)
    {
        var into = new List<string>();
        Collect(panel, into, 0);
        return into;
    }

    static void Collect(VisualElement e, List<string> into, int depth)
    {
        if (e == null || depth > 60 || !Visible(e)) return;
        var t = TextOf(e);
        if (t != null)
        {
            t = Markup.Replace(t, "").Replace('\n', ' ').Trim();
            if (t.Length > 0) into.Add(t);
        }
        var h = e.hierarchy;
        var n = h.childCount;
        for (var i = 0; i < n; i++) Collect(h[i], into, depth + 1);
    }

    internal static readonly Regex Markup = new(@"<[^>]+>");
    static readonly Regex Bracketed = new(@"^\((.+)\)$");

    /// The header "To | Aston Villa | (Anna Patten)" as (club, player), or nulls.
    internal static (string club, string player) Header(List<string> texts)
    {
        for (var i = 0; i + 2 < texts.Count; i++)
        {
            if (texts[i] != "To") continue;
            var m = Bracketed.Match(texts[i + 2]);
            if (m.Success) return (texts[i + 1], m.Groups[1].Value.Trim());
        }
        return (null, null);
    }

    /// Same name, ignoring case, spacing and accents ("Kim Min-Jae" = "kim min-jae").
    internal static bool SameName(string a, string b) => Norm(a) == Norm(b);

    static string Norm(string s)
    {
        var d = Regex.Replace(s ?? "", @"\s+", " ").Trim().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var c in d)
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(char.ToLowerInvariant(c));
        return sb.ToString();
    }

    /// The outermost element that reacts to clicks around the "Make Offer" label. FM's Make Offer is a
    /// BindingExpect.speakto-widget-hover-cursor wrapping a DataContainer...button wrapping the label, and the
    /// whole wrapper is clickable. Climbs up to 8 levels and returns the HIGHEST ancestor that is a Button or has
    /// "button", "hover-cursor" or "speakto-widget" in its name/classes, so we can insert outside all of them.
    internal static VisualElement OutermostClickable(VisualElement label)
    {
        VisualElement best = label;
        var e = label;
        for (var i = 0; i < 8 && e != null; i++, e = e.parent)
        {
            var d = Describe(e, false);
            if (e.TryCast<Button>() != null ||
                d.IndexOf("button", StringComparison.OrdinalIgnoreCase) >= 0 ||
                d.IndexOf("hover-cursor", StringComparison.OrdinalIgnoreCase) >= 0 ||
                d.IndexOf("speakto-widget", StringComparison.OrdinalIgnoreCase) >= 0)
                best = e;
        }
        return best;
    }

    /// The visible box of FM's button: the highest ancestor of the label, up to and including the
    /// clickable wrapper, with "button" in its classes (FM's DataContainer.speakto-button-...).
    internal static VisualElement ButtonBox(VisualElement label, VisualElement wrapper)
    {
        VisualElement best = null;
        for (var e = label; e != null; e = e.parent)
        {
            if (string.Join(" ", Classes(e)).IndexOf("button", StringComparison.OrdinalIgnoreCase) >= 0) best = e;
            if (wrapper != null && e.Pointer == wrapper.Pointer) break;
        }
        return best;
    }

    internal static string Ancestors(VisualElement e, int levels = 8)
    {
        var parts = new List<string>();
        for (var i = 0; i < levels && e != null; i++, e = e.parent) parts.Add(Describe(e, false));
        return string.Join("\n  < ", parts);
    }

    internal static List<string> Classes(VisualElement e)
    {
        var list = new List<string>();
        try
        {
            var l = e.GetClasses()?.TryCast<Il2CppSystem.Collections.Generic.List<string>>();
            if (l != null) for (var i = 0; i < l.Count; i++) list.Add(l[i]);
        }
        catch { }
        return list;
    }

    /// "Label#name.class1.class2 "text""
    internal static string Describe(VisualElement e, bool withText = true)
    {
        var sb = new StringBuilder(Plugin.Safe(() => e.GetIl2CppType().Name));
        var name = Plugin.Safe(() => e.name);
        if (name.Length > 0) sb.Append('#').Append(name);
        foreach (var c in Classes(e)) sb.Append('.').Append(c);
        if (withText)
        {
            var t = TextOf(e);
            if (!string.IsNullOrEmpty(t)) sb.Append(" \"").Append(Markup.Replace(t, "").Replace('\n', ' ').Trim()).Append('"');
        }
        return sb.ToString();
    }

    /// Log the tree under e, visible elements only, at most maxLines lines.
    internal static void Dump(string title, VisualElement e, int maxLines = 400)
    {
        var lines = new List<string>();
        void Walk(VisualElement x, int depth)
        {
            if (x == null || lines.Count >= maxLines || depth > 40 || !Visible(x)) return;
            lines.Add(new string(' ', depth * 2) + Describe(x));
            var h = x.hierarchy;
            for (var i = 0; i < h.childCount; i++) Walk(h[i], depth + 1);
        }
        Walk(e, 0);
        Plugin.L.LogInfo($"--- {title} ({lines.Count} elements{(lines.Count >= maxLines ? ", cut" : "")}) ---\n" + string.Join("\n", lines));
    }

    internal static int IndexIn(VisualElement parent, VisualElement child)
    {
        var h = parent.hierarchy;
        for (var i = 0; i < h.childCount; i++)
            if (h[i].Pointer == child.Pointer) return i;
        return -1;
    }

    /// FM money text: £140K, £7.5M, £950.
    internal static string Money(long n)
    {
        var cur = Plugin.Currency.Value;
        var abs = Math.Abs((double)n);
        string Trim(double x) => x >= 100 ? x.ToString("0", CultureInfo.InvariantCulture) : x.ToString("0.##", CultureInfo.InvariantCulture);
        if (abs >= 1_000_000) return cur + Trim(abs / 1_000_000) + "M";
        if (abs >= 1_000) return cur + Trim(abs / 1_000) + "K";
        return cur + n.ToString(CultureInfo.InvariantCulture);
    }
}
