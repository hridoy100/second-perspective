#!/usr/bin/env python3
"""Find candidate video clips automatically, so people only have to watch and approve them.

  python3 scripts/shortlist.py search --scenario layoff         # find videos on the proposal channels
  python3 scripts/shortlist.py fetch                            # download transcripts (or tells you which to paste)
  python3 scripts/shortlist.py scan  [--scenario layoff]        # AI reads the transcripts and finds story moments
  python3 scripts/shortlist.py report                           # writes data/shortlist/shortlist.md to review
  python3 scripts/shortlist.py approve CANDIDATE_ID [...]       # copies approved candidates into segments.json
  python3 scripts/shortlist.py check                            # YouTube API: can each clip's video still be shown?
  python3 scripts/shortlist.py discovered                       # send transcripts for videos the discover function found
  python3 scripts/shortlist.py pull                             # copy clips approved on the site into segments.json

Automatic discovery (supabase/functions/discover): when a participant's storyline has a gap, the site searches YouTube
on its own and queues new videos. YouTube offers no caption download for other people's videos through its API, so
the transcripts come from this machine: `discovered` fetches them (or uses pasted ones, as for `fetch`) and sends them
to the function, whose AI finds and screens the moments. Review them on the site at #/videos, then run `pull`.

How it works
  1. `search` looks up YouTube for each situation card (with the YouTube Data API when YOUTUBE_API_KEY is set) and keeps videos from the proposal's channels
     (data/shortlist/videos.tsv; you can also add video ids or links to it by hand, one per line).
  2. `fetch` saves each transcript to data/transcripts/. If YouTube blocks the download, copy the transcript from
     YouTube instead: under the video click "...more" -> "Show transcript", select all of it (timestamps on),
     copy, and save it as data/transcripts/pasted/VIDEO_ID.txt.
  3. `scan` cuts each transcript into ~2.5-minute pieces, keeps the pieces with the most relevant words
     (cheap, no AI), and asks the AI whether each one is a personal story that fits a situation card, where it
     starts and ends, and whether it's safe. Results are cached, so a stopped scan continues where it left off.
  4. `report` lists the candidates by situation, best first, with a link that opens at the start time.
  5. You watch them. `approve` adds the ones you like to data/segments.json with "verified": false, ready for
     the usual check by the second teammate.

Nothing here is shown to participants: only clips in segments.json with "verified": true are ever uploaded.
Needs LLM_API_KEY (and optionally LLM_BASE_URL, LLM_MODEL) in supabase/functions/.env or the environment.
SHORTLIST_LLM=openai runs the AI judge on OpenAI instead (OPENAI_API_KEY; model gpt-4.1-mini or SHORTLIST_MODEL).
"""
import argparse
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TRANSCRIPTS = DATA / "transcripts"
PASTED = TRANSCRIPTS / "pasted"
OUT = DATA / "shortlist"
VIDEOS = OUT / "videos.tsv"
CACHE = OUT / "scan_cache.json"
SEGMENTS = DATA / "segments.json"

# Situation cards (keep in sync with web/src/scenarios.ts). Keywords drive the cheap pre-filter and the searches.
SCENARIOS = {
    "layoff": {
        "label": "Laid off",
        "about": "losing a job or role: being fired, laid off, made redundant or pushed out",
        "keywords": r"\bfired\b|laid off|layoff|redundan|lost my job|lose my job|let me go|let go\b|sacked|unemploy|terminated|got canned|out of work",
        "queries": ["got fired from my job", "fired story", "lost my job"],
    },
    "internship": {
        "label": "Internship rejection",
        "about": "being rejected for a job, internship, programme or application",
        "keywords": r"reject|interview|turned (me )?down|didn.t get (the|in)|application|applied|no response|never heard back",
        "queries": ["rejected from every job", "rejection story interview"],
    },
    "exam": {
        "label": "Bad exam grade",
        "about": "doing badly in exams, grades or school, or feeling not smart enough",
        "keywords": r"\bexams?\b|grades?\b|\bfail(ed|ing)? (the|my|an?)\b|\btests?\b|marks|gpa|dropped out|university|college|school|not smart",
        "queries": ["failed my exams", "bad grades at school story"],
    },
    "grad_reject": {
        "label": "Grad school rejections",
        "about": "being rejected by graduate schools: master's, PhD or other higher-study programmes",
        "keywords": r"grad(uate)? school|master.?s|\bphd\b|doctora|admission|admit|rejected from|didn.t get in|application|program(me)?s?\b",
        "queries": ["rejected from grad school story", "phd rejections what I learned"],
    },
    "test_score": {
        "label": "Low test score",
        "about": "a low score on an entrance or language test (GRE, GMAT, IELTS, TOEFL) needed for higher studies",
        "keywords": r"\bgre\b|gmat|ielts|toefl|\bsat\b|entrance exam|test score|retake|score was|low score",
        "queries": ["low GRE score still got in", "failed IELTS story"],
    },
    "funding": {
        "label": "No funding offer",
        "about": "missing out on a scholarship, assistantship or funding, or not being able to afford studies",
        "keywords": r"scholarship|funding|funded|stipend|assistantship|fellowship|tuition|afford|student loan|financial aid",
        "queries": ["didn't get the scholarship story", "couldn't afford university what I did"],
    },
    "research": {
        "label": "Research going nowhere",
        "about": "research or thesis work that isn't working, slow progress, or a hard time with an advisor",
        "keywords": r"research|thesis|dissertation|experiments?|advis[oe]r|supervisor|\blab\b|grad student|no results|phd",
        "queries": ["phd struggles experiments failing", "my thesis was going nowhere"],
    },
    "paper": {
        "label": "Paper rejected",
        "about": "a research paper, article or thesis rejected or harshly reviewed",
        "keywords": r"paper|reviewers?|journal|conference|publish|rejected|reject|manuscript|peer review",
        "queries": ["my paper got rejected academia", "reviewer 2 rejection story"],
    },
    "qualifier": {
        "label": "Failed a qualifying exam",
        "about": "failing a qualifying, comprehensive or defence exam in a graduate programme",
        "keywords": r"qualif|quals\b|comprehensive exam|comps\b|defen[cs]e|candidacy|committee|retake|failed",
        "queries": ["failed my phd qualifying exam", "failed thesis defense story"],
    },
    "govt_vs_corporate": {
        "label": "Government or corporate job",
        "about": "choosing between a secure government job and a private or corporate career, often against family expectations",
        "keywords": r"government job|govt job|civil service|public sector|private (sector|company|job)|corporate|stable job|job security|pension",
        "queries": ["left government job for private sector", "government job vs corporate job story"],
    },
    "industry_academia": {
        "label": "Industry or academia",
        "about": "choosing between an industry job and an academic or research path such as a PhD",
        "keywords": r"industry|academia|academic|\bphd\b|research career|professor|left (my )?phd|job offer",
        "queries": ["why I left academia for industry", "phd or industry job decision"],
    },
    "bcs_higher": {
        "label": "BCS or higher studies",
        "about": "choosing between preparing for the BCS (Bangladesh Civil Service) or another civil service exam and going abroad for higher studies",
        "keywords": r"\bbcs\b|civil service|cadre|higher stud|study abroad|abroad|master.?s|scholarship|ielts|\bgre\b",
        "queries": ["BCS vs higher study abroad", "BCS preparation story"],
    },
    "friend": {
        "label": "Friend didn't reply",
        "about": "feeling ignored or left out by friends, or lonely",
        "keywords": r"friends?\b|lonel|alone|ignored|left out|didn.t (reply|text|call)|isolat",
        "queries": ["no friends loneliness story", "feeling left out by friends"],
    },
    "presentation": {
        "label": "Presentation mistake",
        "about": "making a mistake or freezing while speaking or performing in front of people",
        "keywords": r"presentation|speech|on stage|public speaking|froze|mind went blank|forgot|embarrass|humiliat|stutter",
        "queries": ["public speaking fear embarrassing", "forgot my speech"],
    },
    "peers": {
        "label": "Behind my peers",
        "about": "comparing yourself with others and feeling behind or like an imposter",
        "keywords": r"compar|behind|everyone else|my peers|ahead of me|imposter|impostor|not good enough|late bloomer",
        "queries": ["comparing yourself to others behind in life", "imposter syndrome story"],
    },
    "team": {
        "label": "Didn't make the team",
        "about": "not being selected or given a lesser role: cut from a team, a tryout, a squad or a selection",
        "keywords": r"\bteam\b|tryout|try out|\bcut\b|selected|didn.t make|the bench|coach|squad",
        "queries": ["cut from the team story", "didn't make the team"],
    },
    "imposter": {
        "label": "Feeling like a fraud",
        "about": "feeling like an imposter or out of your depth in a new job, role or school",
        "keywords": r"imposter|impostor|fraud|out of my depth|don.t belong|found out|not qualified|new job|first job",
        "queries": ["imposter syndrome new job story", "felt like a fraud at work"],
    },
    "feedback": {
        "label": "Critical review",
        "about": "receiving harsh criticism or a bad performance review at work or school",
        "keywords": r"feedback|criticis|performance review|my boss|manager said|not good enough|told me i was",
        "queries": ["harsh criticism from boss story", "bad performance review how I handled it"],
    },
    "pitch": {
        "label": "Idea turned down",
        "about": "having an idea, project, pitch or business rejected by investors, judges or a panel",
        "keywords": r"investors?|pitch|turned (us|me|it) down|rejection letter|said no|startup|business idea",
        "queries": ["investors rejected my startup", "rejection letters founder story"],
    },
    "deadline": {
        "label": "Missed a deadline",
        "about": "procrastinating, missing deadlines or feeling lazy and undisciplined",
        "keywords": r"procrastinat|deadline|lazy|put (it )?off|discipline|last minute|motivation",
        "queries": ["how I stopped procrastinating story", "missed deadline procrastination"],
    },
    "lonely": {
        "label": "Lonely in a new place",
        "about": "feeling lonely or without friends, especially after moving somewhere new",
        "keywords": r"lonel|alone|no friends|new city|moved to|isolat|making friends",
        "queries": ["lonely after moving to a new city", "how to feel less lonely"],
    },
    "breakup": {
        "label": "Relationship ended",
        "about": "a breakup, divorce or ending of a romantic relationship, or worrying about being single",
        "keywords": r"break ?up|broke up|divorce|heartbr|ex[- ]?(girlfriend|boyfriend|wife|husband)|relationship ended|single|unmarried",
        "queries": ["getting over a breakup story", "heartbreak what I learned"],
    },
    "family": {
        "label": "Family disappointed",
        "about": "family expectations, parents disapproving of your choices, or feeling like a disappointment",
        "keywords": r"parents?|my (dad|mum|mom|father|mother)|family expect|disappoint|cousin|pressure from",
        "queries": ["parents disappointed in my career choice", "family pressure career story"],
    },
}

