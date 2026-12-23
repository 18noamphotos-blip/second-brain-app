/* ==========================================================================
   Second Brain — Super Dashboard (dashboard.js)
   Modular, RTL-first, Private-Repo-Only, IndexedDB Full-Text Search,
   Live Split-Screen Markdown Editor, Folder/Note Management & Gemini AI.
   ========================================================================== */

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3.1-flash-lite-preview',
  'gemini-3-pro-preview',
  'gemini-2.5-flash-preview-05-20',
  'gemini-2.5-flash-preview-09-2025',
  'gemini-2.5-flash-lite-preview-09-2025'
]);
const STATIC_FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite'
];

function isDeprecatedGeminiModel(modelId) {
  const id = (modelId || '').trim().replace(/^models\//, '').toLowerCase();
  if (!id) return true;
  if (DEPRECATED_GEMINI_MODELS.has(id)) return true;
  if (/^gemini-(?:1\.0|1\.5|2\.0)-/i.test(id)) return true;
  return false;
}
const FTS_DB_NAME = 'second_brain_fts_v1';
const FTS_STORE_NAME = 'notes';
const HYDRATION_CONCURRENCY = 5;
const MAX_IMAGE_DIMENSION = 1600;
const IMAGE_JPEG_QUALITY = 0.82;

// --- Inline SVG Icons ---
const SVG_PATHS = {
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  fileText: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  sparkles: '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
  externalLink: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" x2="21" y1="14" y2="3"/>',
  share2: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>'
};

function createSvgIcon(name, className = 'w-4 h-4') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  svg.innerHTML = SVG_PATHS[name] || SVG_PATHS.fileText;
  return svg;
}

// --- Application State ---
let isRepoVerifiedPrivate = false;
let allRepoBlobs = [];       // [{ path, sha }]
let allNotes = [];           // [{ path, folder, name, sha, meta, rawMarkdown, bodyText }]
let hydrationRunId = 0;

// Filters & Navigation State
let activeFolderFilter = '__ALL__'; // '__ALL__' or folder name
let activeTypeFilter = 'all';       // 'all' | 'prompt' | 'link' | 'image' | 'audio' | 'note'
let activeTagFilter = '';
let searchQuery = '';

// Active Note & Editor State
let currentNotePath = '';
let currentNoteSha = '';
let currentNoteRaw = '';
let isNewNoteDraft = false;
let isEditorMode = false;
let isRawYamlMode = false;
let editorTags = [];
let editorInitialSnapshot = '';
let previewDebounceTimer = null;
let activeReaderBlobUrls = [];
const privateImageBlobCache = new Map();

// Delete & Gemini Modal State
let pendingDeleteAction = null;
let isDeletingNow = false;
let gemSelectedImage = null;
let cachedGeminiModels = { apiKey: '', models: [] };
let toastTimer = null;

// --- Config Helpers (Exact shared localStorage keys with index.html) ---
function getConfig() {
  const storedModel = (localStorage.getItem('sb_gemini_model') || '').trim().replace(/^models\//, '');
  let geminiModel = storedModel;
  if (!geminiModel || isDeprecatedGeminiModel(geminiModel)) {
    geminiModel = DEFAULT_GEMINI_MODEL;
    try {
      localStorage.setItem('sb_gemini_model', geminiModel);
    } catch {
      // Ignore storage errors
    }
  }
  return {
    geminiKey: localStorage.getItem('sb_gemini_key') || '',
    geminiModel,
    ghToken: localStorage.getItem('sb_gh_token') || '',
    ghRepo: localStorage.getItem('sb_gh_repo') || '',
    ghBranch: localStorage.getItem('sb_gh_branch') || 'main'
  };
}

// --- Isolated GitHub Storage Adapter (ready for future Cloudflare Access swap) ---
const GitHubStorage = {
  headers(cfg, json = false) {
    const h = {
      Authorization: `Bearer ${cfg.ghToken}`,
      Accept: 'application/vnd.github+json'
    };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  },

  async checkPrivacy(cfg) {
    const res = await fetch(`https://api.github.com/repos/${cfg.ghRepo}`, {
      headers: this.headers(cfg),
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.private === true;
  },

  async getTree(cfg) {
    const url = `https://api.github.com/repos/${cfg.ghRepo}/git/trees/${encodeURIComponent(cfg.ghBranch)}?recursive=1`;
    const res = await fetch(url, { headers: this.headers(cfg), cache: 'no-store' });
    if (res.status === 404 || res.status === 409) return [];
    if (!res.ok) throw new Error(`שגיאה במשיכת עץ הקבצים (${res.status})`);
    const data = await res.json();
    return Array.isArray(data.tree) ? data.tree : [];
  },

  async getBlobText(cfg, sha) {
    const res = await fetch(`https://api.github.com/repos/${cfg.ghRepo}/git/blobs/${encodeURIComponent(sha)}`, {
      headers: this.headers(cfg)
    });
    if (!res.ok) throw new Error(`Blob HTTP ${res.status}`);
    const data = await res.json();
    return base64ToUtf8(data.content || '');
  },

  async getFileBase64(cfg, repoPath) {
    const apiUrl = `https://api.github.com/repos/${cfg.ghRepo}/contents/${encodeGithubPath(repoPath)}?ref=${encodeURIComponent(cfg.ghBranch)}`;
    const res = await fetch(apiUrl, { headers: this.headers(cfg), cache: 'no-store' });
    if (!res.ok) throw new Error(`שגיאה בטעינת הקובץ (${res.status})`);
    const data = await res.json();
    if (data.content && data.encoding === 'base64') {
      return { base64: data.content, htmlUrl: data.html_url || '', sha: data.sha || '' };
    }
    if (data.sha) {
      const blobRes = await fetch(`https://api.github.com/repos/${cfg.ghRepo}/git/blobs/${encodeURIComponent(data.sha)}`, {
        headers: this.headers(cfg)
      });
      if (!blobRes.ok) throw new Error(`שגיאה בטעינת Blob (${blobRes.status})`);
      const blobData = await blobRes.json();
      return { base64: blobData.content || '', htmlUrl: data.html_url || '', sha: data.sha || '' };
    }
    throw new Error('לא ניתן לקרוא את תוכן הקובץ מ-GitHub');
  },

  async putFile(cfg, path, base64Content, commitMsg, knownSha = undefined) {
    const apiUrl = `https://api.github.com/repos/${cfg.ghRepo}/contents/${encodeGithubPath(path)}`;
    let sha = knownSha;
    if (!sha) {
      const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.ghBranch)}`, {
        headers: this.headers(cfg),
        cache: 'no-store'
      });
      if (checkRes.ok) {
        const existing = await checkRes.json();
        sha = existing.sha;
      }
    }
    const body = { message: commitMsg, content: base64Content, branch: cfg.ghBranch };
    if (sha) body.sha = sha;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: this.headers(cfg, true),
      body: JSON.stringify(body)
    });
    if (!putRes.ok) {
      const err = await putRes.text();
      throw new Error(`שגיאה בשמירה ל-GitHub (${putRes.status}): ${err.slice(0, 160)}`);
    }
    return await putRes.json();
  },

  async deleteFile(cfg, path, sha, commitMsg) {
    const apiUrl = `https://api.github.com/repos/${cfg.ghRepo}/contents/${encodeGithubPath(path)}`;
    let activeSha = sha;
    if (!activeSha) {
      const metaRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.ghBranch)}`, {
        headers: this.headers(cfg),
        cache: 'no-store'
      });
      if (metaRes.status === 404) return true;
      if (!metaRes.ok) throw new Error(`לא ניתן לאתר קובץ למחיקה (${metaRes.status})`);
      const metaData = await metaRes.json();
      activeSha = metaData.sha;
    }

    const doDelete = (shaToUse) => fetch(apiUrl, {
      method: 'DELETE',
      headers: this.headers(cfg, true),
      body: JSON.stringify({ message: commitMsg, sha: shaToUse, branch: cfg.ghBranch })
    });

    let res = await doDelete(activeSha);
    if (res.status === 409) {
      const refreshRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.ghBranch)}`, {
        headers: this.headers(cfg),
        cache: 'no-store'
      });
      if (refreshRes.ok) {
        const fresh = await refreshRes.json();
        if (fresh.sha) res = await doDelete(fresh.sha);
      }
    }
    if (res.status === 404) return true;
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`שגיאה במחיקה מ-GitHub (${res.status}): ${err.slice(0, 160)}`);
    }
    return true;
  }
};

// --- IndexedDB Full-Text Search Store ---
const FtsStore = {
  dbPromise: null,
  memoryFallback: new Map(),

  open() {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve) => {
      if (!('indexedDB' in window)) {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(FTS_DB_NAME, 1);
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
    const db = await this.open();
    for (const p of paths) {
      this.memoryFallback.delete(this.buildKey(cfg, p));
    }
    if (!db || paths.length === 0) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(FTS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(FTS_STORE_NAME);
        for (const p of paths) store.delete(this.buildKey(cfg, p));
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

// --- Encoding & Path Helpers ---
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToUint8Array(base64) {
  const clean = (base64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64ToUtf8(base64) {
  return new TextDecoder('utf-8').decode(base64ToUint8Array(base64));
}

function encodeGithubPath(path) {
  return path.split('/').map((s) => encodeURIComponent(s)).join('/');
}

function resolveRepoRelativePath(mdFilePath, rawSrc) {
  const cleanSrc = (rawSrc || '').split('#')[0].split('?')[0].trim();
  let decodedSrc = cleanSrc;
  try { decodedSrc = decodeURIComponent(cleanSrc); } catch {}
  if (decodedSrc.startsWith('/')) return decodedSrc.replace(/^\/+/, '');
  const baseSegments = mdFilePath.split('/').slice(0, -1);
  const relSegments = decodedSrc.split('/');
  const resolved = [...baseSegments];
  for (const seg of relSegments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (resolved.length > 0) resolved.pop(); }
    else resolved.push(seg);
  }
  return resolved.join('/');
}

function getMimeTypeFromPath(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  const map = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon'
  };
  return map[ext] || 'image/png';
}

function adjustRelativeAssetsForMove(markdown, oldPath, newPath) {
  const oldInRoot = !oldPath.includes('/');
  const newInRoot = !newPath.includes('/');
  if (oldInRoot === newInRoot) return markdown;
  if (oldInRoot && !newInRoot) {
    return markdown.replace(/(!\[[^\]]*\]\()(?:\.\/)?(assets\/[^)]+\))/g, '$1../$2');
  }
  return markdown.replace(/(!\[[^\]]*\]\()\.\.\/(assets\/[^)]+\))/g, '$1$2');
}

function sanitizeFolderName(name) {
  return (name || '').trim().replace(/^\/+|\/+$/g, '').replace(/\s+/g, '-');
}

function sanitizeFilename(name) {
  let clean = (name || '').trim().replace(/^\/+|\/+$/g, '').replace(/[\\:*?"<>|]/g, '-');
  if (!clean) clean = `note-${Date.now()}.md`;
  if (!clean.toLowerCase().endsWith('.md')) clean += '.md';
  return clean;
}

// --- Toast & Box Status Helpers ---
function showToast(msg, type = 'success') {
  const el = document.getElementById('dashToast');
  const dot = document.getElementById('dashToastDot');
  const txt = document.getElementById('dashToastText');
  if (!el || !txt) return;
  txt.textContent = msg;
  dot.className = 'w-2 h-2 rounded-full shrink-0 ' + (
    type === 'error' ? 'bg-red-400' : type === 'info' ? 'bg-indigo-400' : 'bg-emerald-400'
  );
  el.classList.remove('hidden');
  el.classList.add('flex');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
    el.classList.remove('flex');
  }, 3000);
}

