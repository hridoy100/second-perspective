// Run from the repo root with web/.env.local and supabase/functions/.env loaded (see data/README.md).
const endpoint = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const token = process.env.ADMIN_TOKEN;
if (!endpoint || !token) throw new Error("Set SUPABASE_URL (or VITE_SUPABASE_URL) and ADMIN_TOKEN.");

async function request(body) {
  const response = await fetch(new URL("/functions/v1/reframe", endpoint), {
    method: "POST", redirect: "error",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Retrieval request failed (HTTP ${response.status}).`);
  return response.json();
}

const mode = process.argv[2];
const time = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const link = (id, sec) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&t=${sec}s`;
if (mode === "review") {
  const { queue } = await request({ action: "retrieval_review" });
  console.log("# Video retrieval review\n");
  if (!queue.length) console.log("No flagged gaps in the latest logged runs.");
  for (const r of queue) {
    console.log(`- ${r.scenario} / ${r.concern} (${r.reason}) — ` + (r.video_id
      ? `[${r.title}, ${time(r.start_seconds)}–${time(r.end_seconds)}](${link(r.video_id, r.start_seconds)})\n  ${r.excerpt}`
      : "No new indexed source available."));
  }
} else if (mode === "replay") {
  const pairs = [
    ["finances", "I don’t know how I’ll pay rent without my paycheck.", "Without my salary, I’m scared I won’t cover next month’s bills."],
    ["self-worth", "They kept the people who were better than me.", "Being the one let go makes me feel like I wasn’t good enough."],
    ["uncertainty", "I have no idea what comes next for my career.", "I can’t picture where my working life goes from here."],
  ];
  console.log("# Layoff retrieval replay\n");
  console.log("Synthetic drafts · enhanced search · fresh history for each draft · " + new Date().toISOString().slice(0, 10) + "\n");
  const situation = "You've worked at the same company for two years and thought things were going well. On Monday your manager books a short video call and tells you your role is being cut as part of a round of layoffs. Your last day is Friday. Afterwards you find out that a few people on your team were kept.";
  for (const [topic, ...drafts] of pairs) {
    console.log(`## ${topic}\n`);
    const sources = [];
    for (const thought of drafts) {
      const { segments, retrieval } = await request({
        action: "replay_video", condition: "video", enhance: true, scenario: "layoff", situation, thought,
      });
      if (!Array.isArray(segments) || !retrieval) throw new Error("Incomplete retrieval replay.");
      const first = segments[0];
      sources.push(first?.video_id);
      console.log(`- “${thought}” (classified as ${retrieval.concern})`);
      if (first) {
        console.log(`  [${first.title} · ${time(first.evidence.start_seconds)}](${link(first.video_id, first.evidence.start_seconds)}) — “${first.evidence.quote}”`);
      } else console.log("  No supported passage.");
    }
    console.log("\n" + (sources.every(Boolean)
      ? (sources[0] === sources[1] ? "Both drafts selected the same first source." : "The first source changed across paraphrases.")
      : "At least one draft had no supported result.") + "\n");
  }
} else {
  throw new Error("Choose replay or review.");
}
