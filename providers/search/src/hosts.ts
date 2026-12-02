import { BreadError, type SearchHit, type SearchRegistry } from '@breadai/core'
import { assertOperatorUrl, sendPinned, type SearchCall, type SearchTransport } from './pinned.js'

interface Env {
  get(name: string): string | undefined
}

interface Built {
  call: SearchCall
  secrets: readonly string[]
}

interface Host {
  models: readonly string[]
  required: readonly string[]
  queryCap?: number
  weightHan?: boolean
  build(query: string, limit: number, model: string, env: Env): Built
  read(json: unknown): SearchHit[]
}

const HOSTS: Record<string, Host> = {
  brave: {
    models: ['web'],
    required: ['BRAVE_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'brave', ['BRAVE_API_KEY']).BRAVE_API_KEY!
      const url = new URL('https://api.search.brave.com/res/v1/web/search')
      url.searchParams.set('q', query)
      url.searchParams.set('count', String(limit))
      return { secrets: [key], call: { url: url.toString(), method: 'GET', headers: { 'X-Subscription-Token': key, Accept: 'application/json' } } }
    },
    read: (json) => list(dig(json, ['web', 'results']), 'title', 'url', 'description'),
  },
  tavily: {
    models: ['basic', 'fast', 'advanced', 'ultra-fast'],
    required: ['TAVILY_API_KEY'],
    build(query, limit, model, env) {
      const key = must(env, 'tavily', ['TAVILY_API_KEY']).TAVILY_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.tavily.com/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, max_results: limit, search_depth: model, include_answer: false, include_raw_content: false }),
        },
      }
    },
    read: (json) => list(dig(json, ['results']), 'title', 'url', 'content'),
  },
  exa: {
    models: ['auto', 'fast', 'deep'],
    required: ['EXA_API_KEY'],
    build(query, limit, model, env) {
      const key = must(env, 'exa', ['EXA_API_KEY']).EXA_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.exa.ai/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, numResults: limit, type: model }),
        },
      }
    },
    read: (json) => list(dig(json, ['results']), 'title', 'url', 'text'),
  },
  parallel: {
    models: ['turbo', 'fast', 'basic', 'advanced'],
    required: ['PARALLEL_API_KEY'],
    build(query, limit, model, env) {
      const key = must(env, 'parallel', ['PARALLEL_API_KEY']).PARALLEL_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.parallel.ai/v1/search',
          method: 'POST',
          headers: { 'x-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ objective: query, search_queries: [query], mode: model, advanced_settings: { max_results: limit } }),
        },
      }
    },
    read: parallelHits,
  },
  you: {
    models: ['web'],
    required: ['YDC_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'you', ['YDC_API_KEY']).YDC_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://ydc-index.io/v1/search',
          method: 'POST',
          headers: { 'X-API-Key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, count: limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['results']) ?? dig(json, ['hits']), 'title', 'url', 'description'),
  },
  linkup: {
    models: ['web'],
    required: ['LINKUP_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'linkup', ['LINKUP_API_KEY']).LINKUP_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.linkup.so/v1/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ q: query, depth: 'standard', outputType: 'searchResults' }),
        },
      }
    },
    read: (json) => list(dig(json, ['results']), 'name', 'url', 'snippet'),
  },
  perplexity: {
    models: ['web'],
    required: ['PERPLEXITY_API_KEY'],
    queryCap: 2000,
    build(query, limit, _model, env) {
      const key = must(env, 'perplexity', ['PERPLEXITY_API_KEY']).PERPLEXITY_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.perplexity.ai/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, max_results: limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['results']), 'title', 'url', 'snippet'),
  },
  kagi: {
    models: ['web'],
    required: ['KAGI_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'kagi', ['KAGI_API_KEY']).KAGI_API_KEY!
      const url = new URL('https://kagi.com/api/v1/search')
      url.searchParams.set('q', query)
      url.searchParams.set('limit', String(limit))
      return { secrets: [key], call: { url: url.toString(), method: 'GET', headers: { Authorization: `Bot ${key}`, Accept: 'application/json' } } }
    },
    read: (json) => list(dig(json, ['data']), 'title', 'url', 'snippet'),
  },
  bocha: {
    models: ['web'],
    required: ['BOCHA_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'bocha', ['BOCHA_API_KEY']).BOCHA_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.bocha.cn/v1/web-search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, count: limit, summary: false }),
        },
      }
    },
    read: (json) => list(dig(json, ['data', 'webPages', 'value']) ?? dig(json, ['data', 'webPages']), 'name', 'url', 'snippet'),
  },
  jina: {
    models: ['web'],
    required: ['JINA_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'jina', ['JINA_API_KEY']).JINA_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://s.jina.ai/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ q: query, num: limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['data']) ?? (Array.isArray(json) ? json : undefined), 'title', 'url', 'description'),
  },
  firecrawl: {
    models: ['web'],
    required: ['FIRECRAWL_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'firecrawl', ['FIRECRAWL_API_KEY']).FIRECRAWL_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.firecrawl.dev/v2/search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['data', 'web']) ?? dig(json, ['data']), 'title', 'url', 'description'),
  },
  serper: {
    models: ['web'],
    required: ['SERPER_API_KEY'],
    build(query, limit, _model, env) {
      const key = must(env, 'serper', ['SERPER_API_KEY']).SERPER_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://google.serper.dev/search',
          method: 'POST',
          headers: { 'X-API-KEY': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ q: query, num: limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['organic']), 'title', 'link', 'snippet'),
  },
  dataforseo: {
    models: ['live'],
    required: ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD'],
    queryCap: 700,
    build(query, limit, _model, env) {
      const values = must(env, 'dataforseo', ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD'])
      const login = values.DATAFORSEO_LOGIN!
      const password = values.DATAFORSEO_PASSWORD!
      const token = Buffer.from(`${login}:${password}`, 'utf8').toString('base64')
      return {
        secrets: [login, password, token],
        call: {
          url: 'https://api.dataforseo.com/v3/serp/google/organic/live/advanced',
          method: 'POST',
          headers: { Authorization: `Basic ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify([{ keyword: query, location_code: 2840, language_code: 'en', depth: limit }]),
        },
      }
    },
    read: (json) => {
      const items = dig(json, ['tasks', '0', 'result', '0', 'items'])
      return list(Array.isArray(items) ? items.filter((item) => record(item) && item.type === 'organic') : undefined, 'title', 'url', 'description')
    },
  },
  oxylabs: {
    models: ['web'],
    required: ['OXYLABS_USERNAME', 'OXYLABS_PASSWORD'],
    build(query, limit, _model, env) {
      const values = must(env, 'oxylabs', ['OXYLABS_USERNAME', 'OXYLABS_PASSWORD'])
      const login = values.OXYLABS_USERNAME!
      const password = values.OXYLABS_PASSWORD!
      const token = Buffer.from(`${login}:${password}`, 'utf8').toString('base64')
      return {
        secrets: [login, password, token],
        call: {
          url: 'https://realtime.oxylabs.io/v1/queries',
          method: 'POST',
          headers: { Authorization: `Basic ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ source: 'google_search', query, parse: true, limit }),
        },
      }
    },
    read: (json) => list(dig(json, ['results', '0', 'content', 'results', 'organic']) ?? dig(json, ['results']), 'title', 'url', 'desc'),
  },
  brightdata: {
    models: ['web'],
    required: ['BRIGHTDATA_API_KEY', 'BRIGHTDATA_ZONE'],
    build(query, limit, _model, env) {
      const values = must(env, 'brightdata', ['BRIGHTDATA_API_KEY', 'BRIGHTDATA_ZONE'])
      const zone = values.BRIGHTDATA_ZONE!
      if (!/^[A-Za-z0-9._-]+$/.test(zone)) {
        throw new BreadError('Search provider "brightdata" zone is not a token.', 'PROVIDER_NOT_CONFIGURED', { provider: 'brightdata' })
      }
      const key = values.BRIGHTDATA_API_KEY!
      const target = new URL('https://www.google.com/search')
      target.searchParams.set('q', query)
      target.searchParams.set('num', String(limit))
      return {
        secrets: [key],
        call: {
          url: 'https://api.brightdata.com/request',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ zone, url: target.toString(), format: 'json' }),
        },
      }
    },
    read: (json) => list(dig(json, ['organic']) ?? dig(json, ['results']), 'title', 'url', 'snippet'),
  },
  microsoft: {
    models: ['web'],
    required: ['MICROSOFT_API_KEY'],
    queryCap: 1000,
    build(query, limit, _model, env) {
      const key = must(env, 'microsoft', ['MICROSOFT_API_KEY']).MICROSOFT_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://api.microsoft.ai/v3/search/web',
          method: 'POST',
          headers: { 'x-apikey': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, maxResults: limit, contentFormat: 'passage', maxLength: 500 }),
        },
      }
    },
    read: (json) => list(dig(json, ['webResults']), 'title', 'url', 'content'),
  },
  yandex: {
    models: ['ru', 'tr', 'international'],
    required: ['YANDEX_API_KEY', 'YANDEX_FOLDER_ID'],
    queryCap: 400,
    build(query, limit, model, env) {
      const values = must(env, 'yandex', ['YANDEX_API_KEY', 'YANDEX_FOLDER_ID'])
      const key = values.YANDEX_API_KEY!
      const searchType = model === 'ru' ? 'SEARCH_TYPE_RU' : model === 'tr' ? 'SEARCH_TYPE_TR' : 'SEARCH_TYPE_COM'
      return {
        secrets: [key],
        call: {
          url: 'https://searchapi.api.cloud.yandex.net/v2/web/search',
          method: 'POST',
          headers: { Authorization: `Api-Key ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: { searchType, queryText: query, familyMode: 'FAMILY_MODE_MODERATE', page: '0' },
            groupSpec: { groupMode: 'GROUP_MODE_FLAT', groupsOnPage: String(limit), docsInGroup: '1' },
            folderId: values.YANDEX_FOLDER_ID,
            responseFormat: 'FORMAT_XML',
          }),
        },
      }
    },
    read: (json) => readYandex(json),
  },
  baidu: {
    models: ['standard', 'turbo'],
    required: ['BAIDU_API_KEY'],
    build(query, limit, model, env) {
      const cap = model === 'standard' ? weightedLength(query) : query.length
      const max = model === 'standard' ? 72 : 2000
      if (cap > max) {
        throw new BreadError(`Search provider "baidu" query is over ${max} characters.`, 'SEARCH_QUERY', { provider: 'baidu', limit: max })
      }
      const key = must(env, 'baidu', ['BAIDU_API_KEY']).BAIDU_API_KEY!
      return {
        secrets: [key],
        call: {
          url: 'https://qianfan.baidubce.com/v2/ai_search/web_search',
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: query }],
            search_source: 'baidu_search_v2',
            edition: model,
            resource_type_filter: [{ type: 'web', top_k: limit }],
            query_policy: { enable_rewrite: false },
          }),
        },
      }
    },
    read: (json) => list(dig(json, ['references']), 'title', 'url', 'snippet'),
  },
  searxng: {
    models: ['web'],
    required: ['SEARXNG_BASE_URL'],
    build(query, limit, _model, env) {
      const values = must(env, 'searxng', ['SEARXNG_BASE_URL'])
      const base = assertOperatorUrl(values.SEARXNG_BASE_URL!)
      const rooted = new URL(base.href)
      if (!rooted.pathname.endsWith('/')) rooted.pathname += '/'
      const url = new URL('search', rooted)
      url.searchParams.set('q', query)
      url.searchParams.set('format', 'json')
      const key = env.get('SEARXNG_API_KEY')
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (key) headers.Authorization = `Bearer ${key}`
      return { secrets: key ? [key] : [], call: { url: url.toString(), method: 'GET', headers } }
    },
    read: (json) => list(dig(json, ['results']), 'title', 'url', 'content'),
  },
  'search-compatible': {
    models: ['web'],
    required: ['SEARCH_COMPATIBLE_BASE_URL'],
    build(query, limit, _model, env) {
      const values = must(env, 'search-compatible', ['SEARCH_COMPATIBLE_BASE_URL'])
      const base = assertOperatorUrl(values.SEARCH_COMPATIBLE_BASE_URL!)
      const key = env.get('SEARCH_COMPATIBLE_API_KEY')
      const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
      if (key) headers.Authorization = `Bearer ${key}`
      return {
        secrets: key ? [key] : [],
        call: { url: base.toString(), method: 'POST', headers, body: JSON.stringify({ query, limit }) },
      }
    },
    read: (json) => list(dig(json, ['results']), 'title', 'url', 'snippet'),
  },
}

export function createProviderSearch(transport?: SearchTransport, env: Env = processEnv()): SearchRegistry {
  const registry: SearchRegistry = {}
  for (const [provider, host] of Object.entries(HOSTS)) {
    registry[provider] = (modelId) => ({
      async search({ query, limit, signal }) {
        if (!host.models.includes(modelId)) {
          throw new BreadError(`Unknown search model "${modelId}" for "${provider}".`, 'SEARCH_MODEL', {
            provider,
            model: modelId,
          })
        }
        const cap = host.queryCap ?? 2000
        if (query.length > cap) {
          throw new BreadError(`Search provider "${provider}" query is over ${cap} characters.`, 'SEARCH_QUERY', {
            provider,
            limit: cap,
          })
        }
        const built = host.build(query, limit, modelId, env)
        if (containsSecret(built.call.url, built.secrets)) {
          throw new BreadError('Search key was placed on the URL.', 'SEARCH_URL', { provider })
        }
        if (containsSecret(built.call.body, built.secrets)) {
          throw new BreadError('Search key was placed in the body.', 'SEARCH_URL', { provider })
        }
        const response = await sendPinned(built.call, transport, signal)
        if (response.status < 200 || response.status >= 300) {
          throw new BreadError(`Search provider "${provider}" failed.`, 'SEARCH_FAILED', { provider, status: response.status })
        }
        let json: unknown
        try {
          json = JSON.parse(response.body)
        } catch {
          throw new BreadError(`Search provider "${provider}" failed.`, 'SEARCH_FAILED', { provider, status: response.status })
        }
        return host.read(json).flatMap((hit) => capHit(hit, built.secrets)).slice(0, limit)
      },
    })
  }
  return registry
}

function processEnv(): Env {
  return { get: (name) => {
    const value = process.env[name]
    if (value === undefined || value.trim() === '') return undefined
    return value
  } }
}

function must(env: Env, provider: string, names: readonly string[]): Record<string, string> {
  const unset = names.filter((name) => env.get(name) === undefined)
  if (unset.length > 0) {
    throw new BreadError(`Search provider "${provider}" is not configured. Missing env vars: ${unset.join(', ')}`, 'PROVIDER_NOT_CONFIGURED', { provider, unset })
  }
  return Object.fromEntries(names.map((name) => [name, env.get(name)!]))
}

function weightedLength(query: string): number {
  let total = 0
  for (const char of query) total += (char.codePointAt(0) ?? 0) > 0xff ? 2 : 1
  return total
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function dig(value: unknown, path: readonly string[]): unknown {
  let current = value
  for (const part of path) {
    if (Array.isArray(current)) {
      const index = Number(part)
      current = current[index]
      continue
    }
    if (!record(current)) return undefined
    current = current[part]
  }
  return current
}

function list(value: unknown, titleKey: string, urlKey: string, snippetKey: string): SearchHit[] {
  if (!Array.isArray(value)) return []
  const hits: SearchHit[] = []
  for (const item of value) {
    if (!record(item)) continue
    const title = text(item[titleKey])
    const url = text(item[urlKey] ?? item.url ?? item.link)
    const snippet = text(item[snippetKey] ?? item.snippet ?? item.description)
    if (title === '' || url === '') continue
    if ('clickUrl' in item || 'markdown' in item || 'raw_content' in item) {
      // Display fields only. The extra keys are ignored below.
    }
    hits.push({ title, url, snippet })
  }
  return hits
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parallelHits(json: unknown): SearchHit[] {
  const results = dig(json, ['results'])
  if (!Array.isArray(results)) return []
  const hits: SearchHit[] = []
  for (const item of results) {
    if (!record(item)) continue
    const title = text(item.title)
    const url = text(item.url)
    const excerpt = text(item.excerpt)
    const excerpts = item.excerpts
    const listed = Array.isArray(excerpts) ? excerpts.find((entry) => typeof entry === 'string') : undefined
    const snippet = excerpt !== '' ? excerpt : text(listed)
    if (title === '' || url === '') continue
    hits.push({ title, url, snippet })
  }
  return hits
}

function containsSecret(value: string | undefined, secrets: readonly string[]): boolean {
  if (value === undefined || value === '') return false
  return secrets.some((secret) => secret !== '' && value.includes(secret))
}

function allowedHitUrl(raw: string): boolean {
  if (raw.length > 2000) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  return (url.protocol === 'https:' || url.protocol === 'http:') && url.username === '' && url.password === ''
}

function capHit(hit: SearchHit, secrets: readonly string[]): SearchHit[] {
  if (containsSecret(hit.title, secrets) || containsSecret(hit.url, secrets) || containsSecret(hit.snippet, secrets)) return []
  if (!allowedHitUrl(hit.url)) return []
  return [{
    title: hit.title.slice(0, 300),
    url: hit.url,
    snippet: hit.snippet.slice(0, 500),
  }]
}

function readYandex(json: unknown): SearchHit[] {
  const raw = dig(json, ['rawData'])
  if (typeof raw !== 'string') return []
  const xml = Buffer.from(raw, 'base64').toString('utf8')
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new BreadError('Search provider "yandex" returned a document type.', 'SEARCH_FAILED', { provider: 'yandex', status: 200 })
  }
  const docs = xml.split(/<doc\b/i).slice(1)
  const hits: SearchHit[] = []
  for (const doc of docs) {
    const title = xmlText(doc, 'title')
    const url = xmlText(doc, 'url')
    const snippet = xmlText(doc, 'headline') || xmlText(doc, 'passage')
    if (title && url) hits.push({ title, url, snippet })
  }
  return hits
}

function xmlText(source: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(source)
  if (!match?.[1]) return ''
  return match[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}
