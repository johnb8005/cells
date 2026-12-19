import Darwin
import Foundation
import UIKit

// Serves the Desk web build bundled in the app (desk-web/, copied there by
// scripts/bundle-web.ts) on 127.0.0.1, so the web view loads every app from
// the phone itself: the iOS side of android/…/DeskServerModule.kt, with the
// same routes. Localhost is a secure context (WebCrypto, IndexedDB), and ES
// module chunks load like on the web. The port is fixed because the web view
// keeps storage per origin: a new port would look like a new site with an
// empty IndexedDB.
//
// iOS takes listening sockets back from apps it suspends, so the server
// listens again each time Desk comes back to the foreground.
final class DeskWebServer {
  static let shared = DeskWebServer()
  static let port: UInt16 = 8735

  private let lock = NSLock()
  private var listener: Int32 = -1
  private var root: URL?
  private var downloads: URL?
  private var connectAnswer: String?
  private var observer: NSObjectProtocol?

  var address: String { "http://127.0.0.1:\(DeskWebServer.port)" }

  func start() throws -> String {
    lock.lock()
    defer { lock.unlock() }
    if root == nil {
      guard let found = DeskWebServer.findRoot() else {
        throw DeskServerError("this build has no bundled apps")
      }
      root = found
      // Files handed over for an earlier download are of no use any more
      let dir = FileManager.default.temporaryDirectory
        .appendingPathComponent("desk-downloads", isDirectory: true)
      try? FileManager.default.removeItem(at: dir)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      downloads = dir
      observer = NotificationCenter.default.addObserver(
        forName: UIApplication.willEnterForegroundNotification,
        object: nil,
        queue: nil
      ) { [weak self] _ in
        self?.relisten()
      }
    }
    if listener < 0 { try listenLocked() }
    return address
  }

  /// Drops the (possibly reclaimed) socket and listens again on the same port.
  private func relisten() {
    lock.lock()
    defer { lock.unlock() }
    guard root != nil else { return }
    if listener >= 0 {
      // Wakes the accept loop, which sees the socket isn't current and stops
      shutdown(listener, SHUT_RDWR)
      close(listener)
      listener = -1
    }
    try? listenLocked()
  }

  private func listenLocked() throws {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    if fd < 0 { throw DeskServerError("socket: \(errno)") }
    var on: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
    var addr = sockaddr_in()
    addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_port = DeskWebServer.port.bigEndian
    addr.sin_addr.s_addr = inet_addr("127.0.0.1")
    let bound = withUnsafePointer(to: &addr) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    if bound != 0 || Darwin.listen(fd, 64) != 0 {
      let code = errno
      close(fd)
      throw DeskServerError("can't listen on port \(DeskWebServer.port) (\(code))")
    }
    listener = fd
    let thread = Thread { [weak self] in self?.acceptLoop(fd) }
    thread.name = "desk-server"
    thread.start()
  }

  private func acceptLoop(_ fd: Int32) {
    while true {
      let client = accept(fd, nil, nil)
      if client < 0 {
        if errno == EINTR { continue }
        lock.lock()
        let current = listener == fd
        if current {
          close(fd)
          listener = -1
        }
        lock.unlock()
        // Reclaimed while suspended: willEnterForeground listens again
        return
      }
      var on: Int32 = 1
      setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
      let thread = Thread { [weak self] in
        self?.handle(Connection(client))
        close(client)
      }
      thread.start()
    }
  }

  /// The desk-web/ folder (not desk/, which would clash with the Desk executable on
  /// case-insensitive disks): in the app bundle (static libraries) or the pod's own.
  private static func findRoot() -> URL? {
    for bundle in [Bundle.main, Bundle(for: DeskWebServer.self)] {
      if let url = bundle.url(forResource: "desk-web", withExtension: nil),
        FileManager.default.fileExists(atPath: url.appendingPathComponent("index.html").path)
      {
        return url
      }
    }
    return nil
  }

  // MARK: Requests

