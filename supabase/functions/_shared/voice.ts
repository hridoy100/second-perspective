// Voice (Milestone 3, from the Milestone 2 future-work plan): speak-to-type and a live spoken conversation after
// the response. Both always use OpenAI, whichever text provider is selected in Settings.

import { MODE_RULES, TONE_RULES, type Support, type Turn } from "./support.ts";

export const OPENAI_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
/** Live conversation model; a low-cost "-mini" model by default. */
export const REALTIME_MODEL = Deno.env.get("OPENAI_REALTIME_MODEL") ?? "gpt-realtime-mini";
/** Speech-to-text for the mic buttons and for transcripts of the live conversation. */
export const TRANSCRIBE_MODEL = Deno.env.get("OPENAI_TRANSCRIBE_MODEL") ?? "gpt-4o-mini-transcribe";
export const REALTIME_VOICE = Deno.env.get("OPENAI_REALTIME_VOICE") ?? "marin";

export function voiceInstructions(args: { situation: string; thought: string; reframe: string; history: Turn[]; support: Support }) {
  const typed = args.history.length
    ? "\nTyped conversation so far:\n" + args.history.map((t) => `${t.role === "user" ? "Them" : "You"}: ${t.content}`).join("\n")
    : "";
  return `You are having a short spoken conversation with someone who is reflecting on a negative thought about a setback.
You are a supportive peer, not a therapist. Never diagnose, never mention disorders, and never give medical advice.

How to talk:
- Speak naturally and briefly: one to three short sentences per turn, then let them talk. Leave room for pauses.
- If they interrupt or correct you, accept it and adjust. Never argue with how they feel.
- Follow the style they chose: ${MODE_RULES[args.support.mode].split("\n")[0]} ${TONE_RULES[args.support.tone]}
- If they ask you to be gentler, more direct, to just listen, or to help with a next step, switch to that.
- Stay grounded in what they say: never invent facts about them (successes, strengths, effort, support they did not mention).
- Stay on this reflection. If they ask about something unrelated, say briefly that you can only help with this.
- Speak English unless they speak to you in another language.

Safety: if they mention wanting to hurt themselves or someone else, or being in danger, stop the reflection. Say you are
concerned, and tell them to call or text 988 in the US, contact their local emergency number, or tell the researcher. Do not
continue the exercise after that.

What they wrote earlier:
Situation: ${args.situation}
Thought: ${args.thought}
The written response they read: ${args.reframe}${typed}

When the conversation starts, greet them in one short sentence and ask what they would like to talk through about this thought.`;
}

export function audioExtension(mime: string) {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "mp4";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}
