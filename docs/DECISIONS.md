# Decisions

Why Natel works the way it does. AI agents write these entries, as they
write the code; the choices that call for a decision are the maintainer's.
The entries that keep contacts safe are 005 (data Natel doesn't edit), 006
and 013 (conflicts), 016 (no duplicate on a retried save), 020 (import),
021 (moving a contact), 032 (where the password lives), 038 (overwriting
after a conflict), 065 (what an edit conflict keeps) and 072 (a change
of user).

One entry per decision, newest last, numbered after the last one. An entry
holds at most 350 words, and most need less than 150. Write only what is
necessary and useful to answer why: the context, the decision, its reason and
what it gives up. A rejected alternative is named only when it was a real
candidate, in one line with its reason. Each part opens its own paragraph
with its name in bold. The order is **Context.**, **Decision.**, then
**Rejected.** when an alternative is named, and **Consequences.**

- **Context.** states the problem and the forces at play, not the solution
  nor the request for it.
- **Decision.** states the guarantees a later change must keep, precisely
  enough that a reviewer can tell whether a change breaks one. How it is
  built, files, functions, layout and wording included, belongs in the code,
  its tests, ARCHITECTURE.md or DESIGN.md. A detail left to them is not a
  gap in the entry.
- **Consequences.** names at least one cost.

An entry does not tell how the decision was reached: who asked for it, the
review rounds and the dates of the discussion stay in its pull request. The
date of a fact the decision rests on may stay, and so may the issue, as a
reference such as (#62).

Once merged, an entry keeps its text. A decision that changes gets a new
entry, and the old one only gains, wherever it reads best, a sentence naming
the entry that amends or replaces it as ADR NNN.

`pnpm decisions:check` catches the breaches of these rules that a pattern can
(`CONTRIBUTING.md`); the review in `AGENTS.md` checks the rest.

A sentence that describes an action names who does it (Natel, a server, the
user), in the active voice, with a verb that says exactly what they do: "reads"
or "keeps", not "gives". Repeat a term defined in an earlier paragraph rather
than pointing back to it with "that type" or "this value".

## 001 — Contacts only

**Context.** InfCloud bundles CalDAV and CardDAV. The author doesn't use the
calendar, and calendar UIs are an order of magnitude more work.

**Decision.** No calendar, ever. It's in the README scope and AGENTS.md invariants.

**Consequences.** Smaller scope, clearer positioning, a smaller audience by design.

## 002 — Static SPA + Caddy, no backend

**Context.** Goal is minimal memory footprint and trivial deployment. CardDAV
servers send no CORS headers, so a browser client needs same-origin access.

**Decision.** Vite static build served by Caddy, which also reverse-proxies
`/dav/*`. No Node runtime, no database.

**Consequences.** A small image and little RAM. Features that need server
state are excluded or done client-side. Amended by ADR 032, which adds a
session process.

## 003 — Vite + React rather than Next.js

**Context.** Author's day-to-day framework is Next.js, but the code will mostly
be written by an agent under supervision. Next in `output: 'export'` is a
minority mode with dynamic-route friction and a constant pull toward server features.

**Decision.** Vite + React + TanStack Router/Query.

**Consequences.** Most conventional SPA stack; agents know it best; no export
quirks; PWA tooling is simpler. Slight learning curve on TanStack Router.

## 004 — tsdav + ical.js, no hand-written protocol code

**Context.** CardDAV discovery and vCard parsing are full of edge cases.

**Decision.** Wrap `tsdav` in `src/dav/` and `ical.js` in `src/vcard/`; nothing
else imports them.

**Consequences.** If either library proves inadequate, the swap is contained
to one module.

## 005 — Preserve unknown vCard properties, edit a subset

**Context.** CardDavMATE/InfCloud are known to corrupt photo encoding for other
clients. Data loss is the worst failure mode for a contacts editor.

**Decision.** The UI edits a fixed subset; everything else round-trips untouched.
Round-trip tests over real fixtures are a merge gate.

**Consequences.** Some properties are visible but not editable in the UI. That
is acceptable and documented.

## 006 — Conditional writes, explicit conflict UI

**Context.** Users edit the same book from their phone (DAVx⁵) and the web.

**Decision.** Every write uses `If-Match`. `412` shows a conflict view; no
automatic merge in v0.x.

**Consequences.** Slightly more UI work in the MVP; zero silent overwrites.

## 007 — Credentials in memory only

Replaced by ADR 032: the browser still never stores credentials, and a
reload no longer signs out.

## 008 — vCard 3.0 default

**Context.** Baïkal and DAVx⁵ default to 3.0; Apple clients too.

**Decision.** Never change a card's version on save. Create new cards as 3.0.

**Consequences.** Some 4.0-only properties won't be authorable from the UI. Fine.

## 009 — /dav URL contract: proxy strip prefix

**Context.** Caddy in production and Vite in development both have to reach
the CardDAV server's own paths (`/dav.php/principals/`…) under one `/dav`
prefix.

**Decision.** `CARDDAV_URL` and `VITE_DAV_URL` are origins only
(`scheme://host[:port]`), since a Caddy upstream can't carry a path. A
request to `/dav/<path>` reaches the server's `/<path>`: both proxies strip
`/dav` and nothing else.

**Consequences.** The app uses the same URLs in development and production.
Caddy's and Vite's proxies must keep the same rules.

## 010 — License and project name

**Context.** The repo was set up without a license or name committed, leaving
both as open questions through phase 0.

**Decision.** MIT license (maximum adoption, aligned with InfCloud's
predecessor licensing philosophy) and the name "Natel".

**Consequences.** MIT allows unrestricted use, modification, and
redistribution. The name is short and available on npm/Docker Hub.

## 011 — Phase 1 spike outcome: vCard round-trip validated

**Context.** Phase 1's exit criterion: real vCards round-trip through the
parser.

**Decision.** Met. 387 vCards (381 real ones from the author's Baïkal and DAVx⁵, checked
locally and never committed, 6 synthetic)
round-trip in `tests/vcard/` with the same properties and, once folding and
known ical.js differences are normalised, the same bytes. On 2026-09-23, a
live Baïkal (sabre/dav 4.7.0) answered 412 to a stale `If-Match`, and the
Caddy image proxied CardDAV with Basic Auth. `scripts/spike.ts` reruns the
live check.

**Consequences.** MVP work started on this parser.

## 012 — ical.js BDAY normalisation on vCard 3.0

**Context.** On vCard 3.0, ical.js types every `BDAY` as a date and drops
`VALUE`, so a free-text birthday (`circa 1987`) made the whole card fail to
parse, or came out mangled.

**Decision.** `retypeTextBirthdays` in `src/vcard/` retypes, right after
parsing, a `BDAY` that isn't a date as text, kept as written. A birthday
whose parts don't change is not touched on save. A digit-only text birthday
written back as a date (`VALUE=DATE:1950`) is accepted: it means the same.

**Consequences.** Free-text birthdays show and survive a save of any other
field; only typing date parts replaces them. vCard 4.0 is not affected.
ADR 064 amends this for birthdays that are not dates ical.js reads. ADR 086
amends this for the `VALUE` of such a birthday.

## 013 — "Écraser avec ma version" applies only the fields the user changed

**Context.** On a 412, the overwrite refetches the card and writes it again.
Applying the whole draft reverted fields changed elsewhere that the user
never touched.

**Decision.** The overwrite applies only the fields the user changed
(`dirtyDiff`); the others keep the server's values.

**Consequences.** "My version" means "my changes": a field changed on both
sides is still overwritten, as the button says. A phone or e-mail list the
user changed is written whole, since rows match by position. ADR 038
amends this for phones, e-mails and addresses. ADR 065 writes this merge
onto the card read again on the 412, with its ETag, and adds the choice of
the user's version of every field the form edits but group membership.

## 014 — The server is set by the operator, the login asks only for credentials

**Context.** A sign-in form taking any server URL would let anyone use a
public Natel to reach any CardDAV server, and would need CORS, which Baïkal
doesn't send.

**Decision.** The server is configuration: `CARDDAV_URL`, or `VITE_DAV_URL` in
development. Sign-in asks only for a username and password, and the app
talks only to its own `/dav`.

**Consequences.** One Natel serves one CardDAV server. A connection error is
wrong credentials or a server the proxy can't reach, never CORS.

## 015 — Discovery and hrefs behind the /dav proxy

**Context.** Behind `/dav`, servers answer with hrefs and redirects in their
own URL space (`/dav.php/principals/alice/`), which lead the browser out of
`/dav`, and tsdav's discovery can't follow a redirect in a browser.

**Decision.**
- Natel discovers books itself (`src/dav/internal.ts`, RFC 6764 and
  RFC 6352): `current-user-principal`, `addressbook-home-set`, then each
  home's books, trying `/dav/.well-known/carddav`, `/dav/`, then Baïkal's
  `/dav/dav.php/`. A 401 stops the search.
- Every href read is mapped into `/dav` (`fromServerHref`), every href
  written mapped back out (`toServerPath`).
- Both proxies send the server's own `Host` and keep redirects under
  `/dav`: they take only the path and query of an absolute URL, keep escaped paths as they are, and strip
  cookies and authentication challenges. Browser tests check that every
  followed request stays under `/dav/`.

**Consequences.** A server under any path works if it redirects its
well-known URL; otherwise only one at its root or at `/dav.php/`, for one or
two extra PROPFINDs at sign-in. Caddy and Vite must keep the same rules.

## 016 — New cards are named after their UID; a 412 on create is shown

**Context.** When a create's PUT lands but its answer is lost, the user saves
again. With a random href, the retry made a second card with the same UID,
which servers refuse with an unclear error.

**Decision.** A new card's href is `<uid>.vcf`, so a retry hits the same
resource and gets a 412, shown with a message saying the contact already
exists.

**Rejected.** Recovering that 412 automatically: invariant 5 holds without
exception, and every 412 reaches the user.

**Consequences.** A lost answer never duplicates a contact; the user reloads
to see it.

## 017 — e2e against Radicale run from pip, not Docker

**Context.** The cloud sandboxes where agents work have no Docker, but have
Python and a Chromium.

**Decision.** `pnpm e2e` runs Radicale from pip (`tests/e2e/radicale.sh`,
pinned), on fresh storage, against the production bundle served by
`vite preview`. Every test empties the book first. A sandbox points
Playwright at its own Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`).

**Consequences.** Running e2e locally needs Python 3. Other servers reuse the
suite on the same port.

## 018 — Compatibility matrix: Baïkal from Docker, Xandikos without authentication

**Context.** The e2e suite runs against Radicale, Baïkal and Xandikos; the
last two don't install from pip.

**Decision.**
- Baïkal runs from a pinned community image, `ckulka/baikal:0.10.1-nginx`,
  its installer skipped by writing its config and a SQLite database holding
  the test user.
- Xandikos takes any credentials and leaves authentication to a proxy, so the
  wrong-password test is skipped on it. It gets an empty `HOME`, so a git
  signing setup can't fail its writes.
- The app needed no workaround for either.

**Rejected.** Nextcloud: minutes of setup per job, for the same sabre/dav as
Baïkal.

**Consequences.** CI runs one e2e job per server. The Baïkal leg needs Docker
locally; Radicale stays the default. ADR 048 amends the Xandikos setup,
ADR 063 the Baïkal image.

## 019 — Display preferences: browser defaults, overrides in localStorage

**Context.** The language switch had no room in the phone header, more
languages and display settings were coming, and a choice held in memory was
lost on reload.

**Decision.**
- Each display preference defaults to the browser's: for the language, the
  first of `navigator.languages` Natel supports, else French.
- An explicit choice is stored in `localStorage` under `natel.preferences`,
  as JSON. Unknown fields are kept, an unsupported value reads as absent,
  and storage is best effort: without it, choices last for the tab.
- `localStorage` holds display choices only, never credentials, a server
  address, a username, contacts or searches: any script on the origin can
  read it.
- The choices are made on a settings page; the language can also be chosen
  on the sign-in screen (DESIGN.md "Settings", "Sign-in screen").

**Consequences.** Choices are per browser, not per account, which suits one
Natel per server (ADR 014). A new language is a translation file and an
entry in `locales`. ADR 052 amends this for the format of a book's groups.
ADR 077 amends the language shown when Natel supports none of the browser's.

## 020 — Import skips a card whose UID is already in the book

**Context.** An imported file often holds cards the book already has: an
export imported back, or a rerun after an import cut short.

**Decision.**
- Import sends each card's original text, never a re-serialised one, to
  `<uid>.vcf` with `If-None-Match: *`. A card without a UID gets one.
- A card whose UID is already in the book is skipped. A failure doesn't stop
  the rest, and nothing is undone. The import ends with three counts
  (imported, already in the book, failed) and the reason for each failure.
- Export fetches the book again and writes each card as the server returned
  it, or fails rather than write an incomplete file.
- Both actions end the address-book menu; the import runs in a dialog
  (DESIGN.md).

**Rejected.** Writing over the existing card: a write over a version the user
hasn't seen (invariant 5). Importing a copy with a new UID: an export
imported back would double the book. Asking for each card: that is duplicate
merging, planned later.

**Consequences.** An import can be rerun safely. A card that changed in the
file isn't updated. A card added elsewhere since the book loaded shows as
failed (a 412), and a reload settles it.

ADR 042 amends this entry: the import starts once its preview is confirmed.

## 021 — Moving a contact: copy, then delete; a refused delete undoes the copy

**Context.** CardDAV has no move between books that servers agree on, so a
move is a create in the target, then a conditional delete in the source, and
either step can fail or lose its answer.

**Decision.**
- The move fetches the card again and stops with the conflict box, writing
  nothing, if its ETag is no longer the one of the version the user saw
  when they asked for the move. The card's text goes over unchanged, to
  `<uid>.vcf`; a card without a UID gets one from its href, so a retried
  move targets the same card. Unsaved changes never move: Natel offers the
  move only where the card has none.
- A create refused outright changes nothing. A create that may have landed
  is not followed by the delete.
- A delete refused outright undoes the copy and shows the delete's error. A
  delete that may have landed undoes nothing, since that could lose the
  contact.
- Whenever the contact may be in both books, the message says so and both
  books reload.
- The user picks the target in a dialog listing the other books (DESIGN.md).

**Consequences.** A move never writes over a change made elsewhere and never
loses a contact; at worst it leaves it in both books, and says so. For a
moment the same UID exists in two books, which RFC 6352 allows.

## 022 — Groups: read CATEGORIES and group cards, write group cards

**Context.** Clients split between two ways to group contacts: `CATEGORIES`
on the contact's card (Nextcloud, Thunderbird add-ons, DAVx⁵ in categories
mode), and separate group cards listing members by UID (Apple, iCloud, DAVx⁵
by default).

**Decision.**
- A group card is a group, not a contact, and stays out of the list. Groups
  match by name, trimmed and case-sensitive, across both forms.
- Natel reads both and writes group cards, which DAVx⁵ and Apple devices,
  the clients Baïkal users sync with, understand. A new group card is vCard
  3.0 with `X-ADDRESSBOOKSERVER-KIND:group`; an existing one keeps its own
  member property.
- A save writes only the groups added and removed. Leaving a group takes the
  contact out wherever it is recorded, `CATEGORIES` included; nothing is ever
  added to `CATEGORIES`. An empty group card is kept.
- The contact's card is written first, then the group cards with `If-Match`.
  A group card that fails leaves the contact saved, names the groups not
  updated, and offers reload or overwrite as for a contact (ADR 013).
- A contact without a UID gets one on the save that adds it to a group.
- Deleting or moving a contact leaves its member lines in group cards.

**Consequences.** Groups made in Natel show on iPhones, Macs and DAVx⁵ in its
default setup, not in Nextcloud's web app or DAVx⁵ in categories mode;
`compatibility.md` says so. A save can partly fail, and the bottom bar says
what is left.
ADR 052 amends the choice of format for new memberships.

## 023 — Photos: a small image is kept as it is, a large one scaled down, without the metadata that doesn't show

Amended by ADR 053 for untouched 4.0 data URIs.

**Context.** A photo set in Natel has to show in Android (DAVx⁵) and Apple
clients, in vCard 3.0 and 4.0. Most platforms re-encode contact photos
anyway. A large card is refused by a stock server (an nginx in front of
Baïkal stops at 1 MB), and every phone downloads it at each sync only to
shrink it to an avatar.

**Decision.**
- An uncropped, upright JPEG, PNG, GIF or WebP of at most 1024 px and
  512 KB is kept byte for byte. Only the metadata that doesn't change how it
  shows (GPS location, camera, dates, XMP…) is removed, without re-encoding
  (`src/lib/photo-metadata.ts`).
- Anything else goes through a canvas, scaled down to 1024 px at most: a
  crop, a rotated photo (Google Contacts ignores the EXIF orientation),
  another format, a larger image, or a JPEG with HDR data, whose packets can
  hold private data. The result is a JPEG at quality 0.9, or a PNG when that
  keeps transparency or weighs less, and it is checked before it replaces
  anything. 1024 px is past what any client shows (Android keeps 720 px).
- A 3.0 card gets `PHOTO;ENCODING=b;TYPE=…`, a 4.0 card a data URI with the
  comma escaped as ical.js writes it, the only form Radicale keeps. The
  card's version never changes.
- A save touches `PHOTO` only when the user replaces or removes the photo. A
  photo given as a URL is never fetched, and Apple's crop rectangle is kept
  but not applied.
- A card the server refuses for its size (413) shows an error saying so;
  a dropped connection on a card over 1 MB says the size may be why.
- The crop is a canvas dialog with no library (DESIGN.md).

**Rejected.** A lossless JPEG crop through jpegtran in WebAssembly: it crops
only on the 8 px block grid and adds a few hundred KB. A PNG for every crop:
several times larger.

**Consequences.** A small photo stays as the user chose it; a large one makes
a card of a few hundred KB that servers and clients accept. A re-encoded
photo loses its metadata, its HDR gain map and all but the first frame of an
animation. Apple photos show uncropped. Checked on Android through DAVx⁵ and
Google Contacts, and in iPhone Contacts (`compatibility.md`).

## 024 — The escaped semicolon in text values is read as a semicolon

Amended by ADR 047 for vCard 3.0 writing, and by ADR 053 for 4.0 `uri` values.

**Context.** Radicale escapes every semicolon in text (`NOTE:a\;b`), as
RFC 2426 asks, but ical.js decodes `\;` only in structured values such as
`N`. Natel showed `a\;b`, and each save added a backslash.

**Decision.** `decodeEscapedSemicolons` in `src/vcard/`, a named workaround,
makes ical.js decode `\;` in plain text and 4.0 `uri` values too. Writing is
unchanged: ical.js writes `;` unescaped, which RFC 6350 allows.

**Consequences.** A semicolon shows and saves as typed, on every server. An
untouched `\;` is written back as `;`, an accepted normalisation. Backslashes
that earlier saves piled up stay, except in a 4.0 photo's data URI, which
`unescapeDataUriSemicolons` repairs.

## 025 — Public demo: a static build with an in-memory CardDAV stand-in

**Context.** The launch needs a public demo. A real server reset nightly
would mean hosting one and exposing it to launch traffic, which the
maintainer declined.

**Decision.**
- `src/dav/demo.ts` implements `src/dav/`'s API in memory, per tab: the same
  functions and `DavError`, ETags and `If-Match` checked as a server would,
  and a short delay. A type-only test holds it to the real API. Everything
  above `src/dav/` runs unchanged.
- It is a build mode, `VITE_DEMO=1`, never in the Docker image (a test
  checks). The build can be served under a subpath, carries the CSP as a
  meta tag, and loads deep links from a `404.html`. Every link a visitor can
  share (a route, a seed book or contact) answers 200.
- Sign-in accepts anything, and every screen says it is a demo. The contacts
  are made up (`src/dav/demo-seed.ts`), with phone numbers from ranges
  reserved for fiction. A reload brings the seed back, so there is nothing
  to moderate.
- GitHub Pages serves it, deployed at each `vX.Y.Z` tag.

**Rejected.** A service worker answering as a CardDAV server: a PROPFIND and
REPORT responder to write. Mock Service Worker: a dependency for the demo
alone. Stubbing the query hooks: it would leave `src/vcard/` and saving out.

**Consequences.** The demo shows the whole UI, editing included, at no
hosting cost, but not compatibility with a real server, which the e2e matrix
covers. A change to `src/dav/`'s API must change `demo.ts`, and the compiler
enforces it. Another site can frame the demo, since a meta tag can't set
`frame-ancestors`; it holds no real data. Amended by ADR 035, which serves
it at the root of its own domain.

## 026 — The theme and the list's sort are display preferences too

**Context.** The UI review asked for a theme choice overriding the system's,
and for the list's sort to survive a reload.

**Decision.**
- Both are display preferences under ADR 019's rules: `"theme"` (`light` or
  `dark`, absent for the system's) and `"sort"` (`family`, absent for the
  first name).
- The default sort is the first name, as names are said in French and
  English.
- `public/theme.js`, loaded before the styles, sets `data-theme` before the
  first paint: an inline script would need a hash in the CSP.
- The group filter stays per session: it depends on a book's content.

**Rejected.** CSS `light-dark()`: it needs Safari 17.5, and below that every
colour token fails, so iPhones on iOS 16 would get a broken page.

**Consequences.** A reload keeps the theme and the sort, per browser. Without
JavaScript the page stays light, which matters little, since Natel needs it.

## 027 — The demo's two books: Runeterra and Expédition 33

**Context.** The demo's second book was thin, and the maintainer asked for
two books that each tell their own story.

**Decision.** "Runeterra" holds the League of Legends characters, with their
groups. "Expédition 33" holds about a dozen characters and places from
*Clair Obscur: Expedition 33*, with both kinds of group, an organisation and
an unknown property. Phone numbers still come from fiction ranges (ADR 025).

**Consequences.** The demo uses the characters' names only, with no artwork.
ADR 051 amends this for the demo's photos.

## 028 — Apple's year-less birthday: year 1604 with `X-APPLE-OMIT-YEAR`

**Context.** iCloud writes a birthday without a year as
`BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=date:1604-07-14`, since vCard 3.0 has no
date without a year. Natel showed "14 juillet 1604".

**Decision.** A workaround for Apple (invariant 6) in `src/vcard/`: a year
named by `X-APPLE-OMIT-YEAR` reads as absent, and a 3.0 card writes a
year-less birthday in Apple's form, which Apple and DAVx⁵ read back. A 4.0
card keeps `--MMDD`. A birthday given a year drops the parameter, and an
unchanged birthday is left as it is (ADR 012).

**Consequences.** Apple's year-less birthdays show as such and stay so
through a save. A 3.0 card with `--MMDD` gets Apple's form once its birthday
is edited.

Amended by ADR 039 for iOS cards without the omitted-year marker.
Amended by ADR 078 for a marker joined to `VALUE` with a comma.

## 029 — `REV` moves to the time of each save

**Context.** After an edit in Natel, a card kept the `REV` another client had
written. RFC 6350 makes `REV` the card's revision, set by the client that
writes it.

**Decision.** `stampRevision` in `src/vcard/` sets `REV` to the time of the
save, in UTC to the second, on contacts and group cards. A card without
`REV` doesn't get one.

**Consequences.** A card saved in Natel says when. A moved or imported card
keeps its `REV`, since its text goes over unchanged. Amended by ADR 057
for the form of a 4.0 `REV`, and by ADR 059, which gives `REV` to a card
that has none.

## 030 — Display grouped `X-ABLABEL` values and replace them with an explicit type

**Context.** Apple and DAVx⁵ cards carry custom labels ("Chalet", "Bateau")
as an `X-ABLABEL` grouped with their `TEL`.

**Decision.** `appleLabelOf` in `src/vcard/` reads a property's label by its
group. The UI shows it in place of the row's type (DESIGN.md "Grouped
contact labels"). Choosing another type writes `TYPE` and drops the label;
changing only the value keeps it. Creating custom labels is out of scope;
ADR 036 amends this for addresses.

**Consequences.** Labels show on their field rather than among the
information not shown, and survive every save.

Amended by ADR 084 for a group shared with another property.

## 031 — Bound upload reads with a total budget in the official Caddy image

**Context.** Incomplete HTTP/1.1 uploads could outlive Caddy 2.11.7's body
idle deadline and hold upstream connections. Natel keeps the official Caddy
binary rather than a custom build.

**Decision.** The Caddyfile sets `protocols h1 h2`, `read_header 1m`,
`read_body 10m` and `read_body_idle -1s`: a fixed ten-minute budget per
request body, with the idle reader off.

**Consequences.** A stalled upload is bounded, in Docker and on bare metal; a
body that takes more than ten minutes fails. There is no size cap. HTTP/3
is off, since Caddy
doesn't enforce the budget there. Tests check the budgets on the real
Caddyfile.

## 032 — Server-side sessions in a session process next to Caddy

**Context.** A reload signed the user out (ADR 007), so every opening of the
app meant signing in again: the main friction left in daily use. A session
cookie keeps the password out of page scripts, but needs state on the
server, which Caddy doesn't hold (ADR 002).

**Decision.** `natel-session`, a Go binary with only the standard library
(`session/`), is the container's entrypoint and runs Caddy as its child. It
holds sign-in sessions in memory. ADR 040 defines its additional, bounded
release-check duty.
- `POST /session` checks the credentials with a `PROPFIND` on the CardDAV
  server and sets an `HttpOnly`, `SameSite=Strict` cookie, `Secure` and
  `__Host-` over HTTPS. The app keeps only the username.
- For each `/dav/*` request, Caddy asks `natel-session` for the
  `Authorization` to send (`forward_auth`), on the loopback, with a secret
  `natel-session` gives Caddy at startup.
- A sign-in or sign-out is accepted only from Natel's own page
  (`Sec-Fetch-Site`, else `Origin`).
- A session ends after 12 hours without use, 7 days at most, on sign-out, or
  when the container restarts. An account holds at most 20 sessions, and at
  most 10,000 are open; past that, a sign-in gets a 429. Nothing is written to disk, and no log line
  carries a password, token, username or address.
- If either process stops, the container stops and Docker restarts both.

This amends ADR 002, ADR 007 and invariants 2 and 3 in `AGENTS.md`.

**Rejected.** The Credential Management API: Chromium only.
`sessionStorage`: any script on the origin can read the password.

**Consequences.** A reload keeps the session in every browser, and page
scripts never see the password: an XSS can act as the user until sign-out,
but can't read it. The password stays in the container's memory for the
session's lifetime. Sign-out revokes the session on the server; if that
request fails, the user is told and stays signed in. Each `/dav` request
costs a loopback round trip. The repository gains Go code with its own tests
and CI job, security code reviewed before each release.
ADR 046 amends the choice of cookie. ADR 055 adds Digest sign-in. ADR 071
adds sign-in from an SSO proxy's header. ADR 072 gives every session an
id.

## 033 — The official Caddy binary on a plain Alpine base

**Context.** Starting under `cap_drop: ALL` means removing the file
capability from Caddy's binary, which copied the 52 MB binary into a new
layer: the image held it twice (127 MB unpacked, 46 MB compressed).

**Decision.** A build stage takes the binary from the pinned `caddy:2-alpine`
and removes the capability. The runtime starts from the pinned `alpine` the
official image uses, adds what Natel needs from it (`ca-certificates`,
`mailcap`, its directories and `XDG_*` variables), and leaves out `curl` and
`libcap`.

**Consequences.** The binary is still the one the Caddy project builds. The
image drops to 70 MB unpacked and 26 MB compressed. Dependabot moves two
pinned bases; the Alpine minor release moves by hand to the official
image's. A change to the official Dockerfile no longer reaches Natel by
itself.

## 034 — Wait 60 seconds for a CardDAV answer to start

**Context.** Caddy's proxy waits on the CardDAV server without a limit, and
the app did too: a server that never answered left a save, or the list,
waiting for good.

**Decision.** Each DAV request from the app fails with its own error,
`TIMEOUT`, when the server's answer hasn't started within 60 seconds. Once
it starts, the body has no limit. Discovery stops at the first timeout,
since every root it tries is on the same server.

**Rejected.** A total budget per request: a large address book on a slow
connection can take longer to arrive. A `response_header_timeout` on
Caddy's proxy: Vite's proxy would still wait, and so would the app when the
network between the browser and Caddy drops the answer.

**Consequences.** A server that doesn't answer gets an error instead of an
endless wait. A write that times out may still have taken effect, so its
message says so, and saving again then meets a conflict. A PUT's 60
seconds include its upload.

## 035 — The demo at demo.natel.app

**Context.** The README and the link previews need the demo's address
before launch. GitHub Pages' own, `kewindousse.github.io/natel/`, follows
the repository's owner and name, and puts the app under a subpath.

**Decision.** The Pages site of `KewinDousse/natel` uses `demo.natel.app` as
its custom domain, a CNAME to `kewindousse.github.io`. The demo is built
for the root, like the normal build: neither takes a base path.

**Rejected.** The `github.io` address: it changes if the repository moves,
and it keeps a build option only the demo uses.

**Consequences.** The address stays if the repository moves. The demo
build is closer to the normal one, and its e2e tests run at the root. The
`natel.app` DNS zone now serves the demo too.

## 036 — Custom address labels as a grouped `X-ABLABEL`

**Context.** Users want to name an address ("Chalet", "Atelier") rather
than pick home, work or other. vCard has no property for that name; ADR 030
reads the one Apple and DAVx⁵ write, an `X-ABLABEL` in the address's group.

**Decision.** The address's type menu offers a custom label. Natel writes
it as the `X-ABLABEL` of the `ADR`'s group, giving an ungrouped `ADR` the
first free `itemN` group, and leaves `TYPE` as it was. An empty label
removes the `X-ABLABEL`. Phones, e-mails and websites keep ADR 030's
behaviour.
Each address is written back on the `ADR` it was read from, found by its
value and parameters whatever its group, so it keeps that property's group,
`X-ABLABEL` and `X-ABADR`. An address sharing its group with another
property, shown or not (a phone, `IMPP`, `X-ABRELATEDNAMES`), moves to a
group of its own, with its `X-ABADR`, before its label is set or removed,
so the other keeps its label. The label is vCard text, its commas,
semicolons and backslashes escaped.

**Consequences.** The label takes the form Apple and DAVx⁵ write theirs
in; a client that ignores `X-ABLABEL` shows the address's type. Naming an
ungrouped address adds a group prefix to its `ADR` line. Removing an
address leaves the rest of its group, its label included, as removing a
phone does. On an overwrite (ADR 013), the addresses are written whole,
labels included, as phones and e-mails are: one added or edited elsewhere
is replaced by the user's list. An address the other client changed takes
the `ADR` left in the group it was read from, if that group still holds the
`X-ABADR` it was read with, keeping that property's group and `X-ABADR`.
Any other gets a new `ADR`: an `ADR` left, in its group or another, may be
another address's, regrouped or added elsewhere, or removed by the user.
So does one whose `X-ABADR` changed elsewhere with its country: its old
group keeps that `X-ABADR` and the label, which shows twice on the card.

Amended by ADR 084 for phones, e-mails and websites.

## 037 — Addresses open in the map the settings choose

**Context.** A contact's address links to a map search. Android hands a
`geo:` link to the user's maps app, which iOS and desktop browsers don't
open, and no browser says which app handles `geo:`.

**Decision.** A display preference under ADR 019's rules, `"map"`, picks
the map: OpenStreetMap, the device's maps app (`geo:0,0?q=`, Android's
form), Apple Maps or Google Maps. Absent, Natel picks from the user agent:
`geo:` on Android, Apple Maps on Apple devices, OpenStreetMap elsewhere. A
web map opens in a new tab, `geo:` in place.

**Consequences.** The search sends the address to the map's provider, as
any map link does. The automatic choice never picks Google Maps. A user
agent that misnames its device gets the wrong default, which the setting
corrects.

## 038 — Offer the overwrite only on lists the other client left as they were

**Context.** On a 412, the overwrite (ADR 013) writes each phone, e-mail
or address list the user changed onto the card fetched again. vCard
properties carry no identifier that Apple or DAVx⁵ write, so placing a list
on a card another client changed means guessing which property is which.
Each way of guessing that was tried misplaced another client's labels,
groups or `X-` lines in some case.

**Decision.** The overwrite is offered only when every phone, e-mail or
address list the user changed is, on the card fetched again, as it was
read: same properties, parameters, groups, and the `X-ABLABEL` and
`X-ABADR` of those groups. Otherwise the conflict offers to reload only,
and names the sections changed on both sides. Other fields keep ADR 013.

**Rejected.** Matching each property to the one it was read from, by
value, parameters and group: reviews kept finding
cases where it changed what the other client wrote.

**Consequences.** An overwrite writes these lists onto the properties they
were read from, as a plain save does, and a list can no longer land on
another client's properties. When two
clients change the same list at once, the user loses their changes to it
and types them again after reloading, rather than another client's data
being changed unseen. ADR 065 adds keeping the user's version, which
replaces a list whole, even one another client changed.

## 039 — iOS 3.0 birthdays without the omitted-year marker

**Context.** During the 2026-10-23 iPhone SE check, iOS 26.6.1 wrote a
birthday without a year as `BDAY;VALUE=date:1604-07-14`, omitting
`X-APPLE-OMIT-YEAR`. Natel read the placeholder as a birth year. ADR 028
requires the marker.

**Decision.** Without an explicit omitted-year marker, a complete date
whose year is 1604 reads without a year only on a vCard 3.0 whose `PRODID`
has Apple's `-//Apple Inc.//iOS <numeric version>//EN` form. Other years,
partial dates, versions and producers keep their year. An unrelated edit
leaves the birthday property as parsed. Editing its day or month without
entering a year uses ADR 028's Apple form.

**Rejected.** Treating every unmarked 1604 as a placeholder would change
cards without evidence of this iOS convention.

**Consequences.** A real 1604 birth year on a matching iOS card is also
shown without a year. `PRODID` identifies the recorded producer, not
necessarily its latest editor. This narrow interpretation does not restore
parameters removed by another client or rewrite the card merely on read.

## 040 — Optional server-side release checks from a static manifest

**Context.** Self-hosted installations need to discover releases without making
visitors contact a third party. The maintainer accepted server-side checks enabled
by default, a static Pages manifest and a per-browser dismissible notice.

**Decision.** The existing Go process serves authenticated `GET /updates` through
Caddy. It fetches only `https://demo.natel.app/version.json`, on demand, caching
attempts in memory for 24 hours, including failures. `NATEL_UPDATE_CHECKS=false`
disables all requests. A fresh request sends no visitor headers, credentials,
installed version or instance identifier; it has a five-second timeout, no redirects
and a 4 KiB limit. Only a stable semantic version with its exact Natel release link
is accepted. The browser contacts only Natel. Development, preview and demo checks
are disabled. Ignoring stores the release version in the browser; settings still
link to the known release.

The signed-in app checks on opening and daily while in use. Notification
placement, visibility and dismissal follow
[Update notifications](DESIGN.md#update-notifications).

**Rejected.** Browser-side requests: they disclose visitors' outbound addresses.
A new server process or Caddy module: neither is needed for this bounded function.

**Consequences.** This is the sole release-check exception to invariant 2 and amends
ADR 032. Whoever serves the manifest can log the server's outbound IP.
Operators can opt out before first use; a restart clears the cache. Failed checks do not affect contact use.
The documentation and natel.app explain the external request at appropriate lengths.

Amended by ADR 049 for manual checks.

## 041 — Collected change notes and approved single-action releases

**Context.** Public releases need readable notes and a procedure that
accounts for every change. The maintainer wants to start a release once,
read a summary and approve it, with no one else able to start or approve
one.

**Decision.**
- Every pull request adds a note under `.changes/`: user-facing text in a
  category, or `None` with a reason. The release collects them into
  `CHANGELOG.md`.
- The Release action, started by hand with a version, prepares the release
  commit and its summary, freezes it in a Git bundle, and runs the whole CI
  and image build on that exact commit.
- The protected `release` environment then waits for the maintainer's
  approval: sole reviewer, no administrator bypass, `main` only. Every job
  checks who started the run and who reran it.
- After approval, a GitHub App's short-lived token fast-forwards `main` to
  the release commit, never by force, and creates the
  immutable tag. The image and its attestation come first, then the GitHub
  Release, the aliases, and the demo with `version.json`.
- Existing tags, notes and images are never overwritten, and a retry
  resumes where the run stopped. A prerelease or an older maintenance
  release never moves `latest` or the stable demo.

**Consequences.** The notes are still written by hand; the release only
assembles and publishes them after approval. A candidate waits at most
seven days for approval. Pushing `main` and creating the tag aren't atomic,
but a failed run resumes while `main` still matches. Amended by ADR 067 for
Dependabot's pull requests.

## 042 — Preview an import, and flag the cards that look like the book's

**Context.** Importing a file from another client often brings people the
book already has under another UID, which ADR 020's UID check doesn't see,
and the user only finds the doubles once they are in the book.

**Decision.**
- Choosing or dropping a file reads it and shows what the import will do
  before any request: the cards to create, those the book has (ADR 020) and
  those that can't be imported. The user confirms or cancels.
- A card to create looks like a contact of the book when it shares its
  name (ignoring case, accents and extra spaces), an e-mail address (ignoring
  case) or a phone number (Swiss numbers read nationally or
  internationally). The preview lists them with the contact they look like,
  and a box leaves them out of the import. Unticked by default, the import
  behaves as before.
- Nothing is merged or overwritten: a look-alike is either created as it
  is in the file, or not at all.

This amends ADR 020, whose import started on choosing the file.

**Rejected.** Matching on the name alone: a shared address or number
catches a contact renamed in the other client. Leaving look-alikes out by
default: two people can share a name, and a silent skip loses a card.

**Consequences.** An import takes one more click. Detection runs on the
cards the list has loaded, so a card it can't parse is never flagged. Two
cards of the same file that look alike aren't flagged; duplicate merging
stays out of scope. A foreign number written without its country
code reads as Swiss, and may flag an unrelated contact: the box is
unticked by default for such misses. Amended by ADR 085, which reads such a
number with the country the user chooses.

## 043 — The address book in the path of every page's address

**Context.** A reload opened the first book whatever book was shown, and a
contact's address, `/contacts/<id>`, names a card only within a book.

**Decision.**
- A book's pages sit under `/contacts/<book>`, `<book>` being the last
  segment of its href: the list there, a contact at `/contacts/<book>/<id>`,
  a new contact at `/contacts/<book>/new`. The address decides the book
  shown, and switching books is a navigation.
- The settings and the user guide belong to no book and sit at `/settings`
  and `/settings/help`, so no book's name can clash with a page. ADR 076
  moves the guide out of the app.
- `/contacts`, or a book the server doesn't have, opens the selected book,
  else the first. `/contacts/<id>`, a contact's address from before this
  entry, opens that contact in the selected book, else the first, which is
  where it opened then. An id that is also a book's segment opens that book.

**Rejected.** The book as a search param (`/contacts/<id>?book=<book>`): a
smaller change, but it reads as optional while the contact's id depends on
it.

**Consequences.** Every link into a book carries its segment. Two books
with the same last segment, under different parents, share an address: the
first one discovered opens, and the others can't be opened. The former
`/contacts/settings` and `/contacts/new` open the first book's list.

## 044 — A choice of contact label positions

**Context.** Labels beside values use desktop space well; labels above values
leave more width for contact details on phones. Readers may prefer either layout.

**Decision.** Offer Auto (the default), Left and Above for row labels such as Mobile
and Work. Auto places labels above values on small screens and to their left on
large screens. Explicit choices override that at every width. Section titles follow
screen width independently. A live preview accompanies the choice in
Settings → Contacts and list. Store this browser preference alongside the other
display choices.

**Consequences.** Both layouts must work at every supported width and preserve
the same information and actions. A forced left layout leaves less room for long
values on phones. The preference affects reading contacts, not editing them.
ADR 075 removes the choice.

## 045 — The image's healthcheck reads a loopback site, not the admin API

**Context.** The image left Caddy's admin API on because its healthcheck read
it. In a shared network namespace, any process there could reconfigure Caddy
without authentication, collect passwords and read the secret `natel-session`
gives it (ADR 032).

**Decision.** The admin API is off by default. The healthcheck reads an empty
204 that Caddy serves on `127.0.0.1`, port `NATEL_HEALTH_PORT` (2021), then
`natel-session`'s `/healthz`.

**Rejected.** The app's port: what it answers depends on `SITE_ADDRESS`. The
admin API on a Unix socket: the image's `wget` can't reach one.

**Consequences.** No setup needs `NATEL_ADMIN` or a disabled healthcheck.
Caddy holds one more loopback port, which says nothing and is moved on a clash.

## 046 — A setting that keeps sessions to the HTTPS cookie

**Context.** Behind an untrusted TLS proxy, or with Natel's port reachable
around it, an attacker can obtain a plain session cookie for their own
account. A sibling subdomain can plant it in a signed-out user's browser,
making the user work in the attacker's address book.

**Decision.** `NATEL_HTTPS_ONLY_COOKIE=true` makes every sign-in get the
`__Host-` cookie and every request refuse the plain one, regardless of
detected HTTPS. Unset, behaviour is unchanged. Reverse-proxy examples enable
it; documentation recommends it for HTTPS deployments. This amends ADR 032.

**Rejected.** Automatic HTTPS detection: some requests lack a usable
`Origin`, and proxy trust cannot cover a bypass. Always requiring `__Host-`:
plain HTTP deployments must remain possible.

**Consequences.** Protection requires enabling the setting. With it enabled,
browsers cannot sign in over plain HTTP outside `localhost`; documentation
must state this limit.

## 047 — Escape text semicolons in vCard 3.0

**Context.** RFC 2426 §2.3 requires escaped text semicolons. ical.js 2.2.1
shares a text encoder between vCard 3.0 and 4.0 that writes them literally.
An unpatched decoder can display the escape and add backslashes on save;
this affects Nextcloud Contacts (ical.js #1045).

**Decision.** Write escaped semicolons in 3.0 text, including list values,
with a version-specific encoder. Keep structured delimiters and URI values
separate. Retain ADR 024's tolerant decoding. This amends ADR 024.

**Consequences.** Natel writes standard 3.0 text even when another client's
decoder mishandles it. The known limitation and the evidence supporting it
are recorded in `compatibility.md`.

## 048 — Xandikos tested behind the Caddy site its deployment guide documents

**Context.** Xandikos accepted any password in the test setup of ADR 018, so
its leg skipped the wrong-password checks and matched no protected
installation. Xandikos's own `--htpasswd` requires HTTPS with its self-signed
certificate, and its help points to a proxy when there is one.

**Decision.** The suite runs Xandikos behind
`tests/e2e/xandikos.Caddyfile`, the file the deployment guide documents,
in the Caddy image the Dockerfile pins. Every server now checks the password,
so no test skips on it. This amends ADR 018.

**Rejected.** A small Node proxy: no Docker needed, but its refusals would
only have tested the proxy itself.

**Consequences.** The Xandikos leg needs Docker, so it can't run in Claude
Code's web sandbox; Radicale, the default, still does. The site covers one
account.

## 049 — Check for a release immediately from settings

**Context.** Automatic checks cache their result for 24 hours.

**Decision.** In Settings → About and help, a "Check for updates" button requests
a fresh check and displays the result in place. This amends ADR 040.

**Consequences.** Manual checks share a one-minute limit across the instance to
bound outbound requests.

## 050 — Mount only the rows near the viewport above 1,000 contacts

**Context.** A list that mounts every row slows down with the book: measured
on a mini PC, with 10,000 contacts, the list scrolled at 17 frames per second,
and sorting or a first search letter took 1.6 to 2.8 seconds. Up to 1,000
contacts, scrolling held 60 frames per second and every action stayed under
250 ms.

**Decision.** When the list shows more than 1,000 rows, after search and group
filter, only the rows near the viewport are mounted, with
`@tanstack/react-virtual`. The letter sections stay in the DOM at their full
height, so the sticky letters and the rail's anchors keep working. Up to
1,000 rows, every row is mounted. For printing, every row is mounted, whatever
the count. A contact opened from the arrow keys, a direct link or the history
brings its row into view, mounted if needed, and the first row in view is
kept when the layout switches between the phone and the desktop scroller.

**Rejected.** Mounting only the visible rows whatever the count: books of up
to 1,000 contacts would lose find in page and a screen reader's view of every
row, for no noticeable gain.

**Consequences.** Above 1,000 rows, the browser's find in page only finds the
rows near the viewport, and a screen reader's list holds only those rows,
with their position and the section's size. The app's search covers both.
The threshold is a starting value, not measured between 1,000 and 3,000 rows
nor on a phone.

## 051 — The demo's photos are portraits drawn after their characters

**Context.** The maintainer asked for the demo's photos to look like the
characters.

**Decision.** The demo's photos are flat portraits drawn for Natel that evoke
each character by their look, never artwork from the games or from Arcane.

**Consequences.** ADR 027's "no artwork" applies to everything else in the
demo.

## 052 — Group writes follow what a book shows, and ask when in doubt

**Context.** A group is stored either as a group card listing its members
(Apple, DAVx⁵ by default) or as a `CATEGORIES` value on each member
(Nextcloud Contacts, DAVx⁵ in categories mode), and those two don't show
group cards. Natel reads both formats but writes only group cards
(ADR 022), so a group made in Natel stays invisible there. A book shows how
its groups are stored, not which clients use it, nor whether a `CATEGORIES`
value is a group or a tag.

**Decision.** Natel writes each new membership in one format: the group's
own if it has one, else the format chosen or detected for the book, and it
asks when neither is certain. For a contact added to a group, the first
rule that applies wins:

1. The group already exists in one format only: it keeps it, so its
   members are not split between clients.
2. The user chose a format for this book: that one.
3. Every card was read (DESIGN.md "Incomplete address book"), and the book
   has group cards and no `CATEGORIES`: group cards. `CATEGORIES` without
   group cards never sets the format, since its values may be tags.
4. Otherwise Natel asks, when the group is added in the contact form. The
   question preselects `CATEGORIES` for a book with `CATEGORIES` and no
   group cards, and group cards otherwise, including a mixed book (one with
   both). Answering stores the choice for this book. Dismissing stores
   nothing, removes that group from the form and keeps the contact's other
   changes.

The settings page shows each book's choice and lets the user change or
clear it; the page and the question both say which clients each format
suits. A change applies to later memberships only, with no conversion.

The choice is kept in this browser, as in ADR 019, per account and book,
never with the account or the book's address in plain text. A `CATEGORIES`
membership goes in the contact's conditional save and adds no UID.

**Rejected.** Writing both formats: edits in other clients can leave them
contradictory while Natel is closed.

**Consequences.** Choosing `CATEGORIES` doesn't reach existing groups stored
as group cards: a contact added to one stays invisible in Nextcloud
Contacts. A mixed book can show different members per client, and another
browser asks again. This amends ADR 019, since this stored choice is not a
display preference, and ADR 022's format for new memberships.

## 053 — A vCard 4.0 uri is kept as written

**Context.** ical.js reads and writes a 4.0 `uri` value as text, so a save
rewrote every `uri` the user never changed: `GEO:geo:46.5,6.6` became
`geo:46.5\,6.6`, a `PHOTO` data URI `base64\,…`, against ADR 005. Clients,
Radicale among them, still write text escapes in a `uri`. ical.js writes
with the 4.0 types every card that does not open with `VERSION:3.0`.

**Decision.** `keepUrisAsWritten` in `src/vcard/`, a named workaround, makes
ical.js keep every `uri` value as written, as it already does in a 3.0 card.
In a card not declared 3.0:
- Where Natel shows or edits a `uri` (`URL`, `TEL`, `MEMBER`, the photo), it
  decodes the text escapes, as clients do.
- On save, an unchanged value keeps its bytes. A changed or new one is
  written with the text escapes, a new photo included (`base64\,…`, ADR 023).
- In a `PHOTO` or `LOGO` data URI, a run of backslashes piled up before `;`
  is repaired (ADR 024), and a single `\;` is kept as read.

**Rejected.** Writing back the source line of every untouched property: a
broader change than this fix needs, left for later.

**Consequences.** An untouched `uri` survives a save, except a phone number
that moves up when one before it is removed: it is written with the text
escapes. ical.js reads a card with the 4.0 types only when `VERSION:4.0` is
its first property: in a card whose `VERSION:4.0` comes later, a property
whose 3.0 type is not `uri`, such as `GEO`, is outside this entry. Amends ADR 023 and 024.
Amended by ADR 054 for a card whose `VERSION` is not its first property, and by
ADR 062 for a card that opens with neither `VERSION:3.0` nor `VERSION:4.0`.

## 054 — A card's VERSION is moved right after BEGIN:VCARD

**Context.** ical.js reads a card with the 4.0 types only when `VERSION:4.0`
is its first property, and writes a component (`Component#toString`) with
the 3.0 types only when `VERSION:3.0` is. RFC 6350 §6.7.9 puts `VERSION` right
after `BEGIN:VCARD`; RFC 2426 sets no place for it in 3.0. Some cards have it
later (#15). A save of such a card rewrote properties the user never changed,
against ADR 005: in 4.0, `GEO:geo:46.5,6.6` became `GEO;VALUE=FLOAT:0`; in
3.0, `GEO:46.5;6.6` became `GEO;VALUE=FLOAT:46.5,6.6`; in both, `SOURCE`
gained `VALUE=UNKNOWN`.

**Decision.** Before ical.js reads a card, `versionFirst` in `src/vcard/`, a
named workaround, moves a later `VERSION` line, unchanged, right after
`BEGIN:VCARD`. The card is then read, edited and written as the same card
opening with `VERSION`.

**Rejected.** Keeping `VERSION` in place: ical.js would need a workaround
when reading, adding a property and writing.

**Consequences.** A card whose `VERSION` came later is saved with it on its
second line; no other line moves. A card without `VERSION`, which RFC 2426
and RFC 6350 forbid, is outside this entry. Amends ADR 053.
Amended by ADR 062 for a card that opens with neither `VERSION:3.0` nor `VERSION:4.0`.

## 055 — Sign in with Digest where the server asks for it

**Context.** Baïkal ships with Digest authentication (RFC 7616). Natel sent
only Basic, so on a Baïkal left as installed every sign-in failed as a wrong
password.

**Decision.** `natel-session` sends each sign-in `PROPFIND` first without
credentials, and the server's answer picks the scheme. It then sends the
same `PROPFIND` once, signed in that scheme:
- A 401 with a Digest challenge Natel can answer gets Digest, even when
  Basic is offered too.
- A 401 that offers Basic, or no challenge, gets Basic, as does a 207.
- Any other answer picks no scheme, and the next context root is asked the
  same way. A 401 whose challenges Natel can't answer fails the sign-in as
  an unexpected answer.
- The password never goes out in Basic to a server that asked for another
  scheme, which matters on plain HTTP.
- Digest answers the first challenge it can: `MD5`, `SHA-256` and their
  `-sess` variants, with `qop=auth` or without `qop`. A challenge that
  offers only `auth-int` is skipped: it would sign each body.
- The session keeps the credential that worked: the Basic header, or the
  challenge's realm, nonce and opaque with the password's hash, not the
  password.
- `forward_auth` names the request's method and URI to `/auth`
  (`X-Forwarded-Method`, `X-Forwarded-Uri`), and `/auth` signs them. The
  nonce from sign-in serves the whole session, each use counted in `nc`.
- No setting picks the scheme: the server already states it.
- Once a scheme is picked, a 401 or 403 rejects the password at once.

`session/digest.ts` mirrors it for Vite's servers and the e2e helpers. CI
runs the e2e suite against Baïkal in Basic and in Digest, and the image job
runs sign-in and editing through Caddy against Baïkal in Digest.

**Consequences.** A Baïkal left as installed works without a change to its
settings. Each sign-in costs one more request. A server that expires its
nonces, as Apache's `mod_auth_digest` does, ends the session when it does:
the app shows it as expired, and signing in again takes a new nonce. Digest's hash of the password stays in
memory as the password did. This amends ADR 032.

## 057 — A vCard 4.0 `REV` is kept as written

**Context.** A contact page shows the day of the card's `REV` (#28). ical.js
reads a 4.0 `REV` through its `timestamp` value, which drops a UTC offset
(`20261112T143000+0200` read as `2026-11-12T14:30:00`) and garbles the
extended and date-only forms clients write (`2024-03-03T10:10:10Z` read as
`2024--0-3-T3T:10::1`), so the page would show the wrong day or none. No
server receives that value: a save moves `REV` first (ADR 029), and an import
or a move sends the card's text unchanged.

**Decision.** `keepTimestampsAsWritten` in `src/vcard/`, a named workaround,
makes ical.js keep every 4.0 `timestamp` value as written. Natel reads a
`REV` in the forms RFC 6350 and RFC 2426 allow, basic or extended, with or
without time and zone; a value it can't read shows no date. ADR 029's stamp
in a 4.0 card is written in the basic form, `20261112T123000Z`.

**Consequences.** Natel shows the day a 4.0 `REV` names, whatever its form or
time zone. Parsing and serialising a 4.0 card leaves its `REV` as written. The
workaround affects every value typed `timestamp` in a card ical.js reads with
the 4.0 types (ADR 062): `REV`, and a property written with
`VALUE=timestamp`. Amends ADR 029.

## 059 — Every card Natel creates or saves gets a `REV`

**Context.** ADR 029 moves `REV` only on a card that has one, so cards
created in Natel, and cards another client wrote without `REV`, carry no
date, even after a save in Natel. Users ask to sort the list by last change
(#27) and to see when a contact was last modified (#28), which those cards
cannot answer. RFC 6350 §6.7.4 makes `REV` the card's current revision, at
most one per card (cardinality `*1`, §3.3). Neither RFC 6350 nor RFC 2426
requires it.

**Decision.** Each time Natel writes a contact or a group card it creates or
saves, it sets the card's `REV` to the time of that write by the browser's
clock, in UTC, truncated to the second, in the basic form
`20261119T101500Z`: a timestamp (RFC 6350 §4.3.5) in a card whose `VERSION`
is 4.0, a date-time (RFC 2426 §3.6.4) in any other. That covers creating a
contact, saving one (an overwrite after a conflict included, ADR 013 and
038), and creating or updating a group card (ADR 022). A retried write, of a
create (ADR 016) or of a group card, takes the retry's time.
- On a card with `REV`, the first `REV` line, grouped or not (`item1.REV`
  counts), takes the new value. It keeps its group and its parameters except
  `VALUE`, which is dropped: the value written has the RFC's default type.
  Further `REV` lines stay as written (invariant 4), and Natel reads only
  the first.
- A card without `REV` gains one line, `REV:` and the time, with no group or
  parameter.
- The stamp changes no other line.
- An import (ADR 020) and a move (ADR 021) still send the card's own text,
  a missing UID aside, and add no `REV`.

**Rejected.** Stamping imported and moved cards too: their `REV`, or its
absence, comes from the client that wrote them, and those writes send the
original text.

**Consequences.** Every card Natel creates or saves says when. A card gains
a line on its first save in Natel and loses none (invariant 4): it had no
`REV`, and the RFCs allow one. An imported or moved card without `REV` stays
undated until it is saved in Natel. `REV` comes from the clock of the
browser that saves: a client whose clock is off dates its saves wrong, and
sorting by last change places those cards accordingly. This amends ADR 029.

## 060 — A vCard integer, float or boolean is kept as written

**Context.** ical.js reads an `integer`, `float` or `boolean` value as a
number or a boolean, and writes back what it read. A save therefore rewrote
values the user never changed, against ADR 005: `X-ID;VALUE=integer:007`
became `7`, the list `1,2` became `1` and `VALUE=boolean:true` became
`FALSE`. A 3.0 `GEO` holds two floats, so `GEO:46.50;6.60` lost its zeros.
Clients don't write these types for the properties Natel edits.

**Decision.** `keepNumbersAndBooleansAsWritten` in `src/vcard/`, a named
workaround, makes ical.js hold every `integer`, `float` and `boolean` value
of a vCard as the string written, in 3.0 and 4.0 alike: ical.js reads a card
with VERSION 2.1 or none with the 3.0 types and writes it with the 4.0 ones.
iCalendar values stay as ical.js reads them. ical.js also writes a value held
as the string written without escaping it. So when Natel reads the card,
`retypeEditedNumbersAndBooleans` resets each property Natel edits as text to
the default type of the card's version, and decodes the property's value as
ical.js decodes a value of the default type: every `TEL`, `EMAIL`, `ADR` and
`CATEGORIES`, and the first `FN`, `N`, `NICKNAME`, `ORG`, `TITLE`, `URL` and
`NOTE`. A card with VERSION 2.1 or none takes the 4.0 default types. A `uri`
keeps its value as written (ADR 053).

**Rejected.** Retyping such a property only when the user edits its field:
until then an edit elsewhere would still write it unescaped, and RFC 6350
allows none of these three types on the properties Natel edits.

**Consequences.** A value of these types in any other property survives a
save, and “Details not shown” lists it as written. A property Natel edits,
such as `NOTE;VALUE=integer:0042`, shows its value. A save writes it with the
default type (`NOTE:0042`), even when its field is not edited, so an edit is
escaped as text. In a card with VERSION 2.1 or none, a `GEO` is still written
as one 4.0 float list (`GEO;VALUE=FLOAT:46.50,6.60`). `VALUE=float` is still
written `VALUE=FLOAT`, as ical.js writes every VALUE type. Code that reads
one of these values gets a string, not a number or a boolean. ADR 089 extends
this to `utc-offset`, and renames the second function
`retypeEditedValuesHeldAsWritten`.

## 061 — A vCard 3.0 TZ is kept as written

**Context.** ical.js reads a 3.0 `TZ` as a UTC offset, then writes back what
it parsed. A save therefore cut down a value the user never changed, against
ADR 005: `TZ:Europe/Zurich` became `TZ:Europe/`. Clients write the 4.0
time-zone name `Europe/Zurich` in 3.0 cards.

**Decision.** `keepVcard3OffsetsAsWritten` in `src/vcard/`, a named
workaround, makes ical.js hold every 3.0 `utc-offset` value as the string
written, in reading and in writing. Natel shows `TZ` in no field and
never edits it.

**Consequences.** An untouched 3.0 `TZ` read as a `utc-offset` keeps its
value as written on save, as does any 3.0 property written with
`VALUE=utc-offset`. It is listed as written among the card's unshown
properties. Code that one day shows or edits it reads a string, not a parsed
offset. Related to ADR 053, which keeps a 4.0 `uri` as written. Amended by
ADR 062 for a card with `VERSION:2.1`, none or a grouped `VERSION:4.0`, whose
untyped `TZ` is kept as written. ADR 089 extends this to every version, as
`keepUtcOffsetsAsWritten`.

## 062 — Natel reads a card that opens with neither VERSION 3.0 nor 4.0 with the 4.0 types

**Context.** ical.js reads every property of a card but the first with the
3.0 types unless that first one is an ungrouped `VERSION:4.0`, yet edits and
writes the card with the 4.0 types unless it opens with `VERSION:3.0`
(ADR 053, 054). A card without `VERSION`, with `VERSION:2.1` or with a
grouped `VERSION:4.0` was read with one set and written with the other, so a
save rewrote properties the user never changed, against ADR 005 (#19, #49):
`GEO:geo:46.5,6.6` became `GEO;VALUE=FLOAT:geo:46.5,6.6`,
`TZ:Europe/Zurich` became `TZ;VALUE=UTC-OFFSET:EurpeZu`, a note was cut at
an unescaped comma, and
`TEL`, `BDAY`, `ANNIVERSARY`, `SOURCE`, `IMPP` and `PHOTO` gained a `VALUE`
parameter.

**Decision.** `parseWithWrittenTypes` in `src/vcard/`, a named workaround,
reads such a card as if a `VERSION:4.0` line followed `BEGIN:VCARD`, then
drops that line, so ical.js reads the card with the 4.0 types it edits and
writes the card with. Natel does so after it moves `VERSION` first (ADR 054),
when it opens a card and when it reads one for an import.

**Rejected.** Reading it with the 3.0 types: ical.js would need patching
where it edits and writes.

**Consequences.** Natel writes a property the user never changed as in the
same card opening with `VERSION:4.0`, and the card gains no `VERSION`.
ADR 053 applies to such a card in full. Three values Natel picks by the
`VERSION` value keep the 3.0 forms of ADR 008: the `REV` stamp, an edited
birthday and a new group member. A text that is not exactly one vCard, such
as a calendar, two cards or a card whose `BEGIN:VCARD` line ends with a
space or a tab, is never read as a contact: the book counts it among the
cards it could not show, and an import as unreadable. A card nested in it,
such as a vCard 2.1 `AGENT`, is outside this entry, except the outer card's
`NOTE`, which ADR 066 keeps whole.
Amends ADR 053, 054, 061 and 066.
ADR 079 amends this entry for a nested card.

## 063 — Baïkal tested from its release archive

**Context.** Issue #21 asks for the e2e suite to cover current Baïkal. CI
tested Baïkal 0.10.1 from `ckulka/baikal`, whose last versioned tag is
0.10.1, which its rebuilt `latest` still ships, and whose repository,
`ckulka/baikal-docker`, was last committed to on 2025-07-31. Baïkal 0.13.0,
out on 2026-10-19, ships sabre/dav 4.7.1, where 0.10.1 has 4.7.0. Baïkal
publishes no image of its own.

**Decision.**
- The e2e suite builds its Baïkal image from `tests/e2e/baikal/`: the
  `baikal-<version>.zip` asset of the `sabre-io/Baikal` GitHub release,
  checked against the SHA-256 GitHub lists for it, on the official `php`
  Apache image pinned by digest.
- Baïkal runs under Apache with mod_php, which the official `php` image
  ships with the extensions Baïkal needs. The `DocumentRoot` is the
  archive's `html/` folder, whose `.htaccess` sets the `/.well-known`
  redirects; mod_php hands the credentials to sabre/dav.
- The setup of ADR 018 is kept: no install wizard, and a SQLite database
  holding the test user.
- The Basic and the Digest legs run 0.13.0 only: a 0.10.1 leg would add a
  job of about 13 minutes, for the same sabre/dav minor version.
- A new Baïkal release is moved by hand, with its archive's checksum.

**Rejected.**
- `anmutech/baikal`, a fork of ckulka's image that publishes 0.13.0:
  created on 2026-10-27 by one person, an unproven publisher for CI.
- `ghcr.io/aalmenar/baikal`, named on issue #21 as where users moved, with
  nginx and PHP-FPM: a third-party build of the archive, unchecked, on
  unpinned bases.

**Consequences.** Each Baïkal job builds the image before the suite. No e2e
leg runs Baïkal behind nginx and PHP-FPM. Baïkal publishes neither checksum
nor signature, so the SHA-256 GitHub computed at upload guards against a
replaced asset, not a compromised upload. Dependabot moves the `php` tag and
its digest, but cannot see the Baïkal version: a new release is noticed only
by someone checking Baïkal's releases. A regression specific to 0.10.1 would
go unnoticed. This amends ADR 018.

## 064 — A vCard date that is not a date is kept as written

**Context.** ical.js reads and writes a `date`, `time`, `date-time`,
`date-and-or-time` or `timestamp` value by moving characters at fixed places,
without checking that the value is a date. A save therefore changed values the
user never changed, against ADR 005: in a 4.0 card, `ANNIVERSARY:circa 1987`
became `circ 187` and `BDAY:Mai 1987` became `Mai -19-87`. Clients write such
values: a free-text date without `VALUE=text`, or a date in a local notation.

**Decision.** `keepNonDatesAsWritten` in `src/vcard/`, a named workaround,
lets ical.js read and write a `date`, `time`, `date-time`, `date-and-or-time`
or `timestamp` value only when all of these hold:

- the value holds only digits, `-`, `:`, `.`, `+`, `T`, `Z` and `z`;
- the value is ical.js's reading of it with some `-` and `:` left out;
- ical.js reads its write of that reading as that reading;
- ical.js makes of that reading a date with the same digits before any `T`.

Natel keeps any other such value as the string written. Amending ADR 012 for
every version, Natel retypes as text a birthday whose date ical.js does not
read as written. iCalendar values stay as ical.js reads them. ADR 088 adds a condition.

**Consequences.**
- An untouched value that ical.js does not read as a date survives a save
  unchanged, and “Details not shown” lists it as written.
- Natel shows a free-text birthday as written and saves it with `VALUE=text`,
  its commas escaped. ADR 086 amends this for the `VALUE` of such a birthday.
- Natel writes a date ical.js understands as ical.js does, its date part in
  the basic form (`19870412`), and a 4.0 time too: an untouched `10:22`
  becomes `1022`.
- Natel shows as text a few birthdays that ical.js reads as a date only in
  part, such as `20200101T100000+01:00`.
- Natel keeps a 4.0 `timestamp` as written in every form, the extended one
  included (ADR 057), so it shows a birthday typed `timestamp` as text.

## 065 — On an edit conflict, the user picks what to keep, then confirms

**Context.** On a 412 when saving an edited contact, Natel offers to reload
or to overwrite with ADR 013's merge. The maintainer found it unclear what
Natel will write, since the user may not remember what they changed, and
ruled out automatic reconciliation. The merge also can't keep the user's
value of a field changed only elsewhere.

**Decision.**
- On such a 412, Natel reads the card again and shows, before any write,
  each field where the draft or the card read again differs from the version
  edited. A phone, e-mail or address list differs as ADR 038 compares it,
  so nothing an outcome replaces goes unshown.
- The user picks one of the outcomes offered and confirms it, or goes back
  to the form with the draft and the version edited's ETag unchanged, so
  its next save meets the conflict again. Natel writes nothing before that
  confirmation.
- The merge is ADR 013's, under ADR 038's rule. Natel doesn't offer it when
  ADR 038 refuses it.
- Keeping the user's version writes the draft's value of every field the
  form edits but group membership, changed or not. Everything the form
  doesn't edit keeps its value on the card read again (ADR 005). Natel
  writes the lists whole and places addresses as ADR 036 does on an
  overwrite. Natel doesn't offer this outcome when the two cards' `VERSION`
  differ, since the draft is typed for the version edited.
- Keeping the other version drops the user's changes and sends no request.
- In both writing outcomes, group membership follows the user's changes.
  Natel writes onto the card read again with `If-Match` on its ETag, and a
  further 412 shows the conflict again.
- When Natel can't read the card again, it keeps the draft. It never writes
  without `If-Match` and never creates the card again.

**Rejected.**
- Choosing field by field: the list of choices grows with each field in
  conflict.
- Offering only the merge and keeping the other version: the user can't
  keep their value of a field changed only elsewhere.

**Consequences.** The user can undo a change made elsewhere, deliberately
and after seeing it, which ADR 013 prevented. Keeping the user's version
replaces a phone, e-mail or address list another client changed, its labels
and parameters included. The merge stays a choice the user confirms, so ADR
006 holds. A move, a delete and a group write keep their own conflict. This
amends ADR 013 and 038.

## 066 — A note split at its commas is joined back into one text

**Context.** ical.js reads a card with `VERSION:2.1` or no `VERSION` with
the 3.0 types, where `NOTE` holds several values split at each unescaped
comma. It writes such a card with the 4.0 types, where `NOTE` holds one
value, so a save kept only the text before the first comma, against
ADR 005. Clients write unescaped commas in notes.

**Decision.** `joinSplitNotes` in `src/vcard/`, a named workaround, joins
the values of each such `NOTE` back into one text when Natel reads the
card, on display and on import. Natel leaves a 3.0 card's `NOTE` split,
since ical.js writes it back with the 3.0 types, as read, and `readNote`
joins its values to show it.

**Consequences.** Natel shows the whole note and saves it whole. A save
writes the note's commas escaped (`NOTE:hello\, world`), the form RFC 6350
requires, so an untouched note in such a card changes bytes but not text.
Amended by ADR 062, which reads such a card with the 4.0 types: after a
card nested in any card that does not open with `VERSION:3.0`, such as a
vCard 2.1 `AGENT`, ical.js still splits a `NOTE`, and Natel joins it.
ADR 079 replaces that joining.

## 067 — Dependabot's pull requests need no change note

**Context.** ADR 041 makes every pull request add a note under `.changes/`.
Dependabot opens several version updates a month, and each needs a person
to commit a note, usually `None`, before it can merge.

**Decision.** The **Changelog decision** check accepts a pull request opened
by `dependabot[bot]` without a note. It still validates every note such a
pull request adds, and a person adds one when the update changes what users
see or fixes a known vulnerability.

**Consequences.** A security update merges without a note unless a person
writes one, a judgment a new version alone never settles. Only the pull
request's author counts: a person's commits on a Dependabot branch leave the
note optional.

## 068 — Natel reads a content line's values and parameters as RFC 6350 writes them

**Context.** ical.js reads four parts of a content line otherwise than
RFC 6350, and Natel's save of any other field rewrote the untouched property,
against ADR 005:

- In a structured or multi-valued property such as `N`, `ADR`, `ORG`,
  `CATEGORIES` or `NICKNAME`, it reads every `;` or `,` that a backslash
  directly precedes as escaped. It reads `ADR:;;a\\;b;;;;` (street `a\`,
  locality `b`, since §3.4 escapes the backslash and keeps the separator)
  as one street `a\;b`.
- It decodes a parameter value as vCard text, and writes it back without
  encoding it: `X-P="a\\;b"` lost a backslash each time Natel saved the
  card. Neither RFC 6350 nor RFC 2426 escapes a parameter value with a
  backslash. RFC 6868 escapes with `^`, which ical.js reads and writes.
- §5 lets each value of a parameter list be quoted on its own, as in
  `TYPE="home",work`. ical.js reads a quoted value up to its closing quote
  and drops what follows up to the next `;`, so Natel's save lost `work`.
- It reads a parameter without a value, such as `HOME`, only before a named
  one, joined to its name, and drops it at the end of the list: Natel's save
  wrote `TEL;TYPE=a;HOME:1` as `TEL;TYPE=a:1`. vCard 2.1 makes such a
  parameter a type, in any place of the list, and its exports use it, as in
  `TEL;CELL:1`, on which ical.js fails the whole card. 3.0 and 4.0 require a
  name and a value, yet some 3.0 writers emit it too.

**Decision.** `readContentLinesAsRfc6350` in `src/vcard/`, one named
workaround, replaces the three ical.js readers at once, so the order in
which Natel installs its workarounds does not matter. Natel:

- splits a property value at a separator that an even run of backslashes
  precedes, and treats one after an odd run as escaped, in every vCard
  version (ical.js already reads a 2.1 card's `\\` as one backslash);
- holds each parameter value as written, after the `^` escapes, and splits
  a multi-valued parameter such as `TYPE` at every comma, a backslash before
  it included;
- reads a parameter list that holds a quoted value among several one value
  at a time, without its quotes. In a 3.0 or 4.0 card, a bare parameter
  before it joins the next name, as ical.js reads `TEL;HOME;TYPE=a` with a
  `home;type` parameter;
- reads a bare parameter by the card's version. With `VERSION:2.1` or none,
  by 2.1's grammar: as a type, so `TEL;TYPE=a;HOME` has the types `a` and
  `home`, or as an `ENCODING` or a `VALUE` when it is one of their 2.1
  values, so `NOTE;QUOTED-PRINTABLE` keeps its encoding. With any other
  `VERSION`, such as 3.0 or 4.0, grouped or not, as malformed data to keep:
  a trailing bare parameter is read before the last parameter that is not
  `ENCODING` or `VALUE`, so `TEL;TYPE=a;HOME` is read as `TEL;HOME;TYPE=a`.
  On a line with no such parameter, it is read before an empty `TYPE`, so
  `TEL;CELL` is read as `TEL;CELL;TYPE=`. It never joins `ENCODING` or
  `VALUE`, whose value ical.js would then read as a list.

ical.js reads every other line as before, so a 3.0 or 4.0 card without these
forms is written back byte for byte as before.

**Consequences.** Natel shows and saves each part and each parameter value
as the card holds it. It reads `TYPE=h\,cell` as the two types `h\` and
`cell`. Natel's save writes a quoted list in ical.js's form, `TYPE=home,work`,
and adds or drops quotes as a value's characters require, which changes
bytes but not values.

ical.js holds a property's parameters one per name and writes each as
`name=value`, so a save cannot write a bare parameter after a named one. In
a 2.1 card or one without `VERSION`, Natel shows a bare type and the photo of
`PHOTO;ENCODING=BASE64;JPEG`, and opens a card such as one with `TEL;CELL:1`.
Its save writes the types as one comma list, as ical.js writes them:
`TEL;HOME;TYPE=WORK` becomes `TEL;TYPE=HOME,WORK`, which 2.1 readers may
not all read. A bare encoding or value kind is written with its name,
`NOTE;ENCODING=QUOTED-PRINTABLE`. In a 3.0 or 4.0 card, Natel's save keeps
every bare parameter, moved before the parameter it is read with, and Natel
shows and edits every type of the line, but not a bare type of its own. A
card nested in a 2.1 card, such as a 3.0 `AGENT`, follows the outer card's
version.

One gap remains. ical.js holds every parameter but `TYPE` as one value, so
Natel joins such a parameter's quoted list with commas: `X-P="q",r` or
`PID="1.1",2.1`, two values under §5, is written `X-P="q,r"` or
`PID="1.1,2.1"`, one value.

ADR 086 amends this for a 3.0 or 4.0 line whose parameters all lack a value.

## 069 — The contact domain is plain data in `src/model/`

**Context.** Issue #61 asks for contact logic with no I/O and no library
types, which is easier to test, to type-check and to read. Today that logic
calls `src/vcard/` on the parsed card from `src/lib/`, `src/queries/` and the
UI: the contact view reads the organisation with `orgOf`, for instance.

**Decision.** The contact domain is plain data and pure functions in
`src/model/`, which may use pure libraries such as libphonenumber-js but
never ical.js or tsdav. Only `src/queries/` reaches `src/vcard/` and
`src/dav/`, apart from `src/store/session.ts`, which imports `src/dav/` for
the sign-in session. Only `src/vcard/` imports ical.js and only `src/dav/`
imports tsdav. The contact view then reads the organisation from the
`Contact` itself.

**Rejected.**
- The domain in `src/vcard/`: its functions would still take ical.js types.
- A new `src/domain/` beside `src/model/`: two places for one rule.

**Consequences.** Biome `noRestrictedImports` rules enforce these import
boundaries, each added with the step that moves code behind it. Each step is
its own pull request that changes no behaviour and leaves the round-trip
tests in `tests/vcard/` unchanged. A `Contact` keeps the card as read, which
only `src/vcard/` reads and writes, so every property the UI does not edit is
written back unchanged (ADR 005). `src/vcard/` must copy every value the
views read onto `Contact`, so `Contact` grows with each field Natel shows.

## 070 — A parameter given more than once is read as one list

**Context.** A client may write a parameter more than once, such as
`TEL;TYPE=pref;TYPE=work,cell`. When an occurrence after the first holds
a list, ical.js reads the parameter as a list that nests that list. Natel
then throws when it reads the property's types to show them or writes the
card, so the contact can't be shown or saved.

**Decision.** `flattenRepeatedParameters` in `src/vcard/`, a named
workaround, turns each such nested list into one flat list of the values
in their written order, when Natel reads a card, before ical.js builds it.

**Consequences.** Natel shows and saves such a contact. A save writes the
parameter as one list, `TYPE=pref,work,cell`. RFC 2426 §3.3.1 gives both
forms as the same types in 3.0. RFC 6350 says nothing on a repeated
parameter, and Natel reads a 2.1 and a 4.0 card the same way, as ical.js
already does for `TYPE=work;TYPE=cell` in every version. An untouched line
then changes bytes but not types.

## 071 — Sign-in from an SSO proxy's header, mapped to accounts in a file

**Context.** Behind an SSO proxy, users sign in twice: at the provider
and in Natel (#62).

**Decision.** `NATEL_AUTH_MODE` sets how a user signs in:
- `natel_login`, the default: the form only. `natel-session` refuses to
  start if a `NATEL_SSO_*` variable is set.
- `sso`: only the header `NATEL_SSO_HEADER` names.
- `mixed`: the header for mapped users, the form otherwise.

`NATEL_SSO_ACCOUNTS_FILE` maps each SSO user name to a CardDAV account.
`natel-session` never writes or logs the file, the header or the secret.

In `sso` and `mixed`, `natel-session`:
- reads the header only from a request carrying
  `NATEL_SSO_PROXY_SECRET` on a connection to Natel's port from an
  address in `NATEL_SSO_PROXIES`, and refuses a request carrying either
  twice.
  Natel removes both from every request before the CardDAV server;
- refuses to start without `NATEL_SSO_HEADER`,
  `NATEL_SSO_ACCOUNTS_FILE`, `NATEL_SSO_PROXIES` or
  `NATEL_SSO_PROXY_SECRET`, with
  `private_ranges`, `0.0.0.0/0` or `::/0` among the proxies, with a
  secret under 32 characters, or without
  `NATEL_HTTPS_ONLY_COOKIE=true` (ADR 046);
- opens a session from the header on a `GET /session` that finds no live
  session or ends one, under ADR 032's checks;
- ties each session, form ones included, to its sign-in's SSO user
  name, or none, and ends it on the first request whose SSO user name
  differs, which never reaches the CardDAV server. A request whose
  header is not read has none.

With `NATEL_SSO_LOGOUT_URL`, signing out a header session revokes it
and only then opens that URL, since the proxy signs the user back in;
without it, the app hides that session's sign-out button.

This amends ADR 032 and, in `AGENTS.md`, invariants 2 and 3, "Release
update checks" and "Out of scope", which the implementation updates.
ADR 074 makes `NATEL_SSO_PROXY_SECRET` optional behind an explicit
setting. ADR 082 renames the mode `natel_login` to `carddav`.

**Rejected.** Forwarding the header: few CardDAV servers accept it.
`NATEL_TRUSTED_PROXIES` alone: an address is not an identity.

**Consequences.**
- No second sign-in, but each proxy adds the secret. A proxy
  forwarding a client's header lets the client pick its user.
- The accounts file and memory hold every mapped password.
- After a provider sign-out, the session lasts until ADR 032's
  lifetimes end it or a request's SSO user name differs.
- An accounts file change takes a restart.

## 072 — Every session has an id the app sends with each request

**Context.** With ADR 071, once the provider signs in someone else, an
open tab's next `GET /session` opens a session for the new user while the
tab still holds the first user's contacts and edits. A sign-out and a new
sign-in in another tab do the same with the form. The tab would then show
or save the first user's contacts under the second user's session.

**Decision.** Every session has an id, distinct from its cookie's token,
that alone opens or authorizes nothing, so it is no credential under
invariant 3. The app keeps it and the session's SSO user name in memory
only, and sends the id with each `/dav` request and each `DELETE /session`.
`natel-session` never gives two sessions the same id, across restarts
included. `natel-session` refuses, without side effect, a `/dav` request
or `DELETE /session` whose id is missing or not its session's, and
Caddy removes the id before the CardDAV server. When a new session
differs from the one the app held in CardDAV username or in SSO user
name, including a name against none, the app drops its loaded contacts and
unsaved edits before it shows a contact or sends a `/dav` request.
`natel-session` checks the id before ADR 071's header, so a request
refused for its id ends no session.
This amends ADR 032 and ADR 071.

**Rejected.** Comparing user names in the app alone: a request sent
before the app notices the change would still reach the new session.

**Consequences.** A tab never shows or saves one user's contacts under
another's session. The app drops unsaved edits on a change of user. A tab
open on an earlier version sends no id, so its requests fail until it
reloads.

## 073 — A flaw in the standard library blocks a release, not a pull request

**Context.** `natel-session` is checked in a pinned Go image that Dependabot
moves monthly, a week after the image comes out. A flaw fixed in a newer Go
turns every pull request red until then, with no regular way to clear it.

**Decision.** A flaw reported in the standard library of the pinned Go image
blocks no pull request and no push to `main`. It blocks a release: the
release's checks include that report, and a release is not published while it
shows one. The image still moves only by Dependabot's delayed update, or by
hand for a flaw `natel-session` can be made to trigger.

**Consequences.** A vulnerable standard library can sit on `main` for weeks
with nothing red to show it, and the maintainer learns of it when preparing a
release, which that flaw then blocks until the image moves.

## 074 — The SSO proxy's secret is optional

**Context.** ADR 071 requires `NATEL_SSO_PROXY_SECRET`. Where only the
proxy connects from its address, as with Authentik's proxy provider
behind Nginx Proxy Manager, the secret adds a setup step and little
safety (#62).

**Decision.** In `sso` and `mixed`, `natel-session` starts without
`NATEL_SSO_PROXY_SECRET` only with
`NATEL_SSO_ALLOW_PROXY_WITHOUT_SECRET=true`, and then logs a warning at
startup. Without the secret, `natel-session` reads the header under ADR
071's other conditions. `natel-session` refuses to start with the secret
set and the setting true. ADR 071's other guarantees hold. The
deployment documentation and its example keep the secret as the
recommended setup.

**Consequences.** A forgotten secret stops `natel-session` instead of
weakening it, at the cost of one more variable. Without the secret,
anything that connects from a listed address, or through a proxy route
that skips authentication, picks its user.

## 075 — The label position follows the screen width, without a setting

**Context.** ADR 044 offers three positions for row labels. The choice
takes a select, a hint and a preview in the settings for a layout detail,
and every change to the contact page must hold in three layouts.

**Decision.** Row labels sit above values on small screens and to their left
on large ones, as Auto did, with no setting. This replaces ADR 044. Natel
ignores a stored label position.

**Consequences.** Readers who had chosen Left or Above get the automatic
layout and can't change it.

## 076 — The user guide is read on GitHub, not in the app

**Context.** The app bundles the English guide as a page of its own, which
needs its own Markdown renderer and gives the guide a second presentation to
maintain.

**Decision.** The settings link to `docs/user-guide.md` in the public
repository, in another tab. The app has no page for the guide. This amends
ADR 043.

**Consequences.** Reading the guide needs access to GitHub, which a private
network may block. The link opens the guide of the main branch, which can
describe changes the installed version doesn't have. A bookmark to
`/settings/help` finds no page.

## 077 — English when Natel supports none of the browser's languages

**Context.** ADR 019 shows French to a browser that asks only for languages
Natel doesn't have. A German or Japanese reader is more likely to read
English than French, and the documentation and the demo's page are in
English.

**Decision.** When Natel supports none of the browser's languages, it shows
English. This amends ADR 019: a supported language the browser lists, at any
rank, and the user's explicit choice still come first.

**Consequences.** Someone who reads French, and whose browser lists neither
French nor English, now has to choose French on the sign-in screen or in the
settings.

## 078 — Apple's omitted-year marker joined to `VALUE` with a comma is kept as written

**Context.** Some cards join Apple's omitted-year marker (ADR 028) to
`VALUE` with a comma where the semicolon belongs:
`BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03`. An address book moved
from Google Contacts to Radicale holds many (#73). The line is malformed: its
`VALUE` names no value type. In a 3.0 card, ical.js types a birthday by its
value alone and drops `VALUE`. Natel showed the year 1604, and its save of
another field wrote `BDAY;VALUE=DATE:16040503`, which no longer says that the
year is a placeholder, against ADR 005.

**Decision.** A workaround for ical.js and for these cards (invariant 6), in
every vCard version, for a birthday whose `VALUE` is
`DATE,X-APPLE-OMIT-YEAR=<year>`:

- Natel's save of another field writes that `VALUE`, in upper case, and the
  birthday's value as the card holds them.
- Natel reads a full date as ADR 028 reads the marker: without a year when
  the marker names the date's year.
- Once the user edits the birthday, Natel writes it in ADR 028's forms, the
  marker after a semicolon.

**Rejected.** Reading the comma as a semicolon, which repairs the line on any
save: ADR 012 and 028 leave an unchanged birthday as it is.

**Consequences.** The card stays malformed until the user edits its birthday,
so other clients keep reading the year 1604. Natel shows a value that is not
a full date, such as a date with a time, as written. In a 3.0 card, a save
still drops any other parameter that a comma joins to `VALUE`. ADR 086 amends
this for such a parameter.

## 079 — A card nested in another is read with the types of the card that holds it

**Context.** ical.js switches to the 3.0 types at the first property of a
nested card, such as a vCard 2.1 `AGENT`, and keeps them for the rest of the
outer card. It writes the nested card and that rest with the outer card's
types, the 4.0 ones unless the outer card opens with `VERSION:3.0` (ADR 062).
Natel's save of another field then rewrote properties the user never changed,
against ADR 005 (#71): in and after the nested card, `BDAY:19870412` gained
`VALUE=DATE`, `TEL:1` gained `VALUE=PHONE-NUMBER`, and `GEO:geo:1,2` became
`GEO;VALUE=FLOAT:geo:1,2`. ADR 066 joined back only the `NOTE`.

**Decision.** A workaround for ical.js (invariant 6). In a card that does not
open with `VERSION:3.0`, Natel's save writes a property in or after a nested
card, at any depth, as it writes the same line in a card without one: Natel
has ical.js read the whole card with the 4.0 types it writes the card with.
No card gains a `VERSION`. In a card that opens with `VERSION:3.0`, which
ical.js reads and writes with the 3.0 types throughout, Natel retypes as text
a nested birthday that is not a date, as ADR 064 does the card's own.

**Consequences.** Natel reads a card that holds a nested card twice. In a 3.0
card, a nested birthday written in words gains `VALUE=TEXT`. If Natel and
ical.js found different nested cards in a text, Natel would count the card
among those it could not show, rather than save it with a line added or
dropped.

## 080 — Anniversaries and other dates are shown, read-only

**Context.** Apple writes a contact's dates other than the birthday as
`X-ABDATE`, named by the `X-ABLABEL` of its group, and vCard 4.0 has
`ANNIVERSARY`. Both appear only as raw lines among the information not shown,
where a date is hard to look up (#74). A form would have to choose which of
the two properties a card gets, and 3.0, the version of new cards (ADR 008),
has no `ANNIVERSARY`.

**Decision.** The contact page shows every `X-ABDATE` and `ANNIVERSARY` that
has a value, in any vCard version, and Natel never writes them:

- A save writes each one, and its label, back as an unedited property
  (ADR 005).
- Its label is its group's `X-ABLABEL`, unless blank. An `ANNIVERSARY`
  without one is a wedding anniversary.
- A date reads as a birthday does: without a year in the forms of ADR 028,
  039 and 078, and as text when it is not a date (ADR 064). Unlike a
  birthday, a day or month that does not exist reads as text too.
- The information not shown leaves out a date the page shows, with its label.
  An empty one stays there.

**Consequences.** Changing one of these dates still takes another client. A
card that holds the same anniversary in both properties shows it twice. The
page leaves out a time stored with a date; copying the date gives it. A date
in the same group as a phone, an e-mail or a website still loses its label
when the user chooses a type for that one (ADR 030). Dates in other
properties, such as `X-ANNIVERSARY`, stay among the information not shown.

Amended by ADR 084 for a date sharing a group.

## 081 — A new workaround reads malformed data as meant and repairs it when the user edits it

**Context.** Cards hold lines that break their RFC or a client's convention:
a marker joined with a comma (ADR 078, #73), a parameter without a value
(ADR 068), a birthday in words (ADR 064). Natel can often tell what the
writer meant. Each workaround has settled on its own whether a save of
another field may then rewrite the line, and they differ: ADR 064 adds
`VALUE=TEXT` to a birthday in words, ADR 078 keeps its line as written.

**Decision.** A workaround added after this entry, for a malformed line that
Natel can read:

- shows what the line means when one reading is evident;
- on a save of another field, writes the line back with the same value and
  the same parameters: only the line's bytes and its place in the card may
  change, as in ADR 054 and 070;
- writes well formed what the user edits;
- changes a line's value or parameters without the user only when the value
  cannot be read from the line as written, the cause is known and the line
  has one possible reading, as ADR 053 does for a photo.

**Rejected.** Repairing a malformed line on any save: a repair is a guess,
and a wrong one changes many cards without the user knowing and reaches every
synced device.

**Consequences.** A malformed card stays wrong for other clients until the
user edits the field: someone with many such cards edits each one. Natel
offers no repair of a whole address book. The earlier workarounds keep their
behaviour, which this rule does not always match: ADR 064 retypes a birthday
as text, ADR 068 adds an empty `TYPE` beside a parameter without a value, and
a 3.0 save drops another parameter that a comma joins to a birthday's `VALUE`
(ADR 078). ADR 086 amends these three behaviours.

## 082 — The form-only sign-in mode is named `carddav`

**Context.** ADR 071 names the default value of `NATEL_AUTH_MODE`
`natel_login`. The name suggests an account of Natel's own, which doesn't
exist: the form takes the CardDAV server's username and password, and that
server checks them. No release has the setting yet. Once one does, changing a
value breaks the configuration of the installs that set it (#65).

**Decision.** The mode that signs users in with the form only is `carddav`.
It stays the default. `natel-session` refuses to start with `natel_login`,
as with any unknown value. This amends ADR 071, whose other guarantees hold.

**Rejected.** `password`: it reads as a password set for Natel itself.
`form`: it doesn't say whose credentials the form takes.

**Consequences.** An install built from the main branch that sets
`natel_login` doesn't start until its operator changes the value. The other
modes use CardDAV accounts too, which the name `carddav` doesn't tell.

## 083 — What an install can rely on across 1.x

**Context.** 1.0.0 promises that an install keeps working across 1.x
releases without changing its configuration (#65). Outside Docker, a Caddy
that serves other sites holds a copy of Natel's site, which goes stale
whenever a release changes that site.

**Decision.** Across 1.x, these keep their names, meanings and defaults:
- the settings the deployment documentation lists;
- the image's ports, its data path and its user's UID;
- `natel.caddy`, the file that holds Natel's whole site and that another
  Caddyfile imports. It sets no global option and needs nothing defined in the
  Caddyfile that imports it, and its snippets' names start with `natel_`. The
  image serves the same file.

An install that uses Natel's own Caddy files unedited keeps working when an
update replaces them all. No 1.x release requires a new setting or refuses a
value it accepted.

Undocumented variables, the global options of a Caddy that serves other
sites, the versions of the tools an install without Docker needs, and the
Xandikos example are not covered.

**Rejected.** Leaving the copied site out of the promise: each change to it
would be manual work for those installs.

**Consequences.** A poorly named setting or a poor default stays until 2.0.
An operator who edits `natel.caddy` loses the edits at the next update. A new
global option Natel needs still has to be added by hand in a Caddy that
serves other sites.

## 084 — A phone, e-mail or website leaves a shared group rather than its label

**Context.** Choosing a type for a phone, an e-mail or a website removes the
`X-ABLABEL` of its group (ADR 030). When another property is in that group,
such as an `X-ABDATE` or an `X-ABRELATEDNAMES`, it loses its label too, though
the user never edited it, against ADR 005. ADR 036 prevents this for
addresses only.

**Decision.** When the user chooses a type for a phone, an e-mail or a
website that shares its group with another property, shown or not, Natel moves
the edited property to a group of its own and leaves the `X-ABLABEL` with the
others. Once no other property is left in the group, the `X-ABLABEL` goes.
This amends ADR 030, 036 and 080.

**Consequences.** The edited property no longer shares a group with
properties a client may have meant to go with it. When the others are ones
Natel doesn't show, the label stays on the card among the information not
shown.

## 085 — A phone number shows its country code unless it is from the chosen country

**Context.** Showing a number in a country's format, or comparing two
numbers, needs a country. A number stored without a country code doesn't say
which, and Natel read them all as Swiss: a French mobile, 06 12 34 56 78,
showed as a Basel landline, 061 234 56 78. The Local format dropped every
number's country code, so a Rome landline, 06 1234 5678, looked French.

**Decision.** Natel assumes no country: the user chooses one in the
settings. This amends ADR 042.
- A number stored without a country code (+ or a leading 00) reads as one of
  that country in the display, in search and in the import's look-alikes.
  Without a country chosen, it shows as stored.
- A number with a leading 00 that is one valid number as the chosen country
  dials it, and another with 00 read as +, shows as stored.
- Local leaves out the country code only when the rest, read in the chosen
  country, is still the same number. Without a country chosen, every country
  code stays.
- Search finds a number by its national and its international digits,
  whichever the format shows.
- No choice changes the card.

**Rejected.** Guessing the country from the browser's language or region: a
wrong guess shows a wrong number, as Switzerland did.

**Consequences.** Everyone, in Switzerland too, chooses their country once in
each browser to see its numbers without their country code. Until then, a
search with the country code misses a number stored without one, and the
import's preview doesn't match the two.

## 086 — A save of another field keeps a birthday's `VALUE` and a line's parameters without a value as written

**Context.** ADR 081 has a new workaround write a malformed line back with
the same value and the same parameters when another field is saved. Three
earlier workarounds still changed such a line (#75):

- a birthday that is no date, `BDAY:Mai 1987`, was saved with `VALUE=TEXT`
  (ADR 012, 064);
- in a 3.0 card, where ical.js types a birthday by its value and drops its
  `VALUE`, `BDAY;VALUE=DATE,X-OTHER=1:1987-05-03` lost `X-OTHER` (ADR 078);
- in a 3.0 or 4.0 card, `TEL;CELL:1`, whose parameter lacks a value, was
  saved as `TEL;CELL;TYPE=:1` (ADR 068).

**Decision.** Amending ADR 012, 064, 068 and 078, Natel's save of another
field, in every vCard version and in a nested card:

- writes a birthday that is no date ical.js reads, with no `VALUE` or one
  that names a date or time type, with its value as written and no other
  `VALUE`.
- writes a birthday whose `VALUE` names no value type ical.js knows with that
  `VALUE` and its value as written. Natel shows the date that value holds, or
  the value as text.
- writes a 3.0 or 4.0 line whose parameters without a value join no named
  one, such as `TEL;CELL:1` or `PHOTO;ENCODING=b;PNG:`, without a `TYPE` the
  line does not hold, those parameters last.

Once the user edits such a birthday, Natel writes a date in the form of the
card's version, without the `VALUE` it kept. Once the user picks a type on
such a line, Natel writes it as a `TYPE` after those parameters.

**Consequences.** A birthday in words stays without `VALUE=TEXT`, so a client
that reads `BDAY` only as a date keeps failing on it until the user edits it.
ical.js writes a `VALUE` and a parameter name in upper case, so
`VALUE=date,x-other=Ab` is saved as `VALUE=DATE,X-OTHER=AB`, and it leaves
out a `VALUE` that names the property's default type. In a 3.0 card, Natel's
save still drops a birthday's `VALUE` that needs quotes, one holding `:`,
`;`, `"` or a line break. This is amended by ADR 090. A 3.0 birthday that is
a date is still typed by its value: `BDAY:1987-05-03` is saved as
`BDAY;VALUE=DATE:19870503`.

## 087 — A save writes `VALUE` escaped and quoted like any other parameter

**Context.** ical.js writes the `VALUE` of a type that is not the property's
default as it holds it, where it escapes and quotes any other parameter. A
card that holds `TEL;VALUE=a^nb:1`, whose `^n` is the RFC 6868 escape of a
line break, no longer opened once Natel had saved it: the save wrote the line
break itself (#76). The save wrote `TEL;VALUE="a:b":1` without its quotes, so
Natel then read `b:1` as the phone number.

**Decision.** In every vCard version and in a nested card, Natel's save writes
a `VALUE` so that Natel reads the same `VALUE` and the same value from the
saved card:

- a line break, a quote and a caret are written as their RFC 6868 escapes;
- a `VALUE` that holds a `:` or a `;` is written between quotes;
- a comma stays without quotes, which keeps the lines of ADR 078 and ADR 086
  as written.

**Consequences.** A card with such a `VALUE` still opens after a save, and
reads the same. ical.js still writes `VALUE` in upper case, and a caret or a
quote written without its escape is saved escaped, as in any other parameter:
`VALUE=a^b` becomes `VALUE=A^^B`. The limits of ADR 086 on a 3.0 birthday
whose `VALUE` needs quotes stay. ADR 090 amends this.

## 088 — A date that opens with a single `-` is no date

**Context.** ical.js reads `BDAY:-19` as the year -19, and ADR 064 let it,
since the digits match. The edit form can't hold that year, so every save of
the contact failed, whichever field the user edited (#83). RFC 6350 writes a
year in four digits and opens a date without one with `--`.

**Decision.** Amending ADR 064, Natel reads no `date`, `date-time` or
`date-and-or-time` value that opens with a single `-` as a date. Such a value
is kept as written, and such a birthday is shown as text. A `time` may open
with a single `-`, for the hour it leaves out, and is read as before.

**Consequences.** The contact can be edited again, and `BDAY:-19` stays on the
card until the user enters a date. Natel shows `-19`, whose meaning only the
client that wrote it knows.

## 089 — A UTC offset is kept as written in every vCard version

**Context.** ADR 061 keeps a `utc-offset` value as written in a 3.0 card only.
In any other card, ical.js still read and wrote it by moving characters at
fixed places: `TZ;VALUE=UTC-OFFSET:Europe/Zurich` was cut to `Europe/`, and an
empty value, such as a nested card's `BDAY;VALUE=UTC-OFFSET:`, gained a `:` on
every save (#82). A card with a note in words of that type did not open.

**Decision.** Amending ADR 061, Natel's save writes every `utc-offset` value it
doesn't edit as the card holds it, in every vCard version and in a nested card.
Amending ADR 060, a property Natel edits as text takes its version's default
type when its `VALUE` is `utc-offset`, as when it is `integer`, `float` or
`boolean`, so an edit is escaped. iCalendar values stay as ical.js reads them.

**Consequences.** Saving a contact writes `NOTE;VALUE=UTC-OFFSET:a` as `NOTE:a`,
even when the note is not edited. RFC 6350 doesn't allow that type there. In a
3.0 card, ical.js still writes `TZ` without a `VALUE` that names its default
type, and a birthday stays typed as ADR 012 and 086 say.

## 090 — A 3.0 birthday keeps a `VALUE` that needs quotes

**Context.** ADR 086 keeps the `VALUE` of a birthday that names no value type
ical.js knows, except in a 3.0 card when it holds `:`, `;`, `"` or a line
break: ical.js then wrote it as a line no client reads. Since ADR 087 the save
writes such a `VALUE` escaped and quoted, yet a save of another field still
turned `BDAY;VALUE=a"b:ab` into `BDAY:ab` (#87).

**Decision.** Amending ADR 086 and 087, Natel's save of another field keeps
the `VALUE` of a 3.0 birthday that names no value type ical.js knows, whatever
characters it holds, with its value as written, in a nested card too. The
`VALUE` is written as ADR 087 says. An empty `VALUE` names no type: such a
birthday stays typed by its value (ADR 012).

**Consequences.** A date under such a `VALUE` stays as the card wrote it:
`BDAY;VALUE=a"b:1987-05-03` was saved as `BDAY;VALUE=DATE:19870503`, which any
client reads, and is now saved as `BDAY;VALUE=A^'B:1987-05-03`. A 3.0 birthday
with an empty `VALUE` is still saved with the type of its value.
