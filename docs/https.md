# HTTPS

Waymark serves HTTPS from the first start. It never answers in plain HTTP unless
`WAYMARK_PLAIN_HTTP=true` is set.

## The Certificate Waymark Makes

Without further settings, Waymark makes its own certificate in the `tls` folder of the data
directory and renews it a month before it runs out. It names `localhost`, `127.0.0.1`, `::1`, and
the computer's name. Add what else people type to reach Waymark:

```text
WAYMARK_TLS_NAMES=tasks.home.arpa,192.168.1.20
```

A new certificate has to be trusted again: on each device, by the command line client, and by a
proxy, if you did that. There is
one when you add a name, when the old one is a month from its end after a little over two years, and
when the `tls` folder is gone. The server's log says so.

No browser knows this certificate, so it warns before the first visit. The connection is
encrypted either way, but until a device trusts the certificate, its browser refuses push
reminders and opening Waymark while offline.

## Trust It on a Device

Copy `tls/waymark.crt` to the device, from a container with
`docker cp waymark:/data/tls/waymark.crt .`. Never copy `waymark.key`. Then, on Windows:

```powershell
Import-Certificate -FilePath .\waymark.crt -CertStoreLocation Cert:\CurrentUser\Root
```

On macOS:

```sh
security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db waymark.crt
```

On Linux, for Chrome and Chromium, in the folder `~/.pki/nssdb` if there is one:

```sh
DB=$HOME/.pki/nssdb; [ -d "$DB" ] || DB=$HOME/.local/share/pki/nssdb
certutil -d "sql:$DB" -A -t "P,," -n Waymark -i waymark.crt
```

Restart the browser after that. Firefox has its own list: open the page and accept the warning.

The certificate is no authority: whoever holds its key can pose as the names in it, and as
nothing else. Waymark leaves the list of trusted certificates to you, and asks browsers to
insist on HTTPS (HSTS) only with a certificate of your own, because that would bind every other
site on the same host name as well.

## Trust It in the Command Line Client

The [command line client](https://github.com/mikejhill/codapact-waymark) does not need the
certificate on the device's list. The first time it meets the certificate, it shows the
certificate's fingerprint and asks whether to accept it. It is then accepted for that address and
by that client only.

Compare it with the `fingerprint` that Waymark writes to its log when it starts, or read it from
the certificate on the server:

```sh
openssl x509 -in tls/waymark.crt -noout -fingerprint -sha256
```

Where nobody can answer, as in a scheduled script, the command fails until you accept the
certificate yourself. Name the port too. A server on your own network has to be allowed first:

```sh
uvx codapact-waymark trust allow-private https://tasks.home.arpa:8443
uvx codapact-waymark trust add tasks.home.arpa:8443 FINGERPRINT
```

After Waymark makes a new certificate, the client refuses it, so scripts stop at that point. Have it
forget the old one, and it asks about the new one:

```sh
uvx codapact-waymark trust remove tasks.home.arpa:8443
uvx codapact-waymark doctor
```

## Your Own Certificate

Name the files, with the whole chain in the first. Waymark takes up a renewed
certificate within a minute, and keeps the old one while the files do not fit together.

```text
WAYMARK_TLS_CERT=/certs/fullchain.pem
WAYMARK_TLS_KEY=/certs/privkey.pem
```

## Behind a Reverse Proxy

The proxy can talk to Waymark over HTTPS and trust `tls/waymark.crt`. If both are on one machine
or on a network of their own, plain HTTP between them is fine too:

```text
WAYMARK_PLAIN_HTTP=true
WAYMARK_SECURE_COOKIES=true
WAYMARK_BEHIND_PROXY=true
```

Waymark then listens on port 8080 instead of 8443. Only the proxy may reach it: publish the port as `-p 127.0.0.1:8080:8080`.

## Coming From Waymark 0.11

The port for HTTPS is now 8443 unless `WAYMARK_PORT` sets another. Either keep the old address with
`WAYMARK_PORT=8080`, or move to the new one:

1. Before you update, open Waymark on each device and wait until it says Synced. To a browser, the
   same name with another port is a different site, and what a device has not sent stays behind.
2. Where a device shows reminders, turn them off in Settings > Notifications. The old address would
   go on showing them, even after you sign out of the new one.
3. Take `WAYMARK_PORT=8080` out of your settings, if it is there, publish a container's port as
   `-p 8443:8443`, and change the port in `WAYMARK_PUBLIC_URL` if you set that.
4. Update, open the new address, sign in again, and turn reminders back on.

Behind a proxy with `WAYMARK_PLAIN_HTTP=true`, nothing changes: that port is still 8080.

## Coming From Plain HTTP

Waymark up to 0.10 served plain HTTP on port 8080. To a browser, `https://` is a different site than
`http://`:

1. Before you update, open Waymark on each device and wait until it says Synced. What a device has
   not sent stays behind with the old address.
2. If a proxy passes requests on, set what is listed [above](#behind-a-reverse-proxy) and keep its
   port. People keep their address, and you are done.
3. Otherwise take `WAYMARK_PORT=8080` out of your settings, if it is there, and publish a container's
   port as `-p 8443:8443`.
4. Update, open the `https://` address, and sign in again.

A page still open at the old address, or one that opens there without a connection, no longer reaches
the server. If it holds unsent changes, start Waymark once with `WAYMARK_PLAIN_HTTP=true`, on port 8080 as before, let the
page sync, and start Waymark without it again. Leave out `WAYMARK_TLS_CERT` and `WAYMARK_TLS_KEY`
for that time. With a certificate of your own, do it before that browser opens the `https://` address:
from then on, it uses nothing but HTTPS for that host.

## Development

`pnpm dev` and the web app's dev server share one certificate, in `packages/server/data/tls`.
Nothing has to be set up. The web app's dev server reads it when it starts, so restart that after a
new certificate.
