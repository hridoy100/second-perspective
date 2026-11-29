import type { ArcStage, StoryArc } from "../types";

// The clip's story arc above the progress bar: a thin tone line (how low or hopeful each moment sounds) over a
// band coloured by story stage. The played part of the line is drawn darker. "You are here" marks the speaker's
// lowest moment, the one closest to how someone writing a harsh thought may feel.

export const STAGE_INFO: Record<ArcStage, { label: string; color: string }> = {
  setback: { label: "Setback", color: "#F0997B" },
  low_point: { label: "Low point", color: "#D85A30" },
  turning_point: { label: "Turning point", color: "#A9AEB8" },
  coping: { label: "Coping", color: "#5DCAA5" },
  now: { label: "Where they are now", color: "#1D9E75" },
  advice: { label: "Advice", color: "#85B7EB" },
};

/** The stage playing at absolute time t, if the clip has an arc. */
export function stageAt(arc: StoryArc | null | undefined, t: number): ArcStage | null {
  if (!arc?.stages.length) return null;
  let cur = arc.stages[0].stage;
  for (const s of arc.stages) if (s.start <= t) cur = s.stage;
  return cur;
}

const W = 1000;
const H = 44;
const BAND = 5;
const LINE_H = H - BAND - 8;

export default function ArcStrip(props: { arc: StoryArc; start: number; end: number; pos: number }) {
  const { arc, start, end } = props;
  const span = Math.max(1, end - start);
  const x = (t: number) => ((Math.max(start, Math.min(end, t)) - start) / span) * W;
  const y = (v: number) => 3 + ((2 - v) / 4) * LINE_H;

  // Tone points at the middle of each line, held flat to the clip's edges.
  const tone = arc.tone.filter(([t]) => t >= start && t < end);
  const pts = tone.map(([t, v], i) => [x((t + (tone[i + 1]?.[0] ?? end)) / 2), y(v)] as const);
  if (pts.length) pts.unshift([0, pts[0][1]]), pts.push([W, pts[pts.length - 1][1]]);
  // A smooth curve through the points (Catmull-Rom as cubic Béziers).
  let d = pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }

  // The lowest moment, if the clip has one below neutral.
  let low: { t: number; v: number } | null = null;
  tone.forEach(([t, v], i) => {
    if (v < 0 && (!low || v < low.v)) low = { t: (t + (tone[i + 1]?.[0] ?? end)) / 2, v };
  });
  const lowPt = low as { t: number; v: number } | null;
  const played = x(props.pos);

  return (
    <div className="arc-strip" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={H}>
        <defs>
          <clipPath id={`arc-played-${start}`}>
            <rect x={0} y={0} width={played} height={H} />
          </clipPath>
          <clipPath id={`arc-up-${start}`}>
            <rect x={0} y={0} width={W} height={y(0)} />
          </clipPath>
          <clipPath id={`arc-down-${start}`}>
            <rect x={0} y={y(0)} width={W} height={H - y(0)} />
          </clipPath>
        </defs>
        {d && <path d={`${d} L${W},${y(0)} L0,${y(0)} Z`} className="arc-area up" clipPath={`url(#arc-up-${start})`} />}
        {d && <path d={`${d} L${W},${y(0)} L0,${y(0)} Z`} className="arc-area down" clipPath={`url(#arc-down-${start})`} />}
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="arc-zero" vectorEffect="non-scaling-stroke" />
        {d && <path d={d} className="arc-tone" vectorEffect="non-scaling-stroke" />}
        {d && <path d={d} className="arc-tone played" clipPath={`url(#arc-played-${start})`} vectorEffect="non-scaling-stroke" />}
        {arc.stages.map((s, i) => {
          const from = x(s.start);
          const to = x(arc.stages[i + 1]?.start ?? end);
          return <rect key={s.start} x={from + (i ? 2 : 0)} y={H - BAND} width={Math.max(0, to - from - (i ? 2 : 0))} height={BAND} rx={0} fill={STAGE_INFO[s.stage].color} />;
        })}
      </svg>
      {lowPt && (
        <span className="arc-here" style={{ left: `${(x(lowPt.t) / W) * 100}%`, top: y(lowPt.v) }}>
          <span className="arc-here-dot" />
          <span className="arc-here-label">You are here</span>
        </span>
      )}
    </div>
  );
}
