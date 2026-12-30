import { expect, it, vi } from "vitest";
import frontendModule from "../dms.frontend";
import salesEn from "../i18n/locales/helio-sales-en-GB.json";
import salesFr from "../i18n/locales/helio-sales-fr-FR.json";
import serviceEn from "../i18n/locales/helio-service-en-GB.json";
import serviceFr from "../i18n/locales/helio-service-fr-FR.json";

it("registers only the home page components: Helio is made of DMS blocks", async () => {
  const registerComponent = vi.fn<(name: string) => void>();
  await frontendModule.setup({
    options: { public: {} },
    registerComponent,
    registerPage: vi.fn(),
    registerDynamicPage: vi.fn(),
    registerLayout: vi.fn(),
    registerErrorPage: vi.fn(),
    registerAppWrapper: vi.fn(),
    registerPlugin: vi.fn(),
    registerMiddleware: vi.fn(),
    registerAccessRedirect: vi.fn(),
    provide: vi.fn(),
    use: vi.fn(),
  });
  const names = registerComponent.mock.calls.map(([name]) => name);
  expect(names).toEqual(["DemoHomeHero", "DemoHomeProse"]);
});

it("keeps quote column labels and service live missed messages in both locales", () => {
  expect(salesEn.helio.sales.quotes.columns.customer).toBe("Customer");
  expect(salesEn.helio.sales.quotes.columns.deal).toBe("Deal");
  expect(salesFr.helio.sales.quotes.columns.customer).toBe("Client");
  expect(salesFr.helio.sales.quotes.columns.deal).toBe("Opportunité");
  expect(serviceEn.helio.service.live.missed).toBe(
    "{count} new ticket | {count} new tickets",
  );
  expect(serviceFr.helio.service.live.missed).toBe(
    "{count} nouveau ticket | {count} nouveaux tickets",
  );
});
