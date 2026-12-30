/**
 * Makes `new Date()`, `Date()` and `Date.now()` answer `stated` (an ISO 8601 instant) for the rest of the process, and
 * does nothing when it is unset or empty. Explicit dates and the static helpers keep their behaviour. The clock does
 * not advance: two runs that stamp the same events write the same stamps. Load it with `node --require`, so every
 * module of the backend, and every child process that inherits `NODE_OPTIONS`, sees it.
 */
function fixProcessClock(stated: string | undefined): void {
  if (stated === undefined || stated === "") return;
  const instant = Date.parse(stated);
  if (Number.isNaN(instant))
    throw new Error(`HELIO_NOW must be an ISO 8601 instant, got "${stated}"`);

  const RealDate = Date;
  RealDate.now = () => instant;
  globalThis.Date = new Proxy(RealDate, {
    construct: (
      target,
      args: [] | [value: number | string | Date],
      newTarget: DateConstructor,
    ) =>
      Reflect.construct<[value: number | string | Date], Date>(
        target,
        args.length === 0 ? [instant] : args,
        newTarget,
      ),
    apply: () => new RealDate(instant).toString(),
  });
}

fixProcessClock(process.env.HELIO_NOW);
