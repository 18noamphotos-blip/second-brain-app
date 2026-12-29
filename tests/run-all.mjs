/* ==========================================================================
   Second Brain — Permanent Zero-Dependency Test Suite (tests/run-all.mjs)
   Covers: syntax, script load order, core-utils, fts-search, contact-actions,
   share-calendar, Gemini model config, SW cache coverage, PWA manifest/icons,
   CDN SRI pinning, RTL/A11y invariants, and secret leak checks.
   ========================================================================== */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function exists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

function createFakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

function createMiniDom() {
  function makeEl(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      children: [],
      attributes: {},
      appendChild(node) { this.children.push(node); return node; },
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k]; }
    };
  }
  return {
    createElement: (tag) => makeEl(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
    getElementById: () => null
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

async function asyncTest(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// --- 1. Syntax & Script Load Order ---
const indexHtml = read('index.html');
const dashHtml = read('dashboard.html');
const jsFiles = ['core-utils.js', 'fts-search.js', 'contact-actions.js', 'share-calendar.js', 'dashboard.js', 'sw.js'];

test('JS files syntax check', () => {
  for (const f of jsFiles) {
    new vm.Script(read(f), { filename: f });
  }
});

test('index.html inline script syntax check', () => {
  const inline = [...indexHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter((m) => m[1].trim().length > 0);
  assert.equal(inline.length, 1, 'Expected exactly 1 inline script in index.html');
  new vm.Script(inline[0][1], { filename: 'index.html:inline' });
});

test('Script load order in index.html and dashboard.html', () => {
  const iCore = indexHtml.indexOf('./core-utils.js');
  const iFts = indexHtml.indexOf('./fts-search.js');
  const iContact = indexHtml.indexOf('./contact-actions.js');
  const iInline = indexHtml.indexOf('window.SBCoreUtils');
  assert.ok(iCore > 0 && iCore < iFts && iFts < iContact && iContact < iInline, 'Bad script order in index.html');

  const dCore = dashHtml.indexOf('./core-utils.js');
  const dFts = dashHtml.indexOf('./fts-search.js');
  const dContact = dashHtml.indexOf('./contact-actions.js');
  const dShare = dashHtml.indexOf('./share-calendar.js');
  const dMain = dashHtml.indexOf('./dashboard.js');
  assert.ok(dCore > 0 && dCore < dFts && dFts < dContact && dContact < dShare && dShare < dMain, 'Bad script order in dashboard.html');
});

// --- 2. core-utils.js Unit Tests ---
const coreStorage = createFakeStorage();
const coreSandbox = {
  window: {},
  document: createMiniDom(),
  localStorage: coreStorage,
  TextEncoder,
  TextDecoder,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  encodeURIComponent,
  decodeURIComponent,
  Set,
  Date,
  URL,
  console
};
vm.runInNewContext(read('core-utils.js'), coreSandbox, { filename: 'core-utils.js' });
const CU = coreSandbox.window.SBCoreUtils;

test('core-utils: Hebrew UTF-8 Base64 roundtrip', () => {
  const sample = 'שלום עולם! קבלת רכישה #1234 — 🚀';
  assert.equal(CU.base64ToUtf8(CU.utf8ToBase64(sample)), sample);
});

test('core-utils: Gemini deprecated model auto-migration', () => {
  assert.equal(CU.DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(CU.isDeprecatedGeminiModel('gemini-2.5-flash'), true);
  assert.equal(CU.isDeprecatedGeminiModel('gemini-3.5-flash-lite'), false);
  coreStorage.setItem('sb_gemini_model', 'gemini-2.5-flash');
  const cfg = CU.getConfig();
  assert.equal(cfg.geminiModel, 'gemini-3.5-flash-lite');
  assert.equal(coreStorage.getItem('sb_gemini_model'), 'gemini-3.5-flash-lite');
});

test('core-utils: parseFrontmatter, extractNoteMetadata & detectNoteContentType', () => {
  const md = `---\ntitle: "פרומפט לעיצוב"\ndate: 2026-12-29\ntags: [ai, design]\nsource: https://example.com\n---\n\n## הפרומפט\n\`\`\`\nhello\n\`\`\`\n`;
  const { meta, body } = CU.parseFrontmatter(md);
  assert.equal(meta.title, 'פרומפט לעיצוב');
  assert.equal(meta.date, '2026-12-29');
  assert.deepEqual([...meta.tags], ['ai', 'design']);
  assert.ok(body.includes('## הפרומפט'));

  const ext = CU.extractNoteMetadata(md);
  assert.equal(ext.hasPrompt, true);
  assert.equal(CU.detectNoteContentType({ name: 'test.md', meta: ext }).key, 'prompt');
  assert.equal(CU.resolveRepoRelativePath('notes/a.md', '../assets/pic.png'), 'assets/pic.png');
  assert.equal(CU.getMimeTypeFromPath('assets/pic.webp'), 'image/webp');
});

await asyncTest('core-utils: escapeHtml, SVG_PATHS, revokeBlobUrls, checkGithubRepoPrivacy & loadPrivateImagesIntoContainer', async () => {
  assert.equal(CU.escapeHtml('<script>"\'&</script>'), '&lt;script&gt;&quot;&#39;&amp;&lt;/script&gt;');
  for (const k of ['copy', 'folder', 'share2', 'calendar', 'search']) {
    assert.ok(typeof CU.SVG_PATHS[k] === 'string' && CU.SVG_PATHS[k].length > 0, `Missing SVG_PATHS.${k}`);
  }

  const revoked = [];
  const prevUrl = coreSandbox.URL;
  coreSandbox.URL = {
    revokeObjectURL: (u) => revoked.push(u),
    createObjectURL: (b) => `blob://mock-${revoked.length}-${b.size || 1}`
  };
  coreSandbox.Blob = Blob;
  const list = ['blob://a', 'blob://b'];
  CU.revokeBlobUrls(list);
  assert.deepEqual(revoked, ['blob://a', 'blob://b']);
  assert.equal(list.length, 0);

  // checkGithubRepoPrivacy
  const cfg = { ghRepo: 'owner/repo', ghBranch: 'main', ghToken: 'tok' };
  coreSandbox.fetch = async () => ({ ok: true, json: async () => ({ private: true }) });
  assert.equal(await CU.checkGithubRepoPrivacy(cfg), 'private');
  coreSandbox.fetch = async () => ({ ok: true, json: async () => ({ private: false }) });
  assert.equal(await CU.checkGithubRepoPrivacy(cfg), 'public');
  coreSandbox.fetch = async () => ({ ok: false, status: 404 });
  assert.equal(await CU.checkGithubRepoPrivacy(cfg), 'error');
  coreSandbox.fetch = async () => { throw new Error('network'); };
  assert.equal(await CU.checkGithubRepoPrivacy(cfg), 'error');

  // loadPrivateImagesIntoContainer: stale image skipped, active image loaded & cached
  let fetchCalls = 0;
  const cache = new Map();
  const activeUrls = [];
  const makeImgContainer = () => {
    let removed = false;
    const ph = {
      classList: { contains: (c) => c === 'gh-img-loader' },
      remove: () => { removed = true; },
      className: '',
      textContent: ''
    };
    const img = {
      src: '',
      getAttribute: (k) => (k === 'data-gh-src' ? '../assets/a.png' : null),
      previousElementSibling: ph,
      classList: { remove: () => {} }
    };
    return {
      querySelectorAll: () => [img],
      img,
      wasRemoved: () => removed
    };
  };
  const fetcher = async () => {
    fetchCalls++;
    return { base64: Buffer.from('pngdata').toString('base64') };
  };

  const stale = makeImgContainer();
  await CU.loadPrivateImagesIntoContainer(stale, 'notes/x.md', cfg, {
    fetchFileBase64: fetcher,
    blobCache: cache,
    activeBlobUrls: activeUrls,
    isStillActive: () => false
  });
  assert.equal(fetchCalls, 1);
  assert.equal(stale.img.src, '');
  assert.equal(stale.wasRemoved(), false);
  assert.equal(activeUrls.length, 0);

  const live = makeImgContainer();
  await CU.loadPrivateImagesIntoContainer(live, 'notes/x.md', cfg, {
    fetchFileBase64: fetcher,
    blobCache: cache,
    activeBlobUrls: activeUrls,
    isStillActive: () => true
  });
  assert.equal(fetchCalls, 1, 'Expected blob cache hit on second load');
  assert.ok(live.img.src.startsWith('blob://mock-'));
  assert.equal(live.wasRemoved(), true);
  assert.equal(activeUrls.length, 1);

  coreSandbox.URL = prevUrl;
});

// --- 3. fts-search.js Unit Tests ---
const ftsSandbox = {
  window: {},
  document: createMiniDom(),
  Map,
  Set,
  RegExp,
  Promise,
  console
};
vm.runInNewContext(read('fts-search.js'), ftsSandbox, { filename: 'fts-search.js' });
const FTS = ftsSandbox.window.SBFtsSearch;

test('fts-search: multi-word Hebrew body search, nikud, ranking & XSS-safe snippet', () => {
  const noteBody = {
    path: 'receipts/tv.md',
    folder: 'receipts',
    name: 'tv.md',
    meta: { title: 'קבלת טלוויזיה', tags: ['בית'], source: 'shop.example' },
    bodyText: 'תְּעוּדַת אַחֲרָיוּת עד 2027 עם תמיכה ״מהירה״ <script>alert(1)</script>'
  };
  const noteTitle = {
    path: 'guides/warranty.md',
    folder: 'guides',
    name: 'warranty.md',
    meta: { title: 'מדריך אחריות מלא', tags: [], source: '' },
    bodyText: 'תוכן כללי'
  };
  const tokens = FTS.tokenizeQuery('אחריות "מהירה"');
  const mBody = FTS.matchNoteQuery(noteBody, tokens);
  assert.equal(mBody.matched, true);
  assert.equal(mBody.matchedInBody, true);

  const singleTok = FTS.tokenizeQuery('אחריות');
  assert.ok(FTS.matchNoteQuery(noteTitle, singleTok).score > FTS.matchNoteQuery(noteBody, singleTok).score);

  const snippet = FTS.buildSnippetFragment(noteBody.bodyText, 'אחריות alert');
  assert.ok(snippet && snippet.children.some((c) => c.tagName === 'MARK'));
});

// --- 4. contact-actions.js Unit Tests ---
const caSandbox = {
  window: {},
  document: createMiniDom(),
  NodeFilter: { SHOW_TEXT: 4 },
  URL,
  encodeURIComponent,
  Date,
  Set,
  Map,
  RegExp,
  console
};
vm.runInNewContext(read('contact-actions.js'), caSandbox, { filename: 'contact-actions.js' });
const CA = caSandbox.window.SBContactActions;

test('contact-actions: phone/email parsing, false positives, vCard & XSS', () => {
  assert.equal(CA.normalizePhone('054-1234567').waHref, 'https://wa.me/972541234567');
  assert.equal(CA.normalizePhone('+972 (0)50-987-6543').telHref, 'tel:+972509876543');
  assert.equal(CA.normalizePhone('03-5551234').waHref, null);
  assert.equal(CA.normalizePhone('1-700-700-123').telHref, 'tel:1700700123');
  assert.equal(CA.normalizePhone('*2424').telHref, 'tel:*2424');
  assert.equal(CA.normalizePhone('+1-800-555-0199').telHref, 'tel:+18005550199');
  assert.equal(CA.normalizePhone('29/12/2026'), null);
  assert.equal(CA.normalizePhone('514123456'), null);
  assert.equal(CA.normalizePhone('*חשוב*'), null);
  assert.equal(CA.normalizeEmail('support@store.co.il.').display, 'support@store.co.il');

  const md = `---\ntitle: קבלה\nsource: 054-1234567\n---\nח.פ.: 514123456\n- מוקד: *2424\n- אימייל: service@store.co.il\n- כתובת: דיזנגוף 50, תל אביב\n- מספר הזמנה: ORD-88412\n- תוקף אחריות: 2028-08-15\n\`\`\`\n050-9999999\n\`\`\``;
  const ex = CA.extractContactsFromMarkdown(md, { source: '054-1234567' });
  assert.equal(ex.phones.length, 2);
  assert.equal(ex.emails.length, 1);
  assert.equal(ex.addresses.length, 1);
  assert.equal(ex.referenceCodes[0].value, 'ORD-88412');
  assert.equal(CA.extractCalendarEventDate(md).startYmd, '20280815');

  const vcf = CA.buildVCardString('חנות', ex);
  assert.ok(vcf.includes('BEGIN:VCARD') && vcf.includes('TEL;TYPE=CELL,VOICE,PREF:+972541234567'));

  const shared = CA.buildSharedQuickActionsHtml({
    phones: [{ display: '<script>x</script>', telHref: 'tel:+972541234567', waHref: null, isMobile: false }],
    emails: [],
    addresses: [],
    referenceCodes: [],
    hasAny: true
  }, '<b>t</b>');
  assert.ok(!shared.includes('<script>') && shared.includes('&lt;script&gt;x&lt;/script&gt;'));
});

test('contact-actions: inline backtick contact extraction, code exclusion & computed warranty expiry', () => {
  const receiptMd = `---
title: "חשבונית ופרטי אחריות לדוגמה"
date: 2026-12-29
source: "חשבונית חנות מס' 100200"
---
- **תאריך רכישה:** 28/12/2026
- **מספר חשבונית:** 100200
- **משך האחריות:** 12 חודשים (שנה אחת)
- **טלפון ליצירת קשר ושירות:** \`03-5551234\`
- **אימייל:** \`support@shop.example\`
- קוד שאסור לחלץ: \`const port = 050-9999999\`
\`\`\`
050-8888888
\`\`\`
`;
  const ex = CA.extractContactsFromMarkdown(receiptMd, { source: "חשבונית חנות מס' 100200" });
  assert.equal(ex.phones.length, 1);
  assert.equal(ex.phones[0].telHref, 'tel:+97235551234');
  assert.equal(ex.emails.length, 1);
  assert.equal(ex.emails[0].mailtoHref, 'mailto:support@shop.example');
  assert.ok(!ex.phones.some((p) => p.display.includes('9999999') || p.display.includes('8888888')));

  const exp = CA.extractCalendarEventDate(receiptMd);
  assert.ok(exp, 'Expected computed warranty expiry date');
  assert.equal(exp.startYmd, '20271228');
  assert.equal(exp.endYmd, '20271229');
});

// --- 5. share-calendar.js, SW, Manifest, SRI, RTL/A11y & Security ---
test('share-calendar: tel:/mailto: plain-text cleanup', () => {
  assert.ok(read('share-calendar.js').includes('(?:tel|mailto):'));
});

test('PWA manifest.json & SVG/PNG icons integrity', () => {
  const mf = JSON.parse(read('manifest.json'));
  assert.equal(mf.lang, 'he');
  assert.equal(mf.dir, 'rtl');
  assert.equal(mf.display, 'standalone');
  assert.ok(mf.icons.some((i) => i.type === 'image/svg+xml'));
  assert.ok(mf.icons.some((i) => i.type === 'image/png' && i.sizes === '192x192'));
  assert.ok(mf.icons.some((i) => i.type === 'image/png' && i.sizes === '512x512'));

  for (const [file, size] of [['app-icon-192.png', 192], ['app-icon-512.png', 512]]) {
    assert.ok(exists(file), `${file} missing`);
    const buf = fs.readFileSync(path.join(ROOT, file));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} invalid PNG header`);
    assert.equal(buf.readUInt32BE(16), size, `${file} width mismatch`);
    assert.equal(buf.readUInt32BE(20), size, `${file} height mismatch`);
  }
});

test('Service Worker caches every app shell asset', () => {
  const sw = read('sw.js');
  for (const asset of ['index.html', 'dashboard.html', 'dashboard.js', 'core-utils.js', 'fts-search.js', 'contact-actions.js', 'share-calendar.js', 'manifest.json', 'app-icon.svg', 'app-icon-192.png', 'app-icon-512.png']) {
    assert.ok(sw.includes(asset), `sw.js missing ${asset}`);
    assert.ok(exists(asset), `Asset missing on disk: ${asset}`);
  }
});

test('CDN pinning & SRI on marked/dompurify + RTL & A11y invariants', () => {
  for (const [name, html] of [['index.html', indexHtml], ['dashboard.html', dashHtml]]) {
    assert.ok(/lang=["']he["'][^>]*dir=["']rtl["']/i.test(html), `${name} missing Hebrew RTL`);
    assert.ok(/marked@\d+\.\d+\.\d+\/marked\.min\.js"[^>]*integrity="sha384-/.test(html), `${name} marked missing pin/SRI`);
    assert.ok(/dompurify@\d+\.\d+\.\d+\/dist\/purify\.min\.js"[^>]*integrity="sha384-/.test(html), `${name} dompurify missing pin/SRI`);
    assert.ok(![...html.matchAll(/<img\b[^>]*>/gi)].some((m) => !/\balt=/i.test(m[0])), `${name} img missing alt`);
  }
});

test('Zero hardcoded secrets in app source files', () => {
  const secretRe = /(?:AIza[0-9A-Za-z_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,}|sk-(?:ant-)?[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})/;
  for (const f of ['index.html', 'dashboard.html', ...jsFiles]) {
    assert.ok(!secretRe.test(read(f)), `Potential secret found in ${f}`);
  }
});

console.log(`\nALL_TESTS_PASS (${passed} suites)`);
