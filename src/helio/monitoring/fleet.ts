import { GetModel } from "@antelopejs/interface-database-decorators";
import { CustomerModel } from "../crm/database";
import { type InverterStatus, SiteModel } from "./database";
import {
  orientationFactor,
  REPORT_INTERVAL_MS,
  type SiteProfile,
  sitePowerKw,
  statusFactor,
} from "./solar";
import { rowName } from "../shared/row-id";

const MINUTE_MS = 60 * 1000;

/**
 * A helio_sites row as the telemetry routes see it: a model profile with the
 * customer's name for display. The live fields (power, last report) are not
 * stored here, they are computed for a given instant.
 */
export interface FleetSite extends SiteProfile {
  name: string;
  city: string;
  customer: string;
  customerName: string;
  project?: string;
  status: InverterStatus;
  /** The stored last report: what an offline inverter last said, or its commissioning when it never reported. */
  storedLastSeen: number;
}

/** `"site-07"` gives 7: the roster index seeds the site's own randomness. */
function rosterIndex(name: string): number {
  const digits = Number(name.replace(/\D/g, ""));
  return Number.isFinite(digits) ? digits : 0;
}

function time(value: Date | string | undefined, fallback: number): number {
  if (!value) return fallback;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : fallback;
}

/** Every monitored site, by name. */
export async function loadFleet(tenantId: string): Promise<FleetSite[]> {
  const [sites, customers] = await Promise.all([
    GetModel(SiteModel, tenantId).getAll(),
    GetModel(CustomerModel, tenantId).getAll(),
  ]);
  const names = new Map(customers.map((row) => [row._id, row.name]));
  return sites
    .map((site): FleetSite => {
      const index = rosterIndex(rowName(tenantId, site._id));
      const activeFrom = time(site.commissionedAt, 0);
      const lastSeen = time(site.lastSeenAt, activeFrom);
      return {
        id: site._id,
        index,
        name: site.name,
        city: site.city,
        customer: site.customer,
        customerName: names.get(site.customer) ?? "",
        project: site.project,
        status: site.inverterStatus,
        capacityKwp: site.capacityKwp,
        factor: orientationFactor(index) * statusFactor(site.inverterStatus),
        activeFrom,
        activeUntil: site.inverterStatus === "offline" ? lastSeen : Infinity,
        storedLastSeen: lastSeen,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/**
 * When the site last reported at `now`: on the last 10-second tick for a
 * healthy inverter, every few minutes for a degraded one, never again for an
 * offline one.
 */
export function lastSeenAt(site: FleetSite, now: number): number {
  if (site.status === "offline") return site.storedLastSeen;
  const tick = Math.floor(now / REPORT_INTERVAL_MS) * REPORT_INTERVAL_MS;
  if (site.status === "online") return tick - (site.index % 5) * 1000;
  const period = 4 * MINUTE_MS;
  return Math.floor(now / period) * period - (site.index % 7) * 9000;
}

/** `value` for each kWp of peak power; 0 without any, as a site can be saved with none. */
export function perKwp(value: number, capacityKwp: number): number {
  return capacityKwp > 0 ? value / capacityKwp : 0;
}

/** The site's current output in kW, to one decimal. */
export function currentPowerKw(site: FleetSite, now: number): number {
  return round1(sitePowerKw(site, now));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Installed capacity of the given sites, in kWp. */
export function capacityOf(sites: readonly FleetSite[]): number {
  return round1(sites.reduce((sum, site) => sum + site.capacityKwp, 0));
}
