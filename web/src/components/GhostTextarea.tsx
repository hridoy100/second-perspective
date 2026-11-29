import { useId, useRef, useState, type KeyboardEvent } from "react";

// A textarea that shows an AI suggestion as grey "ghost" text right after what the person typed.
// Tab accepts it, Esc hides it, and typing anything else simply ignores it. A mirror layer behind the
// (transparent) textarea draws the typed text invisibly plus the suggestion, so the ghost lines up exactly.

// Words a model often capitalises by mistake when it continues someone's sentence. Only these are lowercased
// mid-sentence, so names ("Cornell") and "I" keep their capitals.
const CONTINUATION_WORDS = new Set([
  "a", "an", "and", "as", "at", "because", "but", "by", "even", "for", "if", "in", "it", "its", "maybe", "my", "not",
  "of", "on", "or", "perhaps", "since", "so", "still", "that", "the", "then", "this", "though", "to", "until", "when",
  "which", "while", "with", "yet",
]);

/** The ghost text to show after `text`: spaced, capitalised and punctuated as a proper sentence. */
export function joinSuggestion(text: string, suggestion: string) {
  let s = suggestion.replace(/^\s+/, "");
  if (!s) return "";
  const startsPunct = /^[.,;:!?'’”)\]]/.test(s);
  // A new sentence starts at the beginning, or after . ! ? … (possibly followed by a closing quote or bracket).
  const newSentence = !text.trim() || /[.!?…]["'”’)\]]*\s*$/.test(text);
  if (newSentence) {
    s = s.replace(/^[,;:]\s*/, ""); // ", and…" can't open a sentence
    s = s.charAt(0).toUpperCase() + s.slice(1);
  } else if (!startsPunct) {
    const first = s.match(/^[A-Za-z]+/)?.[0] ?? "";
    if (first.length > 1 && CONTINUATION_WORDS.has(first.toLowerCase()) && first === first[0] + first.slice(1).toLowerCase()) {
      s = first.toLowerCase() + s.slice(first.length);
    }
  }
  // Suggestions finish the sentence, so they end like one.
  if (!/[.!?…]["'”’)\]]*$/.test(s)) s = s.replace(/[,;:\s]+$/, "") + ".";
  const needsSpace = text && !/\s$/.test(text) && !(startsPunct && !newSentence);
  return (needsSpace ? " " : "") + s;
}

export default function GhostTextarea(props: {
  value: string;
  onChange: (v: string) => void;
  /** Text to show after the value, already joined with joinSuggestion. */
  ghost: string | null;
  onAccept: () => void;
  onDismiss: () => void;
  label: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
}) {
  const { value, disabled } = props;
  const mirror = useRef<HTMLDivElement>(null);
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  const hintId = useId();
  const ghost = props.ghost && caretAtEnd && !disabled ? props.ghost : "";

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!ghost) return;
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      props.onAccept();
    } else if (e.key === "Escape") {
      e.preventDefault();
      props.onDismiss();
    }
  }

  const trackCaret = (el: HTMLTextAreaElement) => setCaretAtEnd(el.selectionStart === el.value.length && el.selectionEnd === el.value.length);

  return (
    <div className="ghost-field">
      <div className="ghost-wrap">
        <div className="ghost-mirror" ref={mirror} aria-hidden="true">
          {value}
          <span className="ghost-text">{ghost}</span>
          {"​"}
        </div>
        <textarea
          aria-label={props.label}
          aria-describedby={ghost ? hintId : undefined}
          rows={props.rows ?? 3}
          maxLength={props.maxLength}
          value={value}
          placeholder={ghost ? undefined : props.placeholder}
          disabled={disabled}
          onChange={(e) => {
            props.onChange(e.target.value);
            trackCaret(e.target);
          }}
          onKeyDown={onKeyDown}
          onSelect={(e) => trackCaret(e.currentTarget)}
          onClick={(e) => trackCaret(e.currentTarget)}
          onScroll={(e) => {
            if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
      {ghost && (
        <p id={hintId} className="ghost-hint">
          <span className="sr-only">Suggestion: {ghost.trim()} </span>
          <kbd>Tab</kbd> to accept · <kbd>Esc</kbd> to hide
          <button type="button" className="link ghost-use" onClick={props.onAccept}>Use suggestion</button>
        </p>
      )}
    </div>
  );
}
