// Renders each plugin's preview.html to preview.png (2x), the picture the Gallery shows on its listing.
//   npx playwright install chromium   (once)
//   node scripts/preview.mjs [plugin-folder…]
// preview.html must use made-up data only: the picture is public.
import { readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(path.join(root, 'plugins'))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 640 }, deviceScaleFactor: 2 })
for (const name of names) {
  const html = path.join(root, 'plugins', name, 'preview.html')
  if (!existsSync(html)) continue
  await page.goto(pathToFileURL(html).href, { waitUntil: 'networkidle' })
  await page.screenshot({ path: path.join(root, 'plugins', name, 'preview.png') })
  console.log(`plugins/${name}/preview.png`)
}
await browser.close()
