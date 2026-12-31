/** @file What is asked of the models of a provider. */

/** Where the models are, and what lets an account use them. */
export interface Provider {
  /** The address before "/audio/transcriptions" and the like. */
  readonly address: string;
  readonly key: string;
}

/** Something that was said. */
export interface Recording {
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** Its media type, as the browser says it. */
  readonly type: string;
}

/** What a model is to write, and what the answer has to look like. */
export interface Writing {
  readonly model: string;
  readonly instructions: string;
  readonly text: string;
  /** The JSON Schema of the answer. */
  readonly schema: Readonly<Record<string, unknown>>;
}

/** Asks models. Each rejects with an `HttpError` that says what is wrong in words. */
export interface Models {
  /** Write down what was said; the hint has names that can come up in it. */
  transcribe(
    provider: Provider,
    model: string,
    recording: Recording,
    hint: string,
  ): Promise<string>;
  /** Have something written as JSON; returns the text of it. */
  write(provider: Provider, writing: Writing): Promise<string>;
  /** Turn texts into numbers that are alike where the texts mean alike. */
  embed(
    provider: Provider,
    model: string,
    texts: readonly string[],
  ): Promise<readonly Float32Array[]>;
}
