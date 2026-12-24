import { defineLocaleChecks } from "@antelopejs/tooling-configs/locales";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const BACKEND_KEY = /\$((?:demo|helio)(?:\.[\w-]+)+)/g;
const DOTTED_JSON_KEY = /"([^"\\\n]*\.[^"\\\n]*)"\s*:/g;

/** The first group of every match of `pattern` in the files of `glob`. */
const matches = (glob: string, pattern: RegExp) =>
  globSync(glob, { cwd: import.meta.dirname }).flatMap((file) =>
    [
      ...readFileSync(join(import.meta.dirname, file), "utf8").matchAll(
        pattern,
      ),
    ].map(([, key = ""]) => ({ file, key })),
  );

/**
 * A catalog writes its keys nested, because vue-i18n never finds one that holds
 * a dot. Every key the backend writes, tests included, is whole and has a
 * message of its own.
 */
export default defineLocaleChecks({
  *check(catalogs) {
    for (const { file, key } of matches(
      "frontend-vue/i18n/locales/*.json",
      DOTTED_JSON_KEY,
    ))
      yield `${file}: "${key}" holds a dot`;
    for (const { file, key } of matches("src/**/*.ts", BACKEND_KEY))
      for (const [locale, messages] of catalogs)
        if (!messages.has(key))
          yield `${locale}: ${file} names "${key}", which has no message`;
  },
});
