package com.yilmazgiller.tube

import android.content.Context
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.UUID
import java.util.zip.ZipInputStream

internal class YoutubeTvExtensionManager(context: Context) {
    companion object {
        private const val EXTENSION_ID = "jldjbkccldgbegjpggphaeikombjmnkh"
        private const val EXTENSION_NAME = "Youtube TV On PC"
        private const val HOST_PERMISSION = "*://*.youtube.com/tv*"
        private const val UPDATE_URL = "https://clients2.google.com/service/update2/crx"
        private const val MAX_PACKAGE_BYTES = 5 * 1024 * 1024
        private const val MAX_UNPACKED_BYTES = 10 * 1024 * 1024
        private const val MAX_ENTRIES = 300

        const val YOUTUBE_TV_USER_AGENT =
            "Mozilla/5.0 (Linux; Andr0id 9; BRAVIA 8K UR2) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/84.0.4147.125 Safari/537.36 " +
                "OPR/46.0.2207.0 OMI/4.21.0.273.DIA6.149 Model/Sony-BRAVIA-8K-UR2"
    }

    private val appContext = context.applicationContext
    private val preferences =
        appContext.getSharedPreferences("youtube_tv_extension", Context.MODE_PRIVATE)
    private val extensionRoot =
        File(appContext.filesDir, "extensions/$EXTENSION_ID")
    private val manifestFile = File(extensionRoot, "manifest.json")
    private val installLock = Any()

    @Volatile private var installing = false
    @Volatile private var lastError: String? = null
    private var documentStartScriptHandler: ScriptHandler? = null

    fun status(): JSONObject {
        val installed = manifestFile.isFile
        val manifest = if (installed) readManifestOrNull() else null
        return JSONObject()
            .put("supported", true)
            .put("installed", installed)
            .put("enabled", installed && preferences.getBoolean("enabled", false))
            .put("busy", installing)
            .put("name", manifest?.optString("name")?.takeIf { it.isNotBlank() })
            .put("version", manifest?.optString("version")?.takeIf { it.isNotBlank() })
            .put("error", lastError ?: JSONObject.NULL)
    }

    fun install(onComplete: (JSONObject) -> Unit): Boolean {
        synchronized(installLock) {
            if (installing || manifestFile.isFile) return false
            installing = true
            lastError = null
        }

        Thread({
            try {
                installPackage()
                preferences.edit().putBoolean("enabled", true).apply()
            } catch (error: Exception) {
                lastError = error.message ?: "YouTube TV uzantısı yüklenemedi."
            } finally {
                installing = false
                onComplete(status())
            }
        }, "youtube-tv-extension-installer").apply {
            isDaemon = true
            start()
        }
        return true
    }

    fun setEnabled(enabled: Boolean): JSONObject {
        if (enabled && !manifestFile.isFile) {
            lastError = "Önce Youtube TV On PC uzantısını yükleyin."
            return status()
        }
        preferences.edit().putBoolean("enabled", enabled).apply()
        lastError = null
        return status()
    }

    fun remove(): JSONObject {
        synchronized(installLock) {
            if (installing) {
                lastError = "Uzantı yüklemesi sürerken kaldırılamaz."
                return status()
            }
            preferences.edit().putBoolean("enabled", false).apply()
            if (extensionRoot.exists() && !extensionRoot.deleteRecursively()) {
                lastError = "Uzantı dosyaları kaldırılamadı."
                return status()
            }
            lastError = null
        }
        return status()
    }

    fun injectInto(webView: WebView, pageUrl: String?) {
        if (!status().optBoolean("enabled")) return
        val uri = runCatching { android.net.Uri.parse(pageUrl) }.getOrNull() ?: return
        val host = uri.host?.lowercase()
        if (
            uri.scheme != "https" ||
            (host != "youtube.com" && host?.endsWith(".youtube.com") != true) ||
            uri.path?.startsWith("/tv") != true
        ) {
            return
        }

        val manifest = readManifestOrNull() ?: return
        val phase = if (documentStartScriptHandler == null) null else "document_idle"
        val script = runCatching { buildInjectionScript(manifest, phase) }.getOrNull() ?: return
        webView.evaluateJavascript(script, null)
    }

