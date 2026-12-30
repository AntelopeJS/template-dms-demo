import { describe, expect, it } from "vitest";
import type { Token } from "marked";
import {
  isProseToken,
  isSafeImageUrl,
  parseProse,
  proseLinkKind,
} from "../app/prose/markdown";

const headings = (tokens: Token[]) =>
  tokens.flatMap((token) =>
    isProseToken(token) && token.type === "proseHeading"
      ? [{ id: token.id, level: token.level }]
      : [],
  );

describe("parseProse", () => {
  it("anchors each heading once, clamped to levels 2 to 4", () => {
    const tokens = parseProse(
      "# Getting started\n\n## Les accès : l'import !\n\n### Getting started\n\n##### Deep",
    );

    expect(headings(tokens)).toEqual([
      { id: "getting-started", level: 2 },
      { id: "les-acces-l-import", level: 2 },
      { id: "getting-started-2", level: 3 },
      { id: "deep", level: 4 },
    ]);
  });

  it("keeps anchors unique when a numbered heading reads like a repeated one", () => {
    const tokens = parseProse("## Step\n\n## Step\n\n## Step 2");

    expect(headings(tokens).map(({ id }) => id)).toEqual([
      "step",
      "step-2",
      "step-2-2",
    ]);
  });

  it("anchors a heading on its text without its Markdown", () => {
    const tokens = parseProse("## The **`id`** field &amp; more");

    expect(headings(tokens)[0]?.id).toBe("the-id-field-more");
  });

  it("turns a [!KIND] quote into a callout, its marker taken out", () => {
    const tokens = parseProse("> [!WARNING]\n> Back up **first**.");

    expect(tokens[0]).toMatchObject({
      type: "proseCallout",
      callout: "warning",
    });
    const [callout] = tokens;
    const body =
      callout && isProseToken(callout) && callout.type === "proseCallout"
        ? JSON.stringify(callout.tokens)
        : "";
    expect(body).toContain("Back up");
    expect(body).not.toContain("[!WARNING]");
  });

  it("follows a reference link inside a callout", () => {
    const tokens = parseProse("> [!TIP]\n> See [the guide][g].\n\n[g]: /guide");

    expect(JSON.stringify(tokens[0])).toContain('"href":"/guide"');
  });
});

describe("link and image addresses", () => {
  it.each([
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "java\tscript:alert(1)",
    " javascript:alert(1)",
    "javascript&#58;alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox",
    "",
  ])("refuses %j as a link", (href) => {
    expect(proseLinkKind(href)).toBeUndefined();
  });

  it("only takes web addresses and paths as images", () => {
    expect(isSafeImageUrl("https://cdn.example.com/a.png")).toBe(true);
    expect(isSafeImageUrl("/files/a.png")).toBe(true);
    expect(isSafeImageUrl("data:image/svg+xml,<svg/>")).toBe(false);
    expect(isSafeImageUrl("javascript:alert(1)")).toBe(false);
  });

  it("follows each kind of link its own way", () => {
    expect(proseLinkKind("/orders")).toBe("internal");
    expect(proseLinkKind("#install")).toBe("anchor");
    expect(proseLinkKind("https://example.com")).toBe("external");
    expect(proseLinkKind("//example.com")).toBe("external");
    expect(proseLinkKind("/\\example.com")).toBe("external");
    expect(proseLinkKind("mailto:ada@example.com")).toBe("contact");
    expect(proseLinkKind("tel:+3212345678")).toBe("contact");
  });
});
