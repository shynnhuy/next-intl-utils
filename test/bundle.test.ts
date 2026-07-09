import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import * as esbuild from "esbuild";
import { afterEach, describe, expect, it } from "vitest";

import { generateSplitLoaderSource } from "../src/generate-split-loader/index";

const dictionariesPath = path.resolve(__dirname, "../test-dicts");

describe("generated split-loader bundles cleanly and excludes merged JSON", () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("builds with esbuild, no fs, no merged en.json/vi.json in the graph", async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "next-intl-utils-bundle-"));
    const outputPath = path.join(tmpDir, "generated/split-loader.ts");

    const source = generateSplitLoaderSource(dictionariesPath, outputPath);
    mkdirSync(path.dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, source);

    const result = await esbuild.build({
      entryPoints: [outputPath],
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      metafile: true,
      alias: {
        "next-intl-utils/edge": path.resolve(__dirname, "../src/edge/index.ts"),
      },
    });

    const inputPaths = Object.keys(result.metafile.inputs);

    // Split namespace files are pulled in individually.
    expect(inputPaths.some((p) => p.endsWith("/common.json"))).toBe(true);
    expect(
      inputPaths.some((p) => p.endsWith("/business/job/detail/index.json")),
    ).toBe(true);

    // Merged locale files (what request.ts historically imported) never appear.
    expect(inputPaths.some((p) => /\/(en|vi)\.json$/.test(p))).toBe(false);

    // No Node fs module anywhere in the resolved graph or output text.
    expect(inputPaths.some((p) => p === "fs" || p.endsWith("/fs"))).toBe(false);
    const bundleText = result.outputFiles[0].text;
    expect(bundleText).not.toMatch(/require\(["']fs["']\)|from\s*["']fs["']/);
  });
});
