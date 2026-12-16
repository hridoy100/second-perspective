#!/usr/bin/env python3
"""Draft longer bounds for short verified clips, so storyline moments can come closer to 3 minutes.

  SHORTLIST_LLM=openai python3 scripts/widen.py             # draft new bounds for verified clips under 75 s
  SHORTLIST_LLM=openai python3 scripts/widen.py --under 90  # ...or under another length
  SHORTLIST_LLM=openai python3 scripts/widen.py --redo ID   # draft these clips again
  python3 scripts/widen.py apply ID [ID ...]                # after watching: use the drafted bounds for these clips

Drafting changes nothing in segments.json. It writes data/shortlist/longer_clips.json and data/shortlist/longer_clips.md:
for each clip, the current and drafted bounds, a link that opens at the drafted start, what the extra time adds before
and after, and any sensitive words in the new range. The AI reads the transcript around the clip (up to 90 s each
side) and keeps the story whole: starting where the speaker begins the story, ending where they finish it, and
stopping before ads, an interviewer's next question, another topic or another clip from the same video.

`apply` sets the clip's new start and end (its id stays the same), refreshes transcript_lines and transcript_excerpt,
updates its summary fields from the draft, removes its arc (relabel with arcs.py) and notes the change in review_note.
Run it only for clips you have watched over the new range; verified stays as it was.
Uses the same AI settings as shortlist.py (SHORTLIST_LLM=openai for OpenAI).
"""
import argparse
import datetime
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import shortlist as sl  # noqa: E402

DRAFTS = sl.OUT / "longer_clips.json"
REPORT = sl.OUT / "longer_clips.md"
CONTEXT = 90  # seconds of transcript read on each side of the clip
MIN_LEN, MAX_LEN = 75, 150

SYSTEM = f"""You widen a short video clip used in a study on reframing setbacks, so it tells the speaker's story whole.
A participant sees moments from it: someone describing a setback like theirs, how their view shifted, and what helped.
You get the transcript around the clip, one line each, starting with its line number and time in seconds. Lines
marked "*" are the current clip; lines marked "x" belong to another clip from the same video and must stay outside.

Choose a new first and last line:
- Keep every current line. Start where the speaker begins this story or the setup it needs (what happened, who they
  were), at the start of a sentence; end where they finish the thought, at the end of a sentence.
- Aim for {MIN_LEN}-{MAX_LEN} seconds, but add only what belongs to this story: how it felt, what changed, what they
  did, where they are now. Stop before a sponsor or ad, an interviewer's next question or a new topic, small talk,
  another person's unrelated story, or graphic detail (violence, abuse, self-harm, drugs).
- If nothing around it adds to the story (a film scene, a song, a talk that moves on), keep the current bounds.
Then describe the widened clip from its words only.

Caption lines break mid-sentence, so also give the first 3-6 words the clip starts on (exactly as written in the
first line) and the last 3-6 words it ends on (exactly as written in the last line). The last words must finish a
sentence: read on past them, and if the words that follow still belong to the same sentence ("...thank them for
their" goes on with "time"), end later, where the sentence is complete.
Return ONLY JSON:
{{"first_line": <number>, "first_words": "<words>", "last_line": <number>, "last_words": "<words>",
 "keep": <true if you kept the current bounds>,
 "added_before": "<one short sentence on what the lines before the clip add, or ''>",
 "added_after": "<one short sentence on what the lines after the clip add, or ''>",
 "challenge": "<the speaker's setback, one sentence>", "how_they_coped": "<what helped or changed, one sentence, or ''>",
 "summary": "<2-3 sentences on what the widened clip says>", "concerns": "<anything a reviewer should check, or ''>"}}"""


def fmt(sec):
    return sl.fmt(int(sec))


def rows_around(seg, segs):
    rows = [r for r in sl.load_transcript(seg["video_id"]) or [] if r.get("text", "").strip()]
    a, b = seg["start_seconds"], seg["end_seconds"]
    others = [(s["start_seconds"], s["end_seconds"]) for s in segs
              if s is not seg and s["video_id"] == seg["video_id"] and s.get("verified")]
    out = []
    for r in rows:
        t = r["start"]
        if not (a - CONTEXT <= t < b + CONTEXT):
            continue
        inside = a - 1 <= t < b
        taken = not inside and any(x - 1 <= t < y for x, y in others)
        out.append({"t": t, "text": re.sub(r"\s+", " ", r["text"]).strip(), "mark": "*" if inside else "x" if taken else " "})
    # When each line stops: the next line's start (or its own duration for the last).
    for r, nxt in zip(out, out[1:]):
        r["stop"] = nxt["t"]
    if out:
        last = next((r for r in rows if r["start"] > out[-1]["t"]), None)
        out[-1]["stop"] = last["start"] if last else out[-1]["t"] + 6
    return out


