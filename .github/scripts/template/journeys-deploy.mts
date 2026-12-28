import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  equal,
  exitIs,
  freePort,
  has,
  ONBOARDING_LINE,
  sleep,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { keys, parseJson, pick, text } from "./json.mts";
import {
  alive,
  call,
  createOwner,
  DATABASE,
  logOf,
  scaffolded,
  startDetached,
  stopDetached,
  waitForApi,
  type Detached,
} from "./project.mts";

const OWNER = "owner@example.com";
const PRODUCTION = {
  JWT_SECRET: "verify-jwt-secret-0123456789abcdef",
  DMS_HTML_RENDER_SECRET: "verify-render-secret-0123456789ab",
  DMS_CLIENT_BASE_URL: "https://dashboard.example.com",
  DMS_API_PUBLIC_BASE_URL: "https://api.example.com",
  SMTP_HOST: "127.0.0.1",
  DMS_SETUP_TOKEN: "verify-setup-token-0123456789",
};
const START_ATTEMPTS = 180;
type Secret = keyof typeof PRODUCTION;
const REQUIRED: Secret[] = [
  "JWT_SECRET",
  "DMS_HTML_RENDER_SECRET",
  "DMS_CLIENT_BASE_URL",
];

/** Points the API of the scaffolded project at a free port: `ajs project start` does not fall back to the next free port as `pnpm dev` does. */
function onPort(context: JourneyContext, project: string, port: number): void {
  const file = join(project, "antelope.config.ts");
  context.edit(
    "point the API at a free port",
    file,
    readFileSync(file, "utf8").replace("port: 5010 }", `port: ${port} }`),
  );
}

/** Builds the project for production in `env`: `ajs project build` freezes the values `envOverrides` reads into `.antelope/build/build.json`. */
async function productionBuild(
  context: JourneyContext,
  project: string,
  name: string,
  env: Record<string, string>,
): Promise<void> {
  const build = await context.command(
    `ajs project build -e production ${name}`,
    "pnpm",
    ["exec", "ajs", "project", "build", "-e", "production"],
    { cwd: project, env },
  );
  context.expect(build.step, [exitIs(build, 0)], { critical: true });
}

async function refusedWithout(
  context: JourneyContext,
  project: string,
  base: Record<string, string>,
  missing: Secret,
): Promise<void> {
  const env = {
    ...base,
    ...Object.fromEntries(
      Object.entries(PRODUCTION).filter(([name]) => name !== missing),
    ),
  };
  await productionBuild(context, project, `without ${missing}`, env);
  const run = await context.command(
    `ajs project start -e production without ${missing}`,
    "pnpm",
    ["exec", "ajs", "project", "start", "-e", "production"],
    { cwd: project, env, timeoutMs: 180_000 },
  );
  context.expect(run.step, [
    equal("the start fails", run.exitCode !== 0 && run.exitCode !== null, true),
    has(
      `and names ${missing}`,
      run.stdout + run.stderr,
      new RegExp(`\\[DMS\\][^\\n]*${missing}`),
    ),
  ]);
}

async function waitForOnboarding(
  context: JourneyContext,
  server: Detached,
): Promise<RegExpExecArray | null> {
  let line = ONBOARDING_LINE.exec(logOf(server));
  for (
    let attempt = 1;
    attempt < START_ATTEMPTS && line === null && alive(server.pid);
    attempt += 1
  ) {
    await sleep(1000);
    line = ONBOARDING_LINE.exec(logOf(server));
  }
  return line;
}

