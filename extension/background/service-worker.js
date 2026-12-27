'use strict';

importScripts('../core/utils.js', '../core/idb-storage.js');

const { Utils, IDBStorage } = globalThis.WYArchive;

const CONTENT_SCRIPT_FILES = [
  'core/utils.js',
  'core/site-adapters.js',
  'core/html-serializer.js',
  'core/markdown-converter.js',
  'content/liquid-glass-ui.js',
  'content/capture-runner.js'
];

const MAX_RESOURCE_BYTES = 15 * 1024 * 1024; // 15 MB per embedded image safeguard
const FETCH_TIMEOUT_MS = 12000;

// In-memory map of active & recent sessions for chunk assembly and live metadata updates
const sessions = new Map();

function isRestrictedBrowserUrl(url) {
  if (!url || typeof url !== 'string') return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('view-source:') ||
    url.startsWith('https://chromewebstore.google.com') ||
    url.startsWith('https://chrome.google.com/webstore')
  );
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleFetchBinaryResource(url) {
  let response = null;
  try {
    response = await fetchWithTimeout(url, { credentials: 'include' });
  } catch (_err) {
    response = null;
  }

  if (!response || !response.ok) {
    try {
      response = await fetchWithTimeout(url, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer'
      });
    } catch (_err2) {
      return { ok: false, error: 'Network fetch failed' };
    }
  }

  if (!response || !response.ok) {
    return { ok: false, error: `HTTP ${response ? response.status : 0}` };
  }

  const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
  if (contentLength > MAX_RESOURCE_BYTES) {
    return { ok: false, error: 'Resource exceeds inline size limit' };
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_RESOURCE_BYTES) {
    return { ok: false, error: 'Empty or oversized resource' };
  }

  let mimeType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!mimeType || mimeType === 'application/octet-stream') {
    const ext = Utils.inferExtensionFromMimeOrUrl('', url);
    const fallbackMimes = {
      jpg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      svg: 'image/svg+xml',
      avif: 'image/avif',
      ico: 'image/x-icon'
    };
    mimeType = fallbackMimes[ext] || 'image/png';
  }

  return {
    ok: true,
    mimeType,
    base64Data: Utils.arrayBufferToBase64(buffer)
  };
}

async function handleFetchTextResource(url) {
  try {
    let resp = await fetchWithTimeout(url, { credentials: 'include' });
    if (!resp.ok) {
      resp = await fetchWithTimeout(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    }
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const text = await resp.text();
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'CSS fetch failed' };
  }
}

async function getStorageSettings() {
  const data = await chrome.storage.local.get({
    downloadSubfolder: 'WY-Archive',
    preferDirectoryHandle: true
  });
  const cleanedRoot = Utils.sanitizeFileName(data.downloadSubfolder || 'WY-Archive', 'WY-Archive', 40);
  return {
    downloadSubfolder: cleanedRoot,
    preferDirectoryHandle: Boolean(data.preferDirectoryHandle)
  };
}

async function tryGetAuthorizedDirectoryHandle() {
  try {
    const handle = await IDBStorage.getDirectoryHandle();
    if (!handle) return null;
    if (typeof handle.queryPermission === 'function') {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        return handle;
      }
    }
    return null;
  } catch (_err) {
    return null;
  }
}

async function writeFileToDirectoryHandle(dirHandle, fileName, contentBytesOrString) {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(contentBytesOrString);
  await writable.close();
}

function utf8StringToDataUrl(str, mimeType) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  const b64 = Utils.arrayBufferToBase64(bytes.buffer);
  return `data:${mimeType};charset=utf-8;base64,${b64}`;
}

function downloadDataUrlAndWait(dataUrl, relativeFilename) {
  return new Promise((resolve, reject) => {
    let targetId = null;
    let settled = false;

    const cleanup = () => {
      chrome.downloads.onChanged.removeListener(onChanged);
    };

    const finish = (err, id) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(id);
    };

    const onChanged = (delta) => {
      if (targetId === null || delta.id !== targetId) return;
      if (delta.state) {
        if (delta.state.current === 'complete') {
          finish(null, targetId);
        } else if (delta.state.current === 'interrupted') {
          finish(new Error(delta.error?.current || 'Download interrupted'), targetId);
        }
      }
    };

    chrome.downloads.onChanged.addListener(onChanged);

    chrome.downloads.download(
      {
        url: dataUrl,
        filename: relativeFilename,
        conflictAction: 'overwrite',
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError || typeof downloadId !== 'number') {
          finish(new Error(chrome.runtime.lastError?.message || 'Download rejected'));
          return;
        }
        targetId = downloadId;
        // Check immediately in case small data: URL completed synchronously before listener matched
        chrome.downloads.search({ id: downloadId }, (items) => {
          if (items && items[0]) {
            if (items[0].state === 'complete') {
              finish(null, downloadId);
            } else if (items[0].state === 'interrupted') {
              finish(new Error(items[0].error || 'Download interrupted'), downloadId);
            }
          }
        });
      }
    );
  });
}

