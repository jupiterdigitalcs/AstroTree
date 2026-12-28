import UIKit
import Capacitor

/// Custom bridge view controller so app-local plugins can be registered.
/// Capacitor auto-registers packaged plugins only; anything defined inside
/// the app target has to be handed to the bridge here. Main.storyboard
/// points at this class.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetBridgePlugin())
    }
}
