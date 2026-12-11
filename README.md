# keytrail-plugins

The Keytrail Gallery: plugins Keytrail made and signed. Keytrail reads `index.json` from this repository, checks its
signature (`index.json.sig`) with the key built into the app, then checks every file's sha-256 before installing a
plugin. A plugin runs sealed: it sees only the value it's handed, and reaches the internet only where its manifest says
and the person allowed.

## Layout

```
plugins/<name>/
  keytrail-plugin.json   the manifest (id starts with "keytrail.")
  listing.json           summary, description, for (connection kinds), license, updated, whatsNew, keytrail (min version),
                         howTo (two or three short steps shown as "How to use it")
  preview.html           a still of the plugin in use, made-up data only (the picture is public)
  preview.webp           preview.html drawn by scripts/preview.mjs; shown at the top of the listing
  preview.png            the same picture for Keytrail 1.2.0, which shows only PNGs
  icon.svg               its mark, square (64 × 64 view box), shown in the Gallery's lists and on the listing;
                         an SVG is drawn as a picture, so scripts in it never run (icon.png works too)
  view.html, …           the plugin's files
withdrawn.json           [{ "id": "keytrail.x", "versions": ["1.1.0"] | "all", "reason": "a sentence" }]
scripts/build-index.mjs  builds and signs index.json (run by CI)
scripts/preview.mjs      draws each preview.html into preview.png (Playwright, 2x)
```

## Adding or changing a plugin

1. Open a pull request with the plugin's folder. Bump its version for any change.
2. A person at Keytrail reads it. A version that asks for a new site is read with extra care, because installed copies
   wait for the person's Allow before updating.
3. On merge, the "Sign the Gallery" workflow builds `index.json` with the commit and every file's sha-256, signs it,
   and commits both files. Installed apps pick it up on their next check (daily, or when the Gallery is opened).

## Withdrawing

Add the version (or "all") to `withdrawn.json` with a reason written for the person reading it. On their next check,
Keytrail turns the plugin off and shows the reason in its row, with Remove.

## The signing key

Made once with `node app/scripts/gallery-keygen.mjs` in the Keytrail repository. Its private half is this repository's
`GALLERY_SIGNING_KEY` secret and lives nowhere else. Its public half is `GALLERY_PUBLIC_KEY` in Keytrail's
`app/electron/gallery.ts`.
