import type { ProviderToolRegistry } from './model-provider.js'
import { BreadError, type AgentConfig, type SourceCrumb } from './types.js'

const SOURCE_CAP = 8
const TITLE_CAP = 300
const URL_CAP = 2000

export async function mergeProviderWebSearch(
  cfg: AgentConfig<unknown, unknown>,
  providerTools: ProviderToolRegistry | undefined,
  aiTools: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (cfg.model.webSearch !== true) return aiTools
  if (cfg.providers && Object.hasOwn(cfg.providers, cfg.model.provider)) {
    throw new BreadError(
      `Web search is not supported for provider "${cfg.model.provider}".`,
      'WEB_SEARCH_NOT_SUPPORTED',
      { provider: cfg.model.provider },
    )
  }
  if (!providerTools || !Object.hasOwn(providerTools, cfg.model.provider)) {
    const known = providerTools ? Object.keys(providerTools) : []
    throw new BreadError(
      `Web search is not supported for provider "${cfg.model.provider}". ` +
        (known.length ? `Registered: ${known.join(', ')}.` : 'No provider tools are registered.'),
      'WEB_SEARCH_NOT_SUPPORTED',
      { provider: cfg.model.provider, registered: known },
    )
  }
  const factory = providerTools[cfg.model.provider]
  if (typeof factory !== 'function') {
    throw new BreadError(
      `Web search is not supported for provider "${cfg.model.provider}".`,
      'WEB_SEARCH_NOT_SUPPORTED',
      { provider: cfg.model.provider },
    )
  }
  const added = await factory(cfg.model.model)
  const merged: Record<string, unknown> = { ...aiTools }
  for (const [name, tool] of Object.entries(added)) {
    if (isLocalExecute(tool)) {
      throw new BreadError(`Provider tool "${name}" has a local execute.`, 'WEB_SEARCH_TOOL', { name })
    }
    if (Object.hasOwn(merged, name)) {
      throw new BreadError(`Provider tool "${name}" collides with an assembled tool.`, 'TOOL_NAME_COLLISION', { name })
    }
    merged[name] = tool
  }
  return merged
}

export function sourceCrumb(
  part: { url?: unknown; title?: unknown },
  base: Omit<SourceCrumb, 'type' | 'url' | 'title'>,
  seen: { count: number },
): SourceCrumb | undefined {
  if (seen.count >= SOURCE_CAP) return undefined
  if (typeof part.url !== 'string' || part.url.length > URL_CAP) return undefined
  let url: URL
  try {
    url = new URL(part.url)
  } catch {
    return undefined
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username !== '' || url.password !== '') {
    return undefined
  }
  seen.count += 1
  const title = typeof part.title === 'string' ? part.title.replaceAll('\0', '').slice(0, TITLE_CAP) : undefined
  return { type: 'source', ...base, url: part.url, ...(title ? { title } : {}) }
}

function isPlainRecord(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function stripRenderedContent<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripRenderedContent(item)) as T
  if (value && typeof value === 'object' && isPlainRecord(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      if (key === 'renderedContent') continue
      out[key] = stripRenderedContent(child)
    }
    return out as T
  }
  return value
}

function isLocalExecute(tool: unknown): boolean {
  return !!tool && typeof tool === 'object' && 'execute' in tool && typeof (tool as { execute?: unknown }).execute === 'function'
}
