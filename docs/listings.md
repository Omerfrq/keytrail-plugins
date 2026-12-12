# A plugin's listing

What the Gallery shows for a plugin comes from three files beside its code.

## listing.json

```jsonc
{
  "summary": "Places in a cell, on a world map",        // one line for the Gallery's list
  "description": "Opens a place in the value panel…",  // a few sentences for the listing
  "for": ["postgres"],                                  // connection kinds it's most for; [] for all
  "keytrail": "1.3.0",                                  // the oldest Keytrail it runs in (result views need 1.3.0)
  "license": "Apache-2.0",
  "updated": "2026-12-11",
  "whatsNew": "First version",
  "howTo": [                                            // two or three steps, shown as "How to use it"
    "Open a table with a geometry, geography or coordinates column.",
    "Click View value on a place: it opens as Map."
  ]
}
```

The listing's "What it can see" (Sees / Sends / Keeps) is written by Keytrail from the manifest, never by the author.

## The picture: preview.html → preview.webp

A store-style still, 1200 × 640, drawn at 2x:

- a soft wallpaper in one colour family that matches the icon;
- on the left, the icon at 52 px, the name, and a two-line headline you break yourself;
- on the right, Keytrail's window panned off the edge, showing the plugin at work;
- the payoff in a floating card, marked **1** (what you click) and **2** (what you get), with a pointer that doesn't
  cover the words.

Made-up data only (Ada Lovelace, orders, orders-db.internal): the picture is public. Copy the closest existing
`preview.html` (Map view's for a result view, Map's or JWT's for a value view), then draw it:

```
ln -s "$(npm root -g)" node_modules   # once, if Playwright is installed globally
node scripts/preview.mjs <plugin-folder>
```

It writes `preview.webp` (quality 0.92: as crisp as the PNG at about a tenth of its weight) and `preview.png` (only
Keytrail 1.2.0 needs it; leave it out when `keytrail` is 1.2.1 or newer). Look at it at the size the listing shows it
(about 630 px wide) before committing: two balanced headline lines, nothing cut or wrapped in the card, no mark on a
word.

## The icon: icon.svg

A keycap: a white key with one lit part in the plugin's colour, on a 64 × 64 view box. Draw the glyph inside x 12–52,
y 13–47, lines `#3f3f46` at 2.6 wide with round ends, three or four shapes so it still reads at 20 px. No letters and
no brand logos (a product's mark may appear inside the drawn screen of the picture, at the size the app shows it).

Colour families in use: Dusk (JWT, the Gallery picture), Rose (Timestamps), Lagoon teal (Map, Map view).

## The listing-shot skill

The full recipe (layout rules, wallpapers, the keycap, the frame checks, and a renderer) is in
[.claude/skills/listing-shot](../.claude/skills/listing-shot/SKILL.md). Claude Code picks it up in this repository: ask
for "a listing picture for plugins/x" or "an icon for the plugin". Read by hand, it's the same checklist.
