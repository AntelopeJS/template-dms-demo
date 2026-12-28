import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, it } from "node:test";
import {
  getRegisteredRouteHandlers,
  HTTPResult,
  type RequestContext,
} from "@antelopejs/interface-api";
import { ImplementInterface } from "@antelopejs/interface-core";
import { internal as auth } from "@antelopejs/interface-dms/auth";
import { User } from "@antelopejs/interface-dms/auth/db";
import { internal as guards } from "@antelopejs/interface-dms/guards";
import { PageHelioTeam } from "./page";

const asked: unknown[] = [];

const { AuthUserAuthenticator } = auth;
ImplementInterface(
  { AuthUserAuthenticator },
  {
    AuthUserAuthenticator: () =>
      Promise.resolve({ id: "member", rawToken: "token", tenantId: "default" }),
  },
);
ImplementInterface(guards, {
  AuthUserWithPermissionValidator: (target) => {
    asked.push(target);
    return Promise.resolve(Object.assign(new User(), { _id: "member" }));
  },
});

/** What the handler of a page route asks its caller to hold. */
async function permissionsAskedBy(path: string) {
  const route = getRegisteredRouteHandlers().find(
    ({ handler }) =>
      handler.controller === PageHelioTeam &&
      handler.method === "get" &&
      handler.location.endsWith(path),
  );
  assert.ok(route, `${path} is a route of the page`);
  asked.length = 0;
  const rawRequest = new IncomingMessage(new Socket());
  rawRequest.headers.authorization = "Bearer token";
  const ctx: RequestContext = {
    rawRequest,
    rawResponse: new ServerResponse(rawRequest),
    url: new URL("http://localhost"),
    routeParameters: {},
    body: Promise.resolve(Buffer.from("")),
    response: new HTTPResult(200),
  };
  await Promise.all(
    route.handler.parameters.map(async (input) => await input?.provider?.(ctx)),
  );
  return [...asked];
}

void describe("team workload routes", () => {
  void it("ask for the block that shows their figures", async () => {
    const { stats, workload } = PageHelioTeam;
    for (const [path, block] of [
      ["/workload/stats", stats],
      ["/workload/tickets", workload.targetChild("row", "tickets")],
      ["/workload/sites", workload.targetChild("row", "sites")],
      ["/workload/on-site", workload.targetChild("row", "capacity", "onSite")],
      [
        "/workload/availability",
        workload.targetChild("row", "capacity", "availability"),
      ],
      [
        "/workload/coverage",
        workload.targetChild("row", "capacity", "coverage"),
      ],
    ] as const) {
      assert.deepStrictEqual(await permissionsAskedBy(path), [block], path);
    }
  });
});