  private func handle(_ conn: Connection) {
    guard let requestLine = conn.readLine() else { return }
    var headers: [String: String] = [:]
    while let line = conn.readLine(), !line.isEmpty {
      guard let colon = line.firstIndex(of: ":") else { continue }
      let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
      headers[name] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
    }
    let length = Int64(headers["content-length"] ?? "") ?? 0
    let parts = requestLine.split(separator: " ", omittingEmptySubsequences: false)
    let method = parts.count > 0 ? String(parts[0]) : ""
    let target = parts.count > 1 ? String(parts[1]) : "/"
    let route = String(target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")

    if route == "/connect-return" || route == "/connect-answer" {
      let body = method == "POST" ? conn.readText(length, limit: 65536) : ""
      connect(method, route, body, conn)
      return
    }
    if route == "/download" || route.hasPrefix("/download/") {
      download(method, route, headers, length, conn)
      return
    }
    if method != "GET" && method != "HEAD" {
      conn.write(head(405, "text/plain", 0))
      return
    }
    let (path, body) = resolve(target)
    if let body = body {
      conn.write(head(200, DeskWebServer.contentType(path), Int64(body.count)))
      if method == "GET" { conn.write(body) }
    } else {
      let text = Data("Not found".utf8)
      conn.write(head(404, "text/plain; charset=utf-8", Int64(text.count)))
      if method == "GET" { conn.write(text) }
    }
  }

  // App routes such as /notes or /cells/x have no file: they get index.html
  private func resolve(_ target: String) -> (String, Data?) {
    guard let root = root else { return ("", nil) }
    let raw = String(target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
    let noHash = String(raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
    var path = (noHash.removingPercentEncoding ?? noHash)
    while path.hasPrefix("/") { path.removeFirst() }
    if path.isEmpty || path.hasSuffix("/") { path += "index.html" }
    if path.split(separator: "/").contains("..") { return (path, nil) }
    if let data = read(root, path) { return (path, data) }
    let last = path.split(separator: "/").last.map(String.init) ?? path
    if !last.contains(".") { return ("index.html", read(root, "index.html")) }
    return (path, nil)
  }

  private func read(_ root: URL, _ path: String) -> Data? {
    let url = root.appendingPathComponent(path)
    var isDir: ObjCBool = false
    guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), !isDir.boolValue
    else { return nil }
    return try? Data(contentsOf: url)
  }

  // MARK: Downloads (packages/platform/saveFile.ts)
  // A file a page made (a Drawers file, an export: a blob: URL) is posted
  // here and gets an id back. On iOS the page then asks the app to share
  // /download/<id>/<name> (DeskServerModule.share), which opens the share
  // sheet: Save to Files, AirDrop, Mail… Ids are random and files go after a
  // few minutes.

  private static let downloadLimit: Int64 = 1 << 30  // 1 GiB
  private static let downloadTTL: TimeInterval = 10 * 60

  private func download(
    _ method: String, _ route: String, _ headers: [String: String], _ length: Int64,
    _ conn: Connection
  ) {
    guard let dir = downloads else {
      conn.write(head(404, "text/plain", 0))
      return
    }
    // The header makes a browser ask first (CORS), and nothing allows it:
    // only Desk's own pages can hand a file over
    if method == "POST" && route == "/download" && headers["x-desk-download"] == "1" {
      if length <= 0 || length > DeskWebServer.downloadLimit {
        conn.write(head(413, "text/plain", 0))
        return
      }
      sweep(dir)
      let id = DeskWebServer.randomId()
      let file = dir.appendingPathComponent(id)
      FileManager.default.createFile(atPath: file.path, contents: nil)
      guard let sink = try? FileHandle(forWritingTo: file) else {
        conn.write(head(400, "text/plain", 0))
        return
      }
      var left = length
      while left > 0, let chunk = conn.read(max: Int(min(left, 64 * 1024))) {
        sink.write(chunk)
        left -= Int64(chunk.count)
      }
      try? sink.close()
      if left > 0 {
        try? FileManager.default.removeItem(at: file)
        conn.write(head(400, "text/plain", 0))
        return
      }
      let type = headers["content-type"].flatMap { $0.isEmpty ? nil : $0 } ?? "application/octet-stream"
      try? String(type.prefix(200)).write(
        to: dir.appendingPathComponent("\(id).type"), atomically: true, encoding: .utf8)
      let bytes = Data(id.utf8)
      conn.write(head(200, "text/plain; charset=utf-8", Int64(bytes.count)))
      conn.write(bytes)
      return
    }
    if (method == "GET" || method == "HEAD") && route.hasPrefix("/download/") {
      guard let found = downloaded(route) else {
        conn.write(head(404, "text/plain", 0))
        return
      }
      let ascii = String(
        found.name.unicodeScalars.map { $0.isASCII && $0.value >= 0x20 && $0 != "\"" ? Character($0) : "_" })
      let encoded =
        found.name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "download"
      let attrs = try? FileManager.default.attributesOfItem(atPath: found.file.path)
      let size = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
      conn.write(
        head(
          200, found.type, size,
          extra: "Content-Disposition: attachment; filename=\"\(ascii)\"; filename*=UTF-8''\(encoded)\r\n"
        ))
      if method == "GET", let source = try? FileHandle(forReadingFrom: found.file) {
        while let chunk = try? source.read(upToCount: 64 * 1024), !chunk.isEmpty {
          if !conn.write(chunk) { break }
        }
        try? source.close()
      }
      return
    }
    conn.write(head(405, "text/plain", 0))
  }

  struct Downloaded {
    let file: URL
    let name: String
    let type: String
  }

  /// The file behind /download/<id>/<name>, if it's still here.
  func downloaded(_ route: String) -> Downloaded? {
    guard let dir = downloads, route.hasPrefix("/download/") else { return nil }
    let rest = route.dropFirst("/download/".count)
    let pieces = rest.split(separator: "/", maxSplits: 1, omittingEmptySubsequences: false)
    let id = String(pieces.first ?? "")
    guard id.count == 32, id.allSatisfy({ "0123456789abcdef".contains($0) }) else { return nil }
    let file = dir.appendingPathComponent(id)
    guard FileManager.default.fileExists(atPath: file.path) else { return nil }
    let rawName = pieces.count > 1 ? String(pieces[1]) : "download"
    var name = (rawName.removingPercentEncoding ?? rawName)
    name = String(
      name.unicodeScalars.map {
        "\\/:*?\"<>|".unicodeScalars.contains($0) || CharacterSet.controlCharacters.contains($0)
          ? "_" : Character($0)
      })
    if name.trimmingCharacters(in: .whitespaces).isEmpty { name = "download" }
    let type =
      (try? String(contentsOf: dir.appendingPathComponent("\(id).type"), encoding: .utf8))
      ?? "application/octet-stream"
    return Downloaded(file: file, name: name, type: type)
  }

  private func sweep(_ dir: URL) {
    let now = Date()
    let files =
      (try? FileManager.default.contentsOfDirectory(
        at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
    for file in files {
      let modified =
        (try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate)
        ?? now
      if now.timeIntervalSince(modified) > DeskWebServer.downloadTTL {
        try? FileManager.default.removeItem(at: file)
      }
    }
  }

  private static func randomId() -> String {
    var bytes = [UInt8](repeating: 0, count: 16)
    if SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) != errSecSuccess {
      for i in bytes.indices { bytes[i] = UInt8.random(in: 0...255) }
    }
    return bytes.map { String(format: "%02x", $0) }.joined()
  }

  // MARK: "Continue with ZK Store" (packages/zk/zkBrowserSignIn.ts)
  // The web view has no passkeys, so the sign-in runs in Safari. ZK Store
  // sends Safari back to /connect-return with the answer in the URL fragment;
  // the page there posts it to /connect-answer, and the web view collects it
  // with a GET. The answer is encrypted to a key only the web view holds.

  private static let returnPage = """
    <!doctype html>
    <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Desk</title></head>
    <body style="font-family:system-ui,sans-serif;text-align:center;padding:3em 1em">
    <p id="m">Finishing sign-in…</p>
    <p><a id="back" href="desk://open" style="display:none;font-size:1.1em">Back to Desk</a></p>
    <script>
    fetch("/connect-answer", { method: "POST", body: location.hash })
      .then(function (r) {
        if (!r.ok) throw new Error();
        history.replaceState(null, "", location.pathname);
        document.getElementById("m").textContent = "Signed in.";
        document.getElementById("back").style.display = "inline";
        location.href = "desk://open";
      })
      .catch(function () {
        document.getElementById("m").textContent = "Desk isn't running any more. Open Desk and start the sign-in again.";
      });
    </script></body></html>
    """

  private func connect(_ method: String, _ route: String, _ body: String, _ conn: Connection) {
    switch (method, route) {
    case ("GET", "/connect-return"):
      let page = Data(DeskWebServer.returnPage.utf8)
      conn.write(head(200, "text/html; charset=utf-8", Int64(page.count)))
      conn.write(page)
    case ("POST", "/connect-answer"):
      if body.contains("zk-store:") {
        lock.lock()
        connectAnswer = body
        lock.unlock()
        conn.write(head(204, "text/plain", 0))
      } else {
        conn.write(head(400, "text/plain", 0))
      }
    case ("GET", "/connect-answer"):
      lock.lock()
      let answer = connectAnswer
      connectAnswer = nil
      lock.unlock()
      if let answer = answer {
        let bytes = Data(answer.utf8)
        conn.write(head(200, "text/plain; charset=utf-8", Int64(bytes.count)))
        conn.write(bytes)
      } else {
        conn.write(head(204, "text/plain", 0))
      }
    default:
      conn.write(head(405, "text/plain", 0))
    }
  }

  // MARK: Responses

  // no-cache throughout: an app update ships new files under the same names
  // (index.html, the .wasm files), and reading them from the app is cheap
  private func head(_ status: Int, _ type: String, _ length: Int64, extra: String = "") -> Data {
    let reason: String
    switch status {
    case 200: reason = "OK"
    case 204: reason = "No Content"
    case 400: reason = "Bad Request"
    case 404: reason = "Not Found"
    case 413: reason = "Payload Too Large"
    default: reason = "Method Not Allowed"
    }
    return Data(
      ("HTTP/1.1 \(status) \(reason)\r\n" + "Content-Type: \(type)\r\n"
        + "Content-Length: \(length)\r\n" + extra + "Cache-Control: no-cache\r\n"
        + "Connection: close\r\n\r\n").utf8)
  }

  static func contentType(_ path: String) -> String {
    let ext = (path as NSString).pathExtension.lowercased()
    switch ext {
    case "html": return "text/html; charset=utf-8"
    case "js", "mjs": return "text/javascript; charset=utf-8"
    case "css": return "text/css; charset=utf-8"
    case "json": return "application/json"
    case "webmanifest": return "application/manifest+json"
    case "wasm": return "application/wasm"
    case "svg": return "image/svg+xml"
    case "png": return "image/png"
    case "jpg", "jpeg": return "image/jpeg"
    case "ico": return "image/x-icon"
    case "woff2": return "font/woff2"
    case "woff": return "font/woff"
    case "ttf": return "font/ttf"
    case "txt": return "text/plain; charset=utf-8"
    case "pdf": return "application/pdf"
    default: return "application/octet-stream"
    }
  }
}

struct DeskServerError: LocalizedError {
  let message: String
  init(_ message: String) { self.message = message }
  var errorDescription: String? { message }
}

/// One client socket, read through a small buffer.
final class Connection {
  private let fd: Int32
  private var buffer = [UInt8]()
  private var offset = 0

  init(_ fd: Int32) { self.fd = fd }

  /// Up to `max` bytes (buffered ones first); nil at the end of the stream.
  func read(max: Int) -> Data? {
    if offset < buffer.count {
      let n = min(max, buffer.count - offset)
      let data = Data(buffer[offset..<(offset + n)])
      offset += n
      return data
    }
    var chunk = [UInt8](repeating: 0, count: max)
    let n = recv(fd, &chunk, max, 0)
    if n <= 0 { return nil }
    return Data(chunk[0..<n])
  }

  private func byte() -> UInt8? {
    if offset >= buffer.count {
      buffer = [UInt8](repeating: 0, count: 16384)
      let n = recv(fd, &buffer, buffer.count, 0)
      if n <= 0 {
        buffer = []
        offset = 0
        return nil
      }
      buffer = Array(buffer[0..<n])
      offset = 0
    }
    defer { offset += 1 }
    return buffer[offset]
  }

  /// One header line (ISO-8859-1, without its CRLF); nil at the end of the stream.
  func readLine() -> String? {
    var line = [UInt8]()
    while true {
      guard let b = byte() else {
        return line.isEmpty ? nil : String(bytes: line, encoding: .isoLatin1)
      }
      if b == 0x0A { break }
      if line.count >= 16384 { return nil }
      line.append(b)
    }
    if line.last == 0x0D { line.removeLast() }
    return String(bytes: line, encoding: .isoLatin1)
  }

  func readText(_ length: Int64, limit: Int) -> String {
    var left = Int(max(0, min(length, Int64(limit))))
    var data = Data()
    while left > 0, let chunk = read(max: left) {
      data.append(chunk)
      left -= chunk.count
    }
    return String(decoding: data, as: UTF8.self)
  }

  @discardableResult
  func write(_ data: Data) -> Bool {
    data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Bool in
      guard var p = raw.baseAddress else { return true }
      var left = raw.count
      while left > 0 {
        let n = send(fd, p, left, 0)
        if n < 0 {
          if errno == EINTR { continue }
          return false
        }
        p += n
        left -= n
      }
      return true
    }
  }
}
