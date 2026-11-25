import type { Config } from "../store/config.ts";
import { CARRIER, groupOf, firstSentence, paramHint, noParams } from "./tools.ts";

// Tools are active but undeclared in both modes. hidden: reached from codemode scripts. proxy (no codemode): reached through CARRIER.
const TEXT = {
  hidden: {
    intro: "Deferred tools are not in your tool list but exist. Call one only from a codemode script: `await tools.<name>(args)`. Do not ask for the schema in a separate script: call with your best-guess arguments and catch a failure in the same script, e.g. `try { return await tools.x(args) } catch (e) { return [String(e), await describeTool(\"x\")] }`. One script can call several tools. A tool listed as `name()` takes no arguments; `name(...)` shows its parameters (`?` = optional). A direct call fails. Never conclude one is missing. ",
    more: "searchTools finds the rest",
  },
  proxy: {
    intro: `Deferred tools are not in your tool list but exist. Call one only through \`${CARRIER}\` with \`name\` and \`args\`. Do not ask for the schema first: call with your best-guess \`args\`; a failed call returns the parameters (without \`args\` it returns the full schema). A tool listed as \`name()\` takes no arguments; \`name(...)\` shows its parameters (\`?\` = optional). If no name fits, \`${CARRIER}\` with name \"?\" lists them all with a description. A direct call fails. Never conclude one is missing. `,
    more: `${CARRIER} with an unknown name lists them all`,
  },
};
export type Mode = keyof typeof TEXT;

// Static per-session catalog of deferred tools; rebuilt only when the mode, the name set or the signature set changes.
// Tools in getSigs() are listed as `name(params)` so the model can call them without asking for the schema first.
export function makeCatalog(getTools: () => any[], getCfg: () => Config, getMode: () => Mode, getSigs: () => Set<string> = () => new Set()) {
  let cache: string | null = null;
  let key = "";
  return {
    reset() { cache = null; },
    text(): string {
      const mode = getMode(), sigs = getSigs();
      // stable order: the catalog is part of the cached prefix. Signature tools first, so a collapsed group still shows them.
      const tools = getTools().sort((a, b) => Number(sigs.has(b.name)) - Number(sigs.has(a.name)) || (a.name < b.name ? -1 : 1));
      const k = mode + "\n" + tools.map((t) => (sigs.has(t.name) ? "+" : "") + t.name).join("\n");
      if (cache !== null && k === key) return cache;
      key = k;
      const cfg = getCfg();
      const groups = new Map<string, any[]>();
      for (const t of tools) {
        const g = groupOf(t);
        groups.set(g, [...(groups.get(g) ?? []), t]);
      }
      const fmt = (t: any) =>
        noParams(t) ? `${t.name}()` // nothing to look up: saves the schema request
          : sigs.has(t.name) ? `${t.name}(${paramHint(t)})`
          : cfg.catalogDescChars ? `${t.name} (${firstSentence(t.description, cfg.catalogDescChars)})` : t.name;
      const lines = [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([g, ts]) =>
        ts.length > cfg.catalogMaxNamesPerGroup
          ? `- ${g}: ${ts.length} tools (${ts.slice(0, 5).map(fmt).join(", ")}, ...) -> ${TEXT[mode].more}`
          : `- ${g}: ${ts.map(fmt).join(", ")}`);
      cache = groups.size ? "\n\n" + TEXT[mode].intro + "Groups larger than the limit collapse to a count.\n" + lines.join("\n") : "";
      return cache;
    },
  };
}
