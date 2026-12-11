import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AntelopeModuleConfig } from "@antelopejs/interface-core/config";
import { parseTable } from "./preview-model.mts";

const MODULES_FILE = join(
  __dirname,
  "..",
  ".antelope",
  "preview",
  "modules.json",
);

function moduleFolders(): Map<string, string> {
  if (!existsSync(MODULES_FILE))
    throw new Error(
      "ANTELOPE_PREVIEW is set but nothing is prepared: run `pnpm start:preview`, `pnpm dev:preview` or `node scripts/preview.mts`.",
    );
  return parseTable(readFileSync(MODULES_FILE, "utf8"));
}

/**
 * The modules of `antelope.config.ts`, with every npm module loaded from the clone `scripts/preview.mts` built, when `ANTELOPE_PREVIEW` is set.
 * The project's own module then builds without installing, so a start never puts the locked versions back.
 */
export function previewModules(
  modules: Record<string, AntelopeModuleConfig>,
): Record<string, AntelopeModuleConfig> {
  if (process.env.ANTELOPE_PREVIEW !== "1") return modules;
  const folders = moduleFolders();
  return Object.fromEntries(
    Object.entries(modules).map(([name, module]) => {
      const source = module.source;
      if (source?.type === "local")
        return [
          name,
          {
            ...module,
            source: { ...source, installCommand: ["pnpm run build"] },
          },
        ];
      if (source?.type !== "package") return [name, module];
      const path = folders.get(name);
      if (path === undefined)
        throw new Error(`Preview mode has no clone for the module ${name}.`);
      return [name, { ...module, source: { type: "local", path } }];
    }),
  );
}
