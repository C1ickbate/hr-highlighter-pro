function fetchWithTimeout(url, options, timeoutMs) {
  const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : 30000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const opts = Object.assign({}, options || {}, { signal: ctrl.signal });
  return fetch(url, opts).finally(() => clearTimeout(timer));
}

const IS_ANDROID_BROWSER = /Android/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
const HAS_DESKTOP_WINDOWS = !IS_ANDROID_BROWSER && typeof chrome !== 'undefined' && !!chrome.windows && typeof chrome.windows.create === 'function';

function safeCreateTab(opts, cb) {
  const cleanOpts = Object.assign({}, opts);
  if (cleanOpts.windowId == null || cleanOpts.windowId < 0 || !HAS_DESKTOP_WINDOWS) {
    delete cleanOpts.windowId;
  }
  chrome.tabs.create(cleanOpts, (tab) => {
    if (chrome.runtime.lastError && cleanOpts.windowId !== undefined) {
      const retryOpts = Object.assign({}, cleanOpts);
      delete retryOpts.windowId;
      chrome.tabs.create(retryOpts, (tab2) => {
        void chrome.runtime.lastError;
        if (typeof cb === 'function') cb(tab2 || null);
      });
      return;
    }
    if (IS_ANDROID_BROWSER && cleanOpts.active === true && tab && tab.id != null) {
      chrome.tabs.update(tab.id, { active: true }, () => {
        void chrome.runtime.lastError;
        if (typeof cb === 'function') cb(tab);
      });
      return;
    }
    if (typeof cb === 'function') cb(tab || null);
  });
}

// URL Google Apps Script задаётся в настройках («База данных») у каждого пользователя свой
const GOOGLE_SHEET_URL = '';

async function fetchSheetWithRetry(url, payload, maxAttempts) {
  const attempts = Math.max(1, Number(maxAttempts) || 3);
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const resp = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify(payload || {})
      }, 35000);
      if ((resp.status >= 500 || resp.status === 429) && attempt < attempts) {
        lastErr = new Error('HTTP ' + resp.status);
        await new Promise(r => setTimeout(r, attempt * 1500));
        continue;
      }
      return resp;
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) {
        await new Promise(r => setTimeout(r, attempt * 1500));
      }
    }
  }
  throw lastErr || new Error('Failed to fetch');
}

// Базовый адрес Gemini API по умолчанию (можно переопределить прокси-адресом в настройках)
const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com';

// Системная инструкция для очистки/нормализации ФИО и определения пола
const GEMINI_SYSTEM_PROMPT = `Ты строгий валидатор и нормализатор ФИО кандидатов на работу (Россия, СНГ).
На вход поступает массив грязных строк из CRM (могут содержать отчества, города, телефоны, роли, названия компаний, возраст, статусы, опечатки, транслит, эмодзи).
Для КАЖДОЙ строки массива верни ровно один объект в том же порядке:
1. "raw" — исходная строка без изменений.
2. УДАЛИ весь мусор: отчество (оставляй строго Имя и Фамилию, отчество выкидывай полностью!), города (Москва, Мск, СПб, Казань, Уфа и др.), роли и бренды (авто, вело, пеший, курьер, сборщик, доставка, яндекс, еда, лавка, купер, озон, вкусвилл, самокат, магнит, пятерочка), статусы и пометки (самозанятый, сз, ип, рф, рб, кз, узб, тадж, кирг, подработка, 18+, срочно, тест, дубль, недозвон, отказ, перезвонить), цифры, даты, телефоны, скобки, эмодзи, дубли слов.
3. Приведи Имя и Фамилию к паспортному виду: первая буква заглавная, остальные строчные, исправь очевидные опечатки и транслит на кириллицу (например "Bushmelev Eduard" -> "Эдуард" и "Бушмелев").
4. "firstName" — только Имя (без отчества). "lastName" — только Фамилия (если фамилии нет или осталась 1 буква — "").
5. НИКОГДА не принимай за имя/фамилию профессии, города, ники или заглушки ("Курьер", "Авто", "Доставка", "Аноним", "User", "Тест", "Аааа"). Если настоящего имени нет — "isValid": false, "firstName": "", "lastName": "".
6. Одиночные буквы/инициалы ("Иван С", "А.", "М") отрезай полностью (""). Если имя и фамилия совпадают ("Илья Илья", "Анна Анна") — оставь только firstName ("Илья"), lastName: "", isValid: false.
7. "gender" — строго "M" или "F" по имени и окончанию фамилии (-ов/-ев/-ин/-ский = "M", -ова/-ева/-ина/-ская = "F").
8. "isValid" — true только если есть И полноценное Имя (>= 2 букв), И полноценная Фамилия (>= 2 букв).

Примеры:
- "Иванов Иван Иванович" -> {"raw":"Иванов Иван Иванович","isValid":true,"firstName":"Иван","lastName":"Иванов","gender":"M"}
- "Bushmelev Eduard авто мск" -> {"raw":"Bushmelev Eduard авто мск","isValid":true,"firstName":"Эдуард","lastName":"Бушмелев","gender":"M"}
- "Анна К. пеший курьер" -> {"raw":"Анна К. пеший курьер","isValid":false,"firstName":"Анна","lastName":"","gender":"F"}
- "Доставка Москва 25 лет" -> {"raw":"Доставка Москва 25 лет","isValid":false,"firstName":"","lastName":"","gender":"M"}
- "тест тест" -> {"raw":"тест тест","isValid":false,"firstName":"","lastName":"","gender":"M"}

Верни ТОЛЬКО валидный JSON-массив без пояснений.`;

function isOpenAICompatible(apiBase, apiKey) {
  const base = (apiBase && apiBase.trim()) ? apiBase.trim().toLowerCase() : '';
  const key = (apiKey && apiKey.trim()) ? apiKey.trim() : '';
  if (key.startsWith('sk-')) return true;
  if (base && !base.includes('googleapis.com') && (base.endsWith('/v1') || base.includes('/v1/'))) return true;
  return false;
}

function buildOpenAIBase(apiBase) {
  let base = (apiBase && apiBase.trim()) ? apiBase.trim().replace(/\/+$/, '') : '';
  if (!base.endsWith('/v1')) base += '/v1';
  return base;
}

function parseGeminiJsonArray(rawText) {
  let cleaned = (rawText || '').trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    cleaned = cleaned.slice(firstBracket, lastBracket + 1);
  }
  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) throw new Error('Некорректный формат ответа Gemini');
  return parsed.map(item => {
    if (!item || typeof item !== 'object') return item;
    const cleanWord = (w) => String(w || '').replace(/[0-9()\[\]{}<>.,!?@#$%^&*_+=~`"';:/\\]+/g, ' ').trim().split(/\s+/).filter(t => t.replace(/[^a-zA-Zа-яА-ЯёЁ-]/g, '').length >= 2).join(' ');
    const fn = cleanWord(item.firstName);
    let ln = cleanWord(item.lastName);
    if (fn && ln && fn.toLowerCase().replace(/ё/g, 'е') === ln.toLowerCase().replace(/ё/g, 'е')) {
      ln = '';
    }
    const valid = Boolean(item.isValid && fn.length >= 2 && ln.length >= 2);
    return Object.assign({}, item, { firstName: fn, lastName: ln, isValid: valid });
  });
}

function buildGeminiUrl(apiBase, model, apiKey, method) {
  const base = (apiBase && apiBase.trim()) ? apiBase.trim().replace(/\/+$/, '') : GEMINI_DEFAULT_BASE;
  return `${base}/v1beta/models/${encodeURIComponent(model)}:${method}?key=${encodeURIComponent(apiKey)}`;
}

function buildGeminiModelsUrl(apiBase, apiKey) {
  const base = (apiBase && apiBase.trim()) ? apiBase.trim().replace(/\/+$/, '') : GEMINI_DEFAULT_BASE;
  return `${base}/v1beta/models?key=${encodeURIComponent(apiKey)}`;
}

// Сейф для хранения макросов с жесткой привязкой к ID вкладки
const pendingMacros = {};
const landingWaiters = {};
let landingWindowChain = Promise.resolve();

const OPTIONS_PANEL_CONTENT = { width: 480, height: 600 };
let optionsPanelLock = null;
const landingQueueByTab = {};
let dadataBadge = { text: '', color: '#F57C00' };

// Состояние двухэтапного конвейера (Этап 1: Парсинг CRM, Этап 2: Автоотправка из Таблицы)
function todayRuDateKey() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;
}

function ensureDailySendCountsFresh(callback) {
  chrome.storage.local.get(['landingSendCounts'], (res) => {
    const sendOut = (res && res.landingSendCounts) || {};
    if (callback) callback(sendOut);
  });
}

ensureDailySendCountsFresh();
if (chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => ensureDailySendCountsFresh());
}

let pipelineState = {
  parsing: false,
  parsePaused: false,
  autoDispatchAfterParse: false,
  parseStatusText: '',
  dispatching: false,
  paused: false,
  pausedCount: 0,
  dispatchStatusText: '',
  ruleForecast: {}
};
let dispatchExhaustedAvailableByRule = {};
let postParseRuleForecast = {};
let sheetDispatchQueue = [];
let sheetDispatchActive = 0;
let sheetDispatchConcurrency = 1;
let sheetDispatchWindows = 1;
let parseActiveElapsedMs = 0;
let parseLastResumeMs = 0;
let parseScannedCount = 0;
let parseExportedCount = 0;
let parseSkippedCount = 0;
let parseLiveTotalCount = 0;
let dispatchRunStartMs = 0;
let dispatchActiveElapsedMs = 0;
let dispatchLastResumeMs = 0;
let dispatchStartedAtStr = '';
let dispatchAvgSecPerItem = 14;
let dispatchLandingDoneCount = 0;
let sessionCityFailCounts = {}; // "ruleId::normCityToPass" -> count
let sessionRuleConsecErrors = {}; // ruleId -> consecutive error count in current dispatch run
let sessionRuleCityConsecErrors = {}; // "ruleId::normCity" -> consecutive error count in current dispatch run
let sessionRuleSentCounts = {}; // ruleId -> sent count in current dispatch run
let sessionRuleIssueCounts = {}; // ruleId -> dup + err count in current dispatch run

function isCityPausedInRuleBg(rule, rawCity, passedCity) {
  if (!rule || !Array.isArray(rule.pausedCities) || !rule.pausedCities.length) return null;
  const nRaw = normalizeFioKey(rawCity || '');
  const nPass = normalizeFioKey(passedCity || '');
  if (!nRaw && !nPass) return null;
  return rule.pausedCities.find((pc) => {
    const n = pc && (pc.norm || normalizeFioKey(pc.city || ''));
    if (!n) return false;
    return (nRaw && n === nRaw) || (nPass && n === nPass);
  }) || null;
}

function countOtherActiveCitiesInRule(rule, excludeNormCity) {
  if (!rule) return 0;
  const sets = (Array.isArray(rule.sets) && rule.sets.length)
    ? rule.sets
    : [{ cities: rule.cities || [] }];
  const pausedSet = new Set(
    (Array.isArray(rule.pausedCities) ? rule.pausedCities : [])
      .map((pc) => pc && (pc.norm || normalizeFioKey(pc.city || '')))
      .filter(Boolean)
  );
  if (excludeNormCity) pausedSet.add(excludeNormCity);
  const distinctOthers = new Set();
  sets.forEach((set) => {
    const raw = Array.isArray(set && set.cities) ? set.cities : String((set && set.cities) || '').split('\n');
    raw.map((c) => String(c || '').trim()).filter(Boolean).forEach((line) => {
      const cleaned = line.replace(/!\d*\s*$/, '').trim();
      const parts = cleaned.split('=').map((p) => normalizeFioKey(p.trim())).filter(Boolean);
      if (parts.length && !parts.some((p) => pausedSet.has(p))) {
        distinctOthers.add(parts[0]);
      }
    });
  });
  return distinctOthers.size;
}

function persistPausedCityToRule(ruleId, cityLabel, normCity, reason) {
  if (!ruleId || !normCity) return;
  const cleanLabel = String(cityLabel || normCity).trim();
  const entry = { city: cleanLabel, norm: normCity, reason: String(reason || 'Ошибки отправки'), pausedAt: Date.now() };
  if (Array.isArray(cachedRulesForProgress)) {
    cachedRulesForProgress = cachedRulesForProgress.map((r) => {
      if (!r || r.id !== ruleId) return r;
      const cur = Array.isArray(r.pausedCities) ? r.pausedCities.slice() : [];
      if (!cur.some((pc) => pc && (pc.norm || normalizeFioKey(pc.city || '')) === normCity)) {
        cur.push(entry);
      }
      return Object.assign({}, r, { pausedCities: cur });
    });
  }
  chrome.storage.local.get(['highlightRules'], (rSt) => {
    const list = Array.isArray(rSt.highlightRules) ? rSt.highlightRules : [];
    const updated = list.map((r) => {
      if (!r || r.id !== ruleId) return r;
      const cur = Array.isArray(r.pausedCities) ? r.pausedCities.slice() : [];
      if (!cur.some((pc) => pc && (pc.norm || normalizeFioKey(pc.city || '')) === normCity)) {
        cur.push(entry);
      }
      return Object.assign({}, r, { pausedCities: cur });
    });
    chrome.storage.local.set({ highlightRules: updated });
  });
}

function recordRuleDispatchOutcome(ruleId, ruleName, kind, isCountableError, cityLabel) {
  if (!ruleId) return;
  const normCity = normalizeFioKey(cityLabel || '');
  const cityKey = normCity ? (ruleId + '::' + normCity) : '';

  chrome.storage.local.get(['dailyRuleStats'], (st) => {
    const map = Object.assign({}, (st && st.dailyRuleStats) || {});
    const cur = Object.assign({ name: ruleName || '', sent: 0, dup: 0, err: 0 }, map[ruleId] || {});
    if (ruleName) cur.name = ruleName;
    if (kind === 'ok') cur.sent = (Number(cur.sent) || 0) + 1;
    else if (kind === 'dup') cur.dup = (Number(cur.dup) || 0) + 1;
    else if (kind === 'err') cur.err = (Number(cur.err) || 0) + 1;
    map[ruleId] = cur;
    chrome.storage.local.set({ dailyRuleStats: map });
  });

  if (kind === 'ok') {
    sessionRuleConsecErrors[ruleId] = 0;
    if (cityKey) sessionRuleCityConsecErrors[cityKey] = 0;
    sessionRuleSentCounts[ruleId] = (Number(sessionRuleSentCounts[ruleId]) || 0) + 1;
    return;
  }
  if (kind === 'dup' || kind === 'err') {
    sessionRuleIssueCounts[ruleId] = (Number(sessionRuleIssueCounts[ruleId]) || 0) + 1;
  }
  if (kind === 'err' && isCountableError) {
    sessionRuleConsecErrors[ruleId] = (sessionRuleConsecErrors[ruleId] || 0) + 1;
    if (cityKey) {
      sessionRuleCityConsecErrors[cityKey] = (sessionRuleCityConsecErrors[cityKey] || 0) + 1;
    }

    const ruleObj = (cachedRulesForProgress || []).find((r) => r && r.id === ruleId) || null;
    if (cityKey && sessionRuleCityConsecErrors[cityKey] >= 4 && countOtherActiveCitiesInRule(ruleObj, normCity) >= 1) {
      sessionRuleCityConsecErrors[cityKey] = 0;
      sessionRuleConsecErrors[ruleId] = 0;
      if (!sessionDeadCities[cityKey]) {
        sessionDeadCities[cityKey] = {
          ruleName: ruleName || 'Фильтр',
          cityToPass: String(cityLabel || normCity).trim(),
          skipped: 0,
          altFilters: new Set()
        };
      }
      persistPausedCityToRule(ruleId, cityLabel, normCity, '4 ошибки подряд');
      recordNotificationEvent(
        'Город поставлен на паузу',
        `«${ruleName || 'Фильтр'}» — ${String(cityLabel || normCity).trim()}: 4 ошибки подряд. Остальные города фильтра продолжают работу.`,
        'warn',
        true,
        'auto_pause_city_' + cityKey
      );
      return;
    }

    if (sessionRuleConsecErrors[ruleId] >= 4) {
      sessionRuleConsecErrors[ruleId] = 0;
      const beforeLen = sheetDispatchQueue.length;
      sheetDispatchQueue = sheetDispatchQueue.filter((q) => !q || q._ruleId !== ruleId);
      const removedCnt = beforeLen - sheetDispatchQueue.length;
      chrome.storage.local.get(['highlightRules'], (rSt) => {
        const list = Array.isArray(rSt.highlightRules) ? rSt.highlightRules : [];
        const updated = list.map((r) => (r && r.id === ruleId) ? Object.assign({}, r, { isActive: true, autoPausedReason: '4 ошибки подряд', autoPausedAt: Date.now() }) : r);
        chrome.storage.local.set({ highlightRules: updated });
      });
      recordNotificationEvent(
        'Фильтр поставлен на паузу',
        `«${ruleName || 'Фильтр'}» приостановлен: 4 ошибки подряд на лендинге${removedCnt ? ' (снято из очереди: ' + removedCnt + ')' : ''}. Остальные фильтры продолжают работу.`,
        'warn',
        true,
        'auto_pause_rule_' + ruleId
      );
    }
  }
}
let sessionDeadCities = {};     // "ruleId::normCityToPass" -> { ruleName, cityToPass, rawCities: Set, skipped: 0, altFilters: Set }
let storedDeadCitiesToday = {}; // оставляем пустым между прогонами (блок только внутри текущей сессии)
chrome.storage.local.remove('deadCitiesToday');
let cachedRulesForProgress = [];
let cachedSendCountsForProgress = {};
chrome.storage.local.get(['landingSendCounts'], (r) => {
  if (r && r.landingSendCounts && typeof r.landingSendCounts === 'object') {
    cachedSendCountsForProgress = Object.assign({}, r.landingSendCounts);
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  let needRecompute = false;
  if (changes.landingSendCounts) {
    const nextCounts = Object.assign({}, changes.landingSendCounts.newValue || {});
    cachedSendCountsForProgress = nextCounts;
    parseForecastCountsCache = nextCounts;
    needRecompute = true;
  }
  if (changes.highlightRules) {
    const nextRules = Array.isArray(changes.highlightRules.newValue) ? changes.highlightRules.newValue : [];
    cachedRulesForProgress = nextRules;
    parseForecastRulesCache = nextRules;
    needRecompute = true;
  }
  if (needRecompute) {
    if (pipelineState.dispatching || (pipelineState.paused && sheetDispatchQueue.length > 0)) {
      broadcastPipelineState({});
    } else if (parseBaseQueueSnapshot && parseBaseQueueSnapshot.loaded) {
      recomputeLiveParseDispatchAvailable(parseForecastRulesCache, parseForecastCountsCache);
      broadcastPipelineState({});
    }
  }
});
const ruleRateTimestamps = {}; // ruleId -> [timestamps in ms]
const inFlightByRule = {};     // ruleId -> count of currently active landing tabs
const pendingCountDeltaByRule = {}; // ruleId -> counts earned but not yet flushed to storage
let sendCountWriteChain = Promise.resolve();
let pendingSheetStatusUpdates = [];
let failedSheetStatusUpdates = [];

let failedStatusRetryTimer = null;
function scheduleFailedStatusAutoRetry() {
  if (failedStatusRetryTimer) return;
  if (failedSheetStatusUpdates.length === 0) return;
  failedStatusRetryTimer = setTimeout(() => {
    failedStatusRetryTimer = null;
    if (failedSheetStatusUpdates.length > 0 && !statusFlushInFlight) {
      pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
      persistFailedStatuses();
      flushPendingSheetStatuses();
    } else if (failedSheetStatusUpdates.length > 0) {
      scheduleFailedStatusAutoRetry();
    }
  }, 35000);
}
function persistFailedStatuses() {
  chrome.storage.local.set({ persistedFailedStatuses: failedSheetStatusUpdates.slice(0, 500) });
  applyActionBadge();
  if (failedSheetStatusUpdates.length > 0) {
    scheduleFailedStatusAutoRetry();
  } else if (failedStatusRetryTimer) {
    clearTimeout(failedStatusRetryTimer);
    failedStatusRetryTimer = null;
  }
}

function persistPendingStatuses() {
  try {
    chrome.storage.local.set({ persistedPendingStatuses: pendingSheetStatusUpdates.slice(0, 500) });
  } catch (_) {}
}

chrome.storage.local.get(['persistedFailedStatuses', 'persistedPendingStatuses'], (r) => {
  const savedFailed = Array.isArray(r && r.persistedFailedStatuses) ? r.persistedFailedStatuses : [];
  const savedPending = Array.isArray(r && r.persistedPendingStatuses) ? r.persistedPendingStatuses : [];
  if (savedPending.length > 0) {
    pendingSheetStatusUpdates = coalesceStatusUpdates(pendingSheetStatusUpdates.concat(savedPending));
  }
  if (savedFailed.length > 0) {
    failedSheetStatusUpdates = coalesceStatusUpdates(failedSheetStatusUpdates.concat(savedFailed));
  }
  if (savedFailed.length > 0 || savedPending.length > 0) {
    setTimeout(() => {
      if (failedSheetStatusUpdates.length > 0 && !statusFlushInFlight) {
        pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
        persistFailedStatuses();
      }
      if (pendingSheetStatusUpdates.length > 0 && !statusFlushInFlight) {
        flushPendingSheetStatuses();
      }
    }, 3500);
  }
});
let sheetStatusFlushTimer = null;
let statusFlushChain = Promise.resolve();
let statusFlushInFlight = false;
let dispatchStatusSyncFailed = false;
let isFinishingDispatch = false;
let isPumpingDispatch = false;
let pumpDispatchQueued = false;
let dispatchKeepAliveTimer = null;

function syncDispatchKeepAlive(active) {
  if (active) {
    if (chrome.alarms) {
      try { chrome.alarms.create('hr_dispatch_keepalive', { periodInMinutes: 0.5 }); } catch (_) {}
    }
    if (!dispatchKeepAliveTimer) {
      dispatchKeepAliveTimer = setInterval(() => {
        if (!pipelineState.dispatching) {
          clearInterval(dispatchKeepAliveTimer);
          dispatchKeepAliveTimer = null;
          if (chrome.alarms) {
            try { chrome.alarms.clear('hr_dispatch_keepalive'); } catch (_) {}
          }
          return;
        }
        try { chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError); } catch (_) {}
      }, 20000);
    }
  } else {
    if (chrome.alarms) {
      try { chrome.alarms.clear('hr_dispatch_keepalive'); } catch (_) {}
    }
    if (dispatchKeepAliveTimer) {
      clearInterval(dispatchKeepAliveTimer);
      dispatchKeepAliveTimer = null;
    }
  }
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm || alarm.name !== 'hr_dispatch_keepalive') return;
    try { chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError); } catch (_) {}
    if (pipelineState.dispatching || (pipelineState.paused && sheetDispatchQueue.length > 0)) {
      persistDispatchCheckpointNow();
    }
    if (pipelineState.dispatching && sheetDispatchQueue.length > 0 && sheetDispatchActive === 0 && !isPumpingDispatch) {
      pumpSheetDispatch();
    }
    if (failedSheetStatusUpdates.length > 0 && !statusFlushInFlight) {
      pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
      persistFailedStatuses();
      flushPendingSheetStatuses();
    } else if (pendingSheetStatusUpdates.length > 0 && !statusFlushInFlight) {
      flushPendingSheetStatuses();
    }
  });
}

function formatDurationRu(totalSec) {
  const s = Math.max(0, Math.round(Number(totalSec) || 0));
  if (s < 60) return `${s}с`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}м ${rem}с` : `${m}м`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}ч ${rm}м`;
}

function todayRuStrBg() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function nowTimeStrBg() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDispatchElapsedSec() {
  const running = dispatchLastResumeMs > 0 ? (Date.now() - dispatchLastResumeMs) : 0;
  return Math.max(0, (dispatchActiveElapsedMs + running) / 1000);
}

function recordRunHistoryEntry(entry) {
  chrome.storage.local.get(['runHistoryLog', 'tableSettings'], (res) => {
    const log = Array.isArray(res.runHistoryLog) ? res.runHistoryLog : [];
    log.unshift(entry);
    chrome.storage.local.set({ runHistoryLog: log.slice(0, 20) });

    const cfg = res.tableSettings || {};
    const targetUrl = getSheetTargetUrl(cfg);
    const spreadsheetUrl = getSpreadsheetUrl(cfg);
    if (targetUrl) {
      fetchWithTimeout(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify(Object.assign({ action: 'appendRunLog', sheetUrl: spreadsheetUrl }, entry))
      }, 15000).catch(() => {});
    }
  });
}
const ruleRateInflight = {}; // ruleId -> count of currently open tabs
const ruleRateTimers = {};

async function sendExternalAlertWithConfig(cfg, title, message, priority) {
  if (!cfg || !cfg.enabled) return { success: false, skipped: true };
  const channel = String(cfg.channel || 'ntfy').toLowerCase();
  const text = [String(title || '').trim(), String(message || '').trim()].filter(Boolean).join('\n').slice(0, 1200);
  if (!text) return { success: false, error: 'Пустое сообщение' };
  const isHigh = priority === 'high';

  try {
    if (channel === 'ntfy') {
      const topic = String(cfg.ntfyTopic || '').trim().replace(/^https?:\/\/ntfy\.sh\//i, '').replace(/^\/+/, '');
      if (!topic) return { success: false, error: 'Не указан канал ntfy' };
      const resp = await fetchWithTimeout('https://ntfy.sh/' + encodeURIComponent(topic), {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Priority': isHigh ? '4' : '3'
        },
        body: text
      }, 15000);
      if (!resp.ok) return { success: false, error: 'ntfy HTTP ' + resp.status };
      return { success: true };
    }
    if (channel === 'telegram') {
      const token = String(cfg.tgToken || '').trim();
      const chatId = String(cfg.tgChatId || '').trim();
      if (!token || !chatId) return { success: false, error: 'Заполните токен бота и Chat ID' };
      const resp = await fetchWithTimeout(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: text })
      }, 15000);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.ok === false) return { success: false, error: data.description || ('Telegram HTTP ' + resp.status) };
      return { success: true };
    }
    if (channel === 'max') {
      const token = String(cfg.maxToken || '').trim();
      const target = String(cfg.maxTarget || '').trim();
      const targetType = cfg.maxTargetType === 'user_id' ? 'user_id' : 'chat_id';
      if (!token || !target) return { success: false, error: 'Заполните токен бота и ID получателя MAX' };
      const url = `https://platform-api2.max.ru/messages?${targetType}=${encodeURIComponent(target)}`;
      const resp = await fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Authorization': token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ text: text })
      }, 15000);
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        return { success: false, error: 'MAX HTTP ' + resp.status + (errBody ? ': ' + errBody.slice(0, 120) : '') };
      }
      return { success: true };
    }
    return { success: false, error: 'Неизвестный канал уведомлений' };
  } catch (err) {
    return { success: false, error: (err && err.name === 'AbortError') ? 'Таймаут соединения (15с)' : String((err && err.message) || err) };
  }
}

function sendExternalAlert(title, message, priority) {
  try {
    chrome.storage.local.get(['pushAlertSettings'], (res) => {
      const cfg = res && res.pushAlertSettings;
      if (!cfg || !cfg.enabled) return;
      sendExternalAlertWithConfig(cfg, title, message, priority).catch(() => {});
    });
  } catch (_) {}
}

let dispatchCheckpointTimer = null;
function persistDispatchCheckpointNow() {
  if (!pipelineState.dispatching && !(pipelineState.paused && sheetDispatchQueue.length > 0)) return;
  try {
    chrome.storage.local.set({
      persistedDispatchQueue: Array.isArray(sheetDispatchQueue) ? sheetDispatchQueue.slice() : [],
      persistedDispatchStats: Object.assign({}, dispatchStats),
      persistedDispatchConcurrency: Number(sheetDispatchConcurrency) || 1,
      persistedDispatchWindows: Number(sheetDispatchWindows) || 1,
      persistedDispatchSavedAt: Date.now()
    }, () => void chrome.runtime.lastError);
  } catch (_) {}
}
function scheduleDispatchCheckpoint() {
  if (dispatchCheckpointTimer) return;
  dispatchCheckpointTimer = setTimeout(() => {
    dispatchCheckpointTimer = null;
    persistDispatchCheckpointNow();
  }, 800);
}

let analyticsWriteChain = Promise.resolve();
function recordDispatchAnalyticsBatch(updates) {
  if (!Array.isArray(updates) || !updates.length) return;
  const items = [];
  for (let i = 0; i < updates.length; i++) {
    const u = updates[i];
    if (!u) continue;
    const st = String(u.status || '').trim().toLowerCase();
    const cmt = String(u.comment || '').trim().toLowerCase();
    let bucket = '';
    if (st === 'отправлено') bucket = 'sent';
    else if (st === 'дубль') bucket = 'dup';
    else if (st === 'нет города' || (st === 'ошибка' && cmt.includes('нет города'))) bucket = 'noCity';
    else if (st === 'ошибка') bucket = 'err';
    if (!bucket) continue;
    const filterName = String(u.filterName || 'Без фильтра').trim() || 'Без фильтра';
    const cityName = String(u.city || u.cityToPass || '').trim() || 'Не указан';
    items.push({ filterName, cityName, bucket });
  }
  if (!items.length) return;

  const dayKey = todayRuStrBg();
  const job = () => new Promise((resolve) => {
    chrome.storage.local.get(['dispatchAnalyticsByDay'], (res) => {
      const store = (res && res.dispatchAnalyticsByDay && typeof res.dispatchAnalyticsByDay === 'object')
        ? Object.assign({}, res.dispatchAnalyticsByDay)
        : {};
      if (!store[dayKey] || typeof store[dayKey] !== 'object') {
        store[dayKey] = { filters: {}, cities: {}, cityFilters: {}, ts: Date.now() };
      }
      const day = store[dayKey];
      if (!day.filters) day.filters = {};
      if (!day.cities) day.cities = {};
      if (!day.cityFilters) day.cityFilters = {};
      day.ts = Date.now();

      items.forEach(({ filterName, cityName, bucket }) => {
        if (!day.filters[filterName]) day.filters[filterName] = { sent: 0, dup: 0, err: 0, noCity: 0 };
        day.filters[filterName][bucket] = (day.filters[filterName][bucket] || 0) + 1;
        if (!day.cities[cityName]) day.cities[cityName] = { sent: 0, dup: 0, err: 0, noCity: 0 };
        day.cities[cityName][bucket] = (day.cities[cityName][bucket] || 0) + 1;
        const cfKey = cityName + '||' + filterName;
        if (!day.cityFilters[cfKey]) day.cityFilters[cfKey] = { city: cityName, filter: filterName, sent: 0, dup: 0, err: 0, noCity: 0 };
        day.cityFilters[cfKey][bucket] = (day.cityFilters[cfKey][bucket] || 0) + 1;
      });

      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      Object.keys(store).forEach((k) => {
        if (k !== dayKey && store[k] && Number(store[k].ts) > 0 && Number(store[k].ts) < cutoff) {
          delete store[k];
        }
      });

      chrome.storage.local.set({ dispatchAnalyticsByDay: store }, () => resolve());
    });
  });
  analyticsWriteChain = analyticsWriteChain.then(job, job);
}