# Channels named in the project proposal: search phrase -> channel names to accept.
CHANNELS = {
    "diary of a ceo": ["The Diary Of A CEO", "The Diary Of A CEO Clips"],
    "chris williamson modern wisdom": ["Chris Williamson"],
    "raj shamani": ["Raj Shamani", "Raj Shamani Clips"],
    # Huberman Lab is mostly science and Soft White Underbelly mostly graphic; add them with --channel if needed.
}
CHANNEL_PREFIX = {"The Diary Of A CEO": "doac", "The Diary Of A CEO Clips": "doac", "Chris Williamson": "cw",
                  "Raj Shamani": "rs", "Raj Shamani Clips": "rsc", "Huberman Lab": "hub", "Soft White Underbelly": "swu"}

THINKING_TRAPS = ["all-or-nothing thinking", "overgeneralizing", "labeling", "fortune telling", "mind reading",
                  "emotional reasoning", "should statements", "personalizing", "disqualifying the positive",
                  "catastrophizing", "comparing and despairing", "blaming", "negative feeling or emotion", "magnification"]
THEMES = ["rejection", "failure/setbacks", "academic pressure", "career uncertainty / job loss",
          "comparison / imposter feelings", "loneliness", "breakups", "procrastination / self-discipline",
          "family expectations", "starting over"]

WINDOW = 150   # seconds of transcript per AI call
JUDGE_VERSION = "j4"  # bump when the judge prompt or the card list changes, so cached judgments are redone
STEP = 75      # windows overlap by half, so a story isn't cut in two


# ---------------------------------------------------------------- videos list

def read_videos():
    """videos.tsv: video_id <tab> channel <tab> duration <tab> title <tab> scenarios. Only the id is required.
    A video often fits several situations, so `scenarios` is a comma-separated list of situation ids (e.g.
    "layoff,feedback"). It is a label for people and for focusing the AI judge, not a filter on what participants see."""
    rows = {}
    if VIDEOS.exists():
        for line in VIDEOS.read_text().splitlines():
            if not line.strip() or line.startswith("#"):
                continue
            parts = line.split("\t")
            vid = video_id_from(parts[0].strip())
            if vid:
                rows[vid] = {"id": vid, "channel": parts[1] if len(parts) > 1 else "", "duration": parts[2] if len(parts) > 2 else "",
                             "title": parts[3] if len(parts) > 3 else "", "scenario": parts[4] if len(parts) > 4 else ""}
    return rows


def write_videos(rows):
    OUT.mkdir(parents=True, exist_ok=True)
    lines = ["# video_id\tchannel\tduration\ttitle\tscenarios (comma-separated)   (add your own: one video id or link per line)"]
    for r in rows.values():
        lines.append("\t".join([r["id"], r["channel"], r["duration"], r["title"], r["scenario"]]))
    VIDEOS.write_text("\n".join(lines) + "\n")


def video_id_from(s):
    m = re.search(r"(?:v=|youtu\.be/|shorts/|embed/)([\w-]{11})", s)
    if m:
        return m.group(1)
    return s if re.fullmatch(r"[\w-]{11}", s) else None


class QuotaExceeded(Exception):
    pass


def iso_duration(d):
    """YouTube API duration "PT1H2M3S" -> "1:02:03" (or "2:03")."""
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", d or "")
    if not m:
        return ""
    days, h, mi, sec = (int(x or 0) for x in m.groups())
    h += 24 * days
    return f"{h}:{mi:02d}:{sec:02d}" if h else f"{mi}:{sec:02d}"


def youtube_api(path, **params):
    key = env().get("YOUTUBE_API_KEY")
    url = f"https://www.googleapis.com/youtube/v3/{path}?" + urllib.parse.urlencode({**params, "key": key})
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "ignore")
        if e.code == 403 and "quota" in body.lower():
            raise QuotaExceeded("YouTube API daily quota used up (10,000 units; a search costs 100). Try tomorrow.")
        raise RuntimeError(f"YouTube API HTTP {e.code}: {body[:200]}")