    fun configureDocumentStartScripts(webView: WebView): Boolean {
        documentStartScriptHandler?.remove()
        documentStartScriptHandler = null
        if (
            !status().optBoolean("enabled") ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        ) {
            return false
        }

        val manifest = readManifestOrNull() ?: return false
        val script = runCatching { buildInjectionScript(manifest, "document_start") }.getOrNull()
            ?: return false
        return runCatching {
            documentStartScriptHandler = WebViewCompat.addDocumentStartJavaScript(
                webView,
                script,
                setOf("https://youtube.com/*", "https://*.youtube.com/*")
            )
            true
        }.getOrElse {
            lastError = "WebView bu uzantıyı belge başlangıcında çalıştıramadı."
            false
        }
    }

    private fun buildInjectionScript(manifest: JSONObject, phase: String?): String? {
        val injection = buildInjection(manifest, phase)
        val payload = JSONObject(injection)
        if (payload.optJSONArray("scripts")?.length() == 0 && payload.optString("css").isBlank()) {
            return null
        }
        val encoded = JSONObject.quote(injection)
        val marker = "${EXTENSION_ID}_${phase ?: "fallback"}"
        return """
            (() => {
              const host = location.hostname.toLowerCase();
              if (window.top !== window ||
                  (host !== 'youtube.com' && !host.endsWith('.youtube.com')) ||
                  !location.pathname.startsWith('/tv')) return;
              if (window.__yilmazYoutubeTvExtensionInstalled === '$marker') return;
              window.__yilmazYoutubeTvExtensionInstalled = '$marker';
              const payload = JSON.parse($encoded);
              if (payload.css) {
                const style = document.createElement('style');
                style.textContent = payload.css;
                (document.head || document.documentElement).appendChild(style);
              }
              for (const source of payload.scripts) {
                (0, eval)(source);
              }
            })();
        """.trimIndent()
    }

    private fun buildInjection(manifest: JSONObject, phase: String?): String {
        val scripts = JSONArray()
        val styles = JSONArray()
        val contentScripts = manifest.optJSONArray("content_scripts")
            ?: throw IllegalStateException("Uzantının content_scripts tanımı bulunamadı.")

        for (index in 0 until contentScripts.length()) {
            val contentScript = contentScripts.optJSONObject(index)
                ?: throw IllegalStateException("Uzantının content_scripts tanımı geçersiz.")
            val runAt = contentScript.optString("run_at", "document_idle")
            if (phase != null && runAt != phase) continue
            val jsFiles = contentScript.optJSONArray("js") ?: JSONArray()
            for (fileIndex in 0 until jsFiles.length()) {
                val relativePath = jsFiles.getString(fileIndex)
                scripts.put(readExtensionText(relativePath))
            }
            val cssFiles = contentScript.optJSONArray("css") ?: JSONArray()
            for (fileIndex in 0 until cssFiles.length()) {
                val relativePath = cssFiles.getString(fileIndex)
                styles.put(readExtensionText(relativePath))
            }
        }
        return JSONObject()
            .put("scripts", scripts)
            .put("css", (0 until styles.length()).joinToString("\n") { styles.getString(it) })
            .toString()
    }

    private fun readExtensionText(relativePath: String): String {
        if (
            relativePath.isBlank() ||
            relativePath.startsWith("/") ||
            relativePath.contains('\\') ||
            relativePath.split('/').any { it.isBlank() || it == "." || it == ".." }
        ) {
            throw IllegalStateException("Uzantı geçersiz bir kaynak yolu içeriyor.")
        }
        val file = File(extensionRoot, relativePath).canonicalFile
        if (!file.path.startsWith(extensionRoot.canonicalPath + File.separator) || !file.isFile) {
            throw IllegalStateException("Uzantının kaynak dosyası bulunamadı.")
        }
        return file.readText(Charsets.UTF_8)
    }

