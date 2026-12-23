export const CARRIER = "call_tool"; // pi-slimmer's own tool: carries the prepareLoadout hook; declared only without codemode, as the proxy to hidden tools
export const groupOf = (t: any) => String(t.sourceInfo?.source ?? "ext");
export const srcKey = (t: any) =>
  `${groupOf(t)} ${t.sourceInfo?.source ?? ""} ${t.sourceInfo?.path ?? ""}`.toLowerCase();
export const isExternal = (t: any) =>
  // MCP tools report source "builtin", so they are ignored too (use exposure/toolExposure in mcp.json)
  t.sourceInfo?.source !== "builtin" && t.sourceInfo?.source !== "sdk";
export const tokens = (s: string) => Math.ceil(s.length / 2.6); // calibrated on the bench: 3.5 undercounted JSON schemas by about a quarter
export const est = (t: any) => tokens(JSON.stringify({ d: t.description, p: t.parameters }));
export const firstSentence = (s: string, n: number) =>
  (s ?? "").replace(/^[\s-]+/, "").replace(/\s+/g, " ").split(/(?<=[.!?])\s/)[0].slice(0, n);
export const noParams = (t: any) => !Object.keys(t.parameters?.properties ?? {}).length;
// top-level parameters, e.g. "queries: string[], maxResults?: number"
export const paramHint = (t: any) => {
  const req = new Set<string>(t.parameters?.required ?? []);
  return Object.entries(t.parameters?.properties ?? {}).map(([k, v]: [string, any]) => `${k}${req.has(k) ? "" : "?"}: ${v?.type === "array" && v.items?.type ? v.items.type + "[]" : v?.type ?? "any"}`).join(", ");
};

// "@group" -> tool names (exact group/source match first, else substring); plain names pass through
export function resolveSpec(spec: string, all: any[]): string[] {
  if (!spec.startsWith("@")) return [spec];
  const s = spec.slice(1).trim().toLowerCase();
  if (!s) return []; // "" is a substring of every source
  const exact = all.filter((t) => groupOf(t).toLowerCase() === s || String(t.sourceInfo?.source ?? "").toLowerCase() === s);
  return (exact.length ? exact : all.filter((t) => srcKey(t).includes(s))).map((t) => t.name);
}
