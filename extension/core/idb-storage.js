(function (root) {
  'use strict';

  const WYArchive = root.WYArchive || (root.WYArchive = {});

  const DB_NAME = 'wy_archive_v1';
  const DB_VERSION = 1;
  const STORE_HANDLES = 'handles';
  const KEY_OBSIDIAN_DIR = 'obsidian_dir_handle';

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable in this environment'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_HANDLES)) {
          db.createObjectStore(STORE_HANDLES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    });
  }

  async function saveDirectoryHandle(dirHandle) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).put(dirHandle, KEY_OBSIDIAN_DIR);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to store directory handle'));
      };
    });
  }

  async function getDirectoryHandle() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readonly');
      const req = tx.objectStore(STORE_HANDLES).get(KEY_OBSIDIAN_DIR);
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Failed to read directory handle'));
      };
    });
  }

  async function clearDirectoryHandle() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).delete(KEY_OBSIDIAN_DIR);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to clear directory handle'));
      };
    });
  }

  const api = {
    saveDirectoryHandle,
    getDirectoryHandle,
    clearDirectoryHandle
  };

  WYArchive.IDBStorage = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
