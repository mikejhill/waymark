/** @file Stands in for Home Assistant: a page with Waymark in a frame, and the proxy that says who is signed in. */

import {
  createServer,
  request,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from "node:http";

/** Home Assistant as Waymark sees it. */
export class FakeHomeAssistant {
  /** Where it shows Waymark. */
  static readonly path = "/api/hassio_ingress/e2e-token";
  /** What it calls Waymark, in the addresses of its own pages. */
  static readonly app = "e2e_waymark";
  /** The cookie its own page sets, without which nothing gets to Waymark. */
  static readonly cookie = "ingress_session=e2e";

  readonly #waymarkPort: number;

  constructor(waymarkPort: number) {
    this.#waymarkPort = waymarkPort;
  }

  /** Answer requests on a port. */
  listen(port: number): void {
    createServer((incoming, answer) => {
      const url = incoming.url ?? "/";
      if (url.startsWith(`${FakeHomeAssistant.path}/`)) {
        if (
          !(incoming.headers.cookie ?? "").includes(FakeHomeAssistant.cookie)
        ) {
          answer
            .writeHead(401, { "content-type": "text/plain" })
            .end("401: Unauthorized");
          return;
        }
        this.#pass(incoming, answer, url.slice(FakeHomeAssistant.path.length));
      } else if (url === "/sw.js") {
        answer
          .writeHead(200, { "content-type": "text/javascript" })
          .end("// Home Assistant's own");
      } else if (url === "/auth/token") {
        answer
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ ["access_token"]: "e2e-access" }));
      } else if (
        url === "/" ||
        url.startsWith(`/app/${FakeHomeAssistant.app}`)
      ) {
        answer
          .writeHead(200, {
            "content-type": "text/html",
            "set-cookie": `${FakeHomeAssistant.cookie}; Path=/api/hassio_ingress/; SameSite=Strict`,
          })
          .end(
            `<!doctype html><title>Home Assistant</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%}</style><iframe title="Waymark" src="${FakeHomeAssistant.path}/"></iframe>`,
          );
      } else if (url === "/favicon.ico") {
        answer.writeHead(204).end();
      } else {
        // What asks for Waymark's files here has forgotten the path.
        answer.writeHead(404).end("Not Waymark's");
      }
    }).listen(port, "127.0.0.1");
  }

  /** The person's id, from a cookie that stands for being signed in. */
  static #personOf({ headers }: IncomingMessage): string {
    return /(?:^|; )ha_user=(\w+)/.exec(headers.cookie ?? "")?.[1] ?? "mika";
  }

  /** Pass a request on to Waymark, and its answer back. */
  #pass(incoming: IncomingMessage, answer: ServerResponse, path: string): void {
    const person = FakeHomeAssistant.#personOf(incoming);
    const headers: OutgoingHttpHeaders = {
      ...incoming.headers,
      "x-ingress-path": FakeHomeAssistant.path,
      "x-remote-user-id": `id-${person}`,
      "x-remote-user-name": person,
      "x-remote-user-display-name": `${person.charAt(0).toUpperCase()}${person.slice(1)}`,
      "x-forwarded-for": "192.168.1.20, 172.30.32.1",
    };
    const outgoing = request(
      {
        host: "127.0.0.1",
        port: this.#waymarkPort,
        method: incoming.method,
        path,
        headers,
      },
      (response) => {
        answer.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(answer);
      },
    );
    outgoing.on("error", () => {
      answer.writeHead(502).end();
    });
    incoming.pipe(outgoing);
  }
}
