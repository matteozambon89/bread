# researcher-writer

An LLM supervisor: the `editor` agent delegates via the `core_delegate` tool —
researcher + fact-checker in one parallel turn (`max: 2` caps concurrency), then the
writer composes an article from the verified facts, and the editor returns the final
piece as its own answer.

Watch the crumbs: raw researcher/writer streams (`passthrough` visibility),
`subagent:run:start` / `subagent:run:end` framing for the fact-checker (`mediate`),
and one `tool:call`/`tool:result` pair per delegation.

The researcher opts into web search and fetch. `BREAD_SEARCH_PROVIDER` defaults to `brave`
and `BREAD_SEARCH_MODEL` defaults to `web`. The exact `permissions.allow` entries are the
egress grant. The editor, fact-checker, and writer do not get those tools.

```bash
curl -N -X POST localhost:3000/agents/editor/run -d '{"input":"sourdough"}'
```
