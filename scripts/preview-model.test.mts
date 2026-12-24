import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildOrder,
  cleanEnv,
  groupByRepository,
  isRepositoryField,
  mergeNeeds,
  needsBuild,
  parseDependencyNames,
  parseModuleList,
  parseRefs,
  parseTable,
  parseRepository,
  pnpmSpawn,
  publishScript,
  selectRuntimePackages,
  summaryLine,
  toSortedJson,
  type RuntimePackage,
} from "./preview-model.mts";

const URL_FORMS = [
  "git+https://github.com/AntelopeJS/dms.git",
  "https://github.com/AntelopeJS/dms",
  "https://github.com/AntelopeJS/dms.git",
  "git://github.com/AntelopeJS/dms.git",
  "ssh://git@github.com/AntelopeJS/dms.git",
  "git@github.com:AntelopeJS/dms.git",
  "github:AntelopeJS/dms",
  "AntelopeJS/dms",
  "git+https://github.com/AntelopeJS/dms.git#main",
];

void test("every URL form of a GitHub repository gives owner/repo, so a form the parser drops fails the whole run", () => {
  for (const url of URL_FORMS)
    assert.deepEqual(
      parseRepository(url),
      { slug: "AntelopeJS/dms", directory: "." },
      url,
    );
});

void test("a repository outside github.com is refused, so a package never builds from an unrelated host's clone", () => {
  for (const url of [
    "git+https://gitlab.com/AntelopeJS/dms.git",
    "gitlab:AntelopeJS/dms",
    "bitbucket:AntelopeJS/dms",
    "git@gitlab.com:AntelopeJS/dms.git",
    "https://example.com/github.com/AntelopeJS/dms",
    "dms",
  ])
    assert.equal(parseRepository(url), undefined, url);
});

void test("the directory of the object form is the package folder, normalized, and a string form has none", () => {
  assert.deepEqual(
    parseRepository({
      url: "git+https://github.com/AntelopeJS/dms.git",
      directory: "./packages/interface-dms/",
    }),
    { slug: "AntelopeJS/dms", directory: "packages/interface-dms" },
  );
  assert.equal(
    parseRepository({ url: "AntelopeJS/dms", directory: "" })?.directory,
    ".",
  );
});

void test("a repository field that is neither a string nor an object with a string url fails the guard, so a malformed manifest never reaches the parser", () => {
  assert.equal(isRepositoryField("AntelopeJS/dms"), true);
  assert.equal(isRepositoryField({ url: "AntelopeJS/dms" }), true);
  assert.equal(isRepositoryField({ url: 3 }), false);
  assert.equal(isRepositoryField({ url: "a/b", directory: 3 }), false);
  assert.equal(isRepositoryField(undefined), false);
  assert.equal(isRepositoryField(null), false);
});

void test("the module listing keeps only the npm modules and refuses anything that is not a module list", () => {
  const listed = JSON.stringify([
    { name: "template-dms-demo", source: { type: "local", path: "." } },
    { name: "dms", source: { type: "package", package: "@antelopejs/dms" } },
    { name: "remote", source: { type: "git", remote: "x" } },
  ]);
  assert.deepEqual(parseModuleList(listed), [
    { name: "dms", package: "@antelopejs/dms" },
  ]);
  assert.throws(() => parseModuleList('{"name":"x"}'));
  assert.throws(() => parseModuleList("[1]"));
});

void test("the dependency names come from both tables, and a table whose ranges are not strings is refused", () => {
  assert.deepEqual(
    parseDependencyNames(
      '{"dependencies":{"a":"1"},"devDependencies":{"b":"2"},"peerDependencies":{"c":"3"},"scripts":{}}',
      ["dependencies", "devDependencies"],
    ),
    ["a", "b"],
  );
  assert.deepEqual(parseDependencyNames("{}", ["dependencies"]), []);
  assert.throws(() =>
    parseDependencyNames('{"dependencies":{"a":1}}', ["dependencies"]),
  );
});

