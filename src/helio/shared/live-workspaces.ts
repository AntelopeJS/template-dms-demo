import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";

/** A workspace stays live this long after a member's last request. */
const LIVE_FOR_MS = 10 * 60 * 1000;
/** The most workspaces the simulators serve at once beside the publisher's. */
const MAX_LIVE_WORKSPACES = 20;

/** When a member last used each live workspace, least recent first. */
const lastUsed = new Map<string, number>();
let publisherUsedAt = -Infinity;

/**
 * Notes that a workspace is in use now. Past `MAX_LIVE_WORKSPACES`, the one
 * used least recently stops being live. The publisher's never counts toward it.
 */
export function touchWorkspace(tenantId: string): void {
  if (tenantId === DEFAULT_TENANT_ID) {
    publisherUsedAt = Date.now();
    return;
  }
  lastUsed.delete(tenantId);
  lastUsed.set(tenantId, Date.now());
  const [oldest] = lastUsed.keys();
  if (lastUsed.size > MAX_LIVE_WORKSPACES && oldest !== undefined)
    lastUsed.delete(oldest);
}

/** Stops serving a workspace, once it is deleted. */
export function forgetWorkspace(tenantId: string): void {
  lastUsed.delete(tenantId);
}

/** True unless the environment switched the Helio simulators off. */
export function simulatorsEnabled(): boolean {
  return process.env.HELIO_SIMULATORS?.toLowerCase() !== "off";
}

/**
 * The workspaces the simulators serve: those a member used in the last
 * `LIVE_FOR_MS`, the publisher's first. A workspace nobody looks at costs no
 * background work, however many there are.
 */
export function liveWorkspaces(): string[] {
  const since = Date.now() - LIVE_FOR_MS;
  for (const [tenantId, at] of lastUsed)
    if (at < since) lastUsed.delete(tenantId);
  return [
    ...(publisherUsedAt >= since ? [DEFAULT_TENANT_ID] : []),
    ...lastUsed.keys(),
  ];
}
