import {
  BreadError,
  fetchPublicHttps,
  type PublicHttpsResult,
  resolveSearchClient,
  type AgentConfig,
  type BreadPlugin,
  type SearchRegistry,
  type ToolDefinition,
} from '@breadai/core'
import { z } from 'zod'
import { htmlToText } from './html.js'

const DEFAULT_TIMEOUT_MS = 10_000
const TIMEOUT_CEILING_MS = 30_000
const DEFAULT_MAX_BYTES = 256 * 1024
const BYTE_CEILING = 1024 * 1024
const DEFAULT_MAX_CHARS = 20_000
const MAX_IN_FLIGHT = 4

const ALLOWED_TYPES = new Set(['text/html', 'text/plain', 'application/xhtml+xml'])

export interface WebFetchOptions {
  urlAllowlist?: readonly string[]
  timeoutMs?: number
  maxBytes?: number
  maxChars?: number
}

export interface WebOptions extends WebFetchOptions {
  search?: SearchRegistry
  /** Test seam. Production calls `fetchPublicHttps`. */
  load?: (source: string, options?: { urlAllowlist?: readonly string[]; signal?: AbortSignal; maxBytes?: number }) => Promise<PublicHttpsResult>
}

interface WebAgentSetting {
  fetch?: boolean
  search?: { provider?: string; model?: string }
}

const fetchSchema = z.object({ url: z.string().min(1).max(2048) })
const searchSchema = z.object({
  query: z.string().min(1).max(2000),
  limit: z.number().int().min(1).max(10).optional(),
})

export function web(options: WebOptions = {}): BreadPlugin {
  const timeoutMs = bounded(options.timeoutMs, DEFAULT_TIMEOUT_MS, TIMEOUT_CEILING_MS, 'timeoutMs')
  const maxBytes = bounded(options.maxBytes, DEFAULT_MAX_BYTES, BYTE_CEILING, 'maxBytes')
  const maxChars = bounded(options.maxChars, DEFAULT_MAX_CHARS, DEFAULT_MAX_CHARS, 'maxChars')
  const inFlight = new Map<string, number>()
  return {
    name: 'web',
    resolveAgentTools(_agentId, cfg: AgentConfig<unknown, unknown>) {
      const setting = readSetting(cfg)
      if (!setting) return []
      const tools: ToolDefinition[] = []
      if (setting.fetch === true) tools.push(fetchTool(options, timeoutMs, maxBytes, maxChars, inFlight))
      if (isSearchRef(setting.search)) {
        const provider = setting.search.provider
        const model = setting.search.model
        const registries = [cfg.search, options.search]
        if (registries.every((registry) => registry === undefined)) {
          throw new BreadError(
            'No search registry is configured. Set `search` in bread.config.ts (see @breadai/provider-search).',
            'SEARCH_NOT_CONFIGURED',
          )
        }
        tools.push(searchTool(registries, provider, model))
      }
      return tools
    },
  }
}

function fetchTool(
  options: WebOptions,
  timeoutMs: number,
  maxBytes: number,
  maxChars: number,
  inFlight: Map<string, number>,
): ToolDefinition {
  return {
    name: 'fetch',
    description: 'Read one public https page and return its text',
    schema: fetchSchema,
    ask: true,
    async execute(args, ctx) {
      const { url } = fetchSchema.parse(args)
      const running = inFlight.get(ctx.runId) ?? 0
      if (running >= MAX_IN_FLIGHT) {
        throw new BreadError('Too many web fetches are in flight.', 'WEB_FETCH_LIMIT', { runId: ctx.runId })
      }
      inFlight.set(ctx.runId, running + 1)
      const timeout = AbortSignal.timeout(timeoutMs)
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout
      try {
        const load = options.load ?? fetchPublicHttps
        const result = await load(url, {
          ...(options.urlAllowlist ? { urlAllowlist: options.urlAllowlist } : {}),
          maxBytes,
          signal,
        })
        if (!allowedContent(result.headers['content-type'])) {
          throw new BreadError('web_fetch rejected the content type.', 'WEB_FETCH_TYPE', {})
        }
        const encoding = result.headers['content-encoding']
        if (encoding !== undefined && encoding.toLowerCase() !== 'identity') {
          throw new BreadError('web_fetch does not decompress the body.', 'WEB_FETCH_ENCODING', {})
        }
        const type = result.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
        const text = type === 'text/plain' ? result.body.slice(0, maxChars) : htmlToText(result.body, maxChars)
        return { url: result.url, text }
      } finally {
        const next = (inFlight.get(ctx.runId) ?? 1) - 1
        if (next <= 0) inFlight.delete(ctx.runId)
        else inFlight.set(ctx.runId, next)
      }
    },
  }
}

function searchTool(
  registries: readonly (SearchRegistry | undefined)[],
  provider: string,
  model: string,
): ToolDefinition {
  return {
    name: 'search',
    description: 'Search the web and return titles, URLs, and snippets',
    schema: searchSchema,
    ask: true,
    async execute(args, ctx) {
      const parsed = searchSchema.parse(args)
      const client = await resolveSearchClient(registries, provider, model)
      return client.search({
        query: parsed.query,
        limit: parsed.limit ?? 5,
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      })
    },
  }
}

function readSetting(cfg: AgentConfig<unknown, unknown>): WebAgentSetting | undefined {
  const setting = cfg.plugins?.web
  if (setting == null || setting === false) return undefined
  if (typeof setting !== 'object') return undefined
  return setting as WebAgentSetting
}

function isSearchRef(value: WebAgentSetting['search']): value is { provider: string; model: string } {
  return !!value && typeof value.provider === 'string' && typeof value.model === 'string' && value.provider !== '' && value.model !== ''
}

function bounded(value: number | undefined, fallback: number, ceiling: number, name: string): number {
  const chosen = value ?? fallback
  if (!Number.isFinite(chosen) || chosen <= 0 || chosen > ceiling) {
    throw new BreadError(`web plugin ${name} is outside 1..${ceiling}.`, 'WEB_OPTION', { name, ceiling })
  }
  return chosen
}

function allowedContent(header: string | undefined): boolean {
  if (!header) return false
  const pieces = header.split(',').map((piece) => piece.trim()).filter((piece) => piece !== '')
  if (pieces.length !== 1) return false
  const [type, ...params] = pieces[0]!.split(';').map((piece) => piece.trim())
  if (!ALLOWED_TYPES.has(type!.toLowerCase())) return false
  const charset = params.find((param) => param.toLowerCase().startsWith('charset='))
  if (!charset) return true
  const value = charset.slice(charset.indexOf('=') + 1).trim().replace(/^"|"$/g, '').toLowerCase()
  return value === 'utf-8'
}
