import AppKit
import WebKit
import UniformTypeIdentifiers

extension Notification.Name {
    static let formattingBarChanged = Notification.Name("MDCompanionFormattingBarChanged")
    static let accentChanged = Notification.Name("MDCompanionAccentChanged")
}

/// One open Markdown file. The text lives here; the window shows it through a
/// WKWebView running the live-preview editor (Resources/web/app.js).
@objc(MarkdownDocument)
final class MarkdownDocument: NSDocument, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {

    private(set) var text = ""
    private var webView: WKWebView?
    private var pageReady = false

    /// Whether the Word-style formatting bar is shown (shared by all windows).
    static var showsFormattingBar: Bool {
        get { UserDefaults.standard.object(forKey: "showFormattingBar") as? Bool ?? true }
        set {
            UserDefaults.standard.set(newValue, forKey: "showFormattingBar")
            NotificationCenter.default.post(name: .formattingBarChanged, object: nil)
        }
    }

    static let accentColors = ["blue", "lavender", "mint", "rose", "peach", "lemon"]

    /// Pastel accent colour used by every window (default: blue).
    static var accentColor: String {
        get {
            let c = UserDefaults.standard.string(forKey: "accentColor") ?? "blue"
            return accentColors.contains(c) ? c : "blue"
        }
        set {
            guard accentColors.contains(newValue) else { return }
            UserDefaults.standard.set(newValue, forKey: "accentColor")
            NotificationCenter.default.post(name: .accentChanged, object: nil)
        }
    }

    override init() {
        super.init()
        hasUndoManager = false   // undo is handled by the editor itself
        NotificationCenter.default.addObserver(self, selector: #selector(formattingBarChanged),
                                               name: .formattingBarChanged, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(accentChanged),
                                               name: .accentChanged, object: nil)
    }

    @objc private func accentChanged() {
        js("window.app.setAccent(\"\(Self.accentColor)\")")
    }

    @objc private func formattingBarChanged() {
        js("window.app.setToolbar(\(Self.showsFormattingBar))")
    }

    override class var autosavesInPlace: Bool { true }
    override var shouldRunSavePanelWithAccessoryView: Bool { false }

    // MARK: Reading & writing

    override func read(from data: Data, ofType typeName: String) throws {
        guard let s = String(data: data, encoding: .utf8)
                ?? String(data: data, encoding: .windowsCP1252) else {
            throw CocoaError(.fileReadInapplicableStringEncoding)
        }
        text = s.hasPrefix("\u{FEFF}") ? String(s.dropFirst()) : s
        DispatchQueue.main.async { [weak self] in self?.pushText(keepScroll: true) }  // reload after revert
    }

    override func data(ofType typeName: String) throws -> Data {
        Data(text.utf8)
    }

    override var fileURL: URL? {
        didSet { DispatchQueue.main.async { [weak self] in self?.pushBase() } }
    }

    // MARK: Window

