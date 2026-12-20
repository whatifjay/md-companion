import AppKit

enum MainMenu {
    static func build() -> NSMenu {
        let main = NSMenu()
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "MD Companion"

        // App menu
        let appMenu = submenu(main, name)
        appMenu.addItem(item("About \(name)", "orderFrontStandardAboutPanel:"))
        appMenu.addItem(.separator())
        let services = NSMenu()
        let servicesItem = appMenu.addItem(withTitle: "Services", action: nil, keyEquivalent: "")
        servicesItem.submenu = services
        NSApp.servicesMenu = services
        appMenu.addItem(.separator())
        appMenu.addItem(item("Hide \(name)", "hide:", "h"))
        appMenu.addItem(item("Hide Others", "hideOtherApplications:", "h", [.command, .option]))
        appMenu.addItem(item("Show All", "unhideAllApplications:"))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Quit \(name)", "terminate:", "q"))

        // File
        let file = submenu(main, "File")
        file.addItem(item("New", "newDocument:", "n"))
        file.addItem(item("Open…", "openDocument:", "o"))
        let recent = NSMenu(title: "Open Recent")
        _ = recent.perform(NSSelectorFromString("_setMenuName:"), with: "NSRecentDocumentsMenu")
        recent.addItem(item("Clear Menu", "clearRecentDocuments:"))
        let recentItem = file.addItem(withTitle: "Open Recent", action: nil, keyEquivalent: "")
        recentItem.submenu = recent
        file.addItem(.separator())
        file.addItem(item("Close", "performClose:", "w"))
        file.addItem(item("Save", "saveDocument:", "s"))
        file.addItem(item("Duplicate", "duplicateDocument:", "s", [.command, .shift]))
        file.addItem(item("Rename…", "renameDocument:"))
        file.addItem(item("Move To…", "moveDocument:"))
        file.addItem(item("Revert To Saved", "revertDocumentToSaved:"))
        file.addItem(.separator())
        file.addItem(item("Show in Finder", "showInFinder:", "r", [.command, .shift]))
        file.addItem(item("Export as PDF…", "saveDocumentToPDF:", "e", [.command, .shift]))
        file.addItem(item("Export as Word Document…", "exportWordDocument:", "e", [.command, .shift, .option]))
        file.addItem(item("Print…", "printDocument:", "p"))

        // Edit
        let edit = submenu(main, "Edit")
        edit.addItem(item("Undo", "undoEdit:", "z"))
        edit.addItem(item("Redo", "redoEdit:", "z", [.command, .shift]))
        edit.addItem(.separator())
        edit.addItem(item("Cut", "cut:", "x"))
        edit.addItem(item("Copy", "copy:", "c"))
        edit.addItem(item("Paste", "paste:", "v"))
        edit.addItem(item("Paste and Match Style", "pasteAsPlainText:", "v", [.command, .option, .shift]))
        edit.addItem(item("Select All", "selectAll:", "a"))
        edit.addItem(.separator())
        let find = NSMenu(title: "Find")
        find.addItem(item("Find…", "showFind:", "f"))
        find.addItem(item("Find Next", "findNext:", "g"))
        find.addItem(item("Find Previous", "findPrevious:", "g", [.command, .shift]))
        let findItem = edit.addItem(withTitle: "Find", action: nil, keyEquivalent: "")
        findItem.submenu = find

        // Format
        let format = submenu(main, "Format")
        format.addItem(fmt("Bold", "bold", "b"))
        format.addItem(fmt("Italic", "italic", "i"))
        format.addItem(fmt("Strikethrough", "strike", "x", [.command, .shift]))
        format.addItem(fmt("Highlight", "highlight", "h", [.command, .shift]))
        format.addItem(fmt("Inline Code", "code", "c", [.command, .shift]))
        format.addItem(fmt("Link", "link", "k"))
        format.addItem(.separator())
        format.addItem(fmt("Normal Text", "p", "0", [.command, .option]))
        for level in 1...6 {
            format.addItem(fmt("Heading \(level)", "h\(level)", "\(level)"))
        }
        format.addItem(.separator())
        format.addItem(fmt("Bulleted List", "bullet", "8", [.command, .shift]))
        format.addItem(fmt("Numbered List", "number", "7", [.command, .shift]))
        format.addItem(fmt("Checklist", "task", "9", [.command, .shift]))
        format.addItem(fmt("Increase Indent", "indent", "]"))
        format.addItem(fmt("Decrease Indent", "outdent", "["))
        format.addItem(fmt("Quote", "quote", "q", [.command, .option]))
        format.addItem(.separator())
        let insert = NSMenu(title: "Insert")
        insert.addItem(fmt("Table", "table", "t", [.command, .option]))
        insert.addItem(fmt("Image…", "image"))
        insert.addItem(fmt("Code Block", "codeblock", "c", [.command, .option]))
        insert.addItem(fmt("Divider", "divider", "-", [.command, .option]))
        let callouts = NSMenu(title: "Callout")
        for kind in ["note", "tip", "info", "warning", "danger", "quote"] {
            callouts.addItem(fmt(kind.capitalized, "callout:\(kind)"))
        }
        let calloutItem = insert.addItem(withTitle: "Callout", action: nil, keyEquivalent: "")
        calloutItem.submenu = callouts
        let insertItem = format.addItem(withTitle: "Insert", action: nil, keyEquivalent: "")
        insertItem.submenu = insert
        let table = NSMenu(title: "Table")
        table.addItem(fmt("Insert Row Above", "table:rowAbove"))
        table.addItem(fmt("Insert Row Below", "table:rowBelow"))
        table.addItem(fmt("Insert Column Left", "table:colLeft"))
        table.addItem(fmt("Insert Column Right", "table:colRight"))
        table.addItem(.separator())
        table.addItem(fmt("Delete Row", "table:deleteRow"))
        table.addItem(fmt("Delete Column", "table:deleteCol"))
        table.addItem(fmt("Delete Table", "table:deleteTable"))
        table.addItem(.separator())
        table.addItem(fmt("Align Column Left", "table:alignLeft"))
        table.addItem(fmt("Center Column", "table:alignCenter"))
        table.addItem(fmt("Align Column Right", "table:alignRight"))
        table.addItem(fmt("Tidy Up Table", "table:format"))
        let tableItem = format.addItem(withTitle: "Table", action: nil, keyEquivalent: "")
        tableItem.submenu = table

        // View
        let view = submenu(main, "View")
        view.addItem(item("Formatting Bar", "toggleFormattingBar:", "r", [.command, .option]))
        view.addItem(item("Toggle Source Mode", "toggleSourceMode:", "e"))
        let accents = NSMenu(title: "Accent Colour")
        for name in ["blue", "lavender", "mint", "rose", "peach", "lemon"] {
            let it = item(name.capitalized, "chooseAccentColor:")
            it.representedObject = name
            it.image = swatch(name)
            accents.addItem(it)
        }
        let accentItem = view.addItem(withTitle: "Accent Colour", action: nil, keyEquivalent: "")
        accentItem.submenu = accents
        view.addItem(.separator())
        view.addItem(item("Actual Size", "actualSize:", "0"))
        view.addItem(item("Zoom In", "zoomIn:", "+"))
        let zoomInAlt = item("Zoom In", "zoomIn:", "=")   // so ⌘= works as well as ⌘+
        zoomInAlt.isHidden = true
        zoomInAlt.allowsKeyEquivalentWhenHidden = true
        view.addItem(zoomInAlt)
        view.addItem(item("Zoom Out", "zoomOut:", "-"))
        view.addItem(.separator())
        view.addItem(item("Enter Full Screen", "toggleFullScreen:", "f", [.command, .control]))

        // Window
        let window = submenu(main, "Window")
        window.addItem(item("Minimize", "performMiniaturize:", "m"))
        window.addItem(item("Zoom", "performZoom:"))
        window.addItem(.separator())
        window.addItem(item("Bring All to Front", "arrangeInFront:"))
        NSApp.windowsMenu = window

        // Help
        let help = submenu(main, "Help")
        NSApp.helpMenu = help

        return main
    }

