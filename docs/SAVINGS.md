# Where pi-slimmer saves tokens

Measured with `bun run bench 3` (`tests/bench.ts`): haiku, 3 runs, 7 prompts in one session, same agent dir. Medians. Three modes:

- **on**: extension on, codemode active (hidden mode).
- **proxy**: extension on, codemode excluded (`-xt codemode`); hidden tools are reached through `call_tool`.
- **off**: extension off (`PI_SLIMMER_OFF=1`).

All three answered 7/7 prompts correctly with 0 tool errors. Two prompts do not name their tool ("the project index tool" -> `mindex`, "the multi-agent tool" -> `msg`); the `found` row of the rig counts the runs that called the right one: 2/2 in every mode. With a names-only catalog `msg` was missed in 5 of 6 runs (the model took `acp_delegate`), which is why the catalog has short descriptions again.

| Metric | on | proxy | off | on vs off | proxy vs off |
|---|---|---|---|---|---|
| Context of the first request | 10,719 | 10,034 | 29,311 | -63.4% | -65.8% |
| Mean context per request | 15,320 | 14,638 | 33,571 | -54.4% | -56.4% |
| Peak context | 27,128 | 26,213 | 44,911 | -39.6% | -41.6% |
| Prompt tokens, whole session | 214,486 | 204,937 | 469,987 | -54.4% | -56.4% |
| Requests | 14 | 14 | 14 | 0% | 0% |
| Output tokens | 2,824 | 2,822 | 2,086 | +35.4% | +35.3% |
| Cost (input-token units: write 1.25, read 0.1, output 5) | 59,334 | 57,915 | 82,957 | -28.5% | -30.2% |

## Where the saving comes from

One place only: **tool declarations**. Every request carries the name, description and JSON schema of every declared tool. With the extension, extension tools are not declared.

- **Fixed saving:** about 18,600 tokens on every request with codemode (29,311 - 10,719), about 19,300 without it.
- **The catalog is the price:** it lists each tool with the first 50 characters of its description (`catalogDescChars: 50`, about 380 tokens more than names only), `name(params)` for the tools used often and `name()` for tools without parameters. Names only (`0`) is cheaper but failed the discovery prompt.
- **Proxy is smaller than hidden mode** at the start because the `codemode` declaration is gone and `call_tool` is a short one.

## Where it costs

- **Same number of requests** (14). The catalog tells the model not to ask for the schema first: call with best-guess arguments, and in codemode catch the failure and return `describeTool` in the same script. Three retries were fixed in the tools themselves: pi-tasks accepts a `TaskCreate` subject without a description, pi-msg maps guessed action names (`list_models` -> `models`), and pi-mindex accepts the project root as `path`. A tool that rejects a reasonable guess still costs one retry.
- **More output.** About +740 tokens per session in both modes (scripts, longer answers); it varied between bench runs (+250 to +1,500).
- **Money falls less than context** (-29% and -30%), because cached reads are cheap and output is expensive. The cost of single runs varied a lot, so treat the cost row as rough. On a self-hosted model with no prompt cache and no per-token price, the context rows are the ones that matter.

## How it works

```mermaid
flowchart TD
  S["session_start"] --> A["every extension tool active, declarations hidden (prepareLoadout)"]
  A --> M{"codemode active?"}

  M -- yes --> H["HIDDEN mode: request = core tools + codemode + catalog"]
  H --> H1["model writes a codemode script: await tools.name(args)"]
  H1 --> R["tool runs through pi (validation, hooks), result returned unchanged"]

  M -- no --> P["PROXY mode: request = core tools + call_tool + catalog"]
  P --> P1["model calls call_tool(name, args)"]
  P1 --> R
  P --> P2["call_tool(name) without args"]
  P2 --> P3["returns the description and JSON schema"]
  P3 --> P1

  R --> E{"call failed?"}
  E -- yes --> E1["error + parameter names appended, model retries"]
  E -- no --> D["done; no tool was loaded, the cached prompt is unchanged"]
```

| | Hidden (codemode) | Proxy (no codemode) |
|---|---|---|
| Declarations sent | core + codemode | core + `call_tool` |
| Reaching a tool | codemode script | `call_tool(name, args)` |
| Getting the schema | `describeTool` in a script | `call_tool(name)` |
| Cache | never rebuilt by tool use | never rebuilt by tool use |
| Several tools in one request | yes, one script | one call each |

Tools used often (in at least `autoPinThreshold` of sessions, counted in this project, or in all projects while it has fewer than `autoPinMinSessions` sessions or no hidden tool above the threshold) are listed in the catalog as `name(params)`, at most `catalogMaxSignatures` of them. They stay hidden; the signature only removes the schema round trip.

## Limits of these numbers

- Seven short prompts, one model, one project. On a weak model (`our-free-model/openrouter/free`, one run per mode, cut short by the gateway quota) context fell the same (-64%), but the model did not reach `msg` with the extension on (it took `TaskExecute`); the first sentence of the `msg` description was rewritten after that and not re-run there. llama on a mini-PC (LFM3 1.7B) took 92 s per prompt on and 328 s off, too slow for the rig.
- **Discovery is tested by two prompts** (`mindex`, `msg`). Other unclear names are not tested.
- **Signatures depend on usage history.** Here `TaskCreate`, `TaskList` and `mindex` pass the 0.05 threshold. The fallback for a new project is not benched.
