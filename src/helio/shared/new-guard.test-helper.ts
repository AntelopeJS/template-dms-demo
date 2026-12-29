import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";

const rawRequest = new IncomingMessage(new Socket());

/** Shared fake request context for guard and route tests that ignore `url`. */
export const testRequest: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/new"),
  routeParameters: {},
  response: new HTTPResult(),
};

/**
 * Runs `body` through the `new` guard of the table over `controller`, as the
 * form and each row of an imported file do, and answers it as it is stored.
 */
export async function guardNew<Body extends object>(
  controller: Parameters<typeof GetMetadata>[0],
  body: Body,
): Promise<Body> {
  const { controllerGuards } = GetMetadata(controller, TableViewMeta);
  await controllerGuards?.new?.call({}, testRequest, { body });
  return body;
}

/** Runs the `delete` guard of the table over `controller` for the rows `ids`, as its route does before it deletes them. */
export async function guardDelete(
  controller: Parameters<typeof GetMetadata>[0],
  ids: string[],
): Promise<void> {
  const { controllerGuards } = GetMetadata(controller, TableViewMeta);
  await controllerGuards?.delete?.call({}, testRequest, { ids });
}