// Автовосстановление прерванной или поставленной на паузу автоотправки при перезапуске браузера/Service Worker
chrome.storage.local.get([
  'pipelineState',
  'persistedDispatchQueue',
  'persistedDispatchStats',
  'persistedDispatchConcurrency',
  'persistedDispatchWindows',
  'persistedDispatchSavedAt'
], (st) => {
  void chrome.runtime.lastError;
  const savedQueue = Array.isArray(st && st.persistedDispatchQueue) ? st.persistedDispatchQueue : [];
  const savedAt = Number(st && st.persistedDispatchSavedAt) || 0;
  const fresh = !savedAt || (Date.now() - savedAt < 24 * 60 * 60 * 1000);
  const prevState = st && st.pipelineState;
  const wasActiveOrPaused = !!(prevState && (prevState.dispatching || prevState.paused));
  if (savedQueue.length > 0 && fresh && !sheetDispatchQueue.length && wasActiveOrPaused) {
    sheetDispatchQueue = savedQueue;
    if (st.persistedDispatchStats) dispatchStats = Object.assign({ sent: 0, dup: 0, err: 0, noCity: 0 }, st.persistedDispatchStats);
    if (Number(st.persistedDispatchConcurrency) > 0) sheetDispatchConcurrency = Number(st.persistedDispatchConcurrency);
    if (Number(st.persistedDispatchWindows) > 0) sheetDispatchWindows = Number(st.persistedDispatchWindows);
    const wasInterrupted = !!prevState.dispatching;
    broadcastPipelineState({
      dispatching: false,
      paused: true,
      pausedCount: savedQueue.length,
      dispatchStatusText: wasInterrupted
        ? `Прервано сном Chrome: осталось ${savedQueue.length}`
        : `Пауза: осталось ${savedQueue.length}`
    });
    if (wasInterrupted) {
      recordNotificationEvent(
        'Очередь автоотправки сохранена',
        `Фон браузера перезапустился — осталось ${savedQueue.length} в очереди. Нажмите «Продолжить».`,
        'warn',
        true
      );
    }
  }
});

const notifTargetById = {};
let activeParseTabId = null;
let activeParseWindowId = null;
function hrSanitizeLogText(s) {
  return String(s || '')
    .replace(/key=[A-Za-z0-9_\-]{12,}/gi, 'key=***')
    .replace(/bot\d+:[A-Za-z0-9_\-]{15,}/gi, 'bot***:***')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer ***')
    .replace(/\bToken\s+[A-Za-z0-9._\-]{12,}/gi, 'Token ***')
    .replace(/(?:\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}\b|\+\d{10,15}\b|\b[78]\d{10}\b/g, '***');
}
function appendHrErrorLog(level, message) {
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const line = `${p(now.getDate())}.${p(now.getMonth() + 1)} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())} [${level || 'ИНФО'}] ${hrSanitizeLogText(message)}`;
  chrome.storage.local.get(['hrErrorLog'], (res) => {
    void chrome.runtime.lastError;
    const list = Array.isArray(res && res.hrErrorLog) ? res.hrErrorLog.slice(0, 99) : [];
    list.unshift(line);
    chrome.storage.local.set({ hrErrorLog: list }, () => void chrome.runtime.lastError);
  });
}

function notifyUser(title, message, meta) {
  const t = String(title || 'HR Highlighter Pro');
  const m = String(message || '');
  const combined = (t + ' ' + m).toLowerCase();
  const isHigh = /капч|останов|ошиб|лимит|сбой|прерван|завис|изменилась/.test(combined);
  sendExternalAlert(t, m, isHigh ? 'high' : 'default');
  if (!chrome.notifications || typeof chrome.notifications.create !== 'function') return;
  const notifId = 'hr_n_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  if (meta && (meta.tabId || meta.url || meta.action)) {
    notifTargetById[notifId] = { tabId: meta.tabId || null, windowId: meta.windowId || null, url: meta.url || '', action: meta.action || '' };
    const keys = Object.keys(notifTargetById);
    if (keys.length > 50) delete notifTargetById[keys[0]];
  }
  try {
    chrome.notifications.create(notifId, {
      type: 'basic',
      iconUrl: 'icon.png',
      title: t,
      message: m,
      priority: 2
    }, () => void chrome.runtime.lastError);
  } catch (_) {}
}

let notifWriteChain = Promise.resolve();
const sessionServiceErrorNotified = {};

