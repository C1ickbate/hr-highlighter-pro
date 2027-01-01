// ==================== HR HIGHLIGHTER PRO — HEADHUNTER PARSER & CRM UI (hh.ru) ====================
(function () {
  if (window.__hrHighlighterHhLoaded) return;
  window.__hrHighlighterHhLoaded = true;

  const HH_HOST_RE = /(^|\.)hh\.ru$/i;
  if (!HH_HOST_RE.test(location.hostname)) return;

  const JUNK_NAME_WORDS_HH = new Set([
    'тест', 'тестовый', 'тестовая', 'тестовое', 'тестирование', 'тестер', 'тесттест',
    'test', 'testing', 'tester', 'testov', 'testova', 'testoviy',
    'проверка', 'проверочный', 'пробный', 'проба', 'демо', 'demo', 'sample', 'example',
    'аноним', 'анонимный', 'анонимно', 'anon', 'anonymous', 'unknown', 'неизвестно', 'неизвестный',
    'пользователь', 'user', 'admin', 'админ', 'администратор', 'модератор', 'менеджер', 'клиент',
    'кандидат', 'соискатель', 'работник', 'сотрудник', 'человек', 'персона', 'имя', 'фамилия', 'фио',
    'курьер', 'водитель', 'сборщик', 'доставщик', 'грузчик', 'кладовщик', 'разнорабочий',
    'нет', 'нету', 'none', 'null', 'undefined', 'nan', 'qwerty', 'asdf', 'zxcv', 'йцукен', 'фыва', 'ячсм'
  ]);

  const ROLE_KEY_TO_RU = {
    walker: 'Пеший',
    bike: 'Вело',
    car: 'Авто',
    cart: 'Сборщик'
  };

  // CRM-style 14x14 white-circle status icons
  const CHIP_OK_SVG = `<svg class="hr-hh-chip-mark" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><polyline points="17 8.8 10.6 15.2 7.2 11.8" fill="none" stroke="#16a34a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  const CHIP_WAIT_SVG = `<svg class="hr-hh-chip-mark" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><circle cx="12" cy="12" r="6.5" fill="none" stroke="#0284c7" stroke-width="2.2"></circle><polyline points="12 8.5 12 12 14.4 13.4" fill="none" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  const CHIP_DUP_SVG = `<svg class="hr-hh-chip-mark" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="7.5" y1="9.6" x2="16.5" y2="9.6" stroke="#b45309" stroke-width="2.6" stroke-linecap="round"></line><line x1="7.5" y1="14.4" x2="16.5" y2="14.4" stroke="#b45309" stroke-width="2.6" stroke-linecap="round"></line></svg>`;
  const CHIP_FAIL_SVG = `<svg class="hr-hh-chip-mark" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="8.5" y1="8.5" x2="15.5" y2="15.5" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"></line><line x1="15.5" y1="8.5" x2="8.5" y2="15.5" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"></line></svg>`;

  // CRM-style action button SVGs
  const BTN_TABLE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="9" x2="9" y2="21"></line></svg>`;
  const BTN_LINK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`;
  const BTN_DOWN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
  const BTN_UP_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>`;

  let hhParseRunning = false;
  let hhParsePaused = false;
  let hhStopRequested = false;
  let hhParsedResumeCache = {};
  let hhSheetStatusByFilter = new Map(); // key: `${nameKey}|${filterNorm}` -> kind
  let hhSheetStatusByName = new Map();   // key: nameKey -> { kind, label }
  let hhActiveMode = 'kuper';
  let hhCachedRules = [];
  let hhCachedCounts = {};
  let hhServiceCfg = {};
  const hhNameCache = {}; // rawName -> { isValid, cleanName, gender, pending }
  let hhBatchInFlight = false;

  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function randomPause(minMs, maxMs) {
    const ms = minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs));
    return sleep(ms);
  }

  function formatDurationShort(ms) {
    const sec = Math.max(0, Math.floor((ms || 0) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}м ${String(s).padStart(2, '0')}с` : `${s}с`;
  }

  function getTodayDateTime() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    const hh = String(now.getHours()).padStart(2, '0');
    const mn = String(now.getMinutes()).padStart(2, '0');
    return { date: `${dd}.${mm}.${yyyy}`, time: `${hh}:${mn}` };
  }

  function normalizeTextKey(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-я0-9]+/gi, ' ')
      .trim();
  }

  function normalizeGenderKey(val) {
    const s = String(val || '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'male' || s === 'м' || s === 'm' || s.startsWith('муж')) return 'male';
    if (s === 'female' || s === 'ж' || s === 'f' || s.startsWith('жен')) return 'female';
    return '';
  }

  function genderKeyToRu(val) {
    const k = normalizeGenderKey(val);
    if (k === 'male') return 'М';
    if (k === 'female') return 'Ж';
    return '';
  }

  const hhRoleAiCache = {}; // cacheKey -> 'car'|'bike'|'cart'|'walker'
  let hhRoleBatchInFlight = false;

  function detectHhRoleLocalStrict(title, snippet) {
    const s = (String(title || '') + ' ' + String(snippet || '')).toLowerCase().replace(/ё/g, 'е');
    if (/(сборщ|склад|кладовщ|комплектовщ|упаковщ|грузчик|товаровед|мерчандайз|ртз|работник торгового)/i.test(s) || s.trim() === 'cart') return 'cart';
    if (/(автокурьер|водител|экспедитор|такси|категори[ия]\s*[bв]\b|личный авто|свой авто|собственный авто)/i.test(s) || s.trim() === 'car') return 'car';
    if (/(вело|электровело|велосипед)/i.test(s) || s.trim() === 'bike') return 'bike';
    if (/(пеш|курьер|доставщ)/i.test(s) || s.trim() === 'walker') return 'walker';
    return '';
  }

  function mapRoleKeyFromRu(roleRu) {
    return detectHhRoleLocalStrict(roleRu, '') || 'walker';
  }

  function runBatchRoleClassifyForCards(itemsToClassify) {
    if (hhRoleBatchInFlight || !itemsToClassify.length) return;
    const cfg = hhServiceCfg || {};
    if (!cfg.geminiEnabled || !cfg.geminiApiKey || !cfg.geminiModel) return;
    const pending = itemsToClassify.filter(it => it && it.cacheKey && !hhRoleAiCache[it.cacheKey]).slice(0, 20);
    if (!pending.length) return;
    hhRoleBatchInFlight = true;
    pending.forEach(it => { hhRoleAiCache[it.cacheKey] = 'pending'; });
    chrome.runtime.sendMessage({
      action: 'classifyHhRolesBatch',
      items: pending.map(it => ({ id: it.cacheKey, title: it.title, snippet: it.snippet })),
      apiKey: cfg.geminiApiKey,
      apiBase: cfg.geminiApiBase || '',
      model: cfg.geminiModel || ''
    }, (resp) => {
      hhRoleBatchInFlight = false;
      const byId = {};
      if (!chrome.runtime.lastError && resp && resp.success && Array.isArray(resp.results)) {
        resp.results.forEach(r => { if (r && r.id && r.roleKey) byId[r.id] = r.roleKey; });
      }
      pending.forEach(it => {
        hhRoleAiCache[it.cacheKey] = byId[it.cacheKey] || 'walker';
      });
      decorateHhCards();
    });
  }

  function isJunkNameToken(tok) {
    const clean = String(tok || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/gi, '');
    if (!clean || clean.length < 2) return true;
    if (JUNK_NAME_WORDS_HH.has(clean)) return true;
    if (/^(.)\1{2,}$/.test(clean)) return true;
    if (/^(тест|test)\d*$/.test(clean)) return true;
    return false;
  }

  function isJunkFullName(nameStr) {
    const raw = String(nameStr || '').trim();
    if (!raw) return true;
    const tokens = raw.split(/[\s,._\-/\\()]+/).map(t => t.trim()).filter(Boolean);
    if (!tokens.length) return true;
    if (tokens.some(t => isJunkNameToken(t))) return true;
    return false;
  }

  function normalizePhoneDigits(raw) {
    let digits = String(raw || '').replace(/\D+/g, '');
    if (digits.length === 10 && digits.startsWith('9')) digits = '7' + digits;
    if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
    return digits;
  }

  function formatRussianPhone(raw) {
    const d = normalizePhoneDigits(raw);
    if (d.length !== 11 || !d.startsWith('7')) return '';
    return `+7 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7, 9)}-${d.slice(9, 11)}`;
  }

  function extractFullPhoneFromText(text) {
    const s = String(text || '');
    if (!s || s.includes('…') || s.includes('...')) return '';
    const matches = s.match(/(?:\+7|8|7)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}/g);
    if (matches && matches.length) {
      for (const m of matches) {
        const formatted = formatRussianPhone(m);
        if (formatted) return formatted;
      }
    }
    const digits = normalizePhoneDigits(s);
    if (digits.length === 11 && digits.startsWith('7')) return formatRussianPhone(digits);
    return '';
  }

  function detectCaptchaOnPage() {
    if (/captcha/i.test(location.href)) return true;
    if (document.querySelector('[data-qa*="captcha"], iframe[src*="captcha"], .hh-captcha, #captcha')) return true;
    const bodyText = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 2500).toLowerCase() : '';
    if (bodyText.includes('подтвердите, что вы не робот') || bodyText.includes('вы не робот') || bodyText.includes('введите код с картинки')) {
      return true;
    }
    return false;
  }

  function findResumeCardElements() {
    const explicit = Array.from(document.querySelectorAll('[data-qa="resume-serp__resume"]'));
    if (explicit.length) return explicit;

    const titles = Array.from(document.querySelectorAll('a[data-qa="serp-item__title"]'));
    const cards = [];
    const seen = new Set();
    titles.forEach(titleEl => {
      let cur = titleEl.parentElement;
      let bestCard = null;
      let bestStyled = null;
      for (let depth = 0; depth < 18 && cur && cur !== document.body; depth++) {
        const titleCount = cur.querySelectorAll('a[data-qa="serp-item__title"]').length;
        if (titleCount > 1) break;
        const hasArea = !!cur.querySelector('[data-qa="resume-serp_resume-item-area-and-relocation-content"], [data-qa="area-and-relocation-collapse-start"]');
        const hasContacts = !!cur.querySelector('[data-qa="resume-serp_resume-item-contacts-content"], [data-qa="resume-phone"]');
        if (hasArea || hasContacts) {
          bestCard = cur;
          try {
            const cs = window.getComputedStyle(cur);
            const hasBox = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none')
              || (cs.boxShadow && cs.boxShadow !== 'none')
              || (parseFloat(cs.borderTopLeftRadius) >= 8 && cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent');
            if (hasBox) bestStyled = cur;
          } catch (e) {}
        }
        cur = cur.parentElement;
      }
      const chosen = bestStyled || bestCard;
      if (chosen && !seen.has(chosen)) {
        seen.add(chosen);
        cards.push(chosen);
      }
    });
    return cards;
  }

  function isCardAlreadyOpened(card) {
    if (!card) return false;
    // 100% защита платной квоты: если в карточке есть кнопка «Открыть контакты» — строго пропускаем!
    const buttons = card.querySelectorAll('button, a');
    for (let i = 0; i < buttons.length; i++) {
      const txt = (buttons[i].textContent || '').trim().toLowerCase();
      if (txt === 'открыть контакты' || txt.includes('открыть контакт')) {
        return false;
      }
    }
    return !!card.querySelector('[data-qa="resume-phone"]');
  }

  function extractResumeId(card) {
    const link = card && card.querySelector('a[data-qa="serp-item__title"]');
    const href = link ? String(link.getAttribute('href') || '') : '';
    const m = href.match(/\/resume\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  function extractCityFromCard(card) {
    const startMarker = card && card.querySelector('[data-qa="area-and-relocation-collapse-start"]');
    if (startMarker && startMarker.parentElement) {
      let cityText = '';
      let node = startMarker.nextSibling;
      while (node) {
        if (node.nodeType === Node.TEXT_NODE) {
          cityText += node.textContent || '';
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const qa = node.getAttribute('data-qa') || '';
          const txt = (node.textContent || '').trim();
          if (qa === 'resume-card-map-link' || qa === 'area-and-relocation-collapse-end' || txt === '•' || txt.toLowerCase().includes('на карте')) {
            break;
          }
          if (node.querySelector && node.querySelector('[data-qa="resume-card-map-link"]')) {
            break;
          }
        }
        node = node.nextSibling;
      }
      cityText = cityText.replace(/\u00a0/g, ' ').replace(/\s*(?:,|•|·|\bм\.|\bметро\b).*$/i, '').trim();
      if (cityText) return cityText;
    }

    const contentEl = card && card.querySelector('[data-qa="resume-serp_resume-item-area-and-relocation-content"]');
    if (contentEl) {
      const raw = (contentEl.textContent || '').replace(/\u00a0/g, ' ');
      const cleaned = raw.split(/На\s+карте|•|,|\bм\.|\bметро\b/i)[0].trim();
      if (cleaned) return cleaned;
    }
    return '';
  }

  function extractGenderFromCard(card) {
    if (card) {
      if (card.querySelector('[data-qa="placeholder-male"], [aria-label="Мужчина"]')) return 'М';
      if (card.querySelector('[data-qa="placeholder-female"], [aria-label="Женщина"]')) return 'Ж';
    }
    try {
      const params = new URLSearchParams(location.search);
      const g = (params.get('gender') || '').toLowerCase();
      if (g === 'male') return 'М';
      if (g === 'female') return 'Ж';
    } catch (e) {}
    return '';
  }

  function extractCardBaseData(card) {
    const resumeId = extractResumeId(card);
    const fullNameEl = card.querySelector('[data-qa="resume-serp__resume-fullname"]');
    const rawName = fullNameEl ? (fullNameEl.textContent || '').replace(/\u00a0/g, ' ').trim() : '';
    const titleEl = card.querySelector('[data-qa="serp-item__title-text"], a[data-qa="serp-item__title"]');
    const rawTitle = titleEl ? (titleEl.textContent || '').replace(/\u00a0/g, ' ').trim() : 'Курьер';
    const cardSnippet = (card ? (card.textContent || '') : '').replace(/\s+/g, ' ').trim().slice(0, 260);
    let detectedKey = detectHhRoleLocalStrict(rawTitle, cardSnippet);
    if (!detectedKey) {
      const rKey = resumeId || rawTitle.toLowerCase();
      const cached = hhRoleAiCache[rKey];
      if (cached && cached !== 'pending') {
        detectedKey = cached;
      } else if (!cached) {
        runBatchRoleClassifyForCards([{ cacheKey: rKey, title: rawTitle, snippet: cardSnippet }]);
      }
    }
    const role = (detectedKey && ROLE_KEY_TO_RU[detectedKey]) ? ROLE_KEY_TO_RU[detectedKey] : rawTitle;
    const city = extractCityFromCard(card);
    const gender = extractGenderFromCard(card);
    const phoneEl = card.querySelector('[data-qa="resume-phone"]');
    const currentPhoneText = phoneEl ? (phoneEl.textContent || '').trim() : '';
    const fullPhone = extractFullPhoneFromText(currentPhoneText);
    return { resumeId, rawName, role, rawTitle, city, gender, fullPhone };
  }

  async function revealCardPhone(card) {
    const readPhoneNow = () => {
      const phoneEl = card.querySelector('[data-qa="resume-phone"]');
      if (phoneEl) {
        const p = extractFullPhoneFromText(phoneEl.textContent || '');
        if (p) return p;
      }
      const telLink = card.querySelector('a[href^="tel:"]');
      if (telLink) {
        const p = extractFullPhoneFromText(telLink.getAttribute('href') || telLink.textContent || '');
        if (p) return p;
      }
      const contactsBox = card.querySelector('[data-qa="resume-serp_resume-item-contacts-content"]');
      if (contactsBox) {
        const p = extractFullPhoneFromText(contactsBox.textContent || '');
        if (p) return p;
      }
      return '';
    };

    const already = readPhoneNow();
    if (already) return already;

    if (!isCardAlreadyOpened(card)) return '';

    const showBtn = card.querySelector('a[data-qa="response-resume_show-phone-number"], button[data-qa="response-resume_show-phone-number"]');
    if (!showBtn) return '';

    try {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) {}
    await sleep(220);

    showBtn.click();

    const started = Date.now();
    while (Date.now() - started < 9000) {
      if (hhStopRequested || hhParsePaused) return '';
      if (detectCaptchaOnPage()) return '__CAPTCHA__';
      const revealed = readPhoneNow();
      if (revealed) return revealed;
      await sleep(120);
    }
    return readPhoneNow();
  }

  function cleanLocalNameFallback(rawName) {
    const cleaned = String(rawName || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[^a-zA-Zа-яА-ЯёЁ\s\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rawParts = cleaned.split(' ').filter(p => p.length >= 2);
    const parts = [];
    rawParts.forEach(p => {
      const low = p.toLowerCase().replace(/ё/g, 'е');
      if (!parts.some(x => x.toLowerCase().replace(/ё/g, 'е') === low)) parts.push(p);
    });
    if (!parts.length || isJunkFullName(parts.join(' '))) {
      return { isValid: false, cleanName: '', gender: '' };
    }
    const patRe = /(вич|ыч|вна|чна|ична|оглы|кызы)$/i;
    const surRe = /(ов|ова|ев|ева|ёв|ёва|ин|ина|ын|ына|ский|ская|цкий|цкая|ой|ая|ий|ый|енко|чук|щук|ук|юк|дзе|швили|ян|янц|ович|евич)$/i;
    const cap = (w) => String(w || '').split('-').map(seg => seg ? (seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase()) : '').join('-');
    let firstName = '';
    let lastName = '';
    if (parts.length >= 3) {
      if (patRe.test(parts[2])) {
        lastName = parts[0];
        firstName = parts[1];
      } else if (patRe.test(parts[1])) {
        firstName = parts[0];
        lastName = parts[2];
      } else {
        const pair = parts.filter(p => !patRe.test(p)).slice(0, 2);
        if (pair.length === 2) {
          const s0 = surRe.test(pair[0]);
          const s1 = surRe.test(pair[1]);
          if (s0 && !s1) { lastName = pair[0]; firstName = pair[1]; }
          else if (s1 && !s0) { firstName = pair[0]; lastName = pair[1]; }
          else { lastName = pair[0]; firstName = pair[1]; }
        } else {
          firstName = pair[0] || parts[0];
        }
      }
    } else if (parts.length === 2) {
      if (patRe.test(parts[1])) {
        firstName = parts[0];
        lastName = '';
      } else if (patRe.test(parts[0])) {
        firstName = parts[1];
        lastName = '';
      } else {
        const s0 = surRe.test(parts[0]);
        const s1 = surRe.test(parts[1]);
        if (s0 && !s1) { lastName = parts[0]; firstName = parts[1]; }
        else if (s1 && !s0) { firstName = parts[0]; lastName = parts[1]; }
        else { lastName = parts[0]; firstName = parts[1]; }
      }
    } else {
      firstName = parts[0];
    }
    const formatted = [firstName, lastName].filter(Boolean).map(cap).join(' ');
    return { isValid: true, cleanName: formatted, gender: '' };
  }

  async function validateAndCleanName(rawName, cardGender, cfg) {
    if (!rawName || isJunkFullName(rawName)) {
      const bad = { isValid: false, cleanName: '', gender: cardGender || '' };
      if (rawName) hhNameCache[rawName] = bad;
      return bad;
    }
    if (hhNameCache[rawName] && !hhNameCache[rawName].pending) {
      const c = hhNameCache[rawName];
      return { isValid: c.isValid, cleanName: c.cleanName, gender: c.gender || cardGender || '' };
    }

    // 1. AI проверка
    if (cfg.geminiEnabled && cfg.geminiApiKey) {
      const aiRes = await new Promise(resolve => {
        chrome.runtime.sendMessage({
          action: 'fetchGeminiBatch',
          names: [rawName],
          apiKey: cfg.geminiApiKey,
          apiBase: cfg.geminiApiBase || '',
          model: cfg.geminiModel || ''
        }, resp => {
          if (chrome.runtime.lastError || !resp || !resp.success) resolve(null);
          else resolve(resp);
        });
      });
      if (aiRes && Array.isArray(aiRes.results) && aiRes.results[0]) {
        const r = aiRes.results[0];
        const fn = String(r.firstName || '').trim();
        let ln = String(r.lastName || '').trim();
        if (fn && ln && normalizeTextKey(fn) === normalizeTextKey(ln)) ln = '';
        const clean = [fn, ln].filter(Boolean).join(' ').trim() || String(r.cleanName || r.name || '').trim();
        const isValid = r.isValid !== false && !!clean && !isJunkFullName(clean);
        const g = genderKeyToRu(r.gender) || cardGender || '';
        const out = { isValid, cleanName: isValid ? clean : '', gender: g };
        hhNameCache[rawName] = out;
        return out;
      }
    }

    // 2. DaData проверка
    if (cfg.dadataEnabled && cfg.dadataKey) {
      const ddRes = await new Promise(resolve => {
        chrome.runtime.sendMessage({
          action: 'fetchDaData',
          name: rawName,
          mode: cfg.dadataMode === 'pro' ? 'pro' : 'free',
          key: cfg.dadataKey,
          secret: cfg.dadataSecret || ''
        }, resp => {
          if (chrome.runtime.lastError || !resp || !resp.success) resolve(null);
          else resolve(resp);
        });
      });
      if (ddRes && ddRes.data) {
        let d = null;
        if (Array.isArray(ddRes.data)) {
          d = ddRes.data[0] || null;
        } else if (Array.isArray(ddRes.data.suggestions) && ddRes.data.suggestions[0]) {
          d = ddRes.data.suggestions[0].data || null;
        } else if (typeof ddRes.data === 'object') {
          d = ddRes.data;
        }
        if (d) {
          const fn = String(d.name || '').trim();
          let ln = String(d.surname || '').trim();
          if (fn && ln && normalizeTextKey(fn) === normalizeTextKey(ln)) ln = '';
          const clean = [fn, ln].filter(Boolean).join(' ').trim();
          const isValid = !!clean && !isJunkFullName(clean);
          const g = genderKeyToRu(d.gender) || cardGender || '';
          const out = { isValid, cleanName: isValid ? clean : '', gender: g };
          hhNameCache[rawName] = out;
          return out;
        }
      }
    }

    // 3. Локальный fallback
    const fb = cleanLocalNameFallback(rawName);
    const out = { isValid: fb.isValid, cleanName: fb.cleanName, gender: cardGender || fb.gender };
    hhNameCache[rawName] = out;
    return out;
  }

  function runBatchCleanForVisibleCards(namesToClean) {
    if (hhBatchInFlight || !namesToClean.length) return;
    const cfg = hhServiceCfg || {};
    const unique = Array.from(new Set(namesToClean.filter(n => n && !hhNameCache[n])));
    if (!unique.length) return;

    if (cfg.geminiEnabled && cfg.geminiApiKey && cfg.geminiModel) {
      hhBatchInFlight = true;
      unique.forEach(n => { hhNameCache[n] = { pending: true, isValid: true, cleanName: '', gender: '' }; });
      chrome.runtime.sendMessage({
        action: 'fetchGeminiBatch',
        names: unique.slice(0, 30),
        apiKey: cfg.geminiApiKey,
        apiBase: cfg.geminiApiBase || '',
        model: cfg.geminiModel || ''
      }, (resp) => {
        hhBatchInFlight = false;
        const byRaw = {};
        if (!chrome.runtime.lastError && resp && resp.success && Array.isArray(resp.results)) {
          resp.results.forEach(r => { if (r && r.raw) byRaw[r.raw] = r; });
        }
        unique.slice(0, 30).forEach(raw => {
          const r = byRaw[raw];
          if (r) {
            const fn = String(r.firstName || '').trim();
            let ln = String(r.lastName || '').trim();
            if (fn && ln && normalizeTextKey(fn) === normalizeTextKey(ln)) ln = '';
            const clean = [fn, ln].filter(Boolean).join(' ').trim() || String(r.cleanName || r.name || '').trim();
            const isValid = r.isValid !== false && !!clean && !isJunkFullName(clean);
            hhNameCache[raw] = { isValid, cleanName: isValid ? clean : '', gender: genderKeyToRu(r.gender) };
          } else {
            hhNameCache[raw] = cleanLocalNameFallback(raw);
          }
        });
        decorateHhCards();
      });
      return;
    }

    // Локальная очистка (или DaData по одному, если включена только DaData)
    unique.forEach(raw => {
      hhNameCache[raw] = cleanLocalNameFallback(raw);
    });
  }

  function getRulePreferredRoleKey(rule) {
    if (!rule) return '';
    const sets = (Array.isArray(rule.sets) && rule.sets.length)
      ? rule.sets
      : [{ roles: rule.roles || [] }];
    for (let i = 0; i < sets.length; i++) {
      const roles = Array.isArray(sets[i] && sets[i].roles) ? sets[i].roles.filter(Boolean) : [];
      if (roles.length) return roles[0];
    }
    return '';
  }

  function getRuleAllRoleKeys(rule) {
    if (!rule) return [];
    const sets = (Array.isArray(rule.sets) && rule.sets.length) ? rule.sets : [{ roles: rule.roles || [] }];
    const out = [];
    for (let i = 0; i < sets.length; i++) {
      const roles = Array.isArray(sets[i] && sets[i].roles) ? sets[i].roles.filter(Boolean) : [];
      roles.forEach(r => { if (!out.includes(r)) out.push(r); });
    }
    return out;
  }

  function getRuleOverrideRoleRu(rule, fallbackRole) {
    const allKeys = getRuleAllRoleKeys(rule);
    if (allKeys.length === 1 && ROLE_KEY_TO_RU[allKeys[0]]) {
      return ROLE_KEY_TO_RU[allKeys[0]];
    }
    if (allKeys.length > 1) {
      const detected = detectHhRoleLocalStrict(fallbackRole, '');
      if (detected && allKeys.includes(detected) && ROLE_KEY_TO_RU[detected]) {
        return ROLE_KEY_TO_RU[detected];
      }
      if (ROLE_KEY_TO_RU[allKeys[0]]) return ROLE_KEY_TO_RU[allKeys[0]];
    }
    return fallbackRole || 'Курьер';
  }

  function getRuleEffectiveLink(rule) {
    if (!rule) return '';
    if (rule.targetType === 'sheet' || rule.destMode === 'sheet') return '';
    if (rule.partnerSheetUrl && String(rule.partnerSheetUrl).trim()) return '';
    const link = String(rule.link || '').trim();
    if (!link || link.toLowerCase().includes('docs.google.com/spreadsheets')) return '';
    return link;
  }

  function parseCityForRule(rule, candCity) {
    const candCityNorm = normalizeTextKey(candCity);
    const sets = (Array.isArray(rule.sets) && rule.sets.length) ? rule.sets : [{ cities: rule.cities || [] }];
    for (let i = 0; i < sets.length; i++) {
      const rawCities = Array.isArray(sets[i].cities) ? sets[i].cities : String(sets[i].cities || '').split('\n');
      for (let j = 0; j < rawCities.length; j++) {
        const line = String(rawCities[j] || '').trim();
        if (!line) continue;
        const mBang = line.match(/!(\d*)\s*$/);
        const useCarousel = !!mBang;
        const cityIndex = mBang && mBang[1] ? (parseInt(mBang[1], 10) || 0) : 0;
        const cleaned = line.replace(/!\d*\s*$/, '').trim();
        const eqIdx = cleaned.indexOf('=');
        const left = eqIdx !== -1 ? cleaned.slice(0, eqIdx).trim() : cleaned;
        const right = eqIdx !== -1 ? cleaned.slice(eqIdx + 1).trim() : cleaned;
        const ln = normalizeTextKey(left);
        if (ln && candCityNorm && (candCityNorm.includes(ln) || ln.includes(candCityNorm))) {
          return { cityToPass: right || candCity, useCarousel, cityIndex };
        }
      }
    }
    return { cityToPass: candCity || '', useCarousel: false, cityIndex: 0 };
  }

  function splitCleanName(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
    }
    return { firstName: parts[0] || '', lastName: '' };
  }

  function candidateMatchesHhRule(rule, cand) {
    if (!rule || !rule.isActive || rule.autoPausedReason) return false;
    const lim = (rule.sendLimit == null || rule.sendLimit === '') ? null : Number(rule.sendLimit);
    const curCount = Number(cand.counts && cand.counts[rule.id]) || 0;
    if (lim !== null && curCount >= lim) return false;

    if (rule.strictNameCheck) {
      const tokens = String(cand.cleanName || '').trim().split(/\s+/).filter(Boolean);
      if (tokens.length < 2) return false;
    }

    const candGender = normalizeGenderKey(cand.gender);
    const candCityNorm = normalizeTextKey(cand.city);
    if (Array.isArray(rule.pausedCities) && rule.pausedCities.length && candCityNorm) {
      const _hhPaused = rule.pausedCities.some((pc) => {
        const n = normalizeTextKey((pc && (pc.norm || pc.city)) || '');
        return n && (candCityNorm === n || candCityNorm.includes(n) || n.includes(candCityNorm));
      });
      if (_hhPaused) return false;
    }
    const sets = (Array.isArray(rule.sets) && rule.sets.length)
      ? rule.sets
      : [{ roles: rule.roles || [], genders: rule.genders || [], cities: rule.cities || [] }];

    return sets.some(set => {
      const genders = (Array.isArray(set.genders) ? set.genders : []).map(normalizeGenderKey).filter(Boolean);
      if (genders.length && candGender && !genders.includes(candGender)) return false;

      const rawCities = Array.isArray(set.cities) ? set.cities : String(set.cities || '').split('\n');
      const cities = rawCities.map(c => String(c || '').trim()).filter(Boolean);
      if (cities.length) {
        if (!candCityNorm) return false;
        const cityOk = cities.some(line => {
          const cleaned = String(line).replace(/!\d*\s*$/, '').trim();
          const parts = cleaned.split('=').map(p => normalizeTextKey(p.trim())).filter(Boolean);
          return parts.some(p => candCityNorm.includes(p) || p.includes(candCityNorm));
        });
        if (!cityOk) return false;
      }
      return true;
    });
  }

  function chipLuminance(hex) {
    const c = String(hex || '').replace('#', '').trim();
    if (c.length !== 6) return 0.5;
    const r = parseInt(c.slice(0, 2), 16) / 255;
    const g = parseInt(c.slice(2, 4), 16) / 255;
    const b = parseInt(c.slice(4, 6), 16) / 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  function getExcludedSet(card) {
    const raw = (card && card.dataset && card.dataset.hrExcludedRules) || '';
    return new Set(raw.split('|').filter(Boolean));
  }

  function setExcludedSet(card, set) {
    if (!card) return;
    card.dataset.hrExcludedRules = Array.from(set).join('|');
  }

  function ensurePinStyles() {
    if (document.getElementById('hr-hh-pin-styles')) return;
    const st = document.createElement('style');
    st.id = 'hr-hh-pin-styles';
    st.textContent = `
      .hr-hh-card-highlighted {
        position: relative !important;
        overflow: hidden !important;
        flex-wrap: wrap !important;
      }
      .hr-hh-left-indicator {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 12px;
        pointer-events: none;
        z-index: 3;
      }
      .hr-hh-crm-bar {
        flex: 0 0 100% !important;
        width: 100% !important;
        box-sizing: border-box !important;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 10px;
        padding: 8px 12px 8px 18px;
        border-top: 1px solid rgba(148, 163, 184, 0.28);
        background: rgba(248, 250, 252, 0.78);
        border-radius: 0 0 10px 10px;
      }
      .hr-hh-fio-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 24px;
        padding: 0 9px;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 700;
        background: #ecfdf5;
        color: #15803d;
        border: 1px solid rgba(22, 163, 74, 0.28);
        user-select: text;
        margin-right: 2px;
      }
      .hr-hh-fio-badge.is-invalid {
        background: #fef2f2;
        color: #dc2626;
        border-color: rgba(220, 38, 38, 0.28);
      }
      .hr-hh-fio-badge.is-pending {
        background: #eff6ff;
        color: #2563eb;
        border-color: rgba(37, 99, 235, 0.24);
      }
      .hr-hh-btn {
        width: 26px;
        height: 26px;
        padding: 0;
        border-radius: 7px;
        border: 1px solid rgba(148, 163, 184, 0.38);
        background: #ffffff;
        color: #475569;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease, transform 0.1s ease;
      }
      .hr-hh-btn svg { width: 14px; height: 14px; display: block; }
      .hr-hh-btn:hover { background: #eef2ff; color: #2563eb; border-color: rgba(37, 99, 235, 0.35); }
      .hr-hh-btn:active { transform: scale(0.94); }
      .hr-hh-btn.btn-table:hover { background: #ecfdf5; color: #16a34a; border-color: rgba(22, 163, 74, 0.38); }
      .hr-hh-btn.btn-table.is-sent { background: #dcfce7; color: #15803d; border-color: rgba(22, 163, 74, 0.45); }
      .hr-hh-btn.btn-table.is-busy { opacity: 0.55; pointer-events: none; }
      .hr-hh-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 24px;
        padding: 0 9px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        line-height: 1;
        border: 1px solid rgba(15, 23, 42, 0.16);
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
        cursor: pointer;
        user-select: none;
        transition: opacity 0.15s ease, transform 0.1s ease;
      }
      .hr-hh-chip:hover { filter: brightness(0.96); }
      .hr-hh-chip:active { transform: scale(0.97); }
      .hr-hh-chip.is-limit-hit,
      .hr-hh-chip.is-excluded {
        background: #cbd5e1 !important;
        color: #475569 !important;
        border-color: rgba(71, 85, 105, 0.22) !important;
        text-decoration: line-through;
        opacity: 0.72;
      }
      .hr-hh-chip-mark { width: 14px; height: 14px; flex-shrink: 0; display: block; }
      .hr-hh-chip-count {
        margin-left: 3px;
        padding: 1px 5px;
        border-radius: 8px;
        background: rgba(15, 23, 42, 0.14);
        font-size: 10px;
        font-weight: 700;
        line-height: 1.2;
      }
      .hr-hh-chip.is-limit-hit .hr-hh-chip-count { color: #dc2626; }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function clearCardHighlight(card) {
    if (!card) return;
    card.classList.remove('hr-hh-card-highlighted');
    const ind = card.querySelector(':scope > .hr-hh-left-indicator');
    if (ind) ind.remove();
    const bar = card.querySelector(':scope > .hr-hh-crm-bar');
    if (bar) bar.remove();
  }

  function matchCardRulesForHighlight(base, cleanInfo) {
    if (!base || !base.rawName) return [];
    const activeRules = (Array.isArray(hhCachedRules) ? hhCachedRules : []).filter(r => r && r.isActive && !r.autoPausedReason);
    if (!activeRules.length) return [];

    const effName = (cleanInfo && cleanInfo.cleanName) ? cleanInfo.cleanName : base.rawName;
    const effGender = normalizeGenderKey((cleanInfo && cleanInfo.gender) || base.gender);
    const candCityNorm = normalizeTextKey(base.city);
    const nameTokens = String(effName || '').trim().split(/\s+/).filter(Boolean);

    const matched = [];
    for (let i = 0; i < activeRules.length; i++) {
      const rule = activeRules[i];
      if (rule.strictNameCheck && nameTokens.length < 2) continue;
      const sets = (Array.isArray(rule.sets) && rule.sets.length)
        ? rule.sets
        : [{ genders: rule.genders || [], cities: rule.cities || [] }];

      const ok = sets.some(set => {
        const genders = (Array.isArray(set.genders) ? set.genders : []).map(normalizeGenderKey).filter(Boolean);
        if (genders.length && effGender && !genders.includes(effGender)) return false;

        const rawCities = Array.isArray(set.cities) ? set.cities : String(set.cities || '').split('\n');
        const cities = rawCities.map(c => String(c || '').trim()).filter(Boolean);
        if (cities.length) {
          if (!candCityNorm) return false;
          return cities.some(line => {
            const cleaned = String(line).replace(/!\d*\s*$/, '').trim();
            const parts = cleaned.split('=').map(p => normalizeTextKey(p.trim())).filter(Boolean);
            return parts.some(p => candCityNorm.includes(p) || p.includes(candCityNorm));
          });
        }
        return true;
      });

      if (ok) {
        const lim = (rule.sendLimit == null || rule.sendLimit === '') ? null : Number(rule.sendLimit);
        const curCount = Number(hhCachedCounts && hhCachedCounts[rule.id]) || 0;
        if (lim !== null && curCount >= lim) continue;
        matched.push({
          rule: rule,
          count: curCount,
          limit: lim,
          limitHit: false
        });
      }
    }
    return matched;
  }

  function applyLeftZebra(card, matched) {
    let ind = card.querySelector(':scope > .hr-hh-left-indicator');
    if (!ind) {
      ind = document.createElement('div');
      ind.className = 'hr-hh-left-indicator';
      card.insertBefore(ind, card.firstChild);
    }
    const excluded = getExcludedSet(card);
    const n = matched.length;
    const stops = matched.map((m, idx) => {
      const isOff = m.limitHit || excluded.has(m.rule.name);
      const col = isOff ? '#cbd5e1' : (m.rule.color || '#3b82f6');
      const s = (idx / n) * 100;
      const e = ((idx + 1) / n) * 100;
      return `${col} ${s}% ${e}%`;
    }).join(', ');
    if (n === 1) {
      const isOff = matched[0].limitHit || excluded.has(matched[0].rule.name);
      ind.style.background = isOff ? '#cbd5e1' : (matched[0].rule.color || '#3b82f6');
    } else {
      ind.style.background = `linear-gradient(180deg, ${stops})`;
    }
  }

  function jumpToHighlightedCard(currentCard, dir) {
    const all = Array.from(document.querySelectorAll('.hr-hh-card-highlighted'));
    if (!all.length) return;
    const idx = all.indexOf(currentCard);
    const nextIdx = idx === -1 ? 0 : idx + dir;
    if (nextIdx >= 0 && nextIdx < all.length) {
      all[nextIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  async function manualExportSingleCard(card, base, matched, tableBtn) {
    const excluded = getExcludedSet(card);
    const rulesToSend = matched.filter(m => !m.limitHit && !excluded.has(m.rule.name)).map(m => m.rule);
    if (!rulesToSend.length) return;

    if (tableBtn) tableBtn.classList.add('is-busy');
    try {
      const nameRes = await validateAndCleanName(base.rawName, base.gender, hhServiceCfg || {});
      if (!nameRes.isValid || !nameRes.cleanName) {
        decorateHhCards();
        return;
      }
      const phone = await revealCardPhone(card);
      if (!phone || phone === '__CAPTCHA__') return;

      const nowDt = getTodayDateTime();
      const rows = rulesToSend.map(rule => ({
        rawName: base.rawName,
        cleanName: nameRes.cleanName,
        gender: nameRes.gender || base.gender || 'М',
        phone: phone,
        city: base.city,
        role: getRuleOverrideRoleRu(rule, base.role),
        filterName: String(rule.name || '').trim(),
        crmDate: nowDt.date,
        crmTime: nowDt.time
      }));

      const resp = await new Promise(resolve => {
        chrome.runtime.sendMessage({ action: 'exportToGoogleSheet', rows }, r => {
          resolve(chrome.runtime.lastError ? { success: false } : (r || { success: false }));
        });
      });

      if (resp && resp.success) {
        saveParsedResumeId(base.resumeId, 'wait', 'Добавлено в Базу данных');
        if (tableBtn) tableBtn.classList.add('is-sent');
        const nameKey = normalizeTextKey(base.rawName);
        rulesToSend.forEach(r => {
          const fk = normalizeTextKey(r.name || '');
          if (nameKey && fk) hhSheetStatusByFilter.set(`${nameKey}|${fk}`, 'wait');
        });
        if (nameKey) hhSheetStatusByName.set(nameKey, { kind: 'wait', label: 'В очереди (База данных)' });
        decorateHhCards();
      }
    } finally {
      if (tableBtn) tableBtn.classList.remove('is-busy');
    }
  }

  async function manualOpenLandingsForCard(card, base, rulesToOpen) {
    const validRules = (rulesToOpen || []).filter(r => getRuleEffectiveLink(r));
    if (!validRules.length) return;

    const nameRes = await validateAndCleanName(base.rawName, base.gender, hhServiceCfg || {});
    const cleanName = (nameRes && nameRes.cleanName) ? nameRes.cleanName : base.rawName;
    const phone = await revealCardPhone(card);
    if (!phone || phone === '__CAPTCHA__') return;

    const { firstName, lastName } = splitCleanName(cleanName);
    const genderRu = (nameRes && nameRes.gender) || base.gender || 'М';

    validRules.forEach(rule => {
      const url = getRuleEffectiveLink(rule);
      const cityCfg = parseCityForRule(rule, base.city);
      const roleKey = getRulePreferredRoleKey(rule) || mapRoleKeyFromRu(base.role);
      chrome.runtime.sendMessage({
        action: 'openInSecondWindow',
        url: url,
        macroData: {
          macroFirstName: firstName,
          macroLastName: lastName,
          macroGender: genderRu === 'Ж' ? 'Ж' : 'М',
          macroPhone: phone,
          macroCity: cityCfg.cityToPass || base.city || '',
          macroCityCarousel: cityCfg.useCarousel,
          macroCityIndex: cityCfg.cityIndex || 0,
          macroRole: roleKey,
          macroAutoSubmit: false
        }
      }, () => void chrome.runtime.lastError);
    });
  }

  function decorateHhCards() {
    if (hhActiveMode !== 'hh') {
      document.querySelectorAll('.hr-hh-left-indicator, .hr-hh-crm-bar').forEach(el => el.remove());
      document.querySelectorAll('.hr-hh-card-highlighted').forEach(el => el.classList.remove('hr-hh-card-highlighted'));
      return;
    }
    ensurePinStyles();
    const cards = findResumeCardElements();
    const namesNeedClean = [];

    cards.forEach(card => {
      const opened = isCardAlreadyOpened(card);
      if (!opened) {
        clearCardHighlight(card);
        return;
      }

      const base = extractCardBaseData(card);
      if (!base.rawName) {
        clearCardHighlight(card);
        return;
      }

      let cleanInfo = hhNameCache[base.rawName];
      if (!cleanInfo) {
        if (isJunkFullName(base.rawName)) {
          cleanInfo = { isValid: false, cleanName: '', gender: base.gender || '' };
          hhNameCache[base.rawName] = cleanInfo;
        } else {
          namesNeedClean.push(base.rawName);
        }
      }

      const matched = (cleanInfo && cleanInfo.isValid === false)
        ? []
        : matchCardRulesForHighlight(base, cleanInfo);

      if (!matched.length && !(cleanInfo && cleanInfo.isValid === false)) {
        clearCardHighlight(card);
        return;
      }

      card.classList.add('hr-hh-card-highlighted');
      if (matched.length) {
        applyLeftZebra(card, matched);
      } else {
        const oldInd = card.querySelector(':scope > .hr-hh-left-indicator');
        if (oldInd) oldInd.remove();
      }

      const excluded = getExcludedSet(card);
      const nameKey = normalizeTextKey(base.rawName);
      const isInDb = (base.resumeId && !!hhParsedResumeCache[base.resumeId]) || (nameKey && hhSheetStatusByName.has(nameKey));

      const sig = [
        base.rawName,
        cleanInfo ? `${cleanInfo.pending ? 'P' : (cleanInfo.isValid ? '1' : '0')}:${cleanInfo.cleanName || ''}:${cleanInfo.gender || ''}` : 'N',
        isInDb ? 'DB' : '',
        matched.map(m => {
          const fk = normalizeTextKey(m.rule.name || '');
          const st = hhSheetStatusByFilter.get(`${nameKey}|${fk}`) || '';
          return `${m.rule.id || m.rule.name}:${m.rule.color || ''}:${m.count}/${m.limit ?? ''}:${m.limitHit ? 1 : 0}:${excluded.has(m.rule.name) ? 1 : 0}:${st}`;
        }).join(',')
      ].join('|');

      let bar = card.querySelector(':scope > .hr-hh-crm-bar');
      if (bar && bar.dataset.sig === sig) return;
      if (bar) bar.remove();

      bar = document.createElement('div');
      bar.className = 'hr-hh-crm-bar';
      bar.dataset.sig = sig;

      // 1. Бейдж чистого ФИО + пол
      const fioBadge = document.createElement('span');
      fioBadge.className = 'hr-hh-fio-badge';
      if (cleanInfo && cleanInfo.pending) {
        fioBadge.classList.add('is-pending');
        fioBadge.textContent = 'Проверка ФИО…';
      } else if (cleanInfo && cleanInfo.isValid === false) {
        fioBadge.classList.add('is-invalid');
        fioBadge.textContent = `× ${base.rawName}`;
        fioBadge.title = 'Отсеяно проверкой ФИО';
      } else {
        const displayFio = (cleanInfo && cleanInfo.cleanName) ? cleanInfo.cleanName : base.rawName;
        const displayGender = (cleanInfo && cleanInfo.gender) || base.gender || '';
        fioBadge.textContent = displayGender ? `${displayFio} · ${displayGender}` : displayFio;
        fioBadge.title = 'Очищенное ФИО для базы и лендинга';
      }
      bar.appendChild(fioBadge);

      if (matched.length) {
        // 2. Кнопки действий в стиле CRM (📊 Таблица, 🔗 Лендинг, ↓, ↑)
        const tableBtn = document.createElement('button');
        tableBtn.type = 'button';
        tableBtn.className = 'hr-hh-btn btn-table' + (isInDb ? ' is-sent' : '');
        tableBtn.innerHTML = BTN_TABLE_SVG;
        tableBtn.title = isInDb ? 'Уже в Базе данных (нажмите, чтобы доотправить по новым фильтрам)' : 'Отправить кандидата в Базу данных';
        tableBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          manualExportSingleCard(card, base, matched, tableBtn);
        });
        bar.appendChild(tableBtn);

        const linkBtn = document.createElement('button');
        linkBtn.type = 'button';
        linkBtn.className = 'hr-hh-btn btn-link';
        linkBtn.innerHTML = BTN_LINK_SVG;
        linkBtn.title = 'Открыть лендинги совпавших фильтров с автозаполнением';
        linkBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const ex = getExcludedSet(card);
          const toOpen = matched.filter(m => !m.limitHit && !ex.has(m.rule.name)).map(m => m.rule);
          manualOpenLandingsForCard(card, base, toOpen);
        });
        bar.appendChild(linkBtn);

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'hr-hh-btn';
        nextBtn.innerHTML = BTN_DOWN_SVG;
        nextBtn.title = 'Следующий подсвеченный кандидат';
        nextBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          jumpToHighlightedCard(card, 1);
        });
        bar.appendChild(nextBtn);

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'hr-hh-btn';
        prevBtn.innerHTML = BTN_UP_SVG;
        prevBtn.title = 'Предыдущий подсвеченный кандидат';
        prevBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          jumpToHighlightedCard(card, -1);
        });
        bar.appendChild(prevBtn);

        // 3. Чипы совпавших фильтров в стиле CRM
        matched.forEach(m => {
          const isEx = excluded.has(m.rule.name);
          const chip = document.createElement('span');
          chip.className = 'hr-hh-chip' + (m.limitHit ? ' is-limit-hit' : '') + (isEx ? ' is-excluded' : '');
          const col = (m.rule.color || '#3b82f6').trim();
          if (!m.limitHit && !isEx) {
            chip.style.background = col;
            chip.style.color = chipLuminance(col) < 0.56 ? '#f8fafc' : '#0f172a';
          }

          const fk = normalizeTextKey(m.rule.name || '');
          const stKind = hhSheetStatusByFilter.get(`${nameKey}|${fk}`) || '';
          if (stKind === 'sent') chip.insertAdjacentHTML('beforeend', CHIP_OK_SVG);
          else if (stKind === 'wait') chip.insertAdjacentHTML('beforeend', CHIP_WAIT_SVG);
          else if (stKind === 'dup') chip.insertAdjacentHTML('beforeend', CHIP_DUP_SVG);
          else if (stKind === 'err') chip.insertAdjacentHTML('beforeend', CHIP_FAIL_SVG);

          const labelSpan = document.createElement('span');
          labelSpan.textContent = String(m.rule.name || 'Фильтр').trim();
          chip.appendChild(labelSpan);



          chip.title = m.limitHit
            ? 'Лимит фильтра исчерпан'
            : (isEx ? 'Исключён (ПКМ — вернуть)' : 'ЛКМ — открыть этот лендинг · ПКМ — исключить для карточки');

          chip.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (m.limitHit) return;
            manualOpenLandingsForCard(card, base, [m.rule]);
          });

          chip.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const curEx = getExcludedSet(card);
            if (curEx.has(m.rule.name)) curEx.delete(m.rule.name);
            else curEx.add(m.rule.name);
            setExcludedSet(card, curEx);
            decorateHhCards();
          });

          bar.appendChild(chip);
        });
      }

      card.appendChild(bar);
    });

    if (namesNeedClean.length) {
      runBatchCleanForVisibleCards(namesNeedClean);
    }
  }

  function refreshHhSheetStatuses() {
    chrome.storage.local.get([
      'activeSourceMode', 'hhParsedResumeIds', 'highlightRules', 'landingSendCounts',
      'geminiEnabled', 'geminiApiKey', 'geminiApiBase', 'geminiModel',
      'dadataEnabled', 'dadataMode', 'dadataKey', 'dadataSecret'
    ], (res) => {
      hhActiveMode = res.activeSourceMode === 'hh' ? 'hh' : 'kuper';
      hhParsedResumeCache = (res.hhParsedResumeIds && typeof res.hhParsedResumeIds === 'object') ? res.hhParsedResumeIds : {};
      hhCachedRules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
      hhCachedCounts = (res.landingSendCounts && typeof res.landingSendCounts === 'object') ? res.landingSendCounts : {};
      hhServiceCfg = {
        geminiEnabled: !!res.geminiEnabled,
        geminiApiKey: res.geminiApiKey || '',
        geminiApiBase: res.geminiApiBase || '',
        geminiModel: res.geminiModel || '',
        dadataEnabled: !!res.dadataEnabled,
        dadataMode: res.dadataMode || 'suggest',
        dadataKey: res.dadataKey || '',
        dadataSecret: res.dadataSecret || ''
      };
      decorateHhCards();
      if (hhActiveMode !== 'hh') return;

      const today = getTodayDateTime().date;
      chrome.runtime.sendMessage({ action: 'fetchSheetCardStatuses', date: today }, (resp) => {
        if (!chrome.runtime.lastError && resp && resp.success && Array.isArray(resp.statuses)) {
          const mapByName = new Map();
          const mapByFilter = new Map();
          resp.statuses.forEach(s => {
            const k1 = normalizeTextKey(s.rawName || '');
            const k2 = normalizeTextKey(s.cleanName || '');
            const fk = normalizeTextKey(s.filterName || '');
            const stStr = String(s.status || '').toLowerCase();
            let kind = 'wait';
            let label = 'В очереди (База данных)';
            if (stStr.includes('отправлен')) { kind = 'sent'; label = 'Отправлено'; }
            else if (stStr.includes('дубл')) { kind = 'dup'; label = 'Дубль'; }
            else if (stStr.includes('ошибк') || stStr.includes('пропущ')) { kind = 'err'; label = s.status + (s.comment ? ': ' + s.comment : ''); }
            if (k1) {
              mapByName.set(k1, { kind, label });
              if (fk) mapByFilter.set(`${k1}|${fk}`, kind);
            }
            if (k2) {
              mapByName.set(k2, { kind, label });
              if (fk) mapByFilter.set(`${k2}|${fk}`, kind);
            }
          });
          hhSheetStatusByName = mapByName;
          hhSheetStatusByFilter = mapByFilter;
        }
        decorateHhCards();
      });
    });
  }

  function saveParsedResumeId(resumeId, status, note) {
    if (!resumeId) return;
    hhParsedResumeCache[resumeId] = { status: status || 'wait', note: note || '', ts: Date.now() };
    const keys = Object.keys(hhParsedResumeCache);
    if (keys.length > 15000) {
      keys.sort((a, b) => (hhParsedResumeCache[a].ts || 0) - (hhParsedResumeCache[b].ts || 0));
      keys.slice(0, keys.length - 12000).forEach(k => delete hhParsedResumeCache[k]);
    }
    chrome.storage.local.set({ hhParsedResumeIds: hhParsedResumeCache });
  }

  function saveSessionState(session) {
    return new Promise(resolve => {
      chrome.storage.local.set({ hhParseSession: session }, () => resolve());
    });
  }

  function clearSessionState() {
    return new Promise(resolve => {
      chrome.storage.local.remove('hhParseSession', () => resolve());
    });
  }

  function sendProgress(session, finished, customText) {
    const elapsed = (session.elapsedMs || 0) + (session.startedAt ? (Date.now() - session.startedAt) : 0);
    const text = customText || `Парсинг hh.ru · Стр. ${session.pageNum || 1} · Спарсено: ${session.exported || 0} · Уже в базе: ${session.dups || 0}`;
    chrome.runtime.sendMessage({
      action: 'updateParseStatus',
      parsing: !finished && !hhParsePaused,
      paused: !!hhParsePaused,
      finishedNaturally: !!finished,
      text: text,
      scanned: session.scanned || 0,
      exported: session.exported || 0,
      skipped: session.dups || 0,
      durationSec: Math.floor(elapsed / 1000)
    }, () => void chrome.runtime.lastError);
  }

  function findNextPageLink() {
    const nextBtn = document.querySelector('a[data-qa="pager-next"]');
    if (!nextBtn) return null;
    if (nextBtn.getAttribute('aria-disabled') === 'true' || nextBtn.classList.contains('disabled')) return null;
    return nextBtn;
  }

  async function preBatchCleanNamesForPage(names, storage) {
    if (!storage.geminiEnabled || !storage.geminiApiKey || !storage.geminiModel) return;
    const unique = Array.from(new Set(names.filter(n => n && !hhNameCache[n] && !isJunkFullName(n))));
    if (!unique.length) return;
    for (let offset = 0; offset < unique.length; offset += 30) {
      if (hhStopRequested || hhParsePaused) break;
      const chunk = unique.slice(offset, offset + 30);
      const aiRes = await new Promise(resolve => {
        chrome.runtime.sendMessage({
          action: 'fetchGeminiBatch',
          names: chunk,
          apiKey: storage.geminiApiKey,
          apiBase: storage.geminiApiBase || '',
          model: storage.geminiModel
        }, resp => {
          if (chrome.runtime.lastError || !resp || !resp.success) resolve(null);
          else resolve(resp);
        });
      });
      const byRaw = {};
      if (aiRes && Array.isArray(aiRes.results)) {
        aiRes.results.forEach(r => { if (r && r.raw) byRaw[r.raw] = r; });
      }
      chunk.forEach(raw => {
        const r = byRaw[raw];
        if (r) {
          const fn = String(r.firstName || '').trim();
          let ln = String(r.lastName || '').trim();
          if (fn && ln && normalizeTextKey(fn) === normalizeTextKey(ln)) ln = '';
          const clean = [fn, ln].filter(Boolean).join(' ').trim() || String(r.cleanName || r.name || '').trim();
          const isValid = r.isValid !== false && !!clean && !isJunkFullName(clean);
          hhNameCache[raw] = { isValid, cleanName: isValid ? clean : '', gender: genderKeyToRu(r.gender) };
        }
      });
    }
  }

  async function runHhParseLoop(existingSession) {
    if (hhParseRunning) return;
    hhParseRunning = true;
    hhParsePaused = false;
    hhStopRequested = false;

    const storage = await new Promise(resolve => {
      chrome.storage.local.get([
        'highlightRules', 'landingSendCounts', 'landingParseCounts', 'landingParseCountsDate', 'tableSettings',
        'geminiEnabled', 'geminiApiKey', 'geminiApiBase', 'geminiModel',
        'dadataEnabled', 'dadataMode', 'dadataKey', 'dadataSecret',
        'hhParsedResumeIds', 'tableLastByRule'
      ], resolve);
    });

    hhParsedResumeCache = (storage.hhParsedResumeIds && typeof storage.hhParsedResumeIds === 'object') ? storage.hhParsedResumeIds : {};
    const counts = storage.landingSendCounts || {};
    const rules = (Array.isArray(storage.highlightRules) ? storage.highlightRules : []).filter(r => {
      if (!r || !r.isActive || r.autoPausedReason) return false;
      const lim = (r.sendLimit == null || r.sendLimit === '') ? null : Number(r.sendLimit);
      if (lim !== null && Number.isFinite(lim) && (Number(counts[r.id]) || 0) >= lim) return false;
      return true;
    });
    const todayKey = getTodayDateTime().date;
    let liveParseCounts = Object.assign({}, (storage.landingParseCounts && typeof storage.landingParseCounts === 'object') ? storage.landingParseCounts : {});
    if (storage.landingParseCountsDate && storage.landingParseCountsDate !== todayKey) {
      liveParseCounts = {};
      chrome.storage.local.set({ landingParseCounts: {}, landingParseCountsDate: todayKey });
    } else if (!storage.landingParseCountsDate) {
      chrome.storage.local.set({ landingParseCountsDate: todayKey });
    }
    const isHhRuleParseLimitHit = (rule) => {
      if (!rule || !rule.id) return false;
      const lim = Number(rule.parseLimit);
      if (!Number.isFinite(lim) || lim <= 0) return false;
      return (Number(liveParseCounts[rule.id]) || 0) >= lim;
    };
    const allHhParseLimitsReached = () => {
      if (!rules.length) return false;
      const allHave = rules.every(r => Number.isFinite(Number(r.parseLimit)) && Number(r.parseLimit) > 0);
      if (!allHave) return false;
      return rules.every(r => (Number(liveParseCounts[r.id]) || 0) >= Number(r.parseLimit));
    };
    const tableCfg = storage.tableSettings || {};
    const tableLastByRule = Object.assign({}, storage.tableLastByRule || {});

    if (!rules.length) {
      hhParseRunning = false;
      await clearSessionState();
      sendProgress({ scanned: 0, exported: 0, dups: 0, pageNum: 1 }, true, 'Нет включённых фильтров для hh.ru');
      return;
    }

    if (!tableCfg.postUrl && !tableCfg.webAppUrl && !tableCfg.scriptUrl) {
      hhParseRunning = false;
      await clearSessionState();
      sendProgress({ scanned: 0, exported: 0, dups: 0, pageNum: 1 }, true, 'Не указана ссылка на скрипт Базы данных для hh.ru');
      return;
    }

    const session = existingSession ? Object.assign({}, existingSession, {
      active: true,
      paused: false,
      startedAt: Date.now()
    }) : {
      active: true,
      paused: false,
      pageNum: 1,
      scanned: 0,
      exported: 0,
      dups: 0,
      elapsedMs: 0,
      startedAt: Date.now()
    };

    await saveSessionState(session);
    sendProgress(session, false);

    if (detectCaptchaOnPage()) {
      session.elapsedMs += Date.now() - session.startedAt;
      session.startedAt = 0;
      session.paused = true;
      hhParseRunning = false;
      hhParsePaused = true;
      await saveSessionState(session);
      chrome.runtime.sendMessage({ action: 'notifyHhCaptcha' }, () => void chrome.runtime.lastError);
      sendProgress(session, false, 'Капча на hh.ru — пройдите проверку и нажмите «Продолжить»');
      return;
    }

    // Буфер пакетной отправки в Google Таблицу (экономит 1.5–2.5с на каждой карточке, не трогая hh.ru)
    let pendingRows = [];
    let pendingMeta = [];
    async function flushPendingSheetBatch() {
      if (!pendingRows.length) return;
      const rowsToSend = pendingRows;
      const metaToApply = pendingMeta;
      pendingRows = [];
      pendingMeta = [];

      const exportResp = await new Promise(resolve => {
        let settled = false;
        const done = (v) => { if (settled) return; settled = true; clearTimeout(guardTimer); resolve(v); };
        const guardTimer = setTimeout(() => done({ success: false, error: 'Таймаут записи в Базу данных' }), 50000);
        chrome.runtime.sendMessage({
          action: 'exportToGoogleSheet',
          rows: rowsToSend
        }, resp => {
          if (chrome.runtime.lastError) done({ success: false, error: chrome.runtime.lastError.message });
          else done(resp || { success: false });
        });
      });

      if (exportResp && exportResp.success) {
        const added = Number(exportResp.added) || 0;
        const skipped = Number(exportResp.skipped) || 0;
        session.exported += added;
        session.dups += skipped;

        let lastSnap = null;
        metaToApply.forEach(m => {
          saveParsedResumeId(m.resumeId, 'wait', 'Добавлено в Базу данных');
          const nameKey = normalizeTextKey(m.rawName);
          m.matchedRules.forEach(r => {
            const fk = normalizeTextKey(r.name || '');
            if (nameKey && fk) hhSheetStatusByFilter.set(`${nameKey}|${fk}`, 'wait');
          });
          if (nameKey) hhSheetStatusByName.set(nameKey, { kind: 'wait', label: 'В очереди (База данных)' });
          lastSnap = {
            name: m.cleanName,
            phone: m.phone,
            role: m.role,
            city: m.city,
            date: m.date,
            time: m.time,
            sentAt: m.time,
            filters: m.matchedRules.map(r => r.name || '')
          };
          m.matchedRules.forEach(r => { if (r.id) tableLastByRule[r.id] = lastSnap; });
        });
        if (added > 0 && lastSnap) {
          chrome.storage.local.set({ tableLastCandidate: lastSnap, tableLastByRule: tableLastByRule });
        }
        decorateHhCards();
      } else {
        const errMsg = (exportResp && exportResp.error) ? exportResp.error : 'Ошибка записи в Базу данных';
        sendProgress(session, false, `Ошибка Базы данных: ${errMsg}`);
      }
      sendProgress(session, false);
    }

    const cards = findResumeCardElements();

    // 1. Пакетно проверяем все новые открытые имена на странице через AI одним запросом (без нагрузки на hh.ru)
    const pageCandidatesToPreClean = [];
    cards.forEach(card => {
      if (!isCardAlreadyOpened(card)) return;
      const base = extractCardBaseData(card);
      if (!base.rawName) return;
      if (base.resumeId && hhParsedResumeCache[base.resumeId]) return;
      pageCandidatesToPreClean.push(base.rawName);
    });
    if (pageCandidatesToPreClean.length) {
      await preBatchCleanNamesForPage(pageCandidatesToPreClean, storage);
      decorateHhCards();
    }

    // Человеческий ритм на hh.ru: пауза 1.5–2.8с между кликами + короткая передышка 4–7с каждые 15–20 раскрытий
    let clicksSinceBreak = 0;
    let nextBreakAt = 15 + Math.floor(Math.random() * 6);

    for (let i = 0; i < cards.length; i++) {
      if (hhStopRequested || hhParsePaused) break;

      if (detectCaptchaOnPage()) {
        await flushPendingSheetBatch();
        session.elapsedMs += Date.now() - session.startedAt;
        session.startedAt = 0;
        session.paused = true;
        hhParseRunning = false;
        hhParsePaused = true;
        await saveSessionState(session);
        chrome.runtime.sendMessage({ action: 'notifyHhCaptcha' }, () => void chrome.runtime.lastError);
        sendProgress(session, false, 'Капча на hh.ru — пройдите проверку и нажмите «Продолжить»');
        return;
      }

      const card = cards[i];
      if (!isCardAlreadyOpened(card)) continue;

      const base = extractCardBaseData(card);
      if (!base.rawName) continue;

      if (base.resumeId && hhParsedResumeCache[base.resumeId]) {
        session.dups += 1;
        sendProgress(session, false);
        continue;
      }

      const preMatched = rules.filter(r => {
        const sets = (Array.isArray(r.sets) && r.sets.length) ? r.sets : [{ genders: r.genders || [], cities: r.cities || [] }];
        const candCityNorm = normalizeTextKey(base.city);
        const candGender = normalizeGenderKey(base.gender);
        return sets.some(set => {
          const genders = (Array.isArray(set.genders) ? set.genders : []).map(normalizeGenderKey).filter(Boolean);
          if (genders.length && candGender && !genders.includes(candGender)) return false;
          const rawCities = Array.isArray(set.cities) ? set.cities : String(set.cities || '').split('\n');
          const cities = rawCities.map(c => String(c || '').trim()).filter(Boolean);
          if (cities.length) {
            if (!candCityNorm) return false;
            return cities.some(line => {
              const cleaned = String(line).replace(/!\d*\s*$/, '').trim();
              const parts = cleaned.split('=').map(p => normalizeTextKey(p.trim())).filter(Boolean);
              return parts.some(p => candCityNorm.includes(p) || p.includes(candCityNorm));
            });
          }
          return true;
        });
      });

      if (!preMatched.length) continue;

      session.scanned += 1;
      sendProgress(session, false);

      const nameRes = await validateAndCleanName(base.rawName, base.gender, storage);
      if (hhStopRequested || hhParsePaused) break;
      if (!nameRes.isValid || !nameRes.cleanName) {
        saveParsedResumeId(base.resumeId, 'err', 'Отсеяно проверкой ФИО');
        decorateHhCards();
        continue;
      }

      const excluded = getExcludedSet(card);
      const finalMatched = rules.filter(r => !excluded.has(r.name) && !isHhRuleParseLimitHit(r) && candidateMatchesHhRule(r, {
        cleanName: nameRes.cleanName,
        city: base.city,
        gender: nameRes.gender || base.gender,
        counts: counts
      }));
      if (!finalMatched.length) continue;

      const revealedPhone = await revealCardPhone(card);
      if (revealedPhone === '__CAPTCHA__') {
        await flushPendingSheetBatch();
        session.elapsedMs += Date.now() - session.startedAt;
        session.startedAt = 0;
        session.paused = true;
        hhParseRunning = false;
        hhParsePaused = true;
        await saveSessionState(session);
        chrome.runtime.sendMessage({ action: 'notifyHhCaptcha' }, () => void chrome.runtime.lastError);
        sendProgress(session, false, 'Капча на hh.ru — пройдите проверку и нажмите «Продолжить»');
        return;
      }
      if (hhStopRequested || hhParsePaused) break;

      if (!revealedPhone) {
        await randomPause(1200, 2000);
        continue;
      }

      const nowDt = getTodayDateTime();
      const rowsForCard = finalMatched.map(rule => ({
        rawName: base.rawName,
        cleanName: nameRes.cleanName,
        gender: nameRes.gender || base.gender || 'М',
        phone: revealedPhone,
        city: base.city,
        role: getRuleOverrideRoleRu(rule, base.role),
        filterName: String(rule.name || '').trim(),
        crmDate: nowDt.date,
        crmTime: nowDt.time
      }));

      let parseDirty = false;
      finalMatched.forEach(r => {
        if (r && r.id) {
          liveParseCounts[r.id] = (Number(liveParseCounts[r.id]) || 0) + 1;
          parseDirty = true;
        }
      });
      if (parseDirty) {
        chrome.storage.local.set({ landingParseCounts: Object.assign({}, liveParseCounts), landingParseCountsDate: todayKey });
      }
      pendingRows.push(...rowsForCard);
      pendingMeta.push({
        resumeId: base.resumeId,
        rawName: base.rawName,
        cleanName: nameRes.cleanName,
        phone: revealedPhone,
        role: rowsForCard[0].role,
        city: base.city,
        date: nowDt.date,
        time: nowDt.time,
        matchedRules: finalMatched
      });

      // Отправляем пачкой каждые 12 строк (пока hh.ru отдыхает)
      if (pendingRows.length >= 12) {
        await flushPendingSheetBatch();
      } else {
        sendProgress(session, false);
      }
      if (allHhParseLimitsReached()) {
        break;
      }

      clicksSinceBreak += 1;
      if (clicksSinceBreak >= nextBreakAt) {
        clicksSinceBreak = 0;
        nextBreakAt = 15 + Math.floor(Math.random() * 6);
        await randomPause(4000, 7000);
      } else {
        await randomPause(1500, 2800);
      }
    }

    // Гарантированный сброс остатка пачки в Google Таблицу
    await flushPendingSheetBatch();

    if (hhStopRequested) {
      hhParseRunning = false;
      await clearSessionState();
      return;
    }

    if (hhParsePaused) {
      session.elapsedMs += Date.now() - session.startedAt;
      session.startedAt = 0;
      session.paused = true;
      hhParseRunning = false;
      await saveSessionState(session);
      return;
    }

    if (allHhParseLimitsReached()) {
      hhParseRunning = false;
      await clearSessionState();
      sendProgress(session, true, `Парсинг hh.ru завершён (лимиты парсинга достигнуты) · Спарсено: ${session.exported || 0} · Уже в базе: ${session.dups || 0}`);
      return;
    }

    const nextLink = findNextPageLink();
    if (nextLink) {
      session.elapsedMs += Date.now() - session.startedAt;
      session.startedAt = 0;
      session.pageNum = (session.pageNum || 1) + 1;
      await saveSessionState(session);
      sendProgress(session, false, `Переход на страницу ${session.pageNum} hh.ru…`);
      await randomPause(2000, 3500);
      if (hhStopRequested || hhParsePaused) {
        hhParseRunning = false;
        return;
      }
      hhParseRunning = false;
      nextLink.click();
      return;
    }

    hhParseRunning = false;
    await clearSessionState();
    sendProgress(session, true);
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.action) return;
    if (message.action === 'startCrmParsing') {
      hhStopRequested = false;
      hhParsePaused = false;
      clearSessionState().then(() => runHhParseLoop(null));
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'resumeCrmParsing') {
      hhStopRequested = false;
      hhParsePaused = false;
      chrome.storage.local.get(['hhParseSession'], (res) => {
        runHhParseLoop(res.hhParseSession || null);
      });
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'pauseCrmParsing') {
      hhParsePaused = true;
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'stopCrmParsing') {
      hhStopRequested = true;
      hhParsePaused = false;
      clearSessionState();
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'refreshHhDecorations') {
      refreshHhSheetStatuses();
      sendResponse({ ok: true });
      return true;
    }
  });

  function bootHhPage() {
    refreshHhSheetStatuses();
    chrome.storage.local.get(['hhParseSession', 'activeSourceMode'], (res) => {
      if (res.activeSourceMode !== 'hh') return;
      const sess = res.hhParseSession;
      if (sess && sess.active && !sess.paused) {
        setTimeout(() => runHhParseLoop(sess), 1200);
      }
    });
  }

  let decoTimer = null;
  const obs = new MutationObserver(() => {
    if (hhActiveMode !== 'hh') return;
    clearTimeout(decoTimer);
    decoTimer = setTimeout(decorateHhCards, 500);
  });
  if (document.body) {
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('pagehide', () => {
      clearTimeout(decoTimer);
      obs.disconnect();
    }, { once: true });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.activeSourceMode || changes.hhParsedResumeIds || changes.highlightRules || changes.landingSendCounts || changes.geminiEnabled || changes.geminiModel)) {
      refreshHhSheetStatuses();
    }
  });

  bootHhPage();
})();