    override func makeWindowControllers() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(SchemeHandler(), forURLScheme: SchemeHandler.scheme)
        config.userContentController.add(WeakScriptMessageHandler(self), name: "mdcompanion")

        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1040, screen.width - 80), height: min(980, screen.height - 60))
        let frame = NSRect(origin: .zero, size: size)

        let wv = WKWebView(frame: frame, configuration: config)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsMagnification = true
        wv.setValue(false, forKey: "drawsBackground")
        wv.autoresizingMask = [.width, .height]
        let zoom = UserDefaults.standard.double(forKey: "pageZoom")
        if zoom > 0 { wv.pageZoom = zoom }

        let window = NSWindow(contentRect: frame,
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = false
        if #available(macOS 11.0, *) { window.titlebarSeparatorStyle = .line }
        window.contentView = wv
        window.minSize = NSSize(width: 420, height: 300)
        window.backgroundColor = .textBackgroundColor
        window.center()

        let controller = NSWindowController(window: window)
        controller.shouldCascadeWindows = true
        addWindowController(controller)

        webView = wv
        wv.load(URLRequest(url: URL(string: "\(SchemeHandler.scheme)://app/index.html")!))
    }

    override func close() {
        NotificationCenter.default.removeObserver(self)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "mdcompanion")
        super.close()
    }

    // MARK: Talking to the page

    private func js(_ script: String, _ done: ((Any?) -> Void)? = nil) {
        guard pageReady, let wv = webView else { done?(nil); return }
        wv.evaluateJavaScript(script) { result, _ in done?(result) }
    }

    private func jsonArgs(_ args: [Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: args),
              let s = String(data: data, encoding: .utf8) else { return "[]" }
        return s
    }

    private func pushText(keepScroll: Bool = false) {
        let opts: [String: Any] = ["base": SchemeHandler.baseURL(for: fileURL?.deletingLastPathComponent()),
                                   "keepScroll": keepScroll]
        js("window.app.load.apply(null, \(jsonArgs([text, opts])))")
    }

    private func pushBase() {
        js("window.app.setBase.apply(null, \(jsonArgs([SchemeHandler.baseURL(for: fileURL?.deletingLastPathComponent())])))")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            pageReady = true
            js("window.app.setToolbar(\(Self.showsFormattingBar))")
            js("window.app.setAccent(\"\(Self.accentColor)\")")
            pushText()
            webView?.window?.makeFirstResponder(webView)
        case "changed":
            if let s = body["payload"] as? String, s != text {
                text = s
                updateChangeCount(.changeDone)
            }
        case "setAccent":
            if let name = body["payload"] as? String { Self.accentColor = name }
        case "pickImage":
            pickImage()
        case "exportPDF":
            saveToPDF(nil)
        case "exportDocx":
            exportWordDocument(nil)
        case "docxReady":
            if let b64 = body["payload"] as? String, let data = Data(base64Encoded: b64) { saveWordFile(data) }
        case "exportError":
            showError("Couldn't export this note", body["payload"] as? String ?? "")
        default:
            break
        }
    }

    // MARK: Export

    /// File > Export as Word Document… — the page builds the .docx, then `saveWordFile` saves it.
    @objc func exportWordDocument(_ sender: Any?) {
        js("window.app.prepareForPrint()")
        js("window.app.exportDocx.apply(null, \(jsonArgs([displayName ?? "Untitled"])))")
    }

    private func saveWordFile(_ data: Data) {
        guard let window = webView?.window else { return }
        let panel = NSSavePanel()
        if let docx = UTType(filenameExtension: "docx") { panel.allowedContentTypes = [docx] }
        let base = (fileURL?.deletingPathExtension().lastPathComponent) ?? displayName ?? "Untitled"
        panel.nameFieldStringValue = base + ".docx"
        if let dir = fileURL?.deletingLastPathComponent() { panel.directoryURL = dir }
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try data.write(to: url, options: .atomic)
            } catch {
                self?.showError("Couldn't save the Word document", error.localizedDescription)
            }
        }
    }

    private func showError(_ title: String, _ detail: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.alertStyle = .warning
        if let window = webView?.window { alert.beginSheetModal(for: window) } else { alert.runModal() }
    }

    // MARK: Images

    private func pickImage() {
        guard let window = webView?.window else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = false
        panel.message = "Choose an image to insert"
        panel.prompt = "Insert"
        if let dir = fileURL?.deletingLastPathComponent() { panel.directoryURL = dir }
        panel.beginSheetModal(for: window) { [weak self] response in
            guard let self, response == .OK, let url = panel.url else { return }
            let path = self.linkPath(to: url)
            let alt = url.deletingPathExtension().lastPathComponent
            self.js("window.app.insertImage.apply(null, \(self.jsonArgs([path, alt])))")
        }
    }

    /// Path to `file` relative to this note's folder when that's sensible, else absolute.
    private func linkPath(to file: URL) -> String {
        guard let dir = fileURL?.deletingLastPathComponent() else { return file.path }
        let from = dir.standardizedFileURL.pathComponents
        let to = file.standardizedFileURL.pathComponents
        var common = 0
        while common < from.count, common < to.count, from[common] == to[common] { common += 1 }
        let ups = from.count - common
        if common <= 2 || ups > 3 { return file.path }      // unrelated folders: keep it absolute
        let parts = Array(repeating: "..", count: ups) + to[common...]
        return parts.joined(separator: "/")
    }

    // MARK: Links

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == SchemeHandler.scheme, url.host == "app", action.targetFrame?.isMainFrame == true,
           action.navigationType == .other || action.navigationType == .reload {
            return decisionHandler(.allow)   // the editor page itself
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated { open(url) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { open(url) }   // target="_blank" links
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pageReady = false
        webView.reload()
    }

    private static let markdownExtensions: Set<String> = ["md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdtxt"]

    private func open(_ url: URL) {
        guard url.scheme == SchemeHandler.scheme else {
            NSWorkspace.shared.open(url)          // http(s), mailto, …
            return
        }
        guard var file = SchemeHandler.fileURL(for: url) else { return }
        let isMarkdown = Self.markdownExtensions.contains(file.pathExtension.lowercased())
        if !FileManager.default.fileExists(atPath: file.path), isMarkdown,
           let found = findNote(named: file.lastPathComponent) {
            file = found                          // [[Wikilink]] to a note in a subfolder
        }
        guard FileManager.default.fileExists(atPath: file.path) else { NSSound.beep(); return }
        if isMarkdown {
            NSDocumentController.shared.openDocument(withContentsOf: file, display: true) { _, _, _ in }
        } else {
            NSWorkspace.shared.open(file)
        }
    }

    /// Looks for a note by file name in this note's folder and its subfolders.
    private func findNote(named name: String) -> URL? {
        guard let dir = fileURL?.deletingLastPathComponent(),
              let walker = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: nil,
                                                          options: [.skipsHiddenFiles, .skipsPackageDescendants])
        else { return nil }
        var seen = 0
        for case let url as URL in walker {
            seen += 1
            if seen > 20000 { break }
            if url.lastPathComponent.caseInsensitiveCompare(name) == .orderedSame { return url }
        }
        return nil
    }

    // MARK: Menu actions (reached through the responder chain)

    @objc func toggleSourceMode(_ sender: Any?) { js("window.app.toggleSource()") }
    @objc func toggleFormattingBar(_ sender: Any?) { Self.showsFormattingBar.toggle() }

    @objc func chooseAccentColor(_ sender: Any?) {
        if let name = (sender as? NSMenuItem)?.representedObject as? String { Self.accentColor = name }
    }

    /// Format menu items carry the editor command name in `representedObject`.
    @objc func formatCommand(_ sender: Any?) {
        guard let item = sender as? NSMenuItem, let name = item.representedObject as? String else { return }
        var args: [Any] = [name]
        if name == "table" { args.append([3, 3]) }
        if name.hasPrefix("callout:") { args = ["callout", String(name.dropFirst(8))] }
        js("window.app.format.apply(null, \(jsonArgs(args)))")
    }
    @objc func undoEdit(_ sender: Any?) { js("window.app.undo()") }
    @objc func redoEdit(_ sender: Any?) { js("window.app.redo()") }
    @objc func showFind(_ sender: Any?) { js("window.app.showFind()") }
    @objc func findNext(_ sender: Any?) { js("window.app.findNext(false)") }
    @objc func findPrevious(_ sender: Any?) { js("window.app.findNext(true)") }

    @objc func showInFinder(_ sender: Any?) {
        if let url = fileURL { NSWorkspace.shared.activateFileViewerSelecting([url]) }
    }

    @objc func zoomIn(_ sender: Any?) { setZoom((webView?.pageZoom ?? 1) * 1.1) }
    @objc func zoomOut(_ sender: Any?) { setZoom((webView?.pageZoom ?? 1) / 1.1) }
    @objc func actualSize(_ sender: Any?) { setZoom(1) }

    private func setZoom(_ z: CGFloat) {
        let zoom = max(0.5, min(3, z))
        webView?.pageZoom = zoom
        UserDefaults.standard.set(Double(zoom), forKey: "pageZoom")
    }

    override func validateUserInterfaceItem(_ item: NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(showInFinder(_:)) { return fileURL != nil }
        if item.action == #selector(chooseAccentColor(_:)), let mi = item as? NSMenuItem {
            mi.state = (mi.representedObject as? String) == Self.accentColor ? .on : .off
            return true
        }
        if item.action == #selector(toggleFormattingBar(_:)), let mi = item as? NSMenuItem {
            mi.state = Self.showsFormattingBar ? .on : .off
            return true
        }
        return super.validateUserInterfaceItem(item)
    }

    // MARK: Printing / PDF export

    override func printDocument(_ sender: Any?) {
        js("window.app.prepareForPrint()") { _ in super.printDocument(sender) }
    }

    override func saveToPDF(_ sender: Any?) {
        js("window.app.prepareForPrint()") { _ in super.saveToPDF(sender) }
    }

    override func printOperation(withSettings printSettings: [NSPrintInfo.AttributeKey: Any]) throws -> NSPrintOperation {
        guard let wv = webView else { throw CocoaError(.featureUnsupported) }
        let info = (printInfo.copy() as? NSPrintInfo) ?? NSPrintInfo.shared
        info.dictionary().addEntries(from: printSettings)
        info.horizontalPagination = .fit
        info.verticalPagination = .automatic
        info.isHorizontallyCentered = false
        info.isVerticallyCentered = false
        info.topMargin = 48; info.bottomMargin = 48; info.leftMargin = 54; info.rightMargin = 54
        let op = wv.printOperation(with: info)
        op.view?.frame = wv.bounds
        return op
    }
}

/// Avoids the retain cycle WKUserContentController would create with the document.
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}
