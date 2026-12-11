import { fitLines, type ShareCardData } from './share-card-data'

const SIZE = 1080
// The site's palette (src/index.css): night, cream card, berry ink, pink only for shapes.
const NIGHT = '#1a2247'
const CARD = '#f9f2e2'
const BERRY_DEEP = '#2e3a87'
const BERRY = '#4b5fd6'
const BLOOM_SOFT = '#e6e9fb'
const INK = '#1e1b2e'
const INK_SOFT = '#5a5670'
const PINK_TEXT = '#b03556'
const FOOTER_SOFT = '#c9d2f5'
const DISPLAY = 'Fredoka, system-ui, sans-serif'
const BODY = 'Inter, system-ui, sans-serif'

/** The mascot SVG as an image. Its "z" text is left out: an SVG drawn as an image can't use the page's fonts. */
function loadMascot(svg: string): Promise<HTMLImageElement> {
  const markup = svg.replace(/<text[\s\S]*?<\/text>/g, '').replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('mascot image failed to load'))
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

/** Draws the 1080 x 1080 share card for `data` onto `canvas`. */
export async function drawShareCard(canvas: HTMLCanvasElement, data: ShareCardData, mascotSvg: string): Promise<void> {
  // Wait for the page's own fonts; if they fail, the fallback font draws instead of blank text.
  // A font loads only the faces its text needs, so the title's letters (Polish, Cyrillic...) are named:
  // canvas won't wait for a face it starts loading while it measures.
  await Promise.all(
    [
      document.fonts.load(`600 64px Fredoka`),
      document.fonts.load(`400 32px Inter`),
      document.fonts.load(`600 32px Inter`),
      document.fonts.load(`600 44px Inter`, data.title),
    ].map((p) => p.catch(() => undefined)),
  )
  const mascot = await loadMascot(mascotSvg).catch(() => undefined)

  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d canvas')
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = NIGHT
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.fillStyle = CARD
  roundRect(ctx, 60, 60, 960, 810, 48)

  // Mascot, top left, with the sleepy "z" drawn here in Fredoka.
  if (mascot) ctx.drawImage(mascot, 96, 96, 260, 260)
  if (data.mood === 'sleepy') {
    ctx.fillStyle = '#8f98c9'
    // The mascot's own sizes (17 and 12 in its 200-unit drawing), scaled to the 260 px it is drawn at.
    ctx.font = `600 22px ${DISPLAY}`
    ctx.fillText('z', 96 + 195, 96 + 195)
    ctx.font = `600 16px ${DISPLAY}`
    ctx.fillText('z', 96 + 212, 96 + 177)
  }

  // Headline, title (two lines at most) and "per serving".
  const textX = 390
  const textWidth = 590
  ctx.fillStyle = BERRY_DEEP
  ctx.font = `600 64px ${DISPLAY}`
  // A maximum width keeps a fallback font inside the card (canvas condenses the text to fit).
  ctx.fillText(data.headline, textX, 170, textWidth)
  ctx.fillStyle = INK
  ctx.font = `600 44px ${BODY}`
  const titleLines = fitLines(data.title, (s) => ctx.measureText(s).width, textWidth, 2)
  titleLines.forEach((line, i) => ctx.fillText(line, textX, 238 + i * 54))
  ctx.fillStyle = INK_SOFT
  ctx.font = `400 32px ${BODY}`
  ctx.fillText('per serving', textX, 238 + titleLines.length * 54 + 6)

  // Three key numbers.
  const stats: [string, string][] = [
    [data.kcal, 'kcal'],
    [data.protein, 'g protein'],
    [data.fiber, 'g fiber'],
  ]
  ctx.textAlign = 'center'
  stats.forEach(([value, label], i) => {
    const x = 220 + i * 320
    ctx.fillStyle = BERRY_DEEP
    ctx.font = `600 92px ${DISPLAY}`
    ctx.fillText(value, x, 490)
    ctx.fillStyle = INK_SOFT
    ctx.font = `400 34px ${BODY}`
    ctx.fillText(label, x, 534)
  })
  ctx.textAlign = 'left'

  // A ring of 12 segments, one per micronutrient, with the hits lit.
  const cx = 250
  const cy = 672
  const r = 92
  const gap = 0.07
  ctx.lineWidth = 28
  ctx.lineCap = 'butt'
  for (let i = 0; i < 12; i++) {
    const start = -Math.PI / 2 + (i * 2 * Math.PI) / 12 + gap / 2
    const end = start + (2 * Math.PI) / 12 - gap
    ctx.strokeStyle = i < data.microHits ? BERRY : BLOOM_SOFT
    ctx.beginPath()
    ctx.arc(cx, cy, r, start, end)
    ctx.stroke()
  }
  ctx.fillStyle = BERRY_DEEP
  ctx.font = `600 52px ${DISPLAY}`
  ctx.fillText(`${data.microHits} of 12`, 400, 662)
  ctx.fillStyle = INK_SOFT
  ctx.font = `400 34px ${BODY}`
  ctx.fillText('micronutrients at target', 400, 710)

  // Notices, only when they apply: what the screen also says about these numbers.
  if (data.notices.length > 0) {
    ctx.fillStyle = PINK_TEXT
    ctx.font = `600 32px ${BODY}`
    ctx.fillText(data.notices.join(' · '), 110, 836, 860)
  }

  // Footer on the night background.
  ctx.fillStyle = CARD
  ctx.font = `600 34px ${BODY}`
  ctx.fillText('iamhimanishah.github.io/breakfast-equation', 70, 950)
  ctx.fillStyle = FOOTER_SOFT
  ctx.font = `400 30px ${BODY}`
  ctx.fillText('Data: USDA FoodData Central', 70, 1000)
}
