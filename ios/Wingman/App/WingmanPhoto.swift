import Foundation
import ImageIO
import UniformTypeIdentifiers

enum WingmanPhoto {
    /// Decode only a screen-sized thumbnail. Re-encoding from pixels drops the
    /// original file's location and camera metadata.
    static func jpeg(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2048
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        for quality in [0.88, 0.70, 0.5] {
            let output = NSMutableData()
            guard let dest = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
            let properties = [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary
            CGImageDestinationAddImage(dest, image, properties)
            if CGImageDestinationFinalize(dest), output.length <= 2_000_000 { return output as Data }
        }
        return nil
    }
}
