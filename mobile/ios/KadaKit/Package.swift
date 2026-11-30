// swift-tools-version: 5.9
import PackageDescription

let package = Package(name: "KadaKit", platforms: [.iOS(.v17)], products: [.library(name: "KadaKit", targets: ["KadaKit"])], targets: [.target(name: "KadaKit")])
