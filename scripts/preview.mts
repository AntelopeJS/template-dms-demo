import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { constants } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import {
  cleanEnv,
  buildOrder,
  mergeNeeds,
  groupByRepository,
  isRepositoryField,
  needsBuild,
  parseTable,
  parseDependencyNames,
  parseModuleList,
  parseRefs,
  parseRepository,
  pnpmSpawn,
  publishScript,
  selectRuntimePackages,
  summaryLine,
  toSortedJson,
  type BuildRecord,
  type DependencyField,
  type RepositoryField,
  type RuntimePackage,
  type Wanted,
} from "./preview-model.mts";

const PROJECT = resolve(import.meta.dirname, "..");
/** Holds the pnpmfile and `modules.json` that `antelope.config.ts` and the install read; always inside the project, so `.antelope` keeps it out of git. */
const LINK_DIR = join(PROJECT, ".antelope", "preview");
const PARALLEL = 4;
const LOG_TAIL_LINES = 40;
const REGISTRY = "https://registry.npmjs.org";

function cacheDir(): string {
  const set = process.env.ANTELOPE_PREVIEW_CACHE;
  if (set === undefined || set === "") return LINK_DIR;
  if (!isAbsolute(set))
    throw new Error("ANTELOPE_PREVIEW_CACHE must be an absolute folder.");
  return set;
}

const CACHE = cacheDir();
const BUILT_FILE = join(CACHE, "built.json");

function slugName(slug: string): string {
  return slug.replace("/", "-");
}

function cloneDir(slug: string): string {
  return join(CACHE, "repos", slugName(slug));
}

function logFile(name: string): string {
  return join(CACHE, "logs", `${name}.log`);
}

/** Runs a command with its output appended to `log`; resolves with its stdout, and rejects with the log's tail and path when it fails. */
function run(
  log: string,
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<string> {
  mkdirSync(join(log, ".."), { recursive: true });
  appendFileSync(log, `$ ${command} ${args.join(" ")}\n`);
  const start =
    command === "pnpm"
      ? pnpmSpawn(args, process.platform)
      : { command, args, shell: false };
  return new Promise((done, fail) => {
    const child = spawn(start.command, start.args, {
      ...options,
      shell: start.shell,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => {
      out.push(chunk);
      appendFileSync(log, chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => appendFileSync(log, chunk));
    child.on("error", fail);
    child.on("close", (code) => {
      if (code === 0) {
        done(Buffer.concat(out).toString("utf8").trim());
        return;
      }
      const tail = readFileSync(log, "utf8")
        .split("\n")
        .slice(-LOG_TAIL_LINES)
        .join("\n");
      fail(
        new Error(
          `\`${command} ${args.join(" ")}\` exited ${code} in ${options.cwd}; the log is ${log}\n${tail}`,
        ),
      );
    });
  });
}

/** Runs `work` on `items`, `limit` at a time, and settles every one so a failure never leaves another half done. */
async function eachLimited<T, R>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const settled: PromiseSettledResult<R>[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        const [item] = items.slice(index, index + 1);
        if (item === undefined) continue;
        try {
          settled[index] = { status: "fulfilled", value: await work(item) };
        } catch (reason) {
          settled[index] = { status: "rejected", reason };
        }
      }
    }),
  );
  return settled;
}

function hasRepository(
  value: unknown,
): value is { repository: RepositoryField } {
  return (
    typeof value === "object" &&
    value !== null &&
    "repository" in value &&
    isRepositoryField(value.repository)
  );
}

function isNamed(value: unknown): value is { name: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string"
  );
}

