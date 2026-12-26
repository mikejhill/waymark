#!/usr/bin/env node
/** @file Composition root of the command that lets the owner of the server back in. */

import { HostReset } from "./auth/index.ts";
import { SystemClock } from "./shared/clock.ts";
import { ConfigReader } from "./shared/config.ts";
import { SqliteStore } from "./store/index.ts";

/** The command's own program. */
class ResetPassword {
  /** Run the command with the arguments it was given. */
  static run(): void {
    const config = ConfigReader.read(process.env, process.cwd());
    const store = new SqliteStore(config.dataDir);
    try {
      process.exitCode = HostReset.run(process.argv.slice(2), {
        store,
        clock: new SystemClock(),
        address: config.publicUrl,
        write: (text) => process.stdout.write(text),
      });
    } finally {
      store.close();
    }
  }
}

ResetPassword.run();
