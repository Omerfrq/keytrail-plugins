---
name: listing-shot
description: Make the store-style picture and the keycap icon for a Keytrail plugin's listing (a Gallery plugin or a built-in), the way App Store screenshots look. A wallpaper, the plugin's mark and a two-line headline on the left, and Keytrail's window panned off to the right with the plugin's payoff open in a floating card, marked 1 and 2. Use whenever a plugin needs a listing picture or an icon, a listing shot looks wrong, or someone asks for "a screenshot of what the plugin does", "a preview for the Gallery", "an icon for the plugin", or a picture in this style for any Keytrail feature.
---

# Listing shot

A listing shot answers "what am I adding?" before a word is read: the screen it works in, the thing you click (1) and
what you get (2). It is 1200 × 640, drawn at 2x, and sits at the top of the listing (Settings → Plugins, a Gallery
listing or a built-in's), above the Overview / What it can see / Details tabs.

Files here:

- `shot.css`: the layout. Wallpaper, copy block, window, table, floating card, step marks. Don't fork it per shot. Put a
  scene's extras in its own `<style>`.
- `shot.js`: `box`, `anchor`, `pointer`, `step`, `TICK`. Places the card, marks and pointer from where things really are.
- `template.html`: the value-view scene (a table, a cell clicked, the view in a card) with placeholders.
- `icon.svg`: the keycap the icons are drawn on.
- `render.cjs`: `node .claude/skills/listing-shot/render.cjs <shot.html> <out.webp|out.png> [--review]`. A `.webp` is
  encoded at quality 0.92: as crisp as the PNG (0.02% of pixels move noticeably) at about a tenth of its weight. For a
  plugin's own picture, `node scripts/preview.mjs <folder>` does the same and writes both files (see Steps).

This copy lives in keytrail-plugins, for Gallery plugins and pictures of the Gallery. Keytrail's app repository keeps
the same skill for built-in plugins (Pictures, password sources), whose pictures and icons ship inside the app.

Existing shots to start from:

- `plugins/jwt/preview.html`: a value view (a table, a cell clicked, the view in a card).
- `plugins/timestamps/preview.html`: a value view with a setting.
- `plugins/map/preview.html`: a value view that draws a small Leaflet map inside the card.
- `plugins/map-view/preview.html`: a result view (the tab switched to it, 1 on its header button, 2 on a card in the
  view).
- `docs/gallery.html`: not a plugin: the Gallery itself (Settings → Plugins → Gallery), the README's picture.

## The layout (keep it)

1. **The wallpaper.** Three soft radial washes over a pale ground (`--wash-a/b/c`, `--ground-1/2`), from one colour
   family that matches the plugin's icon (see Wallpapers). No hard gradients, no pattern, no photo.
2. **The copy, left, x 64–404, centred vertically.**
   - The icon at 52, with the name and "Keytrail Gallery · value view" (or "Built into Keytrail · password source").
   - A headline in two lines that you break yourself with `<br>`. 36 px, semibold, tracking −0.03em. Three to six words
     a line, and never one word alone on a line.
   - One or two sentences: what you do, then what it shows you.
3. **The window, x 440 onwards.** It runs off the right edge and the bottom. The window is never shown whole on the
   wallpaper.
   - Mac title bar, a tab named for the table or connection, then the real screen the plugin lives in: a database tab
     with its query bar and table, or the connection editor.
   - Fill it: 10–12 rows so the table runs off the bottom, and the table at `width: 100%`. Quiet filler where words
     don't matter (`.ph` bars).
   - The part that matters must sit inside the visible 760 px.
4. **The payoff, a floating card.** What the plugin shows, anchored under what was clicked, with a caret pointing at
   it. It stays whole in the frame: nothing in it is cut by an edge. If it doesn't fit, shorten its content; never
   crop it.
5. **Two marks and a pointer.**
   - 1 sits on the top-left corner of what you click, or beside it.
   - 2 sits on the card's top-right corner, or beside the line that is the payoff.
   - The pointer rests on what was clicked but doesn't cover its words.
   - All three are placed by `shot.js` from measured boxes, never by hand-typed numbers.

## Words

- Real words only where the story is, about 3 to 7 strings: the clicked value, the card's content, the headline.
  Everything else is plausible and quiet.
- Made-up data only. No real people or companies, and nothing from the user's own databases or this conversation: the
  picture is public. Names like Ada Lovelace, tables like orders, sessions or products, hosts like orders-db.internal.
- The words follow CLAUDE.md:
  - Whole sentences, no emojis, and no text glyphs for ticks or arrows (use `TICK` or an inline SVG).
  - Nothing wraps inside rows, chips or step lines (`white-space: nowrap`, then shorten).
  - The headline is the one place for big type.

## Product logos in the scene

Where the drawn screen names another product, show that product's real mark, the way the app does:

- the Password field's source (1Password, AWS, Vault, Google Cloud);
- the step that used it ("Got the password from Bitwarden");
- the database's logo in a connection string;
- a cloud's mark beside its host.

They make the shot read as the real thing.

- Take them from devicon (MIT, as Keytrail itself does) or Simple Icons (CC0, coloured with its listed hex),
  never redrawn or recoloured. Put them beside the shot that uses them (the plugin's folder) and say each one's source and
  licence in the plugin's LICENSES.txt.
- Only inside the drawn screen, at the size the app would show them (14–18 px).
- Never as the plugin's own icon, the headline mark or the wallpaper: those stay Keytrail's keycaps, so nothing looks
  like the product made or endorses the plugin.
- A source with no product (Your own command) shows the app's own console mark, and the step names the tool it ran.

## Icons

A keycap (white key, lit core), the house mark:

- Start from `icon.svg`, viewBox 64 × 64.
- Draw the glyph inside x 12–52, y 13–47. Lines are `#3f3f46` at 2.6 wide with round ends and joins.
- One part is filled in the plugin's colour: the lit core.
- No letters, and no brand logos or brand shapes in the icon (they belong in the scene; see above). 1Password is a
  keyhole, AWS a key, Vault a dial.
- Check it at 96 and at 20 px side by side. At 20 it must still read, so keep it to three or four shapes.

Where they go:

- Gallery: `plugins/<name>/icon.svg`.
- Built-ins live in Keytrail's app repository (`app/src/assets/plugins/<id>.svg`).

## Wallpapers

| Family | --wash-a / -b / -c | ground | Used by |
| --- | --- | --- | --- |
| Dusk (violet, peach) | #f2b48a #b9c7f2 #c9b6ea | #eef0f7 → #f3ece8 | JWT, the Gallery picture |
| Peach | #f4c38f #f1d6b8 #e8b6a6 | #f6f1ea → #f4ebe4 | Pictures |
| Sky | #a9c2f2 #c9d7f6 #b8c6ec | #eef2fa → #eef0f6 | 1Password |
| Amber | #f4c38f #f6dcb8 #e9c3a0 | #f7f1ea → #f5efe8 | AWS sign-in |
| Brass | #e8cf8f #efe2bd #d9c9a6 | #f6f3ea → #f3efe6 | Vault |
| Mist | #a9cdec #cfe2f3 #b5d3e6 | #eef4f9 → #eef2f5 | Google Cloud |
| Sage | #a6d4c6 #cde6dd #b9d8cc | #eff6f3 → #eef3f1 | Your own command |
| Rose | #f2b3c2 #f7d6dd #e8bfd8 | #f7eff2 → #f3edf2 | Timestamps |
| Lagoon (teal) | #9fd3d6 #cbe8ea #b3d6e0 | #eef6f7 → #eef3f5 | Map, Map view |

A new plugin gets the family nearest its icon's lit colour, or a new row in this table.

## Steps

1. **Plan in three lines:** the screen it lives in, what you click (1), what you get (2). If you can't say 2 in five
   words, the card has too much in it.
2. **Copy the closest existing shot** (or `template.html`).
   - Gallery: `plugins/<name>/preview.html`. The existing ones have their styles and helpers written inline; paste
     shot.css and shot.js into a new one (as `docs/gallery.html` does), since a plugin folder is published on its own.
3. **Draw the icon** next to it.
4. **Render with `--review`** and look at the 1x `.review.png`, not the 2x picture.
   - `node .claude/skills/listing-shot/render.cjs plugins/<name>/preview.html plugins/<name>/preview.webp --review`
     while working (it needs Playwright; if it's installed globally, `ln -s "$(npm root -g)" node_modules` once).
   - When it's right, `node scripts/preview.mjs <name>` writes `preview.webp` (what Keytrail shows, about 110 KB) and
     `preview.png` (only Keytrail 1.2.0 needs it: delete it when the listing's `keytrail` is 1.2.1 or newer, as Map
     view's is). Each under 3 MB.
5. **Check the frame like a picky reviewer:**
   - The headline is two balanced lines.
   - Nothing in the card is cut, and nothing wraps.
   - No mark sits on a word.
   - The pointer doesn't hide the clicked text.
   - No empty band where the window should be full.
   - The shot reads at the listing's size (about 630 px wide).

   When several shots change, put them on one contact sheet (a grid of the review PNGs) and look at them together. They
   should read as one set.
6. **Delete the `.review.png` files.** They are not shipped.
7. **Wire it.**
   - `howTo` in listing.json. On merge, build-index.mjs puts `picture` (the WebP), `preview` (the PNG, when there is
     one) and `icon` in the signed index by hash.
   - A new plugin goes in the README's table, and in `docs/gallery.html` when the Gallery picture is redrawn.
