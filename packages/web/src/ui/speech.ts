/** @file What becomes of a recording of spoken tasks. It goes on without its panel, so that leaving the panel loses nothing. */

import { WorkspaceStates } from "@waymark/sync";

import type { AssistApi, Spoken } from "../sync/index.ts";
import type { AddDefaults, ListTarget } from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { Drafts, type UnfinishedText } from "./drafts.ts";
import { NewTaskKeys } from "./new-task-keys.ts";
import { Recorder } from "./recorder.ts";
import { SpokenLines } from "./spoken-lines.ts";

/** Where it is at. */
export type SpeechStep =
  | { readonly at: "asking" }
  /** Speaking is not turned on. */
  | { readonly at: "off" }
  | { readonly at: "recording"; readonly recorder: Recorder }
  | { readonly at: "writing" }
  /** Nothing was recorded, or nothing said. */
  | { readonly at: "failed"; readonly reason: string }
  /** Recorded, and not written down yet: it could not be, for a reason, or the panel was left. */
  | {
      readonly at: "kept";
      readonly recording: Blob;
      readonly reason: string | null;
    }
  | { readonly at: "checking"; readonly text: UnfinishedText };

/** What it works with. */
interface SpeechServices extends Pick<
  Controller,
  "context" | "drafts" | "notify"
> {
  readonly assist: Pick<AssistApi, "settings" | "hear">;
}

/** The panel, while it is open. */
export interface SpeechPanel {
  readonly controller: SpeechServices;
  /** What the tasks get where they do not say. */
  readonly defaults: AddDefaults;
  /** Go on in the panel for a new task, which has what was said. */
  readonly onOne: () => void;
}

/** A person's recording, from the microphone to the tasks it makes. There is one at a time. */
export class Speech {
  static readonly #asking: SpeechStep = { at: "asking" };
  /** Less than this, in milliseconds, is a panel opened by mistake. */
  static readonly #shortest = 1000;
  /** Each goes with the unfinished lines of who is signed in. */
  static readonly #all = new WeakMap<Drafts, Speech>();

  readonly #listeners = new Set<() => void>();
  /** Null while there is nothing to go on with. */
  #step: SpeechStep | null = null;
  #began = 0;
  /** The panel that was open last. */
  #panel: SpeechPanel | null = null;
  #isOpen = false;
  /** What the tasks get where they do not say: that of the place where they were spoken, wherever it goes on. */
  #defaults: AddDefaults | null = null;
  /** Under what the tasks that are being checked are kept, and how to say that they are off the screen. */
  #checked: { readonly key: string; readonly hide: () => void } | null = null;

  /** The one that goes with some unfinished lines. */
  static of(drafts: Drafts): Speech {
    const speech = Speech.#all.get(drafts) ?? new Speech();
    Speech.#all.set(drafts, speech);
    return speech;
  }

  /** Be told when it gets further; returns how to stop. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Where it is at; the same object until that changes. */
  readonly step = (): SpeechStep => this.#step ?? Speech.#asking;

  /** Go on where it was left, or begin; returns how to leave it again. */
  open(panel: SpeechPanel): () => void {
    this.#panel = panel;
    this.#isOpen = true;
    if (this.#step === null) {
      const key = panel.controller.drafts.spokenKey();
      if (key === null) {
        this.begin();
      } else {
        this.#check(panel, key);
      }
    }
    return () => {
      this.#isOpen = false;
      this.#leave();
      this.#checked?.hide();
      this.#checked = null;
    };
  }

