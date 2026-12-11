// Renders each plugin's preview.html (2x) to the pictures the Gallery shows on its listing:
//   preview.webp  what Keytrail shows: WebP at quality 0.92, as crisp as the PNG at about a tenth of its weight
//   preview.png   for Keytrail 1.2.0, which shows only PNGs (drop it once nobody is on 1.2.0)
//   npx playwright install chromium   (once)
//   node scripts/preview.mjs [plugin-folder…]
// preview.html must use made-up data only: the picture is public.
import { readdirSync, existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const WEBP_QUALITY = 0.92
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(path.join(root, 'plugins'))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 640 }, deviceScaleFactor: 2 })
const encoder = await browser.newPage()
for (const name of names) {
  const dir = path.join(root, 'plugins', name)
  const html = path.join(dir, 'preview.html')
  if (!existsSync(html)) continue
  await page.goto(pathToFileURL(html).href, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  const png = await page.screenshot({ path: path.join(dir, 'preview.png') })
  // Chromium's own WebP encoder (libwebp), so nothing else needs installing.
  const webp = await encoder.evaluate(
    async ([data, q]) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      c.getContext('2d').drawImage(img, 0, 0)
      return c.toDataURL('image/webp', q).split(',')[1]
    },
    [png.toString('base64'), WEBP_QUALITY],
  )
  writeFileSync(path.join(dir, 'preview.webp'), Buffer.from(webp, 'base64'))
  console.log(`plugins/${name}/preview.webp + preview.png`)
}
await browser.close()
