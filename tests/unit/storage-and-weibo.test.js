'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const Utils = require('../../extension/core/utils.js');
const SiteAdapters = require('../../extension/core/site-adapters.js');
const MarkdownConverter = require('../../extension/core/markdown-converter.js');

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';

test('微博 (weibo.com): extracts author, post body, and nine-grid images without duplicates', () => {
  const url = 'https://weibo.com/1234567890/AbCdEfGhI';
  const html = `<!DOCTYPE html>
    <html>
      <body>
        <article>
          <header><a class="head_name_24eEB">极客数码观察</a><span class="head-info_time_6sFQg">2026-12-27 14:20</span></header>
          <div class="detail_wbtext_4CRf9">实测把网页完整归档进本地知识库后，再也不怕好帖子突然不可见了。</div>
          <div class="picture_box">
            <img src="https://wx1.sinaimg.cn/large/picA.jpg" alt="配图A" />
            <img src="https://wx2.sinaimg.cn/large/picB.jpg" alt="配图B" />
            <img src="https://wx1.sinaimg.cn/large/picA.jpg" alt="配图A重复" />
          </div>
        </article>
      </body>
    </html>`;

  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const meta = SiteAdapters.extractMetadata(doc, url);
  assert.equal(meta.profileId, 'weibo');
  assert.equal(meta.author, '极客数码观察');
  assert.match(meta.title, /极客数码观察：实测把网页完整归档/);

  const resourceMap = new Map([
    ['https://wx1.sinaimg.cn/large/picA.jpg', { mimeType: 'image/jpeg', base64Data: SAMPLE_PNG_BASE64, dataUri: `data:image/jpeg;base64,${SAMPLE_PNG_BASE64}` }],
    ['https://wx2.sinaimg.cn/large/picB.jpg', { mimeType: 'image/jpeg', base64Data: SAMPLE_PNG_BASE64, dataUri: `data:image/jpeg;base64,${SAMPLE_PNG_BASE64}` }]
  ]);

  const md = MarkdownConverter.extractAndConvertMarkdown(doc, url, resourceMap, meta);
  assert.equal(md.usedAssets.length, 2, 'Duplicate Weibo grid image URLs must be deduplicated');
  assert.match(md.bodyMarkdown, /再也不怕好帖子突然不可见了/);
  assert.match(md.bodyMarkdown, /!\[配图A\]\(\.\/assets\/img-01\.jpg\)/);
  assert.match(md.bodyMarkdown, /!\[配图B\]\(\.\/assets\/img-02\.jpg\)/);
});

test('LiquidGlassUI: mounts isolated Shadow DOM, toggles contextual tag chips, and flushes edits on close', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body><p>Host page</p></body></html>', {
    pretendToBeVisual: true
  });

  // Bind globals temporarily for UI controller test
  const prevDoc = global.document;
  const prevRAF = global.requestAnimationFrame;
  global.document = dom.window.document;
  global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  global.WYArchive = { Utils };

  try {
    delete require.cache[require.resolve('../../extension/content/liquid-glass-ui.js')];
    const { FloatingPopoverController } = require('../../extension/content/liquid-glass-ui.js');
    const ui = new FloatingPopoverController();

    let latestSynced = null;
    ui.onMetadataChange = (data) => {
      latestSynced = data;
    };

    ui.mount({
      title: '初始测试标题',
      suggestedTags: ['微信文章', '深度长文']
    });

    const host = dom.window.document.getElementById('wy-archive-root-host');
    assert.ok(host, 'Shadow host must be mounted in document');
    assert.ok(host.shadowRoot, 'Open Shadow Root must isolate styles');

    // Toggle second suggested tag chip (#深度长文)
    const chips = host.shadowRoot.querySelectorAll('.tag-chip');
    assert.equal(chips.length, 2);
    chips[1].click();

    assert.ok(latestSynced, 'Clicking tag chip should immediately sync metadata');
    assert.deepEqual(latestSynced.tags, ['微信文章', '深度长文']);

    // Edit note without clicking sync, then click close button -> must flush pending edit automatically
    const noteInput = host.shadowRoot.getElementById('wy-note-input');
    noteInput.value = '关闭前未手动点保存的备注也必须自动同步';
    noteInput.dispatchEvent(new dom.window.Event('input'));

    const closeBtn = host.shadowRoot.getElementById('wy-close-btn');
    closeBtn.click();

    assert.equal(latestSynced.note, '关闭前未手动点保存的备注也必须自动同步');
  } finally {
    global.document = prevDoc;
    global.requestAnimationFrame = prevRAF;
  }
});
