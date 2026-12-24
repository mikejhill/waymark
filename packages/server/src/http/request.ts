/** @file What the routes share: who asks, from where, and reading what they sent. */

import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, Hono } from "hono";

import {
  deviceName,
  plainAddress,
  type Place,
  type SessionUser,
  type SignedIn,
} from "../auth/index.js";
import { HttpError } from "../shared/errors.js";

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

/** The address at the other end of the connection. */
function connectionOf(context: Context): string {
  try {
    return getConnInfo(context).remote.address ?? "unknown";
  } catch {
    // Called without a connection, as tests do.
    return "unknown";
  }
}

/**
 * Where a request comes from, to count wrong passwords by and to show people. Anyone can send the
 * forwarding header, so it counts only when the server is known to be behind a proxy, and then only
 * the part that proxy added.
 */
export function placeOf(context: Context, behindProxy: boolean): Place {
  const forwarded = context.req.header("x-forwarded-for")?.split(",").at(-1);
  return {
    address: plainAddress(
      behindProxy && forwarded !== undefined
        ? forwarded
        : connectionOf(context),
    ),
    device: deviceName(context.req.header("user-agent")),
  };
}

/** Read a JSON body as unknown. */
export async function jsonBody(context: Context): Promise<unknown> {
  try {
    const body: unknown = await context.req.json();
    return body;
  } catch {
    throw new HttpError(400, "badRequest", "Send a JSON body");
  }
}

/** One field of a JSON object, or undefined. */
function field(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null
    ? new Map<string, unknown>(Object.entries(body)).get(name)
    : undefined;
}

/** Read one non-empty string field from a JSON object. */
export function stringField(body: unknown, name: string): string {
  const value = field(body, name);
  if (typeof value !== "string" || value === "") {
    throw new HttpError(400, "badRequest", `Send ${name} as text`);
  }
  return value;
}

/** Read a list of strings from a request body. */
export function listField(body: unknown, name: string): string[] {
  const value = field(body, name);
  if (
    !Array.isArray(value) ||
    !value.every((item): item is string => typeof item === "string")
  ) {
    throw new HttpError(400, "badRequest", `Send ${name} as a list of text`);
  }
  return value;
}
