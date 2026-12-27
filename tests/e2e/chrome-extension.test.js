'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright-core');

const EXTENSION_PATH = path.resolve(__dirname, '..', '..', 'extension');

function resolveExtensionCapableChromium() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const msPlaywrightDir = '/opt/ms-playwright';
  if (fs.existsSync(msPlaywrightDir)) {
    const entries = fs.readdirSync(msPlaywrightDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const dir of entries) {
      const candidate = path.join(msPlaywrightDir, dir, 'chrome-linux64', 'chrome');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  try {
    const pwExec = chromium.executablePath();
    if (pwExec && fs.existsSync(pwExec)) return pwExec;
  } catch (_err) {
    // ignore
  }
  return '/usr/bin/google-chrome';
}

const CHROME_EXECUTABLE = resolveExtensionCapableChromium();

// Valid 8x8 crisp blue PNG generated once from our icon asset for realistic HTTP image serving
const REAL_PNG_BYTES = fs.readFileSync(path.join(EXTENSION_PATH, 'icons', 'icon-32.png'));

function startMockMultiSiteServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url, 'http://127.0.0.1');

      if (urlObj.pathname === '/login') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'wy_session=authenticated_member; Path=/; HttpOnly'
        });
        res.end('<!DOCTYPE html><html><body>Logged in</body></html>');
        return;
      }

      if (urlObj.pathname === '/styles/article.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(`
          body { font-family: system-ui, sans-serif; background: #fbfbfd; color: #1d1d1f; }
          .hero-card { border-radius: 16px; padding: 24px; background: #ffffff; border: 1px solid #e5e5ea; }
          .locked-copy { user-select: none; -webkit-user-select: none; }
        `);
        return;
      }

      if (urlObj.pathname === '/media/diagram.png') {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': REAL_PNG_BYTES.length
        });
        res.end(REAL_PNG_BYTES);
        return;
      }

      if (urlObj.pathname === '/media/slow-photo.png') {
        setTimeout(() => {
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': REAL_PNG_BYTES.length
          });
          res.end(REAL_PNG_BYTES);
        }, 420);
        return;
      }

      if (urlObj.pathname === '/protected-article') {
        const cookieHeader = req.headers.cookie || '';
        if (!cookieHeader.includes('wy_session=authenticated_member')) {
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<!DOCTYPE html><html><body>请先登录后查看受保护内容</body></html>');
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html>
          <html lang="zh-CN">
          <head>
            <meta charset="utf-8" />
            <title>Apple 液态玻璃与个人知识库架构实践 - 知乎</title>
            <meta name="author" content="林深架构笔记" />
            <link rel="stylesheet" href="/styles/article.css" />
          </head>
          <body oncopy="return false" onselectstart="return false">
            <main>
              <article class="hero-card">
                <h1>Apple 液态玻璃与个人知识库架构实践</h1>
                <p class="locked-copy">这段核心登录态技术正文原本被网页设置了禁止选中与禁止复制，离线封存后应当可以完全自由选中与复制。</p>
                <p>下图是通过懒加载属性挂载的高清架构图：</p>
                <img
                  data-src="/media/diagram.png"
                  src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                  alt="知识库双存架构图"
                />
                <h2>核心检索耗时对比</h2>
                <table>
                  <thead><tr><th>文件格式</th><th>AI Agent 读取效率</th></tr></thead>
                  <tbody>
                    <tr><td>结构化 Markdown (.md)</td><td>毫秒级 · 零 Base64 噪音</td></tr>
                    <tr><td>离线原貌快照 (.snapshot.html)</td><td>100% 还原视觉排版</td></tr>
                  </tbody>
                </table>
                <pre><code class="language-typescript">export function archiveKnowledge(url: string): boolean {\n  return true;\n}</code></pre>
                <canvas id="perf-chart" width="120" height="40" aria-label="性能趋势画布"></canvas>
              </article>
            </main>
            <script>
              const c = document.getElementById('perf-chart');
              const ctx = c.getContext('2d');
              ctx.fillStyle = '#007AFF';
              ctx.fillRect(10, 8, 100, 24);
            </script>
          </body>
          </html>`);
        return;
      }

      if (urlObj.pathname === '/slow-article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html>
          <html lang="zh-CN">
          <head><meta charset="utf-8" /><title>提前关闭浮窗后台静默保存测试</title></head>
          <body>
            <article>
              <h1>提前关闭浮窗后台静默保存测试</h1>
              <p>即使用户在图片下载途中随手关闭右上角液态玻璃小窗，后台依然会完整落盘不丢数据。为了确保达到正文密度识别阈值，这里附带完整的段落说明文字与上下文背景信息。</p>
              <img src="/media/slow-photo.png" alt="慢速加载配图" />
            </article>
          </body>
          </html>`);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`
      });
    });
  });
}

async function waitForCondition(fn, timeoutMs = 15000, intervalMs = 120) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

