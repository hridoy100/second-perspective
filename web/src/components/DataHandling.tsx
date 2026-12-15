import { useState } from "react";

// DR4: say which services receive what participants write, whether it is stored, and how it is used.
// Shown on the welcome page, in the header ("Your data"), and where the participant submits a thought.

// Researchers: keep this in line with what the team actually does with the study data.
const RETENTION = "We will delete it when the course project ends.";

export function DataHandling() {
  return (
    <div className="data-handling">
      <dl>
        <dt>Sent to an AI model</dt>
        <dd>
          Your situation, thought, emotion ratings, answers to quick questions and follow-up messages go through our study
          server (Supabase) to an AI model provider: Groq, running an open-weight model, unless the researcher has switched
          to OpenAI. The model writes the responses and feedback you see. Under their API terms, neither provider uses this
          data to train its models.
        </dd>
        <dt>Saved for the study</dt>
        <dd>
          What you write, your ratings and clicks (for example playing or skipping a clip) are saved in the study database
          under the alias you entered, not your full name. Only the research team can read them. This website can add data
          but cannot read anyone's entries. {RETENTION}
        </dd>
        <dt>How it is used</dt>
        <dd>Only for this HCI course project: to understand how people use the tool and how to improve it.</dd>
        <dt>Voice (optional)</dt>
        <dd>
          If you choose Speak, your recording is sent through our study server to OpenAI, which turns it into text in the
          box for you to edit. In a live conversation (Talk it through out loud), your voice goes straight from your browser to
          OpenAI, which replies out loud. Voice always uses OpenAI, whichever model the researcher selected. We save the
          transcript of the conversation for the study. We don't save any audio.
        </dd>
        <dt>Video clips</dt>
        <dd>
          Clips play from YouTube in privacy-enhanced mode. YouTube receives the usual playback information when you play
          one. Nothing you write is sent to YouTube. If no clip fits your situation, the site may search YouTube for more
          stories about the situation card you picked; that search never includes your words, and new clips are watched
          by a researcher before anyone sees them.
        </dd>
        <dt>Your choices</dt>
        <dd>
          You can skip any question marked optional, and you can stop at any time. Nothing is shared outside the research
          team unless you choose to at the end, after identifying details are removed. Please don't enter names, contact
          details or other identifying information.
        </dd>
      </dl>
    </div>
  );
}

/** One line at the point of disclosure, with the full explanation one click away. */
export function DataNote({ onOpen }: { onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="data-note">
      <p className="small muted">
        When you continue, what you wrote is sent to an AI model to write a response and saved for this study under your
        alias.{" "}
        <button type="button" className="link" aria-expanded={open}
          onClick={() => {
            if (!open) onOpen?.();
            setOpen(!open);
          }}>
          {open ? "Hide details" : "How is my data handled?"}
        </button>
      </p>
      {open && <DataHandling />}
    </div>
  );
}
