import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { keyRequest } from './keys.js'
import { PolyDocApiError, PolyDocTimeoutError } from './errors.js'

let server: http.Server | undefined

afterEach(async () => {
  if (server) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  }
})

interface Seen {
  method?: string
  url?: string
  headers?: http.IncomingHttpHeaders
  body?: string
}

function listen(
  status: number,
  answer: unknown,
  seen: Seen = {}
): Promise<string> {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      Object.assign(seen, {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      })
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(answer))
    })
  })
  return new Promise((resolve) => {
    server!.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${(server!.address() as AddressInfo).port}`)
    })
  })
}

describe('keyRequest', () => {
  it('sends the admin key, method, path and JSON body, and returns data', async () => {
    const seen: Seen = {}
    const baseUrl = await listen(
      200,
      { success: true, message: 'API key updated.', data: { id: 'k1' } },
      seen
    )

    const data = await keyRequest(
      { method: 'PATCH', path: '/api-keys/k1', body: { disabled: true } },
      { apiKey: 'pd_admin_x', baseUrl }
    )

    expect(data).toEqual({ id: 'k1' })
    expect(seen.method).toBe('PATCH')
    expect(seen.url).toBe('/api-keys/k1')
    expect(seen.headers?.authorization).toBe('Bearer pd_admin_x')
    expect(seen.headers?.['content-type']).toBe('application/json')
    expect(seen.headers?.['x-sandbox']).toBeUndefined()
    expect(JSON.parse(seen.body!)).toEqual({ disabled: true })
  })

  it('sends no body and no content type on a GET', async () => {
    const seen: Seen = {}
    const baseUrl = await listen(
      200,
      { success: true, message: 'API keys listed.', data: [] },
      seen
    )

    await keyRequest(
      { method: 'GET', path: '/api-keys' },
      { apiKey: 'pd_admin_x', baseUrl }
    )

    expect(seen.body).toBe('')
    expect(seen.headers?.['content-type']).toBeUndefined()
  })

  it("throws PolyDocApiError with the API's message on a non-2xx answer", async () => {
    const baseUrl = await listen(409, {
      success: false,
      message: 'Another API key already has this label.',
      error: 'Conflict',
    })

    const err = await keyRequest(
      { method: 'POST', path: '/api-keys', body: { label: 'a' } },
      { apiKey: 'pd_admin_x', baseUrl }
    ).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(PolyDocApiError)
    expect((err as PolyDocApiError).status).toBe(409)
    expect((err as PolyDocApiError).message).toBe(
      'Another API key already has this label.'
    )
  })

  it('throws PolyDocTimeoutError when the server never answers', async () => {
    server = http.createServer(() => {})
    const baseUrl = await new Promise<string>((resolve) => {
      server!.listen(0, '127.0.0.1', () =>
        resolve(`http://127.0.0.1:${(server!.address() as AddressInfo).port}`)
      )
    })

    await expect(
      keyRequest(
        { method: 'GET', path: '/api-keys' },
        { apiKey: 'k', baseUrl, timeoutMs: 50 }
      )
    ).rejects.toBeInstanceOf(PolyDocTimeoutError)
  })
})
