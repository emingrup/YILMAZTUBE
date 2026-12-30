package com.yilmazgiller.tube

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
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {

    companion object {
        private const val PREFS_NAME = "yilmaztube_prefs"
        private const val KEY_SPLASH_DURATION = "splash_duration_ms"
        private const val DEFAULT_SPLASH_DURATION = 2000
        private const val APP_ENTRY_URL = "https://appassets.androidplatform.net/index.html"
        const val YOUTUBE_PAGE_LAYOUT_SCRIPT = """
            (() => {
              const host = location.hostname.toLowerCase();
              if (window.top !== window ||
                  (host !== 'youtube.com' && !host.endsWith('.youtube.com') &&
                   host !== 'youtube-nocookie.com' && !host.endsWith('.youtube-nocookie.com'))) return;
              let viewport = document.querySelector('meta[name="viewport"]');
              if (!viewport) {
                viewport = document.createElement('meta');
                viewport.name = 'viewport';
                (document.head || document.documentElement).appendChild(viewport);
              }
              viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
              if (document.getElementById('yilmaz-youtube-fullscreen-fit')) return;
              const style = document.createElement('style');
              style.id = 'yilmaz-youtube-fullscreen-fit';
              style.textContent = `
                html, body {
                  width: 100% !important;
                  max-width: 100vw !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  overflow-x: hidden !important;
                }
                body {
                  min-height: 100vh !important;
                  min-height: 100dvh !important;
                }
                ytlr-app, ytd-app, ytm-app {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                  box-sizing: border-box !important;
                }
              `;
              (document.head || document.documentElement).appendChild(style);
            })();
        """
        const val YOUTUBE_TV_VIDEO_CAPTURE_SCRIPT = """
            (() => {
              const host = location.hostname.toLowerCase();
              if (window.top !== window || !location.pathname.startsWith('/tv') ||
                  (host !== 'youtube.com' && !host.endsWith('.youtube.com'))) return;
              if (window.__yilmazYoutubeVideoCaptureInstalled) return;
              window.__yilmazYoutubeVideoCaptureInstalled = true;
              let lastVideoId = null;
              const captureVideo = () => {
                if (!window.NovaNative || typeof window.NovaNative.openYoutubeVideo !== 'function') return;
                const route = location.hash.slice(1);
                const [path, query = ''] = route.split('?');
                if (!/^\/?watch\/?$/.test(path)) {
                  lastVideoId = null;
                  return;
                }
                const videoId = new URLSearchParams(query).get('v');
                if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || videoId === lastVideoId) return;
                const title = (document.title || '').replace(/\s*-\s*YouTube$/i, '').trim().slice(0, 200);
                if (window.NovaNative.openYoutubeVideo(videoId, title || 'YouTube video')) {
                  lastVideoId = videoId;
                }
              };
              window.addEventListener('hashchange', captureVideo);
              window.addEventListener('popstate', captureVideo);
              window.addEventListener('yt-navigate-finish', captureVideo);
              const originalPushState = history.pushState;
              history.pushState = function(...args) {
                const result = originalPushState.apply(this, args);
                captureVideo();
                return result;
              };
              const originalReplaceState = history.replaceState;
              history.replaceState = function(...args) {
                const result = originalReplaceState.apply(this, args);
                captureVideo();
                return result;
              };
              captureVideo();
            })();
        """
    }

    private var webView: WebView? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingNativeVoiceLang: String? = null
    private var pendingRemoteVoiceTrigger = false
    private var pageReady = false
    private var webOverlayOpen = false
    @Volatile private var youtubePageOpen = false
    private var clearHistoryOnAppLoad = false
    @Volatile private var appPageActive = false
    private var splashDurationMs = 2000
    private var speechRecognizer: SpeechRecognizer? = null
    private var isNativeListening = false
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var fullscreenContainer: FrameLayout? = null
    private var defaultWebViewUserAgent: String? = null
    private val youtubeTvExtensionManager by lazy(LazyThreadSafetyMode.NONE) {
        YoutubeTvExtensionManager(applicationContext)
    }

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

    // TV Box remote microphone / search / assist hardware keys
    private val remoteMicKeyCodes = setOf(
        KeyEvent.KEYCODE_SEARCH,
        KeyEvent.KEYCODE_ASSIST,
        KeyEvent.KEYCODE_VOICE_ASSIST,
        KeyEvent.KEYCODE_MEDIA_RECORD,
        KeyEvent.KEYCODE_F2,
        KeyEvent.KEYCODE_F4
    )

    private val youtubeTvNavigationKeyCodes = setOf(
        KeyEvent.KEYCODE_DPAD_UP,
        KeyEvent.KEYCODE_DPAD_DOWN,
        KeyEvent.KEYCODE_DPAD_LEFT,
        KeyEvent.KEYCODE_DPAD_RIGHT,
        KeyEvent.KEYCODE_DPAD_CENTER,
        KeyEvent.KEYCODE_ENTER,
        KeyEvent.KEYCODE_NUMPAD_ENTER
    )

    private val voiceIntentActions = setOf(
        Intent.ACTION_SEARCH,
        Intent.ACTION_VOICE_COMMAND,
        Intent.ACTION_ASSIST,
        "android.speech.action.WEB_SEARCH"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        splashDurationMs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .getInt(KEY_SPLASH_DURATION, DEFAULT_SPLASH_DURATION)
            .coerceIn(0, 10000)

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
                    val view = webView
                    if (view != null && youtubePageOpen) {
                        if (customView != null) hideCustomFullscreenView()
                        youtubePageOpen = false
                        webOverlayOpen = true
                        clearHistoryOnAppLoad = true
                        defaultWebViewUserAgent?.let { view.settings.userAgentString = it }
                        view.loadUrl(APP_ENTRY_URL)
                        view.requestFocus()
                        hideSystemBars()
                        return
                    }
                    if (customView != null) {
                        hideCustomFullscreenView()
                        return
                    }
                    if (view != null && webOverlayOpen) {
                        view.evaluateJavascript(
                            "window.__novaBack ? window.__novaBack() === true : false;",
                        ) { handled ->
                            if (handled != "true") {
                                webOverlayOpen = false
                                if (view.canGoBack()) {
                                    view.goBack()
                                } else {
                                    isEnabled = false
                                    onBackPressedDispatcher.onBackPressed()
                                }
                            }
                        }
                        return
                    }
                    if (view != null && view.canGoBack()) {
                        view.goBack()
                        return
                    }
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        )

        setContent {
            val splashMs = splashDurationMs
            var pageLoaded by remember { mutableStateOf(false) }
            var minSplashElapsed by remember { mutableStateOf(splashMs <= 0) }
            var splashTimedOut by remember { mutableStateOf(false) }

            // Splash ekranı ayarlanan süre kadar görünür (varsayılan 2 saniye).
            LaunchedEffect(Unit) {
                if (splashMs > 0) delay(splashMs.toLong())
                minSplashElapsed = true
            }
            LaunchedEffect(Unit) {
                delay((splashMs + 6000L).coerceAtLeast(6000L))
                splashTimedOut = true
            }

            val splashVisible = splashMs > 0 && !(minSplashElapsed && (pageLoaded || splashTimedOut))

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(ComposeColor(0xFF0B0E15))
            ) {
                YilmazTubeScreen(
                    appEntryUrl = APP_ENTRY_URL,
                    onWebViewReady = { view ->
                        webView = view
                        defaultWebViewUserAgent = view.settings.userAgentString
                        view.addJavascriptInterface(NativeVoiceBridge(), "NovaNativeVoice")
                        view.addJavascriptInterface(NativeBridge(), "NovaNative")
                        view.requestFocus()
                    },
                    isYoutubePageOpen = { youtubePageOpen },
                    shouldBlockYouTubeAdRequest =
                        youtubeTvExtensionManager::shouldBlockYouTubeAdRequest,
                    onWebPageStarted = { url ->
                        appPageActive = url?.startsWith("https://appassets.androidplatform.net/") == true
                    },
                    onAppPageLoaded = { view ->
                        appPageActive = true
                        youtubePageOpen = false
                        if (clearHistoryOnAppLoad) {
                            view.clearHistory()
                            clearHistoryOnAppLoad = false
                        }
                        youtubeTvExtensionManager.installDefaultInjectedExtensions { statuses ->
                            runOnUiThread {
                                if (appPageActive) {
                                    webView?.evaluateJavascript(
                                        "window.__novaInjectedChromeExtensionsStatusUpdate?.($statuses);" +
                                            "window.__novaInjectedChromeExtensionsUpdate?.($statuses);",
                                        null
                                    )
                                }
                            }
                        }
                    },
                    onYoutubePageLoaded = { view, url ->
                        youtubeTvExtensionManager.injectInto(view, url)
                        view.evaluateJavascript(YOUTUBE_PAGE_LAYOUT_SCRIPT, null)
                        view.evaluateJavascript(YOUTUBE_TV_VIDEO_CAPTURE_SCRIPT, null)
                    },
                    onPageReady = {
                        pageLoaded = true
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

                AnimatedVisibility(
                    visible = splashVisible,
                    exit = fadeOut(animationSpec = tween(durationMillis = 420))
                ) {
                    SplashScreenImage()
                }
            }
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

    // Capture the remote mic/search/assist keys before Android can hand them to Google Assistant.
    // Pressing the remote microphone key always locks back into YILMAZTUBE and opens the assistant.
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode in remoteMicKeyCodes) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                triggerRemoteVoiceInApp()
            }
            return true
        }
        if (youtubePageOpen && event.keyCode in youtubeTvNavigationKeyCodes) {
            webView?.let { view ->
                if (!view.hasFocus()) view.requestFocus()
                view.dispatchKeyEvent(event)
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun triggerRemoteVoiceInApp() {
        runOnUiThread {
            val view = webView ?: return@runOnUiThread
            view.bringToFront()
            view.requestFocus()
            view.evaluateJavascript(
                "window.__novaTriggerRemoteVoice && window.__novaTriggerRemoteVoice();",
                null
            )
        }
    }

    private fun launchYouTubeApp() {
        val candidates = listOf(
            "com.google.android.youtube.tv",
            "com.google.android.youtube"
        )
        for (pkg in candidates) {
            val launchIntent = runCatching { packageManager.getLaunchIntentForPackage(pkg) }.getOrNull()
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
                val started = runCatching { startActivity(launchIntent) }.isSuccess
                if (started) return
            }
        }
        // Fallback: open YouTube TV web page in the TV Box browser
        val webIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/tv")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { startActivity(webIntent) }
    }

    inner class NativeBridge {
        @JavascriptInterface
        fun openYoutube(): Boolean {
            runOnUiThread {
                if (youtubeTvExtensionManager.status().optBoolean("enabled")) {
                    openYoutubePage("https://www.youtube.com/tv#/home", isTvPage = true)
                } else {
                    launchYouTubeApp()
                }
            }
            return true
        }

        @JavascriptInterface
        fun openYoutubeTv(url: String): Boolean {
            val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
            val validHost = uri.host == "www.youtube.com" || uri.host == "youtube.com"
            if (
                !validHost ||
                uri.scheme != "https" ||
                uri.path != "/tv" ||
                !appPageActive
            ) {
                return false
            }
            appPageActive = false
            runOnUiThread {
                openYoutubePage(uri.toString(), isTvPage = true)
            }
            return true
        }

        @JavascriptInterface
        fun openYoutubeWeb(url: String): Boolean {
            val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
            if (
                uri.scheme != "https" ||
                (uri.host != "youtube.com" && uri.host != "www.youtube.com") ||
                uri.path != "/" ||
                uri.getQueryParameter("app") != "desktop" ||
                !appPageActive
            ) {
                return false
            }
            appPageActive = false
            runOnUiThread {
                openYoutubePage(uri.toString(), isTvPage = false)
            }
            return true
        }

        @JavascriptInterface
        fun openYoutubeVideo(videoId: String, title: String): Boolean {
            val currentUri = webView?.url?.let(Uri::parse) ?: return false
            val currentHost = currentUri.host
            if (
                !youtubePageOpen ||
                appPageActive ||
                currentUri.scheme != "https" ||
                (currentHost != "youtube.com" && currentHost != "www.youtube.com") ||
                currentUri.path != "/tv" ||
                !videoId.matches(Regex("^[A-Za-z0-9_-]{11}$"))
            ) {
                return false
            }

            youtubePageOpen = false
            runOnUiThread {
                val view = webView ?: return@runOnUiThread
                webOverlayOpen = true
                clearHistoryOnAppLoad = true
                defaultWebViewUserAgent?.let { view.settings.userAgentString = it }
                val appUrl = Uri.parse(APP_ENTRY_URL).buildUpon()
                    .appendQueryParameter("youtubeVideoId", videoId)
                    .appendQueryParameter("youtubeVideoTitle", title.take(200))
                    .build()
                view.loadUrl(appUrl.toString())
                view.requestFocus()
                hideSystemBars()
            }
            return true
        }

        @JavascriptInterface
        fun getYoutubeTvExtensionStatus(): String {
            if (!appPageActive) return JSONObject().put("supported", false).toString()
            return youtubeTvExtensionManager.status().toString()
        }

        @JavascriptInterface
        fun installYoutubeTvExtension(): Boolean {
            if (!appPageActive) return false
            return youtubeTvExtensionManager.install { status ->
                runOnUiThread {
                    if (appPageActive) {
                        webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
                        webView?.evaluateJavascript(
                            "window.__novaYoutubeTvExtensionUpdate && " +
                                "window.__novaYoutubeTvExtensionUpdate($status);",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun setYoutubeTvExtensionEnabled(enabled: Boolean): String {
            if (!appPageActive) return JSONObject().put("supported", false).toString()
            val status = youtubeTvExtensionManager.setEnabled(enabled)
            runOnUiThread {
                webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
            }
            return status.toString()
        }

        @JavascriptInterface
        fun removeYoutubeTvExtension(): String {
            if (!appPageActive) return JSONObject().put("supported", false).toString()
            val status = youtubeTvExtensionManager.remove()
            runOnUiThread {
                webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
            }
            return status.toString()
        }

        @JavascriptInterface
        fun getInjectedChromeExtensionsStatus(): String {
            if (!appPageActive) return "[]"
            return youtubeTvExtensionManager.injectedExtensionsStatus().toString()
        }

        @JavascriptInterface
        fun installInjectedChromeExtension(extensionId: String): Boolean {
            if (!appPageActive) return false
            return youtubeTvExtensionManager.installInjectedExtension(extensionId) { statuses ->
                runOnUiThread {
                    if (appPageActive) {
                        webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
                        webView?.evaluateJavascript(
                            "window.__novaInjectedChromeExtensionsUpdate && " +
                                "window.__novaInjectedChromeExtensionsUpdate($statuses);",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun setInjectedChromeExtensionEnabled(extensionId: String, enabled: Boolean): String {
            if (!appPageActive) return "[]"
            val statuses =
                youtubeTvExtensionManager.setInjectedExtensionEnabled(extensionId, enabled)
            runOnUiThread {
                webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
            }
            return statuses.toString()
        }

        @JavascriptInterface
        fun removeInjectedChromeExtension(extensionId: String): String {
            if (!appPageActive) return "[]"
            val statuses = youtubeTvExtensionManager.removeInjectedExtension(extensionId)
            runOnUiThread {
                webView?.let(youtubeTvExtensionManager::configureDocumentStartScripts)
            }
            return statuses.toString()
        }

        @JavascriptInterface
        fun exitApp(): Boolean {
            if (!appPageActive) return false
            runOnUiThread { finishAndRemoveTask() }
            return true
        }

        private fun openYoutubePage(url: String, isTvPage: Boolean) {
            val view = webView ?: return
            youtubeTvExtensionManager.configureDocumentStartScripts(view)
            appPageActive = false
            val useTvUserAgent = isTvPage && youtubeTvExtensionManager.status().optBoolean("enabled")
            view.settings.userAgentString = if (useTvUserAgent) {
                YoutubeTvExtensionManager.YOUTUBE_TV_USER_AGENT
            } else {
                defaultWebViewUserAgent ?: view.settings.userAgentString
            }
            youtubePageOpen = true
            webOverlayOpen = false
            view.loadUrl(url)
            view.requestFocus()
            hideSystemBars()
        }

        @JavascriptInterface
        fun setOverlayOpen(open: Boolean) {
            webOverlayOpen = open
        }

        @JavascriptInterface
        fun setSplashDuration(ms: Int) {
            val safe = ms.coerceIn(0, 10000)
            splashDurationMs = safe
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putInt(KEY_SPLASH_DURATION, safe)
                .apply()
        }

        @JavascriptInterface
        fun getSplashDuration(): Int {
            return getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .getInt(KEY_SPLASH_DURATION, DEFAULT_SPLASH_DURATION)
                .coerceIn(0, 10000)
        }
    }

    private fun emitNativeVoiceEvent(payload: JSONObject) {
        val safeJson = payload.toString()
        runOnUiThread {
            val view = webView ?: return@runOnUiThread
            view.evaluateJavascript(
                "window.__novaNativeVoiceEvent && window.__novaNativeVoiceEvent($safeJson);",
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
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}

@Composable
private fun SplashScreenImage() {
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF0B0E15))
    ) {
        val isPortrait = maxHeight >= maxWidth
        Image(
            painter = painterResource(
                id = if (isPortrait) R.drawable.splash_screen else R.drawable.splash_screen_land
            ),
            contentDescription = null,
            contentScale = if (isPortrait) ContentScale.Crop else ContentScale.Fit,
            modifier = Modifier.fillMaxSize()
        )
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun YilmazTubeScreen(
    appEntryUrl: String,
    onWebViewReady: (WebView) -> Unit,
    isYoutubePageOpen: () -> Boolean,
    shouldBlockYouTubeAdRequest: (Uri) -> Boolean,
    onWebPageStarted: (String?) -> Unit,
    onAppPageLoaded: (WebView) -> Unit,
    onYoutubePageLoaded: (WebView, String?) -> Unit,
    onPageReady: () -> Unit,
    onAttachContainer: (FrameLayout) -> Unit,
    onShowCustomView: (View, WebChromeClient.CustomViewCallback) -> Unit,
    onHideCustomView: () -> Unit,
    onPermissionRequest: (PermissionRequest) -> Unit
) {
    AndroidView(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF0A0A0B)),
        factory = { context ->
            val root = FrameLayout(context).apply {
                setBackgroundColor(Color.parseColor("#050506"))
            }

            val assetLoader = WebViewAssetLoader.Builder()
                .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(context))
                .build()

            val webView = WebView(context).apply {
                setBackgroundColor(Color.parseColor("#050506"))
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
                    textZoom = 100
                    loadWithOverviewMode = true
                    useWideViewPort = true
                    cacheMode = WebSettings.LOAD_DEFAULT
                    mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                }
                setPadding(0, 0, 0, 0)
                isHorizontalScrollBarEnabled = false
                isVerticalScrollBarEnabled = false

                webViewClient = object : WebViewClient() {
                    override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                        super.onPageStarted(view, url, favicon)
                        onWebPageStarted(url)
                    }

                    private fun handleExternalUri(uri: Uri): Boolean {
                        if (uri.host == "appassets.androidplatform.net") {
                            return false
                        }
                        val scheme = uri.scheme?.lowercase() ?: ""
                        if (scheme == "https" || scheme == "http") {
                            val host = uri.host?.lowercase() ?: ""
                            val isYoutubeHost =
                                host == "youtube.com" ||
                                    host.endsWith(".youtube.com") ||
                                    host == "youtube-nocookie.com" ||
                                    host.endsWith(".youtube-nocookie.com") ||
                                    host == "youtu.be"
                            if (
                                isYoutubePageOpen() &&
                                (isYoutubeHost ||
                                    host == "accounts.google.com" ||
                                    host == "consent.google.com" ||
                                    host == "myaccount.google.com" ||
                                    host == "www.google.com")
                            ) {
                                return false
                            }
                            val intent = if (isYoutubeHost) {
                                val ytLaunch = runCatching {
                                    context.packageManager.getLaunchIntentForPackage("com.google.android.youtube.tv")
                                        ?: context.packageManager.getLaunchIntentForPackage("com.google.android.youtube")
                                }.getOrNull()
                                (ytLaunch ?: Intent(Intent.ACTION_VIEW, uri)).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                            } else {
                                Intent(Intent.ACTION_VIEW, uri).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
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
                        if (shouldBlockYouTubeAdRequest(request.url)) {
                            return WebResourceResponse(
                                "text/plain",
                                "UTF-8",
                                204,
                                "No Content",
                                emptyMap(),
                                java.io.ByteArrayInputStream(ByteArray(0))
                            )
                        }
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
                            onAppPageLoaded(view)
                            onPageReady()
                        } else {
                            onYoutubePageLoaded(view, url)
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

                loadUrl(appEntryUrl)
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
