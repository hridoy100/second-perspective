#!/usr/bin/env python3
"""Fetch a YouTube transcript to help curate segments.

  pip install youtube-transcript-api
  python3 scripts/fetch_transcript.py VIDEO_ID                      # whole transcript with timestamps
  python3 scripts/fetch_transcript.py VIDEO_ID --grep rejected      # lines containing a word (+ context)
  python3 scripts/fetch_transcript.py VIDEO_ID --start 412 --end 498   # plain excerpt for segments.json

Transcripts are cached in data/transcripts/ (git-ignored). Use them only to locate and
describe clips; the site always plays the original video through YouTube's embed.
"""
import argparse
import json
import pathlib
import sys

CACHE = pathlib.Path(__file__).resolve().parent.parent / "data" / "transcripts"


def load(video_id):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{video_id}.json"
    if f.exists():
        return json.loads(f.read_text())
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except ImportError:
        sys.exit("Run: pip install youtube-transcript-api")
    api = YouTubeTranscriptApi
    if hasattr(api, "get_transcript"):  # library < 1.0
        rows = api.get_transcript(video_id, languages=["en", "en-US"])
    else:  # library >= 1.0
        fetched = api().fetch(video_id, languages=["en", "en-US"])
        rows = [{"text": s.text, "start": s.start, "duration": s.duration} for s in fetched]
    f.write_text(json.dumps(rows))
    return rows


def ts(sec):
    sec = int(sec)
    return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video_id")
    ap.add_argument("--start", type=float)
    ap.add_argument("--end", type=float)
    ap.add_argument("--grep")
    ap.add_argument("--context", type=int, default=3, help="lines of context for --grep")
    a = ap.parse_args()

    rows = load(a.video_id)
    if a.start is not None and a.end is not None:
        text = " ".join(r["text"].replace("\n", " ") for r in rows if a.start <= r["start"] < a.end)
        print(text.strip())
        return
    if a.grep:
        word = a.grep.lower()
        for i, r in enumerate(rows):
            if word in r["text"].lower():
                lo, hi = max(0, i - a.context), min(len(rows), i + a.context + 1)
                print(f"--- {ts(rows[lo]['start'])}  (start_seconds={int(rows[lo]['start'])})")
                for rr in rows[lo:hi]:
                    print(f"  [{ts(rr['start'])}] {rr['text']}")
        return
    for r in rows:
        print(f"[{ts(r['start'])}] {r['text']}")


if __name__ == "__main__":
    main()
