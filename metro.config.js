const { dirname, join } = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Drizzleのマイグレーションファイル(.sql)をそのままrequireできるようにする
// (docs/database/schema.md #マイグレーション)。
config.resolver.sourceExts.push("sql", "b64");

// tslib の ESM 版の入口は中で CommonJS 版の default を読むが、Metro では undefined になり、
// ECharts(年間振り返りのグラフ)が読み込み時に落ちる。ECharts からは default を介さない版を使わせる。
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const from = context.originModulePath;
  if (moduleName === "tslib" && /node_modules[\\/](echarts|zrender)[\\/]/.test(from)) {
    const root = dirname(require.resolve("tslib", { paths: [dirname(from)] }));
    return { type: "sourceFile", filePath: join(root, "tslib.es6.js") };
  }
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
