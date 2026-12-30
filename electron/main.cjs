const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');

let mainWindow = null;
let serverProcess = null;
let appOrigin = null;
let chromeExtensionConfig = { path: null, enabled: false };
let loadedChromeExtension = null;
let chromeExtensionInfo = null;
let chromeExtensionError = null;
let storeExtensionConfigs = {};
const loadedStoreExtensions = new Map();
const storeExtensionInfos = new Map();
const storeExtensionErrors = new Map();

const YOUTUBE_TV_EXTENSION_ID = 'jldjbkccldgbegjpggphaeikombjmnkh';
const YOUTUBE_TV_HOST_PERMISSION = '*://*.youtube.com/tv*';
const CHROME_STORE_EXTENSIONS = [
  {
    id: 'nmgpnfccjfjhdenioncabecepjcmdnjg',
    name: 'FasterWeb',
    description: 'Web sayfalarını önceden yükleyerek gezinmeyi hızlandırır.',
  },
  {
    id: 'nlkaejimjacpillmajjnopmpbkbnocid',
    name: 'YouTube NonStop',
    description: 'YouTube oynatımının hareketsizlikte durmasını engeller.',
  },
  {
    id: 'cmedhionkhpnakcndndgjdbohmhepckk',
    name: 'Adblock for YouTube™',
    description: 'YouTube reklamlarını engellemeye yönelik uzantı.',
  },
];
const MAX_EXTENSION_PACKAGE_BYTES = 5 * 1024 * 1024;
const MAX_EXTENSION_UNPACKED_BYTES = 10 * 1024 * 1024;
const YOUTUBE_PAGE_LAYOUT_SCRIPT = `(() => {
  const host = location.hostname.toLowerCase();
  if (window.top !== window ||
      (host !== 'youtube.com' && !host.endsWith('.youtube.com') &&
       host !== 'youtube-nocookie.com' && !host.endsWith('.youtube-nocookie.com') &&
       host !== 'youtu.be')) return;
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
  style.textContent = "html, body { width:100% !important; max-width:100vw !important; margin:0 !important; padding:0 !important; overflow-x:hidden !important; } body { min-height:100vh !important; min-height:100dvh !important; } ytlr-app, ytd-app, ytm-app { width:100vw !important; max-width:100vw !important; min-width:0 !important; box-sizing:border-box !important; }";
  (document.head || document.documentElement).appendChild(style);
})();`;

function isYoutubeUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com') ||
      host === 'youtu.be'
    );
  } catch {
    return false;
  }
}

function isYoutubeAuthUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === 'https:' &&
      ['accounts.google.com', 'consent.google.com', 'myaccount.google.com', 'www.google.com'].includes(
        url.hostname.toLowerCase()
      )
    );
  } catch {
    return false;
  }
}

function chromeExtensionConfigPath() {
  return path.join(app.getPath('userData'), 'chrome-extension.json');
}

function chromeStoreExtensionsConfigPath() {
  return path.join(app.getPath('userData'), 'chrome-store-extensions.json');
}

