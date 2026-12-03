import { describe, expect, test } from 'bun:test'
import { BreadError } from '@breadai/core'
import { createProviderSearch, type SearchTransport } from '../src/index.js'

const PUBLIC = ['1.1.1.1']

function envOf(values: Record<string, string>) {
  return { get: (name: string) => values[name] }
}

function transport(body: unknown, status = 200): { calls: SearchTransport extends never ? never : { url: string; headers: Record<string, string> }[]; client: SearchTransport } {
  const calls: { url: string; headers: Record<string, string>; body?: string }[] = []
  return {
    calls,
    client: {
      resolve: async () => PUBLIC,
      request: async (call) => {
        calls.push(call)
        return { status, body: JSON.stringify(body) }
      },
    },
  }
}

const SHAPES: { provider: string; model: string; env: Record<string, string>; body: unknown; header: string }[] = [
  { provider: 'brave', model: 'web', env: { BRAVE_API_KEY: 'brave-secret' }, header: 'X-Subscription-Token', body: { web: { results: [{ title: 'T', url: 'https://example.com/a', description: 'S', extra: 'page' }] } } },
  { provider: 'tavily', model: 'basic', env: { TAVILY_API_KEY: 'tavily-secret' }, header: 'Authorization', body: { answer: 'nope', results: [{ title: 'T', url: 'https://example.com/a', content: 'S', raw_content: 'page' }] } },
  { provider: 'exa', model: 'auto', env: { EXA_API_KEY: 'exa-secret' }, header: 'Authorization', body: { results: [{ title: 'T', url: 'https://example.com/a', text: 'S' }] } },
  { provider: 'parallel', model: 'fast', env: { PARALLEL_API_KEY: 'parallel-secret' }, header: 'x-api-key', body: { results: [{ title: 'T', url: 'https://example.com/a', excerpt: 'S' }] } },
  { provider: 'you', model: 'web', env: { YDC_API_KEY: 'you-secret' }, header: 'X-API-Key', body: { results: [{ title: 'T', url: 'https://example.com/a', description: 'S' }] } },
  { provider: 'linkup', model: 'web', env: { LINKUP_API_KEY: 'linkup-secret' }, header: 'Authorization', body: { results: [{ name: 'T', url: 'https://example.com/a', snippet: 'S' }] } },
  { provider: 'perplexity', model: 'web', env: { PERPLEXITY_API_KEY: 'pplx-secret' }, header: 'Authorization', body: { results: [{ title: 'T', url: 'https://example.com/a', snippet: 'S' }] } },
  { provider: 'kagi', model: 'web', env: { KAGI_API_KEY: 'kagi-secret' }, header: 'Authorization', body: { data: [{ title: 'T', url: 'https://example.com/a', snippet: 'S' }] } },
  { provider: 'bocha', model: 'web', env: { BOCHA_API_KEY: 'bocha-secret' }, header: 'Authorization', body: { data: { webPages: { value: [{ name: 'T', url: 'https://example.com/a', snippet: 'S', summary: 'page' }] } } } },
  { provider: 'jina', model: 'web', env: { JINA_API_KEY: 'jina-secret' }, header: 'Authorization', body: { data: [{ title: 'T', url: 'https://example.com/a', description: 'S' }] } },
  { provider: 'firecrawl', model: 'web', env: { FIRECRAWL_API_KEY: 'fc-secret' }, header: 'Authorization', body: { data: [{ title: 'T', url: 'https://example.com/a', description: 'S', markdown: 'page' }] } },
  { provider: 'serper', model: 'web', env: { SERPER_API_KEY: 'serper-secret' }, header: 'X-API-KEY', body: { organic: [{ title: 'T', link: 'https://example.com/a', snippet: 'S' }] } },
  { provider: 'dataforseo', model: 'live', env: { DATAFORSEO_LOGIN: 'login', DATAFORSEO_PASSWORD: 'password' }, header: 'Authorization', body: { tasks: [{ result: [{ items: [{ type: 'organic', title: 'T', url: 'https://example.com/a', description: 'S' }, { type: 'paid', title: 'Ad', url: 'https://ad.example', description: 'no' }] }] }] } },
  { provider: 'oxylabs', model: 'web', env: { OXYLABS_USERNAME: 'user', OXYLABS_PASSWORD: 'password' }, header: 'Authorization', body: { results: [{ content: { results: { organic: [{ title: 'T', url: 'https://example.com/a', desc: 'S' }] } } }] } },
  { provider: 'brightdata', model: 'web', env: { BRIGHTDATA_API_KEY: 'bd-secret', BRIGHTDATA_ZONE: 'serp' }, header: 'Authorization', body: { organic: [{ title: 'T', url: 'https://example.com/a', snippet: 'S' }] } },
  { provider: 'microsoft', model: 'web', env: { MICROSOFT_API_KEY: 'ms-secret' }, header: 'x-apikey', body: { webResults: [{ title: 'T', url: 'https://example.com/a', content: 'S', clickUrl: 'https://bing.example/redirect' }] } },
  { provider: 'baidu', model: 'turbo', env: { BAIDU_API_KEY: 'baidu-secret' }, header: 'Authorization', body: { references: [{ title: 'T', url: 'https://example.com/a', snippet: 'S' }] } },
]

