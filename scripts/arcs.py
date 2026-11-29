#!/usr/bin/env python3
"""Label each clip's story arc, for the coloured stage strip and tone line on the clip player.

  SHORTLIST_LLM=openai python3 scripts/arcs.py            # clips with transcript lines and no arc yet
  SHORTLIST_LLM=openai python3 scripts/arcs.py --redo ID  # label these clips again
  python3 scripts/arcs.py --show [ID ...]                 # print the arcs to review them

Writes an "arc" to each clip in data/segments.json:
  {"stages": [{"stage": "setback", "start": 611}, ...],   # in time order; the first starts at the clip start
   "tone":   [[611, -1], [618, -2], ...],                  # one value per transcript line, -2 (very low) to 2 (hopeful)
   "model": "gpt-4.1-mini", "reviewed": false}
Stages: setback, low_point, turning_point, coping, now (where the speaker is today), and advice for talks that tell
no story of their own. Review the arcs (--show) like any other clip field; seed.mjs uploads them with the clips.
Uses the same AI settings as shortlist.py (SHORTLIST_LLM=openai for OpenAI).
"""
import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import shortlist as sl  # noqa: E402

STAGES = ["setback", "low_point", "turning_point", "coping", "now", "advice"]

SYSTEM = """You label the story arc of a short video clip for a study on cognitive reframing.
You get the clip's transcript lines, each starting with its time in seconds.

1. Split the clip into stages, in time order. Use only these stage names:
   - setback: what went wrong (the event itself)
   - low_point: how bad it felt; the hardest moment, doubts, harsh self-judgement
   - turning_point: the moment the view starts to shift (a realisation, a conversation, a decision)
   - coping: what they did or how they started to see it differently
   - now: where they are today, the outcome, or the lesson they now hold
   - advice: general advice to the viewer, not part of the speaker's own story
   A clip does not need every stage, a stage can appear more than once, and the order can differ from the list
   (a story may open with "now" and then look back). Do not invent stages the words don't support: a talk that
   only gives advice is one "advice" stage.
2. Rate the emotional tone of every line from -2 to 2:
   -2 = very low (despair, shame, hopelessness), -1 = low, 0 = neutral or factual, 1 = hopeful, 2 = strongly positive.

Return ONLY JSON:
{"stages": [{"stage": "<name>", "start": <seconds, a line time>}], "tone": [{"t": <line time>, "v": <-2..2>}]}
The first stage starts at the first line. Give exactly one tone item per line, using the line times given."""


def clip_lines(seg):
    a, b = seg["start_seconds"], seg["end_seconds"]
    return [(int(t), str(x)) for t, x in seg.get("transcript_lines") or [] if a <= t < b]


def tidy(stages, end, min_len=6):
    """Merge stages shorter than min_len seconds into the stage before (the first one into the next), and join
    neighbours that end up with the same name, so the strip shows a few readable stages, not flicker."""
    out = [dict(s) for s in stages]
    changed = True
    while changed and len(out) > 1:
        changed = False
        for i, s in enumerate(out):
            nxt = out[i + 1]["start"] if i + 1 < len(out) else end
            if nxt - s["start"] < min_len:
                if i == 0:
                    out[1]["start"] = s["start"]
                del out[i]
                changed = True
                break
        merged = [out[0]]
        for s in out[1:]:
            if s["stage"] != merged[-1]["stage"]:
                merged.append(s)
        out = merged
    return out


def label(cfg, seg):
    lines = clip_lines(seg)
    if len(lines) < 2:
        return None
    text = "\n".join(f"[{t}] {x}" for t, x in lines)
    user = f"Clip: {seg.get('speaker_context') or seg['title']}\nSummary: {seg.get('summary', '')}\n\nTranscript lines:\n{text}"
    res = sl.chat_json(cfg, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}])
    times = [t for t, _ in lines]
    snap = lambda s: min(times, key=lambda t: abs(t - s))  # noqa: E731 - nearest line time
    stages = []
    for st in res.get("stages") or []:
        name = str(st.get("stage", "")).strip().lower().replace(" ", "_")
        if name not in STAGES or not isinstance(st.get("start"), (int, float)):
            continue
        start = snap(st["start"])
        if stages and start <= stages[-1]["start"]:
            continue  # keep strict time order
        if stages and stages[-1]["stage"] == name:
            continue  # same stage again right away: one stage
        stages.append({"stage": name, "start": start})
    if not stages:
        return None
    stages[0]["start"] = seg["start_seconds"]
    stages = tidy(stages, seg["end_seconds"])
    given = {}
    for x in res.get("tone") or []:
        try:
            given[snap(float(x["t"]))] = max(-2, min(2, round(float(x["v"]))))
        except (KeyError, TypeError, ValueError):
            continue
    tone, last = [], 0
    for t in times:  # one value per line; a missing one repeats the one before
        last = given.get(t, last)
        tone.append([t, last])
    return {"stages": stages, "tone": tone, "model": cfg.get("model") or "", "reviewed": False}


def show(segs, ids):
    for s in segs:
        if ids and s["id"] not in ids or not s.get("arc"):
            continue
        arc = s["arc"]
        print(f"\n{s['id']}  ({'verified' if s.get('verified') else 'draft'})  {s.get('speaker_context') or s['title']}")
        bounds = [st["start"] for st in arc["stages"][1:]] + [s["end_seconds"]]
        for st, end in zip(arc["stages"], bounds):
            tones = [v for t, v in arc["tone"] if st["start"] <= t < end]
            avg = sum(tones) / len(tones) if tones else 0
            print(f"  {st['start'] - s['start_seconds']:>4}s-{end - s['start_seconds']:>4}s  {st['stage']:<14} tone {avg:+.1f}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--redo", nargs="*", help="label these clip ids again")
    ap.add_argument("--show", nargs="*", help="print arcs (all, or these ids)")
    ap.add_argument("--all", action="store_true", help="also label unverified drafts")
    a = ap.parse_args()
    segs = json.loads(sl.SEGMENTS.read_text())
    if a.show is not None:
        show(segs, set(a.show))
        return
    cfg = sl.env()
    # The model chat_json will use, recorded with each arc.
    cfg["model"] = cfg.get("SHORTLIST_MODEL") or (
        "gpt-4.1-mini" if cfg.get("SHORTLIST_LLM") == "openai" else cfg.get("LLM_MODEL", "openai/gpt-oss-120b"))
    redo = set(a.redo or [])
    todo = [s for s in segs if not s["id"].startswith("TEMPLATE") and (s.get("verified") or a.all or s["id"] in redo)
            and (s["id"] in redo or not s.get("arc")) and len(clip_lines(s)) >= 2]
    print(f"{len(todo)} clips to label.")
    for i, s in enumerate(todo, 1):
        try:
            arc = label(cfg, s)
        except RuntimeError as e:
            print(f"  [{i}/{len(todo)}] {s['id']}: error {e}")
            continue
        if not arc:
            print(f"  [{i}/{len(todo)}] {s['id']}: no usable arc")
            continue
        s["arc"] = arc
        sl.SEGMENTS.write_text(json.dumps(segs, ensure_ascii=False, indent=2) + "\n")
        print(f"  [{i}/{len(todo)}] {s['id']}: " + " → ".join(st["stage"] for st in arc["stages"]))
    print("Done. Review with --show, then run the seed.")


if __name__ == "__main__":
    main()
