(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});
  const Utils = WYArchive.Utils || {};

  const HOST_ID = 'wy-archive-root-host';

  const LIQUID_GLASS_STYLES = `
    :host {
      all: initial;
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      color-scheme: light dark;
      pointer-events: none;
    }

    * {
      box-sizing: border-box;
    }

    .glass-panel {
      --lg-bg: linear-gradient(160deg, rgba(255, 255, 255, 0.80) 0%, rgba(246, 247, 250, 0.68) 54%, rgba(255, 255, 255, 0.76) 100%);
      --lg-well: rgba(118, 118, 128, 0.09);
      --lg-well-focus: rgba(255, 255, 255, 0.86);
      --lg-text-primary: rgba(24, 24, 27, 0.95);
      --lg-text-secondary: rgba(60, 60, 67, 0.66);
      --lg-text-tertiary: rgba(60, 60, 67, 0.45);
      --lg-hairline: rgba(0, 0, 0, 0.07);
      --lg-chip-bg: rgba(118, 118, 128, 0.10);
      --lg-chip-hover: rgba(118, 118, 128, 0.16);
      --lg-accent: #007AFF;
      --lg-accent-soft: rgba(0, 122, 255, 0.13);
      --lg-success: #34C759;
      --lg-danger: #FF3B30;
      --lg-shadow:
        inset 0 1px 0.5px rgba(255, 255, 255, 0.88),
        inset 0 0 0 0.5px rgba(255, 255, 255, 0.52),
        0 0 0 0.5px rgba(0, 0, 0, 0.09),
        0 22px 48px -12px rgba(0, 0, 0, 0.18),
        0 4px 14px -2px rgba(0, 0, 0, 0.06);

      width: 340px;
      border-radius: 22px;
      padding: 15px 16px 14px;
      background: var(--lg-bg);
      backdrop-filter: blur(30px) saturate(190%);
      -webkit-backdrop-filter: blur(30px) saturate(190%);
      box-shadow: var(--lg-shadow);
      color: var(--lg-text-primary);
      pointer-events: auto;
      opacity: 0;
      transform: translate3d(0, -10px, 0) scale(0.965);
      transition:
        transform 340ms cubic-bezier(0.22, 1, 0.36, 1),
        opacity 220ms ease-out;
    }

    @media (prefers-color-scheme: dark) {
      .glass-panel {
        --lg-bg: linear-gradient(160deg, rgba(46, 46, 50, 0.78) 0%, rgba(28, 28, 32, 0.70) 54%, rgba(38, 38, 42, 0.76) 100%);
        --lg-well: rgba(255, 255, 255, 0.08);
        --lg-well-focus: rgba(255, 255, 255, 0.13);
        --lg-text-primary: rgba(245, 245, 247, 0.96);
        --lg-text-secondary: rgba(235, 235, 245, 0.64);
        --lg-text-tertiary: rgba(235, 235, 245, 0.40);
        --lg-hairline: rgba(255, 255, 255, 0.09);
        --lg-chip-bg: rgba(255, 255, 255, 0.09);
        --lg-chip-hover: rgba(255, 255, 255, 0.15);
        --lg-accent: #0A84FF;
        --lg-accent-soft: rgba(10, 132, 255, 0.20);
        --lg-success: #30D158;
        --lg-danger: #FF453A;
        --lg-shadow:
          inset 0 1px 0.5px rgba(255, 255, 255, 0.20),
          inset 0 0 0 0.5px rgba(255, 255, 255, 0.10),
          0 0 0 0.5px rgba(0, 0, 0, 0.55),
          0 24px 52px -12px rgba(0, 0, 0, 0.52),
          0 6px 16px -2px rgba(0, 0, 0, 0.28);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .glass-panel {
        transition: opacity 140ms linear;
        transform: none;
      }
    }

    .glass-panel.is-visible {
      opacity: 1;
      transform: translate3d(0, 0, 0) scale(1);
    }

    .header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .status-cluster {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }

    .status-icon {
      width: 24px;
      height: 24px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
    }

    .spinner-ring {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid var(--lg-chip-bg);
      border-top-color: var(--lg-accent);
      animation: wy-spin 0.8s linear infinite;
    }

    @keyframes wy-spin {
      to { transform: rotate(360deg); }
    }

    .check-badge {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--lg-success);
      color: #ffffff;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(52, 199, 89, 0.28);
      animation: wy-pop 280ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .error-badge {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--lg-danger);
      color: #ffffff;
      display: none;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 700;
    }

    @keyframes wy-pop {
      0% { transform: scale(0.65); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
    }

    .glass-panel[data-state="saved"] .spinner-ring { display: none; }
    .glass-panel[data-state="saved"] .check-badge { display: flex; }
    .glass-panel[data-state="error"] .spinner-ring { display: none; }
    .glass-panel[data-state="error"] .error-badge { display: flex; }

    .status-titles {
      min-width: 0;
      flex: 1;
    }

    .status-headline {
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      line-height: 1.25;
      color: var(--lg-text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .status-subline {
      margin-top: 2px;
      font-size: 11.5px;
      line-height: 1.25;
      color: var(--lg-text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .close-btn {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: none;
      background: var(--lg-chip-bg);
      color: var(--lg-text-secondary);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      padding: 0;
      transition: background 150ms ease, color 150ms ease, transform 120ms ease;
    }

    .close-btn:hover {
      background: var(--lg-chip-hover);
      color: var(--lg-text-primary);
    }

    .close-btn:active {
      transform: scale(0.92);
    }

    .progress-track {
      margin-top: 11px;
      height: 3px;
      border-radius: 999px;
      background: var(--lg-well);
      overflow: hidden;
      transition: opacity 260ms ease;
    }

    .progress-fill {
      height: 100%;
      width: 12%;
      border-radius: 999px;
      background: var(--lg-accent);
      transition: width 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease;
    }

    .glass-panel[data-state="saved"] .progress-fill {
      width: 100% !important;
      background: var(--lg-success);
    }

    .divider {
      height: 0.5px;
      background: var(--lg-hairline);
      margin: 12px 0 11px;
    }

    .form-group {
      margin-bottom: 9px;
    }

    .field-label {
      display: block;
      font-size: 11px;
      font-weight: 500;
      color: var(--lg-text-secondary);
      margin-bottom: 4px;
      letter-spacing: 0.01em;
    }

    .glass-input,
    .glass-textarea {
      width: 100%;
      border: 0.5px solid transparent;
      border-radius: 10px;
      background: var(--lg-well);
      color: var(--lg-text-primary);
      font-family: inherit;
      font-size: 12.5px;
      line-height: 1.4;
      padding: 7px 10px;
      outline: none;
      transition: background 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
    }

    .glass-input::placeholder,
    .glass-textarea::placeholder {
      color: var(--lg-text-tertiary);
    }

    .glass-input:focus,
    .glass-textarea:focus {
      background: var(--lg-well-focus);
      border-color: rgba(0, 122, 255, 0.42);
      box-shadow: 0 0 0 3px var(--lg-accent-soft);
    }

    .glass-textarea {
      resize: none;
      min-height: 50px;
    }

    .chips-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-bottom: 6px;
    }

    .tag-chip {
      border: none;
      border-radius: 999px;
      padding: 3.5px 9px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      background: var(--lg-chip-bg);
      color: var(--lg-text-secondary);
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease, transform 110ms ease;
    }

    .tag-chip:hover {
      background: var(--lg-chip-hover);
      color: var(--lg-text-primary);
    }

    .tag-chip:active {
      transform: scale(0.95);
    }

    .tag-chip.is-active {
      background: var(--lg-accent-soft);
      color: var(--lg-accent);
      font-weight: 600;
    }

    .footer-row {
      margin-top: 10px;
      padding-top: 9px;
      border-top: 0.5px solid var(--lg-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .footer-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .text-link-btn {
      border: none;
      background: none;
      padding: 2px 4px;
      border-radius: 6px;
      font-family: inherit;
      font-size: 11.5px;
      color: var(--lg-text-secondary);
      cursor: pointer;
      transition: color 140ms ease, background 140ms ease;
      white-space: nowrap;
    }

    .text-link-btn:hover {
      color: var(--lg-text-primary);
      background: var(--lg-chip-bg);
    }

    .sync-btn {
      border: none;
      border-radius: 999px;
      padding: 5px 12px;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      background: var(--lg-accent);
      color: #ffffff;
      cursor: pointer;
      transition: opacity 150ms ease, transform 120ms ease, background 160ms ease;
      white-space: nowrap;
    }

    .sync-btn:hover {
      opacity: 0.92;
    }

    .sync-btn:active {
      transform: scale(0.96);
    }

    .sync-btn[data-synced="true"] {
      background: var(--lg-chip-bg);
      color: var(--lg-text-secondary);
      font-weight: 500;
    }
  `;

  class FloatingPopoverController {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.panel = null;
      this.selectedChipTags = new Set();
      this.suggestedTags = [];
      this.onMetadataChange = null;
      this.onOpenWorkspace = null;
      this.onClose = null;
      this.debounceTimer = null;
    }

    mount(initialData = {}) {
      this.unmountImmediate();

      const host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-wy-archive-ignore', 'true');
      const shadow = host.attachShadow({ mode: 'open' });

      const styleEl = document.createElement('style');
      styleEl.textContent = LIQUID_GLASS_STYLES;
      shadow.appendChild(styleEl);

      const panel = document.createElement('section');
      panel.className = 'glass-panel';
      panel.id = 'wy-liquid-glass-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'WY-Archive 网页封存窗口');
      panel.setAttribute('data-state', 'saving');

      panel.innerHTML = `
        <div class="header-row">
          <div class="status-cluster">
            <div class="status-icon">
              <div class="spinner-ring" id="wy-spinner"></div>
              <div class="check-badge" id="wy-check-badge" aria-hidden="true">
                <svg width="11" height="9" viewBox="0 0 11 9" fill="none">
                  <path d="M1.5 4.6L4.2 7.3L9.6 1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div class="error-badge" id="wy-error-badge" aria-hidden="true">!</div>
            </div>
            <div class="status-titles">
              <div class="status-headline" id="wy-status-headline">正在立即封存网页…</div>
              <div class="status-subline" id="wy-status-subline">关闭小窗也不会中断后台保存</div>
            </div>
          </div>
          <button type="button" class="close-btn" id="wy-close-btn" title="关闭窗口（后台继续保存）" aria-label="关闭窗口">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <div class="progress-track" id="wy-progress-track">
          <div class="progress-fill" id="wy-progress-fill"></div>
        </div>

        <div class="divider"></div>

        <div class="form-group">
          <label class="field-label" for="wy-title-input">标题</label>
          <input type="text" class="glass-input" id="wy-title-input" placeholder="文章标题" spellcheck="false" />
        </div>

        <div class="form-group">
          <label class="field-label" for="wy-tags-input">标签</label>
          <div class="chips-row" id="wy-chips-row"></div>
          <input type="text" class="glass-input" id="wy-tags-input" placeholder="补充自定义标签（逗号分隔）" spellcheck="false" />
        </div>

        <div class="form-group" style="margin-bottom: 0;">
          <label class="field-label" for="wy-note-input">随手备注（同步写入 Obsidian 文稿）</label>
          <textarea class="glass-textarea" id="wy-note-input" rows="2" placeholder="记一句核心看点或用途，方便日后自己与 AI 检索…"></textarea>
        </div>

        <div class="footer-row">
          <div class="footer-left">
            <button type="button" class="text-link-btn" id="wy-open-workspace-btn">目录设置与记录</button>
          </div>
          <button type="button" class="sync-btn" id="wy-save-meta-btn" data-synced="true">信息已同步</button>
        </div>
      `;

      shadow.appendChild(panel);
      (document.documentElement || document.body).appendChild(host);

      this.host = host;
      this.shadow = shadow;
      this.panel = panel;

      const titleInput = shadow.getElementById('wy-title-input');
      const tagsInput = shadow.getElementById('wy-tags-input');
      const noteInput = shadow.getElementById('wy-note-input');
      const closeBtn = shadow.getElementById('wy-close-btn');
      const saveMetaBtn = shadow.getElementById('wy-save-meta-btn');
      const openWorkspaceBtn = shadow.getElementById('wy-open-workspace-btn');

      titleInput.value = initialData.title || '';
      this.suggestedTags = Array.isArray(initialData.suggestedTags) ? initialData.suggestedTags : [];
      this.selectedChipTags = new Set(this.suggestedTags.slice(0, 1));
      this.renderTagChips();

      const markDirtyAndScheduleSync = () => {
        saveMetaBtn.setAttribute('data-synced', 'false');
        saveMetaBtn.textContent = '更新信息';
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.triggerMetadataSync();
        }, 650);
      };

      titleInput.addEventListener('input', markDirtyAndScheduleSync);
      tagsInput.addEventListener('input', markDirtyAndScheduleSync);
      noteInput.addEventListener('input', markDirtyAndScheduleSync);

      // Stop host page keyboard shortcuts (like GitHub 's' or Zhihu '/' shortcuts) while typing in our inputs
      for (const field of [titleInput, tagsInput, noteInput]) {
        field.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            this.dismiss();
          } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            this.triggerMetadataSync();
          }
        });
        field.addEventListener('keyup', (e) => e.stopPropagation());
        field.addEventListener('keypress', (e) => e.stopPropagation());
      }

      saveMetaBtn.addEventListener('click', () => {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.triggerMetadataSync();
      });

      openWorkspaceBtn.addEventListener('click', () => {
        if (typeof this.onOpenWorkspace === 'function') {
          this.onOpenWorkspace();
        }
      });

      closeBtn.addEventListener('click', () => {
        // Flush any pending unsaved note/title changes before closing UI
        if (saveMetaBtn.getAttribute('data-synced') === 'false') {
          if (this.debounceTimer) clearTimeout(this.debounceTimer);
          this.triggerMetadataSync();
        }
        this.dismiss();
      });

      // Trigger smooth spring entrance on next frame
      requestAnimationFrame(() => {
        if (this.panel) {
          this.panel.classList.add('is-visible');
        }
      });
    }

    renderTagChips() {
      if (!this.shadow) return;
      const chipsRow = this.shadow.getElementById('wy-chips-row');
      if (!chipsRow) return;
      chipsRow.innerHTML = '';

      for (const tag of this.suggestedTags) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `tag-chip${this.selectedChipTags.has(tag) ? ' is-active' : ''}`;
        btn.textContent = `#${tag}`;
        btn.addEventListener('click', () => {
          if (this.selectedChipTags.has(tag)) {
            this.selectedChipTags.delete(tag);
          } else {
            this.selectedChipTags.add(tag);
          }
          this.renderTagChips();
          this.triggerMetadataSync();
        });
        chipsRow.appendChild(btn);
      }
    }

    getCurrentUserMetadata() {
      if (!this.shadow) return null;
      const title = (this.shadow.getElementById('wy-title-input')?.value || '').trim();
      const customTagsRaw = this.shadow.getElementById('wy-tags-input')?.value || '';
      const customTags = Utils.normalizeTags ? Utils.normalizeTags(customTagsRaw) : [];
      const mergedTags = Utils.normalizeTags
        ? Utils.normalizeTags([...Array.from(this.selectedChipTags), ...customTags])
        : [...Array.from(this.selectedChipTags), ...customTags];
      const note = (this.shadow.getElementById('wy-note-input')?.value || '').trim();

      return {
        title,
        tags: mergedTags,
        note
      };
    }

    triggerMetadataSync() {
      if (!this.shadow) return;
      const saveMetaBtn = this.shadow.getElementById('wy-save-meta-btn');
      const current = this.getCurrentUserMetadata();
      if (typeof this.onMetadataChange === 'function' && current) {
        this.onMetadataChange(current);
      }
      if (saveMetaBtn) {
        saveMetaBtn.setAttribute('data-synced', 'true');
        saveMetaBtn.textContent = '已同步 ✓';
      }
    }

    updateProgress(percent, headline, subline) {
      if (!this.shadow || !this.panel) return;
      const fill = this.shadow.getElementById('wy-progress-fill');
      const headEl = this.shadow.getElementById('wy-status-headline');
      const subEl = this.shadow.getElementById('wy-status-subline');
      if (fill && typeof percent === 'number') {
        fill.style.width = `${Math.max(8, Math.min(100, percent))}%`;
      }
      if (headEl && headline) headEl.textContent = headline;
      if (subEl && subline) subEl.textContent = subline;
    }

    markCompleted(summaryText, storageHint) {
      if (!this.shadow || !this.panel) return;
      this.panel.setAttribute('data-state', 'saved');
      const headEl = this.shadow.getElementById('wy-status-headline');
      const subEl = this.shadow.getElementById('wy-status-subline');
      if (headEl) headEl.textContent = summaryText || '已完整封存';
      if (subEl) subEl.textContent = storageHint || '原貌 HTML + Obsidian 文稿已就绪';
    }

    markError(errorMessage) {
      if (!this.shadow || !this.panel) return;
      this.panel.setAttribute('data-state', 'error');
      const headEl = this.shadow.getElementById('wy-status-headline');
      const subEl = this.shadow.getElementById('wy-status-subline');
      if (headEl) headEl.textContent = '封存遇到问题';
      if (subEl) subEl.textContent = errorMessage || '请刷新页面后重试';
    }

    dismiss() {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      if (!this.panel || !this.host) return;
      this.panel.classList.remove('is-visible');
      const hostToRemove = this.host;
      this.host = null;
      this.shadow = null;
      this.panel = null;
      setTimeout(() => {
        hostToRemove.remove();
      }, 280);
      if (typeof this.onClose === 'function') {
        this.onClose();
      }
    }

    unmountImmediate() {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      const existing = document.getElementById(HOST_ID);
      if (existing) existing.remove();
      this.host = null;
      this.shadow = null;
      this.panel = null;
    }
  }

  const singletonUI = new FloatingPopoverController();
  WYArchive.LiquidGlassUI = singletonUI;

  if (typeof module === 'object' && module.exports) {
    module.exports = { FloatingPopoverController, singletonUI };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
