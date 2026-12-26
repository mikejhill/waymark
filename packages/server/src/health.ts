/** @file Whether the server on this machine answers; the container's health check runs it. */

import { readFileSync } from "node:fs";
import {
  request as httpRequest,
  type ClientRequest,
  type IncomingMessage,
} from "node:http";
import { request as httpsRequest } from "node:https";

import { SystemClock } from "./shared/clock.ts";
import { ConfigReader, type ServerConfig } from "./shared/config.ts";
import { TlsFiles } from "./tls/index.ts";

/** The health check's own program: exits with 0 when the server answers. */
class HealthCheck {
  static readonly #timeoutMs = 2_500;

  /** Ask the server, and say how it went as the exit code. */
  static run(): void {
    const request = HealthCheck.#ask(
      ConfigReader.read(process.env, process.cwd()),
      ({ statusCode }) => process.exit(statusCode === 200 ? 0 : 1),
    );
    request.on("timeout", () => process.exit(1));
    request.on("error", () => process.exit(1));
    request.end();
  }

  /** Prepare the request, over HTTPS unless the server uses none. */
  static #ask(
    { host, port, tls }: ServerConfig,
    answered: (response: IncomingMessage) => void,
  ): ClientRequest {
    const target = {
      host: host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host,
      port,
      path: "/api/health",
      timeout: HealthCheck.#timeoutMs,
    };
    return tls === null
      ? httpRequest(target, answered)
      : httpsRequest(
          {
            ...target,
            // Nothing but the server's own certificate will do. It need not name this address.
            ca: readFileSync(new TlsFiles(tls, new SystemClock()).certFile),
            allowPartialTrustChain: true,
            checkServerIdentity: () => undefined,
          },
          answered,
        );
  }
}

HealthCheck.run();
