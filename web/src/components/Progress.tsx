import { useLocation } from "react-router-dom";
import { getParticipant } from "../lib/session";
import { SHOW_DIARY } from "../lib/features";

const STEPS = [
  { label: "Start", desc: "Overview & consent" },
  { label: "Version A", desc: "First perspective" },
  { label: "Version B", desc: "Second perspective" },
  { label: "Compare", desc: "Final questions" },
  { label: "Done", desc: "Session summary" },
];

function currentIndex(path: string): number {
  if (path === "/write" || path === "/result" || path === "/usability") return getParticipant()?.round === 2 ? 2 : 1;
  if (path === "/compare" || path === "/diary") return 3;
  if (path === "/done") return 4;
  return 0;
}

function subStepLabel(path: string): string | null {
  if (path === "/write") return "Choosing & writing";
  if (path === "/result") return "Reframe, rewrite & rate";
  if (path === "/usability") return "Quick feedback";
  if (path === "/compare") return SHOW_DIARY ? "1 of 2 · Comparison" : "Final questions";
  if (SHOW_DIARY && path === "/diary") return "2 of 2 · Future idea";
  return null;
}

export default function Progress() {
  const { pathname } = useLocation();
  const cur = currentIndex(pathname);
  const sub = subStepLabel(pathname);

  return (
    <nav aria-label="Session progress" className="progress-card">
      <ol className="progress-vertical">
        {STEPS.map((step, i) => {
          const state = i < cur ? "done" : i === cur ? "current" : "upcoming";
          return (
            <li key={step.label} className={state} aria-current={i === cur ? "step" : undefined}>
              <span className="pv-marker" aria-hidden="true">
                {i < cur ? "✓" : i + 1}
              </span>
              <div className="pv-body">
                <span className="pv-label">{step.label}</span>
                {i === cur && <span className="pv-desc">{sub ?? step.desc}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
