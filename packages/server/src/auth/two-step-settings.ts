/** @file Turning two-step sign-in on and off. */

import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import type { Place } from "./place.ts";
import type { ProtectedSteps } from "./protected-steps.ts";
import type { SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";
import type { SignedIn } from "./signed-in.ts";
import type { TwoStep, TwoStepSetup } from "./two-step.ts";

/** What two step settings work with. */
export interface TwoStepSettingsDependencies {
  readonly store: SqliteStore;
  readonly sessions: Sessions;
  readonly log: SecurityLog;
  readonly twoStep: TwoStep;
  readonly steps: ProtectedSteps;
}

/** Changes whether an account asks for a code. */
export class TwoStepSettings {
  readonly #store: SqliteStore;
  readonly #sessions: Sessions;
  readonly #log: SecurityLog;
  readonly #twoStep: TwoStep;
  readonly #steps: ProtectedSteps;

  constructor({
    store,
    sessions,
    log,
    twoStep,
    steps,
  }: TwoStepSettingsDependencies) {
    this.#store = store;
    this.#sessions = sessions;
    this.#log = log;
    this.#twoStep = twoStep;
    this.#steps = steps;
  }

  /** Make a secret for an authenticator app, which `turnOnTwoStep` then puts to use. */
  start({ user, session }: SignedIn): TwoStepSetup {
    return this.#store.transaction(() => {
      this.#sessions.requireStillThere(session);
      return this.#twoStep.start(user.id, user.name);
    });
  }

  /** Ask for a code from now on; returns the recovery codes. */
  turnOn(signedIn: SignedIn, code: string, place: Place): string[] {
    return this.#steps.take(signedIn, "twoStepOn", place, () =>
      this.#twoStep.enable(signedIn.user.id, code),
    );
  }

  /** Replace the recovery codes; returns the new ones. */
  renewCodes(signedIn: SignedIn, place: Place): string[] {
    const { user } = signedIn;
    if (!this.#twoStep.status(user.id).on) {
      throw new HttpError(409, "conflict", "Two-step sign-in is off");
    }
    return this.#steps.take(signedIn, "codesMade", place, () =>
      this.#twoStep.renewCodes(user.id),
    );
  }

  /**
   * Stop asking for a code, for one's own account or, as the owner, for someone who lost theirs.
   * @throws HttpError when it is someone else's and the user is not the owner.
   */
  turnOff({ user, session }: SignedIn, userId: string, place: Place): void {
    if (userId !== user.id && !user.owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can do that for someone else",
      );
    }
    if (!this.#twoStep.status(userId).on) {
      throw new HttpError(409, "conflict", "Two-step sign-in is off already");
    }
    this.#log.noting(userId, "twoStepOff", place, () => {
      this.#sessions.requireStillThere(session);
      this.#twoStep.disable(userId);
    });
  }
}
