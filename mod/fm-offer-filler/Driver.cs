using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace FmOfferFiller;

/// Runs once a frame on FM's main thread. Finds the offer panel, keeps the button in place, handles
/// the click and steps the filler. Every frame step and click is wrapped; 3 errors turn the feature off.
public class Driver : MonoBehaviour
{
    public Driver(IntPtr ptr) : base(ptr) { }

    static int errors;
    static bool off;
    static int frame;
    static bool active;      // an offer screen opened recently or is open
    static int searchUntil;  // keep looking for the panel until this frame after it opens
    static string dumpedFor = "";
    static bool warnedNoMakeOffer;

    static VisualElement panel, makeOffer, makeOfferLabel;
    static bool loggedSize, loggedApplied;
    static VisualElement holder;
    static Button button;
    static Label message;
    static Il2CppSystem.Action click; // kept in a field so the delegate isn't collected
    static Filler filler;

    void Update()
    {
        if (off) return;
        try
        {
            frame++;
            if (State.OfferOpened)
            {
                State.OfferOpened = false;
                active = true;
                searchUntil = frame + 600;
                warnedNoMakeOffer = false;
                Scan();
            }
            else if (active && frame % Math.Max(1, Plugin.RecheckFrames.Value) == 0)
                Scan();

            if (filler != null)
            {
                filler.Step();
                if (filler.Finished)
                {
                    Show(filler.Result);
                    filler = null;
                }
            }
        }
        catch (Exception e)
        {
            filler = null;
            Show("Error – stopped. Check the offer.");
            Fail("frame", e);
        }
    }

    static void Scan()
    {
        var (root, p) = Ui.FindOfferPanel();
        if (p == null)
        {
            if (button != null)
            {
                RemoveButton();
                filler = null;
                active = false;
                Plugin.L.LogInfo("Offer panel gone – button removed.");
            }
            else if (frame > searchUntil) active = false;
            return;
        }
        panel = p;

        var key = State.EditSessionId + "|" + State.CurrentToes;
        if (Plugin.DumpPanel.Value && dumpedFor != key)
        {
            dumpedFor = key;
            Ui.Dump("offer panel", panel);
        }

        if (holder != null && holder.panel != null && holder.parent != null)
        {
            Style();
            return;
        }

        var label = Ui.Find(root, "Make Offer");
        if (label == null)
        {
            if (!warnedNoMakeOffer) Plugin.L.LogInfo("Offer panel found but no visible \"Make Offer\" yet.");
            warnedNoMakeOffer = true;
            return;
        }
        Insert(label);
    }

    static void Insert(VisualElement label)
    {
        // Go OUTSIDE Make Offer and every clickable wrapper around it, so a click on our button can never
        // land on (or bubble into) FM's Make Offer.
        makeOfferLabel = label;
        makeOffer = Ui.OutermostClickable(label);
        var row = makeOffer.parent;
        if (row == null) return;
        var idx = Ui.IndexIn(row, makeOffer);
        if (idx < 0) return;

        if (button == null)
        {
            click ??= (Il2CppSystem.Action)(Action)OnClick;
            holder = new VisualElement();
            holder.name = "fmdm-holder";
            button = new Button();
            button.name = "fmdm-use-bid";
            button.text = "Use tool's bid";
            button.add_clicked(click);
            Swallow(button);
            Swallow(holder);
            message = new Label();
            message.name = "fmdm-message";
            message.text = "";
            holder.hierarchy.Add(button);
            holder.hierarchy.Add(message);
        }
        row.hierarchy.Insert(idx, holder); // a separate block before the Make Offer widget, not inside it
        Style();
        Plugin.L.LogInfo($"Button block added before {Ui.Describe(makeOffer, false)} in {Ui.Describe(row, false)}\n" +
                         $"Make Offer label ancestors:\n    {Ui.Ancestors(label)}");
        if (Plugin.DumpPanel.Value) Ui.Dump("Make Offer row", row, 80);
    }

    /// Stop pointer and click events on our elements from bubbling up to FM's handlers.
    static void Swallow(VisualElement e)
    {
        try
        {
            Stop<PointerDownEvent>(e);
            Stop<PointerUpEvent>(e);
            Stop<ClickEvent>(e);
            Stop<MouseDownEvent>(e);
            Stop<MouseUpEvent>(e);
        }
        catch (Exception ex) { Plugin.L.LogWarning($"Couldn't stop events on {e.name}: {ex.Message}"); }
    }

