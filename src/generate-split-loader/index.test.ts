import { mkdtempSync, readFileSync, rmSync, statSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { generateSplitLoader, generateSplitLoaderSource } from "./index";

const dictionariesPath = path.resolve(__dirname, "../../test-dicts");

describe("generateSplitLoaderSource", () => {
  it("includes an import entry for every namespace file, for every locale", () => {
    const outputPath = path.resolve(
      __dirname,
      "../../test-dicts-generated/split-loader.ts",
    );

    const source = generateSplitLoaderSource(dictionariesPath, outputPath);

    expect(source).toContain('import { createSplitMessagesLoader } from "next-intl-utils/edge";');

    for (const locale of ["en", "vi"]) {
      for (const namespace of ["common", "home", "business/job/detail"]) {
        expect(source).toContain(`"${namespace}": () => import(`);
      }
      expect(source).toContain(`"${locale}": {`);
    }
  });

  it("computes import paths relative to the output file's directory", () => {
    const outputPath = path.resolve(
      __dirname,
      "../../test-dicts-generated/split-loader.ts",
    );

    const source = generateSplitLoaderSource(dictionariesPath, outputPath);

    expect(source).toContain("../test-dicts/en/common.json");
    expect(source).toContain("../test-dicts/en/business/job/detail/index.json");
  });

  it("produces deterministic output (sorted locales and namespaces)", () => {
    const outputPath = path.resolve(
      __dirname,
      "../../test-dicts-generated/split-loader.ts",
    );

    const first = generateSplitLoaderSource(dictionariesPath, outputPath);
    const second = generateSplitLoaderSource(dictionariesPath, outputPath);

    expect(first).toBe(second);

    const enIndex = first.indexOf('"en": {');
    const viIndex = first.indexOf('"vi": {');
    expect(enIndex).toBeGreaterThanOrEqual(0);
    expect(enIndex).toBeLessThan(viIndex);
  });
});

describe("generateSplitLoader", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "next-intl-utils-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("writes the generated file to the output path", () => {
    const outputPath = path.join(tmpDir, "generated/split-loader.ts");

    generateSplitLoader(dictionariesPath, outputPath);

    const content = readFileSync(outputPath, "utf-8");
    expect(content).toContain("export const loadSplitMessages = createSplitMessagesLoader({");
  });

  it("does not rewrite the file when content is unchanged", () => {
    const outputPath = path.join(tmpDir, "generated/split-loader.ts");

    generateSplitLoader(dictionariesPath, outputPath);
    const firstMtime = statSync(outputPath).mtimeMs;

    generateSplitLoader(dictionariesPath, outputPath);
    const secondMtime = statSync(outputPath).mtimeMs;

    expect(secondMtime).toBe(firstMtime);
  });
});
