---
name: verify-template-dms-demo
description: Check a change to the template-dms-demo repo before pushing it. Gives the scoped command for each kind of change (backend, the smoke and deploy template tests, workflows, synced files, dependencies) and names what CI and the merge queue run instead. Use before you commit or push here.
---

# Verify a template-dms-demo change

CI and the merge queue run everything. You run the scoped command for each kind of change your diff touches, then read CI's result on the pull request. This repo is a DMS template: CI scaffolds a project from it and drives it through the smoke and deploy template tests, so no step here launches or clicks through the app.

## Setup

Once per checkout: Node from `.nvmrc` (24), pnpm from `packageManager` through corepack, then:

```sh
pnpm install --frozen-lockfile
```

## What to run for your change

| Change | Command |
| --- | --- |
| `src/` | `pnpm run typecheck` and `pnpm run build` |
| `docker/` | `pnpm test`, which builds and runs `docker/*.test.mjs`; then `pnpm run typecheck`, which checks the scripts |
| Any TypeScript file | `pnpm exec oxlint <files>` and `pnpm exec oxfmt --check <files>` |
| Template tests or harness in `.github/scripts/template/` | `pnpm exec tsc -p .github/scripts/template`; for `shards.mts`, `node --test .github/scripts/template/shards.test.mts`; for a journey, run that one journey as in Services |
| `antelope.config.ts`, `antelope-lock/` | the `deploy › locked-build` journey: `node --test --test-isolation=none --test-name-pattern=locked-build .github/scripts/template/deploy.test.mts` |
| `frontend.Dockerfile` | the `deploy › frontend-image` journey, run the same way with `--test-name-pattern=frontend-image` |
| `README.md`, `AGENTS.md`, `package.json` scripts | `pnpm exec oxfmt --check <file>`; the `smoke › scaffold-checks` journey runs `pnpm run checks` on a fresh scaffold |
| `ci.yml`, `AGENTS.md` Guardrails, `oxlint.config.ts`, `oxfmt.config.ts`, `guardrails.suppressions.json` | `pnpm run sync:check`. `@antelopejs/tooling-configs` writes these: run `pnpm run sync`, never edit them by hand |
| `module-locks.yml` | `pnpm exec oxfmt --check <file>`; CI runs the workflow itself |
| `package.json` dependencies, `pnpm-lock.yaml`, an import | `pnpm run knip` |
| `scripts/preview*`, preview mode in `.github/scripts/template/` | `pnpm test` for the unit tests, then `TEMPLATE_TESTS_MODE=preview node --test --test-isolation=none .github/scripts/template/smoke.test.mts`, which builds the GitHub `main` of every runtime package and takes minutes on a cold cache |
| A new journey | add its recorded seconds to `JOURNEY_SECONDS` in `shards.mts`, then `node --test .github/scripts/template/shards.test.mts` |

`pnpm run checks`, `pnpm test` and `pnpm build` run whole suites: leave them to CI, apart from the `pnpm test` row above.

## Services

The backend build and the Docker script tests need none. For the template journeys, `.github/scripts/template/run.mts` starts one container of the PostgreSQL image `compose.yaml` names per `node --test` process. The journeys of that process share it, and it is removed when the process ends, so they need only a running Docker daemon (`docker ps`). Run one journey by its id:

```sh
pnpm exec tsc -p .github/scripts/template
node --test --test-isolation=none --test-name-pattern=<id> .github/scripts/template/<feature>.test.mts
```

The ids and their recorded seconds are the keys of `JOURNEY_SECONDS` in `.github/scripts/template/shards.mts`, keyed `<feature> › <id>`; the seconds say how long each takes on a CI runner. The features are `smoke` and `deploy`.

## Left to CI

Read these jobs' results on the pull request. Rerun only the scoped command of a failing one to reproduce it.

- `ci / checks` (`.github/workflows/ci.yml`, shared `ci-node.yml@v2`): `pnpm run checks` (typecheck, lint, format, knip, tests, size, ratchet, suppressions, sync) on every tier, `pnpm test` in its Test job, and `pnpm build` with the harness typecheck in the Extra jobs.
- `ci / Extra .nvmrc 1/2` and `2/2`: the smoke and deploy tests, split by recorded time, on every Linux pull request, in the merge queue and nightly.
- Windows legs: the nightly run of `ci.yml`.
- `verdict`: fails when `ci`, `renovate-sync` or `module-locks` failed.
- `module locks` (`.github/workflows/module-locks.yml`): daily, opens the lock refresh pull request.

## Done

The change is checked when every row its diff touches passed, with the command and its output shown in your report. A row you could not run, such as a journey without Docker, says why.
