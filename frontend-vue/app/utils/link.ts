/** A scheme, or `//` as a browser reads it: a backslash stands for a slash there. */
const EXTERNAL_LINK_PATTERN = /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i;

/** Attributes that open an external link safely in a new tab. */
export const EXTERNAL_LINK_ATTRIBUTES = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

/** Whether `url` points outside the app (a scheme or protocol-relative address). */
export function isExternalLink(url: string): boolean {
  return EXTERNAL_LINK_PATTERN.test(url);
}