    private static func submenu(_ main: NSMenu, _ title: String) -> NSMenu {
        let menu = NSMenu(title: title)
        let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        holder.submenu = menu
        main.addItem(holder)
        return menu
    }

    /// Little pastel circle shown next to each accent colour in the menu.
    private static func swatch(_ name: String) -> NSImage {
        let colors: [String: (NSColor, NSColor)] = [
            "blue": (rgb(0xa9cbef), rgb(0x4a86c8)), "lavender": (rgb(0xcbbcf3), rgb(0x8467d0)),
            "mint": (rgb(0xa6dfc7), rgb(0x3a9878)), "rose": (rgb(0xf5b8cd), rgb(0xcf5f88)),
            "peach": (rgb(0xf8cba8), rgb(0xd27a3f)), "lemon": (rgb(0xf3e19a), rgb(0xb08d1c)),
        ]
        let (fill, stroke) = colors[name] ?? (NSColor.systemBlue, NSColor.systemBlue)
        return NSImage(size: NSSize(width: 12, height: 12), flipped: false) { rect in
            let path = NSBezierPath(ovalIn: rect.insetBy(dx: 0.75, dy: 0.75))
            fill.setFill(); path.fill()
            stroke.setStroke(); path.lineWidth = 1.2; path.stroke()
            return true
        }
    }

    private static func rgb(_ hex: Int) -> NSColor {
        NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
                blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }

    private static func fmt(_ title: String, _ command: String, _ key: String = "",
                            _ mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let it = item(title, "formatCommand:", key, mods)
        it.representedObject = command
        return it
    }

    private static func item(_ title: String, _ action: String, _ key: String = "",
                             _ mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: NSSelectorFromString(action), keyEquivalent: key)
        if !key.isEmpty { item.keyEquivalentModifierMask = mods }
        return item
    }
}
