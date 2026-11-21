"use client";

import { useEffect, useState } from "react";
import { AISettings, Assumptions, ModelConfig } from "@/lib/types";

type SettingsData = {
  ai: AISettings;
  assumptions: Assumptions;
  model: ModelConfig;
  defaults: { assumptions: Assumptions; model: ModelConfig };
  keys: { anthropic: boolean; openaiCompat: boolean };
};

const PRESETS: { label: string; ai: AISettings }[] = [
  { label: "Claude (API)", ai: { provider: "anthropic", model: "claude-sonnet-5-5", baseUrl: "" } },
  { label: "Ollama (local)", ai: { provider: "openai-compatible", model: "qwen2.5vl", baseUrl: "http://localhost:11434/v1" } },
  { label: "LM Studio (local)", ai: { provider: "openai-compatible", model: "", baseUrl: "http://localhost:1234/v1" } },
  { label: "No AI", ai: { provider: "none", model: "", baseUrl: "" } },
];

export default function SettingsPage() {
  const [s, setS] = useState<SettingsData | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [modelJson, setModelJson] = useState("");

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d: SettingsData) => {
        setS(d);
        setModelJson(JSON.stringify(d.model, null, 2));
      });
  }, []);

  if (!s) return <p className="muted">Loading…</p>;

  async function save(body: Partial<SettingsData>) {
    setErr("");
    const r = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) return setErr((await r.json()).error);
    setMsg("Saved.");
    setTimeout(() => setMsg(""), 2000);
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
  const setA = (k: keyof Assumptions, v: string) => setS({ ...s, assumptions: { ...s.assumptions, [k]: k === "currency" ? v : Number(v) } });

  return (
    <>
      <h1>Settings</h1>
      {err && <div className="err-box">{err}</div>}
      {msg && <div className="ok-box">{msg}</div>}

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
            <label>Sell-on credit per 1%</label>
            <input type="number" step="0.001" value={s.assumptions.sellOnCreditPerPct} onChange={(e) => setA("sellOnCreditPerPct", e.target.value)} />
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
