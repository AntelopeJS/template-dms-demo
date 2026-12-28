const INSTANT = "2026-06-20T09:00:00Z";

process.env.HELIO_NOW = INSTANT;

/** Where `helioNow` stands in a test file that imports this one before anything else, as `pnpm run capture:start` fixes it. */
export const FIXED_NOW = new Date(INSTANT);
