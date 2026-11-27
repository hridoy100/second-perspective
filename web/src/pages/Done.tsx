import { Link } from "react-router-dom";
import { getParticipant, setParticipant } from "../lib/session";

export default function Done() {
  const p = getParticipant();
  return (
    <section className="card">
      <h1>Thank you{p ? `, ${p.name.split(" ")[0]}` : ""}!</h1>
      <p>Your responses have been recorded. The researcher may now ask you a few follow-up questions.</p>
      <Link to="/" onClick={() => setParticipant(null)}>Start a new session</Link>
    </section>
  );
}
