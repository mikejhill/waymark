/** @file What an account uses models for, and which. */

import { z } from "zod";

/** What an account uses models for, and which. */
export type Choices = z.infer<typeof AssistChoices.shape>;

/** Reads the choices, with the usual for what is missing. */
export class AssistChoices {
  static readonly #model = z.string().trim().max(200);
  static readonly shape = z.object({
    address: z
      .url({ protocol: /^https?$/ })
      .max(500)
      .transform((address) => address.replace(/\/+$/, "")),
    /** Whether tasks can be spoken. */
    voice: z.boolean(),
    /** Whether the search goes by meaning too, for which tasks go to the provider. */
    meaning: z.boolean(),
    speechModel: AssistChoices.#model.min(1),
    /** Tidies up what was said; empty leaves it as it is. */
    writingModel: AssistChoices.#model,
    meaningModel: AssistChoices.#model.min(1),
  });
  static readonly #usual: Choices = {
    address: "https://api.openai.com/v1",
    voice: true,
    meaning: false,
    speechModel: "gpt-transcribe",
    writingModel: "gpt-6-luna",
    meaningModel: "text-embedding-3-small",
  };

  /** Read what was stored. */
  static read(stored: string | undefined): Choices {
    return AssistChoices.changed(
      AssistChoices.#usual,
      AssistChoices.shape.partial().parse(JSON.parse(stored ?? "{}")),
    );
  }

  /** The choices with some of them changed. */
  static changed(
    before: Choices,
    change: { readonly [Name in keyof Choices]?: Choices[Name] | undefined },
  ): Choices {
    return {
      address: change.address ?? before.address,
      voice: change.voice ?? before.voice,
      meaning: change.meaning ?? before.meaning,
      speechModel: change.speechModel ?? before.speechModel,
      writingModel: change.writingModel ?? before.writingModel,
      meaningModel: change.meaningModel ?? before.meaningModel,
    };
  }
}