void test("the dev tooling stays installed, so `@antelopejs/tooling-configs` is never linked to a clone", () => {
  const selected = selectRuntimePackages(
    [
      "@antelopejs/tooling-configs",
      "@antelopejs/agent-skills",
      "@antelopejs/dms-eslint-plugin",
      "@antelopejs/interface-core",
      "typescript",
    ],
    [],
  );
  assert.deepEqual(
    selected.map((entry) => entry.name),
    ["@antelopejs/interface-core"],
  );
});

void test("a package that is a dependency and a module is one entry with both, so it neither builds twice nor loses its module name", () => {
  const selected = selectRuntimePackages(
    ["@antelopejs/dms"],
    [
      { name: "dms", package: "@antelopejs/dms" },
      { name: "postgres", package: "@antelopejs/postgres" },
    ],
  );
  assert.deepEqual(selected, [
    { name: "@antelopejs/dms", npm: true, module: "dms" },
    { name: "@antelopejs/postgres", npm: false, module: "postgres" },
  ]);
});

void test("repositories group by slug in order, with every package a repository holds", () => {
  const at = (name: string, slug: string): RuntimePackage => ({
    name,
    slug,
    directory: ".",
    npm: true,
  });
  const groups = groupByRepository([
    at("@antelopejs/interface-dms", "AntelopeJS/dms"),
    at("@antelopejs/core", "AntelopeJS/antelopejs"),
    at("@antelopejs/dms", "AntelopeJS/dms"),
  ]);
  assert.deepEqual(
    [...groups].map(([slug, held]) => [slug, held.map((entry) => entry.name)]),
    [
      ["AntelopeJS/antelopejs", ["@antelopejs/core"]],
      ["AntelopeJS/dms", ["@antelopejs/interface-dms", "@antelopejs/dms"]],
    ],
  );
});

void test("a repository whose root package.json has a prepack builds with it, so a part it publishes outside build, as dms-assistant's sidecar, is never left unbuilt", () => {
  assert.equal(
    publishScript(
      JSON.stringify({
        scripts: {
          build: "rimraf dist && tsc",
          prepack: "pnpm run build && pnpm run build:sidecar",
        },
      }),
    ),
    "prepack",
  );
  assert.equal(
    publishScript(
      JSON.stringify({
        scripts: { build: "pnpm --filter @antelopejs/dms build" },
      }),
    ),
    "build",
  );
  assert.equal(publishScript(JSON.stringify({ name: "x" })), "build");
});

void test("the environment of another repository's commands loses the outer pnpm's variables and the preview flag, in any case", () => {
  assert.deepEqual(
    cleanEnv({
      PATH: "/bin",
      npm_config_user_agent: "pnpm",
      NPM_CONFIG_REGISTRY: "x",
      pnpm_config_dir: "y",
      ANTELOPE_PREVIEW: "1",
      ANTELOPE_PREVIEW_CACHE: "/c",
    }),
    { PATH: "/bin", ANTELOPE_PREVIEW_CACHE: "/c" },
  );
});

void test("on Windows pnpm starts through a shell with each argument quoted whole, so a spawn without a shell (ENOENT on the .cmd shim) or a path with a space split in two fails", () => {
  assert.deepEqual(
    pnpmSpawn(
      ["install", "--pnpmfile", "C:\\My Cache\\p.cjs", "--x=1"],
      "win32",
    ),
    {
      command: 'pnpm install --pnpmfile "C:\\My Cache\\p.cjs" --x=1',
      args: [],
      shell: true,
    },
  );
});

void test("elsewhere pnpm starts without a shell and gets its arguments as they are, so a shell that would reparse a path fails", () => {
  assert.deepEqual(pnpmSpawn(["run", "a b"], "linux"), {
    command: "pnpm",
    args: ["run", "a b"],
    shell: false,
  });
});

