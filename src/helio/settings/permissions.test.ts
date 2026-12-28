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
import { PageHelioSettings } from "./page";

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

/**
 * What the route's guards ask a caller to hold, beside the page itself. The
 * providers that read the database fail here, and ask for nothing.
 */
async function permissionsAskedBy(method: string, path: string) {
  const route = getRegisteredRouteHandlers().find(
    ({ handler }) =>
      handler.controller === PageHelioSettings &&
      handler.method === method &&
      handler.location.endsWith(path),
  );
  assert.ok(route, `${method} ${path} is a route of the page`);
  asked.length = 0;
  const rawRequest = new IncomingMessage(new Socket());
  rawRequest.headers.authorization = "Bearer token";
  const ctx: RequestContext = {
    rawRequest,
    rawResponse: new ServerResponse(rawRequest),
    url: new URL("http://localhost"),
    routeParameters: {},
    body: Promise.resolve(Buffer.from("{}")),
    response: new HTTPResult(200),
  };
  const { parameters, properties } = route.handler;
  const inputs = [...parameters, ...Object.values(properties)];
  await Promise.allSettled(
    inputs.map(async (input) => await input?.provider?.(ctx)),
  );
  assert.ok(asked.includes(PageHelioSettings), "the page is always asked for");
  return asked.filter((target) => target !== PageHelioSettings);
}

void describe("settings routes", () => {
  void it("asks for the settings form to read, save or rotate its values", async () => {
    for (const [method, path] of [
      ["get", "/values"],
      ["put", "/values"],
      ["post", "/api-key/rotate"],
    ] as const) {
      assert.deepStrictEqual(
        await permissionsAskedBy(method, path),
        [PageHelioSettings.form],
        `${method} ${path}`,
      );
    }
  });

  void it("asks for the danger zone to show or run the reset", async () => {
    for (const [method, path] of [
      ["get", "/danger-zone"],
      ["post", "/reset"],
    ] as const) {
      assert.deepStrictEqual(
        await permissionsAskedBy(method, path),
        [PageHelioSettings.dangerZone],
        `${method} ${path}`,
      );
    }
  });
});
