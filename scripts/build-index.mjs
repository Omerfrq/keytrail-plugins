// Builds index.json from plugins/*/ and signs it, for the Keytrail Gallery.
//
//   GALLERY_SIGNING_KEY=<base64 PKCS#8 Ed25519 key> GITHUB_SHA=<commit> node scripts/build-index.mjs
//
// Each plugin folder holds its keytrail-plugin.json, its files, and listing.json (summary, description, for, license,
// updated, whatsNew, howTo) and, if it has them, preview.webp (the picture on its listing; preview.png beside it for Keytrail 1.2.0, which shows
// only PNGs) and icon.svg / icon.png (its mark). The index lists every file with its sha-256 and names the commit to read them from, so what
// Keytrail downloads is exactly what was signed. index.json.sig is an Ed25519 signature over index.json's bytes.

import { createHash, createPrivateKey, sign } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// listing.json, the listing's picture (preview.webp / preview.png, drawn from preview.html) and its icon (icon.svg or
// icon.png) aren't plugin files.
const SKIP = new Set(['listing.json', 'preview.html', 'preview.png', 'preview.webp', 'icon.svg', 'icon.png'])

const asset = (dir, names) => {
  const file = names.find((n) => existsSync(path.join(dir, n)))
  return file ? { file, sha256: createHash('sha256').update(readFileSync(path.join(dir, file))).digest('hex') } : undefined
}

function filesOf(dir, rel = '') {
  const out = []
  for (const name of readdirSync(path.join(dir, rel)).sort()) {
    if (name.startsWith('.') || SKIP.has(name)) continue
    const r = rel ? `${rel}/${name}` : name
    if (statSync(path.join(dir, r)).isDirectory()) out.push(...filesOf(dir, r))
    else out.push(r)
  }
  return out
}

export function buildIndex(root, { commit, updated = new Date().toISOString() }) {
  if (!/^[0-9a-f]{7,40}$/.test(commit ?? '')) throw new Error('Give the commit the files are read from (GITHUB_SHA).')
  const plugins = []
  for (const folder of readdirSync(path.join(root, 'plugins')).sort()) {
    const dir = path.join(root, 'plugins', folder)
    if (!statSync(dir).isDirectory()) continue
    const manifest = JSON.parse(readFileSync(path.join(dir, 'keytrail-plugin.json'), 'utf8'))
    const listing = JSON.parse(readFileSync(path.join(dir, 'listing.json'), 'utf8'))
    const files = {}
    let size = 0
    for (const f of filesOf(dir)) {
      const bytes = readFileSync(path.join(dir, f))
      files[f] = createHash('sha256').update(bytes).digest('hex')
      size += bytes.length
    }
    if (!manifest.id?.startsWith('keytrail.')) throw new Error(`${folder}: Gallery plugins have ids starting with "keytrail."`)
    plugins.push({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      kind: manifest.kind,
      summary: listing.summary,
      description: listing.description,
      keytrail: listing.keytrail,
      for: listing.for ?? [],
      internet: manifest.internet ?? [],
      // What a value view is handed besides the value: the label says so, and Keytrail asks again before a site gets more.
      ...(manifest.sees === 'row' ? { sees: 'row' } : {}),
      shows: manifest.shows,
      updated: listing.updated,
      license: listing.license,
      whatsNew: listing.whatsNew,
      howTo: listing.howTo ?? [],
      preview: asset(dir, ['preview.png']),
      picture: asset(dir, ['preview.webp']),
      icon: asset(dir, ['icon.svg', 'icon.png']),
      source: `https://github.com/Omerfrq/keytrail-plugins/tree/main/plugins/${folder}`,
      path: `plugins/${folder}`,
      files,
      size,
    })
  }
  const withdrawn = JSON.parse(readFileSync(path.join(root, 'withdrawn.json'), 'utf8'))
  return JSON.stringify({ format: 1, commit, updated, plugins, withdrawn }, null, 2) + '\n'
}

export function signIndex(text, keyBase64) {
  const key = createPrivateKey({ key: Buffer.from(keyBase64, 'base64'), format: 'der', type: 'pkcs8' })
  return sign(null, Buffer.from(text), key).toString('base64') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const key = process.env.GALLERY_SIGNING_KEY
  if (!key) throw new Error('GALLERY_SIGNING_KEY is missing: add it as a secret of this repository.')
  const text = buildIndex(root, { commit: process.env.GITHUB_SHA })
  writeFileSync(path.join(root, 'index.json'), text)
  writeFileSync(path.join(root, 'index.json.sig'), signIndex(text, key))
  console.log(`index.json: ${JSON.parse(text).plugins.length} plugins, signed`)
}
