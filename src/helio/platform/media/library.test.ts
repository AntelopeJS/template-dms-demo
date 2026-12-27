import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mediaLibrary from "@antelopejs/interface-dms-media/content";
import { provisionHelioMedia } from ".";
import { renderDocument } from "./pdf-layout";

afterEach(() => mock.restoreAll());

void describe("the documents of the media library", () => {
  void it("print their whole title, however long", () => {
    const title =
      "Consignation électrique d'une installation photovoltaïque raccordée";
    const pdf = renderDocument({
      label: "Procédure",
      title,
      reference: "SEC-02",
      blocks: [],
    }).toString("latin1");
    const drawn = [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)]
      .map(([, text = ""]) =>
        text.replace(/\\(\d{3})/g, (_, code: string) =>
          String.fromCharCode(parseInt(code, 8)),
        ),
      )
      .join(" ");
    assert.ok(drawn.includes(title), drawn);
  });
});

void describe("provisionHelioMedia", () => {
  void it("starts no other write once it is asked to stop", async () => {
    const stopping = new AbortController();
    const written: string[] = [];
    mock.method(
      mediaLibrary,
      "EnsureMediaFolder",
      async ({ key }: { key: string }) => {
        written.push(key);
        stopping.abort();
        return { status: "created" };
      },
    );
    mock.method(
      mediaLibrary,
      "ImportMediaAsset",
      async ({ key }: { key: string }) => {
        written.push(key);
        return { status: "created" };
      },
    );
    await assert.rejects(provisionHelioMedia(stopping.signal), {
      name: "AbortError",
    });
    assert.strictEqual(written.length, 1);
  });
});
