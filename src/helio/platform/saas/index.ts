import { Logging } from "@antelopejs/interface-core/logging";
import { RecomputeTenantBillingState } from "@antelopejs/interface-dms-saas/billing";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Hook, RegisterHook } from "@antelopejs/interface-dms/hooks";
import { writeDefaultBilling } from "./default-billing";
import { attachHqPlan, nameDefaultWorkspace } from "./default-workspace";
import { linkAllWorkspaces, registerOwnerLink } from "./owner";
import { readGrantablePermissions } from "./permissions";
import { addDays } from "./rows";
import { upkeepWorkspace } from "./upkeep";
import { grantNewPermissions, writeCatalogue } from "./write-catalogue";
import { grantMemberRoles, writeWorkspace } from "./write-workspaces";
import { WORKSPACES } from "./workspaces";
import { helioNow } from "../../shared/clock";
import { DAY_MS } from "../../shared/seed";

const LOG_PREFIX = "[helio:saas]";
/** When the catalogue was first published, relative to the first boot. */
const CATALOGUE_AGE_DAYS = 540;
const UPKEEP_INTERVAL_MS = DAY_MS / 2;

let upkeepTimer: ReturnType<typeof setInterval> | undefined;

/**
 * Seeds the SaaS showcase: Helio sold as a vertical ERP to solar and
 * EV-charger installers. Writes the dms-saas catalogue (features, and plans
 * gating Helio's pages), Helio SRL's own workspace with its billing history,
 * and a handful of installer workspaces with their subscriptions and invoices,
 * so Modules > SaaS reads like a live business. Run it once, when the DMS
 * provisions its default tenant.
 *
 * The installer workspaces have no owner yet on a first start: the onboarding
 * comes after, and its `MEMBER_ADDED` hands them over (owner.ts). A provisioning
 * tried again after the onboarding hands them over itself. The HQ plan is attached
 * before the catalogue's plans are written, so dms-saas never attaches its
 * default plan to the default workspace instead.
 */
export async function provisionSaasShowcase(): Promise<void> {
  const now = new Date(helioNow());
  const grantable = await readGrantablePermissions();
  await attachHqPlan(now);
  await writeCatalogue(grantable, addDays(now, -CATALOGUE_AGE_DAYS));
  await nameDefaultWorkspace();
  for (const workspace of WORKSPACES) {
    await writeWorkspace(workspace, grantable, now);
    await upkeepWorkspace(workspace, now);
  }
  await writeDefaultBilling(now);
  await RecomputeTenantBillingState(DEFAULT_TENANT_ID);
  await linkAllWorkspaces();
  Logging.Info(
    `${LOG_PREFIX} ${WORKSPACES.length} installer workspace(s) seeded`,
  );
}

/**
 * The demo clock: moves the installer workspaces' dates on, writes the invoices
 * Helio SRL got since the last run, and adds to the plans and to the member
 * roles the pages a Helio domain registered since. A failure is logged, never
 * thrown: the showcase must not keep the DMS from serving.
 */
async function upkeepShowcase(): Promise<void> {
  try {
    const grantable = await readGrantablePermissions();
    await grantNewPermissions(grantable);
    const now = new Date(helioNow());
    for (const workspace of WORKSPACES) await upkeepWorkspace(workspace, now);
    await writeDefaultBilling(now);
    await linkAllWorkspaces();
    await grantMemberRoles(grantable);
  } catch (error) {
    Logging.Error(`${LOG_PREFIX} upkeep failed`, error);
  }
}

/**
 * Hands the installer workspaces to the onboarding owner, and keeps them
 * current on every boot, then twice a day while the backend runs.
 * `DATABASE_INITIALIZED` is a sticky hook, so the upkeep also runs at once
 * after a hot reload of this module. It is not awaited: the DMS start waits for
 * its hook handlers, and the upkeep must not delay the dashboard.
 */
export function registerSaasShowcase(): void {
  registerOwnerLink();
  RegisterHook(Hook.DATABASE_INITIALIZED, () => {
    void upkeepShowcase();
    stopSaasShowcase();
    upkeepTimer = setInterval(() => void upkeepShowcase(), UPKEEP_INTERVAL_MS);
    upkeepTimer.unref();
    return undefined;
  });
}

/** Stops the upkeep of the installer workspaces; safe to call when it is not running. */
export function stopSaasShowcase(): void {
  clearInterval(upkeepTimer);
}
