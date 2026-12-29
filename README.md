# `template-dms-demo`

<div align="center">
<a href="https://discord.gg/g4pFt6eXqu"><img src="https://img.shields.io/badge/Discord-18181B?logo=discord&style=for-the-badge&color=000000" alt="Discord" data-illustration></a>
<a href="https://dms.antelopejs.com/docs/getting-started/quickstart"><img src="https://img.shields.io/badge/Docs-18181B?style=for-the-badge&color=000000" alt="Documentation" data-illustration></a>
</div>

A ready-to-run [AntelopeJS DMS](https://dms.antelopejs.com) project with every
DMS feature module and Helio, a complete demo business app, translated in
English and French.

- **Home**: an editorial presentation of the demo (a hero and long-form
  Markdown sections, two Vue components of this template, texts per language
  in `content/home/`).
- **Helio**: the back-office of a fictional solar installer (sales pipeline,
  quotes, customers, catalog, projects, live service desk, team, invoices, live
  fleet monitoring, settings and dashboard), made only of generic DMS blocks
  declared on the backend, with no line of Vue.
- Every `dms-*` feature module installed from npm and configured in
  `antelope.config.ts`, ready to remove one by one.

## What you get

The DMS feature modules are all installed from npm (see
[`antelope.config.ts`](./antelope.config.ts)):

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

Supporting infrastructure modules (PostgreSQL, API server, auth, file storage,
mailer, …) are configured in the same file.

The Media module adds a Finder-style asset library with folders, ACLs, direct
uploads and image derivatives. The company logo of Helio's settings is an
`AssetType` field bound to an automatically provisioned **Logo de l'entreprise**
folder, whose permissions are derived from the settings page.

The local module lives in [`src/`](./src):

- `src/index.ts` is the module lifecycle entry point. It also registers the
  local frontend module through `AddFrontendModule`.
- `src/home.ts` is the `home` page, with a hero (`CustomComponent("DemoHomeHero")`),
  a `StatGroup` of figures about Helio counted at runtime, the story in
  long-form sections (`CustomComponent("DemoHomeProse")`, each reading the
  Markdown of `content/home/` in the reader's language from the page's
  `sections/:id` route) and a `NavCardGrid` of links.
- `src/helio/` is **Helio**, its own sidebar section, with one folder per domain
  (`crm`, `sales`, `catalog`, `projects`, `service`, `team`, `finance`,
  `monitoring`, `settings`, `dashboard`), each holding its tables and
  sample rows, its data controllers under `/api/helio/*` and its pages. Every
  page is a `PageController` of generic blocks (`TableView` with kanban,
  cards and grouped displays, `Form`, `Tab`, `KpiCard`, `ChartCard`,
  `StatGroup`, `NavCardGrid`, `Meter`, …). The service desk and fleet
  monitoring are live pages fed by small simulators, which serve the
  workspaces used in the past ten minutes: the publisher's and the 20 others
  used last.
  Set `HELIO_SIMULATORS=off` in the environment (or `.env`) before `pnpm dev`
  to stop them.
- Every Helio table lives in the DMS's tenant schema, so each workspace has its
  own data. A data controller binds its model with `WorkspaceModel`, a page or
  route gets its workspace's id from `WorkspaceId`
  (`src/helio/shared/workspace.ts`) and reads through
  `GetModel(Model, tenantId)`. The first request of a workspace writes its own
  sample data, about 1,600 rows with dates relative to now
  (`src/helio/platform/workspace-data.ts`). Deleting a workspace deletes them,
  and the workspace export holds them.
- No two workspaces share the `_id` of a Helio row, because a database such as
  MongoDB may keep all their rows in one collection. Build an id the code
  chooses with `rowId` (`src/helio/shared/row-id.ts`): the publisher's workspace
  has `cust-001`, any other one `<workspace>_cust-001`.
- `src/helio/platform/` holds Helio's data in the other modules, namely the
  SaaS sample, e-mails, media library and public website. It is written once,
  when the DMS creates its `default` tenant on an empty database
  (`Hook.TENANT_BEING_PROVISIONED`, see `provisioning.ts`), and belongs to the
  tenant from then on. A later start writes none of it again. To get the demo
  data back, start against an empty database. The automation procedures and
  the monitoring webhook work on that workspace only, but for the reminders of
  overdue invoices: they go out in every workspace a member opened, by its own
  settings, and tell its own owners.
- Unique indexes give each invoice, quote and ticket of a workspace its own
  number, however many servers share the database. A database that already holds
  a number twice keeps both rows, but PostgreSQL then builds neither that index
  nor the new ones after it: each start logs `Building the indexes of schema
  'dms-tenant' failed` until you change one of the two numbers. This query lists
  them:

  ```sql
  select 'invoice' as kind, _instance, number, count(*)
  from "dms-tenant".helio_invoices group by _instance, number having count(*) > 1
  union all
  select 'quote', _instance, number, count(*)
  from "dms-tenant".helio_quotes group by _instance, number having count(*) > 1
  union all
  select 'ticket', _instance, number, count(*)
  from "dms-tenant".helio_tickets
  where number is not null group by _instance, number having count(*) > 1;
  ```

- A database written before each workspace had its own data keeps the old shared
  rows in the PostgreSQL schema `template-dms-demo`. Nothing reads them, and
  every workspace starts again from the sample data. Drop that schema once you
  have taken what you need from it.

## Prerequisites

- **Node.js**, in the version pinned in [`.nvmrc`](./.nvmrc).
- **corepack**, or the pnpm version that `packageManager` in `package.json`
  pins, on your `PATH`. The AntelopeJS CLI shells out to a bare `pnpm` when it
  installs and builds modules, so run `corepack enable` once (corepack ships
  with Node) or install that pnpm version globally. A different major of pnpm
  on the `PATH` is what usually breaks `pnpm exec ajs project modules install`.
- A running PostgreSQL server
  (`postgres://postgres@localhost:5432/template_dms_demo` by default,
  see `DATABASE_URL` in [Environment](#environment)). With Docker,
  `docker compose up -d` starts the one [`compose.yaml`](./compose.yaml)
  declares.

## Getting started

Run `npx @antelopejs/core project init my-app` and select **DMS Demo**, or
create the project without prompts:

```bash
npx @antelopejs/core project init my-app --template dms-demo --yes
cd my-app
docker compose up -d
pnpm dev
```

The CLI installs both workspace packages with pnpm and preserves
`antelope.config.ts`, including its module configuration and template name.
No setup script or `.env` is required for development. `docker compose up -d`
starts PostgreSQL on `localhost:5432` with the `template_dms_demo` database
and keeps its data in a named volume. It listens on `127.0.0.1` only and
accepts the `postgres` user without a password, for local development. To use another server or database, set
`DATABASE_URL` in an optional `.env`. The backend does not create the database:
create it first, for example with `createdb`.
The frontend discovers the backend and generates an ephemeral session secret.
Restarting the frontend can invalidate sessions.

`pnpm dev` runs `ajs project modules install && agent-skills sync || echo skill sync skipped && ajs project run -w`,
which installs every module declared in `antelope.config.ts`, syncs the skills of
the installed packages, builds the local module, and starts the DMS backend on
`http://localhost:5010` (or the next free port, see `.antelope/dev.json`).
Modules reference the API origin through the variables `@antelopejs/api`
publishes (`${@api.API_LOCAL_BASE_URL}`, `${@api.API_PUBLIC_BASE_URL}`).

In a second terminal, start the dashboard frontend:

```bash
pnpm frontend:dev
```

`ajs dms dev` discovers the running backend through `.antelope/dev.json` (which
holds only the backend's pid, start time and listening endpoints), reads its
per-boot bootstrap credential from `.antelope/dms-dev.json`, and serves the
dashboard on `http://localhost:3001`. Both files are rewritten on every boot.

`ajs dms dev` listens on `127.0.0.1` only, so the dev server (and the module
sources it serves) is not reachable from another machine. To open the dashboard
from elsewhere, such as a container, a VM or a phone on the same network, set
`HOST`:

```bash
HOST=0.0.0.0 pnpm frontend:dev
```

`ajs dms start`, the production server, defaults
`DMS_COOKIE_SECURE` to `true`, so the browser drops the session cookie and every
login silently fails when you test a production build over plain `http://`. Set
`DMS_COOKIE_SECURE=false` in `.env` for such a run, and leave it unset (or
`true`) behind real TLS.

### Create the administrator on the first run

**There are no default credentials.** A fresh instance has no account at all.
At start, the backend prints the address of `/onboarding`, the first-run wizard
that creates the first administrator, in the `pnpm dev` terminal:

```
[DMS] No owner exists yet. To create it, open http://localhost:3001/onboarding?token=...
```

Open that address. The wizard reads the setup token from it. If you set
`DMS_SETUP_TOKEN`, the log shows `<DMS_SETUP_TOKEN>` in place of the token, and
you use your own value.

With `-e production` the log never prints the token, so set `DMS_SETUP_TOKEN`
(at least 16 characters, such as `openssl rand -hex 16`) before the first start
and open the address with that value.

The password you choose there, like every password in the DMS, must be 8 to 128
characters long (`packages/interface-dms/src/auth/password.ts` in
[`AntelopeJS/dms`](https://github.com/AntelopeJS/dms)). It needs at least one
uppercase letter, one digit and one special character, which is any character
that is neither a letter nor a digit (`#`, `-` and a space count), and it
cannot contain a control character such as a tab. See
[Authentication](https://dms.antelopejs.com/docs/auth-and-tenancy/authentication)
for the rest of the auth system.

Once the wizard has run, the instance stops redirecting to `/onboarding` and
later sign-ins go through **`/auth`**, the login screen (there is no `/login`
route). `/auth/forgot`, `/auth/recover`, `/auth/2fa` and the other auth screens
live under the same prefix.

## The assistant

The assistant in the dashboard runs a coding agent in this project's folder, Claude Code or Codex, on your own subscription. You set it up in the dashboard. After you create the administrator account, the assistant's onboarding opens on its own. It finds a Claude Code login you already have, or walks you through signing in to Claude or Codex, in Docker too. Reopen it from the assistant widget at the bottom left. Its settings are under **Modules** > **Assistant**. To have Claude Code or Codex work on this repository's code instead, see [Coding agents](#coding-agents).

To skip that step in Docker or CI, set `CLAUDE_CODE_OAUTH_TOKEN` to the output of `claude setup-token` in the backend's environment.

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
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | backend          | SMTP relay (port 587) the backend sends e-mail through with `-e production`, which has no Ethereal account. `SMTP_HOST` and `SMTP_FROM` are required there. Credentials are optional.                                                                                                                                                                                                                                                     | production only                                             |
| `HELIO_NOW`                                            | backend          | An ISO 8601 instant, such as `2026-06-15T09:00:00Z`. Helio's fixtures, seeds and pages treat it as now, and the seeded API key, revision ids and workspace install dates follow it, so two runs on an empty database write the same Helio data. Timers, throttles and the simulators keep the real clock.                                                                                                                                 | no (real time)                                              |
| `HELIO_SIMULATORS`                                     | backend          | `off` stops the service desk and fleet monitoring simulators.                                                                                                                                                                                                                                                                                                                                                                             | no                                                          |
| `HELIO_MONITORING_WEBHOOK_SECRET`                      | backend          | Secret the monitoring platform sends in the `x-webhook-secret` header to open tickets, at least 16 characters without spaces. Read when the procedure is first created. Unset, the procedure is created disabled: to turn it on later, set the secret of its webhook trigger and enable it.                                                                                                                                               | no                                                          |
| `FILE_STORAGE_PATH`                                    | backend          | Directory uploaded files are stored in. Defaults to `.antelope/file-storage` in the project. Point it at a writable volume where the project directory is read-only, such as a container. Files outside a persistent volume are lost when the container restarts. **Required on AntelopeJS Cloud**, set to the mount path of the backend service's volume. See [Uploaded files on AntelopeJS Cloud](#uploaded-files-on-antelopejs-cloud). | on AntelopeJS Cloud                                         |
| `STRIPE_SECRET_KEY`                                    | backend          | Stripe secret key.                                                                                                                                                                                                                                                                                                                                                                                                                        | no                                                          |
| `STRIPE_PUBLISHABLE_KEY`                               | backend          | Stripe publishable key.                                                                                                                                                                                                                                                                                                                                                                                                                   | no                                                          |
| `STRIPE_WEBHOOK_SECRET`                                | backend          | Stripe webhook signing secret.                                                                                                                                                                                                                                                                                                                                                                                                            | no                                                          |
| `ANTELOPE_CLOUD_SECRET_KEY`                            | backend          | Secret, at least 32 characters, that encrypts the AntelopeJS Cloud token `dms-antelope-cloud` stores. Unset, the module stays off: set it only where you publish from, never on a deployed service.                                                                                                                                                                                                                                       | no                                                          |
| `ANTELOPE_CLOUD_API_URL`                               | backend          | AntelopeJS Cloud API the `dms-antelope-cloud` module talks to. `https://api.antelopejs.cloud` by default.                                                                                                                                                                                                                                                                                                                                 | no                                                          |
| `ANTELOPE_CLOUD_TOKEN`, `ANTELOPE_CLOUD_PROJECT_ID`    | backend          | The project token and id an AntelopeJS Cloud development environment gives `dms-antelope-cloud`, which connects it to that project from its first start. Set both or neither.                                                                                                                                                                                                                                                             | no                                                          |

Keep this table and `envOverrides` in sync.

## Capture state for documentation

`pnpm run capture:start` builds the backend, then starts it and the dashboard with `HELIO_NOW=2026-06-15T09:00:00Z` (override it with the variable), `HELIO_SIMULATORS=off`, `TZ=UTC`, `DMS_SETUP_TOKEN=helio-capture-setup-token` (the token the onboarding asks for on its owner step; an empty variable counts as unset) and `HELIO_API_HOST=127.0.0.1` (the backend listens on the loopback address only, because the token is public; set the variable to listen elsewhere), so the screens show the same data on every run. The backend also runs on a clock fixed at `HELIO_NOW` (a `node --require` preload, `src/capture-clock.ts`). Every `new Date()` and `Date.now()` in it and in its modules answers that instant and does not advance, so the stamps the DMS modules write are the same on every run. The dashboard's server runs on the same fixed clock, and the browser keeps the real one. If either process stops before the start finishes, the script stops both process trees (the backend, its sidecars) and exits with 1. It prints `ready <url>` once the dashboard answers and the backend has logged that Helio's default-tenant provisioning (the SaaS showcase, the e-mails, the media library and the marketing history import) is done, which can take minutes; it stops both processes and exits with 1 when a provisioning step fails. It writes the logs of both processes to `.antelope/capture/`. Set `PORT` to serve the dashboard on another port than `3001`. The script reads `DATABASE_URL` like any start. Point it at an empty database. `antelopejs-capture` from `@antelopejs/tooling-configs` runs it.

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
- **Module frontends.** Every DMS feature module ships its own frontend module
  through `AddFrontendModule`. Remove a module block in `antelope.config.ts` to
  drop the feature and its frontend with it.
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

## The frontend

The dashboard frontend is a Vue, Vite and Inertia application generated by the
[`@antelopejs/dms-frontend`](https://github.com/AntelopeJS/dms-frontend)
loader, run through `ajs dms`. It is not part of this repository. In
development the loader reads the running backend's manifest. A production build
reads this project instead, meaning `antelope.config.ts` and, for each module,
the `frontendModule(config)` function its package declares as `dmsFrontend`,
the same one the backend passes to `AddFrontendModule`. Either way it materializes
every module's `frontend-vue` directory into a generated workspace, and builds
or serves it. This template's own module declares
[`src/frontend-module.ts`](./src/frontend-module.ts).

[`frontend-vue/`](./frontend-vue) is this template's own frontend module. Its
`dms.frontend.ts` entry registers every component under `app/components/` as
`Demo<Name>`, which is how the backend references one through
`CustomComponent("Demo<Name>")`. Helio ships none, since its screens are all
DMS blocks. The home page's hero and long-form sections are
the template's own (`HomeHero.vue`, `HomeProse.vue`). `HomeProse` reads Markdown
with `marked` and draws it as Vue nodes. Raw HTML is dropped, and only
`http(s)`, `mailto:`, `tel:`, paths and anchors become links (`app/prose/`). The module ships the `i18n/locales/*.json` catalogs (`demo-*`
for the home page, `helio-*` per Helio domain), merged into the dashboard's.

It is a workspace package with its own ESLint and Vitest setup; the root
oxfmt formats it and the root oxlint lints its TypeScript. The root
`pnpm install` installs both packages. Each package keeps its own lockfile to
preserve its dependency resolution. Run frontend checks separately (`lint`
first writes the types its type-aware rules read, with `ajs dms prepare-types`,
and typechecks the package and its tests with `tsc`):

```bash
pnpm --dir frontend-vue lint
pnpm --dir frontend-vue test
```

Both packages declare TypeScript 6 as `typescript`, the version
`@antelopejs/dms` and `typescript-eslint` accept. The backend compiles with
TypeScript 7 through `antelopejs-tsc` from `@antelopejs/tooling-configs`:
`pnpm build`, `pnpm typecheck` and the reload of `pnpm dev` run it.

### Verifying the frontend source

`pnpm frontend:verify` builds and type-checks `frontend-vue` against the
installed `@antelopejs/dms-frontend` release, without starting a backend:

```bash
pnpm frontend:verify
```

It runs `ajs dms verify-source`, which verifies `./frontend-vue` on top of the
DMS core layer, the `frontend-vue` directory of the `@antelopejs/dms` package
installed in `node_modules`. That is why `@antelopejs/dms` is a development
dependency here, in the same range as the backend module in
`antelope.config.ts`. Keep the two in step.

`frontend-vue/package.json` declares the `@antelopejs/dms-frontend` releases it
supports under `engines`, and the loader refuses a release outside that range.

## Translations

Every backend-declared text (page names, descriptions, form labels, card
titles, column headers, select items…) uses the `$key` convention. A string
starting with `$` is resolved against the i18n catalogs by the frontend
(`processI18n`). Add or edit keys in
`frontend-vue/i18n/locales/demo-en-GB.json` and `demo-fr-FR.json` (Home), or in the `helio-*-en-GB.json` / `helio-*-fr-FR.json` pairs (one
per Helio domain, merged by the loader). `pnpm lint` checks that both
catalogs cover every key the backend emits.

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

See [CONTRIBUTING.md](./CONTRIBUTING.md). Before you open a pull request, run
`pnpm run checks`.

### The `next` preview canary

The `next canary` workflow runs this demo on the `next` preview of every
`@antelopejs` package it depends on, so a break between packages shows up
before anything is released. It runs every night, on demand and on a pull
request that changes it, and only in `AntelopeJS/template-dms-demo`: a project
created from the template never runs it.

It points each package in `package.json` and `antelope.config.ts` at its
`next` dist-tag, without committing the change. A package keeps its stable
range when it has no `next` tag, when its `next` is not ahead of `latest`, or
when npm cannot install its preview.
It then builds the demo, boots it through the `smoke` journeys
(`.github/scripts/template/smoke.test.mts`), and runs `pnpm run checks`. The run fails when a check fails or the
demo does not boot. Its summary lists the exact preview version of each package,
and why each other package stayed stable.

The `/work` orchestrator starts it and reads the result with `gh`:

```bash
gh workflow run next-canary.yml --repo AntelopeJS/template-dms-demo --ref main
run=$(gh run list --repo AntelopeJS/template-dms-demo --workflow next-canary.yml \
  --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$run" --repo AntelopeJS/template-dms-demo --exit-status
gh run view "$run" --repo AntelopeJS/template-dms-demo --json conclusion --jq .conclusion
```

`success` means the demo builds, passes its checks and boots on the previews.
`failure` means it does not, and `gh run view "$run" --log-failed` shows the
step that broke. The run's summary page lists the versions it used, and so
does the log of its first step:

```bash
gh run view "$run" --repo AntelopeJS/template-dms-demo --log | grep '| `@antelopejs/'
```

## License

[Apache-2.0](./LICENSE)
