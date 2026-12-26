/** @file A message on its way out, and what posts it. */

/** A message on its way out. */
export interface WebhookMessage {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** Whether the address may be on the server's own network. */
  readonly local: boolean;
}

/** Posts messages. */
export interface WebhookSender {
  /** Post a message; returns the HTTP status, or throws when there was no answer. */
  send(message: WebhookMessage): Promise<number>;
}
