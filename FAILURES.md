# Known failures / risks

Scope: pi-slimmer manages extension tools only; MCP and builtin tools are ignored (for MCP use `exposure` in `mcp.json`).

Design: extension tools stay active but hidden (`prepareLoadout` -> `hiddenDeclarations`) in both modes. With codemode the model reaches them from scripts. Without it, the carrier tool `call_tool(name, args)` is declared and runs them through `ctx.executeTool`. Lazy mode (load on demand, retry hint, unload on compact) is gone. Tests: `tests/scenarios.test.ts`, `tests/proxy.test.ts`, `tests/real-session.test.ts`, `tests/tui-real.test.ts`. Numbers: `docs/SAVINGS.md`.

## Open
1. **No schema up front.** The model sees the name and 50 characters of description, so it may guess the arguments wrong and need one retry. A failed call to a hidden tool gets its top-level parameter names and types appended to the error (seen live: nemotron sent `web_search({query})`, webfox wants `queries`, and it gave up); `describeTool`/`searchTools` called as tools get "call it inside a codemode script". Tools used often get a signature in the catalog; tools without parameters are listed as `name()` and `call_tool(name)` runs them. Pin a tool to declare it in full.
2. **Discovery is tested by two prompts only** (`mindex`, `msg`); both pass in every run with `catalogDescChars: 50` (the default). Other unclear names are not tested. Names only (`0`) saves about 380 tokens but the model picked `acp_delegate` instead of `msg` in 5 of 6 runs.
3. **Signatures do not carry rules that live only in the description.** Such a tool fails once and is retried (`TaskCreate` was fixed in pi-tasks). The fallback for a new project (fewer than `autoPinMinSessions` sessions: rank by the usage of all projects) has a unit test only, it was not benched.
4. **More output, smaller requests.** Haiku, 7 prompts: 14 requests in all three modes; output +35% in both, noisy between runs; context per request -54% and -56%. The catalog tells the model to call with best-guess arguments instead of asking for the schema first. A tool that rejects a reasonable guess costs one retry (fixed at the source for `TaskCreate` in pi-tasks, `msg` actions in pi-msg and the project root as `path` in pi-mindex), and with a tool that has side effects a wrong guess runs before the model has read the schema. A `searchTools` hint in the catalog was tried and removed: it added a request and its results carry whole descriptions (up to 20k characters).
5. **Proxy mode: one tool per call.** No batching without codemode. The result of the nested tool is returned unchanged, but custom rendering of that tool in the TUI is not used (the call is shown as `call_tool`).
6. **Direct call to a hidden tool.** The catalog forbids it. pi would execute it (the tool is active), but pi-claude-code-provider aborts the request ("Claude proposed an unknown tool"). Not seen in the live runs.
7. **Pin/unpin/on/off rebuild the cached prompt once** (the declared set or the catalog changes). So does a change of the signature set between sessions.
8. **Old sessions.** Transcripts recorded by older designs removed lazy tools; on resume they are re-added (one system delta, hidden from requests). Compaction's token estimate still counts hidden declarations in the transcript, so auto-compact can fire somewhat early.
9. **Usage history from before 2026-12-22 is skewed.** Bench runs and sessions without a prompt were counted, so shares are too low and pi-slimmer's own tools weigh too much in the global ranking. New counts are clean; the old ones were kept.
10. **Pi footer estimate.** The context shown before the first reply counts hidden declarations from the transcript; the real first request is ~9-10k. After the first reply the footer uses real usage.
11. **Weak models: discovery not confirmed.** One partial run on `our-free-model/openrouter/free` (gateway quota ended it): context -64%, but with the extension on the model took `TaskExecute` instead of `msg` in both modes (off: called `msg` directly). The catalog shows only the first sentence of a description, so pi-msg's now reads "Multi-agent: run workers, list models, messaging."; not re-run on a weak model. A tool whose first sentence does not say what it does will be missed the same way.
12. **Bench and billion-context.** Its proxy replaces the provider's `usage` chunk with zeros on openai-completions providers; run the rig with `ACP_PASSTHROUGH=1` there.

## Fixed / not a failure
- "Tool not found" for deferred tools: impossible, hidden tools are always in pi's tool snapshot.
- Cache miss per load: there are no loads, in either mode.
- Lazy mode on pi-claude-code-provider (direct call to an undeclared tool aborted the request): gone with lazy mode; `call_tool` is declared.
- `/reload` activating every extension tool: wanted; only the `off` set is restored (kv `off:<session file or id>`, written on each change, so a crash or a reopen as `startup` keeps it).
- Tools registered late by another extension: pi activates them and the hook hides them; they join the catalog at the next prompt.
- Catalog groups and names are sorted, so the cached prefix does not depend on pi's tool order.
- Token rig: `bun run bench [runs]` (`tests/bench.ts`, haiku by default) runs the same 7 prompts with the extension on, on without codemode, and off (`PI_SLIMMER_OFF=1`, same agent dir) and prints medians. Replaces `live.sh`/`parse-live.mjs` and the drifting `~/.pi/agent-noslim` copy.
- `est()` undercounted by about a quarter: now 2.6 characters per token (was 3.5), calibrated on the bench with the Claude tokenizer. It only feeds the token numbers in `/slimmer` and telemetry.
- Telemetry (table `tel`, `/slimmer stats`): `start` (declared vs full tokens), `hit` (first call per session of a hidden tool). Old `load`/`miss`/`unused` rows are ignored.
- Extra requests (14/15 against 12, then 15 against 14): now 14 in all three modes. The model asked for the schema before calling; fixed by signatures, `name()` for tools without parameters, the "do not ask for the schema first" rule in the catalog, and three fixes at the source (pi-tasks `TaskCreate`, pi-msg action names, pi-mindex project root as `path`).
- Names-only catalog missing `msg`: short descriptions are the default again.
- New project without signatures, or one with no hidden tool above the threshold: ranks by the usage of all projects.
- `/slimmer pin @` / `off @` matched every tool: an empty group matches none, and unknown names are reported.
- Concurrent sessions lost usage counts: each count is added in a write transaction.
- The bench wrote to the real usage history: each run uses a copy of the db (`PI_SLIMMER_DIR`).