function setBoxStatus(elementId, msg, type = 'info') {
  const box = document.getElementById(elementId);
  if (!box) return;
  if (!msg) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove(
    'hidden',
    'bg-slate-900', 'border-slate-700', 'text-slate-200',
    'bg-red-950/60', 'border-red-500/40', 'text-red-200',
    'bg-emerald-950/60', 'border-emerald-500/40', 'text-emerald-200'
  );
  if (type === 'error') box.classList.add('bg-red-950/60', 'border-red-500/40', 'text-red-200');
  else if (type === 'success') box.classList.add('bg-emerald-950/60', 'border-emerald-500/40', 'text-emerald-200');
  else box.classList.add('bg-slate-900', 'border-slate-700', 'text-slate-200');
  box.textContent = msg;
}

// --- YAML Frontmatter Parser & Serializer ---
function stripQuotes(str) {
  const s = (str || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function parseFrontmatter(rawMarkdown) {
  const cleaned = (rawMarkdown || '').replace(/^\uFEFF/, '');
  const match = cleaned.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { meta: null, body: cleaned };

  const yamlText = match[1];
  const body = cleaned.slice(match[0].length);
  const meta = { title: '', date: '', source: '', tags: [] };
  const lines = yamlText.split(/\r?\n/);
  let inTagsList = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (inTagsList) {
      const itemMatch = trimmed.match(/^-\s+(.+)$/);
      if (itemMatch) {
        const val = stripQuotes(itemMatch[1]);
        if (val) meta.tags.push(val);
        continue;
      }
      inTagsList = false;
    }
    const kvMatch = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].toLowerCase();
    const rawVal = kvMatch[2].trim();

    if (key === 'title') meta.title = stripQuotes(rawVal);
    else if (key === 'date' || key === 'created') { if (!meta.date) meta.date = stripQuotes(rawVal); }
    else if (key === 'source' || key === 'url') { if (!meta.source) meta.source = stripQuotes(rawVal); }
    else if (key === 'tags') {
      if (!rawVal) inTagsList = true;
      else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const inner = rawVal.slice(1, -1).trim();
        if (inner) meta.tags.push(...inner.split(',').map((t) => stripQuotes(t)).filter(Boolean));
      } else {
        meta.tags.push(...rawVal.split(',').map((t) => stripQuotes(t)).filter(Boolean));
      }
    }
  }

  const hasAnyMeta = Boolean(meta.title || meta.date || meta.source || meta.tags.length > 0);
  return { meta: hasAnyMeta ? meta : null, body };
}

