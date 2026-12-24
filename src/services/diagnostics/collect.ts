import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { FREE_SPACE_MARGIN_BYTES } from "@/config/backup";
import { localSqliteRepository } from "@/data/sqlite";
import migrations from "@/data/sqlite/migrations/migrations";
import { findBrokenImages } from "@/services/media/imageCheck";
import { listStoredImages } from "@/services/media/unusedImages";
import { expoNotifier } from "@/services/notifications/expoNotifier";
import { getStartupTimes } from "@/services/startup";

import type { DiagnosticsInput } from "./diagnostics";

export function appEnvironment(): Pick<DiagnosticsInput, "appVersion" | "platform"> {
  return {
    appVersion: Constants.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "不明",
    platform: `${Platform.OS} ${Platform.Version}`,
  };
}

export const EXPECTED_SCHEMA_VERSION = migrations.journal.entries.length;

const attempt = <T>(run: () => Promise<T>): Promise<T | undefined> =>
  Promise.resolve()
    .then(run)
    .catch(() => undefined);

/** 項目ごとに調べる。1つ失敗しても、ほかの項目は見せる。 */
export async function collectDiagnostics(): Promise<DiagnosticsInput> {
  const { diagnostics, images, settings } = localSqliteRepository;
  const applied = await attempt(() => diagnostics.schemaVersion());
  return {
    ...appEnvironment(),
    schema: applied === undefined ? undefined : { applied, expected: EXPECTED_SCHEMA_VERSION },
    healthy: await attempt(() => diagnostics.isHealthy()),
    counts: await attempt(() => diagnostics.counts()),
    images: await attempt(async () => {
      const files = await listStoredImages();
      return {
        count: files.length,
        bytes: files.reduce((total, file) => total + file.size, 0),
        broken: (await findBrokenImages(await images.listReferences())).length,
      };
    }),
    freeBytes: await attempt(() => FileSystem.getFreeDiskStorageAsync()),
    notifications: await attempt(async () => ({
      enabled: (await settings.getSettings()).notificationsEnabled,
      permission: await expoNotifier.getPermission(),
      scheduled: (await Notifications.getAllScheduledNotificationsAsync()).length,
    })),
    exports: await attempt(async () => {
      const { csvExport, fullExport } = await settings.getPreferences();
      return { csv: csvExport, full: fullExport };
    }),
    startup: getStartupTimes(),
    lowSpaceBytes: FREE_SPACE_MARGIN_BYTES * 2,
  };
}
