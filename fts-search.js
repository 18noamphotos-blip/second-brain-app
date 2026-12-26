/* ==========================================================================
   Second Brain — Shared Full-Text Search & IndexedDB Store (fts-search.js)
   Used by both index.html (Mobile PWA) and dashboard.html (Super Dashboard).
   Shares the exact same IndexedDB database ('second_brain_fts_v1') and
   provides multi-word, Hebrew-friendly (nikud & quotes normalized),
   Markdown-aware search matching, relevance scoring, and XSS-safe snippets.
   ========================================================================== */

(function () {
  'use strict';

  const FTS_DB_NAME = 'second_brain_fts_v1';
  const FTS_STORE_NAME = 'notes';

  // --- Shared IndexedDB Full-Text Search Store ---
  const FtsStore = {
    dbPromise: null,
    memoryFallback: new Map(),

    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve) => {
        if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
          resolve(null);
          return;
        }
        try {
          const req = window.indexedDB.open(FTS_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(FTS_STORE_NAME)) {
              db.createObjectStore(FTS_STORE_NAME, { keyPath: 'key' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      return this.dbPromise;
    },

    buildKey(cfg, path) {
      return `${cfg.ghRepo}:${cfg.ghBranch}:${path}`;
    },

    async getAllForRepo(cfg) {
      const prefix = `${cfg.ghRepo}:${cfg.ghBranch}:`;
      const db = await this.open();
      if (!db) {
        const map = new Map();
        for (const [k, v] of this.memoryFallback.entries()) {
          if (k.startsWith(prefix)) map.set(k.slice(prefix.length), v);
        }
        return map;
      }
      return new Promise((resolve) => {
        const map = new Map();
        try {
          const tx = db.transaction(FTS_STORE_NAME, 'readonly');
          const store = tx.objectStore(FTS_STORE_NAME);
          const req = store.openCursor();
          req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
              if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
                map.set(cursor.key.slice(prefix.length), cursor.value);
              }
              cursor.continue();
            } else {
              resolve(map);
            }
          };
          req.onerror = () => resolve(map);
        } catch {
          resolve(map);
        }
      });
    },

    async put(cfg, path, sha, rawMarkdown, meta, bodyText) {
      const key = this.buildKey(cfg, path);
      const record = { key, sha, rawMarkdown, meta, bodyText };
      this.memoryFallback.set(key, record);
      const db = await this.open();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(FTS_STORE_NAME, 'readwrite');
          tx.objectStore(FTS_STORE_NAME).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },

    async remove(cfg, paths) {
      const list = Array.isArray(paths) ? paths : [];
      for (const p of list) {
        this.memoryFallback.delete(this.buildKey(cfg, p));
      }
      const db = await this.open();
      if (!db || list.length === 0) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(FTS_STORE_NAME, 'readwrite');
          const store = tx.objectStore(FTS_STORE_NAME);
          for (const p of list) store.delete(this.buildKey(cfg, p));
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },

    async clearAll() {
      this.memoryFallback.clear();
      const db = await this.open();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(FTS_STORE_NAME, 'readwrite');
          tx.objectStore(FTS_STORE_NAME).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  };

  // --- Markdown & Hebrew Normalization Helpers ---
  function stripMarkdownForSearch(md) {
    return (md || '')
      .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 $2')
      .replace(/`{3}\w*/g, ' ')
      .replace(/[#*_`~>\[\]()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeDisplayQuotesAndNikud(str) {
    return (str || '')
      .replace(/[\u0591-\u05C7]/g, '')
      .replace(/[״”“„]/g, '"')
      .replace(/[׳’‘]/g, "'");
  }

  function normalizeSearchText(str) {
    return normalizeDisplayQuotesAndNikud(str)
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenizeQuery(rawQuery) {
    const norm = normalizeSearchText(rawQuery);
    if (!norm) return [];
    return norm.split(/\s+/).filter(Boolean);
  }

  function escapeRegExp(str) {
    return (str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // --- Multi-Word Matching & Relevance Scoring ---
  function matchNoteQuery(note, tokens) {
    if (!tokens || tokens.length === 0) {
      return { matched: true, score: 0, matchedInBody: false };
    }

    const title = normalizeSearchText(note?.meta?.title || '');
    const tags = normalizeSearchText((note?.meta?.tags || []).join(' '));
    const source = normalizeSearchText(note?.meta?.source || '');
    const pathText = normalizeSearchText(`${note?.folder || ''} ${note?.name || ''} ${note?.path || ''}`);
    const bodyPlain = normalizeSearchText(stripMarkdownForSearch(note?.bodyText || ''));

    const haystack = `${title} ${tags} ${source} ${pathText} ${bodyPlain}`;
    const allMatched = tokens.every((t) => haystack.includes(t));
    if (!allMatched) {
      return { matched: false, score: 0, matchedInBody: false };
    }

    let score = 0;
    let matchedInBody = false;
    for (const t of tokens) {
      if (title.includes(t)) score += 10;
      if (tags.includes(t)) score += 6;
      if (source.includes(t) || pathText.includes(t)) score += 4;
      if (bodyPlain.includes(t)) {
        score += 2;
        matchedInBody = true;
      }
    }

    return { matched: true, score, matchedInBody };
  }

  // --- XSS-Safe Highlighted Snippet Builder ---
  function buildSnippetFragment(bodyText, rawQuery) {
    const tokens = tokenizeQuery(rawQuery);
    if (!bodyText || tokens.length === 0) return null;

    const cleanPlain = normalizeDisplayQuotesAndNikud(stripMarkdownForSearch(bodyText))
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanPlain) return null;

    const lower = cleanPlain.toLowerCase();
    let idx = -1;
    for (const token of tokens) {
      const pos = lower.indexOf(token);
      if (pos !== -1 && (idx === -1 || pos < idx)) {
        idx = pos;
      }
    }
    if (idx === -1) return null;

    const start = Math.max(0, idx - 38);
    const end = Math.min(cleanPlain.length, idx + 110);
    const windowText = cleanPlain.slice(start, end);

    const p = document.createElement('p');
    p.className = 'text-[11px] text-slate-400 leading-relaxed line-clamp-2 mt-1';

    if (start > 0) p.appendChild(document.createTextNode('...'));

    const uniqueSortedTokens = Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(${uniqueSortedTokens.map(escapeRegExp).join('|')})`, 'gi');

    let lastIndex = 0;
    let match;
    while ((match = pattern.exec(windowText)) !== null) {
      if (match.index > lastIndex) {
        p.appendChild(document.createTextNode(windowText.slice(lastIndex, match.index)));
      }
      const mark = document.createElement('mark');
      mark.className = 'fts-hit';
      mark.textContent = match[0];
      p.appendChild(mark);
      lastIndex = match.index + match[0].length;
      if (match[0].length === 0) pattern.lastIndex++;
    }
    if (lastIndex < windowText.length) {
      p.appendChild(document.createTextNode(windowText.slice(lastIndex)));
    }

    if (end < cleanPlain.length) p.appendChild(document.createTextNode('...'));

    return p;
  }

  window.SBFtsSearch = {
    FtsStore,
    stripMarkdownForSearch,
    normalizeSearchText,
    tokenizeQuery,
    matchNoteQuery,
    buildSnippetFragment
  };
})();