void test("a summary line names the repository, the short commit, its state and its packages", () => {
  const line = (built: boolean) =>
    summaryLine({
      slug: "AntelopeJS/dms",
      commit: "0123456789abcdef",
      built,
      packages: [
        {
          name: "@antelopejs/dms",
          slug: "AntelopeJS/dms",
          directory: "packages/dms",
          npm: true,
        },
        {
          name: "@antelopejs/interface-dms",
          slug: "AntelopeJS/dms",
          directory: "packages/interface-dms",
          npm: true,
        },
      ],
    });
  assert.equal(
    line(true),
    "AntelopeJS/dms 0123456 built @antelopejs/dms, @antelopejs/interface-dms",
  );
  assert.match(line(false), / unchanged /);
});

void test("a table round-trips in name order, and text that is not an object of strings is refused, so a corrupt build record never reads as a commit", () => {
  const text = toSortedJson([
    ["b/b", "2"],
    ["a/a", "1"],
  ]);
  assert.ok(text.indexOf("a/a") < text.indexOf("b/b"));
  assert.deepEqual(
    [...parseTable(text)],
    [
      ["a/a", "1"],
      ["b/b", "2"],
    ],
  );
  assert.throws(() => parseTable('{"a/a":1}'));
  assert.throws(() => parseTable("[]"));
});

void test("builds go dependencies first, so a repository never builds against a dependency that is still stale", () => {
  const needs = new Map([
    ["a/dms", new Set(["a/interface", "a/core"])],
    ["a/interface", new Set(["a/core"])],
    ["a/core", new Set<string>()],
    ["a/other", new Set<string>()],
    ["a/api", new Set(["a/unchanged"])],
  ]);
  assert.deepEqual(buildOrder(needs), [
    ["a/api", "a/core", "a/other"],
    ["a/interface"],
    ["a/dms"],
  ]);
});

void test("a dependency cycle still builds, all in the last level, so two repositories that need each other never hang the run", () => {
  const needs = new Map([
    ["a/x", new Set(["a/y"])],
    ["a/y", new Set(["a/x"])],
    ["a/z", new Set<string>()],
  ]);
  assert.deepEqual(buildOrder(needs), [["a/z"], ["a/x", "a/y"]]);
});

void test("a repository needs a build when nothing is recorded for it or the record names another commit", () => {
  const recorded = new Map([["a/b", "c1"]]);
  assert.equal(needsBuild(recorded, "a/b", "c1"), false);
  assert.equal(needsBuild(recorded, "a/b", "c2"), true);
  assert.equal(needsBuild(recorded, "a/c", "c1"), true);
});

void test("a dev dependency orders the build only where it closes no cycle, so a package's tooling never turns the whole build into one cycle", () => {
  const required = new Map([
    ["a/app", new Set(["a/lib"])],
    ["a/lib", new Set<string>()],
    ["a/core", new Set(["a/types"])],
    ["a/types", new Set<string>()],
  ]);
  const optional = new Map([
    ["a/lib", new Set(["a/app", "a/core"])],
    ["a/types", new Set(["a/core"])],
  ]);
  const merged = mergeNeeds(required, optional);
  assert.deepEqual([...(merged.get("a/lib") ?? [])], ["a/core"]);
  assert.deepEqual([...(merged.get("a/types") ?? [])], []);
  assert.deepEqual(buildOrder(merged), [
    ["a/types"],
    ["a/core"],
    ["a/lib"],
    ["a/app"],
  ]);
});

void test("a ref keeps its slashes and entries split on commas or spaces, so a pull request's ref is not cut", () => {
  assert.deepEqual(
    [...parseRefs("AntelopeJS/dms=pull/12/head, AntelopeJS/api=feat/a.b-c")],
    [
      ["AntelopeJS/dms", "pull/12/head"],
      ["AntelopeJS/api", "feat/a.b-c"],
    ],
  );
  assert.equal(parseRefs("").size, 0);
});

void test("an entry with no ref, no owner or a ref git would read as an option is refused, so it never falls back to main in silence", () => {
  for (const entry of [
    "AntelopeJS/dms",
    "AntelopeJS/dms=",
    "dms=main",
    "AntelopeJS/dms=--upload-pack=x",
  ])
    assert.throws(() => parseRefs(entry), /ANTELOPE_PREVIEW_REFS/, entry);
});
