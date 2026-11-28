# 2026-11-28 · Nextcloud Contacts

Nextcloud 35.0.2 with Contacts 8.10.0, in the container of the
[Nextcloud test setup](../testing/nextcloud.md), with the Contacts app
installed and the first-run wizard disabled. Both web apps opened in
Chromium 159.0.8154.6 driven by Playwright. Natel 0.7.0 (`fe3078f`, one
release-tooling commit past `1891e84`), built and served by `pnpm preview`.

Setup: the user's book "Contacts", with Leon Green, the example contact
the Contacts app adds. No group format was chosen in Natel beforehand.

## Groups as categories

- A contact "Dana Test" created in Natel and added to a new group "Test
  catégorie": Natel asked how the book stores its groups, and "Categories
  on each contact" wrote `CATEGORIES:Test catégorie` on her card. Nextcloud
  Contacts showed the group "Test catégorie" with Dana in it.
- Dana added to a second group "Test Nextcloud" in Nextcloud Contacts:
  Nextcloud wrote `CATEGORIES:Test catégorie,Test Nextcloud` and a `REV`.
  Natel showed her in both groups.
- Dana removed from "Test catégorie" in Natel: her card kept
  `CATEGORIES:Test Nextcloud` and the `REV`, which Natel updated. Nextcloud
  Contacts listed only the group "Test Nextcloud", with Dana in it.
