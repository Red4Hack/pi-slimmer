# pi-slimmer

Keeps only core tools declared to the model. Extension tools stay active, so codemode scripts can always call them (`await tools.<name>(args)`), but requests leave their declarations out; a compact catalog in the system prompt lists them. Nothing is loaded or unloaded during a session, so there is no "tool not found" and no cache miss per load. Without pi's `codemode` tool, one declared tool, `call_tool(name, args)`, runs them instead (without `args` it returns the tool's schema).

## Config
Optional config at the `config` row of the db (all keys optional). Keys: `always`, `pinned`, `pinnedSources`, `autoPinThreshold`, `autoPinMinSessions`, `catalogDescChars`, `catalogMaxNamesPerGroup`, `catalogMaxSignatures`.
Pinned tools are declared normally (the model can call them directly). `catalogDescChars` (default `50`; `0` = names only, cheaper but the model misses tools with unclear names) sets how many characters of each tool's first sentence appear in the catalog. Groups larger than `catalogMaxNamesPerGroup` collapse to a count.
Usage stats go to the `usage` row (telemetry in table `tel`) of `~/.pi/agent/cache/pi-slimmer.db`; tools used in >= `autoPinThreshold` of sessions (after `autoPinMinSessions`) are listed in the catalog with their signature (`name(params)`; a project with none uses the ranking of all projects), at most `catalogMaxSignatures` (default `8`); they stay hidden.

## Commands
`/slimmer` (no args) opens a TUI of extension tools grouped by source (up/down move, left/right fold, space toggle off/on, p pin tool or group, / search, esc close). `●` declared, `◐` hidden, `○` off. `/slimmer [list|stats|on <x>|off <x>|pin <x>|unpin <x>|reload]` — `x` is a tool name or `@group` (e.g. `@npm:some-ext`). `off` makes a tool unreachable; it is saved per session and survives reload, resume and a crash.

## Prompt cache note
The declared tool set and the catalog change only on pin/unpin/on/off or when another extension registers tools. Each such change rebuilds the cached prompt once.

Tool classes: **core** (`always`), **pinned** (names, sources), **lazy** (every other extension tool: hidden).

## MCP
MCP tools (`mcp__<server>__<tool>`) are ignored by pi-slimmer. Use pi's native `exposure` / `toolExposure` in `mcp.json` (see pi docs, mcp.md) to defer them.

## Measuring
`MODEL=provider/id bun run bench [runs]` runs the same prompts live with the extension on, on without codemode, and off (`PI_SLIMMER_OFF=1`) and prints median requests, tokens, cost, tool errors and passed answers; raw data in `tests/.out/bench/`. Each run uses a copy of the db, so the bench does not count as usage. With billion-context on an openai-completions provider, add `ACP_PASSTHROUGH=1` (its proxy zeroes the token usage). Results, a diagram of both modes and what is left to cut: `docs/SAVINGS.md`.

## Layout
`src/pi/` (pi adapter: `index.ts` entry and state, `command.ts` and `tui.ts` for `/slimmer`, `deps.ts`), `src/core/` (pure logic: `tools.ts` helpers, `catalog.ts`), `src/store/` (SQLite: `db.ts`, `config.ts` kv and usage, `telemetry.ts`).