def video_status(ids):
    """{id: (ok, reason, item)} from the YouTube Data API: public, embeddable, not age-restricted. 1 unit per 50."""
    out = {}
    for i in range(0, len(ids), 50):
        batch = ids[i:i + 50]
        items = {v["id"]: v for v in youtube_api("videos", part="status,contentDetails,snippet", id=",".join(batch)).get("items", [])}
        for vid in batch:
            v = items.get(vid)
            if not v:
                out[vid] = (False, "removed or private", None)
            elif v["status"].get("privacyStatus") != "public":
                out[vid] = (False, v["status"].get("privacyStatus", "not public"), v)
            elif not v["status"].get("embeddable"):
                out[vid] = (False, "embedding disabled", v)
            elif v["contentDetails"].get("contentRating", {}).get("ytRating") == "ytAgeRestricted":
                out[vid] = (False, "age-restricted", v)
            else:
                out[vid] = (True, "ok", v)
    return out


def youtube_search(query):
    """Returns [(id, channel, duration, title)] for videos. Uses the YouTube Data API when YOUTUBE_API_KEY is set
    (only embeddable, English, safe-search results; 100 quota units per search), else the public results page."""
    if env().get("YOUTUBE_API_KEY"):
        res = youtube_api("search", part="snippet", type="video", q=query, maxResults=25, videoEmbeddable="true",
                          relevanceLanguage="en", safeSearch="moderate")
        ids = [it["id"]["videoId"] for it in res.get("items", []) if it.get("id", {}).get("videoId")]
        if not ids:
            return []
        info = video_status(ids)
        return [(vid, v["snippet"]["channelTitle"], iso_duration(v["contentDetails"].get("duration")), v["snippet"]["title"])
                for vid, (ok, _, v) in info.items() if ok]
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode({"search_query": query, "sp": "EgIQAQ%3D%3D"})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9"})
    html = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "ignore")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html)
    if not m:
        return []
    out = []

    def walk(o):
        if isinstance(o, dict):
            if "videoRenderer" in o:
                v = o["videoRenderer"]
                out.append((v.get("videoId"),
                            "".join(r.get("text", "") for r in v.get("ownerText", {}).get("runs", [])),
                            v.get("lengthText", {}).get("simpleText", ""),
                            "".join(r.get("text", "") for r in v.get("title", {}).get("runs", []))))
            for x in o.values():
                walk(x)
        elif isinstance(o, list):
            for x in o:
                walk(x)

    walk(json.loads(m.group(1)))
    return out


def seconds(duration):
    n = 0
    for part in duration.split(":"):
        n = n * 60 + int(part or 0)
    return n


TRIAGE = """You help researchers pick YouTube videos worth checking for a study.
They need moments where the speaker tells a FIRST-PERSON story about this kind of setback: {about}.
From the list below, choose up to {n} videos most likely to contain such a story (use the title and what you know
about the guest). Prefer guests talking about their own life over news, science, business advice or dating content.
Return ONLY JSON: {{"keep": [{{"id": "<video id>", "why": "<few words>"}}]}}"""


def triage(cfg, sid, found, n):
    """One AI call per situation: keep the n titles most likely to contain a personal story."""
    listing = "\n".join(f"{v['id']} | {v['channel']} | {v['duration']} | {v['title']}" for v in found)
    res = chat_json(cfg, [{"role": "system", "content": TRIAGE.format(about=SCENARIOS[sid]["about"], n=n)},
                          {"role": "user", "content": listing}])
    ids = {v["id"] for v in found}
    return [(k["id"], k.get("why", "")) for k in res.get("keep", []) if isinstance(k, dict) and k.get("id") in ids][:n]


def cmd_search(a):
    cfg = env()
    rows = read_videos()
    channels = dict(CHANNELS)
    for c in a.channel or []:
        channels[c.lower()] = [c]
    added = 0
    for sid in a.scenario or list(SCENARIOS):
        found = {}
        for q in SCENARIOS[sid]["queries"]:
            for phrase, names in channels.items():
                try:
                    results = youtube_search(f"{phrase} {q}")
                except QuotaExceeded as e:
                    print(f"  {e}")
                    write_videos(rows)
                    return
                except Exception as e:
                    print(f"  search failed ({phrase} {q}): {e}")
                    continue
                for vid, channel, duration, title in results:
                    if not vid or vid in rows or not any(channel.startswith(n) for n in names):
                        continue
                    if not duration or not (180 <= seconds(duration) <= 3 * 3600):  # skip Shorts and very long streams
                        continue
                    found[vid] = {"id": vid, "channel": channel.split(" and ")[0], "duration": duration, "title": title, "scenario": sid}
                time.sleep(1)
        if not found:
            continue
        keep = triage(cfg, sid, list(found.values()), a.keep)
        print(f"[{sid}] {len(found)} videos found, AI kept {len(keep)}:")
        for vid, why in keep:
            rows[vid] = found[vid]
            added += 1
            print(f"  + {found[vid]['channel']} | {found[vid]['duration']} | {found[vid]['title'][:70]}  ({why})")
    write_videos(rows)
    print(f"\n{added} new videos, {len(rows)} in {VIDEOS.relative_to(ROOT)}. Remove any that clearly don't fit, then run `fetch`.")


# ---------------------------------------------------------------- transcripts

def spoken_forms(h, m, sec):
    """How YouTube's transcript panel reads a time aloud, e.g. 63 s -> "1 minute, 3 seconds"."""
    def unit(n, word):
        return f"{n} {word}{'' if n == 1 else 's'}"
    full = [unit(h, "hour")] * (h > 0) + [unit(m, "minute")] * (h > 0 or m > 0) + [unit(sec, "second")]
    short = [x for x in full if not x.startswith("0 ")] or [unit(sec, "second")]
    return {", ".join(full), ", ".join(short), " ".join(full), " ".join(short)}


def parse_pasted(text):
    """Text copied from YouTube's "Show transcript" panel. Handles the layouts YouTube uses:
      - time on its own line, text on the next:      0:12 / text
      - time and text on one line:                    0:12 text
      - time, screen-reader time and text run together: 1:031 minute, 3 secondspeople around me...
    Skips chapter headings ("Chapter 2: ...") and the panel's "Sync to video time" button."""
    rows, cur = [], None
    ts_re = re.compile(r"^(\d{1,2}(?::\d{2}){1,2})(.*)$")
    for raw in text.splitlines():
        line = raw.strip()
        if not line or re.match(r"^Chapter \d+:", line) or line.lower() == "sync to video time":
            continue
        m = ts_re.match(line)
        if m:
            parts = [int(p) for p in m.group(1).split(":")]
            h, mi, sec = ([0] * (3 - len(parts)) + parts)
            rest = m.group(2).strip()
            for form in sorted(spoken_forms(h, mi, sec), key=len, reverse=True):
                if rest.startswith(form):
                    rest = rest[len(form):].strip()
                    break
            cur = {"text": rest, "start": float(h * 3600 + mi * 60 + sec), "duration": 0.0}
            rows.append(cur)
        elif re.fullmatch(r"(\d+ hours?,? ?)?(\d+ minutes?,? ?)?(\d+ seconds?)?", line):
            continue
        elif cur is not None:
            cur["text"] = (cur["text"] + " " + line).strip()
    for r, nxt in zip(rows, rows[1:]):
        r["duration"] = max(0.0, nxt["start"] - r["start"])
    return [r for r in rows if r["text"]]