  /** Ask for the microphone, and record. */
  begin(): void {
    const panel = this.#panel;
    if (panel === null) {
      return;
    }
    this.#defaults = panel.defaults;
    this.#set({ at: "asking" });
    this.#start(panel).then(
      (found) => {
        if (found.at === "recording") {
          const { recorder } = found;
          if (this.#isOpen) {
            recorder.onStop(() => {
              // Not asked to: what was recorded until then is not lost.
              if (this.#step === found) {
                this.finish();
              }
            });
          } else {
            recorder.end();
          }
        }
        this.#began = performance.now();
        this.#set(this.#isOpen ? found : null);
      },
      (error: unknown) => {
        this.#fail(Speech.#reasonOf(error));
      },
    );
  }

  /** Stop recording, and have it written down. */
  finish(): void {
    if (this.#step?.at === "recording") {
      const { recorder } = this.#step;
      this.#set({ at: "writing" });
      void recorder.finish().then((recording) => {
        this.#send(recording);
      });
    }
  }

  /** Have a recording that was kept written down. */
  resend(): void {
    if (this.#step?.at === "kept") {
      this.#send(this.#step.recording);
    }
  }

  /** Throw away what was recorded. */
  discard(): void {
    if (this.#step?.at === "recording") {
      this.#step.recorder.end();
    }
    this.#set(null);
  }

  /** Keep the tasks that are being checked as they are written now, or forget them for null. */
  keep(text: UnfinishedText | null): void {
    if (this.#checked === null) {
      return;
    }
    this.#panel?.controller.drafts.keep(
      this.#checked.key,
      text === null
        ? Drafts.nothing
        : { text: text.text ?? "", disabled: [], target: text.target },
    );
  }

  /** Start recording, if speaking is turned on. */
  async #start({ controller }: SpeechPanel): Promise<SpeechStep> {
    const { keyEnd, voice } = await controller.assist.settings();
    if (keyEnd === null || !voice) {
      return { at: "off" };
    }
    // Nobody is asked for the microphone once they have left.
    return this.#isOpen
      ? { at: "recording", recorder: await Recorder.start() }
      : Speech.#asking;
  }

  /** Keep what there is once the panel is closed, and say so. */
  #leave(): void {
    const step = this.#step;
    if (step?.at === "recording") {
      if (performance.now() - this.#began < Speech.#shortest) {
        this.discard();
        return;
      }
      this.#set({ at: "writing" });
      void step.recorder.finish().then((recording) => {
        this.#set({ at: "kept", recording, reason: null });
        this.#tell("Your recording is kept. Choose Speak Tasks to go on.");
      });
    } else if (step?.at !== "asking" && step?.at !== "writing") {
      // The tasks to check are kept with the other unfinished ones.
      this.#set(step?.at === "kept" ? step : null);
    }
  }

  /** Have a recording written down. */
  #send(recording: Blob): void {
    const panel = this.#panel;
    if (panel === null) {
      return;
    }
    this.#set({ at: "writing" });
    panel.controller.assist.hear(recording).then(
      (spoken) => {
        if (spoken.tasks.length === 0) {
          this.#fail("Nothing was heard.");
          this.#tell("Nothing was heard in your recording.");
        } else {
          // It can be another panel by now, but the tasks go where they were spoken.
          this.#take(spoken, panel);
        }
      },
      (error: unknown) => {
        this.#set({
          at: "kept",
          recording,
          reason: Speech.#reasonOf(error),
        });
        this.#tell(
          "Your recording could not be sent. Choose Speak Tasks to try again.",
        );
      },
    );
  }

  /** Hand on what was said: one task to the panel for new tasks, and several to be checked here. */
  #take(spoken: Spoken, panel: SpeechPanel): void {
    const { controller } = panel;
    const defaults = this.#defaults ?? panel.defaults;
    const { drafts } = controller;
    const context = controller.context();
    const lines = new SpokenLines(context, spoken);
    const one = lines.single(defaults);
    if (
      one !== null &&
      this.#isOpen &&
      Drafts.isEmpty(drafts.of(NewTaskKeys.quickAdd))
    ) {
      drafts.keep(NewTaskKeys.quickAdd, one);
      this.#set(null);
      this.#panel?.onOne();
      return;
    }
    const target = {
      projectId:
        defaults.projectId ?? WorkspaceStates.inboxOf(context.state)?.id ?? "",
      sectionId: defaults.sectionId,
      due: defaults.due,
      labels: defaults.labels,
    };
    const key = NewTaskKeys.ofSpoken(context.newId());
    drafts.keep(key, { text: lines.list(target), disabled: [], target });
    if (this.#isOpen) {
      this.#check(panel, key);
    } else {
      this.#set(null);
    }
  }

  /** Show the tasks that were kept, to be checked and added. */
  #check({ controller }: SpeechPanel, key: string): void {
    const { drafts } = controller;
    this.#checked?.hide();
    this.#checked = { key, hide: drafts.show(key) };
    const { text, target } = drafts.of(key);
    const { state, now } = controller.context();
    const inbox: ListTarget = {
      projectId: WorkspaceStates.inboxOf(state)?.id ?? "",
      sectionId: null,
      due: null,
      labels: [],
    };
    this.#set({
      at: "checking",
      text: {
        kind: "add",
        list: "",
        text,
        viewRef: { kind: "builtin", id: "inbox" },
        target: target ?? inbox,
        opened: state,
        openedAt: now,
      },
    });
  }

  /** Say what went wrong, while the panel is there to say it. */
  #fail(reason: string): void {
    this.#set(this.#isOpen ? { at: "failed", reason } : null);
  }

  /** Say something once the panel is closed. */
  #tell(text: string): void {
    if (!this.#isOpen) {
      this.#panel?.controller.notify(text);
    }
  }

  /** Get to another step. */
  #set(step: SpeechStep | null): void {
    this.#step = step;
    for (const listener of this.#listeners) {
      listener();
    }
  }

  /** What went wrong, in words. */
  static #reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : "Try again.";
  }
}
