/** @file Tests for what becomes of a recording: that leaving its panel, or a failure, loses nothing. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AssistSettings,
  Spoken,
  SpokenTask,
} from "../../src/sync/index.ts";
import { Drafts } from "../../src/ui/drafts.ts";
import { NewTaskKeys } from "../../src/ui/new-task-keys.ts";
import { Speech } from "../../src/ui/speech.ts";
import type { AddDefaults } from "../../src/workspace/index.ts";
import { Workspace, Workspaces } from "../workspace-fixtures.ts";

const TASK: SpokenTask = {
  title: "Mow",
  when: null,
  deadline: null,
  project: null,
  labels: [],
  priority: null,
  description: null,
  subTasks: [],
};

const SETTINGS: AssistSettings = {
  keyEnd: "wxyz",
  voice: true,
  meaning: false,
  address: "",
  speechModel: "",
  writingModel: "",
  meaningModel: "",
};

/** A microphone that hears nothing in particular, and says whether it is on. */
class Microphone {
  isOn = false;
  /** How a recording fails to start, if it does. */
  problem: Error | null = null;
  /** Stop as when it is pulled out. */
  fail = vi.fn<() => void>();

  constructor() {
    const track = {
      stop: () => {
        this.isOn = false;
      },
    };
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async () => {
          this.isOn = true;
          return Promise.resolve({ getTracks: () => [track] });
        },
      },
    });
    const problem = (): Error | null => this.problem;
    const started = (stop: () => void): void => {
      this.fail.mockImplementation(stop);
    };
    /** A recorder that has a sound as soon as it is stopped. */
    class FakeRecorder extends EventTarget {
      state = "inactive";
      readonly mimeType = "audio/webm";

      /**
       *
       */
      /** Whether it can record a kind of sound. */
      static isTypeSupported(): boolean {
        return true;
      }

      /**
       *
       */
      /** Begin, or fail as the test says. */
      start(): void {
        const wrong = problem();
        if (wrong !== null) {
          throw wrong;
        }
        this.state = "recording";
        started(() => {
          this.stop();
        });
      }

      /**
       *
       */
      /** End, as a real one does. */
      stop(): void {
        this.state = "inactive";
        this.dispatchEvent(new Event("stop"));
      }
    }
    vi.stubGlobal("MediaRecorder", FakeRecorder);
  }
}

/** Someone who speaks tasks, and the panel they open and leave. */
class Speaker {
  readonly microphone = new Microphone();
  readonly drafts = new Drafts("me");
  readonly ws = new Workspace();
  readonly notify = vi.fn<(text: string) => void>();
  readonly onOne = vi.fn<() => void>();
  readonly hear = vi.fn<() => Promise<Spoken>>();
  readonly speech = Speech.of(this.drafts);

  /** Open the panel, and wait until it is ready; returns how to leave it. */
  async open(
    defaults: AddDefaults = Workspaces.noDefaults,
  ): Promise<() => void> {
    const leave = this.speech.open({
      controller: {
        drafts: this.drafts,
        notify: this.notify,
        context: () => this.ws.context(),
        assist: {
          settings: async () => Promise.resolve(SETTINGS),
          hear: this.hear,
        },
      },
      defaults,
      onOne: this.onOne,
    });
    await this.reaches("recording", "kept", "checking", "writing", "failed");
    return leave;
  }

  /** Wait until it is at one of some steps. */
  async reaches(...steps: readonly string[]): Promise<void> {
    await vi.waitUntil(() => steps.includes(this.speech.step().at));
  }

  /** Say how the next recording is answered. */
  answers(...titles: readonly string[]): void {
    this.hear.mockResolvedValueOnce({
      tidied: true,
      tasks: titles.map((title) => ({ ...TASK, title })),
    });
  }

  /** Speak for some seconds. */
  static speak(seconds: number): void {
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + seconds * 1000);
  }

  /** Where the last list is kept. */
  get key(): string {
    return this.drafts.spokenKey() ?? "";
  }

  /** The list that was kept. */
  get list(): string {
    return this.drafts.of(this.key).text;
  }
}