function recordNotificationEvent(title, message, tone, sendWindowsToast, sessionOnceKey, meta) {
  if (sessionOnceKey) {
    if (sessionServiceErrorNotified[sessionOnceKey]) return;
    sessionServiceErrorNotified[sessionOnceKey] = true;
  }
  const t = String(title || '').trim();
  const m = String(message || '').trim();
  if (!t && !m) return;
  if (sendWindowsToast) {
    notifyUser(t, m, meta);
  }
  if (tone === 'err' || tone === 'warn') {
    appendHrErrorLog(tone === 'err' ? 'ОШИБКА' : 'ВНИМАНИЕ', `${t}${m ? ': ' + m : ''}`);
  }
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const timeStr = `${pad(now.getDate())}.${pad(now.getMonth() + 1)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const entry = {
    id: 'n_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    ts: Date.now(),
    timeStr: timeStr,
    title: t,
    message: m,
    tone: tone || 'info',
    meta: (meta && typeof meta === 'object') ? meta : undefined
  };
  const job = () => new Promise((resolve) => {
    chrome.storage.local.get(['notificationHistory', 'notificationUnread', 'notificationUnreadErr'], (res) => {
      const list = Array.isArray(res.notificationHistory) ? res.notificationHistory.slice(0, 199) : [];
      list.unshift(entry);
      const unread = (Number(res.notificationUnread) || 0) + 1;
      const unreadErr = Boolean(res.notificationUnreadErr) || (entry.tone === 'err');
      chrome.storage.local.set({
        notificationHistory: list,
        notificationUnread: unread,
        notificationUnreadErr: unreadErr
      }, () => resolve());
    });
  });
  notifWriteChain = notifWriteChain.then(job, job);
}

function buildLiveTimerSnapshot() {
  if (pipelineState.parsing || pipelineState.parsePaused) {
    const running = !!pipelineState.parsing && !pipelineState.parsePaused;
    const elapsedMs = parseActiveElapsedMs + (running && parseLastResumeMs > 0 ? Math.max(0, Date.now() - parseLastResumeMs) : 0);
    return {
      mode: 'parse',
      running,
      paused: !!pipelineState.parsePaused,
      elapsedSec: Math.max(0, Math.round(elapsedMs / 1000)),
      etaSec: 0,
      scannedCount: parseScannedCount,
      exportedCount: parseExportedCount,
      skippedCount: parseSkippedCount,
      runCanCount: Number(parseLiveRunCanCount) || 0,
      availableCount: Number(parseLiveAvailableCount) || 0,
      totalQueueCount: Number(parseLiveTotalCount) || 0,
      autoAfter: !!pipelineState.autoDispatchAfterParse,
      updatedAtMs: Date.now()
    };
  }
  if (pipelineState.dispatching || (pipelineState.paused && sheetDispatchQueue.length > 0)) {
    const running = !!pipelineState.dispatching && !pipelineState.paused;
    const elapsedSec = getDispatchElapsedSec();
    const etaSec = estimateRemainingSec();
    const queueRem = getForecastEffectiveTotal();
    const sentCnt = Number(dispatchStats.sent) || 0;
    const dupCnt = Number(dispatchStats.dup) || 0;
    const errCnt = Number(dispatchStats.err) || 0;
    const doneCnt = sentCnt + dupCnt + errCnt;
    const totalRunCount = Math.max(dispatchInitialTotalCount || 0, doneCnt + queueRem);
    const progressPct = totalRunCount > 0 ? Math.round((doneCnt / totalRunCount) * 100) : 0;
    return {
      mode: 'auto',
      running,
      paused: !!pipelineState.paused,
      elapsedSec,
      etaSec,
      sentCount: sentCnt,
      dupCount: dupCnt,
      errCount: errCnt,
      queueRem,
      totalRunCount,
      progressPct,
      updatedAtMs: Date.now()
    };
  }
  return { mode: '', running: false, paused: false, elapsedSec: 0, etaSec: 0, updatedAtMs: Date.now() };
}

function broadcastPipelineState(patch) {
  const prevParsing = !!pipelineState.parsing;
  const prevParsePaused = !!pipelineState.parsePaused;
  if (patch && typeof patch.dispatching === 'boolean') {
    syncDispatchKeepAlive(patch.dispatching);
  }
  if (patch) Object.assign(pipelineState, patch);
  pipelineState.activeRuleIds = Object.keys(inFlightByRule).filter(id => (Number(inFlightByRule[id]) || 0) > 0);
  const curParsing = !!pipelineState.parsing;
  const curParsePaused = !!pipelineState.parsePaused;
  if (curParsing && !curParsePaused && (!prevParsing || prevParsePaused)) {
    if (!prevParsePaused) parseActiveElapsedMs = 0;
    parseLastResumeMs = Date.now();
  } else if ((!curParsing || curParsePaused) && prevParsing && !prevParsePaused) {
    if (parseLastResumeMs > 0) {
      parseActiveElapsedMs += Math.max(0, Date.now() - parseLastResumeMs);
      parseLastResumeMs = 0;
    }
  }
  if (!curParsing && !curParsePaused) {
    parseActiveElapsedMs = 0;
    parseLastResumeMs = 0;
    parseScannedCount = 0;
    parseExportedCount = 0;
    parseSkippedCount = 0;
    activeParseTabId = null;
    activeParseWindowId = null;
  }
  pipelineState.liveTimer = buildLiveTimerSnapshot();
  pipelineState.pausedCount = pipelineState.paused ? sheetDispatchQueue.length : 0;
  if (pipelineState.dispatching || (pipelineState.paused && pipelineState.pausedCount > 0)) {
    const fcRes = computeDispatchRuleForecast();
    pipelineState.ruleForecast = fcRes.rules || {};
    pipelineState.ruleSessionSent = Object.assign({}, sessionRuleSentCounts);
    pipelineState.ruleSessionIssues = Object.assign({}, sessionRuleIssueCounts);
  } else {
    pipelineState.ruleForecast = (postParseRuleForecast && Object.keys(postParseRuleForecast).length > 0)
      ? Object.assign({}, postParseRuleForecast)
      : {};
    pipelineState.ruleSessionSent = {};
    pipelineState.ruleSessionIssues = {};
  }
  const activeParseSnap = (curParsing || curParsePaused) ? {
    parsing: curParsing,
    parsePaused: curParsePaused,
    autoDispatchAfterParse: !!pipelineState.autoDispatchAfterParse,
    parseDate: pipelineState.parseDate || '',
    parseTimeFrom: pipelineState.parseTimeFrom || '',
    parseTimeTo: pipelineState.parseTimeTo || '',
    tabId: activeParseTabId || null,
    windowId: activeParseWindowId || null
  } : null;
  chrome.storage.local.set({
    pipelineState: Object.assign({}, pipelineState),
    activeParsePipeline: activeParseSnap
  });
  applyActionBadge();
}

function getForecastEffectiveTotal() {
  const fc = pipelineState.ruleForecast;
  if (fc && typeof fc === 'object' && Object.keys(fc).length > 0) {
    return Object.values(fc).reduce((sum, rec) => sum + Math.max(0, Number(rec && rec.can) || 0), 0);
  }
  return getEffectiveDispatchRemaining().effectiveRem;
}

function getForecastRunCanTotal() {
  const fc = pipelineState.ruleForecast;
  if (fc && typeof fc === 'object' && Object.keys(fc).length > 0) {
    return Object.values(fc).reduce((sum, rec) => sum + Math.max(0, Number(rec && rec.runCan) || 0), 0);
  }
  return Math.max(0, Number(parseLiveRunCanCount) || 0);
}

function applyActionBadge() {
  const tabTotal = Object.keys(landingQueueByTab).reduce((sum, id) => sum + (Number(landingQueueByTab[id]) || 0), 0);
  const effDispatch = (pipelineState.dispatching || (pipelineState.paused && sheetDispatchQueue.length > 0))
    ? getForecastEffectiveTotal()
    : 0;
  const total = tabTotal + effDispatch;
  chrome.storage.local.set({ landingQueueCount: total });
  if (!chrome.action || typeof chrome.action.setBadgeText !== 'function') return;
  try {
    if (pipelineState.parsePaused && !pipelineState.parsing) {
      const parsePauseNum = pipelineState.autoDispatchAfterParse
        ? getForecastEffectiveTotal()
        : getForecastRunCanTotal();
      const badgeTxt = parsePauseNum > 0 ? ('||' + String(parsePauseNum)) : '||';
      chrome.action.setBadgeText({ text: badgeTxt }, () => void chrome.runtime.lastError);
      if (chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' }, () => void chrome.runtime.lastError);
      return;
    }
    if (pipelineState.paused && !pipelineState.dispatching && sheetDispatchQueue.length > 0) {
      const pauseTxt = effDispatch > 0 ? ('||' + String(effDispatch)) : '||';
      chrome.action.setBadgeText({ text: pauseTxt }, () => void chrome.runtime.lastError);
      if (chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' }, () => void chrome.runtime.lastError);
      return;
    }
    if (total > 0) {
      chrome.action.setBadgeText({ text: String(total) }, () => void chrome.runtime.lastError);
      if (chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: '#7c3aed' }, () => void chrome.runtime.lastError);
      return;
    }
    if (failedSheetStatusUpdates.length > 0) {
      chrome.action.setBadgeText({ text: '!' + String(failedSheetStatusUpdates.length) }, () => void chrome.runtime.lastError);
      if (chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: '#dc2626' }, () => void chrome.runtime.lastError);
      return;
    }
    chrome.action.setBadgeText({ text: dadataBadge.text || '' }, () => void chrome.runtime.lastError);
    if (dadataBadge.text && chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: dadataBadge.color }, () => void chrome.runtime.lastError);
  } catch (_) {}
}

function rememberIdleBadge(text, color) {
  dadataBadge = { text: text || '', color: color || '#F57C00' };
  applyActionBadge();
}

let optionsPanelHeightSaveTimer = null;
function snapOptionsPanel(win) {
  if (!optionsPanelLock || !win || win.id !== optionsPanelLock.windowId) return;
  const minW = optionsPanelLock.minWidth || 480;
  const minH = optionsPanelLock.minHeight || 520;

  if (win.state === 'maximized' || win.state === 'fullscreen') {
    clearTimeout(optionsPanelHeightSaveTimer);
    optionsPanelHeightSaveTimer = setTimeout(() => {
      chrome.storage.local.get(['optionsPanelBounds'], (st) => {
        const prev = (st && st.optionsPanelBounds && typeof st.optionsPanelBounds === 'object') ? st.optionsPanelBounds : {};
        chrome.storage.local.set({
          optionsPanelBounds: Object.assign({}, prev, { state: win.state })
        });
      });
    }, 350);
    return;
  }

  if (win.state !== 'normal') return;

  const curW = Number(win.width) || minW;
  const curH = Number(win.height) || minH;
  const targetW = Math.max(minW, curW);
  const targetH = Math.max(minH, curH);
  const tooSmall = curW < minW || curH < minH;

  const boundsToSave = { width: targetW, height: targetH, state: 'normal' };
  if (typeof win.left === 'number' && Number.isFinite(win.left)) boundsToSave.left = Math.round(win.left);
  if (typeof win.top === 'number' && Number.isFinite(win.top)) boundsToSave.top = Math.round(win.top);
  clearTimeout(optionsPanelHeightSaveTimer);
  optionsPanelHeightSaveTimer = setTimeout(() => {
    chrome.storage.local.set({ optionsPanelHeight: targetH, optionsPanelBounds: boundsToSave });
  }, 350);

  if (tooSmall) {
    chrome.windows.update(win.id, {
      width: targetW,
      height: targetH
    }, () => void chrome.runtime.lastError);
  }
}

if (HAS_DESKTOP_WINDOWS && chrome.windows.onBoundsChanged) {
  chrome.windows.onBoundsChanged.addListener(snapOptionsPanel);
}
if (chrome.windows && chrome.windows.onRemoved) {
  chrome.windows.onRemoved.addListener((windowId) => {
    if (optionsPanelLock && optionsPanelLock.windowId === windowId) optionsPanelLock = null;
  });
}

function claimLandingWindow(currentWindowId, hidden, url, maxWindows) {
  const cap = Math.max(1, Math.min(5, Number(maxWindows) || 1));
  const openAsTabFallback = (resolve) => {
    const shouldActivate = !hidden || IS_ANDROID_BROWSER;
    if (IS_ANDROID_BROWSER) {
      const optPrefix = chrome.runtime.getURL('options.html');
      chrome.tabs.query({}, (allTabs) => {
        void chrome.runtime.lastError;
        const list = Array.isArray(allTabs) ? allTabs : [];
        const activeTab = list.find(t => t && t.active && !landingWaiters[t.id] && !lateLanding[t.id]);
        const optTab = list.find(t => t && t.url && t.url.startsWith(optPrefix));
        const prevTabId = (activeTab && activeTab.id) || (optTab && optTab.id) || null;
        safeCreateTab({ url, active: shouldActivate }, (tab) => {
          if (!tab) {
            resolve(null);
            return;
          }
          resolve({ windowId: tab.windowId, tab, singleWindow: true, prevActiveTabId: prevTabId });
        });
      });
      return;
    }
    safeCreateTab({ url, active: shouldActivate }, (tab) => {
      if (!tab) {
        resolve(null);
        return;
      }
      resolve({ windowId: tab.windowId, tab, singleWindow: true });
    });
  };
  const run = landingWindowChain.then(() => new Promise((resolve) => {
    if (!HAS_DESKTOP_WINDOWS || !chrome.windows || typeof chrome.windows.getAll !== 'function') {
      openAsTabFallback(resolve);
      return;
    }
    chrome.windows.getAll({ populate: true }, (windows) => {
      if (chrome.runtime.lastError) {
        openAsTabFallback(resolve);
        return;
      }
      const others = (windows || []).filter((w) => w.id !== currentWindowId && w.type === 'normal');
      if (others.length < cap) {
        chrome.windows.create({ url, focused: !hidden }, (win) => {
          if (chrome.runtime.lastError || !win || !win.tabs || !win.tabs.length) {
            openAsTabFallback(resolve);
            return;
          }
          resolve({ windowId: win.id, tab: win.tabs[0] });
        });
        return;
      }
      others.sort((a, b) => ((a.tabs && a.tabs.length) || 0) - ((b.tabs && b.tabs.length) || 0));
      const target = others[0];
      if (target) {
        resolve({ windowId: target.id, tab: null });
        return;
      }
      openAsTabFallback(resolve);
    });
  }));
  landingWindowChain = run.then(() => {}, () => {});
  return run;
}

function restoreCrmFocus(waiter) {
  if (!waiter) return;
  waiter.focusToken = (waiter.focusToken || 0) + 1;
  waiter.tookFocus = false;
}

const lateLanding = {};
function saveLateLandingSession() {
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.set({ lateLandingMap: lateLanding }, () => void chrome.runtime.lastError);
  }
}
function loadLateLandingSession(cb) {
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.get(['lateLandingMap'], (res) => {
      void chrome.runtime.lastError;
      if (res && res.lateLandingMap && typeof res.lateLandingMap === 'object') {
        Object.assign(lateLanding, res.lateLandingMap);
      }
      if (typeof cb === 'function') cb();
    });
  } else if (typeof cb === 'function') {
    cb();
  }
}
loadLateLandingSession();

function landingStatusOf(status) {
  if (status === 'ok' || status === true) return 'ok';
  if (status === 'skip') return 'skip';
  if (status === 'city_not_found') return 'city_not_found';
  return 'fail';
}

function settleLanding(tabId, status, tab) {
  const waiter = landingWaiters[tabId];
  if (!waiter) return;
  clearTimeout(waiter.timer);
  restoreCrmFocus(waiter);
  delete landingWaiters[tabId];
  delete pendingMacros[tabId];
  const normalized = landingStatusOf(status);
  const success = normalized === 'ok';
  const skip = normalized === 'skip';
  if (waiter.background && tab && (success || skip)) {
    if (IS_ANDROID_BROWSER) {
      const activateAndClose = (returnTabId) => {
        if (returnTabId && returnTabId !== tabId) {
          chrome.tabs.update(returnTabId, { active: true }, () => {
            void chrome.runtime.lastError;
            setTimeout(() => {
              chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
            }, 80);
          });
        } else {
          chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
        }
      };
      if (waiter.prevActiveTabId && waiter.prevActiveTabId !== tabId) {
        activateAndClose(waiter.prevActiveTabId);
      } else {
        chrome.tabs.query({ url: chrome.runtime.getURL('options.html') + '*' }, (optTabs) => {
          void chrome.runtime.lastError;
          activateAndClose(optTabs && optTabs[0] && optTabs[0].id);
        });
      }
    } else {
      chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
    }
  } else if (waiter.background && waiter.token) {
    lateLanding[tabId] = { crmTabId: waiter.crmTabId, token: waiter.token, sheetItem: waiter.sheetItem || null, ruleId: waiter.ruleId || null };
    saveLateLandingSession();
  }
  try { waiter.sendResponse({ success, skipped: skip, status: normalized, tabId, timedOut: !!waiter._timedOut }); } catch (e) {}
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (landingQueueByTab[tabId]) {
    delete landingQueueByTab[tabId];
    applyActionBadge();
  }
  if (lateLanding[tabId]) { delete lateLanding[tabId]; saveLateLandingSession(); }
  const waiter = landingWaiters[tabId];
  if (!waiter) return;
  restoreCrmFocus(waiter);
  clearTimeout(waiter.timer);
  delete landingWaiters[tabId];
  delete pendingMacros[tabId];
  try { waiter.sendResponse({ success: false, tabId, closed: true }); } catch (e) {}
});


function getSheetTargetUrl(cfg) {
  const post = (cfg && cfg.postUrl && cfg.postUrl.trim()) || '';
  const sheet = (cfg && cfg.sheetUrl && cfg.sheetUrl.trim()) || '';
  if (post && post.includes('script.google.com')) return post;
  if (sheet && sheet.includes('script.google.com')) return sheet;
  if (post && !post.includes('docs.google.com/spreadsheets')) return post;
  return GOOGLE_SHEET_URL;
}

function getSpreadsheetUrl(cfg) {
  const sheet = (cfg && cfg.sheetUrl && cfg.sheetUrl.trim()) || '';
  const post = (cfg && cfg.postUrl && cfg.postUrl.trim()) || '';
  if (sheet && sheet.includes('docs.google.com/spreadsheets')) return sheet;
  if (post && post.includes('docs.google.com/spreadsheets')) return post;
  return sheet;
}

function isRulePartnerSheet(rule) {
  if (!rule) return false;
  if (rule.targetType === 'sheet') return true;
  if (rule.partnerSheetUrl && rule.partnerSheetUrl.trim()) return true;
  const s = String(rule.link || '').trim().toLowerCase();
  return s.includes('docs.google.com/spreadsheets');
}

function getRuleEffectiveLink(rule) {
  if (!rule) return '';
  if (isRulePartnerSheet(rule)) {
    return (rule.partnerSheetUrl && rule.partnerSheetUrl.trim()) ||
           (rule.link && rule.link.trim()) || '';
  }
  return (rule.link && rule.link.trim()) || (rule.landingLink && rule.landingLink.trim()) || '';
}

function normalizePhoneKey(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1);
  return d;
}

function normalizeFioKey(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
}

function parseCrmMin(t) {
  const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const mn = Number(m[2]);
  if (h === 24 && mn === 0) return 1440;
  return h * 60 + mn;
}

function candidateIdentityKey(item) {
  const pKey = normalizePhoneKey(item && item.phone);
  if (pKey) return 'tel:' + pKey;
  const fio = normalizeFioKey((item && (item.cleanName || item.rawName)) || '');
  const d = String((item && item.crmDate) || '').trim();
  const t = String((item && item.crmTime) || '').trim();
  return 'fio:' + fio + '|' + d + '|' + t;
}

function isLocalSheetDuplicate(list, item) {
  const pKey = normalizePhoneKey(item.phone);
  const fName = String(item.filterName || '').trim();
  const cFio = normalizeFioKey(item.cleanName);
  const rFio = normalizeFioKey(item.rawName);
  const cDate = String(item.crmDate || '').trim();
  const cMin = parseCrmMin(item.crmTime);

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (String(r.filterName || '').trim() !== fName) continue;
    const rPhone = normalizePhoneKey(r.phone);
    if (pKey && rPhone && pKey === rPhone) return true;

    const sameFio = (cFio && normalizeFioKey(r.cleanName) === cFio) ||
                    (rFio && normalizeFioKey(r.rawName) === rFio);
    if (sameFio && cDate && String(r.crmDate || '').trim() === cDate) {
      const rMin = parseCrmMin(r.crmTime);
      if (cMin !== null && rMin !== null) {
        if (Math.abs(cMin - rMin) <= 30) return true;
      } else {
        return true;
      }
    }
  }
  return false;
}

function mapRoleKeyFromRu(roleRu) {
  const s = String(roleRu || '').toLowerCase().replace(/ё/g, 'е');
  if (/(сборщ|склад|кладовщ|комплектовщ|упаковщ|грузчик|товаровед|мерчандайз|ртз)/i.test(s) || s === 'cart') return 'cart';
  if (/(авто|водит|экспедитор|такси|категори[ия]\s*[bв])/i.test(s) || s === 'car') return 'car';
  if (/(вело|электровело|велосипед)/i.test(s) || s === 'bike') return 'bike';
  return 'walker';
}

const JUNK_NAME_WORDS_BG = new Set([
  'тест', 'тестовый', 'тестовая', 'тестовое', 'test', 'testing', 'tester',
  'проверка', 'аноним', 'анонимный', 'user', 'admin', 'root', 'guest',
  'qwerty', 'asdf', 'zxcv', 'йцукен', 'фыва', 'нет', 'none', 'null', 'undefined',
  'имя', 'фамилия', 'отчество', 'фио', 'кандидат', 'клиент', 'заявка', 'соискатель',
  'курьер', 'сборщик', 'водитель', 'доставка', 'автокурьер', 'велокурьер', 'пеший',
  'работа', 'подработка', 'спам', 'фейк', 'фэйк', 'дубль', 'удален', 'удалён', 'неизвестно', 'xxx'
]);

function isJunkNameTokenBg(word) {
  const s = String(word || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');
  if (!s || s.length < 2) return true;
  if (JUNK_NAME_WORDS_BG.has(s)) return true;
  if (/(.)\1{2,}/.test(s)) return true;
  return false;
}

function cleanSingleLetterTokenBg(word) {
  const w = String(word || '').replace(/^[^a-zA-Zа-яА-ЯёЁ]+|[^a-zA-Zа-яА-ЯёЁ]+$/g, '').trim();
  const letters = w.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
  if (letters.length < 2 || isJunkNameTokenBg(w)) return '';
  return w;
}

function splitCleanName(cleanName) {
  const parts = String(cleanName || '')
    .trim()
    .split(/\s+/)
    .map(cleanSingleLetterTokenBg)
    .filter(Boolean);
  if (parts.length >= 2) {
    return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
  }
  return { firstName: parts[0] || '', lastName: '' };
}

function parseCitySyntax(rule, candidateCity) {
  const rawCand = String(candidateCity || '').trim();
  const normCand = normalizeFioKey(rawCand);
  const sets = Array.isArray(rule.sets) && rule.sets.length ? rule.sets : [{ cities: rule.cities || [] }];
  for (const set of sets) {
    for (const line of (set.cities || [])) {
      let cLine = String(line || '').trim();
      if (!cLine) continue;
      let useCarousel = false;
      let cityIndex = 0;
      const idxMatch = cLine.match(/!(\d+)\s*$/);
      if (idxMatch) {
        cityIndex = parseInt(idxMatch[1], 10) || 0;
        cLine = cLine.slice(0, idxMatch.index).trim();
      } else if (cLine.endsWith('!')) {
        useCarousel = true;
        cLine = cLine.slice(0, -1).trim();
      }
      const eqParts = cLine.split('=').map(s => s.trim()).filter(Boolean);
      const left = eqParts[0] || '';
      const right = eqParts[1] || left;
      if (normCand && normalizeFioKey(left) && (normCand.includes(normalizeFioKey(left)) || normalizeFioKey(left).includes(normCand))) {
        return { cityToPass: right, useCarousel, cityIndex };
      }
    }
  }
  return { cityToPass: rawCand, useCarousel: false, cityIndex: 0 };
}

// Железный контроль минутного лимита (особенно для Пампаду Озон):
// 1. Если у правила задан rateLimit > 0, не открываем вторую вкладку этого правила, пока первая ещё в работе (ruleRateInflight).
// 2. Таймер интервала засекается как при старте, так и по факту завершения отправки анкеты!
function canRuleSendNow(rule) {
  const intervalSec = Number(rule && rule.rateLimit) || 0;
  if (intervalSec <= 0) return { ok: true, waitMs: 0 };
  const key = rule.id || rule.name;
  if ((ruleRateInflight[key] || 0) > 0) {
    return { ok: false, waitMs: 400 };
  }
  const now = Date.now();
  const minInterval = intervalSec * 1000;
  const stamps = (ruleRateTimestamps[key] || []).slice(-1);
  ruleRateTimestamps[key] = stamps;
  if (stamps.length > 0) {
    const last = stamps[0];
    if (now - last < minInterval) {
      return { ok: false, waitMs: Math.max(250, minInterval - (now - last) + 100) };
    }
  }
  return { ok: true, waitMs: 0 };
}

function markRuleRateStart(rule) {
  if (!rule) return;
  const key = rule.id || rule.name;
  ruleRateInflight[key] = (ruleRateInflight[key] || 0) + 1;
  if (!ruleRateTimestamps[key]) ruleRateTimestamps[key] = [];
  ruleRateTimestamps[key].push(Date.now());
}

function markRuleRateFinish(rule) {
  if (!rule) return;
  const key = rule.id || rule.name;
  ruleRateInflight[key] = Math.max(0, (ruleRateInflight[key] || 1) - 1);
  // Обновляем последнюю отметку времени на момент ФАКТИЧЕСКОЙ отправки анкеты,
  // чтобы следующий кандидат ждал полную паузу после реального сабмита!
  const stamps = ruleRateTimestamps[key] || [];
  if (stamps.length > 0) {
    stamps[stamps.length - 1] = Date.now();
  } else {
    stamps.push(Date.now());
  }
  ruleRateTimestamps[key] = stamps;
}

// Общий список фильтров и групп для всех режимов (Kuper и HeadHunter);
// переключаются только настройки Базы данных и окно времени выбранного источника
const PROFILE_SWAP_KEYS = [
  'tableSettings',
  'tableSendCount',
  'landingLastCandidate',
  'tableLastCandidate',
  'localSheetBuffer',
  'localSheetBufferUrl',
  'landingTimeWindow',
  'parseTimeWindow',
  'autoTimeWindow',
  'hubSavedModes'
];

const EMPTY_PROFILE_DEFAULTS = {
  tableSettings: { enabled: false, strictNameCheck: false, postUrl: '', sheetUrl: '' },
  tableSendCount: 0,
  landingLastCandidate: null,
  tableLastCandidate: null,
  localSheetBuffer: [],
  localSheetBufferUrl: '',
  landingTimeWindow: null,
  parseTimeWindow: null,
  autoTimeWindow: null,
  hubSavedModes: null
};

let activeSourceModeCache = 'kuper';
chrome.storage.local.get(['activeSourceMode'], (r) => {
  if (r && r.activeSourceMode === 'hh') activeSourceModeCache = 'hh';
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.activeSourceMode) {
    activeSourceModeCache = changes.activeSourceMode.newValue === 'hh' ? 'hh' : 'kuper';
  }
});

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

function getEffectiveRoleForDispatch(rule, item) {
  const candKey = mapRoleKeyFromRu(item && item.role);
  if (activeSourceModeCache === 'hh' && rule) {
    const sets = (Array.isArray(rule.sets) && rule.sets.length) ? rule.sets : [{ roles: rule.roles || [] }];
    const allRoles = [];
    sets.forEach(s => {
      if (s && Array.isArray(s.roles)) s.roles.forEach(r => { if (r && !allRoles.includes(r)) allRoles.push(r); });
    });
    if (allRoles.length === 1) return allRoles[0];
    if (allRoles.length > 1) {
      if (allRoles.includes(candKey)) return candKey;
      return allRoles[0];
    }
  }
  return candKey;
}

// Определяет основное окно источника (CRM Купер или hh.ru), чтобы Автоотправка открывала лендинги отдельно
function resolveMainCrmWindowId() {
  return new Promise((resolve) => {
    const qUrl = activeSourceModeCache === 'hh' ? '*://*.hh.ru/*' : '*://*.kuper.ru/*';
    chrome.tabs.query({ url: qUrl }, (tabs) => {
      if (tabs && tabs.length > 0 && tabs[0].windowId != null) {
        resolve(tabs[0].windowId);
        return;
      }
      if (!HAS_DESKTOP_WINDOWS || !chrome.windows || typeof chrome.windows.getLastFocused !== 'function') {
        resolve(null);
        return;
      }
      chrome.windows.getLastFocused({ windowTypes: ['normal'] }, (win) => {
        if (!chrome.runtime.lastError && win && win.id != null) {
          resolve(win.id);
        } else {
          resolve(chrome.windows ? chrome.windows.WINDOW_ID_CURRENT : null);
        }
      });
    });
  });
}

let dispatchStats = { sent: 0, dup: 0, err: 0, noCity: 0 };
let dispatchInitialTotalCount = 0;

function normalizeGenderKeyBg(g) {
  const s = String(g || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'male' || s === 'м' || s === 'm' || s.startsWith('муж')) return 'male';
  if (s === 'female' || s === 'ж' || s === 'f' || s.startsWith('жен')) return 'female';
  return s;
}

function ruleMatchesCandidateSets(rule, item) {
  if (!rule || !item) return false;
  if (Array.isArray(rule.pausedCities) && rule.pausedCities.length) {
    const _pcCfg = parseCitySyntax(rule, item.city);
    if (isCityPausedInRuleBg(rule, item.city, _pcCfg && _pcCfg.cityToPass)) return false;
  }
  const candRole = mapRoleKeyFromRu(item.role);
  const candGender = normalizeGenderKeyBg(item.gender);
  const candCityNorm = normalizeFioKey(item.city);
  const sets = (Array.isArray(rule.sets) && rule.sets.length)
    ? rule.sets
    : [{ roles: rule.roles || [], genders: rule.genders || [], cities: rule.cities || [] }];
  return sets.some(set => {
    const roles = Array.isArray(set.roles) ? set.roles : [];
    if (activeSourceModeCache !== 'hh' && roles.length && !roles.includes(candRole)) return false;
    const genders = (Array.isArray(set.genders) ? set.genders : []).map(normalizeGenderKeyBg).filter(Boolean);
    if (genders.length && candGender && !genders.includes(candGender)) return false;
    const rawCities = Array.isArray(set.cities) ? set.cities : String(set.cities || '').split('\n');
    const cities = rawCities.map(c => String(c || '').trim()).filter(Boolean);
    if (cities.length) {
      if (!candCityNorm) return false;
      const cityOk = cities.some(line => {
        const cleaned = String(line).replace(/!\d*\s*$/, '').trim();
        const parts = cleaned.split('=').map(p => normalizeFioKey(p.trim())).filter(Boolean);
        return parts.some(p => candCityNorm.includes(p) || p.includes(candCityNorm));
      });
      if (!cityOk) return false;
    }
    return true;
  });
}

function getEffectiveDispatchRemaining() {
  let effectiveQueued = 0;
  let landingCount = sheetDispatchActive;
  const partnerGroups = new Set();
  const byRuleRateSec = {};
  const usedInQueueByRule = {};
  const byName = new Map();
  (cachedRulesForProgress || []).forEach(r => {
    if (!r) return;
    const nm = String(r.name || '').trim();
    if (nm) byName.set(nm, r);
  });

  const canTakeRule = (rule) => {
    if (!rule || !rule.isActive || rule.autoPausedReason) return false;
    if (rule.sendLimit == null || rule.sendLimit === '') return true;
    const lim = Number(rule.sendLimit);
    if (!Number.isFinite(lim)) return true;
    const rid = rule.id || String(rule.name || '').trim();
    const alreadyUsed = (Number(cachedSendCountsForProgress[rid]) || 0)
      + (Number(pendingCountDeltaByRule[rid]) || 0)
      + (Number(inFlightByRule[rid]) || 0)
      + (usedInQueueByRule[rid] || 0);
    return alreadyUsed < lim;
  };

  sheetDispatchQueue.forEach(it => {
    if (!it) return;
    const chainNames = [String(it.filterName || '').trim()];
    if (Array.isArray(it._BackupRows)) {
      it._BackupRows.forEach(b => { if (b && b.filterName) chainNames.push(String(b.filterName).trim()); });
    }
    let chosenRule = null;
    for (let i = 0; i < chainNames.length; i++) {
      const r = byName.get(chainNames[i]);
      if (r && canTakeRule(r)) {
        chosenRule = r;
        break;
      }
    }
    if (!chosenRule) return;
    const rid = chosenRule.id || String(chosenRule.name || '').trim();
    const chosenName = String(chosenRule.name || '').trim();
    usedInQueueByRule[rid] = (usedInQueueByRule[rid] || 0) + 1;
    effectiveQueued += 1;
    if (isRulePartnerSheet(chosenRule) && !(Number(chosenRule.rateLimit) > 0)) {
      partnerGroups.add(chosenName);
    } else {
      landingCount += 1;
      if (Number(chosenRule.rateLimit) > 0) {
        byRuleRateSec[chosenName] = (byRuleRateSec[chosenName] || 0) + Number(chosenRule.rateLimit);
      }
    }
  });

  let rateFloorSec = 0;
  Object.values(byRuleRateSec).forEach(sec => { if (sec > rateFloorSec) rateFloorSec = sec; });

  return {
    effectiveRem: effectiveQueued + sheetDispatchActive,
    landingCount,
    partnerGroupsCount: partnerGroups.size,
    rateFloorSec
  };
}

function computeDispatchRuleForecast() {
  if (!pipelineState.dispatching && !(pipelineState.paused && pipelineState.pausedCount > 0)) {
    return { rules: {}, groups: {} };
  }
  const byName = new Map();
  const byId = new Map();
  (cachedRulesForProgress || []).forEach(r => {
    if (!r) return;
    const nm = String(r.name || '').trim();
    if (nm) byName.set(nm, r);
    if (r.id) byId.set(r.id, r);
  });

  const forecast = {}; // ruleId -> { can, total }
  const ensure = (rid) => {
    if (!rid) return null;
    if (!forecast[rid]) forecast[rid] = { can: 0, total: 0, runCan: 0 };
    return forecast[rid];
  };

  // 1. Уже в работе прямо сейчас (inFlightByRule)
  Object.keys(inFlightByRule).forEach(rid => {
    const fl = Number(inFlightByRule[rid]) || 0;
    if (fl > 0) {
      const rec = ensure(rid);
      rec.can += fl;
      rec.total += fl;
    }
  });

  // 2. Доступные в таблице за период по фильтрам, которые уже упёрлись в лимит на старте
  Object.keys(dispatchExhaustedAvailableByRule || {}).forEach(rid => {
    const cnt = Number(dispatchExhaustedAvailableByRule[rid]) || 0;
    if (cnt > 0) {
      const rec = ensure(rid);
      rec.total += cnt;
    }
  });

  // 3. Симуляция оставшейся очереди с учётом остатка лимита и каскада по приоритетам групп
  const usedInSim = {};
  const canTakeRule = (rule) => {
    if (!rule || !rule.isActive || rule.autoPausedReason) return false;
    if (rule.sendLimit == null || rule.sendLimit === '') return true;
    const lim = Number(rule.sendLimit);
    if (!Number.isFinite(lim)) return true;
    const rid = rule.id || String(rule.name || '').trim();
    const alreadyUsed = (Number(cachedSendCountsForProgress[rid]) || 0)
      + (Number(pendingCountDeltaByRule[rid]) || 0)
      + (Number(inFlightByRule[rid]) || 0)
      + (usedInSim[rid] || 0);
    return alreadyUsed < lim;
  };

  sheetDispatchQueue.forEach(it => {
    if (!it) return;
    const chainRules = [];
    const seenIds = new Set();
    const pushRuleByName = (fname) => {
      const r = byName.get(String(fname || '').trim());
      if (!r) return;
      const rid = r.id || String(r.name || '').trim();
      if (!rid || seenIds.has(rid)) return;
      seenIds.add(rid);
      chainRules.push({ rule: r, rid });
    };

    pushRuleByName(it.filterName);
    if (Array.isArray(it._BackupRows)) {
      it._BackupRows.forEach(b => { if (b && b.filterName) pushRuleByName(b.filterName); });
    }

    // Доступно (total) — для каждого фильтра в цепочке
    chainRules.forEach(({ rid }) => {
      ensure(rid).total += 1;
    });

    // Реально может уйти (can) — в первый по приоритету фильтр, у которого есть остаток лимита
    for (let i = 0; i < chainRules.length; i++) {
      const { rule, rid } = chainRules[i];
      if (canTakeRule(rule)) {
        usedInSim[rid] = (usedInSim[rid] || 0) + 1;
        ensure(rid).can += 1;
        break;
      }
    }
  });

  return { rules: forecast };
}

let forecastFetchInFlight = false;
let lastForecastFetchAt = 0;
let lastForecastFetchKey = '';
let parseBaseQueueSnapshot = { date: '', list: [], loaded: false };
let parseLiveAddedRows = [];
let parseForecastRulesCache = [];
let parseForecastCountsCache = {};
let parseForecastDeadMapCache = {};
let parseLiveAvailableCount = 0;
let parseLiveRunCanCount = 0;
let forecastIncludeInactive = false;

function buildCurrentParseKeySet() {
  const s = new Set();
  (parseLiveAddedRows || []).forEach(it => {
    if (it) s.add(candidateIdentityKey(it));
  });
  return s;
}

function simulateQueueForecast(queueList, rules, counts, deadMap, timeFrom, timeTo, currentParseKeys, includeInactive) {
  const minFrom = parseCrmMin(timeFrom);
  const minTo = parseCrmMin(timeTo);
  const hasTimeFilter = activeSourceModeCache !== 'hh' && (minFrom !== null || minTo !== null);
  const lowMin = minFrom !== null ? minFrom : 0;
  const highMin = minTo !== null ? minTo : 1440;
  const minBound = Math.min(lowMin, highMin);
  const maxBound = Math.max(lowMin, highMin);

  const ruleOrderMap = new Map();
  const byName = new Map();
  (rules || []).forEach((r, idx) => {
    const nm = String((r && r.name) || '').trim();
    if (nm) {
      ruleOrderMap.set(nm, { rule: r, order: idx });
      byName.set(nm, r);
    }
  });

  const activeFiltered = [];
  const exhaustedByRule = {};
  const exhaustedSeen = {};
  (queueList || []).forEach(item => {
    if (!item) return;
    if (hasTimeFilter) {
      const cMin = parseCrmMin(item.crmTime);
      if (cMin !== null && (cMin < minBound || cMin > maxBound)) return;
    }
    const fKey = String(item.filterName || '').trim();
    const rEntry = ruleOrderMap.get(fKey);
    const rule = rEntry ? rEntry.rule : null;
    if (!rule || ((!rule.isActive || rule.autoPausedReason) && !includeInactive) || !getRuleEffectiveLink(rule)) return;
    if (!candidatePassesRuleNameCheck(item, rule)) return;
    if (!ruleMatchesCandidateSets(rule, item)) return;
    const cCfgDead = parseCitySyntax(rule, item.city);
    const dKeyDead = (rule.id || rule.name) + '::' + normalizeFioKey(cCfgDead.cityToPass || item.city || '');
    if (deadMap && deadMap[dKeyDead]) return;

    const lim = (rule.sendLimit == null || rule.sendLimit === '') ? null : Number(rule.sendLimit);
    if (lim != null && (Number((counts && counts[rule.id]) || 0)) >= lim) {
      const rid = rule.id || fKey;
      if (!exhaustedSeen[rid]) exhaustedSeen[rid] = new Set();
      const cKey = candidateIdentityKey(item);
      if (!exhaustedSeen[rid].has(cKey)) {
        exhaustedSeen[rid].add(cKey);
        exhaustedByRule[rid] = (exhaustedByRule[rid] || 0) + 1;
      }
      return;
    }
    if (!isLocalSheetDuplicate(activeFiltered, item)) {
      activeFiltered.push(item);
    }
  });

  const byCandGroup = new Map();
  const rawCandidates = [];
  activeFiltered.forEach(item => {
    const rEntry = ruleOrderMap.get(String(item.filterName || '').trim());
    const rule = rEntry ? rEntry.rule : null;
    const order = rEntry ? rEntry.order : 9999;
    const groupId = (rule && rule.groupId && rule.groupId !== '__none__') ? rule.groupId : '';
    const candKey = candidateIdentityKey(item);
    const copy = Object.assign({}, item, { _ruleOrder: order });
    if (!groupId) {
      rawCandidates.push(copy);
      return;
    }
    const cgKey = candKey + '::' + groupId;
    if (!byCandGroup.has(cgKey)) byCandGroup.set(cgKey, []);
    byCandGroup.get(cgKey).push(copy);
  });

  byCandGroup.forEach(groupRows => {
    groupRows.sort((a, b) => a._ruleOrder - b._ruleOrder);
    const primaryRow = groupRows[0];
    primaryRow._BackupRows = groupRows.slice(1);
    rawCandidates.push(primaryRow);
  });
  rawCandidates.sort((a, b) => (a._ruleOrder || 0) - (b._ruleOrder || 0));

  const forecast = {};
  const ensure = (rid) => {
    if (!rid) return null;
    if (!forecast[rid]) forecast[rid] = { can: 0, total: 0, runCan: 0 };
    return forecast[rid];
  };
  Object.keys(exhaustedByRule).forEach(rid => {
    if (exhaustedByRule[rid] > 0) {
      ensure(rid).total += exhaustedByRule[rid];
    }
  });

  const usedInSim = {};
  const canTakeRule = (rule) => {
    if (!rule || ((!rule.isActive || rule.autoPausedReason) && !includeInactive)) return false;
    if (rule.sendLimit == null || rule.sendLimit === '') return true;
    const lim = Number(rule.sendLimit);
    if (!Number.isFinite(lim)) return true;
    const rid = rule.id || String(rule.name || '').trim();
    return ((Number((counts && counts[rid]) || 0)) + (usedInSim[rid] || 0)) < lim;
  };

  let totalCan = 0;
  let totalRunCan = 0;
  rawCandidates.forEach(it => {
    const chainRules = [];
    const seenIds = new Set();
    const pushRuleByName = (fname) => {
      const r = byName.get(String(fname || '').trim());
      if (!r) return;
      const rid = r.id || String(r.name || '').trim();
      if (!rid || seenIds.has(rid)) return;
      seenIds.add(rid);
      chainRules.push({ rule: r, rid });
    };
    pushRuleByName(it.filterName);
    if (Array.isArray(it._BackupRows)) {
      it._BackupRows.forEach(b => { if (b && b.filterName) pushRuleByName(b.filterName); });
    }
    chainRules.forEach(({ rid }) => {
      ensure(rid).total += 1;
    });
    for (let i = 0; i < chainRules.length; i++) {
      const { rule, rid } = chainRules[i];
      if (canTakeRule(rule)) {
        usedInSim[rid] = (usedInSim[rid] || 0) + 1;
        ensure(rid).can += 1;
        const isCurParse = !!(currentParseKeys && currentParseKeys.has(candidateIdentityKey(it)));
        if (isCurParse) {
          ensure(rid).runCan += 1;
          totalRunCan += 1;
        }
        totalCan += 1;
        break;
      }
    }
  });

  return { rules: forecast, totalCan, totalRunCan, totalRaw: rawCandidates.length };
}

function recomputeLiveParseDispatchAvailable(rulesOverride, countsOverride) {
  const rules = Array.isArray(rulesOverride) && rulesOverride.length ? rulesOverride : parseForecastRulesCache;
  const counts = countsOverride || parseForecastCountsCache || {};
  const combined = (parseBaseQueueSnapshot.list || []).concat(parseLiveAddedRows || []);
  const curKeys = buildCurrentParseKeySet();
  const tf = pipelineState.parseTimeFrom || '';
  const tt = pipelineState.parseTimeTo || '';
  const sim = simulateQueueForecast(combined, rules, counts, parseForecastDeadMapCache, tf, tt, curKeys, forecastIncludeInactive);
  postParseRuleForecast = sim.rules;
  parseLiveAvailableCount = Number(sim.totalCan) || 0;
  parseLiveRunCanCount = Number(sim.totalRunCan) || 0;
  parseLiveTotalCount = Number(sim.totalRaw) || 0;
  return parseLiveAvailableCount;
}

function formatLiveParseBannerText(rawText, isPausedNow) {
  const txt = String(rawText || '');
  if (!txt || txt.includes('Ошибка') || txt.includes('Синхронизация') || txt.includes('Капча') || txt.includes('Обновите')) {
    return txt;
  }
  const runCanCnt = Number(parseLiveRunCanCount) || 0;
  const availCnt = Number(parseLiveAvailableCount) || 0;
  const totalCnt = Number(parseLiveTotalCount) || 0;
  const queuePart = `${runCanCnt > 0 && runCanCnt === availCnt ? availCnt : (runCanCnt + ' | ' + availCnt)}${availCnt < totalCnt ? ' (' + totalCnt + ')' : ''}`;
  const prefixPause = isPausedNow ? 'Пауза · ' : '';
  const prefixAuto = pipelineState.autoDispatchAfterParse ? '⚡ ' : '';
  return `${prefixPause}${prefixAuto}Спарсено: ${parseExportedCount} · Уже в базе: ${parseSkippedCount} · В отправку: ${queuePart}`;
}
let pendingForecastArgs = null;
function refreshPostParseForecast(dateStr, timeFrom, timeTo, force) {
  const fKey = `${dateStr || ''}|${timeFrom || ''}|${timeTo || ''}`;
  const nowMs = Date.now();
  if (forecastFetchInFlight) {
    pendingForecastArgs = { dateStr, timeFrom, timeTo, force: !!force };
    return;
  }
  if (!force && fKey === lastForecastFetchKey && (nowMs - lastForecastFetchAt) < 12000) return;
  if (force && fKey !== lastForecastFetchKey) {
    postParseRuleForecast = {};
    parseBaseQueueSnapshot = { date: dateStr || '', list: [], loaded: false };
    parseLiveAvailableCount = 0;
    broadcastPipelineState({});
  }
  forecastFetchInFlight = true;
  lastForecastFetchKey = fKey;
  lastForecastFetchAt = nowMs;
  chrome.storage.local.get(['tableSettings', 'localSheetBuffer', 'highlightRules', 'landingSendCounts', 'deadCitiesToday'], (res) => {
    const cfg = res.tableSettings || {};
    const targetUrl = getSheetTargetUrl(cfg);
    const spreadsheetUrl = getSpreadsheetUrl(cfg);
    const localBuf = Array.isArray(res.localSheetBuffer) ? res.localSheetBuffer : [];
    const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
    const counts = res.landingSendCounts || {};
    const todayKey = todayRuStrBg();
    const deadMap = {};
    if (!targetUrl || !rules.length) { forecastFetchInFlight = false; return; }

    const minFrom = parseCrmMin(timeFrom);
    const minTo = parseCrmMin(timeTo);
    const hasTimeFilter = activeSourceModeCache !== 'hh' && (minFrom !== null || minTo !== null);
    const lowMin = minFrom !== null ? minFrom : 0;
    const highMin = minTo !== null ? minTo : 1440;
    const minBound = Math.min(lowMin, highMin);
    const maxBound = Math.max(lowMin, highMin);

    fetchSheetWithRetry(targetUrl, {
      action: 'fetchQueue',
      date: dateStr,
      timeFrom: timeFrom,
      timeTo: timeTo,
      sheetUrl: spreadsheetUrl
    }, 3)
    .then(async (r) => {
      const txt = await r.text();
      try { return JSON.parse(txt); } catch (_) { return null; }
    })
    .then(data => {
      if (data && data.success && Array.isArray(data.queue)) return data.queue;
      return localBuf.filter(r => {
        const added = String(r.addedAt || '').trim();
        const crmD = String(r.crmDate || r.sheetDate || '').trim();
        const st = String(r.status || '').toLowerCase();
        return (!dateStr || crmD === dateStr || added.startsWith(dateStr)) && st !== 'отправлено' && st !== 'дубль' && st !== 'без лендинга' && !st.startsWith('пропущен');
      });
    })
    .catch(() => [])
    .then(queueList => {
      forecastFetchInFlight = false;
      if (pendingForecastArgs) {
        const nextArgs = pendingForecastArgs;
        pendingForecastArgs = null;
        const nextKey = `${nextArgs.dateStr || ''}|${nextArgs.timeFrom || ''}|${nextArgs.timeTo || ''}`;
        if (nextKey !== fKey || nextArgs.force) {
          refreshPostParseForecast(nextArgs.dateStr, nextArgs.timeFrom, nextArgs.timeTo, true);
          return;
        }
      }
      if (pipelineState.dispatching || pipelineState.paused) return;
      if (!Array.isArray(queueList) || !queueList.length) {
        parseBaseQueueSnapshot = { date: dateStr || '', list: [], loaded: true };
        parseForecastRulesCache = rules;
        parseForecastCountsCache = counts;
        parseForecastDeadMapCache = deadMap;
        postParseRuleForecast = {};
        parseLiveAvailableCount = 0;
        parseLiveRunCanCount = 0;
        dispatchStatusSyncFailed = false;
        isFinishingDispatch = false;
        broadcastPipelineState({});
        return;
      }

      parseBaseQueueSnapshot = { date: dateStr || '', list: queueList.slice(), loaded: true };
      parseForecastRulesCache = rules;
      parseForecastCountsCache = counts;
      parseForecastDeadMapCache = deadMap;
      const sim = simulateQueueForecast(queueList, rules, counts, deadMap, timeFrom, timeTo, buildCurrentParseKeySet(), forecastIncludeInactive);
      postParseRuleForecast = sim.rules;
          parseLiveAvailableCount = Number(sim.totalCan) || 0;
      parseLiveRunCanCount = Number(sim.totalRunCan) || 0;
      parseLiveTotalCount = Number(sim.totalRaw) || 0;
      const patch = {};
      if ((pipelineState.parsing || pipelineState.parsePaused) && pipelineState.parseStatusText) {
        if (parseLiveAddedRows.length > 0) {
          recomputeLiveParseDispatchAvailable(rules, counts);
        }
        patch.parseStatusText = formatLiveParseBannerText(pipelineState.parseStatusText, pipelineState.parsePaused);
      }
      broadcastPipelineState(patch);
    });
  });
}

function estimateRemainingSec(info) {
  const eff = info || getEffectiveDispatchRemaining();
  if (eff.effectiveRem <= 0) return 0;
  const elapsed = getDispatchElapsedSec();
  let secPerItem = dispatchAvgSecPerItem || 14;
  if (dispatchLandingDoneCount >= 2 && elapsed > 3) {
    const currentPace = (elapsed / dispatchLandingDoneCount) * Math.max(1, sheetDispatchConcurrency);
    secPerItem = Math.max(3, Math.min(60, secPerItem * 0.45 + currentPace * 0.55));
  }
  const parallelEst = (eff.landingCount * secPerItem) / Math.max(1, sheetDispatchConcurrency);
  return Math.max(eff.rateFloorSec, parallelEst) + eff.partnerGroupsCount * 2;
}

function formatDispatchProgressText() {
  const eff = getEffectiveDispatchRemaining();
  const rem = eff.effectiveRem;
  const doneCnt = (Number(dispatchStats.sent) || 0) + (Number(dispatchStats.dup) || 0) + (Number(dispatchStats.err) || 0);
  const totalRunCount = Math.max(dispatchInitialTotalCount || 0, doneCnt + rem);
  const noCityPart = dispatchStats.noCity ? ` · Нет города: ${dispatchStats.noCity}` : '';
  const prefixPause = pipelineState.paused ? 'Пауза · ' : '';
  const dupPart = dispatchStats.dup > 0 ? ` · Дубли: ${dispatchStats.dup}` : '';
  const errPart = dispatchStats.err > 0 ? ` · Ошибки: ${dispatchStats.err}` : '';
  return `${prefixPause}Отправлено: ${dispatchStats.sent}${dupPart}${errPart}${noCityPart} · Осталось: ${rem} из ${totalRunCount}`;
}

function postSheetStatusBatchWithRetry(targetUrl, spreadsheetUrl, updates, attempt) {
  const tryNum = attempt || 1;
  const ctrl = new AbortController();
  const abortTimer = setTimeout(() => ctrl.abort(), 35000);
  return fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    signal: ctrl.signal,
    body: JSON.stringify({
      action: 'batchUpdateStatus',
      sheetUrl: spreadsheetUrl,
      updates: updates.map(u => ({
        sheetName: u.sheetName || u.sheetDate || u.crmDate || '',
        crmDate: u.crmDate || '',
        addedAt: u.addedAt || '',
        phone: u.phone || '',
        filterName: u.filterName || '',
        rowIndex: u.rowIndex || 0,
        status: u.status || 'Отправлено',
        comment: u.comment || ''
      }))
    })
  })
  .then(async (r) => {
    const txt = await r.text();
    clearTimeout(abortTimer);
    let parsed = null;
    try { parsed = JSON.parse(txt); } catch (_) {}
    if (!r.ok || !parsed || parsed.success === false) {
      throw new Error('batchUpdateStatus failed');
    }
    return parsed;
  })
  .catch(() => {
    clearTimeout(abortTimer);
    if (tryNum >= 4) return null;
    const delayMs = tryNum === 1 ? 3000 : (tryNum === 2 ? 6000 : 12000);
    return new Promise(res => setTimeout(res, delayMs))
      .then(() => postSheetStatusBatchWithRetry(targetUrl, spreadsheetUrl, updates, tryNum + 1));
  });
}

function coalesceStatusUpdates(list) {
  const map = new Map();
  const result = [];
  list.forEach(u => {
    if (!u) return;
    const key = (u.rowIndex ? ('r:' + u.rowIndex) : ('p:' + normalizePhoneKey(u.phone))) + '::' + String(u.filterName || '').trim();
    if (map.has(key)) {
      result[map.get(key)] = u;
    } else {
      map.set(key, result.length);
      result.push(u);
    }
  });
  return result;
}

function flushPendingSheetStatuses() {
  if (sheetStatusFlushTimer) {
    clearTimeout(sheetStatusFlushTimer);
    sheetStatusFlushTimer = null;
  }
  // Если уже идёт отправка — не плодим очередь из десятков мелких запросов: всё накопится и уйдёт одной пачкой сразу после текущего
  if (statusFlushInFlight || !pendingSheetStatusUpdates.length) return statusFlushChain;
  statusFlushInFlight = true;

  const drainLoop = () => new Promise((resolve) => {
    const step = () => {
      if (!pendingSheetStatusUpdates.length) {
        persistPendingStatuses();
        statusFlushInFlight = false;
        resolve();
        return;
      }
      const coalesced = coalesceStatusUpdates(pendingSheetStatusUpdates.splice(0, pendingSheetStatusUpdates.length));
      const updates = coalesced.slice(0, 60);
      if (coalesced.length > 60) {
        pendingSheetStatusUpdates.unshift(...coalesced.slice(60));
      }
      persistPendingStatuses();
      chrome.storage.local.get(['tableSettings', 'localSheetBuffer'], (res) => {
        const cfg = res.tableSettings || {};
        const targetUrl = getSheetTargetUrl(cfg);
        const spreadsheetUrl = getSpreadsheetUrl(cfg);
        const localBuf = Array.isArray(res.localSheetBuffer) ? res.localSheetBuffer : [];
        let changed = false;
        updates.forEach(upd => {
          localBuf.forEach(r => {
            if (r.filterName === upd.filterName && normalizePhoneKey(r.phone) === normalizePhoneKey(upd.phone)) {
              r.status = upd.status;
              changed = true;
            }
          });
        });
        if (changed) chrome.storage.local.set({ localSheetBuffer: localBuf });

        if (!targetUrl) { step(); return; }
        postSheetStatusBatchWithRetry(targetUrl, spreadsheetUrl, updates, 1).then(async (resp) => {
          if (!resp && updates.length > 5) {
            let anyFailed = [];
            for (let i = 0; i < updates.length; i += 5) {
              const chunk = updates.slice(i, i + 5);
              const subResp = await postSheetStatusBatchWithRetry(targetUrl, spreadsheetUrl, chunk, 2);
              if (!subResp) anyFailed = anyFailed.concat(chunk);
            }
            if (anyFailed.length > 0) {
              failedSheetStatusUpdates = coalesceStatusUpdates(failedSheetStatusUpdates.concat(anyFailed));
              dispatchStatusSyncFailed = true;
            }
            persistFailedStatuses();
            return;
          }
          if (!resp) {
            failedSheetStatusUpdates = coalesceStatusUpdates(failedSheetStatusUpdates.concat(updates));
            dispatchStatusSyncFailed = true;
            persistFailedStatuses();
          } else if (failedSheetStatusUpdates.length > 0) {
            const retryNow = failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length);
            persistFailedStatuses();
            pendingSheetStatusUpdates.push(...retryNow);
          } else {
            persistFailedStatuses();
          }
        }).finally(() => {
          notifyKuperTabsRefreshPins(false);
          step();
        });
      });
    };
    step();
  });

  statusFlushChain = statusFlushChain.then(drainLoop, drainLoop);
  return statusFlushChain;
}

function batchUpdateMainSheetStatuses(updates, immediate) {
  if (!updates || !updates.length) return;
  recordDispatchAnalyticsBatch(updates);
  if (pipelineState.dispatching) scheduleDispatchCheckpoint();
  pendingSheetStatusUpdates.push(...updates);
  persistPendingStatuses();
  if (statusFlushInFlight) return;
  if (immediate || pendingSheetStatusUpdates.length >= 25) {
    flushPendingSheetStatuses();
    return;
  }
  if (!sheetStatusFlushTimer) {
    sheetStatusFlushTimer = setTimeout(flushPendingSheetStatuses, 4000);
  }
}

function updateSheetItemStatus(item, newStatus, comment) {
  if (!item) return;
  batchUpdateMainSheetStatuses([Object.assign({}, item, { status: newStatus, comment: comment || '' })], false);
}

function addRuleSendCountByDelta(ruleId, delta, lastItemSnap) {
  if (!ruleId || !(delta > 0)) return Promise.resolve();
  pendingCountDeltaByRule[ruleId] = (pendingCountDeltaByRule[ruleId] || 0) + delta;
  const job = () => new Promise((resolve) => {
    chrome.storage.local.get(['landingSendCounts', 'highlightRules', 'landingLastByRule', 'landingLastCandidate', 'tableLastByRule', 'tableLastCandidate'], (res) => {
      const counts = Object.assign({}, res.landingSendCounts || {});
      counts[ruleId] = (Number(counts[ruleId]) || 0) + delta;
      const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
      const prevCountVal = (Number(counts[ruleId]) || 0) - delta;
      rules.forEach(r => {
        if (!r || r.id !== ruleId) return;
        const lim = r.sendLimit == null || r.sendLimit === '' ? null : Number(r.sendLimit);
        if (lim != null && Number.isFinite(lim) && counts[ruleId] >= lim && prevCountVal < lim) {
          recordNotificationEvent(
            'Лимит фильтра исчерпан',
            `${r.name || 'Фильтр'} (${counts[ruleId]} / ${lim}) — фильтр на паузе по лимиту, остаток оставлен в «Ожидает»`,
            'warn',
            true,
            null,
            { ruleId: ruleId, ruleName: r.name || '' }
          );
        }
      });
      const toSave = { landingSendCounts: counts };
      if (lastItemSnap) {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const sentAt = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const fallbackSort = (res.tableLastByRule && res.tableLastByRule[ruleId] && res.tableLastByRule[ruleId].sort)
          || (res.tableLastCandidate && res.tableLastCandidate.sort)
          || '';
        const snap = {
          name: lastItemSnap.cleanName || lastItemSnap.rawName || '',
          phone: lastItemSnap.phone || '',
          role: lastItemSnap.role || '',
          city: lastItemSnap.city || '',
          date: lastItemSnap.crmDate || '',
          time: lastItemSnap.crmTime || '',
          sort: lastItemSnap._sortLabel || currentDispatchSortLabel || fallbackSort,
          sentAt: sentAt,
          filters: [lastItemSnap.filterName || '']
        };
        const byRule = Object.assign({}, res.landingLastByRule || {});
        byRule[ruleId] = snap;
        toSave.landingLastByRule = byRule;
        toSave.landingLastCandidate = snap;
      }
      chrome.storage.local.set(toSave, () => {
        pendingCountDeltaByRule[ruleId] = Math.max(0, (pendingCountDeltaByRule[ruleId] || delta) - delta);
        resolve();
      });
    });
  });
  sendCountWriteChain = sendCountWriteChain.then(job, job);
  return sendCountWriteChain;
}

function bumpRuleSendCountInStorage(ruleId, itemSnap) {
  return addRuleSendCountByDelta(ruleId, 1, itemSnap);
}

function candidatePassesRuleNameCheck(item, rule) {
  const { firstName, lastName } = splitCleanName(item.cleanName || item.rawName || '');
  if (!firstName || firstName.length < 2 || isJunkNameTokenBg(firstName)) return false;
  if (lastName && isJunkNameTokenBg(lastName)) return false;
  const strict = (rule && rule.strictNameCheck !== undefined) ? rule.strictNameCheck !== false : true;
  if (strict && (!lastName || lastName.length < 2)) return false;
  return true;
}

function peerRowIdentityKey(row) {
  if (!row) return '';
  return (row.rowIndex ? ('r:' + row.rowIndex) : ('p:' + normalizePhoneKey(row.phone))) + '::' + String(row.filterName || '').trim();
}

function skipSameGroupQueuedItemsForCandidate(candKey, groupId, settledRow) {
  if (!groupId || groupId === '__none__') return;
  const winnerFilter = (settledRow && settledRow.filterName) ? String(settledRow.filterName).trim() : '';
  const winnerKey = peerRowIdentityKey(settledRow);
  const winnerComment = winnerFilter ? `Приоритет группы: отправлен в «${winnerFilter}»` : 'Приоритет группы';
  const seenKeys = new Set();
  if (winnerKey) seenKeys.add(winnerKey);
  const toSkipUpdates = [];

  const addSkip = (row) => {
    if (!row) return;
    if (row._alreadyFinalStatus) return; // не перетираем уже выставленный «Дубль» или «Отправлено»
    const rk = peerRowIdentityKey(row);
    if (!rk || seenKeys.has(rk)) return;
    if (winnerFilter && String(row.filterName || '').trim() === winnerFilter && row.rowIndex === settledRow.rowIndex) return;
    seenKeys.add(rk);
    toSkipUpdates.push(Object.assign({}, row, { status: 'Пропущен', comment: winnerComment }));
  };

  for (let i = sheetDispatchQueue.length - 1; i >= 0; i--) {
    const qItem = sheetDispatchQueue[i];
    if (qItem._candKey === candKey && qItem._groupId === groupId) {
      sheetDispatchQueue.splice(i, 1);
      addSkip(qItem);
    }
  }
  if (settledRow && Array.isArray(settledRow._BackupRows)) {
    settledRow._BackupRows.forEach(addSkip);
  }
  if (settledRow && Array.isArray(settledRow._GroupPeerRows)) {
    settledRow._GroupPeerRows.forEach(addSkip);
  }
  if (toSkipUpdates.length > 0) {
    batchUpdateMainSheetStatuses(toSkipUpdates);
  }
}

function activateFallbackForCandidate(item, rules, counts, prevWasFinalStatus) {
  const carryPeers = [];
  const seenPeerKeys = new Set();
  const pushPeer = (r) => {
    if (!r) return;
    const k = peerRowIdentityKey(r);
    if (!k || seenPeerKeys.has(k)) return;
    seenPeerKeys.add(k);
    carryPeers.push(r);
  };
  if (Array.isArray(item._GroupPeerRows)) item._GroupPeerRows.forEach(pushPeer);
  if (!prevWasFinalStatus) {
    pushPeer(item);
  } else {
    item._alreadyFinalStatus = true;
  }

  if (Array.isArray(item._BackupRows) && item._BackupRows.length > 0) {
    while (item._BackupRows.length > 0) {
      const nextRow = item._BackupRows.shift();
      const nextRule = rules.find(r => r && String(r.name || '').trim() === String(nextRow.filterName || '').trim());
      if (nextRule && nextRule.isActive && !nextRule.autoPausedReason && getRuleEffectiveLink(nextRule) && candidatePassesRuleNameCheck(nextRow, nextRule) && ruleMatchesCandidateSets(nextRule, nextRow)) {
        const lim = nextRule.sendLimit == null || nextRule.sendLimit === '' ? null : Number(nextRule.sendLimit);
        const exhausted = lim != null && ((Number(counts[nextRule.id]) || 0) + (inFlightByRule[nextRule.id] || 0)) >= lim;
        if (!exhausted) {
          nextRow._BackupRows = item._BackupRows;
          nextRow._GroupPeerRows = carryPeers.filter(p => peerRowIdentityKey(p) !== peerRowIdentityKey(nextRow));
          nextRow._fromFallbackFrom = item.filterName || item._fromFallbackFrom || '';
          sheetDispatchQueue.push(nextRow);
          return true;
        }
      }
      pushPeer(nextRow);
      updateSheetItemStatus(nextRow, 'Ожидает', 'Лимит фильтра');
    }
  }

  const groupId = item._groupId;
  if (!groupId || groupId === '__none__') return false;
  const triedArr = Array.isArray(item._triedRuleIds)
    ? item._triedRuleIds.slice()
    : (item._triedRuleIds instanceof Set ? Array.from(item._triedRuleIds) : []);
  const groupRules = rules.filter(r => r && r.groupId === groupId && r.isActive && !r.autoPausedReason && getRuleEffectiveLink(r));
  for (const r of groupRules) {
    const rKey = r.id || r.name;
    if (triedArr.includes(rKey)) continue;
    const lim = r.sendLimit == null || r.sendLimit === '' ? null : Number(r.sendLimit);
    if (lim != null && (Number(counts[r.id]) || 0) >= lim) continue;
    if (!candidatePassesRuleNameCheck(item, r)) continue;
    if (!ruleMatchesCandidateSets(r, item)) continue;
    triedArr.push(rKey);
    const cloneItem = Object.assign({}, item, {
      filterName: r.name,
      _ruleId: r.id,
      _triedRuleIds: triedArr
    });
    cloneItem._GroupPeerRows = carryPeers;
    sheetDispatchQueue.push(cloneItem);
    return true;
  }
  return false;
}

// Мгновенная пакетная отправка кандидатов в таблицу партнёра (поддерживает 2 графы: partnerPostUrl + partnerSheetUrl)
function launchPartnerSheetBatch(batchItems, rule) {
  if (!batchItems || !batchItems.length) return;
  sheetDispatchActive += batchItems.length;
  markRuleRateStart(rule);
  broadcastPipelineState({
    dispatching: true,
    dispatchStatusText: formatDispatchProgressText()
  });

  chrome.storage.local.get(['tableSettings', 'landingSendCounts', 'highlightRules'], (res) => {
    const cfg = res.tableSettings || {};
    const mainScriptUrl = getSheetTargetUrl(cfg);
    const counts = res.landingSendCounts || {};
    const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
    const sentSoFar = Number(counts[rule.id]) || 0;
    const lim = (rule.sendLimit == null || rule.sendLimit === '') ? null : Number(rule.sendLimit);
    const remainingLimit = lim != null ? Math.max(0, lim - sentSoFar) : null;

    if (remainingLimit !== null && remainingLimit <= 0) {
      markRuleRateFinish(rule);
      sheetDispatchActive = Math.max(0, sheetDispatchActive - batchItems.length);
      batchItems.forEach(it => {
        activateFallbackForCandidate(it, rules, counts);
      });
      pumpSheetDispatch();
      return;
    }

    const preparedItems = batchItems.map(it => {
      const { firstName, lastName } = splitCleanName(it.cleanName || it.rawName);
      const cityCfg = parseCitySyntax(rule, it.city);
      const cleanFull = [firstName, lastName].filter(Boolean).join(' ');
      return {
        cleanName: cleanFull,
        fullName: cleanFull,
        rawName: it.rawName || '',
        phone: it.phone || '',
        role: it.role || '',
        city: cityCfg.cityToPass || it.city || '',
        rowIndex: it.rowIndex || 0,
        sheetName: it.sheetName || it.crmDate || ''
      };
    });

    const pSheet = (rule.partnerSheetUrl && rule.partnerSheetUrl.trim()) || (rule.link && rule.link.trim()) || '';
    const endpointUrl = mainScriptUrl;
    if (!endpointUrl) {
      markRuleRateFinish(rule);
      sheetDispatchActive = Math.max(0, sheetDispatchActive - batchItems.length);
      dispatchStats.err += batchItems.length;
      broadcastPipelineState({ dispatching: pipelineState.dispatching, dispatchStatusText: 'Не указан URL Google Apps Script в Базе данных' });
      pumpSheetDispatch();
      return;
    }

    fetchWithTimeout(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify({
        action: 'appendPartnerBatch',
        clientToday: todayRuStrBg(),
        partnerSheetUrl: pSheet,
        maxToAdd: remainingLimit,
        items: preparedItems
      })
    })
    .then(r => r.json())
    .then(async (data) => {
      markRuleRateFinish(rule);
      sheetDispatchActive = Math.max(0, sheetDispatchActive - batchItems.length);
      if (!data || data.success === false) {
        dispatchStats.err += batchItems.length;
        const errUpdates = batchItems.map(it => Object.assign({}, it, { status: 'Ошибка', comment: 'Ошибка таблицы партнёра' }));
        batchUpdateMainSheetStatuses(errUpdates);
        broadcastPipelineState({ dispatching: pipelineState.dispatching, dispatchStatusText: formatDispatchProgressText() });
        pumpSheetDispatch();
        return;
      }

      const results = Array.isArray(data.results) ? data.results : [];
      const mainStatusUpdates = [];
      let addedCount = 0;
      let lastAddedItem = null;

      for (let idx = 0; idx < batchItems.length; idx++) {
        const it = batchItems[idx];
        const rInfo = results[idx] || { status: 'ok' };
        if (rInfo.status === 'ok') {
          addedCount += 1;
          dispatchStats.sent += 1;
          recordRuleDispatchOutcome(rule.id, rule.name, 'ok', false, (it && it.city) || '');
          lastAddedItem = it;
          mainStatusUpdates.push(Object.assign({}, it, { status: 'Отправлено', comment: 'Таблица партнёра' }));
          skipSameGroupQueuedItemsForCandidate(it._candKey, it._groupId, it);
        } else if (rInfo.status === 'skip') {
          dispatchStats.dup += 1;
          recordRuleDispatchOutcome(rule.id, rule.name, 'dup', false);
          mainStatusUpdates.push(Object.assign({}, it, { status: 'Дубль', comment: 'Уже есть у партнёра' }));
          activateFallbackForCandidate(it, rules, Object.assign({}, counts, { [rule.id]: sentSoFar + addedCount }), true);
        } else if (rInfo.status === 'limit') {
          mainStatusUpdates.push(Object.assign({}, it, { status: 'Ожидает', comment: 'Лимит фильтра' }));
          activateFallbackForCandidate(it, rules, Object.assign({}, counts, { [rule.id]: sentSoFar + addedCount }));
        } else {
          dispatchStats.err += 1;
          recordRuleDispatchOutcome(rule.id, rule.name, 'err', true);
          mainStatusUpdates.push(Object.assign({}, it, { status: 'Ошибка', comment: 'Ошибка таблицы партнёра' }));
        }
      }

      if (mainStatusUpdates.length > 0) {
        batchUpdateMainSheetStatuses(mainStatusUpdates);
        notifyKuperTabsRefreshPins(false);
      }
      if (addedCount > 0) {
        await addRuleSendCountByDelta(rule.id, addedCount, lastAddedItem);
      }
      broadcastPipelineState({
        dispatching: pipelineState.dispatching,
        dispatchStatusText: formatDispatchProgressText()
      });
      pumpSheetDispatch();
    })
    .catch(() => {
      markRuleRateFinish(rule);
      sheetDispatchActive = Math.max(0, sheetDispatchActive - batchItems.length);
      dispatchStats.err += batchItems.length;
      const errUpdates = batchItems.map(it => Object.assign({}, it, { status: 'Ошибка', comment: 'Ошибка таблицы партнёра' }));
      batchUpdateMainSheetStatuses(errUpdates);
      broadcastPipelineState({
        dispatching: pipelineState.dispatching,
        dispatchStatusText: formatDispatchProgressText()
      });
      pumpSheetDispatch();
    });
  });
}

function launchDispatchItem(item, rule) {
  sheetDispatchActive += 1;
  const inflightRuleId = rule && rule.id;
  if (inflightRuleId) inFlightByRule[inflightRuleId] = (inFlightByRule[inflightRuleId] || 0) + 1;
  const releaseInFlight = () => {
    if (inflightRuleId) inFlightByRule[inflightRuleId] = Math.max(0, (inFlightByRule[inflightRuleId] || 1) - 1);
  };
  markRuleRateStart(rule);
  broadcastPipelineState({
    dispatching: true,
    dispatchStatusText: formatDispatchProgressText()
  });

  const { firstName, lastName } = splitCleanName(item.cleanName || item.rawName);
  const extractPatronymicBg = (...sources) => {
    const patRe = /(вич|ыч|вна|чна|ична|оглы|кызы)$/i;
    for (let s = 0; s < sources.length; s++) {
      const toks = String(sources[s] || '').replace(/[^А-ЯЁа-яё\-\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
      const hit = toks.find(t => t.length >= 4 && patRe.test(t) && t.toLowerCase() !== String(firstName || '').toLowerCase() && t.toLowerCase() !== String(lastName || '').toLowerCase());
      if (hit) return hit.charAt(0).toUpperCase() + hit.slice(1).toLowerCase();
    }
    return '';
  };
  const middleName = extractPatronymicBg(item.cleanName, item.rawName);
  const cityCfg = parseCitySyntax(rule, item.city);
  const macroData = {
    macroFirstName: firstName,
    macroLastName: lastName,
    macroMiddleName: middleName,
    macroGender: item.gender === 'Ж' ? 'Ж' : 'М',
    macroPhone: item.phone || '',
    macroCity: cityCfg.cityToPass || item.city || '',
    macroCityCarousel: cityCfg.useCarousel,
    macroCityIndex: cityCfg.cityIndex || 0,
    macroRole: getEffectiveRoleForDispatch(rule, item),
    macroAutoSubmit: true
  };

  const targetLandingUrl = getRuleEffectiveLink(rule);

  // Передаём реальный windowId основного окна CRM, чтобы лендинги открывались в отдельных окнах (1..sheetDispatchWindows)
  resolveMainCrmWindowId().then((crmWinId) => {
    return claimLandingWindow(crmWinId, true, targetLandingUrl, sheetDispatchWindows).then((slot) => ({ slot, crmWinId }));
  }).then(({ slot, crmWinId }) => {
    if (!slot) {
      releaseInFlight();
      markRuleRateFinish(rule);
      sheetDispatchActive = Math.max(0, sheetDispatchActive - 1);
      dispatchStats.err += 1;
      pumpSheetDispatch();
      return;
    }
    const onTabReady = (tab) => {
      if (!tab) {
        releaseInFlight();
        markRuleRateFinish(rule);
        sheetDispatchActive = Math.max(0, sheetDispatchActive - 1);
        dispatchStats.err += 1;
        pumpSheetDispatch();
        return;
      }
      pendingMacros[tab.id] = macroData;
      const done = (res) => {
        markRuleRateFinish(rule);
        sheetDispatchActive = Math.max(0, sheetDispatchActive - 1);
        const status = res && res.status ? res.status : (res && res.success ? 'ok' : 'fail');
        dispatchLandingDoneCount += 1;
        chrome.storage.local.get(['highlightRules', 'landingSendCounts', 'deadCitiesToday'], async (stRes) => {
          const rules = Array.isArray(stRes.highlightRules) ? stRes.highlightRules : [];
          cachedRulesForProgress = rules;
          const counts = stRes.landingSendCounts || {};
          cachedSendCountsForProgress = Object.assign({}, counts);
          const normTargetCity = normalizeFioKey(cityCfg.cityToPass || item.city || '');
          const deadKey = (rule.id || rule.name) + '::' + normTargetCity;

          if (status === 'ok') {
            dispatchStats.sent += 1;
            recordRuleDispatchOutcome(rule.id, rule.name, 'ok', false, (cityCfg && cityCfg.cityToPass) || (item && item.city) || '');
            if (normTargetCity) sessionCityFailCounts[deadKey] = 0;
            await bumpRuleSendCountInStorage(rule.id, item);
            const okComment = item._fromFallbackFrom ? `Резерв (после: ${item._fromFallbackFrom})` : 'Лендинг';
            updateSheetItemStatus(item, 'Отправлено', okComment);
            skipSameGroupQueuedItemsForCandidate(item._candKey, item._groupId, item);
          } else if (status === 'skip') {
            dispatchStats.dup += 1;
            recordRuleDispatchOutcome(rule.id, rule.name, 'dup', false);
            const hasFb = activateFallbackForCandidate(item, rules, counts, true);
            updateSheetItemStatus(item, 'Дубль', hasFb ? 'Уже есть у партнёра → резерв' : 'Уже есть у партнёра');
          } else {
            dispatchStats.err += 1;
            const isNoCity = (status === 'city_not_found');
            const isManualClose = !!(res && res.closed);
            recordRuleDispatchOutcome(rule.id, rule.name, 'err', !isNoCity && !isManualClose, cityCfg.cityToPass || item.city || '');
            let noCityHasFb = false;
            if (isNoCity) {
              noCityHasFb = activateFallbackForCandidate(item, rules, counts, false);
            }
            const errComment = isNoCity
              ? `Нет города: ${cityCfg.cityToPass || item.city || ''}${noCityHasFb ? ' → резерв' : ''}`
              : (isManualClose ? 'Вкладка закрыта вручную' : (res && res.timedOut ? 'Таймаут 90с' : 'Сбой отправки формы'));
            updateSheetItemStatus(item, 'Ошибка', errComment);
            if (isNoCity && normTargetCity) {
              sessionCityFailCounts[deadKey] = (sessionCityFailCounts[deadKey] || 0) + 1;
              if (sessionCityFailCounts[deadKey] >= 3 && !sessionDeadCities[deadKey]) {
                const alts = rules
                  .filter(r => r && r.isActive && !r.autoPausedReason && r.id !== rule.id && getRuleEffectiveLink(r) && ruleMatchesCandidateSets(r, item))
                  .map(r => r.name);
                const blockedCityLabel = cityCfg.cityToPass || item.city || '';
                sessionDeadCities[deadKey] = {
                  ruleName: rule.name,
                  cityToPass: blockedCityLabel,
                  skipped: 0,
                  altFilters: new Set(alts)
                };
                persistPausedCityToRule(rule.id, blockedCityLabel, normTargetCity, 'Нет на лендинге');
                recordNotificationEvent(
                  'Город не найден (3 раза)',
                  `${rule.name} — ${blockedCityLabel}: остальные анкеты по этому городу пропущены до конца текущего прогона`,
                  'warn',
                  true
                );
              }
            }
          }
          releaseInFlight();
          notifyKuperTabsRefreshPins(false);
          broadcastPipelineState({
            dispatching: pipelineState.dispatching,
            dispatchStatusText: formatDispatchProgressText()
          });
          pumpSheetDispatch();
        });
      };
      // Тайм-аут 90 секунд: если вкладка не смогла отправиться сама, settleLanding оставляет её открытой
      // (так как status === 'fail', chrome.tabs.remove не вызывается) и записывает в lateLanding!
      landingWaiters[tab.id] = {
        sendResponse: done,
        background: true,
        crmWindowId: crmWinId,
        crmTabId: null,
        prevActiveTabId: slot.prevActiveTabId || null,
        token: 'sd_' + Date.now(),
        sheetItem: item,
        ruleId: rule.id,
        focusWindow: rule.focusWindow === true,
        tookFocus: false,
        timer: setTimeout(() => {
          chrome.tabs.get(tab.id, (tabInfo) => {
            if (landingWaiters[tab.id]) landingWaiters[tab.id]._timedOut = true;
            settleLanding(tab.id, false, tabInfo || tab);
          });
        }, 90000)
      };
    };

    if (slot.tab) {
      onTabReady(slot.tab);
    } else {
      const hasActiveInWin = Object.values(landingWaiters).some(w => w && w.landingWindowId === slot.windowId);
      safeCreateTab({ windowId: slot.singleWindow ? null : slot.windowId, url: targetLandingUrl, active: (slot.singleWindow && !IS_ANDROID_BROWSER) ? false : !hasActiveInWin }, (createdTab) => {
        onTabReady(createdTab);
        if (createdTab && landingWaiters[createdTab.id]) {
          landingWaiters[createdTab.id].landingWindowId = createdTab.windowId || slot.windowId;
        }
      });
    }
  });
}

let kuperPinsRefreshTimer = null;
function notifyKuperTabsRefreshPins(immediate) {
  const fire = () => {
    chrome.tabs.query({ url: '*://*.kuper.ru/*' }, (tabs) => {
      (tabs || []).forEach((t) => {
        chrome.tabs.sendMessage(t.id, { action: 'refreshSheetCardStatuses' }, () => void chrome.runtime.lastError);
      });
    });
    chrome.tabs.query({ url: '*://*.hh.ru/*' }, (tabs) => {
      (tabs || []).forEach((t) => {
        chrome.tabs.sendMessage(t.id, { action: 'refreshHhDecorations' }, () => void chrome.runtime.lastError);
      });
    });
  };
  if (immediate) {
    clearTimeout(kuperPinsRefreshTimer);
    fire();
    return;
  }
  clearTimeout(kuperPinsRefreshTimer);
  kuperPinsRefreshTimer = setTimeout(fire, 1500);
}

function finishDispatchQueueIfDone() {
  if (sheetDispatchQueue.length === 0 && sheetDispatchActive === 0) {
    if (isFinishingDispatch) return true;
    isFinishingDispatch = true;
    const elapsedSec = getDispatchElapsedSec();
    dispatchActiveElapsedMs = 0;
    dispatchLastResumeMs = 0;
    const durText = formatDurationRu(elapsedSec);
    if (dispatchLandingDoneCount >= 2 && elapsedSec > 3) {
      const observed = (elapsedSec / dispatchLandingDoneCount) * Math.max(1, sheetDispatchConcurrency);
      dispatchAvgSecPerItem = Math.max(3, Math.min(60, dispatchAvgSecPerItem * 0.5 + observed * 0.5));
      chrome.storage.local.set({ dispatchAvgSecPerItem: dispatchAvgSecPerItem });
    }

    if (failedSheetStatusUpdates.length > 0) {
      pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
    }
    dispatchStatusSyncFailed = false;
    const hasPendingSync = pendingSheetStatusUpdates.length > 0 || statusFlushInFlight;
    if (hasPendingSync) {
      broadcastPipelineState({
        dispatching: true,
        dispatchStatusText: 'Обновление статусов в Базе данных…'
      });
    }
    flushPendingSheetStatuses();

    Promise.race([
      statusFlushChain,
      new Promise((resolve) => setTimeout(() => {
        dispatchStatusSyncFailed = true;
        statusFlushInFlight = false;
        statusFlushChain = Promise.resolve();
        resolve();
      }, 75000))
    ]).then(() => {
      if (failedSheetStatusUpdates.length > 0 || pendingSheetStatusUpdates.length > 0) {
        dispatchStatusSyncFailed = true;
      }
      isFinishingDispatch = false;
      const totalProcessed = dispatchStats.sent + dispatchStats.dup + dispatchStats.err;
      const pacePerMin = totalProcessed > 0 && elapsedSec > 0 ? (totalProcessed / elapsedSec) * 60 : 0;
      const paceStr = pacePerMin > 0 ? ` (~${pacePerMin < 1 ? pacePerMin.toFixed(1) : Math.round(pacePerMin)} анк./мин)` : '';

      const deadNotes = Object.values(sessionDeadCities).map(d => {
        const alts = Array.from(d.altFilters || []);
        let hint = alts.length ? ` → подойдут: ${alts.slice(0, 3).join(', ')}` : '';
        const low = String(d.cityToPass || '').toLowerCase();
        if (!hint && (low.includes('петербург') || low === 'спб')) hint = ' → можно заменить на ЛО/Бугры';
        else if (!hint && low.includes('москва')) hint = ' → можно заменить на МО';
        return `${d.ruleName} (${d.cityToPass}: -${d.skipped + 3}${hint})`;
      });
      const noCityPart = dispatchStats.noCity ? ` · Нет города: ${dispatchStats.noCity}` : '';
      const unsyncedCnt = failedSheetStatusUpdates.length + pendingSheetStatusUpdates.length;
      const syncPart = totalProcessed > 0
        ? (dispatchStatusSyncFailed
            ? (unsyncedCnt > 0 ? ` · Не обновилось статусов в Базе: ${unsyncedCnt}` : ' · Часть статусов не обновилась в Базе данных')
            : ' · Статусы в Базе данных обновлены')
        : '';
      const deadSuffix = deadNotes.length ? ` · Не найдены города: ${deadNotes.join('; ')}` : '';
      const dupPart = dispatchStats.dup > 0 ? ` · Дубли: ${dispatchStats.dup}` : '';
      const errPart = dispatchStats.err > 0 ? ` · Ошибки: ${dispatchStats.err}` : '';
      const summary = `Отправлено: ${dispatchStats.sent}${dupPart}${errPart}${noCityPart} · Время: ${durText}${paceStr}${syncPart}${deadSuffix}`;

      recordRunHistoryEntry({
        date: todayRuStrBg(),
        stage: 'Автоотправка',
        startedAt: dispatchStartedAtStr || nowTimeStrBg(),
        finishedAt: nowTimeStrBg(),
        durationText: durText + paceStr,
        sent: dispatchStats.sent,
        dup: dispatchStats.dup,
        err: dispatchStats.err,
        noCity: dispatchStats.noCity,
        threadsInfo: `${sheetDispatchConcurrency} пот. / ${sheetDispatchWindows} окн.`,
        note: deadNotes.join('; ')
      });

      broadcastPipelineState({
        dispatching: false,
        paused: false,
        pausedCount: 0,
        dispatchStatusText: summary
      });
      const autoHasIssues = !!dispatchStatusSyncFailed || ((Number(dispatchStats && dispatchStats.err) || 0) > 0);
      recordNotificationEvent('Автоотправка завершена', summary, autoHasIssues ? 'warn' : 'ok', true, null, { action: 'openReport', mode: 'auto' });
      notifyKuperTabsRefreshPins(true);
    });
    return true;
  }
  return false;
}

function pumpSheetDispatch() {
  if (!pipelineState.dispatching) return;
  if (finishDispatchQueueIfDone()) return;
  if (sheetDispatchActive >= sheetDispatchConcurrency || sheetDispatchQueue.length === 0) {
    applyActionBadge();
    return;
  }
  if (isPumpingDispatch) {
    pumpDispatchQueued = true;
    return;
  }
  isPumpingDispatch = true;
  pumpDispatchQueued = false;

  chrome.storage.local.get(['highlightRules', 'landingSendCounts'], (res) => {
    const finishPumpLock = () => {
      isPumpingDispatch = false;
      if (pipelineState.dispatching) scheduleDispatchCheckpoint();
      if (pumpDispatchQueued && pipelineState.dispatching) {
        pumpDispatchQueued = false;
        pumpSheetDispatch();
      }
    };
    if (!pipelineState.dispatching) { finishPumpLock(); return; }
    const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
    const counts = Object.assign({}, res.landingSendCounts || {});
    const rulesByName = new Map();
    rules.forEach((r) => {
      const nm = String((r && r.name) || '').trim();
      if (nm) rulesByName.set(nm, r);
    });

    // 1. Очищаем из очереди выключенные, исчерпавшие лимит и заблокированные города + считаем остаток по каждому фильтру
    const remCountByRuleId = {};
    for (let i = 0; i < sheetDispatchQueue.length; i++) {
      const item = sheetDispatchQueue[i];
      const fTrim = String(item.filterName || '').trim();
      const rule = rulesByName.get(fTrim);
      if (!rule || !getRuleEffectiveLink(rule)) {
        sheetDispatchQueue.splice(i, 1);
        i -= 1;
        continue;
      }
      const lim = rule.sendLimit == null || rule.sendLimit === '' ? null : Number(rule.sendLimit);
      const hitLimit = (lim != null && (Number(counts[rule.id]) || 0) >= lim);
      const badName = !candidatePassesRuleNameCheck(item, rule);
      if (!rule.isActive || rule.autoPausedReason || hitLimit || badName) {
        sheetDispatchQueue.splice(i, 1);
        i -= 1;
        if (hitLimit) {
          updateSheetItemStatus(item, 'Ожидает', 'Лимит фильтра');
        } else if (badName) {
          updateSheetItemStatus(item, 'Пропущен', 'Проверка ФИО (нет фамилии)');
        }
        activateFallbackForCandidate(item, rules, counts);
        continue;
      }
      const cityCfgCheck = parseCitySyntax(rule, item.city);
      const deadCheckKey = (rule.id || rule.name) + '::' + normalizeFioKey(cityCfgCheck.cityToPass || item.city || '');
      const pausedCityObj = isCityPausedInRuleBg(rule, item.city, cityCfgCheck.cityToPass);
      if (sessionDeadCities[deadCheckKey] || storedDeadCitiesToday[deadCheckKey] || pausedCityObj) {
        sheetDispatchQueue.splice(i, 1);
        i -= 1;
        dispatchStats.noCity += 1;
        if (sessionDeadCities[deadCheckKey]) sessionDeadCities[deadCheckKey].skipped += 1;
        const skipReason = pausedCityObj ? `Пауза города: ${pausedCityObj.city || cityCfgCheck.cityToPass || item.city || ''}` : `Автопропуск: нет города ${cityCfgCheck.cityToPass || item.city || ''} (3 сбоя)`;
        updateSheetItemStatus(item, 'Ошибка', skipReason);
        activateFallbackForCandidate(item, rules, counts);
        continue;
      }
      remCountByRuleId[rule.id] = (remCountByRuleId[rule.id] || 0) + 1;
    }

    // 2. Трёхуровневый планировщик потоков:
    //    Приоритет 1: Партнёрские таблицы (без интервала) — улетают первыми мгновенной пачкой
    //    Приоритет 2: Готовые (не на кулдауне) фильтры с интервалом (rateLimit > 0), начиная с самого длинного хвоста (остаток * интервал)
    //    Приоритет 3: Остальные быстрые лендинги в обычном порядке сверху вниз
    let minWait = null;
    while (sheetDispatchActive < sheetDispatchConcurrency && sheetDispatchQueue.length > 0) {
      let pickIdx = -1;
      let pickTier = 99;
      let pickTail = -1;
      let pickRule = null;
      let pickIsPartnerBatch = false;

      for (let i = 0; i < sheetDispatchQueue.length; i++) {
        const item = sheetDispatchQueue[i];
        const fTrim = String(item.filterName || '').trim();
        const rule = rulesByName.get(fTrim);
        if (!rule) continue;

        const lim = rule.sendLimit == null || rule.sendLimit === '' ? null : Number(rule.sendLimit);
        const sentPlusActive = (Number(counts[rule.id]) || 0) + (inFlightByRule[rule.id] || 0) + (pendingCountDeltaByRule[rule.id] || 0);
        if (lim != null && sentPlusActive >= lim) continue;

        const isPartner = isRulePartnerSheet(rule);
        const rateLimit = Number(rule.rateLimit) || 0;

        if (isPartner && rateLimit <= 0) {
          pickIdx = i;
          pickTier = 1;
          pickRule = rule;
          pickIsPartnerBatch = true;
          break;
        }

        const rateCheck = canRuleSendNow(rule);
        if (!rateCheck.ok) {
          if (minWait === null || rateCheck.waitMs < minWait) minWait = rateCheck.waitMs;
          continue;
        }

        if (rateLimit > 0) {
          const tail = (remCountByRuleId[rule.id] || 1) * rateLimit;
          if (pickTier > 2 || (pickTier === 2 && tail > pickTail)) {
            pickIdx = i;
            pickTier = 2;
            pickTail = tail;
            pickRule = rule;
          }
        } else if (pickTier > 3) {
          pickIdx = i;
          pickTier = 3;
          pickRule = rule;
        }
      }

      if (pickIdx === -1 || !pickRule) break;

      if (pickIsPartnerBatch) {
        const targetRuleName = String(pickRule.name || '').trim();
        const partnerBatch = [];
        for (let j = 0; j < sheetDispatchQueue.length; j++) {
          const cand = sheetDispatchQueue[j];
          if (String(cand.filterName || '').trim() === targetRuleName && candidatePassesRuleNameCheck(cand, pickRule)) {
            partnerBatch.push(cand);
            sheetDispatchQueue.splice(j, 1);
            j -= 1;
          }
        }
        remCountByRuleId[pickRule.id] = 0;
        if (partnerBatch.length > 0) {
          launchPartnerSheetBatch(partnerBatch, pickRule);
        }
        continue;
      }

      const [chosen] = sheetDispatchQueue.splice(pickIdx, 1);
      remCountByRuleId[pickRule.id] = Math.max(0, (remCountByRuleId[pickRule.id] || 1) - 1);
      if (isRulePartnerSheet(pickRule)) {
        launchPartnerSheetBatch([chosen], pickRule);
      } else {
        launchDispatchItem(chosen, pickRule);
      }
    }

    if (finishDispatchQueueIfDone()) { finishPumpLock(); return; }

    if (minWait !== null && sheetDispatchActive < sheetDispatchConcurrency) {
      clearTimeout(ruleRateTimers.__pump);
      ruleRateTimers.__pump = setTimeout(() => pumpSheetDispatch(), minWait);
    }
    applyActionBadge();
    finishPumpLock();
  });
}

let dispatchRunSeq = 0;
let wasChainedDispatchRun = false;
let currentDispatchSortLabel = '';

function parseCrmStampMs(dateStr, timeStr) {
  const m = String(dateStr || '').trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  const mins = parseCrmMin(timeStr);
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) + (mins !== null ? mins * 60000 : 0);
}

function detectQueueSortLabel(items) {
  const stamps = [];
  (items || []).forEach(it => {
    const st = parseCrmStampMs(it && it.crmDate, it && it.crmTime);
    if (st !== null) stamps.push(st);
  });
  if (stamps.length < 2) return '';
  let asc = 0, desc = 0;
  for (let i = 1; i < stamps.length; i++) {
    if (stamps[i] > stamps[i - 1]) asc++;
    else if (stamps[i] < stamps[i - 1]) desc++;
  }
  if (asc === 0 && desc === 0) return '';
  return asc >= desc ? 'От старых к новым' : 'От новых к старым';
}

function startSheetDispatchInternal(dateStr, timeFrom, timeTo, concurrency, windowsCount) {
    postParseRuleForecast = {};
    const runId = ++dispatchRunSeq;
    const minFrom = parseCrmMin(timeFrom);
    const minTo = parseCrmMin(timeTo);
    const hasTimeFilter = (minFrom !== null || minTo !== null);
    const lowMin = minFrom !== null ? minFrom : 0;
    const highMin = minTo !== null ? minTo : 1440;
    const minBound = Math.min(lowMin, highMin);
    const maxBound = Math.max(lowMin, highMin);

    sheetDispatchConcurrency = Math.max(1, Math.min(15, Number(concurrency) || 1));
    sheetDispatchWindows = Math.max(1, Math.min(5, Number(windowsCount) || 1));
    dispatchStats = { sent: 0, dup: 0, err: 0, noCity: 0 };
    dispatchInitialTotalCount = 0;
    sessionRuleSentCounts = {};
    sessionRuleIssueCounts = {};
    dispatchStatusSyncFailed = false;
    isFinishingDispatch = false;
    dispatchLandingDoneCount = 0;
    dispatchActiveElapsedMs = 0;
    dispatchLastResumeMs = Date.now();
    dispatchStartedAtStr = nowTimeStrBg();
    sessionCityFailCounts = {};
    sessionDeadCities = {};
    sessionRuleConsecErrors = {};
    sessionRuleCityConsecErrors = {};
    if (failedSheetStatusUpdates.length > 0) {
      pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
      persistFailedStatuses();
    }
    dispatchStatusSyncFailed = false;
    const hasPreFlush = pendingSheetStatusUpdates.length > 0 || statusFlushInFlight;
    const timeRangeLabel = hasTimeFilter ? ` (${timeFrom || '00:00'}–${timeTo || '23:59'})` : '';
    broadcastPipelineState({
      dispatching: true,
      paused: false,
      pausedCount: 0,
      dispatchStatusText: hasPreFlush
        ? 'Доотправка неотправленных статусов в Базу данных...'
        : `Загрузка очереди за ${dateStr}${timeRangeLabel}...`
    });

    chrome.storage.local.get(['tableSettings', 'localSheetBuffer', 'highlightRules', 'landingGroups', 'landingSendCounts', 'landingSendOffsets', 'landingCountOffsetsDate', 'dispatchAvgSecPerItem', 'deadCitiesToday', 'dispatchTimeOrder'], (res) => {
      const cfg = res.tableSettings || {};
      const targetUrl = getSheetTargetUrl(cfg);
      const spreadsheetUrl = getSpreadsheetUrl(cfg);
      const localBuf = Array.isArray(res.localSheetBuffer) ? res.localSheetBuffer : [];
      const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
      cachedRulesForProgress = rules;
      const counts = res.landingSendCounts || {};
      const dispatchTimeOrder = (res.dispatchTimeOrder === 'desc') ? 'desc' : 'asc';
      cachedSendCountsForProgress = Object.assign({}, counts);
      if (Number(res.dispatchAvgSecPerItem) > 0) dispatchAvgSecPerItem = Number(res.dispatchAvgSecPerItem);
      const todayKey = todayRuStrBg();
      const offsetsFresh = (res && res.landingCountOffsetsDate === todayKey);
      const sendOffsets = offsetsFresh && res.landingSendOffsets && typeof res.landingSendOffsets === 'object' ? res.landingSendOffsets : {};
      storedDeadCitiesToday = {};

      const preFlushPromise = (pendingSheetStatusUpdates.length > 0 || statusFlushInFlight)
        ? flushPendingSheetStatuses()
        : Promise.resolve();

      preFlushPromise.then(() => {
        if (runId !== dispatchRunSeq || !pipelineState.dispatching) return;
        if (failedSheetStatusUpdates.length > 0) {
          broadcastPipelineState({
            dispatching: false,
            paused: false,
            pausedCount: 0,
            dispatchStatusText: 'Не удалось дослать статусы в Базу данных — запуск отменён во избежание дублей'
          });
          return;
        }

        broadcastPipelineState({
          dispatching: true,
          paused: false,
          pausedCount: 0,
          dispatchStatusText: `Загрузка очереди за ${dateStr}${timeRangeLabel}...`
        });

      const freshCountsPromise = fetchSheetWithRetry(targetUrl, {
        action: 'fetchDailyCounts',
        date: dateStr,
        sentDate: todayKey,
        sheetUrl: spreadsheetUrl,
        spreadsheetUrl: spreadsheetUrl
      }, 2)
        .then(async (r) => {
          const txt = await r.text();
          try { return JSON.parse(txt); } catch (_) { return null; }
        })
        .then(data => {
          if (data && (data.ok || data.success) && data.byFilter && data.exact === true) {
            const byName = new Map();
            rules.forEach(rl => {
              const nm = String((rl && rl.name) || '').trim();
              const rid = (rl && rl.id) || nm;
              if (nm && rid) byName.set(nm, rid);
            });
            const synced = Object.assign({}, counts);
            const rawSend = {};
            byName.forEach((rid, nm) => {
              const rec = data.byFilter[nm];
              const rawVal = rec ? (Number(rec.sent) || 0) : 0;
              rawSend[rid] = rawVal;
              synced[rid] = Math.max(0, rawVal + (Number(sendOffsets[rid]) || 0));
            });
            Object.assign(counts, synced);
            cachedSendCountsForProgress = Object.assign({}, counts);
            const toSave = { landingSendCounts: synced, sheetRawSendCounts: rawSend };
            if (!offsetsFresh) {
              toSave.landingSendOffsets = {};
              toSave.landingParseOffsets = {};
              toSave.landingCountOffsetsDate = todayKey;
            }
            chrome.storage.local.set(toSave);
          }
        })
        .catch(() => {});

      freshCountsPromise
        .then(() => fetchSheetWithRetry(targetUrl, {
          action: 'fetchQueue',
          date: dateStr,
          timeFrom: timeFrom,
          timeTo: timeTo,
          sheetUrl: spreadsheetUrl
        }, 3))
      .then(async (r) => {
        const txt = await r.text();
        try {
          return JSON.parse(txt);
        } catch (_) {
          throw new Error(`HTTP ${r.status} (ответ не JSON)`);
        }
      })
      .then(data => {
        if (data && data.success && Array.isArray(data.queue)) {
          return { list: data.queue, sheetErr: '' };
        }
        const errMsg = (data && data.error) ? String(data.error) : 'скрипт Базы данных вернул пустой ответ';
        const fb = localBuf.filter(r => {
          const added = String(r.addedAt || '').trim();
          const crmD = String(r.crmDate || r.sheetDate || '').trim();
          const st = String(r.status || '').toLowerCase();
          return (!dateStr || crmD === dateStr || added.startsWith(dateStr)) && st !== 'отправлено' && st !== 'дубль' && st !== 'без лендинга' && !st.startsWith('пропущен');
        });
        return { list: fb, sheetErr: errMsg };
      })
      .catch((err) => {
        const errMsg = (err && err.message) ? err.message : 'нет связи со скриптом Базы данных';
        const fb = localBuf.filter(r => {
          const added = String(r.addedAt || '').trim();
          const crmD = String(r.crmDate || r.sheetDate || '').trim();
          const st = String(r.status || '').toLowerCase();
          return (!dateStr || crmD === dateStr || added.startsWith(dateStr)) && st !== 'отправлено' && st !== 'дубль' && st !== 'без лендинга' && !st.startsWith('пропущен');
        });
        return { list: fb, sheetErr: errMsg };
      })
      .then(fetchRes => {
        if (runId !== dispatchRunSeq || !pipelineState.dispatching) return;
        const queueList = (fetchRes && Array.isArray(fetchRes.list)) ? fetchRes.list : [];
        const fetchSheetErr = (fetchRes && fetchRes.sheetErr) ? fetchRes.sheetErr : '';
        const ruleOrderMap = new Map();
        rules.forEach((r, idx) => {
          const nm = String((r && r.name) || '').trim();
          if (nm) ruleOrderMap.set(nm, { rule: r, order: idx });
        });

        // 0. Собираем карту ВСЕХ строк «Ожидает» по группам ДО отсева по выключенным/лимитным фильтрам,
        //    чтобы при успешной отправке через второй/резервный фильтр группы (например, Ozon #2)
        //    первая строка (Ozon #1, у которого кончился лимит) тоже получила статус «Пропущен» и завтра не улетела дублем!
        const allGroupPeersByCandGroup = new Map();
        queueList.forEach(item => {
          if (!item) return;
          const fKey = String(item.filterName || '').trim();
          const rEntry = ruleOrderMap.get(fKey);
          const rule = rEntry ? rEntry.rule : null;
          const groupId = (rule && rule.groupId && rule.groupId !== '__none__') ? rule.groupId : '';
          if (!groupId) return;
          const cgKey = candidateIdentityKey(item) + '::' + groupId;
          if (!allGroupPeersByCandGroup.has(cgKey)) allGroupPeersByCandGroup.set(cgKey, []);
          allGroupPeersByCandGroup.get(cgKey).push(item);
        });

        // 1. Сначала отфильтровываем по времени CRM (С ... До ...) и ТОЛЬКО по включённым прямо сейчас фильтрам (с точной диагностикой отсева)
        const activeFiltered = [];
        dispatchExhaustedAvailableByRule = {};
        const exhaustedSeenByRule = {};
        const dropStats = { time: 0, noRule: 0, off: 0, noLink: 0, limit: 0, name: 0, sets: 0, deadCity: 0 };
        queueList.forEach(item => {
          if (!item) return;
          if (hasTimeFilter) {
            const cMin = parseCrmMin(item.crmTime);
            if (cMin !== null && (cMin < minBound || cMin > maxBound)) { dropStats.time++; return; }
          }
          const fKey = String(item.filterName || '').trim();
          const rEntry = ruleOrderMap.get(fKey);
          const rule = rEntry ? rEntry.rule : null;
          if (!rule) { dropStats.noRule++; return; }
          if (!rule.isActive || rule.autoPausedReason) { dropStats.off++; return; }
          if (!getRuleEffectiveLink(rule)) { dropStats.noLink++; return; }
          if (!candidatePassesRuleNameCheck(item, rule)) { dropStats.name++; return; }
          // Проверка актуальных параметров фильтра (Город, Роль, Пол)
          if (!ruleMatchesCandidateSets(rule, item)) { dropStats.sets++; return; }
          // Пропускаем города, которые уже дали 3 подряд сбоя на этом фильтре сегодня (пока не прописана замена города)
          const cCfgDead = parseCitySyntax(rule, item.city);
          const dKeyDead = (rule.id || rule.name) + '::' + normalizeFioKey(cCfgDead.cityToPass || item.city || '');
          if (storedDeadCitiesToday[dKeyDead] || isCityPausedInRuleBg(rule, item.city, cCfgDead.cityToPass)) { dropStats.deadCity++; return; }
          const lim = (rule.sendLimit == null || rule.sendLimit === '') ? null : Number(rule.sendLimit);
          if (lim != null && (Number(counts[rule.id]) || 0) >= lim) {
            dropStats.limit++;
            const rid = rule.id || fKey;
            if (!exhaustedSeenByRule[rid]) exhaustedSeenByRule[rid] = new Set();
            const cKey = candidateIdentityKey(item);
            if (!exhaustedSeenByRule[rid].has(cKey)) {
              exhaustedSeenByRule[rid].add(cKey);
              dispatchExhaustedAvailableByRule[rid] = (dispatchExhaustedAvailableByRule[rid] || 0) + 1;
            }
            return;
          }
          if (!isLocalSheetDuplicate(activeFiltered, item)) {
            item._rowSeq = activeFiltered.length;
            item._crmMinVal = parseCrmMin(item.crmTime);
            activeFiltered.push(item);
          }
        });
        if (dispatchTimeOrder === 'desc' || dispatchTimeOrder === 'asc') {
          activeFiltered.sort((a, b) => {
            const ta = a._crmMinVal;
            const tb = b._crmMinVal;
            if (ta !== null && tb !== null && ta !== tb) {
              return dispatchTimeOrder === 'desc' ? (tb - ta) : (ta - tb);
            }
            return (a._rowSeq || 0) - (b._rowSeq || 0);
          });
        }

        // 2. Выстраиваем приоритеты внутри групп + ограничиваем начальный размер очереди остатком лимита каждого фильтра
        const byCandGroup = new Map();
        const rawCandidates = [];

        activeFiltered.forEach(item => {
          const rEntry = ruleOrderMap.get(String(item.filterName || '').trim());
          const rule = rEntry ? rEntry.rule : null;
          const order = rEntry ? rEntry.order : 9999;
          const groupId = (rule && rule.groupId && rule.groupId !== '__none__') ? rule.groupId : '';
          const candKey = candidateIdentityKey(item);
          item._candKey = candKey;
          item._groupId = groupId;
          item._ruleOrder = order;
          item._triedRuleIds = rule ? [rule.id || rule.name] : [];

          if (!groupId) {
            rawCandidates.push(item);
            return;
          }

          const cgKey = candKey + '::' + groupId;
          if (!byCandGroup.has(cgKey)) {
            byCandGroup.set(cgKey, []);
          }
          byCandGroup.get(cgKey).push(item);
        });

        const balancedGroupIds = new Set(
          (Array.isArray(res.landingGroups) ? res.landingGroups : [])
            .filter(g => g && g.id && g.distributionMode === 'balanced')
            .map(g => g.id)
        );
        const plannedCountsByRule = Object.assign({}, counts);
        const groupMinOrder = {};
        rules.forEach((r, idx) => {
          if (r && r.groupId && groupMinOrder[r.groupId] === undefined) {
            groupMinOrder[r.groupId] = idx;
          }
        });
        let balancedSeq = 0;

        byCandGroup.forEach((groupRows, cgKey) => {
          const gid = (groupRows[0] && groupRows[0]._groupId) || '';
          const effectiveGid = gid || '__none__';
          const isBalanced = !!(balancedGroupIds.has(effectiveGid) && groupRows.length > 1);
          if (isBalanced) {
            const scoreRow = (row) => {
              const rEntry = ruleOrderMap.get(String(row.filterName || '').trim());
              const r = rEntry ? rEntry.rule : null;
              const rid = (r && r.id) || String(row.filterName || '').trim();
              const used = Number(plannedCountsByRule[rid]) || 0;
              const lim = (r && r.sendLimit != null && r.sendLimit !== '') ? Number(r.sendLimit) : null;
              if (lim != null && Number.isFinite(lim) && lim > 0) return used / lim;
              return used / 100000;
            };
            groupRows.sort((a, b) => {
              const diff = scoreRow(a) - scoreRow(b);
              if (Math.abs(diff) > 1e-9) return diff;
              return a._ruleOrder - b._ruleOrder;
            });
          } else {
            groupRows.sort((a, b) => a._ruleOrder - b._ruleOrder);
          }

          const primaryRow = groupRows[0];
          const primEntry = ruleOrderMap.get(String(primaryRow.filterName || '').trim());
          const primRule = primEntry ? primEntry.rule : null;
          if (isBalanced && primRule && primRule.id) {
            plannedCountsByRule[primRule.id] = (Number(plannedCountsByRule[primRule.id]) || 0) + 1;
            primaryRow._sortGroupOrder = (groupMinOrder[gid] !== undefined) ? groupMinOrder[gid] : primaryRow._ruleOrder;
            primaryRow._balancedSeq = ++balancedSeq;
          }
          primaryRow._BackupRows = groupRows.slice(1);
          const allPeers = allGroupPeersByCandGroup.get(cgKey) || [];
          const primKey = peerRowIdentityKey(primaryRow);
          primaryRow._GroupPeerRows = allPeers.filter(p => peerRowIdentityKey(p) !== primKey);
          rawCandidates.push(primaryRow);
        });

        currentDispatchSortLabel = detectQueueSortLabel(activeFiltered);
        rawCandidates.forEach(it => { if (currentDispatchSortLabel) it._sortLabel = currentDispatchSortLabel; });
        rawCandidates.sort((a, b) => {
          const oa = a._sortGroupOrder !== undefined ? a._sortGroupOrder : (a._ruleOrder || 0);
          const ob = b._sortGroupOrder !== undefined ? b._sortGroupOrder : (b._ruleOrder || 0);
          if (oa !== ob) return oa - ob;
          if (a._balancedSeq !== undefined && b._balancedSeq !== undefined) return a._balancedSeq - b._balancedSeq;
          const ro = (a._ruleOrder || 0) - (b._ruleOrder || 0);
          if (ro !== 0) return ro;
          const ta = a._crmMinVal;
          const tb = b._crmMinVal;
          if (ta !== null && tb !== null && ta !== tb) {
            return dispatchTimeOrder === 'desc' ? (tb - ta) : (ta - tb);
          }
          return (a._rowSeq || 0) - (b._rowSeq || 0);
        });

        sheetDispatchQueue = rawCandidates;
        dispatchInitialTotalCount = getEffectiveDispatchRemaining().effectiveRem || rawCandidates.length;
        try {
          chrome.storage.local.set({
            persistedDispatchQueue: rawCandidates.slice(),
            persistedDispatchStats: Object.assign({}, dispatchStats),
            persistedDispatchSavedAt: Date.now()
          });
        } catch (_) {}
        if (!sheetDispatchQueue.length) {
          let emptyText = '';
          if (fetchSheetErr) {
            emptyText = `Ошибка загрузки из Базы данных: ${fetchSheetErr}`;
          } else if (queueList.length === 0) {
            emptyText = `За ${dateStr}${hasTimeFilter ? ' (' + (timeFrom || '00:00') + '–' + (timeTo || '23:59') + ')' : ''} в Базе данных 0 строк со статусом Ожидает`;
          } else {
            const reasons = [];
            if (dropStats.off) reasons.push(`выкл. фильтр: ${dropStats.off}`);
            if (dropStats.limit) reasons.push(`лимит: ${dropStats.limit}`);
            if (dropStats.sets) reasons.push(`город/роль/пол: ${dropStats.sets}`);
            if (dropStats.name) reasons.push(`ФИО: ${dropStats.name}`);
            if (dropStats.noRule) reasons.push(`нет фильтра: ${dropStats.noRule}`);
            if (dropStats.noLink) reasons.push(`нет ссылки: ${dropStats.noLink}`);
            if (dropStats.time) reasons.push(`время: ${dropStats.time}`);
            if (dropStats.deadCity) reasons.push(`нет города: ${dropStats.deadCity}`);
            const why = reasons.length ? ` (${reasons.join(', ')})` : '';
            emptyText = `За ${dateStr}${hasTimeFilter ? ' (' + (timeFrom || '00:00') + '–' + (timeTo || '23:59') + ')' : ''}: получено ${queueList.length}, отсеяно${why}`;
          }
          broadcastPipelineState({
            dispatching: false,
            paused: false,
            pausedCount: 0,
            dispatchStatusText: emptyText
          });
          if (fetchSheetErr) {
            recordNotificationEvent('Ошибка Базы данных', emptyText, 'err', true, 'sheet_fetch_err');
          } else {
            recordNotificationEvent('Автоотправка не запущена', emptyText, 'warn', !!wasChainedDispatchRun);
          }
          wasChainedDispatchRun = false;
          return;
        }
        broadcastPipelineState({
          dispatching: true,
          paused: false,
          pausedCount: 0,
          dispatchStatusText: formatDispatchProgressText()
        });
        pumpSheetDispatch();
      });
      });
    });


}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'setLandingQueueCount') {
    const tabId = sender.tab && sender.tab.id;
    if (tabId) {
      const count = Math.max(0, Number(message.count) || 0);
      if (count) landingQueueByTab[tabId] = count;
      else delete landingQueueByTab[tabId];
      applyActionBadge();
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === 'lockOptionsPanel') {
    if (!HAS_DESKTOP_WINDOWS || !chrome.windows || typeof chrome.windows.update !== 'function') {
      sendResponse({ ok: false });
      return true;
    }
    const windowId = sender.tab && sender.tab.windowId;
    if (!windowId) {
      sendResponse({ ok: false });
      return true;
    }
    const minWidth = Math.max(480, Number(message.minWidth) || 496);
    const minHeight = Math.max(520, Number(message.minHeight) || 580);
    optionsPanelLock = { windowId, minWidth, minHeight };
    chrome.windows.get(windowId, (win) => {
      if (!chrome.runtime.lastError && win && win.state === 'normal') {
        const curW = Number(win.width) || minWidth;
        const curH = Number(win.height) || minHeight;
        if (curW < minWidth || curH < minHeight) {
          chrome.windows.update(windowId, {
            width: Math.max(minWidth, curW),
            height: Math.max(minHeight, curH)
          }, () => void chrome.runtime.lastError);
        }
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.action === 'focusLandingForFill') {
    const tab = sender.tab;
    if (!tab) {
      sendResponse({ ok: false });
      return true;
    }
    const waiter = landingWaiters[tab.id];
    const shouldFocusWin = !!(waiter && waiter.focusWindow === true);
    // На Android вкладки в одном окне: активируем вкладку лендинга, иначе браузер замораживает фоновую вкладку
    const activateTab = () => {
      chrome.tabs.update(tab.id, { active: true }, () => {
        void chrome.runtime.lastError;
        sendResponse({ ok: true });
      });
    };
    if (shouldFocusWin && HAS_DESKTOP_WINDOWS && chrome.windows && typeof chrome.windows.update === 'function') {
      chrome.windows.update(tab.windowId, { focused: true }, () => {
        void chrome.runtime.lastError;
        activateTab();
      });
    } else {
      activateTab();
    }
    return true;
  }

  if (message.action === 'releaseLandingFocus') {
    if (sender.tab) restoreCrmFocus(landingWaiters[sender.tab.id]);
    sendResponse({ ok: true });
    return true;
  }

  // 1. Открытие нового окна и привязка макроса к ID новой вкладки
  if (message.action === 'openInSecondWindow' && message.url) {
    const hidden = message.background === true && message.waitForSubmit === true;
    const currentWindowId = sender.tab ? sender.tab.windowId : (chrome.windows ? chrome.windows.WINDOW_ID_CURRENT : null);

    const createTabCallback = (tab) => {
      if (!tab) {
        sendResponse({ success: false });
        return;
      }
      if (message.macroData) pendingMacros[tab.id] = message.macroData;
      if (message.waitForSubmit === true) {
        landingWaiters[tab.id] = {
          sendResponse,
          background: hidden,
          crmWindowId: currentWindowId,
          crmTabId: sender.tab && sender.tab.id,
          token: message.token || '',
          tookFocus: false,
          timer: setTimeout(() => {
            chrome.tabs.get(tab.id, (tabInfo) => {
              settleLanding(tab.id, false, tabInfo || tab);
            });
          }, 90000)
        };
        return;
      }
      if (message.token && sender.tab && sender.tab.id) {
        lateLanding[tab.id] = { crmTabId: sender.tab.id, token: message.token, manual: true };
      }
      sendResponse({ success: true, tabId: tab.id });
    };

    claimLandingWindow(currentWindowId, hidden, message.url).then((slot) => {
      if (!slot) {
        sendResponse({ success: false });
        return;
      }
      if (slot.tab) {
        createTabCallback(slot.tab);
        return;
      }
      safeCreateTab({ windowId: slot.singleWindow ? null : slot.windowId, url: message.url, active: true }, createTabCallback);
      if (!hidden && !slot.singleWindow && HAS_DESKTOP_WINDOWS && chrome.windows && typeof chrome.windows.update === 'function') {
        chrome.windows.update(slot.windowId, { focused: true }, () => void chrome.runtime.lastError);
      }
    });
    return true;
  }

  if (message.action === 'landingLateSuccess' || message.action === 'landingLateSkip') {
    const tabId = sender.tab && sender.tab.id;
    loadLateLandingSession(() => {
      const late = tabId && lateLanding[tabId];
      if (late && late.sheetItem && late.ruleId) {
        if (dispatchStats.err > 0) dispatchStats.err -= 1;
        if (message.action === 'landingLateSuccess') {
          dispatchStats.sent += 1;
          bumpRuleSendCountInStorage(late.ruleId, late.sheetItem);
          batchUpdateMainSheetStatuses([Object.assign({}, late.sheetItem, { status: 'Отправлено', comment: 'Ручная доотправка' })], true);
          recordNotificationEvent('Ручная доотправка', `${late.sheetItem.cleanName || late.sheetItem.rawName || 'Кандидат'} · ${late.sheetItem.filterName || ''}`, 'ok', false);
          skipSameGroupQueuedItemsForCandidate(late.sheetItem._candKey, late.sheetItem._groupId, late.sheetItem);
        } else {
          dispatchStats.dup += 1;
          batchUpdateMainSheetStatuses([Object.assign({}, late.sheetItem, { status: 'Дубль', comment: 'Уже есть у партнёра (вручную)' })], true);
        }
        chrome.storage.local.get(['runHistoryLog'], (hRes) => {
          const hist = Array.isArray(hRes && hRes.runHistoryLog) ? hRes.runHistoryLog.slice() : [];
          const idx = hist.findIndex(x => x && String(x.stage || '').includes('Автоотправ') && Number(x.err) > 0);
          if (idx >= 0) {
            hist[idx] = Object.assign({}, hist[idx], {
              err: Math.max(0, (Number(hist[idx].err) || 0) - 1),
              sent: (Number(hist[idx].sent) || 0) + (message.action === 'landingLateSuccess' ? 1 : 0),
              dup: (Number(hist[idx].dup) || 0) + (message.action === 'landingLateSuccess' ? 0 : 1)
            });
            chrome.storage.local.set({ runHistoryLog: hist });
          }
        });
        if (pipelineState.dispatching || pipelineState.paused) {
          broadcastPipelineState({ dispatchStatusText: formatDispatchProgressText() });
        }
      }
      if (late && late.crmTabId) {
        chrome.tabs.sendMessage(late.crmTabId, { action: message.action, token: late.token }, () => void chrome.runtime.lastError);
      }
      if (tabId) {
        const shouldClose = !late || !late.manual;
        delete lateLanding[tabId];
        saveLateLandingSession();
        if (shouldClose) {
          chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
        }
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.action === 'landingSubmitResult') {
    const status = message.status || (message.success === true ? 'ok' : 'fail');
    if (sender.tab) settleLanding(sender.tab.id, status, sender.tab);
    sendResponse({ ok: true });
    return true;
  }

  // Регистрация ручного открытия лендинга по клику на фильтр в Google Таблице (#hr_fill=...)
  if (message.action === 'registerManualSheetFill' && message.data && sender.tab && sender.tab.id) {
    registerManualSheetFillForTab(sender.tab.id, message.data, () => sendResponse({ success: true }));
    return true;
  }

  // 2. Роут, по которому целевая страница запрашивает свои персональные данные
  if (message.action === 'testExternalAlert') {
      const cfg = (message.config && typeof message.config === 'object') ? Object.assign({}, message.config, { enabled: true }) : null;
      const runTest = (targetCfg) => {
          sendExternalAlertWithConfig(
              targetCfg,
              'HR Highlighter Pro — тест',
              'Уведомления подключены и работают корректно.',
              'default'
          ).then((res) => sendResponse(res)).catch((err) => sendResponse({ success: false, error: String(err) }));
      };
      if (cfg) {
          runTest(cfg);
      } else {
          chrome.storage.local.get(['pushAlertSettings'], (st) => runTest(Object.assign({}, st.pushAlertSettings || {}, { enabled: true })));
      }
      return true;
  }

  if (message.action === 'runServicesHealthCheck') {
      chrome.storage.local.get(['tableSettings', 'highlightRules', 'dadataEnabled', 'dadataKey', 'dadataSecret', 'geminiEnabled', 'geminiApiKey', 'geminiApiBase', 'pushAlertSettings'], async (st) => {
          const cfg = st.tableSettings || {};
          const scriptUrl = getSheetTargetUrl(cfg);
          const sheetUrl = getSpreadsheetUrl(cfg);
          const rules = Array.isArray(st.highlightRules) ? st.highlightRules : [];
          const pushCfg = st.pushAlertSettings || {};

          const sheetRules = rules.filter((r) => r && r.isActive !== false && (r.targetType === 'sheet' || (r.partnerSheetUrl || '').includes('docs.google.com/spreadsheets')));
          const partnerUrls = sheetRules.map((r) => ({
              name: String(r.name || 'Фильтр').trim(),
              url: String(r.partnerSheetUrl || r.link || '').trim()
          }));

          const checkScriptAndSheets = async () => {
              if (!scriptUrl) {
                  return [
                      { name: 'Google Apps Script', status: 'err', detail: 'Ссылка не указана' },
                      { name: 'База Данных', status: sheetUrl ? 'warn' : 'err', detail: sheetUrl ? 'Не проверить без скрипта' : 'Ссылка не указана' },
                      { name: 'Партнёрские таблицы', status: sheetRules.length ? 'warn' : 'off', detail: sheetRules.length ? `Не проверить (${sheetRules.length})` : 'Активных нет' }
                  ];
              }
              try {
                  const r = await fetchWithTimeout(scriptUrl, {
                      method: 'POST',
                      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                      redirect: 'follow',
                      body: JSON.stringify({ action: 'healthCheck', sheetUrl, partnerUrls })
                  }, 20000);
                  if (!r.ok) {
                      return [
                          { name: 'Google Apps Script', status: 'err', detail: 'HTTP ' + r.status },
                          { name: 'База Данных', status: 'warn', detail: 'Нет ответа скрипта' },
                          { name: 'Партнёрские таблицы', status: sheetRules.length ? 'warn' : 'off', detail: sheetRules.length ? 'Нет ответа скрипта' : 'Активных нет' }
                      ];
                  }
                  const data = await r.json().catch(() => null);
                  if (data && data.success) {
                      const mainItem = data.mainOk
                          ? { name: 'База Данных', status: 'ok', detail: 'Доступ есть' }
                          : { name: 'База Данных', status: 'err', detail: data.mainErr || 'Нет доступа' };
                      const buildPartnerChildren = (errsArr) => {
                          const errMap = new Map();
                          (Array.isArray(errsArr) ? errsArr : []).forEach((eStr) => {
                              const s = String(eStr || '');
                              const idx = s.indexOf(':');
                              if (idx > 0) errMap.set(s.slice(0, idx).trim(), s.slice(idx + 1).trim() || 'Нет доступа');
                          });
                          return partnerUrls.map((p) => {
                              const reason = errMap.get(p.name);
                              if (reason) return { name: p.name, status: 'err', detail: reason };
                              return { name: p.name, status: 'ok', detail: 'Доступна' };
                          });
                      };
                      let partnerItem;
                      if (!data.partnersTotal) {
                          partnerItem = { name: 'Партнёрские таблицы', kind: 'partners', status: 'off', detail: 'Активных нет' };
                      } else if (data.partnersOk === data.partnersTotal) {
                          partnerItem = { name: 'Партнёрские таблицы', kind: 'partners', status: 'ok', detail: `Доступно ${data.partnersOk}/${data.partnersTotal}`, children: buildPartnerChildren([]) };
                      } else {
                          partnerItem = { name: 'Партнёрские таблицы', kind: 'partners', status: 'err', detail: `Доступно ${data.partnersOk}/${data.partnersTotal}`, children: buildPartnerChildren(data.partnerErrors) };
                      }
                      const remoteGasVer = String(data.scriptVersion || '').trim();
                      const gasOutdated = !remoteGasVer || hrIsNewerVersion(EXPECTED_GAS_VERSION, remoteGasVer);
                      chrome.storage.local.set({
                          gasScriptVersionStatus: {
                              url: scriptUrl,
                              version: remoteGasVer,
                              expected: EXPECTED_GAS_VERSION,
                              outdated: gasOutdated,
                              checkedAt: Date.now()
                          }
                      }, () => void chrome.runtime.lastError);
                      const scriptItem = gasOutdated
                          ? {
                              name: 'Google Apps Script',
                              status: 'warn',
                              detail: remoteGasVer
                                  ? `v${remoteGasVer} · обновите до v${EXPECTED_GAS_VERSION}`
                                  : `Обновите скрипт до v${EXPECTED_GAS_VERSION}`
                          }
                          : { name: 'Google Apps Script', status: 'ok', detail: `v${remoteGasVer} · актуален` };
                      return [
                          scriptItem,
                          mainItem,
                          partnerItem
                      ];
                  }
                  const mainOkFmt = !!(sheetUrl && sheetUrl.includes('docs.google.com/spreadsheets'));
                  return [
                      { name: 'Google Apps Script', status: 'ok', detail: 'Отвечает (обновите GAS для проверки доступа)' },
                      { name: 'База Данных', status: mainOkFmt ? 'warn' : 'err', detail: mainOkFmt ? 'Ссылка задана' : 'Неверная ссылка' },
                      { name: 'Партнёрские таблицы', status: sheetRules.length ? 'warn' : 'off', detail: sheetRules.length ? `Активных: ${sheetRules.length}` : 'Активных нет' }
                  ];
              } catch (e) {
                  const errTxt = e && e.name === 'AbortError' ? 'Таймаут (20с)' : 'Нет связи';
                  return [
                      { name: 'Google Apps Script', status: 'err', detail: errTxt },
                      { name: 'База Данных', status: 'warn', detail: 'Не проверено' },
                      { name: 'Партнёрские таблицы', status: 'warn', detail: 'Не проверено' }
                  ];
              }
          };

          const checkDaData = async () => {
              if (st.dadataEnabled === false) return { name: 'DaData', status: 'off', detail: 'Выключено' };
              const key = String(st.dadataKey || '').trim();
              const secret = String(st.dadataSecret || '').trim();
              const reserveSuffix = st.geminiEnabled ? ' (резерв при AI)' : '';
              if (!key) return { name: 'DaData', status: st.geminiEnabled ? 'off' : 'err', detail: 'Нет API-ключа' };
              try {
                  const r = await fetchWithTimeout('https://dadata.ru/api/v2/stat/daily', {
                      method: 'GET',
                      headers: Object.assign({ 'Authorization': 'Token ' + key }, secret ? { 'X-Secret': secret } : {})
                  }, 12000);
                  if (!r.ok) return { name: 'DaData', status: 'err', detail: 'Ошибка HTTP ' + r.status };
                  const d = await r.json().catch(() => ({}));
                  const rem = d && d.remaining && typeof d.remaining.suggestions === 'number' ? d.remaining.suggestions : null;
                  if (rem !== null) return { name: 'DaData', status: rem < 300 ? 'warn' : 'ok', detail: `Осталось: ${rem}${reserveSuffix}` };
                  return { name: 'DaData', status: 'ok', detail: `Ключ работает${reserveSuffix}` };
              } catch (e) {
                  return { name: 'DaData', status: 'err', detail: e && e.name === 'AbortError' ? 'Таймаут (12с)' : 'Нет связи' };
              }
          };

          const checkAI = async () => {
              if (!st.geminiEnabled) return { name: 'AI', status: 'off', detail: 'Выключено' };
              const apiKey = String(st.geminiApiKey || '').trim();
              const apiBase = String(st.geminiApiBase || '').trim();
              if (!apiKey) return { name: 'AI', status: 'err', detail: 'Нет API-ключа' };
              try {
                  const r = isOpenAICompatible(apiBase, apiKey)
                      ? await fetchWithTimeout(`${buildOpenAIBase(apiBase)}/models`, { headers: { 'Authorization': `Bearer ${apiKey}` } }, 12000)
                      : await fetchWithTimeout(buildGeminiModelsUrl(apiBase, apiKey), {}, 12000);
                  if (!r.ok) return { name: 'AI', status: 'err', detail: 'Ошибка HTTP ' + r.status };
                  return { name: 'AI', status: 'ok', detail: 'Ключ работает' };
              } catch (e) {
                  return { name: 'AI', status: 'err', detail: e && e.name === 'AbortError' ? 'Таймаут (12с)' : 'Нет связи' };
              }
          };

          const checkPush = async () => {
              if (!pushCfg.enabled) return { name: 'Notify', status: 'off', detail: 'Выключено' };
              const ch = String(pushCfg.channel || 'ntfy').toLowerCase();
              if (ch === 'ntfy') {
                  const topic = String(pushCfg.ntfyTopic || '').trim();
                  return topic
                      ? { name: 'Notify', status: 'ok', detail: 'ntfy подключён' }
                      : { name: 'Notify', status: 'err', detail: 'Не указан канал ntfy' };
              }
              if (ch === 'telegram') {
                  const token = String(pushCfg.tgToken || '').trim();
                  const chatId = String(pushCfg.tgChatId || '').trim();
                  if (!token || !chatId) return { name: 'Notify', status: 'err', detail: 'TG: заполните поля' };
                  try {
                      const r = await fetchWithTimeout(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, {}, 12000);
                      const d = await r.json().catch(() => ({}));
                      return (r.ok && d.ok) ? { name: 'Notify', status: 'ok', detail: 'TG @' + (d.result && d.result.username || 'bot') } : { name: 'Notify', status: 'err', detail: 'TG: неверный токен' };
                  } catch (e) {
                      return { name: 'Notify', status: 'err', detail: 'Нет связи с TG' };
                  }
              }
              if (ch === 'max') {
                  const token = String(pushCfg.maxToken || '').trim();
                  const target = String(pushCfg.maxTarget || '').trim();
                  if (!token || !target) return { name: 'Notify', status: 'err', detail: 'MAX: заполните поля' };
                  try {
                      const r = await fetchWithTimeout('https://platform-api2.max.ru/me', { headers: { 'Authorization': token } }, 12000);
                      return r.ok ? { name: 'Notify', status: 'ok', detail: 'MAX бот активен' } : { name: 'Notify', status: 'err', detail: 'MAX HTTP ' + r.status };
                  } catch (e) {
                      return { name: 'Notify', status: 'err', detail: 'MAX: нет связи (сертификат)' };
                  }
              }
              return { name: 'Notify', status: 'warn', detail: 'Неизвестный канал' };
          };

          const [gasTriplet, dadataRes, aiRes, pushRes] = await Promise.all([checkScriptAndSheets(), checkDaData(), checkAI(), checkPush()]);
          const results = gasTriplet.concat([dadataRes, aiRes, pushRes]);
          const hasErr = results.some((x) => x.status === 'err');
          const hasWarn = results.some((x) => x.status === 'warn');
          const summaryParts = results
              .filter((x) => x.status !== 'off')
              .map((x) => {
                  const mark = x.status === 'ok' ? '✓' : (x.status === 'warn' ? '!' : '✕');
                  return `${x.name}: ${mark} ${x.detail}`;
              });
          const summaryText = summaryParts.join(' · ') || 'Нет активных подключений';
          const tone = hasErr ? 'err' : (hasWarn ? 'warn' : 'ok');
          const title = hasErr ? 'Проверка: есть ошибки' : (hasWarn ? 'Проверка: есть предупреждения' : 'Проверка: всё работает');
          // Записываем в колокольчик без Windows-тоста и без пуша на телефон
          recordNotificationEvent(title, summaryText, tone, false);
          sendResponse({ success: true, results, summaryText, tone, title });
      });
      return true;
  }

  if (message.action === 'hasPendingMacro') {
      const tabId = sender.tab && sender.tab.id;
      if (!tabId) {
          sendResponse({ active: false });
          return true;
      }
      if (pendingMacros[tabId] || lateLanding[tabId] || landingWaiters[tabId]) {
          sendResponse({ active: true });
          return true;
      }
      chrome.storage.local.get(['manualPendingMacros'], (st) => {
          const map = (st && st.manualPendingMacros && typeof st.manualPendingMacros === 'object') ? st.manualPendingMacros : {};
          const saved = map[String(tabId)];
          const isValid = !!(saved && saved.data && (Date.now() - (saved.ts || 0) < 15 * 60 * 1000));
          sendResponse({ active: isValid });
      });
      return true;
  }

  if (message.action === 'requestMacroData') {
      const tabId = sender.tab && sender.tab.id;
      if (!tabId) {
          sendResponse({ success: false });
          return true;
      }
      if (pendingMacros[tabId]) {
          sendResponse({ success: true, data: pendingMacros[tabId] });
          if (!message.keepAlive) {
              setTimeout(() => {
                  delete pendingMacros[tabId];
              }, 180000);
          }
          return true;
      }
      chrome.storage.local.get(['manualPendingMacros'], (st) => {
          const map = (st && st.manualPendingMacros && typeof st.manualPendingMacros === 'object') ? st.manualPendingMacros : {};
          const saved = map[String(tabId)];
          if (saved && saved.data && (Date.now() - (saved.ts || 0) < 15 * 60 * 1000)) {
              pendingMacros[tabId] = saved.data;
              sendResponse({ success: true, data: saved.data });
              if (!message.keepAlive) {
                  setTimeout(() => {
                      delete pendingMacros[tabId];
                  }, 180000);
              }
          } else {
              sendResponse({ success: false });
          }
      });
      return true;
  }

  // Очистка данных макроса после завершения работы формы
  if (message.action === 'clearMacroData') {
      if (sender.tab) {
          delete pendingMacros[sender.tab.id];
      }
      sendResponse({ success: true });
      return true;
  }

  // 3. Отправка данных кандидата (или пачки кандидатов) в Google Таблицу + локальный буфер
  if (message.action === 'exportToGoogleSheet') {
      chrome.storage.local.get(['tableSettings', 'localSheetBuffer', 'highlightRules'], (res) => {
          const cfg = res.tableSettings || {};
          const targetUrl = getSheetTargetUrl(cfg);
          const spreadsheetUrl = getSpreadsheetUrl(cfg);
          const localBuf = Array.isArray(res.localSheetBuffer) ? res.localSheetBuffer : [];
          const allRules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
          const incoming = Array.isArray(message.rows) ? message.rows : (message.data ? [message.data] : []);
          const batchRows = [];

          incoming.forEach(item => {
            if (item && !isLocalSheetDuplicate(batchRows, item)) {
              const copyItem = Object.assign({}, item);
              if (!copyItem.landingUrl) {
                const matchedRule = allRules.find(r => r && ((copyItem._ruleId && r.id === copyItem._ruleId) || (copyItem.filterName && String(r.name || '').trim() === String(copyItem.filterName).trim())));
                const effLink = matchedRule ? getRuleEffectiveLink(matchedRule) : '';
                if (effLink && /^https?:\/\//i.test(effLink) && !effLink.includes('docs.google.com/spreadsheets')) {
                  copyItem.landingUrl = effLink;
                }
              }
              batchRows.push(copyItem);
            }
          });

          if (!batchRows.length) {
            sendResponse({ success: true, added: 0, skipped: incoming.length });
            return;
          }

          const postAppendWithRetry = (attempt) => {
            const tryNum = attempt || 1;
            const ctrl = new AbortController();
            const abortTimer = setTimeout(() => ctrl.abort(), 45000);
            return fetch(targetUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                redirect: 'follow',
                signal: ctrl.signal,
                body: JSON.stringify({
                  action: 'appendRows',
                  sheetUrl: spreadsheetUrl,
                  rows: batchRows
                })
            })
            .then(async (r) => {
                const text = await r.text();
                clearTimeout(abortTimer);
                let data = null;
                try { data = JSON.parse(text); } catch (e) {}
                if (!r.ok) {
                  throw new Error(`HTTP ${r.status}`);
                }
                if (data && data.success === false) {
                  throw new Error(data.error || 'Ошибка скрипта Базы данных');
                }
                return data;
            })
            .catch((err) => {
                clearTimeout(abortTimer);
                if (tryNum < 2) {
                  return new Promise((resWait) => setTimeout(resWait, 1500))
                    .then(() => postAppendWithRetry(tryNum + 1));
                }
                const isAbort = err && err.name === 'AbortError';
                throw new Error(isAbort ? 'Таймаут Базы данных (45с)' : ((err && err.message) ? err.message : String(err)));
            });
          };

          postAppendWithRetry(1)
          .then((data) => {
              batchRows.forEach(item => {
                if (!isLocalSheetDuplicate(localBuf, item)) {
                  localBuf.push(item);
                }
              });
              chrome.storage.local.set({ localSheetBuffer: localBuf.slice(-3000) });
              const addedCount = (data && typeof data.added === 'number') ? data.added : batchRows.length;
              if (addedCount > 0 && (pipelineState.parsing || pipelineState.parsePaused)) {
                batchRows.forEach(item => {
                  if (!isLocalSheetDuplicate(parseLiveAddedRows, item)) {
                    parseLiveAddedRows.push(item);
                  }
                });
                if (parseLiveAddedRows.length > 5000) parseLiveAddedRows = parseLiveAddedRows.slice(-5000);
                chrome.storage.local.get(['landingSendCounts'], (cRes) => {
                  recomputeLiveParseDispatchAvailable(allRules, (cRes && cRes.landingSendCounts) || parseForecastCountsCache);
                  if (pipelineState.parsing || pipelineState.parsePaused) {
                    broadcastPipelineState({
                      parseStatusText: formatLiveParseBannerText(pipelineState.parseStatusText, pipelineState.parsePaused)
                    });
                  }
                });
              }
              const skippedCount = (data && typeof data.skipped === 'number') ? data.skipped : 0;
              sendResponse({ success: true, data: data, added: addedCount, skipped: skippedCount });
          })
          .catch(err => {
              sendResponse({
                success: false,
                error: (err && err.message) ? err.message : String(err),
                added: 0
              });
          });
      });
      
      return true;
  }

  if (message.action === 'retryFailedStatuses') {
    if (failedSheetStatusUpdates.length > 0) {
      pendingSheetStatusUpdates.push(...failedSheetStatusUpdates.splice(0, failedSheetStatusUpdates.length));
      persistFailedStatuses();
    }
    flushPendingSheetStatuses().then(() => {
      persistFailedStatuses();
      sendResponse({ success: failedSheetStatusUpdates.length === 0, remaining: failedSheetStatusUpdates.length });
    });
    return true;
  }

  if (message.action === 'discoverScriptUrlFromSheet') {
    const rawSheet = String(message.sheetUrl || '').trim();
    const m = rawSheet.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!m || !m[1]) {
      sendResponse({ success: false, error: 'Некорректная ссылка на Google Таблицу' });
      return true;
    }
    const sheetId = m[1];
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&sheet=_Settings&range=C1:C1`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    fetch(gvizUrl, { credentials: 'include', signal: ctrl.signal })
      .then(r => r.text())
      .then(txt => {
        clearTimeout(timer);
        const start = txt.indexOf('{');
        const end = txt.lastIndexOf('}');
        if (start === -1 || end === -1) {
          sendResponse({ success: false, error: 'Нет доступа к скрытому листу _Settings' });
          return;
        }
        const parsed = JSON.parse(txt.slice(start, end + 1));
        const val = parsed && parsed.table && parsed.table.rows && parsed.table.rows[0] && parsed.table.rows[0].c && parsed.table.rows[0].c[0] && parsed.table.rows[0].c[0].v;
        const scriptUrl = String(val || '').trim();
        if (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(scriptUrl)) {
          sendResponse({ success: true, scriptUrl });
        } else {
          sendResponse({ success: false, error: 'URL скрипта не найден в _Settings!C1' });
        }
      })
      .catch(() => {
        clearTimeout(timer);
        sendResponse({ success: false, error: 'Не удалось прочитать _Settings' });
      });
    return true;
  }

  if (message.action === 'syncBackupToSheet' || message.action === 'syncBackupFromSheet' || message.action === 'listBackupsFromSheet') {
    const gasAction = message.action === 'syncBackupToSheet'
      ? 'saveBackup'
      : (message.action === 'listBackupsFromSheet' ? 'listBackups' : 'loadBackup');
    chrome.storage.local.get(['tableSettings'], (res) => {
      const cfg = res.tableSettings || {};
      const targetUrl = getSheetTargetUrl(cfg);
      const spreadsheetUrl = getSpreadsheetUrl(cfg);
      if (!targetUrl) {
        sendResponse({ success: false, error: 'Не указан URL Google Apps Script в Базе данных' });
        return;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 35000);
      const bodyObj = { action: gasAction, sheetUrl: spreadsheetUrl, scriptUrl: targetUrl };
      if (gasAction === 'saveBackup') {
        bodyObj.backup = message.backup || {};
        bodyObj.updatedAt = message.updatedAt || '';
      } else if (gasAction === 'loadBackup' && message.slot !== undefined && message.slot !== null) {
        bodyObj.slot = message.slot;
      }
      fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        signal: ctrl.signal,
        body: JSON.stringify(bodyObj)
      })
      .then(r => r.text().then(txt => {
        clearTimeout(timer);
        try { return JSON.parse(txt); } catch (_) { return { success: false, error: 'Скрипт Базы данных вернул некорректный ответ' }; }
      }))
      .then(data => sendResponse(data || { success: false, error: 'Пустой ответ Базы данных' }))
      .catch((err) => {
        clearTimeout(timer);
        const isAbort = err && err.name === 'AbortError';
        sendResponse({ success: false, error: isAbort ? 'Таймаут Базы данных (35с)' : ((err && err.message) || 'Ошибка сети') });
      });
    });
    return true;
  }

  // Управление Этапом 1: Парсинг страницы CRM по времени фильтрации
  if (message.action === 'fetchSheetCalendarDates' || message.action === 'fetchSheetCardStatuses') {
    const gasAction = message.action === 'fetchSheetCalendarDates' ? 'fetchCalendarDates' : 'fetchCardStatuses';
    chrome.storage.local.get(['tableSettings'], (res) => {
      const cfg = res.tableSettings || {};
      const targetUrl = getSheetTargetUrl(cfg);
      const spreadsheetUrl = getSpreadsheetUrl(cfg);
      if (!targetUrl) {
        sendResponse({ success: false, dates: [], statuses: [] });
        return;
      }
      fetchWithTimeout(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify({ action: gasAction, sheetUrl: spreadsheetUrl, scriptUrl: targetUrl, date: message.date || '' })
      }, 35000)
      .then(r => r.json())
      .then(data => sendResponse(data || { success: false }))
      .catch(() => sendResponse({ success: false, dates: [], statuses: [] }));
    });
    return true;
  }

  if (message.action === 'switchSourceMode') {
    const nextMode = message.mode === 'hh' ? 'hh' : 'kuper';
    if (pipelineState.parsing || pipelineState.dispatching || pipelineState.parsePaused || pipelineState.paused) {
      sendResponse({ success: false, busy: true, error: 'Сначала остановите или сбросьте текущий прогон' });
      return true;
    }
    const keysToRead = ['activeSourceMode', 'sourceProfiles'].concat(PROFILE_SWAP_KEYS);
    chrome.storage.local.get(keysToRead, (res) => {
      const prevMode = res.activeSourceMode === 'hh' ? 'hh' : 'kuper';
      if (prevMode === nextMode) {
        activeSourceModeCache = nextMode;
        sendResponse({ success: true, mode: nextMode });
        return;
      }
      const profiles = Object.assign({}, res.sourceProfiles || {});
      const prevSnap = {};
      PROFILE_SWAP_KEYS.forEach(k => {
        prevSnap[k] = res[k] !== undefined ? res[k] : EMPTY_PROFILE_DEFAULTS[k];
      });
      profiles[prevMode] = prevSnap;

      const rawTarget = (profiles[nextMode] && typeof profiles[nextMode] === 'object') ? profiles[nextMode] : {};
      const targetSnap = {};
      PROFILE_SWAP_KEYS.forEach(k => {
        targetSnap[k] = rawTarget[k] !== undefined ? rawTarget[k] : EMPTY_PROFILE_DEFAULTS[k];
      });
      profiles[nextMode] = targetSnap;

      const toSet = Object.assign({}, targetSnap, {
        activeSourceMode: nextMode,
        sourceProfiles: profiles
      });

      activeSourceModeCache = nextMode;
      postParseRuleForecast = {};
      dispatchExhaustedAvailableByRule = {};
      sheetDispatchQueue = [];
      sheetDispatchActive = 0;
      dispatchRunSeq += 1;
      chrome.storage.local.set(toSet, () => {
        broadcastPipelineState({
          parsing: false,
          parsePaused: false,
          dispatching: false,
          paused: false,
          pausedCount: 0,
          autoDispatchAfterParse: false,
          parseStatusText: '',
          dispatchStatusText: ''
        });
        sendResponse({ success: true, mode: nextMode });
      });
    });
    return true;
  }

  if (message.action === 'notifyHhCaptcha') {
    broadcastPipelineState({ parsing: false, parsePaused: true, parseStatusText: 'Капча на hh.ru — пройдите проверку и нажмите «Продолжить»' });
    recordNotificationEvent('Капча на hh.ru', 'Парсинг поставлен на паузу — пройдите проверку на hh.ru и нажмите «Продолжить».', 'err', true, null, { tabId: sender.tab && sender.tab.id, windowId: sender.tab && sender.tab.windowId, mode: 'parse' });
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === 'toggleCrmParsing' || message.action === 'pauseCrmParsing' || message.action === 'resumeCrmParsing' || message.action === 'resetCrmParsing') {
    const act = message.action;
    const isHh = activeSourceModeCache === 'hh';
    const tabPattern = isHh ? '*://*.hh.ru/*' : '*://*.kuper.ru/*';
    chrome.tabs.query({ url: tabPattern }, (tabs) => {
      const targetTabs = (tabs && tabs.length) ? tabs : [];
      if (act === 'pauseCrmParsing') {
        broadcastPipelineState({ parsing: false, parsePaused: true, parseStatusText: '' });
        targetTabs.forEach(t => chrome.tabs.sendMessage(t.id, { action: 'pauseCrmParsing' }, () => void chrome.runtime.lastError));
        sendResponse(pipelineState);
        return;
      }
      if (act === 'resetCrmParsing') {
        broadcastPipelineState({ parsing: false, parsePaused: false, autoDispatchAfterParse: false, parseStatusText: '' });
        targetTabs.forEach(t => chrome.tabs.sendMessage(t.id, { action: 'stopCrmParsing' }, () => void chrome.runtime.lastError));
        sendResponse(pipelineState);
        return;
      }
      const isResume = act === 'resumeCrmParsing';
      const nextState = isResume ? true : (typeof message.forceState === 'boolean' ? message.forceState : !pipelineState.parsing);
      const autoAfter = nextState ? (message.autoDispatchAfterParse !== undefined ? !!message.autoDispatchAfterParse : pipelineState.autoDispatchAfterParse) : false;
      if (!targetTabs.length && nextState) {
        const emptyTabMsg = isHh ? 'Откройте вкладку hh.ru (поиск резюме) для парсинга' : 'Откройте вкладку CRM Купер для парсинга';
        broadcastPipelineState({ parsing: false, parsePaused: false, autoDispatchAfterParse: false, parseStatusText: emptyTabMsg });
        sendResponse(pipelineState);
        return;
      }
      if (message.date !== undefined) {
        pipelineState.parseDate = message.date || '';
      }
      if (message.timeFrom !== undefined || message.timeTo !== undefined) {
        pipelineState.parseTimeFrom = message.timeFrom || '';
        pipelineState.parseTimeTo = message.timeTo || '';
      }
      if (nextState) {
        if (!isResume) {
          parseLiveAddedRows = [];
          parseLiveAvailableCount = 0;
        }
        refreshPostParseForecast(pipelineState.parseDate || '', pipelineState.parseTimeFrom || '', pipelineState.parseTimeTo || '');
      }
      broadcastPipelineState({
        parsing: nextState,
        parsePaused: false,
        autoDispatchAfterParse: autoAfter,
        parseStatusText: ''
      });

      const primaryTab = isHh
        ? (targetTabs.find(t => t.active && (t.url || '').includes('/search/resume')) || targetTabs.find(t => (t.url || '').includes('/search/resume')) || targetTabs.find(t => t.active) || targetTabs[0])
        : (targetTabs.find(t => t.active) || targetTabs[0]);
      if (nextState && primaryTab) {
        activeParseTabId = primaryTab.id || null;
        activeParseWindowId = primaryTab.windowId || null;
      }
      const sendTo = nextState ? (primaryTab ? [primaryTab] : []) : targetTabs;
      const payload = {
        action: nextState ? (isResume ? 'resumeCrmParsing' : 'startCrmParsing') : 'stopCrmParsing',
        date: pipelineState.parseDate || '',
        timeFrom: pipelineState.parseTimeFrom || '',
        timeTo: pipelineState.parseTimeTo || ''
      };
      const failRefreshBanner = () => {
        broadcastPipelineState({
          parsing: false,
          parsePaused: false,
          autoDispatchAfterParse: false,
          parseStatusText: isHh
            ? 'Обновите вкладку hh.ru (F5) и нажмите «Запустить» ещё раз'
            : 'Обновите вкладку crm.kuper.ru (F5) и нажмите «Запустить» ещё раз'
        });
      };
      sendTo.forEach(t => {
        chrome.tabs.sendMessage(t.id, payload, () => {
          const err = chrome.runtime.lastError;
          if (!err || !nextState) return;
          if (!chrome.scripting || !chrome.scripting.executeScript) {
            failRefreshBanner();
            return;
          }
          chrome.scripting.executeScript({
            target: { tabId: t.id },
            files: [isHh ? 'hh-content.js' : 'content.js']
          }, () => {
            if (chrome.runtime.lastError) {
              failRefreshBanner();
              return;
            }
            setTimeout(() => {
              chrome.tabs.sendMessage(t.id, payload, () => {
                if (chrome.runtime.lastError) failRefreshBanner();
              });
            }, 220);
          });
        });
      });
      sendResponse(pipelineState);
    });
    return true;
  }

  if (message.action === 'updateParseStatus') {
    if (sender && sender.tab && sender.tab.id) {
      activeParseTabId = sender.tab.id;
      activeParseWindowId = sender.tab.windowId || activeParseWindowId;
    }
    const handleCrmParseStatus = (restoredSnap) => {
    if (restoredSnap && !pipelineState.parsing && !pipelineState.parsePaused) {
      pipelineState.parsing = !!restoredSnap.parsing;
      pipelineState.parsePaused = !!restoredSnap.parsePaused;
      pipelineState.autoDispatchAfterParse = !!restoredSnap.autoDispatchAfterParse;
      if (restoredSnap.parseDate) pipelineState.parseDate = restoredSnap.parseDate;
      if (restoredSnap.parseTimeFrom) pipelineState.parseTimeFrom = restoredSnap.parseTimeFrom;
      if (restoredSnap.parseTimeTo) pipelineState.parseTimeTo = restoredSnap.parseTimeTo;
    }
    const wasParsing = pipelineState.parsing;
    const nowParsing = message.parsing !== undefined ? !!message.parsing : pipelineState.parsing;
    const nowPaused = message.paused !== undefined ? !!message.paused : false;
    const text = message.text || '';
    if (typeof message.scanned === 'number' && Number.isFinite(message.scanned)) {
      parseScannedCount = message.scanned;
    } else if (text) {
      const sm = text.match(/Анкет:\s*(\d+)/i);
      if (sm && sm[1]) parseScannedCount = Number(sm[1]) || parseScannedCount;
    }
    if (typeof message.exported === 'number' && Number.isFinite(message.exported)) {
      parseExportedCount = message.exported;
    } else if (text) {
      const em = text.match(/(?:Записей|Спарсено):\s*(\d+)/i);
      if (em && em[1]) parseExportedCount = Number(em[1]) || parseExportedCount;
    }
    if (typeof message.skipped === 'number' && Number.isFinite(message.skipped)) {
      parseSkippedCount = message.skipped;
    } else if (text) {
      const km = text.match(/(?:Дублей|Уже в базе):\s*(\d+)/i);
      if (km && km[1]) parseSkippedCount = Number(km[1]) || parseSkippedCount;
    }
    const shouldChainDispatch = wasParsing && !nowParsing && !nowPaused && message.finishedNaturally === true && pipelineState.autoDispatchAfterParse === true;
    const displayText = (nowParsing || nowPaused)
      ? formatLiveParseBannerText(text, nowPaused)
      : text;
    broadcastPipelineState({
      parsing: nowParsing,
      parsePaused: nowPaused,
      autoDispatchAfterParse: (nowParsing || nowPaused) ? pipelineState.autoDispatchAfterParse : false,
      parseStatusText: displayText
    });
    if (wasParsing && !nowParsing && !nowPaused && message.finishedNaturally === true) {
      const durSec = Number(message.durationSec) || 0;
      const runCanDone = Number(parseLiveRunCanCount) || 0;
      const availDone = Number(parseLiveAvailableCount) || 0;
      const totalDone = Number(parseLiveTotalCount) || 0;
      const queueDonePart = `${runCanDone > 0 && runCanDone === availDone ? availDone : (runCanDone + ' | ' + availDone)}${availDone < totalDone ? ' (' + totalDone + ')' : ''}`;
      const scannedDone = Number(message.scanned) || ((Number(message.exported) || 0) + (Number(message.skipped) || 0));
      const parsePacePerMin = scannedDone > 0 && durSec > 0 ? (scannedDone / durSec) * 60 : 0;
      const parsePaceStr = parsePacePerMin > 0 ? ` (~${parsePacePerMin < 1 ? parsePacePerMin.toFixed(1) : Math.round(parsePacePerMin)} анк./мин)` : '';
      const parseWinText = `Анкет в CRM: ${scannedDone} · Спарсено: ${Number(message.exported) || 0} · Уже в базе: ${Number(message.skipped) || 0} · В отправку: ${queueDonePart} · Время: ${formatDurationRu(durSec)}${parsePaceStr}${shouldChainDispatch ? ' → автоотправка' : ''}`;
      recordNotificationEvent('Парсинг завершён', parseWinText, 'parse-ok', true, null, { action: 'openReport', mode: 'parse' });
      if (shouldChainDispatch) wasChainedDispatchRun = true;
      recordRunHistoryEntry({
        date: todayRuStrBg(),
        stage: 'Парсинг',
        startedAt: message.startedAt || nowTimeStrBg(),
        finishedAt: nowTimeStrBg(),
        durationText: formatDurationRu(durSec) + parsePaceStr,
        sent: Number(message.exported) || 0,
        dup: Number(message.skipped) || 0,
        err: 0,
        noCity: 0,
        threadsInfo: 'CRM',
        note: `Анкет в CRM: ${scannedDone}`
      });
    }
    if (shouldChainDispatch) {
      chrome.storage.local.get(['landingTimeWindow', 'landingConcurrency', 'landingWindows'], (res) => {
        const win = res.landingTimeWindow || {};
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yyyy = now.getFullYear();
        const dateStr = (pipelineState.parseDate && String(pipelineState.parseDate).trim())
          ? String(pipelineState.parseDate).trim()
          : ((win.date && String(win.date).trim()) ? String(win.date).trim() : `${dd}.${mm}.${yyyy}`);
        const timeFrom = (pipelineState.parseTimeFrom && String(pipelineState.parseTimeFrom).trim()) || (win.from && String(win.from).trim()) || '00:00';
        const timeTo = (pipelineState.parseTimeTo && String(pipelineState.parseTimeTo).trim()) || (win.to && String(win.to).trim()) || '23:59';
        const conc = Math.max(1, Math.min(15, Number(res.landingConcurrency) || 1));
        const wins = Math.max(1, Math.min(5, Number(res.landingWindows) || 1));
        startSheetDispatchInternal(dateStr, timeFrom, timeTo, conc, wins);
      });
    } else if (wasParsing && !nowParsing && !nowPaused && message.finishedNaturally === true) {
      chrome.storage.local.get(['landingTimeWindow'], (res) => {
        const win = res.landingTimeWindow || {};
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yyyy = now.getFullYear();
        const todayStr = `${dd}.${mm}.${yyyy}`;
        const dateStr = activeSourceModeCache === 'hh'
          ? todayStr
          : ((pipelineState.parseDate && String(pipelineState.parseDate).trim())
              ? String(pipelineState.parseDate).trim()
              : ((win.date && String(win.date).trim()) ? String(win.date).trim() : todayStr));
        const timeFrom = activeSourceModeCache === 'hh' ? '00:00' : ((pipelineState.parseTimeFrom && String(pipelineState.parseTimeFrom).trim()) || (win.from && String(win.from).trim()) || '00:00');
        const timeTo = activeSourceModeCache === 'hh' ? '23:59' : ((pipelineState.parseTimeTo && String(pipelineState.parseTimeTo).trim()) || (win.to && String(win.to).trim()) || '23:59');
        refreshPostParseForecast(dateStr, timeFrom, timeTo);
      });
    }
    sendResponse({ ok: true });
    };
    if (!pipelineState.parsing && !pipelineState.parsePaused) {
      chrome.storage.local.get(['activeParsePipeline'], (st) => {
        handleCrmParseStatus(st && st.activeParsePipeline ? st.activeParsePipeline : null);
      });
    } else {
      handleCrmParseStatus(null);
    }
    return true;
  }

  // Управление Этапом 2: Автоотправка кандидатов из Google Таблицы за выбранную дату и время
  if (message.action === 'startSheetDispatch') {
    const dateStr = String(message.date || '').trim();
    const timeFrom = String(message.timeFrom || '').trim();
    const timeTo = String(message.timeTo || '').trim();
    const conc = Math.max(1, Math.min(15, Number(message.concurrency) || 1));
    const wins = Math.max(1, Math.min(5, Number(message.windows) || 1));
    startSheetDispatchInternal(dateStr, timeFrom, timeTo, conc, wins);
    sendResponse(pipelineState);
    return true;
  }

  // Пауза Автоотправки: не сбрасывает уже открытые вкладки (они доработают сами),
  // останавливает запуск новых и сохраняет остаток очереди в постоянное хранилище
  if (message.action === 'pauseSheetDispatch' || message.action === 'stopSheetDispatch') {
    flushPendingSheetStatuses();
    dispatchRunSeq += 1;
    if (dispatchLastResumeMs > 0) {
      dispatchActiveElapsedMs += (Date.now() - dispatchLastResumeMs);
      dispatchLastResumeMs = 0;
    }
    clearTimeout(ruleRateTimers.__pump);
    const hasRemaining = sheetDispatchQueue.length > 0;
    chrome.storage.local.set({
      persistedDispatchQueue: hasRemaining ? sheetDispatchQueue : [],
      persistedDispatchStats: dispatchStats,
      persistedDispatchConcurrency: Number(sheetDispatchConcurrency) || 1,
      persistedDispatchWindows: Number(sheetDispatchWindows) || 1,
      persistedDispatchSavedAt: Date.now()
    });
    broadcastPipelineState({
      dispatching: false,
      paused: hasRemaining,
      pausedCount: sheetDispatchQueue.length,
      dispatchStatusText: hasRemaining
        ? `На паузе · В очереди: ${sheetDispatchQueue.length} (Успешно: ${dispatchStats.sent}, Дубли: ${dispatchStats.dup})`
        : 'Автоотправка остановлена'
    });
    sendResponse(pipelineState);
    return true;
  }

  // Продолжение Автоотправки с места паузы
  if (message.action === 'resumeSheetDispatch') {
    if (message.concurrency) {
      sheetDispatchConcurrency = Math.max(1, Math.min(15, Number(message.concurrency) || 1));
    }
    if (message.windows) {
      sheetDispatchWindows = Math.max(1, Math.min(5, Number(message.windows) || 1));
    }
    dispatchLastResumeMs = Date.now();
    const proceedResume = () => {
      if (!sheetDispatchQueue.length) {
        broadcastPipelineState({
          dispatching: false,
          paused: false,
          pausedCount: 0,
          dispatchStatusText: 'Очередь пуста'
        });
        sendResponse(pipelineState);
        return;
      }
      broadcastPipelineState({
        dispatching: true,
        paused: false,
        pausedCount: 0,
        dispatchStatusText: formatDispatchProgressText()
      });
      pumpSheetDispatch();
      sendResponse(pipelineState);
    };
    if (!sheetDispatchQueue.length) {
      chrome.storage.local.get(['persistedDispatchQueue', 'persistedDispatchStats', 'persistedDispatchConcurrency', 'persistedDispatchWindows'], (res) => {
        if (Array.isArray(res.persistedDispatchQueue) && res.persistedDispatchQueue.length) {
          sheetDispatchQueue = res.persistedDispatchQueue;
          if (res.persistedDispatchStats) dispatchStats = res.persistedDispatchStats;
          if (!message.concurrency && Number(res.persistedDispatchConcurrency) > 0) {
            sheetDispatchConcurrency = Math.max(1, Math.min(15, Number(res.persistedDispatchConcurrency)));
          }
          if (!message.windows && Number(res.persistedDispatchWindows) > 0) {
            sheetDispatchWindows = Math.max(1, Math.min(5, Number(res.persistedDispatchWindows)));
          }
        }
        proceedResume();
      });
      return true;
    }
    proceedResume();
    return true;
  }

  // Полный сброс паузы и очереди Автоотправки
  if (message.action === 'clearPipelineNotice') {
    const patchObj = {};
    if (message.target === 'dispatch' || message.target === 'all') patchObj.dispatchStatusText = '';
    if (message.target === 'parse' || message.target === 'all') patchObj.parseStatusText = '';
    broadcastPipelineState(patchObj);
    sendResponse(pipelineState);
    return true;
  }

  if (message.action === 'refreshRuleForecast') {
    if (!pipelineState.parsing && !pipelineState.dispatching && !pipelineState.paused) {
      if (typeof message.includeInactive === 'boolean') {
        forecastIncludeInactive = message.includeInactive;
      }
      if (message.resetRunCan && !pipelineState.parsePaused) {
        parseLiveAddedRows = [];
      }
      refreshPostParseForecast(message.date || todayRuStrBg(), message.timeFrom || '', message.timeTo || '', !!message.force);
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === 'syncDailyCountsFromSheet') {
    if (!message.force && (pipelineState.dispatching || pendingSheetStatusUpdates.length > 0)) {
      sendResponse({ ok: false, skipped: 'dispatching' });
      return true;
    }
    const targetDate = String(message.date || todayRuStrBg()).trim();
    const todayKey = todayRuStrBg();
    chrome.storage.local.get(['tableSettings', 'sheetWebAppUrl', 'sheetSpreadsheetUrl', 'highlightRules', 'landingSendCounts', 'landingParseCounts', 'landingSendOffsets', 'landingParseOffsets', 'landingCountOffsetsDate'], (res) => {
      const cfg = (res && res.tableSettings) || {};
      const targetUrl = String((res && res.sheetWebAppUrl) || '').trim() || getSheetTargetUrl(cfg);
      const spreadsheetUrl = String((res && res.sheetSpreadsheetUrl) || '').trim() || getSpreadsheetUrl(cfg);
      if (!targetUrl) {
        sendResponse({ ok: false, error: 'no_url' });
        return;
      }
      const offsetsFresh = (res && res.landingCountOffsetsDate === todayKey);
      const sendOffsets = offsetsFresh && res.landingSendOffsets && typeof res.landingSendOffsets === 'object' ? res.landingSendOffsets : {};
      const parseOffsets = offsetsFresh && res.landingParseOffsets && typeof res.landingParseOffsets === 'object' ? res.landingParseOffsets : {};
      fetchSheetWithRetry(targetUrl, {
        action: 'fetchDailyCounts',
        date: targetDate,
        sentDate: todayKey,
        sheetUrl: spreadsheetUrl,
        spreadsheetUrl: spreadsheetUrl
      }, 3)
        .then(async (r) => {
          const txt = await r.text();
          try { return JSON.parse(txt); } catch (_) { return null; }
        })
        .then(data => {
          if (!data || (!data.ok && !data.success) || !data.byFilter) {
            sendResponse({ ok: false, error: (data && data.error) || 'unsupported' });
            return;
          }
          const rules = Array.isArray(res && res.highlightRules) ? res.highlightRules : [];
          const byName = new Map();
          rules.forEach(rl => {
            const nm = String((rl && rl.name) || '').trim();
            const rid = (rl && rl.id) || nm;
            if (nm && rid) byName.set(nm, rid);
          });
          const nextSend = Object.assign({}, (res && res.landingSendCounts) || {});
          const nextParse = Object.assign({}, (res && res.landingParseCounts) || {});
          const rawSend = {};
          const rawParse = {};
          if (data.exact === true) {
            byName.forEach((rid, nm) => {
              const rec = data.byFilter[nm];
              const sRaw = rec ? (Number(rec.sent) || 0) : 0;
              const pRaw = rec ? (Number(rec.parsed) || 0) : 0;
              rawSend[rid] = sRaw;
              rawParse[rid] = pRaw;
              nextSend[rid] = Math.max(0, sRaw + (Number(sendOffsets[rid]) || 0));
              nextParse[rid] = Math.max(0, pRaw + (Number(parseOffsets[rid]) || 0));
            });
          } else {
            Object.keys(data.byFilter).forEach(fName => {
              const rid = byName.get(String(fName || '').trim());
              if (!rid) return;
              const rec = data.byFilter[fName] || {};
              if (Number(rec.sent) > (Number(nextSend[rid]) || 0)) nextSend[rid] = Number(rec.sent);
              if (Number(rec.parsed) > (Number(nextParse[rid]) || 0)) nextParse[rid] = Number(rec.parsed);
            });
          }
          const toSave = {
            landingSendCounts: nextSend,
            landingParseCounts: nextParse,
            sheetRawSendCounts: rawSend,
            sheetRawParseCounts: rawParse
          };
          if (!offsetsFresh) {
            toSave.landingSendOffsets = {};
            toSave.landingParseOffsets = {};
            toSave.landingCountOffsetsDate = todayKey;
          }
          chrome.storage.local.set(toSave, () => {
            sendResponse({ ok: true, sendCounts: nextSend, parseCounts: nextParse, rawSendCounts: rawSend, rawParseCounts: rawParse });
          });
        })
        .catch(err => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    });
    return true;
  }

  if (message.action === 'clearDispatchForecast') {
    if (!pipelineState.dispatching) {
      postParseRuleForecast = {};
      dispatchExhaustedAvailableByRule = {};
      if (!pipelineState.paused) {
        broadcastPipelineState({ ruleForecast: {} });
      } else {
        pipelineState.ruleForecast = {};
        chrome.storage.local.set({ pipelineState: Object.assign({}, pipelineState) });
      }
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === 'resetSheetDispatch') {
    dispatchExhaustedAvailableByRule = {};
    postParseRuleForecast = {};
    dispatchRunSeq += 1;
    clearTimeout(ruleRateTimers.__pump);
    flushPendingSheetStatuses();
    sheetDispatchQueue = [];
    sheetDispatchActive = 0;
    Object.keys(inFlightByRule).forEach(k => delete inFlightByRule[k]);
    Object.keys(pendingCountDeltaByRule).forEach(k => delete pendingCountDeltaByRule[k]);
    dispatchStats = { sent: 0, dup: 0, err: 0, noCity: 0 };
    dispatchStatusSyncFailed = false;
    isFinishingDispatch = false;
    chrome.storage.local.set({ persistedDispatchQueue: [], persistedDispatchStats: dispatchStats });
    broadcastPipelineState({
      dispatching: false,
      paused: false,
      pausedCount: 0,
      dispatchStatusText: 'Очередь сброшена'
    });
    sendResponse(pipelineState);
    return true;
  }

  // Роут для запроса точной статистики напрямую с сервера DaData
  if (message.action === 'fetchDaDataStats') {
    const key = (message.key || '').trim();
    const secret = (message.secret || '').trim();

    fetchWithTimeout('https://dadata.ru/api/v2/stat/daily', {
      method: 'GET',
      headers: {
        'Authorization': 'Token ' + key,
        'X-Secret': secret
      }
    }, 15000)
    .then(res => {
      if (!res.ok) throw new Error('API Error');
      return res.json();
    })
    .then(data => {
      const suggestions = (data.services && data.services.suggestions) ? data.services.suggestions : 0;
      const cleaner = (data.services && data.services.cleaner) ? data.services.cleaner : 0;
      const totalUsage = suggestions + cleaner;
      sendResponse({ success: true, usage: totalUsage });
    })
    .catch(err => {
      sendResponse({ success: false, error: err.toString() });
    });

    return true; 
  }

  // Основной роут DaData
  if (message.action === 'fetchDaData') {
    const key = (message.key || '').trim();
    const secret = (message.secret || '').trim();
    const nameToClean = (message.name || message.query || '').trim();
    const mode = message.mode || 'free'; 

    if (!key) {
      sendResponse({ success: false, error: 'Нет API-ключа' });
      return true;
    }

    const todayISO = new Date().toISOString().split('T')[0];
    chrome.storage.local.get(['dadataUsage'], (res) => {
      let usage = res.dadataUsage || { date: todayISO, count: 0 };
      if (usage.date !== todayISO) usage = { date: todayISO, count: 0 };

      if (usage.count >= 10000) {
        rememberIdleBadge('ERR', '#E53E3E');
        recordNotificationEvent('Лимит DaData исчерпан', 'DaData: 10 000 / 10 000 на сегодня — включён локальный разбор имён', 'err', true, 'dadata_limit_err');
        sendResponse({ success: false, error: 'Limit exceeded' });
        return; 
      }

      const isPro = (mode === 'pro');
      const targetUrl = isPro ? "https://cleaner.dadata.ru/api/v1/clean/name" : "https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/fio";
      
      const reqHeaders = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": "Token " + key
      };
      if (isPro) reqHeaders["X-Secret"] = secret;

      const reqBody = isPro ? JSON.stringify([nameToClean]) : JSON.stringify({ query: nameToClean, count: 1 });

      fetchWithTimeout(targetUrl, {
        method: "POST",
        headers: reqHeaders,
        body: reqBody
      }, 15000)
      .then(res => {
        if (!res.ok) throw new Error(`Ошибка HTTP: ${res.status}`);
        return res.json();
      })
      .then(data => {
        updateAndCheckUsage(); 
        
        chrome.storage.local.get(['dadataUsage'], (cbRes) => {
          const cbUsage = cbRes.dadataUsage || { count: 0 };
          if (10000 - cbUsage.count > 500) rememberIdleBadge('', '#F57C00');
        });

        sendResponse({ success: true, data: data });
      })
      .catch(err => {
        rememberIdleBadge('ERR', '#E53E3E');
        sendResponse({ success: false, error: err.toString() });
      });
    });

    return true; 
  }

  // ===================== GEMINI / OpenAI-compatible: список доступных моделей =====================
  if (message.action === 'fetchGeminiModels') {
    const apiKey = (message.apiKey || '').trim();
    const apiBase = message.apiBase || '';
    if (!apiKey) { sendResponse({ success: false, error: 'Нет API-ключа' }); return true; }

    if (isOpenAICompatible(apiBase, apiKey)) {
      const base = buildOpenAIBase(apiBase);
      fetchWithTimeout(`${base}/models`, {
        headers: { 'Authorization': `Bearer ${apiKey}` }
      }, 15000)
        .then(async res => {
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${errText ? ': ' + errText.slice(0, 200) : ''}`);
          }
          return res.json();
        })
        .then(data => {
          const list = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
          const names = list
            .map(m => (typeof m === 'string' ? m : (m.id || m.name || '')))
            .filter(n => n && !n.toLowerCase().includes('embedding') && !n.toLowerCase().includes('whisper') && !n.toLowerCase().includes('tts') && !n.toLowerCase().includes('dall-e'));
          names.sort((a, b) => {
            const aGemini = (a.includes('gemini') || a.includes('flash')) ? 0 : 1;
            const bGemini = (b.includes('gemini') || b.includes('flash')) ? 0 : 1;
            if (aGemini !== bGemini) return aGemini - bGemini;
            return a.localeCompare(b);
          });
          sendResponse({ success: true, models: names });
        })
        .catch(err => sendResponse({ success: false, error: err.toString() }));

      return true;
    }

    fetchWithTimeout(buildGeminiModelsUrl(apiBase, apiKey), {}, 15000)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        const list = Array.isArray(data.models) ? data.models : [];
        const names = list
          .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map(m => (m.name || '').replace(/^models\//, ''))
          .filter(n => n && !n.toLowerCase().includes('embedding') && !n.toLowerCase().includes('vision') && !n.toLowerCase().includes('aqa'));
        // Приоритезируем flash-модели (самые быстрые и дешёвые) в начале списка
        names.sort((a, b) => {
          const aFlash = a.includes('flash') ? 0 : 1;
          const bFlash = b.includes('flash') ? 0 : 1;
          if (aFlash !== bFlash) return aFlash - bFlash;
          return b.localeCompare(a);
        });
        sendResponse({ success: true, models: names });
      })
      .catch(err => sendResponse({ success: false, error: err.toString() }));

    return true;
  }

  // ===================== GEMINI / OpenAI-compatible: проверка подключения =====================
  if (message.action === 'testGeminiConnection') {
    const apiKey = (message.apiKey || '').trim();
    const apiBase = message.apiBase || '';
    const model = message.model || '';
    if (!apiKey || !model) { sendResponse({ success: false, error: 'Не указан ключ или модель' }); return true; }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    if (isOpenAICompatible(apiBase, apiKey)) {
      const base = buildOpenAIBase(apiBase);
      fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model,
          messages: [{ role: 'user', content: 'Ответь одним словом: OK' }],
          max_tokens: 16
        })
      })
        .then(async res => {
          clearTimeout(timeoutId);
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${errText ? ': ' + errText.slice(0, 200) : ''}`);
          }
          return res.json();
        })
        .then(() => sendResponse({ success: true }))
        .catch(err => {
          clearTimeout(timeoutId);
          const msg = err && err.name === 'AbortError' ? 'Таймаут ожидания ответа от сервера (12 сек)' : err.toString();
          sendResponse({ success: false, error: msg });
        });

      return true;
    }

    fetch(buildGeminiUrl(apiBase, model, apiKey, 'generateContent'), {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Ответь одним словом: OK' }] }] })
    })
      .then(async res => {
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status}${errText ? ': ' + errText.slice(0, 200) : ''}`);
        }
        return res.json();
      })
      .then(() => { clearTimeout(timeoutId); sendResponse({ success: true }); })
      .catch(err => {
        clearTimeout(timeoutId);
        const msg = err && err.name === 'AbortError' ? 'Таймаут ожидания ответа от сервера (12 сек)' : err.toString();
        sendResponse({ success: false, error: msg });
      });

    return true;
  }

  // ===================== GEMINI / OpenAI-compatible: пакетная нормализация и проверка ФИО =====================
  if (message.action === 'backfillSheetFilterLinks') {
    chrome.storage.local.get(['tableSettings', 'highlightRules'], (res) => {
      const cfg = res.tableSettings || {};
      const targetUrl = getSheetTargetUrl(cfg);
      const spreadsheetUrl = getSpreadsheetUrl(cfg);
      if (!targetUrl || !spreadsheetUrl) {
        sendResponse({ success: false, error: 'Не настроена База данных или скрипт' });
        return;
      }
      const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
      const linksMap = {};
      rules.forEach((r) => {
        if (!r || !r.name) return;
        const link = getRuleEffectiveLink(r);
        if (link && /^https?:\/\//i.test(link) && !link.includes('docs.google.com/spreadsheets')) {
          linksMap[String(r.name).trim()] = link;
        }
      });
      fetchWithTimeout(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify({
          action: 'backfillFilterLinks',
          sheetUrl: spreadsheetUrl,
          date: message.date || '',
          linksMap: linksMap
        })
      })
        .then(r => r.json())
        .then(data => sendResponse(data || { success: false }))
        .catch(err => sendResponse({ success: false, error: String(err) }));
    });
    return true;
  }

  if (message.action === 'testLandingWithLastCandidate') {
    const rawUrl = String(message.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      sendResponse({ success: false, error: 'Некорректная ссылка' });
      return true;
    }
    chrome.storage.local.get(['landingLastCandidate', 'tableLastCandidate', 'highlightRules'], (st) => {
      const getCandName = (c) => (c && typeof c === 'object') ? String(c.name || c.cleanName || c.rawName || '').trim() : '';
      const cand = getCandName(st.landingLastCandidate)
        ? st.landingLastCandidate
        : (getCandName(st.tableLastCandidate)
          ? st.tableLastCandidate
          : { name: 'Иван Тестов', cleanName: 'Иван Тестов', gender: 'М', phone: '+79991112233', city: 'Москва', role: 'Автокурьер' });
      const rawCandName = getCandName(cand) || 'Иван Тестов';
      const rules = Array.isArray(st.highlightRules) ? st.highlightRules : [];
      const rule = rules.find(r => r && ((message.ruleId && r.id === message.ruleId) || (message.ruleName && r.name === message.ruleName))) || null;
      const { firstName, lastName } = splitCleanName(rawCandName);
      const patRe = /(вич|ыч|вна|чна|ична|оглы|кызы)$/i;
      const toks = rawCandName.replace(/[^А-ЯЁа-яё\-\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
      const midHit = toks.find(t => t.length >= 4 && patRe.test(t) && t.toLowerCase() !== String(firstName || '').toLowerCase() && t.toLowerCase() !== String(lastName || '').toLowerCase());
      const middleName = midHit ? (midHit.charAt(0).toUpperCase() + midHit.slice(1).toLowerCase()) : '';
      const cityCfg = rule ? parseCitySyntax(rule, cand.city || 'Москва') : { cityToPass: cand.city || 'Москва', useCarousel: false, cityIndex: 0 };
      const macroData = {
        macroFirstName: firstName || 'Иван',
        macroLastName: lastName || 'Тестов',
        macroMiddleName: middleName,
        macroGender: cand.gender === 'Ж' ? 'Ж' : 'М',
        macroPhone: cand.phone || '+79991112233',
        macroCity: cityCfg.cityToPass || cand.city || 'Москва',
        macroCityCarousel: cityCfg.useCarousel,
        macroCityIndex: cityCfg.cityIndex || 0,
        macroRole: rule ? getEffectiveRoleForDispatch(rule, cand) : mapRoleKeyFromRu(cand.role || 'Автокурьер'),
        macroAutoSubmit: false
      };
      chrome.tabs.create({ url: rawUrl, active: true }, (tab) => {
        if (tab && tab.id) {
          pendingMacros[tab.id] = macroData;
          sendResponse({ success: true, tabId: tab.id });
        } else {
          sendResponse({ success: false });
        }
      });
    });
    return true;
  }

  if (message.action === 'focusTabByMeta') {
    const tId = Number(message.tabId);
    if (!tId) { sendResponse({ ok: false }); return true; }
    chrome.tabs.get(tId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ ok: false });
        return;
      }
      if (tab.windowId != null) {
        chrome.windows.update(tab.windowId, { focused: true }, () => void chrome.runtime.lastError);
      }
      chrome.tabs.update(tId, { active: true }, () => {
        void chrome.runtime.lastError;
        sendResponse({ ok: true });
      });
    });
    return true;
  }

  if (message.action === 'landingCaptchaDetected') {
    const tabId = sender.tab && sender.tab.id;
    const winId = sender.tab && sender.tab.windowId;
    if (tabId) {
      const waiter = landingWaiters[tabId];
      if (waiter && waiter.timer) {
        clearTimeout(waiter.timer);
        waiter.timer = setTimeout(() => {
          chrome.tabs.get(tabId, (tabInfo) => {
            settleLanding(tabId, false, tabInfo || sender.tab);
          });
        }, 300000);
      }
      chrome.tabs.update(tabId, { active: true }, () => void chrome.runtime.lastError);
      if (winId != null && HAS_DESKTOP_WINDOWS && chrome.windows && typeof chrome.windows.update === 'function') {
        chrome.windows.update(winId, { focused: true }, () => void chrome.runtime.lastError);
      }
    }
    if (pipelineState.dispatching) {
      flushPendingSheetStatuses();
      dispatchRunSeq += 1;
      if (dispatchLastResumeMs > 0) {
        dispatchActiveElapsedMs += (Date.now() - dispatchLastResumeMs);
        dispatchLastResumeMs = 0;
      }
      clearTimeout(ruleRateTimers.__pump);
      const hasRemaining = sheetDispatchQueue.length > 0;
      chrome.storage.local.set({
        persistedDispatchQueue: hasRemaining ? sheetDispatchQueue : [],
        persistedDispatchStats: dispatchStats
      });
      broadcastPipelineState({
        dispatching: false,
        paused: true,
        pausedCount: sheetDispatchQueue.length,
        dispatchStatusText: 'Пауза: капча на лендинге — пройдите проверку и нажмите «Продолжить»'
      });
    }
    recordNotificationEvent(
      'Капча на лендинге',
      'Обнаружена проверка «Я не робот» (SmartCaptcha). Автоотправка поставлена на паузу — пройдите капчу на открытой вкладке.',
      'warn',
      true,
      'captcha_' + (tabId || 'tab')
    );
    sendResponse({ ok: true });
    return true;
  }

  if (message.action === 'classifyHhRolesBatch') {
    const items = Array.isArray(message.items) ? message.items.slice(0, 25) : [];
    const apiKey = String(message.apiKey || '').trim();
    const apiBase = String(message.apiBase || '').trim();
    const model = String(message.model || '').trim();
    if (!items.length || !apiKey || !model) {
      sendResponse({ success: false, results: [] });
      return true;
    }
    const rolePrompt = [
      'Ты классификатор резюме соискателей на вакансии доставки и склада.',
      'Для каждого объекта {id, title, snippet} выбери ОДНУ наиболее подходящую роль:',
      '- "car" — Автокурьер (водитель, экспедитор, такси, права категории B, личный автомобиль)',
      '- "bike" — Велокурьер (велосипед, электровелосипед, самокат)',
      '- "cart" — Сборщик (склад, кладовщик, комплектовщик, упаковщик, грузчик, РТЗ, мерчандайзер, магазин, продавец)',
      '- "walker" — Пеший курьер (пеший курьер, доставщик, разнорабочий, студент, без опыта, прочее)',
      'Верни строго JSON-массив объектов [{"id": "...", "roleKey": "car|bike|cart|walker"}] без markdown.'
    ].join('\n');
    const userMsg = JSON.stringify(items);

    const handleParsed = (text) => {
      const arr = parseGeminiJsonArray(text);
      const valid = Array.isArray(arr) ? arr.filter(x => x && x.id && /^(car|bike|cart|walker)$/.test(String(x.roleKey || '').trim())) : [];
      sendResponse({ success: true, results: valid });
    };

    if (isOpenAICompatible(apiBase, apiKey)) {
      const base = buildOpenAIBase(apiBase);
      fetchWithTimeout(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [{ role: 'system', content: rolePrompt }, { role: 'user', content: userMsg }]
        })
      })
        .then(r => r.json())
        .then(d => handleParsed(d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || '[]'))
        .catch(err => sendResponse({ success: false, error: String(err), results: [] }));
      return true;
    }

    fetchWithTimeout(buildGeminiUrl(apiBase, model, apiKey, 'generateContent'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: rolePrompt }] },
        contents: [{ parts: [{ text: userMsg }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                roleKey: { type: 'string', enum: ['car', 'bike', 'cart', 'walker'] }
              },
              required: ['id', 'roleKey']
            }
          },
          temperature: 0
        }
      })
    })
      .then(r => r.json())
      .then(d => {
        const txt = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts[0] && d.candidates[0].content.parts[0].text;
        handleParsed(txt || '[]');
      })
      .catch(err => sendResponse({ success: false, error: String(err), results: [] }));
    return true;
  }

  if (message.action === 'fetchGeminiBatch') {
    const apiKey = (message.apiKey || '').trim();
    const apiBase = message.apiBase || '';
    const model = message.model || '';
    const names = Array.isArray(message.names) ? message.names : [];

    if (!apiKey || !model || names.length === 0) {
      sendResponse({ success: false, error: 'Нет ключа, модели или списка имён' });
      return true;
    }

    const userText = 'Массив имён кандидатов для обработки:\n' + JSON.stringify(names);
    const geminiTemperature = 0;

    if (isOpenAICompatible(apiBase, apiKey)) {
      const base = buildOpenAIBase(apiBase);
      fetchWithTimeout(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model,
          temperature: geminiTemperature,
          messages: [
            { role: 'system', content: GEMINI_SYSTEM_PROMPT },
            { role: 'user', content: userText }
          ]
        })
      })
        .then(async res => {
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${errText ? ': ' + errText.slice(0, 200) : ''}`);
          }
          return res.json();
        })
        .then(data => {
          const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
          if (!text) throw new Error('Пустой ответ от API');
          const parsed = parseGeminiJsonArray(text);
          sendResponse({ success: true, results: parsed, model: model, temperature: geminiTemperature, prompt: GEMINI_SYSTEM_PROMPT });
        })
        .catch(err => sendResponse({ success: false, error: err.toString(), model: model, temperature: geminiTemperature, prompt: GEMINI_SYSTEM_PROMPT }));

      return true;
    }

    const responseSchema = {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          raw: { type: 'string' },
          isValid: { type: 'boolean' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          gender: { type: 'string', enum: ['M', 'F'] }
        },
        required: ['raw', 'isValid', 'firstName', 'lastName', 'gender']
      }
    };

    fetchWithTimeout(buildGeminiUrl(apiBase, model, apiKey, 'generateContent'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: GEMINI_SYSTEM_PROMPT }] },
        contents: [{ parts: [{ text: userText }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: responseSchema,
          temperature: geminiTemperature
        }
      })
    })
      .then(async res => {
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status}${errText ? ': ' + errText.slice(0, 200) : ''}`);
        }
        return res.json();
      })
      .then(data => {
        const text = data.candidates && data.candidates[0] && data.candidates[0].content &&
                     data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
                     data.candidates[0].content.parts[0].text;
        if (!text) throw new Error('Пустой ответ от Gemini');
        const parsed = parseGeminiJsonArray(text);
        sendResponse({ success: true, results: parsed, model: model, temperature: geminiTemperature, prompt: GEMINI_SYSTEM_PROMPT });
      })
      .catch(err => sendResponse({ success: false, error: err.toString(), model: model, temperature: geminiTemperature, prompt: GEMINI_SYSTEM_PROMPT }));

    return true;
  }
});

function updateAndCheckUsage() {
  const todayISO = new Date().toISOString().split('T')[0]; 
  
  chrome.storage.local.get(['dadataUsage', 'notifiedToday'], (res) => {
    let usage = res.dadataUsage || { date: todayISO, count: 0 };
    let notified = res.notifiedToday || { date: todayISO, alerted: false };

    if (usage.date !== todayISO) usage = { date: todayISO, count: 0 };
    if (notified.date !== todayISO) notified = { date: todayISO, alerted: false };

    usage.count += 1;
    chrome.storage.local.set({ dadataUsage: usage });

    const LIMIT = 10000;
    const remaining = LIMIT - usage.count;

    if (remaining <= 500 && remaining > 0) rememberIdleBadge(remaining.toString(), '#F57C00');

    if (remaining <= 500 && remaining > 0 && !notified.alerted) {
      notifyUser('⚠️ Лимит DaData на исходе', `Осталось ${remaining} запросов из ${LIMIT}. Вскоре скрипт перейдет в резервный режим работы.`);
      notified.alerted = true;
      chrome.storage.local.set({ notifiedToday: notified });
    }
  });
}

// Очистка памяти макросов при закрытии вкладки
chrome.tabs.onRemoved.addListener((tabId) => {
  delete pendingMacros[tabId];
  delete redirectedGoogleFillTabs[tabId];
  chrome.storage.local.get(['manualPendingMacros'], (st) => {
    const map = (st && st.manualPendingMacros && typeof st.manualPendingMacros === 'object') ? st.manualPendingMacros : null;
    if (map && map[String(tabId)]) {
      delete map[String(tabId)];
      chrome.storage.local.set({ manualPendingMacros: map });
    }
  });
});

const redirectedGoogleFillTabs = {};

function extractGoogleRedirectTarget(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (!/(^|\.)google\.[a-z.]+$/i.test(u.hostname)) return null;
    if (u.pathname !== '/url') return null;
    const q = u.searchParams.get('q') || u.searchParams.get('url');
    if (q && /^https?:\/\//i.test(q)) return q;
  } catch (e) {}
  return null;
}

function decodeHrFillFromUrl(rawUrl) {
  try {
    let urlStr = extractGoogleRedirectTarget(rawUrl) || String(rawUrl || '');
    if (!urlStr) return null;
    if (/%23hr_fill/i.test(urlStr) || /%2523hr_fill/i.test(urlStr)) {
      try { urlStr = decodeURIComponent(urlStr); } catch (eD) {}
      if (/%23hr_fill/i.test(urlStr)) {
        try { urlStr = decodeURIComponent(urlStr); } catch (eD2) {}
      }
    }
    const idx = urlStr.indexOf('#hr_fill=');
    if (idx === -1) return null;
    let b64 = urlStr.slice(idx + 9).split('&')[0].split('#')[0].trim();
    if (!b64) return null;
    b64 = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const jsonStr = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(jsonStr);
  } catch (e) {
    return null;
  }
}

function registerManualSheetFillForTab(tabId, d, cb) {
  if (!tabId || !d) { if (cb) cb(); return; }
  const fName = String(d.f || '').trim();
  const item = {
    rawName: d.n || '',
    cleanName: d.n || '',
    gender: d.g === 'Ж' ? 'Ж' : 'М',
    phone: d.p || '',
    city: d.c || '',
    role: d.r || '',
    filterName: fName,
    sheetName: d.s || ''
  };
  const { firstName, lastName } = splitCleanName(item.cleanName || item.rawName);
  const extractPatronymicManual = (...sources) => {
    const patRe = /(вич|ыч|вна|чна|ична|оглы|кызы)$/i;
    for (let s = 0; s < sources.length; s++) {
      const toks = String(sources[s] || '').replace(/[^А-ЯЁа-яё\-\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
      const hit = toks.find(t => t.length >= 4 && patRe.test(t) && t.toLowerCase() !== String(firstName || '').toLowerCase() && t.toLowerCase() !== String(lastName || '').toLowerCase());
      if (hit) return hit.charAt(0).toUpperCase() + hit.slice(1).toLowerCase();
    }
    return '';
  };
  const middleName = extractPatronymicManual(item.cleanName, item.rawName);

  // Синхронно записываем базовый макрос сразу, чтобы исключить гонку при быстром редиректе
  const baseMacroData = {
    macroFirstName: firstName,
    macroLastName: lastName,
    macroMiddleName: middleName,
    macroGender: item.gender,
    macroPhone: item.phone,
    macroCity: item.city || '',
    macroCityCarousel: false,
    macroCityIndex: 0,
    macroRole: mapRoleKeyFromRu(item.role),
    macroAutoSubmit: false
  };
  pendingMacros[tabId] = baseMacroData;
  lateLanding[tabId] = {
    manual: true,
    ruleId: 'manual_sheet',
    sheetItem: item
  };

  chrome.storage.local.get(['highlightRules', 'manualPendingMacros'], (st) => {
    const rules = Array.isArray(st.highlightRules) ? st.highlightRules : [];
    const rule = rules.find(r => r && String(r.name || '').trim() === fName) || null;
    const cityCfg = rule ? parseCitySyntax(rule, item.city) : { cityToPass: item.city || '', useCarousel: false, cityIndex: 0 };
    const macroData = {
      macroFirstName: firstName,
      macroLastName: lastName,
      macroMiddleName: middleName,
      macroGender: item.gender,
      macroPhone: item.phone,
      macroCity: cityCfg.cityToPass || item.city || '',
      macroCityCarousel: cityCfg.useCarousel,
      macroCityIndex: cityCfg.cityIndex || 0,
      macroRole: rule ? getEffectiveRoleForDispatch(rule, item) : mapRoleKeyFromRu(item.role),
      macroAutoSubmit: false
    };
    pendingMacros[tabId] = macroData;
    lateLanding[tabId] = {
      manual: true,
      ruleId: (rule && rule.id) || 'manual_sheet',
      sheetItem: item
    };
    saveLateLandingSession();

    const map = (st && st.manualPendingMacros && typeof st.manualPendingMacros === 'object') ? { ...st.manualPendingMacros } : {};
    const now = Date.now();
    Object.keys(map).forEach((k) => {
      if (!map[k] || now - (map[k].ts || 0) > 15 * 60 * 1000) delete map[k];
    });
    map[String(tabId)] = { ts: now, data: macroData };
    chrome.storage.local.set({ manualPendingMacros: map }, () => {
      if (cb) cb();
    });
  });
}

function handlePotentialHrFillTab(tabId, rawUrl) {
  if (!tabId || !rawUrl) return;
  const s = String(rawUrl);
  if (!/hr_fill(?:=|%3d|%253d)/i.test(s)) return;
  const decoded = decodeHrFillFromUrl(s);
  if (!decoded) return;
  registerManualSheetFillForTab(tabId, decoded);

  const googleTarget = extractGoogleRedirectTarget(s);
  if (googleTarget && (!redirectedGoogleFillTabs[tabId] || Date.now() - redirectedGoogleFillTabs[tabId] > 3000)) {
    redirectedGoogleFillTabs[tabId] = Date.now();
    chrome.tabs.update(tabId, { url: googleTarget }, () => void chrome.runtime.lastError);
  }
}

chrome.tabs.onCreated.addListener((tab) => {
  const url = (tab && (tab.pendingUrl || tab.url)) || '';
  if (url) handlePotentialHrFillTab(tab.id, url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (tab && (tab.pendingUrl || tab.url)) || '';
  if (url) handlePotentialHrFillTab(tabId, url);
});

// ==================== ПРОВЕРКА ОБНОВЛЕНИЙ (РАЗ В ДЕНЬ) ====================
const HR_UPDATE_REPO = 'C1ickbate/hr-highlighter-pro';
const HR_UPDATE_ALARM = 'hr_update_check';
const HR_UPDATE_NOTIF_ID = 'hr_update_available';
const HR_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;

function hrParseVersion(ver) {
  return String(ver || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

function hrIsNewerVersion(remoteVer, localVer) {
  const a = hrParseVersion(remoteVer);
  const b = hrParseVersion(localVer);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

function hrEnsureUpdateAlarm() {
  if (!chrome.alarms) return;
  try {
    chrome.alarms.get(HR_UPDATE_ALARM, (existing) => {
      void chrome.runtime.lastError;
      if (!existing) {
        chrome.alarms.create(HR_UPDATE_ALARM, { periodInMinutes: 1440 });
      }
    });
  } catch (_) {}
}

async function hrCheckForUpdates(force) {
  try {
    const st = await new Promise((resolve) => {
      chrome.storage.local.get(['updateCheckedAt', 'lastNotifiedUpdateTag', 'availableUpdate'], (res) => {
        void chrome.runtime.lastError;
        resolve(res || {});
      });
    });
    const now = Date.now();
    if (!force && st.updateCheckedAt && now - Number(st.updateCheckedAt) < HR_UPDATE_INTERVAL_MS) {
      return { ok: true, skipped: true };
    }

    const resp = await fetchWithTimeout(
      `https://api.github.com/repos/${HR_UPDATE_REPO}/releases/latest`,
      { headers: { Accept: 'application/vnd.github+json' } },
      10000
    );
    if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
    const rel = await resp.json();
    const tag = String((rel && rel.tag_name) || '').trim();
    const localVer = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '0';
    if (!tag) return { ok: false, error: 'Нет релизов' };

    const releaseUrl = String((rel && rel.html_url) || `https://github.com/${HR_UPDATE_REPO}/releases/latest`);
    const zipUrl = String((rel && rel.zipball_url) || releaseUrl);
    const body = String((rel && rel.body) || '').trim().slice(0, 1500);

    if (hrIsNewerVersion(tag, localVer)) {
      const info = {
        tag,
        version: tag.replace(/^v/i, ''),
        url: releaseUrl,
        zipUrl,
        body,
        checkedAt: now
      };
      const prevTag = (st.availableUpdate && st.availableUpdate.tag) || '';
      const updatePatch = { availableUpdate: info, updateCheckedAt: now };
      if (prevTag !== tag) updatePatch.dismissedUpdateTag = '';
      chrome.storage.local.set(updatePatch, () => void chrome.runtime.lastError);

      if (st.lastNotifiedUpdateTag !== tag && chrome.notifications && typeof chrome.notifications.create === 'function') {
        chrome.notifications.create(HR_UPDATE_NOTIF_ID, {
          type: 'basic',
          iconUrl: 'icon.png',
          title: 'HR Highlighter Pro — есть обновление',
          message: `Доступна версия ${tag}. Нажмите, чтобы открыть страницу скачивания.`
        }, () => void chrome.runtime.lastError);
        chrome.storage.local.set({ lastNotifiedUpdateTag: tag }, () => void chrome.runtime.lastError);
      }
      return { ok: true, update: info, upToDate: false };
    } else {
      chrome.storage.local.set({ availableUpdate: null, updateCheckedAt: now }, () => void chrome.runtime.lastError);
      return { ok: true, update: null, upToDate: true };
    }
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Нет соединения' };
  }
}

