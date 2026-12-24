package com.freebuff.chess

import android.app.Activity
import android.content.res.AssetManager
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket

// Shows the game in a full-screen WebView. The game files (HTML, JS,
// Stockfish 19 and Lc0) are in the app assets and are served on
// http://127.0.0.1 so that Web Workers and ES modules work as usual.
class MainActivity : Activity() {
    private var web: WebView? = null
    private var server: AssetServer? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(0, 0, 0)
        window.navigationBarColor = Color.rgb(0, 0, 0)

        val view = WebView(this)
        view.setBackgroundColor(Color.rgb(0, 0, 0))
        view.setKeepScreenOn(true)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.mediaPlaybackRequiresUserGesture = false
        view.webChromeClient = WebChromeClient()
        view.webViewClient = WebViewClient()
        setContentView(view)
        web = view

        val srv = AssetServer(assets)
        server = srv
        val port = srv.start()
        view.loadUrl("http://127.0.0.1:$port/index.html")
    }

    override fun onDestroy() {
        server?.stop()
        web?.destroy()
        web = null
        super.onDestroy()
    }
}

// A very small HTTP server that serves the files in assets/www.
private class AssetServer(private val assets: AssetManager) {
    private var socket: ServerSocket? = null

    fun start(): Int {
        val s = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        socket = s
        val t = Thread { acceptLoop(s) }
        t.isDaemon = true
        t.start()
        return s.localPort
    }

    fun stop() {
        try {
            socket?.close()
        } catch (e: Exception) {
            // already closed
        }
    }

    private fun acceptLoop(s: ServerSocket) {
        while (!s.isClosed) {
            val client = try {
                s.accept()
            } catch (e: Exception) {
                return
            }
            val t = Thread { handle(client) }
            t.isDaemon = true
            t.start()
        }
    }

    private fun handle(client: Socket) {
        try {
            client.use { c ->
                val input = BufferedReader(InputStreamReader(c.getInputStream(), "ISO-8859-1"))
                val request = input.readLine() ?: return
                var line = input.readLine()
                while (!line.isNullOrEmpty()) {
                    line = input.readLine() // skip request headers
                }
                val parts = request.split(" ")
                val method = parts.getOrNull(0) ?: "GET"
                val rawPath = parts.getOrNull(1) ?: "/"
                if (method != "GET" && method != "HEAD") {
                    respond(c, "405 Method Not Allowed", "text/plain", ByteArray(0), false)
                    return
                }
                val path = rawPath.substringBefore('?').substringBefore('#').trimStart('/').ifEmpty { "index.html" }
                if (path.contains("..")) {
                    respond(c, "403 Forbidden", "text/plain", ByteArray(0), false)
                    return
                }
                val bytes = try {
                    assets.open("www/$path").use { it.readBytes() }
                } catch (e: Exception) {
                    null
                }
                if (bytes == null) {
                    respond(c, "404 Not Found", "text/plain", ByteArray(0), false)
                    return
                }
                respond(c, "200 OK", mimeOf(path), bytes, method == "HEAD")
            }
        } catch (e: Exception) {
            // the browser closed the connection
        }
    }

    private fun respond(c: Socket, status: String, type: String, body: ByteArray, headOnly: Boolean) {
        val out = c.getOutputStream()
        val header = "HTTP/1.1 $status\r\n" +
            "Content-Type: $type\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n"
        out.write(header.toByteArray(Charsets.ISO_8859_1))
        if (!headOnly) out.write(body)
        out.flush()
    }

    private fun mimeOf(path: String): String {
        return when (path.substringAfterLast('.', "").lowercase()) {
            "html" -> "text/html; charset=utf-8"
            "js", "mjs" -> "text/javascript; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "wasm" -> "application/wasm"
            "onnx" -> "application/octet-stream"
            "png" -> "image/png"
            "svg" -> "image/svg+xml"
            "json" -> "application/json"
            "txt" -> "text/plain; charset=utf-8"
            else -> "application/octet-stream"
        }
    }
}
