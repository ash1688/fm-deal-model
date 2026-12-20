"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AISettings, Assumptions, ModelConfig } from "@/lib/types";

type SettingsData = {
  ai: AISettings;
  assumptions: Assumptions;
  model: ModelConfig;
  defaults: { assumptions: Assumptions; model: ModelConfig };
  keys: { anthropic: boolean; openaiCompat: boolean };
  steam: { configured: string; folders: string[]; detected: string[]; windows: string[] };
  prefs: { testPages: boolean };
};

const PRESETS: { label: string; ai: AISettings }[] = [
  { label: "Claude (API)", ai: { provider: "anthropic", model: "claude-sonnet-5-5", baseUrl: "" } },
  { label: "Ollama (local)", ai: { provider: "openai-compatible", model: "qwen2.5vl", baseUrl: "http://localhost:11434/v1" } },
  { label: "LM Studio (local)", ai: { provider: "openai-compatible", model: "", baseUrl: "http://localhost:1234/v1" } },
  { label: "No AI", ai: { provider: "none", model: "", baseUrl: "" } },
];

export default function SettingsPage() {
  const router = useRouter();
  const [s, setS] = useState<SettingsData | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [modelJson, setModelJson] = useState("");
  const [steamFolder, setSteamFolder] = useState("");

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d: SettingsData) => {
        setS(d);
        setModelJson(JSON.stringify(d.model, null, 2));
        setSteamFolder(d.steam.configured);
      });
  }, []);

  if (!s) return <p className="muted">Loading…</p>;

  async function save(body: Partial<SettingsData> & { steamFolder?: string }) {
    setErr("");
    const r = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) return setErr((await r.json()).error);
    setMsg("Saved.");
    setTimeout(() => setMsg(""), 2000);
    return true;
  }

  /** The folder is checked server-side, so re-read what the server now sees. */
  async function saveSteamFolder(folder: string) {
    if (!(await save({ steamFolder: folder }))) return;
    const d: SettingsData = await (await fetch("/api/settings")).json();
    setS((cur) => (cur ? { ...cur, steam: d.steam } : cur));
    setSteamFolder(d.steam.configured);
  }

  async function test() {
    setErr("");
    setMsg("Testing…");
    const r = await fetch("/api/settings/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(s!.ai) });
    const d = await r.json();
    if (!r.ok) {
      setMsg("");
      return setErr(d.error);
    }
    setMsg(`Connected – model replied: "${d.reply}"`);
  }

  const setAI = (patch: Partial<AISettings>) => setS({ ...s, ai: { ...s.ai, ...patch } });
  const setA = (k: keyof Assumptions, v: string) => setS({ ...s, assumptions: { ...s.assumptions, [k]: k === "currency" || k === "sellOnMode" ? v : Number(v) } });

  return (
    <>
      <h1>Settings</h1>
      {err && <div className="err-box">{err}</div>}
      {msg && <div className="ok-box">{msg}</div>}

      <div className="panel">
        <h2>Test pages</h2>
        <label className="row">
          <input
            type="checkbox"
            checked={s.prefs.testPages}
            onChange={async (e) => {
              const testPages = e.target.checked;
              setS({ ...s, prefs: { testPages } });
              if (await save({ prefs: { testPages } })) router.refresh();
            }}
          />{" "}
          Show test pages (DOF evaluate, DOF test, Clause test)
        </label>
        <p className="muted small">
          For running experiments like the DOF vs Deal Maker tests. Off by default; switching off only hides them, nothing recorded on them is
          deleted.
        </p>
      </div>

      <div className="panel">
        <h2>AI provider</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          AI only reads screenshots and reviews the bid log. Pricing never uses it, so everything works with “No AI”. API keys go in{" "}
          <code>.env.local</code>, never here.
        </p>
        <div className="row" style={{ marginBottom: 12 }}>
          {PRESETS.map((p) => (
            <button key={p.label} className="small" onClick={() => setAI(p.ai)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="fields">
          <div className="field">
            <label>Provider</label>
            <select
              value={s.ai.provider}
              onChange={(e) => {
                const provider = e.target.value as AISettings["provider"];
                if (provider === "none") return setAI({ provider });
                const remembered = s.ai.perProvider?.[provider];
                const preset = PRESETS.find((p) => p.ai.provider === provider)!.ai;
                setAI({ provider, model: remembered?.model || preset.model, baseUrl: remembered?.baseUrl || preset.baseUrl });
              }}
            >
              <option value="none">None</option>
              <option value="anthropic">Anthropic (Claude)</option>
              <option value="openai-compatible">OpenAI-compatible (Ollama, LM Studio…)</option>
            </select>
          </div>
          <div className="field">
            <label>Model</label>
            <input value={s.ai.model} onChange={(e) => setAI({ model: e.target.value })} />
          </div>
          {s.ai.provider === "openai-compatible" && (
            <div className="field" style={{ gridColumn: "span 2" }}>
              <label>Base URL</label>
              <input value={s.ai.baseUrl} onChange={(e) => setAI({ baseUrl: e.target.value })} />
            </div>
          )}
        </div>
        <p className="small muted">
          Keys found: Anthropic {s.keys.anthropic ? "✓" : "✗"} · OpenAI-compatible {s.keys.openaiCompat ? "✓" : "– (not needed for Ollama/LM Studio)"}
          {s.ai.provider === "openai-compatible" && " · Screenshot reading needs a vision model (qwen2.5vl, gemma3, llava…)."}
        </p>
        <div className="row">
          <button className="primary" onClick={() => save({ ai: s.ai })}>
            Save provider
          </button>
          <button onClick={test} disabled={s.ai.provider === "none"}>
            Test connection
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>Recent screenshots</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Every screenshot slot has a <b>Recent</b> button that lists your newest Football Manager screenshots from Steam (F12) and your
          Snipping Tool captures (Win+Shift+S), so you can pick them without opening Explorer. Both folders are found automatically; only
          fill in the Steam folder if Steam lives somewhere unusual or you save its screenshots elsewhere.
        </p>
        {s.steam.detected.length > 0 ? (
          <p className="small muted">
            Steam: {s.steam.detected.map((f) => <code key={f} style={{ display: "block" }}>{f}</code>)}
          </p>
        ) : (
          <p className="small muted">No Steam screenshot folder was found on this machine.</p>
        )}
        {s.steam.windows.length > 0 ? (
          <p className="small muted">
            Snipping Tool: {s.steam.windows.map((f) => <code key={f} style={{ display: "block" }}>{f}</code>)}
          </p>
        ) : (
          <p className="small muted">No Windows Screenshots folder was found on this machine.</p>
        )}
        {!s.steam.folders.length && <p className="small muted">With no folder found, the Recent button is hidden.</p>}
        <div className="fields">
          <div className="field wide">
            <label>Steam screenshot folder (optional)</label>
            <input
              value={steamFolder}
              placeholder="e.g. C:\Program Files (x86)\Steam\userdata\12345678\760\remote\3551340\screenshots"
              onChange={(e) => setSteamFolder(e.target.value)}
            />
          </div>
        </div>
        {s.steam.configured && s.steam.folders.length === s.steam.windows.length && (
          <p className="small" style={{ color: "var(--warn)" }}>The saved Steam folder no longer exists, so Steam shots aren't listed.</p>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" onClick={() => saveSteamFolder(steamFolder)}>
            Save folder
          </button>
          <button onClick={() => saveSteamFolder("")} disabled={!s.steam.configured && !steamFolder}>
            Use automatic
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>Deal assumptions</h2>
        <div className="fields">
          <div className="field">
            <label>Instalment credit (0-1)</label>
            <input type="number" step="0.05" value={s.assumptions.instalmentCredit} onChange={(e) => setA("instalmentCredit", e.target.value)} />
          </div>
          <div className="field">
            <label>Add-on credit (0-1)</label>
            <input type="number" step="0.05" value={s.assumptions.addOnCredit} onChange={(e) => setA("addOnCredit", e.target.value)} />
          </div>
          <div className="field">
            <label>Sell-on valued from</label>
            <select value={s.assumptions.sellOnMode} onChange={(e) => setA("sellOnMode", e.target.value)}>
              <option value="ca">Current ability (measured, men&apos;s save)</option>
              <option value="value">Share of the player&apos;s value</option>
            </select>
          </div>
          <div className="field">
            <label>Sell-on credit per 1% (share of value)</label>
            <input type="number" step="0.001" value={s.assumptions.sellOnCreditPerPct} onChange={(e) => setA("sellOnCreditPerPct", e.target.value)} />
          </div>
          <div className="field">
            <label>Sell-on per 1% at CA 119 ({s.assumptions.currency})</label>
            <input type="number" step="1000" value={s.assumptions.sellOnCaBase} onChange={(e) => setA("sellOnCaBase", e.target.value)} />
          </div>
          <div className="field">
            <label>Sell-on growth per CA point</label>
            <input type="number" step="0.005" value={s.assumptions.sellOnCaGrowth} onChange={(e) => setA("sellOnCaGrowth", e.target.value)} />
          </div>
          <div className="field">
            <label>League games per season (no cups)</label>
            <input type="number" value={s.assumptions.leagueGamesPerSeason} onChange={(e) => setA("leagueGamesPerSeason", e.target.value)} />
          </div>
          <div className="field">
            <label>Currency symbol</label>
            <input value={s.assumptions.currency} onChange={(e) => setA("currency", e.target.value)} />
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" onClick={() => save({ assumptions: s.assumptions })}>
            Save assumptions
          </button>
          <button onClick={() => setS({ ...s, assumptions: s.defaults.assumptions })}>Reset to defaults</button>
        </div>
      </div>

      <div className="panel">
        <h2>Pricing multipliers</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Insights will suggest changes to these from your bid log. Edit by hand here if you want.
        </p>
        <textarea style={{ minHeight: 360, fontFamily: "Consolas, monospace", fontSize: 12 }} value={modelJson} onChange={(e) => setModelJson(e.target.value)} />
        <div className="row" style={{ marginTop: 12 }}>
          <button
            className="primary"
            onClick={() => {
              try {
                save({ model: JSON.parse(modelJson) });
              } catch {
                setErr("That isn't valid JSON.");
              }
            }}
          >
            Save multipliers
          </button>
          <button onClick={() => setModelJson(JSON.stringify(s.defaults.model, null, 2))}>Reset to defaults</button>
        </div>
      </div>
    </>
  );
}
