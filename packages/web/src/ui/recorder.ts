/** @file Records what is said into the microphone. */

import { AppError } from "@waymark/core";

/** A recording cannot be made, with what to do about it. */
class MicrophoneError extends AppError {}

/** One recording, from when it starts until it is done or thrown away. */
export class Recorder {
  /** Clear enough for speech, and small enough to send from anywhere. */
  static readonly #bitsPerSecond = 32_000;
  /** The kinds of recording browsers make, the best first; Safari makes the later ones. */
  static readonly #types = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"];

  readonly #stream: MediaStream;
  readonly #recorder: MediaRecorder;
  readonly #parts: Blob[] = [];

  private constructor(stream: MediaStream) {
    this.#stream = stream;
    const type = Recorder.#types.find((each) =>
      MediaRecorder.isTypeSupported(each),
    );
    this.#recorder = new MediaRecorder(stream, {
      audioBitsPerSecond: Recorder.#bitsPerSecond,
      ...(type === undefined ? {} : { mimeType: type }),
    });
    this.#recorder.addEventListener("dataavailable", ({ data }) => {
      this.#parts.push(data);
    });
    this.#recorder.start();
  }

  /**
   * Begin, once the browser lets the page use the microphone.
   * @throws MicrophoneError when there is none, or it may not be used.
   */
  static async start(): Promise<Recorder> {
    // Browsers leave it out where the connection is not secure.
    if (!("mediaDevices" in navigator) || !("MediaRecorder" in window)) {
      throw new MicrophoneError(
        "This browser records only over a secure connection. Open Waymark with an address that starts with https.",
      );
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error: unknown) {
      throw new MicrophoneError(Recorder.#reasonOf(error));
    }
    try {
      return new Recorder(stream);
    } catch (error: unknown) {
      // It would listen on, with nothing on the screen to say so.
      Recorder.#letGo(stream);
      throw new MicrophoneError(Recorder.#reasonOf(error));
    }
  }

  /** Be told when it stops, also when nobody asked it to, as when the microphone is pulled out. */
  onStop(listener: () => void): void {
    this.#recorder.addEventListener("stop", listener, { once: true });
  }

  /** Stop, and give what was recorded. */
  async finish(): Promise<Blob> {
    const recorder = this.#recorder;
    if (recorder.state !== "inactive") {
      await new Promise((resolve) => {
        recorder.addEventListener("stop", resolve, { once: true });
        recorder.stop();
      });
    }
    this.end();
    return new Blob(this.#parts, { type: recorder.mimeType });
  }

  /** Let go of the microphone. */
  end(): void {
    Recorder.#letGo(this.#stream);
  }

  /** Stop listening. */
  static #letGo(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  /** Why the microphone cannot be used, in words. */
  static #reasonOf(error: unknown): string {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError") {
      return "Waymark may not use the microphone. Allow it in the settings your browser has for this site.";
    }
    return name === "NotFoundError"
      ? "No microphone was found."
      : "The microphone cannot be used now. Another app may be using it.";
  }
}
