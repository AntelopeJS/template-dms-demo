import {
  equal,
  outputOf,
  sleep,
  type App,
  type JourneyContext,
} from "./harness.mts";
import { DATABASE, query, startBackend, type Backend } from "./project.mts";

const PROVISIONING = `coalesce((select case when "provisioningPending" is true then 'pending' else 'done' end from "dms-core".tenants where _id = 'default'), 'absent')`;
/** What the DMS logs when an attempt to provision its default tenant ended with a hook, Helio's included, rejecting: the tenant stays pending until the next start. */
const PROVISIONING_FAILED =
  /^.*Default tenant 'default' provisioning failed.*$/m;
const REMINDERS = `exists(select from dms_automation.procedure_runs where "procedureId" = 'helio.overdue-invoice-reminders' and status = 'ok')`;
/** Ends the wait on a first run of the reminders that never succeeds. */
const REMINDERS_TIMEOUT_MS = 60_000;
const POLL_MS = 1000;
/** Ends the wait on a backend that neither finishes nor fails its provisioning: far beyond the minutes Helio's history imports take on a CI runner. */
const HANG_MS = 900_000;

/**
 * Waits for the first run of the overdue reminders, which the onboarding starts. It serves every workspace opened by then, and an invoice it
 * reminds takes no other reminder for a minute.
 */
export async function firstReminders(context: JourneyContext): Promise<void> {
  const name = "psql looks for a run of the overdue reminders";
  const deadline = Date.now() + REMINDERS_TIMEOUT_MS;
  let ran = await query(context, name, REMINDERS);
  while (ran.value !== true && Date.now() < deadline) {
    await sleep(POLL_MS);
    ran = await query(context, name, REMINDERS);
  }
  context.expect(
    ran.step,
    [equal("the overdue reminders ran", ran.value, true)],
    { critical: true },
  );
}

/**
 * Waits until the DMS has finished provisioning its default tenant in `database`, Helio's steps included: `provisioningPending` clears only when
 * every step succeeded. The wait ends when the tenant reads `done`, when `app` logs that the attempt failed, or when `app` exits, since the DMS
 * makes one attempt per start.
 */
export async function provisioned(
  context: JourneyContext,
  app: App,
  name: string,
  database = DATABASE,
): Promise<void> {
  let exited = false;
  void app.exited.then(() => {
    exited = true;
  });
  const deadline = Date.now() + HANG_MS;
  const failure = () => PROVISIONING_FAILED.exec(outputOf(app))?.[0];
  let state = await query(context, name, PROVISIONING, database);
  while (
    state.value !== "done" &&
    failure() === undefined &&
    !exited &&
    Date.now() < deadline
  ) {
    await sleep(POLL_MS);
    state = await query(context, name, PROVISIONING, database);
  }
  context.expect(
    state.step,
    [
      equal(
        "the default tenant's provisioning, Helio's steps included, completed",
        state.value,
        "done",
      ),
      {
        name: "the backend logs no failed provisioning",
        pass: failure() === undefined,
        detail: failure() ?? "",
      },
      {
        name: "the backend runs until its provisioning ends",
        pass: state.value === "done" || !exited,
        detail: "it exited before",
      },
    ],
    { critical: true },
  );
}

/** Starts the backend with simulators off (plus any extra `env`) and waits until default-tenant provisioning finishes. */
export async function startProvisioned(
  context: JourneyContext,
  project: string,
  env: Record<string, string> = {},
): Promise<Backend> {
  const backend = await startBackend(context, project, {
    env: { HELIO_SIMULATORS: "off", ...env },
  });
  await provisioned(
    context,
    backend.app,
    "psql reads the default tenant's provisioning",
  );
  return backend;
}
