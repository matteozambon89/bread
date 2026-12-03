import { describe, expect, test } from 'bun:test'
import { modelCallOptions } from '../src/model-provider.js'
import { mergeProviderWebSearch, sourceCrumb, stripRenderedContent } from '../src/provider-tools.js'
import type { AgentConfig } from '../src/types.js'

function cfg(over: Partial<AgentConfig<unknown, unknown>['model']> & { providers?: AgentConfig<unknown, unknown>['providers'] } = {}): AgentConfig<unknown, unknown> {
  const { providers, ...model } = over
  return {
    model: { provider: 'openai', model: 'gpt', ...model },
    ...(providers ? { providers } : {}),
  } as AgentConfig<unknown, unknown>
}

const base = { agentId: 'a', runId: 'r', sessionId: 's', seq: 1 }

describe('provider web search', () => {
  test('a flag other than true does not call the factory', async () => {
    let called = false
    const tools = { web_search: async () => { called = true; return {} } }
    await expect(mergeProviderWebSearch(cfg(), { openai: tools }, {})).resolves.toEqual({})
    await expect(mergeProviderWebSearch(cfg({ webSearch: false }), { openai: tools }, {})).resolves.toEqual({})
    expect(called).toBe(false)
    expect(modelCallOptions({ provider: 'openai', model: 'gpt', webSearch: true })).not.toHaveProperty('webSearch')
  })

  test('true merges only the factory tool', async () => {
    const tool = { description: 'search' }
    const merged = await mergeProviderWebSearch(cfg({ webSearch: true }), { openai: async () => ({ web_search: tool }) }, { echo: { execute() {} } })
    expect(merged.web_search).toBe(tool)
    expect(merged.echo).toBeDefined()
  })

  test('a local execute is rejected', async () => {
    await expect(
      mergeProviderWebSearch(cfg({ webSearch: true }), { openai: async () => ({ web_search: { execute() {} } }) }, {}),
    ).rejects.toMatchObject({ code: 'WEB_SEARCH_TOOL' })
  })

  test('a colliding name is rejected', async () => {
    await expect(
      mergeProviderWebSearch(cfg({ webSearch: true }), { openai: async () => ({ web_search: {} }) }, { web_search: {} }),
    ).rejects.toMatchObject({ code: 'TOOL_NAME_COLLISION' })
  })

  test('webSearch true rejects a missing registry, a missing key, and a non-function factory', async () => {
    await expect(mergeProviderWebSearch(cfg({ webSearch: true }), undefined, {})).rejects.toMatchObject({
      code: 'WEB_SEARCH_NOT_SUPPORTED',
    })
    await expect(
      mergeProviderWebSearch(cfg({ webSearch: true }), { anthropic: async () => ({}) }, {}),
    ).rejects.toMatchObject({ code: 'WEB_SEARCH_NOT_SUPPORTED' })
    await expect(
      mergeProviderWebSearch(cfg({ webSearch: true }), { openai: 'nope' as never }, {}),
    ).rejects.toMatchObject({ code: 'WEB_SEARCH_NOT_SUPPORTED' })
  })

  test('an agent provider map that shadows the key is rejected', async () => {
    let called = false
    await expect(mergeProviderWebSearch(
      cfg({ webSearch: true, providers: { openai: () => ({}) as never } }),
      { openai: async () => { called = true; return { web_search: {} } } },
      {},
    )).rejects.toMatchObject({ code: 'WEB_SEARCH_NOT_SUPPORTED' })
    expect(called).toBe(false)
  })

  test('source crumbs keep http(s) urls and drop the rest', () => {
    const seen = { count: 0 }
    expect(sourceCrumb({ url: 'javascript:alert(1)' }, base, seen)).toBeUndefined()
    expect(sourceCrumb({ url: `https://example.com/${'a'.repeat(2000)}` }, base, seen)).toBeUndefined()
    expect(sourceCrumb({ url: 'https://user:pass@example.com/a', title: 'T' }, base, seen)).toBeUndefined()
    expect(sourceCrumb({ url: 'https://example.com/a', title: 'Hi\0' }, base, seen)).toMatchObject({
      type: 'source',
      url: 'https://example.com/a',
      title: 'Hi',
    })
    expect(seen.count).toBe(1)
  })

  test('source crumbs keep http, drop the ninth url, and slice a title to 300 characters', () => {
    const seen = { count: 0 }
    expect(sourceCrumb({ url: 'http://example.com/a' }, base, seen)?.url).toBe('http://example.com/a')
    for (let index = 0; index < 7; index += 1) {
      expect(sourceCrumb({ url: `https://example.com/${index}` }, base, seen)).toBeDefined()
    }
    expect(seen.count).toBe(8)
    expect(sourceCrumb({ url: 'https://example.com/ninth' }, base, seen)).toBeUndefined()
    const title = 't'.repeat(300)
    expect(sourceCrumb({ url: 'https://example.com/t', title: `${title}extra` }, base, { count: 0 })?.title).toBe(title)
  })

  test('rendered content is removed from stored messages', () => {
    const stored = stripRenderedContent({
      providerMetadata: { google: { groundingMetadata: { searchEntryPoint: { renderedContent: '<b>no</b>', url: 'https://example.com' } } } },
    })
    expect(JSON.stringify(stored)).not.toContain('renderedContent')
    expect(JSON.stringify(stored)).toContain('https://example.com')
  })

  test('stripRenderedContent removes renderedContent inside an array and leaves built-ins', () => {
    const bytes = new Uint8Array([4, 5, 6])
    const when = new Date(0)
    const page = new URL('https://example.com/a')
    const buffer = Buffer.from([1, 2])
    const stored = stripRenderedContent([
      { renderedContent: '<i>x</i>', keep: 1 },
      bytes,
      when,
      page,
      buffer,
    ])
    expect(stored[0]).toEqual({ keep: 1 })
    expect(stored[1]).toBe(bytes)
    expect(stored[2]).toBe(when)
    expect(stored[3]).toBe(page)
    expect(stored[4]).toBe(buffer)
  })

  test('permissions are not an argument of the merge', async () => {
    const merged = await mergeProviderWebSearch(cfg({ webSearch: true }), { openai: async () => ({ web_search: { description: 'search' } }) }, {})
    expect(merged.web_search).toBeDefined()
  })
})
