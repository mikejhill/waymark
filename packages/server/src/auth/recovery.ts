/** @file Getting back into an account, and what makes that possible. */

import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import type { PasswordResets } from "./password-resets.ts";
import type { Place } from "./place.ts";
import type { RecoveryAddresses } from "./recovery-addresses.ts";
import type { Sessions } from "./sessions.ts";
import type { SignIns } from "./sign-ins.ts";
import type { SignedIn } from "./signed-in.ts";

/** What recovery work with. */
export interface RecoveryDependencies {
  readonly store: SqliteStore;
  readonly sessions: Sessions;
  readonly resets: PasswordResets;
  readonly addresses: RecoveryAddresses;
  readonly signIns: SignIns;
}

/** Offers the ways back into an account. */
export class Recovery {
  readonly #store: SqliteStore;
  readonly #sessions: Sessions;
  readonly #resets: PasswordResets;
  readonly #addresses: RecoveryAddresses;
  readonly #signIns: SignIns;

  constructor({
    store,
    sessions,
    resets,
    addresses,
    signIns,
  }: RecoveryDependencies) {
    this.#store = store;
    this.#sessions = sessions;
    this.#resets = resets;
    this.#addresses = addresses;
    this.#signIns = signIns;
  }

  /** Whether people can get a link that sets a new password by email. */
  get byEmail(): boolean {
    return this.#resets.byEmail;
  }

  /** Email a link that sets a new password, if the name has an address for it; does not tell. */
  ask(name: string, place: Place): void {
    this.#resets.ask(name, place);
  }

  /**
   * The name of the account whose password a link sets.
   * @throws HttpError when the link was used or is over.
   */
  nameFor(token: string): string {
    return this.#resets.whose(token).name;
  }

  /**
   * Set a new password with a link. Signing in with it is up to the person, code and all.
   * @throws HttpError when the link is over or the password is not acceptable.
   */
  async setPassword(
    token: string,
    password: string,
    place: Place,
  ): Promise<void> {
    const { name } = await this.#resets.use(token, password, place);
    this.#signIns.forgive(name, place);
  }

  /**
   * As the owner, make a link that sets a new password for someone else.
   * @returns Its secret, which cannot be read back later.
   * @throws HttpError when the user is not the owner, or names themselves or nobody.
   */
  makeLink(
    { user, session }: SignedIn,
    personId: string,
    place: Place,
  ): string {
    if (!user.owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can do that for someone else",
      );
    }
    if (personId === user.id) {
      throw new HttpError(
        400,
        "badRequest",
        "Change your own password under Security",
      );
    }
    if (this.#store.users.find({ id: personId }) === null) {
      throw new HttpError(404, "notFound", "No such person");
    }
    return this.#resets.make(personId, place, {
      before: () => {
        this.#sessions.requireStillThere(session);
      },
    });
  }

  /** Send a code to an address that is to get links that set a new password. */
  proposeEmail({ session }: SignedIn, address: string): Promise<void> {
    return this.#addresses.propose(session, address);
  }

  /** Take that code; returns the address, which is in use from now on. */
  acceptEmail({ session }: SignedIn, code: string, place: Place): string {
    return this.#addresses.accept(session, code, place);
  }

  /** Send no more links by email. */
  removeEmail({ session }: SignedIn, place: Place): void {
    this.#addresses.forget(session, place);
  }
}
