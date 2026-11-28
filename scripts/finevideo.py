#!/usr/bin/env python3
"""Find personal-story videos in Hugging Face's FineVideo dataset and import their timed transcripts.

  python3 scripts/finevideo.py scan   [--files 40 | --all]  # read metadata + transcripts from N (or all) data files
  python3 scripts/finevideo.py report                        # writes data/finevideo/report.md
  python3 scripts/finevideo.py import [--per-situation 8]    # best candidates -> data/transcripts + videos.tsv

FineVideo (HuggingFaceFV/finevideo) has ~43,700 Creative Commons YouTube videos with time-coded speech-to-text.
Each data file is ~470 MB because it also holds the videos; `scan` reads only the small "json" column with HTTP
range requests, so no video is downloaded. Files are picked evenly across the dataset and cached per file, so a
later, larger scan continues where the last one stopped.

After `import`, continue with the usual pipeline:
  python3 scripts/shortlist.py index    # embed the new transcripts for search
  python3 scripts/shortlist.py mine     # AI judge finds story moments
  python3 scripts/shortlist.py report   # you watch them, then `approve`

Needs HF_TOKEN (after accepting the dataset's terms on huggingface.co) and, for `import`, YOUTUBE_API_KEY, both in
supabase/functions/.env. Requires pyarrow (python3 -m pip install --user pyarrow). Nothing here is shown to
participants: only clips you verify in data/segments.json are.
"""
import argparse
import collections
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import shortlist as sl  # noqa: E402  (situation cards, keywords, videos.tsv helpers)

try:
    import pyarrow.parquet as pq
except ImportError:
    sys.exit("pyarrow is needed: python3 -m pip install --user pyarrow")

DATASET = "HuggingFaceFV/finevideo"
N_FILES = 1357
OUT = sl.DATA / "finevideo"
REPORT = OUT / "report.md"

# First-person story language: the speaker describing what happened to them, not giving advice or explaining a topic.
STORY = re.compile(r"\bI (was|got|felt|lost|had|didn't|couldn't|thought|remember|decided|realized|realised|failed|"
                   r"cried|quit|moved|started|tried|wanted|struggled|went through)\b|\bmy (job|boss|parents|mum|mom|dad|"
                   r"girlfriend|boyfriend|wife|husband|friends|exam|grades|team|company)\b", re.I)

# FineVideo's own fine categories where people most often tell their own story (from the 40-file pilot). Videos in
# these need fewer topic words and less first-person density to count; everything else needs strong signals on both.
STORY_FINE = {
    "Mental Health Tips", "Storytime", "Daily Vlogs", "Family Vlogs", "Travel Vlogs", "Q&A Sessions",
    "Motivational Talks", "TED Talks", "Entrepreneurship", "Celebrity Interviews", "Expert Interviews",
    "Documentary Profiles", "Parenting Tips", "Stand-up", "Career Highlights",
}
# Categories that matched keywords in the pilot but were never personal stories (car parts, games, products).
NOISE_PARENT = {"Automotive", "Sports"}
NOISE_FINE = {"Game Reviews", "Let's Plays", "Walkthroughs", "Gaming Livestreams", "Gameplay Tutorials", "Remixes",
              "Toy Collections", "Memorabilia", "Makeup Tutorials", "Skincare Routines", "Fashion Hauls",
              "Recipe Videos", "Car Reviews", "Car Modifications", "Match Replays", "Covers", "Language Lessons",
              "Pronunciation Guides", "Music Videos", "Karaoke"}
# Titles that are clearly unsuitable for a study about everyday setbacks (sexual content, mostly).
UNSUITABLE = re.compile(r"virgin|porn|\bsex|nsfw|onlyfans|xxx|stripper|\bscene\b|karaoke", re.I)
SCAN_VERSION = 2  # bump when the rules for keeping a transcript change; older cache files are re-read
SCAN = OUT / f"scan-v{SCAN_VERSION}"  # one .jsonl per data file: a compact record per video (+ transcript for candidates)


