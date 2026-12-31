# Natel — Design system ("Annuaire" direction)

This document is the source of truth for how Natel's UI looks and behaves: the
rules, the layout, and the choices a reader can't guess from the code. Exact
class sets live in the components and in `src/components/ui/`, exact wording
in `src/i18n/`. The reference HTML files in
`natel-design/`, a local untracked handoff, are visual references only; when
they disagree with this document, this document wins.

## Files

| File | Role |
|---|---|
| `src/index.css` | Tailwind v4 + shadcn tokens, fonts via Fontsource, base layer, `leader` utility |
| `src/components/ui/` | The shared controls, which [ARCHITECTURE.md](ARCHITECTURE.md#source-layout) lists. Button and field recipes are class helpers, and icons have a 2px stroke. Build controls from these rather than repeating classes, and restyle a vendored shadcn primitive with them rather than keeping its defaults |
| `natel-design/natel-annuaire-*.html` | Visual references: identity (palette, type, shapes, motion), sign-in, list and contact page. The contact page's edit mode there is superseded by "Contact page" below |

From the reference files, copy only class names on elements; never their
`<style>` block, inline scripts, placeholder portraits or "Prototype" panel.
Fonts come from Fontsource: no CDN, no Google Fonts URL, no remote images.

## Core rules

1. **Directory grammar.** A contact row reads like a phone directory entry: the part the list sorts by in bold, the other after it, dotted leader, primary phone number right-aligned. The default sort is by first name (**Given** Family, ADR 026); by last name the row reads like a Swiss phone book, **Family** Given.
2. **Red (`brand`) marks position, never action.** Allowed: wordmark, A–Z group letters, the A–Z rail's current letter, the 3px selection bar, the sign-in panel. Forbidden: buttons, links, error states, icons meaning "delete".
3. **Primary action = ink pill.** Destructive actions use `destructive`, always with an icon and a text label.
4. **Two typefaces, strict roles.** `font-display` (Big Shoulders 700) for the wordmark, the A–Z letters (group letters and rail; the system's font outside Latin), screen, state and dialog titles, and avatar initials; never for running text or labels. Everything else is `font-sans` (Work Sans): 400 for text, 600 for what this document calls bold, titles, labels, menu items and the other buttons, 500 for secondary buttons, the address-book switcher, the group filter, the sort pills and the conflict table's field names. Only the contact's name on its page takes 700.
5. **Numbers are tabular.** Phone numbers, dates, counts.
6. **Nothing that sits on the page has a shadow.** Only floating layers: `shadow-float` (menus, popovers, toasts), `shadow-overlay` (dialogs, mobile sheets).
7. **Contact images are round by default, with rounded squares available in settings.** No photo → initials in the display face, in the order the list sorts by (Aline Dessendre → "AD", by last name "DA"), on one of six tints drawn from the card's UID, so a person keeps theirs on every device, while the name is typed, and after a rename. The tints have no red or pink (marks and selection use them) and one lightness, so none stands out. An organisation-only card shows a building icon on the neutral avatar.

## Type scale

Sizes are tokens in `src/index.css` (`--text-*`), used as `text-<name>`; `cn` knows them, so a size never knocks out a colour class.

| Token | Size / line height | Use |
|---|---|---|
| `caption` | 12 / 16px | Counts, hints, kbd |
| `small` | 13 / 18px | Sign-in tabs |
| `body` | 15 / 24px | Running text from `lg` (16px below, so iOS doesn't zoom), and section titles at every width |
| `name` | 17 / 24px | Names in the list, the page's main information |
| `wordmark` | 32px / 1 | "Natel" in the header |
| `letter` | 30px / 1 | Group letters |
| `title-sm` | 36px / 1 | Screen titles on phones |
| `page` | 40px / 0.95 | Settings title from `sm` |
| `title` | 44px / 0.95 | Sign-in titles from `sm` |

Tailwind's own sizes, `text-sm` (14px) to `text-5xl`, cover the rest, apart from the sign-in's giant wordmark.

The list's hierarchy follows what people look for: the name first, then its number, then the photo and the letter that help find it. The group letters mark the position without outweighing the names.

## Layout

**Desktop (`lg`, ≥ 1024px):** full-height grid. Header bar, then the list pane (`26rem` to `34rem` up to 1440px, own scroll) beside the detail pane on `bg-pane`, a shade off the list's white, or lighter than the list in dark (own scroll, content at most `44rem` wide).

**Mobile (< 1024px):** page scroll. Sticky header: wordmark, address-book switcher, settings and the round "+" on one row down to 320px, then the search. No detail pane: opening a contact is a separate route, under a top bar on `bg-pane`.

Sticky offsets use `--header-h`, never hardcoded pixels.

### Wide screens

From 1440px the reading pane keeps the `56rem` it has there and the list takes the extra width, up to `44rem` at 1600px; wider screens give the rest to the reading pane. Rows keep their content and truncate less. The cap keeps a leader short enough for the eye to follow from a name to its number.

## Components

### Header
- Wordmark: live text, in ink in the app header (red only on the sign-in panel and the identity page).
- Address-book switcher: a pill with a chevron. On phones it takes the room the actions leave and truncates the book's name, which the menu shows in full.
- Book menu, below the books (ADR 020): export the selected book as `<name>.vcf` (disabled, still focusable, while the book shows no contact) and import a `.vcf` file.
- Import dialog: first what the import will do (ADR 042): the cards to import, those already in the book, and those that can't be imported, each with its reason. Cards that look like a contact of the book are listed with that contact's name, above an unticked box that leaves them out. Cancel, or the primary "Import N contacts", which has the focus; with nothing to import, or every card left out, only Close, and nothing is sent. Then progress while cards are sent, which can't be dismissed meanwhile; then the counts (imported, already in the book, left out as look-alikes when any, failed) and each failed card with its reason. The list behind fills in as contacts are created.
- Search: `/` focuses it, `Esc` clears it; a `/` hint on desktop while empty, a clear button while not.
- Settings: a gear link, always present, even with no address book. Signing out lives in the settings, so the bar keeps its room for the book's name. Being a link, it gets the discard dialog first when an edit is unsaved. In the settings, it closes them. It carries the dot of Update notifications.
- Sync warning, only when the contacts shown couldn't be reloaded: an alert button before the settings link, in `text-warning`, its label from `xl`. Its panel says when the last sync worked and offers to retry, or, when the server refused the session, to sign in again. A reload that works closes it and confirms in a toast. Nothing shows while sync works; a book that never loaded shows the list's failed state instead.
- New contact: a round ink "+" link, a labelled pill from `lg`, once the server has an address book.

### Dropping a .vcf file
Once the selected book's cards are loaded, a single `.vcf` file dropped anywhere in the window opens the import's preview for that book, as the book menu's import does. While files are dragged over the window, the whole screen is veiled behind a dashed frame with the upload icon and "Drop to import into “<book>”" in the display face; it is hidden from screen readers, which reach the import through the book menu. Another file, or several, gets a toast asking for one `.vcf` file. During an import or behind a dialog, a dropped file is refused before the drop. The browser never opens a dropped file in place of the app.

### Group (letter section)
A two-column grid: the letter, sticky under the list toolbar, then the section's rows. The letter sits centred on its section's first row, never above it.

### Contact row
- The name puts the part the list sorts by first, in bold, the other in regular weight; the full name is in `title`. A card with neither a name nor an organisation shows "Unnamed contact" in muted italic (the muted grey keeps 4.5:1; transparency wouldn't), on its page too.
- From `sm`, a dotted leader runs to the trailing value. On phones the value drops under the name and the leader hides: single-line rows truncate names too much there.
- Trailing value priority: first `TEL` with `TYPE=cell` → first `TEL` → first `EMAIL` → `ORG`. A phone number is in ink from `sm` (muted under the name on phones), the others muted.
- The current contact takes the selection background and the red selection bar.
- On desktop, opening a contact whose row is out of view, as from a direct link, brings the row to the middle of the list. The arrow keys scroll just enough to show the next one.

### Search match under the name

While searching, when neither the name nor the trailing value shows why a
contact was found, the matching value (number, e-mail or organisation) sits
under the name, small and muted, with the match highlighted. Other rows get
no extra line. From `sm` the row has no leader then, and keeps its height. On
phones the match comes between the name and the trailing value, and the image
stays level with the section's letter. When an e-mail or
organisation doesn't fit its line, there or in the trailing value, the text
around the match is cut before the match is.

### Contact selection marker

The selected row's red bar stays at the left edge, 3px wide and 20px high,
vertically centred. It accompanies the selection background for either contact
image shape.

### Contact row leaders

A leader appears only when the full name, the trailing value, its minimum
width and both gaps fit together. When they do not, it hides and gives its
space to the name. Resizing, a name change or a value change recalculates it;
the list pane width and trailing-value limits stay the same. Phones keep
the value under the name without leaders.

### A–Z rail
Right edge, A–Z followed by "#" for most books; absent groups are greyed, hidden from screen readers and out of the tab order. Jumps are instant. Hidden while a search is active. Names that start with a digit, a symbol or a Chinese character share the "#" group at the end of the list.
- Other alphabets: the initials the book holds outside A–Z join the rail, in the order of the browser's language. A–Z is there only when a name starts with a Latin letter, or while the book loads. A group filter only greys letters.
- Accents: letters the browser's language holds equal when it sorts share a section, under the plain one: É is under E, but Å is a letter of its own in Swedish. Letter pairs such as the Czech Ch stay under their first letter.
- From `lg` it is the fore-edge of a thumb-indexed directory: a 32px band along the list pane's whole right edge, on the list's own background, with no line between letters.
- Current letter: the letter of the section at the top of the list turns red (`selection-brand`) on the current contact's background (`selection`), as wide as the band, and up to the screen's edge on phones. It follows the scroll. A letter jumped to stays marked until its section moves, even when the list ends before it reaches the top. On phones, coming back from a contact marks the letter at the top again. No letter is marked while the list loads.
- Height: the cells share the rail's full height, up to 32px each on phones and a 27th of the rail from `lg` (20px at least), and centred beyond that. The letters take three quarters of a cell, up to 16px on phones and 14px from `lg`, outside the size tokens.
- Short rail: when a cell would drop under 15px (letters under 11px), the rail shows letters alternating with dots, from the first to #, the letters spread evenly, as iOS does. A finger sliding along it still maps onto every letter; mouse and keyboard reach the shown ones only. A dot takes the mark for the letters it hides, for the eye only: like the hidden letters, it doesn't exist for screen readers.
- Touch: sliding a finger along the rail follows the letter under it, as native contact apps do; an absent letter lands on the next present one (or the last one before it). The page doesn't scroll meanwhile.
- From `lg`, the rail sits outside the list's scrolling pane, so the whole scrollbar stays clickable.

### List toolbar
The count (announced politely) on the left, the group filter, and from `sm` the first-name / last-name sort toggle on the right. The sort is a display preference, remembered like the language (ADR 026); below 640px only the settings offer it, so the count and the filter share a row.
- It stays in view while the list scrolls: under the header on phones, at the top of the list pane from `lg`. Its measured height, `--list-toolbar-h`, places the sticky letters below it. A jump to a letter lands below it too.

### List states
- Loading: the toolbar shows a loading message in place of the count, with the sort toggle, and the rail shows every letter greyed. Only the rows are skeletons, hidden from screen readers.
- Failed: a state title, a hint and a retry button. An expired session offers to sign in again instead.
- Empty book: offers a new contact and an import.
- No book on the server, an empty group and no search result use the same state block, title and hint only.
- No search result in the chosen group, while another contact of the book matches: the title and the announced count name the group, and a button searches in all groups.
- The detail pane with no contact open shows the wordmark, the invitation to select a contact and the `N` and `?` keys. When there is none to select (no book, an empty one, a failed load), it shows the wordmark alone.

### Incomplete address book
A successful fetch can still leave cards unreadable or missing. Above the
list toolbar, a compact warning box gives the number of cards not displayed,
with a hint to retry or check another CardDAV client, and a retry button.
The message lives in a persistent polite status region, clears on recovery
or a book switch, and stays visible while searching or filtering. If every
card failed, the empty-book state doesn't show. It never claims the cards
were deleted or that Natel knows why they could not be loaded.

### Group filter
Shown only when the book has a group (ADR 022: group cards and `CATEGORIES`). One group at a time.
- Trigger: the address-book switcher's pill, "All groups" by default.
- Menu: built like the book menu, "All groups" first, then "No group", a rule, and each group; "No group" and each group show their number of contacts; the chosen one is checked.
- Filtered: the pill shows the group's name and a × that goes back to every group. For a named group, the count names it. Search applies within the choice; the A–Z rail greys the letters without a contact in it.
- The choice lasts for the session; it goes back to every group when another book is selected, or when the group no longer exists.

### No group filter
"No group" lists the contacts that no group card lists and that have no non-blank `CATEGORIES` value, so they can be given one. It is offered only with the group filter: in a book without groups, every contact would match.
- The pill shows "No group"; the count reads "N contacts", as without a filter, since the pill already names it.
- A contact that joins a group leaves the list once saved; its page stays open, and the filter stays on.
- With every contact in a group, the list says so in the empty-group state.
- The filter ends when the book has no group left.

### Buttons
`buttonClass({ variant, size })` gives every button and button-like link its classes. Variants: `primary` (the ink pill), `secondary` (a grey pill without a border), `destructive` (always icon + label), `ghost` (quiet; an icon-only one has a translated `aria-label`). Sizes `sm`, `md` (default), `lg`, `icon`, `icon-sm`.

Touch targets are ≥ 40px (44–48px on mobile forms). Every interactive element shows keyboard focus: `FOCUS_RING` by default, an inset ring on contact rows and the A–Z rail's letters, the muted background on menu items.

### Buttons inside a field
The password's show button and the search's clear button are ghost buttons 32px high, centred vertically in the field, so they never touch its border. `FIELD_BUTTON_HIT_AREA` extends their touch target to 44px in height without drawing it, and never over the field's text.

### Form fields
`fieldClass()`. Labels above, in bold; hints and error messages below, linked with `aria-describedby`. Invalid fields take `aria-invalid="true"` and a red border. A focused field's border turns ink, doubled by a 1px ring (red when invalid), with the mouse as with the keyboard. Mobile inputs stay at 16px so iOS doesn't zoom.

### Error boxes
`ErrorNotice` is the box that says what failed, on the sign-in screen, in the form's bottom bar and above a contact: a red border on a light red ground, its text in red. An icon at the left, a bold title and a small button at the right of the message are optional; the button goes below when they don't fit.

### Menus
`useMenu`, `Menu` and `MenuItem` make every menu that a button opens. Entries are 44px high, 40px from `lg`. The menu opens on its checked entry, else on the first; choosing an entry closes it and gives the focus back to the button, unless the entry moves it elsewhere. The keyboard is under Accessibility.

### Selects
A select keeps the platform's control, with its list, keyboard and touch behaviour, and draws the chevron of the book switcher and the group filter at its right, in its own text colour.

### Switches
A setting that is on or off and applies at once is a switch: 44 × 24px, its track in `input` when off and in `primary` when on, so it reads without colour from the knob's side. A choice sent later with a form, as in the import dialog, stays a checkbox.

### Sign-in screen
Desktop: a full-height red panel on the left, the form on the right. On the panel's right edge, a full-height column of thumb-index tabs as on a paper phone book (A–B … W–Z), decorative and desktop only; N–P, for Natel, is the white tab. Their labels stay fully opaque: lighter, they fall under 4.5:1 on the red. At the bottom, the tagline and a giant wordmark. A compact language select sits top right and writes the same preference as the settings (ADR 019); on the red panel it is restyled by overriding colour variables locally, never with new colours. Mobile: a red band on top with the wordmark and the language select, on one row from 375px wide, and the form below, so the sign-in button stays in view on a 320 × 568 screen outside the demo. The tagline shows from `lg` only. Below `sm`, the select's label is for screen readers only. Below `lg`, the select is 44px high for touch.

The form has two fields, username and password. There is no server field: the CardDAV server is set by the operator (ADR 014).

Outside a secure context (plain HTTP, except on `localhost`), a warning line says the password can be read on the network. It doesn't block the sign-in: a trusted network over HTTP is a legitimate use, and the browser already flags the page.

Connection errors appear above the form, saying what failed and what to do: wrong credentials, or the CardDAV server not answering behind the proxy. Under the red title, what to do is in the text colour.

An empty field shows its error on blur or on submit; a submit puts the focus on the first field in error, and the error clears as soon as the field is filled in.

### Sign-in through an SSO proxy
Where the SSO proxy signs users in (ADR 071), the sign-in screen keeps its layout and replaces the form with a title, one line and a button. The line says why the proxy didn't sign the user in: it named no one, no address book is set up for them, or the CardDAV server refused or didn't answer. After a sign-out, it says the user is signed out. The button, "Try again" or "Sign in again", loads the page asked for again, for the proxy to sign the user in.

In the settings, a session the proxy opened signs out at the provider's sign-out page. Without one, the Account section has no sign-out button, since the proxy would sign the user straight back in.

## Contact page: a reading view and a form

Clicking a contact opens its page **to read**. "Edit" switches the same route to **the form**. The two are laid out separately, each for its job: the reading view shows only what the card has, in compact rows (but see Contact with neither a phone nor an e-mail); the form shows every field the card can take, labelled. Switching keeps the section the user was looking at in place (see Switching), not every pixel.

Why read first: people mostly look up, call and copy. Numbers must stay `tel:` links, and a keyboard must not pop up on mobile just to read. Per-field autosave is ruled out: each save is a full vCard PUT with `If-Match`, so autosave multiplies conflicts and makes "cancel" impossible.

The page root is `<article data-mode="view|edit">` with a visually hidden `<h1>`. The tab title is the card's `FN` followed by " · Natel". Both states share one column and `src/components/contact-fields.tsx`: sections, type labels and menus, the row buttons.

### Settings
`/settings` (ADR 019): in the detail pane on desktop, its own screen with the contact page's top bar on phones. Sections open like the contact page's, and row labels are in regular weight (see Section titles):
- Account: who is signed in, and sign-out. When the server doesn't confirm the sign-out, the user stays signed in and a toast says so.
- Display: language and appearance (system, light, dark). A change applies at once; there is no save button.
- Contact: which name comes first, and the contact image shape.
- Contact details: the country and the format for phone numbers, and the map addresses open in (automatic, OpenStreetMap, the device's maps app, Apple Maps, Google Maps).
- Group format: each book's (see Group format setting).
- Keyboard shortcuts, desktop only.
- About and help, last (see below).

On phones, the top bar's back link returns to the selected book's list, where it
was left. On desktop, a cross at the title's right, the header's gear or `Esc` does.

### App information and help
In settings, an "About and help" section shows the version, and the source
revision when the build has one. The user guide (ADR 076) and the bug form open on
GitHub in another tab, with `noopener noreferrer`. In French, the guide's link says it is
in English.

### Installing the app

Last in "About and help", a way to install Natel, as the browser offers it: an
"Install Natel" button that opens the browser's own dialog where there is one
(Chromium browsers, Android included), and on iPhone and iPad a line saying to
open the Share menu, then choose Add to Home Screen. Nothing shows once Natel
runs as an installed app, nor in a browser that offers neither.

### Update notifications

A newer stable release puts a small ink dot on the header's settings gear, at its
top right, ringed with the background colour; the link's label becomes "Settings,
new version available". The dot goes away once the settings have shown that
release, and comes back only for a later one. Nothing else in the list announces it.

In the settings' "About and help", the release has a block with a border, without a
shadow, in `bg-muted` on phones and in `bg-background` on the desktop's pane:
"Natel X is available." in bold, a link opening the release notes in another tab
and an "Ignore this version" button. Ignoring stores only the version in this browser and
focuses the line that replaces the block, which links to the latest known release.
That line also says whether server checks are enabled, and makes no "up to date"
claim after a failed check. The demo shows neither the dot nor the server check
status. A check never prevents contact use or asks for a reload.

### Manual update check

A secondary "Check for updates" button follows the release status in About and
help, at the default size like the settings' other buttons, and hidden when
checks are disabled and in the demo. It keeps focus while
checking, with `aria-disabled`; a polite status region announces the result or error.

### New contact
`/contacts/<book>/new` is the form on a blank vCard 3.0 card, with no reading view to go back to. It opens with the focus on the part of the name the list sorts by, and a phone and an e-mail row ready; one left blank is not saved. A missing name is reported on Save, not on leaving the field. Save creates the card in the selected book (`If-None-Match: *`) and lands on its page, read; cancel goes back to the list. A 412 on create is an error, not an edit conflict.

### Sections
The form groups values in this order: phones, e-mails, addresses, birthday, groups, website, nickname, note. The reading view uses phones, e-mails, addresses, website, birthday, other dates, groups, note; the nickname is under the name. Form sections open with a light rule and an icon-led title; the title’s right slot holds the section’s action. Titles follow the number of values ("Phone" / "Phones").

### Reading view identity

The avatar and the name, organisation and nickname sit side by side at every
width. Photos, initials and the organisation icon are 96px below `sm` and 112px
from `sm`, as in the form, using the chosen contact image shape. From `lg`, when
the page's content is at least 32rem wide, they grow to 149px, so beside a
one-line name the image's top is level with "Edit"; narrower, long names need
the room. The form's photo stays at 112px. The image is always centred
vertically on the name alone, however many lines it takes; the organisation and
nickname extend below. The room kept above a one-line name for the image stays
above a longer one. Names and subtitles wrap without
truncation. From `lg`, "Edit" and "Manage" sit on the right, above the name, which
keeps the full width.

### Reading view sections

Below `xl`, section titles sit above the rows, without icons and with light
rules: the list's fixed width leaves the pane too narrow for a title column and
a whole phone number. From `xl`, section titles sit in a left column, on the
baseline of their first line. Row actions are grouped at the right: copy at
the edge of the pane's content and, from `xl`, the section's edit action just
before it on the first row, or at the edge, level with the first line, when the
row has nothing to copy. Below `xl`, the edit action ends the title's row,
above copy. Copy is drawn in the `input` colour until its row is pointed at or it
takes the focus; on touch it has the usual muted colour. Birthday, groups and
note form a separate area. Row labels such as Mobile and Work sit above their
value below `xl` and to its left from `xl` (ADR 075).

### Contact not found
The state block of List states says the contact may have been deleted or moved, with a link back to the list.

### Other dates

The reading view shows a wedding anniversary and any other date of the card
(ADR 080) after the birthday, each in a section of its own, in the card's
order. The title is the date's label, which wraps: Apple's built-in ones are
translated, custom ones show as stored, and a date without one, or with Apple's
"Other", is an "Other date". French says "Anniversaire de mariage", since
"Anniversaire" is the birthday. The date reads and copies as the birthday does,
without an age; a value that is no date shows as stored. There is no edit
action: the form has no such field. What shows is left out of the
information-not-shown dialog.

### Contact with neither a phone nor an e-mail

The reading view shows the "Phone" and "Email" sections, each with the form's
"Add" button instead of a value, which opens the form with that field added and
focused. A blank line on the card counts as neither: the form opens on it
instead of adding a second one.

### Section titles

The reading view, the form and the settings share one style: ink, 600, 15px. The
form alone adds an icon before the title. In the settings, row labels take 400, so
the titles stand out.

### Blank phone and e-mail lines

A blank line the card holds is kept on save, and shows neither in the reading
view nor in the list. A row the form added and the user left blank is neither
saved nor a change to discard.

### Contact image shape preference

Settings offers Round (the default) and Rounded squares under Contact.
The choice applies immediately to photos, initials and organisation icons in the
list, reading view and form, and persists in the browser. It changes only their
display: the crop frame and saved photo stay square.

### Phone number format preference

Under Contact details, the default country for phone numbers comes first, then
the format: Local (the default), International or As stored (ADR 085). Local
leaves out the country code of numbers from that country, or from one that
shares its code (079 000 00 01), and keeps it on all others (+44 20 7946
0958); International shows it on every number; As stored changes nothing. A
leading 00 counts as a country code, unless the number also reads as another
one in the chosen country (ADR 085). A number that doesn't parse shows as
stored, and so does one without a country code until a country is chosen.

The country is not set by default. The countries are listed by name in the
app's language; a chosen name too long for the select ends with an ellipsis.

The country's hint says what it is used for and that contacts don't change.
The format's hint follows both choices: an example number of the chosen
country and, for Local, a foreign one. Without a country it says that numbers
without a country code show as stored, and for As stored, that all do. Both
choices apply at once to the list and the reading view, and persist in the
browser; the form, copy and `tel:` links keep the stored value. Search finds a
number by its stored, national and international digits, whichever the setting
shows. It reads numbers with the chosen country too, and so does the import's
search for look-alikes.

### Card dates preference

Settings offers a switch at the end of Contact details, "Show creation and
modification dates", off by default. It shows or hides the dates line at the
foot of the reading view (see Reading view, item 8) at once, and persists in
the browser. Being a yes or no, it is a switch rather than a select: label on the
left and switch on the right, on one row at every width. The whole row toggles
it, and it is as tall as a select.

### Group format setting

A "Group format" section (ADR 052) opens with a one-line hint: the
format Natel stores new groups in, to match the apps used with each book.
Each book follows, its name over its format in muted text:
Automatic (the default, nothing stored), Group cards, or Categories on
each contact. Its "Change" button, named with the book for screen readers,
opens the group format dialog (see Group format question) in its settings
form: the title names the book, the intro is the question's, and an
Automatic option comes first, saying Natel
detects the format and asks when in doubt. With no group being added, the
options describe their format in general terms and the drawings show the
sample name. The last line says a change applies to memberships added
afterwards and converts nothing, since an existing group keeps its format.
"Save" stores the choice, kept in this browser; Cancel, `Esc` or a click
outside change nothing, and the focus goes back to the book's "Change"
button. Without a book, the section is absent.

### Settings sections

Account, Display, Contact, Contact details, Group format, Keyboard shortcuts
and About and help are separate sections. Display holds language and
appearance. Contact holds which name comes first ("Show first": first name or
last name, the same preference as the list's sort toggle, which also orders
the list) and the contact image shape. Contact details holds the
country and the format for phone numbers, the map preference and the card
dates preference.
Preference labels sit beside their control, 18rem wide, where the settings
column has 32rem, and above it in a narrower one: on phones and in the detail
pane of a small desktop window. A hint sits under its label. Changes apply
without a save button, except the group format, saved from its dialog.

### Reading view, top to bottom
1. Mobile only: a top bar, back left, "Edit" and "Manage" right. The back link names the selected book, so the page says which book it belongs to; with no book, it reads "Contacts".
2. Photo, initials, or the building icon. Desktop: the "Edit" pill and the "Manage" button above the name, at the right.
3. The name, in the text face and in ink, in the order the list sorts by. It is the page's identity: no part of it is muted.
4. Under it, muted: job title · organisation (the organisation is left out on an organisation's own card), then the nickname.
5. Call (primary), Text and Email (secondary), for the first number and the first e-mail; absent when the card has neither.
6. The sections the card has, and only those (see also Contact with neither a phone nor an e-mail). A section's pencil opens the form on that section; on devices that hover, it shows on hover or focus, on touch it always shows.
7. Rows show a type label, a value and its copy button. The label sits to the left or above (see Reading view sections). A birthday, and a website without a label, have no type. Long type labels wrap within their column. No copy button on a phone's touch screen: a long press on a link already offers to copy.
   - E-mails and websites wrap instead of being cut.
   - Phones and e-mails are `tel:` and `mailto:` links. The primary number (first `TYPE=cell`, else the first number) is larger and bold.
   - Each address is one block, as on an envelope, each line only when the card has it: the postal code before the locality and the region after it ("1000 Lausanne, VD"); copying joins the lines with commas. An address whose country is one of these follows its order: the United States ("New York, NY 10001"), Canada and Australia ("Sydney NSW 2000"), the United Kingdom (locality, county and postal code, a line each). Its country field names it in English, in French or by its code; any other spelling keeps the default order.
   - Each address links to a map search on its street, postal code and locality, region and country: a post office box or an extended line would only blur the search. A post office box alone has no link. The map is the one the settings choose (ADR 037); a web map opens in a new tab, the device's maps app (`geo:`) in place.
   - A website is a link only for `http(s)`: another scheme could open a local application.
   - A birthday with a day, a month and a year is followed by the age, muted, from 1 to 130: past that, the year is a placeholder.
   - Groups are chips; each filters the list on its group (see Group filter). On phones, where the list is another screen, it also goes back to the list.
   - The note keeps its line breaks.
8. With the card dates preference on, under the sections, in small muted text: "Created April 18, 2021 · Modified November 12, 2026", the day the card's `CREATED` or `X-CREATED` and its `REV` give, in the interface language. A date the card doesn't have, or that can't be read, is left out; without either, so is the line. While the preference is on, the information not shown leaves out the creation date shown here.

Dotted leaders are used in the list only: they need right-aligned values.

### Edit and Manage on the reading view

An existing contact's reading view has two commands, side by side: "Edit",
then "Manage", which opens the menu of Contact management. Both use the
secondary grey, on desktop and in the phone's top bar, so Call stays the reading
view's only ink pill. "Manage" is a round button with three vertical dots; its
name is in the tooltip and for screen readers. A new contact has no "Manage".

### Form, top to bottom
1. Mobile only: the top bar, back left.
2. Photo, with change and remove buttons beside it, or an add button when there is none; the buttons are centred vertically on the photo.
3. Given name and family name, in the order the list sorts by, then organisation and job title, two by two on every screen so the top stays short. A card needs one of the three names: with none, all three are invalid under one message. An organisation's card is named after it: when an edit changes its organisation or clears the person's name, `FN` follows `ORG` (unless it was a name of its own).
4. Phones and e-mails always, each with a text "Add" button under its last row: the new row appears right above it and takes the focus. Addresses when the card has them, with the same button, the new address's street taking the focus. Birthday when the card has one; groups on an existing card; website, nickname and note when the card has them or the user opened them.
5. Rows: type menu | field | remove button. When the field would get narrower than 10rem, it takes its own line under the menu and the button. A row without a remove button keeps its room, so fields line up. Picking a type rewrites only the card's `cell`/`work`/`home` types and keeps the others (`INTERNET`, `PREF`, `VOICE`…); a type the menu doesn't offer still shows as it is. Phones offer mobile, work, home and other, and an added one starts as mobile; e-mails, addresses and websites offer home, work and other.
   - Address: the extended line (c/o, building), then street, then postal code and locality on one line, then region, then country, whatever the country. A post office box stays as the card has it.
   - Birthday: day / month / year.
   - Website: any URI. A host with a dot typed without a scheme is saved with `https://`. A website the edit leaves untouched never blocks the save.
   - Groups (ADR 022): chips with a ×, and a field suggesting the book's other groups (see Group format question). Group cards never show in the list.
6. Below the sections: one "Add information" menu for absent optional sections. Choosing an entry opens the section and focuses its first field. The menu disappears when every section is open. The information-not-shown link follows (see States).
7. A sticky bottom bar at the foot of the screen, even when the form is shorter: the error count after a failed save on the left, Cancel / Save on the right. Errors, and the conflicts of a group, show **inside this bar**, so they never push the form. An edit conflict opens its own window (see ETag conflict (412)).

### Contact command roles

On the contact page and its form, primary actions keep the ink pill. Field
additions use a plus icon and text, without a border or fill, with a 44px target;
"Add information" also has a chevron. Group chips are small rounded rectangles
with regular text, and the group-entry field uses the usual 44px field.
In the Manage menu, Delete uses destructive text and a trash icon without
a filled pill; its confirmation dialog keeps the destructive button.

### Contact management

What is done to a whole card sits in the reading view's "Manage" menu, built
like the book menu: "Export", "Move to another address book", a rule, then
"Delete contact". The form offers none of them. The availability and
confirmation dialogs of move and delete follow States below.

"Export" saves the card as `<the page's name>.vcf`, with the characters file
systems refuse replaced as in a book's export. The card is fetched again and
written as the server returned it (ADR 020). While it is fetched, the entry
is disabled, still focusable. When it can't be fetched, a toast says the
export failed and nothing is saved.

While a move or a delete runs, "Manage" is disabled, keeps the focus and
shows a spinner, and the form doesn't open.

What stops a move or a delete shows in an alert box at the top of the
reading view, above the contact, scrolled into view and drawn like the
boxes of the form's bottom bar. A conflict has "Reload" only, which reloads
the book; an error has "Close". The box goes away when its button is pressed,
when another move or delete starts and when the form opens. A pressed
button's focus goes to the page's title.

An answer that finds another page open, or the form, which the browser's
history can still reach, goes to a toast instead. A success keeps its usual
toast; a failure's names the contact and says it was not deleted or moved,
may not have been deleted, or may now be in both address books.

### Grouped contact labels (`X-ABLABEL`)
For a phone, e-mail, address and the first website, a non-empty
`X-ABLABEL` in the same vCard group replaces the row's type. Apple built-in
labels are translated; unknown built-ins show without their wrapper. Custom
labels show as stored.

The row's type menu offers its label first, selected, then the usual types.
Choosing a type removes the group's `X-ABLABEL` on save, even when that type
matches the underlying `TYPE`; reselecting the label cancels that. When
another property of the card shares the group, the label stays with it and the
row's property leaves the group. Editing a
value keeps the label. Displayed labels are left out of the
information-not-shown dialog.

### Custom address labels
An address's type menu ends with "Custom…" (ADR 036), which shows a
label field above the address, filled with the address's own label when it
has one other than Apple's built-ins. The label is saved as the group's
`X-ABLABEL`; the address's `TYPE` stays as it was. Left empty, the field
removes the label. A label over an empty address is an error under the
field, since saving drops an empty address. Phones, e-mails and websites
don't offer it.

### Switching
- Enter: "Edit", the `E` key, a section's pencil, or `?edit` in the URL (the same route on mobile).
- A pencil opens the form with that section where its title was on screen, and focuses its first field. Otherwise the top of the page stays in place.
- Leave: Save (then back to the reading view with a toast), Cancel, `Esc` or the back arrow. With unsaved changes, the discard dialog asks first.

### States
- **Field error**: validated on blur and on save, not on each keystroke. A save that finds errors sends nothing, counts them in the bottom bar, scrolls the first one to the middle of the screen and focuses it.
- **Session expired on save**: the bottom bar says so, with a grey "Sign in again" that opens the sign-in screen in a new tab. The form stays as it is, and its next save uses the new session of the same user.
- **ETag conflict (412)** (ADR 065): Natel reads the card again, still saving, then opens a dialog titled "This contact changed elsewhere while you were editing it". The user picks what to keep, then confirms; nothing is written before that. Three outcomes, as radio cards under "What to keep? The ✓ show the result.": "Merge" ("Both, with mine first.", ADR 013), "Keep my version" ("My form, exactly as it is.") and "Keep the other version" ("My changes are lost."). The merge is checked first, else the user's version, else the other version. The primary button names the outcome: "Save the merge", "Save my version", "Discard my changes". "Back to editing", `Esc` and the backdrop go back to the form with the draft as it was. Both writing outcomes write onto the card read again, with its ETag; a new 412 opens the dialog again on the card read then. When the card can't be read again, the bottom bar says so and the draft stays: nothing is written.
- **What changed elsewhere (412)**: under the outcomes, a table of the fields changed here or elsewhere, in the order the form shows them, the given and family names, and the website and its type, on rows of their own, the photo before the note: the field, "My version", "Other version" ("empty" when it has none). On phones the field sits above its two versions. A phone, e-mail or address reads with its type ("+41 79 000 00 01 (Mobile)"), so a change alone of a type the form offers shows. A birthday the form can't read as a date, such as a two-digit year, shows its parts as typed ("Day 14, Month 3, Year 19"); one held as text alone shows that text. A photo shows as a thumbnail. The value the checked outcome keeps is bold with a check; the other one is struck through and muted. A field whose two versions read the same has no row, unless an outcome replaces it: a list or photo whose parameters alone changed elsewhere, or a website label changed elsewhere that reads the same, keeps its row, with "Other details differ" under the other version.
- **List changed on both sides (412, ADR 038)**: when a phone, e-mail or address list the user changed was changed elsewhere too, "Merge" is disabled and says which ("Unavailable: Phones changed here and elsewhere."). "Keep my version" is disabled when the other version has another vCard `VERSION`.
- **Dialogs** (`src/components/ui/dialog.tsx`): a bottom sheet on phones, centred from `sm`. Focus stays inside; `Esc` or a click outside closes, except while something runs. No close button in the corner: the way out is the secondary button, or "Close" when there is nothing to confirm. The main action is on the right, and on top on phones, where the buttons stack full width. The discard dialog offers to keep editing or to discard (destructive).
- **Move** (ADR 021): in the Manage menu, above delete, absent with a single book. It moves the version the reading view showed when its dialog opened. Its dialog names the contact and lists the other books as radio buttons; while the move runs, the focus goes to the dialog's panel. Success lands on the contact's page in the target book, now selected. A card changed or gone elsewhere shows the conflict with "Reload" only.
- **Delete**: the Manage menu's last entry. The dialog names the contact and says it goes from every synced device. It deletes the version the reading view showed when the dialog opened. A 412 offers "Reload" only: there is no version of the user's to push, and deleting a card changed elsewhere unseen is exactly what the ETag prevents.
- **Photo** (ADR 023): the file picker, then a crop dialog with a square frame. The frame has the initial focus and takes drag, pinch, wheel, arrow keys and `+` / `-`; a zoom slider goes from 1× to 4×. The new photo shows in the form before it is saved. On a vCard 2.1 card, or one without a version, only removing the photo is offered.
- **Information not shown**: what the card holds that Natel doesn't show (`X-` properties, `IMPP`, `RELATED`…) is never edited and survives every save (invariant 4). A link under the form, absent at 0, counts them and opens a dialog listing them as the card writes them, so someone who knows vCard can inspect them.
- **Group write failed**: the bottom bar says the contact is saved but some groups were not, each with its reason, and offers reload or overwrite for one changed elsewhere.

### Group memberships when moving

The move dialog includes a paragraph before the actions, associated with the
modal through `aria-describedby`. It warns that the contact may no longer appear
in some groups after moving and asks users to check its groups in the destination
book. It appears for every move, since the server's
current card can contain categories the loaded contact does not yet show.

### Group format question

When a group added in the form gets no format from ADR 052's rules 1 to 3, a
dialog asks as it is added: on `Enter` in the group field, or on a save
that adds the name still typed there. Leaving the field adds a typed name
only when its format is known; otherwise the name stays typed, and nothing
asks. During a save, a delete or a move, `Enter` adds the chip without
asking, and the next save asks.
- Title: how “<book>” should store its groups. The text says other apps
  only see a group in their own format. One sentence then says what Natel
  found, the first that applies: cards that could not be read, groups
  stored both ways, or categories that may be groups or tags. A book with
  no group yet adds nothing, since nothing favours either format. Every
  text in the dialog stays at a line or two, so it gets read rather than
  skipped.
- Two options, stacked as cards with a radio, the checked one with an ink
  border. Each gives its name, then, in ink, what it stores for the group
  being added: Group cards (a card named after the group lists its
  members) or Categories on each contact (each member carries the group's
  name as a tag). Under that, borderless `muted` pills in muted `caption`
  text, a look no button uses, name the apps whose default it is: Apple
  Contacts, iCloud and DAVx⁵ by default, or Nextcloud Contacts and DAVx⁵
  in categories mode. Screen readers hear "Used by" before them.
- Under the options, one sentence in ink asks DAVx⁵ users to pick the
  format of its group mode, since with the other one DAVx⁵ loses the
  groups edited on the phone.
- Beside each option's text, on a muted tile, a drawing shows where the
  group lives, the group in ink and the contacts in grey: one card headed
  by the group's name and listing three contacts, or three contacts each
  carrying that name as a tag. A long name is narrowed to fit, then ends
  with an ellipsis where narrowing would make it unreadable. It is hidden
  from screen readers, since the text says the same. Its only text, the
  group name on ink, keeps 4.5:1 in both themes. On phones the tile is
  smaller, and the sheet scrolls like any dialog when it outgrows the
  screen.
- Categories is preselected for a book with categories and no group cards,
  Group cards otherwise. When the cards read hold groups in one format
  only, the preselected option also carries a "Recommended" badge: a
  pill with an `input` border and no fill, in bold `caption` after its
  name, a look no button uses, inside its label so screen readers read it. A mixed book,
  or one with no group, gets none.
- A last line says the choice is kept in this browser and
  can be changed in settings.
- "Use this format" (primary) stores the choice and keeps the chip. Cancel,
  `Esc` or a click outside store nothing and remove that chip; the form's
  other changes stay.
- A save (pressing Save, or `⌘` / `Ctrl` + `Enter`) that adds a group still
  typed in the field, or that finds a chip still waiting for its format,
  such as one kept after a navigation was stopped, waits for the answer:
  "Use this format" lets it go on, a dismissal stops it and leaves the form
  open, unsaved, without that chip. Leaving the form (Cancel, the back
  arrow, `Esc`) drops a group still typed in the field without asking.
- Focus starts on the preselected option. It goes back to the group field
  after a dismissal, and after an answer given outside a save; a save that
  goes on moves it as any save does.

## Brand assets

The [brand kit](brand/README.md) holds the brand files and their rules.
`theme-color` follows the theme: the brand red in light, the dark
background in dark.

## Dark mode

Natel follows the system setting unless the settings choose light or dark
(ADR 026). `src/index.css` defines every colour token for light and again
for `data-theme="dark"`, each with its `color-scheme`, so native controls and
scrollbars follow. `public/theme.js` sets `data-theme` before the first
paint, so nothing flashes. Components never name a dark colour; the tokens
carry it. The one exception is the dialog overlay, which dims more in dark
(`dark:` follows `data-theme`).

- Very dark greys, never pure black; fields a notch lighter than the surface
  they sit on.
- Ink and white swap: the primary pill turns light with dark text.
- `brand` turns lighter for letters and small marks; large red areas use
  `brand-surface`, which turns darker so the sign-in panel doesn't glare.
- Shadows become a 1px light keyline.
- Photos are never dimmed or filtered.
- `tests/lib/contrast.test.ts` checks the audited pairs in both modes, from
  the hex each token carries in its comment: keep that hex in step with the
  value, and add a pair when a component puts text on a new surface.
- The PWA manifest's `background_color` stays white: a manifest can't vary
  by scheme, so an installed Natel shows a white splash in dark mode.

## Addresses of pages

### Address book in the URL
A book's pages sit under its own path, the last segment of its href (ADR 043): the list at `/contacts/<book>`, a contact at `/contacts/<book>/<id>`, a new contact at `/contacts/<book>/new`. A reload or a shared link opens the same book. Switching books opens the other book's list as a navigation of its own, so Back returns to the book before. `/contacts`, or a book the server no longer has, opens the selected book, else the first one.

### Pages outside a book
The settings, at `/settings`, belong to no book: beside them, the list shows the selected book, and switching books there changes the list and leaves the page open.

### Page not found
An address that is no page of Natel shows the state block of List states, which says so, with a link back to the list. Under `/settings` or a book's path it sits where a contact would, beside the list on a wide screen; outside the directory it is alone on the page.

### Signing in to a page
Opening a page under `/contacts` or `/settings` while signed out goes to `/login?redirect=<that page>`, and signing in opens it. "Sign in again", after the session expired, does the same for the page it was on, except in the edit form, whose own tab stays on the form. Only a path under `/contacts` or `/settings` is followed; anything else opens the list.

## Demo

Only in the demo build (ADR 025), so a visitor always knows nothing is saved. It has two books (ADR 027), so the book switcher and moving a contact have something to show.
- Sign-in: a line above the form says any username and password work and nothing is saved; the privacy note under it says nothing typed leaves the browser.
- Signed in: one reminder per screen. Under the header bar, a line on a grey band starts with the "Demo" mark and says nothing is saved. On phones, where a contact, a new contact or the settings replace the header, the mark sits alone in the top bar instead.

### Demo mark

The "Demo" mark is a pill in the brand's red with white text, in the line
under the header and in the top bar alike: the demo is the one thing a
visitor must not miss, and the grey line alone reads as part of the chrome.
The line itself stays grey, since a full red band reads as an error.

It is the one red that marks no position (core rule 2), and the one small
mark on `brand-surface` rather than `brand` (Dark mode): white on the dark
theme's `brand` falls under 4.5:1.

### Demo direct links

Opening `/contacts` or one of its child routes in the demo starts an
in-memory session named `demo`, without showing the sign-in screen. The
root and `/login` show the demo sign-in form on a fresh load; signing out
returns there.
A reload resets the contacts and opens the requested page directly.

### Demo arrival

On a wide screen, when a book's list is the first page of the directory a
page load shows, the demo opens a full contact beside it (Caitlyn Kiramman
in Runeterra, Aline Dessendre in Expédition 33), so the visitor sees a
contact rather than an empty pane. It happens once per page load: switching
books, even before the list has loaded, or coming back to the list later
leaves the pane empty. A link to a book the server does not have opens
nothing either. Phones keep the list.

## Still not designed

Offline state.

## Drawn but without a vCard mapping

These elements appear in the references, but which vCard property they read and write is not decided. Don't build them until it is recorded in `docs/DECISIONS.md`.

- **Favourite** (top-right of the contact page): no standard vCard property.
- **Editing an "Other date"**: the reading view shows them (see Other dates); how the form would write them is not decided (ADR 080).

## Keyboard shortcuts
Single keys never fire while typing in a field, in a menu, behind a dialog, or with a modifier they don't expect (Shift and AltGr are left to the layout, since some need them for `/` or `?`).

| Key | Where | Does |
|---|---|---|
| `/` | desktop | Focuses the search |
| `↑` / `↓` | desktop | Opens the previous / next contact in the list as shown; with none open, `↓` the first and `↑` the last. A focused row hands its focus on. They don't scroll the page, except past the list's ends. |
| `N` | everywhere | Opens a new contact, when there is an address book |
| `E` | contact page | Enters edit mode |
| `⌘` / `Ctrl` + `Enter` | edit mode | Saves, from a field too (`⌘S` belongs to the browser) |
| `Esc` | everywhere | Cancels the edit, closes the dialog, clears the search; closes the settings on desktop |
| `?` | everywhere | Opens the shortcuts dialog |

The shortcuts dialog shows `⌘` on Apple devices and `Ctrl` elsewhere, and on phones lists only the keys that work there.

## Motion
- Search filters instantly, no list animation. A–Z jumps are instant.
- Hover/press: colour only. Dialogs and toasts fade and slide in; the selection bar fades in on the current row. Menus and panels appear without motion.
- `prefers-reduced-motion` is handled globally by the tokens file; don't add motion that bypasses it.

## Copy and i18n
- FR and EN from day one; FR is ~30% longer. No fixed-width buttons. Every icon-only button has a translated `aria-label`.
- Only list-row names, search matches and trailing values truncate, plus the book's name on phones, in the header and in the top bar's back link. UI labels wrap.
- Natel speaks to the user in the second person: "you", and "vous" in French, never "tu". A choice the user makes, such as a button or a radio card, may speak as the user ("Keep my version", "Garder ma version"). One control never mixes both voices: a label and its hint use the same person, and a hint under a label with no person, such as "Merge", follows the other choices of its dialog.
- French typography: `’` apostrophe, « » with non-breaking spaces, a non-breaking space before `?` and `:`.
- The mobile phone type is labelled "Mobile" in both languages: "Natel", the Swiss word for it, would read as the app's name.
- The French "E-mail" keeps its hyphen on one line: the strings put a word joiner (U+2060) on each side of it, since Work Sans has no non-breaking hyphen.
- Phone numbers show in the format the settings choose. They are stored as they are in the vCard; formatting is display only.
- Search is accent-insensitive, matches name, organisation, e-mail and phone digits, and highlights matches.
- The language defaults to the browser's (ADR 019), else to English (ADR 077). Languages are listed by their own names.

## Accessibility checklist
- Text contrast ≥ 4.5:1; the large A–Z letters, input borders and the focus ring ≥ 3:1, in light and dark (checked by `tests/lib/contrast.test.ts`).
- A grey button has no outline, so its fill differs from `background`, `pane` and `card` by at least 0.05 in OKLCH lightness, in light and dark (same test).
- Every screen and dialog passes axe (WCAG 2.1 A and AA, plus best practices) in light and dark, on desktop and phone (`tests/e2e/a11y.spec.ts`); the states it can't reach against a test server, no address book and an import in progress or failing, are not checked. The empty detail pane's wordmark is a logotype, which WCAG 1.4.3 exempts from contrast: it carries `data-logotype` and the check skips it.
- The `hidden` attribute always wins over display utilities (base layer rule): use it instead of toggling classes.
- List = `<nav aria-label>` + `<ul role="list">`; the current contact has `aria-current`.
- A retry that runs in place, in the sync warning or the incomplete-book box, keeps the focus with `aria-disabled`; when its box goes away, the focus it held moves to the settings link or to the list.
- Dialogs and panels give the focus back to what opened them.
- Menus take the arrow keys and Home/End; `Esc` closes only the menu, wherever the focus is, and returns to the trigger; a click outside closes them.
- The result count is announced (`aria-live="polite"`).
- `<html lang>` follows the language in use.
- The toasts' live region (`role="status"`) is always in the page, so a toast's text is read when it appears.
