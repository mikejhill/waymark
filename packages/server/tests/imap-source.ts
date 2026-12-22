/** @file A tiny IMAP server for tests: one read-only folder, whose messages come from the test. */

import { createServer, type Server, type Socket } from "node:net";

/** Serves messages over IMAP; the first has number 1. */
export class ImapSource {
  validity = 7;
  /** The size to claim for every message; its real one when null. */
  size: number | null = null;
  /** Whether several messages come newest first. */
  isReversed = false;
  /** Every command received, without its tag. */
  readonly commands: string[] = [];
  readonly #messages: () => readonly string[];
  readonly #server: Server;

  /**
   * Create the server.
   * @param messages - The raw messages there are now, with CRLF line ends, oldest first.
   */
  constructor(messages: () => readonly string[]) {
    this.#messages = messages;
    this.#server = createServer((socket) => {
      let pending = "";
      socket.setEncoding("utf8");
      socket.on("error", () => undefined);
      socket.write("* OK source ready\r\n");
      socket.on("data", (chunk: string) => {
        pending += chunk;
        for (
          let end = pending.indexOf("\r\n");
          end !== -1;
          end = pending.indexOf("\r\n")
        ) {
          this.#answer(socket, pending.slice(0, end));
          pending = pending.slice(end + 2);
        }
      });
    });
  }

  /** Answer one command. */
  #answer(socket: Socket, line: string): void {
    const space = line.indexOf(" ");
    const tag = line.slice(0, space);
    const command = line.slice(space + 1);
    this.commands.push(command);
    const [verb = "", next = ""] = command.toUpperCase().split(" ");
    if (verb === "LOGIN" && !command.includes("secret")) {
      socket.write(`${tag} NO [AUTHENTICATIONFAILED] wrong password\r\n`);
      return;
    }
    socket.write(this.#data(verb === "UID" ? next : verb, command));
    socket.write(`${tag} OK done\r\n`);
  }

  /** The untagged part of an answer. */
  #data(verb: string, command: string): string {
    const messages = this.#messages();
    switch (verb) {
      case "CAPABILITY":
        return "* CAPABILITY IMAP4rev1\r\n";
      case "LIST":
        return '* LIST () "/" INBOX\r\n';
      case "EXAMINE":
        return [
          "* FLAGS (\\Seen)",
          `* ${String(messages.length)} EXISTS`,
          `* OK [UIDVALIDITY ${String(this.validity)}] ok`,
          `* OK [UIDNEXT ${String(messages.length + 1)}] ok`,
          "",
        ].join("\r\n");
      case "FETCH":
        return this.#fetch(messages, command);
      default:
        return "";
    }
  }

  /** Messages in a range such as `3:*`, which always includes the last one. */
  #fetch(messages: readonly string[], command: string): string {
    const [, first = "1", star] = /FETCH (\d+)(:\*)?/i.exec(command) ?? [];
    const from = Math.min(Number(first), messages.length);
    const to = star === undefined ? from : messages.length;
    const wanted = messages
      .map((message, index) => ({ message, uid: index + 1 }))
      .filter(({ uid }) => uid >= from && uid <= to);
    return (this.isReversed ? wanted.reverse() : wanted)
      .map(({ message, uid }) => {
        const header = /BODY\.PEEK\[(HEADER[^\]]*)\]/i.exec(command)?.[1];
        const section = header ?? "";
        const body =
          header === undefined
            ? message
            : message.slice(0, message.indexOf("\r\n\r\n") + 4);
        const size = String(this.size ?? Buffer.byteLength(message));
        const length = String(Buffer.byteLength(body));
        return `* ${String(uid)} FETCH (UID ${String(uid)} RFC822.SIZE ${size} BODY[${section}] {${length}}\r\n${body})\r\n`;
      })
      .join("");
  }

  /** Start; returns the address to read from. */
  async listen(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.#server.listen(0, "127.0.0.1", resolve);
    });
    const address = this.#server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    return `imap://tasks%40example.com:secret@127.0.0.1:${String(port)}`;
  }

  /** Stop listening. */
  close(): void {
    this.#server.close();
  }
}
