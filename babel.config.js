/**
 * cal-heatmap は言語ファイルを import("dayjs/locale/" + 名前) で読む箇所を持ち、Metro は
 * 中身が実行時に決まる import を含むファイルをビルドできない。言語は名前で指定せず
 * (src/ui/wrapped/charts.tsx)そこを通らないため、呼ばれたら失敗する処理に置き換える。
 */
function rejectDynamicImports({ types: t, template }) {
  const rejected = template.expression("Promise.reject(new Error('dynamic import is disabled'))");
  return {
    visitor: {
      CallExpression(path, state) {
        if (!/node_modules[\\/]cal-heatmap[\\/]/.test(state.filename ?? "")) return;
        if (t.isImport(path.node.callee) && !t.isStringLiteral(path.node.arguments[0])) {
          path.replaceWith(rejected());
        }
      },
    },
  };
}

module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    plugins: [["inline-import", { extensions: [".sql", ".b64"] }], rejectDynamicImports],
  };
};
