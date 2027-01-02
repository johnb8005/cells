package expo.modules.deskserver

import android.content.Context
import android.content.Intent
import android.content.res.AssetManager
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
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
      val context = appContext.reactContext
        ?: throw IllegalStateException("No application context")
      DeskServer.start(
        context.assets,
        File(context.cacheDir, "downloads"),
        File(context.cacheDir, "opened"),
      )
    }

    // A PDF another app asked Desk to open ("Open with", Share), see
    // plugins/withOpenFiles.js: the one Desk was started with, once
    Events("onOpenFile")

    AsyncFunction("takeOpenedFile") {
      val activity = appContext.currentActivity ?: return@AsyncFunction null
      val intent = activity.intent ?: return@AsyncFunction null
      synchronized(this@DeskServerModule) {
        if (intent === taken) return@AsyncFunction null
        taken = intent
      }
      DeskServer.takeOpenedFile(activity, intent)
    }

    // One handed over while Desk is running
    OnNewIntent { intent ->
      val context = appContext.reactContext ?: return@OnNewIntent
      synchronized(this@DeskServerModule) { taken = intent }
      thread(isDaemon = true) {
        DeskServer.takeOpenedFile(context, intent)?.let { sendEvent("onOpenFile", it) }
      }
    }
  }

  @Volatile private var taken: Intent? = null
}

object DeskServer {
  const val PORT = 8735
  private const val ROOT = "desk"
  private var socket: ServerSocket? = null

