#!/usr/bin/env node
/** @file Composition root of the command that lets the owner of the server back in. */

import { resetFromHost } from "./auth/index.js";
import { systemClock } from "./shared/clock.js";
import { loadConfig } from "./shared/config.js";
import { SqliteStore } from "./store/index.js";

const config = loadConfig(process.env, process.cwd());
const store = new SqliteStore(config.dataDir);
try {
  process.exitCode = resetFromHost(process.argv.slice(2), {
    store,
    clock: systemClock,
    address:
      config.publicUrl ??
      `${config.tls === null ? "http" : "https"}://localhost:${String(config.port)}`,
    write: (text) => process.stdout.write(text),
  });
} finally {
  store.close();
}