function yamlQuote(val) {
  const s = (val || '').trim();
  if (!s) return '""';
  if (/[:#[\]{}&*!|>'"%@`\n]/.test(s)) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

function serializeFrontmatter(meta, body) {
  const lines = ['---'];
  if (meta.title) lines.push(`title: ${yamlQuote(meta.title)}`);
  if (meta.date) lines.push(`date: ${meta.date}`);
  if (Array.isArray(meta.tags) && meta.tags.length > 0) {
    lines.push(`tags: [${meta.tags.map((t) => yamlQuote(t)).join(', ')}]`);
  } else {
    lines.push('tags: []');
  }
  if (meta.source) lines.push(`source: ${yamlQuote(meta.source)}`);
  lines.push('---', '');
  return lines.join('\n') + (body || '').replace(/^\r?\n/, '');
}

function extractNoteMetadata(rawMarkdown) {
  const { meta, body } = parseFrontmatter(rawMarkdown || '');
  let title = (meta?.title || '').trim();
  if (!title && body) {
    const h1 = body.match(/^\s*#\s+(.+?)\s*$/m);
    if (h1) title = h1[1].replace(/\*\*|__/g, '').trim();
  }
  const tags = Array.isArray(meta?.tags) ? meta.tags : [];
  const source = (meta?.source || '').trim();
  const date = (meta?.date || '').trim();
  const hasPrompt =
    /prompt|פרומפט/i.test(`${title} ${source} ${tags.join(' ')}`) ||
    /##\s*.*(?:פרומפט|prompt)/i.test(body || '');
  const hasImage = /!\[[^\]]*\]\([^)]+\)/.test(body || '');
  return { title, date, source, tags, hasFrontmatter: Boolean(meta), hasPrompt, hasImage };
}

function detectNoteType(note) {
  const meta = note.meta || {};
  const source = (meta.source || '').toLowerCase();
  const title = (meta.title || '').toLowerCase();
  const tagsStr = (meta.tags || []).join(' ').toLowerCase();
  const name = (note.name || '').toLowerCase();

  if (meta.hasPrompt || /prompt|פרומפט/i.test(`${title} ${name} ${tagsStr}`)) {
    return { key: 'prompt', icon: 'sparkles', colorClass: 'text-violet-400', label: 'פרומפט' };
  }
  if (/voice|audio|הקלט/i.test(source)) {
    return { key: 'audio', icon: 'mic', colorClass: 'text-amber-400', label: 'הקלטה' };
  }
  if (/^https?:\/\//i.test(source) || /לינק|קישור/i.test(title)) {
    return { key: 'link', icon: 'link', colorClass: 'text-emerald-400', label: 'קישור' };
  }
  if (/image|photo|screenshot|תמונה|צילום/i.test(source) || meta.hasImage) {
    return { key: 'image', icon: 'image', colorClass: 'text-sky-400', label: 'תמונה' };
  }
  return { key: 'note', icon: 'fileText', colorClass: 'text-slate-400', label: 'פתק' };
}

function getFallbackDisplayName(note) {
  return (note.name || '').replace(/\.md$/i, '').replace(/[-_]+/g, ' ');
}

function shouldHideNote(note) {
  return note.folder === '(ראשי)' && note.name.toLowerCase() === 'readme.md' && !note.meta?.hasFrontmatter;
}

// --- Header & Privacy Verification ---
function updateHeaderStatus(state, repoName = '') {
  const dot = document.getElementById('headerStatusDot');
  const shortText = document.getElementById('headerStatusShort');
  const settingsBadge = document.getElementById('repoStatusBadge');
  const settingsCard = document.getElementById('settingsRepoStatusCard');
  const settingsRepoLabel = document.getElementById('settingsRepoNameLabel');
  const alertBanner = document.getElementById('publicRepoAlert');
  const cfg = getConfig();

  alertBanner.classList.add('hidden');
  if (settingsRepoLabel) {
    settingsRepoLabel.textContent = (repoName || cfg.ghRepo)
      ? `${repoName || cfg.ghRepo} (${cfg.ghBranch})`
      : 'לא הוגדר מאגר';
  }

  if (state === 'checking') {
    dot.className = 'w-2 h-2 rounded-full bg-slate-400 animate-pulse';
    shortText.textContent = 'בודק';
    shortText.className = 'text-[11px] font-medium text-slate-300';
    if (settingsBadge) settingsBadge.textContent = 'בודק שהמאגר פרטי...';
  } else if (state === 'private') {
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    shortText.textContent = 'מסונכרן';
    shortText.className = 'text-[11px] font-medium text-emerald-300';
    if (settingsBadge) {
      settingsBadge.textContent = 'פרטי ומאובטח (Private)';
      settingsBadge.className = 'text-xs font-semibold text-emerald-400';
    }
    if (settingsCard) settingsCard.className = 'rounded-xl p-3 border border-emerald-500/35 bg-emerald-950/25 space-y-1';
  } else if (state === 'public') {
    dot.className = 'w-2 h-2 rounded-full bg-red-500 animate-pulse';
    shortText.textContent = 'ציבורי!';
    shortText.className = 'text-[11px] font-semibold text-red-300';
    if (settingsBadge) {
      settingsBadge.textContent = 'מאגר ציבורי — חסום לשמירה';
      settingsBadge.className = 'text-xs font-semibold text-red-400';
    }
    if (settingsCard) settingsCard.className = 'rounded-xl p-3 border border-red-500/50 bg-red-950/35 space-y-1';
    alertBanner.classList.remove('hidden');
  } else if (state === 'error') {
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    shortText.textContent = 'שגיאה';
    shortText.className = 'text-[11px] font-medium text-amber-300';
    if (settingsBadge) {
      settingsBadge.textContent = 'שגיאת גישה למאגר (בדוק טוקן/שם)';
      settingsBadge.className = 'text-xs font-semibold text-amber-300';
    }
  } else {
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    shortText.textContent = 'הגדרות';
    shortText.className = 'text-[11px] font-medium text-amber-300';
    if (settingsBadge) {
      settingsBadge.textContent = 'נדרשת הגדרת מפתחות';
      settingsBadge.className = 'text-xs font-semibold text-amber-300';
    }
  }
}

async function verifyRepoPrivacy() {
  const cfg = getConfig();
  if (!cfg.ghToken || !cfg.ghRepo) {
    isRepoVerifiedPrivate = false;
    updateHeaderStatus('missing');
    return false;
  }
  updateHeaderStatus('checking', cfg.ghRepo);
  try {
    const isPriv = await GitHubStorage.checkPrivacy(cfg);
    isRepoVerifiedPrivate = isPriv;
    updateHeaderStatus(isPriv ? 'private' : 'public', cfg.ghRepo);
    return isPriv;
  } catch {
    isRepoVerifiedPrivate = false;
    updateHeaderStatus('error', cfg.ghRepo);
    return false;
  }
}

async function ensurePrivateRepoBeforeWrite() {
  if (isRepoVerifiedPrivate) return true;
  return await verifyRepoPrivacy();
}

// --- Load Repository Tree & Hydrate IndexedDB FTS ---
async function loadRepositoryData(forceRefresh = false) {
  const cfg = getConfig();
  const refreshIcon = document.getElementById('refreshRepoIcon');
  const refreshBtn = document.getElementById('refreshRepoBtn');

  if (!cfg.ghToken || !cfg.ghRepo) {
    allNotes = [];
    allRepoBlobs = [];
    renderAllViews();
    setBoxStatus('listStatusBox', 'הגדר GitHub Token ומאגר פרטי בהגדרות כדי לטעון את הפתקים.', 'info');
    return;
  }

  if (forceRefresh) privateImageBlobCache.clear();
  if (refreshBtn) refreshBtn.disabled = true;
  if (refreshIcon) refreshIcon.classList.add('animate-spin');
  setBoxStatus('listStatusBox', 'טוען נתונים מ-GitHub...', 'info');

  try {
    const [tree, cachedMap] = await Promise.all([
      GitHubStorage.getTree(cfg),
      FtsStore.getAllForRepo(cfg)
    ]);

    allRepoBlobs = tree
      .filter((item) => item.type === 'blob' && typeof item.path === 'string')
      .map((item) => ({ path: item.path, sha: item.sha }));

    const validPaths = new Set();
    allNotes = tree
      .filter((item) => item.type === 'blob' && typeof item.path === 'string' && item.path.toLowerCase().endsWith('.md'))
      .map((item) => {
        validPaths.add(item.path);
        const lastSlash = item.path.lastIndexOf('/');
        const folder = lastSlash === -1 ? '(ראשי)' : item.path.slice(0, lastSlash);
        const name = lastSlash === -1 ? item.path : item.path.slice(lastSlash + 1);
        const cached = cachedMap.get(item.path);
        const hit = cached && cached.sha === item.sha;
        return {
          path: item.path,
          folder,
          name,
          sha: item.sha,
          meta: hit ? cached.meta : null,
          rawMarkdown: hit ? cached.rawMarkdown : '',
          bodyText: hit ? cached.bodyText : ''
        };
      });

    // Prune deleted paths from IndexedDB
    const stalePaths = [];
    for (const cachedPath of cachedMap.keys()) {
      if (!validPaths.has(cachedPath)) stalePaths.push(cachedPath);
    }
    if (stalePaths.length > 0) FtsStore.remove(cfg, stalePaths);

    setBoxStatus('listStatusBox', '', 'info');
    renderAllViews();

    const uncached = allNotes.filter((n) => !n.rawMarkdown);
    if (uncached.length > 0) {
      hydrateFtsIndex(cfg, uncached);
    } else {
      document.getElementById('ftsProgressPill').classList.add('hidden');
    }
  } catch (err) {
    setBoxStatus('listStatusBox', err.message, 'error');
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
    if (refreshIcon) refreshIcon.classList.remove('animate-spin');
  }
}

async function hydrateFtsIndex(cfg, notesToFetch) {
  const runId = ++hydrationRunId;
  const pill = document.getElementById('ftsProgressPill');
  const txt = document.getElementById('ftsProgressText');
  const total = notesToFetch.length;
  let completed = 0;

  pill.classList.remove('hidden');
  pill.classList.add('inline-flex');
  txt.textContent = `ממפתח חיפוש (0/${total})`;

  let cursor = 0;
  async function worker() {
    while (cursor < notesToFetch.length) {
      if (runId !== hydrationRunId) return;
      const note = notesToFetch[cursor++];
      try {
        const rawMarkdown = await GitHubStorage.getBlobText(cfg, note.sha);
        const extracted = extractNoteMetadata(rawMarkdown);
        const { body } = parseFrontmatter(rawMarkdown);
        note.rawMarkdown = rawMarkdown;
        note.meta = extracted;
        note.bodyText = body || '';
        await FtsStore.put(cfg, note.path, note.sha, rawMarkdown, extracted, note.bodyText);
      } catch {
        // Skip failed blob gracefully
      } finally {
        completed++;
        if (runId === hydrationRunId) {
          txt.textContent = `ממפתח חיפוש (${completed}/${total})`;
        }
      }
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(HYDRATION_CONCURRENCY, total); i++) workers.push(worker());
  await Promise.all(workers);

  if (runId === hydrationRunId) {
    pill.classList.add('hidden');
    pill.classList.remove('inline-flex');
    renderAllViews();
  }
}

// --- Rendering: Sidebar, Notes List, Overview ---
function getVisibleNotes() {
  return allNotes.filter((n) => !shouldHideNote(n));
}

function getUniqueFolders(visibleNotes) {
  const counts = new Map();
  for (const n of visibleNotes) {
    counts.set(n.folder, (counts.get(n.folder) || 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => {
    if (a[0] === '(ראשי)') return 1;
    if (b[0] === '(ראשי)') return -1;
    return a[0].localeCompare(b[0], undefined, { numeric: true });
  });
}

function renderAllViews() {
  const visible = getVisibleNotes();
  renderSidebar(visible);
  renderNotesList();
  renderOverview(visible);
  updateFoldersDatalist(visible);
}

function updateFoldersDatalist(visible) {
  const dl = document.getElementById('foldersDatalist');
  if (!dl) return;
  const folders = getUniqueFolders(visible).map(([f]) => f).filter((f) => f !== '(ראשי)');
  dl.innerHTML = '';
  for (const f of folders) {
    const opt = document.createElement('option');
    opt.value = f;
    dl.appendChild(opt);
  }
}

function renderSidebar(visible) {
  document.getElementById('allNotesCountBadge').textContent = String(visible.length);

  // Highlight active top nav
  const navAll = document.getElementById('navAllNotesBtn');
  if (activeFolderFilter === '__ALL__') {
    navAll.className = 'w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-50 transition';
  } else {
    navAll.className = 'w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800/80 transition';
  }

  // Folders Tree
  const foldersEl = document.getElementById('sidebarFoldersList');
  foldersEl.innerHTML = '';
  const folders = getUniqueFolders(visible);

  for (const [folderName, count] of folders) {
    const isActive = activeFolderFilter === folderName;
    const row = document.createElement('div');
    row.className = `group flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 cursor-pointer transition ${
      isActive ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/35' : 'text-slate-300 hover:bg-slate-800/70'
    }`;
    row.onclick = () => selectFolderFilter(folderName);

    const left = document.createElement('div');
    left.className = 'flex items-center gap-2 min-w-0';
    left.appendChild(createSvgIcon('folder', 'w-3.5 h-3.5 text-indigo-400 shrink-0'));
    const label = document.createElement('span');
    label.className = 'text-xs truncate' + (folderName === '(ראשי)' ? '' : ' font-mono');
    if (folderName !== '(ראשי)') label.dir = 'ltr';
    label.textContent = folderName;
    left.appendChild(label);

    const right = document.createElement('div');
    right.className = 'flex items-center gap-0.5 shrink-0';

    const shareFolderBtn = document.createElement('button');
    shareFolderBtn.type = 'button';
    shareFolderBtn.title = `שתף תיקייה "${folderName}"`;
    shareFolderBtn.className = 'opacity-0 group-hover:opacity-100 w-6 h-6 rounded-md text-slate-400 hover:text-sky-300 hover:bg-sky-950/70 flex items-center justify-center transition';
    shareFolderBtn.appendChild(createSvgIcon('share2', 'w-3 h-3'));
    shareFolderBtn.onclick = (e) => {
      e.stopPropagation();
      const folderFiles = visible.filter((n) => n.folder === folderName);
      if (window.SBShareCalendar) window.SBShareCalendar.openShareModalForFolder({ folderName, files: folderFiles });
    };
    right.appendChild(shareFolderBtn);

    const calFolderBtn = document.createElement('button');
    calFolderBtn.type = 'button';
    calFolderBtn.title = `הוסף ליומן Google עבור "${folderName}"`;
    calFolderBtn.className = 'opacity-0 group-hover:opacity-100 w-6 h-6 rounded-md text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/70 flex items-center justify-center transition';
    calFolderBtn.appendChild(createSvgIcon('calendar', 'w-3 h-3'));
    calFolderBtn.onclick = (e) => {
      e.stopPropagation();
      const folderFiles = visible.filter((n) => n.folder === folderName);
      if (window.SBShareCalendar) window.SBShareCalendar.openCalendarForFolder({ folderName, files: folderFiles });
    };
    right.appendChild(calFolderBtn);

    if (folderName !== '(ראשי)') {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.title = `מחק תיקייה "${folderName}"`;
      delBtn.className = 'opacity-0 group-hover:opacity-100 w-6 h-6 rounded-md text-slate-400 hover:text-red-300 hover:bg-red-950/70 flex items-center justify-center transition';
      delBtn.appendChild(createSvgIcon('trash', 'w-3 h-3'));
      delBtn.onclick = (e) => {
        e.stopPropagation();
        requestDeleteFolder(folderName);
      };
      right.appendChild(delBtn);
    }
    const badge = document.createElement('span');
    badge.className = 'text-[10px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded-full';
    badge.textContent = String(count);
    right.appendChild(badge);

    row.append(left, right);
    foldersEl.appendChild(row);
  }

  // Content Types
  const typeCounts = { all: visible.length, prompt: 0, link: 0, image: 0, audio: 0, note: 0 };
  for (const n of visible) typeCounts[detectNoteType(n).key]++;

  const typeDefs = [
    { key: 'all', label: 'הכל' },
    { key: 'prompt', label: 'פרומפטים' },
    { key: 'link', label: 'קישורים' },
    { key: 'image', label: 'תמונות' },
    { key: 'audio', label: 'הקלטות' },
    { key: 'note', label: 'פתקים' }
  ];
  const typesEl = document.getElementById('sidebarTypesList');
  typesEl.innerHTML = '';
  for (const t of typeDefs) {
    const active = activeTypeFilter === t.key;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.onclick = () => selectTypeFilter(t.key);
    btn.className = `flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition border ${
      active
        ? 'bg-indigo-600/20 text-indigo-200 border-indigo-500/40'
        : 'bg-slate-900/60 text-slate-300 border-slate-800 hover:bg-slate-800'
    }`;
    const sp1 = document.createElement('span');
    sp1.textContent = t.label;
    const sp2 = document.createElement('span');
    sp2.className = 'text-[10px] text-slate-400';
    sp2.textContent = String(typeCounts[t.key] || 0);
    btn.append(sp1, sp2);
    typesEl.appendChild(btn);
  }

  // Tags Cloud
  const tagCounts = new Map();
  for (const n of visible) {
    for (const tag of (n.meta?.tags || [])) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }
  const sortedTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 30);
  const tagsEl = document.getElementById('sidebarTagsCloud');
  tagsEl.innerHTML = '';
  document.getElementById('clearTagFilterBtn').classList.toggle('hidden', !activeTagFilter);

  if (sortedTags.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'text-[11px] text-slate-500';
    empty.textContent = 'אין תגיות עדיין';
    tagsEl.appendChild(empty);
  } else {
    for (const [tag, count] of sortedTags) {
      const active = activeTagFilter === tag;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.onclick = () => selectTagFilter(active ? '' : tag);
      pill.className = `text-[11px] px-2 py-0.5 rounded-full border transition ${
        active
          ? 'bg-indigo-600 text-white border-indigo-400 font-semibold'
          : 'bg-slate-900 text-indigo-200 border-slate-700/80 hover:border-indigo-500/50'
      }`;
      pill.textContent = `#${tag} (${count})`;
      tagsEl.appendChild(pill);
    }
  }
}

function buildSnippetFragment(bodyText, query) {
  if (!bodyText || !query) return null;
  const plain = bodyText.replace(/[#*_`>\[\]()!]/g, ' ').replace(/\s+/g, ' ').trim();
  const idx = plain.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return null;

  const start = Math.max(0, idx - 42);
  const end = Math.min(plain.length, idx + query.length + 68);
  const before = (start > 0 ? '...' : '') + plain.slice(start, idx);
  const match = plain.slice(idx, idx + query.length);
  const after = plain.slice(idx + query.length, end) + (end < plain.length ? '...' : '');

  const p = document.createElement('p');
  p.className = 'text-[11px] text-slate-400 leading-relaxed line-clamp-2 mt-1';
  p.append(document.createTextNode(before));
  const mark = document.createElement('mark');
  mark.className = 'fts-hit';
  mark.textContent = match;
  p.append(mark, document.createTextNode(after));
  return p;
}

function renderNotesList() {
  const visible = getVisibleNotes();
  const dateDays = document.getElementById('dateFilterSelect')?.value || 'all';
  const sortOrder = document.getElementById('sortOrderSelect')?.value || 'newest';
  const q = searchQuery.trim().toLowerCase();

  document.getElementById('dashClearSearchBtn').classList.toggle('hidden', !q);
  const hasFilters = activeFolderFilter !== '__ALL__' || activeTypeFilter !== 'all' || Boolean(activeTagFilter) || dateDays !== 'all' || Boolean(q);
  document.getElementById('resetAllFiltersBtn').classList.toggle('hidden', !hasFilters);

  const nowMs = Date.now();
  const cutoffMs = dateDays === 'all' ? 0 : nowMs - (parseInt(dateDays, 10) * 86400000);

  let filtered = visible.filter((n) => {
    if (activeFolderFilter !== '__ALL__' && n.folder !== activeFolderFilter) return false;
    if (activeTypeFilter !== 'all' && detectNoteType(n).key !== activeTypeFilter) return false;
    if (activeTagFilter && !(n.meta?.tags || []).includes(activeTagFilter)) return false;
    if (cutoffMs > 0) {
      const dStr = (n.meta?.date || '').trim();
      const dMs = dStr ? Date.parse(dStr) : NaN;
      if (isNaN(dMs) || dMs < cutoffMs) return false;
    }
    if (q) {
      const title = (n.meta?.title || '').toLowerCase();
      const tags = (n.meta?.tags || []).join(' ').toLowerCase();
      const body = (n.bodyText || '').toLowerCase();
      const path = (n.path || '').toLowerCase();
      if (!title.includes(q) && !tags.includes(q) && !body.includes(q) && !path.includes(q)) {
        return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sortOrder === 'title') {
      return (a.meta?.title || a.name).localeCompare(b.meta?.title || b.name, 'he', { numeric: true });
    }
    const dA = (a.meta?.date || '').trim();
    const dB = (b.meta?.date || '').trim();
    if (dA && dB && dA !== dB) return sortOrder === 'oldest' ? dA.localeCompare(dB) : dB.localeCompare(dA);
    if (dA && !dB) return -1;
    if (!dA && dB) return 1;
    return (a.meta?.title || a.name).localeCompare(b.meta?.title || b.name, 'he', { numeric: true });
  });

  const summaryParts = [`${filtered.length} פתקים`];
  if (activeFolderFilter !== '__ALL__') summaryParts.push(`תיקייה: ${activeFolderFilter}`);
  if (activeTagFilter) summaryParts.push(`#${activeTagFilter}`);
  document.getElementById('activeFilterSummary').textContent = summaryParts.join(' • ');

  const container = document.getElementById('notesListContainer');
  container.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'p-8 text-center text-xs text-slate-400 space-y-2';
    empty.textContent = visible.length === 0 ? 'אין פתקים להצגה עדיין.' : 'לא נמצאו פתקים תואמים לסינון הנוכחי.';
    container.appendChild(empty);
    return;
  }

  for (const note of filtered) {
    const isSelected = note.path === currentNotePath && !isNewNoteDraft;
    const typeInfo = detectNoteType(note);

    const btn = document.createElement('div');
    btn.setAttribute('role', 'button');
    btn.tabIndex = 0;
    btn.onclick = () => openNote(note.path);
    btn.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNote(note.path); } };
    btn.className = `group w-full text-right p-3.5 transition block cursor-pointer ${
      isSelected ? 'bg-indigo-600/15 border-r-2 border-indigo-400' : 'hover:bg-slate-900/90'
    }`;

    const topRow = document.createElement('div');
    topRow.className = 'flex items-start gap-2';
    const iconSpan = document.createElement('span');
    iconSpan.className = `mt-0.5 shrink-0 ${typeInfo.colorClass}`;
    iconSpan.title = typeInfo.label;
    iconSpan.appendChild(createSvgIcon(typeInfo.icon, 'w-4 h-4'));

    const titleEl = document.createElement('p');
    titleEl.className = 'text-xs sm:text-sm font-semibold text-slate-100 leading-snug line-clamp-2 flex-1';
    titleEl.textContent = note.meta?.title || getFallbackDisplayName(note);

    const quickActions = document.createElement('div');
    quickActions.className = 'opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0 transition';

    const shareRowBtn = document.createElement('button');
    shareRowBtn.type = 'button';
    shareRowBtn.title = 'שתף פתק';
    shareRowBtn.className = 'w-6 h-6 rounded-md text-slate-400 hover:text-sky-300 hover:bg-sky-950/70 flex items-center justify-center transition';
    shareRowBtn.appendChild(createSvgIcon('share2', 'w-3.5 h-3.5'));
    shareRowBtn.onclick = (e) => {
      e.stopPropagation();
      if (window.SBShareCalendar) {
        window.SBShareCalendar.openShareModalForNote({
          path: note.path,
          title: note.meta?.title || getFallbackDisplayName(note),
          rawMarkdown: note.rawMarkdown || ''
        });
      }
    };

    const calRowBtn = document.createElement('button');
    calRowBtn.type = 'button';
    calRowBtn.title = 'הוסף ליומן Google';
    calRowBtn.className = 'w-6 h-6 rounded-md text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/70 flex items-center justify-center transition';
    calRowBtn.appendChild(createSvgIcon('calendar', 'w-3.5 h-3.5'));
    calRowBtn.onclick = (e) => {
      e.stopPropagation();
      if (window.SBShareCalendar) {
        window.SBShareCalendar.openCalendarForNote({
          path: note.path,
          title: note.meta?.title || getFallbackDisplayName(note),
          rawMarkdown: note.rawMarkdown || ''
        });
      }
    };

    quickActions.append(shareRowBtn, calRowBtn);
    topRow.append(iconSpan, titleEl, quickActions);
    btn.appendChild(topRow);

    const metaRow = document.createElement('div');
    metaRow.className = 'flex items-center flex-wrap gap-2 mt-1.5 text-[11px] text-slate-400';
    const folderPill = document.createElement('span');
    folderPill.className = 'font-mono text-indigo-300/90 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded';
    folderPill.dir = 'ltr';
    folderPill.textContent = note.folder;
    metaRow.appendChild(folderPill);

    if (note.meta?.date) {
      const dateSpan = document.createElement('span');
      dateSpan.textContent = note.meta.date;
      metaRow.appendChild(dateSpan);
    }
    btn.appendChild(metaRow);

    if (q) {
      const snippet = buildSnippetFragment(note.bodyText, q);
      if (snippet) btn.appendChild(snippet);
    }

    container.appendChild(btn);
  }
}

function renderOverview(visible) {
  const folders = getUniqueFolders(visible);
  const promptsCount = visible.filter((n) => detectNoteType(n).key === 'prompt').length;
  const tagSet = new Set();
  for (const n of visible) for (const t of (n.meta?.tags || [])) tagSet.add(t);

  document.getElementById('statTotalNotes').textContent = String(visible.length);
  document.getElementById('statTotalFolders').textContent = String(folders.length);
  document.getElementById('statTotalPrompts').textContent = String(promptsCount);
  document.getElementById('statTotalTags').textContent = String(tagSet.size);

  // Recent 8 notes
  const recentEl = document.getElementById('overviewRecentNotes');
  recentEl.innerHTML = '';
  const recent = [...visible].sort((a, b) => (b.meta?.date || '').localeCompare(a.meta?.date || '')).slice(0, 8);
  if (recent.length === 0) {
    recentEl.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center">אין פתקים עדיין</p>';
  } else {
    for (const n of recent) {
      const tInfo = detectNoteType(n);
      const row = document.createElement('button');
      row.type = 'button';
      row.onclick = () => openNote(n.path);
      row.className = 'w-full text-right py-2.5 px-2 hover:bg-slate-800/60 rounded-lg flex items-center justify-between gap-2 transition';
      const left = document.createElement('div');
      left.className = 'flex items-center gap-2 min-w-0';
      const ic = document.createElement('span');
      ic.className = tInfo.colorClass;
      ic.appendChild(createSvgIcon(tInfo.icon, 'w-4 h-4'));
      const title = document.createElement('span');
      title.className = 'text-xs sm:text-sm text-slate-100 truncate';
      title.textContent = n.meta?.title || getFallbackDisplayName(n);
      left.append(ic, title);

      const date = document.createElement('span');
      date.className = 'text-[11px] text-slate-400 shrink-0';
      date.textContent = n.meta?.date || n.folder;
      row.append(left, date);
      recentEl.appendChild(row);
    }
  }

  // Top Folders with bar chart
  const topFoldersEl = document.getElementById('overviewTopFolders');
  topFoldersEl.innerHTML = '';
  const maxCount = Math.max(1, ...folders.map(([, c]) => c));
  const sortedByCount = [...folders].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (sortedByCount.length === 0) {
    topFoldersEl.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center">אין תיקיות עדיין</p>';
  } else {
    for (const [folderName, count] of sortedByCount) {
      const pct = Math.round((count / maxCount) * 100);
      const wrap = document.createElement('button');
      wrap.type = 'button';
      wrap.onclick = () => selectFolderFilter(folderName);
      wrap.className = 'w-full text-right space-y-1 group';
      const header = document.createElement('div');
      header.className = 'flex items-center justify-between text-xs';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'font-mono text-indigo-200 group-hover:text-white transition';
      nameSpan.dir = 'ltr';
      nameSpan.textContent = folderName;
      const cntSpan = document.createElement('span');
      cntSpan.className = 'text-slate-400';
      cntSpan.textContent = `${count} פתקים`;
      header.append(nameSpan, cntSpan);

      const barBg = document.createElement('div');
      barBg.className = 'h-2 rounded-full bg-slate-800 overflow-hidden';
      const barFill = document.createElement('div');
      barFill.className = 'h-full rounded-full bg-indigo-500/80 group-hover:bg-indigo-400 transition-all';
      barFill.style.width = `${pct}%`;
      barBg.appendChild(barFill);

      wrap.append(header, barBg);
      topFoldersEl.appendChild(wrap);
    }
  }
}

// --- Filter Actions ---
function selectFolderFilter(folder) {
  activeFolderFilter = folder;
  toggleMobileSidebar(false);
  renderSidebar(getVisibleNotes());
  renderNotesList();
}

function selectTypeFilter(typeKey) {
  activeTypeFilter = typeKey;
  renderSidebar(getVisibleNotes());
  renderNotesList();
}

function selectTagFilter(tag) {
  activeTagFilter = tag;
  renderSidebar(getVisibleNotes());
  renderNotesList();
}

function handleSearchInput() {
  searchQuery = document.getElementById('dashSearchInput').value || '';
  renderNotesList();
}

function clearDashSearch() {
  document.getElementById('dashSearchInput').value = '';
  searchQuery = '';
  renderNotesList();
}

function resetAllFilters() {
  activeFolderFilter = '__ALL__';
  activeTypeFilter = 'all';
  activeTagFilter = '';
  searchQuery = '';
  document.getElementById('dashSearchInput').value = '';
  document.getElementById('dateFilterSelect').value = 'all';
  document.getElementById('sortOrderSelect').value = 'newest';
  renderAllViews();
}

function toggleMobileSidebar(forceState) {
  const sidebar = document.getElementById('sidebarNav');
  const backdrop = document.getElementById('mobileSidebarBackdrop');
  const shouldOpen = typeof forceState === 'boolean' ? forceState : sidebar.classList.contains('hidden');
  sidebar.classList.toggle('hidden', !shouldOpen);
  sidebar.classList.toggle('flex', shouldOpen);
  backdrop.classList.toggle('hidden', !shouldOpen);
}

function toggleFocusMode() {
  const isFocus = document.body.classList.toggle('focus-mode');
  document.getElementById('focusModeLabel').textContent = isFocus ? 'יציאה מפוקוס' : 'פוקוס';
}

// --- View Switching: Overview vs Note ---
function confirmDiscardIfDirty() {
  if (isEditorMode && hasUnsavedEditorChanges()) {
    return confirm('יש שינויים שלא נשמרו בעורך. לצאת ללא שמירה?');
  }
  return true;
}

function showOverview() {
  if (!confirmDiscardIfDirty()) return;
  isEditorMode = false;
  isNewNoteDraft = false;
  currentNotePath = '';
  document.getElementById('noteView').classList.add('hidden');
  document.getElementById('overviewView').classList.remove('hidden');
  renderNotesList();
}

function revokeActiveReaderBlobUrls() {
  for (const url of activeReaderBlobUrls) {
    try { URL.revokeObjectURL(url); } catch {}
  }
  activeReaderBlobUrls = [];
}

// --- Open & Render Note ---
async function openNote(filePath) {
  if (!confirmDiscardIfDirty()) return;
  const cfg = getConfig();
  if (!cfg.ghToken || !cfg.ghRepo) { openSettings(); return; }

  isNewNoteDraft = false;
  isEditorMode = false;
  currentNotePath = filePath;

  document.getElementById('overviewView').classList.add('hidden');
  document.getElementById('noteView').classList.remove('hidden');
  setToolbarMode('reader');
  document.getElementById('noteToolbarPath').textContent = filePath;
  document.getElementById('noteGithubLink').href = `https://github.com/${cfg.ghRepo}/blob/${encodeURIComponent(cfg.ghBranch)}/${encodeGithubPath(filePath)}`;
  setBoxStatus('noteStatusBox', '', 'info');
  renderNotesList();

  const cached = allNotes.find((n) => n.path === filePath);
  if (cached && cached.rawMarkdown) {
    currentNoteSha = cached.sha;
    currentNoteRaw = cached.rawMarkdown;
    await renderReaderView(filePath, cached.rawMarkdown, cfg);
    return;
  }

  setBoxStatus('noteStatusBox', 'טוען פתק מ-GitHub...', 'info');
  try {
    const { base64, htmlUrl, sha } = await GitHubStorage.getFileBase64(cfg, filePath);
    if (currentNotePath !== filePath) return;
    const raw = base64ToUtf8(base64);
    currentNoteSha = sha;
    currentNoteRaw = raw;
    if (htmlUrl) document.getElementById('noteGithubLink').href = htmlUrl;

    const extracted = extractNoteMetadata(raw);
    const { body } = parseFrontmatter(raw);
    if (cached) {
      cached.sha = sha;
      cached.rawMarkdown = raw;
      cached.meta = extracted;
      cached.bodyText = body || '';
    }
    await FtsStore.put(cfg, filePath, sha, raw, extracted, body || '');
    setBoxStatus('noteStatusBox', '', 'info');
    await renderReaderView(filePath, raw, cfg);
    renderAllViews();
  } catch (err) {
    setBoxStatus('noteStatusBox', `שגיאה בטעינת הפתק: ${err.message}`, 'error');
  }
}

async function renderMarkdownInto(containerEl, markdownBody, mdFilePath, cfg) {
  let html = '';
  if (typeof marked !== 'undefined' && typeof marked.parse === 'function') {
    html = marked.parse(markdownBody || '', { gfm: true, breaks: true });
  } else {
    const pre = document.createElement('pre');
    pre.textContent = markdownBody || '';
    html = pre.outerHTML;
  }
  if (typeof DOMPurify !== 'undefined') {
    html = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.body.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });

  doc.body.querySelectorAll('img').forEach((img) => {
    const origSrc = (img.getAttribute('src') || '').trim();
    if (!origSrc || /^(https?:|data:|blob:|\/\/)/i.test(origSrc)) return;
    img.setAttribute('data-gh-src', origSrc);
    img.removeAttribute('src');
    img.classList.add('hidden');
    const ph = doc.createElement('div');
    ph.className = 'gh-img-loader my-3 px-4 py-4 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-400 text-center';
    ph.textContent = 'טוען תמונה מהמאגר הפרטי...';
    img.parentNode.insertBefore(ph, img);
  });

  containerEl.innerHTML = '';
  while (doc.body.firstChild) containerEl.appendChild(doc.body.firstChild);
  enhanceCodeBlocks(containerEl);
  if (mdFilePath && cfg?.ghToken) {
    await loadPrivateImages(containerEl, mdFilePath, cfg);
  }
}

async function renderReaderView(filePath, rawMarkdown, cfg) {
  revokeActiveReaderBlobUrls();
  const { meta, body } = parseFrontmatter(rawMarkdown);
  const extracted = extractNoteMetadata(rawMarkdown);
  const title = extracted.title || filePath.split('/').pop().replace(/\.md$/i, '');

  document.getElementById('readerTitle').textContent = title;
  const detailsEl = document.getElementById('readerMetaDetails');
  const tagsEl = document.getElementById('readerTags');
  detailsEl.innerHTML = '';
  tagsEl.innerHTML = '';
  tagsEl.classList.add('hidden');

  if (meta?.date) {
    const sp = document.createElement('span');
    sp.className = 'inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-lg';
    sp.append(createSvgIcon('calendar', 'w-3.5 h-3.5 text-slate-400'), document.createTextNode(meta.date));
    detailsEl.appendChild(sp);
  }
  if (meta?.source) {
    if (/^https?:\/\//i.test(meta.source)) {
      const a = document.createElement('a');
      a.href = meta.source;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'inline-flex items-center gap-1.5 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-500/35 px-2.5 py-1 rounded-lg text-indigo-200 transition';
      a.append(createSvgIcon('link', 'w-3.5 h-3.5'), document.createTextNode('קישור מקור'), createSvgIcon('externalLink', 'w-3 h-3'));
      detailsEl.appendChild(a);
    } else {
      const sp = document.createElement('span');
      sp.className = 'inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-lg';
      sp.append(createSvgIcon('link', 'w-3.5 h-3.5 text-slate-400'), document.createTextNode(meta.source));
      detailsEl.appendChild(sp);
    }
  }
  if (meta?.tags && meta.tags.length > 0) {
    tagsEl.classList.remove('hidden');
    for (const tag of meta.tags) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.onclick = () => selectTagFilter(tag);
      btn.className = 'text-[11px] bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/35 px-2.5 py-0.5 rounded-full transition';
      btn.textContent = `#${tag}`;
      tagsEl.appendChild(btn);
    }
  }
  document.getElementById('readerMetaCard').classList.remove('hidden');

  let bodyToRender = body;
  if (meta?.title) {
    const firstH1 = bodyToRender.match(/^\s*#\s+(.+?)\r?\n/);
    if (firstH1 && firstH1[1].trim() === meta.title.trim()) {
      bodyToRender = bodyToRender.slice(firstH1[0].length);
    }
  }
  await renderMarkdownInto(document.getElementById('readerContent'), bodyToRender, filePath, cfg);
}

async function loadPrivateImages(containerEl, mdFilePath, cfg) {
  const imgs = Array.from(containerEl.querySelectorAll('img[data-gh-src]'));
  if (imgs.length === 0) return;
  await Promise.all(imgs.map(async (img) => {
    const origSrc = img.getAttribute('data-gh-src');
    const ph = img.previousElementSibling?.classList.contains('gh-img-loader') ? img.previousElementSibling : null;
    try {
      const repoPath = resolveRepoRelativePath(mdFilePath, origSrc);
      const cacheKey = `${cfg.ghRepo}:${cfg.ghBranch}:${repoPath}`;
      let blob = privateImageBlobCache.get(cacheKey);
      if (!blob) {
        const { base64 } = await GitHubStorage.getFileBase64(cfg, repoPath);
        blob = new Blob([base64ToUint8Array(base64)], { type: getMimeTypeFromPath(repoPath) });
        privateImageBlobCache.set(cacheKey, blob);
      }
      const objectUrl = URL.createObjectURL(blob);
      activeReaderBlobUrls.push(objectUrl);
      img.src = objectUrl;
      img.classList.remove('hidden');
      if (ph) ph.remove();
    } catch (err) {
      if (ph) {
        ph.className = 'my-3 px-4 py-3 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200 text-center';
        ph.textContent = `לא ניתן לטעון תמונה (${origSrc}): ${err.message}`;
      }
    }
  }));
}

function enhanceCodeBlocks(containerEl) {
  const preBlocks = Array.from(containerEl.querySelectorAll('pre'));
  for (const pre of preBlocks) {
    if (pre.parentElement?.classList.contains('code-block-wrapper')) continue;
    pre.setAttribute('dir', 'auto');
    const wrapper = document.createElement('div');
    wrapper.className = 'code-block-wrapper';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-code-btn';
    btn.append(createSvgIcon('copy', 'w-3.5 h-3.5'), document.createTextNode('העתק'));
    let timer = null;
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent || '');
        btn.innerHTML = '';
        btn.append(createSvgIcon('check', 'w-3.5 h-3.5'), document.createTextNode('הועתק!'));
        btn.classList.add('copied');
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          btn.innerHTML = '';
          btn.append(createSvgIcon('copy', 'w-3.5 h-3.5'), document.createTextNode('העתק'));
          btn.classList.remove('copied');
        }, 2000);
      } catch {}
    };
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.append(btn, pre);
  }
}

