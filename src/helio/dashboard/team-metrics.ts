import { GetModel } from "@antelopejs/interface-database-decorators";
import type { TopListItem } from "@antelopejs/interface-dms/base/top-list-card";
import { CustomerModel, DealModel } from "../crm/database";
import type { Quote } from "../sales/database";
import { roundToWholeEuros } from "../shared/money";
import { type TeamMember, TeamMemberModel } from "../team/database";
import { HELIO_PAGES } from "./links";
import { deltaPercent, type Period, sumByRange, within } from "./period";
import { acceptedQuotes } from "./sales-metrics";

async function ownerOfQuote(
  tenantId: string,
): Promise<(quote: Quote) => string | undefined> {
  const [deals, customers] = await Promise.all([
    GetModel(DealModel, tenantId).getAll(),
    GetModel(CustomerModel, tenantId).getAll(),
  ]);
  const dealOwner = new Map(deals.map((deal) => [deal._id, deal.owner]));
  const accountOwner = new Map(
    customers.map((customer) => [customer._id, customer.owner]),
  );
  return (quote) =>
    (quote.deal ? dealOwner.get(quote.deal) : undefined) ??
    accountOwner.get(quote.customer);
}

/**
 * One leaderboard row. It links to the pipeline filtered on the rep (its
 * `owner` query filter).
 */
function repItem(
  member: TeamMember,
  quotes: readonly Quote[],
  period: Period,
): TopListItem {
  const [value = 0, previous] = sumByRange(
    quotes,
    period.compare ? [period.range, period.compare] : [period.range],
    (quote) => quote.signedAt,
    (quote) => quote.subtotal,
  );
  const count = quotes.filter((quote) =>
    within(quote.signedAt, period.range),
  ).length;
  return {
    id: member._id,
    title: member.name,
    description: {
      key: "$helio.dashboard.topReps.signed",
      params: { count: { type: "count", value: count } },
    },
    value: roundToWholeEuros(value),
    delta: deltaPercent(value, previous),
    avatar: member.avatar
      ? { src: member.avatar, alt: member.name }
      : undefined,
    to: `${HELIO_PAGES.pipeline}?owner=${encodeURIComponent(member._id)}`,
  };
}

/**
 * The sales leaderboard: every sales rep, best first, with what they signed
 * in the period. A quote is credited to its deal's owner or, without a deal,
 * to the customer's account owner.
 */
export async function topReps(
  tenantId: string,
  period: Period,
): Promise<{ items: TopListItem[] }> {
  const [quotes, ownerOf, team] = await Promise.all([
    acceptedQuotes(tenantId),
    ownerOfQuote(tenantId),
    GetModel(TeamMemberModel, tenantId).getAll(),
  ]);
  const reps = team.filter((member) => member.role === "sales");
  const items = reps
    .map((member) =>
      repItem(
        member,
        quotes.filter((quote) => ownerOf(quote) === member._id),
        period,
      ),
    )
    .sort((a, b) => b.value - a.value);
  return { items };
}