async function recordCaptureHistory(entry) {
  const store = await chrome.storage.local.get({ recentCaptures: [] });
  const list = Array.isArray(store.recentCaptures) ? store.recentCaptures : [];
  const filtered = list.filter((item) => item.sessionId !== entry.sessionId);
  filtered.unshift(entry);
  if (filtered.length > 100) {
    filtered.length = 100;
  }
  await chrome.storage.local.set({ recentCaptures: filtered });
}

async function updateCaptureHistoryMetadata(sessionId, updates) {
  const store = await chrome.storage.local.get({ recentCaptures: [] });
  const list = Array.isArray(store.recentCaptures) ? store.recentCaptures : [];
  const idx = list.findIndex((item) => item.sessionId === sessionId);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...updates };
    await chrome.storage.local.set({ recentCaptures: list });
  }
}

async function commitSessionToDisk(session) {
  const settings = await getStorageSettings();
  const snapshotHtml = session.snapshotChunks.join('');

  // Path 1: Direct write to user-bound Local / Obsidian directory handle if granted
  if (settings.preferDirectoryHandle) {
    const rootDirHandle = await tryGetAuthorizedDirectoryHandle();
    if (rootDirHandle) {
      const articleDir = await rootDirHandle.getDirectoryHandle(session.folderName, { create: true });

      if (session.assets.length > 0) {
        const assetsDir = await articleDir.getDirectoryHandle('assets', { create: true });
        for (const asset of session.assets) {
          const bytes = Utils.base64ToUint8Array(asset.base64Data);
          await writeFileToDirectoryHandle(assetsDir, asset.fileName, bytes);
        }
      }

      await writeFileToDirectoryHandle(articleDir, session.markdownFileName, session.markdownContent);
      await writeFileToDirectoryHandle(articleDir, session.snapshotFileName, snapshotHtml);

      session.storageMode = 'directory_handle';
      session.committed = true;
      session.snapshotChunks = []; // Free memory while keeping lightweight metadata for live note edits
      session.assets = [];

      await recordCaptureHistory({
        sessionId: session.sessionId,
        folderName: session.folderName,
        markdownFileName: session.markdownFileName,
        snapshotFileName: session.snapshotFileName,
        storageMode: 'directory_handle',
        ...session.metadata
      });

      return { ok: true, storageMode: 'directory_handle', folderName: session.folderName };
    }
  }

  // Path 2: Zero-config Chrome Downloads structured archiving
  const basePrefix = `${settings.downloadSubfolder}/${session.folderName}`;

  for (const asset of session.assets) {
    const assetDataUrl = `data:${asset.mimeType || 'image/png'};base64,${asset.base64Data}`;
    await downloadDataUrlAndWait(assetDataUrl, `${basePrefix}/assets/${asset.fileName}`);
  }

  const mdDataUrl = utf8StringToDataUrl(session.markdownContent, 'text/markdown');
  await downloadDataUrlAndWait(mdDataUrl, `${basePrefix}/${session.markdownFileName}`);

  const htmlDataUrl = utf8StringToDataUrl(snapshotHtml, 'text/html');
  await downloadDataUrlAndWait(htmlDataUrl, `${basePrefix}/${session.snapshotFileName}`);

  session.storageMode = 'downloads';
  session.downloadBasePrefix = basePrefix;
  session.committed = true;
  session.snapshotChunks = [];
  session.assets = [];

  await recordCaptureHistory({
    sessionId: session.sessionId,
    folderName: session.folderName,
    markdownFileName: session.markdownFileName,
    snapshotFileName: session.snapshotFileName,
    storageMode: 'downloads',
    downloadPath: basePrefix,
    ...session.metadata
  });

  return { ok: true, storageMode: 'downloads', folderName: session.folderName };
}

