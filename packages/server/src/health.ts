/** @file Whether the server on this machine answers; the container's health check runs it. */

import { readFileSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";

import { systemClock } from "./shared/clock.js";
import { loadConfig } from "./shared/config.js";
import { TlsFiles } from "./tls/index.js";

const config = loadConfig(process.env, process.cwd());
const everywhere = config.host === "0.0.0.0" || config.host === "::";
const target = {
  host: everywhere ? "127.0.0.1" : config.host,
  port: config.port,
  path: "/api/health",
  timeout: 2_500,
};

/** Say how it went, as the exit code. */
const answered = (response: IncomingMessage): void => {
  process.exit(response.statusCode === 200 ? 0 : 1);
};

const request =
  config.tls === null
    ? httpRequest(target, answered)
    : httpsRequest(
        {
          ...target,
          // Nothing but the server's own certificate will do. It need not name this address.
          ca: readFileSync(new TlsFiles(config.tls, systemClock).certFile),
          allowPartialTrustChain: true,
          checkServerIdentity: () => undefined,
        },
        answered,
      );
request.on("timeout", () => {
  process.exit(1);
});
request.on("error", () => {
  process.exit(1);
});
request.end();
