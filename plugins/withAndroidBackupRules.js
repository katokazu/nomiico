/**
 * Android の自動バックアップ(クラウド/機種変更)の対象を定める Config Plugin
 * (docs/architecture/data-backup.md)。
 *
 * expo-secure-store 既定のルールは SharedPreferences しか含めず、SQLite(files/SQLite/)と
 * 登録画像(files/images/)がバックアップされなかった。ここで両方を含める。
 * SecureStore は端末固有の鍵で暗号化されており別端末では復号できないため除外したまま
 * (owner_id は DB の app_user から引き継ぐ。src/data/sqlite/ownerId.ts)。
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

const BACKUP_RULES = "nomiico_backup_rules";
const EXTRACTION_RULES = "nomiico_data_extraction_rules";

const RULES = `    <include domain="file" path="SQLite/"/>
    <include domain="file" path="images/"/>
    <include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>`;

const FULL_BACKUP_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 11 以下の Auto Backup。plugins/withAndroidBackupRules.js が生成する。 -->
<full-backup-content>
${RULES}
</full-backup-content>
`;

const indent = (text) => text.replace(/^/gm, "    ");

const EXTRACTION_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 12 以上の Auto Backup / 機種変更。plugins/withAndroidBackupRules.js が生成する。 -->
<data-extraction-rules>
  <cloud-backup>
${indent(RULES)}
  </cloud-backup>
  <device-transfer>
${indent(RULES)}
  </device-transfer>
</data-extraction-rules>
`;

function withBackupRuleFiles(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const xmlDir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res/xml");
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, `${BACKUP_RULES}.xml`), FULL_BACKUP_XML);
      fs.writeFileSync(path.join(xmlDir, `${EXTRACTION_RULES}.xml`), EXTRACTION_XML);
      return cfg;
    },
  ]);
}

function withBackupRuleManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$["android:allowBackup"] = "true";
    app.$["android:fullBackupContent"] = `@xml/${BACKUP_RULES}`;
    app.$["android:dataExtractionRules"] = `@xml/${EXTRACTION_RULES}`;
    return cfg;
  });
}

module.exports = function withAndroidBackupRules(config) {
  return withBackupRuleManifest(withBackupRuleFiles(config));
};
