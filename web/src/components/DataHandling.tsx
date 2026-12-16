import { useState } from "react";

// DR4: say which services receive what participants write, whether it is stored, and how it is used.
// Shown on the welcome page, in the header ("Data Collection Disclosure"), and where the participant submits a thought.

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
          <br />
          Whenever you speak, your browser also measures how you spoke: loudness, pitch, pace and pauses (numbers only).
          For a Speak recording, and for each thing you say in a live conversation (a short clip held only in your browser
          until then), OpenAI also gives a one-word impression of your tone of voice, such as calm or tense, which you see
          and can correct. These impressions are uncertain and are never a diagnosis. We save them for the study,
          and the AI uses them only to choose how gently to respond. Typing instead of speaking avoids all of this.
        </dd>
        <dt>Video clips</dt>
        <dd>
          Clips play from YouTube in privacy-enhanced mode. In the version with videos, the player loads while your
          response is prepared, so it starts quickly; YouTube then receives the usual information a video page gets (such
          as your IP address), and playback information when you play a clip. Nothing you write is sent to YouTube. If no
          clip fits your situation, the site may search YouTube for more stories about the situation card you picked (and,
          for internships and jobs, the field you chose from the list); that search never includes your words, and new clips are
          watched by a researcher before anyone sees them.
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
