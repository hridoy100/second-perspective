import { useEffect, useState } from "react";
import ModelControls from "./ModelSettings";
import { updateGroups } from "../lib/api";
import {
  getGroupChoices, getPacing, getParticipant, setGroupChoices, setPacing, setParticipant, SETTINGS_EVENT, setShowSeverity, showSeverity,
  type GroupChoices,
} from "../lib/session";
import type { StudyAccess } from "../lib/studyAccess";
import type { EnhanceChoice, Participant, SuggestPacing, WritingHelp } from "../types";

// The header's Settings panel. Before sign-in: the between-subjects groups the next session gets. During a
// session: that session's groups (changes are saved to the participant and apply from the next thought; each
// entry records the group it used), the researcher's severity view and the AI model settings.

const ENHANCE_LABEL = { auto: "Balanced: half enhanced, half original", on: "Enhanced: own words and specific concern", off: "Original: their own words" };
const HELP_LABEL = {
  off: "Off", clearer: "Clearer: add what happened", gentler: "Gentler: softer wording", negative: "Negative: continue the thought",
};

export default function StudySettings({ access, participant }: { access: StudyAccess | null; participant: Participant | null }) {
  const [groups, setGroups] = useState<GroupChoices>(getGroupChoices);
  const [severity, setSeverity] = useState(showSeverity);
  useEffect(() => {
    const sync = () => { setGroups(getGroupChoices()); setSeverity(showSeverity()); };
    window.addEventListener(SETTINGS_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_EVENT, sync);
  }, []);
  const update = (change: Partial<GroupChoices>) => {
    const next = { ...groups, ...change };
    setGroups(next);
    setGroupChoices(next);
  };

  return (
    <section className="model-settings" id="model-settings" aria-label="Study settings">
      {participant ? (
        <SessionGroups participant={participant} />
      ) : (
        <>
          <label className="field">
            <span>Clip search</span>
            <select value={groups.enhance} onChange={(e) => update({ enhance: e.target.value as EnhanceChoice })}>
              {(Object.keys(ENHANCE_LABEL) as EnhanceChoice[]).map((v) => <option key={v} value={v}>{ENHANCE_LABEL[v]}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Writing suggestions</span>
            <select value={groups.help} onChange={(e) => update({ help: e.target.value as WritingHelp })}>
              {(Object.keys(HELP_LABEL) as WritingHelp[]).map((v) => <option key={v} value={v}>{HELP_LABEL[v]}</option>)}
            </select>
          </label>
        </>
      )}
      <SuggestionPacing />
      <label className="check small settings-check">
        <input type="checkbox" checked={severity} onChange={(e) => { setSeverity(e.target.checked); setShowSeverity(e.target.checked); }} />
        <span>Show the severity score while writing (researcher testing)</span>
      </label>
      {participant && access && <ModelControls key={access.id} access={access} />}
    </section>
  );
}

/** A running session's groups: saved to the participant on change, used from the next thought on. */
function SessionGroups({ participant }: { participant: Participant }) {
  const [enhance, setEnhance] = useState(!!participant.enhance);
  const [help, setHelp] = useState<WritingHelp>(participant.writingHelp ?? "off");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(change: { enhance?: boolean; writing_help?: WritingHelp }) {
    const previous = { enhance, help };
    setEnhance(change.enhance ?? enhance);
    setHelp(change.writing_help ?? help);
    setSaving(true);
    setStatus("Saving…");
    try {
      // The signed-in participant right now (the panel may have opened for an earlier session in this tab).
      const id = getParticipant()?.id ?? participant.id;
      const saved = await updateGroups(id, change);
      setEnhance(saved.enhance);
      setHelp(saved.writingHelp);
      const cur = getParticipant();
      if (cur?.id === id) setParticipant({ ...cur, enhance: saved.enhance, writingHelp: saved.writingHelp });
      window.dispatchEvent(new Event(SETTINGS_EVENT));
      setStatus("Saved. Applies from the next thought.");
    } catch (e) {
      setEnhance(previous.enhance);
      setHelp(previous.help);
      setStatus(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <label className="field">
        <span>Clip search (this session)</span>
        <select disabled={saving} value={enhance ? "on" : "off"} onChange={(e) => save({ enhance: e.target.value === "on" })}>
          <option value="on">{ENHANCE_LABEL.on}</option>
          <option value="off">{ENHANCE_LABEL.off}</option>
        </select>
      </label>
      <label className="field">
        <span>Writing suggestions (this session)</span>
        <select disabled={saving} value={help} onChange={(e) => save({ writing_help: e.target.value as WritingHelp })}>
          {(Object.keys(HELP_LABEL) as WritingHelp[]).map((v) => <option key={v} value={v}>{HELP_LABEL[v]}</option>)}
        </select>
      </label>
      {status && <p className="small muted settings-status" role="status">{status}</p>}
    </>
  );
}

/** When writing suggestions appear: pause after typing, gap between rounds, how many, and from how many words. */
function SuggestionPacing() {
  const [pacing, set] = useState<SuggestPacing>(getPacing);
  useEffect(() => {
    const sync = () => set(getPacing());
    window.addEventListener(SETTINGS_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_EVENT, sync);
  }, []);
  const update = (change: Partial<SuggestPacing>) => setPacing({ ...pacing, ...change });
  const pick = (label: string, value: number, options: [number, string][], on: (v: number) => void) => (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => on(Number(e.target.value))}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  return (
    <>
      {pick("Suggest after a pause of", pacing.delay, [[1.5, "1.5 seconds"], [2.5, "2.5 seconds"], [4, "4 seconds"], [6, "6 seconds"]],
        (v) => update({ delay: v }))}
      {pick("At most one round every", pacing.cooldown, [[0, "No limit"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "60 seconds"]],
        (v) => update({ cooldown: v }))}
      {pick("Suggestions per round", pacing.max, [[1, "1"], [2, "2"]], (v) => update({ max: v === 1 ? 1 : 2 }))}
      {pick("Start after", pacing.minWords, [[3, "3 words"], [5, "5 words"], [8, "8 words"], [12, "12 words"]],
        (v) => update({ minWords: v }))}
    </>
  );
}
