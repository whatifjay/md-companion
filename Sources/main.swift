import AppKit

let app = NSApplication.shared
let appDelegate = AppDelegate()
app.delegate = appDelegate
_ = NSDocumentController.shared
app.setActivationPolicy(.regular)
app.run()
