'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const Utils = require('../../extension/core/utils.js');
const SiteAdapters = require('../../extension/core/site-adapters.js');
const HtmlSerializer = require('../../extension/core/html-serializer.js');
const MarkdownConverter = require('../../extension/core/markdown-converter.js');

// Tiny 1x1 valid PNG base64 for deterministic resource fixtures
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';

function makeResourceEntry(mimeType = 'image/png') {
  return {
    mimeType,
    base64Data: SAMPLE_PNG_BASE64,
    dataUri: `data:${mimeType};base64,${SAMPLE_PNG_BASE64}`
  };
}

test('Utils: cross-platform filename sanitization & YAML frontmatter escaping', () => {
  assert.equal(
    Utils.sanitizeFileName('  深度解析: AI Agent / Obsidian 知识库? <2026>*  '),
    '深度解析 AI Agent Obsidian 知识库 2026'
  );
  assert.equal(Utils.sanitizeFileName('CON'), '_CON');
  assert.equal(Utils.sanitizeFileName('   ', '默认标题'), '默认标题');

  const bestUrl = Utils.parseSrcsetHighestRes(
    '/img/small.jpg 480w, https://cdn.example.com/hd.jpg 1920w, /img/mid.jpg 1024w',
    'https://example.com/post'
  );
  assert.equal(bestUrl, 'https://cdn.example.com/hd.jpg');

  assert.equal(
    Utils.inferExtensionFromMimeOrUrl('', 'https://mmbiz.qpic.cn/mmbiz_png/xyz?wx_fmt=jpeg&tp=webp'),
    'jpg'
  );

  const yaml = Utils.buildYamlFrontmatter({
    title: '包含 "引号" 与: 冒号的标题',
    url: 'https://mp.weixin.qq.com/s/test123',
    domain: 'mp.weixin.qq.com',
    siteName: '微信公众号',
    author: '测试作者',
    tags: ['#微信文章', 'AI 知识库', '微信文章'],
    note: '第一行备注\n第二行备注',
    snapshotRelativePath: './测试.snapshot.html',
    imageCount: 3,
    wordCount: 520
  });

  assert.match(yaml, /^---\n/);
  assert.match(yaml, /title: "包含 \\"引号\\" 与: 冒号的标题"/);
  assert.match(yaml, /note: "第一行备注\\n第二行备注"/);
  // Deduplicated tags
  const tagOccurrences = yaml.match(/"微信文章"/g) || [];
  assert.equal(tagOccurrences.length, 1);
  assert.match(yaml, /"AI-知识库"/);
});

