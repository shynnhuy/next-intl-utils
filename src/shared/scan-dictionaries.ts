import { readdirSync } from "fs";
import path from "path";

export type DictionaryFile = {
  locale: string;
  namespace: string;
  absolutePath: string;
};

const isAJSONFilePath = (filePath: string): boolean =>
  filePath.endsWith(".json") && filePath.includes(path.sep);

export const scanDictionaries = (
  dictionariesPath: string,
): DictionaryFile[] => {
  const results: DictionaryFile[] = [];

  try {
    const files = readdirSync(dictionariesPath, { recursive: true });

    for (let filePathIndex = 0; filePathIndex < files.length; filePathIndex++) {
      const file = files[filePathIndex];

      if (typeof file === "string" && isAJSONFilePath(file)) {
        const parts = file.split(path.sep);
        const fileName = parts.pop()!;
        let fileParents = parts;

        if (fileName !== "index.json") {
          const featureName = fileName.replace(".json", "");
          fileParents.push(featureName);
        }

        const [locale, ...namespaceParts] = fileParents;
        const absolutePath = path.resolve(process.cwd(), dictionariesPath, file);

        results.push({
          locale,
          namespace: namespaceParts.join("/"),
          absolutePath,
        });
      }
    }
  } catch (error) {
    console.error(
      "The following error occured scanning dictionaries in next-intl-split.",
      error,
    );
  }

  return results;
};
