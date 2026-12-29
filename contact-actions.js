/* ==========================================================================
   Second Brain — Shared Clickable Contacts & Quick Actions (contact-actions.js)
   Used by index.html (Mobile PWA), dashboard.html (Super Dashboard),
   and share-calendar.js (Visual HTML Share, PDF Print & Google Calendar).
   100% client-side, zero external dependencies, XSS-safe DOM linkification.
   ========================================================================== */

(function () {
  'use strict';

  const SKIP_TAGS = new Set([
    'A', 'CODE', 'PRE', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'BUTTON', 'SVG'
  ]);

  const EMAIL_SOURCE = '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+';
  const INTL_PHONE_SOURCE = '\\+\\d{1,3}(?:[-.\\s]?(?:\\(0\\)|\\(\\d{1,4}\\)|\\d{1,4})){2,5}';
  const IL_TOLL_FREE_SOURCE = '1[-.\\s]?(?:700|800|599)[-.\\s]?\\d{3}[-.\\s]?\\d{3}';
  const IL_LOCAL_SOURCE = '(?:\\(0(?:5\\d|7[2-9]|[23489])\\)|0(?:5\\d|7[2-9]|[23489]))[-.\\s]?\\d{3}[-.\\s]?\\d{4}|(?:\\(0[23489]\\)|0[23489])[-.\\s]?\\d{7}';
  const IL_STAR_SOURCE = '\\*[1-9]\\d{2,4}';

  const TOKEN_REGEX_SOURCE = `(${EMAIL_SOURCE})|(${INTL_PHONE_SOURCE}|${IL_TOLL_FREE_SOURCE}|${IL_LOCAL_SOURCE}|${IL_STAR_SOURCE})`;

  const ADDRESS_LABEL_RE = /(?:^|[\n•*\-\s])(?:כתובת|מיקום|סניף|הגעה|address|location)\s*[:：]\s*([^\n]{4,160})/gi;
  const REF_LABEL_RE = /(?:^|[\n•*\-\s])((?:מספר|מס['׳]?)\s*(?:הזמנה|קבלה|חשבונית|אסמכתא|אישור|פנייה|פניה|תיק|לקוח|מנוי|פוליסה)|אסמכתא|קוד\s*(?:קופון|אישור|הנחה)|(?:order|receipt|invoice|confirmation)\s*(?:id|number|no\.?|#))\s*[:：]?\s*([^\n]{2,60})/gi;
  const CALENDAR_KEYWORD_RE = /(?:תוקף\s*אחריות|תפוגת\s*אחריות|סיום\s*אחריות|אחריות\s*עד|בתוקף\s*עד|תאריך\s*(?:תור|פגישה|אירוע|חידוש|יעד|תזכורת|תשלום)|מועד|חידוש|warranty|expires?|expiry|due\s*date|appointment|renewal)/i;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>',
    whatsapp: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
    hash: '<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>'
  };

  function createIcon(name, className) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', className || 'w-3.5 h-3.5 shrink-0');
    svg.innerHTML = ICON_PATHS[name] || ICON_PATHS.phone;
    return svg;
  }

  const escapeHtml = (window.SBCoreUtils && window.SBCoreUtils.escapeHtml) || ((str) => (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;'));

  function stripMarkdownInline(str) {
    return (str || '')
      .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/[*_`~]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripFrontmatterAndCode(rawMarkdown) {
    let text = (rawMarkdown || '').replace(/^\uFEFF/, '');
    text = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
    text = text.replace(/`{3}[\s\S]*?`{3}/g, ' ');
    text = text.replace(/`([^`\n]+)`/g, (full, inner) => {
      return detectSingleContact(inner) ? ` ${inner.trim()} ` : ' ';
    });
    text = text.replace(/!\[[^\]]*\]\([^)]+\)/g, ' ');
    return text;
  }

  function isAllSameDigits(digits) {
    return /^(\d)\1+$/.test(digits);
  }

  function normalizePhone(raw) {
    if (typeof raw !== 'string') return null;
    const display = raw.trim().replace(/^[(\s]+|[)\s.,;:!?]+$/g, (ch, offset, str) => {
      // Preserve balanced leading '(' if closing ')' is inside, e.g. "(03) 555-1234"
      if (offset === 0 && ch.includes('(') && str.includes(')')) return ch;
      return '';
    }).trim();

    if (!display || display.includes('/') || /[A-Za-zא-ת]/.test(display)) return null;

    // 1. Israeli Star short-code (*2424, *6900, *199)
    const starMatch = display.match(/^\*([1-9]\d{2,4})$/);
    if (starMatch) {
      const code = `*${starMatch[1]}`;
      return {
        display: code,
        telHref: `tel:${code}`,
        waHref: null,
        isMobile: false,
        dedupeKey: code
      };
    }

    // Keep digits (and leading '+' if present)
    const hasPlus = display.startsWith('+');
    let compact = display.replace(/[\s().-]+/g, '');
    if (hasPlus) compact = `+${compact.slice(1).replace(/\+/g, '')}`;

    // Convert 00 international prefix to +
    if (!hasPlus && compact.startsWith('00')) {
      compact = `+${compact.slice(2)}`;
    }

    // Reject if anything unexpected remains
    if (!/^\+?\d+$/.test(compact)) return null;

    // 2. Israeli toll-free / business (1-700, 1-800, 1-599)
    if (!compact.startsWith('+') && /^(?:1700|1800|1599)\d{6}$/.test(compact)) {
      if (isAllSameDigits(compact)) return null;
      return {
        display,
        telHref: `tel:${compact}`,
        waHref: null,
        isMobile: false,
        dedupeKey: compact
      };
    }

    // 3. Israeli with +972 prefix
    if (compact.startsWith('+972')) {
      let rest = compact.slice(4);
      if (rest.startsWith('0')) rest = rest.slice(1);
      if (isAllSameDigits(rest)) return null;
      if (/^5\d{8}$/.test(rest)) {
        const key = `+972${rest}`;
        return {
          display,
          telHref: `tel:${key}`,
          waHref: `https://wa.me/972${rest}`,
          isMobile: true,
          dedupeKey: key
        };
      }
      if (/^7[2-9]\d{7}$/.test(rest) || /^[23489]\d{7}$/.test(rest)) {
        const key = `+972${rest}`;
        return {
          display,
          telHref: `tel:${key}`,
          waHref: null,
          isMobile: false,
          dedupeKey: key
        };
      }
      return null;
    }

    // 4. Local Israeli starting with 0
    if (!compact.startsWith('+') && compact.startsWith('0')) {
      if (isAllSameDigits(compact)) return null;
      if (/^05\d{8}$/.test(compact)) {
        const nat = compact.slice(1);
        const key = `+972${nat}`;
        return {
          display,
          telHref: `tel:${key}`,
          waHref: `https://wa.me/972${nat}`,
          isMobile: true,
          dedupeKey: key
        };
      }
      if (/^07[2-9]\d{7}$/.test(compact) || /^0[23489]\d{7}$/.test(compact)) {
        const nat = compact.slice(1);
        const key = `+972${nat}`;
        return {
          display,
          telHref: `tel:${key}`,
          waHref: null,
          isMobile: false,
          dedupeKey: key
        };
      }
      return null;
    }

    // 5. Other international numbers (+<digits>, 8-15 digits)
    if (compact.startsWith('+')) {
      const digits = compact.slice(1);
      if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
      if (isAllSameDigits(digits)) return null;
      const key = `+${digits}`;
      return {
        display,
        telHref: `tel:${key}`,
        waHref: `https://wa.me/${digits}`,
        isMobile: true,
        dedupeKey: key
      };
    }

    return null;
  }

  function normalizeEmail(raw) {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.trim().replace(/[.,;:!?)\]}]+$/g, '');
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(cleaned)) {
      return null;
    }
    const lower = cleaned.toLowerCase();
    return {
      display: cleaned,
      mailtoHref: `mailto:${cleaned}`,
      dedupeKey: lower
    };
  }

  function detectSingleContact(text) {
    const trimmed = (text || '').trim();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;
    const email = normalizeEmail(trimmed);
    if (email) {
      return {
        type: 'email',
        display: email.display,
        href: email.mailtoHref,
        waHref: null,
        isMobile: false,
        dedupeKey: email.dedupeKey
      };
    }
    const phone = normalizePhone(trimmed);
    if (phone) {
      return {
        type: 'phone',
        display: phone.display,
        href: phone.telHref,
        waHref: phone.waHref,
        isMobile: phone.isMobile,
        dedupeKey: phone.dedupeKey
      };
    }
    return null;
  }

  function buildMailtoWithSubject(email, subject) {
    const base = `mailto:${email}`;
    const cleanSubj = (subject || '').trim();
    if (!cleanSubj) return base;
    return `${base}?subject=${encodeURIComponent(cleanSubj)}`;
  }

  function findContactMatchesInText(text) {
    const matches = [];
    if (!text) return matches;

    const re = new RegExp(TOKEN_REGEX_SOURCE, 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const start = m.index;
      const rawToken = m[0];
      const before = text.slice(0, start);
      const prevChar = start > 0 ? text[start - 1] : '';

      if (m[1]) {
        // Email match
        if (before.endsWith('://') || /[A-Za-z0-9._%+-]/.test(prevChar)) continue;
        const cleaned = rawToken.replace(/[.,;:!?)\]}]+$/g, '');
        const emailObj = normalizeEmail(cleaned);
        if (!emailObj) continue;
        const end = start + cleaned.length;
        const nextChar = end < text.length ? text[end] : '';
        if (/[A-Za-z0-9]/.test(nextChar)) continue;
        matches.push({
          type: 'email',
          start,
          end,
          text: cleaned,
          href: emailObj.mailtoHref,
          data: emailObj
        });
      } else if (m[2]) {
        // Phone / star code match
        let cleaned = rawToken;
        if (cleaned.startsWith('*')) {
          const end = start + cleaned.length;
          const nextChar = end < text.length ? text[end] : '';
          // Guard against Markdown *italic*, **bold**, multiplication (2 *1000) or inline words
          if (/[*\w\u0590-\u05FF]/.test(prevChar) || /[*\w\u0590-\u05FF]/.test(nextChar)) continue;
          if (/\d\s+$/.test(before)) continue;
        } else {
          // Guard against URLs, dates (29/12/2026), long barcodes/IDs
          if (/[\dA-Za-z/.+]/.test(prevChar)) continue;
          cleaned = cleaned.replace(/[.,;:!?]+$/g, '');
          while (cleaned.endsWith(')') && !cleaned.includes('(')) {
            cleaned = cleaned.slice(0, -1);
          }
          const end = start + cleaned.length;
          const nextChar = end < text.length ? text[end] : '';
          if (/[\dA-Za-z/]/.test(nextChar)) continue;
        }

        const phoneObj = normalizePhone(cleaned);
        if (!phoneObj) continue;

        matches.push({
          type: 'phone',
          start,
          end: start + cleaned.length,
          text: cleaned,
          href: phoneObj.telHref,
          data: phoneObj
        });
      }
    }

    return matches;
  }

  function hasSkippedAncestor(node, root) {
    let cur = node.parentNode;
    while (cur && cur !== root) {
      if (cur.nodeType === 1 && SKIP_TAGS.has(cur.tagName.toUpperCase())) {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  function linkifyContactsInContainer(containerEl) {
    if (!containerEl) return;
    const doc = containerEl.ownerDocument || document;

    // 1. Ensure existing tel:/mailto: links never open a blank tab and display cleanly in RTL
    const existingLinks = containerEl.querySelectorAll('a[href]');
    existingLinks.forEach((a) => {
      const href = (a.getAttribute('href') || '').trim();
      if (/^(?:tel|mailto):/i.test(href)) {
        a.removeAttribute('target');
        a.removeAttribute('rel');
        a.setAttribute('dir', 'ltr');
        a.classList.add('sb-contact-link');
      }
    });

    // 1b. Promote standalone inline <code> containing ONLY a phone/email (outside <pre>/<a>) to clickable contact links
    const inlineCodes = Array.from(containerEl.querySelectorAll('code'));
    for (const codeEl of inlineCodes) {
      if (codeEl.closest && (codeEl.closest('pre') || codeEl.closest('a'))) continue;
      if (codeEl.children && codeEl.children.length > 0) continue;
      const rawTxt = (codeEl.textContent || '').trim();
      const single = detectSingleContact(rawTxt);
      if (!single) continue;
      const a = doc.createElement('a');
      a.setAttribute('href', single.href);
      a.setAttribute('dir', 'ltr');
      a.setAttribute('class', 'sb-contact-link');
      a.setAttribute('data-contact-type', single.type);
      a.setAttribute('title', single.type === 'phone' ? `חייג אל ${single.display}` : `שלח מייל אל ${single.display}`);
      a.textContent = rawTxt;
      if (codeEl.parentNode) {
        codeEl.parentNode.replaceChild(a, codeEl);
      }
    }

    // 2. Walk text nodes safely (collect first before mutating DOM)
    const nodesToProcess = [];
    const nodeFilter = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
    const walker = doc.createTreeWalker(containerEl, nodeFilter);
    let current;
    while ((current = walker.nextNode())) {
      if (!current.nodeValue || (!/[\d@*]/.test(current.nodeValue))) continue;
      if (hasSkippedAncestor(current, containerEl)) continue;
      nodesToProcess.push(current);
    }

    for (const textNode of nodesToProcess) {
      const text = textNode.nodeValue;
      const matches = findContactMatchesInText(text);
      if (matches.length === 0) continue;

      const frag = doc.createDocumentFragment();
      let lastIndex = 0;

      for (const hit of matches) {
        if (hit.start > lastIndex) {
          frag.appendChild(doc.createTextNode(text.slice(lastIndex, hit.start)));
        }
        const a = doc.createElement('a');
        a.setAttribute('href', hit.href);
        a.setAttribute('dir', 'ltr');
        a.setAttribute('class', 'sb-contact-link');
        a.setAttribute('data-contact-type', hit.type);
        a.setAttribute('title', hit.type === 'phone' ? `חייג אל ${hit.text}` : `שלח מייל אל ${hit.text}`);
        a.textContent = hit.text;
        frag.appendChild(a);
        lastIndex = hit.end;
      }

      if (lastIndex < text.length) {
        frag.appendChild(doc.createTextNode(text.slice(lastIndex)));
      }

      if (textNode.parentNode) {
        textNode.parentNode.replaceChild(frag, textNode);
      }
    }
  }

  function extractContactsFromMarkdown(rawMarkdown, meta) {
    const phones = [];
    const emails = [];
    const addresses = [];
    const referenceCodes = [];

    const phoneSeen = new Set();
    const emailSeen = new Set();
    const addrSeen = new Set();
    const refSeen = new Set();

    function addPhone(phoneObj) {
      if (!phoneObj || phoneSeen.has(phoneObj.dedupeKey)) return;
      phoneSeen.add(phoneObj.dedupeKey);
      phones.push(phoneObj);
    }

    function addEmail(emailObj) {
      if (!emailObj || emailSeen.has(emailObj.dedupeKey)) return;
      emailSeen.add(emailObj.dedupeKey);
      emails.push(emailObj);
    }

    // Check meta.source first
    const sourceText = (meta && typeof meta.source === 'string') ? meta.source.trim() : '';
    if (sourceText && !/^https?:\/\//i.test(sourceText)) {
      const single = detectSingleContact(sourceText);
      if (single) {
        if (single.type === 'phone') {
          addPhone({
            display: single.display,
            telHref: single.href,
            waHref: single.waHref,
            isMobile: single.isMobile,
            dedupeKey: single.dedupeKey
          });
        } else if (single.type === 'email') {
          addEmail({
            display: single.display,
            mailtoHref: single.href,
            dedupeKey: single.dedupeKey
          });
        }
      } else {
        for (const hit of findContactMatchesInText(sourceText)) {
          if (hit.type === 'phone') addPhone(hit.data);
          else if (hit.type === 'email') addEmail(hit.data);
        }
      }
    }

    const body = stripFrontmatterAndCode(rawMarkdown);

    // Phones & Emails
    for (const hit of findContactMatchesInText(body)) {
      if (hit.type === 'phone') addPhone(hit.data);
      else if (hit.type === 'email') addEmail(hit.data);
    }

    // Addresses
    ADDRESS_LABEL_RE.lastIndex = 0;
    let addrMatch;
    while ((addrMatch = ADDRESS_LABEL_RE.exec(body)) !== null) {
      const cleaned = stripMarkdownInline(addrMatch[1]).replace(/[.;]+$/, '').trim();
      if (cleaned.length < 4 || cleaned.length > 160) continue;
      if (/^https?:\/\//i.test(cleaned)) continue;
      if (normalizePhone(cleaned) || normalizeEmail(cleaned)) continue;
      const key = cleaned.toLowerCase();
      if (addrSeen.has(key)) continue;
      addrSeen.add(key);
      addresses.push({
        display: cleaned,
        mapsHref: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleaned)}`,
        wazeHref: `https://waze.com/ul?q=${encodeURIComponent(cleaned)}&navigate=yes`
      });
    }

    // Reference / Order / Receipt codes
    REF_LABEL_RE.lastIndex = 0;
    let refMatch;
    while ((refMatch = REF_LABEL_RE.exec(body)) !== null) {
      const label = stripMarkdownInline(refMatch[1]).trim();
      let value = stripMarkdownInline(refMatch[2]).replace(/^[#\s]+/, (s) => (s.includes('#') ? '#' : '')).trim();
      value = value.replace(/[.,;]+$/, '').trim();
      if (value.length < 2 || value.length > 60) continue;
      if (/^https?:\/\//i.test(value)) continue;
      if (!/[A-Za-z0-9]/.test(value)) continue;
      const key = value.toLowerCase();
      if (refSeen.has(key)) continue;
      refSeen.add(key);
      referenceCodes.push({ label, value });
    }

    return {
      phones,
      emails,
      addresses,
      referenceCodes,
      hasAny: phones.length > 0 || emails.length > 0 || addresses.length > 0 || referenceCodes.length > 0
    };
  }

  // --- Calendar Date Extraction (Warranty Expiry / Appointment / Due Date) ---
  function isValidCalendarDate(year, month, day) {
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && (d.getUTCMonth() + 1) === month && d.getUTCDate() === day;
  }

  function formatYmd(year, month, day) {
    return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
  }

  function buildDateResult(year, month, day, label) {
    const startYmd = formatYmd(year, month, day);
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    const endYmd = formatYmd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { startYmd, endYmd, isoDate, label: label || '' };
  }

  function findDatesInLine(line) {
    const found = [];
    const isoRe = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g;
    let m;
    while ((m = isoRe.exec(line)) !== null) {
      const y = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const d = parseInt(m[3], 10);
      if (isValidCalendarDate(y, mo, d)) found.push({ y, mo, d });
    }
    const dmyRe = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g;
    while ((m = dmyRe.exec(line)) !== null) {
      const d = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const y = parseInt(m[3], 10);
      if (isValidCalendarDate(y, mo, d)) found.push({ y, mo, d });
    }
    return found;
  }

  function extractCalendarEventDate(rawMarkdown) {
    const body = stripFrontmatterAndCode(rawMarkdown);
    if (!body) return null;

    const now = new Date();
    const todayYmd = formatYmd(now.getFullYear(), now.getMonth() + 1, now.getDate());
    const lines = body.split(/\r?\n/);

    const keywordFuture = [];
    const otherFuture = [];

    for (const line of lines) {
      const dates = findDatesInLine(line);
      if (dates.length === 0) continue;
      const hasKeyword = CALENDAR_KEYWORD_RE.test(line);
      const label = stripMarkdownInline(line).slice(0, 80);
      for (const dt of dates) {
        const ymd = formatYmd(dt.y, dt.mo, dt.d);
        if (ymd >= todayYmd) {
          const item = buildDateResult(dt.y, dt.mo, dt.d, label);
          if (hasKeyword) keywordFuture.push(item);
          else otherFuture.push(item);
        }
      }
    }

    if (keywordFuture.length > 0) {
      keywordFuture.sort((a, b) => a.startYmd.localeCompare(b.startYmd));
      return keywordFuture[0];
    }
    if (otherFuture.length > 0) {
      otherFuture.sort((a, b) => a.startYmd.localeCompare(b.startYmd));
      return otherFuture[0];
    }

    // Fallback: compute warranty expiry from purchase date + warranty duration
    const PURCHASE_RE = /(?:תאריך\s*(?:רכישה|קנייה|קניה|חשבונית|קבלה)|נרכש\s*בתאריך|purchase\s*date)/i;
    const DURATION_RE = /(?:משך\s*(?:ה)?אחריות|תקופת\s*(?:ה)?אחריות|אחריות\s*ל|warranty\s*(?:period|duration))/i;

    let purchaseDate = null;
    let durationMonths = 0;

    for (const line of lines) {
      if (!purchaseDate && PURCHASE_RE.test(line)) {
        const ds = findDatesInLine(line);
        if (ds.length > 0) purchaseDate = ds[0];
      }
      if (durationMonths === 0 && DURATION_RE.test(line)) {
        const moMatch = line.match(/(\d{1,3})\s*(?:חודשים|חודש|months?)/i);
        const yrMatch = line.match(/(\d{1,2})\s*(?:שנים|שנה|years?)/i);
        if (moMatch) durationMonths = parseInt(moMatch[1], 10);
        else if (yrMatch) durationMonths = parseInt(yrMatch[1], 10) * 12;
        else if (/שנתיים/i.test(line)) durationMonths = 24;
        else if (/(?:שנה\s*אחת|שנת\s*אחריות)/i.test(line)) durationMonths = 12;
      }
    }

    if (purchaseDate && durationMonths > 0) {
      const exp = new Date(Date.UTC(purchaseDate.y, purchaseDate.mo - 1 + durationMonths, purchaseDate.d));
      const expY = exp.getUTCFullYear();
      const expM = exp.getUTCMonth() + 1;
      const expD = exp.getUTCDate();
      if (formatYmd(expY, expM, expD) >= todayYmd) {
        return buildDateResult(expY, expM, expD, 'תפוגת אחריות מחושבת');
      }
    }

    return null;
  }

  // --- vCard (.vcf) Generator & Downloader ---
  function escapeVCardValue(str) {
    return (str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function safeVCardSlug(name) {
    const slug = (name || 'contact')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 50)
      .trim();
    return slug || 'contact';
  }

  function buildVCardString(noteTitle, contacts) {
    const displayName = (noteTitle || 'איש קשר מהמוח השני').trim();
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN;CHARSET=UTF-8:${escapeVCardValue(displayName)}`,
      `N;CHARSET=UTF-8:${escapeVCardValue(displayName)};;;;`
    ];

    const phoneList = contacts?.phones || [];
    phoneList.forEach((p, idx) => {
      const telVal = p.telHref.replace(/^tel:/i, '');
      const type = p.isMobile ? 'CELL,VOICE' : 'WORK,VOICE';
      lines.push(`TEL;TYPE=${type}${idx === 0 ? ',PREF' : ''}:${telVal}`);
    });

    const emailList = contacts?.emails || [];
    emailList.forEach((em) => {
      lines.push(`EMAIL;TYPE=WORK,INTERNET:${escapeVCardValue(em.display)}`);
    });

    const addrList = contacts?.addresses || [];
    if (addrList.length > 0) {
      lines.push(`ADR;CHARSET=UTF-8;TYPE=WORK:;;${escapeVCardValue(addrList[0].display)};;;;`);
    }

    lines.push('NOTE;CHARSET=UTF-8:נשמר מתוך המוח השני');
    lines.push('END:VCARD');
    return `${lines.join('\r\n')}\r\n`;
  }

  function downloadVCard(noteTitle, contacts) {
    const vcf = buildVCardString(noteTitle, contacts);
    const filename = `${safeVCardSlug(noteTitle)}.vcf`;
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // --- Clipboard Helper ---
  async function copyValue(text, btn, origLabel) {
    let ok = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        document.body.removeChild(ta);
      }
    }
    if (ok && btn) {
      const prevTitle = btn.title;
      btn.innerHTML = '';
      btn.appendChild(createIcon('check', 'w-3.5 h-3.5 text-emerald-400'));
      if (origLabel) {
        const sp = document.createElement('span');
        sp.textContent = 'הועתק!';
        btn.appendChild(sp);
      }
      btn.title = 'הועתק!';
      setTimeout(() => {
        btn.innerHTML = '';
        btn.appendChild(createIcon('copy', 'w-3.5 h-3.5'));
        if (origLabel) {
          const sp = document.createElement('span');
          sp.textContent = origLabel;
          btn.appendChild(sp);
        }
        btn.title = prevTitle;
      }, 2000);
    }
  }

  // --- Dark-Mode Quick Actions Bar (Mobile PWA & Super Dashboard) ---
  function renderQuickActionsBar(containerEl, contacts, noteTitle) {
    if (!containerEl) return;
    containerEl.innerHTML = '';

    if (!contacts || !contacts.hasAny) {
      containerEl.classList.add('hidden');
      return;
    }

    containerEl.className = 'bg-slate-900/90 border border-sky-500/25 rounded-2xl p-3.5 space-y-2.5';

    const header = document.createElement('div');
    header.className = 'flex items-center justify-between gap-2 flex-wrap';

    const titleEl = document.createElement('span');
    titleEl.className = 'text-xs font-bold text-sky-200 flex items-center gap-1.5';
    titleEl.appendChild(createIcon('phone', 'w-3.5 h-3.5 text-sky-400'));
    titleEl.appendChild(document.createTextNode('פרטי קשר ופעולות מהירות'));
    header.appendChild(titleEl);

    if (contacts.phones.length > 0 || contacts.emails.length > 0) {
      const vcardBtn = document.createElement('button');
      vcardBtn.type = 'button';
      vcardBtn.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-100 transition';
      vcardBtn.appendChild(createIcon('userPlus', 'w-3.5 h-3.5 text-indigo-300'));
      vcardBtn.appendChild(document.createTextNode('שמור איש קשר (.vcf)'));
      vcardBtn.onclick = () => downloadVCard(noteTitle, contacts);
      header.appendChild(vcardBtn);
    }

    containerEl.appendChild(header);

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'flex flex-wrap gap-2';

    // Phones
    for (const p of contacts.phones) {
      const group = document.createElement('div');
      group.className = 'inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1 pr-1.5';

      const telLink = document.createElement('a');
      telLink.href = p.telHref;
      telLink.className = 'inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-xs font-semibold transition';
      telLink.title = `חייג אל ${p.display}`;
      telLink.appendChild(createIcon('phone', 'w-3.5 h-3.5 shrink-0'));
      const numSpan = document.createElement('span');
      numSpan.setAttribute('dir', 'ltr');
      numSpan.textContent = p.display;
      telLink.appendChild(numSpan);
      group.appendChild(telLink);

      if (p.waHref) {
        const waLink = document.createElement('a');
        waLink.href = p.waHref;
        waLink.target = '_blank';
        waLink.rel = 'noopener noreferrer';
        waLink.className = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold transition';
        waLink.title = `שלח וואטסאפ אל ${p.display}`;
        waLink.appendChild(createIcon('whatsapp', 'w-3.5 h-3.5 shrink-0'));
        waLink.appendChild(document.createTextNode('וואטסאפ'));
        group.appendChild(waLink);
      }

      const cpBtn = document.createElement('button');
      cpBtn.type = 'button';
      cpBtn.title = 'העתק מספר';
      cpBtn.setAttribute('aria-label', `העתק ${p.display}`);
      cpBtn.className = 'w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition';
      cpBtn.appendChild(createIcon('copy', 'w-3.5 h-3.5'));
      cpBtn.onclick = () => copyValue(p.display, cpBtn, '');
      group.appendChild(cpBtn);

      chipsWrap.appendChild(group);
    }

    // Emails
    for (const em of contacts.emails) {
      const group = document.createElement('div');
      group.className = 'inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1 pr-1.5 max-w-full';

      const mailLink = document.createElement('a');
      mailLink.href = buildMailtoWithSubject(em.display, noteTitle);
      mailLink.className = 'inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 text-xs font-semibold transition min-w-0';
      mailLink.title = `שלח מייל אל ${em.display}`;
      mailLink.appendChild(createIcon('mail', 'w-3.5 h-3.5 shrink-0'));
      const emSpan = document.createElement('span');
      emSpan.setAttribute('dir', 'ltr');
      emSpan.className = 'truncate max-w-[200px] sm:max-w-[260px]';
      emSpan.textContent = em.display;
      mailLink.appendChild(emSpan);
      group.appendChild(mailLink);

      const cpBtn = document.createElement('button');
      cpBtn.type = 'button';
      cpBtn.title = 'העתק אימייל';
      cpBtn.setAttribute('aria-label', `העתק ${em.display}`);
      cpBtn.className = 'w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition shrink-0';
      cpBtn.appendChild(createIcon('copy', 'w-3.5 h-3.5'));
      cpBtn.onclick = () => copyValue(em.display, cpBtn, '');
      group.appendChild(cpBtn);

      chipsWrap.appendChild(group);
    }

    // Addresses
    for (const addr of contacts.addresses) {
      const group = document.createElement('div');
      group.className = 'inline-flex flex-wrap items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 max-w-full';

      const lbl = document.createElement('span');
      lbl.className = 'inline-flex items-center gap-1 text-xs text-slate-200 min-w-0';
      lbl.appendChild(createIcon('mapPin', 'w-3.5 h-3.5 text-amber-400 shrink-0'));
      const txt = document.createElement('span');
      txt.className = 'truncate max-w-[180px] sm:max-w-[260px]';
      txt.textContent = addr.display;
      lbl.appendChild(txt);
      group.appendChild(lbl);

      const mapsLink = document.createElement('a');
      mapsLink.href = addr.mapsHref;
      mapsLink.target = '_blank';
      mapsLink.rel = 'noopener noreferrer';
      mapsLink.className = 'px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold transition';
      mapsLink.textContent = 'Google Maps';
      group.appendChild(mapsLink);

      const wazeLink = document.createElement('a');
      wazeLink.href = addr.wazeHref;
      wazeLink.target = '_blank';
      wazeLink.rel = 'noopener noreferrer';
      wazeLink.className = 'px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-semibold transition';
      wazeLink.textContent = 'Waze';
      group.appendChild(wazeLink);

      chipsWrap.appendChild(group);
    }

    // Reference / Order / Receipt codes
    for (const ref of contacts.referenceCodes) {
      const group = document.createElement('div');
      group.className = 'inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1 max-w-full';

      const lbl = document.createElement('span');
      lbl.className = 'inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0';
      lbl.appendChild(createIcon('hash', 'w-3 h-3 text-violet-400 shrink-0'));
      lbl.appendChild(document.createTextNode(`${ref.label}:`));
      group.appendChild(lbl);

      const val = document.createElement('span');
      val.setAttribute('dir', 'ltr');
      val.className = 'font-mono text-xs font-semibold text-violet-200 truncate max-w-[160px]';
      val.textContent = ref.value;
      group.appendChild(val);

      const cpBtn = document.createElement('button');
      cpBtn.type = 'button';
      cpBtn.title = `העתק ${ref.label}`;
      cpBtn.setAttribute('aria-label', `העתק ${ref.value}`);
      cpBtn.className = 'w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition shrink-0';
      cpBtn.appendChild(createIcon('copy', 'w-3 h-3'));
      cpBtn.onclick = () => copyValue(ref.value, cpBtn, '');
      group.appendChild(cpBtn);

      chipsWrap.appendChild(group);
    }

    containerEl.appendChild(chipsWrap);
  }

  // --- Light-Theme Shared HTML Quick Actions Builder ---
  function buildSharedQuickActionsHtml(contacts, noteTitle) {
    if (!contacts || !contacts.hasAny) return '';

    const parts = [];

    for (const p of contacts.phones) {
      const waHtml = p.waHref
        ? `<a class="qa-chip qa-wa" href="${escapeHtml(p.waHref)}" target="_blank" rel="noopener noreferrer">וואטסאפ</a>`
        : '';
      const copyHtml = `<button type="button" class="qa-copy no-print" data-copy-val="${escapeHtml(p.display)}" title="העתק מספר">העתק</button>`;
      parts.push(
        `<div class="qa-group"><a class="qa-chip qa-phone" href="${escapeHtml(p.telHref)}" dir="ltr">📞 ${escapeHtml(p.display)}</a>${waHtml}${copyHtml}</div>`
      );
    }

    for (const em of contacts.emails) {
      const mailHref = buildMailtoWithSubject(em.display, noteTitle);
      const copyHtml = `<button type="button" class="qa-copy no-print" data-copy-val="${escapeHtml(em.display)}" title="העתק אימייל">העתק</button>`;
      parts.push(
        `<div class="qa-group"><a class="qa-chip qa-mail" href="${escapeHtml(mailHref)}" dir="ltr">✉️ ${escapeHtml(em.display)}</a>${copyHtml}</div>`
      );
    }

    for (const addr of contacts.addresses) {
      parts.push(
        `<div class="qa-group"><span class="qa-addr">📍 ${escapeHtml(addr.display)}</span><a class="qa-chip qa-map" href="${escapeHtml(addr.mapsHref)}" target="_blank" rel="noopener noreferrer">Maps</a><a class="qa-chip qa-map qa-waze" href="${escapeHtml(addr.wazeHref)}" target="_blank" rel="noopener noreferrer">Waze</a></div>`
      );
    }

    for (const ref of contacts.referenceCodes) {
      const copyHtml = `<button type="button" class="qa-copy no-print" data-copy-val="${escapeHtml(ref.value)}" title="העתק">העתק</button>`;
      parts.push(
        `<div class="qa-group"><span class="qa-ref-label">${escapeHtml(ref.label)}:</span><span class="qa-ref" dir="ltr">${escapeHtml(ref.value)}</span>${copyHtml}</div>`
      );
    }

    let vcardHtml = '';
    if (contacts.phones.length > 0 || contacts.emails.length > 0) {
      const vcf = buildVCardString(noteTitle, contacts);
      const vcfUri = `data:text/vcard;charset=utf-8,${encodeURIComponent(vcf)}`;
      const vcfFile = `${safeVCardSlug(noteTitle)}.vcf`;
      vcardHtml = `<a class="qa-vcard no-print" href="${escapeHtml(vcfUri)}" download="${escapeHtml(vcfFile)}">👤 שמור איש קשר (.vcf)</a>`;
    }

    return `<section class="shared-quick-actions" aria-label="פרטי קשר ופעולות מהירות">
      <div class="qa-header">
        <span class="qa-title">פרטי קשר ופעולות מהירות</span>
        ${vcardHtml}
      </div>
      <div class="qa-grid">${parts.join('')}</div>
    </section>`;
  }

  window.SBContactActions = {
    normalizePhone,
    normalizeEmail,
    detectSingleContact,
    linkifyContactsInContainer,
    extractContactsFromMarkdown,
    extractCalendarEventDate,
    buildVCardString,
    downloadVCard,
    renderQuickActionsBar,
    buildSharedQuickActionsHtml
  };
})();
