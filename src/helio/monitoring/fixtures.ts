import { addWorkdays } from "../projects/calendar";
import { type ProjectPlan, projectPlans } from "../projects/plan";
import { COUNTS, siteId } from "../shared/roster";
import { createRng, DAY_MS, perSeed, type Rng } from "../shared/seed";
import type { InverterStatus, Site } from "./database";
import { round1 } from "./fleet";
import { helioNow } from "../shared/clock";

export type SiteSeed = Pick<Site, keyof Site>;

const MINUTE_MS = 60 * 1000;

/**
 * Sites 7 and 23 are down, so the fleet page and the service desk both have
 * something to show.
 */
const OFFLINE = new Set([7, 23]);
/** Four more sites run degraded. */
const DEGRADED = new Set([3, 12, 19, 31]);

/** kWh per kWp so far today. */
const TODAY = 1.2;

function statusOf(index: number): InverterStatus {
  if (OFFLINE.has(index)) return "offline";
  return DEGRADED.has(index) ? "degraded" : "online";
}

/**
 * A degraded inverter loses output; an offline one stopped reporting one to
 * three days ago.
 */
function production(rng: Rng, capacity: number, status: InverterStatus) {
  const silentDays = status === "offline" ? rng.int(1, 3) : 0;
  const todayKwh =
    status === "offline"
      ? 0
      : round1(capacity * TODAY * (status === "degraded" ? 0.5 : 1));
  return { todayKwh, silentDays };
}

function lastSeen(rng: Rng, status: InverterStatus, silentDays: number): Date {
  const now = helioNow();
  if (status === "offline")
    return new Date(now - silentDays * DAY_MS - rng.int(60, 600) * MINUTE_MS);
  return new Date(
    now -
      rng.int(status === "degraded" ? 5 : 0, status === "degraded" ? 40 : 10) *
        MINUTE_MS,
  );
}

function siteName(plan: ProjectPlan): string {
  const kind = plan.type === "commercial_pv" ? "Centrale" : "Toiture";
  return `${kind} ${plan.customer.name}`;
}

/**
 * The seed of one site. It is commissioned with the grid operator a few
 * working days after the work.
 */
function toSite(rng: Rng, plan: ProjectPlan, index: number): SiteSeed {
  const status = statusOf(index);
  const { todayKwh, silentDays } = production(rng, plan.capacityKwp, status);
  return {
    _id: siteId(index),
    name: siteName(plan),
    customer: plan.customer._id,
    project: plan.projectId,
    city: plan.customer.address.city,
    capacityKwp: plan.capacityKwp,
    inverterStatus: status,
    commissionedAt: addWorkdays(plan.end, rng.int(1, 3)),
    todayKwh,
    lastSeenAt: lastSeen(rng, status, silentDays),
  };
}

/** The finished solar projects that became monitored sites, oldest first. */
function monitoredProjects(): ProjectPlan[] {
  return projectPlans()
    .filter((plan) => plan.status === "done" && plan.capacityKwp > 0)
    .slice(0, COUNTS.sites);
}

/**
 * The 40 sites, `site-01` ... `site-40`: the solar installations Helio
 * monitors, one per finished solar project. Production follows a shared
 * autumn weather pattern, with a few degraded inverters and two sites gone
 * offline.
 */
export const buildSites = perSeed((): SiteSeed[] => {
  const rng = createRng(0x9e110005);
  return distinctNames(
    monitoredProjects().map((plan, at) => toSite(rng, plan, at + 1)),
  );
});

/**
 * A customer with a second installation (another building, an annex) must not
 * show two identical lines in the fleet table.
 */
function distinctNames(seeds: SiteSeed[]): SiteSeed[] {
  const seen = new Map<string, number>();
  return seeds.map((site) => {
    const count = (seen.get(site.name) ?? 0) + 1;
    seen.set(site.name, count);
    if (count === 1) return site;
    const suffix = site.name.startsWith("Centrale")
      ? `bâtiment ${count}`
      : count === 2
        ? "annexe"
        : `annexe ${count - 1}`;
    return { ...site, name: `${site.name} · ${suffix}` };
  });
}
