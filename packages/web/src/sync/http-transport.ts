/** @file The Transport over HTTP: every part of the API, for one tab. */

import { AccountCalls } from "./account-calls.ts";
import { AssistCalls } from "./assist-calls.ts";
import { DataCalls } from "./data-calls.ts";
import { HttpClient } from "./http-client.ts";
import { IntegrationCalls } from "./integration-calls.ts";
import { PeopleCalls } from "./people-calls.ts";
import type { Transport } from "./ports.ts";
import { PushCalls } from "./push-calls.ts";
import { SignInCalls } from "./sign-in-calls.ts";
import { SyncCalls } from "./sync-calls.ts";

/** Calls the Waymark API with fetch; its parts speak for the same person. */
export class HttpTransport implements Transport {
  readonly signIn: SignInCalls;
  readonly sync: SyncCalls;
  readonly account: AccountCalls;
  readonly people: PeopleCalls;
  readonly push: PushCalls;
  readonly integrations: IntegrationCalls;
  readonly assist: AssistCalls;
  readonly data: DataCalls;

  /** Call the API under a path; `renew` is for what is in front of it, as HttpClient says. */
  constructor(base = "", renew: (() => Promise<boolean>) | null = null) {
    const client = new HttpClient(base, renew);
    this.signIn = new SignInCalls(client);
    this.sync = new SyncCalls(client);
    this.account = new AccountCalls(client);
    this.people = new PeopleCalls(client);
    this.push = new PushCalls(client);
    this.integrations = new IntegrationCalls(client);
    this.assist = new AssistCalls(client);
    this.data = new DataCalls(client);
  }
}
