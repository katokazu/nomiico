const fs = require("fs");
const os = require("os");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const androidDir = path.join(projectRoot, "android");
const localPropertiesPath = path.join(androidDir, "local.properties");

function defaultAndroidSdkPath() {
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, "Android", "Sdk");
  }

  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Android", "sdk");
  }

  return path.join(os.homedir(), "Android", "Sdk");
}

function resolveAndroidSdkPath() {
  return (
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    defaultAndroidSdkPath()
  );
}

if (!fs.existsSync(androidDir)) {
  console.error(
    "android/ was not found. Run `npx expo prebuild --platform android` first.",
  );
  process.exit(1);
}

const sdkPath = resolveAndroidSdkPath();

if (!fs.existsSync(sdkPath)) {
  console.error(
    `Android SDK was not found at ${sdkPath}. Set ANDROID_HOME or ANDROID_SDK_ROOT.`,
  );
  process.exit(1);
}

const normalizedSdkPath = sdkPath.replace(/\\/g, "/");
const content = `sdk.dir=${normalizedSdkPath}\n`;

if (fs.existsSync(localPropertiesPath)) {
  const currentContent = fs.readFileSync(localPropertiesPath, "utf8");

  if (currentContent === content) {
    console.log(`android/local.properties already points to ${normalizedSdkPath}`);
    process.exit(0);
  }
}

fs.writeFileSync(localPropertiesPath, content, "utf8");
console.log(`Wrote android/local.properties for ${normalizedSdkPath}`);
