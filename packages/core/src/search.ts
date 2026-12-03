import { BreadError } from './types.js'

export interface SearchHit {
  title: string
  url: string
  snippet: string
}

export interface SearchClient {
  search(input: { query: string; limit: number; signal?: AbortSignal }): Promise<SearchHit[]>
}

export type SearchRegistry = Record<string, (modelId: string) => SearchClient | Promise<SearchClient>>

export async function resolveSearchClient(
  registries: readonly (SearchRegistry | undefined)[],
  provider: string,
  model: string,
): Promise<SearchClient> {
  const present = registries.filter((registry): registry is SearchRegistry => registry !== undefined)
  if (present.length === 0) {
    throw new BreadError(
      'No search registry is configured. Set `search` in bread.config.ts (see @breadai/provider-search).',
      'SEARCH_NOT_CONFIGURED',
    )
  }
  for (const registry of present) {
    if (!Object.hasOwn(registry, provider)) continue
    const factory = registry[provider]
    if (typeof factory !== 'function') continue
    return factory(model)
  }
  const known = [...new Set(present.flatMap((registry) => Object.keys(registry)))]
  throw new BreadError(
    `Unknown search provider: "${provider}". ` +
      (known.length ? `Registered: ${known.join(', ')}. ` : 'No search providers are registered. ') +
      'Set `search` in bread.config.ts (see @breadai/provider-search).',
    'UNKNOWN_SEARCH_PROVIDER',
    { provider, registered: known },
  )
}
