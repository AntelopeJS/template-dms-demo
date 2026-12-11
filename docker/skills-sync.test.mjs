import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Reads a file at the project root.
 *
 * @param {string} path The path relative to the project root.
 * @returns {Promise<string>} The file's text.
 */
function readRoot(path) {
  return readFile(
    fileURLToPath(new URL(`../${path}`, import.meta.url)),
    "utf8",
  );
}

await test("pnpm install syncs the package skills, so a project with a dropped postinstall gets none", async () => {
  const pkg = await readRoot("package.json");
  assert.match(pkg, /"postinstall":\s*"agent-skills sync"/);
  assert.match(pkg, /"@antelopejs\/agent-skills":\s*"/);
  assert.match(pkg, /"@antelopejs\/dms":\s*"/);
});

await test("pnpm dev syncs after the modules install, so the cached modules' skills stay unlinked without it", async () => {
  const pkg = await readRoot("package.json");
  assert.match(
    pkg,
    /"dev":\s*"ajs project modules install && agent-skills sync \|\| echo skill sync skipped && ajs project run -w"/,
  );
});

await test("Claude Code offers the AntelopeJS marketplace plugin, so a project with its settings dropped loses the plugin skills", async () => {
  const settings = await readRoot(".claude/settings.json");
  assert.match(settings, /"repo":\s*"AntelopeJS\/agent-skills"/);
  assert.match(settings, /"antelopejs@antelopejs":\s*true/);
});
