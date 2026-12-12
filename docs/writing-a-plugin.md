# Writing a Keytrail plugin

A plugin is a folder: a manifest, an HTML page, and whatever the page uses. Keytrail puts its files into one sealed
page, adds a small API (`window.keytrail`), and hands it a value or rows.

## Try it in Keytrail first

1. Settings → Plugins → Your plugins → **New plugin…**: name it and choose where its folder goes. Keytrail writes a
   working value view there, loads it, and opens the folder. **Load a folder…** loads one you already have, such as a
   copy of one in [plugins/](../plugins).
2. Edit and save: Keytrail reloads the view each time. `console.log` and errors show under the plugin in Settings →
   Plugins (its "…" menu → Messages).
3. Open a database table and click a value it shows (value view), or press its button beside JSON and Table (result
   view).

A plugin loaded from a folder is labelled "not reviewed" everywhere it appears.

## keytrail-plugin.json

```jsonc
{
  "id": "keytrail.order-codes",       // reverse-domain, lower case; Gallery plugins start with "keytrail."
  "name": "Order codes",              // 40 characters at most
  "version": "1.0.0",
  "kind": "value-view",               // or "result-view"
  "description": "Spells out an order code.",
  "shows": {
    "columns": ["orders.code", "*_code"],   // table.column globs; a bare name matches it in any table
    "looksLike": "^ORD-[A-Z]{2}-\\d+$",      // a regular expression the value matches
    "types": ["text"]                        // type families: text, number, date, bool, json, id, key, link, binary
  },
  "entry": "view.html",
  "internet": [],                     // hosts it may reach over https, like "tiles.example.com"; [] = none
  "settings": []                      // choices the person makes once (below)
}
```

Any one of `columns`, `looksLike` or `types` is enough for Keytrail to offer it. For a result view, `looksLike` counts
when at least half of a column's first 20 values match. When the manifest is wrong, Settings → Plugins says what's wrong
in a sentence, and the plugin isn't offered until it's fixed.

Limits: at most 50 files and 1 MB in all; hidden files and `node_modules` are skipped; a link pointing outside the
folder is left out. Scripts, stylesheets, pictures and fonts are inlined into the page, so a `<script src>` on another
site is left out: put the file in the folder.

## The API

Keytrail puts `window.keytrail` in the page before your code runs.

```js
// Value views: called with each value you open, and again when a setting or the theme changes.
keytrail.onValue(({ value, column, table, type, theme, settings }) => {
  // value: the cell as text, or null for NULL
})

// Result views (Keytrail 1.3): called with the rows on show, and again when the filter, sort, rows or a setting change.
keytrail.onRows(({ columns, rows, matched, table, total, theme, settings }) => {
  // columns: [{ name, type }]; rows: one list of cells per row, text or null; matched: the columns your "shows" picked
  // total: rows on show (rows.length is less when Keytrail cut them at 10,000)
})
keytrail.showRow(i)          // result views: switch to Table and scroll to rows[i]

keytrail.show.fields([['Prefix', 'ORD'], ['Number', 42]])   // a two-column list in Keytrail's style
keytrail.show.html('<p>…</p>')                             // your own markup
keytrail.show.problem('This isn’t an order code.')         // a quiet sentence
keytrail.copy(text)          // onto the clipboard, only right after a click or key press in the view
keytrail.log('anything')     // shown under the plugin in Settings → Plugins
```

- **Where output goes.** `show.*` writes into `#kt-root` if the page has one, else `<main>`, else `<body>`.
- **Theme.** Follow it with CSS variables: `--kt-ink`, `--kt-ink-2`, `--kt-ink-3`, `--kt-line`, `--kt-fill`,
  `--kt-accent`, `--kt-bg`. `<html data-theme>` is `light` or `dark`.
- **Size.** A value view sits in the value panel (about 440 px wide). A result view fills the tab's content area, so
  give `html`, `body` and your root `height: 100%`.
- **Untrusted text.** Values and column names come from someone's database: put them in the page with `textContent`,
  never by building HTML strings.

## Settings

A choice made once, like a 12- or 24-hour clock, goes in the manifest's `settings`. Keytrail shows it in a sliders menu
beside the view and in the plugin's "…" menu in Settings → Plugins, keeps the choice on that computer, and hands it to
your view in `settings` (each one's `default` until changed). A change redraws the view at once.

```jsonc
"settings": [
  {
    "id": "clock",                       // your view reads settings.clock
    "label": "Clock",                    // 30 characters at most
    "options": [                         // 2 to 6; values short and lower case, labels up to 24 characters
      { "value": "auto", "label": "Like this computer" },
      { "value": "12h", "label": "12-hour" },
      { "value": "24h", "label": "24-hour" }
    ],
    "default": "auto"
  }
]
```

Up to 6 settings. Read them with a fallback (`(settings && settings.clock) || 'auto'`): Keytrail 1.2.0 doesn't send
them.

## Words

What a plugin says follows Keytrail's own rules: whole sentences that say what happened and what to do; no emojis or
arrow characters; quiet problems (`show.problem`), never red banners. Made-up data only in anything public.

## Before a pull request

- Try it on real-looking data in both themes, including NULLs, empty strings and values it can't read.
- Bump the version, fill in `listing.json`, and make its picture and icon ([listings.md](listings.md)).
- Keep `internet` empty unless the plugin truly needs a host; say why in the pull request when it does.
