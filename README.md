# `template-dms-demo`

<div align="center">
<a href="https://discord.gg/g4pFt6eXqu"><img src="https://img.shields.io/badge/Discord-18181B?logo=discord&style=for-the-badge&color=000000" alt="Discord" data-illustration></a>
<a href="https://dms.antelopejs.com/docs/getting-started/quickstart"><img src="https://img.shields.io/badge/Docs-18181B?style=for-the-badge&color=000000" alt="Documentation" data-illustration></a>
</div>

The `preview` branch of the [AntelopeJS DMS](https://dms.antelopejs.com) demo: a ready-to-run DMS project with every DMS feature module installed and configured, and an empty Home page. The new demo is rebuilt on top of it. The `main` branch keeps the current demo.

## What you get

The DMS feature modules are all installed from npm (see [`antelope.config.ts`](./antelope.config.ts)):

| Module           | Package                          |
| ---------------- | -------------------------------- |
| DMS core         | `@antelopejs/dms`                |
| API              | `@antelopejs/dms-api`            |
| Database         | `@antelopejs/dms-database`       |
| Automation       | `@antelopejs/dms-automation`     |
| SaaS             | `@antelopejs/dms-saas`           |
| Assistant        | `@antelopejs/dms-assistant`      |
| Lang / i18n      | `@antelopejs/dms-lang`           |
| Media library    | `@antelopejs/dms-media`          |
| Marketing        | `@antelopejs/dms-marketing`      |
| Mailing          | `@antelopejs/dms-mailing`        |
| AntelopeJS Cloud | `@antelopejs/dms-antelope-cloud` |

Supporting infrastructure modules (PostgreSQL, API server, auth, file storage, mailer) are configured in the same file.

The local module has two files in [`src/`](./src):

- `src/index.ts` is the module lifecycle entry point.
- `src/home.ts` is the `home` page, a banner that points to the assistant.

`design/` holds the project's design system overrides. It is empty, so the dashboard shows the DMS defaults.

## Run with Docker

You need git, Node.js 24, and Docker with Compose v2.

```bash
npx @antelopejs/core project init my-app --template dms-demo --yes
cd my-app
docker compose up
```

When the log prints `Local: http://localhost:3001/`, open the onboarding address from the `dms` log and create the administrator account. See [First run](#first-run). The project's data lives in the PostgreSQL that `compose.yaml` starts, in the `template_dms_demo` database. The project's `.antelope` folder, uploaded files included, lives in a named Docker volume.

On Linux, the container runs as the user who owns the project folder, whatever its user id. The files it writes into the project, such as `dist`, `antelope-lock`, `.mcp.json`, `.codex` and the pages the Builder writes under `src`, belong to you.

To run a command in the running container, pass `-u node` so it runs as that same user:

```bash
docker compose exec -u node dms pnpm add <package>
```

The image holds its own copy of `local.Dockerfile` and the scripts under `docker/`. After you edit them, run `docker compose up --build` to use the new version.

## Run without Docker

You need git, Node.js in the version pinned in [`.nvmrc`](./.nvmrc), the pnpm version that `packageManager` in `package.json` pins, and a PostgreSQL 16 or later server.

- `corepack enable` makes the `pnpm` command use that version. The AntelopeJS CLI shells out to a bare `pnpm` when it installs and builds modules, and a different major of pnpm on the `PATH` is what usually breaks `pnpm exec ajs project modules install`.
- The database is `postgres://postgres@localhost:5432/template_dms_demo` by default. The backend does not create it. To use another server or database, set `DATABASE_URL`, see [Environment](#environment).

Create the project and install its packages. The template's init skips the install:

```bash
corepack enable
npx @antelopejs/core project init my-app --template dms-demo --yes
cd my-app
pnpm install
```

If you have no PostgreSQL to use, start one with Docker. It listens on `127.0.0.1` only and accepts the `postgres` user without a password, for local development:

```bash
docker run -d --name template-dms-demo-postgres -p 127.0.0.1:5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=template_dms_demo -v template-dms-demo-postgres:/var/lib/postgresql postgres:18
```

Start the backend:

```bash
pnpm start
```

`pnpm start` runs `ajs project modules install && ajs project dev`: it installs every module declared in `antelope.config.ts`, builds the local module, and starts the DMS backend on `http://localhost:5010` (or the next free port, see `.antelope/dev.json`) without watching the sources. To rebuild and restart on every change, and to sync the skills of the installed modules, run `pnpm dev` instead. It runs `ajs project modules install && agent-skills sync || echo skill sync skipped && ajs project run -w`.

Modules reference the API origin through the variables `@antelopejs/api` publishes (`${@api.API_LOCAL_BASE_URL}`, `${@api.API_PUBLIC_BASE_URL}`).

Wait until the log prints `Constructed modules`. In a second terminal, start the dashboard:

```bash
pnpm frontend:dev
```

`ajs dms dev` discovers the running backend through `.antelope/dev.json` (which holds only the backend's pid, start time and listening endpoints), reads its per-boot bootstrap credential from `.antelope/dms-dev.json`, and serves the dashboard on `http://localhost:3001`. Both files are rewritten on every boot. The dashboard generates an ephemeral session secret, so restarting it can invalidate sessions.

`ajs dms dev` listens on `127.0.0.1` only, so the dev server is not reachable from another machine. To open the dashboard from elsewhere, such as a container, a VM or a phone on the same network, set `HOST`:

```bash
HOST=0.0.0.0 pnpm frontend:dev
```

`ajs dms start`, the production server, defaults `DMS_COOKIE_SECURE` to `true`, so the browser drops the session cookie and every login silently fails when you test a production build over plain `http://`. Set `DMS_COOKIE_SECURE=false` in `.env` for such a run, and leave it unset (or `true`) behind real TLS.

Press `Ctrl` `C` in each terminal to stop. Your data stays in PostgreSQL.

## First run

**There are no default credentials.** A fresh instance has no account at all. At start, the backend prints the address of `/onboarding`, the first-run wizard that creates the first administrator. With Docker, it is in the `dms` log. Without Docker, it is in the `pnpm start` or `pnpm dev` terminal:

```
[DMS] No owner exists yet. To create it, open http://localhost:3001/onboarding?token=...
```

Open that address. The wizard reads the setup token from it. If you set `DMS_SETUP_TOKEN`, the log shows `<DMS_SETUP_TOKEN>` in place of the token, and you use your own value.

With `-e production` the log never prints the token, so set `DMS_SETUP_TOKEN` (at least 16 characters, such as `openssl rand -hex 16`) before the first start and open the address with that value.

The password you choose there, like every password in the DMS, must be 8 to 128 characters long. It needs at least one uppercase letter, one digit and one special character, which is any character that is neither a letter nor a digit (`#`, `-` and a space count), and it cannot contain a control character such as a tab. See [Authentication](https://dms.antelopejs.com/docs/auth-and-tenancy/authentication) for the rest of the auth system.

Once the wizard has run, the instance stops redirecting to `/onboarding` and later sign-ins go through **`/auth`**, the login screen (there is no `/login` route). `/auth/forgot`, `/auth/recover`, `/auth/2fa` and the other auth screens live under the same prefix.

## Preview mode

Preview mode runs the demo on the unreleased code of AntelopeJS: the `main` branch of the GitHub repository of every package the demo runs, in place of the versions `package.json` and `antelope.config.ts` lock. It checks that the demo still works with what the next releases will ship. It is for contributors; use `pnpm start` and `pnpm dev` for anything else.

The repositories come from the `repository` field of each package's npm manifest, so a package that moves repository needs no change here. The dev tooling (`@antelopejs/tooling-configs`, `@antelopejs/agent-skills`, `@antelopejs/dms-eslint-plugin`) stays on the installed version. Git `main` is the source, not the `next` tag on npm: several packages' `next` tags are stale.

Install the project first (`pnpm install`), then use the preview scripts in place of the usual ones:

| Script                      | Runs                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `pnpm start:preview`        | `pnpm start` on the previews                                                                                    |
| `pnpm dev:preview`          | `pnpm dev` on the previews                                                                                      |
| `pnpm frontend:dev:preview` | `pnpm frontend:dev` on the previews; it needs a `start:preview` or `dev:preview` before it, which prepares them |

`node scripts/preview.mts` only prepares the previews. For each repository, it clones `main` (a shallow clone), installs its dependencies and builds what it publishes (its root `prepack` script when it has one, else `pnpm build`), then links every package into `node_modules`. The first start clones and builds 26 repositories, and the cache takes about 4.5 GB. With the pnpm store already holding their dependencies, that start took under two minutes; an empty store downloads them first. Later starts fetch each `main`, rebuild only the repositories whose `main` moved, and print one line per repository with its short commit, `built` or `unchanged`, and its packages, which takes seconds when nothing moved. A build that fails stops the start, prints the end of its log and the log's path, and is retried at the next start.

The clones and their logs live in `.antelope/preview`, which `.antelope` keeps out of git. Set `ANTELOPE_PREVIEW_CACHE` to an absolute folder to keep them elsewhere, for example to share one set of builds between checkouts.

Set `ANTELOPE_PREVIEW_REFS` to run some repositories on another ref than `main`: a branch, a tag, a full commit or a pull request, as `owner/repo=ref` entries separated by commas. It tests a pull request in the demo before it merges, or holds a repository back while the others catch up with its `main`. A start without the variable goes back to `main`.

```bash
ANTELOPE_PREVIEW_REFS="AntelopeJS/dms=pull/123/head,AntelopeJS/api=my-branch" pnpm dev:preview
```

Preview mode changes no committed file. `antelope.config.ts` loads every npm module from its clone when `ANTELOPE_PREVIEW=1`, which the preview scripts set, and `pnpm-lock.yaml` stays as it is. The link step installs without the lockfile, so the other dependencies of the project resolve to the newest versions their ranges allow. The clones install with `--ignore-scripts` and write their own lockfile, never yours.

To go back to the locked versions, run `pnpm install --frozen-lockfile`. Deleting the cache leaves `node_modules` linked to folders that no longer exist: the next preview start puts the locked install back before it prepares, and `pnpm install --frozen-lockfile` does it for the other scripts.

## Connect your own database

In the assistant's onboarding popup, choose **Start from an existing database** and paste a PostgreSQL, MySQL / MariaDB, MongoDB or RethinkDB connection URL. The URL is saved in this project's `.env`. Access is **Read only** by default: the DMS reads the schema and the rows and writes nothing. Choose **Read and write** only if you want to edit rows from the DMS. After the analysis, untick the tables you don't need, then choose **Generate a first mockup** or **Build directly**. The assistant writes a TypeScript page for each table you keep, in this repository.

Without Docker, use `localhost` as the host of a database on your machine. With Docker, the DMS runs in a container. Use `host.docker.internal` as the host to reach a database on your machine. To reach a database in another container, put it on the same Compose network and use its service name.

## Build pages

Pages start as a mockup. Describe what you need to the assistant, or choose **Start from scratch** in the onboarding popup, and the assistant drafts a mockup of real DMS blocks. The mockup has two modes:

- **Comment** mode. Click a block to leave a note on it for the assistant.
- **Edit** mode. Add blocks from the catalog, move, duplicate, delete, and restyle them, and edit texts and pages in place.

When the mockup is right, press **Build it**. The assistant writes the pages as TypeScript in this repository, which you can edit and commit.

## Design system

`design/` holds the project's design system: the brand name and logos, the palette of each color role, the fonts, the brand vision, and the design tokens. It overrides the DMS design system and holds only the values that differ from it. `design/theme.json` is empty, so the dashboard shows the DMS defaults.

Ask the assistant for your colors, logo, or fonts. It changes `design/` through the DMS design tools, and the dashboard uses the new values. Commit `design/` with your pages. [Theming and branding](https://dms.antelopejs.com/docs/extending-the-dashboard/theming-and-branding) describes the files.

## AI assistant

The assistant in the dashboard runs a coding agent in this project's folder, Claude Code or Codex, on your own subscription. You set it up in the dashboard. After you create the administrator account, the assistant's onboarding opens on its own. It finds a Claude Code login you already have, or walks you through signing in to Claude or Codex, in Docker too. Reopen it from the assistant widget at the bottom left. Its settings are under **Modules** > **Assistant**. To have Claude Code or Codex work on this repository's code instead, see [Coding agents](#coding-agents).

To skip that step in Docker or CI, set `CLAUDE_CODE_OAUTH_TOKEN` to the output of `claude setup-token` in the backend's environment. With Docker Compose, put `CLAUDE_CODE_OAUTH_TOKEN=<the output of claude setup-token>` in a `.env` file next to `compose.yaml`.

The first start in development also writes `.mcp.json` and `.codex/config.toml`, so Claude Code and Codex sessions you open in the project reach the same DMS tools. Commit both files. They hold only a relative path to a launcher under `node_modules`, with no machine path and no secret. [MCP server](https://dms.antelopejs.com/docs/ai-and-claude-code/mcp-server) explains them.

## Environment

For optional overrides, create a git-ignored `.env` at the repository root.
The default development workflow does not need one. Two processes read it.

- The **backend** (`pnpm dev`) only reads the variables mapped in the
  `envOverrides` block of `antelope.config.ts`.
- The **frontend loader** (`ajs dms`, from
  [`@antelopejs/dms-frontend`](https://github.com/AntelopeJS/dms-frontend))
  reads the `DMS_*` loader variables below.

| Variable                                               | Read by          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                   | Needed locally                                              |
| ------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `DMS_API_BASE_URL`                                     | loader           | Backend URL the frontend server talks to. Discovered automatically in dev, required by `ajs dms start`.                                                                                                                                                                                                                                                                                                                                   | no                                                          |
| `DMS_SESSION_SECRET`                                   | loader           | Key encrypting the session cookie, **at least 32 characters** (`openssl rand -hex 32`). Ephemeral in dev, explicit for build and start.                                                                                                                                                                                                                                                                                                   | no                                                          |
| `DMS_CLIENT_BASE_URL`                                  | backend + loader | The dashboard's origin, such as `https://dashboard.example.com`. The DMS derives from it the base of e-mail links and redirects, an origin the API's CORS lets in, and the host payment redirects return to. `http://localhost:3001` in development. **Required** with `-e production`, where the DMS refuses to start without it or with a value that is not an http(s) origin.                                                          | production only                                             |
| `DMS_COOKIE_SECURE`                                    | loader           | `Secure` flag on the dashboard cookies. Defaults to `false` for `ajs dms dev`, `true` for `ajs dms start`.                                                                                                                                                                                                                                                                                                                                | no                                                          |
| `DMS_HTML_RENDER_SECRET`                               | backend + loader | Secret the backend signs its HTML render calls to the frontend with. The loader receives it in the manifest, so set it on the frontend only to override. `dev` in development. **Required** with `-e production`, where the DMS refuses to start without it or with `dev`.                                                                                                                                                                | production only                                             |
| `DMS_OAUTH_RELAY_SECRET`                               | loader           | Tells the backend that a call comes from the frontend server. Set it with `ajs dms start`, even without a login provider: otherwise changing a password or signing out other sessions signs the user out, and provider sign-in is refused. Derive it from the backend's `JWT_SECRET`: `printf %s oauth-relay \| openssl dgst -sha256 -hmac "$JWT_SECRET" -r \| cut -d' ' -f1`. In development the manifest carries it.                    | no                                                          |
| `DMS_CLIENT_IP_HEADER`                                 | backend + loader | Header carrying the client address, which only the platform's gateway may set (AntelopeJS Cloud sets `X-Client-IP`). Read for the sign-in throttle and the recorded IP. An absent or invalid value falls back to the socket address, never `X-Forwarded-For`.                                                                                                                                                                             | no                                                          |
| `DMS_TRUSTED_PROXY_HOPS`                               | loader           | Trusted reverse-proxy hops for `x-forwarded-*`, for self-hosting behind your own proxies. `0` by default. Not needed on AntelopeJS Cloud, which sets `DMS_CLIENT_IP_HEADER`.                                                                                                                                                                                                                                                              | no                                                          |
| `DMS_COUNTRY_HEADER`                                   | loader           | Header in which a trusted proxy sets the visitor's country, relayed to the backend so a sign-in alert compares the country as well as the device. Behind Cloudflare, set `CF-IPCountry`. Read only with `DMS_CLIENT_IP_HEADER` or `DMS_TRUSTED_PROXY_HOPS` set. Unset, the alert compares the device alone.                                                                                                                               | no                                                          |
| `DMS_API_PUBLIC_BASE_URL`                              | backend          | Public origin of the API, base of asset and e-mail links. **Required** for `ajs project start`.                                                                                                                                                                                                                                                                                                                                           | no                                                          |
| `DMS_BOOTSTRAP_SECRET`                                 | backend + loader | Credential gating the frontend manifest (dev) and the frontend's ready report, which tells the backend the module versions it serves. Generated automatically in development. `ajs dms build` needs none.                                                                                                                                                                                                                                 | no                                                          |
| `DATABASE_URL`                                         | backend          | PostgreSQL connection string, database included. On AntelopeJS Cloud, the variable a managed PostgreSQL database publishes.                                                                                                                                                                                                                                                                                                               | no (`postgres://postgres@localhost:5432/template_dms_demo`) |
| `JWT_SECRET`                                           | backend          | Secret signing the dashboard's tokens (`openssl rand -hex 32`). `dev` in development. **Required** with `-e production`, where the DMS refuses to start without it or with `dev`.                                                                                                                                                                                                                                                         | production only                                             |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | backend          | SMTP relay (port 587) the backend sends e-mail through with `-e production`, which has no Ethereal account. `SMTP_HOST` is required there. Credentials and sender are optional.                                                                                                                                                                                                                                                           | production only                                             |
| `FILE_STORAGE_PATH`                                    | backend          | Directory uploaded files are stored in. Defaults to `.antelope/file-storage` in the project. Point it at a writable volume where the project directory is read-only, such as a container. Files outside a persistent volume are lost when the container restarts. **Required on AntelopeJS Cloud**, set to the mount path of the backend service's volume. See [Uploaded files on AntelopeJS Cloud](#uploaded-files-on-antelopejs-cloud). | on AntelopeJS Cloud                                         |
| `STRIPE_SECRET_KEY`                                    | backend          | Stripe secret key.                                                                                                                                                                                                                                                                                                                                                                                                                        | no                                                          |
| `STRIPE_PUBLISHABLE_KEY`                               | backend          | Stripe publishable key.                                                                                                                                                                                                                                                                                                                                                                                                                   | no                                                          |
| `STRIPE_WEBHOOK_SECRET`                                | backend          | Stripe webhook signing secret.                                                                                                                                                                                                                                                                                                                                                                                                            | no                                                          |
| `ANTELOPE_CLOUD_SECRET_KEY`                            | backend          | Secret, at least 32 characters, that encrypts the AntelopeJS Cloud token `dms-antelope-cloud` stores. Unset, the module stays off: set it only where you publish from, never on a deployed service.                                                                                                                                                                                                                                       | no                                                          |
| `ANTELOPE_CLOUD_API_URL`                               | backend          | AntelopeJS Cloud API the `dms-antelope-cloud` module talks to. `https://api.antelopejs.cloud` by default.                                                                                                                                                                                                                                                                                                                                 | no                                                          |
| `ANTELOPE_CLOUD_TOKEN`, `ANTELOPE_CLOUD_PROJECT_ID`    | backend          | The project token and id an AntelopeJS Cloud development environment gives `dms-antelope-cloud`, which connects it to that project from its first start. Set both or neither.                                                                                                                                                                                                                                                             | no                                                          |

Keep this table and `envOverrides` in sync.

## Configuration notes

- **PostgreSQL.** Set `DATABASE_URL` in `.env`, or adjust the fallback in
  `postgres.config` in `antelope.config.ts`. On AntelopeJS Cloud, add a managed
  PostgreSQL database to the project: the backend reads the `DATABASE_URL` it
  publishes.
- **AntelopeJS Cloud.** `@antelopejs/dms-antelope-cloud` publishes the project
  to AntelopeJS Cloud from the dashboard. It runs only where
  `ANTELOPE_CLOUD_SECRET_KEY` is set, so a deployed instance leaves it out.
- **Media storage.** `file-storage-local` stores development assets under
  `.antelope/file-storage` and removes abandoned staged uploads after 24 hours.
  It does not suit a clustered production deployment. Use
  `@antelopejs/file-storage-s3` with S3 or R2 there.
- **SaaS and Stripe.** The placeholder `STRIPE_*` fallbacks in
  `antelope.config.ts` boot the template and let you browse every page. Real
  keys are only needed to exercise the billing flows of the `dms-saas`
  module.
  They are read from `.env` and mapped through `envOverrides`, and `.env` is
  git-ignored.
- **Frontend builds.** `pnpm frontend:build` (`ajs dms build`) builds the
  production frontend from this project, without the backend. It evaluates
  `antelope.config.ts` with `-e production` and reads the frontend of every
  installed module (run `ajs project build -e production` first). `pnpm
  frontend:start` (`ajs dms start -b <api>`) serves it, computing the modules'
  options again from its own environment. Give it the backend's values for the
  variables `envOverrides` reads (`DMS_API_PUBLIC_BASE_URL`,
  `STRIPE_PUBLISHABLE_KEY`, …), plus `DMS_SESSION_SECRET`,
  `DMS_HTML_RENDER_SECRET` and `DMS_OAUTH_RELAY_SECRET`.
  [`frontend.Dockerfile`](./frontend.Dockerfile) builds it as an image from the
  project root, so the backend and the frontend deploy from the same commit.
- **Module frontends.** Every DMS feature module ships its own frontend module.
  Remove a module block in `antelope.config.ts` to drop the feature and its
  frontend with it.
- **Module versions.** `antelope-lock/` records what each npm module of
  `antelope.config.ts` installs, so a build installs the same versions on any
  day: a range such as `^0.20.0` stays on its recorded release, and a new
  release of a module or of one of its dependencies does not reach the project
  by itself. After you change a module's version in `antelope.config.ts`, run
  `ajs project build` and commit what it writes in `antelope-lock/`.
  `ajs project modules update` moves the modules to their newest releases and
  records their locks; review that diff as a dependency update. AntelopeJS
  Cloud builds a project that commits this folder from its locks only: a
  module without a lock fails the build with the command that records it.

## Uploaded files on AntelopeJS Cloud

`file-storage-local` keeps uploaded files, their metadata and their upload
tokens on the backend's local disk. Without a volume, the backend runs on a
temporary directory. Every file is lost each time the service sleeps,
restarts or is redeployed, and with two replicas an upload lands on one and
its confirmation on the other, so uploads fail with `File not found`. Before
the first upload, **required**:

1. In the console, attach a volume to the backend service (Settings ›
   Volume), mounted at `/data/file-storage`. Attaching it keeps the service at
   one replica. The Free plan allows one volume of 1 GB per workspace, and a
   managed database's volume does not count.
2. Set `FILE_STORAGE_PATH=/data/file-storage` on the backend service.
3. Redeploy the backend.

A deployment that needs several backend replicas uses
`@antelopejs/file-storage-s3` instead. AntelopeJS Cloud's edge also refuses a
request body over 100 MB, so a larger file cannot be uploaded there.

## Coding agents

The DMS and its modules ship their own agent skills (pages and blocks, auth and
permissions, module authoring, dev servers, best practices). The
[AntelopeJS agent skills plugin](https://github.com/AntelopeJS/agent-skills) syncs them into
the project. The skills appear after `pnpm install` (the `@antelopejs/dms`
skills) and the first `pnpm dev` (one skill per `dms-*` module). Start with the
`dms` skill. `AGENTS.md` (which `CLAUDE.md` imports) holds the agent guidance
for this project.

### Skills on install

`pnpm install` runs `agent-skills sync` (the `postinstall` script of
`package.json`, from the `@antelopejs/agent-skills` dev dependency). It links
the skills of the installed packages into `.claude/skills/` for Claude Code and
`.agents/skills/` for Codex, so a fresh clone plus `pnpm install` has `dms`
in both. `pnpm dev` installs the modules, runs `agent-skills sync` again so the
skills of the `dms-*` modules (read from `.antelope/cache`) appear after the
first run, and starts the project even when the sync warns.

### The plugin in `claude`

This repository's `.claude/settings.json` registers the plugin for Claude Code.
Open the project in Claude Code, accept the folder trust dialog, and the plugin is
enabled. `/antelopejs:sync-skills` syncs the skills again, for example in a
project created before the `postinstall` script, and `/antelopejs:skills` lists
them. To install it by hand instead:

```bash
claude plugin marketplace add AntelopeJS/agent-skills
claude plugin install antelopejs@antelopejs
```

### The plugin in `codex`

Install the plugin from your shell (or from `/plugins` in Codex once the
marketplace is added):

```bash
codex plugin marketplace add AntelopeJS/agent-skills
codex plugin add antelopejs@antelopejs
```

Sync the skills into `.agents/skills/` from the project root after installing
or upgrading packages, or when `pnpm dev` has downloaded module skills:

```bash
npx -y github:AntelopeJS/agent-skills sync --target codex
```

## Documentation

- [Quickstart](https://dms.antelopejs.com/docs/getting-started/quickstart):
  run this template and change a first page.
- [Tutorial](https://dms.antelopejs.com/docs/getting-started/tutorial): add a
  CRM to the running project.
- [Pages and components](https://dms.antelopejs.com/docs/building/pages-and-components):
  how backend declarations become screens.
- [Frontend](https://dms.antelopejs.com/docs/frontend/introduction): the `ajs dms` loader
  and its configuration.
- [AntelopeJS framework](https://framework.antelopejs.com/docs/get-started/introduction):
  modules, interfaces and the `ajs` CLI.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Before you open a pull request, run `pnpm run checks`.

The `preview` workflow runs the smoke test on the [preview packages](#preview-mode). It never runs on a pull request, so a skew between two packages' `main` never fails one. Its nightly `schedule` stays idle on this branch: GitHub runs scheduled workflows only from the default branch. Run it by hand with `gh workflow run preview.yml --ref preview`, or locally with `TEMPLATE_TESTS_MODE=preview node --test --test-isolation=none .github/scripts/template/smoke.test.mts`, which needs Docker.

## License

[Apache-2.0](LICENSE)
