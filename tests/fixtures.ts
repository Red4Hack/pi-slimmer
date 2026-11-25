import type { Tool } from "./host.ts";

// Synthetic, generic inventory built in code.
const grp = (src: string, prefix: string, n: number, tokens: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix}_${i + 1}`, source: src, tokens }));
const SYNTH = {
  tools: [
    ...["read", "bash", "edit", "write", "grep", "find", "ls"].map((name) => ({ name, source: "builtin", tokens: 150 })),
    { name: "codemode", source: "builtin", tokens: 400 },
    ...["a", "b", "c"].map((x) => ({ name: `mcp__github__${x}`, source: "builtin", tokens: 120 })),
    ...grp("npm:alpha", "alpha", 10, 600),
    ...grp("npm:beta", "beta", 7, 200),
    ...grp("npm:gamma", "gamma", 3, 150),
  ],
};
function mk(name: string, source: string, tok: number): Tool {
  const parameters = { type: "object", properties: { input: { type: "string" } } };
  const base = JSON.stringify({ d: "", p: parameters }).length;
  const lead = `Tool ${name}. `;
  const body = Math.max(lead.length, Math.floor(tok * 3.5) - base);
  const description = (lead + "Detailed usage notes follow here. ".repeat(400)).slice(0, body);
  return { name, description, parameters, sourceInfo: { source, path: source } };
}
export const TOOLS: Tool[] = SYNTH.tools.map((t: any) => mk(t.name, t.source, t.tokens));
export const isExt = (t: Tool) => !/^mcp__.+?__/.test(t.name) && t.sourceInfo.source !== "builtin";
