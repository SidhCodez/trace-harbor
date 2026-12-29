'use strict'

const http = require('node:http')
const https = require('node:https')

const HOP_BY_HOP = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

function sendJson(res, status, code, message, hint) {
  if (res.headersSent) {
    res.end()
    return
  }
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify({ error: { code, message, hint } }))
}

function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return Promise.resolve(undefined)
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body)
    if (typeof req.body === 'string') return Promise.resolve(Buffer.from(req.body))
    if (req.body === null) return Promise.resolve(Buffer.from('null'))
    return Promise.resolve(Buffer.from(JSON.stringify(req.body)))
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', chunk => chunks.push(Buffer.from(chunk)))
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : undefined))
    req.on('error', reject)
  })
}

/**
 * Same-origin proxy for the separately hosted FastAPI service.
 * Vercel serves the SPA only; this function forwards /api/* without stripping
 * the browser Host header, so the API's host/origin checks and cookies work.
 * Set TRACE_HARBOR_API_PRESERVE_HOST=false when a tunnel requires its own host.
 */
module.exports = async function handler(req, res) {
  const configured = (process.env.TRACE_HARBOR_API_ORIGIN || '').trim().replace(/\/+$/, '')
  if (!configured) {
    return sendJson(
      res,
      503,
      'API_NOT_CONFIGURED',
      'The Trace Harbor API is not connected to this deployment.',
      'Deploy the FastAPI service and set TRACE_HARBOR_API_ORIGIN in Vercel, then redeploy.',
    )
  }

  let origin
  try {
    origin = new URL(configured)
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      (origin.pathname && origin.pathname !== '/') ||
      origin.search ||
      origin.hash
    ) {
      throw new Error('invalid API origin')
    }
  } catch {
    return sendJson(
      res,
      500,
      'API_MISCONFIGURED',
      'The Trace Harbor API address is invalid.',
      'Set TRACE_HARBOR_API_ORIGIN to the FastAPI origin only, for example https://api.example.org.',
    )
  }

  const incoming = new URL(req.url || '/', 'http://localhost')
  const upstreamPath = incoming.pathname.replace(/^\/api(?=\/|$)/, '') || '/'
  const headers = { ...req.headers }
  headers['accept-encoding'] = 'identity'
  const preserveHost =
    (process.env.TRACE_HARBOR_API_PRESERVE_HOST || 'true').trim().toLowerCase() !== 'false'
  if (preserveHost) {
    if (req.headers.host) headers.host = req.headers.host
  } else {
    headers.host = origin.host
  }
  delete headers.connection
  delete headers['transfer-encoding']
  delete headers['content-length']

  let body
  try {
    body = await readBody(req)
  } catch {
    return sendJson(
      res,
      400,
      'INVALID_REQUEST',
      'The request body could not be read.',
      'Please retry.',
    )
  }
  if (body) headers['content-length'] = String(body.length)

  const transport = origin.protocol === 'https:' ? https : http
  const upstream = transport.request(
    {
      protocol: origin.protocol,
      hostname: origin.hostname,
      port: origin.port || undefined,
      method: req.method,
      path: upstreamPath + incoming.search,
      headers,
      servername: origin.hostname,
      timeout: 25_000,
    },
    upstreamRes => {
      res.statusCode = upstreamRes.statusCode || 502
      for (const [key, value] of Object.entries(upstreamRes.headers)) {
        if (value === undefined || HOP_BY_HOP.has(key.toLowerCase())) continue
        res.setHeader(key, value)
      }
      upstreamRes.pipe(res)
    },
  )

  upstream.on('timeout', () => {
    upstream.destroy(new Error('upstream timeout'))
  })
  upstream.on('error', () => {
    if (res.headersSent) {
      res.destroy()
      return
    }
    sendJson(
      res,
      502,
      'API_UNAVAILABLE',
      'Trace Harbor cannot reach its API right now.',
      'Check TRACE_HARBOR_API_ORIGIN and confirm the FastAPI service is running.',
    )
  })
  if (body) upstream.write(body)
  upstream.end()
}