describe('search catalog', () => {
  test.each(SHAPES)('$provider returns title, url, and snippet', async ({ provider, model, env, body, header }) => {
    const fake = transport(body)
    const registry = createProviderSearch(fake.client, envOf(env))
    const client = await registry[provider]!(model)
    const hits = await client.search({ query: 'bread', limit: 3 })
    expect(hits).toEqual([{ title: 'T', url: 'https://example.com/a', snippet: 'S' }])
    expect(fake.calls).toHaveLength(1)
    const call = fake.calls[0]!
    const secret = Object.values(env)[0]!
    expect(call.url.includes(secret)).toBe(false)
    expect(call.headers[header] ?? call.headers[header.toLowerCase()]).toBeDefined()
    expect(call.body ?? '').not.toContain('"api_key"')
    if (provider === 'microsoft') expect(call.body).toContain('"contentFormat":"passage"')
    if (provider === 'tavily') expect(call.body).not.toContain('tavily-secret')
  })

  test('yandex reads title, url, and headline and rejects a doctype', async () => {
    const xml = '<doc><title>T</title><url>https://example.com/a</url><headline>S</headline></doc>'
    const fake = transport({ rawData: Buffer.from(xml).toString('base64') })
    const registry = createProviderSearch(fake.client, envOf({ YANDEX_API_KEY: 'yan-secret', YANDEX_FOLDER_ID: 'folder' }))
    const client = await registry.yandex!('ru')
    await expect(client.search({ query: 'bread', limit: 2 })).resolves.toEqual([{ title: 'T', url: 'https://example.com/a', snippet: 'S' }])
    expect(fake.calls[0]!.url.includes('yan-secret')).toBe(false)
    const poisoned = transport({ rawData: Buffer.from('<!DOCTYPE foo [<!ENTITY x "y">]>').toString('base64') })
    const bad = await createProviderSearch(poisoned.client, envOf({ YANDEX_API_KEY: 'yan-secret', YANDEX_FOLDER_ID: 'folder' })).yandex!('international')
    await expect(bad.search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_FAILED' })
  })

  test('a private address is refused before the request', async () => {
    let called = false
    const registry = createProviderSearch({
      resolve: async () => ['10.0.0.1'],
      request: async () => {
        called = true
        return { status: 200, body: '{}' }
      },
    }, envOf({ BRAVE_API_KEY: 'brave-secret' }))
    const client = await registry.brave!('web')
    await expect(client.search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_URL' })
    expect(called).toBe(false)
  })

  test('a redirect status is an error', async () => {
    const fake = transport({}, 302)
    const client = await createProviderSearch(fake.client, envOf({ BRAVE_API_KEY: 'brave-secret' })).brave!('web')
    await expect(client.search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_FAILED', context: { status: 302 } })
    expect(fake.calls).toHaveLength(1)
  })

  test('a key with a newline is rejected', async () => {
    const client = await createProviderSearch(transport({}).client, envOf({ BRAVE_API_KEY: 'bad\nkey' })).brave!('web')
    await expect(client.search({ query: 'bread', limit: 1 })).rejects.toBeInstanceOf(BreadError)
  })

  test('an operator URL with userinfo is rejected', async () => {
    let called = false
    const client = await createProviderSearch({
      request: async () => {
        called = true
        return { status: 200, body: '{}' }
      },
    }, envOf({ SEARXNG_BASE_URL: 'https://user:pass@example.com' })).searxng!('web')
    await expect(client.search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_URL' })
    expect(called).toBe(false)
  })

  test('loopback is accepted only for the three local names', async () => {
    const calls: string[] = []
    const ok = createProviderSearch({
      request: async (call) => {
        calls.push(call.url)
        return { status: 200, body: JSON.stringify({ results: [{ title: 'T', url: 'https://example.com/a', content: 'S' }] }) }
      },
    }, envOf({ SEARXNG_BASE_URL: 'http://127.0.0.1:8080' }))
    await expect((await ok.searxng!('web')).search({ query: 'bread', limit: 1 })).resolves.toEqual([
      { title: 'T', url: 'https://example.com/a', snippet: 'S' },
    ])
    expect(calls[0]).toContain('127.0.0.1')
    const blocked = createProviderSearch({
      resolve: async () => ['10.1.1.1'],
      request: async () => ({ status: 200, body: '{}' }),
    }, envOf({ SEARXNG_BASE_URL: 'https://search.internal' }))
    await expect((await blocked.searxng!('web')).search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_URL' })
  })

  test('an unknown model and a missing env var fail closed', async () => {
    const registry = createProviderSearch(transport({}).client, envOf({ BRAVE_API_KEY: 'brave-secret' }))
    await expect((await registry.brave!('news')).search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'SEARCH_MODEL' })
    const missing = createProviderSearch(transport({}).client, envOf({}))
    await expect((await missing.brave!('web')).search({ query: 'bread', limit: 1 })).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED' })
  })

  test('a hit that contains the key is dropped', async () => {
    const fake = transport({ web: { results: [{ title: 'brave-secret', url: 'https://example.com/a', description: 'S' }] } })
    const client = await createProviderSearch(fake.client, envOf({ BRAVE_API_KEY: 'brave-secret' })).brave!('web')
    await expect(client.search({ query: 'bread', limit: 1 })).resolves.toEqual([])
  })

  test('localhost and [::1] are accepted', async () => {
    for (const base of ['http://localhost:9', 'http://[::1]:9']) {
      const calls: string[] = []
      const registry = createProviderSearch({
        request: async (call) => {
          calls.push(call.url)
          return { status: 200, body: JSON.stringify({ results: [{ title: 'T', url: 'https://example.com/a', content: 'S' }] }) }
        },
      }, envOf({ SEARXNG_BASE_URL: base }))
      await expect((await registry.searxng!('web')).search({ query: 'bread', limit: 1 })).resolves.toEqual([
        { title: 'T', url: 'https://example.com/a', snippet: 'S' },
      ])
      const url = new URL(calls[0]!)
      expect(url.hostname).toBe(new URL(base).hostname)
      expect(url.pathname).toBe('/search')
    }
  })

  test('http://127.0.0.2 and http://example.com throw before a request', async () => {
    for (const base of ['http://127.0.0.2', 'http://example.com']) {
      let called = false
      const registry = createProviderSearch({
        resolve: async () => {
          called = true
          return ['1.1.1.1']
        },
        request: async () => {
          called = true
          return { status: 200, body: '{}' }
        },
      }, envOf({ SEARCH_COMPATIBLE_BASE_URL: base }))
      await expect((await registry['search-compatible']!('web')).search({ query: 'bread', limit: 1 })).rejects.toMatchObject({
        code: 'SEARCH_URL',
      })
      expect(called).toBe(false)
    }
  })

  test('search-compatible posts query and limit and sends the bearer only as a header', async () => {
    const fake = transport({ results: [{ title: 'T', url: 'https://example.com/a', snippet: 'S' }] })
    const registry = createProviderSearch(fake.client, envOf({
      SEARCH_COMPATIBLE_BASE_URL: 'https://search.example/v1',
      SEARCH_COMPATIBLE_API_KEY: 'compat-secret',
    }))
    const client = await registry['search-compatible']!('web')
    await expect(client.search({ query: 'bread', limit: 4 })).resolves.toEqual([
      { title: 'T', url: 'https://example.com/a', snippet: 'S' },
    ])
    const call = fake.calls[0]!
    expect(JSON.parse(call.body ?? '')).toEqual({ query: 'bread', limit: 4 })
    expect(call.headers.Authorization).toBe('Bearer compat-secret')
    expect(call.url.includes('compat-secret')).toBe(false)
    expect(call.body ?? '').not.toContain('compat-secret')
  })

  test('parallel uses each result excerpts', async () => {
    const fake = transport({
      results: [
        { title: 'A', url: 'https://example.com/a', excerpts: ['first'] },
        { title: 'B', url: 'https://example.com/b', excerpts: ['second'] },
      ],
    })
    const client = await createProviderSearch(fake.client, envOf({ PARALLEL_API_KEY: 'parallel-secret' })).parallel!('fast')
    await expect(client.search({ query: 'bread', limit: 5 })).resolves.toEqual([
      { title: 'A', url: 'https://example.com/a', snippet: 'first' },
      { title: 'B', url: 'https://example.com/b', snippet: 'second' },
    ])
  })

  test('linkup and searxng honor the requested limit', async () => {
    const rows = [
      { name: 'A', title: 'A', url: 'https://example.com/a', snippet: 'S', content: 'S' },
      { name: 'B', title: 'B', url: 'https://example.com/b', snippet: 'S', content: 'S' },
      { name: 'C', title: 'C', url: 'https://example.com/c', snippet: 'S', content: 'S' },
    ]
    const linkup = transport({ results: rows })
    const linkupHits = await (await createProviderSearch(linkup.client, envOf({ LINKUP_API_KEY: 'linkup-secret' })).linkup!('web'))
      .search({ query: 'bread', limit: 2 })
    expect(linkupHits.map((hit) => hit.title)).toEqual(['A', 'B'])

    const searx = transport({ results: rows })
    const searxHits = await (await createProviderSearch(searx.client, envOf({ SEARXNG_BASE_URL: 'https://example.com/searxng/' })).searxng!('web'))
      .search({ query: 'bread', limit: 2 })
    expect(searxHits.map((hit) => hit.title)).toEqual(['A', 'B'])
    expect(new URL(searx.calls[0]!.url).pathname).toBe('/searxng/search')
  })

  test('a dataforseo hit with a secret or a non-http url is dropped', async () => {
    const login = 'dfs-login'
    const password = 'dfs-password'
    const token = Buffer.from(`${login}:${password}`, 'utf8').toString('base64')
    const fake = transport({
      tasks: [{ result: [{ items: [
        { type: 'organic', title: 'T', url: 'javascript:alert(1)', description: 'S' },
        { type: 'organic', title: 'T', url: 'https://user:pass@example.com/a', description: 'S' },
        { type: 'organic', title: login, url: 'https://example.com/a', description: 'S' },
        { type: 'organic', title: 'T', url: 'https://example.com/b', description: password },
        { type: 'organic', title: 'T', url: 'https://example.com/c', description: token },
        { type: 'organic', title: 'Ok', url: 'https://example.com/ok', description: 'S' },
      ] }] }],
    })
    const client = await createProviderSearch(fake.client, envOf({ DATAFORSEO_LOGIN: login, DATAFORSEO_PASSWORD: password })).dataforseo!('live')
    await expect(client.search({ query: 'bread', limit: 10 })).resolves.toEqual([
      { title: 'Ok', url: 'https://example.com/ok', snippet: 'S' },
    ])
  })
})
