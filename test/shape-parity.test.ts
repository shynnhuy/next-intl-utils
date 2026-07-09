import { describe, expect, it } from "vitest";

import { createSplitMessagesLoader } from "../src/edge/index";
import { loadI18nTranslations } from "../src/load/index";

describe("split loader output shape parity", () => {
  it("matches loadI18nTranslations for the same fixture locale (en)", async () => {
    const loadSplitMessages = createSplitMessagesLoader({
      en: {
        common: () => import("../test-dicts/en/common.json"),
        home: () => import("../test-dicts/en/home/index.json"),
        "business/job/detail": () =>
          import("../test-dicts/en/business/job/detail/index.json"),
      },
    });

    const splitMessages = await loadSplitMessages("en");
    const mergedMessages = loadI18nTranslations("./test-dicts", "en");

    expect(splitMessages).toEqual(mergedMessages);
  });

  it("preserves nested namespaces (business/job/detail -> messages.business.job.detail)", async () => {
    const loadSplitMessages = createSplitMessagesLoader({
      vi: {
        common: () => import("../test-dicts/vi/common/index.json"),
        home: () => import("../test-dicts/vi/home/index.json"),
        "business/job/detail": () =>
          import("../test-dicts/vi/business/job/detail/index.json"),
      },
    });

    const messages = await loadSplitMessages("vi");

    expect(messages.common).toEqual({ title: "Chung" });
    expect(messages.business).toEqual({
      job: { detail: { title: "Chi tiết công việc" } },
    });
  });
});
