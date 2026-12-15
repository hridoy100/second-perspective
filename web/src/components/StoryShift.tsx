import type { StoryBeats } from "../types";

// The participant's thought drawn as a story: it falls from what happened to its hardest moment and stops there.
// A dashed line shows how the reframe carries the same story on, through a change of view, to a next step.
// The labels come from the reframe call (analysis.story); nothing is drawn when they are missing.

type Pt = { x: number; y: number }; // percent of the plot box

const S: Pt = { x: 5, y: 26 };
const L: Pt = { x: 34, y: 72 };
const T: Pt = { x: 64, y: 50 };
const N: Pt = { x: 95, y: 24 };

const at = (p: Pt) => ({ left: `${p.x}%`, top: `${p.y}%` });

/** `showNext`: draw the next step only once the participant has asked for it (DR1). */
export default function StoryShift({ story, thought, showNext = true }: { story: StoryBeats; thought: string; showNext?: boolean }) {
  const hasNext = !!story.next_step && showNext;
  // Quote the low point only when it is the participant's own words.
  const own = thought.toLowerCase().includes(story.low_point.toLowerCase());
  const fall = `M${S.x},${S.y} C16,27 22,${L.y - 1} ${L.x},${L.y}`;
  const rise =
    `M${L.x},${L.y} C45,${L.y + 1} 53,54 ${T.x},${T.y}` + (hasNext ? ` C75,46 86,${N.y + 3} ${N.x},${N.y}` : "");

  return (
    <section className="card story-shift" aria-labelledby="story-shift-title">
      <div className="story-shift-head">
        <div>
          <h2 id="story-shift-title">Your story, continued</h2>
          <p className="muted small">
            Your thought ends the story at its hardest moment. The reframe carries it a little further.
          </p>
        </div>
        <div className="story-legend small muted" aria-hidden="true">
          <span><i className="story-key fall" /> Your thought</span>
          <span><i className="story-key rise" /> The reframe</span>
        </div>
      </div>

      <div className="story-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={fall} className="story-line fall" vectorEffect="non-scaling-stroke" />
          <path d={rise} className="story-line rise" vectorEffect="non-scaling-stroke" />
        </svg>

        <span className="story-dot fall" style={at(S)} />
        <span className="story-dot fall big" style={at(L)} />
        <span className={`story-dot rise later${hasNext ? "" : " big"}`} style={at(T)} />
        {hasNext && <span className="story-dot rise big later" style={at(N)} />}

        <div className="story-label above-start" style={at(S)}>
          <span className="story-cap">What happened</span>
          <span className="story-text">{story.setback}</span>
        </div>
        <div className="story-label below-center" style={at(L)}>
          <span className="story-cap fall">Your thought stops here</span>
          <span className="story-text">{own ? `“${story.low_point}”` : story.low_point}</span>
        </div>
        <div className="story-label below-start later" style={at(T)}>
          <span className="story-cap rise">Another way to see it</span>
          <span className="story-text">{story.turning_point}</span>
        </div>
        {hasNext && (
          <div className="story-label above-end later" style={at(N)}>
            <span className="story-cap rise">A next step</span>
            <span className="story-text">{story.next_step}</span>
          </div>
        )}
      </div>
    </section>
  );
}
