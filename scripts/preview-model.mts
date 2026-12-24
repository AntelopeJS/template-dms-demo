/** Where a package lives on GitHub: the repository and the folder holding the package in it. */
export interface Location {
  /** `owner/repo`. */
  slug: string;
  /** The package's folder in the repository, `.` for a repository that is one package. */
  directory: string;
}

/** A package the demo runs at its GitHub `main`: it is an npm dependency, a module of `antelope.config.ts`, or both. */
export interface RuntimePackage extends Location {
  name: string;
  /** The package.json field it appears in, when it does. */
  npm: boolean;
  /** The module name of `antelope.config.ts` that loads it, when one does. */
  module?: string;
}

/** A package before its GitHub location is known. */
export type Wanted = Pick<RuntimePackage, "name" | "npm" | "module">;

/** A repository checked out at `commit`, with every runtime package it holds. */
export interface Checkout {
  slug: string;
  commit: string;
  /** Whether this run built it, as opposed to finding the commit already built. */
  built: boolean;
  packages: RuntimePackage[];
}

/** The commit each repository was last built at, by `owner/repo`. */
export type BuildRecord = ReadonlyMap<string, string>;

/** The dev tooling: it never runs in the demo, so it stays on the installed version. */
export const TOOLING = [
  "@antelopejs/tooling-configs",
  "@antelopejs/agent-skills",
  "@antelopejs/dms-eslint-plugin",
];

const GITHUB_URL =
  /^(?:git\+)?(?:https?:\/\/|git:\/\/|ssh:\/\/git@|git@)github\.com[/:]/;