/** Finds a package's GitHub repository and folder in the `repository` field of its latest npm manifest. */
async function locate(wanted: Wanted): Promise<RuntimePackage> {
  const url = `${REGISTRY}/${wanted.name.replace("/", "%2f")}/latest`;
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`${wanted.name}: ${url} answered ${response.status}.`);
  const manifest: unknown = await response.json();
  if (!hasRepository(manifest))
    throw new Error(`${wanted.name}: its npm manifest has no repository.`);
  const location = parseRepository(manifest.repository);
  if (location === undefined)
    throw new Error(
      `${wanted.name}: its repository is not on github.com: ${JSON.stringify(manifest.repository)}.`,
    );
  return { ...wanted, ...location };
}

function readRecord(): BuildRecord {
  return existsSync(BUILT_FILE)
    ? parseTable(readFileSync(BUILT_FILE, "utf8"))
    : new Map();
}

function cloneEnv(): NodeJS.ProcessEnv {
  return { ...cleanEnv(process.env), GIT_TERMINAL_PROMPT: "0" };
}

function pnpmfileSource(links: Map<string, string>): string {
  const overrides = Object.fromEntries(
    [...links].map(([name, dir]) => [name, `link:${dir}`]),
  );
  return `const links = ${JSON.stringify(overrides, null, 2)};

module.exports = {
  hooks: {
    updateConfig(config) {
      return { ...config, overrides: { ...config.overrides, ...links } };
    },
  },
};
`;
}

/** Where each runtime package sits in its clone. */
function folderOf(runtime: RuntimePackage): string {
  return join(cloneDir(runtime.slug), runtime.directory);
}

/** Clones a repository when it has no clone yet, fetches `ref`, and answers the commit `ref` is now at. */
async function fetchRef(slug: string, ref: string): Promise<string> {
  const dir = cloneDir(slug);
  const log = logFile(slugName(slug));
  const env = cloneEnv();
  if (!existsSync(join(dir, ".git"))) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, ".."), { recursive: true });
    const args = ["clone", "--depth", "1", "--branch", "main"];
    await run(log, "git", [...args, `https://github.com/${slug}.git`, dir], {
      cwd: CACHE,
      env,
    });
  }
  const git = (args: string[]) => run(log, "git", args, { cwd: dir, env });
  await git(["fetch", "--depth", "1", "origin", ref]);
  return git(["rev-parse", "FETCH_HEAD"]);
}

async function checkoutClone(slug: string, commit: string): Promise<void> {
  await run(
    logFile(slugName(slug)),
    "git",
    ["checkout", "--force", "--detach", commit],
    { cwd: cloneDir(slug), env: cloneEnv() },
  );
}

/**
 * Installs a clone with each runtime package in `links` linked to its own clone, so the clones share one copy of each.
 * The lockfile still decides every other version, and the clone's lockfile is the only file the install may rewrite.
 * The links make pnpm resolve the clone again, which would apply its `minimumReleaseAge` to versions its own lockfile
 * already holds and refuse one locked less than that age ago, so the install turns the gate off: it moves only the
 * linked `@antelopejs` packages, which those repositories exclude from the gate.
 */
async function installClone(
  slug: string,
  links: Map<string, string>,
): Promise<void> {
  const pnpmfile = join(CACHE, "pnpmfiles", `${slugName(slug)}.cjs`);
  mkdirSync(join(pnpmfile, ".."), { recursive: true });
  writeFileSync(pnpmfile, pnpmfileSource(links));
  await run(
    logFile(slugName(slug)),
    "pnpm",
    [
      "install",
      "--pnpmfile",
      pnpmfile,
      "--no-frozen-lockfile",
      "--ignore-scripts",
      "--config.confirmModulesPurge=false",
      "--config.minimumReleaseAge=0",
    ],
    { cwd: cloneDir(slug), env: cloneEnv() },
  );
}

/** The other repositories whose packages `packages` list under `fields`. */
function repositoryNeeds(
  slug: string,
  packages: RuntimePackage[],
  all: RuntimePackage[],
  fields: DependencyField[],
): Set<string> {
  const owner = new Map(all.map((runtime) => [runtime.name, runtime.slug]));
  const needs = new Set<string>();
  for (const runtime of packages) {
    const manifest = join(folderOf(runtime), "package.json");
    if (!existsSync(manifest))
      throw new Error(
        `${runtime.name}: ${folderOf(runtime)} holds no package.json.`,
      );
    for (const name of parseDependencyNames(
      readFileSync(manifest, "utf8"),
      fields,
    )) {
      const other = owner.get(name);
      if (other !== undefined && other !== slug) needs.add(other);
    }
  }
  return needs;
}

