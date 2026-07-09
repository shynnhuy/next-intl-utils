import { AbstractIntlMessages } from "next-intl";

import { createNestedObject } from "../shared/nested-object";

export type NamespaceLoader = () => Promise<{ default: unknown } | unknown>;
export type LocaleLoaders = Record<string, NamespaceLoader>;
export type SplitLoadersMap = Record<string, LocaleLoaders>;

const resolveModule = (mod: { default: unknown } | unknown) =>
  mod && typeof mod === "object" && "default" in (mod as object)
    ? (mod as { default: unknown }).default
    : mod;

export const createSplitMessagesLoader = (loaders: SplitLoadersMap) => {
  return async (locale: string): Promise<AbstractIntlMessages> => {
    const localeLoaders = loaders[locale];

    if (!localeLoaders) {
      const availableLocales = Object.keys(loaders).join(", ") || "none";

      throw new Error(
        `next-intl-utils: no split messages were generated for locale "${locale}". Available locales: ${availableLocales}.`,
      );
    }

    const entries = Object.entries(localeLoaders);

    const resolved = await Promise.all(
      entries.map(async ([namespace, load]) => {
        const mod = await load();
        return [namespace, resolveModule(mod)] as const;
      }),
    );

    const messages: { [key: string]: any } = {};

    for (const [namespace, data] of resolved) {
      const keys = namespace ? namespace.split("/") : [];
      const { lastKey } = createNestedObject(messages, keys);

      Object.assign(lastKey, data);
    }

    return messages as AbstractIntlMessages;
  };
};
