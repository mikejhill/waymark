/** @file Stands in for a provider of language models, which hears and reads what a test tells it to. */

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";

/** A task as it is said, as far as a test cares. */
interface Said {
  readonly title: string;
  readonly when?: string;
  readonly priority?: number;
  readonly subTasks?: readonly string[];
}

/** The provider, on a port of its own. */
export class FakeProvider {
  /** What it makes of the next recording. */
  tasks: readonly Said[] = [];
  /** Words that mean the same. */
  alike: readonly (readonly string[])[] = [];
  /** Whether it answers with an error. */
  isDown = false;
  /** The texts whose meaning it was asked for. */
  readonly read: string[] = [];
  readonly #server: Server;

  private constructor() {
    this.#server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const answer = this.#answer(
          request.url ?? "",
          Buffer.concat(chunks).toString("latin1"),
        );
        response.writeHead(this.isDown ? 503 : 200, {
          "content-type": "application/json",
        });
        response.end(JSON.stringify(answer));
      });
    });
  }

  /** Start one. */
  static async start(): Promise<FakeProvider> {
    const provider = new FakeProvider();
    await new Promise<void>((resolve) => {
      provider.#server.listen(0, "127.0.0.1", resolve);
    });
    return provider;
  }

  /** Where its API is. */
  get address(): string {
    const listening = this.#server.address();
    assert.ok(typeof listening === "object" && listening !== null);
    return `http://127.0.0.1:${String(listening.port)}/v1`;
  }

  /** Stop it. */
  async stop(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise((resolve) => this.#server.close(resolve));
  }

  /** The answer to a request. */
  #answer(url: string, body: string): unknown {
    if (url.endsWith("/audio/transcriptions")) {
      return { text: "what was said" };
    }
    if (url.endsWith("/chat/completions")) {
      const tasks = this.tasks.map((task) => ({
        when: null,
        deadline: null,
        project: null,
        labels: [],
        priority: null,
        description: null,
        subTasks: [],
        ...task,
      }));
      return {
        choices: [{ message: { content: JSON.stringify({ tasks }) } }],
      };
    }
    const asked: unknown = JSON.parse(body);
    assert.ok(typeof asked === "object" && asked !== null && "input" in asked);
    assert.ok(Array.isArray(asked.input));
    const texts = asked.input.map(String);
    this.read.push(...texts);
    return {
      data: texts.map((text, index) => ({
        index,
        embedding: this.#meaningOf(text),
      })),
    };
  }

  /** One direction for each group of words, and another for everything else. */
  #meaningOf(text: string): number[] {
    const has = this.alike.map((words) =>
      words.some((word) => text.toLowerCase().includes(word)) ? 1 : 0,
    );
    return [...has, has.includes(1) ? 0 : 1];
  }
}
