import { describe, expect, test } from 'bun:test'
import type { AgentConfig, ToolContext, ToolDefinition } from '@breadai/core'
import { envProvider } from '@breadai/core'
import { createProviderSearch } from '../../../providers/search/src/index.ts'
import { web } from '../src/index.js'
import { htmlToText } from '../src/html.js'

function agent(setting: unknown, search?: AgentConfig<unknown, unknown>['search']): AgentConfig<unknown, unknown> {
  return { plugins: { web: setting }, ...(search ? { search } : {}) } as AgentConfig<unknown, unknown>
}

function ctx(): ToolContext {
  return { agentId: 'researcher', sessionId: 's', runId: 'run-1', credentials: envProvider() }
}

async function tools(plugin: ReturnType<typeof web>, cfg: AgentConfig<unknown, unknown>): Promise<ToolDefinition[]> {
  return Promise.resolve(plugin.resolveAgentTools!('researcher', cfg))
}

describe('web plugin', () => {
  test('an empty opt-in attaches nothing and fetch does not enable search', async () => {
    const plugin = web()
    expect(await tools(plugin, agent({}))).toEqual([])
    expect(await tools(plugin, agent(null))).toEqual([])
    expect(await tools(plugin, agent(false))).toEqual([])
    const fetchOnly = await tools(plugin, agent({ fetch: true }))
    expect(fetchOnly.map((tool) => tool.name)).toEqual(['fetch'])
  })

  test('search without a registry fails at assembly', async () => {
    const plugin = web()
    await expect(tools(plugin, agent({ search: { provider: 'brave', model: 'web' } }))).rejects.toMatchObject({
      code: 'SEARCH_NOT_CONFIGURED',
    })
  })

  test('fetch rejects a disallowed content type and strips scripts', async () => {
    const plugin = web({
      load: async () => ({ status: 200, headers: { 'content-type': 'application/pdf' }, body: 'nope', url: 'https://example.com/file' }),
    })
    const [fetchTool] = await tools(plugin, agent({ fetch: true }))
    await expect(fetchTool!.execute({ url: 'https://example.com' }, ctx())).rejects.toMatchObject({ code: 'WEB_FETCH_TYPE' })
    const text = htmlToText('<p>Hi</p><script>secret()</script><style>.x{}</style>there', 100)
    expect(text).toContain('Hi')
    expect(text).toContain('there')
    expect(text).not.toContain('secret')
    expect(text).not.toContain('.x')
  })

  test('unsafe character references and comparisons do not throw', () => {
    const text = htmlToText('<p>&#x110000; &#xD800;</p><div>a < b > c</div><script>secret()</script><style>.hidden{}</style>', 200)
    expect(text).toContain('a < b > c')
    expect(text).not.toContain('secret')
    expect(text).not.toContain('.hidden')
    expect(htmlToText(`<p>${'a'.repeat(50)}</p>`, 10)).toHaveLength(10)
  })

  test('text/html and xhtml return converted text with script and style gone', async () => {
    const html = '<p>Hello</p><script>secret()</script><style>.x{}</style><p>a < b > c</p>'
    for (const type of ['text/html', 'application/xhtml+xml']) {
      const plugin = web({
        load: async () => ({ status: 200, headers: { 'content-type': type }, body: html, url: 'https://example.com/final' }),
      })
      const [fetchTool] = await tools(plugin, agent({ fetch: true }))
      const result = await fetchTool!.execute({ url: 'https://example.com/start' }, ctx()) as { url: string; text: string }
      expect(result.url).toBe('https://example.com/final')
      expect(result.text).toContain('Hello')
      expect(result.text).toContain('a < b > c')
      expect(result.text).not.toContain('secret')
      expect(result.text).not.toContain('.x')
    }
  })

  test('text/plain is sliced to maxChars', async () => {
    const plugin = web({
      maxChars: 5,
      load: async () => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'abcdefghij', url: 'https://example.com/p' }),
    })
    const [fetchTool] = await tools(plugin, agent({ fetch: true }))
    await expect(fetchTool!.execute({ url: 'https://example.com/start' }, ctx())).resolves.toEqual({
      url: 'https://example.com/p',
      text: 'abcde',
    })
  })

  test('missing, repeated, or non-utf-8 types throw', async () => {
    const headers = [undefined, 'text/html, text/plain', 'text/html; charset=iso-8859-1']
    for (const contentType of headers) {
      const plugin = web({
        load: async () => ({
          status: 200,
          headers: contentType === undefined ? {} : { 'content-type': contentType },
          body: '<p>x</p>',
          url: 'https://example.com/',
        }),
      })
      const [fetchTool] = await tools(plugin, agent({ fetch: true }))
      await expect(fetchTool!.execute({ url: 'https://example.com/' }, ctx())).rejects.toMatchObject({ code: 'WEB_FETCH_TYPE' })
    }
  })

  test('gzip throws', async () => {
    const plugin = web({
      load: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' },
        body: '<p>x</p>',
        url: 'https://example.com/',
      }),
    })
    const [fetchTool] = await tools(plugin, agent({ fetch: true }))
    await expect(fetchTool!.execute({ url: 'https://example.com/' }, ctx())).rejects.toMatchObject({ code: 'WEB_FETCH_ENCODING' })
  })

  test('the fifth in-flight fetch throws and a finished call releases the slot', async () => {
    let entered = 0
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const plugin = web({
      load: async () => {
        entered += 1
        await gate
        return { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok', url: 'https://example.com/ok' }
      },
    })
    const [fetchTool] = await tools(plugin, agent({ fetch: true }))
    const pending = [0, 1, 2, 3].map(() => fetchTool!.execute({ url: 'https://example.com/a' }, ctx()))
    expect(entered).toBe(4)
    await expect(fetchTool!.execute({ url: 'https://example.com/b' }, ctx())).rejects.toMatchObject({ code: 'WEB_FETCH_LIMIT' })
    release()
    await Promise.all(pending)
    await expect(fetchTool!.execute({ url: 'https://example.com/c' }, ctx())).resolves.toEqual({
      url: 'https://example.com/ok',
      text: 'ok',
    })
  })

  test('search uses the closed-over registry and returns snippets', async () => {
    const search = createProviderSearch(
      {
        resolve: async () => ['1.1.1.1'],
        request: async () => ({
          status: 200,
          body: JSON.stringify({ web: { results: [{ title: 'T', url: 'https://example.com/a', description: 'S', raw_content: 'page' }] } }),
        }),
      },
      { get: (name) => (name === 'BRAVE_API_KEY' ? 'brave-secret' : undefined) },
    )
    const plugin = web({ search })
    const found = await tools(plugin, agent({ fetch: true, search: { provider: 'brave', model: 'web' } }))
    expect(found.map((tool) => tool.name)).toEqual(['fetch', 'search'])
    expect(found.every((tool) => tool.ask === true)).toBe(true)
    const searchTool = found.find((tool) => tool.name === 'search')!
    await expect(searchTool.execute({ query: 'bread', limit: 2 }, ctx())).resolves.toEqual([
      { title: 'T', url: 'https://example.com/a', snippet: 'S' },
    ])
  })

  test('the agent search registry wins and a missing key falls through', async () => {
    const pluginRegistry = {
      brave: () => ({ search: async () => [{ title: 'plugin', url: 'https://example.com/a', snippet: 'S' }] }),
    }
    const agentRegistry = {
      brave: () => ({ search: async () => [{ title: 'agent', url: 'https://example.com/a', snippet: 'S' }] }),
    }
    const plugin = web({ search: pluginRegistry })
    const found = await tools(plugin, agent({ search: { provider: 'brave', model: 'web' } }, agentRegistry))
    const searchTool = found.find((tool) => tool.name === 'search')!
    await expect(searchTool.execute({ query: 'bread' }, ctx())).resolves.toEqual([
      { title: 'agent', url: 'https://example.com/a', snippet: 'S' },
    ])

    const other = { other: () => ({ search: async () => [{ title: 'other', url: 'https://example.com/a', snippet: 'S' }] }) }
    const fallback = await tools(plugin, agent({ search: { provider: 'brave', model: 'web' } }, other))
    const fallbackTool = fallback.find((tool) => tool.name === 'search')!
    await expect(fallbackTool.execute({ query: 'bread' }, ctx())).resolves.toEqual([
      { title: 'plugin', url: 'https://example.com/a', snippet: 'S' },
    ])
  })

  test('an unknown search provider throws', async () => {
    const plugin = web({
      search: { brave: () => ({ search: async () => [] }) },
    })
    const found = await tools(plugin, agent({ search: { provider: 'missing', model: 'web' } }))
    const searchTool = found.find((tool) => tool.name === 'search')!
    await expect(searchTool.execute({ query: 'bread' }, ctx())).rejects.toMatchObject({ code: 'UNKNOWN_SEARCH_PROVIDER' })
  })

  test('a search ref with no model attaches no search tool', async () => {
    const plugin = web({
      search: { brave: () => ({ search: async () => [] }) },
    })
    const found = await tools(plugin, agent({ fetch: true, search: { provider: 'brave' } }))
    expect(found.map((tool) => tool.name)).toEqual(['fetch'])
  })

  test('search passes ctx.signal into the client', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const plugin = web({
      search: {
        brave: () => ({
          search: async (input) => {
            seen = input.signal
            return []
          },
        }),
      },
    })
    const found = await tools(plugin, agent({ search: { provider: 'brave', model: 'web' } }))
    const searchTool = found.find((tool) => tool.name === 'search')!
    await searchTool.execute({ query: 'bread' }, { ...ctx(), signal: controller.signal })
    expect(seen).toBe(controller.signal)
  })
})
