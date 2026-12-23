// シェア画像(src/ui/share)に同梱するフォントを作り直す。普段のビルドでは使わない。
//
//   空のフォルダで: npm i @expo-google-fonts/noto-serif-jp subset-font
//   リポジトリで:   node scripts/build-share-font.mjs <そのフォルダ>
//
// 収録するのは英数・かな・記号と JIS 第1・第2水準の漢字。外れた文字(絵文字など)は、
// 描画時に端末のフォントで補う(src/ui/share/renderShareImage.ts)。
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const from = createRequire(join(resolve(process.argv[2] ?? "."), "package.json"));
const subsetFont = from("subset-font");
const source = from.resolve("@expo-google-fonts/noto-serif-jp/700Bold/NotoSerifJP_700Bold.ttf");

const chars = new Set();
for (let code = 0x20; code < 0x7f; code++) chars.add(String.fromCodePoint(code));
for (let code = 0xa0; code < 0x180; code++) chars.add(String.fromCodePoint(code));
// EUC-JP の 1〜84 区 = JIS X 0208 の全文字(英数・かな・記号・第1・第2水準漢字)。
const decoder = new TextDecoder("euc-jp");
for (let row = 1; row <= 84; row++)
  for (let cell = 1; cell <= 94; cell++) {
    const char = decoder.decode(Uint8Array.of(0xa0 + row, 0xa0 + cell));
    if (!char.includes("\ufffd")) chars.add(char);
  }
for (const char of "〜−‐–—―･・①②③④⑤⑥⑦⑧⑨⑩♡♥髙﨑") chars.add(char);

const font = await subsetFont(await readFile(source), [...chars].join(""), {
  targetFormat: "woff",
});
await writeFile("src/ui/share/NotoSerifJP-Bold.woff.b64", font.toString("base64"));
console.log(`${chars.size} 文字 / ${(font.length / 1024 / 1024).toFixed(2)} MB`);