async function saveChromeExtensionConfig(config) {
  const filePath = chromeExtensionConfigPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(config), { mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function saveChromeStoreExtensionsConfig(config) {
  const filePath = chromeStoreExtensionsConfigPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(config), { mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function inspectChromeExtension(folderPath) {
  const resolvedPath = await fs.realpath(folderPath);
  const stats = await fs.stat(resolvedPath);
  if (!stats.isDirectory()) throw new Error('Uzantı seçimi bir klasör olmalıdır.');

  const manifestPath = path.join(resolvedPath, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  } catch {
    throw new Error('Seçilen klasörde geçerli bir manifest.json bulunamadı.');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Uzantı manifest.json içeriği geçersiz.');
  }
  if (manifest.manifest_version !== 3) {
    throw new Error('Yalnızca Manifest V3 Chrome uzantıları destekleniyor.');
  }
  if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('Uzantı manifest.json dosyasında ad ve sürüm bulunmalıdır.');
  }

  const readStringArray = (value, label) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
      throw new Error(`Uzantı manifest.json içindeki ${label} listesi geçersiz.`);
    }
    return value;
  };
  const contentScripts = manifest.content_scripts ?? [];
  if (
    !Array.isArray(contentScripts) ||
    contentScripts.some(
      (script) => !script || typeof script !== 'object' || Array.isArray(script)
    )
  ) {
    throw new Error('Uzantı manifest.json içindeki content_scripts listesi geçersiz.');
  }
  const contentScriptMatches = contentScripts.flatMap((script, index) =>
    readStringArray(script.matches, `content_scripts[${index}].matches`)
  );

  return {
    path: resolvedPath,
    name: manifest.name,
    version: manifest.version,
    permissions: [
      ...readStringArray(manifest.permissions, 'permissions'),
      ...readStringArray(manifest.optional_permissions, 'optional_permissions'),
    ],
    hostPermissions: [
      ...readStringArray(manifest.host_permissions, 'host_permissions'),
      ...readStringArray(manifest.optional_host_permissions, 'optional_host_permissions'),
      ...contentScriptMatches,
    ],
  };
}

function readProtoFields(buffer) {
  const fields = [];
  let offset = 0;

  const readVarint = () => {
    let value = 0;
    let shift = 0;
    while (offset < buffer.length && shift < 53) {
      const byte = buffer[offset++];
      value += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) return value;
      shift += 7;
    }
    throw new Error('Chrome uzantı paketi geçersiz protobuf başlığı içeriyor.');
  };

  while (offset < buffer.length) {
    const tag = readVarint();
    const number = Math.floor(tag / 8);
    const wireType = tag & 7;
    if (!number) throw new Error('Chrome uzantı paketi geçersiz protobuf alanı içeriyor.');

    if (wireType === 0) {
      readVarint();
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 2) {
      const length = readVarint();
      if (length > buffer.length - offset) {
        throw new Error('Chrome uzantı paketi kesik protobuf alanı içeriyor.');
      }
      fields.push({ number, wireType, value: buffer.subarray(offset, offset + length) });
      offset += length;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      throw new Error('Chrome uzantı paketi desteklenmeyen protobuf alanı içeriyor.');
    }
    if (offset > buffer.length) {
      throw new Error('Chrome uzantı paketi kesik protobuf alanı içeriyor.');
    }
  }
  return fields;
}

function getCrx3Payload(crx, expectedExtensionId = YOUTUBE_TV_EXTENSION_ID) {
  if (
    crx.length < 12 ||
    crx.toString('ascii', 0, 4) !== 'Cr24' ||
    crx.readUInt32LE(4) !== 3
  ) {
    throw new Error('Google sunucusu geçerli bir CRX3 uzantı paketi döndürmedi.');
  }

  const headerSize = crx.readUInt32LE(8);
  const payloadOffset = 12 + headerSize;
  if (headerSize > 1024 * 1024 || payloadOffset >= crx.length) {
    throw new Error('Chrome uzantı paketi başlığı geçersiz.');
  }

  const header = readProtoFields(crx.subarray(12, payloadOffset));
  const signedHeaderData = header.find((field) => field.number === 10000 && field.wireType === 2);
  if (!signedHeaderData) throw new Error('Chrome uzantı paketi kimliği bulunamadı.');

  const signedFields = readProtoFields(signedHeaderData.value);
  const crxId = signedFields.find((field) => field.number === 1 && field.wireType === 2)?.value;
  if (!crxId || crxId.length !== 16) {
    throw new Error('Chrome uzantı paketi kimliği geçersiz.');
  }

  const encodeId = (bytes) =>
    [...bytes]
      .map((byte) => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 0x0f)))
      .join('');
  const packageId = encodeId(crxId);
  if (packageId !== expectedExtensionId) {
    throw new Error('İndirilen uzantının kimliği istenen Chrome Web Store kimliğiyle eşleşmiyor.');
  }

  const zip = crx.subarray(payloadOffset);
  if (zip.length < 4 || zip.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Chrome uzantı paketinde geçerli ZIP içeriği bulunamadı.');
  }
  const signedLength = Buffer.alloc(4);
  signedLength.writeUInt32LE(signedHeaderData.value.length);
  const signedMessage = Buffer.concat([
    Buffer.from('CRX3 SignedData\0', 'ascii'),
    signedLength,
    signedHeaderData.value,
    zip,
  ]);
  const hasValidSignature = header
    .filter((field) => (field.number === 2 || field.number === 3) && field.wireType === 2)
    .some((proof) => {
      const proofFields = readProtoFields(proof.value);
      const publicKey = proofFields.find((field) => field.number === 1 && field.wireType === 2)?.value;
      const signature = proofFields.find((field) => field.number === 2 && field.wireType === 2)?.value;
      if (!publicKey || !signature) return false;
      const keyId = crypto.createHash('sha256').update(publicKey).digest().subarray(0, 16);
      if (encodeId(keyId) !== expectedExtensionId) return false;
      try {
        const key = crypto.createPublicKey({ key: publicKey, format: 'der', type: 'spki' });
        return crypto.verify('sha256', signedMessage, key, signature);
      } catch {
        return false;
      }
    });
  if (!hasValidSignature) throw new Error('Chrome uzantı paketinin imzası doğrulanamadı.');
  return zip;
}

