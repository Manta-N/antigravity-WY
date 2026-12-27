(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});
  const Utils = WYArchive.Utils;
  const SiteAdapters = WYArchive.SiteAdapters;
  const HtmlSerializer = WYArchive.HtmlSerializer;
  const MarkdownConverter = WYArchive.MarkdownConverter;
  const LiquidGlassUI = WYArchive.LiquidGlassUI;

  if (root.__WY_ARCHIVE_RUNNER_INSTALLED__) {
    return;
  }
  root.__WY_ARCHIVE_RUNNER_INSTALLED__ = true;

  let activeSession = null;

  function sendRuntimeMessage(payload) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(response);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function fetchBlobUrlInPage(blobUrl) {
    try {
      const resp = await fetch(blobUrl);
      if (!resp.ok) return null;
      const mimeType = (resp.headers.get('content-type') || 'image/png').split(';')[0].trim();
      const buf = await resp.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > 15 * 1024 * 1024) return null;
      const base64Data = Utils.arrayBufferToBase64(buf);
      return {
        mimeType,
        base64Data,
        dataUri: `data:${mimeType};base64,${base64Data}`
      };
    } catch (_err) {
      return null;
    }
  }

  async function fetchResourcesWithProgress(urls, pageUrl, onProgress) {
    const resourceMap = new Map();
    const total = urls.length;
    if (total === 0) return resourceMap;

    let completed = 0;
    const concurrency = 5;
    let cursor = 0;

    async function worker() {
      while (cursor < total) {
        const idx = cursor++;
        const targetUrl = urls[idx];

        if (targetUrl.startsWith('data:')) {
          const commaIdx = targetUrl.indexOf(',');
          if (commaIdx > 0) {
            const header = targetUrl.slice(5, commaIdx);
            const mimeType = header.split(';')[0] || 'image/png';
            const isBase64 = header.includes(';base64');
            if (isBase64) {
              resourceMap.set(targetUrl, {
                mimeType,
                base64Data: targetUrl.slice(commaIdx + 1),
                dataUri: targetUrl
              });
            }
          }
        } else if (targetUrl.startsWith('blob:')) {
          const blobRes = await fetchBlobUrlInPage(targetUrl);
          if (blobRes) {
            resourceMap.set(targetUrl, blobRes);
          }
        } else if (Utils.isFetchableHttpUrl(targetUrl)) {
          try {
            const res = await sendRuntimeMessage({
              type: 'WY_FETCH_RESOURCE',
              url: targetUrl,
              referer: pageUrl
            });
            if (res && res.ok && res.base64Data) {
              resourceMap.set(targetUrl, {
                mimeType: res.mimeType || 'image/png',
                base64Data: res.base64Data,
                dataUri: `data:${res.mimeType || 'image/png'};base64,${res.base64Data}`
              });
            }
          } catch (_err) {
            // Keep graceful fallback to original absolute URL if individual image times out
          }
        }

        completed++;
        if (typeof onProgress === 'function') {
          onProgress(completed, total);
        }
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(concurrency, total); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return resourceMap;
  }

  async function fetchExternalStylesheets(urls, pageUrl) {
    const cssMap = new Map();
    if (!urls || urls.length === 0) return cssMap;

    await Promise.all(
      urls.map(async (cssUrl) => {
        try {
          const res = await sendRuntimeMessage({
            type: 'WY_FETCH_TEXT',
            url: cssUrl,
            referer: pageUrl
          });
          if (res && res.ok && typeof res.text === 'string') {
            cssMap.set(cssUrl, res.text);
          }
        } catch (_err) {
          // Ignore failed external stylesheet
        }
      })
    );
    return cssMap;
  }

  async function sendSnapshotInChunks(sessionId, snapshotHtml) {
    const CHUNK_SIZE = 2 * 1024 * 1024; // 2M chars per IPC message, well under Chrome's 64MB limit
    const totalChunks = Math.max(1, Math.ceil(snapshotHtml.length / CHUNK_SIZE));
    for (let i = 0; i < totalChunks; i++) {
      const slice = snapshotHtml.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      await sendRuntimeMessage({
        type: 'WY_SESSION_SNAPSHOT_CHUNK',
        sessionId,
        chunkIndex: i,
        totalChunks,
        chunk: slice
      });
    }
  }

  async function runImmediateCapture() {
    const pageUrl = location.href;
    const now = new Date();
    const savedAtISO = Utils.formatLocalISO(now);
    const savedAtHuman = Utils.formatLocalDateTimeHuman(now);
    const datePrefix = Utils.formatLocalDate(now);
    const sessionId = `wy_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Extract initial metadata right away (0ms) so the Liquid Glass window renders with real title & contextual tags
    const quickMeta = SiteAdapters.extractMetadata(document, pageUrl);

    const session = {
      sessionId,
      saved: false,
      baseTitle: quickMeta.title,
      safeFileBase: Utils.sanitizeFileName(quickMeta.title),
      folderName: '',
      metadata: {
        ...quickMeta,
        tags: quickMeta.suggestedTags.slice(0, 1),
        note: '',
        savedAtISO,
        savedAtHuman
      },
      bodyMarkdown: '',
      wordCount: 0,
      imageCount: 0
    };
    activeSession = session;

    // 1. Mount Apple Liquid Glass floating window immediately (0 extra clicks)
    LiquidGlassUI.onOpenWorkspace = () => {
      sendRuntimeMessage({ type: 'WY_OPEN_WORKSPACE' }).catch(() => {});
    };

    LiquidGlassUI.onMetadataChange = async (userEdits) => {
      session.metadata.title = userEdits.title || session.baseTitle || '未命名网页';
      session.metadata.tags = userEdits.tags || [];
      session.metadata.note = userEdits.note || '';

      // If initial disk write has already completed, overwrite the .md file in-place immediately
      if (session.saved) {
        const updatedMd = MarkdownConverter.composeFullMarkdownDocument(session.bodyMarkdown, {
          ...session.metadata,
          snapshotFileName: `${session.safeFileBase}.snapshot.html`,
          snapshotRelativePath: `./${session.safeFileBase}.snapshot.html`,
          imageCount: session.imageCount,
          wordCount: session.wordCount
        });
        await sendRuntimeMessage({
          type: 'WY_UPDATE_SESSION_MARKDOWN',
          sessionId: session.sessionId,
          title: session.metadata.title,
          tags: session.metadata.tags,
          note: session.metadata.note,
          markdownContent: updatedMd
        }).catch(() => {});
      }
    };

    LiquidGlassUI.mount({
      title: quickMeta.title,
      suggestedTags: quickMeta.suggestedTags
    });

    try {
      // 2. Inspect live DOM, clone structure, and discover all lazy HD images & stylesheets
      LiquidGlassUI.updateProgress(16, '正在解析网页排版与图文…', '关闭小窗也不会中断后台保存');
      const inspection = HtmlSerializer.inspectLiveDocument(document, pageUrl);

      // 3. Fetch external CSS stylesheets first (and discover any CSS background image URLs inside them)
      LiquidGlassUI.updateProgress(26, '正在打包网页样式表…', '确保断网离线排版不走样');
      const stylesheetTextMap = await fetchExternalStylesheets(inspection.externalStylesheetUrls, pageUrl);

      const extraCssImageUrls = [];
      for (const [cssUrl, cssText] of stylesheetTextMap.entries()) {
        for (const u of HtmlSerializer.extractCssUrls(cssText, cssUrl)) {
          if (/\.(png|jpe?g|webp|gif|svg|avif)(?:[?#]|$)/i.test(u)) {
            extraCssImageUrls.push(u);
          }
        }
      }

      const allResourceUrls = Array.from(
        new Set([
          ...inspection.imageUrlsToFetch,
          ...inspection.cssAssetUrlsToFetch,
          ...extraCssImageUrls.slice(0, 40)
        ])
      );

      // 4. Fetch all HD images (including anti-hotlink WeChat / Weibo / logged-in images via background worker)
      if (allResourceUrls.length > 0) {
        LiquidGlassUI.updateProgress(34, `正在封存高清图片 (0/${allResourceUrls.length})…`, '自动处理懒加载与防盗链图片');
      }

      const resourceMap = await fetchResourcesWithProgress(
        allResourceUrls,
        pageUrl,
        (doneCount, totalCount) => {
          const pct = 34 + Math.round((doneCount / Math.max(1, totalCount)) * 38);
          LiquidGlassUI.updateProgress(
            pct,
            `正在封存高清图片 (${doneCount}/${totalCount})…`,
            '关闭小窗也不会中断后台保存'
          );
        }
      );

      // 5. Generate 100% offline original HTML snapshot (.snapshot.html)
      LiquidGlassUI.updateProgress(76, '正在生成离线原貌快照…', '保留原排版并解锁全文自由复制');
      const snapshotHtml = HtmlSerializer.finalizeSnapshotHtml(
        inspection,
        pageUrl,
        resourceMap,
        stylesheetTextMap
      );

      // 6. Generate clean Obsidian & AI Agent Markdown (.md) + deduplicated assets/
      LiquidGlassUI.updateProgress(86, '正在生成 Obsidian 与 AI 文稿…', '图文分离结构，AI 读取零乱码');
      const mdExtracted = MarkdownConverter.extractAndConvertMarkdown(
        document,
        pageUrl,
        resourceMap,
        session.metadata
      );

      // Merge any edits the user may have typed into the Liquid Glass UI while images were downloading!
      const liveUiEdits = LiquidGlassUI.getCurrentUserMetadata();
      if (liveUiEdits) {
        if (liveUiEdits.title) session.metadata.title = liveUiEdits.title;
        session.metadata.tags = liveUiEdits.tags;
        session.metadata.note = liveUiEdits.note;
      }

      session.safeFileBase = Utils.sanitizeFileName(session.metadata.title || session.baseTitle);
      session.folderName = `${datePrefix}_${session.safeFileBase}`;
      session.bodyMarkdown = mdExtracted.bodyMarkdown;
      session.wordCount = mdExtracted.wordCount;
      session.imageCount = mdExtracted.usedAssets.length;

      const snapshotFileName = `${session.safeFileBase}.snapshot.html`;
      const markdownFileName = `${session.safeFileBase}.md`;

      const fullMarkdown = MarkdownConverter.composeFullMarkdownDocument(session.bodyMarkdown, {
        ...session.metadata,
        snapshotFileName,
        snapshotRelativePath: `./${snapshotFileName}`,
        imageCount: session.imageCount,
        wordCount: session.wordCount
      });

      // 7. Stream assets, snapshot HTML, and Markdown to background service worker for disk write
      LiquidGlassUI.updateProgress(93, '正在写入本地文件夹…', session.folderName);

      await sendRuntimeMessage({
        type: 'WY_SESSION_INIT',
        sessionId: session.sessionId,
        folderName: session.folderName,
        safeFileBase: session.safeFileBase,
        snapshotFileName,
        markdownFileName,
        markdownContent: fullMarkdown,
        metadata: {
          title: session.metadata.title,
          url: pageUrl,
          domain: session.metadata.domain,
          siteName: session.metadata.siteName,
          author: session.metadata.author,
          publishedAt: session.metadata.publishedAt,
          savedAtISO: session.metadata.savedAtISO,
          savedAtHuman: session.metadata.savedAtHuman,
          tags: session.metadata.tags,
          note: session.metadata.note,
          imageCount: session.imageCount,
          wordCount: session.wordCount
        }
      });

      for (const asset of mdExtracted.usedAssets) {
        await sendRuntimeMessage({
          type: 'WY_SESSION_ASSET',
          sessionId: session.sessionId,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          base64Data: asset.base64Data
        });
      }

      await sendSnapshotInChunks(session.sessionId, snapshotHtml);

      const commitRes = await sendRuntimeMessage({
        type: 'WY_SESSION_COMMIT',
        sessionId: session.sessionId
      });

      if (!commitRes || !commitRes.ok) {
        throw new Error((commitRes && commitRes.error) || '文件写入失败');
      }

      session.saved = true;

      const imgSummary = session.imageCount > 0 ? `${session.imageCount} 张图 · ` : '';
      const destHint =
        commitRes.storageMode === 'directory_handle'
          ? `已直写绑定目录 / ${session.folderName}`
          : `已存入 下载/WY-Archive/${session.folderName}`;

      LiquidGlassUI.markCompleted(`已完整封存 · ${imgSummary}文字可复制`, destHint);
      return {
        ok: true,
        sessionId: session.sessionId,
        folderName: session.folderName,
        storageMode: commitRes.storageMode,
        imageCount: session.imageCount,
        wordCount: session.wordCount
      };
    } catch (err) {
      LiquidGlassUI.markError(err && err.message ? err.message : '封存失败');
      return {
        ok: false,
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'WY_PING') {
      sendResponse({ ok: true, loaded: true });
      return false;
    }

    if (msg.type === 'WY_START_IMMEDIATE_CAPTURE') {
      runImmediateCapture()
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true; // keep async response channel open
    }

    return false;
  });

  WYArchive.CaptureRunner = {
    runImmediateCapture
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
