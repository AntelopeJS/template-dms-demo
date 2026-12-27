import { Logging } from "@antelopejs/interface-core/logging";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { PublishMessage } from "@antelopejs/interface-dms/realtime";
import { DAY_MS } from "../shared/seed";
import { SiteModel } from "./database";
import { type FleetSite, lastSeenAt, loadFleet, round1 } from "./fleet";
import { TELEMETRY_TOPIC } from "./links";
import { startOfLocalDay } from "../shared/office-time";
import { energyKwh, REPORT_INTERVAL_MS } from "./solar";
import { liveWorkspaces } from "../shared/live-workspaces";

const ROUNDS_PER_WRITE = 6;
const HISTORY_DAYS = 7;
/** One timer per process, even across hot reloads of this file. */
const TIMER_KEY = Symbol.for("helio.monitoring.simulator");

interface SimulatorState {
  timer?: ReturnType<typeof setInterval>;
}

/** The slot on `globalThis` that keeps the timer across hot reloads. */
interface SimulatorGlobal {
  [TIMER_KEY]?: SimulatorState;
}

const globalState: SimulatorGlobal & typeof globalThis = globalThis;
const state: SimulatorState = (globalState[TIMER_KEY] ??= {});

/** The rounds of one workspace: how many ran, and the sites that report. */
interface Reports {
  round: number;
  reporting: string[];
}

/** The reports of each live workspace. */
const reports = new Map<string, Reports>();
let isRunning = false;

/** True unless the environment switched the Helio simulators off. */
export function simulatorsEnabled(): boolean {
  return process.env.HELIO_SIMULATORS?.toLowerCase() !== "off";
}

/** Daily energy of the last seven complete days, oldest first. */
function lastDays(site: FleetSite, now: number): number[] {
  const today = startOfLocalDay(now);
  return Array.from({ length: HISTORY_DAYS }, (_, at) => {
    const from = today - (HISTORY_DAYS - at) * DAY_MS;
    return round1(energyKwh([site], from, from + DAY_MS, now));
  });
}

/** Writes the latest figures of a workspace's sites still reporting, and answers their ids. */
async function persistReadings(
  tenantId: string,
  now: number,
): Promise<string[]> {
  const sites = await loadFleet(tenantId);
  const reporting = sites.filter((site) => site.status !== "offline");
  const model = GetModel(SiteModel, tenantId);
  const today = startOfLocalDay(now);
  await Promise.all(
    reporting.map((site) =>
      model.update(site.id, {
        todayKwh: round1(energyKwh([site], today, now, now)),
        last7Days: lastDays(site, now),
        lastSeenAt: new Date(lastSeenAt(site, now)),
      }),
    ),
  );
  return reporting.map((site) => site.id);
}

/**
 * One round of reports of a workspace: it only has to name the sites that reported, as the
 * solar model computes the readings themselves. Every sixth round (once a
 * minute) it also writes their latest figures back to helio_sites. Each
 * reporting site counts once in a paused table's "N new" strip.
 */
async function runRound(tenantId: string): Promise<void> {
  const now = Date.now();
  const report = reports.get(tenantId) ?? { round: 0, reporting: [] };
  if (report.round % ROUNDS_PER_WRITE === 0)
    report.reporting = await persistReadings(tenantId, now);
  report.round += 1;
  reports.set(tenantId, report);
  await PublishMessage(TELEMETRY_TOPIC, "readings", {
    payload: { ids: report.reporting },
    tenantId,
  });
}

/**
 * One round of every live workspace, one after the other. A failing one is
 * logged and the next still runs; a round still running skips the next tick.
 * Once the simulator stops, no other workspace starts its round.
 */
async function runRounds(): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  const { timer } = state;
  const live = liveWorkspaces();
  for (const tenantId of reports.keys())
    if (!live.includes(tenantId)) reports.delete(tenantId);
  for (const tenantId of live) {
    if (state.timer !== timer) break;
    try {
      await runRound(tenantId);
    } catch (error) {
      Logging.Error(`[helio] telemetry simulator: ${String(error)}`);
    }
  }
  isRunning = false;
}

/**
 * Starts the rounds of reports: every 10 seconds the inverters of each live
 * workspace (shared/live-workspaces.ts)
 * "report", which the page hears on TELEMETRY_TOPIC and reads again (through
 * its live valve). The writes back to helio_sites keep the other Helio pages
 * reading a site (service desk, customers) on the same numbers. A timer left
 * by a previous load of this file is replaced, so a reload never doubles the
 * rounds.
 */
export function startMonitoringSimulator(): void {
  stopMonitoringSimulator();
  if (!simulatorsEnabled()) return;
  reports.clear();
  state.timer = setInterval(() => {
    void runRounds();
  }, REPORT_INTERVAL_MS);
  state.timer.unref?.();
}

/** Stops the rounds; safe to call when they are not running. */
export function stopMonitoringSimulator(): void {
  if (!state.timer) return;
  clearInterval(state.timer);
  state.timer = undefined;
}
