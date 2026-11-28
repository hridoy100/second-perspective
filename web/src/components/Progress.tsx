import { useLocation } from "react-router-dom";
import { getParticipant } from "../lib/session";

// Step tracker across the session (stepper idea from the earlier prototype).
const STEPS = ["Start", "Version A", "Version B", "Questions", "Done"];

function currentIndex(path: string): number {
  if (path === "/write" || path === "/result") return getParticipant()?.round === 2 ? 2 : 1;
  if (path === "/compare" || path === "/diary") return 3;
  if (path === "/done") return 4;
  return 0;
}

export default function Progress() {
  const { pathname } = useLocation();
  const cur = currentIndex(pathname);
  return (
    <ol className="progress" aria-label="Session progress">
      {STEPS.map((label, i) => (
        <li key={label} className={i < cur ? "done" : i === cur ? "current" : ""} aria-current={i === cur ? "step" : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}