// --- Split-Screen Editor + Visual Frontmatter Form ---
function setToolbarMode(mode) {
  const isEdit = mode === 'edit';
  document.getElementById('readerModePane').classList.toggle('hidden', isEdit);
  document.getElementById('editorModePane').classList.toggle('hidden', !isEdit);

  document.getElementById('dashShareNoteBtn').classList.toggle('hidden', isEdit || isNewNoteDraft);
  document.getElementById('dashCalendarNoteBtn').classList.toggle('hidden', isEdit || isNewNoteDraft);
  document.getElementById('enterSplitEditBtn').classList.toggle('hidden', isEdit);
  document.getElementById('openMoveModalBtn').classList.toggle('hidden', isEdit || isNewNoteDraft);
  document.getElementById('deleteNoteBtn').classList.toggle('hidden', isEdit || isNewNoteDraft);
  document.getElementById('noteGithubLink').classList.toggle('hidden', isEdit || isNewNoteDraft);

  document.getElementById('toggleRawYamlBtn').classList.toggle('hidden', !isEdit);
  document.getElementById('saveEditorBtn').classList.toggle('hidden', !isEdit);
  document.getElementById('cancelEditorBtn').classList.toggle('hidden', !isEdit);
  if (!isEdit) document.getElementById('unsavedBadge').classList.add('hidden');
}