def load_transcript(vid):
    f = TRANSCRIPTS / f"{vid}.json"
    if f.exists():
        return json.loads(f.read_text())
    p = PASTED / f"{vid}.txt"
    if p.exists():
        rows = parse_pasted(p.read_text())
        if rows:
            f.write_text(json.dumps(rows))
            return rows
    return None


def fetch_one(api, vid):
    """Download one English transcript into data/transcripts/. Returns "ok", "none" (no English captions) or
    "blocked" (YouTube is refusing this network for now)."""
    try:
        t = api.list(vid).find_transcript(["en", "en-US", "en-GB", "en-IN"])
        data = [{"text": s.text, "start": s.start, "duration": s.duration} for s in t.fetch()]
        (TRANSCRIPTS / f"{vid}.json").write_text(json.dumps(data))
        return "ok"
    except Exception as e:
        name = type(e).__name__
        return "blocked" if ("IpBlocked" in name or "RequestBlocked" in name or "TooManyRequests" in name) else "none"


def cmd_fetch(a):
    TRANSCRIPTS.mkdir(parents=True, exist_ok=True)
    PASTED.mkdir(parents=True, exist_ok=True)
    rows = read_videos()
    missing = [v for v in rows.values() if load_transcript(v["id"]) is None]
    print(f"{len(rows) - len(missing)} of {len(rows)} videos already have a transcript.")
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        api = YouTubeTranscriptApi()
    except ImportError:
        api = None
        print("youtube-transcript-api is not installed (pip install youtube-transcript-api); using pasted transcripts only.")
    blocked = False
    need_paste = []
    for v in missing:
        if api is None or blocked:
            need_paste.append(v)
            continue
        try:
            tl = api.list(v["id"])
            t = tl.find_transcript(["en", "en-US", "en-GB", "en-IN"])
            data = [{"text": s.text, "start": s.start, "duration": s.duration} for s in t.fetch()]
            (TRANSCRIPTS / f"{v['id']}.json").write_text(json.dumps(data))
            print(f"  ok   {v['id']}  {v['title'][:70]}")
        except Exception as e:
            name = type(e).__name__
            if "IpBlocked" in name or "RequestBlocked" in name or "TooManyRequests" in name:
                print("  YouTube is blocking transcript downloads from this network right now. Stopping, so it isn't made worse.")
                blocked = True
                need_paste.append(v)
            else:
                print(f"  skip {v['id']}  no English transcript ({name})")
        time.sleep(a.pause)  # go slowly: fast bursts get this network blocked for hours
    if need_paste:
        print(f"\n{len(need_paste)} transcripts to copy by hand (or run `fetch` again later / from another network).")
        print("For each: open the link, click '...more' under the video -> 'Show transcript', select all the transcript")
        print(f"text, copy it, and save it as {PASTED.relative_to(ROOT)}/VIDEO_ID.txt\n")
        for v in need_paste:
            print(f"  https://www.youtube.com/watch?v={v['id']}   -> pasted/{v['id']}.txt   ({v['title'][:60]})")


# ---------------------------------------------------------------- scan

def env():
    vals = {}
    f = ROOT / "supabase" / "functions" / ".env"
    if f.exists():
        for line in f.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip().strip('"')
    vals.update({k: v for k, v in os.environ.items() if k.startswith(("LLM_", "SHORTLIST_"))})
    if vals.get("SHORTLIST_LLM") == "openai":
        if not vals.get("OPENAI_API_KEY"):
            sys.exit("SHORTLIST_LLM=openai needs OPENAI_API_KEY in supabase/functions/.env.")
    elif not vals.get("LLM_API_KEY"):
        sys.exit("LLM_API_KEY not found in supabase/functions/.env or the environment.")
    return vals


def chat_json(cfg, messages):
    # SHORTLIST_LLM=openai sends the judge to OpenAI (default gpt-4.1-mini; SHORTLIST_MODEL overrides), which keeps
    # the free Groq quota for participants. Otherwise the judge uses the same provider as the app (LLM_*).
    if cfg.get("SHORTLIST_LLM") == "openai":
        base, key = "https://api.openai.com/v1", cfg["OPENAI_API_KEY"]
        model = cfg.get("SHORTLIST_MODEL") or "gpt-4.1-mini"
        reasoning = bool(re.match(r"gpt-5|o\d", model))
    else:
        base, key = cfg.get("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/"), cfg["LLM_API_KEY"]
        model = cfg.get("SHORTLIST_MODEL") or cfg.get("LLM_MODEL", "openai/gpt-oss-120b")
        reasoning = "gpt-oss" in model or bool(re.match(r"gpt-5|o\d", model))
    body = {"model": model, "messages": messages, "response_format": {"type": "json_object"}}
    if reasoning and base.startswith("https://api.openai.com"):
        body["max_completion_tokens"] = 4000  # reasoning tokens count too; OpenAI reasoning models take no temperature
    else:
        body.update({"temperature": 0.2, "max_tokens": 1200})
    effort = cfg.get("LLM_REASONING_EFFORT", "low")
    if reasoning and effort != "none":
        body["reasoning_effort"] = effort
    for attempt in range(6):
        req = urllib.request.Request(base + "/chat/completions", data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + key,
                                              "User-Agent": "shortlist-script"})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                text = json.loads(r.read())["choices"][0]["message"]["content"]
            try:
                return json.loads(text)
            except ValueError:
                return json.loads(text[text.index("{"): text.rindex("}") + 1])
        except urllib.error.HTTPError as e:
            if e.code == 429:  # free-tier rate limit: wait as long as the server asks
                wait = float(e.headers.get("retry-after") or 10)
                if wait > 600:
                    sys.exit("Daily AI request limit reached. Run `scan` again tomorrow; finished pieces are cached.")
                print(f"    rate limit, waiting {wait:.0f}s")
                time.sleep(wait + 1)
                continue
            if e.code >= 500:
                time.sleep(5)
                continue
            raise RuntimeError(f"LLM HTTP {e.code}: {e.read()[:200]!r}")
        except (urllib.error.URLError, TimeoutError, OSError) as e:  # network hiccup or slow reply: try again
            print(f"    network error ({e}), retrying")
            time.sleep(5 * (attempt + 1))
            continue
    raise RuntimeError("LLM kept failing")


def windows(rows):
    end = rows[-1]["start"] + rows[-1].get("duration", 0)
    t = 0.0
    while t < end:
        lines = [r for r in rows if t <= r["start"] < t + WINDOW]
        if lines:
            yield t, lines
        t += STEP


def prefilter_score(lines, scenario_ids):
    text = " ".join(r["text"] for r in lines).lower()
    words = max(1, len(text.split()))
    first_person = len(re.findall(r"\b(i|i'm|i was|my|me)\b", text)) / words  # personal stories say "I" a lot
    hits = sum(len(re.findall(SCENARIOS[s]["keywords"], text)) for s in scenario_ids)
    return hits * 3 + min(first_person * 40, 4)


