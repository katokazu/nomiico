import satori, { type Font } from "satori";

import type { ShareCard } from "@/domain/shareCard";

import fontBase64 from "./NotoSerifJP-Bold.woff.b64";
import { ShareCardArt } from "./ShareCardArt";
import { SHARE_FORMATS, type ShareFormat } from "./shareFormat";

/**
 * シェア画像を端末の中だけで作る: Satori で SVG にし、canvas で PNG にする。
 * フォントは同梱したものを使い、通信はしない(docs/adr/0013-annual-review-dom-components.md)。
 */
let fonts: Font[] | null = null;

function loadFonts(): Font[] {
  if (fonts) return fonts;
  const binary = atob(fontBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  fonts = [{ name: "NotoSerifJP", data: bytes.buffer, weight: 700, style: "normal" }];
  return fonts;
}

function context2d(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas is not available");
  return context;
}

/** 同梱フォントに無い文字(絵文字・珍しい漢字など)は、端末のフォントで描いた絵で補う。 */
async function drawWithDeviceFont(_code: string, text: string): Promise<string> {
  const size = 160;
  const context = context2d(size, size);
  context.font = `700 ${size * 0.86}px serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#fbeee2";
  context.fillText(text, size / 2, size * 0.54, size);
  return context.canvas.toDataURL("image/png");
}

/** PNG の data URL を返す。 */
export async function renderShareImage(card: ShareCard, format: ShareFormat): Promise<string> {
  const { width, height } = SHARE_FORMATS[format];
  const svg = await satori(<ShareCardArt card={card} format={format} />, {
    width,
    height,
    fonts: loadFonts(),
    loadAdditionalAsset: drawWithDeviceFont,
  });
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const context = context2d(width, height);
  context.drawImage(image, 0, 0, width, height);
  return context.canvas.toDataURL("image/png");
}