  @Synchronized
  fun start(assets: AssetManager, downloadsDir: File, openedDir: File): String {
    if (socket == null) {
      // Files handed over for an earlier download are of no use any more
      downloadsDir.deleteRecursively()
      downloadsDir.mkdirs()
      downloads = downloadsDir
      // Nor files opened from other apps in an earlier run (a Reader tab
      // that comes back says to open the file again)
      openedDir.deleteRecursively()
      openedDir.mkdirs()
      opened = openedDir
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
        val input = BufferedInputStream(client.getInputStream())
        val requestLine = readLine(input) ?: return
        val headers = mutableMapOf<String, String>()
        while (true) {
          val header = readLine(input) ?: break
          if (header.isEmpty()) break
          headers[header.substringBefore(':').trim().lowercase()] =
            header.substringAfter(':', "").trim()
        }
        val length = headers["content-length"]?.toLongOrNull() ?: 0L
        val parts = requestLine.split(" ")
        val method = parts.getOrNull(0) ?: ""
        val target = parts.getOrNull(1) ?: "/"
        val out = client.getOutputStream()
        val route = target.substringBefore('?')
        if (route == "/connect-return" || route == "/connect-answer") {
          val body = if (method == "POST") readText(input, length, 65536) else ""
          connect(method, route, body, out)
          return
        }
        if (route.startsWith("/opened/")) {
          serveOpened(method, route, out)
          return
        }
        if (route == "/download" || route.startsWith("/download/")) {
          download(method, route, headers, length, input, out)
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

  /** One header line (ISO-8859-1, without its CRLF); null at the end of the stream. */
  private fun readLine(input: InputStream): String? {
    val line = ByteArrayOutputStream()
    while (true) {
      val b = input.read()
      if (b < 0) return if (line.size() == 0) null else line.toString("ISO-8859-1")
      if (b == '\n'.code) break
      if (line.size() >= 16384) throw IllegalStateException("Header too long")
      line.write(b)
    }
    return line.toString("ISO-8859-1").trimEnd('\r')
  }

  private fun readText(input: InputStream, length: Long, limit: Int): String {
    val n = length.coerceIn(0, limit.toLong()).toInt()
    val buf = ByteArray(n)
    var read = 0
    while (read < n) {
      val got = input.read(buf, read, n - read)
      if (got < 0) break
      read += got
    }
    return String(buf, 0, read, Charsets.UTF_8)
  }

  // ---- Downloads (packages/platform/saveFile.ts) ----
  // Android's downloader only takes http(s) addresses, so a file a page made
  // (a Drawers file, an export: a blob: URL) can't be downloaded as it is.
  // The page posts the bytes here and gets an id back, then opens
  // /download/<id>/<name>: the web view hands that address to Android's
  // DownloadManager, which saves it to Downloads and shows it in the
  // notification shade. Ids are random and files go after a few minutes.
  @Volatile private var downloads: File? = null
  private val random = SecureRandom()
  private const val DOWNLOAD_LIMIT = 1L shl 30 // 1 GiB
  private const val DOWNLOAD_TTL_MS = 10 * 60 * 1000L
  private val ID = Regex("^[0-9a-f]{32}$")

  private fun download(
    method: String,
    route: String,
    headers: Map<String, String>,
    length: Long,
    input: InputStream,
    out: OutputStream,
  ) {
    val dir = downloads
    when {
      dir == null -> out.write(head(404, "text/plain", 0))
      // The header makes a browser ask first (CORS), and nothing allows it:
      // only Desk's own pages can hand a file over
      method == "POST" && route == "/download" && headers["x-desk-download"] == "1" -> {
        if (length <= 0 || length > DOWNLOAD_LIMIT) {
          out.write(head(413, "text/plain", 0))
        } else {
          dir.mkdirs()
          val now = System.currentTimeMillis()
          dir.listFiles()?.forEach {
            if (now - it.lastModified() > DOWNLOAD_TTL_MS) it.delete()
          }
          val id = ByteArray(16).also { random.nextBytes(it) }
            .joinToString("") { "%02x".format(it) }
          val file = File(dir, id)
          var left = length
          file.outputStream().use { sink ->
            val buf = ByteArray(64 * 1024)
            while (left > 0) {
              val n = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
              if (n < 0) break
              sink.write(buf, 0, n)
              left -= n
            }
          }
          if (left > 0) {
            file.delete()
            out.write(head(400, "text/plain", 0))
          } else {
            val type = headers["content-type"]?.takeIf { it.isNotBlank() }
              ?: "application/octet-stream"
            File(dir, "$id.type").writeText(type.take(200))
            val bytes = id.toByteArray()
            out.write(head(200, "text/plain; charset=utf-8", bytes.size))
            out.write(bytes)
          }
        }
      }
      (method == "GET" || method == "HEAD") && route.startsWith("/download/") -> {
        val rest = route.removePrefix("/download/")
        val id = rest.substringBefore('/')
        val file = File(dir, id)
        if (!ID.matches(id) || !file.isFile) {
          out.write(head(404, "text/plain", 0))
        } else {
          val name = URLDecoder.decode(rest.substringAfter('/', "download"), "UTF-8")
            .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
            .ifBlank { "download" }
          val type = File(dir, "$id.type").takeIf { it.isFile }?.readText()
            ?: "application/octet-stream"
          val ascii = name.replace(Regex("[^\\x20-\\x7e]"), "_").replace("\"", "_")
          val encoded = URLEncoder.encode(name, "UTF-8").replace("+", "%20")
          out.write(
            head(
              200,
              type,
              file.length(),
              "Content-Disposition: attachment; filename=\"$ascii\"; filename*=UTF-8''$encoded\r\n",
            ),
          )
          if (method == "GET") file.inputStream().use { it.copyTo(out, 64 * 1024) }
        }
      }
      else -> out.write(head(405, "text/plain", 0))
    }
    out.flush()
  }

  // ---- Files other apps open with Desk (plugins/withOpenFiles.js) ----
  // Android hands over a content:// address that only this app may read, and
  // only for a while. The file is copied to the cache under a random id, and
  // the page reads it from /opened/<id> (Reader, ?appFile=<id>). Other sites
  // can't read it: the server sends no CORS header, and ids can't be guessed.
  @Volatile private var opened: File? = null
  private const val OPENED_LIMIT = 512L shl 20 // 512 MiB

  /** Copies the file an intent hands over; its id, name and type, or null. */
  fun takeOpenedFile(context: Context, intent: Intent): Map<String, String>? {
    val uri: Uri = when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND -> streamOf(intent)
      else -> null
    } ?: return null
    val dir = opened ?: File(context.cacheDir, "opened").also { opened = it }
    return try {
      val resolver = context.contentResolver
      var name: String? = null
      if (uri.scheme == "content") {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
          ?.use { c -> if (c.moveToFirst() && !c.isNull(0)) name = c.getString(0) }
      }
      val type = intent.type ?: resolver.getType(uri) ?: "application/pdf"
      val fileName = (name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "Document")
        .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
        .ifBlank { "Document" }
        .let { withExtension(it, type) }
      dir.mkdirs()
      val id = ByteArray(16).also { random.nextBytes(it) }
        .joinToString("") { "%02x".format(it) }
      val file = File(dir, id)
      val input = resolver.openInputStream(uri) ?: return null
      var total = 0L
      input.use { source ->
        file.outputStream().use { sink ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = source.read(buf)
            if (n < 0) break
            total += n
            if (total > OPENED_LIMIT) throw IllegalStateException("File too large")
            sink.write(buf, 0, n)
          }
        }
      }
      mapOf("id" to id, "name" to fileName, "type" to type)
    } catch (e: Exception) {
      null
    }
  }

  // The extensions each type Desk opens goes by (plugins/withOpenFiles.js),
  // the first one the usual: the page picks the app by the name's extension
  // (apps.ts), so a name without one gets it
  private val EXTENSIONS = mapOf(
    "application/pdf" to listOf("pdf"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" to listOf("xlsx"),
    "application/vnd.ms-excel" to listOf("xls", "xlsx", "csv"),
    "text/csv" to listOf("csv"),
    "text/comma-separated-values" to listOf("csv"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document" to listOf("docx"),
    "text/markdown" to listOf("md", "markdown"),
    "text/x-markdown" to listOf("md", "markdown"),
    "text/plain" to listOf("txt", "md", "markdown", "csv", "tsv"),
  )

  private fun withExtension(name: String, type: String): String {
    val extensions = EXTENSIONS[type.lowercase().substringBefore(';').trim()] ?: return name
    val lower = name.lowercase()
    return if (extensions.any { lower.endsWith(".$it") }) name else "$name.${extensions[0]}"
  }

  @Suppress("DEPRECATION")
  private fun streamOf(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri

  private fun serveOpened(method: String, route: String, out: OutputStream) {
    val id = route.removePrefix("/opened/")
    val file = opened?.let { File(it, id) }
    if (method != "GET" && method != "HEAD") {
      out.write(head(405, "text/plain", 0))
    } else if (!ID.matches(id) || file == null || !file.isFile) {
      out.write(head(404, "text/plain", 0))
    } else {
      // The page gives it its type (Reader, Cells, Letter, Notes)
      out.write(head(200, "application/octet-stream", file.length()))
      if (method == "GET") file.inputStream().use { it.copyTo(out, 64 * 1024) }
    }
    out.flush()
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
    body: String,
    out: OutputStream,
  ) {
    when {
      method == "GET" && route == "/connect-return" -> {
        val page = returnPage.toByteArray()
        out.write(head(200, "text/html; charset=utf-8", page.size))
        out.write(page)
      }
      method == "POST" && route == "/connect-answer" -> {
        val answer = body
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
  private fun head(status: Int, type: String, length: Int): ByteArray =
    head(status, type, length.toLong())

  private fun head(status: Int, type: String, length: Long, extra: String = ""): ByteArray {
    val reason = when (status) {
      200 -> "OK"
      204 -> "No Content"
      400 -> "Bad Request"
      404 -> "Not Found"
      413 -> "Payload Too Large"
      else -> "Method Not Allowed"
    }
    return ("HTTP/1.1 $status $reason\r\n" +
      "Content-Type: $type\r\n" +
      "Content-Length: $length\r\n" +
      extra +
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
