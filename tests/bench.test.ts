import { test, expect } from "bun:test";
import { summarize, median } from "./bench.ts";

test("summarize: sums usage per request, counts tool errors, checks the last answer of each prompt", () => {
  const a = (text: string, usage: any) => ({ message: { role: "assistant", usage, content: [{ type: "text", text }] } });
  const s = summarize([
    { type: "session" },
    { message: { role: "user" } },
    a("", { input: 100, cacheWrite: 40, output: 10 }),
    { message: { role: "toolResult", isError: true } },
    a("name is pi-slimmer", { input: 10, cacheRead: 140, output: 2 }),
    { message: { role: "user" } },
    { message: { role: "assistant", content: [{ type: "toolCall", name: "codemode", arguments: { code: "await tools.mindex({})" } }] } },
    a("nope", { input: 5, cacheRead: 150, output: 1 }),
  ], [/pi-slimmer/, /catalog/], [undefined, "mindex"]);
  expect(s).toEqual({ first: 140, peak: 155, avg: 111, requests: 4, prompt: 445, input: 115, cacheRead: 290, cacheWrite: 40, output: 13, cost: 259, toolErrors: 1, passed: 1, found: 1 });
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1])).toBe(2.5);
});
