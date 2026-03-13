import createNextIntlPlugin from "next-intl/plugin";
import { FSWatcher, watch } from "fs";
import path from "path";

import { mergeMessages } from "../merge";
import { PluginConfig } from "next-intl/dist/types/plugin/types";

let activeWatcher: FSWatcher | undefined;
let activeWatchPath: string | undefined;
let isMerging = false;
let scheduledMerge: NodeJS.Timeout | undefined;
let cleanupRegistered = false;

const closeActiveWatcher = () => {
  if (scheduledMerge) {
    clearTimeout(scheduledMerge);
    scheduledMerge = undefined;
  }

  if (activeWatcher) {
    activeWatcher.close();
    activeWatcher = undefined;
  }

  activeWatchPath = undefined;
  isMerging = false;
};

export default function createNextIntlSplitPlugin({
  dictionariesPath,
  i18nPathOrConfig,
}: {
  dictionariesPath: string;
  i18nPathOrConfig?: string | PluginConfig;
}) {
  mergeMessages(dictionariesPath);

  if (process.env.NODE_ENV === "development") {
    const absolutePath = path.resolve(process.cwd(), dictionariesPath);

    if (activeWatcher && activeWatchPath !== absolutePath) {
      closeActiveWatcher();
    }

    if (!activeWatcher) {
      if (!cleanupRegistered) {
        process.once("exit", closeActiveWatcher);
        process.once("SIGINT", closeActiveWatcher);
        process.once("SIGTERM", closeActiveWatcher);
        cleanupRegistered = true;
      }

      activeWatchPath = absolutePath;
      activeWatcher = watch(
        absolutePath,
        { recursive: true },
        (_eventType, fileName) => {
          if (typeof fileName !== "string" || !fileName.endsWith("index.json")) {
            return;
          }

          if (isMerging) {
            return;
          }

          clearTimeout(scheduledMerge);

          scheduledMerge = setTimeout(() => {
            isMerging = true;

            try {
              mergeMessages(dictionariesPath);
            } finally {
              isMerging = false;
            }
          }, 50);
        },
      );
    }
  }

  return createNextIntlPlugin(i18nPathOrConfig);
}
