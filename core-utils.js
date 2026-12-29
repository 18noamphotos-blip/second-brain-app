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

  window.SBCoreUtils = {
    DEFAULT_GEMINI_MODEL,
    DEPRECATED_GEMINI_MODELS,
    STATIC_FALLBACK_GEMINI_MODELS,
    MAX_IMAGE_DIMENSION,
    IMAGE_JPEG_QUALITY,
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
    setBoxStatus
  };
})();
