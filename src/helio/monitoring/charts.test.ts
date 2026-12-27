import assert from "node:assert";
import { describe, it } from "node:test";
import { productionCard, topProducers } from "./charts";
import type { FleetSite } from "./fleet";
import { energyKwh } from "./solar";

const site: FleetSite = {
  id: "site-01",
  index: 1,
  name: "Toiture",
  city: "Liège",
  customer: "cust-001",
  customerName: "Marie",
  status: "online",
  capacityKwp: 10,
  factor: 1,
  activeFrom: 0,
  activeUntil: Infinity,
  storedLastSeen: 0,
};

const localMidnight = (day: string, offset: string) =>
  Date.parse(`${day}T00:00:00${offset}`);

void describe("a comparison with a shorter month", () => {
  const february = {
    from: localMidnight("2026-02-01", "+01:00"),
    to: localMidnight("2026-03-01", "+01:00"),
  };
  const march = {
    from: february.to,
    to: localMidnight("2026-04-01", "+02:00"),
    compare: february,
  };
  const now = march.to;
  const total = energyKwh([site], february.from, february.to, now);

  void it("counts that month alone, and draws nothing after it", () => {
    const card = productionCard([site], march, now);
    assert.ok(Math.abs((card.previousValue ?? 0) - total) < 0.1);
    const drawn = card.comparisonSeries?.[0]?.data.map(({ y }) => y !== null);
    assert.deepStrictEqual(
      drawn,
      Array.from({ length: 31 }, (_, day) => day < 28),
    );
  });

  void it("ranks the sites on the same change", () => {
    const card = productionCard([site], march, now);
    const [top] = topProducers([site], march, now).items;
    assert.strictEqual(top?.delta, card.delta);
  });
});
