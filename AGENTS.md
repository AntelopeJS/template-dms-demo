# AntelopeJS DMS project

This project is built on the AntelopeJS DMS (dashboard management system). The
deep, product-specific guidance is NOT in this repo: it ships as skills inside
the DMS packages themselves.

Bootstrap: see Getting started in `README.md` (`pnpm install`, then
`pnpm exec ajs project modules install`, then `pnpm dev`).

Agent skills: `pnpm install` runs `agent-skills sync` (the `postinstall`
script), which links the skills of the installed packages into
`.claude/skills/` for Claude Code and `.agents/skills/` for Codex. The `dms-*`
modules' skills appear after the first `pnpm dev`, which installs the modules
into `.antelope/cache` and runs `agent-skills sync` again before it starts (a
sync warning never stops it). In a project created before this, run
`/antelopejs:sync-skills` in Claude Code, or
`npx -y github:AntelopeJS/agent-skills sync --target codex` in Codex; restart
the agent if a skill does not appear.

- Start with the `dms` skill for the mental model and its routing, and follow
  `dms-best-practices` when building pages and blocks. `dms-project` runs the
  dev servers, and `dms-frontend` covers the `ajs dms` CLI.

The backend lives in `src/`. `design/` holds the dashboard's design system
overrides, which the assistant and the `design_*` tools change.

## Checks

- `pnpm run checks` runs typecheck, lint, format, knip, `pnpm test`, size,
  suppressions and sync, and prints only what failed. `pnpm typecheck`
  typechecks `src/`, the configs and the scripts under `docker/`. `pnpm lint`
  runs oxlint, the design lint of `frontend-vue/` (it matches nothing until
  you add a frontend layer) and the check that no ESLint suppression file
  exists. `pnpm test` builds the backend and runs `docker/*.test.mjs`.
- `checks` does not run the smoke and deploy template tests in
  `.github/scripts/template/`, which scaffold a project from this repository
  and need Docker. CI runs them on every pull request. Run one when your change
  touches what it covers; the `verify-template-dms-demo` skill lists which.
- `guardrails.suppressions.json` caps the lint directives, `@ts-expect-error`
  and `SAFETY:` comments; its numbers only go down. Fix the code rather than
  add a suppression.
- `pnpm run checks` needs a git repository. `ajs project init` creates one
  unless you pass `--no-git-init`; then run `git init` first.
- Preview mode (`pnpm start:preview`, `pnpm dev:preview`, `scripts/preview.mts`) runs the demo on the GitHub `main` of each runtime package and changes no committed file. Test it with `TEMPLATE_TESTS_MODE=preview node --test --test-isolation=none .github/scripts/template/smoke.test.mts`; the README's Preview mode section describes it.

<!-- antelopejs-guardrails:start -->
<!-- Managed by @antelopejs/tooling-configs. `antelopejs-sync` rewrites everything between these markers; write repository-specific guidance outside them. -->

## Guardrails

Lint with `oxlint` and format with `oxfmt`; both read the configs at the repository root. Fix every finding: no rule warns.

### Comments

Say it in code: a constraint in a type, a lint rule or a test, a public item's contract in TSDoc. Other comments are lint directives naming their rules, `@ts-expect-error <reason>`, `SAFETY: <reason>` above a type assertion, and license or tool directives. A reason states what the code does now.

### Tests

Each test names the wrong implementation it fails on, or is deleted. Drive behaviour through the public interface. An invariant over many files is a lint rule.

### Review

No tool checks these:

- A type guard checks the nested elements and values it claims.
- A no-upward import rule rejects same-tier peers; probe it with an import.
- A finding only an evasion or a patched internal can trigger goes under Attention and never blocks.

<!-- antelopejs-guardrails:end -->
