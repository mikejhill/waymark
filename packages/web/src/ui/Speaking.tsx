/** @file Speaking tasks: a small panel that records, has it written down, and hands it on to be checked and added. */

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { ListText } from "./LaterPanes.tsx";
import { Overlay } from "./Overlays.tsx";
import "./speaking.css";
import { Speech, type SpeechPanel, type SpeechStep } from "./speech.ts";

/** The most that is recorded at once, in seconds. */
const LIMIT = 300;

/** Speaking settings. */
export interface SpeakingProps extends Omit<SpeechPanel, "controller"> {
  readonly onClose: () => void;
}

/** How long it records already, and the way to end it. */
function Recording(props: {
  readonly onDone: () => void;
  readonly onCancel: () => void;
}): ReactElement {
  const { onDone, onCancel } = props;
  const done = useFocusOnMount<HTMLButtonElement>();
  const [seconds, setSeconds] = useState(0);
  const latest = useRef(onDone);
  useEffect(() => {
    latest.current = onDone;
  });
  useEffect(() => {
    const began = performance.now();
    const timer = setInterval(() => {
      const passed = Math.floor((performance.now() - began) / 1000);
      setSeconds(passed);
      if (passed >= LIMIT) {
        clearInterval(timer);
        latest.current();
      }
    }, 250);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return (
    <>
      <p className="speaking-now">
        <span className="speaking-dot" aria-hidden="true" />
        <strong role="status">Listening</strong>
        <span className="hint" role="timer">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </p>
      <p className="hint">
        Say one or more tasks, with dates, projects, and labels if you like:
        “Call the vet tomorrow at 9, and buy milk.”
      </p>
      <Answers done="Done" doneRef={done} onDone={onDone} onCancel={onCancel} />
    </>
  );
}

/** The two buttons under what is said. */
function Answers(props: {
  readonly done: string;
  readonly doneRef?: ReturnType<typeof useFocusOnMount<HTMLButtonElement>>;
  /** What the way out is called. */
  readonly cancel?: string;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}): ReactElement {
  const own = useFocusOnMount<HTMLButtonElement>();
  return (
    <div className="dialog-actions">
      <button type="button" className="quiet" onClick={props.onCancel}>
        {props.cancel ?? "Cancel"}
      </button>
      <button
        type="button"
        className="primary"
        ref={props.doneRef ?? own}
        onClick={props.onDone}
      >
        {props.done}
      </button>
    </div>
  );
}

/** A recording that is not written down yet, and why. */
function Kept(props: {
  readonly reason: string | null;
  readonly onSend: () => void;
  readonly onDiscard: () => void;
}): ReactElement {
  const { reason } = props;
  return (
    <>
      {reason === null ? (
        <p>You left before this recording was sent.</p>
      ) : (
        <p className="error" role="alert">
          {reason}
        </p>
      )}
      <Answers
        done={reason === null ? "Send" : "Try Again"}
        cancel="Discard"
        onDone={props.onSend}
        onCancel={props.onDiscard}
      />
    </>
  );
}

/** What the panel shows until there are tasks to check. */
function Steps(props: {
  readonly step: SpeechStep;
  readonly speech: Speech;
  readonly onClose: () => void;
}): ReactElement {
  const { step, speech, onClose } = props;
  const { navigate } = useController();
  const discard = (): void => {
    speech.discard();
    onClose();
  };
  switch (step.at) {
    case "recording":
      return (
        <Recording
          onDone={() => {
            speech.finish();
          }}
          onCancel={discard}
        />
      );
    case "off":
      return (
        <>
          <p>Speaking tasks is not set up yet. It uses your own API key.</p>
          <Answers
            done="Set Up"
            onDone={() => {
              onClose();
              navigate({ kind: "settings", section: "integrations" });
            }}
            onCancel={onClose}
          />
        </>
      );
    case "failed":
      return (
        <>
          <p className="error" role="alert">
            {step.reason}
          </p>
          <Answers
            done="Try Again"
            onDone={() => {
              speech.begin();
            }}
            onCancel={onClose}
          />
        </>
      );
    case "kept":
      return (
        <Kept
          reason={step.reason}
          onSend={() => {
            speech.resend();
          }}
          onDiscard={discard}
        />
      );
    case "asking":
    case "writing":
    case "checking":
      return (
        <p role="status">
          {step.at === "writing"
            ? "Writing down your tasks…"
            : "Waiting for the microphone…"}
        </p>
      );
  }
}

/** The panel. Escape, Back, and a press outside lose nothing that was said. */
export function Speaking(props: SpeakingProps): ReactElement {
  const { onClose } = props;
  const controller = useController();
  const speech = Speech.of(controller.drafts);
  const step = useSyncExternalStore(speech.subscribe, speech.step);
  const [first] = useState({ ...props, controller });
  useEffect(() => speech.open(first), [speech, first]);
  return (
    <Overlay onClose={onClose}>
      <div
        className={
          step.at === "checking"
            ? "quick-add speaking checking"
            : "quick-add speaking"
        }
        role="dialog"
        aria-label="Speak Tasks"
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        {step.at === "checking" ? (
          <ListText
            unfinished={step.text}
            onKeep={(text) => {
              speech.keep(text);
            }}
            onClose={() => {
              speech.keep(null);
              onClose();
            }}
          />
        ) : (
          <Steps step={step} speech={speech} onClose={onClose} />
        )}
      </div>
    </Overlay>
  );
}
