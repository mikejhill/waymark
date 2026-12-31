/** @file Asks models over HTTP, the way OpenAI does it and many others copy. */

/* eslint-disable @typescript-eslint/naming-convention -- the names are those of the API it speaks to */

import { z } from "zod";

import { HttpError } from "../shared/errors.ts";
import type { Models, Provider, Recording, Writing } from "./models.ts";

/** The real models. It does not follow redirects, which could take the key elsewhere. */
export class HttpModels implements Models {
  static readonly #timeoutMs = 60_000;
  /** Fewer numbers than the model can give: enough for short texts, and a third of the room. */
  static readonly #dimensions = 512;
  static readonly #openAi = "https://api.openai.com/";
  static readonly #transcript = z.object({ text: z.string() });
  static readonly #written = z.object({
    choices: z
      .array(z.object({ message: z.object({ content: z.string() }) }))
      .min(1),
  });
  static readonly #embedded = z.object({
    data: z.array(
      z.object({ index: z.number(), embedding: z.array(z.number()) }),
    ),
  });
  /** What a refusal means, where that is known. */
  static readonly #refusals: ReadonlyMap<number, string> = new Map([
    [401, "The API key was refused. Check it in Settings, under Integrations."],
    [403, "The API key may not be used for this."],
    [404, "The provider does not have this model."],
    [429, "The provider takes no more for now. Check its limits and credit."],
  ]);

  /** Whether the provider is OpenAI itself, which takes settings that others refuse. */
  static #isOpenAi({ address }: Provider): boolean {
    return address.startsWith(HttpModels.#openAi);
  }

  /** The end of a file's name for a recording; the provider goes by it. */
  static #endingOf(type: string): string {
    const kind = /^audio\/(?:x-)?(\w+)/.exec(type)?.[1] ?? "webm";
    return kind === "mpeg" ? "mp3" : kind;
  }

  /** Ask, and read the answer. */
  static async #ask<T>(
    { address, key }: Provider,
    path: string,
    body: FormData | string,
    shape: z.ZodType<T>,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${address}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          ...(typeof body === "string"
            ? { "content-type": "application/json" }
            : {}),
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(HttpModels.#timeoutMs),
      });
    } catch {
      throw HttpModels.#problem("The provider could not be reached.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw HttpModels.#problem(
        HttpModels.#refusals.get(response.status) ??
          `The provider answered with error ${String(response.status)}.`,
      );
    }
    const read = shape.safeParse(await response.json().catch(() => null));
    if (!read.success) {
      throw HttpModels.#problem("The provider's answer could not be read.");
    }
    return read.data;
  }

  /** Something wrong at the other end; never 401, which would sign the person out. */
  static #problem(message: string): HttpError {
    return new HttpError(502, "unavailable", message);
  }

  /** Write down what was said. */
  async transcribe(
    provider: Provider,
    model: string,
    { bytes, type }: Recording,
    hint: string,
  ): Promise<string> {
    const form = new FormData();
    form.set(
      "file",
      new Blob([bytes], { type }),
      `spoken.${HttpModels.#endingOf(type)}`,
    );
    form.set("model", model);
    form.set("response_format", "json");
    if (hint !== "") {
      form.set("prompt", hint);
    }
    const { text } = await HttpModels.#ask(
      provider,
      "/audio/transcriptions",
      form,
      HttpModels.#transcript,
    );
    return text.trim();
  }

  /** Have something written as JSON. */
  async write(
    provider: Provider,
    { model, instructions, text, schema }: Writing,
  ): Promise<string> {
    const answer = await HttpModels.#ask(
      provider,
      "/chat/completions",
      JSON.stringify({
        model,
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: text },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "answer", strict: true, schema },
        },
        // Tidying up a few words needs no long thought.
        ...(HttpModels.#isOpenAi(provider)
          ? { reasoning_effort: "low", store: false }
          : {}),
      }),
      HttpModels.#written,
    );
    return answer.choices[0]?.message.content ?? "";
  }

  /** Turn texts into numbers. */
  async embed(
    provider: Provider,
    model: string,
    texts: readonly string[],
  ): Promise<readonly Float32Array[]> {
    const { data } = await HttpModels.#ask(
      provider,
      "/embeddings",
      JSON.stringify({
        model,
        input: texts,
        encoding_format: "float",
        ...(HttpModels.#isOpenAi(provider)
          ? { dimensions: HttpModels.#dimensions }
          : {}),
      }),
      HttpModels.#embedded,
    );
    const sorted = data.toSorted((a, b) => a.index - b.index);
    const size = sorted[0]?.embedding.length ?? 0;
    // One for each text, and all alike: a mix-up would be kept and spoil every search after it.
    const isWhole =
      sorted.length === texts.length &&
      size > 0 &&
      sorted.every(
        ({ index, embedding }, at) =>
          index === at &&
          embedding.length === size &&
          // Too large for what they are kept as.
          embedding.every((each) => Number.isFinite(Math.fround(each))),
      );
    if (!isWhole) {
      throw HttpModels.#problem("The provider's answer could not be read.");
    }
    return sorted.map(({ embedding }) => Float32Array.from(embedding));
  }
}

/* eslint-enable @typescript-eslint/naming-convention -- the end of the names of the API */
