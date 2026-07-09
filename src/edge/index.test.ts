import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

import { createSplitMessagesLoader } from "./index";

describe("createSplitMessagesLoader", () => {
  it("merges resolved namespaces into a nested object", async () => {
    const loadSplitMessages = createSplitMessagesLoader({
      en: {
        common: async () => ({ default: { title: "Common" } }),
        "business/job/detail": async () => ({
          default: { title: "Job Detail" },
        }),
      },
    });

    const messages = await loadSplitMessages("en");

    expect(messages).toEqual({
      common: { title: "Common" },
      business: { job: { detail: { title: "Job Detail" } } },
    });
  });

  it("supports loaders that resolve without a default export wrapper", async () => {
    const loadSplitMessages = createSplitMessagesLoader({
      en: {
        common: async () => ({ title: "Common" }),
      },
    });

    const messages = await loadSplitMessages("en");

    expect(messages).toEqual({ common: { title: "Common" } });
  });

  it("throws a predictable error for a locale that was not generated", async () => {
    const loadSplitMessages = createSplitMessagesLoader({
      en: { common: async () => ({ default: {} }) },
    });

    await expect(loadSplitMessages("fr")).rejects.toThrow(
      /no split messages were generated for locale "fr".*Available locales: en/,
    );
  });
});

describe("edge entrypoint has no Node fs dependency", () => {
  it("does not reference fs from src/edge/index.ts", () => {
    const source = readFileSync(path.resolve(__dirname, "index.ts"), "utf-8");
    expect(source).not.toMatch(/from\s+["']fs["']|require\(["']fs["']\)/);
  });

  it("does not reference fs from its local dependency (shared/nested-object.ts)", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../shared/nested-object.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/from\s+["']fs["']|require\(["']fs["']\)/);
  });
});
