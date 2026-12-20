# MD Companion

<img src="Resources/AppIcon-1024.png" width="128" alt="MD Companion icon">

A Markdown reader for macOS. Files open rendered, like a PDF. Double-click a block to edit its raw Markdown in place (Obsidian-style live preview). Click away to render it again.

![MD Companion showing a rendered Markdown document with the formatting bar](docs/screenshots/reader-light.png)

## Screenshots

| | |
|---|---|
| ![Editing a table in place](docs/screenshots/edit-in-place.png) | ![Dark mode with the lavender accent](docs/screenshots/reader-dark.png) |
| **Edit in place**: double-click a block to edit its raw Markdown. Clicking into a table adds a Table tab to the ribbon. | **Dark mode** follows the system setting. |
| ![Whole file as raw Markdown with line numbers](docs/screenshots/source-mode.png) | ![Accent colour picker](docs/screenshots/accent-colours.png) |
| **Source mode** (⌘E) shows the whole file as raw Markdown with line numbers. | **Six pastel accent colours** for callouts, checkboxes and highlights. |
| ![Insert-table size picker](docs/screenshots/insert-table.png) | |
| **Insert a table** by picking its size from a grid. | |

The document in these screenshots is [`docs/Showcase.md`](docs/Showcase.md). Open it in the app to try these features yourself.

## Build

You need Apple's Command Line Tools. If `swiftc` isn't installed, run `xcode-select --install` first. You don't need the full Xcode.

```bash
cd MD-Companion
./build.sh --install     # builds and copies MD Companion.app to /Applications
```

Or run `./build.sh` on its own, then open `build/MD Companion.app`.

To make `.md` files open in MD Companion when you double-click them: in Finder, select any `.md` file and press ⌘I. Under **Open with**, choose MD Companion, then click **Change All…**.

## Using it

### The formatting bar

A Word-style ribbon sits under the title bar. Show or hide it with **View > Formatting Bar** (⌥⌘R). It has:

- **Edit**: undo and redo.
- **Style**: normal text and headings 1–6.
- **Font**: bold, italic, strikethrough, highlight and inline code.
- **Paragraph**: bulleted, numbered and checklist lists, indent, and quote.
- **Insert**: link, image (opens a file picker), table (pick the size from a grid), code block, callout and divider.
- **Table**: appears when you click into a table. Add or delete rows and columns, align a column, or tidy up the raw table.
- **Export**: save as PDF or as a Word document (.docx).
- **View**: the accent colour (Blue, Lavender, Mint, Rose, Peach or Lemon, all pastel) and raw Markdown for the whole file. The colour is also under **View > Accent Colour** and applies to every window.

Click a block (or select some words), then click a button. Formatting is applied and the text stays rendered. Inserting something you need to type into (a link, a table) opens the raw Markdown with the placeholder selected. The same commands are in the **Format** menu with keyboard shortcuts (⌘B, ⌘I, ⌘K, ⌘1–⌘6, ⌥⌘T for a table…).

### Everything else

| Action | How |
|---|---|
| Edit a block | Double-click it |
| Finish editing | Click elsewhere, `Esc`, or `⌘↩` |
| Next/previous block | `↓` on the last line / `↑` on the first line |
| New paragraph at the end | Double-click the empty space below the text |
| Tick a task | Click its checkbox |
| Whole file as raw Markdown, with line numbers | `⌘E` |
| Find | `⌘F`, `⌘G` |
| Zoom | `⌘+`, `⌘-`, `⌘0` |
| Export as PDF / Word / Print | `⇧⌘E` / `⌥⇧⌘E` / `⌘P` |

Saving is automatic (macOS autosave and versions), and `⌘S` works too. If another app changes the file while you have no unsaved edits, MD Companion reloads it.

MD Companion supports GitHub-flavoured Markdown (tables, task lists, strikethrough), YAML front matter, `[[wikilinks]]`, `![[image.png]]` embeds, `==highlights==` and `> [!note]` callouts. It follows the system light/dark mode.

### Word export

The .docx uses Word's own styles, so headings appear as Heading 1–6 in Word's style list and a table of contents works. Lists, checklists, tables (with column alignment), code blocks, quotes, callouts, links and images all come across. Front matter is left out; a `title:` in it becomes the document title.

## Project layout

- `Sources/`: the Swift app (AppKit, NSDocument, WKWebView)
- `Resources/web/`: the editor (`app.js`, `format.js`, `toolbar.js`), styling (`style.css`), the Word exporter (`export-docx.js`) and bundled libraries: [marked](https://github.com/markedjs/marked) (MIT), [docx](https://github.com/dolanmiu/docx) (MIT) and [Lucide](https://lucide.dev) icons (ISC)
- `Info.plist`: the app's metadata and the `.md` file types it opens

To change the look, edit `Resources/web/style.css` and run `./build.sh` again.