async function overwriteSessionMarkdown(sessionId, title, tags, note, markdownContent) {
  const session = sessions.get(sessionId);
  if (!session || !session.committed) {
    return { ok: false, error: 'Session not committed yet' };
  }

  session.markdownContent = markdownContent;
  session.metadata.title = title;
  session.metadata.tags = tags;
  session.metadata.note = note;

  if (session.storageMode === 'directory_handle') {
    const rootDirHandle = await tryGetAuthorizedDirectoryHandle();
    if (rootDirHandle) {
      const articleDir = await rootDirHandle.getDirectoryHandle(session.folderName, { create: true });
      await writeFileToDirectoryHandle(articleDir, session.markdownFileName, markdownContent);
    }
  } else {
    const basePrefix = session.downloadBasePrefix || `WY-Archive/${session.folderName}`;
    const mdDataUrl = utf8StringToDataUrl(markdownContent, 'text/markdown');
    await downloadDataUrlAndWait(mdDataUrl, `${basePrefix}/${session.markdownFileName}`);
  }

  await updateCaptureHistoryMetadata(sessionId, { title, tags, note });
  return { ok: true };
}

async function triggerCaptureOnTab(tabId, tabUrl) {
  if (isRestrictedBrowserUrl(tabUrl)) {
    const targetUrl = chrome.runtime.getURL('pages/workspace.html?notice=restricted');
    await chrome.tabs.create({ url: targetUrl });
    return { ok: false, reason: 'restricted_url' };
  }

  let alreadyLoaded = false;
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'WY_PING' });
    alreadyLoaded = Boolean(ping && ping.ok);
  } catch (_err) {
    alreadyLoaded = false;
  }

  if (!alreadyLoaded) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_SCRIPT_FILES
    });
  }

  return await chrome.tabs.sendMessage(tabId, { type: 'WY_START_IMMEDIATE_CAPTURE' });
}

// Single-click extension toolbar icon -> 0-wait immediate capture + Liquid Glass floating window
chrome.action.onClicked.addListener((tab) => {
  if (!tab || typeof tab.id !== 'number') return;
  triggerCaptureOnTab(tab.id, tab.url || '').catch((err) => {
    console.warn('[WY-Archive] Capture trigger failed:', err);
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  switch (msg.type) {
    case 'WY_FETCH_RESOURCE': {
      handleFetchBinaryResource(msg.url)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    case 'WY_FETCH_TEXT': {
      handleFetchTextResource(msg.url)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    case 'WY_SESSION_INIT': {
      // Prune stale sessions older than 30 minutes to keep Service Worker memory clean
      const cutoff = Date.now() - 30 * 60 * 1000;
      for (const [k, v] of sessions.entries()) {
        if (v.createdAt < cutoff) sessions.delete(k);
      }

      sessions.set(msg.sessionId, {
        sessionId: msg.sessionId,
        createdAt: Date.now(),
        folderName: msg.folderName,
        safeFileBase: msg.safeFileBase,
        snapshotFileName: msg.snapshotFileName,
        markdownFileName: msg.markdownFileName,
        markdownContent: msg.markdownContent,
        metadata: msg.metadata || {},
        assets: [],
        snapshotChunks: [],
        committed: false
      });
      sendResponse({ ok: true });
      return false;
    }

    case 'WY_SESSION_ASSET': {
      const session = sessions.get(msg.sessionId);
      if (!session) {
        sendResponse({ ok: false, error: 'Session not found' });
        return false;
      }
      session.assets.push({
        fileName: msg.fileName,
        mimeType: msg.mimeType,
        base64Data: msg.base64Data
      });
      sendResponse({ ok: true });
      return false;
    }

    case 'WY_SESSION_SNAPSHOT_CHUNK': {
      const session = sessions.get(msg.sessionId);
      if (!session) {
        sendResponse({ ok: false, error: 'Session not found' });
        return false;
      }
      session.snapshotChunks[msg.chunkIndex] = msg.chunk;
      sendResponse({ ok: true });
      return false;
    }

    case 'WY_SESSION_COMMIT': {
      const session = sessions.get(msg.sessionId);
      if (!session) {
        sendResponse({ ok: false, error: 'Session not found' });
        return false;
      }
      commitSessionToDisk(session)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
      return true;
    }

    case 'WY_UPDATE_SESSION_MARKDOWN': {
      overwriteSessionMarkdown(msg.sessionId, msg.title, msg.tags, msg.note, msg.markdownContent)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
      return true;
    }

    case 'WY_OPEN_WORKSPACE': {
      chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });
      return false;
    }

    case 'WY_TRIGGER_TAB_CAPTURE': {
      // Programmatic trigger used by Workspace quick-test or automated E2E suite
      chrome.tabs.get(msg.tabId, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          sendResponse({ ok: false, error: chrome.runtime.lastError?.message || 'Tab not found' });
          return;
        }
        triggerCaptureOnTab(tab.id, tab.url || '')
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err.message }));
      });
      return true;
    }

    default:
      return false;
  }
});
