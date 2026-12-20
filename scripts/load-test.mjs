#!/usr/bin/env node
/**
 * HTTP load test for a Manshya server: many simultaneous clients for a fixed time, then throughput, latency percentiles
 * and status codes. Node built-ins only. See docs/performance.md.
 *
 *   node scripts/load-test.mjs --base http://localhost:3000 --path /status-api/health --concurrency 20 --duration 15
 *   node scripts/load-test.mjs --base … --path /api/accounts?depth=0 --header "Authorization: JWT <token>" …
 *   node scripts/load-test.mjs … --json
 *
 * --spread-ip gives each simulated client its own x-real-ip, as many customers behind the platform's proxy would be.
 * Use it only against your own local or staging server: it is how the per-address rate limits see separate clients.
 * Never run this against production.
 */
const args = process.argv.slice(2)
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d }
const base = opt('--base', 'http://localhost:3000').replace(/\/$/, '')
if (/manshya-production|\.up\.railway\.app/i.test(base) && !args.includes('--i-own-this-staging-host')) { console.error('Refusing: this looks like production. Load-test a local or staging server.'); process.exit(2) }
const path = opt('--path', '/')
const concurrency = Number(opt('--concurrency', 10))
const duration = Number(opt('--duration', 10)) * 1000
const method = opt('--method', 'GET')
const body = opt('--body')
const headers = {}
for (let i = 0; i < args.length; i++) if (args[i] === '--header') { const [k, ...v] = args[i + 1].split(':'); headers[k.trim()] = v.join(':').trim() }
if (body) headers['content-type'] ??= 'application/json'

const latencies = [], codes = {}
let errors = 0, bytes = 0
const until = Date.now() + duration
async function client(n) {
  const h = { ...headers, ...(args.includes('--spread-ip') ? { 'x-real-ip': `10.${(n >> 8) & 255}.${n & 255}.${1 + (n % 250)}` } : {}) }
  while (Date.now() < until) {
    const t = performance.now()
    try {
      const r = await fetch(base + path, { method, headers: h, body, redirect: 'manual' })
      const buf = await r.arrayBuffer()
      bytes += buf.byteLength
      codes[r.status] = (codes[r.status] ?? 0) + 1
    } catch { errors++ }
    latencies.push(performance.now() - t)
  }
}
const started = performance.now()
await Promise.all(Array.from({ length: concurrency }, (_, i) => client(i)))
const seconds = (performance.now() - started) / 1000
latencies.sort((a, b) => a - b)
const pct = p => (latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] * 10) / 10 : null)
const result = {
  path, method, concurrency, seconds: Math.round(seconds * 10) / 10, requests: latencies.length,
  perSecond: Math.round((latencies.length / seconds) * 10) / 10,
  ms: { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: latencies.length ? Math.round(latencies.at(-1)) : null },
  statuses: codes, networkErrors: errors, kb: Math.round(bytes / 1024),
}
if (args.includes('--json')) console.log(JSON.stringify(result))
else console.log(`${method} ${path} ×${concurrency} for ${result.seconds}s: ${result.requests} requests, ${result.perSecond}/s, p50 ${result.ms.p50} ms, p95 ${result.ms.p95} ms, p99 ${result.ms.p99} ms, max ${result.ms.max} ms, statuses ${JSON.stringify(codes)}${errors ? `, ${errors} network errors` : ''}`)
