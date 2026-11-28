import { useEffect, useState } from "react";
import { fetchModelCatalog } from "../lib/api";
import { updateCatalog, getModelSettings, saveModelSettings, type StudyAccess, type ModelSettings } from "../lib/studyAccess";

export default function ModelControls({ access }: { access: StudyAccess }) {
  const [catalog, setCatalog] = useState(access.catalog);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(getModelSettings);
  useEffect(() => {
    let active = true;
    fetchModelCatalog(access.id).then(fresh => {
      if (!active) return;
      updateCatalog(access.id, fresh);
      setCatalog(fresh);
      setSettings(getModelSettings());
      setError("");
    }).catch(() => {
      if (active) setError("Could not refresh the model list. Reopen Settings to try again.");
    });
    return () => { active = false; };
  }, [access.id]);

  function update(change: Partial<ModelSettings>) {
    const next = { ...settings, ...change };
    saveModelSettings(next);
    setSettings(next);
  }
  return (
    <section className="model-settings" id="model-settings" aria-label="AI settings">
      <label className="field">
        <span id="ai-provider-label">API provider</span>
        <select aria-labelledby="ai-provider-label" value={settings.provider} onChange={e => update({ provider: e.target.value as ModelSettings["provider"] })}>
          <option value="primary">{catalog.primaryLabel}</option>
          <option value="openai" disabled={!catalog.openai.length}>OpenAI{catalog.openai.length ? "" : " (unavailable)"}</option>
        </select>
      </label>
      {settings.provider === "primary" && <label className="field">
        <span id="primary-model-label">{catalog.primaryLabel} model</span>
        <select aria-labelledby="primary-model-label" value={settings.primary} onChange={e => update({ primary: e.target.value })}>
          <option value="default">Study default ({catalog.primary[0]})</option>
          {catalog.primary.map(model => <option key={model}>{model}</option>)}
        </select>
      </label>}
      {catalog.openai.length > 0 && <label className="field">
        <span id="openai-model-label">{settings.provider === "openai" ? "OpenAI model" : "OpenAI model on rate limit"}</span>
        <select aria-labelledby="openai-model-label" value={settings.openai} onChange={e => update({ openai: e.target.value })}>
          {catalog.openai.map(model => <option key={model}>{model}</option>)}
        </select>
      </label>}
      {error && <p role="status">{error}</p>}
    </section>
  );
}
