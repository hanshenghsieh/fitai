// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.1"),
        .package(name: "CapacitorApp", path: "../NativePlugins/CapacitorApp"),
        .package(name: "CapacitorBarcodeScanner", path: "../NativePlugins/CapacitorBarcodeScanner"),
        .package(name: "CapacitorCamera", path: "../NativePlugins/CapacitorCamera"),
        .package(name: "CapacitorLocalNotifications", path: "../NativePlugins/CapacitorLocalNotifications"),
        .package(name: "CapacitorSplashScreen", path: "../NativePlugins/CapacitorSplashScreen"),
        .package(name: "CapacitorStatusBar", path: "../NativePlugins/CapacitorStatusBar"),
        .package(name: "RevenuecatPurchasesCapacitor", path: "../NativePlugins/RevenuecatPurchasesCapacitor")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "CapacitorApp", package: "CapacitorApp"),
                .product(name: "CapacitorBarcodeScanner", package: "CapacitorBarcodeScanner"),
                .product(name: "CapacitorCamera", package: "CapacitorCamera"),
                .product(name: "CapacitorLocalNotifications", package: "CapacitorLocalNotifications"),
                .product(name: "CapacitorSplashScreen", package: "CapacitorSplashScreen"),
                .product(name: "CapacitorStatusBar", package: "CapacitorStatusBar"),
                .product(name: "RevenuecatPurchasesCapacitor", package: "RevenuecatPurchasesCapacitor")
            ]
        )
    ]
)
