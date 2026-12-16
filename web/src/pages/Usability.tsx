import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { saveStudyResponse } from "../lib/api";
import { advanceRound, getParticipant, recordUsability } from "../lib/session";
import { conditionFor, versionLabel } from "../types";

// The System Usability Scale (Brooke, 1996), with "system" read as "this version". Odd items are worded positively,
// even items negatively; the score is computed only when all ten are answered, as the scale requires.
const SUS_ITEMS = [
  "I think that I would like to use this version frequently.",
  "I found this version unnecessarily complex.",
  "I thought this version was easy to use.",
  "I think that I would need the support of a technical person to be able to use this version.",
  "I found the various functions in this version were well integrated.",
  "I thought there was too much inconsistency in this version.",
  "I would imagine that most people would learn to use this version very quickly.",
  "I found this version very cumbersome to use.",
  "I felt very confident using this version.",
  "I needed to learn a lot of things before I could get going with this version.",
];
const POINTS = [1, 2, 3, 4, 5];

export function susScore(answers: (number | undefined)[]): number | null {
  if (answers.length !== 10 || answers.some((a) => a === undefined)) return null;
  const sum = answers.reduce<number>((t, a, i) => t + (i % 2 === 0 ? a! - 1 : 5 - a!), 0);
  return sum * 2.5;
}

export default function Usability() {
  const nav = useNavigate();
  const p = getParticipant();
  const [sus, setSus] = useState<(number | undefined)[]>(() => Array(10).fill(undefined));
  const [promising, setPromising] = useState("");
  const [shortcoming, setShortcoming] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!p) return <Navigate to="/" replace />;

  const round = p.round;
  const condition = conditionFor(p);
  const answered = sus.filter((a) => a !== undefined).length;
  const score = susScore(sus);

  async function submit() {
    if (!p || score === null) return;
    setBusy(true);
    setErr("");
    try {
      const answers = {
        condition,
        round,
        version: versionLabel(round),
        sus,
        sus_score: score,
        promising: promising.trim() || null,
        shortcoming: shortcoming.trim() || null,
      };
      await saveStudyResponse(p.id, "usability", answers);
      recordUsability(condition, answers);
      if (round === 1) {
        advanceRound();
        nav("/write");
      } else {
        nav("/compare");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your answers.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <div className="step-bar">
          <p className="step">Part {round} of 2 · {versionLabel(round)} · Quick feedback</p>
          <span className="step-pill">{answered} of 10 rated</span>
        </div>
        <h1>How was {versionLabel(round)}?</h1>
        <p className="lead">
          {condition === "video" ? "This version included video stories." : "This version showed only a written reframe."}{" "}
          One click per line. Go with your first impression.
        </p>
      </header>

      <section className="card">
        <table className="sus">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Statement</span></th>
              <th scope="col" colSpan={5}>
                <div className="sus-anchors">
                  <span>Strongly disagree</span>
                  <span>Strongly agree</span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {SUS_ITEMS.map((item, i) => (
              <tr key={i} className={sus[i] === undefined ? "" : "done"}>
                <th scope="row">{item}</th>
                {POINTS.map((n) => (
                  <td key={n}>
                    <label className={sus[i] === n ? "sus-dot selected" : "sus-dot"}>
                      <input
                        type="radio"
                        name={`sus-${i}`}
                        value={n}
                        checked={sus[i] === n}
                        aria-label={`${item} ${n} of 5`}
                        onChange={() => setSus((s) => s.map((v, j) => (j === i ? n : v)))}
                      />
                      {n}
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Two quick thoughts <span className="muted small">(optional)</span></h2>
        <div className="two-col" style={{ marginTop: 12 }}>
          <label className="field">
            <span>Where could this version be most useful?</span>
            <input
              type="text"
              maxLength={500}
              value={promising}
              placeholder="e.g. after a rejection email, before an exam…"
              onChange={(e) => setPromising(e.target.value)}
            />
          </label>
          <label className="field">
            <span>What was its biggest shortcoming?</span>
            <input
              type="text"
              maxLength={500}
              value={shortcoming}
              placeholder="What got in the way or felt missing?"
              onChange={(e) => setShortcoming(e.target.value)}
            />
          </label>
        </div>
      </section>

      {err && <p className="error">{err}</p>}
      <div className="row end">
        {score === null && <span className="muted small">Rate all 10 lines to continue.</span>}
        <button type="button" onClick={submit} disabled={busy || score === null}>
          {busy ? "Saving…" : round === 1 ? "Continue to Version B →" : "Continue to comparison →"}
        </button>
      </div>
    </>
  );
}