    static void Stop<T>(VisualElement e) where T : EventBase<T>, new()
    {
        var cb = Il2CppInterop.Runtime.DelegateSupport.ConvertDelegate<EventCallback<T>>(new Action<T>(ev => ev.StopPropagation()));
        Keep.Add(cb);
        e.RegisterCallback(cb, TrickleDown.NoTrickleDown);
    }

    static readonly System.Collections.Generic.List<object> Keep = new(); // callbacks kept alive

    /// FM resets styles, so this runs on every re-check. FM's size (measured), but purple, with a big gap.
    static void Style()
    {
        try
        {
            // FM stacks Make Offer, Suggest Terms... in a column, each a full-width row. Be one more full-width
            // row above Make Offer, with a clear gap below it. No flex-grow: in a column that adds height.
            holder.style.flexDirection = new StyleEnum<FlexDirection>(FlexDirection.Column);
            holder.style.alignItems = new StyleEnum<Align>(Align.Stretch);
            holder.style.alignSelf = new StyleEnum<Align>(Align.Stretch);
            holder.style.width = new StyleLength(new Length(100f, LengthUnit.Percent));
            holder.style.flexGrow = new StyleFloat(0f);
            holder.style.flexShrink = new StyleFloat(0f);
            holder.style.marginLeft = new StyleLength(0f);
            holder.style.marginRight = new StyleLength(0f);
            holder.style.marginBottom = new StyleLength(16f);

            // Purple, but a deeper shade than FM's Make Offer and with a light outline, so it never reads as it.
            button.style.backgroundColor = new StyleColor(new Color(0.30f, 0.12f, 0.48f));
            button.style.color = new StyleColor(Color.white);
            var edge = new StyleColor(new Color(0.78f, 0.62f, 1f));
            button.style.borderTopWidth = new StyleFloat(2f);
            button.style.borderBottomWidth = new StyleFloat(2f);
            button.style.borderLeftWidth = new StyleFloat(2f);
            button.style.borderRightWidth = new StyleFloat(2f);
            button.style.borderTopColor = edge;
            button.style.borderBottomColor = edge;
            button.style.borderLeftColor = edge;
            button.style.borderRightColor = edge;
            button.style.marginTop = new StyleLength(0f);
            button.style.marginBottom = new StyleLength(0f);
            button.style.marginLeft = new StyleLength(0f);
            button.style.marginRight = new StyleLength(0f);
            button.style.alignSelf = new StyleEnum<Align>(Align.Stretch);
            button.style.unityTextAlign = new StyleEnum<TextAnchor>(TextAnchor.MiddleLeft);
            SizeLikeMakeOffer();

            message.style.marginTop = new StyleLength(4f);
            message.style.paddingLeft = new StyleLength(4f);
            message.style.fontSize = new StyleLength(12f);
            message.style.color = new StyleColor(new Color(1f, 0.85f, 0.4f));
            message.style.whiteSpace = new StyleEnum<WhiteSpace>(WhiteSpace.Normal);
            message.style.maxWidth = new StyleLength(new Length(100f, LengthUnit.Percent));
            message.style.overflow = new StyleEnum<Overflow>(Overflow.Hidden);
        }
        catch (Exception e) { Plugin.L.LogWarning($"Style: {e.Message}"); }
    }

