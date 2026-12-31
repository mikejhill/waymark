#!/usr/bin/env node
/** @file Composition root: read the configuration, open storage, and serve HTTPS. */

import { createRequire } from "node:module";

import { Jobs, Listener, Services } from "./runtime/index.ts";
import { SystemClock } from "./shared/clock.ts";
import { ConfigReader } from "./shared/config.ts";
import { Logger } from "./shared/logger.ts";
import { TlsFiles } from "./tls/index.ts";

/** The server's own program. */
class Main {
  /** Start the server, and stop it when the process is asked to end. */
  static run(): void {
    const logger = new Logger(process.stderr);
    const clock = new SystemClock();
    const config = ConfigReader.read(process.env, process.cwd());
    const version = Main.#version();
    const services = new Services({ config, clock, logger });
    const jobs = new Jobs(services, logger);
    const listener = new Listener({
      config,
      tls: config.tls === null ? null : new TlsFiles(config.tls, clock),
      logger,
      version,
    });
    const api =
      config.api === null
        ? null
        : new Listener({
            config: { ...config, port: config.api.port },
            name: "The API",
            tls: new TlsFiles(config.api.tls, clock),
            logger,
            version,
          });
    jobs.start();
    listener.start(services.app(version));
    api?.start(services.apiApp(version));
    const stop = (): void => {
      jobs.stop();
      listener.stop(() => {
        if (api === null) {
          services.store.close();
        } else {
          api.stop(() => {
            services.store.close();
          });
        }
      });
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  }

  /** The version in the package's own description. */
  static #version(): string {
    const metadata: unknown = createRequire(import.meta.url)("../package.json");
    return typeof metadata === "object" &&
      metadata !== null &&
      "version" in metadata &&
      typeof metadata.version === "string"
      ? metadata.version
      : "unknown";
  }
}

Main.run();
