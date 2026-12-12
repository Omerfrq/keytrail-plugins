# keytrail-plugins

![The Keytrail Gallery: plugins that open your values and rows their own way, sealed and signed](docs/gallery.webp)

The **Keytrail Gallery**: plugins made and signed by Keytrail, for the [Keytrail](https://keytrail.studio) database
client. In Keytrail, open **Settings → Plugins → Gallery**, pick one, and press **Add**.

Keytrail reads `index.json` from this repository, checks its signature (`index.json.sig`) with the key built into the
app, and checks every file's sha-256 before installing anything. A plugin runs sealed: it sees only what it's handed,
and reaches the internet only where its manifest says and you allowed it.

## In the Gallery

| | Plugin | Kind | What it does | Needs |
|---|---|---|---|---|
| <img src="plugins/jwt/icon.svg" width="28" alt=""> | [JWT](plugins/jwt) | Value view | Who a token is for, when it ends, what it claims. Decoded here; the token goes nowhere. | Keytrail 1.2 |
| <img src="plugins/timestamps/icon.svg" width="28" alt=""> | [Timestamps](plugins/timestamps) | Value view | Times stored as numbers (seconds, milliseconds, microseconds) or dates, in your time, UTC and how long ago. A 12- or 24-hour clock. | Keytrail 1.2 |
| <img src="plugins/map/icon.svg" width="28" alt=""> | [Map](plugins/map) | Value view | A place in a cell on a world map: PostGIS geometry, WKT, GeoJSON, latitude and longitude. Its length or area. | Keytrail 1.2 |
| <img src="plugins/map-view/icon.svg" width="28" alt=""> | [Map view](plugins/map-view) | Result view | Every row on show on a world map, as pills with a price or name, grouped when there are many. | Keytrail 1.3 |

None of them uses the internet: the maps are drawn from Natural Earth's data, bundled in the plugin.

## Two kinds

- **Value view.** One value, its own way. Open a cell whose column or value the plugin says it shows, and it opens in
  the value panel beside the table, with Keytrail's own view of the value one click away.
- **Result view.** All the rows on show, its own way. It's a button beside JSON and Table at the top right of a
  database tab, offered when the plugin says it shows one of the columns. It gets the rows as the table has them
  (the query bar's filter and sort applied), up to 10,000.

## What a plugin can and can't do

Every plugin runs in a sealed view of its own (web contents apart from Keytrail's window, in a session held to the
hosts it's allowed), with a Content Security Policy Keytrail writes from its manifest:

- **It sees** only what it's handed: the one value you open (value views) or the rows on show (result views), with
  their column names and types. No other tables, no connections, no passwords: there is no API that reads them.
- **It reaches** nothing on the network unless its manifest lists the host and you allowed it. An update that asks for
  a new host waits for your Allow.
- **It can't** reach Keytrail's window, storage or files; open windows or navigate; use WebRTC, workers or frames; use
  the camera, microphone or location; or put text on the clipboard unless you just clicked or typed in it.
- **It's recorded.** What each plugin showed is in Keytrail's Activity: "Map view showed 5,000 rows of deliveries".

## Writing one

[docs/writing-a-plugin.md](docs/writing-a-plugin.md) covers the manifest, the API, settings, and trying a folder in
Keytrail before it's in the Gallery. [docs/listings.md](docs/listings.md) covers the listing: its words, picture and icon.

## Layout

```
plugins/<name>/
  keytrail-plugin.json   the manifest (id starts with "keytrail.")
  listing.json           summary, description, for (connection kinds), license, updated, whatsNew, keytrail (min version),
                         howTo (two or three short steps shown as "How to use it")
  preview.html           a still of the plugin in use, made-up data only (the picture is public)
  preview.webp           preview.html drawn by scripts/preview.mjs; shown at the top of the listing
  preview.png            the same picture for Keytrail 1.2.0, which shows only PNGs (not needed when keytrail ≥ 1.2.1)
  icon.svg               its mark, a keycap on a 64 × 64 view box; drawn as a picture, so scripts in it never run
  view.html, …           the plugin's files (at most 50 files and 1 MB, listing files aside)
docs/                    how to write a plugin and its listing; gallery.html / gallery.webp is the picture above
.claude/skills/          listing-shot: the recipe and renderer for listing pictures and keycap icons
withdrawn.json           [{ "id": "keytrail.x", "versions": ["1.1.0"] | "all", "reason": "a sentence" }]
scripts/build-index.mjs  builds and signs index.json (run by CI)
scripts/preview.mjs      draws each preview.html into preview.webp and preview.png (Playwright, 2x)
```

## Adding or changing a plugin

1. Open a pull request with the plugin's folder. Bump its version for any change, and say what changed in
   `whatsNew`.
2. A person at Keytrail reads it. A version that asks for a new host is read with extra care, because installed
   copies wait for the person's Allow before updating.
3. On merge, the "Sign the Gallery" workflow builds `index.json` with the commit and every file's sha-256, signs it,
   and commits both files. Installed apps pick it up on their next check (daily, or when the Gallery is opened). An
   update that asks for nothing new installs itself.

Outside submissions open later; for now the Gallery holds plugins Keytrail made. Teams can share their own plugins
through a team list (Settings → Plugins → Gallery → Your team: a Git repository with plugin folders).

## Withdrawing

Add the version (or "all") to `withdrawn.json` with a reason written for the person reading it. On their next check,
Keytrail turns the plugin off and shows the reason in its row, with Remove.

## The signing key

Made once with `node app/scripts/gallery-keygen.mjs` in the Keytrail repository. Its private half is this repository's
`GALLERY_SIGNING_KEY` secret and lives nowhere else. Its public half is `GALLERY_PUBLIC_KEY` in Keytrail's
`app/electron/gallery.ts`.
