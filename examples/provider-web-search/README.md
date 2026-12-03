# provider web search

One agent, `scout`, with `model.webSearch: true`. That flag is the egress grant.
`permissions` does not see the vendor tool. This example does not use `@breadai/web`.

`BREAD_PROVIDER` defaults to `anthropic`. `openai` and `google` are the other built-in
web-search hosts. Importing `@breadai/provider-llm` does not enable the tool by itself.
`providerWebSearch` has to be passed as `providerTools`.

```bash
bun install && bread dev
curl -N -X POST localhost:3000/agents/scout/run -d '{"input":"What changed in the bread project this week?"}'
```
