<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/banner-dark-en.png">
    <img alt="Natel: the contact editor your CardDAV server is missing." src="docs/brand/readme/banner-light-en.png">
  </picture>
</h1>

Natel is a web app you host yourself to manage the contacts on your CardDAV
server. Search, edit and group them. Your phone gets the changes the next time
it syncs. One small container, contacts only.

### [▶ Try the demo](https://demo.natel.app/contacts)

Made-up contacts, nothing to install, edits reset on reload.

<p>
  <img alt="The contact list and a contact's page, on a desktop screen." src="docs/screenshots/desktop.png" width="74%">
  <img alt="A contact's page on a phone." src="docs/screenshots/mobile.png" width="23%">
</p>

## Is Natel for you?

**Yes**, if you run Baïkal, Radicale, Xandikos or Nextcloud, or another
CardDAV server, and you want to edit your contacts somewhere other than your
phone.

**No**, if you have no CardDAV server yet (Natel doesn't host address books),
or if you also want calendars, tasks or mail.

## Run it

```yaml
services:
  natel:
    image: ghcr.io/kewindousse/natel:0.9.0
    environment:
      CARDDAV_URL: https://dav.example.com   # your server's origin, no path
    ports:
      - "127.0.0.1:8080:8080"
```

```sh
docker compose up -d
```

Open `http://localhost:8080` and sign in with your CardDAV account. To reach
it from other machines, serve it over HTTPS: the
[deployment guide](docs/deployment.md) has Traefik, SWAG and Nginx Proxy
Manager examples. Natel also [runs without Docker](docs/bare-metal.md).

## Gentle with your contacts

- **Keeps the details it doesn't show.** Other apps can add their own fields to
  a contact. Natel leaves them in place when you save. Automated tests check
  this.
- **Warns you about conflicting edits.** If a contact changed on your phone
  while you were editing it, Natel shows you the differences and you choose
  what to keep.
- **Doesn't save the password you type.** Natel's server keeps it in memory
  while you're [signed in](docs/user-guide.md#sign-in-and-sign-out), 7 days at
  most. Natel never stores it in your browser.

> [!WARNING]
> Natel is beta software. Before your first edit, export each address book
> from the address-book menu, or back up your server.
> [What is tested](docs/compatibility.md).

## What it does

Search · several address books · create, edit, delete and move contacts ·
photos with cropping · groups, in [Apple, DAVx⁵ and Nextcloud
formats](docs/compatibility.md#groups) · `.vcf` import and export · phone
and desktop layouts · light and dark · English and French · keyboard
shortcuts · installable as an app.

## Learn more

- [User guide](docs/user-guide.md) · [Compatibility](docs/compatibility.md) ·
  [Deployment and updates](docs/deployment.md) ·
  [Troubleshooting](docs/troubleshooting.md)
- **What's next:** [milestones](https://github.com/KewinDousse/natel/milestones).
- **Update checks:** Natel looks for new releases from your server, sending
  no contacts or credentials. [Turn them off](docs/deployment.md#update-checks).
- **Help:** [open an issue](https://github.com/KewinDousse/natel/issues/new/choose);
  security reports go [privately](.github/SECURITY.md).
- **Contribute:** [CONTRIBUTING.md](CONTRIBUTING.md) runs the app on made-up
  contacts, no server needed.

## How Natel is made

Natel's code is mostly written by AI agents. The maintainer drives the work:
sets the backlog, decides the design with the agents (recorded in
[decisions](docs/DECISIONS.md)) and approves each release. The agents implement
and merge the changes, and independent agent sessions review them.

[MIT license](LICENSE).
