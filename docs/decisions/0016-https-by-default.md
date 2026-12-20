# 0016. HTTPS by Default

Status: Accepted, 2026-12-20.

## Context

Waymark served plain HTTP and asked its owner to put a proxy in front. Until someone did, passwords
and tasks crossed the network in the open. Browsers also hold features back from such pages.

## Decision

- **The server speaks HTTPS from the first start**, in development as in production, with a
  self-signed certificate it makes and renews by itself.
- **Plain HTTP has to be asked for**, with `WAYMARK_PLAIN_HTTP=true`. Session cookies are `Secure`
  otherwise.
- **Each has its own port**: 8443 for HTTPS and 8080 for plain HTTP, unless the owner sets another.
- **The certificate is no authority**, and Waymark never adds it to a list of trusted ones.
- **The certificate is written with Node's own cryptography.** It has one fixed form, which the
  tests check with OpenSSL's parser and a real connection.

## Alternatives Considered

| Option                                   | Why not                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| HTTPS in development only                | The first real use would still be in the open                          |
| A local authority, as `mkcert` makes one | Whoever gets its key can pose as any site to the devices that trust it |
| The `openssl` program                    | Not on every system, and not in the container image                    |
| A certificate package                    | Sixteen packages and a global polyfill for one fixed certificate       |
| Answering plain HTTP with a redirect     | The first request, with its cookies and text, is already in the open   |

## Consequences

Browsers warn until a device trusts the certificate. A proxy that reached Waymark over plain HTTP
needs `WAYMARK_PLAIN_HTTP=true`. See [HTTPS](../https.md).
