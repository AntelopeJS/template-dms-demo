import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { currentSettings } from "../settings/current";
import { nextNumber } from "../settings/number-pattern";
import { numberedWrites } from "../shared/numbered-writes";
import { QuoteModel } from "./database";

/** The pattern a quote is numbered with when the Settings page has none usable. */
const DEFAULT_PATTERN = "Q-{YYYY}-{SEQ:4}";

/** The numbering of a workspace, as its last `loadQuoteNumbers` read it. */
interface QuoteNumbers {
  pattern: string;
  /** The numbers already taken: read from the database, then handed out. */
  used: Set<string>;
}

/** The workspaces whose numbering is kept; one dropped reads its numbers again. */
const MAX_NUMBERINGS = 200;

/** The numbering of the workspaces that created a quote, least recent first. */
const numbering = new Map<string, QuoteNumbers>();

/**
 * Reads a workspace's quote pattern and the numbers it already used. The data
 * API writes a new row synchronously (setters cannot await), so the quotes
 * table's `new` guard runs this before every creation: a pattern changed on the
 * Settings page applies to the next quote, and a number handed out since the
 * read stays known.
 */
export async function loadQuoteNumbers(tenantId: string): Promise<void> {
  const [settings, quotes] = await Promise.all([
    currentSettings(tenantId),
    GetModel(QuoteModel, tenantId).getAll(),
  ]);
  const used = numbering.get(tenantId)?.used ?? new Set<string>();
  for (const { number } of quotes) if (number) used.add(number);
  numbering.delete(tenantId);
  numbering.set(tenantId, { pattern: settings.quoteNumberPattern, used });
  const [oldest] = numbering.keys();
  if (numbering.size > MAX_NUMBERINGS && oldest !== undefined)
    numbering.delete(oldest);
}

/**
 * Takes the next number the workspace's pattern gives on `issuedAt`, following
 * on from the last number used. Throws when `loadQuoteNumbers` did not run
 * first, as the number could then repeat one already used.
 */
export function takeQuoteNumber(tenantId: string, issuedAt: Date): string {
  const numbers = numbering.get(tenantId);
  if (!numbers)
    throw new Error("Quote numbers were not loaded before the creation");
  const { pattern, used } = numbers;
  const number = nextNumber(pattern, issuedAt, used, DEFAULT_PATTERN);
  used.add(number);
  return number;
}

/** Runs the quote creations of a workspace one after the other, each until its number is its own. */
export const { inTurn } = numberedWrites(
  () =>
    new HTTPResult(409, { message: "$helio.sales.quotes.errors.numberTaken" }),
);
