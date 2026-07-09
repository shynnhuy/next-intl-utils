import { existsSync, readFileSync } from "fs";
import { AbstractIntlMessages } from "next-intl";
import path from "path";

import { writeMessages } from "../write";
import { createNestedObject } from "../shared/nested-object";
import { scanDictionaries } from "../shared/scan-dictionaries";

const doesPathExist = (pathToCheck: string) => existsSync(pathToCheck);

export const loadI18nTranslations = (
  dictionariesPath: string,
  locale: string,
  enableTypeCheck?: boolean,
) => {
  const allMessages = loadMessages(dictionariesPath);

  const localeMessages = Object.entries(allMessages).filter(
    (localeMessage) => localeMessage[0] === locale,
  )[0][1];

  if (enableTypeCheck) {
    const absolutePath = path.resolve(process.cwd(), dictionariesPath);

    const pathExist = doesPathExist(absolutePath);

    if (pathExist) {
      writeMessages(absolutePath, allMessages, { muteLogs: true });
    }
  }

  return localeMessages as AbstractIntlMessages;
};

export const loadMessages = (dictionariesPath: string) => {
  let messages: { [key: string]: any } = {};

  try {
    const files = scanDictionaries(dictionariesPath);

    for (const { locale, namespace, absolutePath } of files) {
      const fileMessages = JSON.parse(readFileSync(absolutePath, "utf-8"));
      const fileParents = namespace ? [locale, ...namespace.split("/")] : [locale];

      const { lastKey } = createNestedObject(messages, fileParents);

      Object.assign(lastKey, fileMessages);
    }
  } catch (error) {
    console.error(
      "The following error occured in loader in next-intl-split.",
      error,
    );
  }

  return messages;
};
