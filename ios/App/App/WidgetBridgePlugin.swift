import Foundation
import Capacitor
import WidgetKit

/// Receives the 7-day Group Sky forecast from the web layer (see
/// src/utils/widgetSync.js) and stores it in the shared App Group container
/// where the widget extension reads it, then asks WidgetKit to refresh.
///
/// App-local plugin: registered in AppViewController.capacitorDidLoad(),
/// since Capacitor only auto-registers plugins shipped as SPM/npm packages.
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setForecast", returnType: CAPPluginReturnPromise)
    ]

    static let appGroupId = "group.com.jupiterdigital.astrodigios"
    static let forecastKey = "groupSkyForecast"

    @objc func setForecast(_ call: CAPPluginCall) {
        guard let json = call.getString("forecast") else {
            call.reject("forecast (JSON string) is required")
            return
        }
        guard let defaults = UserDefaults(suiteName: Self.appGroupId) else {
            call.reject("App Group container unavailable")
            return
        }
        defaults.set(json, forKey: Self.forecastKey)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
