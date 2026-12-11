import { exitIs, interrupted, refused, type Journey } from "./harness.mts";
import { scaffolded, startBackend } from "./project.mts";

const scaffoldDev: Journey = {
  title:
    "a project scaffolded from the template installs, starts with `ajs project dev --watch` against the run's PostgreSQL until it prints the onboarding address, and Ctrl+C exits 130 and frees the API port (the pack's `scaffold-dev` with `DATABASE_URL` set, which a DMS needs)",
  entryPoint:
    '`ajs project init --template "DMS Demo"`, `pnpm install`, then `ajs project dev --watch` (what `pnpm dev` runs) with `DATABASE_URL` set as the README\'s optional `.env` does',
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project);
    const stopped = await context.stop("Ctrl+C", backend.app);
    const after = await context.http(
      "the API after Ctrl+C",
      `${backend.api}/api/system-state`,
    );
    context.expect(stopped.step, [interrupted(stopped), refused(after)]);
  },
};

const scaffoldChecks: Journey = {
  title: "a project scaffolded from the template passes its own checks",
  entryPoint:
    '`ajs project init --template "DMS Demo"`, `pnpm install`, then `pnpm run checks`',
  async run(context) {
    const project = await scaffolded(context);
    const checks = await context.command(
      "pnpm run checks",
      "pnpm",
      ["run", "checks"],
      { cwd: project },
    );
    context.expect(checks.step, [exitIs(checks, 0)]);
  },
};

export const smokeJourneys = {
  "scaffold-dev": scaffoldDev,
  "scaffold-checks": scaffoldChecks,
};
