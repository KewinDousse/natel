# Compatibility

The summary comes first; each section below gives the claims behind it, with
their evidence.

## At a glance

✅ checked · ✅¹ checked, see the note below the table · ◐ partly checked ·
⬜ not checked · ⚠️ server bug, see [CardDAV servers](#carddav-servers) ·
– not applicable

**Servers**

| Server                               | Status | Limit                               |
| ------------------------------------ | :----: | ----------------------------------- |
| Baïkal                               |   ✅   | Discovery to configure under a path |
| Radicale                             |   ✅   | Not every version or configuration  |
| Xandikos                             |   ✅   | Behind Caddy, with one account      |
| Nextcloud                            |   ✅   | Personal books; see the test setup   |
| SOGo                                 |   ⚠️   | Server ignores a stale ETag on delete |
| RustiCal                             |   ◐    | Sign-in and group books, by hand    |
| Other RFC 6352 servers                |   ⬜   |                                     |

**Synced clients**

| Feature                      | Android (DAVx⁵) | iPhone | Mac |
| ---------------------------- | :-------------: | :----: | :-: |
| Photos                       |       ✅        |  ✅¹   | ⬜  |
| Photo from Safari, cropped   |        –        |   ✅   | ⬜  |
| Birthday without a year      |       ✅        |   ✅   | ⬜  |
| Custom address label         |       ✅        |   ✅   | ⬜  |
| Notes                        |       ✅        |   ✅   | ⬜  |
| Groups                       |       ✅²       |   ✅   | ⬜  |
| Deletion and conflicts       |       ✅        |   ✅   | ⬜  |
| `.vcf` import from Safari    |        –        |   ⬜   | ⬜  |

¹ iPhone photos: in both checks, the cards iOS wrote back held a JPEG, and
an animated GIF showed still.

² Android groups: DAVx⁵ handles one group form, and an edit on the phone
lost a group stored in the other; see
[Groups edited on Android](#groups-edited-on-android).

**Browsers**

| Browser               | Status | Limit                                          |
| --------------------- | :----: | ---------------------------------------------- |
| Chromium              |   ✅   |                                                |
| Safari on iPhone      |   ✅   |                                                |
| WebKit (Playwright)   |   ◐    | Sign-in, list, editing and photos only         |
| Firefox               |   ✅   |                                                |

## CardDAV servers

| Server                               | Evidence                                                               | Limits                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Baïkal                               | The end-to-end suite runs in CI against Baïkal 0.13.0, in Basic and in Digest. | Configure discovery for an installation under a path. Baïkal can serve a stored 4.0 card as 3.0; Natel saves the version it receives. |
| Radicale                             | The end-to-end suite runs locally and in CI.                           | No claim about every version or configuration.                                                                                        |
| Xandikos                             | The same end-to-end suite runs locally and in CI, behind [the documented Caddy site](deployment.md#protecting-xandikos-with-a-password). | Caddy checks the password, for a single account. Other authenticating proxies and Xandikos's own `--htpasswd` are not tested. |
| Nextcloud | The shared suite is configured locally and in CI; see [the Nextcloud test setup](testing/nextcloud.md). | Tested with a synthetic user and personal address books; server-generated books are disabled. Group formats differ from Nextcloud’s Contacts web app. |
| SOGo | Not in the compatibility suite. Direct requests to SOGo 5.12.13, outside Natel, got 201 for a PUT, 204 for a DELETE with a stale `If-Match`, then 404 for a GET of the card (checked on 2026-11-04); 5.12.1 behaved the same on 2026-11-02. | SOGo ignores `If-Match` on DELETE: deleting a contact that changed elsewhere since Natel loaded it deletes it anyway, with no conflict shown, and that change is lost. Reported upstream as [SOGo #6269](https://bugs.sogo.nu/view.php?id=6269). Everything else is unverified. |
| RustiCal | Not in the compatibility suite. Checked by hand against RustiCal 0.19.2 in Docker on 2026-11-23: a group member signs in, sees their own and their group’s address books, and saves an edit in the group’s book. | Everything else is unverified. |
| Other RFC 6352 servers | Not in the compatibility suite. | Compatibility is unverified; group formats can differ. |

Natel authenticates with a CardDAV
[username and password](user-guide.md#sign-in-and-sign-out), typed in
its form or [mapped to an SSO proxy's user](deployment.md#sign-in-from-an-sso-proxy).
The address books must already exist
on the server; [deployment](deployment.md#finding-your-address-books) shows
how to configure Baïkal's discovery.

## Synced clients

Each claim below names the [device check](device-checks/) that supports
it. Public fixtures include cards exported by iCloud and written by DAVx⁵.
They exercise photos, custom labels, birthdays without a year and
properties Natel does not edit.

### Android: DAVx⁵ and Google Contacts

- Photos set in Natel display (ADR 023).
- A custom address label round-trips: Natel's shows in Google Contacts,
  and a rename there shows in Natel
  ([2026-10-29](device-checks/2026-10-29-android.md)).
- Deletions sync both ways, and Natel reports a contact edited on both
  sides as a conflict. A birthday without a year and a note sync both
  ways ([2026-11-22](device-checks/2026-11-22-android.md)).
- In "groups are separate vCards" mode, a group card shows as a label with
  its members, not as a contact
  ([2026-11-23](device-checks/2026-11-23-android.md)).
- One edit on the phone in each DAVx⁵ group mode lost a group
  ([2026-11-23](device-checks/2026-11-23-android.md)); see
  [Groups edited on Android](#groups-edited-on-android).
- With the book set to categories in Natel and DAVx⁵ in "groups are
  per-contact categories" mode, a group made in Natel shows as a label,
  and adding or removing a member syncs both ways
  ([2026-11-27](device-checks/2026-11-27-android.md)).

### iPhone: Contacts and Safari

Checked on an iPhone SE with iOS 26.6.1, except semicolons, checked on an
iPhone 4S with iOS 9.3.6.

- JPEG, PNG and WebP photos display
  ([2026-10-23](device-checks/2026-10-23-iphone.md)), and so do GIF and
  EXIF-oriented portrait JPEG photos, upright
  ([2026-10-29](device-checks/2026-10-29-iphone.md)). The cards iOS wrote
  back held a JPEG in place of the PNG and WebP photos (2026-10-23) and of
  the GIF, an animated one showing still in Contacts (2026-10-29).
- In Safari, a photo from the library opened the crop dialog with Natel
  0.3.1 ([2026-10-23](device-checks/2026-10-23-iphone.md)), and so does one
  taken with the camera from Natel 0.4.1
  ([2026-10-29](device-checks/2026-10-29-iphone.md)). Automated WebKit
  tests do not cover that native picker.
- iOS writes a birthday without a year as 1604 without
  `X-APPLE-OMIT-YEAR`. Natel reads that 1604 as no year only on complete
  dates in iOS-produced vCard 3.0 cards, and unrelated edits leave the
  stored birthday alone (ADR 039). An edit in Natel then in Contacts kept
  it yearless ([2026-10-29](device-checks/2026-10-29-iphone.md)).
- A custom address label round-trips between Natel and Contacts
  ([2026-10-29](device-checks/2026-10-29-iphone.md)).
- Notes sync in both directions, and a note edited alone in Natel kept the
  other fields and the Apple photo's bytes. Group membership, deletion,
  conflict handling and installation from Safari were checked
  ([2026-10-23](device-checks/2026-10-23-iphone.md)).
- A text semicolon Natel wrote as `\;` in vCard 3.0 showed as a single
  semicolon in Contacts, and stayed intact after an edit there
  ([2026-11-23](device-checks/2026-11-23-iphone.md)).

Not checked: importing a `.vcf` through Safari's file picker, other iOS
versions, and iCloud as the server.

### Mac

Native Mac photo checks, including WebP, remain to be completed: iCloud
export/import does not validate those applications.

## Groups

Clients store groups in two ways:

- Separate group cards, the form used by Apple Contacts, iCloud and DAVx⁵
  in its default setup. DAVx⁵ then does not show `CATEGORIES`.
- `CATEGORIES` on each contact, the form used by Nextcloud's web app and
  DAVx⁵ in "groups are per-contact categories" mode. Nextcloud's web app
  does not show group cards; that DAVx⁵ mode shows one as a contact.

Natel reads both forms. When it adds a contact to a group (ADR 052):

1. A group that exists in one form only keeps it.
2. Otherwise the book's format applies, as chosen in Settings → Address books
   or in the question below.
3. With none chosen, a fully read book that has group cards and no
   `CATEGORIES` gets a group card: categories alone may be tags.
4. Otherwise Natel asks which format the book uses, preselecting categories
   for a book that has only them. The answer is kept for that book in this
   browser.

Choose the form your other clients use with the book. Changing it converts
no existing group. Test the setup with your other clients before
reorganising a book.

## Groups when moving a contact

A move copies the contact's card to the other book and leaves group cards as they are.
The move dialog warns about this before confirmation.

- Groups stored as `CATEGORIES` follow the contact, and can appear as new groups
  in the target book.
- Groups stored as group cards stay in the source book. The contact is not in
  them in the target book, and is again if it moves back with the same UID.

Check the contact's groups in the target book after moving it. An existing group
card there can already include the contact's UID.

## Known interoperability behaviours

### Semicolons in Nextcloud Contacts

vCard 3.0 requires text semicolons to be written as `\;`
([RFC 2426 §2.3](https://www.rfc-editor.org/rfc/rfc2426.html#section-2.3)).
Natel writes that form and decodes it back to a semicolon. vCard 4.0 text
can contain a literal semicolon.

Unpatched ical.js 2.2.1 does not decode `\;` in plain text values. A client
using that decoder can show the backslash, then double it when saving.
Nextcloud Contacts is affected by this upstream issue
([ical.js #1045](https://github.com/kewisch/ical.js/issues/1045)). Natel
patches the decoder rather than writing nonconforming 3.0 text.

The library behaviour was reproduced locally on 2026-11-05. The Nextcloud
Contacts web interface was not exercised for this case; this is distinct
from the Nextcloud CardDAV server checks above. Contacts on an iPhone 4S
with iOS 9.3.6 showed a single semicolon
([2026-11-23](device-checks/2026-11-23-iphone.md)); current iOS and a Mac
were not checked. Avoid editing affected text in a client that displays an
extra backslash.

### Yearless birthdays from Apple Contacts

Apple's unmarked year 1604 convention needs special handling in Natel
(ADR 039); see the [iPhone checks](#iphone-contacts-and-safari).

### Group formats

Nextcloud Contacts does not show group cards. For a book you use with it,
choose categories; see [Groups](#groups). With categories, a group made in
Natel shows in Nextcloud Contacts, and adding or removing a member syncs
both ways ([2026-11-28](device-checks/2026-11-28-nextcloud.md)). For
DAVx⁵, see [Groups edited on Android](#groups-edited-on-android).

### Groups edited on Android

> [!WARNING]
> DAVx⁵ handles one group form, set by its "Contact group method" setting.
> On the phone, it lost groups stored in the other form
> ([2026-11-23](device-checks/2026-11-23-android.md)):
>
> - In "groups are separate vCards" mode, its default, a contact added to
>   a group on the phone no longer had its `CATEGORIES` afterwards. Other
>   edits were not checked.
> - In "groups are per-contact categories" mode, a group card shows as a
>   contact. A phone number added to it on the phone turned it into a
>   plain contact: the group and its membership were lost, and the member
>   contacts remained. Other edits were not checked.

For a book synced with DAVx⁵, choose its format in Natel's Settings →
Address books: group cards for "groups are separate vCards", categories for
"groups are per-contact categories"; see [Groups](#groups). Groups already
stored in the other form stay in it, and Natel adds new members to them in
that form, so they remain exposed to the loss above. Categories with
"groups are per-contact categories" sync both ways
([2026-11-27](device-checks/2026-11-27-android.md)).

### Photos rewritten by iPhone Contacts

The [iPhone checks](#iphone-contacts-and-safari) found photos converted to
JPEG and an animated GIF shown still, without establishing a standards violation.

## Browsers and installed app

Automated browser tests use Chromium, with desktop and phone viewports.
They include accessibility checks in light and dark themes. Sign-in also
runs in Firefox, and sign-in, the list, editing and photos in WebKit,
Safari's engine. All of Natel was checked by hand in Firefox 160 on
Windows 11 ([2026-11-22](device-checks/2026-11-22-firefox.md)). Phone
emulation does not replace a test on a physical phone, and Playwright's
WebKit does not replace Safari itself. Use a current browser and report
issues with its version and device.

The app has an installable manifest. Installation depends on the browser's
support and normally requires HTTPS; it adds no offline mode.

## vCards and book size

Natel creates vCard 3.0 contacts and edits the version it reads, including
4.0. The UI covers a subset of fields. Other properties, parameters and
groups are retained; serialisation may normalise line folding, property
case and equivalent parameter forms. See the preservation tests in
[`tests/vcard/`](../tests/vcard/) and [decisions](DECISIONS.md).

The selected address book is loaded in full, including inline photos;
search then runs locally. This is intended for personal address books.
There is no published large-book benchmark or incremental synchronisation.

## Standards checks

[`tests/vcard/rfc.test.ts`](../tests/vcard/rfc.test.ts) checks selected
requirements directly against expected wire text, without reparsing the
output with the serializer's library: vCard 3.0 text escaping and structured
delimiters (RFC 2426 §§2.3–2.5), vCard 4.0 text escaping (RFC 6350 §3.4),
CRLF framing, unfolding and UTF-8 folding (RFC 6350 §§3.2–3.3), and parameter
encoding (RFC 6868 §3). The suite also checks tolerance of text birthdays,
which are outside RFC 2426's BDAY value types.

[`tests/dav/rfc.test.ts`](../tests/dav/rfc.test.ts) uses the real `tsdav`
client with handwritten XML responses: selected requirements are tested for
principal and address-book discovery (RFC 6764 §6, RFC 5397 §3, RFC 6352
§7.1.1), DAV property requests and multiget bodies (RFC 4918 §9.1,
RFC 6352 §8.7), encoded hrefs, XML namespaces, entity references, CDATA,
mixed property statuses and per-resource 404 responses (RFC 4918 §§8.3,
13–14), and conditional writes and conflicts (RFC 9110 §§13.1.1–13.1.2,
15.5.13). These checks exercise Natel, not the servers in the matrix.
The suite also tests multiget batches with several hrefs (RFC 6352 §8.7),
a default DAV namespace (RFC 4918 §17), and strong entity tags returned by
PUT (RFC 6352 §6.3.2.3).

Multiget sends `Depth: 0` as required by RFC 6352 §8.7. The RFC's examples
use `1`; [erratum 4610](https://www.rfc-editor.org/errata/eid4610) proposes
that value but remains Reported as of 2026-11-05. The full end-to-end suite
passed with `0` against Radicale, Xandikos, Baïkal and Nextcloud on that date.


These are targeted checks, not certification of full RFC compliance. The
preservation tests and server end-to-end tests cover different guarantees.