function enterEditMode() {
  if (!currentNotePath && !isNewNoteDraft) return;
  isEditorMode = true;
  isRawYamlMode = false;
  setToolbarMode('edit');
  document.getElementById('visualMetaForm').classList.remove('hidden');
  document.getElementById('toggleRawYamlBtn').textContent = 'מצב YAML גולמי';
  document.getElementById('editorPaneLabel').textContent = 'עריכת גוף הפתק (Markdown)';

  const { meta, body } = parseFrontmatter(currentNoteRaw);
  const slashIdx = currentNotePath.lastIndexOf('/');
  const folder = slashIdx === -1 ? '' : currentNotePath.slice(0, slashIdx);
  const filename = slashIdx === -1 ? currentNotePath : currentNotePath.slice(slashIdx + 1);

  document.getElementById('edTitle').value = meta?.title || '';
  document.getElementById('edFolder').value = folder;
  document.getElementById('edFilename').value = filename;
  document.getElementById('edDate').value = meta?.date || new Date().toISOString().split('T')[0];
  document.getElementById('edSource').value = meta?.source || '';
  editorTags = Array.isArray(meta?.tags) ? [...meta.tags] : [];
  renderEditorTagChips();

  document.getElementById('edBodyTextarea').value = body || '';
  editorInitialSnapshot = buildCurrentEditorSnapshot();
  updateUnsavedBadge();
  updateLivePreview();
}

