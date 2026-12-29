import AppKit
import WebKit
import AuthenticationServices
import UserNotifications

let home = "https://loadlight.vercel.app"
let center = UNUserNotificationCenter.current()

struct Alert: Codable, Equatable {
    let id: String
    let title: String
    let body: String
    let fire: Double
    let time: Double
}

@MainActor
final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply, ASWebAuthenticationPresentationContextProviding, UNUserNotificationCenterDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var auth: ASWebAuthenticationSession?
    var serial: Task<Void, Never>?
    var last: [String: Alert] = [:]
    let defaults = UserDefaults.standard

    func applicationDidFinishLaunching(_ note: Notification) {
        center.delegate = self
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "loadLight")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect: NSRect(x:0,y:0,width:1120,height:760), styleMask:[.titled,.resizable,.closable,.miniaturizable], backing:.buffered,defer:false)
        window.title = "LoadLight"
        window.contentView = web
        window.minSize = NSSize(width:420,height:500)
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("Workspace")
        let menu = NSMenu()
        func section(_ title:String) -> NSMenu {
            let item = menu.addItem(withTitle:title,action:nil,keyEquivalent:"")
            let sub = NSMenu(title:title)
            item.submenu = sub
            return sub
        }
        let app = section("LoadLight")
        app.addItem(withTitle:"Settings…",action:#selector(settings),keyEquivalent:",").target = self
        app.addItem(withTitle:"Send Test Notification",action:#selector(testAlert),keyEquivalent:"").target = self
        app.addItem(withTitle:"Hide LoadLight",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"Quit LoadLight",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let edit = section("Edit")
        for (label, key, selector) in [("Undo","z","undo:"),("Cut","x","cut:"),("Copy","c","copy:"),("Paste","v","paste:"),("Select All","a","selectAll:")] {
            edit.addItem(withTitle:label,action:Selector(selector),keyEquivalent:key)
        }
        let view = section("Window")
        view.addItem(withTitle:"Reload",action:#selector(refresh),keyEquivalent:"r").target = self
        view.addItem(withTitle:"Back",action:#selector(back),keyEquivalent:"[").target = self
        view.addItem(withTitle:"Minimize",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        view.addItem(withTitle:"Close",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        NSApp.mainMenu = menu
        openPage("/dashboard")
        NSApp.activate(ignoringOtherApps:true)
    }

    func openPage(_ path: String) {
        window.makeKeyAndOrderFront(nil)
        web.load(URLRequest(url:URL(string:home + path)!))
    }
    @objc func testAlert() {
        Task {
            do {
                let message = try await requestNotifications(test:true)
                if message.hasPrefix("Test sent") { return }
                let alert = NSAlert()
                alert.messageText = message
                await alert.beginSheetModal(for: window)
            } catch { await NSAlert(error:error).beginSheetModal(for:window) }
        }
    }
    func requestNotifications(test:Bool) async throws -> String {
        guard try await center.requestAuthorization(options:[.alert,.sound]) else {
            return "Allow LoadLight in System Settings → Notifications."
        }
        guard test else { return "ok" }
        let content = UNMutableNotificationContent()
        content.title = "LoadLight"
        content.body = "Mac reminders are ready."
        content.sound = .default
        try await center.add(UNNotificationRequest(identifier:"test",content:content,trigger:nil))
        return "Test sent to macOS. Check Notification Center."
    }
    @objc func settings() { openPage("/settings") }
    @objc func refresh() { web.reload() }
    @objc func back() { web.goBack() }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        web?.evaluateJavaScript("window.dispatchEvent(new Event('loadlight:mac-sync'))")
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }

    func allowed(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == "loadlight.vercel.app" && (url.port == nil || url.port == 443)
    }
    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if allowed(url) && action.targetFrame != nil { decisionHandler(.allow); return }
        if action.navigationType == .linkActivated || action.targetFrame == nil {
            if allowed(url) { view.load(action.request) }
            else if ["http","https","mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
        }
        decisionHandler(.cancel)
    }
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        let alert = NSAlert()
        alert.messageText = "LoadLight couldn’t connect"
        alert.informativeText = "Check your internet connection and try again. Saved Mac reminders stay scheduled."
        alert.addButton(withTitle:"Retry")
        alert.addButton(withTitle:"Cancel")
        alert.beginSheetModal(for: window) { response in
            if response == .alertFirstButtonReturn { self.openPage("/dashboard") }
        }
    }
    func webView(_ view: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle:"OK")
        alert.addButton(withTitle:"Cancel")
        alert.beginSheetModal(for:window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func google(_ challenge:String, _ reply: @escaping (Any?, String?) -> Void) {
        guard auth == nil, challenge.range(of:"^[A-Za-z0-9_-]{43}$", options:.regularExpression) != nil else { reply(nil,"Invalid request"); return }
        let state = UUID().uuidString
        let url = URL(string:home + "/auth/mac?challenge=" + challenge + "&state=" + state)!
        auth = ASWebAuthenticationSession(url:url,callbackURLScheme:"loadlight-mac") { url, _ in
            self.auth = nil
            let items = url.flatMap { URLComponents(url:$0,resolvingAgainstBaseURL:false)?.queryItems }
            guard url?.host == "signin", items?.first(where:{$0.name == "state"})?.value == state,
                  let code = items?.first(where:{$0.name == "code"})?.value else { reply(nil,"Sign-in canceled"); return }
            reply(code,nil)
        }
        auth?.presentationContextProvider = self
        auth?.prefersEphemeralWebBrowserSession = true
        if auth?.start() != true { auth = nil; reply(nil,"Unable to start sign-in") }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, allowed(url),
              let data = message.body as? [String:Any], let action = data["action"] as? String else { reply(nil,"Invalid origin"); return }
        if action == "google" { google(data["challenge"] as? String ?? "",reply); return }
        let previous = serial
        serial = Task {
            await previous?.value
            do {
                if action == "clear" {
                    center.removeAllPendingNotificationRequests()
                    center.removeAllDeliveredNotifications()
                    defaults.removeObject(forKey:"scheduled")
                    last = [:]
                    reply("Mac reminders off.",nil)
                    return
                }
                if action == "sync", let rows = data["alerts"] {
                    let alerts = try JSONDecoder().decode([Alert].self, from:JSONSerialization.data(withJSONObject:rows))
                    let result = try await sync(alerts)
                    reply(result,nil)
                    return
                }
                guard action == "enable" || action == "test" else { reply(nil,"Invalid command"); return }
                reply(try await requestNotifications(test:action == "test"),nil)
            } catch { reply(nil,error.localizedDescription) }
        }
    }
    func sync(_ alerts: [Alert]) async throws -> String {
        guard await center.notificationSettings().authorizationStatus == .authorized else {
            return "Allow LoadLight in System Settings → Notifications."
        }
        let now = Date().timeIntervalSince1970 * 1000
        let pending = Set(await center.pendingNotificationRequests().map { $0.identifier })
        let scheduled = defaults.dictionary(forKey:"scheduled") as? [String:Double] ?? [:]
        var saved = scheduled.filter { $0.value > now }
        let selected = alerts.filter { $0.time > now && (pending.contains($0.id) || saved[$0.id] == nil || $0.fire > now) }.prefix(60)
        let obsolete = pending.subtracting(selected.map { $0.id }).subtracting(["test"])
        center.removePendingNotificationRequests(withIdentifiers:Array(obsolete))
        for id in obsolete { saved.removeValue(forKey:id) }
        var active: [String:Alert] = [:]
        for item in selected {
            active[item.id] = item
            if pending.contains(item.id) && last[item.id] == item { continue }
            let content = UNMutableNotificationContent()
            content.title = String(item.title.prefix(250))
            content.body = item.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval:max(1,(item.fire-now)/1000),repeats:false)
            try await center.add(UNNotificationRequest(identifier:item.id,content:content,trigger:trigger))
            saved[item.id] = item.time
            defaults.set(saved,forKey:"scheduled")
        }
        last = active
        return "Mac reminders on · " + String(active.count) + " scheduled"
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner,.sound,.list])
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        Task { @MainActor in
            NSApp.activate(ignoringOtherApps:true)
            self.openPage("/tasks")
            completionHandler()
        }
    }
}

@main
struct Launcher {
    @MainActor static func main() {
        let app = NSApplication.shared
        let desktop = Desktop()
        app.setActivationPolicy(.regular)
        app.delegate = desktop
        withExtendedLifetime(desktop) { app.run() }
    }
}
