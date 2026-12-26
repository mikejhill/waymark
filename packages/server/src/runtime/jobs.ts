/** @file What a running server does by itself, over and over. */

import type { Logger } from "../shared/logger.ts";
import { LastingProblem } from "./lasting-problem.ts";
import type { Services } from "./services.ts";

/** Runs the timed jobs of a server. */
export class Jobs {
  static readonly #secondMs = 1000;
  static readonly #minuteMs = 60 * Jobs.#secondMs;
  static readonly #hourMs = 60 * Jobs.#minuteMs;

  readonly #services: Services;
  readonly #logger: Logger;
  readonly #mailbox: LastingProblem;
  readonly #timers: NodeJS.Timeout[] = [];

  constructor(services: Services, logger: Logger) {
    this.#services = services;
    this.#logger = logger;
    this.#mailbox = new LastingProblem(logger, "Could not read the mailbox");
  }

  /** Do each job now, and then again and again. */
  start(): void {
    this.#every(10 * Jobs.#secondMs, async () => this.#sendWebhooks());
    this.#every(6 * Jobs.#hourMs, async () => this.#cleanUp());
    this.#every(Jobs.#hourMs, async () => this.#backUp());
    this.#every(5 * Jobs.#secondMs, () => {
      this.#remind();
    });
    if (this.#services.inbound.configured) {
      this.#every(Jobs.#minuteMs, async () => this.#readMailbox());
    }
  }

  /** Start no job any more. */
  stop(): void {
    for (const timer of this.#timers.splice(0)) {
      clearInterval(timer);
    }
  }

  /** Do a job now, and after every `ms` milliseconds, without keeping the process alive for it. */
  #every(ms: number, job: () => Promise<void> | void): void {
    const run = (): void => {
      void job();
    };
    run();
    this.#timers.push(setInterval(run, ms).unref());
  }

  /** Send webhook messages that are due another try. */
  async #sendWebhooks(): Promise<void> {
    try {
      await this.#services.webhooks.deliveries.flush();
    } catch (error: unknown) {
      this.#logger.failed("Could not send webhooks", error);
    }
  }

  /** Remove what is no longer needed. What fails is tried again later, and never stops the server. */
  async #cleanUp(): Promise<void> {
    const { auth, reminders, workspace, files } = this.#services;
    try {
      auth.cleanUp();
      reminders.removeOld();
      this.#logCount(
        "Purged expired trash",
        "purged",
        workspace.upkeep.purgeExpiredTrash(),
      );
      this.#logCount(
        "Forgot old changes",
        "forgotten",
        workspace.upkeep.forgetOldChanges(),
      );
      const removed = await files.removeUnused(
        workspace.attachments.idsInUse(),
      );
      this.#logCount("Removed unused files", "removed", removed);
    } catch (error: unknown) {
      this.#logger.failed("Could not clean up", error);
    }
  }

  /** Log how many things went, if any did. */
  #logCount(message: string, field: string, count: number): void {
    if (count > 0) {
      this.#logger.log("info", message, { [field]: count });
    }
  }

  /** Make the daily backup when it is due. */
  async #backUp(): Promise<void> {
    try {
      const backup = await this.#services.backups.check();
      if (backup !== null) {
        this.#logger.log("info", "Made a backup", { name: backup.name });
      }
    } catch (error: unknown) {
      this.#logger.failed("Could not make a backup", error);
    }
  }

  /** Send the reminders that are due. */
  #remind(): void {
    try {
      this.#services.reminders.check();
    } catch (error: unknown) {
      this.#logger.failed("Could not check reminders", error);
    }
  }

  /** Read new email. */
  async #readMailbox(): Promise<void> {
    try {
      await this.#services.inbound.check();
      this.#mailbox.over();
    } catch (error: unknown) {
      this.#mailbox.happened(error);
    }
  }
}
