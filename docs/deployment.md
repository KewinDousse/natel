# Deploying Natel

Natel needs an existing CardDAV server. For a local first run, follow the
[README's compose example](../README.md#run-it). For access from another
machine, serve Natel over HTTPS and keep its HTTP port reachable only by your
reverse proxy. A Docker-published port can bypass ufw or firewalld rules: bind a
local-only port to `127.0.0.1`, or use a private Docker network for the proxy. Credentials also travel from Natel to the CardDAV server: use HTTPS
there unless that connection stays on a trusted local container network.

The examples below use the published image, which listens on port 8080.

## Published images

`ghcr.io/kewindousse/natel` is built for linux/amd64 and linux/arm64, with
an `X.Y.Z` tag for each release, `X.Y` for the newest patch of each minor
version, and `latest` for the most recently published release.
Use an explicit `X.Y.Z` tag for a repeatable installation. Each release
carries a provenance attestation, which checks that the image came from
this repository's CI:

```sh
gh attestation verify oci://ghcr.io/kewindousse/natel:X.Y.Z --owner KewinDousse
```

## Update checks

`NATEL_UPDATE_CHECKS` defaults to `true`. Set it to `false` to disable all
release checks before starting Natel; restart Natel after changing it.
Development, preview and demo builds perform no external release checks.

When a signed-in user opens the app, Natel can fetch
`https://demo.natel.app/version.json`. Your Natel server shares an in-memory
result for 24 hours across users and tabs. Failed attempts count toward this
interval too. No checks run while the app is unused. Restarting Natel clears the
cache, so the next use can check again.

The request contains no contacts, credentials, visitor IP addresses, installed
version or instance identifier. Whoever serves that address receives your server's
public outbound IP address: natel.app's [privacy page](https://natel.app/privacy/)
says what is kept. The browser only contacts the Natel instance.
A failed check never blocks contact loading or editing; it does not establish that
the installation is up to date. The check has a five-second timeout, follows no
redirects and accepts only a small release manifest from the fixed address.

The settings show whether checks are enabled. A newer stable release can display
a dismissible notice; see [update notifications](user-guide.md#update-notifications).
The application does not install updates itself.

### Manual release checks

Manual checks from settings bypass the daily cache, with one attempt per minute
across the instance, including failures.

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `CARDDAV_URL` | (required) | Origin of your CardDAV server, `scheme://host[:port]`, no path. Natel sends your password to it with every request: use `https://` unless it runs on the same machine, such as a service of the same Compose file (`http://baikal`, reached from inside the container). Natel starts without it, but the sign-in then reports that the server can't be reached. |
| `SITE_ADDRESS` | `http://` | What Caddy serves. Set it to your domain (`contacts.example.com`) and Caddy gets and renews the certificate itself, on the ports of `NATEL_HTTP_PORT` and `NATEL_HTTPS_PORT`. With the image, publish the host's ports 80 and 443 to the container's 8080 and 8443 (`"80:8080"`, `"443:8443"`) and keep `/data` in a volume. |
| `NATEL_HTTP_PORT`, `NATEL_HTTPS_PORT` | 80, 443; 8080, 8443 in the image | The ports Caddy uses for HTTP and HTTPS when `SITE_ADDRESS` names none. |
| `NATEL_BIND` | (all interfaces) | The interface Caddy listens on. Behind a reverse proxy on the same machine, `127.0.0.1`, so Natel can't be reached around the proxy in plain HTTP. A host in `SITE_ADDRESS` doesn't do that: Caddy still listens everywhere and only matches the `Host` header, which the client chooses. |
| `NATEL_TRUSTED_PROXIES` | (none) | The reverse proxies in front of Natel, as addresses or ranges separated by spaces (`172.16.0.0/12`), or `private_ranges` if nothing on those networks reaches Natel directly. The CardDAV server then sees each client's own address instead of the proxy's (see below). Only list your proxies: an address listed here can claim to be any client. |
| `NATEL_HTTPS_ONLY_COOKIE` | `false` | Set it to `true` for HTTPS access: see [HTTPS session cookies](#https-session-cookies). |
| `NATEL_UPDATE_CHECKS` | `true` | Set it to `false` to turn off every release check: see [Update checks](#update-checks). |
| `NATEL_AUTH_MODE`, `NATEL_SSO_*` | `carddav` | How users sign in: see [Sign-in from an SSO proxy](#sign-in-from-an-sso-proxy). |
| `NATEL_ROOT` | `/usr/share/caddy` | The folder holding the contents of `dist/`, and nothing else. The image already has them there. |
| `NATEL_ADMIN` | (off) | Caddy's admin API, which reconfigures Caddy without authentication, for anyone on the machine. Leave it off: nothing in Natel needs it. Only an unset variable or `off` keeps it off; an empty value turns it on at `localhost:2019`. |
| `NATEL_SESSION_ADDR` | `127.0.0.1:2020` | Where `natel-session`, which holds sign-in sessions, listens for Caddy: a loopback address and a port. Change the port only if another service in the same network namespace uses it, as in [Host network, sidecars and pods](#host-network-sidecars-and-pods). |
| `NATEL_HEALTH_PORT` | `2021` | The port on `127.0.0.1` where Caddy answers the image's healthcheck with an empty response. Change it only if another service in the same network namespace uses it, as in [Host network, sidecars and pods](#host-network-sidecars-and-pods). |

The container runs as an unprivileged user, UID 10001. A new named volume on
`/data` needs nothing; a host directory mounted there must belong to that
user (`chown -R 10001:10001`).

### What 1.x keeps

From 1.0.0 on, an install keeps working across 1.x releases without changing
its configuration (ADR 083). That covers:

- the settings this page documents;
- the image's ports, 8080 and 8443, its `/data` and its UID;
- `import natel.caddy` in a [Caddy that serves other
  sites](bare-metal.md#in-a-caddy-that-serves-other-sites);
- without Docker, Natel's own `Caddyfile` and `natel.caddy`, unedited and both
  replaced at each update.

It leaves out any other variable the code reads, the global options of a
Caddy that serves other sites, the versions of Caddy, Go and Node an install
without Docker needs, and the
[Xandikos example](#protecting-xandikos-with-a-password).

### HTTPS session cookies

`NATEL_HTTPS_ONLY_COOKIE` defaults to `false`. Set it to `true` whenever
users reach Natel over HTTPS, including when Caddy serves HTTPS directly.
Restart Natel after changing it. Development, preview and demo builds do
not use this setting.

With it enabled, sign-in always issues the secure `__Host-` session cookie,
and requests refuse the plain session cookie. A sibling subdomain cannot
plant a `__Host-` cookie, even if a client bypasses the TLS proxy or Natel
does not detect HTTPS. Browsers cannot sign in over plain HTTP outside
`localhost` with this setting enabled. Leave it unset or `false` for HTTP
installations; cookie selection then follows the detected protocol. If the
browser refuses the cookie, the server-side session stays in memory until
it expires.

### Password guessing

Natel adds no protection against password guessing: every sign-in attempt
goes to the CardDAV server, which accepts or refuses it. Use strong
passwords. For the server, or a fail2ban reading its logs, to block an
attacker, it needs the client's address. Behind a reverse proxy, set
`NATEL_TRUSTED_PROXIES`; then have the web server in front of Baïkal read
`X-Forwarded-For` from Natel, with nginx for example:

```nginx
set_real_ip_from 172.20.0.5;   # Natel
set_real_ip_from 172.20.0.2;   # the reverse proxy in front of Natel
real_ip_header X-Forwarded-For;
real_ip_recursive on;
```

List those two exact addresses (pin them in your Compose file, or give the
network a subnet only they share), never a whole range: any address
`set_real_ip_from` covers can claim to be any client, and so dodge a ban or
get someone else banned. With Apache, `RemoteIPHeader X-Forwarded-For` and one
`RemoteIPInternalProxy` line per address do the same.

### Finding your address books

Natel looks for the server's address books under `/.well-known/carddav`, then
at the root of `CARDDAV_URL`, then under `/dav.php/`. Baïkal at the root of its
domain is found without any setup. Baïkal under a path
(`https://example.com/baikal/html/`, with `CARDDAV_URL=https://example.com`)
needs the `.well-known` redirect on that origin, for example with nginx:

```nginx
location = /.well-known/carddav {
    return 301 /baikal/html/dav.php;
}
```

### Protecting Xandikos with a password

Xandikos checks no password on its own by default. Pointed straight at it,
Natel opens a session whatever password is typed, so anyone who reaches Natel
reaches the contacts. Put an authenticating proxy between them, and point
`CARDDAV_URL` at the proxy.

[`tests/e2e/xandikos.Caddyfile`](../tests/e2e/xandikos.Caddyfile) is the Caddy
site the end-to-end suite runs Xandikos behind, in its port form. Run it with
the official Caddy image, mounted at `/etc/caddy/Caddyfile`, with the socket's
folder shared. It is an example, which a release may change: keep your own
copy. It reads these variables:

| Variable                 | Value                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `XANDIKOS_SITE`          | The site's domain, for which Caddy obtains an HTTPS certificate: keep its `/data`. Or a port (`:8080`), in plain HTTP, when Natel reaches Caddy on a private container network, as in the suite. |
| `XANDIKOS_USER`          | The CardDAV username                                                                                      |
| `XANDIKOS_PASSWORD_HASH` | The output of `caddy hash-password`. In a `compose.yaml`, write each `$` as `$$`.                         |
| `XANDIKOS_UPSTREAM`      | Where Xandikos listens: `unix//run/xandikos/xandikos.sock`, or `host:port` on a private network           |

Start Xandikos with that username as its principal. `--defaults` creates the
address book Natel needs:

```sh
xandikos serve --directory /var/lib/xandikos --defaults \
  --current-user-principal /alice/ \
  --listen-address /run/xandikos/xandikos.sock
```

The socket's folder must exist, and Caddy's user must be able to write to the
socket (see Xandikos's `--socket-mode` and `--socket-group`). For a private
network, set `--listen-address` and `--port` instead.

Keep Xandikos reachable only through Caddy, with no published port. The site
holds a single account.

### Behind a reverse proxy

Natel listens on port 8080 in the container; the proxy terminates HTTPS and
forwards everything, the session cookie included. Set
`NATEL_HTTPS_ONLY_COOKIE: "true"` in Natel's environment for all the proxy
examples below. Set `NATEL_TRUSTED_PROXIES` to the proxy's address too, so
Natel receives the client's address and protocol.

**Traefik**, with Docker labels. `websecure` and `letsencrypt` stand for the
entrypoint and certificate resolver of your Traefik configuration, and the
container must share a network with Traefik:

```yaml
services:
  natel:
    image: ghcr.io/kewindousse/natel:0.9.0
    environment:
      CARDDAV_URL: https://dav.example.com
      # Only Traefik reaches Natel, on their shared network: no port is published.
      NATEL_TRUSTED_PROXIES: private_ranges
      NATEL_HTTPS_ONLY_COOKIE: "true"
    labels:
      - traefik.enable=true
      - traefik.http.routers.natel.rule=Host(`contacts.example.com`)
      - traefik.http.routers.natel.entrypoints=websecure
      - traefik.http.routers.natel.tls.certresolver=letsencrypt
      - traefik.http.services.natel.loadbalancer.server.port=8080
```

**SWAG**, in `/config/nginx/proxy-confs/natel.subdomain.conf`, with the
container named `natel` on SWAG's network and `contacts` in SWAG's
`SUBDOMAINS` (or a wildcard certificate):

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name contacts.*;
    include /config/nginx/ssl.conf;
    client_max_body_size 0;

    location / {
        include /config/nginx/proxy.conf;
        include /config/nginx/resolver.conf;
        set $upstream_app natel;
        set $upstream_port 8080;
        set $upstream_proto http;
        proxy_pass $upstream_proto://$upstream_app:$upstream_port;
    }
}
```

**Nginx Proxy Manager**: add a proxy host for your domain with scheme `http`,
forward hostname `natel` (the container, on the same Docker network) and port
`8080`. In the SSL tab, request a certificate and turn on "Force SSL".

### Sign-in from an SSO proxy

Behind a proxy that signs users in, such as Authentik, Authelia or
oauth2-proxy, Natel can take the user from the header the proxy sets
instead of asking for a password (ADR 071). `NATEL_AUTH_MODE` chooses:

- `carddav`, the default: the sign-in form only, where users type their
  CardDAV server's username and password. Natel refuses to start if a
  `NATEL_SSO_*` variable is set to a value.
- `sso`: the header only. A user the accounts file doesn't list sees that
  no address book is set up for them.
- `mixed`: the header for the users the accounts file lists, the form for
  everyone else.

| Variable | |
| --- | --- |
| `NATEL_SSO_HEADER` | The header naming the user, such as `X-authentik-username`. |
| `NATEL_SSO_ACCOUNTS_FILE` | A JSON file mapping each SSO user name, matched exactly, to a CardDAV account. |
| `NATEL_SSO_PROXIES` | The proxies' own addresses, or ranges only they use, separated by spaces. `private_ranges` and catch-all ranges are refused. |
| `NATEL_SSO_PROXY_SECRET` | At least 32 random characters (`openssl rand -hex 32`), which the proxy sends as `Natel-Sso-Proxy-Secret` on every request. |
| `NATEL_SSO_ALLOW_PROXY_WITHOUT_SECRET` | `true` to run without the secret: see [Without the proxy's secret](#without-the-proxys-secret). |
| `NATEL_SSO_LOGOUT_URL` | The provider's sign-out page. Without it, a user the proxy signed in has no sign-out button, since the proxy would sign them straight back in. |

Natel reads the header only from a request carrying the secret, when one is
set, from an address in `NATEL_SSO_PROXIES`, and removes both before the
CardDAV server. Every one of those variables is required except the last
two, and the secret when the setting is true, along with
`NATEL_HTTPS_ONLY_COOKIE=true`. Natel refuses to start on any other
`NATEL_SSO_*` variable set to a value. The proxy must replace any header of
that name a client sends, or a client picks its user.

```json
{
  "ada": { "username": "ada", "password": "ada’s CardDAV password" },
  "grace": { "username": "family", "password": "the shared account's password" }
}
```

The file holds every mapped password: mount it read-only, readable only by
UID 10001. Natel reads it at startup, so a change takes a restart. Several
SSO users may share one account. When the proxy names another user, the
session ends and the page reloads on theirs.

With Traefik and Authentik's outpost, pin Traefik's address on the network
it shares with Natel and list it:

```yaml
services:
  traefik:
    networks:
      proxy:
        ipv4_address: 172.20.0.2
  natel:
    networks: [proxy]
    environment:
      NATEL_AUTH_MODE: sso
      NATEL_SSO_HEADER: X-authentik-username
      NATEL_SSO_ACCOUNTS_FILE: /run/secrets/natel-accounts.json
      NATEL_SSO_PROXIES: 172.20.0.2
      NATEL_SSO_PROXY_SECRET: ${NATEL_SSO_PROXY_SECRET}
      NATEL_SSO_LOGOUT_URL: https://contacts.example.com/outpost.goauthentik.io/sign_out
      NATEL_HTTPS_ONLY_COOKIE: "true"
    volumes:
      - ./natel-accounts.json:/run/secrets/natel-accounts.json:ro
    labels:
      - traefik.http.routers.natel.middlewares=authentik@docker,natel-sso@docker
      - traefik.http.middlewares.natel-sso.headers.customrequestheaders.Natel-Sso-Proxy-Secret=${NATEL_SSO_PROXY_SECRET}
networks:
  proxy:
    ipam:
      config:
        - subnet: 172.20.0.0/24
```

Authentik's forward-auth middleware lists `X-authentik-username` in its
`authResponseHeaders`, which replaces the client's.

With the `sign_out` address above, Natel's sign-out leaves the user signed in
to Authentik: opening Natel again signs them back in without a password. To
end that session too, they choose "Log out of authentik" on the page
Authentik then shows.

#### Without the proxy's secret

The secret is the recommended setup. Where the proxy can't add it,
`NATEL_SSO_ALLOW_PROXY_WITHOUT_SECRET=true` lets Natel start without
`NATEL_SSO_PROXY_SECRET` and read the header on the proxy's address alone
(ADR 074). Use it only when both hold, or a client picks its user:

- only the proxy connects to Natel from an address in `NATEL_SSO_PROXIES`;
- the proxy replaces the client's SSO header on every route, including any
  that skips authentication.

### Host network, sidecars and pods

With `network_mode: host`, `network_mode: service:…` or `container:…` (a VPN
or Tailscale sidecar, say), or in a Kubernetes pod, the container's
`127.0.0.1` is shared: any user or process on the host, or any container
sharing the namespace (the sidecar, the pod's other containers), reaches
what Natel listens on there.

`natel-session` listens there on port 2020. It gives credentials only to
Caddy, which holds a secret from it. The healthcheck's port, 2021, answers
an empty response and nothing else. A port 2020 already in use keeps Natel
from starting: set `NATEL_SESSION_ADDR` to a free port then. Give a second
Natel on the same namespace its own `NATEL_HEALTH_PORT` too: Caddy shares a
port with another Caddy, and each healthcheck could then read the other
instance. Leave `NATEL_ADMIN` unset: Caddy's admin API, on that shared address,
would let anyone reconfigure Caddy, for example point `/dav` at a server of
theirs and collect passwords, and read the secret above.

```yaml
services:
  natel:
    image: ghcr.io/kewindousse/natel:0.9.0
    network_mode: host
    environment:
      CARDDAV_URL: https://dav.example.com
```

On the host's network, Natel also listens in plain HTTP on port 8080 of
every interface, and no `ports:` mapping can keep it to `127.0.0.1`. With a
reverse proxy on the same machine, set `NATEL_BIND: 127.0.0.1` (see
[Configuration](#configuration)); otherwise, open 8080 in the
host's firewall to your proxy alone, which works here, unlike for a
published port. When users arrive over HTTPS, also set
[`NATEL_HTTPS_ONLY_COOKIE`](#https-session-cookies).

Kubernetes doesn't run the image's healthcheck. A Docker network shared
with a reverse proxy, as in the Traefik example above, needs none of this.

### Without Docker

Natel is static files, a Caddy configuration and a small Go binary, so it
runs on any machine with Caddy.
[bare-metal.md](bare-metal.md) covers the build, what changes in the settings,
and the defaults to change for it to stay safe.

## Updating

Read the target version's entry in the [changelog](../CHANGELOG.md),
including any port or volume changes.
Save open edits and [export](user-guide.md#import-and-export) the address
books you want to back up. For a complete backup, use your CardDAV
server's own backup procedure: Natel has no contact database of its own.

Change the image tag in your `compose.yaml` to the release you have chosen,
such as `ghcr.io/kewindousse/natel:0.9.0`. With the repository's root
`compose.yaml`, set it as `NATEL_IMAGE` in the `.env` file next to it
instead. Then run:

```sh
docker compose pull
docker compose up -d --no-build
```

The new container starts without sessions: reload Natel and sign in again.
Check that the selected book loads and try an edit on a made-up contact.
Display preferences stay in this browser.

To return to a previous image, restore its tag and run the same commands.
Check its release notes for compatibility with your deployment. Changing
the Natel image does not undo edits made on the CardDAV server; restore
those through that server's backup procedure if needed.

For a source build, check out the chosen revision and run
`docker compose up -d --build` with the root `compose.yaml`, leaving
`NATEL_IMAGE` unset. Without Docker, see
[bare-metal.md](bare-metal.md#update).
