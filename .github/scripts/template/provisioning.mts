import { equal, sleep, type JourneyContext } from "./harness.mts";
import { DATABASE, query } from "./project.mts";

const PROVISIONING = `coalesce((select case when "provisioningPending" is true then 'pending' else 'done' end from "dms-core".tenants where _id = 'default'), 'absent')`;
const PROVISIONING_ATTEMPTS = 180;

/** Waits until the DMS has finished provisioning its default tenant in `database`, Helio's steps included: `provisioningPending` clears only when every step succeeded. */
export async function provisioned(
  context: JourneyContext,
  name: string,
  database = DATABASE,
): Promise<void> {
  let state = await query(context, name, PROVISIONING, database);
  for (
    let attempt = 1;
    attempt < PROVISIONING_ATTEMPTS && state.value !== "done";
    attempt += 1
  ) {
    await sleep(1000);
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
    ],
    { critical: true },
  );
}
