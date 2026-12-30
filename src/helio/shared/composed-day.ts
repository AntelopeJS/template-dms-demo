/** A composed-text parameter formatting `date` as a calendar day. */
export const composedDay = (date: Date) =>
  ({ type: "date", value: date.toISOString(), format: "day" }) as const;
