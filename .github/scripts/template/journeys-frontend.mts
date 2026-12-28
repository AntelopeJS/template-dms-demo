import {
  equal,
  exitIs,
  freePort,
  has,
  refused,
  sleep,
  type HttpResult,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import {
  alive,
  scaffolded,
  startBackend,
  startDetached,
  stopDetached,
} from "./project.mts";

const DASHBOARD_ATTEMPTS = 240;
const POLL_MS = 1000;

const frontendVerify: Journey = {
  title:
    "`pnpm frontend:verify` builds and type-checks `frontend-vue` against the installed `@antelopejs/dms-frontend` and `@antelopejs/dms`, without a backend",
  entryPoint: "`pnpm frontend:verify` in the scaffolded project",
  withoutDatabase: true,
  async run(context) {
    const project = await scaffolded(context);
    const verify = await context.command(
      "pnpm frontend:verify",
      "pnpm",
      ["frontend:verify"],
      { cwd: project, timeoutMs: 600_000 },
    );
    context.expect(verify.step, [exitIs(verify, 0)]);
  },
};

async function waitForPage(
  context: JourneyContext,
  url: string,
  pid: number,
): Promise<HttpResult> {
  let page = await context.http("the dashboard answers", url);
  for (
    let attempt = 1;
    attempt < DASHBOARD_ATTEMPTS && page.status !== 200 && alive(pid);
    attempt += 1
  ) {
    await sleep(POLL_MS);
    page = await context.http("the dashboard answers", url);
  }
  return page;
}

const dashboardDev: Journey = {
  title:
    "with the backend running, `pnpm frontend:dev` discovers it through `.antelope/dev.json` and serves the onboarding address the backend printed, and proxies the API to it",
  entryPoint:
    "`pnpm dev`, then `pnpm frontend:dev` in a second terminal, then the `/onboarding?token=…` address of the log, as the README's Getting started says",
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project);
    const port = await freePort();
    const dashboard = await startDetached(
      context,
      "pnpm frontend:dev",
      project,
      "pnpm frontend:dev",
      { PORT: String(port) },
    );
    const origin = `http://127.0.0.1:${port}`;
    try {
      const page = await waitForPage(
        context,
        `${origin}/onboarding?token=${backend.setupToken}`,
        dashboard.pid,
      );
      const direct = await context.http(
        "the backend's system state",
        `${backend.api}/api/system-state`,
      );
      const proxied = await context.http(
        "the system state through the dashboard",
        `${origin}/api/system-state`,
      );
      context.expect(proxied.step, [
        equal("the onboarding address answers 200", page.status, 200),
        has("with an HTML page", page.body, /<html/i),
        equal(
          "the dashboard proxies the API to the backend it discovered",
          [proxied.status, proxied.json ?? null],
          [200, direct.json ?? null],
        ),
      ]);
    } finally {
      await stopDetached(context, dashboard, "the dashboard");
      const after = await context.http(
        "the dashboard after the stop",
        `${origin}/`,
      );
      context.expect(after.step, [refused(after)]);
    }
  },
};

export const frontendJourneys = {
  "frontend-verify": frontendVerify,
  "dashboard-dev": dashboardDev,
};
