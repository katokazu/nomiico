package expo.modules.nomiicoocr

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * 端末内の文字認識 (docs/adr/0015-local-ocr.md)。
 * 同梱の ML Kit 日本語モデルだけを使う。認識した文字はログに出さず、呼び出し元へ返すだけにする。
 */
class NomiicoOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NomiicoOcr")

    AsyncFunction("recognizeAsync") { uri: String, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      // fromFilePath は EXIF の向きを反映する。
      val image = InputImage.fromFilePath(context, Uri.parse(uri))
      val recognizer = TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
      recognizer.process(image)
        .addOnSuccessListener { result ->
          val lines = result.textBlocks.flatMap { it.lines }.map { line ->
            val box = line.boundingBox
            mapOf(
              "text" to line.text,
              "x" to (box?.left ?: 0),
              "y" to (box?.top ?: 0),
              "width" to (box?.width() ?: 0),
              "height" to (box?.height() ?: 0)
            )
          }
          promise.resolve(lines)
        }
        .addOnFailureListener { error ->
          promise.reject(CodedException("ERR_OCR_FAILED", "Text recognition failed", error))
        }
        .addOnCompleteListener { recognizer.close() }
    }
  }
}