function checkPackages(packages: RuntimePackage[]): void {
  for (const runtime of packages) {
    const manifest = join(folderOf(runtime), "package.json");
    const named: unknown = existsSync(manifest)
      ? JSON.parse(readFileSync(manifest, "utf8"))
      : undefined;
    if (!isNamed(named) || named.name !== runtime.name)
      throw new Error(
        `${runtime.name}: ${folderOf(runtime)} holds no package.json of that name.`,
      );
  }
}

/** Writes the pnpmfile that links every runtime package, and the folder each module loads from. */
function writeLinks(located: RuntimePackage[]): void {
  mkdirSync(LINK_DIR, { recursive: true });
  writeFileSync(
    join(LINK_DIR, "pnpmfile.cjs"),
    pnpmfileSource(new Map(located.map((r) => [r.name, folderOf(r)]))),
  );
  writeFileSync(
    join(LINK_DIR, "modules.json"),
    toSortedJson(
      located.flatMap((r) =>
        r.module === undefined ? [] : [[r.module, folderOf(r)]],
      ),
    ),
  );
}

/** Links every runtime package to its clone in the project's node_modules, without writing the lockfile. */
async function linkProject(): Promise<void> {
  const env = { ...process.env };
  delete env.ANTELOPE_PREVIEW;
  await run(
    logFile("install"),
    "pnpm",
    [
      "install",
      "--pnpmfile",
      join(LINK_DIR, "pnpmfile.cjs"),
      "--config.lockfile=false",
    ],
    { cwd: PROJECT, env },
  );
}

/** Puts the locked install back when `node_modules` links to clones that no longer exist, as after the cache was deleted, so `ajs` can read the config again. */
async function restoreInstall(): Promise<void> {
  const core = join(PROJECT, "node_modules", "@antelopejs", "core");
  if (existsSync(join(core, "package.json"))) return;
  const env = { ...process.env };
  delete env.ANTELOPE_PREVIEW;
  await run(logFile("install"), "pnpm", ["install", "--frozen-lockfile"], {
    cwd: PROJECT,
    env,
  });
}

async function wantedPackages(): Promise<Wanted[]> {
  const env = { ...process.env };
  delete env.ANTELOPE_PREVIEW;
  const listed = await run(
    logFile("modules-list"),
    "pnpm",
    ["exec", "ajs", "project", "modules", "list", "--json"],
    { cwd: PROJECT, env },
  );
  return selectRuntimePackages(
    parseDependencyNames(readFileSync(join(PROJECT, "package.json"), "utf8"), [
      "dependencies",
      "devDependencies",
    ]),
    parseModuleList(listed),
  );
}

