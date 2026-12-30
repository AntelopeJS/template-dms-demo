import { PublishMessage } from "@antelopejs/interface-dms/realtime";
import { SERVICE_TOPIC } from "./options";

/** Tells open desks, through the realtime topic, which tickets `event` happened to. */
export async function announceTickets(
  tenantId: string,
  event: "tickets.created" | "tickets.updated" | "tickets.deleted",
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  await PublishMessage(SERVICE_TOPIC, event, {
    payload: { ids: [...ids] },
    tenantId,
  });
}
