# Running Natel without Docker

Natel is a folder of static files, a Caddy configuration and
`natel-session`: Caddy serves the files and proxies `/dav` to your CardDAV
server, and `natel-session` holds sign-in sessions and runs Caddy as its
child. The Docker image is that, set up for you. Without it, these are the
steps, and the places where a default would leave a hole.

## Build

You need the Node major in `.node-version` with pnpm (`corepack enable`), and
at least the Go of `session/go.mod`'s `go` line. Build from a release tag:

```sh
git clone https://github.com/KewinDousse/natel.git
cd natel
git checkout vX.Y.Z       # replace with the chosen published release tag
pnpm install --frozen-lockfile
pnpm build                 # writes dist/
(cd session && CGO_ENABLED=0 go build -trimpath -o ../natel-session .)
```

`pnpm dev` and `pnpm preview` are development servers. Don't serve Natel
with them.

The settings below describe the current source. Do not apply this
Caddyfile to an older release without checking its requirements.

## Caddy

Install Caddy 2.11.7 or later from a package
([caddyserver.com/docs/install](https://caddyserver.com/docs/install)), and
check with `caddy version`. Distribution packages, including backports, may
be older than this minimum. On Debian and Ubuntu, use Caddy's
[stable repository](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)
if the distribution's package is too old. Don't get an older Caddy to start
by deleting the lines it refuses: the network restrictions and HTTP read
deadlines must stay active.

The package runs Caddy as its own `caddy` user under systemd, allowed to
bind ports 80 and 443 without being root. Don't start Caddy as root by hand:
a flaw in it or in what it parses would then run as root.

### Security updates

The minimum version above is for Caddyfile compatibility. Install security
updates for Caddy and its compiled Go dependencies from the package's
maintainer, and keep the operating system updated. A current Caddy version
can still have been built with vulnerable dependencies: check the package's
security notices too. If you build Caddy yourself, use a supported Go
toolchain with its security patches.

### HTTP read timeouts

The Caddyfile allows one minute to read request headers and ten minutes to
read each request body. The read budget does not reset when more data
arrives. HTTP/1.1 counts the headers within it; HTTP/2 starts the body
budget after the request headers. An upload that exceeds it fails. An import can take longer overall, provided each PUT
fits within that budget. Caddy 2.11.7 supports these settings. Keep them when
integrating the site into an existing Caddy configuration.

### HTTP protocols

The Caddyfile enables HTTP/1.1 and HTTP/2. With Caddy 2.11.7, disabling the
body idle reader also removes HTTP/3's body read deadline: the native total
read timeout does not cover that protocol. Keep `protocols h1 h2` alongside
the read timeouts when integrating Natel into an existing configuration.
Browsers still use HTTPS and HTTP/2, but cannot use QUIC to this Caddy
instance. A reverse proxy in front of Natel may offer HTTP/3 independently,
with its own read limits.

### HTTP/1.1 stalled uploads with keep-alive

Caddy 2.11.7's body idle reader can leave an incomplete HTTP/1.1 upload open
after its deadline. The Caddyfile disables this reader with
`read_body_idle -1s` and uses the total read budget instead, as recorded in
[ADR 031](DECISIONS.md#031--bound-upload-reads-with-a-total-budget-in-the-official-caddy-image).
This bounds stalled and trickling uploads while keeping keep-alive for completed
requests. A pause may last until the total budget expires; there is no
separate body inactivity limit or minimum transfer rate.

### A server's 408 to a stalled upload

A CardDAV server that gives up on a stalled upload may answer 408 before the
body has arrived. On a kept-alive HTTP/1 connection with less than 256 KiB of
the body still to come, Caddy first reads the rest, so the client sees the
answer only when the total read budget expires. `natel.caddy` closes the
connection on that 408 so it goes out at once.

### The session secret stays off the disk

Caddy saves each config it loads to `caddy/autosave.json` in its user's config
folder. Natel's config holds a secret that, with a session cookie, gets the
CardDAV password from `natel-session`. The Caddyfile's `persist_config off`
turns that copy off. Add it to your global options when integrating Natel into
an existing configuration, then delete the `autosave.json` left from before.

## Install

Copy `dist/` alone into a folder of its own. Caddy serves every file in that
folder but those whose name starts with a dot (`.git/`, a `.env`), so never
point it at the repository: everything else in it would be served too.

If this Caddy already serves other sites, copy `natel.caddy` alone:
`Caddyfile` would overwrite yours. Then follow
[In a Caddy that serves other sites](#in-a-caddy-that-serves-other-sites).

```sh
sudo mkdir -p /usr/share/natel
sudo cp -r dist/. /usr/share/natel/
sudo cp Caddyfile natel.caddy /etc/caddy/
sudo install -m 755 natel-session /usr/local/bin/natel-session
```

### In a Caddy that serves other sites

Import `natel.caddy` from your own Caddyfile, beside it:

```caddyfile
import natel.caddy
```

`natel.caddy` holds Natel's whole site and no global options. Don't edit it:
the next update replaces it. If your Caddyfile holds a copy of Natel's site,
delete that site block and its snippets first.

The global options stay yours. Natel needs these, which apply to your other
sites too. Caddy's admin API is on by default and lets anyone on the machine
reconfigure Caddy; the sections [above](#http-read-timeouts) give the reasons
for `persist_config` and `servers`:

```caddyfile
{
	admin off
	persist_config off
	log {
		exclude http.log.error http.handlers.reverse_proxy
	}
	servers {
		protocols h1 h2
		timeouts {
			read_header 1m
			read_body 10m
			read_body_idle -1s
		}
	}
}
```

The `log` block hides Caddy's HTTP and proxy errors, your other sites' too:
those entries hold contact paths, client addresses and the SSO proxy's
secret. Natel's access log leaves them out by itself. A named global `log`
block of yours receives that log unfiltered, though: give it the
`format filter` of `natel.caddy` too.

Run that Caddy under `natel-session`, as in [Configure](#configure), with
these differences:

- Set `SITE_ADDRESS` to Natel's domain, or `http://contacts.example.com:8080`
  behind a reverse proxy, on a port no other site uses. Without it, Natel
  answers for every plain HTTP host your other sites don't.
- `NATEL_HTTP_PORT`, `NATEL_HTTPS_PORT`, `NATEL_BIND`,
  `NATEL_TRUSTED_PROXIES`, `NATEL_ADMIN` and `NATEL_HEALTH_PORT` do nothing.
  Behind a reverse proxy, add `trusted_proxies static <addresses>` inside
  `servers`, and keep Natel's port closed to anything else in the firewall:
  the global `default_bind` would move your other sites too.
- Restart Caddy to apply a change: `caddy reload` fails with `admin off`. With
  the admin API on, it drops the secret Caddy gets from `natel-session`, and
  every request to the address book fails until the next restart.

## Configure

Run Caddy under `natel-session` and set the environment in the service,
with `sudo systemctl edit caddy`:

```ini
[Service]
ExecStart=
ExecStart=/usr/local/bin/natel-session /usr/bin/caddy run --config /etc/caddy/Caddyfile
NotifyAccess=all
Environment=CARDDAV_URL=https://dav.example.com
Environment=NATEL_ROOT=/usr/share/natel
Environment=NATEL_BIND=127.0.0.1
Environment=NATEL_TRUSTED_PROXIES=127.0.0.1
Environment=NATEL_HTTPS_ONLY_COOKIE=true
Environment=NATEL_HTTP_PORT=8080
```

then `sudo systemctl restart caddy`. That example serves Natel on
`127.0.0.1:8080`, for a reverse proxy on the same machine, which
`NATEL_TRUSTED_PROXIES` trusts (see
[deployment](deployment.md#behind-a-reverse-proxy) for why). The package's
unit waits for Caddy to report itself ready, which it now does as
`natel-session`'s child: `NotifyAccess=all` lets systemd hear it. The
package's `--environ` is left out: it writes the environment to the journal.
Without `natel-session`, every sign-in fails with "server can't be reached".

[Configuration](deployment.md#configuration) lists every variable and its
default. Without Docker:

- Set `NATEL_ROOT` to the folder from [Install](#install).
- Leave `NATEL_ADMIN` unset: `Environment=NATEL_ADMIN=` sets it empty,
  which turns Caddy's admin API on.
- Nothing queries the healthcheck port (`NATEL_HEALTH_PORT`): change it only
  if another service uses it.

## Update

Build the new tag, replace the contents of `/usr/share/natel` with the new
`dist/` and `/usr/local/bin/natel-session` with the new binary, and copy the
new `Caddyfile` and `natel.caddy`, or `natel.caddy` alone where your own
Caddyfile imports it. Then `sudo systemctl restart caddy`, which signs
everyone out.
