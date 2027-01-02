// Separate from the automation helper. The sole operation reads bounds and
// fullscreen state. No titles, document identifiers, window lists or images.
import Foundation
import ApplicationServices

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
    return result
}

func sample() -> [String: Any] {
    guard AXIsProcessTrusted() else { return ["error": "permission"] }
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 0.2)
    guard let front = attribute(system, kAXFocusedApplicationAttribute),
          CFGetTypeID(front) == AXUIElementGetTypeID() else { return [:] }
    let app = front as! AXUIElement
    var pid: pid_t = 0
    guard AXUIElementGetPid(app, &pid) == .success, pid != getppid(),
          let focus = attribute(app, kAXFocusedWindowAttribute),
          CFGetTypeID(focus) == AXUIElementGetTypeID() else { return [:] }
    let window = focus as! AXUIElement
    var point = CGPoint.zero
    var size = CGSize.zero
    let fullscreen = attribute(window, "AXFullScreen") as? Bool ?? false
    guard let pos = attribute(window, kAXPositionAttribute),
          let dim = attribute(window, kAXSizeAttribute),
          CFGetTypeID(pos) == AXValueGetTypeID(), CFGetTypeID(dim) == AXValueGetTypeID(),
          AXValueGetValue(pos as! AXValue, .cgPoint, &point),
          AXValueGetValue(dim as! AXValue, .cgSize, &size) else { return ["fullscreen": fullscreen] }
    return ["x": point.x, "y": point.y, "width": size.width, "height": size.height,
            "fullscreen": fullscreen]
}

while let request = readLine(), request == "bounds" {
    autoreleasepool {
        if let data = try? JSONSerialization.data(withJSONObject: sample()) {
            print(String(decoding: data, as: UTF8.self))
        } else { print("{}") }
        fflush(stdout)
    }
}