test('微信公众号 (mp.weixin.qq.com): un-hides #js_content, resolves data-src anti-hotlink images, cleans code blocks', () => {
  const url = 'https://mp.weixin.qq.com/s/wx_article_001';
  const html = `<!DOCTYPE html>
    <html>
      <head><title>微信原标题</title></head>
      <body>
        <h1 id="activity-name">大模型 Agent 记忆架构演进指南</h1>
        <span id="js_name">前沿技术研习社</span>
        <em id="publish_time">2026-12-27</em>
        <div id="js_content" style="visibility: hidden; opacity: 0;">
          <p>这是一篇微信公众号核心技术文章，包含懒加载防盗链图片与代码片段。</p>
          <img
            data-src="https://mmbiz.qpic.cn/mmbiz_png/diagram01/640?wx_fmt=png"
            src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'></svg>"
            alt="架构总览图"
          />
          <section class="code-snippet__fix">
            <ul class="code-snippet__line-index"><li>1</li><li>2</li></ul>
            <pre class="code-snippet__js" data-lang="python"><code>def retrieve_memory(query):</code><code>    return vector_store.search(query)</code></pre>
          </section>
        </div>
        <script>window.__evil_redirect = true;</script>
      </body>
    </html>`;

  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const inspection = HtmlSerializer.inspectLiveDocument(doc, url);
  assert.equal(inspection.metadata.profileId, 'weixin');
  assert.equal(inspection.metadata.title, '大模型 Agent 记忆架构演进指南');
  assert.equal(inspection.metadata.author, '前沿技术研习社');
  assert.ok(inspection.imageUrlsToFetch.includes('https://mmbiz.qpic.cn/mmbiz_png/diagram01/640?wx_fmt=png'));

  const resourceMap = new Map([
    ['https://mmbiz.qpic.cn/mmbiz_png/diagram01/640?wx_fmt=png', makeResourceEntry('image/png')]
  ]);

  const snapshotHtml = HtmlSerializer.finalizeSnapshotHtml(inspection, url, resourceMap, new Map());
  // Verify #js_content is forced visible, scripts are removed, image is embedded as data URI, text selection unlocked
  assert.match(snapshotHtml, /visibility:\s*visible\s*!important/);
  assert.doesNotMatch(snapshotHtml, /<script/i);
  assert.match(snapshotHtml, /data:image\/png;base64,/);
  assert.match(snapshotHtml, /user-select:\s*text\s*!important/);

  const mdResult = MarkdownConverter.extractAndConvertMarkdown(doc, url, resourceMap, inspection.metadata);
  assert.equal(mdResult.usedAssets.length, 1);
  assert.equal(mdResult.usedAssets[0].fileName, 'img-01.png');
  assert.match(mdResult.bodyMarkdown, /!\[架构总览图\]\(\.\/assets\/img-01\.png\)/);
  assert.doesNotMatch(mdResult.bodyMarkdown, /data:image\//);
  // Code block must have python tag and NO line numbers "1\n2"
  assert.match(mdResult.bodyMarkdown, /```python\ndef retrieve_memory\(query\):\n    return vector_store\.search\(query\)\n```/);
});

test('知乎 (zhuanlan.zhihu.com): promotes data-original HD image, strips login modal, extracts data-tex math', () => {
  const url = 'https://zhuanlan.zhihu.com/p/99887766';
  const html = `<!DOCTYPE html>
    <html>
      <head><title>(3 条消息) 为什么局部液态玻璃更耐看 - 知乎</title></head>
      <body style="overflow: hidden;">
        <h1 class="Post-Title">为什么局部液态玻璃更耐看</h1>
        <div class="AuthorInfo-head"><a class="UserLink-link">设计观察员</a></div>
        <div class="Post-RichTextContainer">
          <p>光学折射满足斯涅尔定律 <span class="ztext-math" data-tex="n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2"></span>，中文正文应保持干净。</p>
          <img
            src="data:image/svg+xml;utf8,<svg viewBox='0 0 1 1'></svg>"
            data-actualsrc="https://picx.zhimg.com/50/v2-lowres.jpg"
            data-original="https://picx.zhimg.com/v2-highres-hd.jpg"
            alt="液态玻璃示意"
          />
        </div>
        <div class="Modal-wrapper"><div class="signFlowModal">请登录知乎</div></div>
      </body>
    </html>`;

  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const inspection = HtmlSerializer.inspectLiveDocument(doc, url);
  assert.equal(inspection.metadata.title, '为什么局部液态玻璃更耐看');
  assert.equal(inspection.metadata.author, '设计观察员');
  assert.ok(inspection.imageUrlsToFetch.includes('https://picx.zhimg.com/v2-highres-hd.jpg'));

  const resourceMap = new Map([
    ['https://picx.zhimg.com/v2-highres-hd.jpg', makeResourceEntry('image/jpeg')]
  ]);

  const snapshotHtml = HtmlSerializer.finalizeSnapshotHtml(inspection, url, resourceMap, new Map());
  assert.doesNotMatch(snapshotHtml, /请登录知乎/);

  const mdResult = MarkdownConverter.extractAndConvertMarkdown(doc, url, resourceMap, inspection.metadata);
  assert.match(mdResult.bodyMarkdown, /\$n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2\$/);
  assert.match(mdResult.bodyMarkdown, /!\[液态玻璃示意\]\(\.\/assets\/img-01\.jpg\)/);
});

test('小红书 (xiaohongshu.com): deduplicates swiper carousel clones and preserves note caption', () => {
  const url = 'https://www.xiaohongshu.com/explore/66aabbcc';
  const html = `<!DOCTYPE html>
    <html>
      <body>
        <div class="author-container"><span class="username">极简桌面志</span></div>
        <div class="swiper-wrapper">
          <div class="swiper-slide swiper-slide-duplicate"><img src="https://sns-webpic.xhscdn.com/pic2.webp" alt="图2" /></div>
          <div class="swiper-slide"><img src="https://sns-webpic.xhscdn.com/pic1.webp" alt="图1" /></div>
          <div class="swiper-slide"><img src="https://sns-webpic.xhscdn.com/pic2.webp" alt="图2" /></div>
        </div>
        <div id="detail-title">Mac 与 Windows 双平台知识库搭建心得</div>
        <div id="detail-desc"><p>把网页保存为干净 Markdown 后，Obsidian 配合 AI 检索效率极高。</p></div>
      </body>
    </html>`;

  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const meta = SiteAdapters.extractMetadata(doc, url);
  assert.equal(meta.profileId, 'xiaohongshu');
  assert.equal(meta.title, 'Mac 与 Windows 双平台知识库搭建心得');

  const resourceMap = new Map([
    ['https://sns-webpic.xhscdn.com/pic1.webp', makeResourceEntry('image/webp')],
    ['https://sns-webpic.xhscdn.com/pic2.webp', makeResourceEntry('image/webp')]
  ]);

  const mdResult = MarkdownConverter.extractAndConvertMarkdown(doc, url, resourceMap, meta);
  assert.equal(mdResult.usedAssets.length, 2);
  assert.match(mdResult.bodyMarkdown, /!\[图1\]\(\.\/assets\/img-01\.webp\)/);
  assert.match(mdResult.bodyMarkdown, /!\[图2\]\(\.\/assets\/img-02\.webp\)/);
  assert.match(mdResult.bodyMarkdown, /Obsidian 配合 AI 检索效率极高/);
});

test('CSDN & GitHub: unlocks copy traps, expands clipped article, converts GFM tables, task lists & code tables cleanly', () => {
  const csdnUrl = 'https://blog.csdn.net/dev_user/article/details/123456';
  const csdnHtml = `<!DOCTYPE html>
    <html>
      <head><title>Rust 异步运行时详解_CSDN博客</title></head>
      <body oncopy="return false" onselectstart="return false">
        <h1 id="articleContentId">Rust 异步运行时详解</h1>
        <div id="article_content" style="height: 180px; overflow: hidden;">
          <div id="content_views" style="user-select: none;">
            <p>核心调度器设计要点如下：</p>
            <pre><code class="prism language-rust">fn main() {\n    println!("hello");\n}</code><ul class="pre-numbering"><li>1</li><li>2</li><li>3</li></ul></pre>
          </div>
        </div>
        <div class="hide-article-box">关注博主即可阅读全文</div>
      </body>
    </html>`;

  const csdnDom = new JSDOM(csdnHtml, { url: csdnUrl });
  const csdnInspection = HtmlSerializer.inspectLiveDocument(csdnDom.window.document, csdnUrl);
  assert.equal(csdnInspection.metadata.title, 'Rust 异步运行时详解');

  const csdnSnapshot = HtmlSerializer.finalizeSnapshotHtml(csdnInspection, csdnUrl, new Map(), new Map());
  assert.doesNotMatch(csdnSnapshot, /oncopy=/i);
  assert.doesNotMatch(csdnSnapshot, /关注博主即可阅读全文/);
  assert.match(csdnSnapshot, /height:\s*auto\s*!important/);

  const csdnMd = MarkdownConverter.extractAndConvertMarkdown(
    csdnDom.window.document,
    csdnUrl,
    new Map(),
    csdnInspection.metadata
  );
  assert.match(csdnMd.bodyMarkdown, /```rust\nfn main\(\) \{\n    println!\("hello"\);\n\}\n```/);
  assert.doesNotMatch(csdnMd.bodyMarkdown, /\n1\n2\n3/);

  // GitHub README with task list, data table, code highlight table, and KaTeX block math
  const ghUrl = 'https://github.com/Manta-N/antigravity-WY';
  const ghHtml = `<!DOCTYPE html>
    <html>
      <body>
        <article class="markdown-body">
          <h1>项目架构说明 <a class="anchor" href="#arch">#</a></h1>
          <ul>
            <li><input type="checkbox" checked disabled /> 已支持离线快照</li>
            <li><input type="checkbox" disabled /> 待支持云端同步</li>
          </ul>
          <table>
            <thead><tr><th>格式</th><th>用途</th></tr></thead>
            <tbody><tr><td>.snapshot.html</td><td>原貌排版复现</td></tr><tr><td>.md</td><td>Obsidian 与 AI 检索</td></tr></tbody>
          </table>
          <div class="highlight highlight-source-js">
            <table class="highlight">
              <tr><td class="blob-num">1</td><td class="blob-code blob-code-inner">const ok = true;</td></tr>
            </table>
          </div>
          <span class="katex-display"><math><annotation encoding="application/x-tex">\\sum_{i=1}^n x_i</annotation></math></span>
        </article>
      </body>
    </html>`;

  const ghDom = new JSDOM(ghHtml, { url: ghUrl });
  const ghMeta = SiteAdapters.extractMetadata(ghDom.window.document, ghUrl);
  const ghMd = MarkdownConverter.extractAndConvertMarkdown(ghDom.window.document, ghUrl, new Map(), ghMeta);

  assert.match(ghMd.bodyMarkdown, /- \[x\] 已支持离线快照/);
  assert.match(ghMd.bodyMarkdown, /- \[ \] 待支持云端同步/);
  assert.match(ghMd.bodyMarkdown, /\| 格式 \| 用途 \|/);
  assert.match(ghMd.bodyMarkdown, /\| \.snapshot\.html \| 原貌排版复现 \|/);
  assert.match(ghMd.bodyMarkdown, /```javascript\nconst ok = true;\n```/);
  assert.match(ghMd.bodyMarkdown, /\$\$\n\\sum_\{i=1\}\^n x_i\n\$\$/);
});