def env():
    vals = {}
    f = sl.ROOT / "supabase" / "functions" / ".env"
    if f.exists():
        for line in f.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class RangeFile:
    """Read-only, seekable view of a remote file using HTTP Range requests, with a small block cache.
    The Hugging Face URL redirects to a signed storage URL; only that first request carries the token."""
    BLOCK = 1 << 21

    def __init__(self, url, token):
        req = urllib.request.Request(url, method="HEAD", headers={"Authorization": f"Bearer {token}"})
        opener = urllib.request.build_opener(_NoRedirect)
        try:
            r = opener.open(req, timeout=60)
            self.url, self.size = url, int(r.headers["Content-Length"])
            self.headers = {"Authorization": f"Bearer {token}"}
        except urllib.error.HTTPError as e:
            if e.code not in (301, 302, 303, 307, 308):
                raise RuntimeError(f"HTTP {e.code} for {url}: did you accept the dataset terms on huggingface.co?")
            self.url = urllib.parse.urljoin(url, e.headers["Location"])
            self.headers = {}
            with urllib.request.urlopen(urllib.request.Request(self.url, method="HEAD"), timeout=60) as r2:
                self.size = int(r2.headers["Content-Length"])
        self.pos = 0
        self.cache = collections.OrderedDict()
        self.fetched = 0
        self.closed = False

    def _block(self, i):
        if i in self.cache:
            self.cache.move_to_end(i)
            return self.cache[i]
        start, end = i * self.BLOCK, min(self.size, (i + 1) * self.BLOCK) - 1
        for attempt in range(5):
            try:
                req = urllib.request.Request(self.url, headers={**self.headers, "Range": f"bytes={start}-{end}"})
                with urllib.request.urlopen(req, timeout=120) as r:
                    data = r.read()
                break
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                if attempt == 4:
                    raise
                time.sleep(3 * (attempt + 1))
        self.fetched += len(data)
        self.cache[i] = data
        if len(self.cache) > 48:
            self.cache.popitem(last=False)
        return data

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        n = max(0, min(n, self.size - self.pos))
        out = bytearray()
        while n > 0:
            i, off = divmod(self.pos, self.BLOCK)
            chunk = self._block(i)[off:off + n]
            out += chunk
            self.pos += len(chunk)
            n -= len(chunk)
        return bytes(out)

    def seek(self, pos, whence=0):
        self.pos = pos if whence == 0 else self.pos + pos if whence == 1 else self.size + pos
        return self.pos

    def tell(self):
        return self.pos

    def seekable(self):
        return True

    def readable(self):
        return True

    def writable(self):
        return False

    def close(self):
        self.closed = True

    def flush(self):
        pass


def secs(ts):
    h, m, s = ts.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def to_rows(timecoded):
    """FineVideo's [{"start": "00:00:04.546", "end": ..., "text": ...}] -> our [{"text", "start", "duration"}]."""
    rows = []
    for t in timecoded or []:
        try:
            start, end = secs(t["start"]), secs(t["end"])
        except (KeyError, ValueError, AttributeError):
            continue
        text = str(t.get("text", "")).strip()
        if text:
            rows.append({"text": text, "start": round(start, 2), "duration": round(max(0.1, end - start), 2)})
    return rows


def record(j):
    """Compact record for one video, with keyword hits per situation card and a first-person story score."""
    vid = str(j.get("original_json_filename") or "").removesuffix(".json")
    text = str(j.get("text_to_speech") or "")
    low = text.lower()
    words = max(1, len(text.split()))
    hits = {sid: len(re.findall(s["keywords"], low)) for sid, s in sl.SCENARIOS.items()}
    story = len(STORY.findall(text))
    return {
        "id": vid, "title": j.get("youtube_title") or "", "channel": j.get("youtube_channel") or "",
        "category": j.get("content_parent_category") or "", "fine": j.get("content_fine_category") or "",
        "duration": int(j.get("duration_seconds") or 0), "words": words, "age_limit": j.get("youtube_age_limit") or 0,
        "story": story, "story_per_1k": round(1000 * story / words, 1), "hits": {k: v for k, v in hits.items() if v},
    }


def story_category(r):
    return r["fine"] in STORY_FINE


def candidate_for(r):
    """Situations this video may have a personal story for: enough topic words and enough first-person telling.
    Story-friendly categories get a lower bar; known noise categories are skipped."""
    if (r["age_limit"] or r["duration"] < 120 or r["category"] in NOISE_PARENT or r["fine"] in NOISE_FINE
            or UNSUITABLE.search(r["title"])):
        return []
    if story_category(r):
        if r["story"] < 5 or r["story_per_1k"] < 4:
            return []
        return [sid for sid, n in r["hits"].items() if n >= 2]
    if r["story"] < 8 or r["story_per_1k"] < 6:
        return []
    return [sid for sid, n in r["hits"].items() if n >= 4]


