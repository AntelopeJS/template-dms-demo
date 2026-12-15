const CENTS_PER_EURO = 100;

/**
 * The euros of an amount of euro cents, for the places that format money
 * themselves. Helio stores, computes and passes around every money amount as
 * an integer count of euro cents, the minor unit the DMS reads by default.
 */
export function toEuros(amountInCents: number): number {
  return amountInCents / CENTS_PER_EURO;
}

/** An amount of euro cents from euros, rounded to the cent. */
export function fromEuros(euros: number): number {
  return Math.round(euros * CENTS_PER_EURO);
}

/** An amount of euro cents rounded to a whole number of euros, still in cents. */
export function roundToWholeEuros(amountInCents: number): number {
  return Math.round(amountInCents / CENTS_PER_EURO) * CENTS_PER_EURO;
}
