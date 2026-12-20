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

    static VisualElement panel, makeOffer;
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

    /// FM resets styles, so this runs on every re-check. Deliberately NOT FM's look: orange, with a big gap.
    static void Style()
    {
        try
        {
            holder.style.flexDirection = new StyleEnum<FlexDirection>(FlexDirection.Column);
            holder.style.alignItems = new StyleEnum<Align>(Align.FlexStart);
            holder.style.maxWidth = new StyleLength(240f);
            holder.style.flexShrink = new StyleFloat(0f);
            holder.style.marginRight = new StyleLength(40f);
            holder.style.marginLeft = new StyleLength(8f);

            var orange = new Color(0.95f, 0.55f, 0.1f);
            button.style.backgroundColor = new StyleColor(orange);
            button.style.color = new StyleColor(Color.black);
            button.style.borderTopWidth = new StyleFloat(2f);
            button.style.borderBottomWidth = new StyleFloat(2f);
            button.style.borderLeftWidth = new StyleFloat(2f);
            button.style.borderRightWidth = new StyleFloat(2f);
            var dark = new StyleColor(new Color(0.3f, 0.15f, 0f));
            button.style.borderTopColor = dark;
            button.style.borderBottomColor = dark;
            button.style.borderLeftColor = dark;
            button.style.borderRightColor = dark;
            button.style.paddingLeft = new StyleLength(12f);
            button.style.paddingRight = new StyleLength(12f);
            button.style.minHeight = new StyleLength(30f);
            button.style.fontSize = new StyleLength(14f);

            message.style.marginTop = new StyleLength(4f);
            message.style.fontSize = new StyleLength(12f);
            message.style.color = new StyleColor(new Color(1f, 0.85f, 0.4f));
            message.style.whiteSpace = new StyleEnum<WhiteSpace>(WhiteSpace.Normal);
            message.style.maxWidth = new StyleLength(240f);
            message.style.overflow = new StyleEnum<Overflow>(Overflow.Hidden);
        }
        catch (Exception e) { Plugin.L.LogWarning($"Style: {e.Message}"); }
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