const GITHUB_SHORTHAND = /^(?:github:)?(?![\w.+-]+:)/;
const SLUG = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?(?:#.*)?$/;

/** The `repository` field of a package.json: a URL or shorthand, or an object naming the URL and the package's folder. */
export type RepositoryField = string | RepositoryObject;

interface RepositoryObject {
  url: string;
  directory?: string;
}

function isRepositoryObject(field: RepositoryField): field is RepositoryObject {
  return typeof field === "object";
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/** Whether a package.json's `repository` field has one of the two forms, with the members it declares of the right type. */
export function isRepositoryField(value: unknown): value is RepositoryField {
  return (
    isString(value) ||
    (isObject(value) &&
      "url" in value &&
      isString(value.url) &&
      (!("directory" in value) ||
        value.directory === undefined ||
        isString(value.directory)))
  );
}

function directoryOf(field: RepositoryField): string {
  if (!isRepositoryObject(field) || field.directory === undefined) return ".";
  return field.directory.replace(/^\.\//, "").replace(/\/+$/, "") || ".";
}

/**
 * The GitHub location a `repository` field names, or `undefined` when it names anything else.
 * It takes `git+https://`, `https://`, `git://`, `ssh://git@` and `git@github.com:` URLs, `github:owner/repo` and `owner/repo`.
 */
export function parseRepository(field: RepositoryField): Location | undefined {
  const url = isRepositoryObject(field) ? field.url : field;
  const path = GITHUB_URL.test(url)
    ? url.replace(GITHUB_URL, "")
    : GITHUB_SHORTHAND.test(url)
      ? url.replace(GITHUB_SHORTHAND, "")
      : undefined;
  const match = path === undefined ? null : SLUG.exec(path);
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  return { slug: `${match[1]}/${match[2]}`, directory: directoryOf(field) };
}

/** What `ajs project modules list --json` prints for a module that is an npm package. */
export interface PackageModule {
  name: string;
  package: string;
}

function isPackageSource(
  value: unknown,
): value is { type: "package"; package: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "package" &&
    "package" in value &&
    typeof value.package === "string"
  );
}

function isModuleEntry(
  value: unknown,
): value is { name: string; source?: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string"
  );
}

/** The npm modules in the output of `ajs project modules list --json`; a module with any other source is left out. */
export function parseModuleList(output: string): PackageModule[] {
  const listed: unknown = JSON.parse(output);
  if (!Array.isArray(listed) || !listed.every(isModuleEntry))
    throw new Error(
      "`ajs project modules list --json` did not print a list of modules.",
    );
  return listed.flatMap((entry) =>
    isPackageSource(entry.source)
      ? [{ name: entry.name, package: entry.source.package }]
      : [],
  );
}

function isDependencyTable(value: unknown): value is Record<string, string> {
  return (
    isObject(value) &&
    !Array.isArray(value) &&
    Object.values(value).every(isString)
  );
}

/** The package.json fields that name the packages it needs: the ones a build and a run read, and the ones tooling and tests read. */
export type DependencyField =
  | "dependencies"
  | "devDependencies"
  | "peerDependencies"
  | "optionalDependencies";

/** The names package.json text lists under the given fields. */
export function parseDependencyNames(
  manifest: string,
  fields: DependencyField[],
): string[] {
  const parsed: unknown = JSON.parse(manifest);
  if (!isObject(parsed)) throw new Error("package.json is not an object.");
  return fields.flatMap((field) => {
    const table: unknown = Object.entries(parsed).find(
      ([key]) => key === field,
    )?.[1];
    if (table === undefined) return [];
    if (!isDependencyTable(table))
      throw new Error(`package.json ${field} must map names to ranges.`);
    return Object.keys(table);
  });
}

/**
 * Every package the demo runs at `main`: the `@antelopejs/*` dependencies and the npm modules of the config, the dev tooling left out.
 * A package that is both appears once, with its module name.
 */
export function selectRuntimePackages(
  dependencies: string[],
  modules: PackageModule[],
): Wanted[] {
  const wanted = new Map<string, Wanted>();
  for (const name of dependencies)
    if (name.startsWith("@antelopejs/") && !TOOLING.includes(name))
      wanted.set(name, { name, npm: true });
  for (const module of modules)
    if (!TOOLING.includes(module.package))
      wanted.set(module.package, {
        name: module.package,
        npm: wanted.get(module.package)?.npm ?? false,
        module: module.name,
      });
  return [...wanted.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The packages by repository, ordered by slug. */
export function groupByRepository(
  packages: RuntimePackage[],
): Map<string, RuntimePackage[]> {
  const bySlug = new Map<string, RuntimePackage[]>();
  for (const runtime of packages)
    bySlug.set(runtime.slug, [...(bySlug.get(runtime.slug) ?? []), runtime]);
  return new Map([...bySlug].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The root script that builds what a repository publishes: `prepack`, which `npm publish` runs, when its package.json
 * has one, as `dms-assistant`'s does to build its sidecar beside `build`; `build` otherwise, as in the monorepos.
 */
export function publishScript(manifest: string): "prepack" | "build" {
  const parsed: unknown = JSON.parse(manifest);
  const scripts: unknown =
    isObject(parsed) && "scripts" in parsed ? parsed.scripts : undefined;
  return isObject(scripts) && "prepack" in scripts && isString(scripts.prepack)
    ? "prepack"
    : "build";
}

/** Whether `commit` is not the one the repository was last built at. */
export function needsBuild(
  recorded: BuildRecord,
  slug: string,
  commit: string,
): boolean {
  return recorded.get(slug) !== commit;
}

type Needs = ReadonlyMap<string, ReadonlySet<string>>;

function reaches(
  needs: Map<string, Set<string>>,
  from: string,
  to: string,
): boolean {
  const seen = new Set<string>();
  const pending = [from];
  for (let slug = pending.pop(); slug !== undefined; slug = pending.pop()) {
    if (slug === to) return true;
    if (seen.has(slug)) continue;
    seen.add(slug);
    pending.push(...(needs.get(slug) ?? []));
  }
  return false;
}

/**
 * Every dependency of `required`, plus each one of `optional` that does not close a cycle.
 * A repository's dev dependencies often point back at the repositories that depend on it, such as a package's own tooling, so they order the build only where they can.
 */
export function mergeNeeds(
  required: Needs,
  optional: Needs,
): Map<string, Set<string>> {
  const merged = new Map(
    [...required].map(([slug, needs]) => [slug, new Set(needs)]),
  );
  for (const [slug, wanted] of [...optional].sort(([a], [b]) =>
    a.localeCompare(b),
  ))
    for (const need of [...wanted].sort((a, b) => a.localeCompare(b))) {
      const own = merged.get(slug) ?? new Set<string>();
      if (!reaches(merged, need, slug)) {
        own.add(need);
        merged.set(slug, own);
      }
    }
  return merged;
}

/**
 * The order to build repositories in: each level holds the repositories whose dependencies sit in earlier levels, so a level builds in parallel.
 * `needs` maps a repository to the repositories it depends on; repositories in a dependency cycle share the last level.
 */
export function buildOrder(
  needs: ReadonlyMap<string, ReadonlySet<string>>,
): string[][] {
  const levels: string[][] = [];
  const placed = new Set<string>();
  let rest = [...needs.keys()].sort((a, b) => a.localeCompare(b));
  while (rest.length > 0) {
    const ready = rest.filter((slug) =>
      [...(needs.get(slug) ?? [])].every(
        (need) => placed.has(need) || !needs.has(need) || need === slug,
      ),
    );
    const level = ready.length > 0 ? ready : rest;
    levels.push(level);
    for (const slug of level) placed.add(slug);
    rest = rest.filter((slug) => !level.includes(slug));
  }
  return levels;
}

/** The text of a JSON file mapping names to strings, in name order. */
export function toSortedJson(entries: Iterable<[string, string]>): string {
  const sorted = [...entries].sort(([a], [b]) => a.localeCompare(b));
  return `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`;
}

/** The table `toSortedJson` wrote; text that is not an object of strings is refused. */
export function parseTable(text: string): Map<string, string> {
  const saved: unknown = JSON.parse(text);
  if (!isDependencyTable(saved))
    throw new Error("The table must map names to strings.");
  return new Map(Object.entries(saved));
}

/**
 * The refs of `ANTELOPE_PREVIEW_REFS`, by `owner/repo`: entries `owner/repo=ref`, separated by commas or spaces.
 * A ref is what `git fetch` takes from the remote: a branch, a tag, a full commit or `pull/<number>/head`.
 */
export function parseRefs(text: string): Map<string, string> {
  const refs = new Map<string, string>();
  for (const entry of text.split(/[\s,]+/).filter((part) => part !== "")) {
    const [, slug, ref] =
      /^([\w.-]+\/[\w.-]+)=([\w./][\w./-]*)$/.exec(entry) ?? [];
    if (slug === undefined || ref === undefined)
      throw new Error(
        `ANTELOPE_PREVIEW_REFS: ${entry} is not \`owner/repo=ref\`.`,
      );
    refs.set(slug, ref);
  }
  return refs;
}

/** The environment for a command in another repository: an outer `pnpm run` sets `npm_*` and `pnpm_*` variables that must not reach another project's install, and the preview flag must not reach a build. */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([key]) => !/^(npm_|pnpm_|antelope_preview$)/i.test(key),
    ),
  );
}

/** How `spawn` starts `pnpm <args>`. On Windows `pnpm` is a `.cmd` shim that only a shell starts, so the arguments are quoted into one command line; elsewhere they pass as they are, without a shell. */
export function pnpmSpawn(args: string[], platform: NodeJS.Platform) {
  if (platform !== "win32") return { command: "pnpm", args, shell: false };
  const quoted = args.map((arg) =>
    /^[\w./:=@\\-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '""')}"`,
  );
  return { command: ["pnpm", ...quoted].join(" "), args: [], shell: true };
}

/** One line of the summary: the repository, its short commit, whether it built, and its packages. */
export function summaryLine(checkout: Checkout): string {
  const names = checkout.packages.map((runtime) => runtime.name).join(", ");
  return `${checkout.slug} ${checkout.commit.slice(0, 7)} ${checkout.built ? "built" : "unchanged"} ${names}`;
}
