package yilmazgiller.tube

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {

    private var webView: WebView? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingNativeVoiceLang: String? = null
    private var pendingRemoteVoiceTrigger = false
    private var pageReady = false
    private var speechRecognizer: SpeechRecognizer? = null
    private var isNativeListening = false
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var fullscreenContainer: FrameLayout? = null
    private val httpExecutor = Executors.newFixedThreadPool(8)

    private val requestMicPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val pendingWeb = pendingPermissionRequest
            pendingPermissionRequest = null
            if (pendingWeb != null) {
                if (granted) {
                    pendingWeb.grant(pendingWeb.resources)
                } else {
                    pendingWeb.deny()
                }
            }

            val pendingLang = pendingNativeVoiceLang
            pendingNativeVoiceLang = null
            if (pendingLang != null) {
                if (granted) {
                    startNativeSpeechInternal(pendingLang)
                } else {
                    emitNativeVoiceError(
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
                        "Mikrofon izni verilmedi. TV Box uygulama ayarlarından mikrofon iznini açın."
                    )
                }
            }
        }

    private val remoteMicKeyCodes = setOf(
        KeyEvent.KEYCODE_SEARCH,
        KeyEvent.KEYCODE_ASSIST,
        KeyEvent.KEYCODE_VOICE_ASSIST,
        KeyEvent.KEYCODE_MEDIA_RECORD,
        KeyEvent.KEYCODE_F2,
        KeyEvent.KEYCODE_F4
    )

    private val voiceIntentActions = setOf(
        Intent.ACTION_SEARCH,
        Intent.ACTION_VOICE_COMMAND,
        Intent.ACTION_ASSIST,
        "android.speech.action.WEB_SEARCH"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        hideSystemBars()

        if (intent?.action in voiceIntentActions) {
            pendingRemoteVoiceTrigger = true
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (customView != null) {
                        hideCustomFullscreenView()
                        return
                    }
                    val view = webView
                    if (view != null && view.canGoBack()) {
                        view.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )

        setContent {
            YilmazTubeScreen(
                onWebViewReady = { view ->
                    webView = view
                    view.addJavascriptInterface(NativeVoiceBridge(), "YilmazNativeVoice")
                    view.addJavascriptInterface(NativeHttpBridge(), "YilmazNativeHttp")
                    view.requestFocus()
                },
                onPageReady = {
                    pageReady = true
                    if (pendingRemoteVoiceTrigger) {
                        pendingRemoteVoiceTrigger = false
                        triggerRemoteVoiceInApp()
                    }
                },
                onAttachContainer = { container -> fullscreenContainer = container },
                onShowCustomView = ::showCustomFullscreenView,
                onHideCustomView = ::hideCustomFullscreenView,
                onPermissionRequest = ::handleWebPermissionRequest
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action in voiceIntentActions) {
            if (pageReady) {
                triggerRemoteVoiceInApp()
            } else {
                pendingRemoteVoiceTrigger = true
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode in remoteMicKeyCodes) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                triggerRemoteVoiceInApp()
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun triggerRemoteVoiceInApp() {
        runOnUiThread {
            val view = webView ?: return@runOnUiThread
            view.evaluateJavascript(
                "window.__yilmazTriggerRemoteVoice && window.__yilmazTriggerRemoteVoice();",
                null
            )
        }
    }

    private fun isTrustedLocalOrigin(): Boolean {
        val url = webView?.url ?: return false
        return url.startsWith("https://appassets.androidplatform.net")
    }

    private fun isBlockedHost(host: String): Boolean {
        val lower = host.lowercase().trim()
        if (lower.isEmpty() || lower == "localhost" || lower.endsWith(".local")) return true
        return runCatching {
            val addrs = InetAddress.getAllByName(lower)
            addrs.any { addr ->
                addr.isLoopbackAddress ||
                    addr.isLinkLocalAddress ||
                    addr.isAnyLocalAddress ||
                    addr.isSiteLocalAddress ||
                    addr.isMulticastAddress
            }
        }.getOrDefault(false)
    }

    private fun resolveNativeHttp(requestId: String, payload: JSONObject) {
        val safeId = JSONObject.quote(requestId)
        val safePayload = payload.toString()
        runOnUiThread {
            val view = webView ?: return@runOnUiThread
            view.evaluateJavascript(
                "window.__yilmazNativeHttpResolve && window.__yilmazNativeHttpResolve($safeId, $safePayload);",
                null
            )
        }
    }

    private fun executeNativeHttpRequest(
        requestId: String,
        rawUrl: String,
        method: String,
        headersJson: String?,
        body: String?
    ) {
        runOnUiThread {
            if (!isTrustedLocalOrigin()) {
                resolveNativeHttp(
                    requestId,
                    JSONObject()
                        .put("ok", false)
                        .put("status", 403)
                        .put("error", "Untrusted origin")
                )
                return@runOnUiThread
            }

            httpExecutor.execute {
                try {
                    var currentUrl = rawUrl.trim()
                    val cleanMethod = method.uppercase().ifEmpty { "GET" }
                    if (cleanMethod != "GET" && cleanMethod != "POST" && cleanMethod != "HEAD") {
                        resolveNativeHttp(
                            requestId,
                            JSONObject().put("ok", false).put("status", 405).put("error", "Method not allowed")
                        )
                        return@execute
                    }

                    val maxRedirects = 5
                    var conn: HttpURLConnection? = null
                    var statusCode = 0
                    var finalUrl = currentUrl

                    for (hop in 0..maxRedirects) {
                        val parsed = URL(currentUrl)
                        val proto = parsed.protocol.lowercase()
                        if (proto != "https" && proto != "http") {
                            throw SecurityException("Unsupported protocol")
                        }
                        if (isBlockedHost(parsed.host)) {
                            throw SecurityException("Blocked private host")
                        }

                        conn = (parsed.openConnection() as HttpURLConnection).apply {
                            instanceFollowRedirects = false
                            connectTimeout = 9000
                            readTimeout = 12000
                            requestMethod = if (hop == 0) cleanMethod else "GET"
                            setRequestProperty(
                                "User-Agent",
                                "Mozilla/5.0 (Linux; Android 12; TV Box) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                            )
                            setRequestProperty("Accept-Language", "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7")
                            setRequestProperty("Accept", "application/json, text/html, text/plain, */*")

                            if (hop == 0 && !headersJson.isNullOrBlank()) {
                                runCatching {
                                    val hObj = JSONObject(headersJson)
                                    val keys = hObj.keys()
                                    while (keys.hasNext()) {
                                        val k = keys.next()
                                        val lower = k.lowercase()
                                        if (lower != "host" && lower != "content-length" && lower != "connection") {
                                            setRequestProperty(k, hObj.optString(k, ""))
                                        }
                                    }
                                }
                            }

                            if (hop == 0 && cleanMethod == "POST" && !body.isNullOrEmpty()) {
                                doOutput = true
                                val bytes = body.toByteArray(Charsets.UTF_8)
                                outputStream.use { out -> out.write(bytes) }
                            }
                        }

                        statusCode = conn.responseCode
                        finalUrl = currentUrl
                        if (statusCode in 300..399) {
                            val location = conn.getHeaderField("Location")
                            conn.disconnect()
                            if (location.isNullOrBlank()) break
                            currentUrl = URL(parsed, location).toString()
                            continue
                        }
                        break
                    }

                    val activeConn = conn ?: throw IllegalStateException("Connection failed")
                    val contentType = activeConn.contentType ?: "text/plain; charset=utf-8"
                    val stream = runCatching {
                        if (statusCode >= 400) activeConn.errorStream else activeConn.inputStream
                    }.getOrNull()

                    val maxBytes = 2 * 1024 * 1024
                    val text = if (stream != null && cleanMethod != "HEAD") {
                        stream.use { input ->
                            val out = ByteArrayOutputStream()
                            val buf = ByteArray(8192)
                            var total = 0
                            while (total < maxBytes) {
                                val read = input.read(buf, 0, minOf(buf.size, maxBytes - total))
                                if (read <= 0) break
                                out.write(buf, 0, read)
                                total += read
                            }
                            out.toString(Charsets.UTF_8.name())
                        }
                    } else {
                        ""
                    }
                    activeConn.disconnect()

                    resolveNativeHttp(
                        requestId,
                        JSONObject()
                            .put("ok", statusCode in 200..299)
                            .put("status", statusCode)
                            .put("finalUrl", finalUrl)
                            .put("contentType", contentType)
                            .put("text", text)
                    )
                } catch (e: Exception) {
                    resolveNativeHttp(
                        requestId,
                        JSONObject()
                            .put("ok", false)
                            .put("status", 0)
                            .put("error", e.message ?: "Network error")
                    )
                }
            }
        }
    }

    inner class NativeHttpBridge {
        @JavascriptInterface
        fun request(
            requestId: String,
            url: String,
            method: String?,
            headersJson: String?,
            body: String?
        ) {
            executeNativeHttpRequest(
                requestId = requestId,
                rawUrl = url,
                method = method ?: "GET",
                headersJson = headersJson,
                body = body
            )
        }
    }

    private fun emitNativeVoiceEvent(payload: JSONObject) {
        val safeJson = payload.toString()
        runOnUiThread {
            val view = webView ?: return@runOnUiThread
            view.evaluateJavascript(
                "window.__yilmazNativeVoiceEvent && window.__yilmazNativeVoiceEvent($safeJson);",
                null
            )
        }
    }

    private fun emitNativeVoiceState(state: String) {
        emitNativeVoiceEvent(
            JSONObject()
                .put("type", "state")
                .put("state", state)
        )
    }

    private fun emitNativeVoiceError(code: Int, message: String) {
        isNativeListening = false
        emitNativeVoiceState("idle")
        emitNativeVoiceEvent(
            JSONObject()
                .put("type", "error")
                .put("code", code)
                .put("message", message)
        )
    }

    private fun startNativeSpeech(langTag: String) {
        runOnUiThread {
            if (!isTrustedLocalOrigin()) return@runOnUiThread
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                pendingNativeVoiceLang = langTag
                requestMicPermission.launch(Manifest.permission.RECORD_AUDIO)
                return@runOnUiThread
            }
            startNativeSpeechInternal(langTag)
        }
    }

    private fun startNativeSpeechInternal(langTag: String) {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emitNativeVoiceError(
                SpeechRecognizer.ERROR_CLIENT,
                "Bu TV Box cihazında ses tanıma servisi bulunamadı. Komutunuzu yazarak gönderebilirsiniz."
            )
            return
        }

        destroySpeechRecognizer()

        val recognizer = runCatching { SpeechRecognizer.createSpeechRecognizer(this) }.getOrNull()
        if (recognizer == null) {
            emitNativeVoiceError(
                SpeechRecognizer.ERROR_CLIENT,
                "Mikrofon servisi başlatılamadı."
            )
            return
        }

        speechRecognizer = recognizer
        recognizer.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                isNativeListening = true
                emitNativeVoiceState("listening")
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}

            override fun onEndOfSpeech() {
                isNativeListening = false
            }

            override fun onError(error: Int) {
                val msg = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH,
                    SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                        "Ses algılanamadı. Kumanda mikrofon tuşuna basıp tekrar konuşun."
                    SpeechRecognizer.ERROR_AUDIO ->
                        "Kumanda mikrofonundan ses alınamadı. Mikrofon bağlantısını kontrol edin."
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                        "Mikrofon izni verilmedi. TV Box uygulama ayarlarından mikrofon iznini açın."
                    SpeechRecognizer.ERROR_NETWORK,
                    SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                        "İnternet bağlantısı gerekiyor."
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
                        "Ses tanıma servisi meşgul. Bir saniye sonra tekrar deneyin."
                    else ->
                        "Ses tanıma tamamlanamadı. Tekrar deneyin."
                }
                destroySpeechRecognizer()
                emitNativeVoiceError(error, msg)
            }

            override fun onResults(results: Bundle?) {
                val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val primary = matches?.firstOrNull()?.trim().orEmpty()
                destroySpeechRecognizer()
                isNativeListening = false
                emitNativeVoiceState("idle")

                if (primary.isNotEmpty()) {
                    val altArr = JSONArray()
                    matches?.forEach { m ->
                        val trimmed = m.trim()
                        if (trimmed.isNotEmpty()) altArr.put(trimmed)
                    }
                    emitNativeVoiceEvent(
                        JSONObject()
                            .put("type", "result")
                            .put("text", primary)
                            .put("alternatives", altArr)
                    )
                } else {
                    emitNativeVoiceEvent(
                        JSONObject()
                            .put("type", "error")
                            .put("code", SpeechRecognizer.ERROR_NO_MATCH)
                            .put("message", "Ses algılanamadı. Tekrar deneyin.")
                    )
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val partial = partialResults
                    ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull()
                    ?.trim()
                    .orEmpty()
                if (partial.isNotEmpty()) {
                    emitNativeVoiceEvent(
                        JSONObject()
                            .put("type", "partial")
                            .put("text", partial)
                    )
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val cleanLang = langTag.trim().ifEmpty { "tr-TR" }
        val speechIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, cleanLang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, cleanLang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
        }

        val started = runCatching {
            recognizer.startListening(speechIntent)
            isNativeListening = true
            emitNativeVoiceState("listening")
        }.isSuccess

        if (!started) {
            destroySpeechRecognizer()
            emitNativeVoiceError(
                SpeechRecognizer.ERROR_CLIENT,
                "Ses tanıma başlatılamadı."
            )
        }
    }

    private fun stopNativeSpeech() {
        runOnUiThread {
            if (isNativeListening) {
                runCatching { speechRecognizer?.stopListening() }
            }
        }
    }

    private fun cancelNativeSpeech() {
        runOnUiThread {
            destroySpeechRecognizer()
            if (isNativeListening) {
                isNativeListening = false
                emitNativeVoiceState("idle")
            }
        }
    }

    private fun destroySpeechRecognizer() {
        val rec = speechRecognizer ?: return
        speechRecognizer = null
        runCatching { rec.cancel() }
        runCatching { rec.destroy() }
    }

    inner class NativeVoiceBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean {
            return SpeechRecognizer.isRecognitionAvailable(this@MainActivity)
        }

        @JavascriptInterface
        fun startListening(langTag: String?) {
            startNativeSpeech(langTag ?: "tr-TR")
        }

        @JavascriptInterface
        fun stopListening() {
            stopNativeSpeech()
        }

        @JavascriptInterface
        fun cancelListening() {
            cancelNativeSpeech()
        }
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        if (!wantsAudio) {
            request.deny()
            return
        }
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else {
            pendingPermissionRequest?.deny()
            pendingPermissionRequest = request
            requestMicPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun showCustomFullscreenView(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (customView != null) {
            callback.onCustomViewHidden()
            return
        }
        customView = view
        customViewCallback = callback
        fullscreenContainer?.addView(
            view,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        fullscreenContainer?.visibility = View.VISIBLE
        webView?.visibility = View.GONE
        hideSystemBars()
    }

    private fun hideCustomFullscreenView() {
        val view = customView ?: return
        fullscreenContainer?.removeView(view)
        fullscreenContainer?.visibility = View.GONE
        webView?.visibility = View.VISIBLE
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        hideSystemBars()
    }

    private fun hideSystemBars() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        webView?.onResume()
    }

    override fun onPause() {
        cancelNativeSpeech()
        webView?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        cancelNativeSpeech()
        httpExecutor.shutdownNow()
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun YilmazTubeScreen(
    onWebViewReady: (WebView) -> Unit,
    onPageReady: () -> Unit,
    onAttachContainer: (FrameLayout) -> Unit,
    onShowCustomView: (View, WebChromeClient.CustomViewCallback) -> Unit,
    onHideCustomView: () -> Unit,
    onPermissionRequest: (PermissionRequest) -> Unit
) {
    AndroidView(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF090A0F)),
        factory = { context ->
            val root = FrameLayout(context).apply {
                setBackgroundColor(Color.parseColor("#090A0F"))
            }

            val assetLoader = WebViewAssetLoader.Builder()
                .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(context))
                .build()

            val webView = WebView(context).apply {
                setBackgroundColor(Color.parseColor("#090A0F"))
                isFocusable = true
                isFocusableInTouchMode = true
                overScrollMode = View.OVER_SCROLL_NEVER

                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    allowFileAccess = false
                    allowContentAccess = false
                    setSupportZoom(false)
                    builtInZoomControls = false
                    displayZoomControls = false
                    loadWithOverviewMode = true
                    useWideViewPort = true
                    cacheMode = WebSettings.LOAD_DEFAULT
                    mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                }

                webViewClient = object : WebViewClient() {
                    private fun handleExternalUri(uri: Uri): Boolean {
                        if (uri.host == "appassets.androidplatform.net") {
                            return false
                        }
                        val scheme = uri.scheme?.lowercase() ?: ""
                        if (scheme == "https" || scheme == "http") {
                            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            runCatching { context.startActivity(intent) }
                            return true
                        }
                        return true
                    }

                    override fun shouldInterceptRequest(
                        view: WebView,
                        request: WebResourceRequest
                    ): WebResourceResponse? {
                        return assetLoader.shouldInterceptRequest(request.url)
                    }

                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        return handleExternalUri(request.url)
                    }

                    @Suppress("OVERRIDE_DEPRECATION")
                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        url: String
                    ): Boolean {
                        return handleExternalUri(Uri.parse(url))
                    }

                    override fun onPageFinished(view: WebView, url: String?) {
                        super.onPageFinished(view, url)
                        if (url?.startsWith("https://appassets.androidplatform.net") == true) {
                            onPageReady()
                        }
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    override fun onPermissionRequest(request: PermissionRequest) {
                        onPermissionRequest(request)
                    }

                    override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                        onShowCustomView(view, callback)
                    }

                    override fun onHideCustomView() {
                        onHideCustomView()
                    }
                }

                loadUrl("https://appassets.androidplatform.net/index.html")
            }

            val fullscreenLayer = FrameLayout(context).apply {
                setBackgroundColor(Color.BLACK)
                visibility = View.GONE
            }

            root.addView(
                webView,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
            root.addView(
                fullscreenLayer,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )

            onAttachContainer(fullscreenLayer)
            onWebViewReady(webView)
            root
        }
    )
}
