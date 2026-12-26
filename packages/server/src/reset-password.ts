#!/usr/bin/env node
/** @file Composition root of the command that lets the owner of the server back in. */

import { resetFromHost } from "./auth/index.ts";
import { systemClock } from "./shared/clock.ts";
import { loadConfig } from "./shared/config.ts";
import { SqliteStore } from "./store/index.ts";

const config = loadConfig(process.env, process.cwd());
const store = new SqliteStore(config.dataDir);
try {
  process.exitCode = resetFromHost(process.argv.slice(2), {
    store,
    clock: systemClock,
    address: config.publicUrl,
    write: (text) => process.stdout.write(text),
  });
} finally {
  store.close();
}
