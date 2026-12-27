(function () {
  'use strict';

  const { Utils, IDBStorage } = globalThis.WYArchive;

  const restrictedNotice = document.getElementById('restricted-notice');
  const statusPill = document.getElementById('folder-status-pill');
  const statusText = document.getElementById('folder-status-text');
  const pickDirBtn = document.getElementById('pick-directory-btn');
  const reauthDirBtn = document.getElementById('reauth-directory-btn');
  const resetDirBtn = document.getElementById('reset-directory-btn');
  const subfolderInput = document.getElementById('subfolder-input');
  const saveSubfolderBtn = document.getElementById('save-subfolder-btn');
  const searchInput = document.getElementById('history-search-input');
  const clearHistoryBtn = document.getElementById('clear-history-btn');
  const capturesList = document.getElementById('captures-list');

  let cachedCaptures = [];
  let currentHandle = null;

  function checkQueryParams() {
    const params = new URLSearchParams(location.search);
    if (params.get('notice') === 'restricted') {
      restrictedNotice.classList.add('is-visible');
    }
  }

  async function refreshDirectoryStatus() {
    try {
      currentHandle = await IDBStorage.getDirectoryHandle();
      if (!currentHandle) {
        statusPill.setAttribute('data-mode', 'downloads');
        statusText.textContent = '默认下载归档模式';
        reauthDirBtn.style.display = 'none';
        resetDirBtn.style.display = 'none';
        return;
      }

      const perm = await currentHandle.queryPermission({ mode: 'readwrite' });
      resetDirBtn.style.display = 'inline-block';

      if (perm === 'granted') {
        statusPill.setAttribute('data-mode', 'connected');
        statusText.textContent = `已直连目录：${currentHandle.name}`;
        reauthDirBtn.style.display = 'none';
      } else {
        statusPill.setAttribute('data-mode', 'needs_reauth');
        statusText.textContent = `待恢复授权：${currentHandle.name}`;
        reauthDirBtn.style.display = 'inline-block';
      }
    } catch (_err) {
      statusPill.setAttribute('data-mode', 'downloads');
      statusText.textContent = '默认下载归档模式';
    }
  }

  async function loadSettingsAndHistory() {
    const store = await chrome.storage.local.get({
      downloadSubfolder: 'WY-Archive',
      recentCaptures: []
    });
    subfolderInput.value = store.downloadSubfolder || 'WY-Archive';
    cachedCaptures = Array.isArray(store.recentCaptures) ? store.recentCaptures : [];
    renderCapturesList();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderCapturesList() {
    const query = (searchInput.value || '').trim().toLowerCase();
    const filtered = query
      ? cachedCaptures.filter((item) => {
          const haystack = [
            item.title,
            item.siteName,
            item.domain,
            item.author,
            item.note,
            ...(Array.isArray(item.tags) ? item.tags : [])
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(query);
        })
      : cachedCaptures;

    if (filtered.length === 0) {
      capturesList.innerHTML = `
        <div class="empty-state" id="empty-history-state">
          ${query ? '没有找到匹配的封存记录。' : '还没有封存记录。打开任意网页点击浏览器右上角 <strong>WY-Archive</strong> 图标即可立即体验。'}
        </div>
      `;
      return;
    }

    capturesList.innerHTML = filtered
      .map((item) => {
        const tagsHtml = (Array.isArray(item.tags) ? item.tags : [])
          .map((t) => `<span class="meta-tag">#${escapeHtml(t)}</span>`)
          .join('');
        const noteHtml = item.note
          ? `<div class="capture-note">${escapeHtml(item.note)}</div>`
          : '';
        const modeLabel =
          item.storageMode === 'directory_handle' ? '直写绑定文件夹' : '下载目录归档';
        const stats = [
          escapeHtml(item.siteName || item.domain || '网页'),
          item.imageCount ? `${Number(item.imageCount)} 张高清图` : null,
          item.wordCount ? `${Number(item.wordCount)} 字` : null,
          `${modeLabel} (${escapeHtml(item.folderName || '')})`
        ]
          .filter(Boolean)
          .join(' · ');

        return `
          <article class="capture-item">
            <div class="capture-top">
              <a class="capture-title" href="${escapeHtml(item.url || '#')}" target="_blank" rel="noopener noreferrer">
                ${escapeHtml(item.title || '未命名网页')}
              </a>
              <span class="capture-time">${escapeHtml(item.savedAtHuman || '')}</span>
            </div>
            <div class="capture-meta">
              <span>${stats}</span>
              ${tagsHtml}
            </div>
            ${noteHtml}
          </article>
        `;
      })
      .join('');
  }

  pickDirBtn.addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      alert('当前浏览器版本不支持目录直连，已自动使用下载目录归档模式。');
      return;
    }
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      await IDBStorage.saveDirectoryHandle(dirHandle);
      await chrome.storage.local.set({ preferDirectoryHandle: true });
      await refreshDirectoryStatus();
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        console.warn('Directory picker error:', err);
      }
    }
  });

  reauthDirBtn.addEventListener('click', async () => {
    if (!currentHandle) return;
    try {
      const perm = await currentHandle.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        await refreshDirectoryStatus();
      }
    } catch (err) {
      console.warn('Re-auth failed:', err);
    }
  });

  resetDirBtn.addEventListener('click', async () => {
    await IDBStorage.clearDirectoryHandle();
    currentHandle = null;
    await refreshDirectoryStatus();
  });

  saveSubfolderBtn.addEventListener('click', async () => {
    const cleaned = Utils.sanitizeFileName(subfolderInput.value, 'WY-Archive', 40);
    subfolderInput.value = cleaned;
    await chrome.storage.local.set({ downloadSubfolder: cleaned });
    const origText = saveSubfolderBtn.textContent;
    saveSubfolderBtn.textContent = '已保存 ✓';
    setTimeout(() => {
      saveSubfolderBtn.textContent = origText;
    }, 1400);
  });

  searchInput.addEventListener('input', renderCapturesList);

  clearHistoryBtn.addEventListener('click', async () => {
    await chrome.storage.local.set({ recentCaptures: [] });
    cachedCaptures = [];
    renderCapturesList();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.recentCaptures) {
      cachedCaptures = Array.isArray(changes.recentCaptures.newValue)
        ? changes.recentCaptures.newValue
        : [];
      renderCapturesList();
    }
  });

  checkQueryParams();
  refreshDirectoryStatus();
  loadSettingsAndHistory();
})();