const productionEnv: Journey = {
  title:
    "`ajs project build -e production` then `ajs project start -e production` refuse to start while `JWT_SECRET`, `DMS_HTML_RENDER_SECRET` or `DMS_CLIENT_BASE_URL` is unset and name the one missing; with all three the backend starts, prints the onboarding address on the `DMS_CLIENT_BASE_URL` origin without the setup token, the wizard creates the owner with the `DMS_SETUP_TOKEN` it sets, and a token signed with `JWT_SECRET` opens the API",
  entryPoint:
    "`ajs project build -e production` and `ajs project start -e production`, with the variables the README's Environment table marks required with `-e production`",
  async run(context) {
    const project = await scaffolded(context);
    const port = await freePort();
    onPort(context, project, port);
    const base = {
      DATABASE_URL: context.databaseUrl(DATABASE),
      HELIO_SIMULATORS: "off",
    };
    for (const missing of REQUIRED)
      await refusedWithout(context, project, base, missing);
    const env = { ...base, ...PRODUCTION };
    await productionBuild(context, project, "with every variable", env);
    const server = await startDetached(
      context,
      "ajs project start -e production",
      project,
      "pnpm exec ajs project start -e production",
      env,
    );
    try {
      const line = await waitForOnboarding(context, server);
      context.expect(
        "the production backend",
        [equal("the log prints the onboarding address", line !== null, true)],
        { critical: true },
      );
      const backend = {
        api: `http://127.0.0.1:${port}`,
        onboarding: line?.[1] ?? "",
        setupToken: PRODUCTION.DMS_SETUP_TOKEN,
      };
      await waitForApi(context, backend.api);
      const owner = await createOwner(context, backend, OWNER);
      const me = await call(
        context,
        backend,
        "the owner's profile",
        "/api/auth/me",
        { token: owner.token },
      );
      context.expect(me.step, [
        equal(
          "the onboarding address is on the configured dashboard origin",
          backend.onboarding,
          PRODUCTION.DMS_CLIENT_BASE_URL,
        ),
        equal(
          "the token signed with JWT_SECRET opens the profile",
          [me.status, text(pick(me.body, "email"))],
          [200, OWNER],
        ),
        equal(
          "the log prints neither the JWT secret nor the setup token",
          [PRODUCTION.JWT_SECRET, PRODUCTION.DMS_SETUP_TOKEN].filter((secret) =>
            logOf(server).includes(secret),
          ),
          [],
        ),
      ]);
    } finally {
      await stopDetached(context, server, "the production backend");
    }
  },
};

/** What a developer's project holds beside its commits, none of which an image may carry. */
const LOCAL_FILES = [
  ".env",
  ".env.local",
  ".antelope/file-storage/upload.txt",
  "node_modules/local.txt",
];