async function downloadChromeStoreExtension(extensionId) {
  const url = new URL('https://clients2.google.com/service/update2/crx');
  url.searchParams.set('response', 'redirect');
  url.searchParams.set('prodversion', process.versions.chrome || '120.0.0.0');
  url.searchParams.set('acceptformat', 'crx3');
  url.searchParams.set('x', `id=${extensionId}&installsource=ondemand&uc`);

  const signal = AbortSignal.timeout(30000);
  let response = await fetch(url, { redirect: 'manual', signal });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get('location');
    const downloadUrl = location ? new URL(location, url) : null;
    if (
      !downloadUrl ||
      downloadUrl.protocol !== 'https:' ||
      downloadUrl.hostname !== 'clients2.googleusercontent.com'
    ) {
      throw new Error('Uzantı paketi beklenmeyen bir sunucuya yönlendirildi.');
    }
    response = await fetch(downloadUrl, { redirect: 'manual', signal });
  }
  if (response.status !== 200) {
    throw new Error(`Chrome Web Store paketi indirilemedi (${response.status}).`);
  }

  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_EXTENSION_PACKAGE_BYTES) {
    throw new Error('Chrome uzantı paketi izin verilen boyutu aşıyor.');
  }

  const chunks = [];
  let totalBytes = 0;
  if (!response.body) throw new Error('Chrome Web Store paketi boş yanıt döndürdü.');
  for await (const chunk of response.body) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_EXTENSION_PACKAGE_BYTES) {
      throw new Error('Chrome uzantı paketi izin verilen boyutu aşıyor.');
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, totalBytes);
}

