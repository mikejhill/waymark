# Security Policy

To protect your own account, see [account security](docs/security.md).

Report vulnerabilities privately through GitHub. Do not open a public issue, discussion, or pull request for a suspected vulnerability.

## Reporting a Vulnerability

1. Open the repository's [Security tab](https://github.com/mikejhill/waymark/security).
2. Select **Report a vulnerability**. This opens a private security advisory that only the maintainers can see.
3. Describe the issue, the affected version, the steps to reproduce it, and the impact you expect.

The project is maintained on a best-effort basis, with no guaranteed response time. The fix, the advisory, and the credit you want are coordinated in the private advisory before anything is published.

## Supported Versions

Waymark is in early development. Only the latest release receives security fixes.

## Scope

In scope: authentication and sessions, authorization between users of one instance, the sync API and its command validation, attachment upload and download, export and import, and anything that makes the server call out to a host the owner did not configure.

Out of scope: attacks that need shell access to the host or write access to the data directory, and vulnerabilities in the reverse proxy or container runtime you deploy behind.