SYSTEM = f"""You help researchers find short video moments for a study on cognitive reframing.
The study shows students a real person's story when they're upset about an everyday setback.

Situation cards:
""" + "\n".join(f"- {sid}: {s['about']}" for sid, s in SCENARIOS.items()) + f"""

You get a piece of a video transcript; each line starts with its time in seconds.
Decide whether it contains a FIRST-PERSON story: the speaker describes a setback that happened to them (not advice,
statistics or someone else's story) that fits one of the cards, ideally with how they coped or how their view changed.
Judge the fit by the kind of setback and the feelings involved, not exact wording: a close parallel counts (e.g. being
given only a minor role on a team fits "team"; being pushed out of a job fits "layoff").

Return ONLY JSON:
{{"fits": true/false,
 "scenario": "<card id or null>",
 "start": <seconds where the story begins, from the line times>,
 "end": <seconds where it ends; aim for 30-120 seconds; if the story continues past the piece, use the last time>,
 "score": <1-5: how well it would help a student facing that situation; 5 = clear personal setback + how they coped>,
 "safe": true/false (false if it describes violence, abuse, self-harm, suicide, drugs or sexual content),
 "content_warnings": ["e.g. strong language"],
 "speaker_context": "<who is speaking, only from the transcript, e.g. 'Entrepreneur recalling his first job'>",
 "challenge": "<one sentence: what happened to them>",
 "how_they_coped": "<one sentence, or null>",
 "summary": "<2-3 sentences, using only what is said>",
 "themes": [up to 3 from: {", ".join(THEMES)}],
 "thinking_traps": [0-2 the speaker had, from: {", ".join(THINKING_TRAPS)}],
 "reason": "<one short sentence for the reviewer: why it fits or not>"}}
Never invent facts that are not in the transcript. If it doesn't fit, return {{"fits": false, "reason": "..."}}."""


def cmd_scan(a):
    cfg = env()
    videos = read_videos()
    if a.video:
        videos = {k: v for k, v in videos.items() if k in a.video}
    scenario_ids = a.scenario or list(SCENARIOS)
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    todo = []
    for v in videos.values():
        rows = load_transcript(v["id"])
        if not rows:
            continue
        scored = sorted(((prefilter_score(lines, scenario_ids), t, lines) for t, lines in windows(rows)), key=lambda x: -x[0])
        for score, t, lines in scored[: a.per_video]:
            if score >= a.min_score:
                todo.append((v, t, lines))
    new = [x for x in todo if f"{x[0]['id']}:{int(x[1])}" not in cache]
    print(f"{len(todo)} transcript pieces pass the keyword filter; {len(todo) - len(new)} already scanned, {len(new)} to scan.")
    for i, (v, t, lines) in enumerate(new, 1):
        key = f"{v['id']}:{int(t)}"
        text = "\n".join(f"[{int(r['start'])}] {r['text']}" for r in lines)
        user = f"Video: {v['title']} ({v['channel']})\nLook especially for: {', '.join(scenario_ids)}\n\nTranscript piece:\n{text}"
        try:
            res = chat_json(cfg, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}])
        except RuntimeError as e:
            print(f"  [{i}/{len(new)}] {key} error: {e}")
            continue
        cache[key] = res
        CACHE.write_text(json.dumps(cache, indent=1))
        mark = f"FIT {res.get('scenario')} score {res.get('score')}" if res.get("fits") else "no"
        print(f"  [{i}/{len(new)}] {key}  {mark}  {str(res.get('reason', ''))[:90]}")
    print("\nDone. Run `report` to write the shortlist.")


# ---------------------------------------------------------------- transcript RAG (index + mine)

# What a speaker telling a fitting story might say, in the first person. `mine` searches the corpus with these.
STORY_QUERIES = {
    "layoff": ["I got fired from my job and felt like a failure", "I was laid off and didn't know what to do next",
               "losing my job made me question my worth"],
    "internship": ["I got rejected from a job I really wanted", "I applied everywhere and got rejected again and again",
                   "after the rejection I thought I would never make it"],
    "exam": ["I failed my exams and felt stupid", "my grades were terrible in school and I thought I wasn't smart",
             "I dropped out because I was failing my classes"],
    "grad_reject": ["I got rejected from every grad school I applied to", "the PhD rejections made me feel I wasn't good enough",
                    "I didn't get into the program I wanted and had to reapply"],
    "test_score": ["my GRE score was terrible and I thought my plans were over", "I failed the IELTS and had to retake it",
                   "my test score was too low for the programs I wanted"],
    "funding": ["I got in but couldn't afford it without a scholarship", "I didn't get the scholarship and felt worthless",
                "I had no funding and had to find another way to pay for my studies"],
    "research": ["my experiments kept failing and I thought I wasn't cut out for research",
                 "my PhD was going nowhere and I wanted to quit", "I dreaded meetings with my advisor because I had no results"],
    "paper": ["my paper got rejected and the reviews were brutal", "I got rejection after rejection from journals",
              "the reviewers tore my work apart and I took it personally"],
    "qualifier": ["I failed my qualifying exam and thought I would be kicked out", "I failed my defense the first time",
                  "everyone in my cohort passed except me"],
    "govt_vs_corporate": ["I left my government job for the private sector and here is what happened",
                          "my family wanted me to take a government job but I chose a corporate career",
                          "I was scared to choose between a stable job and the career I wanted"],
    "industry_academia": ["why I left my PhD for an industry job", "I couldn't decide between a PhD and a job offer",
                          "I chose academia over industry and how I feel about it now"],
    "bcs_higher": ["BCS or higher study abroad, how I decided", "I gave up BCS preparation to study abroad",
                   "my BCS journey and the pressure to choose a government career"],
    "friend": ["I felt so lonely, I had no friends", "my friends stopped talking to me and I felt left out",
               "I thought nobody wanted to be my friend"],
    "presentation": ["I froze on stage and was so embarrassed", "my first speech was a disaster and everyone saw it",
                     "I was terrified of public speaking and messed it up"],
    "peers": ["everyone around me was succeeding and I felt behind", "I compared myself to others and felt like a fraud",
              "I felt like an imposter who didn't belong there"],
    "team": ["I didn't make the team and was devastated", "I got cut from the squad and felt like a failure",
             "I wasn't picked and had to sit on the bench"],
    "imposter": ["I felt like a fraud and thought they would find out", "everyone in the room seemed smarter than me",
                 "I didn't feel like I belonged in that job"],
    "feedback": ["my boss told me my work wasn't good enough", "I got harsh criticism and took it personally",
                 "the feedback hurt and I thought I was bad at my job"],
    "pitch": ["investors rejected my idea again and again", "everyone said no to my business idea",
              "I got rejection letters and almost gave up"],
    "deadline": ["I kept procrastinating and felt lazy", "I missed the deadline and felt like I couldn't get my life together",
                 "I had no discipline and kept putting things off"],
    "lonely": ["I moved to a new city and felt completely alone", "I was lonely and didn't have anyone to talk to",
               "I spent evenings alone and wondered what was wrong with me"],
    "breakup": ["after the breakup I thought nobody would ever love me", "my relationship ended and I was heartbroken",
                "I was still single and felt like something was wrong with me"],
    "family": ["my parents were disappointed in my choices", "I felt like a disappointment to my family",
               "my family wanted me to have a different career"],
}

CHUNK = 60       # seconds of transcript per stored chunk
CHUNK_STEP = 30  # chunks overlap by half


