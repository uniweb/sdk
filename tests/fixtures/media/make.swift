// Writes camera-like test images with Apple's ImageIO, and reads back what an image file
// carries, so the upload-preparation tests check against a writer and a reader we do not own.
//
//   swift make.swift write <dir>      → photo.jpg, photo.png, photo.heic, photo.tiff, still.gif
//   swift make.swift read <file>…     → one JSON line per file: gps, make, orientation, profile
//   photo.avif is photo.heic re-encoded by Apple's own AVIF writer: `sips -s format avif photo.heic --out photo.avif`
import Foundation
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers

func pattern(width: Int, height: Int) -> CGImage {
    let space = CGColorSpace(name: CGColorSpace.displayP3)!
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    // Four quadrants, so a turn or a flip is visible in the pixels.
    let colors: [(CGFloat, CGFloat, CGFloat)] = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0)]
    for (i, c) in colors.enumerated() {
        ctx.setFillColor(red: c.0, green: c.1, blue: c.2, alpha: 1)
        ctx.fill(CGRect(x: (i % 2) * width / 2, y: (i / 2) * height / 2, width: width / 2, height: height / 2))
    }
    return ctx.makeImage()!
}

func write(_ image: CGImage, to url: URL, type: UTType, orientation: Int) {
    let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)!
    let props: [CFString: Any] = [
        kCGImagePropertyOrientation: orientation,
        kCGImagePropertyTIFFDictionary: [
            kCGImagePropertyTIFFMake: "TestCam",
            kCGImagePropertyTIFFModel: "T1",
            kCGImagePropertyTIFFOrientation: orientation,
        ],
        kCGImagePropertyExifDictionary: [
            kCGImagePropertyExifDateTimeOriginal: "2026:11:12 10:00:00",
            kCGImagePropertyExifLensModel: "Test Lens 26mm",
        ],
        kCGImagePropertyGPSDictionary: [
            kCGImagePropertyGPSLatitude: 45.4215, kCGImagePropertyGPSLatitudeRef: "N",
            kCGImagePropertyGPSLongitude: 75.6972, kCGImagePropertyGPSLongitudeRef: "W",
        ],
        kCGImageDestinationLossyCompressionQuality: 0.9,
    ]
    CGImageDestinationAddImage(dest, image, props as CFDictionary)
    if !CGImageDestinationFinalize(dest) { print("FAILED \(url.lastPathComponent)") }
}

func read(_ path: String) -> String {
    let url = URL(fileURLWithPath: path)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else {
        return "{\"file\":\"\(url.lastPathComponent)\",\"readable\":false}"
    }
    let gps = p[kCGImagePropertyGPSDictionary] != nil
    let tiff = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
    let exif = p[kCGImagePropertyExifDictionary] as? [CFString: Any]
    let make = (tiff?[kCGImagePropertyTIFFMake] as? String) ?? ""
    let lens = (exif?[kCGImagePropertyExifLensModel] as? String) ?? ""
    let orientation = (p[kCGImagePropertyOrientation] as? Int) ?? 1
    let profile = (p[kCGImagePropertyProfileName] as? String) ?? ""
    let w = (p[kCGImagePropertyPixelWidth] as? Int) ?? 0
    let h = (p[kCGImagePropertyPixelHeight] as? Int) ?? 0
    let frames = CGImageSourceGetCount(src)
    return "{\"file\":\"\(url.lastPathComponent)\",\"readable\":true,\"gps\":\(gps),\"make\":\"\(make)\",\"lens\":\"\(lens)\",\"orientation\":\(orientation),\"profile\":\"\(profile)\",\"size\":\"\(w)x\(h)\",\"frames\":\(frames)}"
}

let args = CommandLine.arguments
if args.count >= 3 && args[1] == "write" {
    let dir = URL(fileURLWithPath: args[2])
    let img = pattern(width: 64, height: 48)
    write(img, to: dir.appendingPathComponent("photo.jpg"), type: .jpeg, orientation: 6)
    write(img, to: dir.appendingPathComponent("upright.jpg"), type: .jpeg, orientation: 1)
    write(img, to: dir.appendingPathComponent("photo.png"), type: .png, orientation: 1)
    write(img, to: dir.appendingPathComponent("photo.heic"), type: .heic, orientation: 6)
    write(img, to: dir.appendingPathComponent("photo.tiff"), type: .tiff, orientation: 1)
    write(img, to: dir.appendingPathComponent("still.gif"), type: .gif, orientation: 1)
} else if args.count >= 3 && args[1] == "read" {
    for path in args.dropFirst(2) { print(read(path)) }
} else {
    print("usage: make.swift write <dir> | read <file>…")
}
