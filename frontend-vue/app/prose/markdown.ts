import { decodeHTML } from "entities";
import {
  Lexer,
  type MarkedToken,
  type Token,
  type Tokens,
  type TokensList,
} from "marked";

export type ProseHeadingLevel = 2 | 3 | 4;

/**
 * How a link of the text is followed: a DMS route in place, an `#anchor` on
 * the page, another site in a new tab, a `mailto:` / `tel:` address by the
 * system.
 */
export type ProseLinkKind = "internal" | "anchor" | "external" | "contact";

const CALLOUT_KINDS = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
] as const;

/** The GitHub alert kinds a quote turns into a callout with. */
export type ProseCalloutKind = (typeof CALLOUT_KINDS)[number];

/** A heading token, with the anchor the parse gave it. */
export interface ProseHeadingToken extends Omit<Tokens.Heading, "type"> {
  type: "proseHeading";
  id: string;
  level: ProseHeadingLevel;
}

/** A quote opening with `[!KIND]`, its marker taken out. */
export interface ProseCalloutToken extends Omit<Tokens.Blockquote, "type"> {
  type: "proseCallout";
  callout: ProseCalloutKind;
}

/**
 * A token {@link parseProse} reads: one of marked's own kinds, or a heading
 * or callout it gave an anchor or a kind.
 */
export type ProseToken = MarkedToken | ProseHeadingToken | ProseCalloutToken;

const PROSE_TOKEN_TYPES: ReadonlySet<string> = new Set<ProseToken["type"]>([
  "blockquote",
  "br",
  "checkbox",
  "code",
  "codespan",
  "def",
  "del",
  "em",
  "escape",
  "heading",
  "hr",
  "html",
  "image",
  "link",
  "list",
  "list_item",
  "paragraph",
  "space",
  "strong",
  "table",
  "text",
  "proseHeading",
  "proseCallout",
]);

/**
 * Whether a token is one of the kinds {@link ProseToken} names. marked's
 * lexer gives each kind it emits that kind's fields; a token of any other
 * kind comes from an extension, which this text never loads.
 */
export function isProseToken(token: Token): token is ProseToken {
  return PROSE_TOKEN_TYPES.has(token.type);
}

const LEXER_OPTIONS = { gfm: true, breaks: false } as const;

const CALLOUT_MARKER =
  /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

const SCHEME_PATTERN = /^([a-z][a-z\d+.-]*):/i;
const SAFE_LINK_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const SAFE_IMAGE_SCHEMES = new Set(["http", "https"]);
const CONTACT_LINK_PATTERN = /^(?:mailto|tel):/i;
/** A scheme, or `//` as a browser reads it: a backslash stands for a slash there. */
const EXTERNAL_LINK_PATTERN = /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i;
const SPACE_CODE = 0x20;
const DELETE_CODE = 0x7f;
const LAST_C1_CODE = 0x9f;

/** Attributes that open an external link safely in a new tab. */
export const EXTERNAL_LINK_ATTRIBUTES = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

/**
 * Drops the control characters and spaces a browser ignores in a URL, inside
 * a scheme too (`java\tscript:`).
 */
function stripIgnoredCharacters(url: string): string {
  return Array.from(url)
    .filter((character) => {
      const code = character.codePointAt(0) ?? SPACE_CODE;
      return code > SPACE_CODE && (code < DELETE_CODE || code > LAST_C1_CODE);
    })
    .join("");
}

/**
 * Whether an address may become a link: `http(s)`, `mailto:`, `tel:`, a path
 * or an `#anchor`. Anything else (`javascript:`, `data:`, `vbscript:`) is
 * refused, entities and ignored characters decoded first.
 */
export function isSafeLinkUrl(href: string): boolean {
  return hasSafeScheme(href, SAFE_LINK_SCHEMES);
}

/** Whether an address may be an image's source: `http(s)` or a path. */
export function isSafeImageUrl(src: string): boolean {
  return hasSafeScheme(src, SAFE_IMAGE_SCHEMES);
}

