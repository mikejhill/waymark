/** @file What a language model does for an account, with the account's own API key. */

import { z } from "zod";

import { HttpError } from "../shared/errors.ts";
import type { AssistRecord, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { AssistChoices, type Choices } from "./assist-choices.ts";
import { Meanings, type Embedder } from "./meanings.ts";
import type { Models, Provider, Recording } from "./models.ts";
import type { SecretBox } from "./secret-box.ts";
import { SpokenTasks, type Spoken } from "./spoken-tasks.ts";

/** A few minutes of speech, however a browser records it. */
export const MAX_SPOKEN_BYTES = 12 * 1024 * 1024;

/** What `AssistService` works with. */
export interface AssistServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly models: Models;
  readonly secrets: SecretBox;
}

/** A key as it is kept. */
type Key = Pick<AssistRecord, "sealedKey" | "keyEnd">;

/** Who asks. */
interface Asker {
  readonly id: string;
  readonly owner: boolean;
}

/** Speaking tasks and finding them by meaning, for accounts that gave an API key. */
export class AssistService {
  static readonly #maxText = 500;
  /** How long a search waits for tasks to be read; the rest is read for the next one. */
  static readonly #patienceMs = 5000;
  static readonly #change = AssistChoices.shape.partial().extend({
    key: z.string().trim().min(1).max(500).optional(),
  });

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #models: Models;
  readonly #secrets: SecretBox;
  readonly #meanings: Meanings;

  constructor({
    store,
    workspace,
    models,
    secrets,
  }: AssistServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#models = models;
    this.#secrets = secrets;
    this.#meanings = new Meanings({ store, workspace });
  }

  /** What an account has set. The key itself is never given back. */
  settings(userId: string): Record<string, unknown> {
    const record = this.#store.assists.get(userId);
    return {
      ...AssistChoices.read(record?.choices),
      keyEnd: record?.keyEnd ?? null,
    };
  }

  /**
   * Change what an account has set.
   * @throws HttpError when it cannot be used, or there is no key yet.
   */
  change(asker: Asker, body: unknown): void {
    const read = AssistService.#change.safeParse(body);
    if (!read.success) {
      throw new HttpError(
        400,
        "badRequest",
        "Check the address and the names of the models",
      );
    }
    const { key, ...change } = read.data;
    if (key !== undefined && change.address === undefined) {
      // Otherwise it would go to what another device saved since, which whoever typed it never saw.
      throw new HttpError(
        400,
        "badRequest",
        "Say which address the key is for. Reload Waymark and try again.",
      );
    }
    const record = this.#store.assists.get(asker.id);
    const before = AssistChoices.read(record?.choices);
    const choices = AssistChoices.changed(before, change);
    if (choices.address !== before.address) {
      AssistService.#allowAddress(asker, key);
    }
    this.#store.assists.put(asker.id, {
      ...(key === undefined
        ? AssistService.#keyOf(record)
        : this.#sealed(key, asker.id)),
      choices: JSON.stringify(choices),
    });
    if (!choices.meaning) {
      this.#store.meanings.clear(asker.id);
    }
  }

  /** Forget an account's key, and what was made with it. */
  remove(userId: string): void {
    this.#store.assists.delete(userId);
    this.#store.meanings.clear(userId);
  }

  /** Turn what was said into tasks. */
  async hear(userId: string, recording: Recording): Promise<Spoken> {
    const { provider, choices } = this.#open(userId, "voice");
    if (recording.bytes.length === 0) {
      return SpokenTasks.plain("");
    }
    const state = this.#workspace.state(userId);
    const projects = [...state.project.values()]
      .filter(
        ({ deletedAt, archivedAt }) =>
          deletedAt === null && archivedAt === null,
      )
      .map(({ name }) => name);
    const labels = [...state.label.values()]
      .filter(({ deletedAt }) => deletedAt === null)
      .map(({ name }) => name);
    const words = await this.#models.transcribe(
      provider,
      choices.speechModel,
      recording,
      SpokenTasks.hint(projects, labels),
    );
    if (words === "" || choices.writingModel === "") {
      return SpokenTasks.plain(words);
    }
    try {
      const answer = await this.#models.write(provider, {
        model: choices.writingModel,
        instructions: SpokenTasks.instructions(projects, labels),
        text: words,
        schema: SpokenTasks.schema,
      });
      const tasks = SpokenTasks.read(answer, projects, labels) ?? [];
      // Something was said, even if the model found nothing to do in it.
      return tasks.length === 0
        ? SpokenTasks.plain(words)
        : { tasks, tidied: true };
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        // What was said is not lost because it could not be tidied up.
        return SpokenTasks.plain(words);
      }
      throw error;
    }
  }

  /**
   * Try the provider and the embeddings model with a word of no meaning. No task is sent.
   * @throws HttpError with what is wrong when it does not work.
   */
  async test(userId: string): Promise<void> {
    const { provider, choices } = this.#saved(userId);
    await this.#models.embed(provider, choices.meaningModel, ["test"]);
  }

  /** The ids of the open tasks that mean something like a text, the closest first. */
  async find(userId: string, text: string): Promise<string[]> {
    const embedder = this.#embedder(userId);
    const reading = this.#meanings.update(userId, embedder);
    const patience = new AbortController();
    await Promise.race([
      reading,
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, AssistService.#patienceMs);
        patience.signal.addEventListener("abort", () => {
          clearTimeout(timer);
        });
      }),
    ]).finally(() => {
      patience.abort();
      // It may go on after this answer, and then nobody waits to hear that it failed.
      reading.catch(() => undefined);
    });
    return this.#meanings.near(
      userId,
      text.slice(0, AssistService.#maxText),
      embedder,
    );
  }

  /** What reads texts for an account, for as long as its settings stay as they are. */
  #embedder(userId: string): Embedder {
    const { provider, choices } = this.#open(userId, "meaning");
    const settingsNow = (): string =>
      JSON.stringify(this.#store.assists.get(userId));
    const settings = settingsNow();
    const check = (): void => {
      if (settingsNow() !== settings) {
        throw new HttpError(
          409,
          "conflict",
          "The settings of Semantic Search changed meanwhile",
        );
      }
    };
    return {
      name: `${provider.address} ${choices.meaningModel}`,
      settings,
      embed: async (texts) => {
        // Reading many tasks takes a while. Nothing more is sent, or kept, once it is turned off.
        check();
        const vectors = await this.#models.embed(
          provider,
          choices.meaningModel,
          texts,
        );
        check();
        return vectors;
      },
    };
  }

  /** The key that is there already. */
  static #keyOf(record: AssistRecord | null): Key {
    if (record === null) {
      throw new HttpError(400, "badRequest", "Give an API key first");
    }
    const { sealedKey, keyEnd } = record;
    return { sealedKey, keyEnd };
  }

  /**
   * Let only the owner send requests from the server to an address of their own, as others could
   * reach into its network; and never send a key to another address than it was given for.
   */
  static #allowAddress({ owner }: Asker, key: string | undefined): void {
    if (!owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner of this server can use another provider",
      );
    }
    if (key === undefined) {
      throw new HttpError(
        400,
        "badRequest",
        "Give the API key again for another address",
      );
    }
  }

  /** A new key, ready to be kept. */
  #sealed(key: string, userId: string): Key {
    return {
      sealedKey: this.#secrets.seal(key, userId),
      // Of a short key, that would be too much of it.
      keyEnd: key.length > 16 ? key.slice(-4) : "",
    };
  }

  /** The provider and choices of an account that uses it for something. */
  #open(
    userId: string,
    use: "voice" | "meaning",
  ): {
    readonly provider: Provider;
    readonly choices: Choices;
  } {
    const saved = this.#saved(userId);
    if (!saved.choices[use]) {
      throw AssistService.#off();
    }
    return saved;
  }

  /** What to say when something is not set up. */
  static #off(): HttpError {
    return new HttpError(
      409,
      "conflict",
      "Turn this on in Settings, under Integrations",
    );
  }

  /** The provider and choices of an account, whatever it uses them for. */
  #saved(userId: string): {
    readonly provider: Provider;
    readonly choices: Choices;
  } {
    const record = this.#store.assists.get(userId);
    if (record === null) {
      throw AssistService.#off();
    }
    const choices = AssistChoices.read(record.choices);
    const key = this.#secrets.open(record.sealedKey, userId);
    if (key === null) {
      throw new HttpError(
        409,
        "conflict",
        "The API key cannot be read any more. Give it again in Settings, under Integrations.",
      );
    }
    return { provider: { address: choices.address, key }, choices };
  }
}
