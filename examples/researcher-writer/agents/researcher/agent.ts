import { defineAgent } from '@breadai/core'
import { z } from 'zod'

export default defineAgent({
  model: {
    provider: process.env.BREAD_PROVIDER ?? 'anthropic',
    model: process.env.BREAD_MODEL ?? 'claude-opus-4-8',
  },
  inputSchema: z.string(),
  outputSchema: z.string(),
  output: { format: 'text' },
  plugins: {
    web: {
      fetch: true,
      search: {
        provider: process.env.BREAD_SEARCH_PROVIDER ?? 'brave',
        model: process.env.BREAD_SEARCH_MODEL ?? 'web',
      },
    },
  },
  // Exact selectors are the egress grant. A glob such as plugin:web/* leaves ask in place.
  permissions: { allow: ['plugin:web/fetch', 'plugin:web/search'] },
})