def scan_file(i, token):
    """Read one data file's json column and cache a record per video. Returns (videos, candidates, MB read)."""
    url = f"https://huggingface.co/datasets/{DATASET}/resolve/main/data/train-{i:05d}-of-{N_FILES:05d}.parquet"
    f = RangeFile(url, token)
    table = pq.ParquetFile(f).read(columns=["json"])
    lines, cands = [], 0
    for j in table.column("json").to_pylist():
        if isinstance(j, str):
            j = json.loads(j)
        r = record(j)
        if not r["id"]:
            continue
        if candidate_for(r):
            r["transcript"] = to_rows(j.get("timecoded_text_to_speech"))
            cands += 1
        lines.append(json.dumps(r, ensure_ascii=False))
    tmp = SCAN / f"{i:05d}.tmp"
    tmp.write_text("\n".join(lines) + "\n")
    tmp.rename(SCAN / f"{i:05d}.jsonl")  # only complete files count as scanned
    return len(lines), cands, f.fetched / 2**20


def cmd_scan(a):
    token = env().get("HF_TOKEN")
    if not token:
        sys.exit("Add HF_TOKEN to supabase/functions/.env (and accept the dataset terms on huggingface.co).")
    SCAN.mkdir(parents=True, exist_ok=True)
    n_files = N_FILES if a.all else min(a.files, N_FILES)
    step = N_FILES / n_files
    picks = sorted({int(i * step) for i in range(n_files)})
    todo = [i for i in picks if not (SCAN / f"{i:05d}.jsonl").exists()]
    print(f"{len(picks)} files picked across the dataset, {len(todo)} not scanned yet ({a.workers} at a time).", flush=True)
    total_mb, total_v, total_c, failed, t0 = 0.0, 0, 0, [], time.time()
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        futures = {pool.submit(scan_file, i, token): i for i in todo}
        for n, fut in enumerate(as_completed(futures), 1):
            i = futures[fut]
            try:
                v, c, mb = fut.result()
            except Exception as e:  # noqa: BLE001 - keep going; the file is retried on the next run
                failed.append(i)
                print(f"  [{n}/{len(todo)}] file {i}: failed ({e})", flush=True)
                continue
            total_mb, total_v, total_c = total_mb + mb, total_v + v, total_c + c
            if n % 25 == 0 or n == len(todo):
                left = (time.time() - t0) / n * (len(todo) - n)
                print(f"  [{n}/{len(todo)}] {total_v} videos, {total_c} candidates, {total_mb:.0f} MB read, "
                      f"~{left / 60:.0f} min left", flush=True)
    print(f"Read {total_mb:.0f} MB in {(time.time() - t0) / 60:.1f} min." +
          (f" {len(failed)} files failed; run scan again to retry them." if failed else "") + " Run `report` next.")


def load_scan():
    recs = []
    for p in sorted(SCAN.glob("*.jsonl")):
        recs += [json.loads(line) for line in p.read_text().splitlines() if line.strip()]
    return recs


def ranked(recs):
    """Per situation, candidates best first: topic words (capped) plus first-person story density."""
    by = collections.defaultdict(list)
    for r in recs:
        for sid in candidate_for(r):
            by[sid].append((min(r["hits"][sid], 10) * 2 + r["story_per_1k"] + (8 if story_category(r) else 0), r))
    return {sid: [r for _, r in sorted(v, key=lambda x: -x[0])] for sid, v in by.items()}


