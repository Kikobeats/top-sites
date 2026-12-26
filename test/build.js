'use strict'

const { spawn } = require('child_process')
const { once } = require('events')
const http = require('http')
const path = require('path')
const fs = require('fs')
const os = require('os')
const test = require('ava')

const SCRIPT = path.join(__dirname, '../scripts/postinstall')
const REDIRECT = path.join(__dirname, 'fixtures/redirect-https.js')
const HTML_PATH = '/top500'
const CSV_PATH = '/top-500/download/?table=top500Domains'
const CSV_REDIRECT_PATH = '/top-500/download?table=top500Domains'
const BUILD_TIMEOUT_MS = 8000
const LOSER_HEAD_START_MS = 200
const BACKOFF_SECONDS = 30

const SITE = {
  rank: 1,
  rootDomain: 'example.com',
  linkingRootDomains: 1234567,
  domainAuthority: 99
}

const HTML = `<table><tbody><tr>
  <td>1</td><td>example.com</td><td>1,234,567</td><td>99</td>
</tr></tbody></table>`

const CSV = `"Rank","Root Domain","Linking Root Domains","Domain Authority"
"1","example.com","1,234,567","99"
`

const respond = body => (req, res) => setTimeout(() => res.end(body), LOSER_HEAD_START_MS)

const hang = () => {}

const moved = location => (req, res) => res.writeHead(301, { location }).end()

const rateLimit = (req, res) => res.writeHead(503, { 'retry-after': BACKOFF_SECONDS }).end()

const build = async ({ html, csv }) => {
  const routes = {
    [HTML_PATH]: html,
    [CSV_PATH]: moved(CSV_REDIRECT_PATH),
    [CSV_REDIRECT_PATH]: csv
  }
  const server = http.createServer((req, res) => routes[req.url](req, res))
  server.listen(0)
  await once(server, 'listening')

  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'top-sites-'))
  const child = spawn(process.execPath, ['--require', REDIRECT, SCRIPT], {
    cwd,
    detached: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      STUB_ORIGIN: `http://127.0.0.1:${server.address().port}`
    }
  })
  const timer = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), BUILD_TIMEOUT_MS)
  const [code, signal] = await once(child, 'exit')
  clearTimeout(timer)
  server.close()

  const file = path.join(cwd, 'top-sites.json')
  const data = fs.existsSync(file) && JSON.parse(fs.readFileSync(file))
  fs.rmSync(cwd, { recursive: true })
  return { code, signal, data }
}

const BUILT = { code: 0, signal: null, data: [SITE] }

test('writes the HTML list and aborts a hanging CSV download', async t => {
  const routes = { html: respond(HTML), csv: hang }
  t.deepEqual(await build(routes), BUILT)
})

test('writes the CSV list and aborts a hanging HTML download', async t => {
  const routes = { html: hang, csv: respond(CSV) }
  t.deepEqual(await build(routes), BUILT)
})

test('does not wait for the retry backoff of the losing source', async t => {
  const routes = { html: respond(HTML), csv: rateLimit }
  t.deepEqual(await build(routes), BUILT)
})
