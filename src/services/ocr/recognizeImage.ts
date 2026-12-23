import { requireOptionalNativeModule } from "expo";

/**
 * 端末内の文字認識アダプター (docs/specs/screenshot-ocr.md、docs/adr/0015-local-ocr.md)。
 * Android は同梱の ML Kit 日本語モデル、iOS は Vision(modules/nomiico-ocr)。
 * 画像も認識した文字も端末の外へ送らず、ログにも残さない。
 */

export interface OcrLine {
  text: string;
  /** 画像の左上を原点としたピクセル座標。 */
  x: number;
  y: number;
  width: number;
  height: number;
}

interface NomiicoOcrModule {
  recognizeAsync(uri: string): Promise<OcrLine[]>;
}

/** この端末・ビルドでは文字認識を使えない(ネイティブモジュールの無いビルドなど)。 */
export class OcrUnavailableError extends Error {}

const nativeModule = requireOptionalNativeModule<NomiicoOcrModule>("NomiicoOcr");

export async function recognizeImage(uri: string): Promise<OcrLine[]> {
  if (!nativeModule) throw new OcrUnavailableError();
  return nativeModule.recognizeAsync(uri);
}
