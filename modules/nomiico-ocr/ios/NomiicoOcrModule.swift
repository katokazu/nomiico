import ExpoModulesCore
import ImageIO
import Vision

/// 端末内の文字認識 (docs/adr/0015-local-ocr.md)。
/// Vision だけを使い、認識した文字はログに出さず呼び出し元へ返すだけにする。
public class NomiicoOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NomiicoOcr")

    AsyncFunction("recognizeAsync") { (url: URL) -> [[String: Any]] in
      guard
        let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
      else {
        throw OcrImageUnreadableException()
      }
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
      let rawOrientation = properties?[kCGImagePropertyOrientation] as? UInt32 ?? 1
      let orientation = CGImagePropertyOrientation(rawValue: rawOrientation) ?? .up
      let swapsSides = rawOrientation >= 5
      let width = CGFloat(swapsSides ? image.height : image.width)
      let height = CGFloat(swapsSides ? image.width : image.height)

      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["ja-JP", "en-US"]
      try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])

      return (request.results ?? []).compactMap { observation in
        guard let text = observation.topCandidates(1).first?.string else {
          return nil
        }
        // Vision の座標は左下原点の 0..1。左上原点のピクセルに直して Android と揃える。
        let box = observation.boundingBox
        return [
          "text": text,
          "x": box.minX * width,
          "y": (1 - box.maxY) * height,
          "width": box.width * width,
          "height": box.height * height
        ]
      }
    }
  }
}

internal final class OcrImageUnreadableException: Exception {
  override var reason: String {
    "The image could not be read"
  }
}