async function prepare(): Promise<void> {
  await restoreInstall();
  const located = await Promise.all((await wantedPackages()).map(locate));
  const groups = groupByRepository(located);
  const slugs = [...groups.keys()];
  const refs = parseRefs(process.env.ANTELOPE_PREVIEW_REFS ?? "");
  for (const slug of refs.keys())
    if (!groups.has(slug))
      throw new Error(
        `ANTELOPE_PREVIEW_REFS: the demo runs no package of ${slug}.`,
      );
  const failures: string[] = [];
  const collect = (settled: PromiseSettledResult<unknown>[]) => {
    for (const result of settled)
      if (result.status === "rejected") failures.push(String(result.reason));
    if (failures.length > 0) throw new Error(failures.join("\n\n"));
  };
  let record = readRecord();

  const fetched = await eachLimited(slugs, PARALLEL, async (slug) => {
    const fresh = !existsSync(join(cloneDir(slug), ".git"));
    const commit = await fetchRef(slug, refs.get(slug) ?? "main");
    return { slug, commit, fresh };
  });
  collect(fetched);
  const heads = fetched.flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : [],
  );
  const stale = heads.filter(
    ({ slug, commit, fresh }) => fresh || needsBuild(record, slug, commit),
  );

  collect(
    await eachLimited(stale, PARALLEL, ({ slug, commit }) =>
      checkoutClone(slug, commit),
    ),
  );

  const needing = (fields: DependencyField[]) =>
    new Map(
      stale.map(({ slug }) => [
        slug,
        repositoryNeeds(slug, groups.get(slug) ?? [], located, fields),
      ]),
    );
  const direct = needing([
    "dependencies",
    "peerDependencies",
    "devDependencies",
    "optionalDependencies",
  ]);
  const needs = mergeNeeds(
    needing(["dependencies", "peerDependencies"]),
    needing(["devDependencies", "optionalDependencies"]),
  );
  const built = new Set<string>();
  for (const level of buildOrder(needs)) {
    collect(
      await eachLimited(level, PARALLEL, async (slug) => {
        const head = heads.find((entry) => entry.slug === slug);
        if (head === undefined) return;
        const skipped = new Set(
          [...(direct.get(slug) ?? [])].filter(
            (other) => needs.has(other) && !needs.get(slug)?.has(other),
          ),
        );
        await installClone(
          slug,
          new Map(
            located
              .filter((runtime) => !skipped.has(runtime.slug))
              .map((runtime) => [runtime.name, folderOf(runtime)]),
          ),
        );
        const script = publishScript(
          readFileSync(join(cloneDir(slug), "package.json"), "utf8"),
        );
        await run(logFile(slugName(slug)), "pnpm", ["run", script], {
          cwd: cloneDir(slug),
          env: cloneEnv(),
        });
        built.add(slug);
        record = new Map([...record, [slug, head.commit]]);
        mkdirSync(CACHE, { recursive: true });
        writeFileSync(BUILT_FILE, toSortedJson(record));
      }),
    );
  }

  for (const slug of slugs) checkPackages(groups.get(slug) ?? []);
  writeLinks(located);
  await linkProject();
  for (const head of heads)
    process.stdout.write(
      `${summaryLine({
        slug: head.slug,
        commit: head.commit,
        built: built.has(head.slug),
        packages: groups.get(head.slug) ?? [],
      })}\n`,
    );
}

/** Runs `pnpm run <script>` with the preview flag, as the user's terminal would: Ctrl+C reaches the child through the process group, and the launcher exits with the child's code. */
function runScript(script: string): Promise<number> {
  return new Promise((done, fail) => {
    const start = pnpmSpawn(["run", script], process.platform);
    const child = spawn(start.command, start.args, {
      shell: start.shell,
      cwd: PROJECT,
      env: { ...process.env, ANTELOPE_PREVIEW: "1" },
      stdio: "inherit",
    });
    process.on("SIGINT", () => undefined);
    process.on("SIGTERM", () => child.kill("SIGTERM"));
    child.on("error", fail);
    child.on("close", (code, signal) => {
      const number = signal === null ? undefined : constants.signals[signal];
      done(code ?? 128 + (number ?? 0));
    });
  });
}

async function main(args: string[]): Promise<number> {
  const linked = args[0] === "--linked";
  const [script, ...extra] = linked ? args.slice(1) : args;
  if (extra.length > 0 || (linked && script === undefined))
    throw new Error(
      "Usage: node scripts/preview.mts [--linked <script> | <script>]",
    );
  if (linked) {
    if (!existsSync(join(LINK_DIR, "modules.json")))
      throw new Error(
        "Nothing is prepared for preview mode: run `pnpm start:preview` or `node scripts/preview.mts` first.",
      );
  } else {
    await prepare();
  }
  return script === undefined ? 0 : runScript(script);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
