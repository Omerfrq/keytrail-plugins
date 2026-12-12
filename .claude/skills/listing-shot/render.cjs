// Draws a listing shot (or an icon) to a picture.
//   node .claude/skills/listing-shot/render.cjs <shot.html> <out.webp|out.png|out.jpg> [--review]
// 1200 × 640 at 2x. A .webp (what the app and the Gallery show) is encoded by Chromium at WEBP_QUALITY: the text stays
// as crisp as the PNG's (0.02% of pixels move noticeably) at about a tenth of its weight. A .png is the Gallery's copy
// for Keytrail 1.2.0, which shows only PNGs; a .jpg is the old format. --review also writes <out>.review.png at 1x, the
// size to look at when checking the frame. Uses the Playwright already installed (require, not import: the cloud
// container's copy is CommonJS-resolvable).
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')

const WEBP_QUALITY = 0.92

;(async () => {
  const [input, output, ...flags] = process.argv.slice(2)
  if (!input || !output) {
    console.error('usage: render.cjs <shot.html> <out.webp|out.png|out.jpg> [--review]')
    process.exit(1)
  }
  const browser = await chromium.launch()
  const shoot = async (scale, out) => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 640 }, deviceScaleFactor: scale })
    const problems = []
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    await page.goto(pathToFileURL(path.resolve(input)).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(250)
    if (/\.webp$/i.test(out)) {
      // Screenshots come as PNG; Chromium's own WebP encoder (libwebp) turns that into the shipped picture.
      const png = (await page.screenshot({ type: 'png' })).toString('base64')
      const enc = await browser.newPage()
      const webp = await enc.evaluate(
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
        [png, WEBP_QUALITY],
      )
      await enc.close()
      fs.writeFileSync(out, Buffer.from(webp, 'base64'))
    } else {
      const jpg = /\.jpe?g$/i.test(out)
      await page.screenshot({ path: out, type: jpg ? 'jpeg' : 'png', ...(jpg ? { quality: 86 } : {}) })
    }
    if (problems.length) console.warn(`${input}:\n  ${problems.join('\n  ')}`)
    await page.close()
  }
  await shoot(2, output)
  if (flags.includes('--review')) await shoot(1, output.replace(/\.(webp|png|jpe?g)$/i, '.review.png'))
  await browser.close()
  console.log(output)
})()
