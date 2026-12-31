/** @file Speaking tasks: a small panel that records, has it written down, and hands it on to be checked and added. */

import { WorkspaceStates } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { Routes, type AddDefaults, type ViewRef } from "../workspace/index.ts";
import { useController, type Controller } from "./Controller.tsx";
import { Drafts, type UnfinishedText } from "./drafts.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { ListText } from "./LaterPanes.tsx";
import { NewTaskKeys } from "./new-task-keys.ts";
import { Overlay } from "./Overlays.tsx";
import { Recorder } from "./recorder.ts";
import "./speaking.css";
import { SpokenLines } from "./spoken-lines.ts";

/** Where it is at. */
type Step =
  | { readonly at: "asking" }
  /** Speaking is not turned on. */
  | { readonly at: "off" }
  | { readonly at: "recording"; readonly recorder: Recorder }
  | { readonly at: "writing" }
  | {
      readonly at: "failed";
      readonly reason: string;
      /** What was recorded, to try again with; null when nothing was. */
      readonly recording: Blob | null;
    }
  | { readonly at: "checking"; readonly text: UnfinishedText };

/** Rules for a recording, and what becomes of it. */
class Speech {
  /** The most that is sent at once, in seconds. */
  static readonly limit = 300;
  /** Under what the tasks that still have to be checked are kept. */
  static readonly #kept = "spoken";

  /** What was spoken before and not added yet, if anything. */
  static left({ drafts }: Controller): UnfinishedText | null {
    return drafts.textOf(Speech.#kept);
  }

  /** Keep what was spoken until it is added, or forget it for null. */
  static keep({ drafts }: Controller, text: UnfinishedText | null): void {
    drafts.keepText(Speech.#kept, text);
  }

  /** Say where it is once the panel is closed. */
  static tell({ notify }: Controller): void {
    notify("Your spoken tasks are kept. Choose Speak Tasks to add them.");
  }

  /** "1:05". */
  static clock(seconds: number): string {
    return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
  }

  /** What went wrong, in words. */
  static reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : "Try again.";
  }
}

/** Speaking settings. */
export interface SpeakingProps {
  /** What the tasks get where they do not say. */
  readonly defaults: AddDefaults;
  readonly viewRef: ViewRef;
  /** Go on in the panel for a new task, which has what was said. */
  readonly onOne: () => void;
  readonly onClose: () => void;
}

/** What it has to know, and do, about a recording. */
interface Work {
  readonly step: Step;
  readonly begin: () => void;
  readonly finish: (recorder: Recorder) => void;
  readonly send: (recording: Blob) => void;
}

/** Record, send, and read the answer. */
function useSpeech({ defaults, viewRef, onOne }: SpeakingProps): Work {
  const controller = useController();
  const { assist, drafts } = controller;
  const [step, setStep] = useState<Step>(() => {
    const text = Speech.left(controller);
    return text === null ? { at: "asking" } : { at: "checking", text };
  });
  const isGone = useRef(false);
  const send = (recording: Blob): void => {
    setStep({ at: "writing" });
    assist.hear(recording).then(
      (spoken) => {
        if (spoken.tasks.length === 0) {
          setStep({
            at: "failed",
            reason: "Nothing was heard.",
            recording: null,
          });
          return;
        }
        const context = controller.context();
        const lines = new SpokenLines(context, spoken);
        const one = lines.single(defaults);
        if (
          one !== null &&
          !isGone.current &&
          Drafts.isEmpty(drafts.of(NewTaskKeys.quickAdd))
        ) {
          drafts.keep(NewTaskKeys.quickAdd, { ...one, disabled: [] });
          onOne();
        } else {
          const text: UnfinishedText = {
            kind: "add",
            list: "",
            text: lines.list(),
            viewRef,
            target: {
              projectId:
                defaults.projectId ??
                WorkspaceStates.inboxOf(context.state)?.id ??
                "",
              sectionId: defaults.sectionId,
              dueToday: defaults.due === "today",
              labels: defaults.labels,
            },
            opened: context.state,
            openedAt: context.now,
          };
          Speech.keep(controller, text);
          setStep({ at: "checking", text });
          if (isGone.current) {
            Speech.tell(controller);
          }
        }
      },
      (error: unknown) => {
        setStep({ at: "failed", reason: Speech.reasonOf(error), recording });
      },
    );
  };
  const start = useCallback(() => {
    const next = async (): Promise<Step> => {
      const { keyEnd, voice } = await assist.settings();
      return keyEnd === null || !voice
        ? { at: "off" }
        : { at: "recording", recorder: await Recorder.start() };
    };
    next().then(
      (found) => {
        if (isGone.current && found.at === "recording") {
          found.recorder.end();
        }
        setStep(found);
      },
      (error: unknown) => {
        setStep({
          at: "failed",
          reason: Speech.reasonOf(error),
          recording: null,
        });
      },
    );
  }, [assist]);
  const [first] = useState(step);
  useEffect(() => {
    isGone.current = false;
    if (first.at === "asking") {
      start();
    }
    return () => {
      isGone.current = true;
    };
  }, [first, start]);
  const recorder = step.at === "recording" ? step.recorder : null;
  useEffect(
    () => () => {
      recorder?.end();
    },
    [recorder],
  );
  return {
    step,
    begin: () => {
      setStep({ at: "asking" });
      start();
    },
    send,
    finish: (done) => {
      setStep({ at: "writing" });
      void done.finish().then(send);
    },
  };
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
      if (passed >= Speech.limit) {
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
          {Speech.clock(seconds)}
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
  readonly onDone: () => void;
  readonly onCancel: () => void;
}): ReactElement {
  const own = useFocusOnMount<HTMLButtonElement>();
  return (
    <div className="dialog-actions">
      <button type="button" className="quiet" onClick={props.onCancel}>
        Cancel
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

/** What the panel shows until there are tasks to check. */
function Steps(props: {
  readonly work: Work;
  readonly onClose: () => void;
}): ReactElement {
  const { work, onClose } = props;
  const { navigate } = useController();
  const { step } = work;
  switch (step.at) {
    case "recording":
      return (
        <Recording
          onDone={() => {
            work.finish(step.recorder);
          }}
          onCancel={onClose}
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
              if (step.recording === null) {
                work.begin();
              } else {
                work.send(step.recording);
              }
            }}
            onCancel={onClose}
          />
        </>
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

/** The panel. */
export function Speaking(props: SpeakingProps): ReactElement {
  const { onClose } = props;
  const controller = useController();
  const work = useSpeech(props);
  const { step } = work;
  const isChecking = step.at === "checking";
  // Escape, Back, and a press outside lose nothing that was said.
  const leave = useCallback(() => {
    if (Speech.left(controller) !== null) {
      Speech.tell(controller);
    }
    onClose();
  }, [controller, onClose]);
  return (
    <Overlay onClose={leave}>
      <div
        className={
          isChecking ? "quick-add speaking checking" : "quick-add speaking"
        }
        role="dialog"
        aria-label="Speak Tasks"
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            leave();
          }
        }}
      >
        {step.at === "checking" ? (
          <ListText
            key={Routes.hashOf(step.text.viewRef)}
            unfinished={step.text}
            onKeep={(text) => {
              Speech.keep(controller, text);
            }}
            onClose={() => {
              Speech.keep(controller, null);
              onClose();
            }}
          />
        ) : (
          <Steps work={work} onClose={onClose} />
        )}
      </div>
    </Overlay>
  );
}
