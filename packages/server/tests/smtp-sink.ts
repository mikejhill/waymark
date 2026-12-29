/** @file A tiny SMTP server for tests: accepts every message and keeps it. */

import { createServer, type Server } from "node:net";

/** Listens on a free local port and records what it receives. */
export class SmtpSink {
  /** Raw messages, headers included. */
  readonly messages: string[] = [];
  /** Every recipient named, in order. */
  readonly recipients: string[] = [];
  /** Every command received. */
  readonly commands: string[] = [];
  readonly #server: Server;

  constructor() {
    this.#server = createServer((socket) => {
      let pending = "";
      let body: string | null = null;
      socket.setEncoding("utf8");
      socket.write("220 sink ready\r\n");
      socket.on("error", () => undefined);
      socket.on("data", (chunk: string) => {
        pending += chunk;
        for (
          let end = pending.indexOf("\r\n");
          end !== -1;
          end = pending.indexOf("\r\n")
        ) {
          const line = pending.slice(0, end);
          pending = pending.slice(end + 2);
          if (body === null) {
            socket.write(this.#reply(line));
            body = line.toUpperCase() === "DATA" ? "" : null;
          } else if (line === ".") {
            this.messages.push(body);
            body = null;
            socket.write("250 kept\r\n");
          } else {
            body += `${line}\n`;
          }
        }
      });
    });
  }

  /** Answer one command. */
  #reply(line: string): string {
    this.commands.push(line);
    const recipient = /^RCPT TO:<([^>]*)>/i.exec(line)?.[1];
    if (recipient !== undefined) {
      this.recipients.push(recipient);
    }
    switch (line.slice(0, 4).toUpperCase()) {
      case "DATA":
        return "354 go on\r\n";
      case "STAR":
        return "502 no encryption here\r\n";
      case "QUIT":
        return "221 bye\r\n";
      default:
        return "250 fine\r\n";
    }
  }

  /** Start, on a free port unless told which; returns the address to send through. */
  async listen(at = 0): Promise<string> {
    await new Promise<void>((resolve) => {
      this.#server.listen(at, "127.0.0.1", resolve);
    });
    const address = this.#server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    return `smtp://127.0.0.1:${String(port)}`;
  }

  /** Stop listening. */
  close(): void {
    this.#server.close();
  }
}