def supabase_cfg():
    """URL, service key and admin token. The key comes from SUPABASE_SERVICE_ROLE_KEY or, if unset, from the
    Supabase CLI (`npx supabase login` once). It is never printed."""
    cfg = env()
    url = os.environ.get("SUPABASE_URL")
    if not url:
        local = ROOT / "web" / ".env.local"
        if local.exists():
            m = re.search(r"^VITE_SUPABASE_URL=(\S+)", local.read_text(), re.M)
            url = m and m.group(1)
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not key:
        ref_file = ROOT / "supabase" / ".temp" / "project-ref"
        if not ref_file.exists():
            sys.exit("Set SUPABASE_SERVICE_ROLE_KEY (or link the project with the Supabase CLI).")
        import subprocess
        out = subprocess.run(["npx", "--yes", "supabase", "projects", "api-keys", "--project-ref",
                              ref_file.read_text().strip(), "-o", "json"], capture_output=True, text=True, cwd=ROOT)
        try:
            key = next(k["api_key"] for k in json.loads(out.stdout) if k.get("name") == "service_role")
        except Exception:
            sys.exit("Couldn't get the service key from the Supabase CLI. Set SUPABASE_SERVICE_ROLE_KEY instead.")
        url = url or f"https://{ref_file.read_text().strip()}.supabase.co"
    if not url or not cfg.get("ADMIN_TOKEN"):
        sys.exit("Need SUPABASE_URL (or web/.env.local) and ADMIN_TOKEN in supabase/functions/.env.")
    headers = {"apikey": key, "Content-Type": "application/json"}
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key
    return url.rstrip("/"), headers, cfg["ADMIN_TOKEN"]


def http_json(url, headers, body=None, method="POST"):
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=150) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, raw[:300]


def oembed(vid):
    try:
        url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode({"url": f"https://www.youtube.com/watch?v={vid}", "format": "json"})
        with urllib.request.urlopen(url, timeout=15) as r:
            d = json.loads(r.read())
            return d.get("author_name", ""), d.get("title", "")
    except Exception:
        return "", ""


def chunks_of(rows):
    end = rows[-1]["start"] + rows[-1].get("duration", 0)
    t = 0
    while t < end:
        lines = [r["text"] for r in rows if t <= r["start"] < t + CHUNK]
        if lines:
            yield {"start_seconds": int(t), "end_seconds": int(t + CHUNK), "text": re.sub(r"\s+", " ", " ".join(lines)).strip()}
        t += CHUNK_STEP


def cmd_index(a):
    """Upload every local transcript to the corpus (transcript_chunks) and embed new chunks."""
    url, headers, admin = supabase_cfg()
    listed = read_videos()
    ids = sorted({p.stem for p in TRANSCRIPTS.glob("*.json")} | {p.stem for p in PASTED.glob("*.txt")})
    if a.video:
        ids = [i for i in ids if i in a.video]
    total = 0
    for vid in ids:
        rows = load_transcript(vid)
        if not rows:
            continue
        meta = listed.get(vid) or {}
        channel, title = meta.get("channel", ""), meta.get("title", "")
        if not title:
            channel, title = oembed(vid)
        status, body = http_json(f"{url}/rest/v1/videos?on_conflict=video_id",
                                 {**headers, "Prefer": "resolution=merge-duplicates,return=minimal"},
                                 [{"video_id": vid, "channel": channel, "title": title}])
        if status >= 300:
            sys.exit(f"Upload failed for {vid}: {status} {body}")
        chunks = [{"video_id": vid, **c} for c in chunks_of(rows)]
        for i in range(0, len(chunks), 200):
            status, body = http_json(f"{url}/rest/v1/transcript_chunks?on_conflict=video_id,start_seconds",
                                     {**headers, "Prefer": "resolution=ignore-duplicates,return=minimal"}, chunks[i:i + 200])
            if status >= 300:
                sys.exit(f"Upload failed for {vid}: {status} {body}")
        total += len(chunks)
        print(f"  {vid}  {len(chunks):4d} chunks  {title[:60]}")
    print(f"{len(ids)} transcripts, {total} chunks uploaded (existing ones are kept). Embedding new chunks…")
    failures = 0
    while True:
        status, body = http_json(f"{url}/functions/v1/index-segments", {**headers, "x-admin-token": admin},
                                 {"target": "chunks", "limit": 5})
        if status == 546 and failures < 5:  # free-tier compute limit per call: wait and retry
            failures += 1
            time.sleep(2)
            continue
        if status >= 300:
            sys.exit(f"Embedding failed: {status} {body}")
        failures = 0
        sys.stdout.write(f"\r  {body['remaining']} chunks left to embed   ")
        sys.stdout.flush()
        if not body["remaining"] or not body["indexed"]:
            break
    print("\nDone. Search the corpus with `mine`.")


def cmd_mine(a):
    """RAG over the transcript corpus: retrieve the chunks closest to each story query, widen them into
    ~2.5-minute windows, and let the AI judge each window (same judge and cache as `scan`)."""
    url, headers, admin = supabase_cfg()
    cfg = env()
    queries = [(q, None) for q in a.query or []]
    for sid in a.scenario or ([] if a.query else list(SCENARIOS)):
        queries += [(q, sid) for q in STORY_QUERIES[sid]]
    hits = {}
    for q, sid in queries:
        status, body = http_json(f"{url}/functions/v1/index-segments", {**headers, "x-admin-token": admin},
                                 {"action": "search", "query": q, "match_count": a.per_query})
        if status >= 300:
            sys.exit(f"Search failed: {status} {body}")
        for m in body["matches"]:
            k = (m["video_id"], m["start_seconds"])
            if k not in hits or m["similarity"] > hits[k]["similarity"]:
                hits[k] = {**m, "query": q, "scenario": sid}
    # Hybrid ranking: meaning (embedding similarity) plus a small boost per topic keyword in the chunk, because
    # gte-small scores any emotional first-person talk about the same. Each situation gets its own `--top` slots,
    # neighbouring chunks are merged, and each video can fill at most 2 slots per situation.
    groups = {}
    for m in hits.values():
        sid = m["scenario"]
        kw = len(re.findall(SCENARIOS[sid]["keywords"], m["text"].lower())) if sid else 0
        m["rank"] = m["similarity"] + 0.02 * min(kw, 4)
        groups.setdefault(sid, []).append(m)
    windows_found = []
    for sid, ms in groups.items():
        picked = []
        for m in sorted(ms, key=lambda m: -m["rank"]):
            same_video = [w for w in picked if w["video_id"] == m["video_id"]]
            if any(abs(w["center"] - m["start_seconds"]) < 120 for w in same_video) or len(same_video) >= 2:
                continue
            picked.append({**m, "center": m["start_seconds"]})
            if len(picked) >= a.top:
                break
        windows_found += picked
    print(f"{len(queries)} searches, {len(hits)} matching chunks, judging {len(windows_found)} moments "
          f"({a.top} per situation).")
    videos = read_videos()
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    for i, w in enumerate(windows_found, 1):
        start = max(0, w["start_seconds"] - 45)
        key = f"{w['video_id']}:{start}:{JUDGE_VERSION}"
        if key in cache:
            r = cache[key]
        else:
            rows = load_transcript(w["video_id"]) or []
            lines = [r for r in rows if start <= r["start"] < start + WINDOW]
            text = "\n".join(f"[{int(r['start'])}] {r['text']}" for r in lines) or f"[{w['start_seconds']}] {w['text']}"
            focus = w["scenario"] or ", ".join(a.scenario or []) or "any card"
            user = f"Video: {w['title']} ({w['channel']})\nLook especially for: {focus}\n\nTranscript piece:\n{text}"
            try:
                r = chat_json(cfg, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}])
            except RuntimeError as e:
                print(f"  [{i}] {key} error: {e}")
                continue
            r["similarity"] = round(w["similarity"], 3)
            r["found_by"] = w["query"]
            cache[key] = r
            CACHE.write_text(json.dumps(cache, indent=1))
        if w["video_id"] not in videos:  # keep report/approve able to name the video
            videos[w["video_id"]] = {"id": w["video_id"], "channel": w["channel"], "duration": "", "title": w["title"], "scenario": w["scenario"] or ""}
            write_videos(videos)
        mark = f"FIT {r.get('scenario')} score {r.get('score')}" if r.get("fits") else "no "
        print(f"  [{i:2d}] {str(w['scenario'] or 'query')[:8]:8s} sim {w['similarity']:.2f}  {mark:20s} {w['title'][:45]:45s} {str(r.get('reason', ''))[:70]}")
    print("\nRun `report` to update the shortlist.")