function hasSafeScheme(url: string, schemes: Set<string>): boolean {
  const normalized = stripIgnoredCharacters(decodeHTML(url));
  if (!normalized) return false;
  const scheme = SCHEME_PATTERN.exec(normalized)?.[1];
  return !scheme || schemes.has(scheme.toLowerCase());
}

/**
 * How a link is followed (see {@link ProseLinkKind}). Nothing for an address
 * {@link isSafeLinkUrl} refuses: the text stays, without a link.
 */
export function proseLinkKind(href: string): ProseLinkKind | undefined {
  if (!isSafeLinkUrl(href)) return undefined;
  if (CONTACT_LINK_PATTERN.test(href.trim())) return "contact";
  if (href.startsWith("#")) return "anchor";
  return EXTERNAL_LINK_PATTERN.test(href) ? "external" : "internal";
}

/** A token's text without its Markdown: what a heading reads as. */
function plainText(tokens: Token[] | undefined): string {
  return (tokens ?? [])
    .map((token) => {
      if ("tokens" in token && token.tokens) return plainText(token.tokens);
      if (token.type === "html" || token.type === "checkbox") return "";
      return "text" in token ? decodeHTML(String(token.text)) : "";
    })
    .join("");
}

/**
 * The anchor of a heading: lower case, accents dropped, words joined by
 * dashes ("Les accès" → `les-acces`).
 */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .replace(/[^a-z\d]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const SECTION_FALLBACK_SLUG = "section";

function clampLevel(depth: number): ProseHeadingLevel {
  if (depth <= 2) return 2;
  return depth === 3 ? 3 : 4;
}

/** The callout a quote turns into, or nothing for a plain one. `links` are the text's reference links. */
function calloutOf(
  token: Tokens.Blockquote,
  links: TokensList["links"],
): ProseCalloutToken | undefined {
  const marker = CALLOUT_MARKER.exec(token.text);
  const kind = marker?.[1]?.toLowerCase();
  const callout = CALLOUT_KINDS.find((known) => known === kind);
  if (!marker || !callout) return undefined;
  const lexer = new Lexer(LEXER_OPTIONS);
  Object.assign(lexer.tokens.links, links);
  return {
    ...token,
    type: "proseCallout",
    callout,
    tokens: lexer.lex(token.text.slice(marker[0].length)),
  };
}

/**
 * Reads Markdown into tokens: headings get a unique anchor and are clamped
 * to levels 2 – 4 (a `#` heading is drawn as a `##`, the page already has
 * its title), and `> [!KIND]` quotes become callouts. `marked` only
 * tokenizes: ProseTokens draws the tokens as Vue nodes, so no HTML string is
 * produced, raw HTML is dropped, and every link and image address is checked
 * before it reaches an attribute. The parse is synchronous and runs the same
 * on the server and in the browser, so the hydrated page draws what the
 * server sent.
 */
export function parseProse(markdown: string): Token[] {
  const parsed = new Lexer(LEXER_OPTIONS).lex(markdown);
  const usedIds = new Set<string>();

  function uniqueId(text: string): string {
    const base = slugify(text) || SECTION_FALLBACK_SLUG;
    let id = base;
    for (let copy = 2; usedIds.has(id); copy += 1) id = `${base}-${copy}`;
    usedIds.add(id);
    return id;
  }

  function visit(tokens: Token[]): Token[] {
    return tokens.map((token): Token => {
      if (!isProseToken(token)) return token;
      if (token.type === "heading") {
        const id = uniqueId(plainText(token.tokens));
        const level = clampLevel(token.depth);
        return { ...token, type: "proseHeading", id, level };
      }
      if (token.type === "blockquote") {
        const quote = calloutOf(token, parsed.links) ?? token;
        return { ...quote, tokens: visit(quote.tokens) };
      }
      return token;
    });
  }

  return visit(parsed);
}
