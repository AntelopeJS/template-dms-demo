import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Hook, RegisterHook } from "@antelopejs/interface-dms/hooks";
import { AddFrontendModule } from "@antelopejs/interface-dms/page";
import { frontendModule } from "./frontend-module";
import {
  registerHelioAutomationNodes,
  startHelioAutomation,
} from "./helio/platform/automation";
import { registerHelioProvisioning } from "./helio/platform/provisioning";
import { registerSaasShowcase, stopSaasShowcase } from "./helio/platform/saas";
import {
  startMonitoringSimulator,
  stopMonitoringSimulator,
} from "./helio/monitoring";
import { startServiceSimulator, stopServiceSimulator } from "./helio/service";
import {
  openWorkspace,
  registerWorkspaceData,
} from "./helio/platform/workspace-data";
import "./home";
import "./helio";

/**
 * Registers the frontend module and Helio's extensions.
 *
 * The frontend module is added here, not in `start()`, so dms-lang, which lists
 * the frontend modules once in its own `start()`, finds it. Helio's tables live
 * in the DMS's tenant schema, one instance per workspace, which the DMS
 * registers itself. In the `DATABASE_INITIALIZED` hook the publisher's
 * workspace gets the data it lacks, when an earlier start created it; on a new
 * database its provisioning writes it. The service desk and telemetry
 * simulators start in that hook, once the tables are bound. Helio's triggers
 * and actions are registered with the automation builder.
 */
export async function construct(): Promise<void> {
  await AddFrontendModule(frontendModule());

  RegisterHook(Hook.DATABASE_INITIALIZED, async () => {
    await openWorkspace(DEFAULT_TENANT_ID);
    startServiceSimulator();
    startMonitoringSimulator();
    return undefined;
  });
  registerWorkspaceData();
  registerSaasShowcase();
  registerHelioProvisioning();
  registerHelioAutomationNodes();
}

/** Declares Helio's automation procedures in the background; this never fails startup. */
export async function start(): Promise<void> {
  startHelioAutomation();
}

/**
 * Stops the service desk and telemetry simulators and the upkeep of the SaaS
 * showcase, which run on timers started in the `DATABASE_INITIALIZED` hook: once the module is gone, only the
 * workspace a round was writing is finished.
 */
export function destroy(): void {
  stopServiceSimulator();
  stopMonitoringSimulator();
  stopSaasShowcase();
}

/** Stops the timers, like `destroy()`. */
export function stop(): void {
  stopServiceSimulator();
  stopMonitoringSimulator();
  stopSaasShowcase();
}
