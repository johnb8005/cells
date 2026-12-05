// Release builds shrink the code with R8, which dropped the constructor
// WorkManager's Room database is created through by reflection
// (NoSuchMethodException: WorkDatabase_Impl.<init> at startup). WorkManager
// runs the background mail check (modules/desk-mail-watch), so keep it.
const { withDangerousMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

const RULES = `
# WorkManager and its Room database, created by reflection (plugins/withWorkManagerKeepRules.js)
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class * extends androidx.work.ListenableWorker { <init>(android.content.Context, androidx.work.WorkerParameters); }
`;

module.exports = function withWorkManagerKeepRules(config) {
  return withDangerousMod(config, [
    "android",
    async (config) => {
      const file = path.join(
        config.modRequest.platformProjectRoot,
        "app/proguard-rules.pro",
      );
      const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      if (!current.includes("withWorkManagerKeepRules"))
        fs.writeFileSync(file, current + RULES);
      return config;
    },
  ]);
};