    /// Same size as FM's Make Offer: height, padding and corner radius from its visible box (the
    /// DataContainer...button inside the clickable wrapper), font size and weight from its label.
    /// Measured from FM's resolved layout, so it follows FM's own styles; fallbacks until laid out.
    static void SizeLikeMakeOffer()
    {
        var box = Ui.ButtonBox(makeOfferLabel, makeOffer) ?? makeOffer;
        float h = 30f, pl = 12f, pr = 12f, pt = 0f, pb = 0f, radius = 4f, font = 14f;
        var weight = FontStyle.Normal;
        if (box != null)
        {
            var r = box.resolvedStyle;
            var lh = box.layout.height;
            if (lh > 4f && !float.IsNaN(lh)) h = lh;
            if (!float.IsNaN(r.paddingLeft)) pl = Math.Max(r.paddingLeft, 8f);
            if (!float.IsNaN(r.paddingRight)) pr = Math.Max(r.paddingRight, 8f);
            if (!float.IsNaN(r.paddingTop)) pt = r.paddingTop;
            if (!float.IsNaN(r.paddingBottom)) pb = r.paddingBottom;
            if (!float.IsNaN(r.borderTopLeftRadius)) radius = r.borderTopLeftRadius;
        }
        if (makeOfferLabel != null && box != null)
        {
            var off = makeOfferLabel.worldBound.x - box.worldBound.x;
            if (off > 2f && off < 200f && !float.IsNaN(off)) pl = off;
        }
        if (makeOfferLabel != null)
        {
            var lr = makeOfferLabel.resolvedStyle;
            if (lr.fontSize > 4f && !float.IsNaN(lr.fontSize)) font = lr.fontSize;
            weight = lr.unityFontStyleAndWeight;
        }
        button.style.height = new StyleLength(h);
        button.style.minHeight = new StyleLength(h);
        button.style.paddingLeft = new StyleLength(pl);
        button.style.paddingRight = new StyleLength(pr);
        button.style.paddingTop = new StyleLength(pt);
        button.style.paddingBottom = new StyleLength(pb);
        button.style.borderTopLeftRadius = new StyleLength(radius);
        button.style.borderTopRightRadius = new StyleLength(radius);
        button.style.borderBottomLeftRadius = new StyleLength(radius);
        button.style.borderBottomRightRadius = new StyleLength(radius);
        button.style.fontSize = new StyleLength(font);
        button.style.unityFontStyleAndWeight = new StyleEnum<FontStyle>(weight);
        if (loggedSize && !loggedApplied && button.layout.height > 4f)
        {
            loggedApplied = true;
            Plugin.L.LogInfo($"Our button laid out at {button.layout.width:0}x{button.layout.height:0}, " +
                             $"Make Offer at {(box?.layout.width ?? 0f):0}x{(box?.layout.height ?? 0f):0}");
        }
        if (!loggedSize && box != null && box.layout.height > 4f)
        {
            loggedSize = true;
            Plugin.L.LogInfo($"Sized like Make Offer ({Ui.Describe(box, false)}): height={h} padding={pl}/{pr}/{pt}/{pb} radius={radius} font={font} {weight}");
        }
    }

    static void RemoveButton()
    {
        try { holder?.RemoveFromHierarchy(); } catch { }
        holder = null;
        button = null;
        message = null;
        makeOffer = null;
        panel = null;
    }

    internal static void Show(string text)
    {
        Plugin.L.LogInfo("Message: " + text);
        try { if (message != null) message.text = text; } catch { }
    }

    static void OnClick()
    {
        try
        {
            if (off) return;
            if (filler != null) { Show("Still filling…"); return; }

            var text = GUIUtility.systemCopyBuffer ?? "";
            Plugin.L.LogInfo("Clipboard: " + (text.Length > 800 ? text.Substring(0, 800) + "…" : text));

            var bid = Bid.Parse(text, out var err);
            if (bid == null) { Show(err); return; }
            Plugin.L.LogInfo("Bid: " + bid);

            var texts = panel != null ? Ui.Texts(panel) : new System.Collections.Generic.List<string>();
            var (club, player) = Ui.Header(texts);
            if (player == null) { Show("Can't read the player name. Nothing filled."); return; }
            if (!Ui.SameName(player, bid.Player))
            {
                Show($"Bid is for {bid.Player}, not {player}. Nothing filled.");
                return;
            }
            if (!string.IsNullOrEmpty(bid.Club) && club != null && !Ui.SameName(club, bid.Club))
                Plugin.L.LogInfo($"Note: bid club {bid.Club}, offer to {club} (player matches, carrying on).");

            var mode = Plugin.Mode.Value;
            if (mode == "LogOnly")
            {
                Show($"Read {bid.Player}: {Ui.Money(bid.Fee)} (log-only).");
                return;
            }
            if (!Plugin.ThrowawaySave.Value)
            {
                Show("Filling off (ThrowawaySave = false).");
                return;
            }

            filler = Filler.Plan(bid, mode == "Full", texts, out err);
            if (filler == null) { Show(err + " Nothing filled."); return; }
            Show("Filling…");
        }
        catch (Exception e)
        {
            filler = null;
            Show("Error – stopped. Check the offer.");
            Fail("click", e);
        }
    }

    static void Fail(string where, Exception e)
    {
        errors++;
        Plugin.L.LogError($"Offer filler {where} error {errors}/3: {e}");
        if (errors < 3) return;
        off = true;
        filler = null;
        RemoveButton();
        Plugin.L.LogError("Offer filler turned off after 3 errors. Restart FM to try again.");
    }
}