def cmd_report(a):
    recs = load_scan()
    if not recs:
        sys.exit("Nothing scanned yet. Run `scan` first.")
    files = len(list(SCAN.glob("*.jsonl")))
    cats = collections.Counter(r["category"] for r in recs)
    fine = collections.Counter(f"{r['category']} / {r['fine']}" for r in recs)
    story = [r for r in recs if r["story"] >= 8 and r["story_per_1k"] >= 6]
    by = ranked(recs)
    out = [f"# FineVideo scan: {len(recs)} videos from {files} of {N_FILES} data files", "",
           f"First-person story videos (by wording): **{len(story)}** ({100 * len(story) / len(recs):.0f}%). "
           f"Candidates for at least one situation: **{len({r['id'] for v in by.values() for r in v})}**.", "",
           "## Candidates per situation", ""]
    for sid, s in sl.SCENARIOS.items():
        out.append(f"- {s['label']} (`{sid}`): {len(by.get(sid, []))}")
    out += ["", "## Content categories", ""] + [f"- {c or '(none)'}: {n}" for c, n in cats.most_common()]
    out += ["", "## Most common fine categories", ""] + [f"- {c}: {n}" for c, n in fine.most_common(25)]
    for sid, s in sl.SCENARIOS.items():
        if not by.get(sid):
            continue
        out += ["", f"## {s['label']} (`{sid}`)", ""]
        for r in by[sid][:10]:
            out.append(f"- [{r['title'][:90]}](https://www.youtube.com/watch?v={r['id']}) · {r['channel']} · "
                       f"{r['duration'] // 60} min · {r['category']} / {r['fine']} · topic words {r['hits'][sid]}, "
                       f"story {r['story_per_1k']}/1k")
    OUT.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n".join(out) + "\n")
    print("\n".join(out[:4 + len(sl.SCENARIOS) + 3]))
    print(f"\nFull report: {REPORT.relative_to(sl.ROOT)}")


def youtube_status(ids, key):
    """{id: (ok, why)} from the YouTube Data API: public, embeddable and not age-restricted (1 unit per 50 ids)."""
    out = {}
    for i in range(0, len(ids), 50):
        q = urllib.parse.urlencode({"part": "status,contentDetails", "id": ",".join(ids[i:i + 50]), "key": key})
        with urllib.request.urlopen(f"https://www.googleapis.com/youtube/v3/videos?{q}", timeout=30) as r:
            items = {v["id"]: v for v in json.loads(r.read()).get("items", [])}
        for vid in ids[i:i + 50]:
            v = items.get(vid)
            if not v:
                out[vid] = (False, "removed or private")
            elif v["status"].get("privacyStatus") != "public":
                out[vid] = (False, v["status"].get("privacyStatus"))
            elif not v["status"].get("embeddable"):
                out[vid] = (False, "embedding disabled")
            elif v["contentDetails"].get("contentRating", {}).get("ytRating") == "ytAgeRestricted":
                out[vid] = (False, "age-restricted")
            else:
                out[vid] = (True, "ok")
    return out


def cmd_import(a):
    key = env().get("YOUTUBE_API_KEY")
    if not key:
        sys.exit("Add YOUTUBE_API_KEY to supabase/functions/.env.")
    recs = {r["id"]: r for r in load_scan() if r.get("transcript")}
    by = ranked(recs.values())
    picks = {}
    for sid in a.situation or list(sl.SCENARIOS):
        for r in by.get(sid, [])[: a.per_situation]:
            picks.setdefault(r["id"], sid)
    if not picks:
        sys.exit("No candidates. Run `scan` (and `report`) first.")
    status = youtube_status(list(picks), key)
    videos = sl.read_videos()
    sl.TRANSCRIPTS.mkdir(parents=True, exist_ok=True)
    added = 0
    for vid, sid in picks.items():
        ok, why = status[vid]
        r = recs[vid]
        if not ok:
            print(f"  skip {vid} ({why}): {r['title'][:70]}")
            continue
        (sl.TRANSCRIPTS / f"{vid}.json").write_text(json.dumps(r["transcript"]))
        if vid not in videos:
            d = r["duration"]
            videos[vid] = {"id": vid, "channel": r["channel"], "duration": f"{d // 3600}:{d // 60 % 60:02d}:{d % 60:02d}",
                           "title": r["title"], "scenario": sid}
        added += 1
        print(f"  + [{sid}] {vid} {r['title'][:70]}")
    sl.write_videos(videos)
    print(f"\n{added} transcripts imported. Next: python3 scripts/shortlist.py index, then mine.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("--files", type=int, default=40, help="data files to read, spread across the dataset (default 40)")
    s.add_argument("--all", action="store_true", help=f"read all {N_FILES} data files (~1.4 GB, cached per file)")
    s.add_argument("--workers", type=int, default=6, help="files read in parallel (default 6)")
    sub.add_parser("report")
    s = sub.add_parser("import")
    s.add_argument("--situation", action="append", choices=list(sl.SCENARIOS))
    s.add_argument("--per-situation", type=int, default=8, help="best candidates per situation (default 8)")
    a = ap.parse_args()
    {"scan": cmd_scan, "report": cmd_report, "import": cmd_import}[a.cmd](a)


if __name__ == "__main__":
    main()