if (chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.action) return;
    if (message.action === 'checkForUpdatesNow') {
      hrCheckForUpdates(true).then((result) => sendResponse(result));
      return true;
    }
    if (message.action === 'checkLandingLinks') {
      chrome.storage.local.get(['highlightRules'], async (res) => {
        void chrome.runtime.lastError;
        const rules = (Array.isArray(res && res.highlightRules) ? res.highlightRules : []).filter(r => r && r.isActive !== false);
        const seen = new Set();
        const targets = [];
        for (const r of rules) {
          if (r.targetType === 'sheet') continue;
          const raw = String(r.landingLink || r.link || '').trim();
          if (!raw || !/^https?:\/\//i.test(raw) || raw.includes('docs.google.com/spreadsheets') || raw.includes('script.google.com/macros')) continue;
          if (seen.has(raw)) continue;
          seen.add(raw);
          targets.push({ name: r.name || raw.slice(0, 32), url: raw });
        }
        if (!targets.length) {
          sendResponse({ ok: true, results: [] });
          return;
        }
        const results = await Promise.all(targets.map(async (item) => {
          try {
            const resp = await fetchWithTimeout(item.url, { method: 'GET', redirect: 'follow' }, 5000);
            if (resp.status === 404 || resp.status === 410) {
              return { name: item.name, status: 'err', detail: `HTTP ${resp.status} — страница не найдена` };
            }
            if (resp.status === 403 || resp.status === 405 || resp.status === 401 || resp.status === 429) {
              return { name: item.name, status: 'warn', detail: `HTTP ${resp.status} — проверьте вручную` };
            }
            if (resp.ok || (resp.status >= 300 && resp.status < 400)) {
              return { name: item.name, status: 'ok', detail: 'Доступен' };
            }
            return { name: item.name, status: 'warn', detail: `HTTP ${resp.status} — проверьте вручную` };
          } catch (_) {
            return { name: item.name, status: 'err', detail: 'Нет ответа (таймаут или сбой)' };
          }
        }));
        sendResponse({ ok: true, results });
      });
      return true;
    }
    if (message.action === 'yfQuestionsMissing') {
      const formKey = String(message.url || '').split('?')[0].slice(0, 120) || 'unknown';
      const tabId = sender && sender.tab && sender.tab.id;
      const windowId = sender && sender.tab && sender.tab.windowId;
      chrome.storage.local.get(['yfMissCounts'], (res) => {
        void chrome.runtime.lastError;
        const map = (res && res.yfMissCounts && typeof res.yfMissCounts === 'object') ? Object.assign({}, res.yfMissCounts) : {};
        const count = (Number(map[formKey]) || 0) + 1;
        map[formKey] = count;
        chrome.storage.local.set({ yfMissCounts: map }, () => void chrome.runtime.lastError);
        if (count === 2) {
          recordNotificationEvent(
            'Похоже, изменилась форма Яндекса',
            `2 раза подряд не нашлись поля на ${formKey}. Проверьте вручную.`,
            'err',
            true,
            null,
            { tabId, windowId, url: message.url || '' }
          );
        }
      });
      sendResponse({ ok: true });
      return false;
    }
    if (message.action === 'yfQuestionsFound') {
      const formKey = String(message.url || '').split('?')[0].slice(0, 120) || 'unknown';
      chrome.storage.local.get(['yfMissCounts'], (res) => {
        void chrome.runtime.lastError;
        const map = (res && res.yfMissCounts && typeof res.yfMissCounts === 'object') ? Object.assign({}, res.yfMissCounts) : {};
        if (map[formKey]) {
          delete map[formKey];
          chrome.storage.local.set({ yfMissCounts: map }, () => void chrome.runtime.lastError);
        }
      });
      sendResponse({ ok: true });
      return false;
    }
    if (message.action === 'appendErrorLog') {
      appendHrErrorLog(message.level || 'ИНФО', message.message || '');
      sendResponse({ ok: true });
      return false;
    }
    if (message.action === 'checkGasScriptVersion') {
      const targetUrl = String(message.scriptUrl || '').trim();
      hrCheckGasScriptVersion(targetUrl).then((status) => {
        sendResponse({ ok: true, status });
      }).catch(() => {
        sendResponse({ ok: false });
      });
      return true;
    }
  });
}

