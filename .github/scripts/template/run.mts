import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The name the offline interfaces manifest lists the template under, as the public manifest does. */
export const TEMPLATE = "DMS Demo";

/** The repository the tests scaffold from: its working tree, uncommitted changes included. */
export const REPO = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

const POSTGRES_IMAGE = composePostgresImage();
const POSTGRES_READY_ATTEMPTS = 120;
const POSTGRES_POLL_MS = 500;
const GIT_IDENTITY = [
  "-c",
  "user.name=template tests",
  "-c",
  "user.email=template-tests@antelopejs.invalid",
  "-c",
  "init.defaultBranch=main",
  "-c",
  "commit.gpgsign=false",
];

/** What every journey of one `node --test` process shares: its scratch root, the offline template source and the name of its PostgreSQL container. */
export interface Run {
  dir: string;
  manifestUrl: string;
  postgresContainer: string;
  /** The folders `prepared` kept, by key. */
  prepared: Map<string, string>;
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", [...GIT_IDENTITY, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function commitFolder(folder: string): void {
  git(folder, ["init", "-q"]);
  git(folder, ["add", "-A", "--force"]);
  git(folder, ["commit", "-q", "-m", "template source"]);
}

function bare(source: string, target: string): string {
  git(dirname(source), ["clone", "-q", "--bare", source, target]);
  return pathToFileURL(target).href;
}

function copyWorkingTree(target: string): void {
  const files = git(REPO, [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  ]).split("\0");
  for (const file of new Set(files.filter(Boolean))) {
    const source = join(REPO, file);
    const stat = lstatSync(source, { throwIfNoEntry: false });
    if (stat === undefined) continue;
    mkdirSync(dirname(join(target, file)), { recursive: true });
    if (stat.isSymbolicLink())
      symlinkSync(readlinkSync(source), join(target, file));
    else copyFileSync(source, join(target, file));
  }
}

/** The template's working tree as a local git repository, listed under `projectTemplates` by an interfaces manifest `ajs config set git` can point at. */
function seedSources(dir: string): string {
  const template = join(dir, "sources", "template");
  mkdirSync(template, { recursive: true });
  copyWorkingTree(template);
  commitFolder(template);
  const manifest = join(dir, "sources", "interfaces");
  mkdirSync(manifest, { recursive: true });
  const listing = {
    interfaces: {},
    starredInterfaces: [],
    templates: [],
    projectTemplates: [
      {
        name: TEMPLATE,
        repository: bare(template, join(dir, "sources", "template.git")),
        branch: "main",
        packageManager: "pnpm",
      },
    ],
  };
  writeFileSync(
    join(manifest, "manifest.json"),
    `${JSON.stringify(listing, null, 2)}\n`,
  );
  commitFolder(manifest);
  return bare(manifest, join(dir, "sources", "interfaces.git"));
}

function composePostgresImage(): string {
  const compose = readFileSync(join(REPO, "compose.yaml"), "utf8");
  const image = /^\s+image: (postgres:\S+)$/m.exec(compose)?.[1];
  if (image === undefined)
    throw new Error("compose.yaml names no postgres image");
  return image;
}

function docker(args: string[]): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function postgresAnswers(container: string): boolean {
  try {
    docker([
      "exec",
      container,
      "pg_isready",
      "-h",
      "127.0.0.1",
      "-U",
      "postgres",
    ]);
    return true;
  } catch {
    return false;
  }
}

async function startPostgres(container: string): Promise<string> {
  docker([
    "run",
    "-d",
    "--rm",
    "--name",
    container,
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "-p",
    "127.0.0.1::5432",
    POSTGRES_IMAGE,
  ]);
  for (
    let attempt = 0;
    attempt < POSTGRES_READY_ATTEMPTS && !postgresAnswers(container);
    attempt += 1
  )
    await new Promise((done) => setTimeout(done, POSTGRES_POLL_MS));
  if (!postgresAnswers(container))
    throw new Error(`${POSTGRES_IMAGE} did not answer in ${container}`);
  const published = docker(["port", container, "5432/tcp"]).split("\n")[0];
  return `postgres://postgres@${published}`;
}

/** The npm cache and data folder the journeys share across their own HOMEs, outside every run so a later run reuses them. */
export const SHARED_CACHE = join(
  process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"),
  "template-dms-demo-tests",
);

/** The pnpm store of the runner: CI restores it, and the repository's own install fills it with the packages of the lockfiles the template ships. */
export const PNPM_STORE = execFileSync("pnpm", ["store", "path", "--silent"], {
  cwd: REPO,
  encoding: "utf8",
}).trim();

function hasAjsBin(manifest: unknown): manifest is { bin: { ajs: string } } {
  return (
    typeof manifest === "object" &&
    manifest !== null &&
    "bin" in manifest &&
    typeof manifest.bin === "object" &&
    manifest.bin !== null &&
    "ajs" in manifest.bin &&
    typeof manifest.bin.ajs === "string"
  );
}

/** The entry of the `ajs` bin of the `@antelopejs/core` installed in `root`, run with node directly so no pnpm shim sets `NODE_PATH` for the project it drives. */
export function ajsOf(root: string): string {
  const core = join(root, "node_modules", "@antelopejs", "core");
  const manifest: unknown = JSON.parse(
    readFileSync(join(core, "package.json"), "utf8"),
  );
  if (!hasAjsBin(manifest)) throw new Error(`${core} has no ajs bin`);
  return join(core, manifest.bin.ajs);
}

/** The `ajs` of the repository's own install, which scaffolds the projects. */
export const AJS = ajsOf(REPO);

/** What the run installs in the projects it scaffolds: the locked versions, or the GitHub `main` of every runtime package as `pnpm start:preview` does. */
export type Mode = "normal" | "preview";

const MODES: readonly Mode[] = ["normal", "preview"];

/** The run's mode, from `TEMPLATE_TESTS_MODE`; `normal` when it is unset. */
export const MODE: Mode = (() => {
  const named = process.env.TEMPLATE_TESTS_MODE ?? "normal";
  const mode = MODES.find((candidate) => candidate === named);
  if (mode === undefined)
    throw new Error(
      `TEMPLATE_TESTS_MODE must be ${MODES.join(" or ")}, not "${named}".`,
    );
  return mode;
})();

const dir = mkdtempSync(join(tmpdir(), "template-dms-demo-tests-"));
const postgresContainer = `template-dms-demo-tests-${process.pid}`;
let started: Run | undefined;
let postgres: Promise<string> | undefined;

after(() => {
  if (postgres !== undefined)
    spawnSync("docker", ["rm", "-f", postgresContainer], { stdio: "ignore" });
  rmSync(dir, { recursive: true, force: true });
});

/** The run of this process, started by the first journey; its folder goes once every test ended. */
export function currentRun(): Run {
  started ??= {
    dir,
    manifestUrl: seedSources(dir),
    postgresContainer,
    prepared: new Map(),
  };
  return started;
}

/** The URL of the run's PostgreSQL server, without a database: started by the first journey that uses one, removed once every test ended. */
export function postgresUrl(): Promise<string> {
  postgres ??= startPostgres(postgresContainer);
  return postgres;
}
