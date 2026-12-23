# pi-slimmer

Pi extension (TS, bun). Two modes, picked by whether `codemode` is active:
- **hidden** (codemode on): extension tools stay active (callable from codemode scripts) but their declarations are left out of requests; a compact catalog lists them. No "tool not found", no load.
- **proxy** (no codemode): same hiding; one declared tool, `call_tool(name, args)`, runs a hidden tool through `ctx.executeTool`. No load either.
Goal: fewer tokens/context, without breaking the prompt cache.

## Layout
- `src/pi/` pi adapter: `index.ts` events, carrier tool (`prepareLoadout`), apply/off logic; `command.ts`/`tui.ts` = `/slimmer`; `deps.ts` shared handles
- `src/core/` pure logic, no pi or SQLite: `tools.ts` (`CARRIER`, `resolveSpec`, `paramHint`, `est`, `firstSentence`); `catalog.ts` static catalog (system-prompt section `deferred_tools`)
- `src/store/` SQLite: `db.ts` handle, `config.ts` kv (`~/.pi/agent/cache/pi-slimmer.db`), `telemetry.ts` tel
- `tests/` bun tests, `host.ts` = fake pi host; `FAILURES.md` = known risks

## Design rules (do not break)
- Hide, never unload: lazy tools are active and hidden through the carrier tool's `prepareLoadout` -> `hiddenDeclarations`. The active set does not change during a session, so nothing is ever "not found" and no load busts the cache.
- Never unhide a tool automatically (prompt mention, rules, model reply): pi filters the whole transcript, so unhiding rewrites the head system message and misses the whole cache. Only the user does it (`pin`, `on`/`off`).
- Hide in both modes. Without `codemode` the carrier (`call_tool`) is declared and is the only way to hidden tools; with it the carrier hides itself.
- Tools used often get a signature in the catalog (`catalogMaxSignatures`), never a full declaration. The set is fixed at `session_start`.
- `call_tool` returns the nested tool's result unchanged: a tool must work as if the extension were not there.
- Catalog is rebuilt only when the hidden name set changes. Keep it deterministic (stable order, no timestamps/counters).
- Inject it by mutating `systemPromptOptions.sections`, never by returning `systemPrompt`.
- `setActiveTools` only at `session_start`, on `/slimmer` commands, and at `before_agent_start` when a tool is missing. Never mid-turn.
- Do not add per-turn dynamic text to the prompt or tool results. One exception: a failed call to a hidden tool gets its parameter names appended (errors only, deterministic).
- No tool that loads tools (a load changes the declared set and misses the cache); `call_tool` runs a hidden tool without declaring it. No direct-call path: some providers (pi-claude-code-provider) abort the request when the model calls an undeclared tool.
- Session start restores the `off` set saved per session file (or session id) whenever it changes; no row when nothing is off. Pi's active set is not trusted.
- Keep catalog text short (`catalogDescChars`, `catalogMaxNamesPerGroup`).

## Workflow
- `bun test tests` and `bun run typecheck` must pass.
- Update `FAILURES.md` when behavior changes.
- Keep the code minimal; add `shortcut:` comments for known limits.
- Find code with `mindex search` or `mindex grep` first; fall back to grep/find only if it finds nothing.
- Run `mindex deps` on a file before editing, moving or renaming it.
- Save decisions and past fixes with `mindex remember`.
- Batch independent tool calls with `codemode` (`Promise.allSettled`) instead of one call at a time.