const EXPECTED_GAS_VERSION = '8.0.2';
const HR_POST_UPDATE_NOTES =
  '• Архив и Корзина объединены по цветным папкам групп (автосклейка, возврат всей группы или по одному фильтру).\n' +
  '• Корзина очищается автоматически через 10 дней (без лимита в 10 записей).\n' +
  '• Ровная сетка до 3 колонок на широких мониторах и стабильная ширина всех окон.\n' +
  '• Исправлены HeadHunter (Имя Фамилия, DaData, строгая проверка ФИО), резерв групп, досылка статусов и бэкапы.';

async function hrCheckGasScriptVersion(explicitUrl) {
  let scriptUrl = String(explicitUrl || '').trim();
  if (!scriptUrl) {
    const st = await new Promise((resolve) => chrome.storage.local.get(['tableSettings'], (r) => resolve(r || {})));
    scriptUrl = getSheetTargetUrl(st.tableSettings || {});
  }
  if (!scriptUrl || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(scriptUrl)) {
    return null;
  }
  try {
    const r = await fetchWithTimeout(scriptUrl, { method: 'GET', redirect: 'follow' }, 15000);
    if (!r.ok) return null;
    const data = await r.json().catch(() => null);
    if (!data || !data.success) return null;
    const remoteVer = String(data.scriptVersion || '').trim();
    const outdated = !remoteVer || hrIsNewerVersion(EXPECTED_GAS_VERSION, remoteVer);
    const statusObj = {
      url: scriptUrl,
      version: remoteVer,
      expected: EXPECTED_GAS_VERSION,
      outdated,
      checkedAt: Date.now()
    };
    chrome.storage.local.set({ gasScriptVersionStatus: statusObj }, () => void chrome.runtime.lastError);
    return statusObj;
  } catch (_) {
    return null;
  }
}

