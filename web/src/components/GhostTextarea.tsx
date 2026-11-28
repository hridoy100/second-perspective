import { useId, useRef, useState, type KeyboardEvent } from "react";

// A textarea that shows an AI suggestion as grey "ghost" text right after what the person typed.
// Tab accepts it, Esc hides it, and typing anything else simply ignores it. A mirror layer behind the
// (transparent) textarea draws the typed text invisibly plus the suggestion, so the ghost lines up exactly.

export function joinSuggestion(text: string, suggestion: string) {
  if (!text || /\s$/.test(text) || /^[\s.,;:!?'’)\]]/.test(suggestion)) return suggestion;
  return " " + suggestion;
}

export default function GhostTextarea(props: {
  value: string;
  onChange: (v: string) => void;
  suggestion: string | null;
  onAccept: () => void;
  onDismiss: () => void;
  label: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
}) {
  const { value, suggestion, disabled } = props;
  const mirror = useRef<HTMLDivElement>(null);
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  const hintId = useId();
  const ghost = suggestion && caretAtEnd && !disabled ? joinSuggestion(value, suggestion) : "";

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
          <span className="sr-only">Suggestion: {suggestion}. </span>
          <kbd>Tab</kbd> to accept · <kbd>Esc</kbd> to hide
          <button type="button" className="link ghost-use" onClick={props.onAccept}>Use suggestion</button>
        </p>
      )}
    </div>
  );
}
