// swift-tools-version: 5.10
// llama.cpp's own prebuilt framework (MIT, see NOTICE), pinned to one release by its checksum. b10373 is the newest
// that also runs in the iOS simulator. The code imports it as `llama`.
import PackageDescription

let package = Package(
    name: "Llama",
    platforms: [.iOS("18.0")],
    products: [.library(name: "Llama", targets: ["LlamaFramework"])],
    targets: [
        .binaryTarget(
            name: "LlamaFramework",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b10373/llama-b10373-xcframework.zip",
            checksum: "5ec609c458987e1992be7ce30718edc643d80870568bf977bff37d475641894b"
        ),
    ]
)
