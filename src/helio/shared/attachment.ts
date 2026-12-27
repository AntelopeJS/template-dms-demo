/** The `Content-Disposition` of a file to save. A number is typed by hand and a header takes no other character than printable ASCII: the rest becomes "_". */
export const attachment = (filename: string): string =>
  `attachment; filename="${filename.replace(/[^ -~]|["\\]/g, "_")}"`;