# ---------------------------------------------------------------- report / approve

def candidates():
    """Fitting scan results, with overlapping picks from the same video merged (best score wins)."""
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    videos = read_videos()
    existing = json.loads(SEGMENTS.read_text()) if SEGMENTS.exists() else []
    out = []
    for key, r in cache.items():
        vid = key.split(":")[0]
        if not r.get("fits") or r.get("scenario") not in SCENARIOS or vid not in videos:
            continue
        try:
            start, end = int(float(r["start"])), int(float(r["end"]))
        except (KeyError, TypeError, ValueError):
            continue
        if end <= start:
            continue
        if any(s.get("video_id") == vid and start < s["end_seconds"] and end > s["start_seconds"] for s in existing):
            continue  # already in segments.json
        v = videos[vid]
        prefix = CHANNEL_PREFIX.get(v["channel"], "yt")
        out.append({**r, "video_id": vid, "start": start, "end": end, "channel": v["channel"], "title": v["title"],
                    "candidate_id": f"{prefix}_{vid}_{start}"})
    out.sort(key=lambda c: (-int(c.get("score") or 0), c["video_id"], c["start"]))
    kept = []
    for c in out:
        if not any(k["video_id"] == c["video_id"] and c["start"] < k["end"] and c["end"] > k["start"] for k in kept):
            kept.append(c)
    return kept


# Second, non-AI safety check: words the AI judge might overlook. Shown as warnings in the report.
SENSITIVE = {
    "alcohol": r"\b(alcohol|drunk|drinking|booze|hangover)\b", "drugs": r"\b(drugs?|cocaine|heroin|overdos\w*|weed|pills)\b",
    "self-harm/suicide": r"\b(suicid\w*|kill (my|him|her)self|self[- ]harm|cutting myself)\b",
    "violence/abuse": r"\b(abus\w*|assault\w*|rape\w*|beat (me|him|her) up|violen\w*)\b",
    "sexual content": r"\b(sex|sexual\w*|porn\w*)\b", "strong language": r"\[\s*__\s*\]|\bf\*+|\bfuck\w*|\bshit\b",
}


def sensitive_flags(vid, start, end):
    rows = load_transcript(vid) or []
    text = " ".join(r["text"] for r in rows if start <= r["start"] < end).lower()
    return [name for name, pat in SENSITIVE.items() if re.search(pat, text)]


def fmt(sec):
    return f"{sec // 60}:{sec % 60:02d}"


def cmd_report(a):
    cands = candidates()
    lines = ["# Clip shortlist", "",
             "Found automatically from transcripts. **Nothing here has been watched yet.** For each candidate: open the link,",
             "watch from the start time to the end time, and if it's suitable run",
             "`python3 scripts/shortlist.py approve CANDIDATE_ID` (several ids at once is fine). Adjust times later in segments.json.", ""]
    for sid, s in SCENARIOS.items():
        group = [c for c in cands if c["scenario"] == sid]
        lines.append(f"## {s['label']} ({len(group)})")
        lines.append("")
        if not group:
            lines.append("_No candidates yet._\n")
        for c in group:
            warn = "" if c.get("safe", True) else " ⚠️ **AI flagged as possibly unsafe**"
            flags = sensitive_flags(c["video_id"], c["start"], c["end"])
            if flags:
                warn += f" ⚠️ **mentions: {', '.join(flags)}**"
            cw = f" · warnings: {', '.join(c['content_warnings'])}" if c.get("content_warnings") else ""
            lines.append(f"- **{c['candidate_id']}** · score {c.get('score')}/5 · {fmt(c['start'])}–{fmt(c['end'])} "
                         f"({c['end'] - c['start']} s){cw}{warn}  ")
            lines.append(f"  [{c['channel']}: {c['title']}](https://www.youtube.com/watch?v={c['video_id']}&t={c['start']}s)  ")
            lines.append(f"  {c.get('summary', '')}  ")
            found = f" · found by RAG search “{c['found_by']}” (similarity {c.get('similarity')})" if c.get("found_by") else ""
            lines.append(f"  _Why: {c.get('reason', '')}{found}_")
            lines.append("")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "shortlist.md").write_text("\n".join(lines))
    print(f"{len(cands)} candidates written to {(OUT / 'shortlist.md').relative_to(ROOT)}")


# Lines kept after a clip's end, so a storyline moment near the end can run on until the speaker finishes the thought.
LINES_TAIL = 60


def segment_lines(vid, start, end):
    """Timestamped transcript lines of a clip, as [[seconds, text], ...] (lets the site time moments exactly), plus up
    to LINES_TAIL seconds after its end. Matching and summaries use only the lines inside the clip."""
    rows = load_transcript(vid) or []
    return [[int(r["start"]), re.sub(r"\s+", " ", r["text"]).strip()] for r in rows if start - 3 <= r["start"] < end + LINES_TAIL]


def cmd_lines(a):
    """Add or refresh transcript_lines for every clip in segments.json that has a local transcript."""
    segs = json.loads(SEGMENTS.read_text())
    done = missing = 0
    for s in segs:
        if str(s.get("id", "")).startswith("TEMPLATE"):
            continue
        lines = segment_lines(s["video_id"], s["start_seconds"], s["end_seconds"])
        if lines:
            s["transcript_lines"] = lines
            done += 1
        else:
            missing += 1
            print(f"  no local transcript for {s['id']} (run `fetch` or paste it)")
    SEGMENTS.write_text(json.dumps(segs, indent=2, ensure_ascii=False) + "\n")
    print(f"transcript_lines set for {done} clips; {missing} without a transcript. Upload with `node scripts/seed.mjs`.")


