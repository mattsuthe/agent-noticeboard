import ExpoModulesCore
import UIKit

// A non-interactive background. React Native owns layout, text and gestures.
final class GlassMaterial: ExpoView {
  private let material = UIVisualEffectView(effect: UIGlassEffect(style: .regular))

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    material.cornerConfiguration = .capsule()
    material.frame = bounds
    material.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(material)
  }
}
