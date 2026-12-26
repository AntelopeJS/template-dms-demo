import { buildProductCategories, buildProducts } from "../catalog/fixtures";
import { withFirstContact } from "../crm/first-contact";
import { buildCustomers, buildDeals } from "../crm/fixtures";
import { activityLink } from "../dashboard/activity-links";
import { buildActivity } from "../dashboard/fixtures";
import { buildInvoices } from "../finance/fixtures";
import { buildSites } from "../monitoring/fixtures";
import { buildProjects, buildProjectTasks } from "../projects/fixtures";
import { buildQuotes } from "../sales/fixtures";
import { buildTickets } from "../service/fixtures";
import { rowId } from "../shared/row-id";
import { buildTeamMembers } from "../team/fixtures";

/**
 * The sample rows of one workspace, by table: the fixtures, which name each
 * other's rows, with every one of those names turned into the id the row has
 * in that workspace.
 */
export function sampleRows(tenantId: string) {
  const own = (name: string): string => rowId(tenantId, name);
  const ownIfAny = (name: string | undefined): string | undefined =>
    name === undefined ? undefined : own(name);
  return {
    team: buildTeamMembers().map((row) => ({ ...row, _id: own(row._id) })),
    customers: withFirstContact(buildCustomers()).map((row) => ({
      ...row,
      _id: own(row._id),
      owner: own(row.owner),
    })),
    deals: buildDeals().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      owner: own(row.owner),
    })),
    categories: buildProductCategories().map((row) => ({
      ...row,
      _id: own(row._id),
      ...(row.parent && { parent: own(row.parent) }),
    })),
    products: buildProducts().map((row) => ({
      ...row,
      _id: own(row._id),
      category: own(row.category),
    })),
    quotes: buildQuotes().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      deal: ownIfAny(row.deal),
      lines: row.lines.map((line) => ({ ...line, product: own(line.product) })),
    })),
    projects: buildProjects().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      quote: ownIfAny(row.quote),
      leadTechnician: ownIfAny(row.leadTechnician),
      crew: row.crew.map(own),
    })),
    tasks: buildProjectTasks().map((row) => ({
      ...row,
      _id: own(row._id),
      project: own(row.project),
      assignee: ownIfAny(row.assignee),
    })),
    sites: buildSites().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      project: own(row.project),
    })),
    invoices: buildInvoices().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      project: ownIfAny(row.project),
      quote: ownIfAny(row.quote),
    })),
    tickets: buildTickets().map((row) => ({
      ...row,
      _id: own(row._id),
      customer: own(row.customer),
      site: ownIfAny(row.site),
      assignee: ownIfAny(row.assignee),
    })),
    activity: buildActivity().map(({ record, ...row }) => ({
      ...row,
      _id: own(row._id),
      actor: own(row.actor),
      link: activityLink(record.kind, own(record.id)),
    })),
  };
}
