/** @file What the routes share: who asks, from where, and reading what they sent. */

import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, Hono } from "hono";

import {
  Devices,
  Networks,
  type Place,
  type SessionUser,
  type SignedIn,
} from "../auth/index.ts";
import { HttpError } from "../shared/errors.ts";

/** Request-scoped values set by middleware. */
export interface Variables {
  user: SessionUser;
  signedIn: SignedIn;
  place: Place;
}

/** The Hono app type. */
export type App = Hono<{ Variables: Variables }>;

/** A request in the app. */
export type AppContext = Context<{ Variables: Variables }>;

/** Reads what a request says, and where it is from. */
export class Requests {
  /**
   * Where a request comes from, to count wrong passwords by and to show people. Anyone can send the
   * forwarding header, so it counts only when the server is known to be behind a proxy, and then only
   * the part that proxy added.
   */
  static placeOf(context: Context, behindProxy: boolean): Place {
    const forwarded = context.req.header("x-forwarded-for")?.split(",").at(-1);
    return {
      address: Networks.plain(
        behindProxy && forwarded !== undefined
          ? forwarded
          : Requests.connectionOf(context),
      ),
      device: Devices.nameOf(context.req.header("user-agent")),
    };
  }

  /** Read a JSON body as unknown. */
  static async jsonBody(context: Context): Promise<unknown> {
    try {
      const body: unknown = await context.req.json();
      return body;
    } catch {
      throw new HttpError(400, "badRequest", "Send a JSON body");
    }
  }

  /** Read one non-empty string field from a JSON object. */
  static stringField(body: unknown, name: string): string {
    const value = Requests.#field(body, name);
    if (typeof value !== "string" || value === "") {
      throw new HttpError(400, "badRequest", `Send ${name} as text`);
    }
    return value;
  }

  /** Whether a JSON object has a field. */
  static hasField(body: unknown, name: string): boolean {
    return Requests.#field(body, name) !== undefined;
  }

  /** Read a whole number that is not negative from a JSON object. */
  static countField(body: unknown, name: string): number {
    const value = Requests.#field(body, name);
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new HttpError(400, "badRequest", `Send ${name} as a whole number`);
    }
    return value;
  }

  /** Read a moment, such as `2026-12-31T09:00:00Z`, from a JSON object. */
  static instantField(body: unknown, name: string): Date {
    const value = new Date(Requests.stringField(body, name));
    if (Number.isNaN(value.getTime())) {
      throw new HttpError(400, "badRequest", `Send ${name} as a date and time`);
    }
    return value;
  }

  /** Read one string field that can be left out, which gives null. */
  static optionalField(body: unknown, name: string): string | null {
    return Requests.#field(body, name) === undefined
      ? null
      : Requests.stringField(body, name);
  }

  /** Read a list of strings from a request body. */
  static listField(body: unknown, name: string): string[] {
    const value = Requests.#field(body, name);
    if (
      !Array.isArray(value) ||
      !value.every((item): item is string => typeof item === "string")
    ) {
      throw new HttpError(400, "badRequest", `Send ${name} as a list of text`);
    }
    return value;
  }

  /** Read `name` and `password` strings from a credentials body. */
  static credentials(body: unknown): { name: string; password: string } {
    if (
      typeof body !== "object" ||
      body === null ||
      !("name" in body) ||
      !("password" in body)
    ) {
      throw new HttpError(400, "badRequest", "Send a name and a password");
    }
    const { name, password } = body;
    if (typeof name !== "string" || typeof password !== "string") {
      throw new HttpError(400, "badRequest", "Send a name and a password");
    }
    return { name, password };
  }

  /** Read a non-negative integer query parameter. */
  static revisionParam(value: string | undefined): number {
    const rev = Number(value ?? "0");
    if (!Number.isInteger(rev) || rev < 0) {
      throw new HttpError(400, "badRequest", "Send a whole number");
    }
    return rev;
  }

  /** The address at the other end of the connection. */
  static connectionOf(context: Context): string {
    try {
      return Networks.plain(getConnInfo(context).remote.address ?? "unknown");
    } catch {
      // Called without a connection, as tests do.
      return "unknown";
    }
  }

  /** One field of a JSON object, or undefined. */
  static #field(body: unknown, name: string): unknown {
    return typeof body === "object" && body !== null
      ? new Map<string, unknown>(Object.entries(body)).get(name)
      : undefined;
  }
}
