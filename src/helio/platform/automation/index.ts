import { Logging } from "@antelopejs/interface-core/logging";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { UserModel } from "@antelopejs/interface-dms/auth/db";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { TenantModel } from "@antelopejs/interface-dms/db";
import { Hook, RegisterHook } from "@antelopejs/interface-dms/hooks";
import {
  DeclareProcedure,
  InvokeProcedure,
  ListActionTypes,
  type ProcedureDeclaration,
  RegisterActionType,
  RegisterTriggerType,
} from "@antelopejs/interface-dms-automation";
import { businessActionTypes } from "./actions-business";
import { serviceActionTypes } from "./actions-service";
import {
  FIRST_RUN_PROCEDURES,
  HELIO_PROCEDURES,
  OWNER_NOTIFYING_PROCEDURES,
} from "./procedures";
import { helioTriggerTypes } from "./triggers";

export { fireQuoteAccepted, fireTicketOpened } from "./events";

/**
 * Adds the Helio triggers and actions to the procedure builder, and gives the
 * first owner their first runs. Call it from construct(): the registrations are
 * queued until the automation module attaches and removed with this module on
 * unload.
 */
export function registerHelioAutomationNodes(): void {
  for (const trigger of helioTriggerTypes) RegisterTriggerType(trigger);
  for (const action of [...serviceActionTypes, ...businessActionTypes]) {
    RegisterActionType(action);
  }
  registerOwnerFirstRuns();
}

/**
 * Runs a new procedure once, so its run history is not empty and
 * the reminders and confirmations due today go out.
 */
async function firstRun(id: string): Promise<void> {
  try {
    const runId = await InvokeProcedure(id, {});
    Logging.Info(`[helio] first run of ${id}: ${runId}`);
  } catch (error) {
    Logging.Warn(`[helio] first run of ${id} failed: ${String(error)}`);
  }
}

/** Settled once this start has declared the procedures. */
let declared: Promise<void> = Promise.resolve();
/** Whether this start held back the first runs that need an owner. */
let isAwaitingOwner = false;

/**
 * The first runs of the procedures that notify the owners, once the onboarding
 * creates the first one. Until then "Find the managers" would answer nobody and
 * the notification fail. An owner who comes before the end of the provisioning
 * is found by `runHelioFirstRuns`. What is stored tells the first owner, so a
 * restart before the onboarding loses no run.
 */
async function firstRunsForOwner(): Promise<void> {
  const [owners, tenant] = await Promise.all([
    GetModel(UserModel).getOwners(),
    GetModel(TenantModel).get(DEFAULT_TENANT_ID),
  ]);
  if (owners.length !== 1) return;
  if (tenant?.provisioningPending && !isAwaitingOwner) return;
  isAwaitingOwner = false;
  await declared;
  for (const id of FIRST_RUN_PROCEDURES)
    if (OWNER_NOTIFYING_PROCEDURES.has(id)) await firstRun(id);
}

/**
 * The onboarding adds the account it creates as owner of the default
 * workspace, which fires `Hook.MEMBER_ADDED`. The runs are not awaited: the
 * onboarding request waits for its hook handlers.
 */
function registerOwnerFirstRuns(): void {
  RegisterHook(Hook.MEMBER_ADDED, ({ tenantId, isTenantOwner }) => {
    if (tenantId === DEFAULT_TENANT_ID && isTenantOwner)
      firstRunsForOwner().catch((error: unknown) => {
        Logging.Warn(`[helio] first runs for the owner: ${String(error)}`);
      });
    return undefined;
  });
}

/** How long to wait for the action types the procedures use before declaring anyway. */
const TYPE_WAIT_MS = 30_000;
/** How often the registered action types are checked while waiting. */
const TYPE_POLL_MS = 500;

/** The action types the shipped procedures use: Helio's own, and those other modules register (the DMS's "dms.send-notification"). */
function actionTypesUsed(): Set<string> {
  const ids = new Set<string>();
  for (const declaration of HELIO_PROCEDURES) {
    for (const node of declaration.graph.nodes) {
      if (node.kind === "action" && node.typeId) ids.add(node.typeId);
    }
  }
  return ids;
}

/**
 * Waits until every action type the procedures use is registered. Modules
 * register their node types as they start, in no set order: declared before
 * the DMS added "dms.send-notification", a procedure is stored with an
 * "unknown type" warning. Gives up after a while and declares anyway (the
 * automation module tolerates a type that comes late).
 */
async function waitForActionTypes(): Promise<void> {
  const wanted = actionTypesUsed();
  const deadline = Date.now() + TYPE_WAIT_MS;
  let missing: string[] = [...wanted];
  while (Date.now() < deadline) {
    const known = new Set((await ListActionTypes()).map((type) => type.id));
    missing = [...wanted].filter((id) => !known.has(id));
    if (missing.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, TYPE_POLL_MS));
  }
  Logging.Warn(
    `[helio] declaring procedures without action types: ${missing.join(", ")}`,
  );
}

/** Declares one procedure, or logs why the automation module refuses it: the others are declared all the same. */
async function declareProcedure(declaration: ProcedureDeclaration) {
  try {
    return await DeclareProcedure(declaration);
  } catch (error) {
    Logging.Warn(`[helio] ${declaration.id} refused: ${String(error)}`);
    return undefined;
  }
}

/** Declares the shipped procedures once their action types are known. */
async function declareProcedures(): Promise<void> {
  await waitForActionTypes();
  const outcomes: string[] = [];
  for (const declaration of HELIO_PROCEDURES) {
    const declared = await declareProcedure(declaration);
    if (!declared) continue;
    outcomes.push(`${declared.id}=${declared.status}`);
    for (const issue of declared.issues) {
      Logging.Warn(
        `[helio] ${declared.id}: ${issue.severity} ${issue.message}`,
      );
    }
  }
  Logging.Info(`[helio] procedures: ${outcomes.join(", ")}`);
}

/**
 * Declares the five procedures shipped as code, in the background; call it
 * from start(). Never throws: a failure is logged, and Helio runs without its
 * procedures. They are the platform's, not a tenant's, so they are not written
 * at provisioning; their first runs wait for it, in `runHelioFirstRuns`.
 */
export function startHelioAutomation(): void {
  declared = declareProcedures().catch((error: unknown) => {
    Logging.Warn(`[helio] automation setup failed: ${String(error)}`);
  });
}

/**
 * Runs each procedure that ships with a first run; one that notifies the owners
 * waits for the onboarding when nobody is there yet. A provisioning step after
 * the mailing one: the DMS registers its action types before it provisions the
 * default tenant, so a first run started as soon as the procedures are declared
 * sends e-mails whose templates are not written yet. A provisioning tried again
 * runs them again: a reminder or a confirmation already sent is not sent twice.
 * Never throws.
 */
export async function runHelioFirstRuns(): Promise<void> {
  await declared;
  isAwaitingOwner = (await GetModel(UserModel).getOwners()).length === 0;
  for (const id of FIRST_RUN_PROCEDURES) {
    if (isAwaitingOwner && OWNER_NOTIFYING_PROCEDURES.has(id))
      Logging.Info(`[helio] first run of ${id} waits for the onboarding`);
    else await firstRun(id);
  }
}