/** Removes the image in the background: Docker takes 10 to 18 s to delete its files on a CI runner, and no check reads the result. */
function removeImage(tag: string): void {
  spawn("docker", ["image", "rm", "-f", tag], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

const frontendImage: Journey = {
  title:
    "`frontend.Dockerfile` builds the dashboard image from a clone of the project without its local files (`.env`, `.antelope`), and the image's command is the installed `ajs-dms start`, which refuses to start without the backend URL",
  entryPoint:
    "`docker build -f frontend.Dockerfile .` in a `git clone` of the committed project, as `ajs-cloud link --dockerfile frontend=frontend.Dockerfile` deploys it, with the files a developer's project adds",
  withoutDatabase: true,
  async run(context) {
    const project = await scaffolded(context);
    const commit = await context.command(
      "commit the project",
      "sh",
      [
        "-c",
        "git add -A && git -c user.name=verify -c user.email=verify@example.invalid commit -q -m initial",
      ],
      { cwd: project },
    );
    context.expect(commit.step, [exitIs(commit, 0)], { critical: true });
    const clone = join(context.work, "clone");
    const cloned = await context.command("git clone", "git", [
      "clone",
      "-q",
      project,
      clone,
    ]);
    context.expect(cloned.step, [exitIs(cloned, 0)], { critical: true });
    for (const file of LOCAL_FILES)
      context.edit(`add ${file}`, join(clone, file), "LOCAL_ONLY=1\n");
    const tag = `verify-template-dms-demo-frontend:${Date.now().toString(36)}`;
    try {
      const build = await context.command(
        "docker build",
        "docker",
        [
          "build",
          "-q",
          "-f",
          "frontend.Dockerfile",
          "--output",
          `type=image,name=${tag},compression=uncompressed,force-compression=true`,
          ".",
        ],
        { cwd: clone, timeoutMs: 1_200_000 },
      );
      context.expect(build.step, [exitIs(build, 0)], { critical: true });
      const config = await context.command(
        "the image's command and user",
        "docker",
        [
          "image",
          "inspect",
          "--format",
          "{{json .Config.Cmd}} {{.Config.User}}",
          tag,
        ],
      );
      const carried = await context.command(
        "look for the local files in the image",
        "docker",
        [
          "run",
          "--rm",
          "--entrypoint",
          "sh",
          tag,
          "-c",
          `for file in ${LOCAL_FILES.join(" ")}; do [ ! -e "$file" ] || echo "$file"; done`,
        ],
      );
      const started = await context.command(
        "run the image without its environment",
        "docker",
        ["run", "--rm", tag],
        { timeoutMs: 120_000 },
      );
      context.expect(started.step, [
        equal(
          "the image runs the installed ajs-dms start as node",
          config.stdout.trim(),
          '["/app/node_modules/.bin/ajs-dms","start"] node',
        ),
        equal(
          "the image holds no local file",
          [carried.exitCode, carried.stdout.trim()],
          [0, ""],
        ),
        equal(
          "the server refuses to start without its environment",
          started.exitCode !== 0 && started.exitCode !== null,
          true,
        ),
        has(
          "and names the backend URL it needs",
          started.stdout + started.stderr,
          /DMS_API_BASE_URL/,
        ),
      ]);
    } finally {
      removeImage(tag);
    }
  },
};

/** The `<package>@<version>` of every module lock a commit holds under `antelope-lock/`, sorted. */
function lockedModules(tree: string): string[] {
  const locked = new Set<string>();
  for (const line of tree.split("\n")) {
    const found = /^antelope-lock\/(@[^/@]+\/[^/@]+@[^/]+)\//.exec(line);
    if (found?.[1] !== undefined) locked.add(found[1]);
  }
  return [...locked].sort();
}

/** The `<package>@<version>` of every module `ajs project build` installed, from the module cache's manifest. */
function installedModules(clone: string): string[] {
  const manifest = parseJson(
    readFileSync(join(clone, ".antelope", "cache", "manifest.json"), "utf8"),
  );
  return keys(manifest)
    .map(
      (key) =>
        `${key.replace(/(?<=.)@[^@/]+$/, "")}@${text(pick(manifest, key))}`,
    )
    .sort();
}

const lockedBuild: Journey = {
  title:
    "`ajs project build -e production` in a clean clone installs exactly the module versions of the committed `antelope-lock/`, and, with frozen modules, fails when a module has no committed lock",
  entryPoint:
    "`git clone` of the committed project, then `ajs project build -e production` with an empty module cache, then again with `ANTELOPEJS_FROZEN_MODULES=1`, which AntelopeJS Cloud sets for a project that commits its locks",
  withoutDatabase: true,
  async run(context) {
    const project = await scaffolded(context);
    const commit = await context.command(
      "commit the project",
      "sh",
      [
        "-c",
        "git add -A && git -c user.name=verify -c user.email=verify@example.invalid commit -q -m initial",
      ],
      { cwd: project },
    );
    context.expect(commit.step, [exitIs(commit, 0)], { critical: true });
    const clone = join(context.work, "clone");
    const cloned = await context.command("git clone", "git", [
      "clone",
      "-q",
      project,
      clone,
    ]);
    context.expect(cloned.step, [exitIs(cloned, 0)], { critical: true });
    const tree = await context.command(
      "committed files",
      "git",
      ["ls-tree", "-r", "--name-only", "HEAD"],
      { cwd: clone },
    );
    const locked = lockedModules(tree.stdout);
    context.expect(
      tree.step,
      [
        exitIs(tree, 0),
        equal(
          "the project commits the lock of at least one module",
          locked.length > 0,
          true,
        ),
      ],
      { critical: true },
    );
    const install = await context.command(
      "pnpm install in the clone",
      "pnpm",
      ["install", "--frozen-lockfile", "--prefer-offline"],
      { cwd: clone },
    );
    context.expect(install.step, [exitIs(install, 0)], { critical: true });
    await productionBuild(context, clone, "from the committed locks", {
      ...PRODUCTION,
    });
    context.expect(
      join(clone, ".antelope", "cache"),
      [
        equal(
          "the modules the build installed are the committed locks, no more and no fewer",
          installedModules(clone),
          locked,
        ),
      ],
      { critical: true },
    );
    const [dropped] = locked;
    const name = (dropped ?? "").replace(/@[^@/]+$/, "");
    const remove = await context.command(
      `commit the project without the lock of ${name}`,
      "sh",
      [
        "-c",
        `git rm -r -q "antelope-lock/${name}@"* && rm -rf .antelope && git -c user.name=verify -c user.email=verify@example.invalid commit -q -m "drop a lock"`,
      ],
      { cwd: clone },
    );
    context.expect(remove.step, [exitIs(remove, 0)], { critical: true });
    const refused = await context.command(
      `ajs project build -e production without the lock of ${name}, frozen modules`,
      "pnpm",
      ["exec", "ajs", "project", "build", "-e", "production"],
      {
        cwd: clone,
        env: { ...PRODUCTION, ANTELOPEJS_FROZEN_MODULES: "1" },
        timeoutMs: 600_000,
      },
    );
    context.expect(refused.step, [
      equal(
        "the build fails",
        refused.exitCode !== 0 && refused.exitCode !== null,
        true,
      ),
      has(
        "and names the module that has no lock",
        refused.stdout + refused.stderr,
        new RegExp(name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")),
      ),
    ]);
  },
};

export const deployJourneys = {
  "production-env": productionEnv,
  "frontend-image": frontendImage,
  "locked-build": lockedBuild,
};
