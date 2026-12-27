(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});
  const Utils = WYArchive.Utils || (typeof require === 'function' ? require('./utils.js') : {});

  const SITE_PROFILES = {
    weixin: {
      id: 'weixin',
      siteName: '微信公众号',
      suggestedTags: ['微信文章', '公众号'],
      match: (host) => host === 'mp.weixin.qq.com'
    },
    zhihu: {
      id: 'zhihu',
      siteName: '知乎',
      suggestedTags: ['知乎', '深度讨论'],
      match: (host) => host === 'zhihu.com' || host.endsWith('.zhihu.com')
    },
    xiaohongshu: {
      id: 'xiaohongshu',
      siteName: '小红书',
      suggestedTags: ['小红书', '图文笔记'],
      match: (host) => host === 'xiaohongshu.com' || host.endsWith('.xiaohongshu.com')
    },
    weibo: {
      id: 'weibo',
      siteName: '微博',
      suggestedTags: ['微博', '社交媒体'],
      match: (host) => host === 'weibo.com' || host.endsWith('.weibo.com') || host === 'weibo.cn' || host.endsWith('.weibo.cn')
    },
    csdn: {
      id: 'csdn',
      siteName: 'CSDN',
      suggestedTags: ['CSDN', '技术教程'],
      match: (host) => host === 'csdn.net' || host.endsWith('.csdn.net')
    },
    github: {
      id: 'github',
      siteName: 'GitHub',
      suggestedTags: ['GitHub', '开源代码'],
      match: (host) => host === 'github.com' || host.endsWith('.github.com')
    },
    academic: {
      id: 'academic',
      siteName: '学术与技术资料',
      suggestedTags: ['学术资料', '论文笔记'],
      match: (host, doc) =>
        host.endsWith('arxiv.org') ||
        host.endsWith('scholar.google.com') ||
        host.endsWith('ieee.org') ||
        host.endsWith('acm.org') ||
        host.endsWith('nature.com') ||
        Boolean(doc && doc.querySelector('meta[name="citation_title"], .katex, .MathJax, math'))
    }
  };

  function detectSiteProfile(url, doc) {
    let host = '';
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch (_err) {
      host = '';
    }

    for (const key of ['weixin', 'zhihu', 'xiaohongshu', 'weibo', 'csdn', 'github', 'academic']) {
      const profile = SITE_PROFILES[key];
      if (profile.match(host, doc)) {
        return {
          id: profile.id,
          domain: host,
          siteName: profile.siteName,
          suggestedTags: [...profile.suggestedTags]
        };
      }
    }

    const ogSite = getMetaContent(doc, 'meta[property="og:site_name"]');
    return {
      id: 'generic',
      domain: host,
      siteName: ogSite || host || '网页归档',
      suggestedTags: ['资料归档', '阅读笔记']
    };
  }

  function getMetaContent(doc, selector) {
    if (!doc) return '';
    const el = doc.querySelector(selector);
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function getText(doc, selector) {
    if (!doc) return '';
    const el = doc.querySelector(selector);
    return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  function cleanPlatformTitleSuffix(rawTitle) {
    if (!rawTitle) return '';
    return String(rawTitle)
      .replace(/\s*[-_—|｜]\s*(知乎|知乎专栏|CSDN博客|CSDN|小红书|微博|微信公众号|GitHub)\s*$/i, '')
      .replace(/^\(\d+\s*条消息\)\s*/, '')
      .replace(/^\(\d+\s*封私信\s*\/?\s*\d*\s*条消息\)\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractMetadata(doc, url) {
    const profile = detectSiteProfile(url, doc);
    let title = '';
    let author = '';
    let publishedAt = '';

    if (profile.id === 'weixin') {
      title = getText(doc, '#activity-name') || getMetaContent(doc, 'meta[property="og:title"]');
      author =
        getText(doc, '#js_author_name') ||
        getText(doc, '#js_name') ||
        getMetaContent(doc, 'meta[name="author"]');
      publishedAt = getText(doc, '#publish_time');
    } else if (profile.id === 'zhihu') {
      title =
        getText(doc, 'h1.Post-Title') ||
        getText(doc, 'h1.QuestionHeader-title') ||
        getMetaContent(doc, 'meta[property="og:title"]');
      author =
        getText(doc, '.AuthorInfo-head .UserLink-link') ||
        getMetaContent(doc, 'meta[name="author"]');
      publishedAt =
        getText(doc, '.ContentItem-time') ||
        getMetaContent(doc, 'meta[property="article:published_time"]');
    } else if (profile.id === 'xiaohongshu') {
      title =
        getText(doc, '#detail-title') ||
        getMetaContent(doc, 'meta[property="og:title"]') ||
        getText(doc, '#detail-desc').slice(0, 36);
      author =
        getText(doc, '.author-container .username') ||
        getText(doc, '.author-wrapper .name') ||
        getText(doc, '.username');
      publishedAt = getText(doc, '.bottom-container .date') || getText(doc, '.date');
    } else if (profile.id === 'weibo') {
      author =
        getText(doc, '[class*="head_name"]') ||
        getText(doc, '.woo-box-flex a[class*="name"]') ||
        '微博博主';
      const wbBody = getText(doc, '[class*="detail_wbtext"], [node-type="feed_list_content"]');
      title = wbBody ? `${author}：${wbBody.slice(0, 36)}` : getMetaContent(doc, 'meta[property="og:title"]');
      publishedAt = getText(doc, '[class*="head-info_time"]');
    } else if (profile.id === 'csdn') {
      title = getText(doc, '#articleContentId') || getText(doc, 'h1.title-article');
      author = getText(doc, '.follow-nickName') || getMetaContent(doc, 'meta[name="author"]');
      publishedAt = getText(doc, '.bar-content .time');
    } else if (profile.id === 'github') {
      title =
        getText(doc, '.gh-header-title .js-issue-title') ||
        getText(doc, 'article.markdown-body h1') ||
        cleanPlatformTitleSuffix(doc.title);
      author =
        getText(doc, '[rel="author"]') ||
        getMetaContent(doc, 'meta[name="octolytics-dimension-repository_network_root_nwo"]');
      const timeEl = doc.querySelector('relative-time[datetime], time[datetime]');
      publishedAt = timeEl ? (timeEl.getAttribute('datetime') || '') : '';
    }

    if (!title) {
      title =
        getMetaContent(doc, 'meta[name="citation_title"]') ||
        getMetaContent(doc, 'meta[property="og:title"]') ||
        getText(doc, 'article h1, main h1, h1') ||
        (doc && doc.title) ||
        '未命名网页';
    }
    title = cleanPlatformTitleSuffix(title) || '未命名网页';

    if (!author) {
      author =
        getMetaContent(doc, 'meta[name="citation_author"]') ||
        getMetaContent(doc, 'meta[name="author"]') ||
        getMetaContent(doc, 'meta[property="article:author"]') ||
        getText(doc, '[rel="author"], .author-name, [itemprop="author"]');
    }

    if (!publishedAt) {
      const timeNode = doc && doc.querySelector('time[datetime]');
      publishedAt =
        getMetaContent(doc, 'meta[name="citation_publication_date"]') ||
        getMetaContent(doc, 'meta[property="article:published_time"]') ||
        (timeNode ? timeNode.getAttribute('datetime') || timeNode.textContent.trim() : '');
    }

    return {
      title,
      author: (author || '').trim(),
      publishedAt: (publishedAt || '').trim(),
      url,
      domain: profile.domain,
      siteName: profile.siteName,
      profileId: profile.id,
      suggestedTags: profile.suggestedTags
    };
  }

  function resolveBestImageUrl(imgEl, baseUrl) {
    if (!imgEl) return '';
    // Priority 1: high-res lazy attributes used by WeChat, Zhihu, CSDN, Xiaohongshu, Medium, etc.
    const lazyAttrs = [
      'data-original',
      'data-actualsrc',
      'data-src',
      'data-lazy-src',
      'data-lazyload',
      'data-url',
      'data-echo',
      'data-hi-res-src'
    ];
    for (const attr of lazyAttrs) {
      const val = imgEl.getAttribute(attr);
      if (val && !Utils.isPlaceholderImageSrc(val)) {
        return Utils.resolveUrl(val, baseUrl);
      }
    }

    // Priority 2: highest resolution candidate in data-srcset or srcset
    const dataSrcset = imgEl.getAttribute('data-srcset') || imgEl.getAttribute('srcset');
    if (dataSrcset) {
      const bestFromSet = Utils.parseSrcsetHighestRes(dataSrcset, baseUrl);
      if (bestFromSet && !Utils.isPlaceholderImageSrc(bestFromSet)) {
        return bestFromSet;
      }
    }

    // Priority 3: live currentSrc or src attribute
    const currentSrc = imgEl.currentSrc || imgEl.getAttribute('src') || '';
    if (currentSrc && !Utils.isPlaceholderImageSrc(currentSrc)) {
      return Utils.resolveUrl(currentSrc, baseUrl);
    }

    return '';
  }

  function prepareCloneForSnapshot(clonedRoot, url, profile) {
    if (!clonedRoot) return;
    const pId = (profile && profile.id) || detectSiteProfile(url, clonedRoot).id;

    // Always strip our own floating extension UI host from the saved page
    for (const host of clonedRoot.querySelectorAll('wy-archive-host, #wy-archive-root-host, [data-wy-archive-ignore="true"]')) {
      host.remove();
    }

    if (pId === 'weixin') {
      // WeChat hides #js_content initially with inline style="visibility: hidden;"
      const jsContent = clonedRoot.querySelector('#js_content');
      if (jsContent) {
        jsContent.style.setProperty('visibility', 'visible', 'important');
        jsContent.style.setProperty('opacity', '1', 'important');
      }
      const imgContent = clonedRoot.querySelector('#img-content');
      if (imgContent) {
        imgContent.style.setProperty('visibility', 'visible', 'important');
        imgContent.style.setProperty('opacity', '1', 'important');
      }
    } else if (pId === 'zhihu') {
      // Remove intrusive login overlay modals so archived page is completely readable offline
      for (const modal of clonedRoot.querySelectorAll('.Modal-wrapper, .signFlowModal, .Modal-backdrop')) {
        modal.remove();
      }
      const htmlOrBody = clonedRoot.querySelector('body');
      if (htmlOrBody) {
        htmlOrBody.style.removeProperty('overflow');
      }
    } else if (pId === 'csdn') {
      // Expand CSS-clipped articles and unlock copy restrictions
      const articleContent = clonedRoot.querySelector('#article_content');
      if (articleContent) {
        articleContent.style.setProperty('height', 'auto', 'important');
        articleContent.style.setProperty('max-height', 'none', 'important');
        articleContent.style.setProperty('overflow', 'visible', 'important');
      }
      for (const mask of clonedRoot.querySelectorAll('.hide-article-box, .passport-login-container, .csdn-side-toolbar')) {
        mask.remove();
      }
    } else if (pId === 'xiaohongshu' || pId === 'weibo') {
      for (const modal of clonedRoot.querySelectorAll('.login-container, .login-modal, .reds-modal-mask')) {
        modal.remove();
      }
    }
  }

  function extractMainContentRoot(doc, url, profile) {
    if (!doc) return null;
    const pId = (profile && profile.id) || detectSiteProfile(url, doc).id;

    // 1. WeChat Official Account
    if (pId === 'weixin') {
      const wx = doc.querySelector('#js_content');
      if (wx) return wx.cloneNode(true);
    }

    // 2. Zhihu Column or Question/Answers
    if (pId === 'zhihu') {
      const postRich = doc.querySelector('.Post-RichTextContainer, .Post-RichText');
      if (postRich) return postRich.cloneNode(true);

      const answers = doc.querySelectorAll('.QuestionAnswer-content, .List-item .RichContent-inner');
      if (answers.length > 0) {
        const wrapper = doc.createElement('div');
        const qDetail = doc.querySelector('.QuestionHeader-detail .RichText');
        if (qDetail && qDetail.textContent.trim()) {
          const bq = doc.createElement('blockquote');
          bq.innerHTML = qDetail.innerHTML;
          wrapper.appendChild(bq);
        }
        answers.forEach((ans, idx) => {
          const itemRoot = ans.closest('.ContentItem, .AnswerItem');
          const authorName = itemRoot
            ? (itemRoot.querySelector('.AuthorInfo-head .UserLink-link')?.textContent || `回答 ${idx + 1}`).trim()
            : `回答 ${idx + 1}`;
          const h2 = doc.createElement('h2');
          h2.textContent = `回答：${authorName}`;
          wrapper.appendChild(h2);
          const richInner = ans.querySelector('.RichContent-inner') || ans;
          wrapper.appendChild(richInner.cloneNode(true));
        });
        return wrapper;
      }
    }

    // 3. Xiaohongshu Note (Carousel Images + Description)
    if (pId === 'xiaohongshu') {
      const desc = doc.querySelector('#detail-desc, .note-content');
      const mediaImgs = doc.querySelectorAll(
        '.swiper-slide:not(.swiper-slide-duplicate) img, .note-slider-img, .media-container img'
      );
      if (desc || mediaImgs.length > 0) {
        const wrapper = doc.createElement('div');
        const seenImgUrls = new Set();
        mediaImgs.forEach((img) => {
          const bestUrl = resolveBestImageUrl(img, url);
          if (bestUrl && !seenImgUrls.has(bestUrl)) {
            seenImgUrls.add(bestUrl);
            const p = doc.createElement('p');
            const clonedImg = img.cloneNode(true);
            clonedImg.setAttribute('src', bestUrl);
            p.appendChild(clonedImg);
            wrapper.appendChild(p);
          }
        });
        if (desc) {
          wrapper.appendChild(desc.cloneNode(true));
        }
        return wrapper;
      }
    }

    // 4. Weibo Post (Text + Picture Grid)
    if (pId === 'weibo') {
      const wbText = doc.querySelector('[class*="detail_wbtext"], [node-type="feed_list_content"]');
      if (wbText) {
        const wrapper = doc.createElement('div');
        wrapper.appendChild(wbText.cloneNode(true));
        const postCard = wbText.closest('article, .card-wrap, [class*="Feed_body"]') || doc;
        const pics = postCard.querySelectorAll('[class*="picture"] img, .media-piclist img');
        const seenUrls = new Set();
        pics.forEach((img) => {
          const bestUrl = resolveBestImageUrl(img, url);
          if (bestUrl && !seenUrls.has(bestUrl)) {
            seenUrls.add(bestUrl);
            const p = doc.createElement('p');
            const clonedImg = img.cloneNode(true);
            clonedImg.setAttribute('src', bestUrl);
            p.appendChild(clonedImg);
            wrapper.appendChild(p);
          }
        });
        return wrapper;
      }
    }

    // 5. CSDN Blog
    if (pId === 'csdn') {
      const csdn = doc.querySelector('#content_views, article.baidu_pl');
      if (csdn) return csdn.cloneNode(true);
    }

    // 6. GitHub (Markdown README / Issue / PR / Source File)
    if (pId === 'github') {
      const mdBodies = doc.querySelectorAll('.markdown-body');
      if (mdBodies.length === 1) {
        return mdBodies[0].cloneNode(true);
      }
      if (mdBodies.length > 1) {
        const wrapper = doc.createElement('div');
        mdBodies.forEach((body, idx) => {
          if (idx > 0) {
            wrapper.appendChild(doc.createElement('hr'));
          }
          wrapper.appendChild(body.cloneNode(true));
        });
        return wrapper;
      }
      // GitHub single source code view
      const codeLines = doc.querySelectorAll('.react-code-line-contents, td.blob-code-inner');
      if (codeLines.length > 0) {
        const wrapper = doc.createElement('div');
        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        const extMatch = (url || '').match(/\.([a-zA-Z0-9]+)(?:[?#]|$)/);
        if (extMatch) {
          code.className = `language-${extMatch[1].toLowerCase()}`;
        }
        code.textContent = Array.from(codeLines).map((el) => el.textContent).join('\n');
        pre.appendChild(code);
        wrapper.appendChild(pre);
        return wrapper;
      }
    }

    // 7. Generic High-Precision Semantic & Text-Density Extraction
    const directSelectors = [
      'article[role="article"]',
      'main article',
      '[itemprop="articleBody"]',
      '.article-content',
      '.post-content',
      '.entry-content',
      '.markdown-body',
      'article',
      'main',
      '[role="main"]'
    ];

    for (const sel of directSelectors) {
      const candidate = doc.querySelector(sel);
      if (candidate && (candidate.textContent || '').trim().length >= 120) {
        const cloned = candidate.cloneNode(true);
        pruneNoiseNodes(cloned);
        return cloned;
      }
    }

    // Fallback: score block containers by paragraph & text density
    let bestNode = doc.body;
    let bestScore = -1;
    if (doc.body) {
      const candidates = doc.body.querySelectorAll('article, main, section, div');
      for (const node of candidates) {
        if (isNoiseElement(node)) continue;
        const pCount = node.querySelectorAll('p, pre, li, blockquote').length;
        const textLen = (node.textContent || '').trim().length;
        if (textLen < 80) continue;
        // Favor containers with paragraphs/code without capturing the whole page chrome unnecessarily
        const linkTextLen = Array.from(node.querySelectorAll('a'))
          .reduce((acc, a) => acc + (a.textContent || '').trim().length, 0);
        const linkDensity = textLen > 0 ? linkTextLen / textLen : 1;
        if (linkDensity > 0.65) continue;
        const score = Math.min(textLen, 6000) + pCount * 140 - linkDensity * 800;
        if (score > bestScore) {
          bestScore = score;
          bestNode = node;
        }
      }
    }

    if (!bestNode) return null;
    const cloned = bestNode.cloneNode(true);
    pruneNoiseNodes(cloned);
    return cloned;
  }

  function isNoiseElement(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (['nav', 'footer', 'aside', 'script', 'style', 'noscript', 'wy-archive-host'].includes(tag)) {
      return true;
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (['navigation', 'banner', 'contentinfo', 'complementary', 'dialog'].includes(role)) {
      return true;
    }
    const idClass = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`.toLowerCase();
    return /\b(sidebar|comment-list|comments-area|related-posts|recommend-box|cookie-banner|ad-banner|advertisement|share-bar|social-share|wy-archive)\b/.test(idClass);
  }

  function pruneNoiseNodes(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    const noiseSelectors = [
      'script',
      'style',
      'noscript',
      'nav',
      'footer',
      'aside',
      'wy-archive-host',
      '#wy-archive-root-host',
      '[data-wy-archive-ignore="true"]',
      '[role="navigation"]',
      '[role="complementary"]',
      '.hide-article-box',
      '.hljs-button',
      '.pre-numbering'
    ];
    for (const node of rootEl.querySelectorAll(noiseSelectors.join(','))) {
      node.remove();
    }
  }

  const api = {
    detectSiteProfile,
    cleanPlatformTitleSuffix,
    extractMetadata,
    resolveBestImageUrl,
    prepareCloneForSnapshot,
    extractMainContentRoot,
    pruneNoiseNodes
  };

  WYArchive.SiteAdapters = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
