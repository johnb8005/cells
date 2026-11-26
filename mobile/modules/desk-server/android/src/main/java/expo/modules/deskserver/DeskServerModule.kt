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
        while (true) {
          val header = reader.readLine() ?: break
          if (header.isEmpty()) break
        }
        val parts = requestLine.split(" ")
        val method = parts.getOrNull(0) ?: ""
        val target = parts.getOrNull(1) ?: "/"
        val out = client.getOutputStream()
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
