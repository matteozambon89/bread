import { lookup } from 'node:dns/promises'
import type { LookupOptions } from 'node:dns'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { BreadError, isLoopbackHostname, isPublicAddress, pinnedLookup } from '@breadai/core'

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void

function fixedLookup(address: string): (hostname: string, options: LookupOptions, callback: LookupCallback) => void {
  const family = isIP(address) === 6 ? 6 : 4
  return (_hostname, options, callback) => {
    if (options.all === true) callback(null, [{ address, family }])
    else callback(null, address, family)
  }
}

export interface SearchCall {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

export interface SearchTransport {
  resolve?(hostname: string): Promise<readonly string[]>
  request(call: SearchCall): Promise<{ status: number; body: string }>
}

const BODY_CAP = 1024 * 1024
const TIMEOUT_MS = 10_000

export function assertHeaderValue(value: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new BreadError('Search header is not a single line.', 'SEARCH_HEADER', {})
  }
}

export function assertOperatorUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BreadError('Search base URL is not a URL.', 'SEARCH_URL', {})
  }
  if (url.username !== '' || url.password !== '') {
    throw new BreadError('Search base URL rejects a username or password.', 'SEARCH_URL', {})
  }
  if (url.search !== '' || url.hash !== '') {
    throw new BreadError('Search base URL rejects a query or hash.', 'SEARCH_URL', {})
  }
  const loopback = isLoopbackHostname(url.hostname)
  if (loopback) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new BreadError('Search base URL is not http or https.', 'SEARCH_URL', {})
    }
    return url
  }
  if (url.protocol !== 'https:') {
    throw new BreadError('Search base URL is not public https.', 'SEARCH_URL', {})
  }
  return url
}

function searchFailed(message: string, status: number, cause?: unknown): BreadError {
  return new BreadError(message, 'SEARCH_FAILED', { status }, cause)
}

function raceSignal<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work
  if (signal.aborted) {
    void work.catch(() => {})
    return Promise.reject(searchFailed('Search request failed.', 0, signal.reason))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(searchFailed('Search request failed.', 0, signal.reason))
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

export async function sendPinned(
  call: SearchCall,
  transport?: SearchTransport,
  signal?: AbortSignal,
): Promise<{ status: number; body: string }> {
  for (const value of Object.values(call.headers)) assertHeaderValue(value)
  if (signal?.aborted) throw searchFailed('Search request failed.', 0, signal.reason)
  const url = new URL(call.url)
  if (url.username !== '' || url.password !== '') {
    throw new BreadError('Search URL rejects a username or password.', 'SEARCH_URL', {})
  }
  const pinned = await pin(url, transport?.resolve, signal)
  if (transport?.request) {
    try {
      return await transport.request({ ...call, url: url.toString() })
    } catch (err) {
      if (err instanceof BreadError) throw err
      throw searchFailed('Search request failed.', 0, err)
    }
  }
  return nodeRequest(url, call, pinned, signal)
}

async function pin(url: URL, resolve: SearchTransport['resolve'], signal?: AbortSignal): Promise<string> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isLoopbackHostname(host)) {
    return host === '::1' || host === '[::1]' ? '::1' : '127.0.0.1'
  }
  const lookupHost = resolve ?? (async (hostname: string) => {
    const records = await lookup(hostname, { all: true, verbatim: true })
    return records.map((record) => record.address)
  })
  let found: readonly string[]
  try {
    found = await raceSignal(lookupHost(host), signal)
  } catch (err) {
    if (err instanceof BreadError) throw err
    throw new BreadError('Search host did not resolve.', 'SEARCH_URL', {}, err)
  }
  if (found.length === 0) throw new BreadError('Search host did not resolve.', 'SEARCH_URL', {})
  for (const address of found) {
    if (!isPublicAddress(address)) {
      throw new BreadError('Search host is not a public address.', 'SEARCH_URL', {})
    }
  }
  const pinnedAddress = found[0]
  if (pinnedAddress === undefined) throw new BreadError('Search host did not resolve.', 'SEARCH_URL', {})
  return pinnedAddress
}

function nodeRequest(
  url: URL,
  call: SearchCall,
  address: string,
  signal?: AbortSignal,
): Promise<{ status: number; body: string }> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const secure = url.protocol === 'https:'
  const request = secure ? httpsRequest : httpRequest
  const lookupFn = isPublicAddress(address) ? pinnedLookup(address) : fixedLookup(address)
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(searchFailed('Search request failed.', 0, signal.reason))
      return
    }
    let settled = false
    let deadline: Error | undefined
    let aborting = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    const stop = () => {
      if (timer !== undefined) clearTimeout(timer)
      if (onAbort) signal?.removeEventListener('abort', onAbort)
    }
    const fail = (message: string, status: number, cause?: unknown) => {
      if (settled) return
      settled = true
      stop()
      reject(searchFailed(message, status, cause))
    }
    const succeed = (value: { status: number; body: string }) => {
      if (settled) return
      settled = true
      stop()
      resolve(value)
    }
    const req = request(
      {
        method: call.method,
        protocol: url.protocol,
        hostname,
        port: url.port === '' ? (secure ? 443 : 80) : Number(url.port),
        path: `${url.pathname}${url.search}`,
        servername: hostname,
        agent: false,
        rejectUnauthorized: true,
        headers: { ...call.headers, host: url.host },
        lookup: lookupFn,
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer | string) => {
          const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
          size += buffer.length
          if (size > BODY_CAP) {
            res.destroy()
            fail('Search response is too large.', res.statusCode ?? 0)
            return
          }
          chunks.push(buffer)
        })
        res.on('end', () => {
          succeed({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
        })
        res.on('error', (err) => {
          fail('Search request failed.', res.statusCode ?? 0, err)
        })
      },
    )
    // Deadline from the start of the request, including the body. Not an idle timeout.
    timer = setTimeout(() => {
      deadline = new Error('deadline')
      req.destroy(deadline)
      fail('Search request timed out.', 0, deadline)
    }, TIMEOUT_MS)
    onAbort = () => {
      aborting = true
      req.destroy()
      fail('Search request failed.', 0, signal?.reason)
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    req.on('error', (err) => {
      if (deadline !== undefined && err === deadline) fail('Search request timed out.', 0, err)
      else if (aborting) fail('Search request failed.', 0, signal?.reason ?? err)
      else fail('Search request failed.', 0, err)
    })
    if (call.body !== undefined) req.write(call.body)
    req.end()
  })
}
