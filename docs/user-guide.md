# Using Natel

## Sign in and sign out

Use the credentials of the CardDAV server configured by the person running
Natel. There is no Natel registration or password reset. If your server
requires an application password, use it here.

You stay signed in on this browser, across reloads and browser restarts,
until you sign out, for 7 days at most, or 12 hours without using Natel.
Restarting Natel on its server signs everyone out. Your password stays on
the server running Natel, in memory, never in your browser. On a shared
computer, use **Settings → Sign out** before leaving.
Where your organisation signs you in to Natel, that button signs you out of
your organisation too, or is missing: sign out on your organisation's side.
A password manager can fill the sign-in form for you.

## Find a contact

Choose an address book from the menu next to Natel's name. Search matches
names, phone numbers, email addresses and organisations. When the list's row
doesn't show what matched, it appears under the name. Use the A–Z index
when no search is active; on a touch screen, slide along it to browse.
A group filter appears when the book contains groups.
On a contact's page, choose an address to look it up on a map: by
default Apple Maps on Apple devices, your maps app on Android, and
OpenStreetMap elsewhere. Settings also let you choose the map, the
language, theme and which name comes first.

## Phone numbers

In **Settings → Contact details**, choose the **Default country for phone
numbers** to tell Natel where numbers written without a country code, such as
06 12 34 56 78, are from. Until you do, they show as stored, and searching for
one with its country code doesn't find it. The import's preview uses the
country too, to recognise a contact you may already have.

**Phone format** then chooses how the numbers Natel recognises show:

- **Local**: without the country code for numbers from that country, or from
  one that shares its code, and with it for all others.
- **International**: with the country code.
- **As stored**: exactly as stored in the contact.

Your contacts don't change: calling, copying and editing use the number as
stored. Both choices are remembered in this browser.

## Contact image shape

Contact photos, initials and organisation icons are round by default.
In **Settings → Contact**, choose **Contact image shape** to use
rounded squares instead. The choice is remembered in this browser and applies
to the list, contact pages and forms. It does not change the saved photos.

## Creation and modification dates

In **Settings → Contact details**, turn on **Show creation and modification
dates** to show, at the foot of a contact's page, the day its card was created
and last modified, when the card records them. The choice is remembered in
this browser.

## Anniversaries and other dates

A contact's page shows its wedding anniversary and its other dates, such as
those added in Apple Contacts, each under its label. Natel can't edit them
yet; saving the contact keeps them.

## Edit, create, move or delete

Open a contact, then choose **Edit**. Changes are sent when you choose
**Save**, not while you type. **Cancel** discards the draft after confirmation
when it has changed. Fields Natel does not display are preserved on save;
vCard formatting can be normalised.

A contact can have several addresses. Each one can take an extended line
(c/o, building) and, from its type menu, a label of your own, such as
"Chalet", saved the way Apple Contacts and DAVx⁵ save theirs.

Use **New contact** to create a card in the selected book. On a contact,
the three dots (**Manage**) open a menu. **Move to another address book** moves
the card between existing books. **Delete contact** removes it from the server and
therefore from your other synced devices. Export a backup before a large
reorganisation.

## Photos

In edit mode, choose **Add photo**, or **Change photo** when the contact
already has one, select an image and crop it or keep the whole image.
**Remove photo** removes it when the contact is saved. Large photos are
reduced, hidden metadata is removed, and formats or orientations that need
conversion are prepared for synced clients. Existing photos are left alone
when you edit other fields.

A server or reverse proxy can reject a card for its size. If saving fails,
the draft stays open. See [troubleshooting](troubleshooting.md#photos-and-large-cards).

## Groups

On a contact's page, choose one of its groups to show only that group's
contacts in the list. In the list's group filter, **No group** shows the
contacts that are in none, so you can add them to one.

Use the groups section in edit mode to add or remove a membership. Natel
reads group cards and per-contact categories, and a group that already
exists in only one of them keeps it. A new group follows the book's format; when
the book doesn't show it clearly, Natel asks once and keeps the answer for
that book in this browser. **Settings → Group format** shows or changes
each book's format: a change applies to the groups a contact joins
afterwards, and converts nothing. Pick the format of the other apps you use
with the book; see [compatibility](compatibility.md#groups). If you use
DAVx⁵, pick the format of its group mode: otherwise it loses the groups you
edit on the phone.

## Import and export

Open the address-book menu and choose **Export** to download the whole
selected book as a `.vcf` file. To download a single contact, open it and
choose **Export** in the three-dot menu. Exports can contain personal data; store
them somewhere private. Natel reports an incomplete fetch rather than producing
an incomplete export.

**Import a .vcf file…**, or a `.vcf` file dropped anywhere on the window,
imports into the selected book. Nothing is sent before a preview shows the
cards to import, those already in the book and those that can't be
imported. Cards with a UID already in that book are skipped, not merged or
replaced. Cards that look like a contact of the book, by name, email or
phone number, are listed with that contact, and a box leaves them out of
the import; nothing is merged. The result shows imported, skipped and
failed cards. An import with failures is not rolled back; check the result
before importing again.

## Concurrent edits

If a phone or another client changed a contact after Natel read it, saving
writes nothing and opens a conflict window. It lists each field changed here
or elsewhere, your version beside the other one, and a ✓ marks what your
choice keeps.

**Merge** applies the fields you changed to the other version. It is
unavailable when a phone, email or address list you changed was changed
elsewhere too. **Keep my version** saves your form exactly as it is.
**Keep the other version** discards your changes.

Nothing is written until you confirm, and **Back to editing** returns to your
draft. If the contact changes again before the save, the window opens again
on the new version.

When a group card changed elsewhere, the bottom bar offers **Reload**, which
discards your draft, or **Overwrite with my version**, which applies only
this contact's group change to the current group card.

A conflict while deleting offers a reload so you can inspect the contact
before deciding to delete it again.

## Keyboard and installation

On a desktop, press **?** to see keyboard shortcuts. **/** focuses search,
**N** creates a contact, and **Ctrl/⌘+Enter** saves an edit.

To install Natel, use the browser's install command or **Add to Home Screen**
where available. The installed app still needs network access and follows
the same session rules as a browser tab.

## Update notifications

When your server's update checks are enabled, a small dot on the settings icon
tells you a newer release is available. It goes away once you have opened the
settings. There, under About and help, the new release stands out with a link to
its release notes. Ignoring a version stops highlighting it on this browser;
another release is highlighted again. The seen and ignored versions are stored as
browser preferences. If browser storage is unavailable, they last for this tab only.

Settings also shows the installed version, whether checks are enabled and the
latest release when known, including one you ignored. A failed automatic check is silent and
does not mean the installation is up to date. The person hosting Natel controls checks
in the [deployment configuration](deployment.md#update-checks) and installs updates.
The dot is hidden in the demo.

## Check for updates now

Choose **Check for updates** in Settings → About and help to check immediately.
The button is hidden when checks are disabled; manual checks are limited to once
per minute.
