package expo.modules.deskserver

import android.content.res.AssetManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedReader
import java.io.FileNotFoundException
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

// Serves the Desk web build bundled in the APK (assets/desk/) on 127.0.0.1, so
// the WebView loads every app from the phone itself. Localhost is a secure
// context (WebCrypto, IndexedDB), and ES module chunks load like on the web.
// The port is fixed because the WebView keeps storage per origin: a new port
// would look like a new site with an empty IndexedDB.
class DeskServerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DeskServer")

    AsyncFunction("start") {
      val assets = appContext.reactContext?.assets
        ?: throw IllegalStateException("No application context")
      DeskServer.start(assets)
    }
  }
}

object DeskServer {
  const val PORT = 8735
  private const val ROOT = "desk"
  private var socket: ServerSocket? = null

  @Synchronized
  fun start(assets: AssetManager): String {
    if (socket == null) {
      val server = ServerSocket()
      server.reuseAddress = true
      server.bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT))
      socket = server
      thread(name = "desk-server", isDaemon = true) {
        while (!server.isClosed) {
          val client = try { server.accept() } catch (e: Exception) { break }
          thread(isDaemon = true) { handle(assets, client) }
        }
      }
    }
    return "http://127.0.0.1:$PORT"
  }

  private fun handle(assets: AssetManager, client: Socket) {
    client.use {
      try {
        val reader = BufferedReader(InputStreamReader(client.getInputStream()))
        val requestLine = reader.readLine() ?: return
        var length = 0
        while (true) {
          val header = reader.readLine() ?: break
          if (header.isEmpty()) break
          val name = header.substringBefore(':').trim()
          if (name.equals("content-length", ignoreCase = true)) {
            length = header.substringAfter(':').trim().toIntOrNull()?.coerceIn(0, 65536) ?: 0
          }
        }
        val parts = requestLine.split(" ")
        val method = parts.getOrNull(0) ?: ""
        val target = parts.getOrNull(1) ?: "/"
        val out = client.getOutputStream()
        val route = target.substringBefore('?')
        if (route == "/connect-return" || route == "/connect-answer") {
          connect(method, route, reader, length, out)
          return
        }
        if (method != "GET" && method != "HEAD") {
          out.write(head(405, "text/plain", 0))
          out.flush()
          return
        }
        val (path, body) = resolve(assets, target)
        if (body == null) {
          val text = "Not found".toByteArray()
          out.write(head(404, "text/plain; charset=utf-8", text.size))
          if (method == "GET") out.write(text)
        } else {
          out.write(head(200, contentType(path), body.size))
          if (method == "GET") out.write(body)
        }
        out.flush()
      } catch (e: Exception) {
        // The WebView dropped the connection; nothing to answer
      }
    }
  }

  // ---- "Continue with ZK Store" (packages/zk/zkBrowserSignIn.ts) ----
  // The web view has no passkeys, so the sign-in runs in the phone's browser.
  // ZK Store sends that browser back to /connect-return with the answer in
  // the URL fragment; the page there posts it to /connect-answer, and the web
  // view collects it with a GET. The answer is encrypted to a key only the
  // web view holds.
  @Volatile private var connectAnswer: String? = null

  private val returnPage = """<!doctype html>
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
  })
  .catch(function () {
    document.getElementById("m").textContent = "Desk isn't running any more. Open Desk and start the sign-in again.";
  });
</script></body></html>"""

  private fun connect(
    method: String,
    route: String,
    reader: BufferedReader,
    length: Int,
    out: java.io.OutputStream,
  ) {
    when {
      method == "GET" && route == "/connect-return" -> {
        val page = returnPage.toByteArray()
        out.write(head(200, "text/html; charset=utf-8", page.size))
        out.write(page)
      }
      method == "POST" && route == "/connect-answer" -> {
        val buf = CharArray(length)
        var read = 0
        while (read < length) {
          val n = reader.read(buf, read, length - read)
          if (n < 0) break
          read += n
        }
        val answer = String(buf, 0, read)
        if (answer.contains("zk-store:")) {
          connectAnswer = answer
          out.write(head(204, "text/plain", 0))
        } else {
          out.write(head(400, "text/plain", 0))
        }
      }
      method == "GET" && route == "/connect-answer" -> {
        val answer = synchronized(this) { connectAnswer.also { connectAnswer = null } }
        if (answer == null) {
          out.write(head(204, "text/plain", 0))
        } else {
          val bytes = answer.toByteArray()
          out.write(head(200, "text/plain; charset=utf-8", bytes.size))
          out.write(bytes)
        }
      }
      else -> out.write(head(405, "text/plain", 0))
    }
    out.flush()
  }

  // App routes such as /notes or /cells/x have no file: they get index.html
  private fun resolve(assets: AssetManager, target: String): Pair<String, ByteArray?> {
    var path = URLDecoder.decode(target.substringBefore('?').substringBefore('#'), "UTF-8")
      .trimStart('/')
    if (path.isEmpty() || path.endsWith("/")) path += "index.html"
    if (path.split('/').contains("..")) return Pair(path, null)
    read(assets, path)?.let { return Pair(path, it) }
    if (!path.substringAfterLast('/').contains('.')) {
      return Pair("index.html", read(assets, "index.html"))
    }
    return Pair(path, null)
  }

  private fun read(assets: AssetManager, path: String): ByteArray? =
    try {
      assets.open("$ROOT/$path").use { it.readBytes() }
    } catch (e: FileNotFoundException) {
      null
    }

  // no-cache throughout: an app update ships new files under the same names
  // (index.html, the .wasm files), and reading them from the APK is cheap
  private fun head(status: Int, type: String, length: Int): ByteArray {
    val reason = when (status) {
      200 -> "OK"
      204 -> "No Content"
      400 -> "Bad Request"
      404 -> "Not Found"
      else -> "Method Not Allowed"
    }
    return ("HTTP/1.1 $status $reason\r\n" +
      "Content-Type: $type\r\n" +
      "Content-Length: $length\r\n" +
      "Cache-Control: no-cache\r\n" +
      "Connection: close\r\n\r\n").toByteArray()
  }

  private fun contentType(path: String): String =
    when (path.substringAfterLast('.', "").lowercase()) {
      "html" -> "text/html; charset=utf-8"
      "js", "mjs" -> "text/javascript; charset=utf-8"
      "css" -> "text/css; charset=utf-8"
      "json" -> "application/json"
      "webmanifest" -> "application/manifest+json"
      "wasm" -> "application/wasm"
      "svg" -> "image/svg+xml"
      "png" -> "image/png"
      "jpg", "jpeg" -> "image/jpeg"
      "ico" -> "image/x-icon"
      "woff2" -> "font/woff2"
      "woff" -> "font/woff"
      "ttf" -> "font/ttf"
      "txt" -> "text/plain; charset=utf-8"
      else -> "application/octet-stream"
    }
}