describe("Speech", () => {
  let me: Speaker;

  beforeEach(() => {
    vi.restoreAllMocks();
    me = new Speaker();
  });

  it("hands one task to the panel for new tasks", async () => {
    await me.open();
    me.answers("Mow");
    me.speech.finish();
    await vi.waitFor(() => {
      expect(me.onOne).toHaveBeenCalledOnce();
    });
    expect(me.drafts.of(NewTaskKeys.quickAdd).text).toBe("Mow");
    expect(me.microphone.isOn).toBe(false);
  });

  it("keeps a recording that is left, and sends it only when asked", async () => {
    const leave = await me.open();
    Speaker.speak(3);
    leave();
    await me.reaches("kept");
    expect(me.microphone.isOn).toBe(false);
    expect(me.hear).not.toHaveBeenCalled();
    expect(me.notify).toHaveBeenCalledOnce();
    await me.open();
    expect(me.speech.step()).toMatchObject({ at: "kept", reason: null });
    me.answers("Mow", "Rake");
    me.speech.resend();
    await me.reaches("checking");
    expect(me.list).toBe("Mow\nRake");
  });

  it("forgets a panel that was opened by mistake, and what is discarded", async () => {
    const leave = await me.open();
    leave();
    expect(me.speech.step().at).toBe("asking");
    expect(me.microphone.isOn).toBe(false);
    await me.open();
    Speaker.speak(3);
    me.speech.discard();
    expect(me.microphone.isOn).toBe(false);
    expect(me.speech.step().at).toBe("asking");
    expect(me.notify).not.toHaveBeenCalled();
  });

  it("keeps a recording that could not be sent, whether the panel is open or not", async () => {
    const leave = await me.open();
    me.hear.mockRejectedValueOnce(new Error("The API key was refused."));
    me.speech.finish();
    leave();
    await me.reaches("kept");
    expect(me.notify).toHaveBeenCalledWith(
      expect.stringContaining("could not be sent"),
    );
    const again = await me.open();
    expect(me.speech.step()).toMatchObject({
      reason: "The API key was refused.",
    });
    again();
    expect(me.speech.step().at).toBe("kept");
  });

  it("keeps what is written down after the panel is closed, also after a reload", async () => {
    const leave = await me.open();
    me.answers("Mow");
    me.speech.finish();
    leave();
    await vi.waitFor(() => {
      expect(me.list).toBe("Mow");
    });
    expect(me.onOne).not.toHaveBeenCalled();
    expect(me.drafts.leftBehind()?.key).toBe(me.key);
    const later = new Drafts("me");
    expect(later.of(me.key)).toStrictEqual(me.drafts.of(me.key));
    expect(later.of(me.key).target?.projectId).toBe(me.ws.projectId("Inbox"));
  });

  it("keeps the lists of two tabs apart, and forgets one once it is added", async () => {
    const other = new Drafts("me");
    const target = { ...Workspaces.noDefaults, projectId: "p" };
    await me.open();
    const theirs = NewTaskKeys.ofSpoken("other");
    other.keep(theirs, { text: "Dig", disabled: [], target });
    me.answers("Mow", "Rake");
    me.speech.finish();
    await me.reaches("checking");
    expect(me.list).toBe("Mow\nRake");
    const step = me.speech.step();
    me.speech.keep(step.at === "checking" ? { ...step.text, text: "D" } : null);
    expect(me.list).toBe("D");
    me.speech.keep(null);
    expect(me.drafts.leftBehind()).toBeNull();
    expect(new Drafts("me").spokenKey()).toBe(theirs);
  });

  it("goes where it was spoken, wherever it is sent from", async () => {
    const barn = { ...Workspaces.noDefaults, projectId: "barn" };
    const leave = await me.open(barn);
    Speaker.speak(3);
    leave();
    await me.reaches("kept");
    await me.open();
    me.answers("Mow", "Rake");
    me.speech.resend();
    await me.reaches("checking");
    expect(me.drafts.of(me.key).target?.projectId).toBe("barn");
  });

  it("goes on with what there is when the microphone stops by itself", async () => {
    await me.open();
    me.answers("Mow", "Rake");
    me.microphone.fail();
    await me.reaches("checking");
    expect(me.microphone.isOn).toBe(false);
    expect(me.list).toBe("Mow\nRake");
  });

  it("lets go of the microphone when recording cannot start", async () => {
    me.microphone.problem = new Error("No");
    await me.open();
    expect(me.speech.step()).toMatchObject({ at: "failed" });
    expect(me.microphone.isOn).toBe(false);
  });

  it("says when nothing was heard", async () => {
    const leave = await me.open();
    me.answers();
    me.speech.finish();
    await me.reaches("failed");
    leave();
    expect(me.speech.step().at).toBe("asking");
  });
});
