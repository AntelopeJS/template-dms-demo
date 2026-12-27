import { GetModel } from "@antelopejs/interface-database-decorators";
import { ProductCategoryModel, ProductModel } from "../catalog/database";
import { type Invoice, InvoiceModel } from "../finance/database";
import { type Quote, QuoteModel } from "../sales/database";
import { roundToWholeEuros } from "../shared/money";
import { rowId } from "../shared/row-id";
import { PRODUCT_ROSTER } from "../shared/roster";
import type { ReaderLanguage } from "./locale";
import {
  bucketLabel,
  chartBuckets,
  deltaPercent,
  type Period,
  shiftBuckets,
  slices,
  sumByRange,
  type TimeRange,
  within,
} from "./period";

export interface KpiPayload {
  value: number;
  previousValue?: number;
  delta: number | null;
  sparkline: number[];
}

export interface ChartPoint {
  x: string;
  y: number;
}

export interface ChartSeriesPayload {
  name: string;
  data: ChartPoint[];
  color?: string;
}

export interface ChartCardPayload {
  value: number;
  previousValue?: number;
  delta: number | null;
  series: ChartSeriesPayload[];
  comparisonSeries?: ChartSeriesPayload[];
}

/** Drafts are not sent yet and cancelled invoices were credited: neither is revenue. */
const BILLED_STATUSES: ReadonlySet<Invoice["status"]> = new Set([
  "sent",
  "overdue",
  "paid",
]);
/** A quote still "sent" awaits the customer: only decided quotes count in the conversion rate. */
const DECIDED_STATUSES: ReadonlySet<Quote["status"]> = new Set([
  "accepted",
  "rejected",
  "expired",
]);

/**
 * The invoices that count as revenue, read from the real collection the
 * Invoices page lists so the dashboard figures match it.
 */
export async function billedInvoices(tenantId: string): Promise<Invoice[]> {
  const invoices = await GetModel(InvoiceModel, tenantId).getAll();
  return invoices.filter((invoice) => BILLED_STATUSES.has(invoice.status));
}

/**
 * The signed quotes (order intake), read from the real collection the Quotes
 * page lists so the dashboard figures match it.
 */
export async function acceptedQuotes(tenantId: string): Promise<Quote[]> {
  const quotes = await GetModel(QuoteModel, tenantId).getAll();
  return quotes.filter((quote) => quote.status === "accepted");
}

/** A figure summed over the period, its comparison and its sparkline. */
function summedKpi<T>(
  rows: readonly T[],
  period: Period,
  dateOf: (row: T) => Date | undefined,
  amount: (row: T) => number,
): KpiPayload {
  const [value = 0, previous] = sumByRange(
    rows,
    period.compare ? [period.range, period.compare] : [period.range],
    dateOf,
    amount,
  );
  return {
    value: roundToWholeEuros(value),
    previousValue:
      previous === undefined ? undefined : roundToWholeEuros(previous),
    delta: deltaPercent(value, previous),
    sparkline: sumByRange(rows, slices(period.range), dateOf, amount).map(
      roundToWholeEuros,
    ),
  };
}

export async function revenueKpi(
  tenantId: string,
  period: Period,
): Promise<KpiPayload> {
  return summedKpi(
    await billedInvoices(tenantId),
    period,
    (invoice) => invoice.issuedAt,
    (invoice) => invoice.amountExcl,
  );
}

export async function signedQuotesKpi(
  tenantId: string,
  period: Period,
): Promise<KpiPayload> {
  return summedKpi(
    await acceptedQuotes(tenantId),
    period,
    (quote) => quote.signedAt,
    (quote) => quote.subtotal,
  );
}

/** Accepted quotes over decided quotes issued in the range, in percent. */
function conversionIn(quotes: readonly Quote[], range: TimeRange): number {
  const decided = quotes.filter(
    (quote) =>
      DECIDED_STATUSES.has(quote.status) && within(quote.issuedAt, range),
  );
  if (decided.length === 0) return 0;
  const accepted = decided.filter((quote) => quote.status === "accepted");
  return Math.round((accepted.length / decided.length) * 1000) / 10;
}

export async function conversionKpi(
  tenantId: string,
  period: Period,
): Promise<KpiPayload> {
  const quotes = await GetModel(QuoteModel, tenantId).getAll();
  const value = conversionIn(quotes, period.range);
  const previous = period.compare
    ? conversionIn(quotes, period.compare)
    : undefined;
  return {
    value,
    previousValue: previous,
    delta: deltaPercent(value, previous),
    sparkline: slices(period.range, 6).map((range) =>
      conversionIn(quotes, range),
    ),
  };
}

/**
 * Running total, rounded to the euro once per point: its last point is the
 * revenue KPI to the euro (see sumByRange).
 */