function startNewManualNote(preselectedFolder = '') {
  if (!confirmDiscardIfDirty()) return;
  const today = new Date().toISOString().split('T')[0];
  const folder = preselectedFolder || (activeFolderFilter !== '__ALL__' && activeFolderFilter !== '(ראשי)' ? activeFolderFilter : 'general');
  isNewNoteDraft = true;
  currentNotePath = `${folder}/note-${today}.md`;
  currentNoteSha = '';
  currentNoteRaw = `---\ntitle: ""\ndate: ${today}\ntags: []\nsource: ""\n---\n\n`;

  document.getElementById('overviewView').classList.add('hidden');
  document.getElementById('noteView').classList.remove('hidden');
  document.getElementById('noteToolbarPath').textContent = 'פתק חדש (טרם נשמר)';
  setBoxStatus('noteStatusBox', '', 'info');
  enterEditMode();
  document.getElementById('edTitle').focus();
}

function renderEditorTagChips() {
  const wrap = document.getElementById('edTagsChips');
  wrap.innerHTML = '';
  editorTags.forEach((tag, idx) => {
    const chip = document.createElement('span');
    chip.className = 'inline-flex items-center gap-1 text-[11px] bg-indigo-500/20 text-indigo-200 border border-indigo-500/40 px-2 py-0.5 rounded-full';
    const txt = document.createElement('span');
    txt.textContent = `#${tag}`;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.textContent = '×';
    rm.className = 'text-indigo-300 hover:text-white leading-none px-0.5';
    rm.onclick = () => {
      editorTags.splice(idx, 1);
      renderEditorTagChips();
      onEditorInput();
    };
    chip.append(txt, rm);
    wrap.appendChild(chip);
  });
}

function handleTagInputKeydown(e) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const input = document.getElementById('edTagInput');
    const val = input.value.trim().replace(/^#/, '').replace(/,$/, '');
    if (val && !editorTags.includes(val)) {
      editorTags.push(val);
      renderEditorTagChips();
      onEditorInput();
    }
    input.value = '';
  } else if (e.key === 'Backspace' && !e.target.value && editorTags.length > 0) {
    editorTags.pop();
    renderEditorTagChips();
    onEditorInput();
  }
}

function assembleFullMarkdownFromEditor() {
  if (isRawYamlMode) {
    return document.getElementById('edBodyTextarea').value;
  }
  const meta = {
    title: document.getElementById('edTitle').value.trim(),
    date: document.getElementById('edDate').value.trim(),
    source: document.getElementById('edSource').value.trim(),
    tags: [...editorTags]
  };
  return serializeFrontmatter(meta, document.getElementById('edBodyTextarea').value);
}

function toggleRawYamlMode() {
  const ta = document.getElementById('edBodyTextarea');
  if (!isRawYamlMode) {
    ta.value = assembleFullMarkdownFromEditor();
    isRawYamlMode = true;
    document.getElementById('visualMetaForm').classList.add('hidden');
    document.getElementById('toggleRawYamlBtn').textContent = 'מצב טופס ויזואלי';
    document.getElementById('editorPaneLabel').textContent = 'עריכת YAML + Markdown גולמי';
  } else {
    const { meta, body } = parseFrontmatter(ta.value);
    document.getElementById('edTitle').value = meta?.title || '';
    document.getElementById('edDate').value = meta?.date || '';
    document.getElementById('edSource').value = meta?.source || '';
    editorTags = Array.isArray(meta?.tags) ? [...meta.tags] : [];
    renderEditorTagChips();
    ta.value = body || '';
    isRawYamlMode = false;
    document.getElementById('visualMetaForm').classList.remove('hidden');
    document.getElementById('toggleRawYamlBtn').textContent = 'מצב YAML גולמי';
    document.getElementById('editorPaneLabel').textContent = 'עריכת גוף הפתק (Markdown)';
  }
  updateLivePreview();
}

function buildCurrentEditorSnapshot() {
  return JSON.stringify({
    folder: document.getElementById('edFolder').value.trim(),
    filename: document.getElementById('edFilename').value.trim(),
    markdown: assembleFullMarkdownFromEditor()
  });
}

function hasUnsavedEditorChanges() {
  return isEditorMode && buildCurrentEditorSnapshot() !== editorInitialSnapshot;
}

function updateUnsavedBadge() {
  document.getElementById('unsavedBadge').classList.toggle('hidden', !hasUnsavedEditorChanges());
}

function onEditorInput() {
  updateUnsavedBadge();
  if (previewDebounceTimer) clearTimeout(previewDebounceTimer);
  previewDebounceTimer = setTimeout(updateLivePreview, 120);
}

async function updateLivePreview() {
  const raw = assembleFullMarkdownFromEditor();
  const { body } = parseFrontmatter(raw);
  const cfg = getConfig();
  await renderMarkdownInto(document.getElementById('livePreviewContent'), body, currentNotePath, cfg);
}

function cancelEditMode() {
  if (!confirmDiscardIfDirty()) return;
  if (isNewNoteDraft) {
    isEditorMode = false;
    isNewNoteDraft = false;
    showOverview();
    return;
  }
  isEditorMode = false;
  setToolbarMode('reader');
}

async function saveEditorNote() {
  const cfg = getConfig();
  const saveBtn = document.getElementById('saveEditorBtn');
  saveBtn.disabled = true;
  setBoxStatus('noteStatusBox', 'מאמת פרטיות ושומר ב-GitHub...', 'info');

  try {
    const isPrivate = await ensurePrivateRepoBeforeWrite();
    if (!isPrivate) throw new Error('השמירה נחסמה: המאגר אינו פרטי (Private).');

    const folder = sanitizeFolderName(document.getElementById('edFolder').value);
    const filename = sanitizeFilename(document.getElementById('edFilename').value);
    const newPath = folder ? `${folder}/${filename}` : filename;
    let finalMarkdown = assembleFullMarkdownFromEditor();

    const isMoved = !isNewNoteDraft && newPath !== currentNotePath;
    if (isMoved) {
      finalMarkdown = adjustRelativeAssetsForMove(finalMarkdown, currentNotePath, newPath);
    }

    const result = await GitHubStorage.putFile(
      cfg,
      newPath,
      utf8ToBase64(finalMarkdown),
      isNewNoteDraft ? `Add note: ${newPath}` : (isMoved ? `Move note: ${currentNotePath} -> ${newPath}` : `Edit note: ${newPath}`),
      isMoved || isNewNoteDraft ? undefined : (currentNoteSha || undefined)
    );

    const newSha = result?.content?.sha || '';

    if (isMoved) {
      await GitHubStorage.deleteFile(cfg, currentNotePath, currentNoteSha, `Remove old path after move: ${currentNotePath}`);
      await FtsStore.remove(cfg, [currentNotePath]);
      allNotes = allNotes.filter((n) => n.path !== currentNotePath);
      allRepoBlobs = allRepoBlobs.filter((b) => b.path !== currentNotePath);
    }

    const extracted = extractNoteMetadata(finalMarkdown);
    const { body } = parseFrontmatter(finalMarkdown);
    await FtsStore.put(cfg, newPath, newSha, finalMarkdown, extracted, body || '');

    const lastSlash = newPath.lastIndexOf('/');
    const noteObj = {
      path: newPath,
      folder: lastSlash === -1 ? '(ראשי)' : newPath.slice(0, lastSlash),
      name: lastSlash === -1 ? newPath : newPath.slice(lastSlash + 1),
      sha: newSha,
      meta: extracted,
      rawMarkdown: finalMarkdown,
      bodyText: body || ''
    };

    const existingIdx = allNotes.findIndex((n) => n.path === newPath);
    if (existingIdx >= 0) allNotes[existingIdx] = noteObj;
    else allNotes.unshift(noteObj);

    const blobIdx = allRepoBlobs.findIndex((b) => b.path === newPath);
    if (blobIdx >= 0) allRepoBlobs[blobIdx].sha = newSha;
    else allRepoBlobs.push({ path: newPath, sha: newSha });

    isNewNoteDraft = false;
    isEditorMode = false;
    currentNotePath = newPath;
    currentNoteSha = newSha;
    currentNoteRaw = finalMarkdown;

    setToolbarMode('reader');
    document.getElementById('noteToolbarPath').textContent = newPath;
    document.getElementById('noteGithubLink').href = result?.content?.html_url || `https://github.com/${cfg.ghRepo}/blob/${encodeURIComponent(cfg.ghBranch)}/${encodeGithubPath(newPath)}`;
    setBoxStatus('noteStatusBox', '', 'info');
    await renderReaderView(newPath, finalMarkdown, cfg);
    renderAllViews();
    showToast(isMoved ? 'הפתק הועבר ונשמר בהצלחה!' : 'הפתק נשמר בהצלחה ב-GitHub!');
  } catch (err) {
    setBoxStatus('noteStatusBox', `שגיאה בשמירה: ${err.message}`, 'error');
  } finally {
    saveBtn.disabled = false;
  }
}

// --- Share & Calendar Actions for Active Note ---
function shareCurrentDashNote() {
  if (!currentNotePath || isNewNoteDraft || !window.SBShareCalendar) return;
  const note = allNotes.find((n) => n.path === currentNotePath);
  window.SBShareCalendar.openShareModalForNote({
    path: currentNotePath,
    title: note?.meta?.title || currentNotePath.split('/').pop().replace(/\.md$/i, ''),
    rawMarkdown: currentNoteRaw
  });
}

function calendarCurrentDashNote() {
  if (!currentNotePath || isNewNoteDraft || !window.SBShareCalendar) return;
  const note = allNotes.find((n) => n.path === currentNotePath);
  window.SBShareCalendar.openCalendarForNote({
    path: currentNotePath,
    title: note?.meta?.title || currentNotePath.split('/').pop().replace(/\.md$/i, ''),
    rawMarkdown: currentNoteRaw
  });
}

// --- New Folder & Move Note Modals ---
function openNewFolderModal() {
  document.getElementById('newFolderNameInput').value = '';
  document.getElementById('newFolderModal').classList.remove('hidden');
  document.getElementById('newFolderNameInput').focus();
}

function closeNewFolderModal() {
  document.getElementById('newFolderModal').classList.add('hidden');
}