def draft(cfg, seg, segs):
    lines = rows_around(seg, segs)
    inside = [i for i, r in enumerate(lines) if r["mark"] == "*"]
    if not inside:
        return None
    text = "\n".join(f"{r['mark']}{i}. ({int(r['t'])}s) {r['text'][:300]}" for i, r in enumerate(lines))
    who = f"Speaker: {seg.get('speaker_context') or ''}. Current summary: {seg.get('summary') or seg.get('challenge') or ''}"
    out = sl.chat_json(cfg, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": f"{who}\n\n{text}"}])
    try:
        i, j = int(out["first_line"]), int(out["last_line"])
    except (KeyError, TypeError, ValueError):
        return None
    # Keep every current line, never cross another clip, and stay within the length limit.
    i, j = min(max(0, i), inside[0]), max(min(len(lines) - 1, j), inside[-1])
    while i < inside[0] and any(r["mark"] == "x" for r in lines[i:inside[0]]):
        i += 1
    while j > inside[-1] and any(r["mark"] == "x" for r in lines[inside[-1] + 1:j + 1]):
        j -= 1
    # Captions break mid-sentence: a start or end inside a line is timed by its position in the line.
    def within(k, key, after):
        words = re.sub(r"\s+", " ", str(out.get(key) or "")).strip().lower()
        line = lines[k]["text"].lower()
        pos = line.find(words) if words else -1
        if pos < 0:
            return None
        chars = pos + len(words) if after else pos
        return lines[k]["t"] + (lines[k]["stop"] - lines[k]["t"]) * chars / max(1, len(line))
    s_at, e_at = within(i, "first_words", False), within(j, "last_words", True)
    start = int(s_at) if s_at is not None and i < inside[0] else int(lines[i]["t"])
    end = int(e_at + 0.9) if e_at is not None and j > inside[-1] else int(round(lines[j]["stop"]))
    # With punctuated captions, an end that is not at a sentence end moves on to the next one (within 15 s).
    if j >= inside[-1] and sum(bool(re.search(r"[.!?]", r["text"])) for r in lines) * 3 >= len(lines):
        words = re.sub(r"\s+", " ", str(out.get("last_words") or "")).strip()
        if not re.search(r"[.!?][\"')]?$", words):
            k, rest = j, lines[j]["text"]
            pos = rest.lower().find(words.lower())
            rest = rest[pos + len(words):] if words and pos >= 0 else ""
            offset = len(lines[j]["text"]) - len(rest)
            while k < len(lines) and lines[k]["t"] < end + 15 and lines[k]["mark"] != "x":
                m = re.search(r"[.!?]", rest)
                if m:
                    chars = offset + m.end()
                    end = int(lines[k]["t"] + (lines[k]["stop"] - lines[k]["t"]) * chars / max(1, len(lines[k]["text"])) + 0.9)
                    out["last_words"] = lines[k]["text"][:chars].split(" ")[-6:] and " ".join(lines[k]["text"][:chars].split(" ")[-6:])
                    break
                k += 1
                rest, offset = (lines[k]["text"], 0) if k < len(lines) else ("", 0)
    start, end = min(start, seg["start_seconds"]), max(end, seg["end_seconds"])
    while end - start > MAX_LEN + 20 and j > inside[-1]:
        j -= 1
        end = max(int(round(lines[j]["stop"])), seg["end_seconds"])
    while end - start > MAX_LEN + 20 and i < inside[0]:
        i += 1
        start = min(int(lines[i]["t"]), seg["start_seconds"])
    clean = lambda k, n: re.sub(r"\s+", " ", str(out.get(k) or "")).strip()[:n]
    # A few seconds more is not worth a review: keep the clip as it is.
    small = (seg["start_seconds"] - start) + (end - seg["end_seconds"]) < 10
    return {
        "id": seg["id"], "video_id": seg["video_id"], "title": seg["title"],
        "start": seg["start_seconds"], "end": seg["end_seconds"], "new_start": start, "new_end": end,
        "keep": bool(out.get("keep")) or small,
        "added_before": clean("added_before", 300), "added_after": clean("added_after", 300),
        "challenge": clean("challenge", 300), "how_they_coped": clean("how_they_coped", 300),
        "summary": clean("summary", 700), "concerns": clean("concerns", 300),
        "flags": sl.sensitive_flags(seg["video_id"], start, end),
        "first_words": clean("first_words", 80) or lines[i]["text"][:80], "last_words": clean("last_words", 300)[-80:] or lines[j]["text"][-80:],
    }


def write_report(drafts):
    longer = [d for d in drafts.values() if not d["keep"]]
    kept = [d for d in drafts.values() if d["keep"]]
    out = ["# Longer clips (drafts)", "",
           "Drafted by `scripts/widen.py`; **nothing here is in segments.json yet.** For each clip, open the link (it starts",
           "at the drafted start), watch to the drafted end, and if the added parts are suitable run",
           "`python3 scripts/widen.py apply CLIP_ID` (several ids at once is fine). Then relabel the arcs",
           "(`SHORTLIST_LLM=openai python3 scripts/arcs.py`) and run the seed.", ""]
    for d in sorted(longer, key=lambda d: d["end"] - d["start"]):
        warn = f" ⚠️ **mentions: {', '.join(d['flags'])}**" if d["flags"] else ""
        out += [f"## {d['id']}{warn}", "",
                f"[{d['title']}](https://www.youtube.com/watch?v={d['video_id']}&t={d['new_start']}s)  ",
                f"Now {fmt(d['start'])}–{fmt(d['end'])} ({d['end'] - d['start']} s) → drafted "
                f"**{fmt(d['new_start'])}–{fmt(d['new_end'])} ({d['new_end'] - d['new_start']} s)**  "]
        if d["new_start"] < d["start"]:
            out.append(f"- Before ({d['start'] - d['new_start']} s): {d['added_before'] or '—'} Starts: “{d['first_words']}…”")
        if d["new_end"] > d["end"]:
            out.append(f"- After ({d['new_end'] - d['end']} s): {d['added_after'] or '—'} Ends: “…{d['last_words']}”")
        out.append(f"- Summary: {d['summary']}")
        if d["concerns"]:
            out.append(f"- Check: {d['concerns']}")
        out.append("")
    if kept:
        out += ["## Kept as they are", ""] + [f"- {d['id']} ({d['end'] - d['start']} s): " + (
            "only a few seconds to add" if not d["concerns"] and (d["new_start"], d["new_end"]) != (d["start"], d["end"])
            else d["concerns"] or "nothing around it adds to the story") for d in kept] + [""]
    REPORT.write_text("\n".join(out))


def cmd_draft(a):
    segs = json.loads(sl.SEGMENTS.read_text())
    drafts = json.loads(DRAFTS.read_text()) if DRAFTS.exists() else {}
    redo = set(a.redo or [])
    todo = [s for s in segs if s.get("verified") and (s["id"] in redo or (
        s["end_seconds"] - s["start_seconds"] < a.under and s["id"] not in drafts))]
    cfg = sl.env()
    print(f"{len(todo)} clips to draft.")
    for n, s in enumerate(todo, 1):
        try:
            d = draft(cfg, s, segs)
        except RuntimeError as e:
            print(f"  [{n}/{len(todo)}] {s['id']}: error {e}")
            continue
        if not d:
            print(f"  [{n}/{len(todo)}] {s['id']}: no usable draft")
            continue
        drafts[s["id"]] = d
        DRAFTS.parent.mkdir(parents=True, exist_ok=True)
        DRAFTS.write_text(json.dumps(drafts, indent=2, ensure_ascii=False) + "\n")
        what = "kept" if d["keep"] else f"{d['end'] - d['start']} s → {d['new_end'] - d['new_start']} s"
        print(f"  [{n}/{len(todo)}] {s['id']}: {what}" + (f"  mentions: {', '.join(d['flags'])}" if d["flags"] else ""))
    write_report(drafts)
    print(f"Drafts in {REPORT.relative_to(sl.ROOT)}. Watch them, then `python3 scripts/widen.py apply ID ...`.")


def cmd_apply(ids):
    segs = json.loads(sl.SEGMENTS.read_text())
    drafts = json.loads(DRAFTS.read_text()) if DRAFTS.exists() else {}
    today = datetime.date.today().isoformat()
    for cid in ids:
        d, s = drafts.get(cid), next((x for x in segs if x["id"] == cid), None)
        if not d or not s or d["keep"]:
            print(f"  {cid}: no draft to apply")
            continue
        if (s["start_seconds"], s["end_seconds"]) != (d["start"], d["end"]):
            print(f"  {cid}: its bounds changed since the draft; draft it again with --redo")
            continue
        a, b = d["new_start"], d["new_end"]
        rows = sl.load_transcript(s["video_id"]) or []
        s.update({
            "start_seconds": a, "end_seconds": b,
            "challenge": d["challenge"] or s.get("challenge", ""),
            "how_they_coped": d["how_they_coped"] or s.get("how_they_coped"),
            "summary": d["summary"] or s.get("summary", ""),
            "transcript_excerpt": re.sub(r"\[\s*__\s*\]", "[bleep]", " ".join(r["text"] for r in rows if a <= r["start"] < b))[:3000],
            "transcript_lines": sl.segment_lines(s["video_id"], a, b),
            "review_note": (s.get("review_note") or "") + f" Widened on {today} from {fmt(d['start'])}–{fmt(d['end'])} to {fmt(a)}–{fmt(b)}.",
        })
        s.pop("arc", None)
        if d["flags"]:
            print(f"  {cid}: the new range mentions {', '.join(d['flags'])}; add a content warning if it applies")
        print(f"  {cid}: now {fmt(a)}–{fmt(b)} ({b - a} s)")
    sl.SEGMENTS.write_text(json.dumps(segs, indent=2, ensure_ascii=False) + "\n")
    print("Relabel their arcs (SHORTLIST_LLM=openai python3 scripts/arcs.py), then run the seed.")


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "apply":
        cmd_apply(sys.argv[2:])
        return
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--under", type=int, default=75, help="draft verified clips shorter than this many seconds")
    ap.add_argument("--redo", nargs="*", help="draft these clip ids again")
    cmd_draft(ap.parse_args())


if __name__ == "__main__":
    main()
