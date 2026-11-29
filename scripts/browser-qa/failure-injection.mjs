/**
 * Stage 15 failure injection: blocks real chunk downloads in a real browser,
 * checks the recovery surface, then unblocks and recovers through Retry.
 *
 *   QA_MODE=dev  (default) Vite dev server on :5176
 *   QA_MODE=prod           vite preview of dist/ on :4176
 *
 * Exits non-zero when any check fails.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { launchBrowser } from './cdp.mjs'

const MODE = process.env.QA_MODE ?? 'dev'
const PORT = MODE === 'prod' ? 4176 : 5176
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  return Boolean(ok)
}

async function startServer() {
  const base = [join('node_modules', 'vite', 'bin', 'vite.js')]
  const args =
    MODE === 'prod'
      ? [...base, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort']
      : [...base, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort']
  const child = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true })
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`)
    try {
      const response = await fetch(BASE)
      if (response.ok) return child
    } catch {
      /* not listening yet */
    }
    await sleep(200)
  }
  throw new Error('Server did not start within 60s')
}

async function waitFor(page, expression, timeout = 20_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    try {
      if (await page.evaluate(expression)) return true
    } catch {
      /* navigation in flight */
    }
    await sleep(100)
  }
  return false
}

const hasText = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`
const clickButton = (label) =>
  `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true })()`
const workspaceMounted = '!!document.querySelector(\'nav[aria-label="Workspace"]\')'

const browser = await launchBrowser({ port: 9441, width: 1366, height: 768 })
let server = null
try {
  server = await startServer()
  const page = await browser.openPage(`${BASE}/`)
  const requests = []
  let navigations = 0
  let sequence = 0
  page.connection.on('Network.requestWillBeSent', (params) => requests.push(params.request?.url ?? ''), page.sessionId)
  page.connection.on('Page.frameNavigated', () => (navigations += 1), page.sessionId)

  const block = async (patterns) =>
    page.connection.send('Network.setBlockedURLs', { urls: patterns }, page.sessionId)
  const countMatching = (fragment) => requests.filter((url) => url.includes(fragment)).length
  // Hash-only navigation would reuse the mounted app, so every scenario asks
  // for a genuinely fresh document through a unique query string.
  const openRoute = (hash) => page.navigate(`${BASE}/?s=${(sequence += 1)}${hash}`)

  // --- A. workspace shell download fails -------------------------------
  await block(['*MainLayout*'])
  const aNav = navigations
  await openRoute('/#/app')
  const shellCard = await waitFor(page, hasText("The workspace didn't load"), 20_000)
  check('A1 workspace failure shows a recovery card', shellCard)
  const shellText = await page.evaluate('document.body.innerText')
  check('A2 recovery text is user-facing, no raw stack', !/dynamically imported module|\bat .*\.tsx?:\d+/.test(shellText))
  check('A3 no horizontal overflow at 1366', await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
  check('A4 card owns focus', await page.evaluate("document.activeElement?.getAttribute('role') === 'alert'"))
  check(
    'A5 Retry control is present',
    await waitFor(page, `!![...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Try again')`, 5000),
  )
  check('A6 the failed load did not reload the page', navigations === aNav + 1, `navigations=${navigations - aNav}`)

  await block([])
  const aRetryNav = navigations
  await page.evaluate(clickButton('Try again'))
  check('A7 retry loads the workspace shell', await waitFor(page, workspaceMounted, 30_000))
  check('A8 retry issued the chunk request again', countMatching('MainLayout') >= 2, `requests=${countMatching('MainLayout')}`)
  check('A9 card is gone after recovery', !(await page.evaluate(hasText("The workspace didn't load"))))
  check('A10 retry does not reload the page', navigations === aRetryNav, `navigations=${navigations - aRetryNav}`)

  // --- B. editor chunk fails, workspace stays --------------------------
  await block(['*SQLEditorSurface*'])
  const bNav = navigations
  await openRoute('/#/app')
  check('B1 editor failure card appears', await waitFor(page, hasText("The SQL editor didn't load"), 25_000))
  check('B2 workspace survives the editor failure', await page.evaluate(workspaceMounted))
  check('B3 editor failure does not reload', navigations === bNav + 1, `navigations=${navigations - bNav}`)
  await block([])
  await page.evaluate(clickButton('Try again'))
  check('B4 editor retry mounts Monaco', await waitFor(page, "!!document.querySelector('.monaco-editor')", 40_000))

  // --- C. canvas chunk fails, editor stays -----------------------------
  await block(['*VisualizationWorkspace*'])
  const cNav = navigations
  await openRoute('/#/app')
  await waitFor(page, "!!document.querySelector('.monaco-editor')", 40_000)
  await page.evaluate(
    "(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes('Canvas')); if (t) t.click(); return !!t })()",
  )
  check('C1 canvas failure card appears', await waitFor(page, hasText("The canvas didn't load"), 20_000))
  check('C2 editor is still mounted during canvas failure', await page.evaluate("!!document.querySelector('.monaco-editor')"))
  check('C3 canvas failure does not reload', navigations === cNav + 1, `navigations=${navigations - cNav}`)
  await block([])
  await page.evaluate(clickButton('Try again'))
  check(
    'C4 canvas retry renders the canvas surface',
    await waitFor(
      page,
      "(() => { const host = document.getElementById('workspace-panel-canvas'); return !!host && !!host.querySelector('[aria-label=\"Visualization mode\"], canvas') && !document.body.innerText.includes(\"The canvas didn't load\") })()",
      30_000,
    ),
  )

  // --- D. network loss while the app is already open -------------------
  // A reload while offline never reaches the app (the browser shows its own
  // error page), so the realistic case is a chunk requested after the
  // connection drops: open Canvas while offline.
  await block([])
  await openRoute('/#/app')
  check('D0 workspace ready before going offline', await waitFor(page, workspaceMounted, 40_000))
  await page.connection.send(
    'Network.emulateNetworkConditions',
    { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
    page.sessionId,
  )
  await page.evaluate(
    "(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes('Canvas')); if (!t) return false; t.click(); return true })()",
  )
  check('D1 offline chunk failure shows a recovery card', await waitFor(page, hasText("The canvas didn't load"), 25_000))
  await page.connection.send(
    'Network.emulateNetworkConditions',
    { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
    page.sessionId,
  )
  await page.evaluate(clickButton('Try again'))
  check(
    'D2 retry recovers after the connection returns',
    await waitFor(page, "!!document.querySelector('[aria-label=\"Visualization mode\"], canvas')", 30_000),
  )

  // --- E. the card at every target viewport ----------------------------
  await block(['*MainLayout*'])
  for (const [width, height] of [[320, 568], [360, 800], [390, 844], [430, 932], [1366, 768], [1440, 900]]) {
    await page.connection.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 768 },
      page.sessionId,
    )
    await openRoute('/#/app')
    await waitFor(page, hasText("The workspace didn't load"), 25_000)
    const measured = await page.evaluate(
      "(() => { const card = [...document.querySelectorAll('[role=alert]')].find((el) => el.textContent.includes(\"The workspace didn't load\")); if (!card) return null; const r = card.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height), overflow: document.documentElement.scrollWidth, inner: innerWidth, buttons: [...card.querySelectorAll('button')].map((b) => b.textContent.trim()) } })()",
    )
    check(
      `E ${width}x${height} card fits without overflow`,
      measured !== null && measured.left >= 0 && measured.right <= measured.inner + 0.5 && measured.overflow <= measured.inner,
      JSON.stringify(measured),
    )
    check(
      `E ${width}x${height} offers Try again and Back to homepage`,
      measured !== null && measured.buttons.includes('Try again') && measured.buttons.includes('Back to homepage'),
    )
  }
  await page.connection.send('Emulation.clearDeviceMetricsOverride', {}, page.sessionId)

  // --- G. the same card under every theme -------------------------------
  // Text and border colours are compared with the card's own background so a
  // theme that forgets a token fails here instead of only in a screenshot.
  const contrastProbe = `(() => {
    const rgba = (value) => {
      const n = (value.match(/[\\d.]+/g) ?? []).map(Number)
      return { r: n[0] ?? 0, g: n[1] ?? 0, b: n[2] ?? 0, a: n.length > 3 ? n[3] : 1 }
    }
    // Translucent cards (the glassy theme) are composited over the first
    // opaque ancestor, so the measured contrast matches what is painted.
    const backdrop = (start) => {
      for (let el = start; el; el = el.parentElement) {
        const colour = rgba(getComputedStyle(el).backgroundColor)
        if (colour.a >= 0.999) return colour
      }
      return { r: 255, g: 255, b: 255, a: 1 }
    }
    const over = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
    })
    const lum = ({ r, g, b }) => {
      const channel = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    const card = [...document.querySelectorAll('[role=alert]')].find((el) => el.textContent.includes("The workspace didn't load"))
    if (!card) return null
    const cardStyle = getComputedStyle(card)
    const background = over(rgba(cardStyle.backgroundColor), backdrop(card.parentElement))
    const title = getComputedStyle(card.querySelector('h2, h3, [id]')).color
    const button = card.querySelector('button')
    const buttonStyle = getComputedStyle(button)
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      titleContrast: Number(ratio(rgba(title), background).toFixed(2)),
      buttonContrast: Number(ratio(rgba(buttonStyle.color), over(rgba(buttonStyle.backgroundColor), background)).toFixed(2)),
      radius: cardStyle.borderRadius,
      border: cardStyle.borderTopWidth + ' ' + cardStyle.borderTopColor,
    }
  })()`

  for (const theme of ['light', 'dark', 'midnight', 'dracula', 'nord', 'solarized-dark', 'glassy', 'bloody', 'cyberpunk']) {
    await page.evaluate(`localStorage.setItem('sql-visualizer-theme', ${JSON.stringify(theme)})`)
    await openRoute('/#/app')
    await waitFor(page, hasText("The workspace didn't load"), 25_000)
    const look = await page.evaluate(contrastProbe)
    check(
      `G ${theme} recovery card meets contrast`,
      look !== null && look.titleContrast >= 4.5 && look.buttonContrast >= 4.5,
      JSON.stringify(look),
    )
    check(`G ${theme} recovery card keeps its surface`, look !== null && look.radius !== '0px' && look.border !== '0px none', '')
  }
  await page.evaluate("localStorage.removeItem('sql-visualizer-theme')")
  await block([])

  // When a preload link fails, Vite's helper rethrows the link's Event; a
  // rethrown Event is not an application error, so it is reported separately
  // instead of being counted as one (see the Stage 15 report).
  const eventExceptions = page.pageErrors.filter((entry) => entry === 'Event')
  const errorExceptions = page.pageErrors.filter((entry) => entry !== 'Event')
  check('F1 no uncaught application errors', errorExceptions.length === 0, JSON.stringify(errorExceptions))
  console.log(`  [info] resource-event exceptions during failure injection: ${eventExceptions.length}`)
} catch (error) {
  check('suite completed', false, String(error?.stack ?? error))
} finally {
  await browser.close()
  if (server !== null) {
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else server.kill('SIGKILL')
  }
}

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed (${MODE})`)
process.exit(failed.length === 0 ? 0 : 1)