def cmd_approve(a):
    cands = {c["candidate_id"]: c for c in candidates()}
    segs = json.loads(SEGMENTS.read_text())
    have = {s["id"] for s in segs}
    for cid in a.ids:
        c = cands.get(cid)
        if not c:
            print(f"  {cid}: not found in the shortlist (or already added)")
            continue
        if cid in have:
            print(f"  {cid}: already in segments.json")
            continue
        rows = load_transcript(c["video_id"]) or []
        excerpt = " ".join(r["text"] for r in rows if c["start"] <= r["start"] < c["end"])
        segs.append({
            "id": cid, "video_id": c["video_id"], "channel": c["channel"], "title": c["title"],
            "start_seconds": c["start"], "end_seconds": c["end"],
            "speaker_context": c.get("speaker_context"), "challenge": c.get("challenge") or "",
            "how_they_coped": c.get("how_they_coped"), "summary": c.get("summary") or "",
            "themes": [t for t in c.get("themes", []) if t in THEMES],
            "thinking_traps": [t for t in c.get("thinking_traps", []) if t in THINKING_TRAPS],
            "content_warnings": c.get("content_warnings") or [],
            "review_note": f"From the automatic shortlist ({SCENARIOS[c['scenario']]['label']}). Check the start and end times "
                           "and that the AI summary matches what is said.",
            "transcript_excerpt": re.sub(r"\[\s*__\s*\]", "[bleep]", excerpt)[:3000],
            "transcript_lines": segment_lines(c["video_id"], c["start"], c["end"]),
            "verified": False,
        })
        print(f"  {cid}: added to segments.json (verified: false)")
    SEGMENTS.write_text(json.dumps(segs, indent=2, ensure_ascii=False) + "\n")


def cmd_check(a):
    """Ask the YouTube API whether each clip's video in segments.json can still be played on the site."""
    if not env().get("YOUTUBE_API_KEY"):
        sys.exit("Add YOUTUBE_API_KEY to supabase/functions/.env.")
    segs = [s for s in json.loads(SEGMENTS.read_text()) if not str(s.get("id", "")).startswith("TEMPLATE")]
    status = video_status(sorted({s["video_id"] for s in segs}))
    bad = 0
    for s in segs:
        ok, why, _ = status[s["video_id"]]
        if not ok:
            bad += 1
            print(f"  {'VERIFIED' if s.get('verified') else 'draft   '} {s['id']}: {why}")
    print(f"{len(segs)} clips from {len(status)} videos checked; {bad} can't be shown." if bad else
          f"All {len(segs)} clips ({len(status)} videos) are public, embeddable and not age-restricted.")


def discover_call(body):
    url, headers, admin = supabase_cfg()
    status, res = http_json(f"{url}/functions/v1/discover", {**headers, "x-admin-token": admin}, body)
    if status >= 300:
        sys.exit(f"discover {body.get('action')} failed: {status} {res}")
    return res


def cmd_discovered(a):
    """Send transcripts for the videos the discover function queued; its AI then finds and screens the moments."""
    TRANSCRIPTS.mkdir(parents=True, exist_ok=True)
    PASTED.mkdir(parents=True, exist_ok=True)
    videos = discover_call({"action": "queue"})["videos"]
    if not videos:
        print("No discovered videos are waiting for a transcript.")
        return
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        api = YouTubeTranscriptApi()
    except ImportError:
        api = None
        print("youtube-transcript-api is not installed (pip install youtube-transcript-api); using pasted transcripts only.")
    print(f"{len(videos)} discovered videos waiting for a transcript.")
    blocked, need_paste = False, []
    for i, v in enumerate(videos):
        vid = v["video_id"]
        rows = load_transcript(vid)
        if rows is None and api is not None and not blocked:
            if i:
                time.sleep(a.pause)  # go slowly: fast bursts get this network blocked for hours
            got = fetch_one(api, vid)
            if got == "blocked":
                print("  YouTube is blocking transcript downloads from this network right now. Stopping, so it isn't made worse.")
                blocked = True
            elif got == "none":
                discover_call({"action": "transcript", "video_id": vid, "unavailable": True})
                print(f"  none {vid}  no English transcript ({v['title'][:60]})")
                continue
            rows = load_transcript(vid)
        if rows is None:
            need_paste.append(v)
            continue
        res = discover_call({"action": "transcript", "video_id": vid, "rows": rows})
        print(f"  sent {vid}  {res.get('candidates', 0)} moments found  ({v['title'][:60]})")
    if need_paste:
        print(f"\n{len(need_paste)} transcripts to copy by hand, then run `discovered` again. For each: open the link,")
        print("click '...more' under the video -> 'Show transcript', copy it all and save it as data/transcripts/pasted/VIDEO_ID.txt")
        for v in need_paste:
            print(f"  https://www.youtube.com/watch?v={v['video_id']}   -> pasted/{v['video_id']}.txt   ({v['title'][:60]})")
    print("\nReview the moments on the site at #/videos (Researcher panel -> New videos).")


def cmd_pull(a):
    """Copy clips approved in the site's review into data/segments.json (verified), so the repository has them too."""
    approved = discover_call({"action": "approved"})["segments"]
    segs = json.loads(SEGMENTS.read_text())
    have = {s["id"] for s in segs}
    added = 0
    for s in approved:
        if s["id"] in have:
            continue
        segs.append({**s, "verified": True, "review_note": "Approved in the site's video review (automatic discovery)."})
        added += 1
    SEGMENTS.write_text(json.dumps(segs, indent=2, ensure_ascii=False) + "\n")
    print(f"{added} approved clips added to segments.json ({len(approved) - added} were already there).")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search")
    s.add_argument("--scenario", action="append", choices=list(SCENARIOS))
    s.add_argument("--channel", action="append", help="extra channel name, e.g. 'Huberman Lab'")
    s.add_argument("--keep", type=int, default=12, help="videos to keep per situation after the AI title check (default 12)")
    s = sub.add_parser("fetch")
    s.add_argument("--pause", type=float, default=5, help="seconds between downloads (default 5)")
    s = sub.add_parser("scan")
    s.add_argument("--scenario", action="append", choices=list(SCENARIOS), help="focus the keyword filter on these cards")
    s.add_argument("--video", action="append", help="only these video ids")
    s.add_argument("--per-video", type=int, default=4, help="max transcript pieces per video sent to the AI (default 4)")
    s.add_argument("--min-score", type=float, default=4, help="keyword-filter threshold (default 4)")
    s = sub.add_parser("index", help="upload local transcripts to the RAG corpus and embed them")
    s.add_argument("--video", action="append")
    s = sub.add_parser("mine", help="RAG search of the transcript corpus + AI judge")
    s.add_argument("--scenario", action="append", choices=list(SCENARIOS))
    s.add_argument("--query", action="append", help="your own search, e.g. 'I failed my driving test'")
    s.add_argument("--per-query", type=int, default=15, help="chunks retrieved per search (default 15)")
    s.add_argument("--top", type=int, default=6, help="moments per situation sent to the AI judge (default 6)")
    sub.add_parser("lines", help="add timestamped transcript lines to every clip in segments.json")
    sub.add_parser("report")
    sub.add_parser("check")
    s = sub.add_parser("approve")
    s.add_argument("ids", nargs="+")
    s = sub.add_parser("discovered", help="send transcripts for videos found by the discover function")
    s.add_argument("--pause", type=float, default=5, help="seconds between downloads (default 5)")
    sub.add_parser("pull", help="copy clips approved on the site into segments.json")
    a = ap.parse_args()
    {"search": cmd_search, "fetch": cmd_fetch, "scan": cmd_scan, "index": cmd_index, "mine": cmd_mine,
     "lines": cmd_lines, "report": cmd_report, "approve": cmd_approve, "check": cmd_check,
     "discovered": cmd_discovered, "pull": cmd_pull}[a.cmd](a)


if __name__ == "__main__":
    main()