function confirmNewFolder() {
  const folder = sanitizeFolderName(document.getElementById('newFolderNameInput').value);
  if (!folder) {
    showToast('יש להזין שם תיקייה תקין.', 'error');
    return;
  }
  closeNewFolderModal();
  startNewManualNote(folder);
}

function openMoveNoteModal() {
  if (!currentNotePath || isNewNoteDraft) return;
  document.getElementById('moveNoteSubtitle').textContent = `פתק נוכחי: ${currentNotePath}`;
  document.getElementById('moveTargetFolderInput').value = '';
  document.getElementById('moveNoteStatus').classList.add('hidden');
  document.getElementById('moveNoteModal').classList.remove('hidden');
  document.getElementById('moveTargetFolderInput').focus();
}

function closeMoveNoteModal() {
  document.getElementById('moveNoteModal').classList.add('hidden');
}

async function executeMoveCurrentNote() {
  const cfg = getConfig();
  const targetFolder = sanitizeFolderName(document.getElementById('moveTargetFolderInput').value);
  const statusEl = document.getElementById('moveNoteStatus');
  const btn = document.getElementById('confirmMoveBtn');
  if (!targetFolder) {
    statusEl.textContent = 'יש לבחור או להקליד שם תיקיית יעד.';
    statusEl.classList.remove('hidden');
    return;
  }
  const filename = currentNotePath.split('/').pop();
  const newPath = `${targetFolder}/${filename}`;
  if (newPath === currentNotePath) {
    closeMoveNoteModal();
    return;
  }

  btn.disabled = true;
  statusEl.textContent = 'מאמת פרטיות ומעביר את הפתק ב-GitHub...';
  statusEl.classList.remove('hidden');

  try {
    const isPrivate = await ensurePrivateRepoBeforeWrite();
    if (!isPrivate) throw new Error('המאגר אינו פרטי.');

    const adjustedMd = adjustRelativeAssetsForMove(currentNoteRaw, currentNotePath, newPath);
    const putRes = await GitHubStorage.putFile(cfg, newPath, utf8ToBase64(adjustedMd), `Move note: ${currentNotePath} -> ${newPath}`);
    const newSha = putRes?.content?.sha || '';
    await GitHubStorage.deleteFile(cfg, currentNotePath, currentNoteSha, `Remove old path after move: ${currentNotePath}`);

    await FtsStore.remove(cfg, [currentNotePath]);
    const extracted = extractNoteMetadata(adjustedMd);
    const { body } = parseFrontmatter(adjustedMd);
    await FtsStore.put(cfg, newPath, newSha, adjustedMd, extracted, body || '');

    allNotes = allNotes.filter((n) => n.path !== currentNotePath);
    allRepoBlobs = allRepoBlobs.filter((b) => b.path !== currentNotePath);
    allNotes.unshift({
      path: newPath,
      folder: targetFolder,
      name: filename,
      sha: newSha,
      meta: extracted,
      rawMarkdown: adjustedMd,
      bodyText: body || ''
    });
    allRepoBlobs.push({ path: newPath, sha: newSha });

    currentNotePath = newPath;
    currentNoteSha = newSha;
    currentNoteRaw = adjustedMd;
    document.getElementById('noteToolbarPath').textContent = newPath;
    document.getElementById('noteGithubLink').href = putRes?.content?.html_url || `https://github.com/${cfg.ghRepo}/blob/${encodeURIComponent(cfg.ghBranch)}/${encodeGithubPath(newPath)}`;

    closeMoveNoteModal();
    await renderReaderView(newPath, adjustedMd, cfg);
    renderAllViews();
    showToast(`הפתק הועבר לתיקייה "${targetFolder}"!`);
  } catch (err) {
    statusEl.textContent = `שגיאה בהעברה: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

// --- Delete Modal (Note & Whole Folder) ---
function requestDeleteCurrentNote() {
  if (!currentNotePath || isNewNoteDraft) return;
  const note = allNotes.find((n) => n.path === currentNotePath);
  const title = note?.meta?.title || currentNotePath.split('/').pop();
  pendingDeleteAction = { type: 'note', path: currentNotePath, sha: currentNoteSha, title };
  document.getElementById('deleteModalTitle').textContent = 'מחיקת פתק לצמיתות';
  document.getElementById('deleteModalMessage').textContent = `האם למחוק את הפתק "${title}" לצמיתות מ-GitHub?`;
  document.getElementById('confirmDeleteBtn').textContent = 'מחק לצמיתות';
  document.getElementById('deleteModalProgress').classList.add('hidden');
  document.getElementById('deleteConfirmModal').classList.remove('hidden');
}

function requestDeleteFolder(folderName) {
  if (!folderName || folderName === '(ראשי)') return;
  const prefix = `${folderName}/`;
  let targets = allRepoBlobs.filter((b) => b.path.startsWith(prefix));
  if (targets.length === 0) {
    targets = allNotes.filter((n) => n.folder === folderName).map((n) => ({ path: n.path, sha: n.sha }));
  }
  if (targets.length === 0) return;

  pendingDeleteAction = { type: 'folder', folder: folderName, files: targets };
  document.getElementById('deleteModalTitle').textContent = 'מחיקת תיקייה לצמיתות';
  document.getElementById('deleteModalMessage').textContent = `האם למחוק את התיקייה "${folderName}" (${targets.length} קבצים) לצמיתות מ-GitHub?`;
  document.getElementById('confirmDeleteBtn').textContent = `מחק תיקייה (${targets.length})`;
  document.getElementById('deleteModalProgress').classList.add('hidden');
  document.getElementById('deleteConfirmModal').classList.remove('hidden');
}

function closeDeleteModal() {
  if (isDeletingNow) return;
  pendingDeleteAction = null;
  document.getElementById('deleteConfirmModal').classList.add('hidden');
}

async function executePendingDelete() {
  if (!pendingDeleteAction || isDeletingNow) return;
  const cfg = getConfig();
  const action = pendingDeleteAction;
  const confirmBtn = document.getElementById('confirmDeleteBtn');
  const cancelBtn = document.getElementById('cancelDeleteBtn');
  const progressEl = document.getElementById('deleteModalProgress');

  isDeletingNow = true;
  confirmBtn.disabled = true;
  cancelBtn.disabled = true;
  progressEl.classList.remove('hidden');
  progressEl.textContent = 'מאמת שהמאגר פרטי...';

  try {
    const isPrivate = await ensurePrivateRepoBeforeWrite();
    if (!isPrivate) throw new Error('המחיקה נחסמה: המאגר אינו פרטי.');

    if (action.type === 'note') {
      progressEl.textContent = 'מוחק את הפתק מ-GitHub...';
      await GitHubStorage.deleteFile(cfg, action.path, action.sha, `Delete note: ${action.path}`);
      await FtsStore.remove(cfg, [action.path]);
      allNotes = allNotes.filter((n) => n.path !== action.path);
      allRepoBlobs = allRepoBlobs.filter((b) => b.path !== action.path);
      isDeletingNow = false;
      closeDeleteModal();
      showOverview();
      renderAllViews();
      showToast(`הפתק "${action.title}" נמחק לצמיתות.`);
    } else if (action.type === 'folder') {
      const deletedPaths = [];
      for (let i = 0; i < action.files.length; i++) {
        const target = action.files[i];
        progressEl.textContent = `מוחק קובץ ${i + 1} מתוך ${action.files.length}...`;
        await GitHubStorage.deleteFile(cfg, target.path, target.sha, `Delete folder ${action.folder}: ${target.path}`);
        deletedPaths.push(target.path);
      }
      const delSet = new Set(deletedPaths);
      await FtsStore.remove(cfg, deletedPaths);
      allNotes = allNotes.filter((n) => !delSet.has(n.path));
      allRepoBlobs = allRepoBlobs.filter((b) => !delSet.has(b.path));
      if (activeFolderFilter === action.folder) activeFolderFilter = '__ALL__';
      isDeletingNow = false;
      closeDeleteModal();
      if (currentNotePath && delSet.has(currentNotePath)) showOverview();
      renderAllViews();
      showToast(`התיקייה "${action.folder}" נמחקה לצמיתות.`);
    }
  } catch (err) {
    progressEl.textContent = `שגיאה: ${err.message}`;
    isDeletingNow = false;
  } finally {
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
  }
}

// --- Gemini AI Smart Capture Modal ---
function openGeminiModal() {
  document.getElementById('geminiModal').classList.remove('hidden');
  document.getElementById('gemUserInput').focus();
}

function closeGeminiModal() {
  document.getElementById('geminiModal').classList.add('hidden');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('שגיאה בקריאת התמונה'));
    r.readAsDataURL(file);
  });
}

async function compressImageFile(file) {
  const origType = file.type || 'image/png';
  const origSize = file.size || 0;
  if (origType === 'image/svg+xml' || origType === 'image/gif') {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, base64: dataUrl.split(',')[1], mimeType: origType, ext: origType === 'image/svg+xml' ? 'svg' : 'gif', originalSize: origSize, compressedSize: origSize };
  }
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const el = new Image();
        el.onload = () => res(el);
        el.onerror = () => rej(new Error('decode failed'));
        el.src = url;
      });
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION) {
        if (w >= h) { h = Math.round((h * MAX_IMAGE_DIMENSION) / w); w = MAX_IMAGE_DIMENSION; }
        else { w = Math.round((w * MAX_IMAGE_DIMENSION) / h); h = MAX_IMAGE_DIMENSION; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, w);
      canvas.height = Math.max(1, h);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', IMAGE_JPEG_QUALITY);
      const base64 = dataUrl.split(',')[1];
      return { dataUrl, base64, mimeType: 'image/jpeg', ext: 'jpg', originalSize: origSize, compressedSize: Math.round((base64.length * 3) / 4) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    const dataUrl = await readFileAsDataUrl(file);
    const ext = origType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
    return { dataUrl, base64: dataUrl.split(',')[1], mimeType: origType, ext, originalSize: origSize, compressedSize: origSize };
  }
}

async function handleGemImageFile(file) {
  try {
    const res = await compressImageFile(file);
    gemSelectedImage = res;
    document.getElementById('gemImagePreview').src = res.dataUrl;
    document.getElementById('gemImageSizeInfo').textContent = `גודל: ${Math.max(1, Math.round(res.compressedSize / 1024))} KB`;
    document.getElementById('gemImagePreviewBox').classList.remove('hidden');
  } catch (err) {
    setBoxStatus('gemStatusBox', `שגיאה בטעינת תמונה: ${err.message}`, 'error');
  }
}

function handleGemImageSelect(e) {
  const f = e.target.files?.[0];
  if (f) handleGemImageFile(f);
}

function clearGemImage() {
  gemSelectedImage = null;
  document.getElementById('gemImageInput').value = '';
  document.getElementById('gemImagePreviewBox').classList.add('hidden');
}

async function fetchJinaUrl(url) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch(`https://r.jina.ai/${url}`, { headers: { Accept: 'text/plain' }, signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return (await res.text()).slice(0, 12000);
  } catch {
    return null;
  }
}