// Контроль «зависшего» прогона (порог = макс(3 мин, интервал фильтра × 2))
let hrLastRunProgressAt = Date.now();
let hrLastRunSig = '';
let hrStallNotifiedForSig = '';

function hrCheckStalledRun() {
  const activeDispatch = !!pipelineState.dispatching && !pipelineState.paused;
  const activeParse = !!pipelineState.parsing && !pipelineState.parsePaused;
  if (!activeDispatch && !activeParse) {
    hrLastRunSig = '';
    hrStallNotifiedForSig = '';
    return;
  }
  const sig = activeDispatch
    ? `d:${dispatchLandingDoneCount}:${sheetDispatchQueue.length}:${sheetDispatchActive}`
    : `p:${parseScannedCount}:${parseExportedCount}:${parseSkippedCount}`;
  if (sig !== hrLastRunSig) {
    hrLastRunSig = sig;
    hrLastRunProgressAt = Date.now();
    hrStallNotifiedForSig = '';
    return;
  }
  chrome.storage.local.get(['highlightRules', 'activeParsePipeline'], (res) => {
    void chrome.runtime.lastError;
    const rules = (Array.isArray(res && res.highlightRules) ? res.highlightRules : []).filter(r => r && r.isActive !== false);
    const maxIntervalSec = rules.reduce((m, r) => Math.max(m, Number(r && r.rateLimit) || 0), 0);
    const thresholdMs = Math.max(3 * 60 * 1000, maxIntervalSec * 2 * 1000);
    if (Date.now() - hrLastRunProgressAt >= thresholdMs && hrStallNotifiedForSig !== sig) {
      hrStallNotifiedForSig = sig;
      const what = activeDispatch ? 'Автоотправка' : 'Парсинг';
      let meta = undefined;
      if (activeDispatch) {
        const waiterTabId = Number(Object.keys(landingWaiters)[0]) || 0;
        if (waiterTabId > 0) {
          const w = landingWaiters[waiterTabId] || {};
          meta = { tabId: waiterTabId, windowId: w.landingWindowId || null };
        }
      } else if (res && res.activeParsePipeline && res.activeParsePipeline.tabId) {
        meta = { tabId: res.activeParsePipeline.tabId, windowId: res.activeParsePipeline.windowId || null };
      }
      recordNotificationEvent(
        'Прогон, возможно, завис',
        `${what} не продвигается больше ${Math.round(thresholdMs / 60000)} мин. Проверьте открытую вкладку.`,
        'warn',
        true,
        null,
        meta
      );
    }
  });
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === 'hr_stall_check') hrCheckStalledRun();
  });
  try { chrome.alarms.create('hr_stall_check', { periodInMinutes: 1 }); } catch (_) {}
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === HR_UPDATE_ALARM) hrCheckForUpdates(true);
  });
}
if (chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener((details) => {
    hrEnsureUpdateAlarm();
    hrCheckForUpdates(false);
    if (details && details.reason === 'update') {
      const curVer = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || EXPECTED_GAS_VERSION;
      const prevVer = String(details.previousVersion || '').trim();
      if (curVer && prevVer !== curVer) {
        chrome.storage.local.get(['tableSettings'], (st) => {
          void chrome.runtime.lastError;
          const scriptUrl = getSheetTargetUrl((st && st.tableSettings) || {});
          const hasGasUrl = !!(scriptUrl && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(scriptUrl));
          const bellMsg = hasGasUrl
            ? `Установлена версия v${curVer}. Новые Архив/Корзина по группам, автоочистка Корзины через 10 дней, сетка до 3 колонок и исправления HH/Автоотправки. Рекомендуется обновить Google Apps Script в таблице.`
            : `Установлена версия v${curVer}. Новые Архив/Корзина по группам, автоочистка Корзины через 10 дней, сетка до 3 колонок и исправления HH/Автоотправки.`;
          recordNotificationEvent(`Обновление до v${curVer}`, bellMsg, 'info', false);
          chrome.storage.local.set({
            pendingPostUpdateToast: {
              version: curVer,
              prevVersion: prevVer,
              notes: HR_POST_UPDATE_NOTES,
              hasGasUrl,
              createdAt: Date.now()
            }
          }, () => void chrome.runtime.lastError);
          if (hasGasUrl) {
            hrCheckGasScriptVersion(scriptUrl);
          }
        });
      }
    }
  });
}
if (chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    hrEnsureUpdateAlarm();
    hrCheckForUpdates(false);
  });
}
if (chrome.notifications && chrome.notifications.onClicked) {
  chrome.notifications.onClicked.addListener((notifId) => {
    if (notifId === HR_UPDATE_NOTIF_ID) {
      chrome.storage.local.get(['availableUpdate'], (res) => {
        void chrome.runtime.lastError;
        const url = (res && res.availableUpdate && res.availableUpdate.url)
          || `https://github.com/${HR_UPDATE_REPO}/releases/latest`;
        safeCreateTab({ url, active: true });
      });
      return;
    }
    const target = notifTargetById[notifId];
    if (!target) return;
    if (target.tabId) {
      chrome.tabs.update(target.tabId, { active: true }, () => {
        if (chrome.runtime.lastError) {
          if (target.url) safeCreateTab({ url: target.url, active: true });
          return;
        }
        if (target.windowId && chrome.windows && typeof chrome.windows.update === 'function') {
          chrome.windows.update(target.windowId, { focused: true }, () => void chrome.runtime.lastError);
        }
      });
    } else if (target.url) {
      safeCreateTab({ url: target.url, active: true });
    } else if (target.action === 'openReport') {
      safeCreateTab({ url: chrome.runtime.getURL('options.html?tab=1'), active: true });
    }
  });
}
hrEnsureUpdateAlarm();