function cumulative(values: readonly number[]): number[] {
  let total = 0;
  return values.map((value) => {
    total += value;
    return roundToWholeEuros(total);
  });
}

/**
 * Revenue invoiced as a running total over the period, the comparison period
 * drawn on the same points so the two curves read against each other. The
 * comparison covers the whole comparison range, so its total is the one
 * "Revenue invoiced" compares with, even when the two ranges differ in length.
 */
export async function revenueTrend(
  tenantId: string,
  period: Period,
): Promise<ChartCardPayload> {
  const invoices = await billedInvoices(tenantId);
  const buckets = chartBuckets(period.range);
  const labels = buckets.map(bucketLabel);
  const dateOf = (invoice: Invoice) => invoice.issuedAt;
  const amount = (invoice: Invoice) => invoice.amountExcl;
  const current = cumulative(sumByRange(invoices, buckets, dateOf, amount));
  const value = current[current.length - 1] ?? 0;
  const payload: ChartCardPayload = {
    value,
    delta: null,
    series: [
      {
        name: "$helio.dashboard.revenueTrend.current",
        data: current.map((y, index) => ({ x: labels[index] ?? "", y })),
      },
    ],
  };
  if (!period.compare) return payload;
  const previous = cumulative(
    sumByRange(
      invoices,
      shiftBuckets(buckets, period.range, period.compare),
      dateOf,
      amount,
    ),
  );
  const previousValue = previous[previous.length - 1] ?? 0;
  return {
    ...payload,
    previousValue,
    delta: deltaPercent(value, previousValue),
    comparisonSeries: [
      {
        name: "$helio.dashboard.revenueTrend.previous",
        data: previous.map((y, index) => ({ x: labels[index] ?? "", y })),
      },
    ],
  };
}

/** The slice of the products deleted since they were sold. */
const OTHER_PRODUCTS: Record<ReaderLanguage, string> = {
  en: "Other products",
  fr: "Autres produits",
};

/** The families of the catalog, named in the reader's language. */
interface ProductFamilies {
  /** The id of the family of each product, by the product's id. */
  ofProduct: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
}

/**
 * The families as the catalog files its products now. A seeded product deleted
 * since keeps the family it had. Slice labels are printed as sent (see
 * ./locale): the names are written in the reader's language here.
 */
async function productFamilies(
  tenantId: string,
  language: ReaderLanguage,
): Promise<ProductFamilies> {
  const [products, categories] = await Promise.all([
    GetModel(ProductModel, tenantId).getAll(),
    GetModel(ProductCategoryModel, tenantId).getAll(),
  ]);
  const seeded = PRODUCT_ROSTER.map(({ id, category }) => ({
    _id: rowId(tenantId, id),
    category: rowId(tenantId, category),
  }));
  const parents = new Map(categories.map(({ _id, parent }) => [_id, parent]));
  return {
    ofProduct: new Map(
      [...seeded, ...products].map(({ _id, category }) => [
        _id,
        parents.get(category) || category,
      ]),
    ),
    names: new Map(
      categories.map((category) => [
        category._id,
        category.localize(language, ["name"]).name,
      ]),
    ),
  };
}

/** The turnover of each family, that of the products without one left in the catalog under "". */
function mixOf(
  { ofProduct, names }: ProductFamilies,
  quotes: readonly Quote[],
  range: TimeRange,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const quote of quotes) {
    if (!within(quote.signedAt, range)) continue;
    for (const line of quote.lines ?? []) {
      const filed = ofProduct.get(line.product);
      const family = filed && names.has(filed) ? filed : "";
      totals.set(family, (totals.get(family) ?? 0) + line.qty * line.unitPrice);
    }
  }
  return totals;
}

function sumOf(totals: Map<string, number>): number {
  return [...totals.values()].reduce((sum, value) => sum + value, 0);
}

/** What the signed quotes of the period sold, by product family. */
export async function productMix(
  tenantId: string,
  period: Period,
  language: ReaderLanguage,
): Promise<ChartCardPayload> {
  const [quotes, families] = await Promise.all([
    acceptedQuotes(tenantId),
    productFamilies(tenantId, language),
  ]);
  const totals = mixOf(families, quotes, period.range);
  const value = roundToWholeEuros(sumOf(totals));
  const previous = period.compare
    ? roundToWholeEuros(sumOf(mixOf(families, quotes, period.compare)))
    : undefined;
  const data = [...totals.entries()]
    .sort(([, a], [, b]) => b - a)
    .map(([family, total]) => ({
      x: families.names.get(family) ?? OTHER_PRODUCTS[language],
      y: roundToWholeEuros(total),
    }));
  return {
    value,
    previousValue: previous,
    delta: deltaPercent(value, previous),
    series: data.length
      ? [{ name: "$helio.dashboard.productMix.series", data }]
      : [],
  };
}
