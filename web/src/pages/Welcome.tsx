import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createParticipant } from "../lib/api";
import { setLastResult, setParticipant } from "../lib/session";
import type { Order } from "../types";

export default function Welcome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  // Researchers set the order via ?order=text-first / ?order=video-first, or the settings panel below.
  const [order, setOrder] = useState<Order>(params.get("order") === "video-first" ? "video-first" : "text-first");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !agree) return;
    setBusy(true);
    setErr("");
    const id = crypto.randomUUID();
    try {
      await createParticipant(id, name.trim(), order);
      setParticipant({ id, name: name.trim(), order, round: 1 });
      setLastResult(null);
      nav("/write");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start the session.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={start}>
      <h1>Second Perspective</h1>
      <p className="tagline">Another way to see a hard moment.</p>
      <p>
        When something goes wrong, our first thought about it is often harsher than the facts. In this study you'll
        describe an everyday situation and the thought it brought up, and the prototype will suggest another way of
        looking at it.
      </p>
      <div className="callout">
        <p className="callout-title">What is reframing?</p>
        <p className="small">
          Reframing means finding a more balanced, realistic way to see a situation, without pretending everything is
          fine. It's a common technique from cognitive behavioural therapy that anyone can practise.
        </p>
      </div>
      <p>
        You'll try <strong>two versions</strong> of the prototype (A and B), then answer a few questions comparing
        them and give your opinion on one future idea.
      </p>
      <ul className="muted">
        <li>Takes about 20–30 minutes. You can stop at any time.</li>
        <li>You don't need to share anything personal: example situations are provided.</li>
        <li>What you type and your ratings are saved for our course research project.</li>
        <li>This is not therapy or medical advice.</li>
      </ul>

      <label className="field">
        <span>Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="off" required />
      </label>

      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I'm 18 or older and agree to take part in this study.
      </label>

      <details className="researcher">
        <summary>Researcher settings</summary>
        <div className="row">
          <label className="check">
            <input type="radio" name="order" checked={order === "text-first"} onChange={() => setOrder("text-first")} />
            A = text-only, B = with videos
          </label>
          <label className="check">
            <input type="radio" name="order" checked={order === "video-first"} onChange={() => setOrder("video-first")} />
            A = with videos, B = text-only
          </label>
        </div>
      </details>

      {err && <p className="error">{err}</p>}
      <button type="submit" disabled={!name.trim() || !agree || busy}>
        {busy ? "Starting…" : "Start"}
      </button>
    </form>
  );
}
