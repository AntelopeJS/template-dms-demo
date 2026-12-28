import {
  Controller,
  Get,
  Parameter,
  type QueryValue,
} from "@antelopejs/interface-api";
import { AuthUser } from "@antelopejs/interface-dms/auth";
import type { User } from "@antelopejs/interface-dms/auth/db";
import { AuthUserWithPermission } from "@antelopejs/interface-dms/guards";
import { overdueInvoicesBanner } from "../finance/banner";
import { expireLapsedQuotes } from "../sales/expiry";
import { activityFeed, offlineSitesBanner } from "./activity";
import {
  installations,
  newTicketsKpi,
  ticketHeatmap,
} from "./operations-metrics";
import { PageHelioDashboard } from "./page";
import { readerLanguage } from "./locale";
import { readPeriod } from "./period";
import {
  conversionKpi,
  productMix,
  revenueKpi,
  revenueTrend,
  signedQuotesKpi,
} from "./sales-metrics";
import { snapshot, shortcuts } from "./snapshot";
import { topReps } from "./team-metrics";
import { WorkspaceId } from "../shared/workspace";

/**
 * The data routes of the dashboard. A plain controller wrapped by no page,
 * so it is gated explicitly on the dashboard page's permission: whoever may
 * open the dashboard may read its figures, nobody else. The period comes as
 * the query parameters every period-scoped block sends.
 */
@AuthUserWithPermission(PageHelioDashboard)
export class HelioDashboardApi extends Controller("/api/helio/dashboard") {
  @Parameter("from", "query") declare from: QueryValue;
  @Parameter("to", "query") declare to: QueryValue;
  @Parameter("compareFrom", "query") declare compareFrom: QueryValue;
  @Parameter("compareTo", "query") declare compareTo: QueryValue;

  @WorkspaceId()
  declare tenantId: string;

  private get period() {
    return readPeriod(this);
  }

  @Get("kpi/revenue")
  revenue() {
    return revenueKpi(this.tenantId, this.period);
  }

  @Get("kpi/signed")
  signed() {
    return signedQuotesKpi(this.tenantId, this.period);
  }

  @Get("kpi/conversion")
  async conversion() {
    await expireLapsedQuotes(this.tenantId);
    return conversionKpi(this.tenantId, this.period);
  }

  @Get("kpi/tickets")
  tickets() {
    return newTicketsKpi(this.tenantId, this.period);
  }

  @Get("revenue-trend")
  revenueTrend() {
    return revenueTrend(this.tenantId, this.period);
  }

  @Get("product-mix")
  productMix(@AuthUser() user: User) {
    return productMix(
      this.tenantId,
      this.period,
      readerLanguage(user.language),
    );
  }

  @Get("installations")
  installations(@AuthUser() user: User) {
    return installations(
      this.tenantId,
      this.period,
      readerLanguage(user.language),
    );
  }

  @Get("top-reps")
  topReps() {
    return topReps(this.tenantId, this.period);
  }

  @Get("ticket-heatmap")
  ticketHeatmap(@AuthUser() user: User) {
    return ticketHeatmap(
      this.tenantId,
      this.period,
      readerLanguage(user.language),
    );
  }

  @Get("activity")
  activity() {
    return activityFeed(this.tenantId, this.period);
  }

  @Get("offline-sites")
  offlineSites() {
    return offlineSitesBanner(this.tenantId);
  }

  /** Same readers as the snapshot, which already counts the overdue invoices. */
  @Get("overdue-invoices")
  overdueInvoices() {
    return overdueInvoicesBanner(this.tenantId);
  }

  @Get("snapshot")
  snapshot() {
    return snapshot(this.tenantId);
  }

  @Get("shortcuts")
  async shortcuts() {
    await expireLapsedQuotes(this.tenantId);
    return shortcuts(this.tenantId);
  }
}
