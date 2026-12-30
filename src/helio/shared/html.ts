const HTML_ESCAPES: ReadonlyMap<string, string> = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"],
  ["'", "&#39;"],
]);

/** Escapes HTML and XML special characters in `value`. */
export const escapeHtml = (value: string | number | undefined): string =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => HTML_ESCAPES.get(char) ?? char,
  );
