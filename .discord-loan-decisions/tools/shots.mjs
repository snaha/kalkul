// Captures the app screens for the loan decisions through the Chrome DevTools Protocol.
// Needs the dev server running (pnpm dev, port 5173).
// Usage, from anywhere: node .discord-loan-decisions/tools/shots.mjs [outDir] [dataA.json] [dataB.json]
// outDir defaults to .discord-loan-decisions/, the data files to data-a.json and data-b.json next to this script.
// Set CHROME to use another Chrome binary.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../package.json', import.meta.url))
const WebSocket = require('ws')

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const [outDir = here('..'), dataAPath = here('data-a.json'), dataBPath = here('data-b.json')] =
  process.argv.slice(2)
const dataA = readFileSync(dataAPath, 'utf8')
const dataB = readFileSync(dataBPath, 'utf8')
const BASE = 'http://localhost:5173'
const PORT = 9333
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'kshots-'))}`,
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
)

let ws,
  id = 0
const pending = new Map()
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const i = ++id
    pending.set(i, { resolve, reject })
    ws.send(JSON.stringify({ id: i, method, params }))
  })
}
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  })
  if (r.exceptionDetails)
    throw new Error(`eval failed: ${expr.slice(0, 80)} ${JSON.stringify(r.exceptionDetails)}`)
  return r.result.value
}
async function go(path) {
  await send('Page.navigate', { url: BASE + path })
  await sleep(2500)
}
async function click(selectorExpr, label) {
  const ok = await evaluate(
    `(() => { const el = ${selectorExpr}; if (!el) return false; el.scrollIntoView({block:'center'}); el.click(); return true })()`,
  )
  if (!ok) throw new Error('not found: ' + label)
  await sleep(700)
}
const byText = (tag, text) =>
  `[...document.querySelectorAll('${tag}')].find(e => e.textContent.trim().replace(/\\s+/g,' ').startsWith(${JSON.stringify(text)}))`
const byAria = (label) => `document.querySelector('[aria-label=${JSON.stringify(label)}]')`

async function shot(name, clipExpr) {
  let clip
  if (clipExpr && typeof clipExpr === 'object') clip = { ...clipExpr, scale: 1 }
  else if (clipExpr) {
    clip = await evaluate(
      `(() => { const r = (${clipExpr}).getBoundingClientRect(); return { x: Math.max(0, r.x - 16), y: Math.max(0, r.y - 16), width: r.width + 32, height: r.height + 32, scale: 1 } })()`,
    )
  }
  const r = await send('Page.captureScreenshot', {
    format: 'png',
    ...(clip ? { clip } : {}),
    captureBeyondViewport: !!clip,
  })
  writeFileSync(join(outDir, name), Buffer.from(r.data, 'base64'))
  console.log('saved', name)
}
async function loadData(json) {
  await go('/')
  await evaluate(`localStorage.setItem('kalkul-data', ${JSON.stringify(json)}); true`)
  await go('/')
}

try {
  let target
  for (let k = 0; k < 40 && !target; k++) {
    await sleep(250)
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
    } catch {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.on('open', r))
  ws.on('message', (m) => {
    const msg = JSON.parse(m)
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result)
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  })
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }],
  })

  // Decision 1: the dashboard estimating forward from 1 October (car loan only, no income).
  await loadData(dataA)
  await shot('app-1-dashboard.png', { x: 20, y: 60, width: 680, height: 480 })

  // The realistic profile for everything else.
  await loadData(dataB)

  // Decision 3: the mortgage in financial data.
  await go('/financial-data/tangible-assets')
  await click(byText('button', 'House (mortgage)'), 'house card')
  await shot(
    'app-3-mortgage-financial-data.png',
    `${byText('button', 'House (mortgage)')}.closest('[data-slot=card]')`,
  )

  // Decision 5: the yearly loan in financial data.
  await go('/financial-data/liabilities')
  await click(byText('button', 'Yearly loan'), 'yearly card')
  await shot(
    'app-5-yearly-loan-financial-data.png',
    `${byText('button', 'Yearly loan')}.closest('[data-slot=card]')`,
  )
  await click(byText('button', 'Yearly loan'), 'yearly card closed')
  await click(byText('button', 'Land loan'), 'land card')
  await shot(
    'app-0-land-loan-financial-data.png',
    `${byText('button', 'Land loan')}.closest('[data-slot=card]')`,
  )

  // A plan created from the profile.
  await go('/')
  await click(
    `[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Add projection').pop()`,
    'add projection',
  )
  await click(byText('button', 'Create projection'), 'create projection')
  await sleep(1500)
  await shot('app-4-plan-stops.png')

  // Decision 4: the land loan in the plan, with its only end-of-term choice.
  await click(byAria('Liabilities'), 'liabilities group')
  await click(byText('button', 'Land loan'), 'land loan item')
  await click(byText('button', 'Pay-off & interest'), 'pay-off section')
  await shot('app-4-land-loan-plan.png', `document.querySelector('[role=dialog]')`)
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
  })
  await sleep(700)

  // Decisions 6 and 7: the mortgage in the plan.
  await click(byAria('Tangible assets'), 'tangible group')
  await click(byText('button', 'House (mortgage)'), 'house item')
  await click(byText('button', 'Financing details'), 'financing section')
  await shot('app-6-mortgage-plan.png', `document.querySelector('[role=dialog]')`)
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  ws?.close()
  chrome.kill()
}
