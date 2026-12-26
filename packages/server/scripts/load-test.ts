/**
 * @file Load test: the built server over HTTPS, with thousands of tasks and many devices at once.
 * Budgets sit well below what a laptop does, so a slow machine passes and a slip in kind fails.
 */

import { randomUUID } from "node:crypto";
import process from "node:process";

import type { Command } from "@waymark/sync";
import autocannon from "autocannon";

import { Made } from "../tests/sharing-fixtures.ts";
import { BuiltServer } from "./built-server.ts";

/** What many devices do at once, and how well the server has to bear it. */
interface Scenario {
  readonly name: string;
  readonly path: string;
  /** How many devices ask at the same time. */
  readonly devices: number;
  /** Whether each request adds a task; the others only read. */
  readonly adds?: true;
  /** 99 of 100 requests take at most this long. */
  readonly p99Ms: number;
  readonly minPerSecond: number;
}

/** Someone with a long list, signed in to a server. */
class Account {
  static readonly #tasks = 2_000;
  static readonly #batch = 500;
  static readonly #project = "load";

  readonly headers: Readonly<Record<string, string>>;
  readonly #address: string;
  #upToDate = "since=0";

  private constructor(address: string, cookie: string) {
    this.#address = address;
    this.headers = {
      cookie,
      "content-type": "application/json",
      "x-waymark-client": "load",
    };
  }

  /** Set up the server's first account, and give it its tasks. */
  static async create(address: string): Promise<Account> {
    const response = await fetch(`${address}/api/setup`, {
      method: "POST",
      headers: new Account(address, "").headers,
      body: JSON.stringify({ name: "Load", password: randomUUID() }),
    });
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    const account = new Account(address, cookie);
    await account.#fill();
    return account;
  }

  /** The part of an address by which a device that has everything asks for more. */
  get upToDate(): string {
    return this.#upToDate;
  }

  /** Remember how far an answer brought a device; false when it is not one that took every change. */
  take(answer: string): boolean {
    const place = Account.#placeIn(answer);
    if (place === null) {
      return false;
    }
    this.#upToDate = place;
    return true;
  }

  /** A request that adds one task. */
  static oneTask(): string {
    return JSON.stringify({ commands: [Account.#newTask()] });
  }

  /** Where an answer ends, as a part of an address; null when it refused something or cannot be read. */
  static #placeIn(answer: string): string | null {
    if (
      !answer.includes('"status":"applied"') ||
      answer.includes('"status":"rejected"')
    ) {
      return null;
    }
    const rev = /"rev":(\d+),"epoch"/.exec(answer)?.[1];
    const epoch = /"epoch":"([^"]+)"/.exec(answer)?.[1];
    return rev === undefined || epoch === undefined
      ? null
      : `since=${rev}&epoch=${epoch}`;
  }

  /** Add the project and its tasks. */
  async #fill(): Promise<void> {
    await this.#send([
      {
        id: randomUUID(),
        type: "put",
        target: { kind: "project", value: Made.project(Account.#project) },
      },
    ]);
    for (let made = 0; made < Account.#tasks; made += Account.#batch) {
      await this.#send(
        Array.from({ length: Account.#batch }, () => Account.#newTask()),
      );
    }
  }

  /** Send commands, all of which have to be taken. */
  async #send(commands: readonly Command[]): Promise<void> {
    const answer = await this.#ask(
      `/api/sync/commands?${this.#upToDate}`,
      JSON.stringify({ commands }),
    );
    if (!this.take(answer)) {
      throw new Error(`The server refused a task: ${answer.slice(0, 500)}`);
    }
  }

  /** Ask the server for something, or send it something. */
  async #ask(where: string, body?: string): Promise<string> {
    const response = await fetch(this.#address + where, {
      headers: this.headers,
      ...(body === undefined ? {} : { method: "POST", body }),
    });
    if (!response.ok) {
      throw new Error(`${where} answered ${String(response.status)}`);
    }
    return response.text();
  }

  /** A command that adds a task. */
  static #newTask(): Command {
    return {
      id: randomUUID(),
      type: "put",
      target: {
        kind: "task",
        value: Made.task(randomUUID(), Account.#project),
      },
    };
  }
}

/** Puts a server under load, and compares what it does with the budgets. */
class LoadTest {
  static readonly #seconds = 5;

  /** Run every scenario; returns whether all stayed within their budgets. */
  static async run(): Promise<boolean> {
    const server = new BuiltServer();
    try {
      const address = await server.start();
      const account = await Account.create(address);
      const results: boolean[] = [];
      for (const scenario of LoadTest.#scenarios(account.upToDate)) {
        results.push(await LoadTest.#try(scenario, address, account));
      }
      return results.every(Boolean);
    } finally {
      await server.stop();
    }
  }

  /** What is tried: what devices do all day, and the two heaviest things they do. */
  static #scenarios(upToDate: string): readonly Scenario[] {
    return [
      {
        name: "Health",
        path: "/api/health",
        devices: 20,
        p99Ms: 100,
        minPerSecond: 500,
      },
      {
        name: "Nothing new",
        path: `/api/sync/changes?${upToDate}`,
        devices: 20,
        p99Ms: 150,
        minPerSecond: 200,
      },
      {
        name: "First visit",
        path: "/api/sync/changes?since=0",
        devices: 5,
        p99Ms: 1_500,
        minPerSecond: 5,
      },
      {
        name: "New task",
        path: "/api/sync/commands",
        devices: 10,
        adds: true,
        p99Ms: 1_500,
        minPerSecond: 20,
      },
    ];
  }

  /** Run one scenario and say how it went. */
  static async #try(
    scenario: Scenario,
    address: string,
    account: Account,
  ): Promise<boolean> {
    const { name, adds, p99Ms, minPerSecond } = scenario;
    let refused = 0;
    const { latency, requests, errors, non2xx } = await autocannon({
      url: address + scenario.path,
      connections: scenario.devices,
      duration: LoadTest.#seconds,
      headers: account.headers,
      ...(adds === undefined
        ? {}
        : {
            requests: [
              {
                method: "POST",
                setupRequest: (request) => ({
                  ...request,
                  path: `${scenario.path}?${account.upToDate}`,
                  body: Account.oneTask(),
                }),
                onResponse: (_status, answer) => {
                  if (!account.take(answer)) {
                    refused++;
                  }
                },
              },
            ],
          }),
    });
    const failed = errors + non2xx + refused;
    const isGood =
      failed === 0 && latency.p99 <= p99Ms && requests.average >= minPerSecond;
    process.stdout.write(
      [
        isGood ? "OK  " : "FAIL",
        name.padEnd(12),
        `p99 ${String(latency.p99)} of ${String(p99Ms)} ms,`,
        `${requests.average.toFixed(0)} a second (at least ${String(minPerSecond)}),`,
        `${String(failed)} failed\n`,
      ].join(" "),
    );
    return isGood;
  }
}

process.exitCode = (await LoadTest.run()) ? 0 : 1;
