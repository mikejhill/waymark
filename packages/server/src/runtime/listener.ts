/** @file Listens for requests, over HTTPS unless told otherwise, and keeps its certificate current. */

import { createServer, Server as HttpsServer } from "node:https";
import type { SecureContextOptions } from "node:tls";

import { serve, type ServerType } from "@hono/node-server";

import type { App } from "../http/index.ts";
import type { ServerConfig } from "../shared/config.ts";
import type { Logger } from "../shared/logger.ts";
import { TlsFiles, type LoadedPair } from "../tls/index.ts";
import { LastingProblem } from "./lasting-problem.ts";

/** What a listener works with. */
export interface ListenerDependencies {
  readonly config: Pick<ServerConfig, "host" | "port" | "dataDir">;
  /** What answers there, as the log says it. */
  readonly name?: string;
  /** The certificate files, or null to serve plain HTTP. */
  readonly tls: TlsFiles | null;
  readonly logger: Logger;
  readonly version: string;
}

/** What can take up another certificate while it runs. */
interface Certified {
  /** Use these from the next connection on. */
  setSecureContext(options: SecureContextOptions): void;
}

/** The open port of a running server. */
export class Listener {
  static readonly #renewMs = 60 * 1000;

  readonly #config: ListenerDependencies["config"];
  readonly #name: string;
  readonly #tls: TlsFiles | null;
  readonly #logger: Logger;
  readonly #version: string;
  readonly #renewal: LastingProblem;
  #server: ServerType | null = null;
  #renewing: NodeJS.Timeout | null = null;

  constructor({
    config,
    name = "Waymark",
    tls,
    logger,
    version,
  }: ListenerDependencies) {
    this.#config = config;
    this.#name = name;
    this.#tls = tls;
    this.#logger = logger;
    this.#version = version;
    this.#renewal = new LastingProblem(
      logger,
      "Could not renew the certificate",
    );
  }

  /** Answer requests with `app`. */
  start(app: App): void {
    const pair = this.#tls === null ? null : this.#load(this.#tls);
    if (pair === null) {
      this.#logger.log(
        "warn",
        "Serving plain HTTP, because WAYMARK_PLAIN_HTTP is set",
      );
    }
    const server = serve(
      {
        fetch: app.fetch,
        hostname: this.#config.host,
        port: this.#config.port,
        ...(pair === null
          ? {}
          : {
              createServer,
              serverOptions: { cert: pair.cert, key: pair.key },
            }),
      },
      ({ port }) => {
        this.#announce(port, pair);
      },
    );
    this.#server = server;
    if (this.#tls !== null && pair !== null && server instanceof HttpsServer) {
      this.#keepCurrent(server, this.#tls, pair);
    }
  }

  /** Take no more requests, leave the certificate alone, and then call `closed`. */
  stop(closed: () => void): void {
    if (this.#renewing !== null) {
      clearInterval(this.#renewing);
    }
    if (this.#server === null) {
      closed();
    } else {
      this.#server.close(closed);
    }
  }

  /** Read the certificate, or make one, and say so: a new one has to be trusted again. */
  #load(files: TlsFiles): LoadedPair {
    const pair = files.load();
    if (pair.made) {
      this.#logger.log("info", "Made a self-signed certificate", {
        file: files.certFile,
        fingerprint: TlsFiles.fingerprint(pair.cert),
      });
    }
    return pair;
  }

  /** Say where the server is. */
  #announce(port: number, pair: LoadedPair | null): void {
    const { host, dataDir } = this.#config;
    this.#logger.log("info", `${this.#name} is listening`, {
      url: `${pair === null ? "http" : "https"}://${host}:${String(port)}`,
      dataDir,
      version: this.#version,
      // What the command line client asks to compare.
      ...(pair === null
        ? {}
        : { fingerprint: TlsFiles.fingerprint(pair.cert) }),
    });
  }

  /** Take up a renewed certificate without a restart, and before the health check misses it. */
  #keepCurrent(server: Certified, files: TlsFiles, first: LoadedPair): void {
    let served = first;
    this.#renewing = setInterval(() => {
      try {
        const next = this.#load(files);
        if (next.cert !== served.cert || next.key !== served.key) {
          server.setSecureContext({ cert: next.cert, key: next.key });
          served = next;
          this.#logger.log("info", "Took up a new certificate", {
            fingerprint: TlsFiles.fingerprint(next.cert),
          });
        }
        this.#renewal.over();
      } catch (error: unknown) {
        this.#renewal.happened(error);
      }
    }, Listener.#renewMs).unref();
  }
}
