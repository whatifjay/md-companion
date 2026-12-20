import Foundation
import WebKit

/// Serves `mdreader://app/<file>` from the app bundle (the editor UI) and
/// `mdreader://f/<absolute path>` from disk (images and media referenced by the note).
/// Only media file types are served from disk, so a note can't read arbitrary files.
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "mdreader"

    static let appTypes: [String: String] = [
        "html": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8",
    ]

    static let mediaTypes: [String: String] = [
        "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
        "webp": "image/webp", "svg": "image/svg+xml", "bmp": "image/bmp", "tif": "image/tiff",
        "tiff": "image/tiff", "heic": "image/heic", "avif": "image/avif", "ico": "image/x-icon",
        "mp4": "video/mp4", "m4v": "video/mp4", "mov": "video/quicktime", "webm": "video/webm",
        "mp3": "audio/mpeg", "m4a": "audio/mp4", "wav": "audio/wav", "ogg": "audio/ogg",
    ]

    /// Base URL for a note living in `directory` (relative links resolve against it).
    static func baseURL(for directory: URL?) -> String {
        var c = URLComponents()
        c.scheme = scheme
        c.host = "f"
        c.path = (directory?.path ?? "/__untitled__") + "/"
        return c.url?.absoluteString ?? "\(scheme)://f/__untitled__/"
    }

    /// The file on disk a `mdreader://f/...` URL points to.
    static func fileURL(for url: URL) -> URL? {
        guard url.scheme == scheme, url.host == "f" else { return nil }
        return URL(fileURLWithPath: url.path)
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return fail(task, 400) }
        var file: URL?
        var mime: String?

        if url.host == "app" {
            let name = url.lastPathComponent
            if let type = Self.appTypes[url.pathExtension.lowercased()],
               let res = Bundle.main.resourceURL?.appendingPathComponent("web").appendingPathComponent(name) {
                file = res; mime = type
            }
        } else if let f = Self.fileURL(for: url), let type = Self.mediaTypes[f.pathExtension.lowercased()] {
            file = f; mime = type
        }

        guard let file, let mime else { return fail(task, 403) }
        guard let data = try? Data(contentsOf: file) else { return fail(task, 404) }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": mime,
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
            "Access-Control-Allow-Origin": "*",   // lets the Word exporter read images
        ])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func fail(_ task: WKURLSchemeTask, _ status: Int) {
        if let url = task.request.url,
           let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil) {
            task.didReceive(response)
            task.didReceive(Data())
            task.didFinish()
        } else {
            task.didFailWithError(URLError(.badURL))
        }
    }
}
