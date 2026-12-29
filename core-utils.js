/* ==========================================================================
   Second Brain — Shared Core Utilities (core-utils.js)
   Used by both index.html (Mobile PWA) and dashboard.html (Super Dashboard).
   Centralizes config/model helpers, Base64/path encoding, YAML frontmatter
   parsing, note type detection, image compression, and box status UI.
   ========================================================================== */

(function () {
  'use strict';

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
  const MAX_IMAGE_DIMENSION = 1600;
  const IMAGE_JPEG_QUALITY = 0.82;

  function isDeprecatedGeminiModel(modelId) {
    const id = (modelId || '').trim().replace(/^models\//, '').toLowerCase();
    if (!id) return true;
    if (DEPRECATED_GEMINI_MODELS.has(id)) return true;
    if (/^gemini-(?:1\.0|1\.5|2\.0)-/i.test(id)) return true;
    return false;
  }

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
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function base64ToUtf8(base64) {
    const bytes = base64ToUint8Array(base64);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function encodeGithubPath(path) {
    return (path || '')
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  }

  function resolveRepoRelativePath(mdFilePath, rawSrc) {
    const cleanSrc = (rawSrc || '').split('#')[0].split('?')[0].trim();
    let decodedSrc = cleanSrc;
    try {
      decodedSrc = decodeURIComponent(cleanSrc);
    } catch {
      decodedSrc = cleanSrc;
    }

    if (decodedSrc.startsWith('/')) {
      return decodedSrc.replace(/^\/+/, '');
    }

    const baseSegments = (mdFilePath || '').split('/').slice(0, -1);
    const relSegments = decodedSrc.split('/');
    const resolved = [...baseSegments];

    for (const seg of relSegments) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (resolved.length > 0) resolved.pop();
      } else {
        resolved.push(seg);
      }
    }
    return resolved.join('/');
  }

  function getMimeTypeFromPath(path) {
    const ext = ((path || '').split('.').pop() || '').toLowerCase();
    const map = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      svg: 'image/svg+xml',
      bmp: 'image/bmp',
      avif: 'image/avif',
      ico: 'image/x-icon'
    };
    return map[ext] || 'image/png';
  }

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
    if (!match) {
      return { meta: null, body: cleaned };
    }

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

      if (key === 'title') {
        meta.title = stripQuotes(rawVal);
      } else if (key === 'date' || key === 'created') {
        if (!meta.date) meta.date = stripQuotes(rawVal);
      } else if (key === 'source' || key === 'url') {
        if (!meta.source) meta.source = stripQuotes(rawVal);
      } else if (key === 'tags') {
        if (!rawVal) {
          inTagsList = true;
        } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
          const inner = rawVal.slice(1, -1).trim();
          if (inner) {
            meta.tags.push(
              ...inner
                .split(',')
                .map((t) => stripQuotes(t))
                .filter(Boolean)
            );
          }
        } else {
          const items = rawVal
            .split(',')
            .map((t) => stripQuotes(t))
            .filter(Boolean);
          meta.tags.push(...items);
        }
      }
    }

    const hasAnyMeta = Boolean(meta.title || meta.date || meta.source || meta.tags.length > 0);
    return { meta: hasAnyMeta ? meta : null, body };
  }

  function extractNoteMetadata(rawMarkdown) {
    const { meta, body } = parseFrontmatter(rawMarkdown || '');
    let title = (meta?.title || '').trim();

    if (!title && body) {
      const h1Match = body.match(/^\s*#\s+(.+?)\s*$/m);
      if (h1Match) {
        title = h1Match[1].replace(/\*\*|__/g, '').trim();
      }
    }

    const tags = Array.isArray(meta?.tags) ? meta.tags : [];
    const source = (meta?.source || '').trim();
    const date = (meta?.date || '').trim();
    const hasPrompt =
      /prompt|פרומפט/i.test(`${title} ${source} ${tags.join(' ')}`) ||
      /##\s*.*(?:פרומפט|prompt)/i.test(body || '');
    const hasImage = /!\[[^\]]*\]\([^)]+\)/.test(body || '');

    return {
      title,
      date,
      source,
      tags,
      hasFrontmatter: Boolean(meta),
      hasPrompt,
      hasImage
    };
  }

  function getFallbackDisplayName(fileOrNote) {
    return ((fileOrNote && fileOrNote.name) || '').replace(/\.md$/i, '').replace(/[-_]+/g, ' ');
  }

  function detectNoteContentType(fileOrNote) {
    const meta = (fileOrNote && fileOrNote.meta) || {};
    const source = (meta.source || '').toLowerCase();
    const title = (meta.title || '').toLowerCase();
    const tagsStr = (meta.tags || []).join(' ').toLowerCase();
    const name = ((fileOrNote && fileOrNote.name) || '').toLowerCase();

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

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('שגיאה בקריאת קובץ התמונה'));
      reader.readAsDataURL(file);
    });
  }

  async function compressImageFile(file) {
    const origType = file.type || 'image/png';
    const origSize = file.size || 0;

    if (origType === 'image/svg+xml' || origType === 'image/gif') {
      const dataUrl = await readFileAsDataUrl(file);
      const base64 = dataUrl.split(',')[1];
      const ext = origType === 'image/svg+xml' ? 'svg' : 'gif';
      return { dataUrl, base64, mimeType: origType, ext, originalSize: origSize, compressedSize: origSize };
    }

    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = objectUrl;
        });

        let targetW = img.naturalWidth || img.width;
        let targetH = img.naturalHeight || img.height;

        if (targetW > MAX_IMAGE_DIMENSION || targetH > MAX_IMAGE_DIMENSION) {
          if (targetW >= targetH) {
            targetH = Math.round((targetH * MAX_IMAGE_DIMENSION) / targetW);
            targetW = MAX_IMAGE_DIMENSION;
          } else {
            targetW = Math.round((targetW * MAX_IMAGE_DIMENSION) / targetH);
            targetH = MAX_IMAGE_DIMENSION;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, targetW);
        canvas.height = Math.max(1, targetH);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const compressedDataUrl = canvas.toDataURL('image/jpeg', IMAGE_JPEG_QUALITY);
        const compressedBase64 = compressedDataUrl.split(',')[1];
        const compressedSize = Math.round((compressedBase64.length * 3) / 4);

        const wasResized = targetW < (img.naturalWidth || targetW) || targetH < (img.naturalHeight || targetH);
        if (!wasResized && origSize > 0 && compressedSize >= origSize) {
          const origDataUrl = await readFileAsDataUrl(file);
          const origBase64 = origDataUrl.split(',')[1];
          const ext = origType.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png';
          return { dataUrl: origDataUrl, base64: origBase64, mimeType: origType, ext, originalSize: origSize, compressedSize: origSize };
        }

        return {
          dataUrl: compressedDataUrl,
          base64: compressedBase64,
          mimeType: 'image/jpeg',
          ext: 'jpg',
          originalSize: origSize,
          compressedSize
        };
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      const dataUrl = await readFileAsDataUrl(file);
      const base64 = dataUrl.split(',')[1];
      const ext = origType.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png';
      return { dataUrl, base64, mimeType: origType, ext, originalSize: origSize, compressedSize: origSize };
    }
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
    if (type === 'error') {
      box.classList.add('bg-red-950/60', 'border-red-500/40', 'text-red-200');
    } else if (type === 'success') {
      box.classList.add('bg-emerald-950/60', 'border-emerald-500/40', 'text-emerald-200');
    } else {
      box.classList.add('bg-slate-900', 'border-slate-700', 'text-slate-200');
    }
    box.textContent = msg;
  }

  function escapeHtml(str) {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- Inline Lucide SVG Helpers (100% Offline PWA Reliable) ---
  const SVG_PATHS = {
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    fileText: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    square: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    sparkles: '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
    externalLink: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" x2="21" y1="14" y2="3"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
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

  async function checkGithubRepoPrivacy(cfg) {
    try {
      const res = await fetch(`https://api.github.com/repos/${cfg.ghRepo}`, {
        headers: {
          Authorization: `Bearer ${cfg.ghToken}`,
          Accept: 'application/vnd.github+json'
        },
        cache: 'no-store'
      });
      if (!res.ok) return 'error';
      const repoData = await res.json();
      return repoData.private === true ? 'private' : 'public';
    } catch {
      return 'error';
    }
  }

  function revokeBlobUrls(urlList) {
    if (!Array.isArray(urlList)) return;
    for (const url of urlList) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    urlList.length = 0;
  }

  async function loadPrivateImagesIntoContainer(containerEl, mdFilePath, cfg, options = {}) {
    const { fetchFileBase64, blobCache, activeBlobUrls, isStillActive } = options;
    const privateImgs = Array.from(containerEl.querySelectorAll('img[data-gh-src]'));
    if (privateImgs.length === 0) return;

    await Promise.all(
      privateImgs.map(async (img) => {
        const origSrc = img.getAttribute('data-gh-src');
        const placeholder = img.previousElementSibling?.classList.contains('gh-img-loader')
          ? img.previousElementSibling
          : null;

        try {
          const repoImgPath = resolveRepoRelativePath(mdFilePath, origSrc);
          const cacheKey = `${cfg.ghRepo}:${cfg.ghBranch}:${repoImgPath}`;
          let blob = blobCache ? blobCache.get(cacheKey) : undefined;

          if (!blob) {
            const { base64 } = await fetchFileBase64(cfg, repoImgPath);
            const bytes = base64ToUint8Array(base64);
            const mimeType = getMimeTypeFromPath(repoImgPath);
            blob = new Blob([bytes], { type: mimeType });
            if (blobCache) blobCache.set(cacheKey, blob);
          }

          if (typeof isStillActive === 'function' && !isStillActive()) return;

          const objectUrl = URL.createObjectURL(blob);
          if (Array.isArray(activeBlobUrls)) activeBlobUrls.push(objectUrl);
          img.src = objectUrl;
          img.classList.remove('hidden');
          if (placeholder) placeholder.remove();
        } catch (err) {
          if (placeholder) {
            placeholder.className = 'my-3 px-4 py-3 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200 text-center';
            placeholder.textContent = `לא ניתן לטעון תמונה (${origSrc}): ${err.message}`;
          }
        }
      })
    );
  }

  window.SBCoreUtils = {
    DEFAULT_GEMINI_MODEL,
    DEPRECATED_GEMINI_MODELS,
    STATIC_FALLBACK_GEMINI_MODELS,
    MAX_IMAGE_DIMENSION,
    IMAGE_JPEG_QUALITY,
    SVG_PATHS,
    isDeprecatedGeminiModel,
    getConfig,
    utf8ToBase64,
    base64ToUint8Array,
    base64ToUtf8,
    encodeGithubPath,
    resolveRepoRelativePath,
    getMimeTypeFromPath,
    stripQuotes,
    parseFrontmatter,
    extractNoteMetadata,
    getFallbackDisplayName,
    detectNoteContentType,
    readFileAsDataUrl,
    compressImageFile,
    setBoxStatus,
    escapeHtml,
    createSvgIcon,
    checkGithubRepoPrivacy,
    revokeBlobUrls,
    loadPrivateImagesIntoContainer
  };
})();
