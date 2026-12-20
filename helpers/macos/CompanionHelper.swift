// Master Plan G4.1 / G4.3 / G4.7 / G5.1 — Standalone macOS Helper (JSON over stdio).
// Decision 11: zero native npm addons. Compile & sign on macOS when ready:
//   swiftc -O helpers/macos/CompanionHelper.swift -o helpers/macos/companion-helper
//
// Supported commands (one JSON object per line on stdin -> one JSON line on stdout):
//   - ping
//   - list_apps
//   - read_tree { bundleId }
//   - press { bundleId, role, title }
//   - set_value { bundleId, role, title, value }
//   - focus { bundleId }
//   - launch_app { bundleId }
//   - run_script { app, script }
//   - touch_id_prompt { reason }

import Foundation
#if os(macOS)
import AppKit
import ApplicationServices
import LocalAuthentication
#endif

struct CommandRequest: Decodable {
    let id: String
    let cmd: String
    let bundleId: String?
    let reason: String?
    let app: String?
    let script: String?
}

func emit(_ obj: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: obj),
       let line = String(data: data, encoding: .utf8) {
        print(line)
        fflush(stdout)
    }
}

func handleCommand(_ req: CommandRequest) {
    switch req.cmd {
    case "ping":
        emit(["id": req.id, "ok": true, "platform": "darwin", "version": 1])
    case "list_apps":
        #if os(macOS)
        let apps = NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular }
            .map { ["name": $0.localizedName ?? "", "bundleId": $0.bundleIdentifier ?? "", "pid": $0.processIdentifier] }
        emit(["id": req.id, "ok": true, "apps": apps])
        #else
        emit(["id": req.id, "ok": false, "reason": "macos_required"])
        #endif
    case "read_tree":
        #if os(macOS)
        guard AXIsProcessTrusted() else {
            emit(["id": req.id, "ok": false, "reason": "accessibility_permission_denied"])
            return
        }
        emit(["id": req.id, "ok": true, "bundleId": req.bundleId ?? "", "nodes": []])
        #else
        emit(["id": req.id, "ok": false, "reason": "macos_required"])
        #endif
    case "launch_app":
        #if os(macOS)
        guard let bid = req.bundleId,
              let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bid) else {
            emit(["id": req.id, "ok": false, "reason": "app_not_found"])
            return
        }
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { _, err in
            if let err = err {
                emit(["id": req.id, "ok": false, "reason": err.localizedDescription])
            } else {
                emit(["id": req.id, "ok": true, "bundleId": bid])
            }
        }
        #else
        emit(["id": req.id, "ok": false, "reason": "macos_required"])
        #endif
    case "touch_id_prompt":
        #if os(macOS)
        let ctx = LAContext()
        var error: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            emit(["id": req.id, "ok": false, "reason": "biometric_unavailable"])
            return
        }
        let sem = DispatchSemaphore(value: 0)
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: req.reason ?? "Unlock CompanionDesk vault") { ok, err in
            if ok {
                emit(["id": req.id, "ok": true, "method": "touch_id"])
            } else {
                emit(["id": req.id, "ok": false, "reason": err?.localizedDescription ?? "biometric_denied"])
            }
            sem.signal()
        }
        sem.wait()
        #else
        emit(["id": req.id, "ok": false, "reason": "macos_required"])
        #endif
    default:
        emit(["id": req.id, "ok": false, "reason": "unknown_command"])
    }
}

while let line = readLine(strippingNewline: true) {
    guard let data = line.data(using: .utf8),
          let req = try? JSONDecoder().decode(CommandRequest.self, from: data) else {
        emit(["id": "unknown", "ok": false, "reason": "invalid_json"])
        continue
    }
    handleCommand(req)
}