function parseGeminiJson(gemData) {
  const rawText = (gemData?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!rawText) throw new Error('תשובה ריקה מ-Gemini');
  const cleaned = rawText.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed?.markdown_content) return parsed;
  } catch {
    const a = cleaned.indexOf('{');
    const b = cleaned.lastIndexOf('}');
    if (a !== -1 && b > a) {
      const parsed = JSON.parse(cleaned.slice(a, b + 1));
      if (parsed?.markdown_content) return parsed;
    }
  }
  throw new Error('תשובת JSON לא תקינה מ-Gemini');
}

async function runGeminiAnalyze() {
  const cfg = getConfig();
  if (!cfg.geminiKey || !cfg.ghToken || !cfg.ghRepo) { openSettings(); return; }
  const rawText = document.getElementById('gemUserInput').value.trim();
  if (!rawText && !gemSelectedImage) {
    setBoxStatus('gemStatusBox', 'הזן טקסט/קישור או צרף תמונה לפני הניתוח.', 'error');
    return;
  }

  const btn = document.getElementById('gemAnalyzeBtn');
  btn.disabled = true;
  document.getElementById('gemResultSection').classList.add('hidden');

  try {
    setBoxStatus('gemStatusBox', 'מאמת מאגר פרטי...', 'info');
    if (!(await ensurePrivateRepoBeforeWrite())) throw new Error('המאגר אינו פרטי (Private).');

    const existingFolders = getUniqueFolders(getVisibleNotes()).map(([f]) => f).filter((f) => f !== '(ראשי)');
    let extractedLinkText = '';
    const urlMatch = rawText.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      setBoxStatus('gemStatusBox', 'קורא את תוכן הקישור דרך Jina Reader...', 'info');
      const content = await fetchJinaUrl(urlMatch[0]);
      if (content) extractedLinkText = `\n\n--- תוכן שחולץ מהקישור (${urlMatch[0]}) ---\n${content}`;
    }

    const primaryModel = (cfg.geminiModel || DEFAULT_GEMINI_MODEL).replace(/^models\//, '');
    const today = new Date().toISOString().split('T')[0];
    const systemPrompt = `אתה ספרן דיגיטלי ומנהל ידע אישי (Second Brain).
רשימת התיקיות הקיימות במאגר: ${JSON.stringify(existingFolders)}. התאריך היום: ${today}.
הוראות:
1. בחר תיקייה קיימת אם מתאימה (80%+), אחרת צור תיקייה חדשה באנגלית (אותיות קטנות ומקפים).
2. כתוב Markdown נקי בעברית עם YAML Frontmatter (title, date, tags, source).
3. השדה title יהיה משפט עברי קצר ותכליתי (עד 8 מילים).
4. אם יש פרומפט ל-AI, עטוף אותו בבלוק קוד (\`\`\`) תחת כותרת "## הפרומפט".
5. החזר אך ורק JSON תקין: {"folder":"...","filename":"slug.md","title":"...","markdown_content":"..."}`;

    const parts = [{ text: systemPrompt }];
    if (rawText || extractedLinkText) parts.push({ text: `קלט:\n${rawText}${extractedLinkText}` });
    if (gemSelectedImage) parts.push({ inlineData: { mimeType: gemSelectedImage.mimeType, data: gemSelectedImage.base64 } });

    const body = JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json' }
    });

    const modelsToTry = [primaryModel, ...STATIC_FALLBACK_GEMINI_MODELS]
      .filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let parsed = null;
    const attemptErrors = [];
    for (let i = 0; i < modelsToTry.length; i++) {
      const m = modelsToTry[i];
      if (i === 0) {
        setBoxStatus('gemStatusBox', `מנתח עם Gemini (${m})...`, 'info');
      } else {
        const prevFailure = attemptErrors[attemptErrors.length - 1] || '';
        setBoxStatus('gemStatusBox', prevFailure ? `${prevFailure} — עובר למודל גיבוי (${m})...` : `עובר למודל גיבוי (${m})...`, 'info');
      }
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body
        });
        if (!res.ok) {
          attemptErrors.push(`${m}: HTTP ${res.status}`);
          continue;
        }
        parsed = parseGeminiJson(await res.json());
        break;
      } catch (e) {
        attemptErrors.push(`${m}: ${e?.message || 'שגיאת רשת'}`);
      }
    }
    if (!parsed) throw new Error(`כל המודלים נכשלו (${attemptErrors.join(' | ') || 'לא התקבלה תשובה תקינה'})`);

    document.getElementById('gemResFolder').value = sanitizeFolderName(parsed.folder || 'general');
    document.getElementById('gemResFilename').value = sanitizeFilename(parsed.filename || `note-${Date.now()}.md`);
    document.getElementById('gemResMarkdown').value = parsed.markdown_content || '';
    setBoxStatus('gemStatusBox', '', 'info');
    document.getElementById('gemResultSection').classList.remove('hidden');
  } catch (err) {
    setBoxStatus('gemStatusBox', `שגיאה: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function saveGeminiResultToGitHub() {
  const cfg = getConfig();
  const folder = sanitizeFolderName(document.getElementById('gemResFolder').value);
  const filename = sanitizeFilename(document.getElementById('gemResFilename').value);
  let markdown = document.getElementById('gemResMarkdown').value;
  if (!folder || !filename) {
    setBoxStatus('gemStatusBox', 'יש למלא תיקייה ושם קובץ.', 'error');
    return;
  }

  const btn = document.getElementById('gemSaveBtn');
  btn.disabled = true;
  try {
    setBoxStatus('gemStatusBox', 'מאמת פרטיות ושומר ל-GitHub...', 'info');
    if (!(await ensurePrivateRepoBeforeWrite())) throw new Error('המאגר אינו פרטי.');

    if (gemSelectedImage) {
      const imgName = `${Date.now()}-${filename.replace(/\.md$/i, '')}.${gemSelectedImage.ext}`;
      const imgPath = `assets/${imgName}`;
      await GitHubStorage.putFile(cfg, imgPath, gemSelectedImage.base64, `Add image: ${imgName}`);
      markdown += `\n\n## צילום מסך מצורף\n![צילום מסך](../${imgPath})\n`;
    }

    const filePath = `${folder}/${filename}`;
    const res = await GitHubStorage.putFile(cfg, filePath, utf8ToBase64(markdown), `Add note: ${filePath}`);
    const sha = res?.content?.sha || '';
    const extracted = extractNoteMetadata(markdown);
    const { body } = parseFrontmatter(markdown);
    await FtsStore.put(cfg, filePath, sha, markdown, extracted, body || '');

    allNotes.unshift({ path: filePath, folder, name: filename, sha, meta: extracted, rawMarkdown: markdown, bodyText: body || '' });
    allRepoBlobs.push({ path: filePath, sha });

    document.getElementById('gemUserInput').value = '';
    clearGemImage();
    document.getElementById('gemResultSection').classList.add('hidden');
    setBoxStatus('gemStatusBox', '', 'info');
    closeGeminiModal();
    renderAllViews();
    await openNote(filePath);
    showToast('הפתק נשמר בהצלחה ונפתח בדשבורד!');
  } catch (err) {
    setBoxStatus('gemStatusBox', `שגיאה בשמירה: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

// --- Settings Modal & Safe Sign-Out ---
function openSettings() {
  const cfg = getConfig();
  document.getElementById('cfgGeminiKey').value = cfg.geminiKey;
  document.getElementById('cfgGeminiModel').value = cfg.geminiModel;
  document.getElementById('cfgGhToken').value = cfg.ghToken;
  document.getElementById('cfgGhRepo').value = cfg.ghRepo;
  document.getElementById('cfgGhBranch').value = cfg.ghBranch;
  document.getElementById('settingsRepoNameLabel').textContent = cfg.ghRepo ? `${cfg.ghRepo} (${cfg.ghBranch})` : 'לא הוגדר מאגר';
  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.add('hidden');
}

async function saveSettings() {
  const modelVal = (document.getElementById('cfgGeminiModel').value || '').trim().replace(/^models\//, '') || DEFAULT_GEMINI_MODEL;
  const newRepo = document.getElementById('cfgGhRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
  const newBranch = document.getElementById('cfgGhBranch').value.trim() || 'main';
  const newToken = document.getElementById('cfgGhToken').value.trim();

  localStorage.setItem('sb_gemini_key', document.getElementById('cfgGeminiKey').value.trim());
  localStorage.setItem('sb_gemini_model', modelVal);
  localStorage.setItem('sb_gh_token', newToken);
  localStorage.setItem('sb_gh_repo', newRepo);
  localStorage.setItem('sb_gh_branch', newBranch);

  closeSettings();
  await verifyRepoPrivacy();
  await loadRepositoryData(true);
}

async function clearFtsCacheOnly() {
  await FtsStore.clearAll();
  privateImageBlobCache.clear();
  closeSettings();
  showToast('מטמון החיפוש נוקה — מסנכרן מחדש...', 'info');
  await loadRepositoryData(true);
}

async function signOutAndClearDevice() {
  if (!confirm('פעולה זו תמחק את ה-GitHub Token, מפתח Gemini וכל מטמון הפתקים מדפדפן זה. להמשיך?')) return;
  localStorage.removeItem('sb_gemini_key');
  localStorage.removeItem('sb_gemini_model');
  localStorage.removeItem('sb_gh_token');
  localStorage.removeItem('sb_gh_repo');
  localStorage.removeItem('sb_gh_branch');
  localStorage.removeItem('sb_note_meta_cache');
  await FtsStore.clearAll();
  privateImageBlobCache.clear();
  allNotes = [];
  allRepoBlobs = [];
  currentNotePath = '';
  isEditorMode = false;
  isRepoVerifiedPrivate = false;
  closeSettings();
  updateHeaderStatus('missing');
  showOverview();
  renderAllViews();
  showToast('התנתקת וכל הנתונים נוקו ממכשיר זה.');
}

// --- Global Listeners & Init ---
window.addEventListener('paste', (e) => {
  if (document.getElementById('geminiModal').classList.contains('hidden')) return;
  const items = e.clipboardData?.items || [];
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) handleGemImageFile(f);
    }
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && isEditorMode) {
    e.preventDefault();
    saveEditorNote();
    return;
  }
  if (e.key === 'Escape') {
    if (!document.getElementById('deleteConfirmModal').classList.contains('hidden')) { closeDeleteModal(); return; }
    if (!document.getElementById('settingsModal').classList.contains('hidden')) { closeSettings(); return; }
    if (!document.getElementById('geminiModal').classList.contains('hidden')) { closeGeminiModal(); return; }
    if (!document.getElementById('moveNoteModal').classList.contains('hidden')) { closeMoveNoteModal(); return; }
    if (!document.getElementById('newFolderModal').classList.contains('hidden')) { closeNewFolderModal(); return; }
  }
});

window.addEventListener('DOMContentLoaded', async () => {
  const gemInput = document.getElementById('gemUserInput');
  if (gemInput) {
    gemInput.addEventListener('input', () => {
      const hasUrl = /https?:\/\/[^\s]+/i.test(gemInput.value || '');
      document.getElementById('gemUrlHint').classList.toggle('hidden', !hasUrl);
    });
  }

  const cfg = getConfig();
  if (!cfg.ghToken || !cfg.ghRepo) {
    updateHeaderStatus('missing');
    renderAllViews();
    openSettings();
  } else {
    await verifyRepoPrivacy();
    await loadRepositoryData(false);
  }
});