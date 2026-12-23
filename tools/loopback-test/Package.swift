// swift-tools-version:5.9
// Builds the app's own Loopback.swift on Linux so a real WireGuard client can be pointed at it.
import PackageDescription
let package = Package(name: "loopback", dependencies: [.package(url: "https://github.com/apple/swift-crypto.git", from: "3.0.0")],
    targets: [.executableTarget(name: "loopback", dependencies: [.product(name: "Crypto", package: "swift-crypto")])])
