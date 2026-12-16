// Takes the README screenshots (docs/screenshots/) from the local preview, which runs on mock data, so no real
// participant appears. Uses the installed Google Chrome, headless, over the DevTools protocol; no packages needed.
//
//   npm --prefix web run dev -- --port 5174   (with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY empty: preview mode)
//   node scripts/screenshots.mjs [http://localhost:5174]

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.argv[2] ?? "http://localhost:5174";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const W = 1440, H = 960;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), "sp-shots-"));
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run",
  "--hide-scrollbars", "--mute-audio", `--window-size=${W},${H}`, "about:blank",
], { stdio: "ignore" });

let ws, nextId = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
// Preview-only details a participant never sees: the preview banner, the mock replies' labels, and the voice chat
// switched off for lack of a server (shown as it is on the study site).
const tidy = () => evaluate(`(() => {
  document.querySelectorAll(".preview-banner, [class*=preview-note]").forEach((e) => e.remove());
  [...document.querySelectorAll("div, p")].filter((e) => e.children.length <= 1 && /^Preview mode:/.test(e.textContent.trim())).forEach((e) => e.remove());
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) n.nodeValue = n.nodeValue.replace(/\\[Mock[^\\]]*\\]\\s*/g, "");
  document.querySelectorAll(".voice-card button").forEach((b) => (b.disabled = false));
  document.querySelectorAll(".voice-privacy").forEach((e) => (e.textContent = "Your voice goes straight to OpenAI. The transcript is saved for the study; the audio isn't."));
})()`);
async function shot(name) {
  await sleep(600);
  await tidy();
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
  console.log(`  ${name}.png`);
}
// Puts the app in a given state (sessionStorage) and opens a route.
async function open(route, state = {}) {
  await evaluate(`(() => { sessionStorage.clear(); ${Object.entries(state)
    .map(([k, v]) => `sessionStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(JSON.stringify(v))});`).join(" ")}
    location.hash = "#/"; })()`);
  await sleep(300);
  await evaluate(`location.hash = ${JSON.stringify(`#${route}`)}`);
  await sleep(1200);
}
const scrollTo = (selector, offset = 90) =>
  evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - ${offset}); return !!el; })()`);
const participant = (order, round) => ({ id: "preview", name: "P1", order, round });
const before = { belief_before: 8, emotions: [{ emotion: "Disappointed", intensity: 7 }] };
async function mockResult(condition) {
  return evaluate(`import("/src/lib/mock.ts").then((m) => m.mockReframe({
    condition: ${JSON.stringify(condition)}, situation: "I didn't get the summer internship I applied for.",
    thought: "I'm never going to get hired anywhere.", support: { mode: "perspective", tone: "balanced" } }))`);
}

try {
  mkdirSync(OUT, { recursive: true });
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page");
    } catch { /* Chrome still starting */ }
  }
  if (!target) throw new Error("Chrome did not start");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: BASE });
  await sleep(2500);

  console.log(`Writing to ${OUT}`);
  await open("/");
  await shot("1-welcome");

  await open("/write", { "bt.participant": participant("video-first", 1) });
  await shot("2-write");

  const video = await mockResult("video");
  const stored = (result) => ({ scenario: "own", situation: "I didn't get the summer internship I applied for.",
    thought: "I'm never going to get hired anywhere.", round: 1, before, result });
  await open("/result", { "bt.participant": participant("video-first", 1), "bt.lastResult": stored(video) });
  await scrollTo(".card.reframe");
  await shot("3-reframe");
  await evaluate(`(() => { const h = [...document.querySelectorAll("h2")].find((e) => e.textContent.startsWith("Stories from"));
    window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 24); })()`);
  await shot("4-storyline");

  const text = await mockResult("text");
  await open("/result", { "bt.participant": participant("text-first", 1), "bt.lastResult": stored(text) });
  await evaluate(`[...document.querySelectorAll(".fu-suggestions button")].find((b) => b.textContent.includes("What could I do next"))?.click()`);
  await sleep(2500);
  await scrollTo(".follow-up");
  await shot("5-follow-up");

  await open("/usability", { "bt.participant": participant("text-first", 1) });
  await evaluate(`(() => { [4, 2, 4, 1, 4].forEach((v, i) => document.querySelector('input[name="sus-' + i + '"][value="' + v + '"]')?.click()); })()`);
  await shot("6-usability");

  await open("/compare", { "bt.participant": participant("text-first", 2) });
  await shot("7-compare");
} finally {
  ws?.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
