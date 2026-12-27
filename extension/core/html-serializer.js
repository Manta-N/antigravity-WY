(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});
  const Utils = WYArchive.Utils || (typeof require === 'function' ? require('./utils.js') : {});
  const SiteAdapters = WYArchive.SiteAdapters || (typeof require === 'function' ? require('./site-adapters.js') : {});

  const CSS_URL_REGEX = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

  function extractCssUrls(cssText, baseUrl) {
    const urls = [];
    if (!cssText) return urls;
    let match;
    CSS_URL_REGEX.lastIndex = 0;
    while ((match = CSS_URL_REGEX.exec(cssText)) !== null) {
      const raw = (match[2] || '').trim();
      if (!raw || raw.startsWith('data:') || raw.startsWith('#')) continue;
      const resolved = Utils.resolveUrl(raw, baseUrl);
      if (Utils.isFetchableHttpUrl(resolved)) {
        urls.push(resolved);
      }
    }
    return urls;
  }

  function rewriteCssUrls(cssText, baseUrl, resourceMap) {
    if (!cssText) return '';
    return cssText.replace(CSS_URL_REGEX, (full, _quote, rawUrl) => {
      const trimmed = (rawUrl || '').trim();
      if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('#')) {
        return full;
      }
      const resolved = Utils.resolveUrl(trimmed, baseUrl);
      if (resourceMap && resourceMap.has(resolved)) {
        const entry = resourceMap.get(resolved);
        if (entry && entry.dataUri) {
          return `url("${entry.dataUri}")`;
        }
      }
      return `url("${resolved}")`;
    });
  }

  /**
   * Non-destructively inspects the live DOM, stamps temporary correlation IDs,
   * clones the document, and collects all external image & stylesheet URLs to fetch.
   */
  function inspectLiveDocument(doc, pageUrl) {
    const touchedNodes = [];
    let uidCounter = 1;

    function stamp(el) {
      const id = String(uidCounter++);
      el.setAttribute('data-wy-uid', id);
      touchedNodes.push(el);
      return id;
    }

    const canvasDataMap = new Map();
    const formStateMap = new Map();
    const imgResolvedMap = new Map();
    const videoInfoMap = new Map();
    const readableSheetMap = new Map();
    const externalStylesheetUrls = new Set();
    const imageUrlsToFetch = new Set();
    const cssAssetUrlsToFetch = new Set();

    try {
      // 1. Capture live <canvas> bitmaps before cloning
      for (const canvas of doc.querySelectorAll('canvas')) {
        if (canvas.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const id = stamp(canvas);
        try {
          if (canvas.width > 0 && canvas.height > 0 && typeof canvas.toDataURL === 'function') {
            const dataUri = canvas.toDataURL('image/png');
            if (dataUri && dataUri.startsWith('data:image/')) {
              canvasDataMap.set(id, {
                dataUri,
                width: canvas.clientWidth || canvas.width,
                height: canvas.clientHeight || canvas.height
              });
            }
          }
        } catch (_taintedErr) {
          // Tainted cross-origin canvas cannot export via toDataURL; gracefully keep placeholder
        }
      }

      // 2. Capture live form values (<input>, <textarea>, <select>)
      for (const field of doc.querySelectorAll('input, textarea, select')) {
        if (field.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const id = stamp(field);
        const tag = field.tagName.toLowerCase();
        if (tag === 'input') {
          const type = (field.getAttribute('type') || 'text').toLowerCase();
          if (type === 'password') continue;
          formStateMap.set(id, {
            tag,
            type,
            value: field.value,
            checked: Boolean(field.checked)
          });
        } else if (tag === 'textarea') {
          formStateMap.set(id, { tag, value: field.value });
        } else if (tag === 'select') {
          formStateMap.set(id, { tag, selectedIndex: field.selectedIndex });
        }
      }

      // 3. Resolve best HD URL for every live <img> (handling lazy data-src / data-original / srcset)
      for (const img of doc.querySelectorAll('img')) {
        if (img.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const id = stamp(img);
        const bestUrl = SiteAdapters.resolveBestImageUrl(img, pageUrl);
        if (bestUrl) {
          imgResolvedMap.set(id, bestUrl);
          if (Utils.isFetchableHttpUrl(bestUrl)) {
            imageUrlsToFetch.add(bestUrl);
          }
        }
      }

      // 4. Inspect <video> elements (capture poster cover + original source link without bloating disk)
      for (const video of doc.querySelectorAll('video')) {
        if (video.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const id = stamp(video);
        const posterRaw = video.getAttribute('poster') || '';
        const posterUrl = posterRaw ? Utils.resolveUrl(posterRaw, pageUrl) : '';
        if (Utils.isFetchableHttpUrl(posterUrl)) {
          imageUrlsToFetch.add(posterUrl);
        }
        const srcRaw =
          video.currentSrc ||
          video.getAttribute('src') ||
          video.querySelector('source[src]')?.getAttribute('src') ||
          '';
        const videoSrc = srcRaw && !srcRaw.startsWith('blob:') ? Utils.resolveUrl(srcRaw, pageUrl) : '';
        videoInfoMap.set(id, { posterUrl, videoSrc });
      }

      // 5. Inspect inline style background images
      for (const styledEl of doc.querySelectorAll('[style*="url("]')) {
        if (styledEl.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const inlineStyle = styledEl.getAttribute('style') || '';
        for (const bgUrl of extractCssUrls(inlineStyle, pageUrl)) {
          imageUrlsToFetch.add(bgUrl);
        }
      }

      // 6. Inspect <link rel="stylesheet"> and <style> rules
      const styleSheetsList = Array.from(doc.styleSheets || []);
      const sheetByOwner = new Map();
      for (const sheet of styleSheetsList) {
        if (sheet && sheet.ownerNode) {
          sheetByOwner.set(sheet.ownerNode, sheet);
        }
      }

      for (const linkEl of doc.querySelectorAll('link[rel~="stylesheet"], link[as="style"][rel="preload"]')) {
        const hrefAttr = linkEl.getAttribute('href');
        if (!hrefAttr) continue;
        const absHref = Utils.resolveUrl(hrefAttr, pageUrl);
        const id = stamp(linkEl);
        const sheet = sheetByOwner.get(linkEl);
        let serializedCss = null;
        if (sheet) {
          try {
            const rules = sheet.cssRules;
            if (rules) {
              serializedCss = Array.from(rules).map((r) => r.cssText).join('\n');
            }
          } catch (_corsErr) {
            serializedCss = null;
          }
        }
        if (serializedCss !== null) {
          readableSheetMap.set(id, { baseUrl: absHref, cssText: serializedCss });
          for (const u of extractCssUrls(serializedCss, absHref)) {
            if (/\.(png|jpe?g|webp|gif|svg|avif)(?:[?#]|$)/i.test(u)) {
              cssAssetUrlsToFetch.add(u);
            }
          }
        } else if (Utils.isFetchableHttpUrl(absHref)) {
          readableSheetMap.set(id, { baseUrl: absHref, externalUrl: absHref });
          externalStylesheetUrls.add(absHref);
        }
      }

      for (const styleEl of doc.querySelectorAll('style')) {
        if (styleEl.closest('wy-archive-host, #wy-archive-root-host')) continue;
        const cssText = styleEl.textContent || '';
        for (const u of extractCssUrls(cssText, pageUrl)) {
          if (/\.(png|jpe?g|webp|gif|svg|avif)(?:[?#]|$)/i.test(u)) {
            cssAssetUrlsToFetch.add(u);
          }
        }
      }

      // Clone entire document while data-wy-uid markers are in place
      const clonedRoot = doc.documentElement.cloneNode(true);
      const metadata = SiteAdapters.extractMetadata(doc, pageUrl);

      return {
        clonedRoot,
        metadata,
        canvasDataMap,
        formStateMap,
        imgResolvedMap,
        videoInfoMap,
        readableSheetMap,
        imageUrlsToFetch: Array.from(imageUrlsToFetch),
        cssAssetUrlsToFetch: Array.from(cssAssetUrlsToFetch).slice(0, 60),
        externalStylesheetUrls: Array.from(externalStylesheetUrls)
      };
    } finally {
      // Always clean up temporary UIDs from the live page immediately
      for (const el of touchedNodes) {
        el.removeAttribute('data-wy-uid');
      }
    }
  }

  /**
   * Assembles a 100% self-contained offline single-file HTML snapshot (.snapshot.html)
   * with full visual layout, embedded images/styles, and unlocked text selection & copy.
   */
  function finalizeSnapshotHtml(inspection, pageUrl, resourceMap, stylesheetTextMap) {
    const {
      clonedRoot,
      metadata,
      canvasDataMap,
      formStateMap,
      imgResolvedMap,
      videoInfoMap,
      readableSheetMap
    } = inspection;

    const ownerDoc = clonedRoot.ownerDocument;

    // 1. Site-specific cleanup & un-hiding (WeChat #js_content, CSDN height unclip, Zhihu modal removal, etc.)
    SiteAdapters.prepareCloneForSnapshot(clonedRoot, pageUrl, { id: metadata.profileId });

    // 2. Replace <canvas> clones with captured PNG <img> snapshots
    for (const [uid, canvasInfo] of canvasDataMap.entries()) {
      const clonedCanvas = clonedRoot.querySelector(`canvas[data-wy-uid="${uid}"]`);
      if (!clonedCanvas) continue;
      const replacementImg = ownerDoc.createElement('img');
      replacementImg.setAttribute('src', canvasInfo.dataUri);
      if (canvasInfo.width) replacementImg.setAttribute('width', String(canvasInfo.width));
      if (canvasInfo.height) replacementImg.setAttribute('height', String(canvasInfo.height));
      if (clonedCanvas.className) replacementImg.className = clonedCanvas.className;
      if (clonedCanvas.getAttribute('style')) {
        replacementImg.setAttribute('style', clonedCanvas.getAttribute('style'));
      }
      replacementImg.setAttribute('alt', clonedCanvas.getAttribute('aria-label') || 'Canvas Snapshot');
      clonedCanvas.replaceWith(replacementImg);
    }

    // 3. Apply live form states
    for (const [uid, state] of formStateMap.entries()) {
      const el = clonedRoot.querySelector(`[data-wy-uid="${uid}"]`);
      if (!el) continue;
      if (state.tag === 'input') {
        if (state.type === 'checkbox' || state.type === 'radio') {
          if (state.checked) el.setAttribute('checked', 'checked');
          else el.removeAttribute('checked');
        } else if (state.value !== undefined) {
          el.setAttribute('value', state.value);
        }
      } else if (state.tag === 'textarea') {
        el.textContent = state.value || '';
      } else if (state.tag === 'select' && typeof state.selectedIndex === 'number') {
        const options = el.querySelectorAll('option');
        options.forEach((opt, idx) => {
          if (idx === state.selectedIndex) opt.setAttribute('selected', 'selected');
          else opt.removeAttribute('selected');
        });
      }
    }

    // 4. Inline all external & readable stylesheets into <style> tags
    for (const [uid, sheetInfo] of readableSheetMap.entries()) {
      const linkEl = clonedRoot.querySelector(`link[data-wy-uid="${uid}"]`);
      if (!linkEl) continue;
      let rawCss = sheetInfo.cssText;
      if ((rawCss === undefined || rawCss === null) && sheetInfo.externalUrl && stylesheetTextMap) {
        rawCss = stylesheetTextMap.get(sheetInfo.externalUrl) || '';
      }
      if (rawCss) {
        const styleEl = ownerDoc.createElement('style');
        styleEl.setAttribute('data-wy-inlined-from', sheetInfo.baseUrl || '');
        const media = linkEl.getAttribute('media');
        if (media) styleEl.setAttribute('media', media);
        styleEl.textContent = rewriteCssUrls(rawCss, sheetInfo.baseUrl || pageUrl, resourceMap);
        linkEl.replaceWith(styleEl);
      } else {
        linkEl.setAttribute('href', sheetInfo.baseUrl || pageUrl);
      }
    }

    // Rewrite URLs inside existing <style> elements
    for (const styleEl of clonedRoot.querySelectorAll('style')) {
      if (styleEl.hasAttribute('data-wy-inlined-from')) continue;
      styleEl.textContent = rewriteCssUrls(styleEl.textContent || '', pageUrl, resourceMap);
    }

    // Rewrite URLs inside inline style="..." attributes
    for (const styledEl of clonedRoot.querySelectorAll('[style*="url("]')) {
      const inlineCss = styledEl.getAttribute('style') || '';
      styledEl.setAttribute('style', rewriteCssUrls(inlineCss, pageUrl, resourceMap));
    }

    // 5. Embed all <img> sources as self-contained data URIs and neutralize <picture><source>
    for (const img of clonedRoot.querySelectorAll('img')) {
      const uid = img.getAttribute('data-wy-uid');
      const resolvedUrl = (uid && imgResolvedMap.get(uid)) || SiteAdapters.resolveBestImageUrl(img, pageUrl);
      const resource = resolvedUrl && resourceMap ? resourceMap.get(resolvedUrl) : null;

      if (resource && resource.dataUri) {
        img.setAttribute('src', resource.dataUri);
      } else if (resolvedUrl) {
        img.setAttribute('src', resolvedUrl);
      }

      // Remove lazy/responsive attributes that could override the embedded data URI offline
      img.removeAttribute('srcset');
      img.removeAttribute('data-srcset');
      img.removeAttribute('data-src');
      img.removeAttribute('data-original');
      img.removeAttribute('data-actualsrc');
      img.removeAttribute('data-lazy-src');
      img.removeAttribute('loading');
      img.removeAttribute('crossorigin');
      img.removeAttribute('decoding');

      // Ensure lazy-hidden opacity/visibility transitions don't hide loaded images offline
      if (img.style && (img.style.opacity === '0' || img.style.visibility === 'hidden')) {
        img.style.opacity = '1';
        img.style.visibility = 'visible';
      }

      const parentPicture = img.parentElement;
      if (parentPicture && parentPicture.tagName && parentPicture.tagName.toLowerCase() === 'picture') {
        for (const sourceEl of parentPicture.querySelectorAll('source')) {
          sourceEl.remove();
        }
      }
    }

    // 6. Preserve <video> covers cleanly without embedding multi-hundred-MB video streams
    for (const [uid, vInfo] of videoInfoMap.entries()) {
      const videoEl = clonedRoot.querySelector(`video[data-wy-uid="${uid}"]`);
      if (!videoEl) continue;
      if (vInfo.posterUrl && resourceMap && resourceMap.has(vInfo.posterUrl)) {
        const posterEntry = resourceMap.get(vInfo.posterUrl);
        if (posterEntry && posterEntry.dataUri) {
          videoEl.setAttribute('poster', posterEntry.dataUri);
        }
      } else if (vInfo.posterUrl) {
        videoEl.setAttribute('poster', vInfo.posterUrl);
      }
      if (vInfo.videoSrc) {
        videoEl.setAttribute('src', vInfo.videoSrc);
      }
    }

    // 7. Strip active scripts, restrictive CSP/refresh meta tags, preloads, and <base>
    const dangerousSelectors = [
      'script',
      'noscript',
      'base',
      'meta[http-equiv="Content-Security-Policy"]',
      'meta[http-equiv="refresh"]',
      'link[rel="preload"]',
      'link[rel="modulepreload"]',
      'link[rel="prefetch"]',
      'link[rel="dns-prefetch"]',
      'link[rel="preconnect"]'
    ];
    for (const node of clonedRoot.querySelectorAll(dangerousSelectors.join(','))) {
      node.remove();
    }

    // Neutralize inline event handlers (onload, onerror, oncopy, onselectstart, oncontextmenu)
    // Especially important for sites like CSDN/360doc that block right-click, text selection, or Ctrl+C!
    for (const el of clonedRoot.querySelectorAll('*')) {
      el.removeAttribute('data-wy-uid');
      if (el.attributes) {
        const toRemove = [];
        for (let i = 0; i < el.attributes.length; i++) {
          const attrName = el.attributes[i].name.toLowerCase();
          if (attrName.startsWith('on')) {
            toRemove.push(el.attributes[i].name);
          }
        }
        for (const attr of toRemove) {
          el.removeAttribute(attr);
        }
      }
    }

    // 8. Resolve all <a href> relative links to absolute URLs (preserving intra-page #anchors)
    for (const a of clonedRoot.querySelectorAll('a[href]')) {
      const rawHref = a.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
        continue;
      }
      if (rawHref.trim().toLowerCase().startsWith('javascript:')) {
        a.removeAttribute('href');
        continue;
      }
      a.setAttribute('href', Utils.resolveUrl(rawHref, pageUrl));
    }

    // 9. Inject UTF-8 charset, provenance meta, and 100% text-selectability & copyability CSS guarantee
    let head = clonedRoot.querySelector('head');
    if (!head) {
      head = ownerDoc.createElement('head');
      clonedRoot.insertBefore(head, clonedRoot.firstChild);
    }

    for (const oldCharset of head.querySelectorAll('meta[charset], meta[http-equiv="Content-Type"]')) {
      oldCharset.remove();
    }
    const charsetMeta = ownerDoc.createElement('meta');
    charsetMeta.setAttribute('charset', 'utf-8');
    head.insertBefore(charsetMeta, head.firstChild);

    const sourceMeta = ownerDoc.createElement('meta');
    sourceMeta.setAttribute('name', 'wy-archive-source-url');
    sourceMeta.setAttribute('content', pageUrl || '');
    head.appendChild(sourceMeta);

    const savedAtMeta = ownerDoc.createElement('meta');
    savedAtMeta.setAttribute('name', 'wy-archive-saved-at');
    savedAtMeta.setAttribute('content', metadata.savedAtISO || Utils.formatLocalISO());
    head.appendChild(savedAtMeta);

    const unlockStyle = ownerDoc.createElement('style');
    unlockStyle.setAttribute('data-wy-archive-guard', 'true');
    unlockStyle.textContent = [
      '/* WY-Archive: Ensure full offline readability and 100% selectable/copyable text */',
      'html, body, article, main, section, div, p, span, a, pre, code, blockquote, li, td, th, h1, h2, h3, h4, h5, h6 {',
      '  -webkit-user-select: text !important;',
      '  -moz-user-select: text !important;',
      '  -ms-user-select: text !important;',
      '  user-select: text !important;',
      '}'
    ].join('\n');
    head.appendChild(unlockStyle);

    const commentHeader = `<!--\n  Archived by WY-Archive (V0.1)\n  Source: ${String(pageUrl || '').replace(/-->/g, '')}\n  Saved: ${metadata.savedAtISO || Utils.formatLocalISO()}\n-->`;
    return `<!DOCTYPE html>\n${commentHeader}\n${clonedRoot.outerHTML}`;
  }

  const api = {
    extractCssUrls,
    rewriteCssUrls,
    inspectLiveDocument,
    finalizeSnapshotHtml
  };

  WYArchive.HtmlSerializer = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
