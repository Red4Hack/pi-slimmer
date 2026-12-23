#!/usr/bin/env bun
// Live A/B token rig: the same prompts in one pi session, with pi-slimmer on, on without codemode (proxy: -xt codemode) and off (PI_SLIMMER_OFF=1).
// Usage: MODEL=provider/id bun tests/bench.ts [runs=3]   -> table + tests/.out/bench/result.json
// Same agent dir for both modes, so nothing else differs. Modes alternate order per run to spread provider noise.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, dirname } from "node:path";

// [prompt, regex the final answer must match]; {id} is unique per run so stale tasks cannot pass the check
// optional third item: the tool the prompt needs without naming it (counted in `found`)
const PROMPTS: [string, RegExp, string?][] = [
  ["Read package.json and tell me only its name field.", /pi-slimmer/],
  ["Grep src for the string hiddenDeclarations and tell me which file it appears in. One line.", /index\.ts/],
  ["Create a task named {id}. One line answer.", /./],
  ["List my tasks. One line answer.", /{id}/],
  // does not name the tool: the model must find `mindex` in the catalog (or fall back to grep; see the session file)
  ["Use the project index tool to find where makeCatalog is defined. Answer with the file path only.", /catalog\.ts/, "mindex"],
  // unclear name: nothing in the prompt says "msg"; action=models only lists, no side effect
  // the answer must hold a model name (provider/id or a known family), so giving up does not pass
  ["Use the multi-agent tool to list the models it can use. One line answer.", /[\w-]+\/[\w.:-]+|claude|haiku|sonnet|opus|gpt|gemini|glm|nemotron/i, "msg"],
  ["Read the first line of FAILURES.md and repeat it.", /Known failures/],
];
const KEYS = ["first", "peak", "avg", "requests", "prompt", "input", "cacheRead", "cacheWrite", "output", "cost", "toolErrors", "passed", "found"] as const;
export type Stat = Record<(typeof KEYS)[number], number>;

/** rows of a pi session JSONL -> totals. first/peak/avg = context tokens of the first, largest and mean request; prompt = all tokens sent; cost in input-token units (write 1.25, read 0.1, output 5). */
export function summarize(rows: any[], checks: RegExp[], tools: (string | undefined)[] = []): Stat {
  const s: Stat = { first: 0, peak: 0, avg: 0, requests: 0, prompt: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, cost: 0, toolErrors: 0, passed: 0, found: 0 };
  const answers: string[] = [];
  const hit = new Set<number>(); // prompts whose expected tool was called: directly, through call_tool or in a codemode script
  for (const { message: m } of rows) {
    if (!m) continue;
    if (m.role === "user") answers.push("");
    if (m.role === "toolResult" && m.isError) s.toolErrors++;
    if (m.role !== "assistant") continue;
    const want = tools[answers.length - 1];
    for (const c of m.content ?? [])
      if (want && c.type === "toolCall" && (c.name === want || c.arguments?.name === want || String(c.arguments?.code ?? "").includes(`tools.${want}(`))) hit.add(answers.length - 1);
    const u = m.usage ?? {};
    const ctx = (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
    if (!s.requests) s.first = ctx; // fixed overhead: system prompt + tool declarations + first user prompt
    s.peak = Math.max(s.peak, ctx);
    s.requests++;
    s.input += u.input ?? 0; s.cacheRead += u.cacheRead ?? 0; s.cacheWrite += u.cacheWrite ?? 0; s.output += u.output ?? 0;
    const text = (m.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    if (text && answers.length) answers[answers.length - 1] = text; // last assistant text of the prompt is its answer
  }
  s.prompt = s.input + s.cacheRead + s.cacheWrite;
  s.avg = Math.round(s.prompt / (s.requests || 1));
  s.cost = Math.round(s.input + s.cacheWrite * 1.25 + s.cacheRead * 0.1 + s.output * 5);
  s.found = hit.size;
  s.passed = checks.filter((re, i) => re.test(answers[i] ?? "")).length;
  return s;
}
export const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

if (import.meta.main) {
  const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
  const OUT = join(ROOT, "tests/.out/bench");
  const MODEL = process.env.MODEL ?? "pi-claude-code-provider/haiku";
  const runs = Number(process.argv[2] ?? 3);
  const MODES = ["on", "proxy", "off"];
  const res: Record<string, Stat[]> = { on: [], proxy: [], off: [] };
  for (let r = 1; r <= runs; r++) {
    for (const mode of MODES.map((_, i) => MODES[(i + r) % MODES.length])) { // rotate the order per run
      const id = `bench-${mode}-${r}-${Date.now()}`, dir = join(OUT, `${mode}-${r}`);
      rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
      // a copy of the db per run: same signatures as real use, and the bench does not count as usage
      const db = join(homedir(), ".pi/agent/cache/pi-slimmer.db");
      mkdirSync(join(dir, "slimmer/cache"), { recursive: true });
      if (existsSync(db)) copyFileSync(db, join(dir, "slimmer/cache/pi-slimmer.db"));
      const env = { ...process.env, PI_SLIMMER_DIR: join(dir, "slimmer"), ...(mode === "off" ? { PI_SLIMMER_OFF: "1" } : {}) };
      for (const [p] of PROMPTS) {
        const x = spawnSync("pi", ["-p", ...(mode === "proxy" ? ["-xt", "codemode"] : []), "--model", MODEL, "--session-dir", dir, "--session-id", id, p.replace("{id}", id)],
          { cwd: ROOT, env, stdio: ["ignore", "ignore", "inherit"], timeout: 300_000 });
        // a failed request has no usage: stop instead of printing a table of zeros
        if (x.status !== 0) { console.error(`[${mode} run ${r}] pi exited ${x.status}: ${p}`); process.exit(1); }
      }
      const rows = readdirSync(dir).filter((f) => f.endsWith(".jsonl"))
        .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
      const s = summarize(rows, PROMPTS.map(([, re]) => new RegExp(re.source.replace("{id}", id))), PROMPTS.map(([, , t]) => t));
      res[mode].push(s);
      console.log(`${mode} run ${r}: ${JSON.stringify(s)}`);
    }
  }
  console.log(`\nmodel ${MODEL}, ${runs} run(s), ${PROMPTS.length} prompts, medians\n` + ["metric", "on", "proxy", "off", "on %", "proxy %"].map((c) => c.padEnd(12)).join(""));
  for (const k of KEYS) {
    const [on, px, off] = MODES.map((m) => median(res[m].map((s) => s[k])));
    const pct = (v: number) => (off ? `${(((v - off) / off) * 100).toFixed(1)}%` : "-");
    console.log([k, on, px, off, pct(on), pct(px)].map((c) => String(c).padEnd(12)).join(""));
  }
  writeFileSync(join(OUT, "result.json"), JSON.stringify({ model: MODEL, runs, ...res }, null, 2) + "\n");
}