    private fun installPackage() {
        val packageBytes = downloadPackage()
        val zipBytes = verifyAndGetZip(packageBytes)
        val staging = File(appContext.filesDir, "extensions/.youtube-tv-${UUID.randomUUID()}")
        if (!staging.mkdirs()) throw IllegalStateException("Uzantı için geçici klasör açılamadı.")

        try {
            extractZip(zipBytes, staging)
            validateManifest(staging)
            if (extensionRoot.exists() && !extensionRoot.deleteRecursively()) {
                throw IllegalStateException("Eski uzantı dosyaları değiştirilemedi.")
            }
            if (!staging.renameTo(extensionRoot)) {
                throw IllegalStateException("Uzantı uygulamanın özel klasörüne taşınamadı.")
            }
        } finally {
            if (staging.exists()) staging.deleteRecursively()
        }
    }

    private fun downloadPackage(): ByteArray {
        val updateUrl = URL(
            "$UPDATE_URL?response=redirect&prodversion=120.0.0.0&acceptformat=crx3" +
                "&x=id%3D$EXTENSION_ID%26installsource%3Dondemand%26uc"
        )
        val redirectConnection = openConnection(updateUrl, followRedirects = false)
        val redirectStatus = redirectConnection.responseCode
        val location = redirectConnection.getHeaderField("Location")
        redirectConnection.disconnect()
        if (redirectStatus !in setOf(301, 302, 303, 307, 308)) {
            throw IllegalStateException("Google uzantı sunucusu beklenen indirme adresini döndürmedi.")
        }

        val downloadUrl = URL(
            updateUrl,
            location ?: throw IllegalStateException("Google uzantı sunucusu indirme adresi göndermedi.")
        )
        if (
            downloadUrl.protocol != "https" ||
            downloadUrl.host != "clients2.googleusercontent.com"
        ) {
            throw IllegalStateException("Uzantı beklenmeyen bir sunucuya yönlendirildi.")
        }

        val connection = openConnection(downloadUrl, followRedirects = false)
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IllegalStateException("Google uzantı paketi indirilemedi.")
            }
            if (connection.contentLengthLong > MAX_PACKAGE_BYTES) {
                throw IllegalStateException("Uzantı paketi izin verilen boyutu aşıyor.")
            }
            val output = ByteArrayOutputStream()
            connection.inputStream.use { input ->
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > MAX_PACKAGE_BYTES) {
                        throw IllegalStateException("Uzantı paketi izin verilen boyutu aşıyor.")
                    }
                    output.write(buffer, 0, count)
                }
            }
            return output.toByteArray()
        } finally {
            connection.disconnect()
        }
    }

    private fun openConnection(url: URL, followRedirects: Boolean): HttpURLConnection {
        return (url.openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = followRedirects
            connectTimeout = 15_000
            readTimeout = 30_000
            requestMethod = "GET"
            setRequestProperty("Accept", "application/x-chrome-extension")
        }
    }

    private fun verifyAndGetZip(crx: ByteArray): ByteArray {
        if (
            crx.size < 12 ||
            String(crx, 0, 4, Charsets.US_ASCII) != "Cr24" ||
            readUInt32LE(crx, 4) != 3L
        ) {
            throw IllegalStateException("Google sunucusu geçerli CRX3 paketi döndürmedi.")
        }
        val headerSize = readUInt32LE(crx, 8)
        val payloadOffset = 12L + headerSize
        if (headerSize > 1024 * 1024 || payloadOffset >= crx.size) {
            throw IllegalStateException("Chrome uzantı paketi başlığı geçersiz.")
        }

        val header = parseProto(crx.copyOfRange(12, payloadOffset.toInt()))
        val signedHeader = header.firstOrNull { it.number == 10_000 && it.wireType == 2 }?.bytes
            ?: throw IllegalStateException("Chrome uzantı paketi kimliği bulunamadı.")
        val signedFields = parseProto(signedHeader)
        val packageIdBytes = signedFields.firstOrNull { it.number == 1 && it.wireType == 2 }?.bytes
            ?: throw IllegalStateException("Chrome uzantı paketi kimliği geçersiz.")
        if (packageIdBytes.size != 16 || encodeExtensionId(packageIdBytes) != EXTENSION_ID) {
            throw IllegalStateException("İndirilen uzantının kimliği eşleşmiyor.")
        }

        val zip = crx.copyOfRange(payloadOffset.toInt(), crx.size)
        if (zip.size < 4 || readUInt32LE(zip, 0) != 0x04034b50L) {
            throw IllegalStateException("Chrome uzantı paketi ZIP içeriği geçersiz.")
        }
        val signedMessage = byteArrayOf(
            0x43, 0x52, 0x58, 0x33, 0x20, 0x53, 0x69, 0x67,
            0x6e, 0x65, 0x64, 0x44, 0x61, 0x74, 0x61, 0x00
        ) + uint32LE(signedHeader.size) + signedHeader + zip

        val validSignature = header
            .filter { (it.number == 2 || it.number == 3) && it.wireType == 2 }
            .any { proof ->
                val proofFields = parseProto(proof.bytes)
                val publicKeyBytes =
                    proofFields.firstOrNull { it.number == 1 && it.wireType == 2 }?.bytes
                        ?: return@any false
                val signatureBytes =
                    proofFields.firstOrNull { it.number == 2 && it.wireType == 2 }?.bytes
                        ?: return@any false
                val keyId = MessageDigest.getInstance("SHA-256")
                    .digest(publicKeyBytes)
                    .copyOfRange(0, 16)
                if (encodeExtensionId(keyId) != EXTENSION_ID) return@any false

                runCatching {
                    val publicKey = KeyFactory.getInstance("RSA")
                        .generatePublic(X509EncodedKeySpec(publicKeyBytes))
                    Signature.getInstance("SHA256withRSA").run {
                        initVerify(publicKey)
                        update(signedMessage)
                        verify(signatureBytes)
                    }
                }.getOrDefault(false)
            }
        if (!validSignature) {
            throw IllegalStateException("Chrome uzantı paketinin imzası doğrulanamadı.")
        }
        return zip
    }

    private data class ProtoField(
        val number: Int,
        val wireType: Int,
        val bytes: ByteArray
    )

    private fun parseProto(data: ByteArray): List<ProtoField> {
        val result = mutableListOf<ProtoField>()
        var offset = 0

        fun readVarint(): Long {
            var value = 0L
            var shift = 0
            while (offset < data.size && shift < 64) {
                val byte = data[offset++].toInt() and 0xff
                value = value or ((byte and 0x7f).toLong() shl shift)
                if (byte and 0x80 == 0) return value
                shift += 7
            }
            throw IllegalStateException("Chrome uzantı paketi protobuf başlığı geçersiz.")
        }

        while (offset < data.size) {
            val tag = readVarint()
            val number = (tag ushr 3).toInt()
            val wireType = (tag and 7).toInt()
            if (number <= 0) throw IllegalStateException("Chrome uzantı paketi alanı geçersiz.")
            when (wireType) {
                0 -> readVarint()
                1 -> offset += 8
                2 -> {
                    val length = readVarint()
                    if (length < 0 || length > data.size - offset) {
                        throw IllegalStateException("Chrome uzantı paketi alanı kesik.")
                    }
                    result += ProtoField(number, wireType, data.copyOfRange(offset, offset + length.toInt()))
                    offset += length.toInt()
                }
                5 -> offset += 4
                else -> throw IllegalStateException("Chrome uzantı paketi alan türü desteklenmiyor.")
            }
            if (offset > data.size) throw IllegalStateException("Chrome uzantı paketi alanı kesik.")
        }
        return result
    }

    private fun extractZip(zip: ByteArray, destination: File) {
        val seenPaths = mutableSetOf<String>()
        var extractedBytes = 0L
        var entryCount = 0
        val root = destination.canonicalFile

        ZipInputStream(ByteArrayInputStream(zip)).use { archive ->
            while (true) {
                val entry = archive.nextEntry ?: break
                entryCount += 1
                if (entryCount > MAX_ENTRIES) {
                    throw IllegalStateException("Uzantı paketi çok fazla dosya içeriyor.")
                }
                val name = entry.name
                if (
                    name.isBlank() ||
                    name.startsWith("/") ||
                    name.contains('\\') ||
                    name.split('/').any { it == "." || it == ".." }
                ) {
                    throw IllegalStateException("Uzantı paketi geçersiz dosya yolu içeriyor.")
                }
                val normalized = name.trimEnd('/')
                if (normalized.isBlank() || !seenPaths.add(normalized)) {
                    throw IllegalStateException("Uzantı paketi yinelenen veya boş yol içeriyor.")
                }
                val target = File(root, normalized).canonicalFile
                if (!target.path.startsWith(root.path + File.separator)) {
                    throw IllegalStateException("Uzantı paketi hedef klasörün dışına çıkıyor.")
                }
                if (entry.isDirectory) {
                    if (!target.mkdirs() && !target.isDirectory) {
                        throw IllegalStateException("Uzantı klasörü açılamadı.")
                    }
                    continue
                }

                target.parentFile?.let {
                    if (!it.mkdirs() && !it.isDirectory) {
                        throw IllegalStateException("Uzantı klasörü açılamadı.")
                    }
                }
                target.outputStream().use { output ->
                    val buffer = ByteArray(8192)
                    while (true) {
                        val count = archive.read(buffer)
                        if (count < 0) break
                        extractedBytes += count
                        if (extractedBytes > MAX_UNPACKED_BYTES) {
                            throw IllegalStateException("Açılmış uzantı izin verilen boyutu aşıyor.")
                        }
                        output.write(buffer, 0, count)
                    }
                }
                archive.closeEntry()
            }
        }
    }

    private fun validateManifest(directory: File) {
        val manifest = JSONObject(File(directory, "manifest.json").readText(Charsets.UTF_8))
        if (
            manifest.optInt("manifest_version") != 3 ||
            manifest.optString("name") != EXTENSION_NAME ||
            manifest.optString("version").isBlank()
        ) {
            throw IllegalStateException("Uzantı manifest bilgileri beklenen değerlerle eşleşmiyor.")
        }

        val permissions = manifest.optJSONArray("permissions") ?: JSONArray()
        if (
            permissions.length() != 1 ||
            permissions.optString(0) != "declarativeNetRequestWithHostAccess"
        ) {
            throw IllegalStateException("Uzantı izinleri beklenen kapsamın dışında.")
        }
        val hosts = manifest.optJSONArray("host_permissions") ?: JSONArray()
        if (hosts.length() != 1 || hosts.optString(0) != HOST_PERMISSION) {
            throw IllegalStateException("Uzantı YouTube TV dışı sitelere erişim istiyor.")
        }

        val scripts = manifest.optJSONArray("content_scripts") ?: JSONArray()
        if (scripts.length() == 0) throw IllegalStateException("Uzantı çalıştırılabilir script içermiyor.")
        for (index in 0 until scripts.length()) {
            val script = scripts.optJSONObject(index)
                ?: throw IllegalStateException("Uzantının content_scripts tanımı geçersiz.")
            val matches = script.optJSONArray("matches") ?: JSONArray()
            if (matches.length() != 1 || matches.optString(0) != HOST_PERMISSION) {
                throw IllegalStateException("Uzantı YouTube TV dışı sayfalarda çalışmak istiyor.")
            }
            for (key in listOf("js", "css")) {
                val files = script.optJSONArray(key) ?: continue
                for (fileIndex in 0 until files.length()) {
                    val relativePath = files.getString(fileIndex)
                    val file = File(directory, relativePath).canonicalFile
                    if (!file.path.startsWith(directory.canonicalPath + File.separator) || !file.isFile) {
                        throw IllegalStateException("Uzantının kaynak dosyası geçersiz.")
                    }
                }
            }
        }

        val dnr = manifest.optJSONObject("declarative_net_request")
            ?: throw IllegalStateException("Uzantının ağ kuralı bulunamadı.")
        val resources = dnr.optJSONArray("rule_resources") ?: JSONArray()
        val rulesPath = resources.optJSONObject(0)?.optString("path")
            ?: throw IllegalStateException("Uzantının ağ kuralı geçersiz.")
        val rulesFile = File(directory, rulesPath).canonicalFile
        if (!rulesFile.path.startsWith(directory.canonicalPath + File.separator) || !rulesFile.isFile) {
            throw IllegalStateException("Uzantının ağ kuralı dosyası bulunamadı.")
        }
        val rules = JSONArray(rulesFile.readText(Charsets.UTF_8))
        if (rules.length() != 1) throw IllegalStateException("Uzantının ağ kuralı beklenen biçimde değil.")
        val rule = rules.optJSONObject(0) ?: throw IllegalStateException("Uzantının ağ kuralı geçersiz.")
        val action = rule.optJSONObject("action")
        val condition = rule.optJSONObject("condition")
        val requestHeaders = action?.optJSONArray("requestHeaders")
        val userAgentHeader = requestHeaders?.optJSONObject(0)
        val resourceTypes = condition?.optJSONArray("resourceTypes")
        if (
            action?.optString("type") != "modifyHeaders" ||
            userAgentHeader?.optString("header") != "User-Agent" ||
            userAgentHeader?.optString("operation") != "set" ||
            userAgentHeader?.optString("value") != YOUTUBE_TV_USER_AGENT ||
            condition?.optString("urlFilter") != "||youtube.com/tv" ||
            resourceTypes?.length() != 3 ||
            setOf(
                resourceTypes.optString(0),
                resourceTypes.optString(1),
                resourceTypes.optString(2)
            ) != setOf("main_frame", "script", "sub_frame")
        ) {
            throw IllegalStateException("Uzantının ağ kuralı beklenen YouTube TV kapsamıyla eşleşmiyor.")
        }
    }

    private fun readManifestOrNull(): JSONObject? {
        return runCatching {
            if (!manifestFile.isFile) null else JSONObject(manifestFile.readText(Charsets.UTF_8))
        }.getOrNull()
    }

    private fun encodeExtensionId(bytes: ByteArray): String = buildString(bytes.size * 2) {
        bytes.forEach { byte ->
            val value = byte.toInt() and 0xff
            append(('a'.code + (value ushr 4)).toChar())
            append(('a'.code + (value and 0x0f)).toChar())
        }
    }

    private fun uint32LE(value: Int): ByteArray = byteArrayOf(
        value.toByte(),
        (value ushr 8).toByte(),
        (value ushr 16).toByte(),
        (value ushr 24).toByte()
    )

    private fun readUInt32LE(bytes: ByteArray, offset: Int): Long {
        if (offset < 0 || offset + 4 > bytes.size) {
            throw IllegalStateException("Chrome uzantı paketi başlığı kesik.")
        }
        return (bytes[offset].toLong() and 0xff) or
            ((bytes[offset + 1].toLong() and 0xff) shl 8) or
            ((bytes[offset + 2].toLong() and 0xff) shl 16) or
            ((bytes[offset + 3].toLong() and 0xff) shl 24)
    }
}
