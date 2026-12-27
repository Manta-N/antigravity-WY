(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});

  const WINDOWS_RESERVED_NAMES = new Set([
    'CON', 'PRN', 'AUX', 'NUL',
    'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
    'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
  ]);

  const MIME_TO_EXT = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico'
  };

  function sanitizeFileName(input, fallback = '未命名网页', maxLength = 58) {
    let cleaned = String(input || '')
      .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, '');

    if (!cleaned) {
      cleaned = fallback;
    }

    const chars = Array.from(cleaned);
    if (chars.length > maxLength) {
      cleaned = chars.slice(0, maxLength).join('').trim().replace(/[.\s]+$/g, '');
    }

    const baseUpper = cleaned.split('.')[0].toUpperCase();
    if (WINDOWS_RESERVED_NAMES.has(baseUpper)) {
      cleaned = `_${cleaned}`;
    }

    return cleaned || fallback;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatLocalDate(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function formatLocalDateTimeHuman(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    return `${formatLocalDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatLocalISO(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const tzOffsetMin = -d.getTimezoneOffset();
    const sign = tzOffsetMin >= 0 ? '+' : '-';
    const absMin = Math.abs(tzOffsetMin);
    const hh = pad2(Math.floor(absMin / 60));
    const mm = pad2(absMin % 60);
    return (
      `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` +
      `T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}${sign}${hh}:${mm}`
    );
  }

  function resolveUrl(rawUrl, baseUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (
      trimmed.startsWith('data:') ||
      trimmed.startsWith('blob:') ||
      trimmed.startsWith('javascript:') ||
      trimmed.startsWith('mailto:') ||
      trimmed.startsWith('tel:') ||
      trimmed.startsWith('#')
    ) {
      return trimmed;
    }
    try {
      return new URL(trimmed, baseUrl || undefined).href;
    } catch (_err) {
      return trimmed;
    }
  }

  function isFetchableHttpUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\//i.test(url.trim());
  }

  function isPlaceholderImageSrc(src) {
    if (!src || typeof src !== 'string') return true;
    const s = src.trim();
    if (!s || s === 'about:blank') return true;
    if (s.startsWith('data:image/svg+xml') && (s.length < 450 || /1px|viewBox=["']0 0 1 1["']/i.test(decodeURIComponent(s)))) {
      return true;
    }
    if (s.startsWith('data:image/gif;base64,R0lGODlhAQAB')) {
      return true;
    }
    return false;
  }

  function parseSrcsetHighestRes(srcset, baseUrl) {
    if (!srcset || typeof srcset !== 'string') return '';
    const candidates = [];
    // Split srcset entries safely (handles commas inside query strings when followed by space)
    const parts = srcset.split(/,\s+(?=\S)/);
    for (const part of parts) {
      const tokens = part.trim().split(/\s+/);
      if (!tokens[0]) continue;
      const url = resolveUrl(tokens[0], baseUrl);
      let score = 1;
      if (tokens[1]) {
        const desc = tokens[1].toLowerCase();
        if (desc.endsWith('w')) {
          score = parseFloat(desc) || 1;
        } else if (desc.endsWith('x')) {
          score = (parseFloat(desc) || 1) * 1000;
        }
      }
      candidates.push({ url, score });
    }
    if (!candidates.length) return '';
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].url;
  }

  function inferExtensionFromMimeOrUrl(mimeType, url) {
    if (mimeType) {
      const cleanMime = String(mimeType).split(';')[0].trim().toLowerCase();
      if (MIME_TO_EXT[cleanMime]) {
        return MIME_TO_EXT[cleanMime];
      }
    }
    if (url && typeof url === 'string') {
      // WeChat uses wx_fmt=png / wx_fmt=jpeg / tp=webp
      const wxFmtMatch = url.match(/[?&]wx_fmt=([a-zA-Z0-9]+)/i);
      if (wxFmtMatch) {
        const fmt = wxFmtMatch[1].toLowerCase();
        return fmt === 'jpeg' ? 'jpg' : fmt;
      }
      try {
        const pathname = new URL(url).pathname;
        const extMatch = pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
        if (extMatch) {
          const ext = extMatch[1].toLowerCase();
          if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico'].includes(ext)) {
            return ext === 'jpeg' ? 'jpg' : ext;
          }
        }
      } catch (_err) {
        // ignore invalid URL
      }
    }
    return 'png';
  }

  function escapeYamlScalar(value) {
    const str = String(value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Always double-quote strings in YAML frontmatter for strict Obsidian & parser safety
    const escaped = str
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t');
    return `"${escaped}"`;
  }

  function normalizeTags(tags) {
    if (!tags) return [];
    const rawList = Array.isArray(tags)
      ? tags
      : String(tags).split(/[,，;；\n]+/);
    const seen = new Set();
    const result = [];
    for (const item of rawList) {
      const cleaned = String(item || '')
        .trim()
        .replace(/^#+/, '')
        .replace(/\s+/g, '-');
      if (cleaned && !seen.has(cleaned.toLowerCase())) {
        seen.add(cleaned.toLowerCase());
        result.push(cleaned);
      }
    }
    return result;
  }

  function buildYamlFrontmatter(meta) {
    const tags = normalizeTags(meta.tags);
    const lines = [
      '---',
      `title: ${escapeYamlScalar(meta.title || '未命名网页')}`,
      `source_url: ${escapeYamlScalar(meta.url || '')}`,
      `domain: ${escapeYamlScalar(meta.domain || '')}`,
      `site_name: ${escapeYamlScalar(meta.siteName || '')}`,
      `author: ${escapeYamlScalar(meta.author || '')}`,
      `published_at: ${escapeYamlScalar(meta.publishedAt || '')}`,
      `saved_at: ${escapeYamlScalar(meta.savedAtISO || formatLocalISO())}`
    ];

    if (tags.length > 0) {
      lines.push('tags:');
      for (const tag of tags) {
        lines.push(`  - ${escapeYamlScalar(tag)}`);
      }
    } else {
      lines.push('tags: []');
    }

    lines.push(`note: ${escapeYamlScalar(meta.note || '')}`);
    lines.push(`snapshot_file: ${escapeYamlScalar(meta.snapshotRelativePath || '')}`);
    lines.push(`image_count: ${Number(meta.imageCount || 0)}`);
    lines.push(`word_count: ${Number(meta.wordCount || 0)}`);
    lines.push('---');
    return lines.join('\n');
  }

  function countReadableWords(text) {
    if (!text) return 0;
    const clean = String(text)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    const cjkMatches = clean.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || [];
    const latinWords = clean
      .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return cjkMatches.length + latinWords.length;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, sub);
    }
    if (typeof btoa === 'function') {
      return btoa(binary);
    }
    return Buffer.from(bytes).toString('base64');
  }

  function base64ToUint8Array(base64) {
    if (typeof atob === 'function') {
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }

  const api = {
    sanitizeFileName,
    formatLocalDate,
    formatLocalDateTimeHuman,
    formatLocalISO,
    resolveUrl,
    isFetchableHttpUrl,
    isPlaceholderImageSrc,
    parseSrcsetHighestRes,
    inferExtensionFromMimeOrUrl,
    escapeYamlScalar,
    normalizeTags,
    buildYamlFrontmatter,
    countReadableWords,
    arrayBufferToBase64,
    base64ToUint8Array
  };

  WYArchive.Utils = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
