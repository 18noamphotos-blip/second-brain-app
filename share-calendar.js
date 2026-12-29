/* ==========================================================================
   Second Brain — Shared Visual Share & Google Calendar Module (share-calendar.js)
   Used by both index.html (Mobile PWA) and dashboard.html (Super Dashboard).
   Zero-server visual HTML export (with Base64 embedded private images),
   WhatsApp/Web Share API (text + image attachments), Print/PDF export,
   and instant Google Calendar event creation.
   ========================================================================== */

(function () {
  'use strict';

  const APP_URL = 'https://18noamphotos-blip.github.io/second-brain-app/';
  const DASHBOARD_URL = 'https://18noamphotos-blip.github.io/second-brain-app/dashboard.html';

  let activeShareTarget = null; // { type: 'note' | 'folder', ... }
  let isShareBusy = false;

  // --- Shared Config & GitHub Fetch Helpers ---
  function getCfg() {
    return {
      ghToken: localStorage.getItem('sb_gh_token') || '',
      ghRepo: localStorage.getItem('sb_gh_repo') || '',
      ghBranch: localStorage.getItem('sb_gh_branch') || 'main'
    };
  }

  function encodeGhPath(path) {
    return (path || '').split('/').map((s) => encodeURIComponent(s)).join('/');
  }

  function b64ToBytes(b64) {
    const clean = (b64 || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function b64ToUtf8(b64) {
    return new TextDecoder('utf-8').decode(b64ToBytes(b64));
  }

  function getMimeFromPath(path) {
    const ext = ((path || '').split('.').pop() || '').toLowerCase();
    const map = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
      bmp: 'image/bmp', avif: 'image/avif'
    };
    return map[ext] || 'image/png';
  }

  function resolveRelativePath(mdFilePath, rawSrc) {
    const cleanSrc = (rawSrc || '').split('#')[0].split('?')[0].trim();
    let decoded = cleanSrc;
    try { decoded = decodeURIComponent(cleanSrc); } catch {}
    if (decoded.startsWith('/')) return decoded.replace(/^\/+/, '');
    const base = (mdFilePath || '').split('/').slice(0, -1);
    const rel = decoded.split('/');
    const out = [...base];
    for (const seg of rel) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (out.length > 0) out.pop(); }
      else out.push(seg);
    }
    return out.join('/');
  }

  async function fetchGhBase64(cfg, repoPath) {
    const apiUrl = `https://api.github.com/repos/${cfg.ghRepo}/contents/${encodeGhPath(repoPath)}?ref=${encodeURIComponent(cfg.ghBranch)}`;
    const res = await fetch(apiUrl, {
      headers: {
        Authorization: `Bearer ${cfg.ghToken}`,
        Accept: 'application/vnd.github+json'
      },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`שגיאה בטעינת ${repoPath} (${res.status})`);
    const data = await res.json();
    if (data.content && data.encoding === 'base64') {
      return data.content.replace(/\s+/g, '');
    }
    if (data.sha) {
      const blobRes = await fetch(`https://api.github.com/repos/${cfg.ghRepo}/git/blobs/${encodeURIComponent(data.sha)}`, {
        headers: {
          Authorization: `Bearer ${cfg.ghToken}`,
          Accept: 'application/vnd.github+json'
        }
      });
      if (!blobRes.ok) throw new Error(`שגיאה בטעינת Blob (${blobRes.status})`);
      const blobData = await blobRes.json();
      return (blobData.content || '').replace(/\s+/g, '');
    }
    throw new Error('לא ניתן לקרוא קובץ מ-GitHub');
  }

  const stripQuotes = (window.SBCoreUtils && window.SBCoreUtils.stripQuotes) || ((str) => {
    const s = (str || '').trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      return s.slice(1, -1).trim();
    }
    return s;
  });

  function parseFm(rawMarkdown) {
    const cleaned = (rawMarkdown || '').replace(/^\uFEFF/, '');
    const m = cleaned.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!m) return { meta: { title: '', date: '', source: '', tags: [] }, body: cleaned };
    const yaml = m[1];
    const body = cleaned.slice(m[0].length);
    const meta = { title: '', date: '', source: '', tags: [] };
    let inTags = false;
    for (const rawLine of yaml.split(/\r?\n/)) {
      const t = rawLine.trim();
      if (!t || t.startsWith('#')) continue;
      if (inTags) {
        const item = t.match(/^-\s+(.+)$/);
        if (item) { const v = stripQuotes(item[1]); if (v) meta.tags.push(v); continue; }
        inTags = false;
      }
      const kv = t.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === 'title') meta.title = stripQuotes(v);
      else if ((k === 'date' || k === 'created') && !meta.date) meta.date = stripQuotes(v);
      else if ((k === 'source' || k === 'url') && !meta.source) meta.source = stripQuotes(v);
      else if (k === 'tags') {
        if (!v) inTags = true;
        else if (v.startsWith('[') && v.endsWith(']')) {
          const inner = v.slice(1, -1).trim();
          if (inner) meta.tags.push(...inner.split(',').map(stripQuotes).filter(Boolean));
        } else {
          meta.tags.push(...v.split(',').map(stripQuotes).filter(Boolean));
        }
      }
    }
    return { meta, body };
  }

  const escapeHtml = (window.SBCoreUtils && window.SBCoreUtils.escapeHtml) || ((str) => (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;'));

  function markdownToPlainText(md) {
    return (md || '')
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\((?:tel|mailto):[^)]+\)/gi, '$1')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`{3}[^\n]*\n([\s\S]*?)`{3}/g, '\n$1\n')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function safeFileSlug(name) {
    return (name || 'second-brain-share')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'note';
  }

  // --- 1. Instant Google Calendar Integration ---
  async function openCalendarForNote(noteInput) {
    const cfg = getCfg();
    let raw = noteInput.rawMarkdown || '';
    if (!raw && noteInput.path && cfg.ghToken && cfg.ghRepo) {
      try {
        raw = b64ToUtf8(await fetchGhBase64(cfg, noteInput.path));
      } catch {
        raw = '';
      }
    }
    const { meta, body } = parseFm(raw);
    const title = (noteInput.title || meta.title || (noteInput.path || '').split('/').pop().replace(/\.md$/i, '') || 'תזכורת מהמוח השני').trim();
    const plainBody = markdownToPlainText(body).slice(0, 1200);

    const detailsParts = [];
    if (plainBody) detailsParts.push(plainBody);
    let eventDateParam = '';
    if (window.SBContactActions) {
      const contacts = window.SBContactActions.extractContactsFromMarkdown(raw, meta);
      const contactLines = [];
      for (const p of contacts.phones) contactLines.push(`טלפון: ${p.display}`);
      for (const em of contacts.emails) contactLines.push(`אימייל: ${em.display}`);
      if (contactLines.length > 0 && !plainBody.includes(contacts.phones[0]?.display || '___NO_MATCH___')) {
        detailsParts.push(`פרטי קשר:\n${contactLines.join('\n')}`);
      } else if (contactLines.length > 0) {
        detailsParts.push(`פרטי קשר מהירים:\n${contactLines.join('\n')}`);
      }
      const evDate = window.SBContactActions.extractCalendarEventDate(raw, meta);
      if (evDate) {
        eventDateParam = `&dates=${evDate.startYmd}/${evDate.endYmd}`;
      }
    }
    if (meta.source) detailsParts.push(`מקור: ${meta.source}`);
    detailsParts.push(`נפתח מתוך המוח השני:\n${DASHBOARD_URL}`);

    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}${eventDateParam}&details=${encodeURIComponent(detailsParts.join('\n\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function openCalendarForFolder(folderInput) {
    const folderName = (folderInput.folderName || 'תיקייה').trim();
    const files = Array.isArray(folderInput.files) ? folderInput.files : [];
    const title = `המוח השני — ${folderName}`;
    const lines = files.slice(0, 25).map((f, idx) => {
      const label = f.meta?.title || (f.name || f.path || '').replace(/\.md$/i, '');
      return `${idx + 1}. ${label}`;
    });
    const details = [
      `פתקים בתיקייה "${folderName}" (${files.length}):`,
      lines.join('\n'),
      `\nפתח בדשבורד המוח השני:\n${DASHBOARD_URL}`
    ].join('\n\n');

    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&details=${encodeURIComponent(details)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  // --- 2. Load Notes + Embed Private Images (Base64) ---
  async function loadTargetNotesWithMedia(target, onProgress) {
    const cfg = getCfg();
    const items = [];

    if (target.type === 'note') {
      let raw = target.rawMarkdown || '';
      if (!raw && target.path && cfg.ghToken && cfg.ghRepo) {
        if (onProgress) onProgress('טוען את תוכן הפתק מ-GitHub...');
        raw = b64ToUtf8(await fetchGhBase64(cfg, target.path));
      }
      items.push({ path: target.path || 'note.md', rawMarkdown: raw, fallbackTitle: target.title || '' });
    } else if (target.type === 'folder') {
      const files = Array.isArray(target.files) ? target.files : [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        let raw = f.rawMarkdown || '';
        if (!raw && f.path && cfg.ghToken && cfg.ghRepo) {
          if (onProgress) onProgress(`טוען פתק ${i + 1} מתוך ${files.length}...`);
          try {
            raw = b64ToUtf8(await fetchGhBase64(cfg, f.path));
          } catch {
            raw = '';
          }
        }
        items.push({ path: f.path, rawMarkdown: raw, fallbackTitle: f.meta?.title || f.name || '' });
      }
    }

    const parsedNotes = [];
    const imageFilesForWebShare = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const { meta, body } = parseFm(item.rawMarkdown);
      const title = (meta.title || item.fallbackTitle || item.path.split('/').pop().replace(/\.md$/i, '')).trim();
      let cleanBody = body;
      if (meta.title) {
        const firstH1 = cleanBody.match(/^\s*#\s+(.+?)\r?\n/);
        if (firstH1 && firstH1[1].trim() === meta.title.trim()) {
          cleanBody = cleanBody.slice(firstH1[0].length);
        }
      }

      // Render Markdown to sanitized HTML
      let rendered = '';
      if (typeof marked !== 'undefined' && typeof marked.parse === 'function') {
        rendered = marked.parse(cleanBody || '', { gfm: true, breaks: true });
      } else {
        rendered = `<pre>${escapeHtml(cleanBody)}</pre>`;
      }
      if (typeof DOMPurify !== 'undefined') {
        rendered = DOMPurify.sanitize(rendered, { USE_PROFILES: { html: true } });
      }

      // Parse HTML and inline relative private images as Base64 data URIs
      const parser = new DOMParser();
      const doc = parser.parseFromString(rendered, 'text/html');
      doc.body.querySelectorAll('a[href]').forEach((a) => {
        const href = (a.getAttribute('href') || '').trim();
        if (/^https?:/i.test(href)) {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        } else {
          a.removeAttribute('target');
          a.removeAttribute('rel');
        }
      });
      if (window.SBContactActions) {
        window.SBContactActions.linkifyContactsInContainer(doc.body);
      }
      const contacts = window.SBContactActions
        ? window.SBContactActions.extractContactsFromMarkdown(item.rawMarkdown, meta)
        : null;

      const imgs = Array.from(doc.body.querySelectorAll('img'));
      for (let j = 0; j < imgs.length; j++) {
        const img = imgs[j];
        const origSrc = (img.getAttribute('src') || '').trim();
        if (!origSrc || /^(https?:|data:|blob:|\/\/)/i.test(origSrc)) continue;
        if (!cfg.ghToken || !cfg.ghRepo) continue;

        try {
          if (onProgress) onProgress(`מטמיע תמונה מצורפת (${j + 1}/${imgs.length})...`);
          const repoImgPath = resolveRelativePath(item.path, origSrc);
          const b64 = await fetchGhBase64(cfg, repoImgPath);
          const mime = getMimeFromPath(repoImgPath);
          img.setAttribute('src', `data:${mime};base64,${b64}`);

          const imgName = repoImgPath.split('/').pop() || `image-${j + 1}.jpg`;
          const bytes = b64ToBytes(b64);
          imageFilesForWebShare.push(new File([bytes], imgName, { type: mime }));
        } catch {
          img.removeAttribute('src');
          img.setAttribute('alt', `[תמונה שלא נטענה: ${origSrc}]`);
        }
      }

      parsedNotes.push({
        id: `note-${i + 1}`,
        title,
        date: meta.date || '',
        source: meta.source || '',
        tags: meta.tags || [],
        contacts,
        bodyPlain: markdownToPlainText(cleanBody),
        bodyHtml: doc.body.innerHTML
      });
    }

    return { notes: parsedNotes, imageFiles: imageFilesForWebShare };
  }

  // --- 3. Build Clean, Light, Self-Contained Visual RTL HTML Document ---
  function buildVisualHtmlDocument(docTitle, notes, isFolder) {
    const todayStr = new Date().toLocaleDateString('he-IL');
    const tocHtml = isFolder && notes.length > 1
      ? `<nav class="toc">
          <div class="toc-title">תוכן עניינים (${notes.length} פתקים)</div>
          <ol>${notes.map((n) => `<li><a href="#${n.id}">${escapeHtml(n.title)}</a>${n.date ? ` <span class="toc-date">${escapeHtml(n.date)}</span>` : ''}</li>`).join('')}</ol>
        </nav>`
      : '';

    const cardsHtml = notes.map((n) => {
      const metaBadges = [];
      if (n.date) metaBadges.push(`<span class="badge">📅 ${escapeHtml(n.date)}</span>`);
      if (n.source) {
        if (/^https?:\/\//i.test(n.source)) {
          metaBadges.push(`<a class="badge badge-link" href="${escapeHtml(n.source)}" target="_blank" rel="noopener noreferrer">🔗 קישור מקור ↗</a>`);
        } else {
          metaBadges.push(`<span class="badge">🔗 ${escapeHtml(n.source)}</span>`);
        }
      }
      const tagsHtml = n.tags.length > 0
        ? `<div class="tags">${n.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>`
        : '';
      const quickActionsHtml = (window.SBContactActions && n.contacts)
        ? window.SBContactActions.buildSharedQuickActionsHtml(n.contacts, n.title)
        : '';

      return `<article id="${n.id}" class="note-card">
        <header class="note-header">
          <h2 class="note-title">${escapeHtml(n.title)}</h2>
          ${metaBadges.length ? `<div class="meta-row">${metaBadges.join('')}</div>` : ''}
          ${tagsHtml}
        </header>
        ${quickActionsHtml}
        <div class="markdown-body">${n.bodyHtml}</div>
      </article>`;
    }).join('\n');

    return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(docTitle)} — שיתוף מהמוח השני</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      background: #f8fafc;
      color: #0f172a;
      font-family: 'Heebo', system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.75;
    }
    .container { max-width: 820px; margin: 0 auto; }
    .doc-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      padding-bottom: 16px;
      margin-bottom: 22px;
      border-bottom: 2px solid #e2e8f0;
    }
    .doc-brand { font-size: 13px; font-weight: 700; color: #4f46e5; letter-spacing: -0.01em; }
    .doc-heading { margin: 4px 0 0; font-size: 24px; font-weight: 800; color: #0f172a; }
    .doc-date { font-size: 12px; color: #64748b; }
    .toc {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px 20px;
      margin-bottom: 22px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
    }
    .toc-title { font-size: 14px; font-weight: 700; color: #334155; margin-bottom: 8px; }
    .toc ol { margin: 0; padding-right: 20px; }
    .toc li { margin: 5px 0; font-size: 14px; }
    .toc a { color: #4f46e5; text-decoration: none; font-weight: 500; }
    .toc a:hover { text-decoration: underline; }
    .toc-date { font-size: 12px; color: #94a3b8; margin-right: 6px; }
    .note-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 24px 26px;
      margin-bottom: 20px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
      page-break-inside: avoid;
    }
    .note-header { border-bottom: 1px solid #f1f5f9; padding-bottom: 14px; margin-bottom: 18px; }
    .note-title { margin: 0 0 10px; font-size: 21px; font-weight: 800; color: #0f172a; line-height: 1.35; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      color: #475569;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      padding: 3px 10px;
      border-radius: 8px;
      text-decoration: none;
    }
    .badge-link { color: #4338ca; background: #eef2ff; border-color: #c7d2fe; font-weight: 600; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .tag {
      font-size: 11px;
      color: #4338ca;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      padding: 2px 9px;
      border-radius: 999px;
    }
    .markdown-body { font-size: 15.5px; color: #1e293b; word-wrap: break-word; }
    .markdown-body h1 { font-size: 20px; font-weight: 800; margin: 20px 0 10px; color: #0f172a; }
    .markdown-body h2 { font-size: 17.5px; font-weight: 700; margin: 18px 0 8px; color: #312e81; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .markdown-body h3 { font-size: 16px; font-weight: 700; margin: 14px 0 6px; color: #1e293b; }
    .markdown-body p { margin: 10px 0; }
    .markdown-body ul, .markdown-body ol { margin: 10px 0; padding-right: 22px; padding-left: 0; }
    .markdown-body li { margin: 5px 0; }
    .markdown-body a { color: #2563eb; text-decoration: underline; word-break: break-word; }
    .markdown-body blockquote {
      margin: 14px 0;
      padding: 10px 14px;
      border-right: 3px solid #6366f1;
      background: #eef2ff;
      border-radius: 6px 0 0 6px;
      color: #1e293b;
    }
    .markdown-body code {
      background: #f1f5f9;
      color: #3730a3;
      padding: 2px 6px;
      border-radius: 5px;
      font-size: 0.88em;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      direction: ltr;
      unicode-bidi: embed;
    }
    .code-wrap { position: relative; margin: 14px 0; }
    .markdown-body pre {
      background: #0f172a;
      color: #f8fafc;
      border-radius: 10px;
      padding: 40px 16px 14px;
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
      direction: auto;
      text-align: start;
      margin: 0;
      font-size: 13.5px;
      line-height: 1.6;
    }
    .markdown-body pre code { background: transparent; color: inherit; padding: 0; font-size: inherit; }
    .copy-btn {
      position: absolute;
      top: 8px;
      left: 8px;
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #475569;
      border-radius: 7px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
    .copy-btn:hover { background: #334155; color: #fff; }
    .copy-btn.ok { background: #059669; border-color: #10b981; color: #fff; }
    .markdown-body img {
      max-width: 100%;
      height: auto;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      margin: 14px auto;
      display: block;
    }
    .markdown-body table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 14px; }
    .markdown-body th, .markdown-body td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
    .markdown-body th { background: #f1f5f9; font-weight: 700; }
    .sb-contact-link {
      direction: ltr;
      unicode-bidi: isolate;
      display: inline-block;
      color: #0369a1;
      text-decoration: underline;
      text-underline-offset: 2px;
      font-weight: 600;
    }
    .shared-quick-actions {
      background: #f0f9ff;
      border: 1px solid #bae6fd;
      border-radius: 12px;
      padding: 12px 14px;
      margin-bottom: 18px;
    }
    .qa-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .qa-title { font-size: 13px; font-weight: 700; color: #0c4a6e; }
    .qa-vcard {
      font-size: 12px;
      font-weight: 600;
      color: #3730a3;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      border-radius: 8px;
      padding: 4px 10px;
      text-decoration: none;
    }
    .qa-vcard:hover { background: #e0e7ff; }
    .qa-grid { display: flex; flex-wrap: wrap; gap: 8px; }
    .qa-group {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 4px 8px;
      font-size: 13px;
    }
    .qa-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      text-decoration: none;
      font-weight: 600;
      border-radius: 7px;
      padding: 3px 8px;
      font-size: 12.5px;
    }
    .qa-phone { color: #0369a1; background: #e0f2fe; unicode-bidi: isolate; }
    .qa-wa { color: #047857; background: #d1fae5; }
    .qa-mail { color: #4338ca; background: #eef2ff; unicode-bidi: isolate; }
    .qa-map { color: #b45309; background: #fef3c7; }
    .qa-waze { color: #0e7490; background: #cffafe; }
    .qa-addr { font-size: 12.5px; color: #1e293b; }
    .qa-ref-label { font-size: 12px; color: #475569; }
    .qa-ref { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; font-weight: 700; color: #6d28d9; unicode-bidi: isolate; }
    .qa-copy {
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 2px 8px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
    .qa-copy:hover { background: #e2e8f0; }
    .qa-copy.ok { background: #059669; border-color: #10b981; color: #fff; }
    .doc-footer { text-align: center; font-size: 12px; color: #94a3b8; margin-top: 28px; }
    @media print {
      body { background: #fff; padding: 0; }
      .note-card { box-shadow: none; border: 1px solid #cbd5e1; }
      .shared-quick-actions { background: #f8fafc; border: 1px solid #cbd5e1; }
      .copy-btn, .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="doc-banner">
      <div>
        <div class="doc-brand">המוח השני — מסמך משותף</div>
        <h1 class="doc-heading">${escapeHtml(docTitle)}</h1>
      </div>
      <div class="doc-date">הופק בתאריך ${escapeHtml(todayStr)}</div>
    </header>
    ${tocHtml}
    ${cardsHtml}
    <footer class="doc-footer">שותף לצפייה בלבד מתוך "המוח השני"</footer>
  </div>
  <script>
    document.querySelectorAll('.markdown-body pre').forEach(function (pre) {
      var wrap = document.createElement('div');
      wrap.className = 'code-wrap';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = 'העתק';
      btn.onclick = function () {
        var text = pre.textContent || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            btn.textContent = 'הועתק!';
            btn.classList.add('ok');
            setTimeout(function () { btn.textContent = 'העתק'; btn.classList.remove('ok'); }, 2000);
          });
        }
      };
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(btn);
      wrap.appendChild(pre);
    });
    document.querySelectorAll('.qa-copy').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-copy-val') || '';
        if (val && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val).then(function () {
            btn.textContent = 'הועתק!';
            btn.classList.add('ok');
            setTimeout(function () { btn.textContent = 'העתק'; btn.classList.remove('ok'); }, 2000);
          });
        }
      });
    });
  <\/script>
</body>
</html>`;
  }

  // --- 4. Share Modal UI (Auto-injected once) ---
  function ensureShareModalDom() {
    if (document.getElementById('sbShareModal')) return;
    const modal = document.createElement('div');
    modal.id = 'sbShareModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'sbShareModalTitle');
    modal.className = 'hidden fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div class="min-w-0">
            <h3 id="sbShareModalTitle" class="font-bold text-base sm:text-lg text-slate-50 truncate">שיתוף לצפייה בלבד</h3>
            <p id="sbShareModalSubtitle" class="text-xs text-slate-400 truncate mt-0.5"></p>
          </div>
          <button type="button" id="sbShareCloseBtn" aria-label="סגור חלון שיתוף"
            class="w-9 h-9 rounded-full hover:bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition shrink-0">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>

        <p class="text-xs text-slate-300 leading-relaxed bg-indigo-950/40 border border-indigo-500/25 rounded-xl p-3">
          המקבל לא צריך חשבון GitHub או Token — התוכן והתמונות נארזים בבטחה בלי לחשוף את שאר המאגר שלך.
        </p>

        <div id="sbShareStatus" class="hidden text-xs rounded-xl p-3 border break-words"></div>

        <div class="space-y-2.5">
          <button id="sbShareHtmlBtn" type="button"
            class="w-full text-right p-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white transition flex items-center gap-3 shadow-lg shadow-indigo-600/20">
            <span class="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8"/><path d="M8 17h6"/></svg>
            </span>
            <span class="min-w-0">
              <span class="block font-bold text-sm">עמוד ויזואלי מעוצב (.html כולל תמונות)</span>
              <span class="block text-[11px] text-indigo-100/90">נפתח יפה בכל טלפון/מחשב עם כל הנספחים וכפתורי העתקה</span>
            </span>
          </button>

          <button id="sbShareTextBtn" type="button"
            class="w-full text-right p-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 transition flex items-center gap-3">
            <span class="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
              <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>
            </span>
            <span class="min-w-0">
              <span class="block font-semibold text-sm">שיתוף מהיר לוואטסאפ / אפליקציות</span>
              <span class="block text-[11px] text-slate-400">שולח טקסט נקי + תמונות מצורפות (או מעתיק ללוח במחשב)</span>
            </span>
          </button>

          <button id="sbSharePdfBtn" type="button"
            class="w-full text-right p-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 transition flex items-center gap-3">
            <span class="w-9 h-9 rounded-lg bg-sky-500/15 text-sky-300 flex items-center justify-center shrink-0">
              <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>
            </span>
            <span class="min-w-0">
              <span class="block font-semibold text-sm">הדפסה / שמירה כ-PDF מעוצב</span>
              <span class="block text-[11px] text-slate-400">יוצר מסמך PDF בהיר ונקי כולל כל התמונות</span>
            </span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeShareModal();
    });
    document.getElementById('sbShareCloseBtn').onclick = () => closeShareModal();
    document.getElementById('sbShareHtmlBtn').onclick = () => executeShareAction('html');
    document.getElementById('sbShareTextBtn').onclick = () => executeShareAction('text');
    document.getElementById('sbSharePdfBtn').onclick = () => executeShareAction('pdf');
  }

  function setShareStatus(msg, type = 'info') {
    const box = document.getElementById('sbShareStatus');
    if (!box) return;
    if (!msg) { box.classList.add('hidden'); return; }
    box.classList.remove(
      'hidden',
      'bg-slate-950', 'border-slate-700', 'text-slate-200',
      'bg-red-950/60', 'border-red-500/40', 'text-red-200',
      'bg-emerald-950/60', 'border-emerald-500/40', 'text-emerald-200'
    );
    if (type === 'error') box.classList.add('bg-red-950/60', 'border-red-500/40', 'text-red-200');
    else if (type === 'success') box.classList.add('bg-emerald-950/60', 'border-emerald-500/40', 'text-emerald-200');
    else box.classList.add('bg-slate-950', 'border-slate-700', 'text-slate-200');
    box.textContent = msg;
  }

  function setShareButtonsDisabled(disabled) {
    ['sbShareHtmlBtn', 'sbShareTextBtn', 'sbSharePdfBtn'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  function openShareModalForNote(noteInput) {
    ensureShareModalDom();
    activeShareTarget = { type: 'note', ...noteInput };
    const label = noteInput.title || (noteInput.path || '').split('/').pop().replace(/\.md$/i, '') || 'פתק';
    document.getElementById('sbShareModalTitle').textContent = 'שיתוף פתק לצפייה בלבד';
    document.getElementById('sbShareModalSubtitle').textContent = label;
    setShareStatus('', 'info');
    document.getElementById('sbShareModal').classList.remove('hidden');
    if (typeof window.pushNavLayer === 'function') window.pushNavLayer('share');
  }

  function openShareModalForFolder(folderInput) {
    ensureShareModalDom();
    activeShareTarget = { type: 'folder', ...folderInput };
    const count = (folderInput.files || []).length;
    document.getElementById('sbShareModalTitle').textContent = 'שיתוף תיקייה לצפייה בלבד';
    document.getElementById('sbShareModalSubtitle').textContent = `${folderInput.folderName} (${count} פתקים)`;
    setShareStatus('', 'info');
    document.getElementById('sbShareModal').classList.remove('hidden');
    if (typeof window.pushNavLayer === 'function') window.pushNavLayer('share');
  }

  function closeShareModal(options = {}) {
    if (isShareBusy) return;
    const modal = document.getElementById('sbShareModal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    activeShareTarget = null;
    if (!options.fromPopstate && typeof window.popNavLayerFromUi === 'function') {
      window.popNavLayerFromUi(1);
    }
  }

  function triggerFileDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function executeShareAction(mode) {
    if (!activeShareTarget || isShareBusy) return;
    isShareBusy = true;
    setShareButtonsDisabled(true);

    try {
      const { notes, imageFiles } = await loadTargetNotesWithMedia(activeShareTarget, (msg) => {
        setShareStatus(msg, 'info');
      });

      if (notes.length === 0) throw new Error('לא נמצא תוכן לשיתוף.');

      const isFolder = activeShareTarget.type === 'folder';
      const docTitle = isFolder ? `תיקייה: ${activeShareTarget.folderName}` : notes[0].title;
      const slug = safeFileSlug(isFolder ? activeShareTarget.folderName : notes[0].title);

      if (mode === 'html') {
        const htmlDoc = buildVisualHtmlDocument(docTitle, notes, isFolder);
        const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
        const filename = `${slug}.html`;
        const file = new File([blob], filename, { type: 'text/html' });

        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ title: docTitle, files: [file] });
            setShareStatus('הקובץ הוויזואלי שותף בהצלחה!', 'success');
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') { setShareStatus('', 'info'); return; }
          }
        }
        triggerFileDownload(blob, filename);
        setShareStatus(`העמוד הוויזואלי (${filename}) ירד למכשיר — אפשר לשלוח אותו מיד בוואטסאפ או במייל!`, 'success');
      } else if (mode === 'text') {
        const textBlocks = notes.map((n) => {
          const parts = [`*${n.title}*`];
          if (n.date) parts.push(`📅 ${n.date}`);
          if (n.bodyPlain) parts.push(n.bodyPlain);
          if (n.source) parts.push(`🔗 ${n.source}`);
          return parts.join('\n');
        });
        const fullText = textBlocks.join('\n\n──────────\n\n');

        if (navigator.share) {
          try {
            if (imageFiles.length > 0 && navigator.canShare && navigator.canShare({ files: imageFiles })) {
              await navigator.share({ title: docTitle, text: fullText, files: imageFiles });
            } else {
              await navigator.share({ title: docTitle, text: fullText });
            }
            setShareStatus('שותף בהצלחה!', 'success');
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') { setShareStatus('', 'info'); return; }
          }
        }

        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(fullText);
          setShareStatus('הטקסט המעוצב הועתק ללוח — הדבק ישירות בוואטסאפ או במייל!', 'success');
        } else {
          throw new Error('הדפדפן לא תומך בשיתוף ישיר או העתקה אוטומטית.');
        }
      } else if (mode === 'pdf') {
        const htmlDoc = buildVisualHtmlDocument(docTitle, notes, isFolder);
        const printWin = window.open('', '_blank');
        if (printWin) {
          printWin.document.open();
          printWin.document.write(htmlDoc);
          printWin.document.close();
          setTimeout(() => {
            try { printWin.focus(); printWin.print(); } catch {}
          }, 400);
          setShareStatus('חלון ההדפסה נפתח — בחר "שמור כ-PDF".', 'success');
        } else {
          // Fallback: hidden iframe print if popup blocked
          const iframe = document.createElement('iframe');
          iframe.style.position = 'fixed';
          iframe.style.width = '0';
          iframe.style.height = '0';
          iframe.style.border = '0';
          document.body.appendChild(iframe);
          iframe.contentDocument.open();
          iframe.contentDocument.write(htmlDoc);
          iframe.contentDocument.close();
          setTimeout(() => {
            try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch {}
            setTimeout(() => iframe.remove(), 5000);
          }, 400);
          setShareStatus('נפתח חלון שמירה כ-PDF.', 'success');
        }
      }
    } catch (err) {
      setShareStatus(`שגיאה בשיתוף: ${err.message}`, 'error');
    } finally {
      isShareBusy = false;
      setShareButtonsDisabled(false);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = document.getElementById('sbShareModal');
      if (modal && !modal.classList.contains('hidden')) {
        closeShareModal();
      }
    }
  });

  window.SBShareCalendar = {
    openCalendarForNote,
    openCalendarForFolder,
    openShareModalForNote,
    openShareModalForFolder,
    closeShareModal
  };
})();