async function extractExtensionZip(zipBuffer, destination) {
  const zipfile = await yauzl.fromBufferPromise(zipBuffer, {
    strictFileNames: true,
    validateEntrySizes: true,
  });
  const root = path.resolve(destination);
  const extractedPaths = new Set();
  let totalBytes = 0;
  let entryCount = 0;
  await fs.mkdir(root, { recursive: true, mode: 0o700 });

  for await (const entry of zipfile.eachEntry()) {
    entryCount += 1;
    if (entryCount > 300) throw new Error('Uzantı paketi çok fazla dosya içeriyor.');
    const nameError = yauzl.validateFileName(entry.fileName);
    if (nameError) throw new Error(`Uzantı paketi geçersiz bir dosya yolu içeriyor: ${nameError}`);

    const relativePath = entry.fileName.replace(/\/+$/, '');
    if (!relativePath) continue;
    if (extractedPaths.has(relativePath)) {
      throw new Error('Uzantı paketi yinelenen dosya yolları içeriyor.');
    }
    extractedPaths.add(relativePath);

    const targetPath = path.resolve(root, ...relativePath.split('/'));
    if (!targetPath.startsWith(`${root}${path.sep}`)) {
      throw new Error('Uzantı paketi hedef klasörün dışına çıkmaya çalışıyor.');
    }

    const fileType = (entry.externalFileAttributes >>> 16) & 0xf000;
    if (fileType === 0xa000) throw new Error('Sembolik bağlantılar içeren uzantı paketleri desteklenmiyor.');
    if (fileType && fileType !== 0x8000 && fileType !== 0x4000) {
      throw new Error('Uzantı paketi desteklenmeyen bir dosya türü içeriyor.');
    }
    if (entry.fileName.endsWith('/') || fileType === 0x4000) {
      await fs.mkdir(targetPath, { recursive: true, mode: 0o700 });
      continue;
    }

    totalBytes += entry.uncompressedSize;
    if (totalBytes > MAX_EXTENSION_UNPACKED_BYTES) {
      throw new Error('Açılmış uzantı paketi izin verilen boyutu aşıyor.');
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
    const source = await zipfile.openReadStreamPromise(entry);
    await pipeline(source, createWriteStream(targetPath, { flags: 'wx', mode: 0o600 }));
  }
}

async function validateYoutubeTvExtension(folderPath) {
  const info = await inspectChromeExtension(folderPath);
  const manifest = JSON.parse(await fs.readFile(path.join(info.path, 'manifest.json'), 'utf8'));
  const hostPermissions = manifest.host_permissions;
  const permissions = manifest.permissions ?? [];
  const contentScripts = manifest.content_scripts ?? [];
  const usesOnlyYoutubeTv = (patterns) =>
    Array.isArray(patterns) &&
    patterns.length > 0 &&
    patterns.every((pattern) => pattern === YOUTUBE_TV_HOST_PERMISSION);

  if (
    info.name !== 'Youtube TV On PC' ||
    !usesOnlyYoutubeTv(hostPermissions) ||
    !Array.isArray(permissions) ||
    permissions.some((permission) => permission !== 'declarativeNetRequestWithHostAccess') ||
    !Array.isArray(contentScripts) ||
    !contentScripts.length ||
    contentScripts.some((script) => !usesOnlyYoutubeTv(script.matches))
  ) {
    throw new Error('Uzantı izinleri beklenen YouTube TV kapsamıyla eşleşmiyor.');
  }
  return info;
}

async function installYoutubeTvExtension() {
  if (chromeExtensionConfig.path) {
    const managedPath = path.join(app.getPath('userData'), 'extensions', 'youtube-tv-on-pc');
    if (path.resolve(chromeExtensionConfig.path) === path.resolve(managedPath)) {
      return getChromeExtensionStatus();
    }
    throw new Error('Önce yüklü uzantıyı kaldırın; uygulama aynı anda tek bir uzantı yönetiyor.');
  }
  if (loadedChromeExtension) {
    throw new Error('Yeni uzantı eklemeden önce etkin uzantıyı kaldırın.');
  }

  const crx = await downloadChromeStoreExtension(YOUTUBE_TV_EXTENSION_ID);
  const zip = getCrx3Payload(crx, YOUTUBE_TV_EXTENSION_ID);
  const extensionRoot = path.join(app.getPath('userData'), 'extensions');
  await fs.mkdir(extensionRoot, { recursive: true });
  const stagingRoot = await fs.mkdtemp(path.join(extensionRoot, '.youtube-tv-on-pc-'));
  const unpackedPath = path.join(stagingRoot, 'unpacked');
  const installPath = path.join(extensionRoot, 'youtube-tv-on-pc');

  try {
    await extractExtensionZip(zip, unpackedPath);
    await validateYoutubeTvExtension(unpackedPath);
    await fs.rm(installPath, { recursive: true, force: true });
    await fs.rename(unpackedPath, installPath);

    try {
      const info = await loadChromeExtension(installPath);
      const nextConfig = { path: installPath, enabled: true };
      await saveChromeExtensionConfig(nextConfig);
      chromeExtensionConfig = nextConfig;
      chromeExtensionInfo = info;
    } catch (error) {
      await unloadChromeExtension();
      await fs.rm(installPath, { recursive: true, force: true });
      throw error;
    }
    return getChromeExtensionStatus();
  } finally {
    await fs.rm(stagingRoot, { recursive: true, force: true });
  }
}

function getChromeExtensionStatus() {
  return {
    supported: true,
    enabled: Boolean(loadedChromeExtension),
    installed: Boolean(chromeExtensionConfig.path),
    name: loadedChromeExtension?.name ?? chromeExtensionInfo?.name ?? null,
    version: loadedChromeExtension?.version ?? chromeExtensionInfo?.version ?? null,
    error: chromeExtensionError,
  };
}

async function unloadChromeExtension() {
  if (!loadedChromeExtension) return;
  session.defaultSession.removeExtension(loadedChromeExtension.id);
  loadedChromeExtension = null;
}

async function loadChromeExtension(folderPath) {
  const info = await inspectChromeExtension(folderPath);
  const extension = await session.defaultSession.loadExtension(info.path);
  loadedChromeExtension = extension;
  chromeExtensionInfo = {
    path: info.path,
    name: extension.name || info.name,
    version: extension.version || info.version,
  };
  chromeExtensionError = null;
  return info;
}

async function initializeChromeExtension() {
  try {
    const saved = JSON.parse(await fs.readFile(chromeExtensionConfigPath(), 'utf8'));
    if (
      saved &&
      typeof saved.path === 'string' &&
      typeof saved.enabled === 'boolean'
    ) {
      chromeExtensionConfig = saved;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      chromeExtensionError = error.message || 'Uzantı ayarları okunamadı.';
      console.error('Could not read Chrome extension settings:', error);
    }
    return;
  }

  if (!chromeExtensionConfig.enabled || !chromeExtensionConfig.path) return;
  try {
    await loadChromeExtension(chromeExtensionConfig.path);
  } catch (error) {
    chromeExtensionConfig = { ...chromeExtensionConfig, enabled: false };
    chromeExtensionError = error.message || 'Chrome uzantısı yüklenemedi.';
    console.error('Could not load saved Chrome extension:', error);
    try {
      await saveChromeExtensionConfig(chromeExtensionConfig);
    } catch (saveError) {
      console.error('Could not update Chrome extension settings:', saveError);
    }
  }
}

function assertTrustedRenderer(event) {
  let senderOrigin = null;
  try {
    senderOrigin = new URL(event.senderFrame?.url).origin;
  } catch {
    // Reject invalid or unavailable frame URLs below.
  }
  if (!appOrigin || senderOrigin !== appOrigin) {
    throw new Error('Chrome uzantı ayarlarına yalnızca uygulama içinden erişilebilir.');
  }
}

ipcMain.handle('chrome-extensions:get-status', (event) => {
  assertTrustedRenderer(event);
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:install-youtube-tv', (event) => {
  assertTrustedRenderer(event);
  return installYoutubeTvExtension();
});

ipcMain.handle('chrome-extensions:choose', async (event) => {
  assertTrustedRenderer(event);
  if (!mainWindow) throw new Error('Uygulama penceresi hazır değil.');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chrome uzantı klasörünü seçin',
    buttonLabel: 'Uzantıyı ekle',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return getChromeExtensionStatus();

  const info = await inspectChromeExtension(result.filePaths[0]);
  const nextConfig = { path: info.path, enabled: false };
  await saveChromeExtensionConfig(nextConfig);
  await unloadChromeExtension();
  chromeExtensionConfig = nextConfig;
  chromeExtensionInfo = info;
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:set-enabled', async (event, enabled) => {
  assertTrustedRenderer(event);
  if (typeof enabled !== 'boolean') throw new TypeError('Etkinlik değeri doğru/yanlış olmalıdır.');
  if (enabled === Boolean(loadedChromeExtension)) return getChromeExtensionStatus();

  if (enabled) {
    if (!chromeExtensionConfig.path) throw new Error('Önce bir Chrome uzantı klasörü ekleyin.');
    const info = await loadChromeExtension(chromeExtensionConfig.path);
    const nextConfig = { ...chromeExtensionConfig, enabled: true };
    try {
      await saveChromeExtensionConfig(nextConfig);
      chromeExtensionConfig = nextConfig;
      chromeExtensionInfo = info;
    } catch (error) {
      await unloadChromeExtension();
      throw error;
    }
  } else {
    const nextConfig = { ...chromeExtensionConfig, enabled: false };
    await saveChromeExtensionConfig(nextConfig);
    chromeExtensionConfig = nextConfig;
    await unloadChromeExtension();
  }
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:remove', async (event) => {
  assertTrustedRenderer(event);
  const nextConfig = { path: null, enabled: false };
  await saveChromeExtensionConfig(nextConfig);
  await unloadChromeExtension();
  chromeExtensionConfig = nextConfig;
  chromeExtensionInfo = null;
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

function getChromeStoreExtensionDefinition(extensionId) {
  const definition = CHROME_STORE_EXTENSIONS.find((extension) => extension.id === extensionId);
  if (!definition) throw new Error('Bu Chrome Web Store uzantısına izin verilmiyor.');
  return definition;
}

function getChromeStoreExtensionsStatus() {
  return CHROME_STORE_EXTENSIONS.map((definition) => {
    const config = storeExtensionConfigs[definition.id];
    const info = storeExtensionInfos.get(definition.id);
    return {
      ...definition,
      supported: true,
      installed: Boolean(config?.installed && info),
      enabled: Boolean(config?.enabled && loadedStoreExtensions.has(definition.id)),
      version: info?.version ?? null,
      permissions: info?.permissions ?? [],
      hostPermissions: info?.hostPermissions ?? [],
      error: storeExtensionErrors.get(definition.id) ?? null,
    };
  });
}

async function installChromeStoreExtension(extensionId) {
  getChromeStoreExtensionDefinition(extensionId);
  if (storeExtensionConfigs[extensionId]?.installed) {
    return getChromeStoreExtensionsStatus();
  }

  const crx = await downloadChromeStoreExtension(extensionId);
  const zip = getCrx3Payload(crx, extensionId);
  const extensionRoot = path.join(app.getPath('userData'), 'chrome-store-extensions');
  await fs.mkdir(extensionRoot, { recursive: true, mode: 0o700 });
  const stagingRoot = await fs.mkdtemp(path.join(extensionRoot, `.${extensionId}-`));
  const unpackedPath = path.join(stagingRoot, 'unpacked');
  const installPath = path.join(extensionRoot, extensionId);

  try {
    await extractExtensionZip(zip, unpackedPath);
    const info = await inspectChromeExtension(unpackedPath);
    await fs.rm(installPath, { recursive: true, force: true });
    await fs.rename(unpackedPath, installPath);
    const nextConfig = {
      ...storeExtensionConfigs,
      [extensionId]: { installed: true, enabled: false },
    };
    try {
      await saveChromeStoreExtensionsConfig(nextConfig);
    } catch (error) {
      await fs.rm(installPath, { recursive: true, force: true });
      throw error;
    }
    storeExtensionConfigs = nextConfig;
    storeExtensionInfos.set(extensionId, info);
    storeExtensionErrors.delete(extensionId);
    return getChromeStoreExtensionsStatus();
  } finally {
    await fs.rm(stagingRoot, { recursive: true, force: true });
  }
}

async function setChromeStoreExtensionEnabled(extensionId, enabled) {
  getChromeStoreExtensionDefinition(extensionId);
  if (typeof enabled !== 'boolean') throw new TypeError('Etkinlik değeri doğru/yanlış olmalıdır.');
  const config = storeExtensionConfigs[extensionId];
  if (!config?.installed) throw new Error('Önce uzantıyı uygulamaya yükleyin.');
  const loaded = loadedStoreExtensions.get(extensionId);
  if (enabled === Boolean(loaded)) return getChromeStoreExtensionsStatus();

  if (enabled) {
    if (loadedChromeExtension?.id === extensionId) {
      throw new Error('Bu uzantı zaten özel klasör yöneticisinde yüklü; önce oradan kaldırın.');
    }
    const extensionPath = path.join(
      app.getPath('userData'),
      'chrome-store-extensions',
      extensionId
    );
    const info = await inspectChromeExtension(extensionPath);
    const extension = await session.defaultSession.loadExtension(info.path);
    const nextConfig = {
      ...storeExtensionConfigs,
      [extensionId]: { installed: true, enabled: true },
    };
    try {
      await saveChromeStoreExtensionsConfig(nextConfig);
    } catch (error) {
      session.defaultSession.removeExtension(extension.id);
      throw error;
    }
    loadedStoreExtensions.set(extensionId, extension);
    storeExtensionConfigs = nextConfig;
    storeExtensionInfos.set(extensionId, {
      ...info,
      name: extension.name || info.name,
      version: extension.version || info.version,
    });
    storeExtensionErrors.delete(extensionId);
  } else {
    const nextConfig = {
      ...storeExtensionConfigs,
      [extensionId]: { installed: true, enabled: false },
    };
    await saveChromeStoreExtensionsConfig(nextConfig);
    storeExtensionConfigs = nextConfig;
    if (loaded) session.defaultSession.removeExtension(loaded.id);
    loadedStoreExtensions.delete(extensionId);
  }
  return getChromeStoreExtensionsStatus();
}

async function removeChromeStoreExtension(extensionId) {
  getChromeStoreExtensionDefinition(extensionId);
  const nextConfig = { ...storeExtensionConfigs };
  delete nextConfig[extensionId];
  await saveChromeStoreExtensionsConfig(nextConfig);
  storeExtensionConfigs = nextConfig;
  const loaded = loadedStoreExtensions.get(extensionId);
  if (loaded) session.defaultSession.removeExtension(loaded.id);
  loadedStoreExtensions.delete(extensionId);
  storeExtensionInfos.delete(extensionId);
  storeExtensionErrors.delete(extensionId);
  await fs.rm(
    path.join(app.getPath('userData'), 'chrome-store-extensions', extensionId),
    { recursive: true, force: true }
  );
  return getChromeStoreExtensionsStatus();
}

async function initializeChromeStoreExtensions() {
  try {
    const saved = JSON.parse(await fs.readFile(chromeStoreExtensionsConfigPath(), 'utf8'));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('Chrome Web Store uzantı ayarları geçersiz.');
    }
    storeExtensionConfigs = Object.fromEntries(
      CHROME_STORE_EXTENSIONS.flatMap(({ id }) => {
        const config = saved[id];
        return config &&
          typeof config.installed === 'boolean' &&
          typeof config.enabled === 'boolean' &&
          config.installed
          ? [[id, { installed: true, enabled: config.enabled }]]
          : [];
      })
    );
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Could not read Chrome Web Store extension settings:', error);
      for (const { id } of CHROME_STORE_EXTENSIONS) {
        storeExtensionErrors.set(id, error.message || 'Uzantı ayarları okunamadı.');
      }
    }
    return;
  }

  let configChanged = false;
  for (const { id } of CHROME_STORE_EXTENSIONS) {
    const config = storeExtensionConfigs[id];
    if (!config) continue;
    try {
      const extensionPath = path.join(
        app.getPath('userData'),
        'chrome-store-extensions',
        id
      );
      const info = await inspectChromeExtension(extensionPath);
      storeExtensionInfos.set(id, info);
      if (config.enabled) {
        if (loadedChromeExtension?.id === id) {
          throw new Error('Aynı uzantı başka bir uzantı yöneticisinde zaten yüklü.');
        }
        const extension = await session.defaultSession.loadExtension(info.path);
        loadedStoreExtensions.set(id, extension);
        storeExtensionInfos.set(id, {
          ...info,
          name: extension.name || info.name,
          version: extension.version || info.version,
        });
      }
    } catch (error) {
      storeExtensionErrors.set(id, error.message || 'Chrome Web Store uzantısı yüklenemedi.');
      storeExtensionConfigs[id] = { installed: false, enabled: false };
      configChanged = true;
      console.error(`Could not load Chrome Web Store extension ${id}:`, error);
    }
  }
  if (configChanged) await saveChromeStoreExtensionsConfig(storeExtensionConfigs);
}

ipcMain.handle('chrome-store-extensions:get-status', (event) => {
  assertTrustedRenderer(event);
  return getChromeStoreExtensionsStatus();
});

ipcMain.handle('chrome-store-extensions:install', (event, extensionId) => {
  assertTrustedRenderer(event);
  return installChromeStoreExtension(extensionId);
});

ipcMain.handle('chrome-store-extensions:set-enabled', (event, extensionId, enabled) => {
  assertTrustedRenderer(event);
  return setChromeStoreExtensionEnabled(extensionId, enabled);
});

ipcMain.handle('chrome-store-extensions:remove', (event, extensionId) => {
  assertTrustedRenderer(event);
  return removeChromeStoreExtension(extensionId);
});

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started >= timeoutMs) {
          reject(new Error('Local server startup timed out'));
          return;
        }
        setTimeout(attempt, 180);
      });
      req.setTimeout(1500, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

function startLocalServer(port) {
  const appRoot = __dirname;
  const serverEntry = path.join(appRoot, 'app', 'server.mjs');
  const distDir = path.join(appRoot, 'app');

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: distDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
    },
    stdio: 'ignore',
  });

  serverProcess.on('exit', () => {
    serverProcess = null;
  });
}

function stopLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill('SIGTERM');
    } catch {
      // Ignore cleanup error
    }
    serverProcess = null;
  }
}

async function createWindow() {
  await initializeChromeExtension();
  await initializeChromeStoreExtensions();
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  appOrigin = new URL(baseUrl).origin;
  startLocalServer(port);
  await waitForServer(`${baseUrl}/`);

  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((webContents, permission) => {
    const url = webContents ? webContents.getURL() : '';
    if (permission === 'fullscreen' && isYoutubeUrl(url)) return true;
    if (!url.startsWith(baseUrl)) return false;
    return permission === 'media' || permission === 'microphone' || permission === 'audioCapture';
  });
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents ? webContents.getURL() : '';
    if (isYoutubeUrl(url)) {
      callback(permission === 'fullscreen');
      return;
    }
    if (!url.startsWith(baseUrl)) {
      callback(false);
      return;
    }
    callback(
      permission === 'media' ||
        permission === 'microphone' ||
        permission === 'audioCapture' ||
        permission === 'fullscreen'
    );
  });

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 540,
    title: 'YILMAZTUBE',
    backgroundColor: '#0A0A0B',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        if (isYoutubeUrl(url) || (isYoutubeAuthUrl(url) && mainWindow?.isFullScreen())) {
          void mainWindow?.loadURL(url);
        } else {
          void shell.openExternal(url);
        }
      }
    } catch {
      // Ignore invalid URLs
    }
    return { action: 'deny' };
  });

  let youtubeFullscreenApplied = false;
  let previousFullscreen = false;
  let previousMaximized = false;
  const syncYoutubeWindowMode = (url, injectLayout = false) => {
    const isYoutubeExperience =
      isYoutubeUrl(url) || (youtubeFullscreenApplied && isYoutubeAuthUrl(url));
    if (isYoutubeExperience && !youtubeFullscreenApplied) {
      previousFullscreen = mainWindow.isFullScreen();
      previousMaximized = mainWindow.isMaximized();
      youtubeFullscreenApplied = true;
      mainWindow.setFullScreen(true);
    } else if (!isYoutubeExperience && youtubeFullscreenApplied) {
      youtubeFullscreenApplied = false;
      mainWindow.setFullScreen(previousFullscreen);
      if (!previousFullscreen && previousMaximized) mainWindow.maximize();
    }

    if (isYoutubeUrl(url) && injectLayout) {
      void mainWindow.webContents.executeJavaScript(YOUTUBE_PAGE_LAYOUT_SCRIPT).catch((error) => {
        console.error('YouTube layout setup failed:', error);
      });
    }
  };
  mainWindow.webContents.on('did-navigate', (_event, url) => syncYoutubeWindowMode(url));
  mainWindow.webContents.on('did-navigate-in-page', (_event, url) => syncYoutubeWindowMode(url));
  mainWindow.webContents.on('did-finish-load', () => {
    syncYoutubeWindowMode(mainWindow.webContents.getURL(), true);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(baseUrl);
}

app.commandLine.appendSwitch('lang', 'tr-TR');

app.whenReady().then(() => {
  void createWindow().catch(() => {
    stopLocalServer();
    app.quit();
  });
});

app.on('before-quit', () => {
  stopLocalServer();
});

app.on('window-all-closed', () => {
  stopLocalServer();
  app.quit();
});
