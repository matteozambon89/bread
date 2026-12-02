import type { SearchRegistry } from '@breadai/core'
import { createProviderSearch } from './hosts.js'

export { createProviderSearch } from './hosts.js'
export type { SearchTransport } from './pinned.js'

/** Twenty search hosts. Importing this object does not call a host. */
export const providerSearch: SearchRegistry = createProviderSearch()