test('Real Google Chrome MV3 Extension E2E: instant capture, Liquid Glass UI, live Obsidian metadata sync, early dismiss, and 100% offline snapshot playback', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wy-archive-e2e-'));
  const userDataDir = path.join(tmpRoot, 'chrome-profile');
  fs.mkdirSync(userDataDir, { recursive: true });

  const runSubfolder = `WY-Archive-E2E-${Date.now()}`;
  const archiveRootOnDisk = path.join(os.homedir(), 'Downloads', runSubfolder);

  const { server, baseUrl } = await startMockMultiSiteServer();

  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: CHROME_EXECUTABLE,
      headless: false,
      args: [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`
      ]
    });

    // 1. Discover the loaded MV3 Service Worker & configure isolated test subfolder
    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const extensionId = new URL(serviceWorker.url()).host;
    assert.ok(extensionId.length > 10, 'Extension ID should be valid');

    await serviceWorker.evaluate(async (subfolder) => {
      await chrome.storage.local.set({ downloadSubfolder: subfolder });
    }, runSubfolder);

    // 2. Restore native Chrome DownloadTargetDeterminer ('default') so nested folders & overwrite work natively
    const page = context.pages()[0] || (await context.newPage());
    const cdpSession = await context.newCDPSession(page);
    const { targetInfo } = await cdpSession.send('Target.getTargetInfo');
    await cdpSession.send('Browser.setDownloadBehavior', {
      behavior: 'default',
      browserContextId: targetInfo.browserContextId
    });

    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
    await page.goto(`${baseUrl}/protected-article`, { waitUntil: 'networkidle' });

    // Find active Chrome tabId via service worker and trigger single-click capture (same flow as chrome.action.onClicked)
    const capturePromise = serviceWorker.evaluate(async (targetUrl) => {
      const tabs = await chrome.tabs.query({});
      const match = tabs.find((tab) => tab.url === targetUrl);
      if (!match) throw new Error('Target tab not found');
      return await triggerCaptureOnTab(match.id, match.url);
    }, `${baseUrl}/protected-article`);

    // 3. Verify Apple Liquid Glass floating popover renders in Shadow DOM with optical backdrop-filter blur
    const panelLocator = page.locator('#wy-archive-root-host #wy-liquid-glass-panel');
    await panelLocator.waitFor({ state: 'visible', timeout: 10000 });

    const backdropFilter = await panelLocator.evaluate((el) => {
      const cs = getComputedStyle(el);
      return cs.backdropFilter || cs.webkitBackdropFilter || '';
    });
    assert.match(backdropFilter, /blur\(/, 'Liquid Glass panel must apply optical backdrop blur');

    const captureRes = await capturePromise;
    assert.equal(captureRes.ok, true, `Capture should succeed: ${JSON.stringify(captureRes)}`);
    assert.equal(captureRes.imageCount, 1);

    await waitForCondition(async () => {
      const state = await panelLocator.getAttribute('data-state');
      return state === 'saved';
    });

    // 4. Edit personal note & custom tags live in the Liquid Glass popover and verify sync to Obsidian .md on disk
    const tagsInput = page.locator('#wy-archive-root-host #wy-tags-input');
    const noteInput = page.locator('#wy-archive-root-host #wy-note-input');
    const syncBtn = page.locator('#wy-archive-root-host #wy-save-meta-btn');

    await tagsInput.fill('Obsidian知识库, Agent检索');
    await noteInput.fill('核心架构资料：供导入 Obsidian 后由 AI Agent 直接检索复用');
    await syncBtn.click();

    await waitForCondition(async () => {
      const txt = await syncBtn.textContent();
      return txt && txt.includes('已同步');
    });

    // Verify files in real Chrome Downloads nested folder
    const archiveBaseDir = path.join(archiveRootOnDisk, captureRes.folderName);
    const mdFilePath = path.join(archiveBaseDir, 'Apple 液态玻璃与个人知识库架构实践.md');
    const snapshotFilePath = path.join(archiveBaseDir, 'Apple 液态玻璃与个人知识库架构实践.snapshot.html');
    const assetFilePath = path.join(archiveBaseDir, 'assets', 'img-01.png');

    await waitForCondition(() => {
      if (!fs.existsSync(mdFilePath)) return false;
      const content = fs.readFileSync(mdFilePath, 'utf8');
      return content.includes('供导入 Obsidian 后由 AI Agent 直接检索复用');
    });

    assert.ok(fs.existsSync(snapshotFilePath), 'Offline .snapshot.html must exist on disk');
    assert.ok(fs.existsSync(assetFilePath), 'Extracted HD image asset must exist in assets/');

    // Verify PNG header magic bytes in assets/img-01.png
    const savedImgBytes = fs.readFileSync(assetFilePath);
    assert.equal(savedImgBytes.subarray(0, 4).toString('hex'), '89504e47');

    // Verify Obsidian & AI Agent Markdown structure and cleanliness
    const mdText = fs.readFileSync(mdFilePath, 'utf8');
    assert.match(mdText, /^---\ntitle: "Apple 液态玻璃与个人知识库架构实践"/);
    assert.match(mdText, /author: "林深架构笔记"/);
    assert.match(mdText, /- "Obsidian知识库"/);
    assert.match(mdText, /- "Agent检索"/);
    assert.match(mdText, /snapshot_file: "\.\/Apple 液态玻璃与个人知识库架构实践\.snapshot\.html"/);
    assert.match(mdText, /!\[知识库双存架构图\]\(\.\/assets\/img-01\.png\)/);
    assert.match(mdText, /\| 文件格式 \| AI Agent 读取效率 \|/);
    assert.match(mdText, /```typescript\nexport function archiveKnowledge\(url: string\): boolean \{\n  return true;\n\}\n```/);
    assert.doesNotMatch(mdText, /data:image\//, 'Markdown must NEVER contain bloated base64 image strings');

    // 5. Test early dismiss (clicking × while slow image capture is still running does NOT abort background save!)
    const slowPage = await context.newPage();
    await slowPage.goto(`${baseUrl}/slow-article`, { waitUntil: 'domcontentloaded' });

    const slowCapturePromise = serviceWorker.evaluate(async (targetUrl) => {
      const tabs = await chrome.tabs.query({});
      const match = tabs.find((tab) => tab.url === targetUrl);
      return await triggerCaptureOnTab(match.id, match.url);
    }, `${baseUrl}/slow-article`);

    const slowCloseBtn = slowPage.locator('#wy-archive-root-host #wy-close-btn');
    await slowCloseBtn.waitFor({ state: 'visible', timeout: 8000 });
    // Immediately click close while /media/slow-photo.png (420ms) is still in flight!
    await slowCloseBtn.click();

    const slowCaptureRes = await slowCapturePromise;
    assert.equal(slowCaptureRes.ok, true, 'Closing floating window early must NOT interrupt background archiving');

    const slowFolder = path.join(archiveRootOnDisk, slowCaptureRes.folderName);
    assert.ok(fs.existsSync(path.join(slowFolder, '提前关闭浮窗后台静默保存测试.md')));
    assert.ok(fs.existsSync(path.join(slowFolder, '提前关闭浮窗后台静默保存测试.snapshot.html')));
    assert.ok(fs.existsSync(path.join(slowFolder, 'assets', 'img-01.png')));

    // 6. True Offline Verification: shut down HTTP server, switch browser offline, and open saved .snapshot.html!
    await new Promise((r) => server.close(r));
    await context.setOffline(true);

    const offlineTab = await context.newPage();
    await offlineTab.goto(`file://${snapshotFilePath}`, { waitUntil: 'load' });

    const offlineAudit = await offlineTab.evaluate(() => {
      const scriptsCount = document.querySelectorAll('script').length;
      const imgs = Array.from(document.querySelectorAll('img'));
      const allImagesLoaded = imgs.length >= 2 && imgs.every((img) => img.complete && img.naturalWidth > 0);

      const lockedPara = document.querySelector('.locked-copy');
      const computedUserSelect = lockedPara
        ? getComputedStyle(lockedPara).userSelect || getComputedStyle(lockedPara).webkitUserSelect
        : '';

      // Verify actual browser text selection works on previously locked paragraph
      const selection = window.getSelection();
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(lockedPara);
      selection.addRange(range);
      const selectedString = selection.toString();

      // Verify external stylesheet was inlined (.hero-card border-radius: 16px)
      const heroRadius = getComputedStyle(document.querySelector('.hero-card')).borderRadius;

      return {
        scriptsCount,
        imageCount: imgs.length,
        allImagesLoaded,
        computedUserSelect,
        selectedString,
        heroRadius
      };
    });

    assert.equal(offlineAudit.scriptsCount, 0, 'Offline snapshot must contain zero active scripts');
    assert.equal(offlineAudit.allImagesLoaded, true, 'Both lazy image and canvas snapshot must render offline');
    assert.equal(offlineAudit.heroRadius, '16px', 'Inlined external CSS layout must render offline');
    assert.equal(offlineAudit.computedUserSelect, 'text', 'Previously blocked user-select must be unlocked to text');
    assert.match(offlineAudit.selectedString, /完全自由选中与复制/);

    // 7. Verify Workspace Settings & Recent Captures Page (pages/workspace.html)
    await context.setOffline(false);
    const workspaceTab = await context.newPage();
    await workspaceTab.goto(`chrome-extension://${extensionId}/pages/workspace.html`, {
      waitUntil: 'domcontentloaded'
    });

    const h1Count = await workspaceTab.locator('h1').count();
    assert.equal(h1Count, 1, 'Workspace page must have a single semantic h1');

    await waitForCondition(async () => {
      const count = await workspaceTab.locator('.capture-item').count();
      return count === 2;
    });

    const workspaceText = await workspaceTab.locator('#captures-list').textContent();
    assert.match(workspaceText, /Apple 液态玻璃与个人知识库架构实践/);
    assert.match(workspaceText, /#Obsidian知识库/);
    assert.match(workspaceText, /供导入 Obsidian 后由 AI Agent 直接检索复用/);
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    try {
      server.close();
    } catch (_e) {
      // already closed
    }
    fs.rmSync(archiveRootOnDisk, { recursive: true, force: true });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
