(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});
  const Utils = WYArchive.Utils || (typeof require === 'function' ? require('./utils.js') : {});
  const SiteAdapters = WYArchive.SiteAdapters || (typeof require === 'function' ? require('./site-adapters.js') : {});

  const BLOCK_TAGS = new Set([
    'address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'dd', 'div', 'dl', 'dt',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'header', 'hgroup', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul'
  ]);

  const KNOWN_LANG_ALIASES = {
    js: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    rb: 'ruby',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    console: 'bash',
    yml: 'yaml',
    md: 'markdown',
    c: 'c',
    'c++': 'cpp',
    cpp: 'cpp',
    cs: 'csharp',
    csharp: 'csharp',
    golang: 'go'
  };

  function detectCodeLanguage(el) {
    const nodes = [el, el.querySelector && el.querySelector('code'), el.parentElement].filter(Boolean);
    for (const node of nodes) {
      const dataLang = node.getAttribute && (node.getAttribute('data-lang') || node.getAttribute('lang'));
      if (dataLang && /^[a-zA-Z0-9+#_-]{1,20}$/.test(dataLang.trim())) {
        const clean = dataLang.trim().toLowerCase();
        return KNOWN_LANG_ALIASES[clean] || clean;
      }
      const cls = (node.className && typeof node.className === 'string') ? node.className : '';
      if (!cls) continue;
      const match =
        cls.match(/(?:language-|lang-|highlight-source-|prism-|brush:\s*)([a-zA-Z0-9+#_-]+)/i) ||
        cls.match(/\b(python|javascript|typescript|java|rust|go|golang|cpp|csharp|bash|shell|sql|json|yaml|html|css|swift|kotlin)\b/i);
      if (match && match[1]) {
        const clean = match[1].toLowerCase();
        return KNOWN_LANG_ALIASES[clean] || clean;
      }
    }
    return '';
  }

  function extractCleanCodeText(preOrTableEl) {
    const clone = preOrTableEl.cloneNode(true);
    // Strip line-number gutters used by CSDN, GitHub, WeChat, Highlight.js, Prism
    const gutterSelectors = [
      '.pre-numbering',
      '.hljs-ln-numbers',
      '.line-numbers-rows',
      '.code-snippet__line-index',
      'td.blob-num',
      'td.hljs-ln-numbers',
      'td.gutter',
      '.hljs-button',
      'button',
      '.copy-code-btn'
    ];
    for (const g of clone.querySelectorAll(gutterSelectors.join(','))) {
      g.remove();
    }

    // If table-based code block (e.g. GitHub table.highlight or Highlight.js table.hljs-ln)
    const codeCells = clone.querySelectorAll('td.blob-code-inner, td.blob-code, td.hljs-ln-code, td.code');
    if (codeCells.length > 0) {
      return Array.from(codeCells)
        .map((cell) => (cell.textContent || '').replace(/\r?\n$/, ''))
        .join('\n')
        .replace(/\u00a0/g, ' ')
        .trimEnd();
    }

    // Replace <br> inside code blocks with actual newlines
    for (const br of clone.querySelectorAll('br')) {
      br.replaceWith('\n');
    }

    // WeChat code snippets sometimes wrap each line in <code>...</code> inside <pre>
    const directLineCodes = Array.from(clone.children || []).filter(
      (ch) => ch.tagName && ch.tagName.toLowerCase() === 'code'
    );
    if (directLineCodes.length > 1) {
      return directLineCodes
        .map((c) => (c.textContent || '').replace(/\r?\n/g, ''))
        .join('\n')
        .replace(/\u00a0/g, ' ')
        .trimEnd();
    }

    return (clone.textContent || '').replace(/\u00a0/g, ' ').replace(/^\n+/, '').trimEnd();
  }

  function isCodeLayoutTable(tableEl) {
    if (!tableEl) return false;
    const cls = `${tableEl.className || ''} ${tableEl.parentElement?.className || ''}`.toLowerCase();
    if (/\b(highlight|hljs-ln|syntaxhighlighter|code-table|rouge-table)\b/.test(cls)) {
      return true;
    }
    if (tableEl.querySelector('td.blob-code, td.hljs-ln-code, td.gutter + td.code')) {
      return true;
    }
    return false;
  }

  function extractMathTex(el) {
    if (!el || !el.tagName) return null;
    const tag = el.tagName.toLowerCase();

    // Zhihu / Lark / CSDN data-tex or data-formula
    if (el.hasAttribute && (el.hasAttribute('data-tex') || el.hasAttribute('data-formula'))) {
      const tex = (el.getAttribute('data-tex') || el.getAttribute('data-formula') || '').trim();
      if (tex) {
        const isDisplay =
          el.classList.contains('katex-display') ||
          el.getAttribute('data-display') === 'true' ||
          tag === 'div';
        return { tex, display: isDisplay };
      }
    }

    // Zhihu formula image: <img class="ztext-math" eeimg="1" alt="E=mc^2">
    if (tag === 'img' && (el.classList.contains('ztext-math') || el.getAttribute('eeimg') === '1')) {
      const tex = (el.getAttribute('alt') || '').trim();
      if (tex) return { tex, display: false };
    }

    // KaTeX / MathML <annotation encoding="application/x-tex">
    if (
      tag === 'math' ||
      el.classList?.contains('katex-display') ||
      el.classList?.contains('katex') ||
      el.classList?.contains('MathJax_Display') ||
      el.classList?.contains('MathJax')
    ) {
      const annotation =
        (tag === 'math' ? el : null)?.querySelector?.('annotation[encoding="application/x-tex"]') ||
        el.querySelector?.('annotation[encoding="application/x-tex"]');
      if (annotation && annotation.textContent.trim()) {
        const isDisplay =
          el.classList?.contains('katex-display') ||
          el.classList?.contains('MathJax_Display') ||
          el.getAttribute?.('display') === 'block';
        return { tex: annotation.textContent.trim(), display: isDisplay };
      }
    }

    return null;
  }

  function escapeMarkdownInlineText(text) {
    return String(text || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
  }

  function extractAndConvertMarkdown(doc, pageUrl, resourceMap, metadata) {
    const contentRoot = SiteAdapters.extractMainContentRoot(doc, pageUrl, {
      id: metadata && metadata.profileId
    });

    const assetBySourceUrl = new Map();
    const usedAssets = [];
    let assetIndex = 1;

    function registerImageAsset(sourceUrl) {
      if (!sourceUrl) return null;
      if (assetBySourceUrl.has(sourceUrl)) {
        return assetBySourceUrl.get(sourceUrl);
      }

      const resEntry = resourceMap ? resourceMap.get(sourceUrl) : null;
      if (resEntry && resEntry.base64Data) {
        const ext = Utils.inferExtensionFromMimeOrUrl(resEntry.mimeType, sourceUrl);
        const fileName = `img-${String(assetIndex++).padStart(2, '0')}.${ext}`;
        const relativePath = `./assets/${fileName}`;
        const assetRecord = {
          fileName,
          relativePath,
          sourceUrl,
          mimeType: resEntry.mimeType || 'image/png',
          base64Data: resEntry.base64Data
        };
        assetBySourceUrl.set(sourceUrl, assetRecord);
        usedAssets.push(assetRecord);
        return assetRecord;
      }

      return null;
    }

    function convertChildrenInline(parent) {
      let out = '';
      for (const child of parent.childNodes) {
        out += convertNode(child, { inline: true, listDepth: 0 });
      }
      return out;
    }

    function convertTable(tableEl) {
      if (isCodeLayoutTable(tableEl)) {
        const lang = detectCodeLanguage(tableEl);
        const code = extractCleanCodeText(tableEl);
        if (!code) return '';
        const fence = code.includes('```') ? '````' : '```';
        return `\n\n${fence}${lang}\n${code}\n${fence}\n\n`;
      }

      const rows = Array.from(tableEl.querySelectorAll('tr'));
      if (rows.length === 0) return '';

      const matrix = [];
      let maxCols = 0;
      for (const tr of rows) {
        const cells = Array.from(tr.children).filter((c) => {
          const t = c.tagName && c.tagName.toLowerCase();
          return t === 'th' || t === 'td';
        });
        if (cells.length === 0) continue;
        const rowValues = cells.map((cell) => {
          const raw = convertChildrenInline(cell)
            .replace(/\r?\n+/g, '<br>')
            .replace(/\|/g, '\\|')
            .replace(/\s+/g, ' ')
            .trim();
          return raw;
        });
        if (rowValues.length > maxCols) maxCols = rowValues.length;
        matrix.push(rowValues);
      }

      if (matrix.length === 0 || maxCols === 0) return '';

      for (const row of matrix) {
        while (row.length < maxCols) row.push('');
      }

      const header = `| ${matrix[0].join(' | ')} |`;
      const divider = `| ${new Array(maxCols).fill('---').join(' | ')} |`;
      const bodyLines = matrix.slice(1).map((r) => `| ${r.join(' | ')} |`);
      return `\n\n${[header, divider, ...bodyLines].join('\n')}\n\n`;
    }

    function convertList(listEl, listDepth) {
      const ordered = listEl.tagName.toLowerCase() === 'ol';
      const startAttr = parseInt(listEl.getAttribute('start') || '1', 10);
      let index = Number.isNaN(startAttr) ? 1 : startAttr;
      const lines = [];
      const indent = '  '.repeat(listDepth);

      for (const child of listEl.children) {
        if (!child.tagName || child.tagName.toLowerCase() !== 'li') continue;

        // Check for GitHub task list checkbox
        let taskPrefix = '';
        const firstInput = child.querySelector(':scope > input[type="checkbox"]');
        if (firstInput) {
          taskPrefix = firstInput.checked || firstInput.hasAttribute('checked') ? '[x] ' : '[ ] ';
        }

        const inlineParts = [];
        const nestedBlocks = [];
        for (const liChild of child.childNodes) {
          if (liChild === firstInput) continue;
          const childTag = liChild.tagName ? liChild.tagName.toLowerCase() : '';
          if (childTag === 'ul' || childTag === 'ol') {
            nestedBlocks.push(convertList(liChild, listDepth + 1).trimEnd());
          } else if (childTag === 'pre') {
            nestedBlocks.push(
              convertNode(liChild, { inline: false, listDepth: listDepth + 1 })
                .trim()
                .split('\n')
                .map((l) => `${indent}  ${l}`)
                .join('\n')
            );
          } else {
            inlineParts.push(convertNode(liChild, { inline: true, listDepth: listDepth + 1 }));
          }
        }

        const itemText = inlineParts.join('').replace(/\s+/g, ' ').trim();
        const bullet = ordered ? `${index++}. ` : '- ';
        if (itemText || taskPrefix) {
          lines.push(`${indent}${bullet}${taskPrefix}${itemText}`);
        }
        for (const nested of nestedBlocks) {
          if (nested.trim()) {
            lines.push(nested.replace(/^\n+/, ''));
          }
        }
      }

      return listDepth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}`;
    }

    function convertNode(node, ctx) {
      if (!node) return '';

      // Text node
      if (node.nodeType === 3) {
        const val = node.nodeValue || '';
        if (!val.trim()) {
          return val.includes(' ') || val.includes('\n') ? ' ' : '';
        }
        return escapeMarkdownInlineText(val);
      }

      // Element node
      if (node.nodeType !== 1) return '';

      const tag = node.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'template', 'wy-archive-host', 'button', 'svg'].includes(tag)) {
        return '';
      }
      if (node.getAttribute('aria-hidden') === 'true' && !node.querySelector('img')) {
        // Skip decorative anchor icons unless it's a math span
        if (!extractMathTex(node)) {
          return '';
        }
      }

      // Math formula check first (KaTeX, MathJax, Zhihu data-tex)
      const mathInfo = extractMathTex(node);
      if (mathInfo) {
        return mathInfo.display ? `\n\n$$\n${mathInfo.tex}\n$$\n\n` : `$${mathInfo.tex}$`;
      }

      // WeChat code block wrapper (.code-snippet__fix)
      if (node.classList && node.classList.contains('code-snippet__fix')) {
        const pre = node.querySelector('pre') || node;
        const lang = detectCodeLanguage(pre) || detectCodeLanguage(node);
        const code = extractCleanCodeText(pre);
        if (!code) return '';
        const fence = code.includes('```') ? '````' : '```';
        return `\n\n${fence}${lang}\n${code}\n${fence}\n\n`;
      }

      switch (tag) {
        case 'br':
          return ctx.inline ? '  \n' : '\n';

        case 'hr':
          return '\n\n---\n\n';

        case 'h1':
        case 'h2':
        case 'h3':
        case 'h4':
        case 'h5':
        case 'h6': {
          const level = parseInt(tag[1], 10);
          // Strip permalink anchor icons inside headings
          const clone = node.cloneNode(true);
          for (const anchor of clone.querySelectorAll('a.anchor, a.headerlink, .octicon-link')) {
            anchor.remove();
          }
          const headingText = (clone.textContent || '').replace(/\s+/g, ' ').trim();
          if (!headingText) return '';
          // Avoid repeating exact document title as a duplicate H1 right under our header H1
          if (level === 1 && metadata && headingText === (metadata.title || '').trim()) {
            return '';
          }
          return `\n\n${'#'.repeat(level)} ${headingText}\n\n`;
        }

        case 'p': {
          const inner = convertChildrenInline(node).trim();
          return inner ? `\n\n${inner}\n\n` : '';
        }

        case 'strong':
        case 'b': {
          const inner = convertChildrenInline(node).trim();
          return inner ? `**${inner}**` : '';
        }

        case 'em':
        case 'i': {
          const inner = convertChildrenInline(node).trim();
          return inner ? `*${inner}*` : '';
        }

        case 'del':
        case 's': {
          const inner = convertChildrenInline(node).trim();
          return inner ? `~~${inner}~~` : '';
        }

        case 'mark': {
          const inner = convertChildrenInline(node).trim();
          return inner ? `==${inner}==` : '';
        }

        case 'code': {
          if (node.parentElement && node.parentElement.tagName.toLowerCase() === 'pre') {
            return node.textContent || '';
          }
          const rawCode = (node.textContent || '').replace(/\r?\n/g, ' ').trim();
          if (!rawCode) return '';
          const backticks = rawCode.includes('`') ? '``' : '`';
          const pad = rawCode.startsWith('`') || rawCode.endsWith('`') ? ' ' : '';
          return `${backticks}${pad}${rawCode}${pad}${backticks}`;
        }

        case 'pre': {
          const lang = detectCodeLanguage(node);
          const code = extractCleanCodeText(node);
          if (!code) return '';
          const fence = code.includes('```') ? '````' : '```';
          return `\n\n${fence}${lang}\n${code}\n${fence}\n\n`;
        }

        case 'blockquote': {
          const inner = convertChildrenBlock(node).trim();
          if (!inner) return '';
          const quoted = inner
            .split('\n')
            .map((line) => (line.trim() ? `> ${line}` : '>'))
            .join('\n');
          return `\n\n${quoted}\n\n`;
        }

        case 'ul':
        case 'ol':
          return convertList(node, ctx.listDepth || 0);

        case 'table':
          return convertTable(node);

        case 'a': {
          const rawHref = node.getAttribute('href') || '';
          const text = convertChildrenInline(node).replace(/\s+/g, ' ').trim();
          if (!rawHref || rawHref.startsWith('javascript:') || rawHref === '#') {
            return text;
          }
          const absUrl = Utils.resolveUrl(rawHref, pageUrl);
          // If the link strictly wraps an image, return image linked or standalone image
          if (!text) return '';
          if (text.startsWith('![') && text.endsWith(')')) {
            return text;
          }
          return `[${text}](${absUrl})`;
        }

        case 'img': {
          const bestUrl = SiteAdapters.resolveBestImageUrl(node, pageUrl);
          if (!bestUrl) return '';
          const alt = (node.getAttribute('alt') || '')
            .replace(/[\r\n\[\]]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim() || '图片';

          const asset = registerImageAsset(bestUrl);
          if (asset) {
            return ctx.inline
              ? `![${alt}](${asset.relativePath})`
              : `\n\n![${alt}](${asset.relativePath})\n\n`;
          }
          // Never dump raw base64 data URIs into Obsidian / AI Agent Markdown
          if (bestUrl.startsWith('data:')) {
            return '';
          }
          return ctx.inline ? `![${alt}](${bestUrl})` : `\n\n![${alt}](${bestUrl})\n\n`;
        }

        case 'video': {
          const src =
            node.getAttribute('src') ||
            node.querySelector('source[src]')?.getAttribute('src') ||
            '';
          const absSrc = src && !src.startsWith('blob:') ? Utils.resolveUrl(src, pageUrl) : '';
          if (absSrc) {
            return `\n\n> [视频资源：点击查看原视频](${absSrc})\n\n`;
          }
          return '';
        }

        case 'figure': {
          const figInner = convertChildrenBlock(node).trim();
          return figInner ? `\n\n${figInner}\n\n` : '';
        }

        case 'figcaption': {
          const cap = convertChildrenInline(node).trim();
          return cap ? `\n*${cap}*\n` : '';
        }

        default: {
          if (BLOCK_TAGS.has(tag) && !ctx.inline) {
            const inner = convertChildrenBlock(node);
            return inner ? `\n\n${inner.trim()}\n\n` : '';
          }
          return convertChildrenInline(node);
        }
      }
    }

    function convertChildrenBlock(parent) {
      let out = '';
      for (const child of parent.childNodes) {
        const childTag = child.tagName ? child.tagName.toLowerCase() : '';
        const isBlock = child.nodeType === 1 && (BLOCK_TAGS.has(childTag) || childTag === 'img');
        out += convertNode(child, { inline: !isBlock, listDepth: 0 });
      }
      return out;
    }

    let bodyMarkdown = '';
    if (contentRoot) {
      bodyMarkdown = convertChildrenBlock(contentRoot);
    }

    // Normalize whitespace: maximum 2 consecutive blank lines, clean trailing spaces
    bodyMarkdown = bodyMarkdown
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return {
      bodyMarkdown,
      usedAssets,
      wordCount: Utils.countReadableWords(bodyMarkdown)
    };
  }

  function composeFullMarkdownDocument(bodyMarkdown, metadata) {
    const title = (metadata.title || '未命名网页').trim();
    const savedHuman = metadata.savedAtHuman || Utils.formatLocalDateTimeHuman(metadata.savedAtISO || new Date());
    const frontmatter = Utils.buildYamlFrontmatter({
      ...metadata,
      title,
      wordCount: metadata.wordCount ?? Utils.countReadableWords(bodyMarkdown)
    });

    const calloutLines = [
      '> [!info] 网页永久归档信息',
      `> - **原网页链接**：[${metadata.siteName || metadata.domain || '访问原网页'}](${metadata.url || ''})`
    ];
    if (metadata.snapshotRelativePath) {
      calloutLines.push(
        `> - **离线原貌快照**：[点击打开原貌网页 (${metadata.snapshotFileName || 'snapshot.html'})](${metadata.snapshotRelativePath})`
      );
    }
    if (metadata.author) {
      calloutLines.push(`> - **作者 / 来源**：${metadata.author}`);
    }
    calloutLines.push(`> - **封存时间**：${savedHuman}`);
    if (metadata.note && metadata.note.trim()) {
      const singleLineNote = metadata.note.trim().replace(/\r?\n+/g, ' / ');
      calloutLines.push(`> - **个人备注**：${singleLineNote}`);
    }

    return [
      frontmatter,
      '',
      `# ${title}`,
      '',
      calloutLines.join('\n'),
      '',
      '---',
      '',
      bodyMarkdown || '*(此页面未提取到独立正文，请打开上方离线原貌快照查看完整画面)*',
      ''
    ].join('\n');
  }

  const api = {
    detectCodeLanguage,
    extractCleanCodeText,
    extractAndConvertMarkdown,
    composeFullMarkdownDocument
  };

  WYArchive.MarkdownConverter = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
