const IS_ANDROID_UI = /Android/i.test(navigator.userAgent || '');
const IS_TAB_VIEW = location.search.indexOf('tab=1') !== -1;
const IS_TABLET_MODE = IS_ANDROID_UI || IS_TAB_VIEW;
if (IS_TAB_VIEW) {
  document.documentElement.classList.add('options-tablet');
} else if (IS_ANDROID_UI && location.search.indexOf('panel=1') === -1) {
  // На Android popup схлопывается при 100%-размерах, поэтому сразу открываем полноэкранную вкладку настроек
  try {
    const tabUrl = chrome.runtime.getURL('options.html?tab=1');
    chrome.tabs.query({}, (tabs) => {
      void chrome.runtime.lastError;
      const existing = (tabs || []).find((t) => (t.url || '').indexOf(tabUrl) === 0);
      if (existing && existing.id != null) {
        chrome.tabs.update(existing.id, { active: true }, () => {
          void chrome.runtime.lastError;
          window.close();
        });
      } else {
        chrome.tabs.create({ url: tabUrl, active: true }, () => {
          void chrome.runtime.lastError;
          window.close();
        });
      }
    });
  } catch (_) {}
}

if (location.search.indexOf('panel=1') !== -1) document.documentElement.classList.add('options-panel');
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initLandingUI();
  restoreOptions();
  const dockSourceBtn = document.getElementById('dock-source-toggle-btn');
  function applySourceModeToUI(mode) {
    const m = mode === 'hh' ? 'hh' : 'kuper';
    document.documentElement.setAttribute('data-source', m);
    if (dockSourceBtn) {
      dockSourceBtn.innerHTML = m === 'hh'
        ? '<span class="dock-hh-badge" aria-hidden="true">hh</span>'
        : '<img src="kuper-icon.png" alt="Kuper" width="19" height="19" draggable="false">';
      dockSourceBtn.title = m === 'hh'
        ? 'Источник: HeadHunter | Нажмите, чтобы переключить на CRM Kuper'
        : 'Источник: CRM Kuper | Нажмите, чтобы переключить на HeadHunter';
    }
    const dbTitle = document.getElementById('table-popover-title');
    if (dbTitle) dbTitle.textContent = m === 'hh' ? 'БАЗА ДАННЫХ · HH' : 'БАЗА ДАННЫХ · KUPER';
    if (typeof syncHubModeUI === 'function') syncHubModeUI();
  }
  window.__applySourceModeToUI = applySourceModeToUI;

  function reloadActiveProfileUI() {
    chrome.storage.local.get(['tableSettings', 'tableSendCount', 'landingLastCandidate', 'tableLastCandidate', 'landingTimeWindow', 'parseTimeWindow', 'autoTimeWindow', 'hubSavedModes'], (r) => {
      if (typeof applyTableSettingsToUI === 'function') {
        applyTableSettingsToUI(r.tableSettings || { enabled: false, strictNameCheck: false, postUrl: '', sheetUrl: '' });
      }
      if (typeof paintTableLimit === 'function') {
        tableSendCount = Number(r.tableSendCount) || 0;
        paintTableLimit();
      }
      if (typeof landingLastCandidate !== 'undefined') landingLastCandidate = r.landingLastCandidate || null;
      if (typeof tableLastCandidate !== 'undefined') tableLastCandidate = r.tableLastCandidate || null;
      if (typeof fillLastRow === 'function') {
        fillLastRow(document.getElementById('landing-last-row'), landingLastCandidate);
      }
      if (r.hubSavedModes && typeof r.hubSavedModes === 'object') {
        hubModeParse = !!r.hubSavedModes.parse;
        hubModeAuto = !!r.hubSavedModes.auto;
      } else {
        hubModeParse = false;
        hubModeAuto = false;
      }
      if (typeof syncHubModeUI === 'function') syncHubModeUI();
      if (typeof paintHubCalendar === 'function') paintHubCalendar();
      chrome.storage.local.get(['optionsScrollTopBySource'], (sr) => {
        const map = sr.optionsScrollTopBySource || {};
        const srcKey = getCurrentSourceKey();
        if (typeof map[srcKey] === 'number') {
          optionsViewScroll = map[srcKey];
          applyOptionsScroll();
        }
      });
    });
  }

  chrome.storage.local.get(['activeSourceMode'], (res) => {
    applySourceModeToUI(res.activeSourceMode === 'hh' ? 'hh' : 'kuper');
  });

  if (dockSourceBtn) {
    dockSourceBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      const curMode = document.documentElement.getAttribute('data-source') === 'hh' ? 'hh' : 'kuper';
      const targetMode = curMode === 'hh' ? 'kuper' : 'hh';
      chrome.runtime.sendMessage({ action: 'switchSourceMode', mode: targetMode }, (resp) => {
        if (chrome.runtime.lastError) return;
        if (!resp || !resp.success) {
          const note = document.getElementById('landing-parse-note');
          if (note) {
            note.textContent = (resp && resp.error) ? resp.error : 'Сначала поставьте прогон на паузу';
            note.classList.add('open', 'tone-err');
            setTimeout(() => note.classList.remove('open', 'tone-err'), 3200);
          }
          return;
        }
        applySourceModeToUI(resp.mode);
        reloadActiveProfileUI();
      });
    });
  }
  // Тема интерфейса: по умолчанию следует за системой Windows/Chrome + ручное переключение кнопкой слева в шапке
  const themeBtn = document.getElementById('theme-toggle-btn');
  const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
  let savedThemePref = null;

  const MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
  const SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>';

  function applyUiTheme(mode) {
    const isDark = mode === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (themeBtn) {
      themeBtn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
      themeBtn.title = isDark ? 'Включить светлую тему' : 'Включить тёмную тему';
    }
  }

  chrome.storage.local.get(['uiTheme', 'uiThemeSysAtSet'], (res) => {
    const sysNow = darkMql.matches ? 'dark' : 'light';
    const storedPref = (res.uiTheme === 'dark' || res.uiTheme === 'light') ? res.uiTheme : null;
    const sysAtSet = (res.uiThemeSysAtSet === 'dark' || res.uiThemeSysAtSet === 'light') ? res.uiThemeSysAtSet : null;
    // Если тема ОС (Windows/macOS) сменилась с момента ручного клика — снова следуем за системой
    if (storedPref && sysAtSet && sysAtSet === sysNow) {
      savedThemePref = storedPref;
      applyUiTheme(storedPref);
    } else {
      savedThemePref = null;
      if (storedPref) chrome.storage.local.remove(['uiTheme', 'uiThemeSysAtSet']);
      applyUiTheme(sysNow);
    }
  });
  if (darkMql && typeof darkMql.addEventListener === 'function') {
    darkMql.addEventListener('change', (e) => {
      savedThemePref = null;
      chrome.storage.local.remove(['uiTheme', 'uiThemeSysAtSet']);
      applyUiTheme(e.matches ? 'dark' : 'light');
    });
  }
  if (themeBtn) {
    themeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const curDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const nextMode = curDark ? 'light' : 'dark';
      const sysNow = darkMql.matches ? 'dark' : 'light';
      applyUiTheme(nextMode);
      if (nextMode === sysNow) {
        savedThemePref = null;
        chrome.storage.local.remove(['uiTheme', 'uiThemeSysAtSet']);
      } else {
        savedThemePref = nextMode;
        chrome.storage.local.set({ uiTheme: nextMode, uiThemeSysAtSet: sysNow });
      }
    });
  }

  const openPanelBtn = document.querySelector('.open-panel-btn');
  if (openPanelBtn) {
    if (location.search.indexOf('panel=1') !== -1 || location.search.indexOf('tab=1') !== -1) {
      openPanelBtn.classList.add('is-active');
      openPanelBtn.title = IS_TABLET_MODE ? 'Открыто в отдельной вкладке' : 'Открыто в отдельном окне';
    } else if (IS_TABLET_MODE || !chrome.windows || typeof chrome.windows.getAll !== 'function') {
      const tUrl = chrome.runtime.getURL('options.html?tab=1');
      chrome.tabs.query({}, (tabs) => {
        void chrome.runtime.lastError;
        const exists = (tabs || []).some(t => (t.url || '').indexOf(tUrl) === 0);
        if (exists) {
          openPanelBtn.classList.add('is-active');
          openPanelBtn.title = 'Перейти в открытую вкладку настроек';
        }
      });
    } else {
      const pUrl = chrome.runtime.getURL('options.html?panel=1');
      chrome.windows.getAll({ populate: true }, (wins) => {
        void chrome.runtime.lastError;
        const exists = (wins || []).some(w => (w.tabs || []).some(t => (t.url || '').indexOf(pUrl) === 0));
        if (exists) {
          openPanelBtn.classList.add('is-active');
          openPanelBtn.title = 'Перейти в открытое отдельное окно';
        }
      });
    }
    openPanelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openOptionsPanel();
    });
  }

  // Центр уведомлений (кнопка-колокольчик слева в верхней шапке)
  const notifBtn = document.getElementById('notif-center-btn');
  const notifWrap = document.getElementById('notif-popover-wrap');
  const notifListEl = document.getElementById('notif-list');
  const notifReportEl = document.getElementById('notif-report-panel');
  const notifSummaryEl = document.getElementById('notif-summary-panel');
  const notifTabEvents = document.getElementById('notif-tab-events');
  const notifTabReport = document.getElementById('notif-tab-report');
  const notifTabSummary = document.getElementById('notif-tab-summary');
  const notifDotEl = document.getElementById('notif-unread-dot');
  const notifClearBtn = document.getElementById('notif-clear-btn');
  let activeNotifTab = 'events';
  let summaryPeriod = 'today';

  function renderSummaryPanel() {
    if (!notifSummaryEl) return;
    chrome.storage.local.get(['dispatchAnalyticsByDay'], (res) => {
      const store = (res && res.dispatchAnalyticsByDay && typeof res.dispatchAnalyticsByDay === 'object') ? res.dispatchAnalyticsByDay : {};
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const todayKey = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
      const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

      const filtersAgg = {};
      const cityFiltersAgg = {};
      let totSent = 0, totDup = 0, totErr = 0, totNoCity = 0;

      Object.keys(store).forEach((dayKey) => {
        const day = store[dayKey];
        if (!day || typeof day !== 'object') return;
        if (summaryPeriod === 'today' && dayKey !== todayKey) return;
        if (summaryPeriod === '7d' && Number(day.ts) > 0 && Number(day.ts) < cutoffMs && dayKey !== todayKey) return;
        const flts = day.filters || {};
        Object.keys(flts).forEach((fn) => {
          if (!filtersAgg[fn]) filtersAgg[fn] = { sent: 0, dup: 0, err: 0, noCity: 0 };
          const s = Number(flts[fn].sent) || 0;
          const d = Number(flts[fn].dup) || 0;
          const e = Number(flts[fn].err) || 0;
          const nc = Number(flts[fn].noCity) || 0;
          filtersAgg[fn].sent += s;
          filtersAgg[fn].dup += d;
          filtersAgg[fn].err += e;
          filtersAgg[fn].noCity += nc;
          totSent += s;
          totDup += d;
          totErr += e;
          totNoCity += nc;
        });

        const cfMap = day.cityFilters && Object.keys(day.cityFilters).length ? day.cityFilters : null;
        if (cfMap) {
          Object.keys(cfMap).forEach((cfKey) => {
            const entry = cfMap[cfKey];
            if (!entry) return;
            const city = String(entry.city || '').trim() || 'Не указан';
            const filter = String(entry.filter || '').trim();
            const aggKey = city + '||' + filter;
            if (!cityFiltersAgg[aggKey]) cityFiltersAgg[aggKey] = { city, filter, sent: 0, dup: 0, err: 0, noCity: 0 };
            cityFiltersAgg[aggKey].sent += Number(entry.sent) || 0;
            cityFiltersAgg[aggKey].dup += Number(entry.dup) || 0;
            cityFiltersAgg[aggKey].err += Number(entry.err) || 0;
            cityFiltersAgg[aggKey].noCity += Number(entry.noCity) || 0;
          });
        } else {
          const cts = day.cities || {};
          Object.keys(cts).forEach((cn) => {
            const aggKey = cn + '||';
            if (!cityFiltersAgg[aggKey]) cityFiltersAgg[aggKey] = { city: cn, filter: '', sent: 0, dup: 0, err: 0, noCity: 0 };
            cityFiltersAgg[aggKey].sent += Number(cts[cn].sent) || 0;
            cityFiltersAgg[aggKey].dup += Number(cts[cn].dup) || 0;
            cityFiltersAgg[aggKey].err += Number(cts[cn].err) || 0;
            cityFiltersAgg[aggKey].noCity += Number(cts[cn].noCity) || 0;
          });
        }
      });

      const rateToneClass = (rate) => (rate >= 70 ? 'summary-rate-ok' : (rate >= 40 ? 'summary-rate-warn' : 'summary-rate-err'));

      const filterRows = Object.keys(filtersAgg).map((name) => {
        const s = filtersAgg[name];
        const total = s.sent + s.dup + s.err + s.noCity;
        const rate = total > 0 ? Math.round((s.sent / total) * 100) : 0;
        return { name, sent: s.sent, dup: s.dup, issues: s.err + s.noCity, total, rate };
      }).sort((a, b) => b.total - a.total);

      const badCities = Object.values(cityFiltersAgg)
        .map((c) => Object.assign({}, c, { issues: c.err + c.noCity }))
        .filter((c) => c.issues > 0)
        .sort((a, b) => (b.issues - a.issues) || (a.sent - b.sent))
        .slice(0, 12);

      const headerHtml = `<div class="summary-period-bar">
        <span class="summary-section-title" style="margin:0;">Сводка автоотправки</span>
        <div class="summary-period-switch">
          <button type="button" class="summary-period-btn ${summaryPeriod === 'today' ? 'active' : ''}" data-sum-period="today">Сегодня</button>
          <button type="button" class="summary-period-btn ${summaryPeriod === '7d' ? 'active' : ''}" data-sum-period="7d">7 дней</button>
        </div>
      </div>`;

      let bodyHtml = '';
      if (!filterRows.length) {
        bodyHtml = '<div style="text-align:center; color:var(--muted); font-size:12px; padding:18px 8px;">Пока нет данных за выбранный период. Данные появятся после автоотправки.</div>';
      } else {
        const totIssues = totErr + totNoCity;
        const totAll = totSent + totDup + totIssues;
        const totRate = totAll > 0 ? Math.round((totSent / totAll) * 100) : 0;
        bodyHtml += `<div class="summary-totals-bar">
          <div class="summary-kpi"><div class="summary-kpi-val ${rateToneClass(totRate)}">${totRate}%</div><div class="summary-kpi-lbl">Успех</div></div>
          <div class="summary-kpi"><div class="summary-kpi-val">${totSent}</div><div class="summary-kpi-lbl">Отправлено</div></div>
          <div class="summary-kpi"><div class="summary-kpi-val">${totDup}</div><div class="summary-kpi-lbl">Дубли</div></div>
          <div class="summary-kpi"><div class="summary-kpi-val ${totIssues > 0 ? 'summary-rate-err' : ''}">${totIssues}</div><div class="summary-kpi-lbl">Ошибки</div></div>
        </div>`;

        bodyHtml += '<table class="summary-table"><thead><tr><th>Фильтр</th><th>Успех</th><th>Отправлено</th><th>Дубли</th><th>Ошибки</th></tr></thead><tbody>';
        filterRows.forEach((r) => {
          const errCls = r.issues > 0 ? ' class="summary-err-val"' : '';
          bodyHtml += `<tr class="is-clickable" data-jump-filter="${escLastHtml(r.name)}" title="Нажмите, чтобы перейти к фильтру"><td>${escLastHtml(r.name)}</td><td class="${rateToneClass(r.rate)}"><strong>${r.rate}%</strong></td><td>${r.sent}</td><td>${r.dup}</td><td${errCls}>${r.issues}</td></tr>`;
        });
        bodyHtml += '</tbody></table>';
      }

      if (badCities.length) {
        bodyHtml += '<div class="summary-section-title">Проблемные города</div>';
        badCities.forEach((c) => {
          const parts = [];
          if (c.noCity) parts.push(`нет на лендинге: ${c.noCity}`);
          if (c.err) parts.push(`ошибок: ${c.err}`);
          const sentPart = c.sent > 0 ? ` · <span class="summary-city-sent">отпр: ${c.sent}</span>` : '';
          const filterHtml = c.filter ? `<span class="summary-city-filter">· ${escLastHtml(c.filter)}</span>` : '';
          const jumpAttr = c.filter ? ` class="summary-city-chip is-clickable" data-jump-filter="${escLastHtml(c.filter)}" title="Нажмите, чтобы перейти к фильтру"` : ' class="summary-city-chip"';
          bodyHtml += `<div${jumpAttr}><div class="summary-city-left"><span class="summary-city-name">${escLastHtml(c.city)}</span>${filterHtml}</div><div class="summary-city-right">${parts.join(' · ')}${sentPart}</div></div>`;
        });
      }

      notifSummaryEl.innerHTML = headerHtml + bodyHtml;
      notifSummaryEl.querySelectorAll('[data-jump-filter]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const fname = el.getAttribute('data-jump-filter') || '';
          if (!fname) return;
          setNotifOpen(false);
          focusRuleCardFromNotif('', fname);
        });
      });
      notifSummaryEl.querySelectorAll('[data-sum-period]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          summaryPeriod = btn.getAttribute('data-sum-period') === '7d' ? '7d' : 'today';
          renderSummaryPanel();
        });
      });
    });
  }

  function switchNotifTab(tab) {
    activeNotifTab = (tab === 'report' || tab === 'summary') ? tab : 'events';
    if (notifTabEvents) notifTabEvents.classList.toggle('active', activeNotifTab === 'events');
    if (notifTabReport) notifTabReport.classList.toggle('active', activeNotifTab === 'report');
    if (notifTabSummary) notifTabSummary.classList.toggle('active', activeNotifTab === 'summary');
    if (notifListEl) notifListEl.style.display = activeNotifTab === 'events' ? '' : 'none';
    if (notifClearBtn) notifClearBtn.style.display = activeNotifTab === 'events' ? '' : 'none';
    if (notifReportEl) {
      notifReportEl.style.display = activeNotifTab === 'report' ? 'block' : 'none';
      if (activeNotifTab === 'report' && typeof renderRunReportInto === 'function') {
        renderRunReportInto(notifReportEl, 'all');
      }
    }
    if (notifSummaryEl) {
      notifSummaryEl.style.display = activeNotifTab === 'summary' ? 'block' : 'none';
      if (activeNotifTab === 'summary') renderSummaryPanel();
    }
  }
  if (notifTabEvents) notifTabEvents.addEventListener('click', (e) => { e.stopPropagation(); switchNotifTab('events'); });
  if (notifTabReport) notifTabReport.addEventListener('click', (e) => { e.stopPropagation(); switchNotifTab('report'); });
  if (notifTabSummary) notifTabSummary.addEventListener('click', (e) => { e.stopPropagation(); switchNotifTab('summary'); });

  function paintNotifDot(unread, hasErr) {
    if (!notifDotEl) return;
    const show = Number(unread) > 0;
    notifDotEl.classList.toggle('show', show);
    notifDotEl.classList.toggle('is-err', show && !!hasErr);
  }

  function resolveNotifAction(it) {
    if (!it) return null;
    const m = (it.meta && typeof it.meta === 'object') ? it.meta : {};
    if (m.tabId) return { type: 'tab', tabId: m.tabId };
    if (m.ruleId || m.ruleName) return { type: 'rule', ruleId: m.ruleId || '', ruleName: m.ruleName || '' };
    if (m.action === 'openReport') return { type: 'report' };
    const titleLow = String(it.title || '').toLowerCase();
    if (titleLow.includes('заверш')) return { type: 'report' };
    const body = String(it.message || '');
    const ruleEls = Array.from(document.querySelectorAll('#rules-container .rule'));
    for (let i = 0; i < ruleEls.length; i++) {
      const nameInput = ruleEls[i].querySelector('.rule-name');
      const rName = nameInput ? String(nameInput.value || '').trim() : '';
      if (rName && body.includes(rName)) {
        return { type: 'rule', ruleId: ruleEls[i].dataset.ruleId || '', ruleName: rName };
      }
    }
    return null;
  }

  function focusRuleCardFromNotif(ruleId, ruleName) {
    const ruleEls = Array.from(document.querySelectorAll('#rules-container .rule'));
    let target = ruleId ? ruleEls.find(el => el.dataset.ruleId === String(ruleId)) : null;
    if (!target && ruleName) {
      target = ruleEls.find(el => {
        const inp = el.querySelector('.rule-name');
        return inp && String(inp.value || '').trim() === ruleName;
      });
    }
    if (!target) return;
    if (target.classList.contains('search-hidden')) {
      filterOnlyActive = false;
      filterAttentionOnly = false;
      const sBtn = document.getElementById('landing-search-btn');
      if (sBtn) sBtn.classList.remove('search-on', 'attention-only-on');
      const sInp = document.getElementById('landing-search');
      if (sInp) sInp.value = '';
      applyLandingFilter();
    }
    let prev = target.previousElementSibling;
    while (prev && !prev.classList.contains('group-caption')) {
      prev = prev.previousElementSibling;
    }
    if (prev && prev.classList.contains('collapsed')) {
      setGroupCollapsed(prev, false);
    }
    target.classList.remove('collapsed', 'group-folded');
    saveOptionsView();
    layoutRulesMasonry();
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    target.classList.add('notif-flash');
    setTimeout(() => target.classList.remove('notif-flash'), 2200);
  }

  function renderNotifList(items) {
    if (!notifListEl) return;
    const arr = Array.isArray(items) ? items : [];
    if (!arr.length) {
      notifListEl.innerHTML = '<div class="notif-empty">Уведомлений пока нет</div>';
      return;
    }
    notifListEl.innerHTML = arr.map((it, idx) => {
      const toneCls = it.tone ? ('tone-' + escLastHtml(it.tone)) : 'tone-info';
      const metaMode = (it.meta && it.meta.mode) ? String(it.meta.mode) : '';
      const titleLow = String(it.title || '').toLowerCase();
      let modeCls = '';
      if (metaMode === 'parse' || it.tone === 'parse-ok' || (!metaMode && titleLow.includes('парсинг'))) modeCls = ' mode-parse';
      else if (metaMode === 'auto' || (!metaMode && (titleLow.includes('автоотправ') || titleLow.includes('доотправ')))) modeCls = ' mode-auto';
      const act = resolveNotifAction(it);
      const clickCls = act ? ' is-clickable' : '';
      const hint = act ? (act.type === 'tab' ? ' title="Нажмите, чтобы перейти на вкладку"' : (act.type === 'report' ? ' title="Нажмите, чтобы открыть отчёт прогонов"' : ' title="Нажмите, чтобы перейти к фильтру"')) : '';
      return `<div class="notif-item ${toneCls}${modeCls}${clickCls}" data-notif-idx="${idx}"${hint}>
        <div class="notif-item-head">
          <span class="notif-item-title">${escLastHtml(it.title || 'Событие')}</span>
          <span class="notif-item-time">${escLastHtml(it.timeStr || '')}</span>
        </div>
        <div class="notif-item-body">${escLastHtml(it.message || '')}</div>
      </div>`;
    }).join('');
    notifListEl.querySelectorAll('.notif-item.is-clickable').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(el.getAttribute('data-notif-idx'), 10);
        const it = arr[idx];
        const act = resolveNotifAction(it);
        if (!act) return;
        if (act.type === 'report') {
          switchNotifTab('report');
        } else if (act.type === 'tab') {
          chrome.runtime.sendMessage({ action: 'focusTabByMeta', tabId: act.tabId }, () => void chrome.runtime.lastError);
          setNotifOpen(false);
        } else if (act.type === 'rule') {
          setNotifOpen(false);
          focusRuleCardFromNotif(act.ruleId, act.ruleName);
        }
      });
    });
  }

  function setNotifOpen(open) {
    if (!notifWrap || !notifBtn) return;
    notifWrap.classList.toggle('open', open);
    notifBtn.classList.toggle('is-open', open);
    if (open) {
      closeAllLandingPopovers('notif');
      chrome.storage.local.get(['notificationHistory'], (res) => {
        renderNotifList(res.notificationHistory);
      });
      paintNotifDot(0, false);
      chrome.storage.local.set({ notificationUnread: 0, notificationUnreadErr: false });
    } else if (typeof disarmConfirmBtn === 'function' && notifClearBtn) {
      disarmConfirmBtn(notifClearBtn);
    }
  }
  window.__closeNotifCenter = () => setNotifOpen(false);

  if (notifBtn && notifWrap) {
    chrome.storage.local.get(['notificationUnread', 'notificationUnreadErr'], (res) => {
      paintNotifDot(res.notificationUnread, res.notificationUnreadErr);
    });
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setNotifOpen(!notifWrap.classList.contains('open'));
    });
    document.addEventListener('click', (e) => {
      if (!notifWrap.classList.contains('open')) return;
      if (!e.target.isConnected) return;
      if (e.target.closest('#notif-popover-wrap') || e.target.closest('#notif-center-btn')) return;
      setNotifOpen(false);
    });
  }
  if (notifClearBtn) {
    notifClearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerTwoClickConfirm(notifClearBtn, () => {
        chrome.storage.local.set({ notificationHistory: [], hrErrorLog: [], notificationUnread: 0, notificationUnreadErr: false }, () => {
          renderNotifList([]);
          paintNotifDot(0, false);
        });
      }, { confirmTitle: 'Нажмите ещё раз, чтобы очистить историю и лог ошибок' });
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.notificationHistory && notifWrap && notifWrap.classList.contains('open')) {
      renderNotifList(changes.notificationHistory.newValue);
    }
    if (changes.notificationUnread || changes.notificationUnreadErr) {
      chrome.storage.local.get(['notificationUnread', 'notificationUnreadErr'], (res) => {
        if (notifWrap && notifWrap.classList.contains('open')) {
          if (Number(res.notificationUnread) > 0) {
            chrome.storage.local.set({ notificationUnread: 0, notificationUnreadErr: false });
          }
          paintNotifDot(0, false);
        } else {
          paintNotifDot(res.notificationUnread, res.notificationUnreadErr);
        }
      });
    }
  });
  chrome.storage.local.get(['landingPrelim', 'landingQueueCount', 'landingLastByRule', 'tableLastByRule', 'landingLastCandidate', 'tableLastCandidate', 'landingLastMode'], (res) => {
    landingLastByRule = res.landingLastByRule || {};
    tableLastByRule = res.tableLastByRule || {};
    landingLastCandidate = res.landingLastCandidate || null;
    tableLastCandidate = res.tableLastCandidate || null;
    landingLastMode = res.landingLastMode || {};
    landingPrelim = res.landingPrelim || {};
    paintLandingQueueCount(res.landingQueueCount);
    document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
  });
  chrome.storage.local.remove('optionsDraft');
  lockOptionsPanelSize();
  window.addEventListener('load', lockOptionsPanelSize);
  initDadataUI();
  initTableUI();
  initGeminiUI();
  updateStats(); 
  
  const addGroupBtn = document.getElementById('add-group');
  if (addGroupBtn) addGroupBtn.addEventListener('click', () => addGroup());
  const emptyAddRuleBtn = document.getElementById('empty-add-rule-btn');
  if (emptyAddRuleBtn) emptyAddRuleBtn.addEventListener('click', () => {
    if (document.documentElement.classList.contains('run-locked')) return;
    let targetBtn = document.querySelector('#rules-container .group-caption.is-sink .group-add-rule-btn')
      || document.querySelector('#rules-container .group-caption .group-add-rule-btn');
    if (!targetBtn) {
      const rc = document.getElementById('rules-container');
      if (rc) {
        const sinkCap = createGroupCaption({ sink: true });
        rc.appendChild(sinkCap);
        targetBtn = sinkCap.querySelector('.group-add-rule-btn');
      }
    }
    if (targetBtn) targetBtn.click();
  });
  const searchBtn = document.getElementById('landing-search-btn');
  const searchInput = document.getElementById('landing-search');
  if (searchBtn) {
    searchBtn.addEventListener('click', () => {
      setLandingSearchOpen(!document.getElementById('tab-landing').classList.contains('search-open'));
    });
    function syncSearchBtnTitle() {
      if (filterAttentionOnly) {
        searchBtn.title = 'Фильтр: требуют внимания | ЛКМ — поиск | ПКМ — включённые | СКМ — показать все';
      } else if (filterOnlyActive) {
        searchBtn.title = 'Фильтр: только включённые | ЛКМ — поиск | ПКМ — показать все | СКМ — требуют внимания';
      } else {
        searchBtn.title = 'Поиск по фильтрам | ЛКМ — поиск | ПКМ — только включённые | СКМ — требуют внимания';
      }
    }
    syncSearchBtnTitle();
    chrome.storage.local.get(['landingFilterOnlyActive'], (st) => {
      filterOnlyActive = !!(st && st.landingFilterOnlyActive);
      searchBtn.classList.toggle('active-only-on', filterOnlyActive);
      syncSearchBtnTitle();
      applyLandingFilter();
      layoutRulesMasonry();
    });
    searchBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      filterOnlyActive = !filterOnlyActive;
      chrome.storage.local.set({ landingFilterOnlyActive: filterOnlyActive });
      searchBtn.classList.toggle('active-only-on', filterOnlyActive);
      syncSearchBtnTitle();
      applyLandingFilter();
      layoutRulesMasonry();
    });
    searchBtn.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    searchBtn.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      filterAttentionOnly = !filterAttentionOnly;
      searchBtn.classList.toggle('attention-only-on', filterAttentionOnly);
      syncSearchBtnTitle();
      applyLandingFilter();
      layoutRulesMasonry();
    });
  }
  if (searchInput) searchInput.addEventListener('input', applyLandingFilter);
  const landingPanel = document.getElementById('tab-landing');
  document.addEventListener('click', (e) => {
    if (!landingPanel || !landingPanel.classList.contains('search-open')) return;
    if (e.target.closest('#landing-search-row') || e.target.closest('#landing-search-btn')) return;
    setLandingSearchOpen(false);
  });
  const scroller = document.querySelector('.content-scrollable');
  let scrollSaveTimer = null;
  if (scroller) {
    scroller.addEventListener('scroll', () => {
      clearTimeout(scrollSaveTimer);
      scrollSaveTimer = setTimeout(() => {
        const srcKey = getCurrentSourceKey();
        chrome.storage.local.get(['optionsScrollTopBySource'], (r) => {
          const map = Object.assign({}, r.optionsScrollTopBySource || {});
          map[srcKey] = Math.round(scroller.scrollTop);
          chrome.storage.local.set({ optionsScrollTopBySource: map });
        });
      }, 180);
      if (suppressSearchScrollClose) return;
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('.landing-export-row.open, .landing-search-row.open')) return;
      if (document.querySelector('.landing-export-row.open:hover, .notif-popover-wrap.open:hover')) return;
      closeAllLandingPopovers();
    });
  }
  window.addEventListener('beforeunload', (e) => {
    if (document.querySelector('#rules-container .rule.is-dirty')) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', saveOptionsView);
  attachClearButton(document.getElementById('table-sheet-url'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveOptionsView();
  });
  const landingLastBtn = document.getElementById('landing-last-btn');
  const landingLastRow = document.getElementById('landing-last-row');
  const landingServicesBtn = document.getElementById('landing-services-btn');
  const landingServicesRow = document.getElementById('landing-services-row');
  if (landingServicesBtn && landingServicesRow) {
    landingServicesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !landingServicesRow.classList.contains('open');
      if (next) closeAllLandingPopovers('services');
      landingServicesRow.classList.toggle('open', next);
      landingServicesBtn.classList.toggle('services-on', next);
    });
  }
  const landingTableBtn = document.getElementById('landing-table-btn');
  const landingTableRow = document.getElementById('landing-table-row');
  if (landingTableBtn && landingTableRow) {
    landingTableBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !landingTableRow.classList.contains('open');
      if (next) closeAllLandingPopovers('table');
      landingTableRow.classList.toggle('open', next);
      landingTableBtn.classList.toggle('excel-on', next);
      if (next && typeof window.__syncGasVersionHintUI === 'function') {
        window.__syncGasVersionHintUI(true);
      }
    });
    landingTableBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const sheetInput = document.getElementById('table-sheet-url');
      const directUrl = (sheetInput && sheetInput.value || '').trim();
      if (directUrl && /^https?:\/\//i.test(directUrl)) {
        chrome.tabs.create({ url: directUrl });
        return;
      }
      chrome.storage.local.get(['tableSettings'], (res) => {
        const savedUrl = (res.tableSettings && res.tableSettings.sheetUrl || '').trim();
        if (savedUrl && /^https?:\/\//i.test(savedUrl)) {
          chrome.tabs.create({ url: savedUrl });
        } else {
          closeAllLandingPopovers('table');
          landingTableRow.classList.add('open');
          landingTableBtn.classList.add('excel-on');
        }
      });
    });
  }
  if (landingLastBtn) landingLastBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !landingLastRow.classList.contains('open');
    fillLastRow(landingLastRow, landingLastCandidate);
    setLastRowOpen(landingLastRow, landingLastBtn, next);
  });
  const selectionInside = (row) => {
    const sel = window.getSelection();
    return !!(sel && !sel.isCollapsed && row && row.contains(sel.anchorNode));
  };
  ['hub-from', 'hub-to'].forEach((id) => {
    bindClockMask(document.getElementById(id));
  });
  chrome.storage.local.get('landingTimeWindow', (res) => {
    landingTimeWindow = normalizeLandingClock(res.landingTimeWindow);
    paintLandingClockButton();
  });
  document.addEventListener('click', (e) => {
    const hubRow = document.getElementById('landing-hub-row');
    if (hubRow && hubRow.classList.contains('open')) {
      if (e.target.isConnected && !e.target.closest('#landing-hub-row') && !e.target.closest('#landing-hub-btn')) {
        setHubRowOpen(false);
      }
    }
    const svcRow = document.getElementById('landing-services-row');
    if (svcRow && svcRow.classList.contains('open')) {
      if (e.target.isConnected && !e.target.closest('#landing-services-row') && !e.target.closest('#landing-services-btn') && !selectionInside(svcRow)) {
        svcRow.classList.remove('open');
        const sb = document.getElementById('landing-services-btn');
        if (sb) sb.classList.remove('services-on');
      }
    }
    const tblRow = document.getElementById('landing-table-row');
    if (tblRow && tblRow.classList.contains('open')) {
      if (e.target.isConnected && !e.target.closest('#landing-table-row') && !e.target.closest('#landing-table-btn') && !selectionInside(tblRow)) {
        tblRow.classList.remove('open');
        const tb = document.getElementById('landing-table-btn');
        if (tb) tb.classList.remove('excel-on');
      }
    }
    if (landingLastRow && landingLastRow.classList.contains('open')) {
      if (!e.target.closest('#landing-last-row') && !e.target.closest('#landing-last-btn') && !selectionInside(landingLastRow)) {
        setLastRowOpen(landingLastRow, landingLastBtn, false);
      }
    }
  });

  const exportRulesBtn = document.getElementById('export-rules-btn');
  if (exportRulesBtn) {
    exportRulesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.__pushCloudBackup === 'function') window.__pushCloudBackup();
    });
    exportRulesBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openExportPcChoiceMenu();
    });
  }

  const importFileInput = document.getElementById('import-file-input');
  const importRulesBtn = document.getElementById('import-rules-btn');
  const importTableBtn = document.getElementById('import-table-btn');
  if (importRulesBtn) {
    importRulesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.__pullCloudBackup === 'function') window.__pullCloudBackup();
    });
    importRulesBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      importFileInput.click();
    });
  }
  if (importTableBtn) importTableBtn.addEventListener('click', () => importFileInput.click());
  if (importFileInput) importFileInput.addEventListener('change', importUnifiedSettings);

  const container = document.getElementById('rules-container');
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    const draggable = document.querySelector('.dragging');
    if (!draggable) return;
    if (draggable.classList.contains('group-caption')) {
      const afterCaption = getDragAfterElement(container, e.clientY, null, '.group-caption:not(.dragging)', e.clientX);
      moveGroupBlock(draggable, afterCaption || null);
      return;
    }
    let afterElement = getDragAfterElement(container, e.clientY, null, null, e.clientX);
    const firstCaption = container.querySelector('.group-caption');
    if (firstCaption && afterElement && (afterElement === firstCaption || (afterElement.compareDocumentPosition(firstCaption) & Node.DOCUMENT_POSITION_FOLLOWING))) {
      afterElement = firstCaption.nextElementSibling;
    }
    if (afterElement == null) container.appendChild(draggable);
    else container.insertBefore(draggable, afterElement);
  });
});

// ==========================================
// КОНСТАНТЫ
// ==========================================
const COLOR_PALETTE = ['#F44336', '#FF9800', '#FFEB3B', '#4CAF50', '#2196F3', '#9C27B0', '#9E9E9E', '#FFCDD2', '#FFE0B2', '#FFF9C4', '#C8E6C9', '#BBDEFB', '#E1BEE7', '#FFFFFF', '#B71C1C', '#E65100', '#F57F17', '#1B5E20', '#0D47A1', '#4A148C', '#000000'];
const SINK_GROUP_ID = '__none__';
let sendCounts = {};
let rulesMasonryObserver = null;
let rulesMasonryRaf = 0;

function updateSingleMasonryItem(el) {
  try {
  if (!el) return;
  const container = document.getElementById('rules-container');
  if (!container) return;
  const isGrid = getComputedStyle(container).display === 'grid';
  if (!isGrid) {
    if (el.style.gridRowEnd) el.style.gridRowEnd = '';
    return;
  }
  const h = el.offsetHeight;
  if (h <= 0) {
    el.style.gridRowEnd = '';
    return;
  }
  const span = Math.max(1, Math.ceil((h + 10) / 4));
  el.style.gridRowEnd = 'span ' + span;
  } catch (_) {}
}

function layoutRulesMasonry() {
  if (rulesMasonryRaf) cancelAnimationFrame(rulesMasonryRaf);
  rulesMasonryRaf = requestAnimationFrame(() => {
    rulesMasonryRaf = 0;
    const container = document.getElementById('rules-container');
    if (!container) return;
    const isGrid = getComputedStyle(container).display === 'grid';
    [...container.children].forEach((el) => {
      if (!isGrid) {
        if (el.style.gridRowEnd) el.style.gridRowEnd = '';
      } else {
        updateSingleMasonryItem(el);
      }
    });
  });
}

function observeMasonryElement(el) {
  if (!el || typeof ResizeObserver === 'undefined') return;
  if (!rulesMasonryObserver) {
    rulesMasonryObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => updateSingleMasonryItem(entry.target));
    });
  }
  rulesMasonryObserver.observe(el);
  updateSingleMasonryItem(el);
}
window.addEventListener('resize', layoutRulesMasonry);
let parseCounts = {};
let parseCountsDate = '';
let sendOffsets = {};
let parseOffsets = {};
let countOffsetsDate = '';
let sheetRawSendCounts = {};
let sheetRawParseCounts = {};

function ensureCountOffsetsFresh() {
  const today = formatRuDateFromObj(new Date());
  if (countOffsetsDate !== today) {
    countOffsetsDate = today;
    sendOffsets = {};
    parseOffsets = {};
    sheetRawSendCounts = {};
    sheetRawParseCounts = {};
  }
}
let landingPrelim = {};
let dispatchRuleForecast = {};
let dispatchRuleSessionSent = {};
let dispatchRuleSessionIssues = {};
let landingLastByRule = {};
let tableLastByRule = {};
let landingLastCandidate = null;
let tableLastCandidate = null;
let landingLastMode = {};

const STAGE_NAMES = [
  'Регистрация в КИС АРТ',
  'Оформление оператором',
  'Вход в Shopper',
  'На учебной смене',
  'Не получил форму',
  'Не пришел на учебную смену',
  'Отказался на учебной смене',
  'Планирование смены',
  'Запланирована смена',
  'На смене',
  'Вышел в смену',
  'Не вышел в смену или не выполнил заказ',
  'Записан, ожидает учебную смену',
  'Самостоятельное оформление',
  'Телефонное интервью',
  'Отстойник'
];
const SET_PLUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
const SET_MINUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>';

function stageKey(value) {
  return String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
}

function stageSelection(texts) {
  const want = new Set((texts || []).map(stageKey));
  return STAGE_NAMES.filter((name) => want.has(stageKey(name)));
}

function createStageSelect(selected) {
  return createMultiSelect({
    selected: stageSelection(selected),
    getOptions: () => STAGE_NAMES.map((name) => ({ value: name, label: name }))
  });
}

function dedupeCityLines(rawList) {
  const out = [];
  const seen = new Set();
  let removed = 0;
  (Array.isArray(rawList) ? rawList : []).forEach((line) => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      removed += 1;
      return;
    }
    seen.add(key);
    out.push(trimmed);
  });
  return { cities: out, removed };
}

function syncCityBlockTools(block) {
  if (!block) return;
  const ta = block.querySelector('.cities');
  const cntEl = block.querySelector('.cities-count-badge');
  const copyBtn = block.querySelector('.cities-copy-btn');
  const expBtn = block.querySelector('.cities-expand-btn');
  const wrap = block.querySelector('.cities-wrap');
  if (!ta) return;
  const lines = ta.value.split('\n').map((c) => c.trim()).filter(Boolean);
  if (cntEl) {
    cntEl.textContent = String(lines.length);
    cntEl.hidden = lines.length === 0;
  }
  if (copyBtn) copyBtn.hidden = lines.length === 0;
  if (expBtn && wrap) {
    const isExpanded = wrap.classList.contains('is-expanded');
    const needsExpand = ta.scrollHeight > 212 || lines.length > 10;
    expBtn.hidden = !isExpanded && !needsExpand;
    expBtn.title = isExpanded ? 'Свернуть список городов' : 'Развернуть весь список городов';
    expBtn.setAttribute('aria-label', expBtn.title);
    expBtn.innerHTML = isExpanded
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
  }
}

function readSets(root, cleanDom) {
  if (!root) return [];
  return Array.from(root.querySelectorAll('.set-block')).map((block) => {
    const ta = block.querySelector('.cities');
    const rawLines = ta ? ta.value.split('\n') : [];
    const { cities, removed } = dedupeCityLines(rawLines);
    if (cleanDom && ta) {
      const cleanedText = cities.join('\n');
      if (ta.value !== cleanedText) {
        ta.value = cleanedText;
        autoResizeTextarea(ta);
        syncCityBlockTools(block);
      }
      if (removed > 0) {
        const cntEl = block.querySelector('.cities-count-badge');
        if (cntEl) cntEl.title = `Убрано точных дублей: ${removed}`;
      }
    }
    return {
      roles: Array.from(block.querySelectorAll('.role-cb:checked')).map((cb) => cb.value),
      genders: Array.from(block.querySelectorAll('.gender-cb:checked')).map((cb) => cb.value),
      cities,
      texts: block._stageMs ? block._stageMs.getSelected() : []
    };
  });
}

function setsFromRule(rule) {
  if (rule && Array.isArray(rule.sets) && rule.sets.length) return rule.sets;
  const cities = Array.isArray(rule && rule.cities) ? rule.cities : String((rule && rule.cities) || '').split('\n').map((c) => c.trim()).filter(Boolean);
  const texts = Array.isArray(rule && rule.texts) ? rule.texts : String((rule && rule.texts) || '').split('\n').map((c) => c.trim()).filter(Boolean);
  return [{ roles: (rule && rule.roles) || [], genders: (rule && rule.genders) || [], cities, texts }];
}

function choiceBoxes(pairs, icons, selected, cls) {
  return pairs.map(([value, title]) => (
    `<label class="role-label" title="${title}"><input type="checkbox" value="${value}" class="${cls}" ${selected.includes(value) ? 'checked' : ''}><div class="icon-box">${icons[value]}</div></label>`
  )).join('');
}

function appendSetBlock(host, set, main) {
  const roles = set.roles || [];
  const genders = set.genders || [];
  const cities = set.cities || [];
  const cityLabel = 'ГОРОД';
  const cityHint = host && host.id === 'table-set-list' ? '' : '<div class="field-hint">Каждый город с новой строки. Примеры: Москва = МО · ! · !5</div>';
  const block = document.createElement('div');
  block.className = 'set-block' + (main ? ' set-main' : '');
  block.innerHTML = `
    <div class="field-label">РОЛИ</div>
    <div class="set-role-row">
      <div class="roles-group">${choiceBoxes([['cart', 'Сборщик (Тележка)'], ['car', 'Водитель (Авто)'], ['bike', 'Велокурьер'], ['walker', 'Пеший курьер']], ICONS, roles, 'role-cb')}</div>
      <button type="button" class="${main ? 'set-add' : 'set-remove'}" title="${main ? 'Добавить набор' : 'Убрать набор'}">${main ? SET_PLUS_SVG : SET_MINUS_SVG}</button>
    </div>
    <div class="field-label">ПОЛ</div>
    <div class="roles-group">${choiceBoxes([['male', 'Мужской'], ['female', 'Женский']], GENDER_ICONS, genders, 'gender-cb')}</div>
    <div class="field-label">${cityLabel}</div>${cityHint}
    <div class="cities-wrap">
      <div class="cities-tools">
        <span class="cities-count-badge" hidden>0</span>
        <button type="button" class="cities-expand-btn" title="Развернуть весь список городов" aria-label="Развернуть весь список городов" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </button>
        <button type="button" class="cities-copy-btn" title="Скопировать список городов" aria-label="Скопировать список городов" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
        </button>
      </div>
      <textarea class="cities" placeholder=""></textarea>
    </div>
    <div class="field-label">Этап и результат</div>
    <div class="stage-host"></div>
  `;
  const stage = createStageSelect(set.texts || []);
  block._stageMs = stage;
  block.querySelector('.stage-host').appendChild(stage.el);
  const cityBox = block.querySelector('.cities');
  cityBox.value = cities.join('\n');
  const cityWrap = block.querySelector('.cities-wrap');
  const copyCitiesBtn = block.querySelector('.cities-copy-btn');
  const expandCitiesBtn = block.querySelector('.cities-expand-btn');
  cityBox.addEventListener('input', () => {
    autoResizeTextarea(cityBox);
    syncCityBlockTools(block);
  });
  cityBox.addEventListener('focus', () => {
    autoResizeTextarea(cityBox);
    syncCityBlockTools(block);
  });
  cityBox.addEventListener('wheel', (e) => {
    if (!e.deltaY) return;
    const maxScroll = cityBox.scrollHeight - cityBox.clientHeight;
    if (maxScroll <= 1) return;
    e.preventDefault();
    const lineH = 18;
    const dir = e.deltaY > 0 ? 1 : -1;
    const base = dir > 0
      ? Math.round(cityBox.scrollTop / lineH) * lineH
      : Math.ceil(cityBox.scrollTop / lineH) * lineH;
    const next = Math.max(0, Math.min(maxScroll, base + dir * lineH * 3));
    cityBox.scrollTop = next;
  }, { passive: false });
  if (expandCitiesBtn && cityWrap) {
    expandCitiesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cityWrap.classList.toggle('is-expanded');
      autoResizeTextarea(cityBox);
      syncCityBlockTools(block);
      layoutRulesMasonry();
    });
  }
  if (copyCitiesBtn) {
    const COPY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    copyCitiesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const lines = cityBox.value.split('\n').map((c) => c.trim()).filter(Boolean);
      if (!lines.length) return;
      const text = lines.join('\n');
      const done = () => {
        copyCitiesBtn.classList.add('is-copied');
        copyCitiesBtn.innerHTML = CHECK_SVG;
        setTimeout(() => {
          copyCitiesBtn.classList.remove('is-copied');
          copyCitiesBtn.innerHTML = COPY_SVG;
        }, 1200);
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = text;
        document.body.appendChild(tmp);
        tmp.select();
        try { document.execCommand('copy'); } catch (_) {}
        tmp.remove();
        done();
      }
    });
  }
  if (main) {
    block.querySelector('.set-add').addEventListener('click', () => appendSetBlock(host, {}, false));
  } else {
    block.querySelector('.set-remove').addEventListener('click', () => {
      block.remove();
      refreshAllMultiSelects();
    });
  }
  host.appendChild(block);
  autoResizeTextarea(cityBox);
  syncCityBlockTools(block);
  return block;
}

function mountSets(host, sets) {
  if (!host) return;
  host.innerHTML = '';
  const list = sets && sets.length ? sets : [{}];
  list.forEach((set, index) => appendSetBlock(host, set || {}, index === 0));
}

function shownPhone(raw) {
  const match = String(raw || '').match(/\+7\s*\(?\d{3}\)?(?:[\s()-]*\d){7}/);
  if (!match) return '';
  let digits = match[0].replace(/\D/g, '');
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) digits = digits.slice(1);
  if (digits.length !== 10) return '';
  return '+7' + digits;
}

function shortSortLabel(sort) {
  const s = String(sort || '').toLowerCase();
  if (!s) return '';
  if (s.includes('от старых к новым')) return 'От старых к новым';
  if (s.includes('от новых к старым')) return 'От новых к старым';
  return String(sort || '').trim();
}

function lastLines(snap, options) {
  if (!snap) return [];
  const addedDate = ((snap.date || '') + ' ' + (snap.time || '')).trim();
  const showFilters = !options || options.showFilters !== false;
  const skipFilter = options && options.skipFilter;
  const filters = showFilters
    ? (Array.isArray(snap.filters) ? snap.filters : []).filter((name) => name && name !== skipFilter)
    : [];
  const sentLine = snap.sentAt ? String(snap.sentAt).trim() : '';
  const sortLine = shortSortLabel(snap.sort);
  return [
    sentLine,
    snap.name || '',
    shownPhone(snap.phone),
    snap.city || '',
    addedDate ? ('Добавлен: ' + addedDate) : ''
  ].concat(filters).concat([sortLine]).filter(Boolean);
}

function escLastHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderLastSide(el, snap, options) {
  if (!el) return;
  if (!snap || (!snap.name && !snap.phone && !snap.sentAt)) {
    el.textContent = 'Пока нет данных';
    el.classList.add('is-empty');
    return;
  }
  el.classList.remove('is-empty');
  const showFilters = !options || options.showFilters !== false;
  const skipFilter = options && options.skipFilter;
  const filters = showFilters
    ? (Array.isArray(snap.filters) ? snap.filters : []).filter((n) => n && n !== skipFilter)
    : [];
  const sentLine = snap.sentAt ? String(snap.sentAt).trim() : '';
  const phone = shownPhone(snap.phone);
  const role = String(snap.role || '').trim();
  const city = String(snap.city || '').trim();
  const crmDt = ((snap.date || '') + ' ' + (snap.time || '')).trim();
  const sortLine = shortSortLabel(snap.sort);
  const parts = [];
  if (sentLine) parts.push(`<div class="last-cand-meta">${escLastHtml(sentLine)}</div>`);
  if (snap.name) parts.push(`<div class="last-cand-name">${escLastHtml(snap.name)}</div>`);
  if (phone) parts.push(`<div class="last-cand-line">${escLastHtml(phone)}</div>`);
  if (role) parts.push(`<div class="last-cand-line">${escLastHtml(role)}</div>`);
  if (city) parts.push(`<div class="last-cand-line">${escLastHtml(city)}</div>`);
  if (crmDt) parts.push(`<div class="last-cand-meta">CRM: ${escLastHtml(crmDt)}</div>`);
  if (sortLine) parts.push(`<div class="last-cand-meta">${escLastHtml(sortLine)}</div>`);
  if (filters.length) parts.push(`<div class="last-cand-line">${escLastHtml(filters.join(', '))}</div>`);
  el.innerHTML = parts.join('') || 'Пока нет данных';
  if (!parts.length) el.classList.add('is-empty');
}

function renderSplitLastBox(host, leftSnap, rightSnap, options) {
  if (!host) return;
  renderLastSide(host.querySelector('[data-side="table"]'), leftSnap, options);
  renderLastSide(host.querySelector('[data-side="send"]'), rightSnap, options);
}

function paintLastPerson(ruleDiv) {
  const box = ruleDiv.querySelector('.last-person');
  if (!box) return;
  const ruleId = ruleDiv.dataset.ruleId;
  const rightSnap = landingLastByRule[ruleId] || null;
  const leftSnap = tableLastByRule[ruleId] || null;
  const ruleName = ((ruleDiv.querySelector('.rule-name') || {}).value || '').trim();
  const limit = limitNumber(ruleDiv.querySelector('.rule-limit').value);
  const sent = Number(sendCounts[ruleId]) || 0;
  const exhausted = limit != null && sent >= limit;
  const mode = landingLastMode[ruleId] || '';
  const open = mode === 'show' ? true : (mode === 'hide' ? false : exhausted);
  if (!box.querySelector('.last-split-grid')) {
    box.innerHTML = `
      <div class="field-label" style="margin-top:0;">ПОСЛЕДНИЙ КАНДИДАТ</div>
      <div class="last-split-grid">
        <div class="last-split-col">
          <div class="last-split-title">В Базу данных</div>
          <div class="last-split-body" data-side="table"></div>
        </div>
        <div class="last-split-col">
          <div class="last-split-title">На лендинг / В таблицу</div>
          <div class="last-split-body" data-side="send"></div>
        </div>
      </div>`;
  }
  renderSplitLastBox(box, leftSnap, rightSnap, { showFilters: false });
  box.hidden = !open;
}

function toggleLastPerson(ruleDiv) {
  const box = ruleDiv.querySelector('.last-person');
  const ruleId = ruleDiv.dataset.ruleId;
  if (!box || !ruleId) return;
  landingLastMode[ruleId] = box.hidden ? 'show' : 'hide';
  chrome.storage.local.set({ landingLastMode: Object.assign({}, landingLastMode) });
  paintLastPerson(ruleDiv);
}

function fillLastRow(row, snap, options) {
  if (!row) return;
  renderSplitLastBox(row, tableLastCandidate, landingLastCandidate, options);
}

function setLastRowOpen(row, btn, open) {
  if (!row || !btn) return;
  row.classList.toggle('open', open);
  btn.classList.toggle('search-on', open);
}

let tableSendCount = 0;
let suppressSearchScrollClose = false;

function newItemId() {
  return 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function limitNumber(raw) {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  if (!digits) return null;
  return parseInt(digits, 10);
}

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ==========================================
function autoResizeTextarea(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  const wrap = ta.closest('.cities-wrap');
  const fullHeight = wrap ? Math.max(36, ta.scrollHeight) : Math.max(46, ta.scrollHeight + 2);
  const expanded = !!(wrap && wrap.classList.contains('is-expanded'));
  const MAX_COMPACT = 180;
  if (wrap && !expanded && fullHeight > MAX_COMPACT) {
    ta.style.height = MAX_COMPACT + 'px';
    ta.style.overflowY = 'auto';
  } else {
    ta.style.height = fullHeight + 'px';
    ta.style.overflowY = 'hidden';
  }
  if (wrap) syncCityBlockTools(wrap.closest('.set-block'));
}

// ==========================================
// МУЛЬТИСЕЛЕКТ (выпадающий список с галочками) для исключений фильтров
// ==========================================
const TABLE_IGNORE_KEY = '__table__'; // служебное значение: "Таблица" в списке исключений правила Лендинга
let rulesLoaded = false;
let lastLocalRulesSaveAt = 0;
let tableIgnoreMs = null;
const allMultiSelects = [];

function getLandingRuleOptions(excludeDiv) {
  const options = [];
  document.querySelectorAll('#rules-container .rule').forEach((ruleDiv, index) => {
    if (excludeDiv && ruleDiv === excludeDiv) return;
    const name = ruleDiv.querySelector('.rule-name').value.trim() || `Фильтр ${index + 1}`;
    const grid = ruleDiv.querySelector('.color-grid');
    options.push({ value: name, label: name, color: (grid && grid.dataset.color) || '#cbd5e0' });
  });
  return options;
}

function createMultiSelect({ selected, getOptions, onChange }) {
  const root = document.createElement('div');
  root.className = 'ms';
  root.innerHTML = `
    <button type="button" class="ms-toggle">
      <span class="ms-label"></span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="ms-menu"></div>
  `;
  const toggle = root.querySelector('.ms-toggle');
  const label = root.querySelector('.ms-label');
  const menu = root.querySelector('.ms-menu');
  let selectedSet = new Set(selected || []);

  function validSelected() {
    if (!rulesLoaded) return Array.from(selectedSet);
    const valid = new Set(getOptions().map(o => o.value));
    return Array.from(selectedSet).filter(v => valid.has(v));
  }

  function updateLabel() {
    const n = validSelected().length;
    label.textContent = n === 0 ? 'Не выбрано' : `Выбрано: ${n}`;
  }

  function renderMenu() {
    const opts = getOptions();
    menu.innerHTML = '';
    if (opts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ms-empty';
      empty.textContent = 'Нет доступных фильтров';
      menu.appendChild(empty);
      return;
    }
    let selectAllBtn = null;
    let clearAllBtn = null;
    const syncActionBtns = () => {
      if (!selectAllBtn || !clearAllBtn) return;
      const selCount = opts.reduce((acc, o) => acc + (selectedSet.has(o.value) ? 1 : 0), 0);
      selectAllBtn.disabled = selCount >= opts.length;
      clearAllBtn.disabled = selCount === 0;
    };
    if (opts.length >= 4) {
      const bar = document.createElement('div');
      bar.className = 'ms-actions';
      selectAllBtn = document.createElement('button');
      selectAllBtn.type = 'button';
      selectAllBtn.className = 'ms-action-btn';
      selectAllBtn.textContent = 'Выбрать все';
      selectAllBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        opts.forEach((o) => selectedSet.add(o.value));
        updateLabel();
        renderMenu();
        if (onChange) onChange();
      });
      clearAllBtn = document.createElement('button');
      clearAllBtn.type = 'button';
      clearAllBtn.className = 'ms-action-btn is-clear';
      clearAllBtn.textContent = 'Сбросить';
      clearAllBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        opts.forEach((o) => selectedSet.delete(o.value));
        updateLabel();
        renderMenu();
        if (onChange) onChange();
      });
      bar.append(selectAllBtn, clearAllBtn);
      menu.appendChild(bar);
      syncActionBtns();
    }
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'ms-items';
    opts.forEach(o => {
      const item = document.createElement('label');
      item.className = 'ms-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selectedSet.has(o.value);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedSet.add(o.value); else selectedSet.delete(o.value);
        updateLabel();
        syncActionBtns();
        if (onChange) onChange();
      });
      const text = document.createElement('span');
      text.textContent = o.label;
      item.append(cb);
      if (o.color) {
        const dot = document.createElement('span');
        dot.className = 'ms-dot';
        dot.style.backgroundColor = o.color;
        item.append(dot);
      }
      item.append(text);
      itemsWrap.appendChild(item);
    });
    menu.appendChild(itemsWrap);
  }

  toggle.addEventListener('click', () => {
    const willOpen = !root.classList.contains('open');
    root.classList.toggle('open', willOpen);
    if (willOpen) renderMenu();
    else toggle.blur();
  });

  const api = {
    el: root,
    getSelected: validSelected,
    setSelected(arr) { selectedSet = new Set(arr || []); updateLabel(); if (root.classList.contains('open')) renderMenu(); },
    refresh() { updateLabel(); if (root.classList.contains('open')) renderMenu(); }
  };
  allMultiSelects.push({ api, root });
  updateLabel();
  return api;
}

function refreshAllMultiSelects() {
  for (let i = allMultiSelects.length - 1; i >= 0; i--) {
    if (!document.body.contains(allMultiSelects[i].root)) { allMultiSelects.splice(i, 1); continue; }
    allMultiSelects[i].api.refresh();
  }
  refreshRuleWarnings();
}

// Предупреждение: правило исключает Таблицу, но Таблица уже исключает это правило (приоритет у Таблицы)
function refreshRuleWarnings() {
  const tableIgnored = tableIgnoreMs ? tableIgnoreMs.getSelected() : [];
  document.querySelectorAll('#rules-container .rule').forEach((ruleDiv, index) => {
    const warning = ruleDiv.querySelector('.ignore-warning');
    const ms = ruleDiv._ignoreMs;
    if (!warning || !ms) return;
    const name = ruleDiv.querySelector('.rule-name').value.trim() || `Фильтр ${index + 1}`;
    const ignoresTable = ms.getSelected().includes(TABLE_IGNORE_KEY);
    warning.classList.toggle('show', ignoresTable && tableIgnored.includes(name));
  });
}

let optionsViewScroll = null;


function getCurrentSourceKey() {
  return document.documentElement.getAttribute('data-source') === 'hh' ? 'hh' : 'kuper';
}

function attachClearButton(inputEl, onClear) {
  if (!inputEl || !inputEl.parentNode) return;
  if (inputEl.parentNode.classList && inputEl.parentNode.classList.contains('clearable-input-wrap')) return;
  const wrap = document.createElement('div');
  wrap.className = 'clearable-input-wrap';
  inputEl.parentNode.insertBefore(wrap, inputEl);
  wrap.appendChild(inputEl);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'input-clear-x';
  btn.title = 'Очистить';
  btn.tabIndex = -1;
  btn.textContent = '×';
  wrap.appendChild(btn);
  const sync = () => {
    btn.hidden = !String(inputEl.value || '').trim();
  };
  sync();
  inputEl.addEventListener('input', sync);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputEl.value = '';
    sync();
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.focus();
    if (typeof onClear === 'function') onClear();
  });
}

let pendingUndoDelete = null;
function cancelPendingUndoDelete(onlyRuleId) {
  if (!pendingUndoDelete) return;
  if (onlyRuleId !== undefined && pendingUndoDelete.ruleId !== onlyRuleId) return;
  if (pendingUndoDelete.timer) {
    clearTimeout(pendingUndoDelete.timer);
  }
  pendingUndoDelete = null;
  const toast = document.getElementById('undo-delete-toast');
  if (toast) toast.hidden = true;
}

function showUndoDeleteToast(ruleName, onUndo, ruleId) {
  const toast = document.getElementById('undo-delete-toast');
  const txtEl = document.getElementById('undo-delete-text');
  const btn = document.getElementById('undo-delete-btn');
  if (!toast || !txtEl || !btn) return;
  if (pendingUndoDelete && pendingUndoDelete.timer) {
    clearTimeout(pendingUndoDelete.timer);
  }
  txtEl.textContent = `Удалён фильтр «${ruleName || 'Без названия'}»`;
  toast.hidden = false;
  const finish = () => {
    toast.hidden = true;
    pendingUndoDelete = null;
  };
  const timer = setTimeout(finish, 5000);
  pendingUndoDelete = { timer, onUndo, ruleId: ruleId != null ? ruleId : null };
  btn.onclick = (e) => {
    e.stopPropagation();
    clearTimeout(timer);
    toast.hidden = true;
    const cb = pendingUndoDelete && pendingUndoDelete.onUndo;
    pendingUndoDelete = null;
    if (typeof cb === 'function') cb();
  };
}

function readOptionsView() {
  const scroller = document.querySelector('.content-scrollable');
  const rules = {};
  document.querySelectorAll('#rules-container .rule').forEach((rule) => {
    if (rule.dataset.ruleId) rules[rule.dataset.ruleId] = rule.classList.contains('collapsed');
  });
  const groups = {};
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => {
    if (cap.dataset.groupId) groups[cap.dataset.groupId] = cap.classList.contains('collapsed');
  });
  return { scroll: scroller ? Math.round(scroller.scrollTop) : 0, rules: rules, groups: groups };
}

function saveOptionsView() {
  const view = readOptionsView();
  const srcKey = getCurrentSourceKey();
  const expandedRuleIds = Object.keys(view.rules || {}).filter((id) => view.rules[id] === false);
  chrome.storage.local.get(['optionsScrollTopBySource'], (r) => {
    const map = Object.assign({}, r.optionsScrollTopBySource || {});
    map[srcKey] = view.scroll || 0;
    chrome.storage.local.set({ optionsView: view, expandedRuleIds, optionsScrollTopBySource: map });
  });
}

function applyOptionsScroll() {
  if (optionsViewScroll == null) return;
  const scroller = document.querySelector('.content-scrollable');
  if (!scroller) return;
  const top = optionsViewScroll;
  suppressSearchScrollClose = true;
  requestAnimationFrame(() => {
    scroller.scrollTop = top;
    setTimeout(() => { suppressSearchScrollClose = false; }, 400);
  });
}

function applyOptionsView(view) {
  const state = view || {};
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => {
    const id = cap.dataset.groupId;
    if (id && state.groups && state.groups[id]) setGroupCollapsed(cap, true);
  });
  document.querySelectorAll('#rules-container .rule').forEach((rule) => {
    const id = rule.dataset.ruleId;
    const known = !!(state.rules && id && Object.prototype.hasOwnProperty.call(state.rules, id));
    rule.classList.toggle('collapsed', known ? !!state.rules[id] : true);
  });
  optionsViewScroll = Number(state.scroll) || 0;
  chrome.storage.local.get(['optionsScrollTopBySource', 'expandedRuleIds'], (sr) => {
    const map = sr.optionsScrollTopBySource || {};
    const srcKey = getCurrentSourceKey();
    if (typeof map[srcKey] === 'number') {
      optionsViewScroll = map[srcKey];
    }
    if (Array.isArray(sr.expandedRuleIds) && sr.expandedRuleIds.length > 0 && (!state.rules || Object.keys(state.rules).length === 0)) {
      const expSet = new Set(sr.expandedRuleIds);
      document.querySelectorAll('#rules-container .rule').forEach((rule) => {
        if (expSet.has(rule.dataset.ruleId)) rule.classList.remove('collapsed');
      });
    }
    applyOptionsScroll();
  });
}

// ==========================================
// ВКЛАДКИ
// ==========================================
function initTabs() {
  const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));

  function activateTab(tabId) {
    tabButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabId));
    document.querySelectorAll('.tab-panel').forEach(panel => {
      const isActive = panel.id === `tab-${tabId}`;
      panel.classList.toggle('active', isActive);
      if (isActive) {
        panel.querySelectorAll('textarea').forEach(ta => autoResizeTextarea(ta));
      }
    });
  }
  const landingScrollHost = document.querySelector('.content-scrollable');
  const landingPanelEl = document.getElementById('tab-landing');
  if (landingScrollHost && landingPanelEl) {
    landingPanelEl.addEventListener('focusin', (e) => {
      const target = e.target;
      if (!target || !target.matches('input, textarea, select')) return;
      if (target.closest('.bar-sticky')) return;
      const bar = landingPanelEl.querySelector('.bar-sticky');
      if (!bar) return;
      requestAnimationFrame(() => {
        const tRect = target.getBoundingClientRect();
        const bRect = bar.getBoundingClientRect();
        const overlap = tRect.bottom - (bRect.top - 10);
        if (overlap > 0) {
          landingScrollHost.scrollTop += overlap;
        }
      });
    });
  }

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.tab;
      activateTab(tabId);
      chrome.storage.local.set({ activeOptionsTab: tabId });
    });
  });

  chrome.storage.local.get(['activeOptionsTab'], (res) => {
    activateTab(res.activeOptionsTab || 'landing');
    applyOptionsScroll();
  });
}

// ==========================================
// ВКЛАДКА: ФИЛЬТРЫ (ПАРСИНГ И АВТООТПРАВКА ИЗ ТАБЛИЦЫ)
// ==========================================
let autoSubmitCalMonth = new Date();
let autoSubmitPickedDay = new Date();
let autoSubmitMarkedDays = new Set();
let isParsingActive = false;
let isAutoDispatchActive = false;
let isAutoDispatchPaused = false;
let isAutoDispatchAfterParse = false;
let lastParseRunCanCount = 0;
let forecastIncludeInactive = false;
let autoDispatchPausedCount = 0;
let isParsePausedState = false;
let parsePickedDay = new Date();
let parseCalMonth = new Date(parsePickedDay.getFullYear(), parsePickedDay.getMonth(), 1);
let parseMarkedDays = new Set();
let savedParseWindow = null;
let savedAutoWindow = null;

function resetParseCountsIfDateChanged(nextDate) {
  const d = String(nextDate || '').trim();
  if (!d) return;
  if (parseCountsDate !== d) {
    parseCountsDate = d;
    chrome.storage.local.set({ landingParseCountsDate: d });
  }
}

function persistParseWindow(dateObj, fromVal, toVal) {
  const win = {
    date: formatRuDateFromObj(dateObj || new Date()),
    from: String(fromVal || '').trim(),
    to: String(toVal || '').trim()
  };
  savedParseWindow = win;
  savedAutoWindow = Object.assign({}, win);
  chrome.storage.local.set({ parseTimeWindow: win, autoTimeWindow: savedAutoWindow });
  resetParseCountsIfDateChanged(win.date);
}

function persistAutoWindow(dateObj, fromVal, toVal) {
  const win = {
    date: formatRuDateFromObj(dateObj || new Date()),
    from: String(fromVal || '').trim(),
    to: String(toVal || '').trim()
  };
  savedAutoWindow = win;
  chrome.storage.local.set({ autoTimeWindow: win });
}

let hubPickedDay = new Date();
let hubCalMonth = new Date(hubPickedDay.getFullYear(), hubPickedDay.getMonth(), 1);
let hubMarkedDays = new Set();
let hubModeParse = false;
let hubModeAuto = false;

function buildDailySummaryHtml(res) {
  const rules = Array.isArray(res.highlightRules) ? res.highlightRules : [];
  const pCounts = res.landingParseCounts || {};
  const sCounts = res.landingSendCounts || {};
  const dStats = (res.dailyRuleStats && typeof res.dailyRuleStats === 'object') ? res.dailyRuleStats : {};
  const rows = [];
  let totP = 0, totS = 0, totD = 0, totE = 0;
  rules.forEach((r) => {
    if (!r || !r.id) return;
    const p = Number(pCounts[r.id]) || 0;
    const st = dStats[r.id] || {};
    const s = Math.max(Number(sCounts[r.id]) || 0, Number(st.sent) || 0);
    const d = Number(st.dup) || 0;
    const e = Number(st.err) || 0;
    if (!r.isActive && p === 0 && s === 0 && d === 0 && e === 0) return;
    totP += p; totS += s; totD += d; totE += e;
    rows.push(`<tr><td title="${escLastHtml(r.name || '')}">${escLastHtml(r.name || 'Фильтр')}</td><td>${p}</td><td>${s}</td><td>${d}</td><td>${e}</td></tr>`);
  });
  if (!rows.length) return '';
  return `<div class="daily-summary-box">
    <div class="daily-summary-head">
      <div class="daily-summary-title">Сводка дня по фильтрам</div>
      <button type="button" class="daily-reset-all-btn" title="Сбросить все счётчики дня (Спарсено, Отправлено и сводку)">Сбросить день</button>
    </div>
    <table class="daily-summary-table">
      <thead><tr><th>Фильтр</th><th>Спарс.</th><th>Отпр.</th><th>Дубли</th><th>Ошиб.</th></tr></thead>
      <tbody>${rows.join('')}<tr class="summary-total-row"><td>Итого</td><td>${totP}</td><td>${totS}</td><td>${totD}</td><td>${totE}</td></tr></tbody>
    </table>
  </div>`;
}

function renderRunReportInto(panelEl, modeFilter) {
  if (!panelEl) return;
  chrome.storage.local.get(['runHistoryLog', 'highlightRules', 'landingParseCounts', 'landingSendCounts', 'dailyRuleStats'], (res) => {
    const summaryHtml = buildDailySummaryHtml(res || {});
    const allItems = Array.isArray(res.runHistoryLog) ? res.runHistoryLog : [];
    const items = allItems.filter((it) => {
      const st = String((it && it.stage) || '').toLowerCase();
      const isParseEntry = st.includes('парс');
      if (modeFilter === 'parse') return isParseEntry;
      if (modeFilter === 'auto') return !isParseEntry;
      return true;
    });
    const bindResetDay = () => {
      const btn = panelEl.querySelector('.daily-reset-all-btn');
      if (!btn) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isParsingActive || isAutoDispatchActive) return;
        triggerTwoClickConfirm(btn, () => {
          ensureCountOffsetsFresh();
          sendCounts = {};
          parseCounts = {};
          sendOffsets = {};
          parseOffsets = {};
          landingPrelim = {};
          chrome.storage.local.set({
            landingSendCounts: {},
            landingParseCounts: {},
            landingSendOffsets: {},
            landingParseOffsets: {},
            landingCountOffsetsDate: countOffsetsDate,
            dailyRuleStats: {},
            landingPrelim: {}
          }, () => {
            const syncDate = formatRuDateFromObj(hubPickedDay || new Date());
            chrome.runtime.sendMessage({ action: 'syncDailyCountsFromSheet', date: syncDate, force: true }, (sr) => {
              void chrome.runtime.lastError;
              if (sr && sr.ok) {
                if (sr.sendCounts) sendCounts = sr.sendCounts;
                if (sr.parseCounts) parseCounts = sr.parseCounts;
                if (sr.rawSendCounts) sheetRawSendCounts = sr.rawSendCounts;
                if (sr.rawParseCounts) sheetRawParseCounts = sr.rawParseCounts;
              }
              document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
              renderRunReportInto(panelEl, modeFilter);
            });
          });
        }, { isText: true, confirmText: 'Точно?', confirmTitle: 'Нажмите ещё раз, чтобы сбросить все счётчики дня' });
      });
    };
    if (!items.length) {
      const emptyLabel = modeFilter === 'parse'
        ? 'Нет записей по парсингу'
        : (modeFilter === 'auto' ? 'Нет записей по автоотправке' : 'История прогонов пока пуста');
      panelEl.innerHTML = summaryHtml + '<div class="run-report-empty">' + emptyLabel + '</div>';
      bindResetDay();
      return;
    }
    panelEl.innerHTML = summaryHtml + items.slice(0, 15).map((it) => {
      const noCity = it.noCity ? ` · Нет города: ${it.noCity}` : '';
      const threads = it.threadsInfo ? ` · ${escLastHtml(it.threadsInfo)}` : '';
      const noteHtml = it.note ? `<div class="run-report-note">${escLastHtml(it.note)}</div>` : '';
      return `<div class="run-report-item">
        <div class="run-report-head">
          <span>${escLastHtml(it.stage || 'Прогон')} · ${escLastHtml(it.durationText || '0с')}</span>
          <span class="run-report-meta">${escLastHtml(it.date || '')} ${escLastHtml(it.startedAt || '')}–${escLastHtml(it.finishedAt || '')}</span>
        </div>
        <div>Успешно: ${Number(it.sent) || 0} · Дубли: ${Number(it.dup) || 0} · Ошибки: ${Number(it.err) || 0}${noCity}${threads}</div>
        ${noteHtml}
      </div>`;
    }).join('');
    bindResetDay();
  });
}

function formatRuDateFromObj(d) {
  const dt = d || new Date();
  return String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0') + '.' + dt.getFullYear();
}

function paintHubCalendar() {
  const host = document.getElementById('hub-cal');
  if (!host) return;
  const year = hubCalMonth.getFullYear();
  const month = hubCalMonth.getMonth();
  const today = new Date();
  const todayKey = exportDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const pickedKey = hubPickedDay ? exportDayKey(hubPickedDay) : '';
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - lead);
  let cells = '';
  'пн вт ср чт пт сб вс'.split(' ').forEach((name) => {
    cells += '<div class="export-cal-dow">' + name + '</div>';
  });
  for (let i = 0; i < 42; i += 1) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = exportDayKey(day);
    const classes = ['export-cal-day'];
    if (day.getMonth() !== month) classes.push('out');
    if (hubMarkedDays.has(key)) classes.push('has');
    if (key === todayKey) classes.push('today');
    if (pickedKey && key === pickedKey) classes.push('edge');
    cells += '<button type="button" class="' + classes.join(' ') + '" data-day="' + key + '">' + day.getDate() + '</button>';
  }
  host.innerHTML = '<div class="export-cal-head"><button type="button" class="export-cal-nav" data-cal="prev" aria-label="Предыдущий месяц">‹</button><div class="export-cal-title">' + EXPORT_MONTHS[month] + ' ' + year + '</div><button type="button" class="export-cal-nav" data-cal="next" aria-label="Следующий месяц">›</button></div><div class="export-cal-grid">' + cells + '</div>';
}

function isPauseAutoActive() {
  return !isAutoDispatchActive && isAutoDispatchPaused && autoDispatchPausedCount > 0;
}

function getAutoPausedDisplayCount() {
  const hasFc = !!(dispatchRuleForecast && typeof dispatchRuleForecast === 'object' && Object.keys(dispatchRuleForecast).length > 0);
  if (hasFc) return getForecastReadyCount();
  return Math.max(0, Number(autoDispatchPausedCount) || 0);
}

function getEffectiveUiMode() {
  if (isParsingActive) return isAutoDispatchAfterParse ? 'run-chain' : 'run-parse';
  if (isAutoDispatchActive) return 'run-auto';
  if (isParsePausedState) return isAutoDispatchAfterParse ? 'pause-chain' : 'pause-parse';
  if (isPauseAutoActive()) return 'pause-auto';
  if (hubModeParse && hubModeAuto) return 'standby-chain';
  if (hubModeAuto) return 'standby-auto';
  if (hubModeParse) return 'standby-parse';
  return 'idle';
}

function paintHubDockButton() {
  const btn = document.getElementById('landing-hub-btn');
  if (!btn) return;
  const rowOpen = !!(document.getElementById('landing-hub-row')?.classList.contains('open'));
  const hasSavedClock = !!(landingTimeWindow && landingTimeWindow.date);
  const mode = getEffectiveUiMode();
  btn.classList.remove('parse-on', 'parse-paused', 'plane-on', 'plane-paused', 'chain-on', 'clock-on', 'hub-on', 'search-on', 'is-standby');
  if (mode === 'run-chain') {
    btn.classList.add('chain-on');
    btn.title = 'Идёт парсинг (далее автоотправка)';
  } else if (mode === 'run-parse') {
    btn.classList.add('parse-on');
    btn.title = 'Идёт парсинг кандидатов в Базу данных';
  } else if (mode === 'run-auto') {
    btn.classList.add('plane-on');
    btn.title = 'Идёт автоотправка из Базы данных';
  } else if (mode === 'pause-chain') {
    btn.classList.add('parse-paused');
    btn.title = 'Парсинг + Автоотправка на паузе';
  } else if (mode === 'pause-parse') {
    btn.classList.add('parse-paused');
    btn.title = 'Парсинг на паузе';
  } else if (mode === 'pause-auto') {
    btn.classList.add('plane-paused');
    btn.title = `Автоотправка на паузе (в очереди: ${getAutoPausedDisplayCount()})`;
  } else if (mode === 'standby-chain') {
    btn.classList.add('chain-on', 'is-standby');
    btn.title = 'Запуск: парсинг и автоотправка | Ожидание запуска | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики';
  } else if (mode === 'standby-auto') {
    btn.classList.add('plane-on', 'is-standby');
    btn.title = 'Запуск: автоотправка | Ожидание запуска | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики';
  } else if (mode === 'standby-parse') {
    btn.classList.add('parse-on', 'is-standby');
    btn.title = 'Запуск: парсинг | Ожидание запуска | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики';
  } else if (rowOpen) {
    btn.classList.add('hub-on');
    btn.title = 'Управление | Время фильтрации, парсинг и автоотправка | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики';
  } else if (hasSavedClock) {
    btn.title = `Управление | Фильтр: ${landingTimeWindow.date}${landingTimeWindow.from || landingTimeWindow.to ? ' ' + (landingTimeWindow.from || '00:00') + '–' + (landingTimeWindow.to || '23:59') : ''} | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики`;
  } else {
    btn.title = 'Управление | Время фильтрации, парсинг и автоотправка | ПКМ — прогноз по выключенным | СКМ ×2 — сбросить все счётчики';
  }
}

function getHubReportFilter() {
  if (hubModeParse && !hubModeAuto) return 'parse';
  if (!hubModeParse && hubModeAuto) return 'auto';
  return 'all';
}

function syncRuleBadgeModeClasses() {
  const root = document.documentElement;
  const mode = getEffectiveUiMode();
  root.classList.toggle('is-auto-dispatching', mode === 'run-auto' || mode === 'pause-auto' || mode === 'standby-auto');
  root.classList.toggle('is-parse-mode', mode === 'run-parse' || mode === 'pause-parse' || mode === 'standby-parse');
  root.classList.toggle('is-chain-mode', mode === 'run-chain' || mode === 'pause-chain' || mode === 'standby-chain');
  root.classList.toggle('is-mode-standby', mode.startsWith('standby-'));
}

function syncHubModeUI() {
  syncRuleBadgeModeClasses();
  const titleEl = document.getElementById('hub-title');
  const parseToggle = document.getElementById('hub-mode-parse');
  const autoToggle = document.getElementById('hub-mode-auto');
  const threadsWrap = document.getElementById('hub-threads-wrap');
  const windowsWrap = document.getElementById('hub-windows-wrap');
  const concurrencyInput = document.getElementById('hub-concurrency');
  const windowsInput = document.getElementById('hub-windows');
  const startBtn = document.getElementById('hub-start');
  const resetBtn = document.getElementById('hub-reset');

  const anyRunning = isParsingActive || isAutoDispatchActive;
  const anyPaused = (!isParsingActive && isParsePausedState) || isPauseAutoActive();

  const uiMode = getEffectiveUiMode();
  const isHhSource = document.documentElement.getAttribute('data-source') === 'hh';
  if (titleEl) {
    if (uiMode === 'pause-chain') titleEl.textContent = 'ПАРСИНГ И АВТООТПРАВКА · ПАУЗА';
    else if (uiMode === 'pause-parse') titleEl.textContent = 'ПАРСИНГ · ПАУЗА';
    else if (uiMode === 'pause-auto') titleEl.textContent = autoDispatchPausedCount > 0 ? `АВТООТПРАВКА · ПАУЗА (осталось ${autoDispatchPausedCount})` : 'АВТООТПРАВКА · ПАУЗА';
    else if (uiMode === 'run-chain') titleEl.textContent = 'ПАРСИНГ И АВТООТПРАВКА';
    else if (uiMode === 'run-parse') titleEl.textContent = 'ПАРСИНГ';
    else if (uiMode === 'run-auto') titleEl.textContent = 'АВТООТПРАВКА';
    else if (uiMode === 'standby-chain') titleEl.textContent = 'ПАРСИНГ И АВТООТПРАВКА · ОЖИДАНИЕ';
    else if (uiMode === 'standby-parse') titleEl.textContent = 'ПАРСИНГ · ОЖИДАНИЕ';
    else if (uiMode === 'standby-auto') titleEl.textContent = 'АВТООТПРАВКА · ОЖИДАНИЕ';
    else titleEl.textContent = isHhSource ? 'ДАТА БАЗЫ ДАННЫХ' : 'ВРЕМЯ ФИЛЬТРАЦИИ';
  }

  if (parseToggle) parseToggle.classList.toggle('is-on', hubModeParse);
  if (autoToggle) autoToggle.classList.toggle('is-on', hubModeAuto);
  const hubRowEl = document.getElementById('landing-hub-row');
  if (hubRowEl) {
    hubRowEl.classList.toggle('hub-tint-paused', uiMode.startsWith('pause-'));
    hubRowEl.classList.toggle('hub-tint-chain', uiMode === 'run-chain' || uiMode === 'standby-chain');
    hubRowEl.classList.toggle('hub-tint-auto', uiMode === 'run-auto' || uiMode === 'standby-auto');
    hubRowEl.classList.toggle('hub-tint-parse', uiMode === 'run-parse' || uiMode === 'standby-parse');
  }

  const allowThreads = hubModeAuto || isAutoDispatchActive || isPauseAutoActive();
  const isHhMode = document.documentElement.getAttribute('data-source') === 'hh';
  const dimDateTime = isHhMode && !allowThreads;
  const hubCalEl = document.getElementById('hub-cal');
  if (hubCalEl) hubCalEl.classList.toggle('is-dimmed', dimDateTime);
  const hubFromEl = document.getElementById('hub-from');
  const hubToEl = document.getElementById('hub-to');
  if (hubFromEl) {
    hubFromEl.disabled = dimDateTime;
    if (hubFromEl.parentElement) hubFromEl.parentElement.classList.toggle('is-dimmed', dimDateTime);
  }
  if (hubToEl) {
    hubToEl.disabled = dimDateTime;
    if (hubToEl.parentElement) hubToEl.parentElement.classList.toggle('is-dimmed', dimDateTime);
  }

  const timeSortBtn = document.getElementById('hub-time-sort-btn');
  if (timeSortBtn) timeSortBtn.hidden = !allowThreads;
  if (threadsWrap) threadsWrap.classList.toggle('is-dimmed', !allowThreads);
  if (windowsWrap) windowsWrap.classList.toggle('is-dimmed', !allowThreads);
  if (concurrencyInput) concurrencyInput.disabled = !allowThreads;
  if (windowsInput) windowsInput.disabled = !allowThreads;

  if (startBtn) {
    const canPlay = hubModeParse || hubModeAuto || anyRunning || anyPaused;
    startBtn.classList.remove('tone-parse', 'tone-auto', 'pause-run', 'resume-run', 'is-dimmed');
    startBtn.disabled = !canPlay;
    if (!canPlay) {
      startBtn.classList.add('is-dimmed');
      startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="7 4.5 19.5 12 7 19.5 7 4.5"></polygon></svg>';
      startBtn.title = 'Выберите режим: Парсинг или Автоотправка';
    } else if (anyRunning) {
      startBtn.classList.add('pause-run');
      startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';
      startBtn.title = isParsingActive ? 'Пауза парсинга' : 'Пауза автоотправки';
    } else if (anyPaused) {
      startBtn.classList.add('resume-run');
      startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="7 4.5 19.5 12 7 19.5 7 4.5"></polygon></svg>';
      startBtn.title = isParsePausedState ? 'Продолжить парсинг с места паузы' : `Продолжить автоотправку (${getAutoPausedDisplayCount()})`;
    } else if (hubModeAuto) {
      startBtn.classList.add('tone-auto');
      startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="7 4.5 19.5 12 7 19.5 7 4.5"></polygon></svg>';
      startBtn.title = hubModeParse ? 'Запустить парсинг и автоотправку' : 'Запустить автоотправку';
    } else {
      startBtn.classList.add('tone-parse');
      startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="7 4.5 19.5 12 7 19.5 7 4.5"></polygon></svg>';
      startBtn.title = 'Запустить парсинг';
    }
  }

  if (resetBtn) {
    resetBtn.classList.toggle('show', anyPaused);
    resetBtn.title = isParsePausedState ? 'Сбросить паузу и остановить парсинг' : 'Сбросить паузу и очистить очередь';
  }

  document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
  paintHubDockButton();
  chrome.storage.local.get(['landingQueueCount'], (r) => {
    paintLandingQueueCount(r && r.landingQueueCount);
  });
}

function paintBackupDirtyDots() {
  const expBtn = document.getElementById('export-rules-btn');
  if (expBtn) {
    expBtn.title = 'Сохранить настройки | ЛКМ — в Базу данных (облако) | ПКМ — файлом на ПК';
  }
}

function setBackupDirty(dirty) {
  const isDirty = !!dirty;
  paintBackupDirtyDots(isDirty);
  chrome.storage.local.set({ backupDirty: isDirty });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const hadConfirm = !!armedConfirmBtn;
    const openMs = Array.from(document.querySelectorAll('.ms.open'));
    const openMore = Array.from(document.querySelectorAll('#rules-container .is-more-open'));
    const anyOpen = !!document.querySelector('.landing-export-row.open, .notif-popover-wrap.open, .landing-search-row.open, .last-row.open, #dock-backup-row.open');
    if (hadConfirm || openMs.length || openMore.length || anyOpen) {
      e.preventDefault();
    }
    disarmConfirmBtn();
    openMs.forEach((ms) => ms.classList.remove('open'));
    if (openMore.length) closeAllMoreTrays(null);
    if (anyOpen) closeAllLandingPopovers();
  }
});

function closeAllLandingPopovers(except) {
  disarmConfirmBtn();
  if (except !== 'notif' && typeof window.__closeNotifCenter === 'function') {
    window.__closeNotifCenter();
  }
  if (except !== 'search') {
    if (typeof setLandingSearchOpen === 'function') setLandingSearchOpen(false);
  }
  if (except !== 'backup') {
    closeDockBackupRow();
  }
  if (except !== 'hub') {
    setHubRowOpen(false);
  }
  if (except !== 'last') {
    if (typeof setLastRowOpen === 'function') {
      setLastRowOpen(document.getElementById('landing-last-row'), document.getElementById('landing-last-btn'), false);
    }
  }
  if (except !== 'services') {
    const sr = document.getElementById('landing-services-row');
    const sb = document.getElementById('landing-services-btn');
    if (sr) sr.classList.remove('open');
    if (sb) sb.classList.remove('services-on');
  }
  if (except !== 'table') {
    const tr = document.getElementById('landing-table-row');
    const tb = document.getElementById('landing-table-btn');
    if (tr) tr.classList.remove('open');
    if (tb) tb.classList.remove('excel-on');
    const sheetInp = document.getElementById('table-sheet-url');
    if (sheetInp) sheetInp.classList.remove('needs-fill');
  }
  if (except !== 'health' && typeof window.__closeHealthCheckNotice === 'function') {
    window.__closeHealthCheckNotice();
  }
  if (except !== 'drawer' && typeof window.__closeHrDrawer === 'function') {
    window.__closeHrDrawer();
  }
}

function setHubRowOpen(open) {
  const row = document.getElementById('landing-hub-row');
  if (!row) return;
  if (!open) {
    row.classList.remove('open');
    paintHubDockButton();
    return;
  }
  suppressSearchScrollClose = true;
  setTimeout(() => { suppressSearchScrollClose = false; }, 400);
  closeAllLandingPopovers('hub');

  const fromInput = document.getElementById('hub-from');
  const toInput = document.getElementById('hub-to');
  const srcWin = landingTimeWindow || savedParseWindow || savedAutoWindow;
  if (srcWin && srcWin.date) {
    const d = parseCrmDay(srcWin.date);
    if (d) hubPickedDay = d;
    if (fromInput) fromInput.value = srcWin.from || '';
    if (toInput) toInput.value = srcWin.to || '';
  } else if (!hubPickedDay) {
    hubPickedDay = new Date();
  }

  if (isParsingActive || isParsePausedState) {
    hubModeParse = true;
  } else if (isAutoDispatchActive || isPauseAutoActive()) {
    hubModeAuto = true;
  }

  const calEl = document.getElementById('hub-cal');
  if (calEl) calEl.style.display = '';

  const baseDate = hubPickedDay || new Date();
  hubCalMonth = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
  paintHubCalendar();
  chrome.runtime.sendMessage({ action: 'refreshRuleForecast', date: formatRuDateFromObj(baseDate) }, () => void chrome.runtime.lastError);

  chrome.storage.local.get(['tableSettings', 'localSheetBuffer', 'localSheetBufferUrl'], (res) => {
    const curSheetUrl = ((res.tableSettings && (res.tableSettings.sheetUrl || res.tableSettings.postUrl)) || '').trim();
    const marks = new Set();
    if (!res.localSheetBufferUrl || res.localSheetBufferUrl === curSheetUrl) {
      const buf = Array.isArray(res.localSheetBuffer) ? res.localSheetBuffer : [];
      buf.forEach((r) => {
        const d = parseCrmDay((r && (r.crmDate || r.sheetDate)) || '');
        if (d) marks.add(exportDayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate())));
      });
    }
    hubMarkedDays = marks;
    paintHubCalendar();

    chrome.runtime.sendMessage({ action: 'fetchSheetCalendarDates' }, (resp) => {
      void chrome.runtime.lastError;
      if (resp && resp.success && Array.isArray(resp.dates)) {
        const liveMarks = new Set();
        resp.dates.forEach((ds) => {
          const d = parseCrmDay(ds);
          if (d) liveMarks.add(exportDayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate())));
        });
        hubMarkedDays = liveMarks;
        paintHubCalendar();
      }
    });
  });

  row.classList.add('open');
  syncHubModeUI();
}

function setAutoSubmitRowOpen(open) {
  setHubRowOpen(open);
}

function detectNoticeTone(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return '';
  const hasNonZeroErr = /ошибк[аи]?\s*:\s*[1-9]\d*/.test(s);
  const sNoZeroStats = s.replace(/ошибк[аи]?\s*:\s*0\b/g, '').replace(/дубл[ией]?\s*:\s*0\b/g, '');
  if (sNoZeroStats.includes('исчерпан') || sNoZeroStats.includes('не указан') || sNoZeroStats.includes('нет доступа') || sNoZeroStats.includes('🔴')) return 'tone-err';
  if (sNoZeroStats.includes('ошибк') && !s.includes('отправлено:')) return 'tone-err';
  if (hasNonZeroErr || s.includes('пауз') || s.includes('внимание') || s.includes('оба ключа') || s.includes('нет подходящ') || s.includes('обновите вкладку')) return 'tone-warn';
  if (s.includes('статусы в базе данных обновлены') || s.includes('готово') || s.includes('заверш') || s.includes('сохранен') || s.includes('успеш') || s.includes('подключ') || s.includes('очищен') || s.includes('🟢')) return 'tone-ok';
  return 'tone-info';
}

function applyNoticeBanner(el, text, explicitTone, subText) {
  if (!el) return;
  const clean = String(text || '').replace(/^[🟢🔴🟡⚠️]+\s*/, '').trim();
  const cleanSub = String(subText || '').trim();
  const tone = clean ? (explicitTone || detectNoticeTone(text)) : '';
  const allTones = ['tone-ok', 'tone-parse-ok', 'tone-parse-run', 'tone-auto-run', 'tone-warn', 'tone-err', 'tone-info'];
  allTones.forEach((cls) => {
    const want = cls === tone;
    if (el.classList.contains(cls) !== want) el.classList.toggle(cls, want);
  });
  if (el.style.color) el.style.color = '';
  if (cleanSub) {
    let mainEl = el.querySelector(':scope > .notice-main');
    let subEl = el.querySelector(':scope > .notice-sub');
    if (!mainEl || !subEl) {
      el.innerHTML = '<span class="notice-main"></span><span class="notice-sub"></span>';
      mainEl = el.querySelector(':scope > .notice-main');
      subEl = el.querySelector(':scope > .notice-sub');
    }
    if (mainEl.textContent !== clean) mainEl.textContent = clean;
    if (subEl.textContent !== cleanSub) subEl.textContent = cleanSub;
  } else {
    if (el.children.length > 0 || el.textContent !== clean) el.textContent = clean;
  }
}

const HR_SAVED_CHECK_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
const HR_CONFIRM_CHECK_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';

function flashSavedOk(btn, durationMs) {
  if (!btn) return;
  if (!btn.classList.contains('saved-ok')) {
    btn._savedOrigHtml = btn.innerHTML;
  }
  clearTimeout(btn._savedTimer);
  btn.classList.add('saved-ok');
  btn.innerHTML = HR_SAVED_CHECK_SVG;
  btn._savedTimer = setTimeout(() => {
    btn.classList.remove('saved-ok');
    if (btn._savedOrigHtml !== undefined) btn.innerHTML = btn._savedOrigHtml;
  }, durationMs || 1500);
}

let armedConfirmBtn = null;
function disarmConfirmBtn(btn) {
  const target = btn || armedConfirmBtn;
  if (!target) return;
  clearTimeout(target._confirmTimer);
  target._confirmTimer = null;
  if (target.classList.contains('is-confirming')) {
    target.classList.remove('is-confirming');
    if (target._confirmOrigHtml !== undefined) {
      target.innerHTML = target._confirmOrigHtml;
      delete target._confirmOrigHtml;
    }
    if (target._confirmOrigTitle !== undefined) {
      if (target._confirmOrigTitle === null) target.removeAttribute('title');
      else target.setAttribute('title', target._confirmOrigTitle);
      delete target._confirmOrigTitle;
    }
    if (target._confirmOrigAria !== undefined) {
      if (target._confirmOrigAria === null) target.removeAttribute('aria-label');
      else target.setAttribute('aria-label', target._confirmOrigAria);
      delete target._confirmOrigAria;
    }
  }
  if (armedConfirmBtn === target) armedConfirmBtn = null;
}

function triggerTwoClickConfirm(btn, onConfirm, opts) {
  if (!btn) return false;
  const o = opts || {};
  if (btn.classList.contains('is-confirming')) {
    disarmConfirmBtn(btn);
    if (typeof onConfirm === 'function') onConfirm();
    return true;
  }
  if (armedConfirmBtn && armedConfirmBtn !== btn) {
    disarmConfirmBtn(armedConfirmBtn);
  }
  btn._confirmOrigHtml = btn.innerHTML;
  btn._confirmOrigTitle = btn.hasAttribute('title') ? btn.getAttribute('title') : null;
  btn._confirmOrigAria = btn.hasAttribute('aria-label') ? btn.getAttribute('aria-label') : null;
  btn.classList.add('is-confirming');
  if (o.isText) {
    btn.textContent = o.confirmText || 'Точно?';
  } else {
    btn.innerHTML = HR_CONFIRM_CHECK_SVG;
  }
  const cTitle = o.confirmTitle || 'Нажмите ещё раз для подтверждения';
  btn.setAttribute('title', cTitle);
  btn.setAttribute('aria-label', cTitle);
  armedConfirmBtn = btn;
  btn._confirmTimer = setTimeout(() => disarmConfirmBtn(btn), o.timeoutMs || 3000);
  return false;
}

document.addEventListener('click', (e) => {
  if (armedConfirmBtn && (!e.target || !armedConfirmBtn.contains(e.target))) {
    disarmConfirmBtn(armedConfirmBtn);
  }
}, true);

let activeDockBackupKey = null;

function showDbSyncStatus(msg, tone, silentSound) {
  const syncStatusEl = document.getElementById('db-sync-status');
  if (!syncStatusEl) return;
  const toneMap = {
    ok: 'tone-ok',
    err: 'tone-err',
    warn: 'tone-warn',
    info: 'tone-info'
  };
  applyNoticeBanner(syncStatusEl, msg || '', msg ? (toneMap[tone] || 'tone-info') : '');
  if (msg && !silentSound && typeof playNotificationSound === 'function') {
    if (tone === 'ok') playNotificationSound('ui-ok');
    else if (tone === 'err') playNotificationSound('ui-warn');
  }
  if (tone === 'err' && msg) {
    try { chrome.runtime.sendMessage({ action: 'appendErrorLog', level: 'ОШИБКА', message: 'Облако: ' + msg }, () => void chrome.runtime.lastError); } catch (_) {}
  }
}

function hideDockBackupMenus() {
  const choiceEl = document.getElementById('dock-choice-menu');
  if (choiceEl) {
    choiceEl.hidden = true;
    choiceEl.innerHTML = '';
  }
  const pickerEl = document.getElementById('db-backup-picker');
  if (pickerEl) {
    pickerEl.hidden = true;
    pickerEl.innerHTML = '';
  }
}

function closeDockBackupRow() {
  const br = document.getElementById('dock-backup-row');
  if (br) br.classList.remove('open');
  const pb = document.getElementById('export-rules-btn');
  const lb = document.getElementById('import-rules-btn');
  if (pb) pb.classList.remove('backup-on');
  if (lb) lb.classList.remove('backup-on');
  hideDockBackupMenus();
  activeDockBackupKey = null;
}
window.__closeDockBackupRow = closeDockBackupRow;

function openDockBackupRow(source, title, key) {
  const br = document.getElementById('dock-backup-row');
  if (!br) return;
  closeAllLandingPopovers('backup');
  const titleEl = document.getElementById('dock-backup-title');
  if (titleEl && title) titleEl.textContent = title;
  br.classList.add('open');
  const pb = document.getElementById('export-rules-btn');
  const lb = document.getElementById('import-rules-btn');
  if (pb) pb.classList.toggle('backup-on', source === 'push');
  if (lb) lb.classList.toggle('backup-on', source === 'pull');
  activeDockBackupKey = key || null;
}

function openDockChoiceMenu(cfg) {
  const br = document.getElementById('dock-backup-row');
  const choiceEl = document.getElementById('dock-choice-menu');
  if (!br || !choiceEl) return;
  const o = cfg || {};
  if (o.toggle && o.key && br.classList.contains('open') && activeDockBackupKey === o.key) {
    closeDockBackupRow();
    return;
  }
  openDockBackupRow(o.source || '', o.title || 'ВЫБЕРИТЕ ДЕЙСТВИЕ', o.key || null);
  hideDockBackupMenus();
  showDbSyncStatus('', '');
  choiceEl.innerHTML = '';
  if (o.subtitle) {
    const sub = document.createElement('div');
    sub.className = 'dock-choice-sub';
    sub.textContent = o.subtitle;
    choiceEl.appendChild(sub);
  }
  (o.items || []).forEach((it) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-choice-item' + (it.tone === 'danger' ? ' is-danger' : (it.tone === 'warn' ? ' is-warn' : ''));
    const lbl = document.createElement('span');
    lbl.className = 'dock-choice-item-label';
    lbl.textContent = it.label;
    btn.appendChild(lbl);
    if (it.desc) {
      const d = document.createElement('span');
      d.className = 'dock-choice-item-desc';
      d.textContent = it.desc;
      btn.appendChild(d);
    }
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      choiceEl.hidden = true;
      choiceEl.innerHTML = '';
      if (typeof it.onSelect === 'function') it.onSelect();
    });
    choiceEl.appendChild(btn);
  });
  choiceEl.hidden = false;
}


// Удержание экрана включённым (Screen Wake Lock API) во время активного парсинга или автоотправки
let screenWakeLock = null;
let wantWakeLock = false;

async function syncScreenWakeLock(shouldKeepAwake) {
  wantWakeLock = !!shouldKeepAwake;
  if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
  try {
    if (wantWakeLock) {
      if (!screenWakeLock && document.visibilityState === 'visible') {
        const sentinel = await navigator.wakeLock.request('screen');
        screenWakeLock = sentinel;
        sentinel.addEventListener('release', () => {
          if (screenWakeLock === sentinel) screenWakeLock = null;
        });
      }
    } else if (screenWakeLock) {
      const old = screenWakeLock;
      screenWakeLock = null;
      await old.release();
    }
  } catch (_) {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantWakeLock && !screenWakeLock) {
    syncScreenWakeLock(true);
  }
});

let headerLiveTimerState = null;
let headerLiveTimerInterval = null;

function fmtPillClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

function fmtPillEtaShort(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s <= 0) return '';
  if (s < 60) return `~${s}с`;
  const m = Math.round(s / 60);
  if (m < 60) return `~${m}м`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm > 0 ? `~${h}ч ${rm}м` : `~${h}ч`;
}

function renderHeaderLivePill() {
  const pill = document.getElementById('header-live-pill');
  const txtEl = document.getElementById('header-live-pill-text');
  if (!pill || !txtEl) return;
  const st = headerLiveTimerState;
  if (!st || !st.mode || (!st.running && !st.paused)) {
    pill.hidden = true;
    syncHeaderBrandFit();
    pill.className = 'header-live-pill';
    const track = document.getElementById('header-progress-track');
    const fill = document.getElementById('header-progress-fill');
    if (track) track.className = 'header-progress-track';
    if (fill) fill.style.width = '0%';
    return;
  }
  const extraSec = (st.running && !st.paused && st.updatedAtMs)
    ? Math.max(0, Math.floor((Date.now() - st.updatedAtMs) / 1000))
    : 0;
  const elapsed = (Number(st.elapsedSec) || 0) + extraSec;
  const etaRem = (st.etaSec > 0 && st.running && !st.paused)
    ? Math.max(1, Math.round(st.etaSec - extraSec))
    : (Number(st.etaSec) || 0);
  const elapsedStr = fmtPillClock(elapsed);
  const etaStr = (st.mode === 'auto' && etaRem > 0) ? fmtPillEtaShort(etaRem) : '';
  const qRem = (st.mode === 'auto' && Number(st.queueRem) >= 0) ? Number(st.queueRem) : 0;
  const sentCnt = (st.mode === 'auto') ? (Number(st.sentCount) || 0) : 0;
  const dupCnt = (st.mode === 'auto') ? (Number(st.dupCount) || 0) : 0;
  const errCnt = (st.mode === 'auto') ? (Number(st.errCount) || 0) : 0;
  const issueCnt = dupCnt + errCnt;
  const totalRunCnt = (st.mode === 'auto') ? (Number(st.totalRunCount) || (sentCnt + qRem)) : 0;
  const scanCnt = (st.mode === 'parse') ? (Number(st.scannedCount) || 0) : 0;
  const expCnt = (st.mode === 'parse') ? (Number(st.exportedCount) || 0) : 0;
  const runCanCnt = (st.mode === 'parse') ? (Number(st.runCanCount) || 0) : 0;
  const availCnt = (st.mode === 'parse') ? (Number(st.availableCount) || 0) : 0;
  const totalQueueCnt = (st.mode === 'parse') ? (Number(st.totalQueueCount) || 0) : 0;
  const skipCnt = (st.mode === 'parse') ? (Number(st.skippedCount) || 0) : 0;
  const prefix = (st.mode === 'parse' && st.autoAfter ? '⚡ ' : '');
  const parts = [];
  if (st.mode === 'auto' && (sentCnt > 0 || qRem > 0 || totalRunCnt > 0)) {
    const totPart = totalRunCnt > 0 ? ` (${totalRunCnt})` : '';
    parts.push(`${sentCnt} | ${qRem}${totPart}`);
    if (issueCnt > 0) parts.push(`!${issueCnt}`);
  }
  else if (st.mode === 'parse') {
    parts.push(`${expCnt} → ${runCanCnt > 0 && runCanCnt === availCnt ? availCnt : (runCanCnt + ' | ' + availCnt)}${availCnt < totalQueueCnt ? ' (' + totalQueueCnt + ')' : ''}`);
  }
  parts.push(elapsedStr);
  if (etaStr) parts.push(etaStr);
  txtEl.textContent = prefix + parts.join(' · ');
  const toneCls = st.paused ? 'tone-paused' : (st.mode === 'parse' ? (st.autoAfter ? 'tone-chain' : 'tone-parse') : 'tone-auto');
  pill.className = 'header-live-pill ' + toneCls + (st.running && !st.paused ? ' is-running' : '');
  const modeLabel = st.mode === 'parse' ? 'Парсинг' : 'Автоотправка';
  const parseQueueTip = `${runCanCnt > 0 && runCanCnt === availCnt ? availCnt : (runCanCnt + ' | ' + availCnt)}${availCnt < totalQueueCnt ? ' (' + totalQueueCnt + ')' : ''}`;
  const countTip = st.mode === 'auto'
    ? ` · Отправлено: ${sentCnt} · Дубли: ${dupCnt} · Ошибки: ${errCnt} · Осталось: ${qRem} из ${totalRunCnt}`
    : ` · Спарсено: ${expCnt} · Уже в базе: ${skipCnt} · В отправку: ${parseQueueTip}`;
  const liveToggleBtn = document.getElementById('header-live-toggle-btn');
  if (liveToggleBtn) {
    liveToggleBtn.innerHTML = st.paused
      ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="7 4.5 19.5 12 7 19.5 7 4.5"></polygon></svg>'
      : '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';
    liveToggleBtn.title = st.paused ? 'Продолжить' : 'Поставить на паузу';
  }
  pill.title = `${modeLabel}${st.paused ? ' (на паузе)' : ''}${countTip} · Прошло: ${elapsedStr}${etaStr ? ' · Ещё: ' + etaStr : ''} · Нажмите, чтобы открыть Управление`;
  pill.hidden = false;
  syncHeaderBrandFit();

  // Обновляем вторую строку времени в плашках (и на паузе тоже, скрывая при синхронизации с Базой)
  if (st.mode === 'parse') {
    const pNote = document.getElementById('landing-parse-note');
    const base = (pNote && pNote.dataset.baseText) || '';
    if (pNote && pNote.classList.contains('open') && base && !base.includes('Ошибка') && !base.includes('Синхронизация')) {
      const sub = `${st.paused ? 'На паузе · ' : ''}Прошло: ${elapsedStr}`;
      applyNoticeBanner(pNote, base, st.paused ? 'tone-warn' : 'tone-parse-run', sub);
    }
  } else if (st.mode === 'auto') {
    const aNote = document.getElementById('landing-auto-note');
    const base = (aNote && aNote.dataset.baseText) || '';
    if (aNote && aNote.classList.contains('open') && base && base.includes('Отправлено:') && !base.includes('Обновление статусов')) {
      const liveDoneCnt = sentCnt + dupCnt + errCnt;
      const livePace = liveDoneCnt > 0 && elapsed > 0 ? (liveDoneCnt / elapsed) * 60 : 0;
      const livePaceStr = livePace > 0 ? ` · ~${livePace < 1 ? livePace.toFixed(1) : Math.round(livePace)} анк./мин` : '';
      const sub = `${st.paused ? 'На паузе · ' : ''}Прошло: ${elapsedStr}${etaStr ? ' · Осталось: ' + etaStr : ''}${livePaceStr}`;
      applyNoticeBanner(aNote, base, st.paused ? 'tone-warn' : 'tone-auto-run', sub);
    }
  }

  // Обновляем 2px прогресс-полоску внизу шапки
  const track = document.getElementById('header-progress-track');
  const fill = document.getElementById('header-progress-fill');
  if (track && fill) {
    track.className = 'header-progress-track is-active ' + toneCls;
    if (st.mode === 'auto') {
      const pct = Math.max(4, Math.min(100, Number(st.progressPct) || 4));
      fill.style.width = pct + '%';
    } else {
      fill.style.width = '';
    }
  }
}

function syncHeaderBrandFit() {
  const pill = document.getElementById('header-live-pill');
  const header = document.querySelector('.main-header');
  const left = document.querySelector('.header-left-actions');
  const right = document.querySelector('.header-right-actions');
  const root = document.documentElement;
  if (!header || !left || !right) return;
  if (!pill || pill.hidden) {
    root.classList.remove('header-compact-brand');
    return;
  }
  root.classList.remove('header-compact-brand');
  const fits = (left.scrollWidth + right.offsetWidth + 12) <= header.clientWidth;
  if (!fits) root.classList.add('header-compact-brand');
}
window.addEventListener('resize', syncHeaderBrandFit);

function syncHeaderLiveTimer(state) {
  let lt = (state && state.liveTimer && typeof state.liveTimer === 'object' && state.liveTimer.mode) ? state.liveTimer : null;
  if (!lt && state) {
    if (state.parsing || state.parsePaused) {
      const prevSame = headerLiveTimerState && headerLiveTimerState.mode === 'parse';
      lt = {
        mode: 'parse',
        running: !!state.parsing && !state.parsePaused,
        paused: !!state.parsePaused,
        elapsedSec: prevSame ? (headerLiveTimerState.elapsedSec || 0) : 0,
        etaSec: 0,
        updatedAtMs: prevSame ? (headerLiveTimerState.updatedAtMs || Date.now()) : Date.now()
      };
    } else if (state.dispatching || (state.paused && (Number(state.pausedCount) || 0) > 0)) {
      const prevSame = headerLiveTimerState && headerLiveTimerState.mode === 'auto';
      lt = {
        mode: 'auto',
        running: !!state.dispatching && !state.paused,
        paused: !!state.paused,
        elapsedSec: prevSame ? (headerLiveTimerState.elapsedSec || 0) : 0,
        etaSec: 0,
        updatedAtMs: prevSame ? (headerLiveTimerState.updatedAtMs || Date.now()) : Date.now()
      };
    }
  }
  if (lt && lt.mode && (lt.running || lt.paused)) {
    headerLiveTimerState = Object.assign({}, lt);
    renderHeaderLivePill();
    if (!headerLiveTimerInterval && lt.running && !lt.paused) {
      headerLiveTimerInterval = setInterval(renderHeaderLivePill, 1000);
    } else if (headerLiveTimerInterval && (!lt.running || lt.paused)) {
      clearInterval(headerLiveTimerInterval);
      headerLiveTimerInterval = null;
    }
  } else {
    headerLiveTimerState = null;
    if (headerLiveTimerInterval) {
      clearInterval(headerLiveTimerInterval);
      headerLiveTimerInterval = null;
    }
    renderHeaderLivePill();
  }
}


// Звуковые уведомления (Web Audio API, 3 мягких профиля)
let soundEnabled = true;
let lastNotifSoundId = '';
const SOUND_ON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
const SOUND_OFF_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>';

let sharedAudioCtx = null;

function ensureUnlockedAudioCtx() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch (_) {
    return null;
  }
}

['pointerdown', 'keydown'].forEach((ev) => {
  document.addEventListener(ev, () => { ensureUnlockedAudioCtx(); }, { passive: true });
});

function playNotificationSound(tone) {
  if (!soundEnabled) return;
  try {
    const ctx = ensureUnlockedAudioCtx();
    if (!ctx) return;
    const fire = () => {
      const now = ctx.currentTime + 0.01;
      const playTone = (freq, startOff, dur, type, vol) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, now + startOff);
        gain.gain.setValueAtTime(0.0001, now + startOff);
        gain.gain.exponentialRampToValueAtTime(vol || 0.22, now + startOff + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOff + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOff);
        osc.stop(now + startOff + dur + 0.03);
      };
      const t = String(tone || '');
      if (t === 'captcha') {
        // Отдельный узнаваемый сигнал для капчи: 3 чётких коротких импульса
        playTone(880, 0.00, 0.09, 'sine', 0.22);
        playTone(880, 0.13, 0.09, 'sine', 0.22);
        playTone(1046.5, 0.26, 0.14, 'sine', 0.24);
      } else if (t === 'ui-ok') {
        // Тихий мягкий микро-отклик (бэкап, проверка подключений, тест сервисов)
        playTone(587.33, 0.00, 0.07, 'sine', 0.09);
        playTone(880.00, 0.06, 0.11, 'sine', 0.10);
      } else if (t === 'ui-warn') {
        // Тихий предупредительный микро-отклик (проблемы в проверке, ошибка бэкапа/теста)
        playTone(523.25, 0.00, 0.08, 'triangle', 0.10);
        playTone(415.30, 0.07, 0.12, 'triangle', 0.10);
      } else if (t === 'ui-start') {
        // Едва заметный восходящий клик при запуске/продолжении прогона
        playTone(440.00, 0.00, 0.06, 'sine', 0.09);
        playTone(659.25, 0.05, 0.09, 'sine', 0.10);
      } else if (t === 'ui-pause') {
        // Едва заметный нисходящий клик при паузе прогона
        playTone(587.33, 0.00, 0.06, 'sine', 0.09);
        playTone(392.00, 0.05, 0.10, 'sine', 0.09);
      } else if (t === 'ui-reset') {
        // Короткий мягкий звук сброса / удаления в Корзину
        playTone(392.00, 0.00, 0.07, 'triangle', 0.09);
        playTone(293.66, 0.06, 0.10, 'triangle', 0.09);
      } else if (t === 'err') {
        playTone(220, 0, 0.16, 'triangle', 0.22);
        playTone(174.6, 0.18, 0.24, 'triangle', 0.22);
      } else if (t === 'warn') {
        playTone(659.25, 0, 0.14, 'sine', 0.20);
        playTone(523.25, 0.15, 0.22, 'sine', 0.20);
      } else if (t === 'auto-ok' || t === 'ok') {
        // Фанфара завершения в стиле Download Master (бодрое арпеджио вверх C5 -> E5 -> G5 -> C6)
        playTone(523.25, 0.00, 0.13, 'triangle', 0.20);
        playTone(659.25, 0.09, 0.13, 'triangle', 0.21);
        playTone(783.99, 0.18, 0.14, 'triangle', 0.22);
        playTone(1046.50, 0.27, 0.42, 'sine', 0.24);
        playTone(523.25, 0.27, 0.36, 'sine', 0.10);
      } else {
        // Завершение парсинга (parse-ok): мягкий двухтоновый «дзинь-дон»
        playTone(523.25, 0, 0.15, 'sine', 0.20);
        playTone(783.99, 0.13, 0.28, 'sine', 0.22);
      }
    };
    if (ctx.state === 'suspended') {
      ctx.resume().then(fire).catch(() => {});
    } else {
      fire();
    }
  } catch (_) {}
}

document.addEventListener('DOMContentLoaded', () => {
  const sBtn = document.getElementById('sound-toggle-btn');
  function paintSoundBtn() {
    if (!sBtn) return;
    sBtn.classList.toggle('is-on', soundEnabled);
    sBtn.classList.toggle('is-muted', !soundEnabled);
    sBtn.innerHTML = soundEnabled ? SOUND_ON_SVG : SOUND_OFF_SVG;
    sBtn.title = soundEnabled ? 'Звуковые уведомления: ВКЛ' : 'Звуковые уведомления: ВЫКЛ';
  }
  chrome.storage.local.get(['soundEnabled', 'notificationHistory'], (res) => {
    soundEnabled = res.soundEnabled !== false;
    const list = Array.isArray(res.notificationHistory) ? res.notificationHistory : [];
    if (list.length && list[0] && list[0].id) lastNotifSoundId = String(list[0].id);
    paintSoundBtn();
  });
  if (sBtn) {
    sBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      soundEnabled = !soundEnabled;
      chrome.storage.local.set({ soundEnabled });
      paintSoundBtn();
      if (soundEnabled) playNotificationSound('ok');
    });
  }
});

function paintFailedStatusesBanner(list) {
  const btn = document.getElementById('failed-status-retry-btn');
  if (!btn) return;
  const cnt = Array.isArray(list) ? list.length : 0;
  if (cnt > 0) {
    btn.hidden = false;
    btn.disabled = false;
    btn.textContent = `⚠ НЕ ЗАПИСАНО В БАЗУ: ${cnt} анкет — Нажмите, чтобы дослать сейчас (автоповтор 35с)`;
  } else {
    btn.hidden = true;
    btn.textContent = '';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const retryBtn = document.getElementById('failed-status-retry-btn');
  chrome.storage.local.get(['persistedFailedStatuses'], (res) => {
    paintFailedStatusesBanner(res && res.persistedFailedStatuses);
  });
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      if (retryBtn.disabled) return;
      retryBtn.disabled = true;
      retryBtn.textContent = 'Досылка статусов в Базу данных…';
      chrome.runtime.sendMessage({ action: 'retryFailedStatuses' }, (resp) => {
        void chrome.runtime.lastError;
        const rem = (resp && typeof resp.remaining === 'number') ? resp.remaining : 0;
        if (rem > 0) {
          retryBtn.disabled = false;
          retryBtn.textContent = `Не удалось дослать (${rem}) — нажмите, чтобы повторить`;
        } else {
          paintFailedStatusesBanner([]);
        }
      });
    });
  }
});

document.addEventListener('DOMContentLoaded', () => {
  const pill = document.getElementById('header-live-pill');
  const liveToggleBtn = document.getElementById('header-live-toggle-btn');
  if (liveToggleBtn) {
    liveToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const st = headerLiveTimerState;
      if (!st || !st.mode) return;
      if (st.mode === 'parse') {
        const act = st.paused ? 'resumeCrmParsing' : 'pauseCrmParsing';
        chrome.runtime.sendMessage({ action: act }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
      } else if (st.mode === 'auto') {
        if (st.paused) {
          const cEl = document.getElementById('hub-concurrency');
          const wEl = document.getElementById('hub-windows');
          const c = Math.max(1, Math.min(15, parseInt(cEl ? cEl.value : '1', 10) || 1));
          const w = Math.max(1, Math.min(5, parseInt(wEl ? wEl.value : '1', 10) || 1));
          chrome.runtime.sendMessage({ action: 'resumeSheetDispatch', concurrency: c, windows: w }, (res) => {
            void chrome.runtime.lastError;
            if (res) syncPipelineButtons(res);
          });
        } else {
          chrome.runtime.sendMessage({ action: 'pauseSheetDispatch' }, (res) => {
            void chrome.runtime.lastError;
            if (res) syncPipelineButtons(res);
          });
        }
      }
    });
  }
  if (pill) {
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof setHubRowOpen === 'function') { const hr = document.getElementById('landing-hub-row'); setHubRowOpen(!(hr && hr.classList.contains('open'))); }
    });
  }
});

function syncRunLockUI(locked) {
  const isLocked = !!locked;
  document.documentElement.classList.toggle('run-locked', isLocked);
  ['add-group', 'empty-add-rule-btn', 'export-rules-btn', 'import-rules-btn', 'save-table-btn', 'db-sync-push-btn', 'db-sync-pull-btn', 'dock-archive-btn', 'dock-trash-btn', 'dock-source-toggle-btn'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = isLocked;
  });
  document.querySelectorAll('#rules-container .hr-more-btn, #rules-container .archive-rule-btn, #rules-container .delete-rule-btn, #rules-container .duplicate-rule-btn, #rules-container .save-rule-btn, #rules-container .group-add-rule-btn, #rules-container .group-dist-btn, #rules-container .group-archive-btn, #rules-container .group-delete-btn, #rules-container .group-save-btn, #rules-container .group-title-btn, #rules-container .group-master-toggle, #rules-container .rule-active').forEach((btn) => {
    btn.disabled = isLocked;
  });
  if (isLocked) {
    if (typeof window.__closeHrDrawer === 'function') window.__closeHrDrawer();
    closeAllMoreTrays(null);
  }
}

function syncPipelineButtons(state) {
  const parseNote = document.getElementById('landing-parse-note');
  const autoNote = document.getElementById('landing-auto-note');

  if (state && typeof state.parsing === 'boolean') isParsingActive = state.parsing;
  if (state && typeof state.autoDispatchAfterParse === 'boolean') isAutoDispatchAfterParse = state.autoDispatchAfterParse;
  if (state && state.liveTimer && state.liveTimer.mode === 'parse') {
    lastParseRunCanCount = Math.max(0, Number(state.liveTimer.runCanCount) || 0);
  } else if (!(state && (state.parsing || state.parsePaused))) {
    lastParseRunCanCount = 0;
  }
  if (state && typeof state.dispatching === 'boolean') isAutoDispatchActive = state.dispatching;
  if (state && typeof state.paused === 'boolean') isAutoDispatchPaused = state.paused;
  if (state && typeof state.pausedCount === 'number') autoDispatchPausedCount = state.pausedCount;
  if (typeof syncHubResumeBanner === 'function') syncHubResumeBanner();
  dispatchRuleForecast = (state && state.ruleForecast && typeof state.ruleForecast === 'object') ? state.ruleForecast : {};
  dispatchRuleSessionSent = (state && state.ruleSessionSent && typeof state.ruleSessionSent === 'object') ? state.ruleSessionSent : {};
  dispatchRuleSessionIssues = (state && state.ruleSessionIssues && typeof state.ruleSessionIssues === 'object') ? state.ruleSessionIssues : {};
  const activeRuleIdsSet = new Set(Array.isArray(state && state.activeRuleIds) ? state.activeRuleIds : []);
  document.querySelectorAll('#rules-container .rule').forEach((r) => {
    paintRuleLimit(r);
    r.classList.toggle('is-dispatching-now', activeRuleIdsSet.has(r.dataset.ruleId));
  });

  const isParsePaused = !!(state && state.parsePaused);
  const runLocked = (isParsingActive && !isParsePaused) || (isAutoDispatchActive && !isAutoDispatchPaused);
  syncScreenWakeLock(runLocked);
  syncRunLockUI(runLocked);
  if (typeof syncRuleBadgeModeClasses === 'function') syncRuleBadgeModeClasses();
  isParsePausedState = isParsePaused;

  if (parseNote) {
    const txt = (state && state.parseStatusText) ? String(state.parseStatusText) : '';
    if (txt) {
      let pTone = '';
      if (isParsingActive) pTone = 'tone-parse-run';
      else if (isParsePaused) pTone = 'tone-warn';
      else if (txt.toLowerCase().includes('заверш')) pTone = 'tone-parse-ok';
      const baseClean = txt.replace(/\s*·\s*Прошло:\s*[^·]+/g, '').trim();
      parseNote.dataset.baseText = baseClean;
      const showTxt = (isParsingActive && !isParsePaused && !baseClean.includes('Ошибка'))
        ? parseNote.textContent && parseNote.textContent.startsWith(baseClean + ' · Прошло:') ? parseNote.textContent : baseClean
        : txt;
      applyNoticeBanner(parseNote, showTxt, pTone);
      parseNote.classList.add('open');
    } else {
      parseNote.dataset.baseText = '';
      parseNote.classList.remove('open');
      applyNoticeBanner(parseNote, '');
    }
  }
  if (autoNote && state && state.dispatchStatusText !== undefined) {
    const txt = String(state.dispatchStatusText || '');
    if (txt) {
      let aTone = '';
      if (isAutoDispatchActive) aTone = 'tone-auto-run';
      else if (isAutoDispatchPaused) aTone = 'tone-warn';
      else if (txt.toLowerCase().includes('готово')) aTone = 'tone-ok';
      const baseClean = txt
        .replace(/\s*·\s*Прошло:\s*[^·]+/g, '')
        .replace(/\s*·\s*(?:Осталось|Ещё):\s*~[^·]+/g, '')
        .trim();
      autoNote.dataset.baseText = baseClean;
      const showTxt = (isAutoDispatchActive && !isAutoDispatchPaused && baseClean.includes('Отправлено:'))
        ? (autoNote.textContent && autoNote.textContent.startsWith(baseClean + ' · Прошло:') ? autoNote.textContent : baseClean)
        : txt;
      applyNoticeBanner(autoNote, showTxt, aTone);
      autoNote.classList.add('open');
    } else {
      autoNote.dataset.baseText = '';
      autoNote.classList.remove('open');
      applyNoticeBanner(autoNote, '');
    }
  }

  syncHeaderLiveTimer(state);
  syncHubModeUI();
  chrome.storage.local.get(['landingQueueCount', 'forecastIncludeInactive', 'landingSendOffsets', 'landingParseOffsets', 'landingCountOffsetsDate', 'sheetRawSendCounts', 'sheetRawParseCounts'], (res) => {
    const todayStr = formatRuDateFromObj(new Date());
    if (res && res.landingCountOffsetsDate === todayStr) {
      countOffsetsDate = todayStr;
      sendOffsets = (res.landingSendOffsets && typeof res.landingSendOffsets === 'object') ? Object.assign({}, res.landingSendOffsets) : {};
      parseOffsets = (res.landingParseOffsets && typeof res.landingParseOffsets === 'object') ? Object.assign({}, res.landingParseOffsets) : {};
    } else {
      countOffsetsDate = todayStr;
      sendOffsets = {};
      parseOffsets = {};
    }
    sheetRawSendCounts = (res && res.sheetRawSendCounts && typeof res.sheetRawSendCounts === 'object') ? Object.assign({}, res.sheetRawSendCounts) : {};
    sheetRawParseCounts = (res && res.sheetRawParseCounts && typeof res.sheetRawParseCounts === 'object') ? Object.assign({}, res.sheetRawParseCounts) : {};
    if (res && typeof res.forecastIncludeInactive === 'boolean') {
      forecastIncludeInactive = res.forecastIncludeInactive;
      const initHubBtn = document.getElementById('landing-hub-btn');
      if (initHubBtn) initHubBtn.classList.toggle('include-inactive', forecastIncludeInactive);
    }
    const initDate = formatRuDateFromObj(hubPickedDay || new Date());
    chrome.runtime.sendMessage({ action: 'syncDailyCountsFromSheet', date: initDate }, (sr) => {
      void chrome.runtime.lastError;
      if (sr && sr.ok) {
        if (sr.sendCounts) sendCounts = sr.sendCounts;
        if (sr.parseCounts) parseCounts = sr.parseCounts;
        if (sr.rawSendCounts) sheetRawSendCounts = sr.rawSendCounts;
        if (sr.rawParseCounts) sheetRawParseCounts = sr.rawParseCounts;
        document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
      }
    });
    paintLandingQueueCount(res.landingQueueCount);
  });
}

function applyLandingTopButtons() {}

function initLandingUI() {
  const hubBtn = document.getElementById('landing-hub-btn');
  const hubRow = document.getElementById('landing-hub-row');
  const hubCal = document.getElementById('hub-cal');
  const hubFromInput = document.getElementById('hub-from');
  const hubToInput = document.getElementById('hub-to');
  const hubModeParseBtn = document.getElementById('hub-mode-parse');
  const hubTimeSortBtn = document.getElementById('hub-time-sort-btn');
  const hubModeAutoBtn = document.getElementById('hub-mode-auto');

  if (hubTimeSortBtn) {
    const CLOCK_ASC_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8 3-3 3 3"></path><path d="M6 5v14"></path><path d="M12 6h4"></path><path d="M12 12h7"></path><path d="M12 18h10"></path></svg>';
    const CLOCK_DESC_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 16 3 3 3-3"></path><path d="M6 5v14"></path><path d="M12 6h10"></path><path d="M12 12h7"></path><path d="M12 18h4"></path></svg>';
    let curOrder = 'asc';
    const paintTimeSortBtn = () => {
      const isDesc = curOrder === 'desc';
      hubTimeSortBtn.classList.toggle('is-newest', isDesc);
      hubTimeSortBtn.innerHTML = isDesc ? CLOCK_DESC_SVG : CLOCK_ASC_SVG;
      hubTimeSortBtn.title = isDesc
        ? 'Порядок отправки по времени CRM: сначала новые (свежие → старые)'
        : 'Порядок отправки по времени CRM: сначала старые (ранние → свежие)';
    };
    chrome.storage.local.get(['dispatchTimeOrder'], (st) => {
      curOrder = (st && st.dispatchTimeOrder === 'desc') ? 'desc' : 'asc';
      paintTimeSortBtn();
    });
    hubTimeSortBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      curOrder = curOrder === 'desc' ? 'asc' : 'desc';
      paintTimeSortBtn();
      chrome.storage.local.set({ dispatchTimeOrder: curOrder });
    });
  }
  const concurrencyInput = document.getElementById('hub-concurrency');
  const windowsInput = document.getElementById('hub-windows');
  const hubStartBtn = document.getElementById('hub-start');
  const hubResetBtn = document.getElementById('hub-reset');
  const parseNoteEl = document.getElementById('landing-parse-note');
  const autoNote = document.getElementById('landing-auto-note');

  chrome.storage.local.get(['landingConcurrency', 'landingWindows', 'parseTimeWindow', 'autoTimeWindow', 'pipelineState', 'landingTimeWindow', 'hubSavedModes'], (res) => {
    if (res.parseTimeWindow && res.parseTimeWindow.date) savedParseWindow = res.parseTimeWindow;
    if (res.autoTimeWindow && res.autoTimeWindow.date) savedAutoWindow = res.autoTimeWindow;
    const todayRu = formatRuDateFromObj(new Date());
    const savedWin = res.landingTimeWindow ? normalizeLandingClock(res.landingTimeWindow) : null;
    if (savedWin && savedWin.date) {
      landingTimeWindow = savedWin;
    } else {
      landingTimeWindow = {
        date: todayRu,
        from: (savedWin && savedWin.from) || '00:00',
        to: (savedWin && savedWin.to) || '23:59'
      };
      chrome.storage.local.set({ landingTimeWindow });
    }
    if (res.hubSavedModes && typeof res.hubSavedModes === 'object') {
      hubModeParse = !!res.hubSavedModes.parse;
      hubModeAuto = !!res.hubSavedModes.auto;
    } else {
      hubModeParse = true;
      hubModeAuto = true;
    }
    if (concurrencyInput) {
      const c = Math.max(1, Math.min(15, parseInt(res.landingConcurrency, 10) || 1));
      concurrencyInput.value = String(c);
    }
    if (windowsInput) {
      const w = Math.max(1, Math.min(5, parseInt(res.landingWindows, 10) || 1));
      windowsInput.value = String(w);
    }
    if (res.pipelineState) syncPipelineButtons(res.pipelineState);
    else syncHubModeUI();
  });

  if (concurrencyInput) {
    concurrencyInput.addEventListener('input', () => {
      concurrencyInput.value = concurrencyInput.value.replace(/[^\d]/g, '').slice(0, 2);
    });
    concurrencyInput.addEventListener('change', () => {
      const c = Math.max(1, Math.min(15, parseInt(concurrencyInput.value, 10) || 1));
      concurrencyInput.value = String(c);
      chrome.storage.local.set({ landingConcurrency: c });
    });
  }
  if (windowsInput) {
    windowsInput.addEventListener('input', () => {
      windowsInput.value = windowsInput.value.replace(/[^\d]/g, '').slice(0, 1);
    });
    windowsInput.addEventListener('change', () => {
      const w = Math.max(1, Math.min(5, parseInt(windowsInput.value, 10) || 1));
      windowsInput.value = String(w);
      chrome.storage.local.set({ landingWindows: w });
    });
  }

  if (parseNoteEl) {
    parseNoteEl.addEventListener('dblclick', () => {
      parseNoteEl.classList.remove('open');
      applyNoticeBanner(parseNoteEl, '');
      chrome.runtime.sendMessage({ action: 'clearPipelineNotice', target: 'parse' }, () => void chrome.runtime.lastError);
    });
  }
  if (autoNote) {
    autoNote.addEventListener('dblclick', () => {
      autoNote.classList.remove('open');
      applyNoticeBanner(autoNote, '');
      chrome.runtime.sendMessage({ action: 'clearPipelineNotice', target: 'dispatch' }, () => void chrome.runtime.lastError);
    });
  }
  const gemStatusEl = document.getElementById('gemini-status-line');
  if (gemStatusEl) {
    gemStatusEl.addEventListener('dblclick', () => applyNoticeBanner(gemStatusEl, ''));
  }
  const ddStatusEl = document.getElementById('dadata-status-line');
  if (ddStatusEl) {
    ddStatusEl.addEventListener('dblclick', () => applyNoticeBanner(ddStatusEl, ''));
  }

  if (hubBtn && hubRow) {
    hubBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setHubRowOpen(!hubRow.classList.contains('open'));
    });
    hubBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isParsingActive || isAutoDispatchActive || isParsePausedState || isPauseAutoActive()) return;
      forecastIncludeInactive = !forecastIncludeInactive;
      chrome.storage.local.set({ forecastIncludeInactive: forecastIncludeInactive });
      hubBtn.classList.toggle('include-inactive', forecastIncludeInactive);
      const tF = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubFromInput && hubFromInput.value) : '';
      const tT = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubToInput && hubToInput.value) : '';
      chrome.runtime.sendMessage({
        action: 'refreshRuleForecast',
        date: formatRuDateFromObj(hubPickedDay || new Date()),
        timeFrom: tF,
        timeTo: tT,
        includeInactive: forecastIncludeInactive,
        force: true
      }, () => void chrome.runtime.lastError);
      paintHubDockButton();
      document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
      chrome.storage.local.get(['landingQueueCount'], (r) => paintLandingQueueCount(r && r.landingQueueCount));
    });
    let lastHubMidClick = 0;
    hubBtn.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    hubBtn.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      if (isParsingActive || isAutoDispatchActive || isParsePausedState || isPauseAutoActive()) return;
      const now = Date.now();
      if (now - lastHubMidClick > 450) {
        lastHubMidClick = now;
        return;
      }
      lastHubMidClick = 0;
      openDockChoiceMenu({
        key: 'reset-all-counters',
        source: '',
        title: 'СБРОС СЧЁТЧИКОВ',
        subtitle: 'Обнулить Отправлено, Спарсено, Базу данных и сводку?',
        items: [
          {
            label: 'Обнулить все счётчики',
            desc: 'Текущие дневные счётчики будут сброшены.',
            tone: 'danger',
            onSelect: () => {
              ensureCountOffsetsFresh();
              sendCounts = {};
              parseCounts = {};
              sendOffsets = {};
              parseOffsets = {};
              landingPrelim = {};
              setTableSendCount(0);
              chrome.storage.local.set({
                landingSendCounts: {},
                landingParseCounts: {},
                landingSendOffsets: {},
                landingParseOffsets: {},
                landingCountOffsetsDate: countOffsetsDate,
                dailyRuleStats: {},
                landingPrelim: {},
                tableSendCount: 0
              }, () => {
                const syncDate = formatRuDateFromObj(hubPickedDay || new Date());
                chrome.runtime.sendMessage({ action: 'syncDailyCountsFromSheet', date: syncDate, force: true }, (sr) => {
                  void chrome.runtime.lastError;
                  if (sr && sr.ok) {
                    if (sr.sendCounts) sendCounts = sr.sendCounts;
                    if (sr.parseCounts) parseCounts = sr.parseCounts;
                    if (sr.rawSendCounts) sheetRawSendCounts = sr.rawSendCounts;
                    if (sr.rawParseCounts) sheetRawParseCounts = sr.rawParseCounts;
                  }
                  document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
                  const reportPanel = document.getElementById('notif-report-panel');
                  if (reportPanel && typeof renderRunReportInto === 'function') renderRunReportInto(reportPanel);
                  playNotificationSound('ui-reset');
                  showDbSyncStatus('Все счётчики обнулены', 'ok', true);
                });
              });
            }
          }
        ]
      });
    });
  }

  const autoSaveHubSettings = (normalizeInputs) => {
    const fromVal = normalizeClockTime(hubFromInput && hubFromInput.value);
    const toVal = normalizeClockTime(hubToInput && hubToInput.value);
    if (normalizeInputs) {
      if (hubFromInput) hubFromInput.value = fromVal;
      if (hubToInput) hubToInput.value = toVal;
    }
    const savedModes = { parse: !!hubModeParse, auto: !!hubModeAuto };
    if (!hubPickedDay) {
      landingTimeWindow = null;
      chrome.storage.local.remove('landingTimeWindow');
      chrome.storage.local.set({ hubSavedModes: savedModes });
    } else {
      const draft = { date: formatExportDay(hubPickedDay), from: fromVal, to: toVal };
      landingTimeWindow = draft;
      savedParseWindow = Object.assign({}, draft);
      savedAutoWindow = Object.assign({}, draft);
      chrome.storage.local.set({
        landingTimeWindow: draft,
        parseTimeWindow: savedParseWindow,
        autoTimeWindow: savedAutoWindow,
        hubSavedModes: savedModes
      });
      resetParseCountsIfDateChanged(draft.date);
    }
    paintHubDockButton();
  };

  if (hubCal) {
    hubCal.addEventListener('click', (event) => {
      event.stopPropagation();
      const nav = event.target.closest('[data-cal]');
      if (nav) {
        const step = nav.dataset.cal === 'prev' ? -1 : 1;
        hubCalMonth = new Date(hubCalMonth.getFullYear(), hubCalMonth.getMonth() + step, 1);
        paintHubCalendar();
        return;
      }
      const dayBtn = event.target.closest('[data-day]');
      if (!dayBtn) return;
      const prevDayKey = hubPickedDay ? exportDayKey(hubPickedDay) : '';
      const parts = dayBtn.dataset.day.split('-').map(Number);
      const clickedDay = new Date(parts[0], parts[1], parts[2]);
      if (hubPickedDay && exportDayKey(hubPickedDay) === exportDayKey(clickedDay) && !hubModeParse && !hubModeAuto) {
        hubPickedDay = null;
      } else {
        hubPickedDay = clickedDay;
      }
      const nextDayKey = hubPickedDay ? exportDayKey(hubPickedDay) : '';
      if (nextDayKey !== prevDayKey) {
        if (hubFromInput) hubFromInput.value = '';
        if (hubToInput) hubToInput.value = '';
      }
      paintHubCalendar();
      autoSaveHubSettings(false);
      const tF = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubFromInput && hubFromInput.value) : '';
      const tT = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubToInput && hubToInput.value) : '';
      chrome.runtime.sendMessage({ action: 'refreshRuleForecast', date: formatRuDateFromObj(hubPickedDay || new Date()), timeFrom: tF, timeTo: tT, force: true, resetRunCan: true }, () => void chrome.runtime.lastError);
    });
  }

  let hubTimeDebounce = null;
  const triggerHubTimeRefresh = (normalizeInputs) => {
    autoSaveHubSettings(normalizeInputs);
    const tF = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubFromInput && hubFromInput.value) : '';
    const tT = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubToInput && hubToInput.value) : '';
    chrome.runtime.sendMessage({ action: 'refreshRuleForecast', date: formatRuDateFromObj(hubPickedDay || new Date()), timeFrom: tF, timeTo: tT, force: true, resetRunCan: true }, () => void chrome.runtime.lastError);
  };
  [hubFromInput, hubToInput].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('input', () => {
      const raw = String(inp.value || '').trim();
      if (raw && !/^\d{1,2}:\d{2}$/.test(raw)) return;
      clearTimeout(hubTimeDebounce);
      hubTimeDebounce = setTimeout(() => triggerHubTimeRefresh(false), 180);
    });
    inp.addEventListener('change', () => {
      clearTimeout(hubTimeDebounce);
      triggerHubTimeRefresh(true);
    });
  });

  if (hubModeParseBtn) {
    hubModeParseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hubModeParse = !hubModeParse;
      if (hubModeParse && !hubPickedDay) hubPickedDay = new Date();
      paintHubCalendar();
      syncHubModeUI();
      autoSaveHubSettings(false);
      const tF = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubFromInput && hubFromInput.value) : '';
      const tT = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubToInput && hubToInput.value) : '';
      chrome.runtime.sendMessage({ action: 'refreshRuleForecast', date: formatRuDateFromObj(hubPickedDay || new Date()), timeFrom: tF, timeTo: tT, force: true }, () => void chrome.runtime.lastError);
    });
  }

  if (hubModeAutoBtn) {
    hubModeAutoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hubModeAuto = !hubModeAuto;
      if (hubModeAuto && !hubPickedDay) hubPickedDay = new Date();
      paintHubCalendar();
      syncHubModeUI();
      autoSaveHubSettings(false);
      const tF = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubFromInput && hubFromInput.value) : '';
      const tT = (hubModeAuto || hubModeParse) ? normalizeClockTime(hubToInput && hubToInput.value) : '';
      chrome.runtime.sendMessage({ action: 'refreshRuleForecast', date: formatRuDateFromObj(hubPickedDay || new Date()), timeFrom: tF, timeTo: tT, force: true }, () => void chrome.runtime.lastError);
    });
  }

  if (hubResetBtn) {
    hubResetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isParsePausedState || isAutoDispatchPaused) playNotificationSound('ui-reset');
      if (isParsePausedState) {
        chrome.runtime.sendMessage({ action: 'resetCrmParsing' }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
      }
      if (isAutoDispatchPaused) {
        chrome.runtime.sendMessage({ action: 'resetSheetDispatch' }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
      }
    });
  }

  if (hubStartBtn) {
    hubStartBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isParsingActive) {
        playNotificationSound('ui-pause');
        chrome.runtime.sendMessage({ action: 'pauseCrmParsing' }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
        return;
      }
      if (isAutoDispatchActive) {
        playNotificationSound('ui-pause');
        chrome.runtime.sendMessage({ action: 'pauseSheetDispatch' }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
        return;
      }

      const threadsHidden = document.getElementById('hub-threads-wrap')?.style.display === 'none';
      const c = threadsHidden ? 1 : Math.max(1, Math.min(15, parseInt(concurrencyInput ? concurrencyInput.value : '1', 10) || 1));
      const w = threadsHidden ? 1 : Math.max(1, Math.min(5, parseInt(windowsInput ? windowsInput.value : '1', 10) || 1));
      chrome.storage.local.set({ landingConcurrency: c, landingWindows: w });

      if (isParsePausedState) {
        playNotificationSound('ui-start');
        setHubRowOpen(false);
        chrome.runtime.sendMessage({ action: 'resumeCrmParsing' }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
        return;
      }
      if (isPauseAutoActive()) {
        playNotificationSound('ui-start');
        setHubRowOpen(false);
        chrome.runtime.sendMessage({
          action: 'resumeSheetDispatch',
          concurrency: c,
          windows: w
        }, (res) => {
          void chrome.runtime.lastError;
          if (res) syncPipelineButtons(res);
        });
        return;
      }

      if (!hubModeParse && !hubModeAuto) return;

      const dayObj = hubPickedDay || new Date();
      const tFrom = normalizeClockTime(hubFromInput && hubFromInput.value);
      const tTo = normalizeClockTime(hubToInput && hubToInput.value);

      if (hubModeParse) {
        playNotificationSound('ui-start');
        const pickedDateStr = formatRuDateFromObj(dayObj);
        persistParseWindow(dayObj, tFrom, tTo);
        chrome.runtime.sendMessage({
          action: 'toggleCrmParsing',
          forceState: true,
          autoDispatchAfterParse: hubModeAuto,
          date: pickedDateStr,
          timeFrom: tFrom,
          timeTo: tTo
        }, (res) => {
          void chrome.runtime.lastError;
          if (res && res.parsing) setHubRowOpen(false);
          if (res) syncPipelineButtons(res);
        });
        return;
      }

      if (hubModeAuto) {
        const dateStr = formatExportDay(dayObj);
        persistAutoWindow(dayObj, tFrom, tTo);
        setHubRowOpen(false);
        const proceedStartDispatch = () => {
          playNotificationSound('ui-start');
          if (autoNote) {
            applyNoticeBanner(autoNote, `Загрузка очереди за ${dateStr}...`, 'tone-info');
            autoNote.classList.add('open');
          }
          chrome.runtime.sendMessage({
            action: 'startSheetDispatch',
            date: dateStr,
            timeFrom: tFrom,
            timeTo: tTo,
            concurrency: c,
            windows: w
          }, (res) => {
            void chrome.runtime.lastError;
            if (res) syncPipelineButtons(res);
          });
        };
        chrome.storage.local.get(['persistedFailedStatuses'], (fRes) => {
          const pendingErrs = Array.isArray(fRes && fRes.persistedFailedStatuses) ? fRes.persistedFailedStatuses.length : 0;
          if (pendingErrs > 0) {
            openDockChoiceMenu({
              key: 'pending-statuses-warn',
              source: '',
              title: 'НЕОТПРАВЛЕННЫЕ СТАТУСЫ',
              subtitle: `В Базе данных ещё не записано ${pendingErrs} статусов. Если запустить сейчас, эти кандидаты могут отправиться повторно.`,
              items: [
                {
                  label: 'Дослать статусы и запустить',
                  desc: 'Сначала доотправить накопленные статусы, затем начать автоотправку.',
                  tone: 'warn',
                  onSelect: () => {
                    closeDockBackupRow();
                    if (autoNote) {
                      applyNoticeBanner(autoNote, 'Доотправка неотправленных статусов в Базу данных...', 'tone-info');
                      autoNote.classList.add('open');
                    }
                    chrome.runtime.sendMessage({ action: 'retryFailedStatuses' }, (r) => {
                      if (!chrome.runtime.lastError && r && r.success) {
                        proceedStartDispatch();
                      } else if (autoNote) {
                        const rem = (r && typeof r.remaining === 'number') ? r.remaining : pendingErrs;
                        applyNoticeBanner(autoNote, `Не удалось дослать статусы (${rem}) — База данных недоступна. Повторите попытку позже.`, 'tone-err');
                        autoNote.classList.add('open');
                      }
                    });
                  }
                }
              ]
            });
            return;
          }
          proceedStartDispatch();
        });
      }
    });
  }
}

// ==========================================
// ВКЛАДКА: DADATA
// ==========================================
function initDadataUI() {
  const fieldsWrapper = document.getElementById('dadata-fields-wrapper');
  const masterToggle = document.getElementById('dadata-master-toggle');
  const keyInput = document.getElementById('dadata-key-input');
  const secretInput = document.getElementById('dadata-secret-input');
  const saveBtn = document.getElementById('save-dadata-icon-btn');

  chrome.storage.local.get(['dadataEnabled', 'dadataMode', 'dadataKey', 'dadataSecret'], (res) => {
    masterToggle.checked = res.dadataEnabled !== false; 
    fieldsWrapper.classList.toggle('disabled', !masterToggle.checked);

    const mode = res.dadataMode || 'free';
    const radio = document.querySelector(`input[name="dadata-mode"][value="${mode}"]`);
    if(radio) radio.checked = true;

    if (res.dadataKey) keyInput.value = res.dadataKey;
    if (res.dadataSecret) secretInput.value = res.dadataSecret;
  });

  masterToggle.addEventListener('change', (e) => {
    fieldsWrapper.classList.toggle('disabled', !e.target.checked);
  });

  saveBtn.addEventListener('click', () => {
    const selectedMode = document.querySelector('input[name="dadata-mode"]:checked').value;
    chrome.storage.local.set({ 
      dadataEnabled: masterToggle.checked,
      dadataMode: selectedMode,
      dadataKey: keyInput.value.trim(),
      dadataSecret: secretInput.value.trim()
    }, () => {
      flashSavedOk(saveBtn);
      updateStats(true);
    });
  });
}

function updateStats(showSavedMsg) {
  chrome.storage.local.get(['dadataKey', 'dadataSecret'], (res) => {
    const statsEl = document.getElementById('dadata-stats-mini');
    const statusLine = document.getElementById('dadata-status-line');
    if (!statsEl) return;

    statsEl.classList.remove('ok', 'warn', 'err');

    if (!res.dadataKey || !res.dadataSecret) {
      statsEl.textContent = '— / 10000';
      statsEl.classList.add('warn');
      statsEl.title = 'Для статистики нужны оба ключа DaData';
      if (statusLine) {
        applyNoticeBanner(statusLine, showSavedMsg ? 'Настройки сохранены · Укажите оба ключа для статистики' : '', 'tone-warn');
      }
      return;
    }

    statsEl.textContent = '...';
    statsEl.title = 'Синхронизация с сервером DaData...';
    if (statusLine && showSavedMsg) {
      applyNoticeBanner(statusLine, 'Сохранение...', 'tone-info');
    }

    chrome.runtime.sendMessage({ action: 'fetchDaDataStats', key: res.dadataKey, secret: res.dadataSecret }, (response) => {
      if (response && response.success) {
        const count = Number(response.usage) || 0;
        statsEl.textContent = `${count} / 10000`;
        if (count >= 9500) statsEl.classList.add('err');
        else if (count >= 8000) statsEl.classList.add('warn');
        else statsEl.classList.add('ok');
        statsEl.title = `Использовано сегодня: ${count} из 10000`;
        if (statusLine) {
          if (count >= 9500) {
            applyNoticeBanner(statusLine, 'Внимание: дневной лимит DaData почти исчерпан', 'tone-err');
          } else if (showSavedMsg) {
            applyNoticeBanner(statusLine, 'Настройки DaData сохранены', 'tone-ok');
            setTimeout(() => {
              if (statusLine.textContent === 'Настройки DaData сохранены') applyNoticeBanner(statusLine, '');
            }, 3000);
          } else {
            applyNoticeBanner(statusLine, '');
          }
        }

        const todayISO = new Date().toISOString().split('T')[0];
        chrome.storage.local.set({ dadataUsage: { date: todayISO, count: count } });
      } else {
        statsEl.textContent = 'Ошибка';
        statsEl.classList.add('err');
        statsEl.title = 'Ошибка сервера DaData. Проверьте ключи.';
        if (statusLine) {
          applyNoticeBanner(statusLine, 'Ошибка сервера DaData. Проверьте ключи.', 'tone-err');
        }
      }
    });
  });
}

// ==========================================
// ВКЛАДКА: ТАБЛИЦА
// ==========================================
function getCurrentTableConfig() {
  const strictToggle = document.getElementById('table-strict-name-toggle');
  const postUrlInput = document.getElementById('table-post-url');
  const sheetUrlInput = document.getElementById('table-sheet-url');
  return {
    enabled: false,
    strictNameCheck: strictToggle ? strictToggle.classList.contains('strict-on') : false,
    postUrl: postUrlInput ? postUrlInput.value.trim() : '',
    sheetUrl: sheetUrlInput ? sheetUrlInput.value.trim() : ''
  };
}

function paintTableLimit() {
  const input = document.getElementById('table-limit');
  const sentInput = document.getElementById('table-sent');
  const badge = document.getElementById('table-limit-badge');
  const note = document.getElementById('table-limit-note');
  if (!input || !badge) return;
  const limit = limitNumber(input.value);
  const sent = Number(tableSendCount) || 0;
  if (sentInput && document.activeElement !== sentInput) sentInput.value = sent > 0 ? String(sent) : '';
  const exhausted = limit != null && sent >= limit;
  if (limit == null) {
    badge.hidden = true;
    badge.textContent = '';
    badge.classList.remove('is-exhausted');
  } else {
    badge.hidden = false;
    badge.textContent = `${sent} / ${limit}`;
    badge.classList.toggle('is-exhausted', exhausted);
    badge.title = exhausted ? 'Лимит исчерпан' : 'Отправлено / лимит';
  }
  if (note) note.classList.toggle('show', exhausted);
}

function setTableSendCount(value) {
  tableSendCount = value;
  chrome.storage.local.set({ tableSendCount: value });
  paintTableLimit();
}

function applyTableSettingsToUI(cfg) {
  const masterToggle = document.getElementById('table-master-toggle');
  const strictToggle = document.getElementById('table-strict-name-toggle');
  const postUrlInput = document.getElementById('table-post-url');
  const sheetUrlInput = document.getElementById('table-sheet-url');
  const colorGrid = document.getElementById('table-color-grid');

  if (masterToggle) masterToggle.checked = cfg.enabled !== false;
  if (strictToggle) {
    const strictOn = cfg.strictNameCheck === true;
    strictToggle.classList.toggle('strict-on', strictOn);
    strictToggle.title = strictOn ? 'Строгая проверка ФИО включена' : 'Строгая проверка ФИО выключена';
  }
  if (postUrlInput) postUrlInput.value = cfg.postUrl || '';
  if (sheetUrlInput) sheetUrlInput.value = cfg.sheetUrl || '';
  if (typeof syncDbScriptStateUI === 'function') syncDbScriptStateUI();
  const limitInput = document.getElementById('table-limit');
  if (limitInput) limitInput.value = (cfg.sendLimit === 0 || Number(cfg.sendLimit) > 0) ? String(parseInt(cfg.sendLimit, 10)) : '';
  paintTableLimit();
  mountSets(document.getElementById('table-set-list'), setsFromRule(cfg));

  if (colorGrid) {
    const selectedColor = cfg.color || COLOR_PALETTE[3];
    colorGrid.dataset.color = selectedColor;
    colorGrid.querySelectorAll('.color-swatch').forEach(swatch => {
      swatch.classList.toggle('selected', swatch.title.toLowerCase() === selectedColor.toLowerCase());
    });
  }

  if (tableIgnoreMs) tableIgnoreMs.setSelected(cfg.ignoredLandingRules || []);
  refreshRuleWarnings();
}

function initTableUI() {
  chrome.storage.local.get(['backupDirty'], (bSt) => paintBackupDirtyDots(!!(bSt && bSt.backupDirty)));
  const saveBtn = document.getElementById('save-table-btn');
  const sheetUrlInput = document.getElementById('table-sheet-url');
  const tableStatusEl = document.getElementById('table-status-line');
  const openSheetBtn = document.getElementById('open-sheet-btn');
  const syncPushBtn = document.getElementById('db-sync-push-btn');
  const syncPullBtn = document.getElementById('db-sync-pull-btn');
  const syncStatusEl = document.getElementById('db-sync-status');
  const scriptAdvEl = document.getElementById('db-script-advanced');
  const scriptToggleBtn = document.getElementById('db-script-toggle-btn');
  const scriptStateEl = document.getElementById('db-script-state');
  const postUrlEl = document.getElementById('table-post-url');

  if (tableStatusEl) {
    tableStatusEl.addEventListener('dblclick', () => applyNoticeBanner(tableStatusEl, ''));
  }

  function paintGasVersionHint(gasSt) {
    if (!tableStatusEl || !postUrlEl) return;
    const curUrl = postUrlEl.value.trim();
    const isGasHintShown = tableStatusEl.dataset.gasHint === '1';
    if (gasSt && gasSt.outdated && curUrl && gasSt.url === curUrl) {
      if (!tableStatusEl.textContent.trim() || isGasHintShown) {
        tableStatusEl.dataset.gasHint = '1';
        const verPart = gasSt.version ? `v${gasSt.version} → v${gasSt.expected || '8.0.2'}` : `v${gasSt.expected || '8.0.2'}`;
        applyNoticeBanner(tableStatusEl, `Доступна новая версия Google Apps Script (${verPart}) — обновите развёртывание в таблице`, 'tone-warn');
      }
    } else if (isGasHintShown) {
      delete tableStatusEl.dataset.gasHint;
      applyNoticeBanner(tableStatusEl, '');
    }
  }

  window.__syncGasVersionHintUI = function(allowRemoteCheck) {
    const curUrl = postUrlEl ? postUrlEl.value.trim() : '';
    if (!curUrl || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(curUrl)) {
      paintGasVersionHint(null);
      return;
    }
    chrome.storage.local.get(['gasScriptVersionStatus'], (st) => {
      const gasSt = st && st.gasScriptVersionStatus;
      paintGasVersionHint(gasSt);
      const stale = !gasSt || gasSt.url !== curUrl || (Date.now() - (Number(gasSt.checkedAt) || 0)) > 6 * 60 * 60 * 1000;
      if (allowRemoteCheck && stale) {
        chrome.runtime.sendMessage({ action: 'checkGasScriptVersion', scriptUrl: curUrl }, (resp) => {
          void chrome.runtime.lastError;
          if (resp && resp.ok && resp.status) paintGasVersionHint(resp.status);
        });
      }
    });
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.gasScriptVersionStatus) {
      paintGasVersionHint(changes.gasScriptVersionStatus.newValue);
    }
  });

  window.syncDbScriptStateUI = function() {
    const hasPost = !!(postUrlEl && postUrlEl.value.trim());
    if (scriptToggleBtn) {
      scriptToggleBtn.classList.toggle('is-ok', hasPost);
      scriptToggleBtn.classList.toggle('is-warn', !hasPost);
      scriptToggleBtn.title = hasPost
        ? 'Скрипт подключён (нажмите, чтобы открыть или изменить вручную)'
        : 'Скрипт не задан — подтянется из таблицы (нажмите, чтобы ввести вручную)';
    }
  };
  if (scriptToggleBtn && scriptAdvEl) {
    scriptToggleBtn.addEventListener('click', () => {
      const nextOpen = !scriptAdvEl.classList.contains('open');
      scriptAdvEl.classList.toggle('open', nextOpen);
      scriptToggleBtn.classList.toggle('is-open', nextOpen);
    });
  }
  if (postUrlEl) {
    postUrlEl.addEventListener('input', () => window.syncDbScriptStateUI());
  }
  function tryAutoDiscoverScriptUrl(sheetUrl, silent) {
    const u = String(sheetUrl || '').trim();
    if (!u || !u.includes('docs.google.com/spreadsheets')) return;
    if (!silent) showDbSyncStatus('Поиск ссылки скрипта в скрытом листе _Settings…', '');
    chrome.runtime.sendMessage({ action: 'discoverScriptUrlFromSheet', sheetUrl: u }, (resp) => {
      if (chrome.runtime.lastError) return;
      if (resp && resp.success && resp.scriptUrl) {
        if (postUrlEl) postUrlEl.value = resp.scriptUrl;
        window.syncDbScriptStateUI();
        chrome.storage.local.get(['tableSettings'], (st) => {
          const cfg = Object.assign({}, st.tableSettings || {}, { postUrl: resp.scriptUrl, sheetUrl: u });
          chrome.storage.local.set({ tableSettings: cfg });
        });
        showDbSyncStatus('Скрипт Базы данных подтянут автоматически ✓', 'ok');
      } else if (!silent && postUrlEl && !postUrlEl.value.trim()) {
        if (scriptAdvEl) scriptAdvEl.classList.add('open');
        if (scriptToggleBtn) scriptToggleBtn.classList.add('is-open');
        showDbSyncStatus('Скрипт в _Settings пока не найден — вставьте его 1 раз вручную, затем он сохранится в таблице автоматически', '');
      }
    });
  }
  if (sheetUrlInput) {
    let discoverTimer = null;
    sheetUrlInput.addEventListener('input', () => {
      sheetUrlInput.classList.remove('needs-fill');
      if (tableStatusEl && tableStatusEl.textContent) applyNoticeBanner(tableStatusEl, '');
      clearTimeout(discoverTimer);
      const val = sheetUrlInput.value.trim();
      if (val.includes('docs.google.com/spreadsheets') && (!postUrlEl || !postUrlEl.value.trim())) {
        discoverTimer = setTimeout(() => tryAutoDiscoverScriptUrl(val, false), 450);
      }
    });
  }
  if (syncStatusEl) {
    syncStatusEl.addEventListener('dblclick', () => {
      const choiceEl = document.getElementById('dock-choice-menu');
      const pickerEl = document.getElementById('db-backup-picker');
      const choiceHidden = !choiceEl || choiceEl.hidden;
      const pickerHidden = !pickerEl || pickerEl.hidden;
      showDbSyncStatus('', '');
      if (choiceHidden && pickerHidden) {
        closeDockBackupRow();
      }
    });
  }
  const dockBackupRow = document.getElementById('dock-backup-row');
  const backupPickerEl = document.getElementById('db-backup-picker');
  const dockPushBtn = document.getElementById('export-rules-btn');
  const dockPullBtn = document.getElementById('import-rules-btn');
  document.addEventListener('click', (e) => {
    if (!dockBackupRow || !dockBackupRow.classList.contains('open')) return;
    if (!e.target.isConnected) return;
    if (e.target.closest('#dock-backup-row') || e.target.closest('#export-rules-btn') || e.target.closest('#import-rules-btn')) return;
    closeDockBackupRow();
  });

  function formatBackupTimestamp(rawVal) {
    const s = String(rawVal || '').trim();
    if (!s) return '';
    if (/^\d{2}\.\d{2}\.\d{4}/.test(s)) return s;
    const cleaned = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const d = new Date(cleaned);
    if (!isNaN(d.getTime())) {
      const pad = n => String(n).padStart(2, '0');
      return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
    return s;
  }

  function applyLoadedBackup(resp) {
    if (!resp || !resp.success || !resp.backup) {
      showDbSyncStatus('Ошибка загрузки: ' + ((resp && resp.error) || 'бэкап не найден'), 'err');
      return;
    }
    const bk = resp.backup;
    const incomingRules = Array.isArray(bk.highlightRules) ? bk.highlightRules : [];
    const incomingGroups = Array.isArray(bk.landingGroups) ? bk.landingGroups : [];
    const cnt = incomingRules.length;
    const formattedTs = formatBackupTimestamp(resp.updatedAt);
    const when = formattedTs ? ` от ${formattedTs}` : '';
    openDockChoiceMenu({
      key: 'cloud-pull-apply',
      source: 'pull',
      title: 'ЗАГРУЗКА ИЗ ОБЛАКА',
      subtitle: `Найдено фильтров: ${cnt}${when}`,
      items: [
        {
          label: 'Заменить фильтры',
          desc: 'Старые фильтры заменятся (ключи останутся)',
          onSelect: () => {
            chrome.storage.local.set({ highlightRules: incomingRules, landingGroups: incomingGroups }, () => {
              setBackupDirty(false);
              document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
              restoreOptions();
              hideDockBackupMenus();
              showDbSyncStatus(`Фильтры заменены (${cnt})${when}`, 'ok');
            });
          }
        },
        {
          label: 'Добавить к текущим',
          desc: 'Совпадения обновятся, новые добавятся',
          onSelect: () => {
            chrome.storage.local.get(['highlightRules', 'landingGroups'], (cur) => {
              const merged = mergeFiltersWithExisting(cur.highlightRules, cur.landingGroups, incomingRules, incomingGroups);
              chrome.storage.local.set({ highlightRules: merged.rules, landingGroups: merged.groups }, () => {
                setBackupDirty(false);
                document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
                restoreOptions();
                hideDockBackupMenus();
                showDbSyncStatus(`Добавлено: ${merged.added}, обновлено: ${merged.updated}`, 'ok');
              });
            });
          }
        },
        {
          label: 'Фильтры и настройки',
          desc: 'Фильтры, архив, счётчики и режимы AI / DaData',
          onSelect: () => {
            const toSet = {};
            ['highlightRules', 'landingGroups', 'archivedRules', 'landingSendCounts', 'landingParseCounts', 'landingParseCountsDate', 'geminiEnabled', 'geminiApiBase', 'geminiModel', 'dadataEnabled', 'dadataMode'].forEach((k) => {
              if (bk[k] !== undefined) toSet[k] = bk[k];
            });
            chrome.storage.local.set(toSet, () => {
              if (toSet.landingSendCounts) sendCounts = toSet.landingSendCounts;
              if (toSet.landingParseCounts) parseCounts = toSet.landingParseCounts;
              if (toSet.landingParseCountsDate) parseCountsDate = toSet.landingParseCountsDate;
              setBackupDirty(false);
              document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
              restoreOptions();
              applyAiAndDadataToUI(toSet);
              if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
              hideDockBackupMenus();
              showDbSyncStatus(`Загружено из Базы (${cnt} фильтров)${when}`, 'ok');
            });
          }
        }
      ]
    });
  }
  function loadBackupSlot(slot) {
    if (dockPullBtn) dockPullBtn.classList.add('is-busy');
    openDockBackupRow('pull', 'ЗАГРУЗКА ИЗ ОБЛАКА', 'cloud-pull');
    hideDockBackupMenus();
    showDbSyncStatus('Загрузка резервной копии из Базы данных…', '');
    chrome.runtime.sendMessage({ action: 'syncBackupFromSheet', slot: slot }, (resp) => {
      if (dockPullBtn) dockPullBtn.classList.remove('is-busy');
      if (chrome.runtime.lastError || !resp || !resp.success || !resp.backup) {
        showDbSyncStatus('Ошибка загрузки: ' + ((resp && resp.error) || 'бэкап не найден'), 'err');
        return;
      }
      applyLoadedBackup(resp);
    });
  }

  window.__pushCloudBackup = function() {
    if (dockPushBtn && dockPushBtn.classList.contains('is-busy')) return;
    if (dockBackupRow && dockBackupRow.classList.contains('open') && activeDockBackupKey === 'cloud-push') {
      closeDockBackupRow();
      return;
    }
    hideDockBackupMenus();
    const keys = ['highlightRules', 'landingGroups', 'archivedRules', 'landingSendCounts', 'landingParseCounts', 'landingParseCountsDate', 'geminiEnabled', 'geminiApiBase', 'geminiModel', 'dadataEnabled', 'dadataMode'];
    if (dockPushBtn) dockPushBtn.classList.add('is-busy');
    openDockBackupRow('push', 'СОХРАНЕНИЕ В ОБЛАКО', 'cloud-push');
    showDbSyncStatus('Сохранение резервной копии в Базу данных…', '');
    chrome.storage.local.get(keys, (data) => {
      const now = new Date();
      const p = n => String(n).padStart(2, '0');
      const ts = `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
      chrome.runtime.sendMessage({ action: 'syncBackupToSheet', backup: data, updatedAt: ts }, (resp) => {
        if (dockPushBtn) dockPushBtn.classList.remove('is-busy');
        if (chrome.runtime.lastError || !resp || !resp.success) {
          showDbSyncStatus('Ошибка бэкапа: ' + ((resp && resp.error) || 'обновите скрипт Базы данных'), 'err');
          return;
        }
        setBackupDirty(false);
        const cnt = Array.isArray(data.highlightRules) ? data.highlightRules.length : 0;
        const formattedUpdatedAt = formatBackupTimestamp(resp.updatedAt) || ts;
        if (resp.unchanged) {
          showDbSyncStatus(`Изменений нет — актуальная копия от ${formattedUpdatedAt}`, 'ok');
        } else {
          showDbSyncStatus(`Сохранено в Базу (${cnt} фильтров) · ${formattedUpdatedAt}`, 'ok');
        }
      });
    });
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  window.__pullCloudBackup = function() {
    if (dockBackupRow && dockBackupRow.classList.contains('open') && (activeDockBackupKey === 'cloud-pull' || activeDockBackupKey === 'cloud-pull-apply')) {
      closeDockBackupRow();
      return;
    }
    if (dockPullBtn) dockPullBtn.classList.add('is-busy');
    openDockBackupRow('pull', 'ЗАГРУЗКА ИЗ ОБЛАКА', 'cloud-pull');
    hideDockBackupMenus();
    showDbSyncStatus('Поиск сохранённых копий в Базе данных…', '');
    chrome.runtime.sendMessage({ action: 'listBackupsFromSheet' }, (listResp) => {
      if (chrome.runtime.lastError || !listResp || !listResp.success || !Array.isArray(listResp.backups)) {
        loadBackupSlot(-1);
        return;
      }
      const list = listResp.backups;
      if (list.length === 0) {
        if (dockPullBtn) dockPullBtn.classList.remove('is-busy');
        showDbSyncStatus('Резервные копии в Базе данных не найдены', 'warn');
        return;
      }
      if (dockPullBtn) dockPullBtn.classList.remove('is-busy');
      showDbSyncStatus('Выберите сохранение из списка', '');
      if (backupPickerEl) {
        const formatBackupLabel = (rawVal, idx) => formatBackupTimestamp(rawVal) || ('Копия #' + (idx + 1));
        backupPickerEl.innerHTML = '<div class="db-backup-picker-head">Последние сохранения</div>' +
          list.map((b, idx) => `<button type="button" class="db-backup-item" data-slot="${b.slot}"><span>${escapeHtml(formatBackupLabel(b.updatedAt, idx))}</span><span class="db-backup-item-tag">${idx === 0 ? 'Последнее' : '#' + (idx + 1)}</span></button>`).join('');
        backupPickerEl.hidden = false;
        backupPickerEl.querySelectorAll('.db-backup-item').forEach((btn) => {
          btn.addEventListener('click', () => {
            const slot = parseInt(btn.getAttribute('data-slot'), 10);
            loadBackupSlot(isNaN(slot) ? -1 : slot);
          });
        });
      }
    });
  };
  const colorGrid = document.getElementById('table-color-grid');

  const ignoreHost = document.getElementById('table-ignore-ms');
  if (ignoreHost) {
    tableIgnoreMs = createMultiSelect({
      selected: [],
      getOptions: () => getLandingRuleOptions(null),
      onChange: () => refreshRuleWarnings()
    });
    ignoreHost.appendChild(tableIgnoreMs.el);
  }

  if (colorGrid) {
    colorGrid.innerHTML = '';
    COLOR_PALETTE.forEach(hex => {
      const swatch = document.createElement('div');
      swatch.className = 'color-swatch';
      swatch.style.backgroundColor = hex;
      swatch.title = hex;
      swatch.onclick = () => {
        colorGrid.querySelectorAll('.color-swatch').forEach(el => el.classList.remove('selected'));
        swatch.classList.add('selected');
        colorGrid.dataset.color = hex;
      };
      colorGrid.appendChild(swatch);
    });
  }

  const tableLimitInput = document.getElementById('table-limit');
  if (tableLimitInput) {
    tableLimitInput.addEventListener('input', () => {
      tableLimitInput.value = tableLimitInput.value.replace(/[^\d]/g, '');
      paintTableLimit();
    });
  }
  const tableSentInput = document.getElementById('table-sent');
  if (tableSentInput) {
    tableSentInput.addEventListener('input', () => {
      tableSentInput.value = tableSentInput.value.replace(/[^\d]/g, '');
      const next = tableSentInput.value === '' ? 0 : parseInt(tableSentInput.value, 10);
      setTableSendCount(next);
    });
  }
  const tableLimitReset = document.getElementById('table-limit-reset');
  if (tableLimitReset) tableLimitReset.addEventListener('click', () => setTableSendCount(0));

  chrome.storage.local.get(['tableSettings', 'tableSendCount'], (res) => {
    tableSendCount = Number(res.tableSendCount) || 0;
    const cfg = res.tableSettings || {};
    applyTableSettingsToUI(cfg);
  });

  const strictBtn = document.getElementById('table-strict-name-toggle');
  if (strictBtn) {
    strictBtn.addEventListener('click', () => {
      const next = !strictBtn.classList.contains('strict-on');
      strictBtn.classList.toggle('strict-on', next);
      strictBtn.title = next ? 'Строгая проверка ФИО включена' : 'Строгая проверка ФИО выключена';
      chrome.storage.local.get(['tableSettings'], (res) => {
        const cfg = Object.assign({}, res.tableSettings || {}, { strictNameCheck: next });
        chrome.storage.local.set({ tableSettings: cfg });
      });
    });
  }

  openSheetBtn.addEventListener('click', () => {
    const url = sheetUrlInput ? sheetUrlInput.value.trim() : '';
    if (!url) {
      if (sheetUrlInput) {
        sheetUrlInput.classList.add('needs-fill');
        sheetUrlInput.focus();
      }
      applyNoticeBanner(tableStatusEl, 'Укажите ссылку на Базу данных и сохраните настройки', 'tone-warn');
      return;
    }
    window.open(url, '_blank');
  });

  const masterToggle = document.getElementById('table-master-toggle');
  if (masterToggle) {
    masterToggle.addEventListener('change', () => {
      chrome.storage.local.get(['tableSettings'], (res) => {
        const cfg = Object.assign({
          enabled: true,
          strictNameCheck: false,
          postUrl: '',
          sheetUrl: '',
          cities: [],
          texts: [],
          roles: [],
          genders: [],
          color: '#4CAF50'
        }, res.tableSettings || {});
        cfg.enabled = masterToggle.checked;
        chrome.storage.local.set({ tableSettings: cfg });
      });
    });
  }

  saveBtn.addEventListener('click', () => {
    chrome.storage.local.get(['tableSettings'], (res) => {
      const prev = res.tableSettings || {};
      const cfg = Object.assign({}, prev, getCurrentTableConfig());
      chrome.storage.local.set({ tableSettings: cfg, localSheetBuffer: [] }, () => {
        flashSavedOk(saveBtn);
        if (tableStatusEl && tableStatusEl.textContent) applyNoticeBanner(tableStatusEl, '');
      });
    });
  });
}

// ==========================================
// ВКЛАДКА: GEMINI
// ==========================================
function initGeminiUI() {
  const fieldsWrapper = document.getElementById('gemini-fields-wrapper');
  const masterToggle = document.getElementById('gemini-master-toggle');
  const keyInput = document.getElementById('gemini-key-input');
  const baseInput = document.getElementById('gemini-base-input');
  const modelSelect = document.getElementById('gemini-model-select');
  const refreshBtn = document.getElementById('gemini-refresh-models-btn');
  const testBtn = document.getElementById('gemini-test-btn');
  const statusLine = document.getElementById('gemini-status-line');
  const clearCacheBtn = document.getElementById('gemini-clear-cache-btn');
  const saveBtn = document.getElementById('save-gemini-btn');

  function fillModelSelect(models, selected) {
    modelSelect.innerHTML = '';
    if (!models || models.length === 0) {
      modelSelect.innerHTML = `<option value="">Список пуст</option>`;
      return;
    }
    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m; opt.textContent = m;
      if (m === selected) opt.selected = true;
      modelSelect.appendChild(opt);
    });
  }

  chrome.storage.local.get(['geminiEnabled', 'geminiApiKey', 'geminiApiBase', 'geminiModel', 'geminiModelsList'], (res) => {
    masterToggle.checked = res.geminiEnabled === true;
    fieldsWrapper.classList.toggle('disabled', !masterToggle.checked);
    keyInput.value = res.geminiApiKey || '';
    baseInput.value = res.geminiApiBase || '';
    fillModelSelect(res.geminiModelsList || [], res.geminiModel || '');
  });

  masterToggle.addEventListener('change', (e) => {
    fieldsWrapper.classList.toggle('disabled', !e.target.checked);
  });

  refreshBtn.addEventListener('click', () => {
    const apiKey = keyInput.value.trim();
    const apiBase = baseInput.value.trim();
    if (!apiKey) { applyNoticeBanner(statusLine, 'Сначала введите API-ключ', 'tone-warn'); return; }

    refreshBtn.disabled = true; refreshBtn.classList.add('spinning');
    chrome.runtime.sendMessage({ action: 'fetchGeminiModels', apiKey, apiBase }, (response) => {
      refreshBtn.disabled = false; refreshBtn.classList.remove('spinning');
      if (response && response.success) {
        fillModelSelect(response.models, response.models[0] || '');
        applyNoticeBanner(statusLine, `Загружено моделей: ${response.models.length}`, 'tone-ok');
      } else {
        applyNoticeBanner(statusLine, 'Ошибка: ' + ((response && response.error) || 'не удалось получить список'), 'tone-err');
      }
    });
  });

  testBtn.addEventListener('click', () => {
    const apiKey = keyInput.value.trim();
    const apiBase = baseInput.value.trim();
    const model = modelSelect.value;
    if (!apiKey) { applyNoticeBanner(statusLine, 'Сначала введите API-ключ', 'tone-warn'); return; }
    if (!model) { applyNoticeBanner(statusLine, 'Сначала выберите модель', 'tone-warn'); return; }

    applyNoticeBanner(statusLine, 'Проверка подключения...', 'tone-info');

    chrome.runtime.sendMessage({ action: 'testGeminiConnection', apiKey, apiBase, model }, (response) => {
      if (response && response.success) {
        playNotificationSound('ui-ok');
        applyNoticeBanner(statusLine, `Подключение успешно! Модель: ${model}`, 'tone-ok');
      } else {
        playNotificationSound('ui-warn');
        applyNoticeBanner(statusLine, (response && response.error) || 'Ошибка подключения', 'tone-err');
      }
    });
  });

  clearCacheBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerTwoClickConfirm(clearCacheBtn, () => {
      chrome.storage.local.set({ geminiCacheBust: Date.now() }, () => {
        flashSavedOk(clearCacheBtn);
        applyNoticeBanner(statusLine, 'Кэш распознанных имён очищен', 'tone-ok');
        setTimeout(() => {
          if (statusLine && statusLine.textContent === 'Кэш распознанных имён очищен') applyNoticeBanner(statusLine, '');
        }, 2500);
      });
    }, { confirmTitle: 'Нажмите ещё раз, чтобы очистить кэш имён AI' });
  });

  saveBtn.addEventListener('click', () => {
    const modelsToSave = Array.from(modelSelect.options).map(o => o.value).filter(Boolean);
    chrome.storage.local.set({
      geminiEnabled: masterToggle.checked,
      geminiApiKey: keyInput.value.trim(),
      geminiApiBase: baseInput.value.trim(),
      geminiModel: modelSelect.value,
      geminiModelsList: modelsToSave
    }, () => {
      flashSavedOk(saveBtn);
      applyNoticeBanner(statusLine, 'Настройки AI сохранены', 'tone-ok');
      setTimeout(() => {
        if (statusLine && statusLine.textContent === 'Настройки AI сохранены') applyNoticeBanner(statusLine, '');
      }, 2500);
    });
  });
}

function getDragAfterElement(container, y, afterNode, selector, x) {
  const sel = selector || '.rule:not(.dragging):not(.group-folded):not(.search-hidden), .group-caption:not(.dragging):not(.search-hidden)';
  const draggableElements = [...container.querySelectorAll(sel)].filter((el) => {
    if (!afterNode) return true;
    return !!(afterNode.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  const isGrid = !selector && typeof x === 'number' && getComputedStyle(container).display === 'grid';
  if (isGrid) {
    for (let i = 0; i < draggableElements.length; i++) {
      const child = draggableElements[i];
      const box = child.getBoundingClientRect();
      if (y < box.top) return child;
      if (y >= box.top && y <= box.bottom) {
        if (child.classList.contains('group-caption')) {
          if (y < box.top + box.height / 2) return child;
        } else if (x < box.left + box.width / 2) {
          return child;
        }
      }
    }
    return undefined;
  }
  return draggableElements.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) return { offset: offset, element: child };
    else return closest;
  }, { offset: Number.NEGATIVE_INFINITY }).element;
}

const ICONS = {
  cart: `<svg width="1em" height="1em" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12.6189 9.59629H4.47734L4.88613 8.76367L11.6783 8.75137C11.908 8.75137 12.1049 8.58731 12.1459 8.36035L13.0865 3.09531C13.1111 2.95723 13.0742 2.81504 12.984 2.70703C12.9394 2.65388 12.8838 2.61106 12.821 2.58155C12.7582 2.55204 12.6897 2.53654 12.6203 2.53613L3.97969 2.50742L3.90586 2.16016C3.85938 1.93867 3.65977 1.77734 3.43281 1.77734H1.32051C1.19251 1.77734 1.06975 1.82819 0.979246 1.9187C0.888738 2.00921 0.837891 2.13196 0.837891 2.25996C0.837891 2.38796 0.888738 2.51071 0.979246 2.60122C1.06975 2.69173 1.19251 2.74258 1.32051 2.74258H3.0418L3.36445 4.27656L4.15879 8.12246L3.13613 9.7918C3.08302 9.86348 3.05104 9.94859 3.04379 10.0375C3.03654 10.1264 3.05432 10.2156 3.09512 10.2949C3.17715 10.4576 3.34258 10.5602 3.52578 10.5602H4.38437C4.20133 10.8033 4.10247 11.0994 4.10273 11.4037C4.10273 12.1775 4.73164 12.8064 5.50547 12.8064C6.2793 12.8064 6.9082 12.1775 6.9082 11.4037C6.9082 11.0988 6.80703 10.8021 6.62656 10.5602H8.8291C8.64606 10.8033 8.54719 11.0994 8.54746 11.4037C8.54746 12.1775 9.17637 12.8064 9.9502 12.8064C10.724 12.8064 11.3529 12.1775 11.3529 11.4037C11.3529 11.0988 11.2518 10.8021 11.0713 10.5602H12.6203C12.8855 10.5602 13.1029 10.3441 13.1029 10.0775C13.1021 9.94968 13.0508 9.82732 12.9601 9.73716C12.8695 9.647 12.7468 9.59636 12.6189 9.59629ZM4.18066 3.45898L12.0529 3.48496L11.2818 7.80254L5.09805 7.81348L4.18066 3.45898ZM5.50547 11.8357C5.26758 11.8357 5.07344 11.6416 5.07344 11.4037C5.07344 11.1658 5.26758 10.9717 5.50547 10.9717C5.74336 10.9717 5.9375 11.1658 5.9375 11.4037C5.9375 11.5183 5.89198 11.6282 5.81096 11.7092C5.72994 11.7902 5.62005 11.8357 5.50547 11.8357ZM9.9502 11.8357C9.71231 11.8357 9.51816 11.6416 9.51816 11.4037C9.51816 11.1658 9.71231 10.9717 9.9502 10.9717C10.1881 10.9717 10.3822 11.1658 10.3822 11.4037C10.3822 11.5183 10.3367 11.6282 10.2557 11.7092C10.1747 11.7902 10.0648 11.8357 9.9502 11.8357Z" fill="currentColor"></path></svg>`,
  car: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.9079 16.5006H15.0954C15.1985 16.5006 15.2829 16.4162 15.2829 16.3131V14.3443C15.2829 14.2412 15.1985 14.1568 15.0954 14.1568H14.1579C14.0548 14.1568 13.9704 14.2412 13.9704 14.3443V15.1881H10.0329V14.3443C10.0329 14.2412 9.94853 14.1568 9.8454 14.1568H8.9079C8.80478 14.1568 8.7204 14.2412 8.7204 14.3443V16.3131C8.7204 16.4162 8.80478 16.5006 8.9079 16.5006ZM16.8767 13.6178C16.8767 13.8664 16.9754 14.1049 17.1512 14.2807C17.3271 14.4565 17.5655 14.5553 17.8142 14.5553C18.0628 14.5553 18.3013 14.4565 18.4771 14.2807C18.6529 14.1049 18.7517 13.8664 18.7517 13.6178C18.7517 13.3691 18.6529 13.1307 18.4771 12.9549C18.3013 12.779 18.0628 12.6803 17.8142 12.6803C17.5655 12.6803 17.3271 12.779 17.1512 12.9549C16.9754 13.1307 16.8767 13.3691 16.8767 13.6178ZM22.4782 9.68965L21.9227 8.71934C21.8978 8.67656 21.8569 8.64541 21.809 8.63267C21.7612 8.61994 21.7102 8.62666 21.6673 8.65137L20.479 9.34512L18.6438 4.27793C18.5469 3.97557 18.3565 3.71183 18.0999 3.52478C17.8434 3.33774 17.534 3.23707 17.2165 3.23731H7.06103C6.24775 3.23731 5.52587 3.76231 5.27509 4.53809L3.52665 9.34746L2.33603 8.65371C2.2931 8.629 2.24214 8.62228 2.19428 8.63501C2.14641 8.64775 2.10553 8.67891 2.08056 8.72168L1.52509 9.68965C1.47353 9.77871 1.504 9.89121 1.59306 9.94277L3.00868 10.7678L2.66884 11.7053C2.64071 11.7803 2.62665 11.86 2.62665 11.9396V20.1006C2.62665 20.4686 2.90321 20.7662 3.24306 20.7662H4.82743C5.11571 20.7662 5.3665 20.5482 5.42743 20.2436L5.6079 19.36H18.3954L18.5759 20.2436C18.6392 20.5482 18.8876 20.7662 19.1759 20.7662H20.7602C21.1001 20.7662 21.3767 20.4686 21.3767 20.1006V11.9396C21.3767 11.86 21.3626 11.7803 21.3345 11.7053L20.9946 10.7678L22.4079 9.94277C22.4504 9.91821 22.4817 9.87792 22.4948 9.83059C22.5079 9.78325 22.502 9.73264 22.4782 9.68965ZM19.6892 12.1178V17.6725H4.31415V12.1178L4.67978 11.11H19.3235L19.6892 12.1178ZM6.86181 5.11231L6.87353 5.08184L6.8829 5.05137C6.90868 4.97402 6.979 4.92246 7.06103 4.92246H17.0829L18.8501 9.79746H5.1579L6.86181 5.11231ZM5.25165 13.6178C5.25165 13.8664 5.35042 14.1049 5.52624 14.2807C5.70205 14.4565 5.94051 14.5553 6.18915 14.5553C6.43779 14.5553 6.67625 14.4565 6.85206 14.2807C7.02788 14.1049 7.12665 13.8664 7.12665 13.6178C7.12665 13.3691 7.02788 13.1307 6.85206 12.9549C6.67625 12.779 6.43779 12.6803 6.18915 12.6803C5.94051 12.6803 5.70205 12.779 5.52624 12.9549C5.35042 13.1307 5.25165 13.3691 5.25165 13.6178Z" fill="currentColor"></path></svg>`,
  bike: `<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 512.000000 512.000000" preserveAspectRatio="xMidYMid meet"><g transform="translate(0.000000,512.000000) scale(0.100000,-0.100000)" fill="currentColor" stroke="none"><path d="M3243 4740 c-125 -18 -257 -114 -316 -232 -139 -276 64 -609 373 -610 175 -1 317 90 393 250 30 62 32 75 32 172 0 97 -2 110 -32 172 -84 177 -260 274 -450 248z"></path><path d="M2470 3989 c-109 -21 -136 -43 -496 -403 -229 -229 -350 -357 -368 -390 -68 -125 -74 -260 -18 -380 18 -37 45 -85 62 -106 17 -21 181 -172 365 -336 l335 -297 0 -534 0 -533 210 0 210 0 0 672 0 673 -232 232 -231 231 249 256 249 255 130 -128 c210 -207 351 -300 579 -381 133 -48 368 -90 504 -90 l22 0 0 215 0 215 -54 0 c-130 0 -341 55 -466 122 -128 68 -187 118 -458 382 -144 140 -281 266 -305 280 -82 48 -186 65 -287 45z"></path><path d="M995 2503 c-150 -13 -273 -47 -395 -107 -104 -52 -176 -102 -263 -185 -177 -169 -284 -369 -322 -606 -77 -474 182 -944 630 -1142 268 -118 592 -115 862 7 99 45 227 135 308 215 206 206 315 467 315 755 0 568 -442 1032 -1010 1062 -47 3 -103 3 -125 1z m285 -350 c317 -90 530 -377 530 -713 0 -338 -211 -620 -535 -715 -119 -35 -280 -38 -398 -6 -258 68 -462 271 -533 531 -25 90 -25 290 0 380 112 410 525 640 936 523z"></path><path d="M3940 2499 c-351 -35 -682 -266 -838 -585 -79 -160 -112 -301 -112 -474 0 -476 314 -891 775 -1025 605 -175 1238 231 1340 860 19 114 19 216 0 330 -91 560 -601 951 -1165 894z m308 -340 c250 -63 457 -271 528 -529 25 -90 25 -290 0 -380 -71 -260 -275 -463 -533 -531 -118 -32 -279 -29 -398 6 -324 95 -535 377 -535 715 0 327 202 609 507 707 143 46 283 50 431 12z"></path></g></svg>`,
  walker: `<svg width="1em" height="1em" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7.88116 3.06283C7.88116 2.49699 8.33616 2.04199 8.90199 2.04199C9.46783 2.04199 9.92283 2.49699 9.92283 3.06283C9.92283 3.62866 9.46783 4.08366 8.90199 4.08366C8.33616 4.08366 7.88116 3.62866 7.88116 3.06283ZM10.1212 4.49199L9.45616 5.79866C9.31616 5.61199 9.17033 5.41949 9.04783 5.25616C8.44116 4.44533 7.39116 4.43949 7.04116 5.48366L5.84533 9.07699L3.55283 9.52616C3.34866 9.56699 3.17949 9.71283 3.10949 9.91699L2.91699 10.5003H6.34116C6.77866 10.5003 7.18116 10.2553 7.37949 9.86449L7.50199 9.62533L8.49366 9.95783L8.95449 12.3612C9.00699 12.6353 9.24616 12.8337 9.52616 12.8337H9.91699V9.46199C9.91699 9.02449 9.67199 8.62199 9.28116 8.42366L8.35366 7.95116L8.88449 6.90699L9.53199 7.23949C9.87033 7.40866 10.2787 7.22199 10.3662 6.85449L10.8678 4.74283L10.1212 4.49199ZM6.54533 4.22366L4.32866 3.48866L3.13283 7.08783L5.34366 7.82283L6.54533 4.22366Z" fill="currentColor"></path></svg>`
};

const GENDER_ICONS = {
  male: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="14" r="5"></circle><line x1="19" y1="5" x2="13.6" y2="10.4"></line><polyline points="15 5 19 5 19 9"></polyline></svg>`,
  female: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="6"></circle><line x1="12" y1="15" x2="12" y2="21"></line><line x1="9" y1="18" x2="15" y2="18"></line></svg>`
};

function addRuleDOM(rule = {}, insertAfterNode = null, isDuplicate = false) {
  const name = rule.name || '';
  const link = rule.link || '';
  const isActive = rule.isActive !== undefined ? rule.isActive : true;
  const cities = rule.cities || [];
  const texts = rule.texts || [];
  const roles = rule.roles || [];
  const genders = rule.genders || [];
  const color = rule.color !== undefined ? rule.color : '';
  const ruleId = rule.id || newItemId();
  const limitValue = (rule.sendLimit === 0 || Number(rule.sendLimit) > 0) ? String(parseInt(rule.sendLimit, 10)) : '';
  const parseLimitValue = (Number(rule.parseLimit) > 0) ? String(parseInt(rule.parseLimit, 10)) : '';
  const rateLimitValue = (Number(rule.rateLimit) > 0) ? String(parseInt(rule.rateLimit, 10)) : '';
  const strictNameCheck = rule.strictNameCheck !== false;
  const focusWindow = rule.focusWindow === true;
  const partnerSheetUrl = rule.partnerSheetUrl || (link.includes('docs.google.com/spreadsheets') ? link : '');
  const targetType = (rule.targetType === 'sheet' || partnerSheetUrl) ? 'sheet' : 'landing';
  const landingLinkVal = targetType === 'landing' ? link : (rule.landingLink || '');

  const container = document.getElementById('rules-container');
  const hasAutoPause = !!(rule && rule.autoPausedReason);
  const effectiveActive = hasAutoPause ? true : isActive;
  const div = document.createElement('div');
  div.className = 'rule' + (!isDuplicate ? ' collapsed' : '') + (!effectiveActive ? ' disabled' : '') + (hasAutoPause ? ' auto-paused' : '');
  if (hasAutoPause) div.dataset.autoPausedReason = String(rule.autoPausedReason);
  
  div.innerHTML = `
    <div class="rule-header">
      <button type="button" class="rule-toggle-btn" title="Свернуть/Развернуть">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <input type="text" class="rule-name" placeholder="Название фильтра" value="${escLastHtml(name)}">
      <div class="rule-badges-col"><span class="rule-parse-badge" hidden></span><span class="rule-limit-badge" hidden></span><span class="rule-forecast-badge" hidden></span></div>
      <button type="button" class="save-rule-btn" title="Сохранить изменения">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
      </button>
      <div class="hr-more-wrap">
        <div class="hr-more-tray">
          <button type="button" class="duplicate-rule-btn" title="Дублировать фильтр">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
          </button>
          <button type="button" class="archive-rule-btn" title="В архив">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="5" rx="1"></rect><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"></path><path d="M10 13h4"></path></svg>
          </button>
          <button type="button" class="delete-rule-btn" title="Удалить фильтр">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
          </button>
        </div>
        <button type="button" class="hr-more-btn" title="Ещё действия (дублировать, в архив, удалить)" aria-label="Ещё действия">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
        </button>
      </div>
      <label class="switch" title="Включить/Выключить фильтр">
        <input type="checkbox" class="rule-active" ${effectiveActive ? 'checked' : ''}>
        <span class="slider"></span>
      </label>
      <div class="drag-handle" title="Переместить фильтр">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>
      </div>
    </div>
    <div class="rule-body">
      <div class="rule-paused-cities-bar" hidden></div>
      <div class="last-person" hidden>
        <div class="field-label">Последний кандидат</div>
        <div class="last-person-lines"></div>
      </div>

      <div class="rule-dest-head">
        <div class="rule-fio-group">
          <span class="field-label">ПРОВЕРКА ФИО</span>
          <label class="switch rule-fio-switch" title="${strictNameCheck ? 'Строгая проверка ФИО включена (требуются Имя и Фамилия)' : 'Строгая проверка ФИО выключена (достаточно Имени)'}">
            <input type="checkbox" class="rule-strict-fio-toggle" ${strictNameCheck ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="rule-dest-group">
          <span class="field-label">КУДА ОТПРАВЛЯТЬ</span>
          <div class="rule-dest-switch icon-only" data-mode="${targetType}">
            <button type="button" class="rule-dest-opt${targetType === 'landing' ? ' active' : ''}" data-mode="landing" title="На лендинг">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>
            </button>
            <button type="button" class="rule-dest-opt${targetType === 'sheet' ? ' active' : ''}" data-mode="sheet" title="В таблицу">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="rule-dest-pane pane-landing${targetType === 'landing' ? ' active' : ''}">
        <div class="rule-link-row">
          <input type="text" class="rule-link full-input" placeholder="https://forms.yandex.ru/...">
          <button type="button" class="rule-link-open-btn rule-focus-btn${focusWindow ? ' is-on' : ''}" title="${focusWindow ? 'Фокус окна при автоотправке: ВКЛ (выводит окно на передний план)' : 'Фокус окна при автоотправке: ВЫКЛ (работает в фоне)'}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"></rect><line x1="8" y1="12" x2="21" y2="12"></line><path d="M5 16H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1"></path></svg>
          </button>
          <button type="button" class="rule-link-open-btn open-landing-btn" title="Открыть лендинг | ЛКМ — открыть | ПКМ или Shift+клик — тест с последним кандидатом">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
          </button>
        </div>
      </div>

      <div class="rule-dest-pane pane-sheet${targetType === 'sheet' ? ' active' : ''}">
        <div class="rule-link-row">
          <input type="text" class="rule-partner-sheet full-input" placeholder="https://docs.google.com/spreadsheets/d/...">
          <button type="button" class="rule-link-open-btn open-partner-sheet-btn" title="Открыть таблицу партнёра в новой вкладке">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
          </button>
        </div>
      </div>

      <div class="rule-controls-band">
        <div class="rule-control-col col-left">
          <span class="rule-mini-label">Спарсено / Лимит</span>
          <div class="limit-row rule-parse-row">
            <input type="text" class="rule-parsed" inputmode="numeric" autocomplete="off" placeholder="0" title="Уже спарсено за дату (двойной щелчок — сбросить в 0)">
            <span class="limit-slash">/</span>
            <input type="text" class="rule-parse-limit" inputmode="numeric" autocomplete="off" placeholder="0" title="Лимит парсинга для этого фильтра (0 — без лимита, по времени)" value="${parseLimitValue}">
          </div>
        </div>
        <div class="rule-control-col">
          <span class="rule-mini-label">Отправлено / Лимит</span>
          <div class="limit-row">
            <input type="text" class="rule-sent" inputmode="numeric" autocomplete="off" placeholder="0" title="Уже отправлено">
            <span class="limit-slash">/</span>
            <input type="text" class="rule-limit" inputmode="numeric" autocomplete="off" placeholder="0" value="${limitValue}">
          </div>
        </div>
        <div class="rule-control-col col-right">
          <span class="rule-mini-label">Интервал (сек)</span>
          <input type="text" class="rule-rate-limit" inputmode="numeric" autocomplete="off" placeholder="0" title="Пауза в секундах между отправками контактов в этот фильтр (0 — без задержки)" value="${rateLimitValue}">
        </div>
      </div>
      <div class="field-label">ИГНОРИРОВАТЬ ДРУГИЕ ФИЛЬТРЫ</div>
      <div class="rule-ignore-host"></div>
      <div class="field-label">ЦВЕТ ВЫДЕЛЕНИЯ</div>
      <div class="color-grid" data-color="${escLastHtml(color)}"></div>
      <div class="set-list"></div>
      <div class="rule-pause-note"></div>
    </div>
  `;

  div.dataset.ruleId = ruleId;
  const initLinkInp = div.querySelector('.rule-link');
  if (initLinkInp) initLinkInp.value = landingLinkVal;
  const initPartnerInp = div.querySelector('.rule-partner-sheet');
  if (initPartnerInp) initPartnerInp.value = partnerSheetUrl;
  const setHost = div.querySelector('.set-list');
  mountSets(setHost, setsFromRule({ roles, genders, cities, texts, sets: rule.sets }));
  const nameInput = div.querySelector('.rule-name');
  const colorGrid = div.querySelector('.color-grid');
  if (colorGrid) colorGrid.dataset.color = color;
  const limitInput = div.querySelector('.rule-limit');

  const ignoreMs = createMultiSelect({
    selected: rule.ignoredFilters || [],
    getOptions: () => getLandingRuleOptions(div),
    onChange: () => refreshRuleWarnings()
  });
  div._ignoreMs = ignoreMs;
  div.querySelector('.rule-ignore-host').appendChild(ignoreMs.el);

  nameInput.addEventListener('input', () => {
    nameInput.classList.remove('needs-fill');
    applyLandingFilter();
  });
  nameInput.addEventListener('change', () => refreshAllMultiSelects());
  limitInput.addEventListener('input', () => {
    limitInput.value = limitInput.value.replace(/[^\d]/g, '');
    paintRuleLimit(div);
  });
  const rateLimitInput = div.querySelector('.rule-rate-limit');
  if (rateLimitInput) {
    rateLimitInput.addEventListener('input', () => {
      rateLimitInput.value = rateLimitInput.value.replace(/[^\d]/g, '');
    });
  }
  const sentInput = div.querySelector('.rule-sent');
  if (sentInput) sentInput.addEventListener('input', () => {
    sentInput.value = sentInput.value.replace(/[^\d]/g, '');
    const next = sentInput.value === '' ? 0 : parseInt(sentInput.value, 10);
    setSendCount(div.dataset.ruleId, next);
  });
  const parseLimitInput = div.querySelector('.rule-parse-limit');
  if (parseLimitInput) parseLimitInput.addEventListener('input', () => {
    parseLimitInput.value = parseLimitInput.value.replace(/[^\d]/g, '');
    paintRuleLimit(div);
  });
  const parsedInput = div.querySelector('.rule-parsed');
  if (parsedInput) {
    parsedInput.addEventListener('input', () => {
      parsedInput.value = parsedInput.value.replace(/[^\d]/g, '');
      const next = parsedInput.value === '' ? 0 : parseInt(parsedInput.value, 10);
      setParseCount(div.dataset.ruleId, next);
    });
    parsedInput.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (isParsingActive) return;
      setParseCount(div.dataset.ruleId, 0);
    });
  }
  const parseBadge = div.querySelector('.rule-parse-badge');
  if (parseBadge) {
    parseBadge.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (parseBadge.hidden || isParsingActive) return;
      setParseCount(div.dataset.ruleId, 0);
    });
  }
  const limitBadge = div.querySelector('.rule-limit-badge');
  let lastLimitMidClick = 0;
  limitBadge.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (limitBadge.hidden || isAutoDispatchActive) return;
    setSendCount(div.dataset.ruleId, 0);
  });
  limitBadge.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  limitBadge.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    if (limitBadge.hidden || isAutoDispatchActive || isParsingActive) return;
    const now = Date.now();
    if (now - lastLimitMidClick > 450) {
      lastLimitMidClick = now;
      return;
    }
    lastLimitMidClick = 0;
    const rid = div.dataset.ruleId;
    if (!rid) return;
    ensureCountOffsetsFresh();
    delete sendOffsets[rid];
    delete parseOffsets[rid];
    if (landingPrelim && typeof landingPrelim === 'object') {
      delete landingPrelim[rid];
    }
    chrome.storage.local.get(['dailyRuleStats', 'landingPrelim'], (r) => {
      const nextStats = Object.assign({}, (r && r.dailyRuleStats) || {});
      delete nextStats[rid];
      const nextPrelim = Object.assign({}, (r && r.landingPrelim) || {});
      delete nextPrelim[rid];
      chrome.storage.local.set({
        dailyRuleStats: nextStats,
        landingPrelim: nextPrelim,
        landingSendOffsets: Object.assign({}, sendOffsets),
        landingParseOffsets: Object.assign({}, parseOffsets),
        landingCountOffsetsDate: countOffsetsDate
      }, () => {
        const syncDate = formatRuDateFromObj(hubPickedDay || new Date());
        chrome.runtime.sendMessage({ action: 'syncDailyCountsFromSheet', date: syncDate, force: true }, (sr) => {
          void chrome.runtime.lastError;
          if (sr && sr.ok) {
            if (sr.sendCounts) sendCounts = sr.sendCounts;
            if (sr.parseCounts) parseCounts = sr.parseCounts;
            if (sr.rawSendCounts) sheetRawSendCounts = sr.rawSendCounts;
            if (sr.rawParseCounts) sheetRawParseCounts = sr.rawParseCounts;
          } else {
            setSendCount(rid, 0, { skipOffset: true });
            setParseCount(rid, 0, { skipOffset: true });
          }
          document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
          const reportPanel = document.getElementById('notif-report-panel');
          if (reportPanel && typeof renderRunReportInto === 'function') renderRunReportInto(reportPanel);
        });
      });
    });
  });
  const forecastBadge = div.querySelector('.rule-forecast-badge');
  if (forecastBadge) {
    forecastBadge.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (forecastBadge.hidden || isAutoDispatchActive) return;
      dispatchRuleForecast = {};
      document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
      chrome.runtime.sendMessage({ action: 'clearDispatchForecast' }, () => void chrome.runtime.lastError);
    });
  }

  const dragHandle = div.querySelector('.drag-handle');
  dragHandle.addEventListener('mousedown', () => div.setAttribute('draggable', 'true'));
  dragHandle.addEventListener('mouseup', () => div.setAttribute('draggable', 'false'));
  dragHandle.addEventListener('mouseleave', () => div.setAttribute('draggable', 'false'));

  div.addEventListener('dragstart', () => setTimeout(() => div.classList.add('dragging'), 0));
  div.addEventListener('dragend', () => {
    div.classList.remove('dragging');
    div.setAttribute('draggable', 'false');
    syncGroupFold();
    saveOptions();
  });
  div.querySelectorAll('textarea').forEach(ta => {
    ta.addEventListener('input', function() { autoResizeTextarea(this); });
    ta.addEventListener('focus', function() { autoResizeTextarea(this); });
  });

  const ruleToggle = div.querySelector('.rule-toggle-btn');
  ruleToggle.addEventListener('click', () => {
    div.classList.toggle('collapsed');
    if (!div.classList.contains('collapsed')) { div.querySelectorAll('textarea').forEach(ta => autoResizeTextarea(ta)); }
    saveOptionsView();
  });
  let lastToggleRmb = 0;
  ruleToggle.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (now - lastToggleRmb < 450) {
      lastToggleRmb = 0;
      toggleLastPerson(div);
      return;
    }
    lastToggleRmb = now;
  });

  const saveRuleBtn = div.querySelector('.save-rule-btn');
  div.addEventListener('input', (e) => {
    if (e.target && e.target.closest('input, textarea, select')) div.classList.add('is-dirty');
  });
  div.addEventListener('change', (e) => {
    if (e.target && e.target.closest('input, textarea, select') && !e.target.classList.contains('rule-active')) {
      div.classList.add('is-dirty');
    }
  });
  div.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
      e.preventDefault();
      saveRuleBtn.click();
    }
  });
  saveRuleBtn.addEventListener('click', () => {
    if (document.documentElement.classList.contains('run-locked')) return;
    div.classList.remove('is-dirty');
    saveOptions();
    refreshAllMultiSelects();
    flashSavedOk(saveRuleBtn);
  });
  const destSwitch = div.querySelector('.rule-dest-switch');
  const paneLanding = div.querySelector('.pane-landing');
  const paneSheet = div.querySelector('.pane-sheet');
  const ruleLinkInput = div.querySelector('.rule-link');
  const partnerPostInput = div.querySelector('.rule-partner-post');
  const partnerSheetInput = div.querySelector('.rule-partner-sheet');
  const openLandingBtn = div.querySelector('.open-landing-btn');
  const openPartnerSheetBtn = div.querySelector('.open-partner-sheet-btn');

  function syncOpenBtns() {
    if (openLandingBtn) openLandingBtn.disabled = !(ruleLinkInput && ruleLinkInput.value.trim());
    if (openPartnerSheetBtn) openPartnerSheetBtn.disabled = !(partnerSheetInput && partnerSheetInput.value.trim());
  }

  function setDestMode(mode) {
    const m = mode === 'sheet' ? 'sheet' : 'landing';
    if (destSwitch) {
      destSwitch.dataset.mode = m;
      destSwitch.querySelectorAll('.rule-dest-opt').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === m);
      });
    }
    if (paneLanding) paneLanding.classList.toggle('active', m === 'landing');
    if (paneSheet) paneSheet.classList.toggle('active', m === 'sheet');
    syncOpenBtns();
  }

  if (destSwitch) {
    destSwitch.querySelectorAll('.rule-dest-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        setDestMode(btn.dataset.mode);
      });
    });
  }
  if (ruleLinkInput) {
    ruleLinkInput.addEventListener('input', () => {
      const v = ruleLinkInput.value.trim();
      // Если в поле лендинга случайно вставили ссылку на Google Таблицу или скрипт — автоматически переключаем на «Только в таблицу»
      if (v.includes('docs.google.com/spreadsheets') && partnerSheetInput && !partnerSheetInput.value.trim()) {
        partnerSheetInput.value = v;
        ruleLinkInput.value = '';
        setDestMode('sheet');
      } else if (v.includes('script.google.com/macros') && partnerPostInput && !partnerPostInput.value.trim()) {
        partnerPostInput.value = v;
        ruleLinkInput.value = '';
        setDestMode('sheet');
      }
      syncOpenBtns();
    });
  }
  if (partnerSheetInput) partnerSheetInput.addEventListener('input', syncOpenBtns);
  attachClearButton(ruleLinkInput, syncOpenBtns);
  attachClearButton(partnerSheetInput, syncOpenBtns);
  if (openLandingBtn) {
    const runLandingTest = () => {
      const u = ruleLinkInput && ruleLinkInput.value.trim();
      if (!u) return;
      const nameInp = div.querySelector('.rule-name');
      chrome.runtime.sendMessage({
        action: 'testLandingWithLastCandidate',
        url: u,
        ruleId: div.dataset.ruleId || '',
        ruleName: nameInp ? nameInp.value.trim() : ''
      }, () => void chrome.runtime.lastError);
    };
    openLandingBtn.addEventListener('click', (e) => {
      if (e.shiftKey) {
        e.preventDefault();
        runLandingTest();
        return;
      }
      const u = ruleLinkInput && ruleLinkInput.value.trim();
      if (u) window.open(u, '_blank', 'noopener');
    });
    openLandingBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      runLandingTest();
    });
    openLandingBtn.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    openLandingBtn.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      const u = ruleLinkInput && ruleLinkInput.value.trim();
      if (!u || !navigator.clipboard) return;
      navigator.clipboard.writeText(u).then(() => {
        const prevTitle = openLandingBtn.title;
        openLandingBtn.style.color = '#16a34a';
        openLandingBtn.title = 'Ссылка скопирована!';
        setTimeout(() => { openLandingBtn.style.color = ''; openLandingBtn.title = prevTitle; }, 1200);
      }).catch(() => {});
    });
  }
  if (openPartnerSheetBtn) {
    openPartnerSheetBtn.addEventListener('click', () => {
      const u = partnerSheetInput && partnerSheetInput.value.trim();
      if (u) window.open(u, '_blank', 'noopener');
    });
    openPartnerSheetBtn.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    openPartnerSheetBtn.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      const u = partnerSheetInput && partnerSheetInput.value.trim();
      if (!u || !navigator.clipboard) return;
      navigator.clipboard.writeText(u).then(() => {
        const prevTitle = openPartnerSheetBtn.title;
        openPartnerSheetBtn.style.color = '#16a34a';
        openPartnerSheetBtn.title = 'Ссылка скопирована!';
        setTimeout(() => { openPartnerSheetBtn.style.color = ''; openPartnerSheetBtn.title = prevTitle; }, 1200);
      }).catch(() => {});
    });
  }
  syncOpenBtns();

  const focusBtn = div.querySelector('.rule-focus-btn');
  if (focusBtn) {
    focusBtn.addEventListener('click', () => {
      const nextOn = !focusBtn.classList.contains('is-on');
      focusBtn.classList.toggle('is-on', nextOn);
      focusBtn.title = nextOn
        ? 'Фокус окна при автоотправке: ВКЛ (выводит окно на передний план)'
        : 'Фокус окна при автоотправке: ВЫКЛ (работает в фоне)';
    });
  }

  const strictFioToggle = div.querySelector('.rule-strict-fio-toggle');
  const strictFioWrap = div.querySelector('.rule-fio-switch');
  if (strictFioToggle) {
    strictFioToggle.addEventListener('change', () => {
      const next = !!strictFioToggle.checked;
      if (strictFioWrap) {
        strictFioWrap.title = next
          ? 'Строгая проверка ФИО включена (требуются Имя и Фамилия)'
          : 'Строгая проверка ФИО выключена (достаточно Имени)';
      }
    });
  }

  div.querySelector('.duplicate-rule-btn').addEventListener('click', () => {
    if (document.documentElement.classList.contains('run-locked')) return;
    {
      const modeNow = (destSwitch && destSwitch.dataset.mode === 'sheet') ? 'sheet' : 'landing';
      const lVal = ruleLinkInput ? ruleLinkInput.value.trim() : '';
      const pPost = partnerPostInput ? partnerPostInput.value.trim() : '';
      const pSheet = partnerSheetInput ? partnerSheetInput.value.trim() : '';
      const effectiveLink = modeNow === 'sheet' ? (pSheet || pPost) : lVal;
      const clonedRule = { 
        name: '', 
        isActive: true, 
        targetType: modeNow,
        link: effectiveLink,
        landingLink: lVal,
        partnerPostUrl: pPost,
        partnerSheetUrl: pSheet,
        strictNameCheck: strictFioToggle ? !!strictFioToggle.checked : true,
      focusWindow: focusBtn ? focusBtn.classList.contains('is-on') : false,
        sets: readSets(div), 
        ignoredFilters: ignoreMs.getSelected(),
        color: '',
        sendLimit: limitNumber(div.querySelector('.rule-limit').value),
        parseLimit: limitNumber((div.querySelector('.rule-parse-limit') || {}).value),
        rateLimit: limitNumber((div.querySelector('.rule-rate-limit') || {}).value)
      };
      const dupEl = addRuleDOM(clonedRule, div, true);
      div.classList.remove('is-more-open');
      saveOptions();
      refreshAllMultiSelects();
      if (dupEl) {
        dupEl.classList.remove('collapsed');
        dupEl.querySelectorAll('textarea').forEach(ta => autoResizeTextarea(ta));
        saveOptionsView();
        requestAnimationFrame(() => {
          dupEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          const ni = dupEl.querySelector('.rule-name');
          if (ni) ni.focus();
        });
      }
    }
  });

  const ruleMoreBtn = div.querySelector('.hr-more-btn');
  if (ruleMoreBtn) {
    ruleMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      const willOpen = !div.classList.contains('is-more-open');
      closeAllMoreTrays(div);
      div.classList.toggle('is-more-open', willOpen);
    });
  }

  const archBtn = div.querySelector('.archive-rule-btn');
  if (archBtn) {
    archBtn.addEventListener('click', () => {
      if (document.documentElement.classList.contains('run-locked')) return;
      div.classList.remove('is-more-open');
      const id = div.dataset.ruleId;
      const snapshot = serializeRuleForDrawer(div);
      if (!snapshot) return;
      const nowTs = Date.now();
      snapshot.archivedAt = formatDrawerDateShort(nowTs);
      snapshot.archivedAtTs = nowTs;
      div.remove();
      saveOptions();
      refreshAllMultiSelects();
      saveOptionsView();
      chrome.storage.local.get(['archivedRules', 'landingGroups'], (res) => {
        const norm = normalizeAndCleanDrawerList(res && res.archivedRules, 'archive', res && res.landingGroups);
        let nextArchive = [snapshot].concat(norm.items.filter(r => r && r.id !== id));
        if (snapshot.groupId) {
          nextArchive = syncSiblingGroupMetaInDrawerList(nextArchive, {
            groupId: snapshot.groupId,
            groupName: snapshot.groupName,
            groupColor: snapshot.groupColor,
            groupDistMode: snapshot.groupDistMode
          });
        }
        chrome.storage.local.set({ archivedRules: nextArchive }, () => {
          if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
        });
      });
    });
  }

  div.querySelector('.delete-rule-btn').addEventListener('click', () => {
    if (document.documentElement.classList.contains('run-locked')) return;
    playNotificationSound('ui-reset');
    div.classList.remove('is-more-open');
    const id = div.dataset.ruleId;
    const ruleTitle = (div.querySelector('.rule-name') && div.querySelector('.rule-name').value.trim()) || 'Без названия';
    const parentNode = div.parentNode;
    const nextSibling = div.nextSibling;
    const savedSend = id && sendCounts[id] != null ? sendCounts[id] : null;
    const savedParse = id && parseCounts[id] != null ? parseCounts[id] : null;
    const savedMode = id && landingLastMode[id] ? landingLastMode[id] : null;
    const trashedSnapshot = serializeRuleForDrawer(div);
    if (trashedSnapshot) {
      const nowTs = Date.now();
      trashedSnapshot.deletedAt = formatDrawerDateShort(nowTs);
      trashedSnapshot.deletedAtTs = nowTs;
      chrome.storage.local.get(['trashedRules', 'landingGroups'], (res) => {
        const norm = normalizeAndCleanDrawerList(res && res.trashedRules, 'trash', res && res.landingGroups);
        let nextTrash = [trashedSnapshot].concat(norm.items.filter(r => r && r.id !== id));
        if (trashedSnapshot.groupId) {
          nextTrash = syncSiblingGroupMetaInDrawerList(nextTrash, {
            groupId: trashedSnapshot.groupId,
            groupName: trashedSnapshot.groupName,
            groupColor: trashedSnapshot.groupColor,
            groupDistMode: trashedSnapshot.groupDistMode
          });
        }
        chrome.storage.local.set({ trashedRules: nextTrash }, () => {
          if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
        });
      });
    }
    div.remove();
    setSendCount(id, null);
    setParseCount(id, null);
    if (id && landingLastMode[id]) {
      delete landingLastMode[id];
      chrome.storage.local.set({ landingLastMode: Object.assign({}, landingLastMode) });
    }
    saveOptions();
    refreshAllMultiSelects();
    saveOptionsView();
    showUndoDeleteToast(ruleTitle, () => {
      if (!parentNode) return;
      if (nextSibling && nextSibling.parentNode === parentNode) {
        parentNode.insertBefore(div, nextSibling);
      } else {
        parentNode.appendChild(div);
      }
      if (savedSend != null) setSendCount(id, savedSend);
      if (savedParse != null) setParseCount(id, savedParse);
      if (savedMode) {
        landingLastMode[id] = savedMode;
        chrome.storage.local.set({ landingLastMode: Object.assign({}, landingLastMode) });
      }
      if (trashedSnapshot && id) {
        chrome.storage.local.get(['trashedRules'], (res) => {
          const nextTrash = (Array.isArray(res.trashedRules) ? res.trashedRules : []).filter(r => r && r.id !== id);
          chrome.storage.local.set({ trashedRules: nextTrash }, () => {
            if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
          });
        });
      }
      saveOptions();
      refreshAllMultiSelects();
      saveOptionsView();
      layoutRulesMasonry();
    }, id);
  });
  div._pausedCities = Array.isArray(rule && rule.pausedCities)
    ? rule.pausedCities.filter((pc) => pc && (pc.city || pc.norm)).map((pc) => Object.assign({}, pc))
    : [];
  const pausedCitiesBar = div.querySelector('.rule-paused-cities-bar');
  function normCityKeyOpt(val) {
    return String(val || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }
  function removeCityFromRuleTextareas(normTarget) {
    if (!normTarget) return;
    div.querySelectorAll('.set-block textarea.cities').forEach((ta) => {
      const lines = ta.value.split('\n');
      const kept = lines.filter((line) => {
        const trimmed = line.trim();
        if (!trimmed) return false;
        const cleaned = trimmed.replace(/!\d*\s*$/, '').trim();
        const parts = cleaned.split('=').map((p) => normCityKeyOpt(p)).filter(Boolean);
        return !parts.some((p) => p === normTarget);
      });
      const nextVal = kept.join('\n');
      if (nextVal !== ta.value) {
        ta.value = nextVal;
        autoResizeTextarea(ta);
      }
    });
  }
  function renderPausedCitiesBar() {
    const list = Array.isArray(div._pausedCities) ? div._pausedCities : [];
    div.classList.toggle('has-paused-cities', list.length > 0);
    if (!pausedCitiesBar) return;
    if (!list.length) {
      pausedCitiesBar.hidden = true;
      pausedCitiesBar.innerHTML = '';
      return;
    }
    pausedCitiesBar.hidden = false;
    const clearAllHtml = list.length >= 2
      ? '<button type="button" class="rule-paused-clear-all" title="Снять паузу со всех городов (города останутся в списке)">Снять все</button>'
      : '';
    const chipsHtml = list.map((pc, idx) => {
      const label = escLastHtml(pc.city || pc.norm || '');
      const reasonTip = escLastHtml(pc.reason ? `Причина: ${pc.reason}` : 'Город поставлен на паузу');
      return `<span class="paused-city-chip" data-idx="${idx}">` +
        `<span class="paused-city-name" title="${reasonTip}">${label}</span>` +
        `<span class="paused-city-sep"></span>` +
        `<button type="button" class="paused-city-act is-resume" data-idx="${idx}" title="Снять паузу и убрать предупреждение (город останется в списке)">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>` +
        `</button>` +
        `<button type="button" class="paused-city-act is-delete" data-idx="${idx}" title="Удалить город из списка фильтра">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>` +
        `</button>` +
      `</span>`;
    }).join('');
    pausedCitiesBar.innerHTML =
      `<div class="rule-paused-cities-head">` +
        `<span class="rule-paused-cities-title">Города на паузе</span>` +
        clearAllHtml +
      `</div>` +
      `<div class="rule-paused-cities-list">${chipsHtml}</div>`;

    const clearAllBtn = pausedCitiesBar.querySelector('.rule-paused-clear-all');
    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        div._pausedCities = [];
        renderPausedCitiesBar();
        saveOptions();
        layoutRulesMasonry();
      });
    }
    pausedCitiesBar.querySelectorAll('.paused-city-act.is-resume').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.idx);
        if (Number.isInteger(idx) && idx >= 0 && idx < div._pausedCities.length) {
          div._pausedCities.splice(idx, 1);
          renderPausedCitiesBar();
          saveOptions();
          layoutRulesMasonry();
        }
      });
    });
    pausedCitiesBar.querySelectorAll('.paused-city-act.is-delete').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.idx);
        if (Number.isInteger(idx) && idx >= 0 && idx < div._pausedCities.length) {
          const removed = div._pausedCities.splice(idx, 1)[0];
          const normKey = (removed && (removed.norm || normCityKeyOpt(removed.city))) || '';
          removeCityFromRuleTextareas(normKey);
          renderPausedCitiesBar();
          saveOptions();
          layoutRulesMasonry();
        }
      });
    });
  }
  renderPausedCitiesBar();

  const pauseNoteEl = div.querySelector('.rule-pause-note');
  function syncRulePauseState() {
    const reason = div.dataset.autoPausedReason || '';
    const activeChk = div.querySelector('.rule-active');
    const isPaused = !!(reason && activeChk && activeChk.checked);
    div.classList.toggle('auto-paused', isPaused);
    if (pauseNoteEl) {
      pauseNoteEl.textContent = isPaused ? `Фильтр на паузе: ${reason}. Нажмите на тумблер, чтобы включить.` : '';
    }
  }
  syncRulePauseState();
  div.querySelector('.rule-active').addEventListener('change', (e) => {
    if (div.dataset.autoPausedReason && !e.target.checked) {
      // Первый клик по красному тумблеру на паузе сразу снимает паузу и возвращает фильтр в «Вкл»
      e.target.checked = true;
      delete div.dataset.autoPausedReason;
      div.classList.remove('disabled', 'auto-paused');
    } else if (e.target.checked) {
      div.classList.remove('disabled');
      delete div.dataset.autoPausedReason;
    } else {
      div.classList.add('disabled');
      delete div.dataset.autoPausedReason;
    }
    syncRulePauseState();
    paintRuleLimit(div);
    syncAllGroupMasterToggles();
    saveOptions();
  });

  COLOR_PALETTE.forEach(hex => {
    const swatch = document.createElement('div');
    swatch.className = 'color-swatch' + (hex.toLowerCase() === color.toLowerCase() ? ' selected' : '');
    swatch.style.backgroundColor = hex;
    swatch.title = hex;
    swatch.onclick = () => {
      colorGrid.querySelectorAll('.color-swatch').forEach(el => el.classList.remove('selected'));
      swatch.classList.add('selected');
      colorGrid.dataset.color = hex;
      colorGrid.classList.remove('needs-fill');
      paintToggleColor(div);
    };
    colorGrid.appendChild(swatch);
  });

  if (insertAfterNode) insertAfterNode.after(div); else container.appendChild(div);

  if (isDuplicate) {
    nameInput.classList.add('needs-fill'); colorGrid.classList.add('needs-fill');
    setTimeout(() => { nameInput.focus(); div.querySelectorAll('textarea').forEach(ta => autoResizeTextarea(ta)); }, 50);
  }
  paintRuleLimit(div);
  paintToggleColor(div);
  observeMasonryElement(div);
  return div;
}

function paintRuleLimit(ruleDiv) {
  const input = ruleDiv.querySelector('.rule-limit');
  const badge = ruleDiv.querySelector('.rule-limit-badge');
  const sentInput = ruleDiv.querySelector('.rule-sent');
  if (!input || !badge) return;
  const limit = limitNumber(input.value);
  const sent = Number(sendCounts[ruleDiv.dataset.ruleId]) || 0;
  if (sentInput && document.activeElement !== sentInput) sentInput.value = sent > 0 ? String(sent) : '';
  const parsedInput = ruleDiv.querySelector('.rule-parsed');
  const parseLimitInput = ruleDiv.querySelector('.rule-parse-limit');
  const parseRow = ruleDiv.querySelector('.rule-parse-row');
  const parsedNow = Number(parseCounts[ruleDiv.dataset.ruleId]) || 0;
  const pLimit = parseLimitInput ? limitNumber(parseLimitInput.value) : null;
  if (parsedInput && document.activeElement !== parsedInput) parsedInput.value = parsedNow > 0 ? String(parsedNow) : '';
  const parseHit = pLimit != null && pLimit > 0 && parsedNow >= pLimit;
  if (parseRow) parseRow.classList.toggle('parse-limit-hit', parseHit);
  const parseBadge = ruleDiv.querySelector('.rule-parse-badge');
  if (parseBadge) {
    const showParseBadge = !!(isParsingActive || isParsePausedState);
    if (showParseBadge && parseHit) {
      parseBadge.hidden = false;
      parseBadge.textContent = `${parsedNow} / ${pLimit}`;
      parseBadge.classList.add('is-hit');
      parseBadge.title = `Лимит парсинга исчерпан: ${parsedNow} из ${pLimit} · Двойной щелчок — сбросить`;
    } else {
      parseBadge.hidden = true;
      parseBadge.textContent = '';
      parseBadge.classList.remove('is-hit');
      parseBadge.removeAttribute('title');
    }
  }
  const exhausted = limit != null && sent >= limit;
  ruleDiv.classList.toggle('limit-exhausted', exhausted);
  const swLabel = ruleDiv.querySelector('.rule-header .switch');
  const swInput = ruleDiv.querySelector('.rule-active');
  if (swLabel && swInput) {
    if (swInput.checked && ruleDiv.dataset.autoPausedReason) {
      swLabel.title = `На паузе: ${ruleDiv.dataset.autoPausedReason} (нажмите, чтобы включить)`;
    } else if (swInput.checked && exhausted) {
      swLabel.title = 'На паузе по лимиту (нажмите, чтобы выключить полностью)';
    } else if (swInput.checked) {
      swLabel.title = 'Фильтр включён';
    } else {
      swLabel.title = 'Фильтр выключен';
    }
  }
  if (limit == null) {
    const isRuleOn = !!(ruleDiv.querySelector('.rule-active') && ruleDiv.querySelector('.rule-active').checked);
    if (sent > 0 || isRuleOn) {
      badge.hidden = false;
      badge.textContent = String(sent);
      badge.title = sent > 0 ? 'Уже отправлено · Двойной щелчок — сбросить' : 'Отправлено: 0 (без лимита)';
    } else {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('title');
    }
  } else {
    badge.hidden = false;
    badge.textContent = `${sent} / ${limit}`;
    badge.title = 'Двойной щелчок — сбросить счётчик';
  }
  const yellowEl = ruleDiv.querySelector('.rule-limit-yellow');
  if (yellowEl) yellowEl.remove();
  const fcBadge = ruleDiv.querySelector('.rule-forecast-badge');
  if (fcBadge) {
    const rid = ruleDiv.dataset.ruleId || '';
    const fc = dispatchRuleForecast && rid ? dispatchRuleForecast[rid] : null;
    const isDispatchingMode = isAutoDispatchActive || isPauseAutoActive();
    const hasAnyMode = isDispatchingMode || isParsingActive || isParsePausedState || hubModeParse || hubModeAuto;
    if (!isParsingActive && isDispatchingMode) {
      const runSent = Number(dispatchRuleSessionSent && rid ? dispatchRuleSessionSent[rid] : 0) || 0;
      const runIssues = Number(dispatchRuleSessionIssues && rid ? dispatchRuleSessionIssues[rid] : 0) || 0;
      const remCan = fc ? Math.max(0, Number(fc.can) || 0) : 0;
      const remTotal = fc ? Math.max(0, Number(fc.total) || 0) : 0;
      const runTotal = Math.max(runSent + runIssues + remTotal, runSent + runIssues + remCan);
      if ((fc && fc.total > 0) || runSent > 0 || runIssues > 0) {
        fcBadge.hidden = false;
        fcBadge.textContent = `${runSent} | ${remCan}${remCan < runTotal ? ' (' + runTotal + ')' : ''}${runIssues > 0 ? ' · !' + runIssues : ''}`;
        fcBadge.classList.toggle('is-zero', remCan <= 0);
        fcBadge.title = `Отправлено в прогоне: ${runSent}${runIssues > 0 ? ' · Дубли и ошибки: ' + runIssues : ''} · Осталось: ${remCan} · Всего по фильтру: ${runTotal}`;
      } else {
        fcBadge.hidden = true;
        fcBadge.textContent = '';
        fcBadge.classList.remove('is-zero');
        fcBadge.removeAttribute('title');
      }
    } else if (hasAnyMode && fc && fc.total > 0) {
      const runCan = Math.max(0, Number(fc.runCan) || 0);
      const isLiveParseSession = !!(isParsingActive || isParsePausedState);
      fcBadge.hidden = false;
      const headText = isLiveParseSession
        ? (runCan > 0 && runCan === fc.can ? String(fc.can) : (runCan + ' | ' + fc.can))
        : String(fc.can);
      fcBadge.textContent = `${headText}${fc.can < fc.total ? ' (' + fc.total + ')' : ''}`;
      const isCardActive = !!(ruleDiv.querySelector('.rule-active')?.checked);
      fcBadge.classList.toggle('is-zero', fc.can <= 0);
      fcBadge.classList.toggle('is-inactive-preview', forecastIncludeInactive && !isCardActive);
      fcBadge.title = `${!isCardActive && forecastIncludeInactive ? '[Фильтр выключен] · ' : ''}Спарсено сейчас (можно отправить): ${runCan} · Можно отправить за день: ${fc.can} · Всего в таблице за дату: ${fc.total} · Двойной щелчок — скрыть`;
    } else {
      fcBadge.hidden = true;
      fcBadge.textContent = '';
      fcBadge.classList.remove('is-zero');
      fcBadge.removeAttribute('title');
    }
  }
  paintLastPerson(ruleDiv);
}

function colorLuminance(hex) {
  let c = String(hex || '').replace('#', '');
  if (c.length === 3) c = c.split('').map((ch) => ch + ch).join('');
  if (c.length !== 6) return 1;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return 1;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function paintToggleColor(ruleDiv) {
  const btn = ruleDiv.querySelector('.rule-toggle-btn');
  const grid = ruleDiv.querySelector('.color-grid');
  if (!btn || !grid) return;
  const hex = (grid.dataset.color || '').trim();
  const arrow = btn.querySelector('svg');
  if (!hex) {
    btn.style.background = '';
    btn.style.borderColor = '';
    btn.classList.remove('colored');
    if (arrow) arrow.style.color = '';
    return;
  }
  const lum = colorLuminance(hex);
  btn.style.background = hex;
  btn.style.borderColor = lum > 0.9 ? 'rgba(0,0,0,0.15)' : 'transparent';
  btn.classList.add('colored');
  if (arrow) arrow.style.color = lum < 0.55 ? '#ffffff' : '#1a202c';
}

function validateAllRuleCardsUI() {
  const ruleEls = Array.from(document.querySelectorAll('#rules-container .rule'));
  const nameCounts = {};
  ruleEls.forEach(el => {
    const ni = el.querySelector('.rule-name');
    const nm = ni ? String(ni.value || '').trim().toLowerCase() : '';
    if (nm) nameCounts[nm] = (nameCounts[nm] || 0) + 1;
  });
  ruleEls.forEach(el => {
    const ni = el.querySelector('.rule-name');
    if (ni) {
      const nm = String(ni.value || '').trim().toLowerCase();
      const isDup = !!(nm && nameCounts[nm] > 1);
      ni.classList.toggle('is-dup-name', isDup);
      if (isDup) ni.title = 'В списке есть ещё один фильтр с таким же названием — переименуйте, чтобы они не перекрывали друг друга';
      else if (ni.title && ni.title.startsWith('В списке есть ещё один фильтр')) ni.title = '';
    }
    const li = el.querySelector('.rule-link');
    if (li) {
      const lv = String(li.value || '').trim();
      const isBadUrl = !!(lv && !/^https?:\/\/\S+/i.test(lv));
      li.classList.toggle('is-invalid-url', isBadUrl);
      if (isBadUrl) li.title = 'Проверьте ссылку: адрес должен начинаться с https://';
      else if (li.title && li.title.startsWith('Проверьте ссылку:')) li.title = '';
    }
  });
}

function setSendCount(id, value, opts) {
  if (!id) return;
  ensureCountOffsetsFresh();
  const prevShown = Number(sendCounts[id]) || 0;
  const prevOff = Number(sendOffsets[id]) || 0;
  const counts = Object.assign({}, sendCounts);
  if (value == null) {
    delete counts[id];
    delete sendOffsets[id];
  } else {
    counts[id] = value;
    if (!(opts && opts.skipOffset)) {
      const rawBase = (sheetRawSendCounts[id] != null) ? Number(sheetRawSendCounts[id]) : (prevShown - prevOff);
      sendOffsets[id] = Number(value) - rawBase;
    }
  }
  sendCounts = counts;
  chrome.storage.local.set({
    landingSendCounts: counts,
    landingSendOffsets: Object.assign({}, sendOffsets),
    landingCountOffsetsDate: countOffsetsDate
  });
  document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
}

function setParseCount(id, value, opts) {
  if (!id) return;
  ensureCountOffsetsFresh();
  const prevShown = Number(parseCounts[id]) || 0;
  const prevOff = Number(parseOffsets[id]) || 0;
  const counts = Object.assign({}, parseCounts);
  if (value == null) {
    delete counts[id];
    delete parseOffsets[id];
  } else {
    counts[id] = value;
    if (!(opts && opts.skipOffset)) {
      const rawBase = (sheetRawParseCounts[id] != null) ? Number(sheetRawParseCounts[id]) : (prevShown - prevOff);
      parseOffsets[id] = Number(value) - rawBase;
    }
  }
  parseCounts = counts;
  chrome.storage.local.set({
    landingParseCounts: counts,
    landingParseOffsets: Object.assign({}, parseOffsets),
    landingCountOffsetsDate: countOffsetsDate
  });
  document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
}

const GROUP_CHEVRON = '<svg class="grp-ico-open" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path class="grp-folder-shape" d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><polyline class="grp-folder-arrow" points="9 13 12 16 15 13"></polyline></svg><svg class="grp-ico-closed" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path class="grp-folder-shape" d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><polyline class="grp-folder-arrow" points="10.5 11.5 13.5 14.5 10.5 17.5"></polyline></svg>';
const GROUP_GRIP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>';

function sectionRules(cap) {
  const rules = [];
  let node = cap.nextElementSibling;
  while (node && !node.classList.contains('group-caption')) {
    if (node.classList.contains('rule')) rules.push(node);
    node = node.nextElementSibling;
  }
  return rules;
}

function setGroupCollapsed(cap, collapsed) {
  cap.classList.toggle('collapsed', collapsed);
  sectionRules(cap).forEach((rule) => rule.classList.toggle('group-folded', collapsed));
}

function collapseAllGroups() {
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => setGroupCollapsed(cap, true));
}

function syncGroupFold() {
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => {
    const folded = cap.classList.contains('collapsed');
    sectionRules(cap).forEach((rule) => rule.classList.toggle('group-folded', folded));
  });
}

function moveGroupBlock(cap, before) {
  const nodes = [];
  let node = cap.nextElementSibling;
  while (node && !node.classList.contains('group-caption')) {
    nodes.push(node);
    node = node.nextElementSibling;
  }
  if (before && (before === cap || nodes.includes(before))) return;
  const container = cap.parentElement;
  if (before) container.insertBefore(cap, before);
  else container.appendChild(cap);
  let anchor = cap;
  nodes.forEach((item) => {
    anchor.after(item);
    anchor = item;
  });
}

let filterOnlyActive = false;
let filterAttentionOnly = false;

function applyLandingFilter() {
  const panel = document.getElementById('tab-landing');
  const input = document.getElementById('landing-search');
  if (!panel) return;
  const q = ((input && input.value) || '').trim().toLowerCase();
  const searching = panel.classList.contains('search-open') && q.length > 0;
  const anyFiltering = searching || filterOnlyActive || filterAttentionOnly;
  panel.classList.toggle('search-active', searching);
  document.querySelectorAll('#rules-container .rule').forEach((rule) => {
    const name = (rule.querySelector('.rule-name').value || '').trim().toLowerCase();
    const isOn = !!(rule.querySelector('.rule-active') && rule.querySelector('.rule-active').checked);
    const isPausedAuto = !!(rule.dataset.autoPausedReason || (Array.isArray(rule._pausedCities) && rule._pausedCities.length > 0));
    const limVal = limitNumber((rule.querySelector('.rule-limit') || {}).value);
    const sentVal = Number(sendCounts[rule.dataset.ruleId]) || 0;
    const isLimitHit = limVal != null && sentVal >= limVal;
    const destSwitch = rule.querySelector('.rule-dest-switch');
    const destMode = (destSwitch && destSwitch.dataset.mode === 'sheet') ? 'sheet' : 'landing';
    const linkVal = destMode === 'sheet'
      ? ((rule.querySelector('.rule-partner-sheet') || {}).value || '').trim()
      : ((rule.querySelector('.rule-link') || {}).value || '').trim();
    const isMissingUrl = isOn && !linkVal;
    const needsAttention = isPausedAuto || isLimitHit || isMissingUrl;
    const ROLE_SEARCH_ALIASES = {
      cart: 'сборщик тележка',
      car: 'водитель авто автокурьер машина',
      bike: 'вело велокурьер велосипед',
      walker: 'пеший курьер'
    };
    let matchesQuery = !searching || name.includes(q);
    if (searching && !matchesQuery) {
      const cityMatch = Array.from(rule.querySelectorAll('textarea.cities')).some((ta) =>
        (ta.value || '').toLowerCase().includes(q)
      );
      if (cityMatch) {
        matchesQuery = true;
      } else {
        const roleMatch = Array.from(rule.querySelectorAll('.role-cb:checked')).some((cb) => {
          const v = String(cb.value || '').toLowerCase();
          return v.includes(q) || (ROLE_SEARCH_ALIASES[v] || '').includes(q);
        });
        if (roleMatch) matchesQuery = true;
      }
    }
    const hideBySearch = searching && !matchesQuery;
    const hideByActive = filterOnlyActive && !isOn;
    const hideByAttention = filterAttentionOnly && !needsAttention;
    rule.classList.toggle('search-hidden', hideBySearch || hideByActive || hideByAttention);
  });
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => {
    if (!anyFiltering) {
      cap.classList.remove('search-hidden');
      return;
    }
    const any = sectionRules(cap).some((rule) => !rule.classList.contains('search-hidden'));
    cap.classList.toggle('search-hidden', !any);
  });
  const countEl = document.getElementById('landing-search-count');
  if (countEl) {
    const allRules = document.querySelectorAll('#rules-container .rule');
    const totalCount = allRules.length;
    let visibleCount = 0;
    allRules.forEach((r) => { if (!r.classList.contains('search-hidden')) visibleCount += 1; });
    countEl.textContent = `${visibleCount} / ${totalCount}`;
    countEl.hidden = !anyFiltering;
  }
}

function setLandingSearchOpen(open) {
  const panel = document.getElementById('tab-landing');
  const row = document.getElementById('landing-search-row');
  const btn = document.getElementById('landing-search-btn');
  const input = document.getElementById('landing-search');
  if (!panel || !row || !btn) return;
  panel.classList.toggle('search-open', open);
  row.classList.toggle('open', open);
  btn.classList.toggle('find-on', open);
  btn.title = open
    ? 'Закрыть поиск | ЛКМ — закрыть | ПКМ — только включённые | СКМ — требуют внимания'
    : 'Поиск по фильтрам | ЛКМ — поиск | ПКМ — только включённые | СКМ — требуют внимания';
  if (!open && input) input.value = '';
  applyLandingFilter();
  if (open) {
    closeAllLandingPopovers('search');
  }
  if (open && input) {
    suppressSearchScrollClose = true;
    input.focus();
    setTimeout(() => { suppressSearchScrollClose = false; }, 400);
  }
}

function wireGroupDrag(cap) {
  const handle = cap.querySelector('.drag-handle');
  handle.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    collapseAllGroups();
    cap.setAttribute('draggable', 'true');
    const release = () => {
      cap.setAttribute('draggable', 'false');
      document.removeEventListener('mouseup', release);
    };
    document.addEventListener('mouseup', release);
  });
  cap.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    setTimeout(() => cap.classList.add('dragging'), 0);
  });
  cap.addEventListener('dragend', () => {
    cap.classList.remove('dragging');
    cap.setAttribute('draggable', 'false');
    saveOptions();
  });
}

function syncAllGroupMasterToggles() {
  document.querySelectorAll('#rules-container .group-caption').forEach((cap) => {
    const inp = cap.querySelector('.group-master-toggle');
    const sw = cap.querySelector('.group-master-switch');
    if (!inp) return;
    const rulesInGroup = sectionRules(cap);
    let onCnt = 0;
    rulesInGroup.forEach((r) => {
      const box = r.querySelector('.rule-active');
      if (box && box.checked) onCnt += 1;
    });
    const totalCnt = rulesInGroup.length;
    inp.checked = onCnt > 0;
    const isPartial = onCnt > 0 && onCnt < totalCnt;
    const cntPill = cap.querySelector('.group-active-count');
    if (cntPill) {
      cntPill.textContent = `${onCnt}/${totalCnt}`;
      cntPill.hidden = totalCnt === 0;
      cntPill.classList.toggle('has-on', onCnt > 0);
      cntPill.title = `Включено фильтров: ${onCnt} из ${totalCnt}`;
    }
    if (sw) {
      sw.classList.toggle('is-partial', isPartial);
      sw.title = isPartial
        ? `Включена часть фильтров (${onCnt} из ${totalCnt}) · Нажмите, чтобы выключить все`
        : (onCnt > 0 ? 'Все фильтры в группе включены' : 'Все фильтры в группе выключены');
    }
  });
}

const GROUP_COLOR_PALETTE = ['', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#14b8a6', '#64748b'];
const TRASH_TTL_MS = 10 * 24 * 60 * 60 * 1000;

function formatDrawerDateShort(ts) {
  const d = new Date(Number(ts) || Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function readGroupMetaFromCaption(cap) {
  if (!cap || cap.classList.contains('is-sink')) return null;
  const groupId = cap.dataset.groupId || '';
  const nameInput = cap.querySelector('.group-name-input');
  const titleSpan = cap.querySelector('.group-title');
  const groupName = (nameInput && nameInput.value.trim()) || (titleSpan && titleSpan.textContent.trim()) || 'Группа';
  const groupColor = cap.dataset.groupColor || '';
  const groupDistMode = cap.dataset.distMode === 'balanced' ? 'balanced' : 'order';
  return { groupId, groupName, groupColor, groupDistMode };
}

function serializeRuleForDrawer(ruleEl) {
  const stored = serializeRuleElement(ruleEl);
  if (!stored) return null;
  let prev = ruleEl.previousElementSibling;
  let cap = null;
  while (prev) {
    if (prev.classList.contains('group-caption')) {
      cap = prev;
      break;
    }
    prev = prev.previousElementSibling;
  }
  const meta = readGroupMetaFromCaption(cap);
  if (meta && meta.groupId) {
    stored.groupId = meta.groupId;
    stored.groupName = meta.groupName;
    stored.groupColor = meta.groupColor;
    stored.groupDistMode = meta.groupDistMode;
  } else {
    delete stored.groupId;
    delete stored.groupName;
    delete stored.groupColor;
    delete stored.groupDistMode;
  }
  return stored;
}

function syncSiblingGroupMetaInDrawerList(list, groupMeta) {
  if (!Array.isArray(list) || !groupMeta) return Array.isArray(list) ? list : [];
  const targetId = String(groupMeta.groupId || '').trim();
  const targetNameLow = String(groupMeta.groupName || '').trim().toLowerCase();
  return list.map((it) => {
    if (!it || typeof it !== 'object') return it;
    const sameId = targetId && it.groupId === targetId;
    const sameName = !targetId && targetNameLow && String(it.groupName || '').trim().toLowerCase() === targetNameLow;
    if (!sameId && !sameName) return it;
    return Object.assign({}, it, {
      groupId: targetId || it.groupId || '',
      groupName: groupMeta.groupName || it.groupName || 'Группа',
      groupColor: groupMeta.groupColor !== undefined ? groupMeta.groupColor : (it.groupColor || ''),
      groupDistMode: groupMeta.groupDistMode === 'balanced' ? 'balanced' : 'order'
    });
  });
}

function normalizeAndCleanDrawerList(rawList, mode, knownGroups) {
  const arr = Array.isArray(rawList) ? rawList : [];
  const isTrash = mode === 'trash';
  const now = Date.now();
  let changed = false;

  const groupLookup = new Map();
  if (Array.isArray(knownGroups)) {
    knownGroups.forEach((g) => {
      if (!g || !g.id || g.id === SINK_GROUP_ID) return;
      groupLookup.set(g.id, {
        groupId: g.id,
        groupName: (g.name || '').trim() || 'Группа',
        groupColor: g.color || '',
        groupDistMode: g.distributionMode === 'balanced' ? 'balanced' : 'order'
      });
    });
  }
  document.querySelectorAll('#rules-container .group-caption:not(.is-sink)').forEach((cap) => {
    const m = readGroupMetaFromCaption(cap);
    if (m && m.groupId) groupLookup.set(m.groupId, m);
  });

  const unpacked = [];
  arr.forEach((item) => {
    if (!item || typeof item !== 'object') {
      changed = true;
      return;
    }
    if (item.kind === 'group') {
      changed = true;
      const gRules = Array.isArray(item.rules) ? item.rules : [];
      const gId = item.groupId || item.id || '';
      const gName = String(item.name || '').trim() || 'Группа';
      const gColor = item.color || '';
      const gDist = item.distributionMode === 'balanced' ? 'balanced' : 'order';
      gRules.forEach((r) => {
        if (!r || typeof r !== 'object') return;
        const copy = Object.assign({}, r);
        delete copy.kind;
        copy.groupId = gId;
        copy.groupName = gName;
        copy.groupColor = gColor;
        copy.groupDistMode = gDist;
        if (!copy.archivedAt && item.archivedAt) copy.archivedAt = item.archivedAt;
        if (!copy.archivedAtTs && item.archivedAtTs) copy.archivedAtTs = Number(item.archivedAtTs);
        if (!copy.deletedAt && item.deletedAt) copy.deletedAt = item.deletedAt;
        if (!copy.deletedAtTs && item.deletedAtTs) copy.deletedAtTs = Number(item.deletedAtTs);
        if (item.fromArchive) copy.fromArchive = true;
        unpacked.push(copy);
      });
      return;
    }
    const copy = Object.assign({}, item);
    if (copy.groupId === SINK_GROUP_ID) {
      delete copy.groupId;
      delete copy.groupName;
      delete copy.groupColor;
      delete copy.groupDistMode;
      changed = true;
    } else if (copy.groupId && !copy.groupName) {
      const known = groupLookup.get(copy.groupId);
      if (known) {
        copy.groupName = known.groupName;
        copy.groupColor = known.groupColor;
        copy.groupDistMode = known.groupDistMode;
        changed = true;
      }
    }
    unpacked.push(copy);
  });

  const seenIds = new Set();
  const out = [];
  unpacked.forEach((it) => {
    if (!it.id) {
      it.id = newItemId();
      changed = true;
    }
    if (seenIds.has(it.id)) {
      changed = true;
      return;
    }
    seenIds.add(it.id);
    if (isTrash) {
      const ts = Number(it.deletedAtTs);
      if (!Number.isFinite(ts) || ts <= 0) {
        it.deletedAtTs = now;
        changed = true;
      } else if ((now - ts) > TRASH_TTL_MS) {
        changed = true;
        return;
      }
    } else {
      const ts = Number(it.archivedAtTs);
      if (!Number.isFinite(ts) || ts <= 0) {
        it.archivedAtTs = now;
        changed = true;
      }
    }
    out.push(it);
  });

  return { items: out, changed };
}

function applyGroupColorToDrawerEl(el, color) {
  if (!el) return;
  const c = String(color || '').trim();
  if (c) {
    const lum = typeof colorLuminance === 'function' ? colorLuminance(c) : 0.4;
    el.style.setProperty('--grp-accent', c);
    el.style.setProperty('--grp-arrow', lum < 0.55 ? '#ffffff' : '#1a202c');
    el.classList.add('has-group-color');
  } else {
    el.style.removeProperty('--grp-accent');
    el.style.removeProperty('--grp-arrow');
    el.classList.remove('has-group-color');
  }
}

function applyGroupColorToCaption(cap, color) {
  if (!cap || cap.classList.contains('is-sink')) return;
  const c = String(color || '').trim();
  cap.dataset.groupColor = c;
  if (c) {
    const lum = colorLuminance(c);
    cap.style.setProperty('--grp-accent', c);
    cap.style.setProperty('--grp-arrow', lum < 0.55 ? '#ffffff' : '#1a202c');
    cap.classList.add('has-group-color');
  } else {
    cap.style.removeProperty('--grp-accent');
    cap.style.removeProperty('--grp-arrow');
    cap.classList.remove('has-group-color');
  }
}

function createGroupCaption(group) {
  const sink = !!group.sink;
  const cap = document.createElement('div');
  cap.className = 'group-caption' + (sink ? ' is-sink' : '');
  cap.dataset.groupId = sink ? SINK_GROUP_ID : group.id;
  const title = sink ? 'БЕЗ ГРУППЫ' : ((group.name || '').trim() || 'Группа');
  if (!sink && group && group.color) applyGroupColorToCaption(cap, group.color);

  const face = document.createElement('div');
  face.className = 'group-face';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'group-toggle';
  toggle.title = 'Клик — свернуть/развернуть группу | Двойной клик — все фильтры внутри';
  toggle.innerHTML = GROUP_CHEVRON;
  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'group-title-btn';
  const titleEl = document.createElement('span');
  titleEl.className = 'group-title';
  titleEl.textContent = title;
  titleBtn.appendChild(titleEl);
  const cntPill = document.createElement('span');
  cntPill.className = 'group-active-count';
  cntPill.hidden = true;
  titleBtn.appendChild(cntPill);
  const DIST_ORDER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>';
  const DIST_BALANCED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>';
  const initDistMode = (group && group.distributionMode === 'balanced') ? 'balanced' : 'order';
  cap.dataset.distMode = initDistMode;

  const groupDistBtn = document.createElement('button');
  groupDistBtn.type = 'button';
  groupDistBtn.className = 'group-dist-btn' + (initDistMode === 'balanced' ? ' is-balanced' : '');
  let groupMoreBtn = null;
  const paintDistBtn = () => {
    const bal = cap.dataset.distMode === 'balanced';
    groupDistBtn.classList.toggle('is-balanced', bal);
    if (groupMoreBtn) groupMoreBtn.classList.toggle('has-balanced', bal);
    groupDistBtn.innerHTML = bal ? DIST_BALANCED_SVG : DIST_ORDER_SVG;
    groupDistBtn.title = bal
      ? 'Распределение в группе: Равномерно (пропорционально % лимита) · Нажмите, чтобы переключить на «По порядку»'
      : 'Распределение в группе: По порядку (сверху вниз) · Нажмите, чтобы переключить на «Равномерно»';
  };
  paintDistBtn();
  groupDistBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (document.documentElement.classList.contains('run-locked')) return;
    cap.dataset.distMode = cap.dataset.distMode === 'balanced' ? 'order' : 'balanced';
    paintDistBtn();
    saveOptions();
  });
  const groupSwitch = document.createElement('label');
  groupSwitch.className = 'switch group-master-switch';
  groupSwitch.title = sink ? 'Включить/Выключить все фильтры без группы' : 'Включить/Выключить все фильтры в группе';
  groupSwitch.innerHTML = '<input type="checkbox" class="group-master-toggle"><span class="slider"></span>';
  groupSwitch.addEventListener('click', (e) => e.stopPropagation());
  const gInp = groupSwitch.querySelector('.group-master-toggle');
  gInp.addEventListener('change', (e) => {
    e.stopPropagation();
    if (document.documentElement.classList.contains('run-locked')) return;
    const targetChecked = !!gInp.checked;
    sectionRules(cap).forEach((ruleEl) => {
      const box = ruleEl.querySelector('.rule-active');
      if (box) box.checked = targetChecked;
      ruleEl.classList.toggle('disabled', !targetChecked);
    });
    saveOptions();
  });
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'drag-handle';
  handle.title = 'Переместить группу';
  handle.innerHTML = GROUP_GRIP;

  const ADD_RULE_PLUS_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
  const ARCHIVE_BOX_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="5" rx="1"></rect><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"></path><path d="M10 13h4"></path></svg>';
  const TRASH_BIN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>';

  const MORE_DOTS_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

  const buildGroupActionBtns = (includeAddAndDist, sinkOnly) => {
    const actions = document.createElement('div');
    actions.className = 'group-actions';
    if (includeAddAndDist) {
      const gAdd = document.createElement('button');
      gAdd.type = 'button';
      gAdd.className = 'group-add-rule-btn';
      gAdd.title = sinkOnly ? 'Добавить фильтр в «БЕЗ ГРУППЫ»' : 'Добавить фильтр в эту группу';
      gAdd.setAttribute('aria-label', gAdd.title);
      gAdd.innerHTML = ADD_RULE_PLUS_SVG;
      gAdd.addEventListener('click', (e) => {
        e.stopPropagation();
        if (document.documentElement.classList.contains('run-locked')) return;
        if (cap.classList.contains('collapsed')) setGroupCollapsed(cap, false);
        const existingInGroup = sectionRules(cap);
        const anchorAfter = existingInGroup.length ? existingInGroup[existingInGroup.length - 1] : cap;
        const newRuleEl = addRuleDOM();
        if (newRuleEl && anchorAfter && anchorAfter.parentNode) {
          anchorAfter.parentNode.insertBefore(newRuleEl, anchorAfter.nextSibling);
          newRuleEl.classList.remove('collapsed', 'group-folded');
          newRuleEl.querySelectorAll('textarea').forEach((ta) => autoResizeTextarea(ta));
          saveOptions();
          saveOptionsView();
          layoutRulesMasonry();
          requestAnimationFrame(() => {
            newRuleEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            const ni = newRuleEl.querySelector('.rule-name');
            if (ni) ni.focus();
          });
        }
      });
      actions.appendChild(gAdd);
      if (sinkOnly) {
        if (groupDistBtn) actions.appendChild(groupDistBtn);
        return actions;
      }
    }
    const gArch = document.createElement('button');
    gArch.type = 'button';
    gArch.className = 'group-archive-btn';
    gArch.title = 'В архив целиком (вместе с фильтрами группы)';
    gArch.setAttribute('aria-label', 'В архив целиком');
    gArch.innerHTML = ARCHIVE_BOX_SVG;
    gArch.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      cap.classList.remove('is-more-open');
      archiveGroupCaption(cap);
    });
    const gDel = document.createElement('button');
    gDel.type = 'button';
    gDel.className = 'group-delete-btn';
    gDel.title = 'Удалить группу (фильтры останутся в «БЕЗ ГРУППЫ»)';
    gDel.setAttribute('aria-label', 'Удалить группу');
    gDel.innerHTML = TRASH_BIN_SVG;
    gDel.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      triggerTwoClickConfirm(gDel, () => {
        if (document.documentElement.classList.contains('run-locked')) return;
        cap.classList.remove('is-more-open');
        deleteGroupCaption(cap);
      }, { confirmTitle: 'Нажмите ещё раз, чтобы удалить группу' });
    });
    if (includeAddAndDist) {
      const moreWrap = document.createElement('div');
      moreWrap.className = 'hr-more-wrap';
      const moreTray = document.createElement('div');
      moreTray.className = 'hr-more-tray';
      if (groupDistBtn) moreTray.appendChild(groupDistBtn);
      moreTray.append(gArch, gDel);
      groupMoreBtn = document.createElement('button');
      groupMoreBtn.type = 'button';
      groupMoreBtn.className = 'hr-more-btn' + (cap.dataset.distMode === 'balanced' ? ' has-balanced' : '');
      groupMoreBtn.title = 'Ещё действия (распределение, в архив, удалить)';
      groupMoreBtn.setAttribute('aria-label', 'Ещё действия');
      groupMoreBtn.innerHTML = MORE_DOTS_SVG;
      groupMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (document.documentElement.classList.contains('run-locked')) return;
        const willOpen = !cap.classList.contains('is-more-open');
        closeAllMoreTrays(cap);
        cap.classList.toggle('is-more-open', willOpen);
      });
      moreWrap.append(moreTray, groupMoreBtn);
      actions.appendChild(moreWrap);
      return actions;
    }
    actions.append(gArch, gDel);
    return actions;
  };

  if (sink) face.append(toggle, titleBtn, buildGroupActionBtns(true, true), groupSwitch, handle);
  else face.append(toggle, titleBtn, buildGroupActionBtns(true, false), groupSwitch, handle);
  cap.appendChild(face);
  let groupToggleTimer = null;
  const toggleAllRulesInGroup = () => {
    const rulesInGroup = sectionRules(cap);
    if (!rulesInGroup.length) return;
    if (cap.classList.contains('collapsed')) setGroupCollapsed(cap, false);
    const anyExpanded = rulesInGroup.some((r) => !r.classList.contains('collapsed'));
    rulesInGroup.forEach((r) => {
      r.classList.toggle('collapsed', anyExpanded);
      if (!anyExpanded) {
        r.querySelectorAll('textarea.cities').forEach((ta) => autoResizeTextarea(ta));
      }
    });
    saveOptionsView();
    layoutRulesMasonry();
  };
  const bindGroupToggleClicks = (btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail >= 2) {
        clearTimeout(groupToggleTimer);
        groupToggleTimer = null;
        return;
      }
      clearTimeout(groupToggleTimer);
      groupToggleTimer = setTimeout(() => {
        groupToggleTimer = null;
        setGroupCollapsed(cap, !cap.classList.contains('collapsed'));
        layoutRulesMasonry();
      }, 180);
    });
    btn.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      e.preventDefault();
      clearTimeout(groupToggleTimer);
      groupToggleTimer = null;
      toggleAllRulesInGroup();
    });
  };
  bindGroupToggleClicks(toggle);
  wireGroupDrag(cap);
  observeMasonryElement(cap);
  if (sink) return cap;

  const edit = document.createElement('div');
  edit.className = 'group-edit';
  const editRow = document.createElement('div');
  editRow.className = 'group-edit-row';
  const editToggle = document.createElement('button');
  editToggle.type = 'button';
  editToggle.className = 'group-toggle';
  editToggle.title = 'Клик — свернуть/развернуть группу | Двойной клик — все фильтры внутри';
  editToggle.innerHTML = GROUP_CHEVRON;
  bindGroupToggleClicks(editToggle);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'group-name-input';
  input.maxLength = 80;
  input.autocomplete = 'off';
  input.value = title;
  const saveGroupBtn = document.createElement('button');
  saveGroupBtn.type = 'button';
  saveGroupBtn.className = 'group-save-btn';
  saveGroupBtn.title = 'Сохранить название группы';
  saveGroupBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>';
  const editHandle = document.createElement('button');
  editHandle.type = 'button';
  editHandle.className = 'drag-handle';
  editHandle.title = 'Переместить группу';
  editHandle.innerHTML = GROUP_GRIP;
  editRow.append(editToggle, input, saveGroupBtn, buildGroupActionBtns(false), editHandle);

  const colorRow = document.createElement('div');
  colorRow.className = 'group-color-row';
  const colorLabel = document.createElement('span');
  colorLabel.className = 'group-color-label';
  colorLabel.textContent = 'Цвет:';
  colorRow.appendChild(colorLabel);
  const syncColorDots = () => {
    const cur = cap.dataset.groupColor || '';
    colorRow.querySelectorAll('.group-color-dot').forEach((d) => {
      d.classList.toggle('selected', (d.dataset.color || '') === cur);
    });
  };
  GROUP_COLOR_PALETTE.forEach((hex) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'group-color-dot' + (!hex ? ' is-none' : '');
    dot.dataset.color = hex;
    if (hex) dot.style.backgroundColor = hex;
    dot.title = hex ? 'Выбрать цвет группы' : 'Без цвета';
    dot.setAttribute('aria-label', dot.title);
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      applyGroupColorToCaption(cap, hex);
      syncColorDots();
      saveOptions();
    });
    colorRow.appendChild(dot);
  });
  syncColorDots();

  edit.append(editRow, colorRow);
  cap.appendChild(edit);
  saveGroupBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (document.documentElement.classList.contains('run-locked')) return;
    const nextName = input.value.trim() || cap.dataset.groupName || 'Группа';
    cap.dataset.groupName = nextName;
    titleEl.textContent = nextName;
    cap.classList.remove('editing');
    saveOptions();
  });

  titleBtn.addEventListener('click', () => {
    if (document.documentElement.classList.contains('run-locked')) return;
    cap.classList.toggle('editing');
    if (cap.classList.contains('editing')) {
      syncColorDots();
      input.focus();
      input.select();
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveGroupBtn.click();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      cap.classList.remove('editing');
    }
  });
  input.addEventListener('input', () => {
    titleEl.textContent = input.value;
  });
  input.addEventListener('change', () => {
    const name = input.value.trim() || 'Группа';
    input.value = name;
    titleEl.textContent = name;
    saveOptions();
  });
  return cap;
}

function closeAllMoreTrays(exceptEl) {
  document.querySelectorAll('#rules-container .is-more-open').forEach((el) => {
    if (el !== exceptEl) {
      if (armedConfirmBtn && el.contains(armedConfirmBtn)) disarmConfirmBtn(armedConfirmBtn);
      el.classList.remove('is-more-open');
    }
  });
}

function archiveGroupCaption(cap) {
  if (document.documentElement.classList.contains('run-locked')) return;
  if (!cap || cap.classList.contains('is-sink')) return;
  const meta = readGroupMetaFromCaption(cap);
  const groupId = (meta && meta.groupId) || newItemId();
  const groupName = (meta && meta.groupName) || 'Группа';
  const groupColor = (meta && meta.groupColor) || '';
  const groupDistMode = (meta && meta.groupDistMode) || 'order';
  const ruleEls = sectionRules(cap);
  const nowTs = Date.now();
  const archivedAtStr = formatDrawerDateShort(nowTs);
  const rulesSnap = ruleEls.map((el) => {
    const s = serializeRuleElement(el);
    if (!s) return null;
    s.groupId = groupId;
    s.groupName = groupName;
    s.groupColor = groupColor;
    s.groupDistMode = groupDistMode;
    s.archivedAt = archivedAtStr;
    s.archivedAtTs = nowTs;
    return s;
  }).filter(Boolean);
  const movingIds = new Set(rulesSnap.map(r => r.id));

  ruleEls.forEach((el) => el.remove());
  cap.remove();
  saveOptions();
  refreshAllMultiSelects();
  saveOptionsView();
  chrome.storage.local.get(['archivedRules', 'landingGroups'], (res) => {
    const norm = normalizeAndCleanDrawerList(res && res.archivedRules, 'archive', res && res.landingGroups);
    let nextArchive = syncSiblingGroupMetaInDrawerList(norm.items, {
      groupId,
      groupName,
      groupColor,
      groupDistMode
    });
    if (rulesSnap.length > 0) {
      nextArchive = rulesSnap.concat(nextArchive.filter(x => x && !movingIds.has(x.id)));
    }
    chrome.storage.local.set({ archivedRules: nextArchive }, () => {
      if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
    });
  });
}

function ensureSink() {
  const container = document.getElementById('rules-container');
  let sink = container.querySelector('.group-caption.is-sink');
  if (!sink) {
    sink = createGroupCaption({ sink: true });
    container.appendChild(sink);
  }
  return sink;
}

function deleteGroupCaption(cap) {
  if (document.documentElement.classList.contains('run-locked')) return;
  const meta = readGroupMetaFromCaption(cap);
  const sink = ensureSink();
  const moving = sectionRules(cap);
  let anchor = sink;
  let next = sink.nextElementSibling;
  while (next && next.classList.contains('rule')) {
    anchor = next;
    next = next.nextElementSibling;
  }
  moving.forEach((el) => {
    anchor.after(el);
    anchor = el;
  });
  cap.remove();
  syncGroupFold();
  saveOptions();
  if (meta && meta.groupId) {
    chrome.storage.local.get(['trashedRules', 'landingGroups'], (res) => {
      const norm = normalizeAndCleanDrawerList(res && res.trashedRules, 'trash', res && res.landingGroups);
      if (!norm.items.some(x => x && x.groupId === meta.groupId)) return;
      const synced = syncSiblingGroupMetaInDrawerList(norm.items, meta);
      chrome.storage.local.set({ trashedRules: synced }, () => {
        if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
      });
    });
  }
}

function addGroup() {
  const container = document.getElementById('rules-container');
  const cap = createGroupCaption({ id: newItemId(), name: 'Группа' });
  const sink = ensureSink();
  container.insertBefore(cap, sink);
  cap.classList.add('editing');
  saveOptions();
  const input = cap.querySelector('.group-name-input');
  if (input) {
    input.focus();
    input.select();
  }
}

function insertRuleAfterGroupTail(rule, caption) {
  let last = caption;
  let next = caption.nextElementSibling;
  while (next && next.classList.contains('rule')) {
    last = next;
    next = next.nextElementSibling;
  }
  addRuleDOM(rule, last);
}

function serializeRuleElement(el) {
  if (!el || !el.classList || !el.classList.contains('rule')) return null;
  let currentGroupId = '';
  let prev = el.previousElementSibling;
  while (prev) {
    if (prev.classList.contains('group-caption')) {
      currentGroupId = prev.classList.contains('is-sink') ? '' : (prev.dataset.groupId || '');
      break;
    }
    prev = prev.previousElementSibling;
  }
  const nameInput = el.querySelector('.rule-name');
  const name = (nameInput && nameInput.value.trim()) || 'Без названия';
  const activeEl = el.querySelector('.rule-active');
  const isActive = activeEl ? !!activeEl.checked : true;
  const destSwitch = el.querySelector('.rule-dest-switch');
  const targetType = (destSwitch && destSwitch.dataset.mode === 'sheet') ? 'sheet' : 'landing';
  const landingLink = (el.querySelector('.rule-link') && el.querySelector('.rule-link').value.trim()) || '';
  const partnerSheetUrl = (el.querySelector('.rule-partner-sheet') && el.querySelector('.rule-partner-sheet').value.trim()) || '';
  const link = targetType === 'sheet' ? partnerSheetUrl : landingLink;
  const strictFioToggle = el.querySelector('.rule-strict-fio-toggle');
  const strictNameCheck = strictFioToggle ? !!strictFioToggle.checked : true;
  const focusBtnEl = el.querySelector('.rule-focus-btn');
  const focusWindow = focusBtnEl ? focusBtnEl.classList.contains('is-on') : false;
  const sets = readSets(el);
  const primary = sets[0] || { roles: [], genders: [], cities: [], texts: [] };
  const color = (el.querySelector('.color-grid') && el.querySelector('.color-grid').dataset.color) || '';
  const ignoredFilters = el._ignoreMs ? el._ignoreMs.getSelected() : [];
  const sendLimit = limitNumber((el.querySelector('.rule-limit') || {}).value);
  const parseLimit = limitNumber((el.querySelector('.rule-parse-limit') || {}).value);
  const rateLimit = limitNumber((el.querySelector('.rule-rate-limit') || {}).value);
  const stored = {
    id: el.dataset.ruleId || newItemId(),
    name,
    isActive,
    targetType,
    link,
    landingLink,
    partnerSheetUrl,
    strictNameCheck,
    focusWindow,
    cities: primary.cities,
    texts: primary.texts,
    roles: primary.roles,
    genders: primary.genders,
    sets,
    color,
    ignoredFilters
  };
  if (currentGroupId) stored.groupId = currentGroupId;
  if (sendLimit != null) stored.sendLimit = sendLimit;
  if (parseLimit != null && parseLimit > 0) stored.parseLimit = parseLimit;
  if (rateLimit != null && rateLimit > 0) stored.rateLimit = rateLimit;
  if (el.dataset.autoPausedReason && stored.isActive) stored.autoPausedReason = el.dataset.autoPausedReason;
  if (Array.isArray(el._pausedCities) && el._pausedCities.length) stored.pausedCities = el._pausedCities;
  return stored;
}

function saveOptions() {
  if (!rulesLoaded) return;
  const rules = [];
  const groups = [];
  let currentGroupId = '';
  let ruleIndex = 0;
  const container = document.getElementById('rules-container');
  [...container.children].forEach((el) => {
    if (el.classList.contains('group-caption')) {
      if (el.classList.contains('is-sink')) {
        currentGroupId = '';
        const sinkObj = { id: SINK_GROUP_ID };
        if (el.dataset.distMode === 'balanced') sinkObj.distributionMode = 'balanced';
        groups.push(sinkObj);
        return;
      }
      currentGroupId = el.dataset.groupId;
      const nameInput = el.querySelector('.group-name-input');
      const name = (nameInput && nameInput.value.trim()) || 'Группа';
      const distMode = el.dataset.distMode === 'balanced' ? 'balanced' : 'order';
      const gObj = { id: currentGroupId, name };
      if (distMode === 'balanced') gObj.distributionMode = 'balanced';
      if (el.dataset.groupColor) gObj.color = el.dataset.groupColor;
      groups.push(gObj);
      return;
    }
    if (!el.classList.contains('rule')) return;
    ruleIndex += 1;
    let name = el.querySelector('.rule-name').value.trim();
    if (!name) name = `Фильтр ${ruleIndex}`;
    let isActive = el.querySelector('.rule-active').checked;
    const destSwitch = el.querySelector('.rule-dest-switch');
    const targetType = (destSwitch && destSwitch.dataset.mode === 'sheet') ? 'sheet' : 'landing';
    const landingLink = (el.querySelector('.rule-link') && el.querySelector('.rule-link').value.trim()) || '';
    const partnerSheetUrl = (el.querySelector('.rule-partner-sheet') && el.querySelector('.rule-partner-sheet').value.trim()) || '';
    const link = targetType === 'sheet' ? partnerSheetUrl : landingLink;
    const strictFioToggle = el.querySelector('.rule-strict-fio-toggle');
    const strictNameCheck = strictFioToggle ? !!strictFioToggle.checked : true;
    const focusBtnEl = el.querySelector('.rule-focus-btn');
    const focusWindow = focusBtnEl ? focusBtnEl.classList.contains('is-on') : false;

    const sets = readSets(el, true);
    const primary = sets[0] || { roles: [], genders: [], cities: [], texts: [] };
    const cities = primary.cities;
    const texts = primary.texts;
    const roles = primary.roles;
    const genders = primary.genders;
    const color = el.querySelector('.color-grid').dataset.color || '';
    const ignoredFilters = el._ignoreMs ? el._ignoreMs.getSelected() : [];
    const sendLimit = limitNumber(el.querySelector('.rule-limit').value);
    const parseLimit = limitNumber((el.querySelector('.rule-parse-limit') || {}).value);
    const rateLimit = limitNumber((el.querySelector('.rule-rate-limit') || {}).value);
    const sentNow = Number(sendCounts[el.dataset.ruleId]) || 0;
    el.classList.toggle('limit-exhausted', sendLimit != null && sentNow >= sendLimit);

    const rawTypedName = (el.querySelector('.rule-name').value || '').trim();
    const hasSet = sets.some((set) => set.roles.length || set.genders.length || set.cities.length || set.texts.length);
    if (hasSet || link || landingLink || partnerSheetUrl || rawTypedName) {
      const stored = {
        id: el.dataset.ruleId,
        name,
        isActive,
        targetType,
        link,
        landingLink,
        partnerSheetUrl,
        strictNameCheck,
        focusWindow,
        cities,
        texts,
        roles,
        genders,
        sets,
        color,
        ignoredFilters
      };
      if (currentGroupId) stored.groupId = currentGroupId;
      if (sendLimit != null) stored.sendLimit = sendLimit;
      if (parseLimit != null && parseLimit > 0) stored.parseLimit = parseLimit;
      if (rateLimit != null && rateLimit > 0) stored.rateLimit = rateLimit;
      if (el.dataset.autoPausedReason && stored.isActive) stored.autoPausedReason = el.dataset.autoPausedReason;
      if (Array.isArray(el._pausedCities) && el._pausedCities.length) stored.pausedCities = el._pausedCities;
      rules.push(stored);
    }
  });
  document.querySelectorAll('#rules-container .rule.is-dirty').forEach((r) => r.classList.remove('is-dirty'));
  lastLocalRulesSaveAt = Date.now();
  chrome.storage.local.set({ highlightRules: rules, landingGroups: groups }, () => {
    if (chrome.runtime && chrome.runtime.lastError) {
      const note = document.getElementById('landing-parse-note');
      if (note) {
        note.textContent = 'Ошибка сохранения фильтров: ' + (chrome.runtime.lastError.message || 'память переполнена');
        note.classList.add('open', 'tone-err');
      }
      return;
    }
    enforceExhaustedRules();
  });
  setBackupDirty(true);
  applyLandingFilter();
  syncAllGroupMasterToggles();
  layoutRulesMasonry();
}

function ruleLimitHit(rule, counts) {
  if (!rule || rule.sendLimit == null || rule.sendLimit === '') return false;
  const limit = Number(rule.sendLimit);
  if (!Number.isFinite(limit) || limit < 0) return false;
  return (Number((counts || {})[rule.id]) || 0) >= limit;
}

function applyExhaustedSwitches() {
  document.querySelectorAll('#rules-container .rule').forEach((el) => {
    paintRuleLimit(el);
  });
}

function enforceExhaustedRules() {
  applyExhaustedSwitches();
  applyLandingFilter();
  syncAllGroupMasterToggles();
}


let panelMinResizeTimer = null;
let panelMinResizeBound = false;

function enforcePanelMinBoundsNow() {
  if (IS_TABLET_MODE || location.search.indexOf('panel=1') === -1) return;
  if (!chrome.windows || typeof chrome.windows.getCurrent !== 'function') return;
  chrome.windows.getCurrent((win) => {
    if (chrome.runtime.lastError || !win || !win.id) return;
    if (win.state === 'maximized' || win.state === 'fullscreen') {
      chrome.storage.local.get(['optionsPanelBounds'], (st) => {
        const prev = (st && st.optionsPanelBounds && typeof st.optionsPanelBounds === 'object') ? st.optionsPanelBounds : {};
        chrome.storage.local.set({ optionsPanelBounds: Object.assign({}, prev, { state: win.state }) });
      });
      return;
    }
    if (win.state !== 'normal') return;
    const chromeW = Math.max(0, Math.min(48, (Number(win.width) || 0) - window.innerWidth));
    const chromeH = Math.max(0, Math.min(96, (Number(win.height) || 0) - window.innerHeight));
    const minW = 480 + chromeW;
    const minH = 560 + chromeH;
    const curW = Number(win.width) || minW;
    const curH = Number(win.height) || minH;
    const targetW = Math.max(minW, curW);
    const targetH = Math.max(minH, curH);
    const bounds = { width: targetW, height: targetH, state: 'normal' };
    if (typeof win.left === 'number' && Number.isFinite(win.left)) bounds.left = Math.round(win.left);
    if (typeof win.top === 'number' && Number.isFinite(win.top)) bounds.top = Math.round(win.top);
    chrome.storage.local.set({ optionsPanelHeight: targetH, optionsPanelBounds: bounds });
    if (curW < minW || curH < minH) {
      chrome.windows.update(win.id, { width: targetW, height: targetH }, () => void chrome.runtime.lastError);
    }
  });
}

function lockOptionsPanelSize() {
  if (IS_TABLET_MODE || location.search.indexOf('panel=1') === -1) return;
  if (!window.innerWidth || !window.innerHeight) return;
  if (!chrome.windows || typeof chrome.windows.getCurrent !== 'function') return;
  if (!panelMinResizeBound) {
    panelMinResizeBound = true;
    window.addEventListener('resize', () => {
      clearTimeout(panelMinResizeTimer);
      panelMinResizeTimer = setTimeout(enforcePanelMinBoundsNow, 120);
    });
  }
  enforcePanelMinBoundsNow();
  chrome.windows.getCurrent((win) => {
    if (chrome.runtime.lastError || !win) return;
    const chromeW = Math.max(0, Math.min(48, (Number(win.width) || 0) - window.innerWidth));
    const chromeH = Math.max(0, Math.min(96, (Number(win.height) || 0) - window.innerHeight));
    chrome.runtime.sendMessage({
      action: 'lockOptionsPanel',
      minWidth: 480 + chromeW,
      minHeight: 560 + chromeH
    }, () => void chrome.runtime.lastError);
  });
}

function openOptionsInTab() {
  const tabUrl = chrome.runtime.getURL('options.html?tab=1');
  const inTab = location.search.indexOf('tab=1') !== -1;
  chrome.tabs.query({}, (tabs) => {
    void chrome.runtime.lastError;
    const existing = (tabs || []).find((t) => (t.url || '').indexOf(tabUrl) === 0);
    if (existing && existing.id != null) {
      chrome.tabs.update(existing.id, { active: true }, () => {
        void chrome.runtime.lastError;
        if (!inTab) window.close();
      });
      return;
    }
    if (inTab) return;
    chrome.tabs.create({ url: tabUrl, active: true }, () => {
      void chrome.runtime.lastError;
      window.close();
    });
  });
}

function openOptionsPanel() {
  if (IS_TABLET_MODE || !chrome.windows || typeof chrome.windows.create !== 'function') {
    openOptionsInTab();
    return;
  }
  const panelUrl = chrome.runtime.getURL('options.html?panel=1');
  const inPanel = location.search.indexOf('panel=1') !== -1;
  chrome.windows.getAll({ populate: true }, (wins) => {
    if (chrome.runtime.lastError) {
      openOptionsInTab();
      return;
    }
    const existing = (wins || []).find((w) => (w.tabs || []).some((t) => (t.url || '').indexOf(panelUrl) === 0));
    if (existing) {
      chrome.windows.update(existing.id, { focused: true }, () => {
        void chrome.runtime.lastError;
        if (!inPanel) window.close();
      });
      return;
    }
    if (inPanel) return;
    chrome.storage.local.get(['optionsPanelHeight', 'optionsPanelBounds'], (stRes) => {
      const b = (stRes && stRes.optionsPanelBounds && typeof stRes.optionsPanelBounds === 'object') ? stRes.optionsPanelBounds : {};
      const initWidth = Math.max(496, Number(b.width) || 496);
      const initHeight = Math.max(580, Number(b.height || (stRes && stRes.optionsPanelHeight)) || 660);
      const createOpts = {
        url: panelUrl,
        type: 'popup',
        focused: true
      };
      if (b.state === 'maximized' || b.state === 'fullscreen') {
        createOpts.state = b.state;
      } else {
        createOpts.width = initWidth;
        createOpts.height = initHeight;
        if (typeof b.left === 'number' && Number.isFinite(b.left) && b.left >= -2000 && b.left <= 6000) {
          createOpts.left = Math.round(b.left);
        }
        if (typeof b.top === 'number' && Number.isFinite(b.top) && b.top >= -100 && b.top <= 4000) {
          createOpts.top = Math.round(b.top);
        }
      }
      chrome.windows.create(createOpts, () => {
        if (chrome.runtime.lastError) {
          // Фолбэк без координат (например, если отключили второй монитор)
          delete createOpts.left;
          delete createOpts.top;
          chrome.windows.create(createOpts, () => {
            if (chrome.runtime.lastError) {
              openOptionsInTab();
              return;
            }
            window.close();
          });
          return;
        }
        window.close();
      });
    });
  });
}


function restoreOptions() {
  rulesLoaded = false;
  chrome.storage.local.get(['highlightRules', 'landingGroups', 'landingSendCounts', 'landingParseCounts', 'landingParseCountsDate', 'optionsView', 'sourceProfiles'], (result) => {
    sendCounts = result.landingSendCounts || {};
    parseCounts = result.landingParseCounts || {};
    parseCountsDate = result.landingParseCountsDate || '';
    const container = document.getElementById('rules-container');
    container.querySelectorAll('.rule, .group-caption').forEach(el => el.remove());
    let groups = Array.isArray(result.landingGroups) ? result.landingGroups : [];
    let rules = Array.isArray(result.highlightRules) ? result.highlightRules : [];
    let recoveredFromProfile = false;
    if (!rules.length && result.sourceProfiles && typeof result.sourceProfiles === 'object') {
      const sp = result.sourceProfiles;
      const cand = (sp.kuper && Array.isArray(sp.kuper.highlightRules) && sp.kuper.highlightRules.length)
        ? sp.kuper
        : ((sp.hh && Array.isArray(sp.hh.highlightRules) && sp.hh.highlightRules.length) ? sp.hh : null);
      if (cand) {
        rules = cand.highlightRules.slice();
        if (!groups.length && Array.isArray(cand.landingGroups) && cand.landingGroups.length) {
          groups = cand.landingGroups.slice();
        }
        if (cand.landingSendCounts && !Object.keys(sendCounts).length) {
          sendCounts = Object.assign({}, cand.landingSendCounts);
        }
        recoveredFromProfile = true;
      }
    }
    let dirty = false;
    const seenIds = new Set();
    rules.forEach((rule) => {
      if (!rule.id || seenIds.has(rule.id)) {
        rule.id = newItemId();
        dirty = true;
      }
      seenIds.add(rule.id);
    });
    const seenGroups = new Set();
    let sink = null;
    groups.forEach((group) => {
      if (!group || typeof group.id !== 'string' || !group.id || seenGroups.has(group.id)) return;
      if (group.id === SINK_GROUP_ID) {
        if (!sink) sink = createGroupCaption({ sink: true, distributionMode: group.distributionMode || 'order' });
        container.appendChild(sink);
        return;
      }
      seenGroups.add(group.id);
      container.appendChild(createGroupCaption({ id: group.id, name: group.name || 'Группа', distributionMode: group.distributionMode || 'order', color: group.color || '' }));
    });
    if (!sink) {
      sink = createGroupCaption({ sink: true });
      container.appendChild(sink);
    }
    rules.forEach((rule) => {
      const caption = rule.groupId && seenGroups.has(rule.groupId)
        ? container.querySelector(`.group-caption[data-group-id="${CSS.escape(rule.groupId)}"]`)
        : sink;
      insertRuleAfterGroupTail(rule, caption || sink);
    });
    rulesLoaded = true;
    refreshAllMultiSelects();
    document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
    applyLandingFilter();
    applyOptionsView(result.optionsView);
    syncAllGroupMasterToggles();
    if (dirty || recoveredFromProfile) saveOptions();
    enforceExhaustedRules();
    if (document.documentElement.classList.contains('run-locked')) syncRunLockUI(true);
    if (window.__hrPendingRestoreFocusId) {
      const focusId = window.__hrPendingRestoreFocusId;
      window.__hrPendingRestoreFocusId = '';
      const targetEl = document.querySelector(`#rules-container .rule[data-rule-id="${CSS.escape(focusId)}"]`);
      if (targetEl) {
        let prev = targetEl.previousElementSibling;
        while (prev && !prev.classList.contains('group-caption')) prev = prev.previousElementSibling;
        if (prev && prev.classList.contains('collapsed')) {
          setGroupCollapsed(prev, false);
        }
        targetEl.classList.remove('collapsed');
        saveOptionsView();
        layoutRulesMasonry();
        targetEl.classList.add('hr-just-restored');
        targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => targetEl.classList.remove('hr-just-restored'), 1800);
      }
    }
    if (window.__hrPendingRestoreGroupId) {
      const gId = window.__hrPendingRestoreGroupId;
      window.__hrPendingRestoreGroupId = '';
      const capEl = document.querySelector(`#rules-container .group-caption[data-group-id="${CSS.escape(gId)}"]`);
      if (capEl) {
        if (capEl.classList.contains('collapsed')) setGroupCollapsed(capEl, false);
        saveOptionsView();
        layoutRulesMasonry();
        capEl.classList.add('hr-just-restored');
        capEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => capEl.classList.remove('hr-just-restored'), 1800);
      }
    }
  });
}

function mergeFiltersWithExisting(existingRules, existingGroups, incomingRules, incomingGroups) {
  const rules = Array.isArray(existingRules) ? existingRules.map(r => Object.assign({}, r)) : [];
  const groups = Array.isArray(existingGroups) ? existingGroups.map(g => Object.assign({}, g)) : [];
  const incRules = Array.isArray(incomingRules) ? incomingRules : [];
  const incGroups = Array.isArray(incomingGroups) ? incomingGroups : [];
  let added = 0;
  let updated = 0;

  incGroups.forEach((g) => {
    if (!g || !g.id) return;
    const idx = groups.findIndex(x => x && x.id === g.id);
    if (idx >= 0) groups[idx] = Object.assign({}, g);
    else groups.push(Object.assign({}, g));
  });

  incRules.forEach((r) => {
    if (!r) return;
    const idx = r.id ? rules.findIndex(x => x && x.id === r.id) : -1;
    if (idx >= 0) {
      rules[idx] = Object.assign({}, r);
      updated += 1;
    } else {
      rules.push(Object.assign({}, r));
      added += 1;
    }
  });
  return { rules, groups, added, updated };
}

function downloadJsonFile(data, prefix) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const now = new Date();
  const dateString = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}_${dateString}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
}

function stripPersonalUrlsFromRule(rule) {
  const clean = Object.assign({}, rule);
  const isPersonal = (u) => {
    const s = String(u || '').toLowerCase();
    return s.includes('script.google.com/macros') || s.includes('docs.google.com/spreadsheets');
  };
  if (clean.partnerPostUrl) delete clean.partnerPostUrl;
  if (clean.partnerSheetUrl) delete clean.partnerSheetUrl;
  if (isPersonal(clean.link) || clean.targetType === 'sheet') clean.link = '';
  if (isPersonal(clean.landingLink)) clean.landingLink = '';
  return clean;
}

function exportFiltersOnlyToPc() {
  saveOptions();
  chrome.storage.local.get(['highlightRules', 'landingGroups'], (data) => {
    const cleanRules = (Array.isArray(data.highlightRules) ? data.highlightRules : []).map(stripPersonalUrlsFromRule);
    const payload = {
      version: 8,
      type: 'filters-only',
      exportDate: new Date().toISOString(),
      highlightRules: cleanRules,
      landingGroups: Array.isArray(data.landingGroups) ? data.landingGroups : []
    };
    downloadJsonFile(payload, 'hr_filters');
  });
}

function openExportPcChoiceMenu() {
  openDockChoiceMenu({
    key: 'pc-export',
    source: 'push',
    title: 'СОХРАНЕНИЕ НА ПК',
    toggle: true,
    items: [
      {
        label: 'Только фильтры',
        desc: 'Без ключей, ссылок и архива',
        onSelect: () => {
          exportFiltersOnlyToPc();
          showDbSyncStatus('Файл фильтров сохранён на ПК', 'ok');
        }
      },
      {
        label: 'Полная копия',
        desc: 'Фильтры, архив, ключи и настройки',
        onSelect: () => {
          exportUnifiedSettings();
          showDbSyncStatus('Полная копия сохранена на ПК', 'ok');
        }
      }
    ]
  });
}

function applyAiAndDadataToUI(toSet) {
  if (!toSet || typeof toSet !== 'object') return;
  const gToggle = document.getElementById('gemini-master-toggle');
  const gWrap = document.getElementById('gemini-fields-wrapper');
  const gKey = document.getElementById('gemini-key-input');
  const gBase = document.getElementById('gemini-base-input');
  const gModel = document.getElementById('gemini-model-select');
  if (gToggle && toSet.geminiEnabled !== undefined) {
    gToggle.checked = toSet.geminiEnabled === true;
    if (gWrap) gWrap.classList.toggle('disabled', !gToggle.checked);
  }
  if (gKey && toSet.geminiApiKey !== undefined) gKey.value = toSet.geminiApiKey || '';
  if (gBase && toSet.geminiApiBase !== undefined) gBase.value = toSet.geminiApiBase || '';
  if (gModel) {
    if (Array.isArray(toSet.geminiModelsList)) {
      gModel.innerHTML = '';
      if (toSet.geminiModelsList.length === 0) {
        gModel.innerHTML = '<option value="">Список пуст</option>';
      } else {
        toSet.geminiModelsList.forEach(m => {
          const opt = document.createElement('option');
          opt.value = m; opt.textContent = m;
          if (m === (toSet.geminiModel || '')) opt.selected = true;
          gModel.appendChild(opt);
        });
      }
    } else if (toSet.geminiModel) {
      if (!Array.from(gModel.options).some(o => o.value === toSet.geminiModel)) {
        const opt = document.createElement('option');
        opt.value = toSet.geminiModel; opt.textContent = toSet.geminiModel;
        gModel.appendChild(opt);
      }
      gModel.value = toSet.geminiModel;
    }
  }

  const dToggle = document.getElementById('dadata-master-toggle');
  const dWrap = document.getElementById('dadata-fields-wrapper');
  const dKey = document.getElementById('dadata-key-input');
  const dSecret = document.getElementById('dadata-secret-input');
  if (dToggle && toSet.dadataEnabled !== undefined) {
    dToggle.checked = toSet.dadataEnabled !== false;
    if (dWrap) dWrap.classList.toggle('disabled', !dToggle.checked);
  }
  if (toSet.dadataMode) {
    const radio = document.querySelector(`input[name="dadata-mode"][value="${toSet.dadataMode}"]`);
    if (radio) radio.checked = true;
  }
  if (dKey && toSet.dadataKey !== undefined) dKey.value = toSet.dadataKey || '';
  if (dSecret && toSet.dadataSecret !== undefined) dSecret.value = toSet.dadataSecret || '';
}

function exportUnifiedSettings() {
  saveOptions();
  const currentTableCfg = getCurrentTableConfig();
  chrome.storage.local.get(null, (allData) => {
    const storageDump = Object.assign({}, allData || {});
    delete storageDump.trashedRules;
    const prevTableCfg = (storageDump.tableSettings && typeof storageDump.tableSettings === 'object') ? storageDump.tableSettings : {};
    const mergedTableCfg = Object.assign({}, prevTableCfg, currentTableCfg);
    storageDump.tableSettings = mergedTableCfg;
    // Подхватываем также актуальные значения полей AI, DaData и Notify, если они введены в интерфейсе
    const gToggle = document.getElementById('gemini-master-toggle');
    const gKey = document.getElementById('gemini-key-input');
    const gBase = document.getElementById('gemini-base-input');
    const gModel = document.getElementById('gemini-model-select');
    if (gToggle) storageDump.geminiEnabled = gToggle.checked;
    if (gKey && gKey.value.trim()) storageDump.geminiApiKey = gKey.value.trim();
    if (gBase && gBase.value.trim()) storageDump.geminiApiBase = gBase.value.trim();
    if (gModel && gModel.value) storageDump.geminiModel = gModel.value;
    if (gModel && gModel.options && gModel.options.length) {
      const list = Array.from(gModel.options).map(o => o.value).filter(Boolean);
      if (list.length) storageDump.geminiModelsList = list;
    }

    const dToggle = document.getElementById('dadata-master-toggle');
    const dMode = document.querySelector('input[name="dadata-mode"]:checked');
    const dKey = document.getElementById('dadata-key-input');
    const dSecret = document.getElementById('dadata-secret-input');
    if (dToggle) storageDump.dadataEnabled = dToggle.checked;
    if (dMode) storageDump.dadataMode = dMode.value;
    if (dKey && dKey.value.trim()) storageDump.dadataKey = dKey.value.trim();
    if (dSecret && dSecret.value.trim()) storageDump.dadataSecret = dSecret.value.trim();

    const toPersist = { tableSettings: mergedTableCfg };
    if (typeof window.__collectPushConfig === 'function') {
      const pushCfg = window.__collectPushConfig();
      storageDump.pushAlertSettings = pushCfg;
      toPersist.pushAlertSettings = pushCfg;
    }

    chrome.storage.local.set(toPersist, () => {
      const backupData = {
        version: 8,
        exportDate: new Date().toISOString(),
        highlightRules: storageDump.highlightRules || [],
        landingGroups: storageDump.landingGroups || [],
        archivedRules: storageDump.archivedRules || [],
        landingEnabled: storageDump.landingEnabled !== false,
        landingAutoSubmitEnabled: storageDump.landingAutoSubmitEnabled === true,
        tableSettings: mergedTableCfg,
        allStorage: storageDump
      };
      downloadJsonFile(backupData, 'kuper_backup');
    });
  });
}

function importUnifiedSettings(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      const isArrayFormat = Array.isArray(imported);
      const isObjFormat = !isArrayFormat && imported && typeof imported === 'object';
      if (!isArrayFormat && !isObjFormat) {
        openDockBackupRow('pull', 'ЗАГРУЗКА С ПК', 'pc-import-status');
        hideDockBackupMenus();
        showDbSyncStatus('Некорректный формат файла бэкапа', 'err');
        return;
      }
      const isFullBackup = isObjFormat && imported.allStorage && typeof imported.allStorage === 'object';
      const incomingRules = isArrayFormat
        ? imported
        : (Array.isArray(imported.highlightRules)
          ? imported.highlightRules
          : (isFullBackup && Array.isArray(imported.allStorage.highlightRules) ? imported.allStorage.highlightRules : []));
      const incomingGroups = isArrayFormat
        ? []
        : (Array.isArray(imported.landingGroups)
          ? imported.landingGroups
          : (isFullBackup && Array.isArray(imported.allStorage.landingGroups) ? imported.allStorage.landingGroups : []));

      const menuItems = [
        {
          label: 'Заменить фильтры',
          desc: 'Старые фильтры заменятся (ключи останутся)',
          onSelect: () => {
            chrome.storage.local.set({ highlightRules: incomingRules, landingGroups: incomingGroups }, () => {
              document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
              restoreOptions();
              openDockBackupRow('pull', 'ЗАГРУЗКА С ПК', 'pc-import-status');
              hideDockBackupMenus();
              showDbSyncStatus(`Фильтры заменены (${incomingRules.length}). Ключи и ссылки сохранены`, 'ok');
            });
          }
        },
        {
          label: 'Добавить к текущим',
          desc: 'Совпадения обновятся, новые добавятся',
          onSelect: () => {
            chrome.storage.local.get(['highlightRules', 'landingGroups'], (cur) => {
              const merged = mergeFiltersWithExisting(cur.highlightRules, cur.landingGroups, incomingRules, incomingGroups);
              chrome.storage.local.set({ highlightRules: merged.rules, landingGroups: merged.groups }, () => {
                document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
                restoreOptions();
                openDockBackupRow('pull', 'ЗАГРУЗКА С ПК', 'pc-import-status');
                hideDockBackupMenus();
                showDbSyncStatus(`Добавлено: ${merged.added}, обновлено: ${merged.updated}`, 'ok');
              });
            });
          }
        }
      ];

      if (isFullBackup) {
        menuItems.push({
          label: 'Восстановить всё',
          desc: 'Фильтры, архив, ключи и настройки',
          onSelect: () => {
            const toSet = Object.assign({}, imported.allStorage);
            delete toSet.trashedRules;
            if (Array.isArray(imported.highlightRules)) {
              toSet.highlightRules = imported.highlightRules;
              toSet.landingGroups = Array.isArray(imported.landingGroups) ? imported.landingGroups : (toSet.landingGroups || []);
            }
            if (Array.isArray(imported.archivedRules)) toSet.archivedRules = imported.archivedRules;
            if (typeof imported.landingEnabled === 'boolean') toSet.landingEnabled = imported.landingEnabled;
            if (typeof imported.landingAutoSubmitEnabled === 'boolean') toSet.landingAutoSubmitEnabled = imported.landingAutoSubmitEnabled;
            if (imported.tableSettings && typeof imported.tableSettings === 'object') toSet.tableSettings = imported.tableSettings;

            chrome.storage.local.set(toSet, () => {
              if (toSet.landingSendCounts) sendCounts = toSet.landingSendCounts;
              if (toSet.landingPrelim) landingPrelim = toSet.landingPrelim;
              if (toSet.landingLastByRule) landingLastByRule = toSet.landingLastByRule;
              if (toSet.landingLastCandidate !== undefined) landingLastCandidate = toSet.landingLastCandidate;
              if (toSet.landingLastMode) landingLastMode = toSet.landingLastMode;
              if (toSet.landingTimeWindow) {
                landingTimeWindow = normalizeLandingClock(toSet.landingTimeWindow);
                paintLandingClockButton();
              }

              if (toSet.highlightRules) {
                document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
                restoreOptions();
              }
              if (toSet.tableSettings) {
                applyTableSettingsToUI(toSet.tableSettings);
              }

              // Обновляем UI AI, DaData, Notify и источника
              applyAiAndDadataToUI(toSet);
              if (typeof window.__applyPushSettingsToUI === 'function') {
                window.__applyPushSettingsToUI(toSet.pushAlertSettings || {});
              }
              if (toSet.activeSourceMode && typeof window.__applySourceModeToUI === 'function') {
                window.__applySourceModeToUI(toSet.activeSourceMode);
              }
              if (typeof window.__syncHrDrawerBadges === 'function') window.__syncHrDrawerBadges();
              updateStats();
              openDockBackupRow('pull', 'ЗАГРУЗКА С ПК', 'pc-import-status');
              hideDockBackupMenus();
              showDbSyncStatus('Все настройки успешно загружены', 'ok');
            });
          }
        });
      }

      openDockChoiceMenu({
        key: 'pc-import',
        source: 'pull',
        title: 'ЗАГРУЗКА С ПК',
        subtitle: `${isFullBackup ? 'Полная копия' : 'Только фильтры'} · фильтров в файле: ${incomingRules.length}`,
        items: menuItems
      });
    } catch (err) {
      try { chrome.runtime.sendMessage({ action: 'appendErrorLog', level: 'ОШИБКА', message: 'Импорт JSON: ' + ((err && err.message) || err) }, () => void chrome.runtime.lastError); } catch (_) {}
      openDockBackupRow('pull', 'ЗАГРУЗКА С ПК', 'pc-import-status');
      hideDockBackupMenus();
      showDbSyncStatus('Ошибка чтения файла JSON: ' + ((err && err.message) || err), 'err');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

const exportRules = exportUnifiedSettings;
const importRules = importUnifiedSettings;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.landingSendCounts) {
    sendCounts = changes.landingSendCounts.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
    enforceExhaustedRules();
  }
  if (changes.landingParseCounts) {
    parseCounts = changes.landingParseCounts.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
  }
  if (changes.landingParseCountsDate) {
    parseCountsDate = changes.landingParseCountsDate.newValue || '';
  }
  if (changes.highlightRules || changes.landingGroups) {
    const isExternalWrite = (Date.now() - lastLocalRulesSaveAt) > 1200;
    if (isExternalWrite) {
      const hasDirtyCard = !!document.querySelector('#rules-container .rule.is-dirty');
      if (!hasDirtyCard) {
        restoreOptions();
      } else {
        const note = document.getElementById('landing-parse-note');
        if (note) {
          note.textContent = 'Фильтры изменены в другом окне — сохраните правки или обновите окно';
          note.classList.add('open', 'tone-err');
        }
      }
    } else {
      applyExhaustedSwitches();
    }
  }
  if (changes.landingPrelim) {
    landingPrelim = changes.landingPrelim.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintRuleLimit);
  }
  if (changes.tableSendCount) {
    tableSendCount = Number(changes.tableSendCount.newValue) || 0;
    paintTableLimit();
  }
  if (changes.landingQueueCount) paintLandingQueueCount(changes.landingQueueCount.newValue);
  if (changes.pipelineState) syncPipelineButtons(changes.pipelineState.newValue || {});
  if (changes.persistedFailedStatuses) paintFailedStatusesBanner(changes.persistedFailedStatuses.newValue || []);
  if (changes.notificationHistory && Array.isArray(changes.notificationHistory.newValue) && changes.notificationHistory.newValue.length) {
    const newest = changes.notificationHistory.newValue[0];
    if (newest && newest.id && String(newest.id) !== lastNotifSoundId) {
      lastNotifSoundId = String(newest.id);
      const isCaptchaEv = /капч|captcha/i.test(`${newest.title || ''} ${newest.message || ''}`);
      playNotificationSound(isCaptchaEv ? 'captcha' : (newest.tone || 'ok'));
    }
  }
  if (changes.tableLastByRule) {
    tableLastByRule = changes.tableLastByRule.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintLastPerson);
  }
  if (changes.landingLastByRule) {
    landingLastByRule = changes.landingLastByRule.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintLastPerson);
  }
  if (changes.landingLastMode) {
    landingLastMode = changes.landingLastMode.newValue || {};
    document.querySelectorAll('#rules-container .rule').forEach(paintLastPerson);
  }
  if (changes.landingLastCandidate) {
    landingLastCandidate = changes.landingLastCandidate.newValue || null;
    fillLastRow(document.getElementById('landing-last-row'), landingLastCandidate);
  }
  if (changes.tableLastCandidate) {
    tableLastCandidate = changes.tableLastCandidate.newValue || null;
  }
});

const PAUSE_BADGE_SVG = '<svg viewBox="0 0 12 12"><rect x="2" y="1.5" width="3" height="9" rx="0.8"/><rect x="7" y="1.5" width="3" height="9" rx="0.8"/></svg>';
const PLAY_BADGE_SVG = '<svg viewBox="0 0 12 12"><polygon points="2.5,1.5 10.5,6 2.5,10.5"/></svg>';

function getVisibleActiveRuleIds() {
  const ids = new Set();
  document.querySelectorAll('#rules-container .rule').forEach((card) => {
    const cb = card.querySelector('.rule-active');
    if ((forecastIncludeInactive || (cb && cb.checked)) && card.dataset.ruleId) ids.add(card.dataset.ruleId);
  });
  return ids;
}

function getForecastReadyCount() {
  if (!dispatchRuleForecast || typeof dispatchRuleForecast !== 'object') return 0;
  const activeIds = getVisibleActiveRuleIds();
  let sum = 0;
  Object.keys(dispatchRuleForecast).forEach((rid) => {
    if (activeIds.size > 0 && !activeIds.has(rid)) return;
    const rec = dispatchRuleForecast[rid];
    if (rec && Number(rec.can) > 0) sum += Number(rec.can) || 0;
  });
  return sum;
}

function getForecastRunCanCount() {
  if (!dispatchRuleForecast || typeof dispatchRuleForecast !== 'object') return 0;
  const activeIds = getVisibleActiveRuleIds();
  let sum = 0;
  Object.keys(dispatchRuleForecast).forEach((rid) => {
    if (activeIds.size > 0 && !activeIds.has(rid)) return;
    const rec = dispatchRuleForecast[rid];
    if (rec && Number(rec.runCan) > 0) sum += Number(rec.runCan) || 0;
  });
  return sum;
}

function paintLandingQueueCount(count) {
  const el = document.getElementById('landing-queue-count');
  if (!el) return;
  const mode = getEffectiveUiMode();
  el.classList.remove('is-paused', 'is-running', 'is-standby-parse', 'is-standby-auto', 'is-standby-chain', 'is-icon-only');

  if (mode === 'idle') {
    el.hidden = true;
    el.textContent = '';
    return;
  }

  let n = 0;
  let iconSvg = '';
  if (mode.startsWith('run-')) {
    el.classList.add('is-running');
    iconSvg = PLAY_BADGE_SVG;
    if (mode === 'run-auto') n = Math.max(0, Number(count) || 0);
    else if (mode === 'run-chain') n = getForecastReadyCount();
    else n = getForecastRunCanCount() || lastParseRunCanCount;
  } else if (mode.startsWith('pause-')) {
    el.classList.add('is-paused');
    iconSvg = PAUSE_BADGE_SVG;
    if (mode === 'pause-auto') n = getAutoPausedDisplayCount();
    else if (mode === 'pause-chain') n = getForecastReadyCount();
    else n = getForecastRunCanCount() || lastParseRunCanCount;
  } else {
    iconSvg = '';
    if (mode === 'standby-chain') {
      el.classList.add('is-standby-chain');
      n = getForecastReadyCount();
    } else if (mode === 'standby-auto') {
      el.classList.add('is-standby-auto');
      n = getForecastReadyCount();
    } else {
      el.classList.add('is-standby-parse');
      n = getForecastRunCanCount() || lastParseRunCanCount;
    }
  }

  if (n > 0) {
    el.hidden = false;
    el.innerHTML = iconSvg + '<span>' + String(n) + '</span>';
  } else if (iconSvg) {
    el.hidden = false;
    el.classList.add('is-icon-only');
    el.innerHTML = iconSvg;
  } else {
    el.hidden = true;
    el.classList.remove('is-paused', 'is-running', 'is-standby-parse', 'is-standby-auto', 'is-standby-chain', 'is-icon-only');
    el.textContent = '';
  }
}

const EXPORT_MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

function exportDayKey(date) {
  return date.getFullYear() + '-' + date.getMonth() + '-' + date.getDate();
}

let landingTimeWindow = null;

function normalizeClockTime(value) {
  const text = String(value || '').trim();
  let match = text.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) match = text.match(/^(\d{2})(\d{2})$/);
  if (!match) match = text.match(/^(\d)(\d{2})$/);
  if (!match) return '';
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours === 24 && minutes === 0) return '24:00';
  if (hours > 23 || minutes > 59) return '';
  return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
}

function maskClockTyping(value, previous) {
  const deleting = String(value || '').length < String(previous || '').length;
  let digits = String(value || '').replace(/\D/g, '').slice(0, 4);
  if (deleting && String(previous || '').endsWith(':') && digits.length >= 2) digits = digits.slice(0, 1);
  if (digits.length === 3 && Number(digits.slice(0, 2)) > 23) {
    if (Number(digits.slice(1)) <= 59) return '0' + digits[0] + ':' + digits.slice(1);
    digits = digits.slice(0, 2);
  }
  if (digits.length === 2 && Number(digits) > 23) return digits;
  if (digits.length >= 2 && Number(digits.slice(0, 2)) > 23) digits = digits.slice(0, 1) + digits.slice(2);
  if (digits.length >= 3 && Number(digits[2]) > 5) digits = digits.slice(0, 2) + digits.slice(3);
  const hours = digits.slice(0, 2);
  const minutes = digits.slice(2, 4);
  if (hours.length < 2) return hours;
  if (!minutes && deleting) return hours;
  return hours + ':' + minutes;
}

function bindClockMask(input) {
  if (!input || input.dataset.clockMask === '1') return;
  input.dataset.clockMask = '1';
  let previous = input.value || '';
  input.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length === 1 && !/\d/.test(event.key)) event.preventDefault();
  });
  input.addEventListener('input', () => {
    const next = maskClockTyping(input.value, previous);
    input.value = next;
    previous = next;
  });
}

function normalizeLandingClock(raw) {
  if (!raw || !raw.date) return null;
  const day = parseCrmDay(raw.date);
  if (!day) return null;
  return { date: formatExportDay(day), from: normalizeClockTime(raw.from), to: normalizeClockTime(raw.to) };
}

function paintLandingClockButton() {
  paintHubDockButton();
}

function parseCrmDay(value) {
  const text = String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
  const makeValidDate = (y, m0, d) => {
    const dt = new Date(y, m0, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m0 || dt.getDate() !== d) return null;
    return dt;
  };
  let match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    return makeValidDate(year, Number(match[2]) - 1, Number(match[1]));
  }
  match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return makeValidDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const months = { января: 0, февраля: 1, марта: 2, апреля: 3, мая: 4, июня: 5, июля: 6, августа: 7, сентября: 8, октября: 9, ноября: 10, декабря: 11 };
  match = text.match(/^(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?$/);
  if (match && Object.prototype.hasOwnProperty.call(months, match[2])) {
    const y = match[3] ? Number(match[3]) : new Date().getFullYear();
    return makeValidDate(y, months[match[2]], Number(match[1]));
  }
  return null;
}

function formatExportDay(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + '.' + date.getFullYear();
}


// Консольная команда для простановки кликабельных ссылок (=HYPERLINK) старым строкам в Базе данных
window.hrBackfillLinks = function(dateStr) {
  return new Promise((resolve) => {
    const targetDate = String(dateStr || '').trim();
    console.log('[HR Highlighter] Запуск простановки ссылок в Базе данных', targetDate ? ('за ' + targetDate) : '(за сегодня)');
    chrome.runtime.sendMessage({ action: 'backfillSheetFilterLinks', date: targetDate }, (res) => {
      const err = chrome.runtime.lastError;
      if (err) {
        console.error('[HR Highlighter] Ошибка:', err.message);
        resolve({ success: false, error: err.message });
        return;
      }
      if (res && res.success) {
        console.log(`[HR Highlighter] Готово: обновлено строк — ${res.updated || 0} (лист: ${res.sheet || 'текущий'})`);
      } else {
        console.warn('[HR Highlighter] Не удалось обновить ссылки:', (res && res.error) || res);
      }
      resolve(res);
    });
  });
};

(function bindRuleFieldLiveValidation() {
  const rc = document.getElementById('rules-container');
  if (!rc) return;
  rc.addEventListener('input', (e) => {
    if (e.target && (e.target.classList.contains('rule-name') || e.target.classList.contains('rule-link'))) {
      validateAllRuleCardsUI();
    }
  });
  setTimeout(validateAllRuleCardsUI, 500);
})();


// ==========================================
// УВЕДОМЛЕНИЯ (NTFY / TG / MAX), САМОПРОВЕРКА И БАННЕР ПРОДОЛЖЕНИЯ
// ==========================================
function syncHubResumeBanner() {
  if (typeof syncHubModeUI === 'function') syncHubModeUI();
}

(function initExtraServiceTools() {
  // --- Уведомления на телефон (ntfy / Telegram / MAX) ---
  const pushToggle = document.getElementById('push-master-toggle');
  const pushFieldsWrap = document.getElementById('push-fields-wrapper');
  const pushStatusLine = document.getElementById('push-status-line');
  const pushTestBtn = document.getElementById('push-test-btn');
  const pushSaveBtn = document.getElementById('push-save-btn');
  const pushNtfyInput = document.getElementById('push-ntfy-topic');
  const pushNtfyGenBtn = document.getElementById('push-ntfy-gen-btn');
  const pushNtfyCopyBtn = document.getElementById('push-ntfy-copy-btn');
  const pushTgToken = document.getElementById('push-tg-token');
  const pushTgChat = document.getElementById('push-tg-chat');
  const pushMaxToken = document.getElementById('push-max-token');
  const pushMaxTarget = document.getElementById('push-max-target');
  const chBtns = Array.from(document.querySelectorAll('[data-push-ch]'));
  const maxTypeBtns = Array.from(document.querySelectorAll('[data-max-type]'));
  const panes = {
    ntfy: document.getElementById('push-pane-ntfy'),
    telegram: document.getElementById('push-pane-telegram'),
    max: document.getElementById('push-pane-max')
  };
  let activePushChannel = 'ntfy';
  let activeMaxTargetType = 'chat_id';

  const COPY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';

  function setPushStatus(msg, tone) {
    if (!pushStatusLine) return;
    const mappedTone = tone === true ? 'tone-err' : (tone === false ? 'tone-ok' : (tone || ''));
    applyNoticeBanner(pushStatusLine, msg || '', msg ? mappedTone : '');
  }
  if (pushStatusLine) {
    pushStatusLine.addEventListener('dblclick', () => setPushStatus('', ''));
  }

  function syncPushDim() {
    if (pushFieldsWrap) pushFieldsWrap.classList.toggle('disabled', !(pushToggle && pushToggle.checked));
  }

  function applyPushChannelUI(ch) {
    activePushChannel = (ch === 'telegram' || ch === 'max') ? ch : 'ntfy';
    chBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-push-ch') === activePushChannel));
    Object.keys(panes).forEach((k) => {
      if (panes[k]) panes[k].style.display = k === activePushChannel ? 'block' : 'none';
    });
  }

  function applyMaxTypeUI(t) {
    activeMaxTargetType = t === 'user_id' ? 'user_id' : 'chat_id';
    maxTypeBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-max-type') === activeMaxTargetType));
  }

  function collectPushConfig() {
    return {
      enabled: !!(pushToggle && pushToggle.checked),
      channel: activePushChannel,
      ntfyTopic: pushNtfyInput ? pushNtfyInput.value.trim() : '',
      tgToken: pushTgToken ? pushTgToken.value.trim() : '',
      tgChatId: pushTgChat ? pushTgChat.value.trim() : '',
      maxToken: pushMaxToken ? pushMaxToken.value.trim() : '',
      maxTarget: pushMaxTarget ? pushMaxTarget.value.trim() : '',
      maxTargetType: activeMaxTargetType
    };
  }

  function savePushConfig(showFeedback) {
    chrome.storage.local.set({ pushAlertSettings: collectPushConfig() }, () => {
      if (showFeedback) {
        if (pushSaveBtn) flashSavedOk(pushSaveBtn);
        setPushStatus('Настройки уведомлений сохранены', 'tone-ok');
        setTimeout(() => {
          if (pushStatusLine && pushStatusLine.textContent === 'Настройки уведомлений сохранены') {
            setPushStatus('', '');
          }
        }, 2200);
      }
    });
  }

  function applyPushSettingsToUI(cfg) {
    const c = (cfg && typeof cfg === 'object') ? cfg : {};
    if (pushToggle) pushToggle.checked = !!c.enabled;
    if (pushNtfyInput) pushNtfyInput.value = c.ntfyTopic || '';
    if (pushTgToken) pushTgToken.value = c.tgToken || '';
    if (pushTgChat) pushTgChat.value = c.tgChatId || '';
    if (pushMaxToken) pushMaxToken.value = c.maxToken || '';
    if (pushMaxTarget) pushMaxTarget.value = c.maxTarget || '';
    applyPushChannelUI(c.channel || 'ntfy');
    applyMaxTypeUI(c.maxTargetType || 'chat_id');
    syncPushDim();
  }
  window.__applyPushSettingsToUI = applyPushSettingsToUI;
  window.__collectPushConfig = collectPushConfig;

  chrome.storage.local.get(['pushAlertSettings'], (res) => {
    applyPushSettingsToUI(res && res.pushAlertSettings);
  });

  chBtns.forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      applyPushChannelUI(b.getAttribute('data-push-ch'));
      savePushConfig(false);
    });
  });

  maxTypeBtns.forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      applyMaxTypeUI(b.getAttribute('data-max-type'));
      savePushConfig(false);
    });
  });

  if (pushToggle) {
    pushToggle.addEventListener('change', () => {
      syncPushDim();
      savePushConfig(false);
    });
  }

  if (pushSaveBtn) {
    pushSaveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      savePushConfig(true);
    });
  }

  if (pushNtfyGenBtn && pushNtfyInput) {
    pushNtfyGenBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      let rnd = '';
      const arr = new Uint8Array(10);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(arr);
        for (let i = 0; i < arr.length; i++) rnd += chars[arr[i] % chars.length];
      } else {
        rnd = Math.random().toString(36).slice(2, 12);
      }
      pushNtfyInput.value = 'hr_kuper_' + rnd;
      savePushConfig(false);
      setPushStatus('Канал создан — подпишитесь на него в приложении ntfy', 'tone-ok');
    });
  }

  if (pushNtfyCopyBtn && pushNtfyInput) {
    pushNtfyCopyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = pushNtfyInput.value.trim();
      if (!val) { setPushStatus('Сначала введите или создайте канал', 'tone-warn'); return; }
      navigator.clipboard.writeText(val).then(
        () => {
          pushNtfyCopyBtn.innerHTML = CHECK_SVG;
          pushNtfyCopyBtn.classList.add('is-copied');
          setPushStatus('Название канала скопировано', 'tone-ok');
          setTimeout(() => {
            pushNtfyCopyBtn.innerHTML = COPY_SVG;
            pushNtfyCopyBtn.classList.remove('is-copied');
          }, 1400);
        },
        () => setPushStatus('Не удалось скопировать', 'tone-err')
      );
    });
  }

  if (pushTestBtn) {
    pushTestBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      savePushConfig();
      pushTestBtn.disabled = true;
      setPushStatus('Отправляем тест...', 'tone-info');
      chrome.runtime.sendMessage({ action: 'testExternalAlert', config: collectPushConfig() }, (resp) => {
        pushTestBtn.disabled = false;
        if (chrome.runtime.lastError) {
          playNotificationSound('ui-warn');
          setPushStatus('Ошибка связи с расширением', 'tone-err');
          return;
        }
        if (resp && resp.success) {
          playNotificationSound('ui-ok');
          setPushStatus('Тест отправлен — проверьте телефон', 'tone-ok');
        } else {
          playNotificationSound('ui-warn');
          setPushStatus('Ошибка: ' + ((resp && resp.error) || 'не удалось отправить'), 'tone-err');
        }
      });
    });
  }

  // --- Окно «Проверить всё» (#dock-health-row) ---
  const healthBtn = document.getElementById('dock-health-check-btn');
  const healthRow = document.getElementById('dock-health-row');
  const healthTitleEl = document.getElementById('dock-health-title');
  const healthListEl = document.getElementById('dock-health-list');
  const healthRefreshBtn = document.getElementById('dock-health-refresh-btn');
  let healthRunSeq = 0;
  let lastHealthCheckAt = 0;
  const HEALTH_CACHE_TTL_MS = 5 * 60 * 1000;

  function isHealthNoticeOpen() {
    return !!(healthRow && healthRow.classList.contains('open'));
  }

  function closeHealthCheckNotice() {
    healthRunSeq += 1;
    if (healthBtn) {
      healthBtn.disabled = false;
      healthBtn.classList.remove('is-checking', 'health-open');
    }
    if (healthRefreshBtn) {
      healthRefreshBtn.disabled = false;
      healthRefreshBtn.classList.remove('spinning');
    }
    if (healthRow) {
      healthRow.classList.remove('open');
    }
  }
  window.__closeHealthCheckNotice = closeHealthCheckNotice;

  function runHealthCheckFlow() {
    if (!healthRow || !healthListEl) return;
    closeAllLandingPopovers('health');
    const seq = ++healthRunSeq;
    lastHealthCheckAt = 0;
    if (healthTitleEl) healthTitleEl.textContent = 'ПРОВЕРКА ПОДКЛЮЧЕНИЙ';
    if (healthBtn) healthBtn.classList.add('is-checking', 'health-open');
    if (healthRefreshBtn) {
      healthRefreshBtn.disabled = true;
      healthRefreshBtn.classList.add('spinning');
    }
    healthRow.classList.add('open');
    healthListEl.innerHTML = '<div class="health-notice-line" style="justify-content:center; color:var(--muted);">Проверяем подключения...</div>';
    chrome.runtime.sendMessage({ action: 'runServicesHealthCheck' }, (resp) => {
      if (seq !== healthRunSeq) return;
      if (healthBtn) healthBtn.classList.remove('is-checking');
      if (healthRefreshBtn) {
        healthRefreshBtn.disabled = false;
        healthRefreshBtn.classList.remove('spinning');
      }
      if (!isHealthNoticeOpen()) return;
      if (chrome.runtime.lastError || !resp || !resp.success || !Array.isArray(resp.results)) {
        playNotificationSound('ui-warn');
        healthListEl.innerHTML = '<div class="health-notice-line st-err" style="justify-content:center;">Ошибка проверки подключений — повторите попытку</div>';
        return;
      }
      const activeItems = resp.results.filter((x) => x && x.status !== 'off');
      if (!activeItems.length) {
        playNotificationSound('ui-warn');
        healthListEl.innerHTML = '<div class="health-notice-line st-warn" style="justify-content:center;">Нет активных подключений</div>';
        return;
      }
      const healthHasIssues = activeItems.some((x) => x.status === 'err' || x.status === 'warn');
      playNotificationSound(healthHasIssues ? 'ui-warn' : 'ui-ok');
      lastHealthCheckAt = Date.now();
      if (healthTitleEl) {
        const now = new Date(lastHealthCheckAt);
        const pad = (n) => String(n).padStart(2, '0');
        healthTitleEl.textContent = `ПРОВЕРКА ПОДКЛЮЧЕНИЙ · ${pad(now.getHours())}:${pad(now.getMinutes())}`;
      }
      const renderHealthRow = (item) => {
        const st = item.status === 'err' ? 'err' : (item.status === 'warn' ? 'warn' : 'ok');
        const icon = st === 'ok' ? '✓' : (st === 'warn' ? '!' : '✕');
        return `<div class="health-notice-line st-${st}"><span class="health-notice-name"><span>${icon}</span><span>${escLastHtml(item.name)}</span></span><span class="health-notice-detail">${escLastHtml(item.detail)}</span></div>`;
      };
      const buildHealthGroup = (title, status, detail, children, autoOpen) => {
        const st = status === 'err' ? 'err' : (status === 'warn' ? 'warn' : 'ok');
        const icon = st === 'ok' ? '✓' : (st === 'warn' ? '!' : '✕');
        const hasChildren = Array.isArray(children) && children.length > 0;
        const wrap = document.createElement('div');
        wrap.className = 'dock-health-group' + (autoOpen && hasChildren ? ' is-open' : '');
        const headBtn = document.createElement('button');
        headBtn.type = 'button';
        headBtn.className = `dock-health-group-head health-notice-line st-${st}`;
        headBtn.innerHTML = `<span class="health-notice-name"><span>${icon}</span><span>${escLastHtml(title)}</span></span><span class="dock-health-group-right"><span class="health-notice-detail">${escLastHtml(detail)}</span>${hasChildren ? '<span class="dock-health-chevron"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>' : ''}</span>`;
        wrap.appendChild(headBtn);
        if (hasChildren) {
          const body = document.createElement('div');
          body.className = 'dock-health-group-body';
          body.hidden = !autoOpen;
          body.innerHTML = children.map(renderHealthRow).join('');
          wrap.appendChild(body);
          headBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const willOpen = body.hidden;
            body.hidden = !willOpen;
            wrap.classList.toggle('is-open', willOpen);
          });
        } else {
          headBtn.disabled = true;
        }
        return wrap;
      };

      const isPartnerEntry = (x) => x && (x.kind === 'partners' || x.name === 'Партнёрские таблицы');
      const serviceItems = activeItems.filter((x) => !isPartnerEntry(x));
      const partnerEntry = activeItems.find(isPartnerEntry) || null;

      healthListEl.innerHTML = '';
      if (serviceItems.length) {
        const svcTitle = document.createElement('div');
        svcTitle.className = 'dock-health-section-title';
        svcTitle.textContent = 'Сервисы';
        healthListEl.appendChild(svcTitle);
        const svcFrag = document.createElement('div');
        svcFrag.innerHTML = serviceItems.map(renderHealthRow).join('');
        while (svcFrag.firstChild) healthListEl.appendChild(svcFrag.firstChild);
      }

      const filtersZone = document.createElement('div');
      filtersZone.className = 'dock-health-filters-zone';
      filtersZone.hidden = true;
      const fltTitle = document.createElement('div');
      fltTitle.className = 'dock-health-section-title';
      fltTitle.textContent = 'Фильтры';
      filtersZone.appendChild(fltTitle);

      if (partnerEntry) {
        filtersZone.hidden = false;
        const pAutoOpen = partnerEntry.status === 'err' || partnerEntry.status === 'warn';
        filtersZone.appendChild(buildHealthGroup('Таблицы партнёров', partnerEntry.status, partnerEntry.detail, partnerEntry.children, pAutoOpen));
      }
      healthListEl.appendChild(filtersZone);

      // Дополнительно проверяем доступность ссылок активных лендингов
      chrome.runtime.sendMessage({ action: 'checkLandingLinks' }, (linkResp) => {
        if (seq !== healthRunSeq || !isHealthNoticeOpen()) return;
        if (chrome.runtime.lastError || !linkResp || !linkResp.ok || !Array.isArray(linkResp.results) || !linkResp.results.length) return;
        const list = linkResp.results;
        const total = list.length;
        const okCnt = list.filter((x) => x && x.status === 'ok').length;
        const errCnt = list.filter((x) => x && x.status === 'err').length;
        const warnCnt = list.filter((x) => x && x.status === 'warn').length;
        const grpStatus = errCnt > 0 ? 'err' : (warnCnt > 0 ? 'warn' : 'ok');
        const grpDetail = `Доступно ${okCnt}/${total}`;
        filtersZone.hidden = false;
        filtersZone.appendChild(buildHealthGroup('Лендинги', grpStatus, grpDetail, list, grpStatus !== 'ok'));
      });
    });
  }

  document.addEventListener('click', (e) => {
    if (!isHealthNoticeOpen()) return;
    if (!e.target.isConnected) return;
    if (e.target.closest('#dock-health-row') || e.target.closest('#dock-health-check-btn')) return;
    closeHealthCheckNotice();
  });
  if (healthRow) {
    healthRow.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input, a')) return;
      closeHealthCheckNotice();
    });
  }
  if (healthRefreshBtn) {
    healthRefreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      runHealthCheckFlow();
    });
  }
  if (healthBtn) {
    healthBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isHealthNoticeOpen()) {
        closeHealthCheckNotice();
        return;
      }
      const hasFreshCache = lastHealthCheckAt > 0
        && (Date.now() - lastHealthCheckAt) < HEALTH_CACHE_TTL_MS
        && healthListEl
        && healthListEl.children.length > 0;
      if (hasFreshCache) {
        closeAllLandingPopovers('health');
        healthRow.classList.add('open');
        healthBtn.classList.add('health-open');
        return;
      }
      runHealthCheckFlow();
    });
  }

  // ==================== АРХИВ, КОРЗИНА И КОПИРОВАНИЕ ЛОГА ====================
  const copyLogBtn = document.getElementById('notif-copy-log-btn');
  if (copyLogBtn) {
    copyLogBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.storage.local.get(['hrErrorLog', 'notificationHistory'], (res) => {
        const ver = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '';
        const now = new Date();
        const header = `HR Highlighter Pro v${ver} | ${now.toLocaleString('ru-RU')}`;
        const logs = Array.isArray(res && res.hrErrorLog) ? res.hrErrorLog : [];
        const body = logs.length
          ? logs.join('\n')
          : 'Ошибок пока не зафиксировано.';
        const text = `${header}\n${body}`;
        const finish = () => {
          copyLogBtn.classList.add('is-copied');
          setTimeout(() => copyLogBtn.classList.remove('is-copied'), 1200);
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(finish, finish);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); } catch (_) {}
          ta.remove();
          finish();
        }
      });
    });
  }

  const drawerEl = document.getElementById('hr-drawer-popover');
  const drawerTitleEl = document.getElementById('hr-drawer-title');
  const drawerListEl = document.getElementById('hr-drawer-list');
  const drawerClearBtn = document.getElementById('hr-drawer-clear-btn');
  const drawerCloseBtn = document.getElementById('hr-drawer-close-btn');
  const dockArchiveBtn = document.getElementById('dock-archive-btn');
  const dockTrashBtn = document.getElementById('dock-trash-btn');
  const archiveBadgeEl = document.getElementById('archive-count-badge');
  const trashBadgeEl = document.getElementById('trash-count-badge');
  let activeDrawerMode = null;
  const openDrawerGroupKeys = new Set();

  function syncHrDrawerBadges() {
    chrome.storage.local.get(['archivedRules', 'trashedRules', 'landingGroups'], (res) => {
      const archNorm = normalizeAndCleanDrawerList(res && res.archivedRules, 'archive', res && res.landingGroups);
      const trashNorm = normalizeAndCleanDrawerList(res && res.trashedRules, 'trash', res && res.landingGroups);
      if (archNorm.changed || trashNorm.changed) {
        const patch = {};
        if (archNorm.changed) patch.archivedRules = archNorm.items;
        if (trashNorm.changed) patch.trashedRules = trashNorm.items;
        chrome.storage.local.set(patch);
      }
      const aCnt = archNorm.items.length;
      const tCnt = trashNorm.items.length;
      if (dockArchiveBtn) {
        dockArchiveBtn.classList.toggle('is-empty', aCnt === 0);
        dockArchiveBtn.classList.toggle('has-items', aCnt > 0);
      }
      if (archiveBadgeEl) {
        archiveBadgeEl.textContent = String(aCnt);
        archiveBadgeEl.hidden = aCnt === 0;
      }
      if (dockTrashBtn) {
        dockTrashBtn.classList.toggle('is-empty', tCnt === 0);
        dockTrashBtn.classList.toggle('has-items', tCnt > 0);
      }
      if (trashBadgeEl) {
        trashBadgeEl.textContent = String(tCnt);
        trashBadgeEl.hidden = tCnt === 0;
      }
    });
  }
  window.__syncHrDrawerBadges = syncHrDrawerBadges;
  syncHrDrawerBadges();

  function closeHrDrawer() {
    if (armedConfirmBtn && drawerEl && drawerEl.contains(armedConfirmBtn)) {
      disarmConfirmBtn(armedConfirmBtn);
    }
    if (drawerEl) {
      drawerEl.classList.remove('open');
      delete drawerEl.dataset.mode;
    }
    if (dockArchiveBtn) dockArchiveBtn.classList.remove('drawer-open');
    if (dockTrashBtn) dockTrashBtn.classList.remove('drawer-open');
    activeDrawerMode = null;
    openDrawerGroupKeys.clear();
  }
  window.__closeHrDrawer = closeHrDrawer;

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.hr-more-wrap')) {
      closeAllMoreTrays(null);
    }
    if (!drawerEl || !drawerEl.classList.contains('open')) return;
    if (e.target.closest('#hr-drawer-popover') || e.target.closest('#dock-archive-btn') || e.target.closest('#dock-trash-btn')) return;
    closeHrDrawer();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllMoreTrays(null);
      if (drawerEl && drawerEl.classList.contains('open')) closeHrDrawer();
    }
  });

  function shortHostLabel(rawUrl) {
    try {
      const u = new URL(rawUrl);
      return u.hostname.replace(/^www\./i, '');
    } catch (_) {
      return String(rawUrl || '').slice(0, 28);
    }
  }

  function buildExpandableChipsHtml(items, limit, secTitle) {
    if (!items.length) return '';
    const vis = items.slice(0, limit);
    const hidden = items.slice(limit);
    const visHtml = vis.map((t) => `<span class="hr-drawer-tag">${escLastHtml(t)}</span>`).join('');
    const hiddenHtml = hidden.length
      ? `<span class="hr-drawer-tags-extra" hidden>${hidden.map((t) => `<span class="hr-drawer-tag">${escLastHtml(t)}</span>`).join('')}</span><button type="button" class="hr-drawer-more-chip" data-more-count="${hidden.length}">+${hidden.length} ещё</button>`
      : '';
    return `<div class="hr-drawer-sec">
      <div class="hr-drawer-sec-head"><span>${escLastHtml(secTitle)}</span><span class="hr-drawer-sec-cnt">${items.length}</span></div>
      <div class="hr-drawer-tags">${visHtml}${hiddenHtml}</div>
    </div>`;
  }

  function formatRulePreview(item, mode) {
    const roleMap = { cart: 'Сборщик', car: 'Водитель', bike: 'Вело', walker: 'Пеший' };
    const genderMap = { male: 'М', female: 'Ж' };
    const fromArchNote = (mode === 'trash' && item && item.fromArchive)
      ? `<div class="hr-drawer-origin-note">Удалён из Архива — при возврате переместится обратно в Архив.</div>`
      : '';

    const rule = item || {};
    const sets = (Array.isArray(rule.sets) && rule.sets.length)
      ? rule.sets
      : [{ roles: rule.roles || [], genders: rule.genders || [], cities: rule.cities || [], texts: rule.texts || [] }];
    const roles = [];
    const genders = [];
    const cities = [];
    const texts = [];
    sets.forEach((s) => {
      (Array.isArray(s && s.roles) ? s.roles : []).forEach((x) => { if (!roles.includes(x)) roles.push(x); });
      (Array.isArray(s && s.genders) ? s.genders : []).forEach((x) => { if (!genders.includes(x)) genders.push(x); });
      (Array.isArray(s && s.cities) ? s.cities : []).forEach((x) => { if (x && !cities.includes(x)) cities.push(x); });
      (Array.isArray(s && s.texts) ? s.texts : []).forEach((x) => { if (x && !texts.includes(x)) texts.push(x); });
    });
    const dateVal = mode === 'trash' ? rule.deletedAt : rule.archivedAt;
    const dateLabel = mode === 'trash' ? 'Удалён' : 'Архив';
    const displayLink = String(rule.landingLink || rule.link || '').trim();

    const metaChips = [];
    if (dateVal) metaChips.push(`<span class="hr-drawer-meta-chip">${dateLabel} · ${escLastHtml(dateVal)}</span>`);
    if (roles.length) metaChips.push(`<span class="hr-drawer-meta-chip is-accent">${escLastHtml(roles.map(r => roleMap[r] || r).join(', '))}</span>`);
    if (genders.length) metaChips.push(`<span class="hr-drawer-meta-chip">${escLastHtml(genders.map(g => genderMap[g] || g).join(' / '))}</span>`);
    if (displayLink) {
      const safeHref = /^https?:\/\//i.test(displayLink) ? displayLink : '';
      const hostTxt = shortHostLabel(displayLink);
      if (safeHref) {
        metaChips.push(`<a class="hr-drawer-link-chip" href="${escLastHtml(safeHref)}" target="_blank" rel="noopener" title="${escLastHtml(displayLink)}">${escLastHtml(hostTxt)} ↗</a>`);
      } else {
        metaChips.push(`<span class="hr-drawer-meta-chip" title="${escLastHtml(displayLink)}">${escLastHtml(hostTxt)}</span>`);
      }
    }

    const bodyHtml = [
      fromArchNote,
      metaChips.length ? `<div class="hr-drawer-meta-bar">${metaChips.join('')}</div>` : '',
      buildExpandableChipsHtml(texts, 4, 'Этапы'),
      buildExpandableChipsHtml(cities, 12, 'Города')
    ].filter(Boolean).join('');
    return bodyHtml || '<div class="hr-drawer-empty-note">Пустой фильтр</div>';
  }

  function restoreDrawerItems(subset, mode, isGroupAction) {
    const listToRestore = (Array.isArray(subset) ? subset : []).filter(Boolean);
    if (!listToRestore.length) return;
    if (document.documentElement.classList.contains('run-locked')) return;
    if (mode === 'trash') {
      listToRestore.forEach((it) => cancelPendingUndoDelete(it.id));
    }
    const storageKey = mode === 'trash' ? 'trashedRules' : 'archivedRules';
    const removeIds = new Set(listToRestore.map(it => it.id));

    if (mode === 'trash') {
      const toArchive = listToRestore.filter(it => !!it.fromArchive);
      const toMain = listToRestore.filter(it => !it.fromArchive);
      if (toArchive.length && !toMain.length) {
        chrome.storage.local.get(['trashedRules', 'archivedRules', 'landingGroups'], (st) => {
          const trashNorm = normalizeAndCleanDrawerList(st.trashedRules, 'trash', st.landingGroups);
          const archNorm = normalizeAndCleanDrawerList(st.archivedRules, 'archive', st.landingGroups);
          const nextTrash = trashNorm.items.filter(x => x && !removeIds.has(x.id));
          const nowTs = Date.now();
          const backItems = toArchive.map((it) => {
            const copy = Object.assign({}, it);
            delete copy.deletedAt;
            delete copy.deletedAtTs;
            delete copy.fromArchive;
            if (!copy.archivedAt) copy.archivedAt = formatDrawerDateShort(nowTs);
            if (!copy.archivedAtTs) copy.archivedAtTs = nowTs;
            return copy;
          });
          const backIds = new Set(backItems.map(x => x.id));
          const nextArch = backItems.concat(archNorm.items.filter(x => x && !backIds.has(x.id)));
          chrome.storage.local.set({ trashedRules: nextTrash, archivedRules: nextArch }, () => {
            syncHrDrawerBadges();
            renderDrawer('trash');
          });
        });
        return;
      }
      if (toArchive.length && toMain.length) {
        // Mixed group in Trash: return archived ones to Archive and non-archived ones to main list
        chrome.storage.local.get(['trashedRules', 'archivedRules', 'highlightRules', 'landingGroups'], (st) => {
          const trashNorm = normalizeAndCleanDrawerList(st.trashedRules, 'trash', st.landingGroups);
          const archNorm = normalizeAndCleanDrawerList(st.archivedRules, 'archive', st.landingGroups);
          const mainGroups = Array.isArray(st.landingGroups) ? st.landingGroups.slice() : [];
          const mainRules = Array.isArray(st.highlightRules) ? st.highlightRules.slice() : [];
          const nowTs = Date.now();
          const backToArch = toArchive.map((it) => {
            const copy = Object.assign({}, it);
            delete copy.deletedAt;
            delete copy.deletedAtTs;
            delete copy.fromArchive;
            if (!copy.archivedAt) copy.archivedAt = formatDrawerDateShort(nowTs);
            if (!copy.archivedAtTs) copy.archivedAtTs = nowTs;
            return copy;
          });
          const backIds = new Set(backToArch.map(x => x.id));
          const nextArch = backToArch.concat(archNorm.items.filter(x => x && !backIds.has(x.id)));
          const nextTrash = trashNorm.items.filter(x => x && !removeIds.has(x.id));
          applyRestoreToMain(toMain, mainRules, mainGroups, isGroupAction);
          chrome.storage.local.set({ trashedRules: nextTrash, archivedRules: nextArch, highlightRules: mainRules, landingGroups: mainGroups }, () => {
            syncHrDrawerBadges();
            closeHrDrawer();
            document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
            restoreOptions();
          });
        });
        return;
      }
    }

    chrome.storage.local.get(['highlightRules', 'landingGroups', storageKey], (st) => {
      const norm = normalizeAndCleanDrawerList(st[storageKey], mode, st.landingGroups);
      const nextList = norm.items.filter(x => x && !removeIds.has(x.id));
      const mainGroups = Array.isArray(st.landingGroups) ? st.landingGroups.slice() : [];
      const mainRules = Array.isArray(st.highlightRules) ? st.highlightRules.slice() : [];
      applyRestoreToMain(listToRestore, mainRules, mainGroups, isGroupAction);
      const payload = { highlightRules: mainRules, landingGroups: mainGroups };
      payload[storageKey] = nextList;
      chrome.storage.local.set(payload, () => {
        syncHrDrawerBadges();
        closeHrDrawer();
        document.querySelectorAll('#rules-container .rule, #rules-container .group-caption').forEach(el => el.remove());
        restoreOptions();
      });
    });
  }

  function applyRestoreToMain(items, mainRules, mainGroups, isGroupAction) {
    let lastGroupId = '';
    let lastRuleId = '';
    items.forEach((item) => {
      if (!item) return;
      const cleanRule = Object.assign({}, item);
      const gName = String(item.groupName || '').trim();
      const gIdRaw = (item.groupId && item.groupId !== SINK_GROUP_ID) ? String(item.groupId) : '';
      const gColor = item.groupColor || '';
      const gDist = item.groupDistMode === 'balanced' ? 'balanced' : 'order';

      if (gName || gIdRaw) {
        let existingGroup = gIdRaw ? mainGroups.find(g => g && g.id === gIdRaw && g.id !== SINK_GROUP_ID) : null;
        if (!existingGroup && gName) {
          const nameLow = gName.toLowerCase();
          existingGroup = mainGroups.find(g => g && g.id !== SINK_GROUP_ID && String(g.name || '').trim().toLowerCase() === nameLow);
        }
        let targetGroupId = '';
        if (existingGroup) {
          targetGroupId = existingGroup.id;
        } else {
          targetGroupId = gIdRaw || newItemId();
          if (mainGroups.some(g => g && g.id === targetGroupId)) targetGroupId = newItemId();
          const gObj = { id: targetGroupId, name: gName || 'Группа' };
          if (gDist === 'balanced') gObj.distributionMode = 'balanced';
          if (gColor) gObj.color = gColor;
          const sinkIdx = mainGroups.findIndex(g => g && g.id === SINK_GROUP_ID);
          if (sinkIdx >= 0) mainGroups.splice(sinkIdx, 0, gObj);
          else mainGroups.push(gObj);
        }
        cleanRule.groupId = targetGroupId;
        lastGroupId = targetGroupId;
      } else {
        delete cleanRule.groupId;
      }

      delete cleanRule.kind;
      delete cleanRule.groupName;
      delete cleanRule.groupColor;
      delete cleanRule.groupDistMode;
      delete cleanRule.deletedAt;
      delete cleanRule.deletedAtTs;
      delete cleanRule.archivedAt;
      delete cleanRule.archivedAtTs;
      delete cleanRule.fromArchive;
      delete cleanRule.collapsed;
      if (!cleanRule.id || mainRules.some(mr => mr && mr.id === cleanRule.id)) {
        cleanRule.id = newItemId();
      }
      mainRules.push(cleanRule);
      lastRuleId = cleanRule.id;
    });

    if (isGroupAction && lastGroupId) {
      window.__hrPendingRestoreGroupId = lastGroupId;
    } else if (lastRuleId) {
      window.__hrPendingRestoreFocusId = lastRuleId;
    } else if (lastGroupId) {
      window.__hrPendingRestoreGroupId = lastGroupId;
    }
  }

  function deleteDrawerItems(subset, mode) {
    const listToDelete = (Array.isArray(subset) ? subset : []).filter(Boolean);
    if (!listToDelete.length) return;
    if (document.documentElement.classList.contains('run-locked')) return;
    playNotificationSound('ui-reset');
    const delIds = new Set(listToDelete.map(it => it.id));

    if (mode === 'archive') {
      chrome.storage.local.get(['archivedRules', 'trashedRules', 'landingGroups'], (st) => {
        const archNorm = normalizeAndCleanDrawerList(st.archivedRules, 'archive', st.landingGroups);
        const trashNorm = normalizeAndCleanDrawerList(st.trashedRules, 'trash', st.landingGroups);
        const nextArch = archNorm.items.filter(x => x && !delIds.has(x.id));
        const nowTs = Date.now();
        const delStr = formatDrawerDateShort(nowTs);
        const movedCopies = listToDelete.map((it) => Object.assign({}, it, {
          fromArchive: true,
          deletedAt: delStr,
          deletedAtTs: nowTs
        }));
        const nextTrash = movedCopies.concat(trashNorm.items.filter(x => x && !delIds.has(x.id)));
        chrome.storage.local.set({ archivedRules: nextArch, trashedRules: nextTrash }, () => {
          syncHrDrawerBadges();
          renderDrawer('archive');
        });
      });
    } else {
      listToDelete.forEach((it) => cancelPendingUndoDelete(it.id));
      chrome.storage.local.get(['trashedRules', 'landingGroups'], (st) => {
        const trashNorm = normalizeAndCleanDrawerList(st.trashedRules, 'trash', st.landingGroups);
        const nextTrash = trashNorm.items.filter(x => x && !delIds.has(x.id));
        chrome.storage.local.set({ trashedRules: nextTrash }, () => {
          syncHrDrawerBadges();
          renderDrawer('trash');
        });
      });
    }
  }

  const DRAWER_RESTORE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"></polyline><path d="M20 20v-7a4 4 0 0 0-4-4H4"></path></svg>';
  const DRAWER_TRASH_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>';
  const DRAWER_CHEVRON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

  function buildDrawerRuleCard(item, mode, inGroup, showOriginPill) {
    const isFromArchive = mode === 'trash' && !!item.fromArchive;
    const card = document.createElement('div');
    card.className = 'hr-drawer-card' + (inGroup ? ' is-in-group' : '');

    const head = document.createElement('div');
    head.className = 'hr-drawer-card-head';
    const dateVal = mode === 'trash' ? item.deletedAt : item.archivedAt;
    if (dateVal) head.title = (mode === 'trash' ? 'Удалён · ' : 'Архив · ') + dateVal;

    const chevron = document.createElement('span');
    chevron.className = 'hr-drawer-chevron';
    chevron.innerHTML = DRAWER_CHEVRON_SVG;
    const ruleHex = String(item.color || '').trim();
    if (ruleHex) {
      const lum = colorLuminance(ruleHex);
      chevron.style.background = ruleHex;
      chevron.style.borderColor = lum > 0.9 ? 'rgba(0,0,0,0.15)' : 'transparent';
      chevron.style.color = lum < 0.55 ? '#ffffff' : '#1a202c';
      chevron.classList.add('colored');
    }

    const name = document.createElement('span');
    name.className = 'hr-drawer-name';
    name.textContent = item.name || 'Без названия';

    head.append(chevron, name);

    if (isFromArchive && showOriginPill) {
      const originPill = document.createElement('span');
      originPill.className = 'hr-drawer-pill is-from-archive';
      originPill.title = 'Удалён из Архива — при нажатии «Вернуть» переместится обратно в Архив';
      originPill.textContent = 'Из архива';
      head.appendChild(originPill);
    }

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'hr-drawer-card-actions';

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'hr-drawer-restore-btn';
    const restoreTitle = isFromArchive ? 'Вернуть в Архив' : 'Вернуть в список';
    restoreBtn.title = restoreTitle;
    restoreBtn.setAttribute('aria-label', restoreTitle);
    restoreBtn.innerHTML = DRAWER_RESTORE_SVG;
    restoreBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      restoreDrawerItems([item], mode, false);
    });
    actionsWrap.appendChild(restoreBtn);

    const delItemBtn = document.createElement('button');
    delItemBtn.type = 'button';
    delItemBtn.className = 'hr-drawer-del-btn';
    const delTitle = mode === 'trash' ? 'Удалить навсегда' : 'Удалить в Корзину';
    delItemBtn.title = delTitle;
    delItemBtn.setAttribute('aria-label', delTitle);
    delItemBtn.innerHTML = DRAWER_TRASH_SVG;
    delItemBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      triggerTwoClickConfirm(delItemBtn, () => {
        deleteDrawerItems([item], mode);
      }, { confirmTitle: mode === 'trash' ? 'Нажмите ещё раз, чтобы удалить навсегда' : 'Нажмите ещё раз, чтобы удалить в Корзину' });
    });
    actionsWrap.appendChild(delItemBtn);
    head.appendChild(actionsWrap);

    const body = document.createElement('div');
    body.className = 'hr-drawer-card-body';
    body.hidden = true;
    body.innerHTML = formatRulePreview(item, mode);
    body.querySelectorAll('.hr-drawer-more-chip').forEach((moreChip) => {
      moreChip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const extra = moreChip.previousElementSibling;
        if (!extra || !extra.classList.contains('hr-drawer-tags-extra')) return;
        const willShow = Boolean(extra.hidden);
        extra.hidden = !willShow;
        const cnt = moreChip.getAttribute('data-more-count') || '';
        moreChip.textContent = willShow ? 'Свернуть' : `+${cnt} ещё`;
      });
    });

    head.addEventListener('click', (ev) => {
      if (ev.target.closest('.hr-drawer-card-actions')) return;
      const willOpen = Boolean(body.hidden);
      const scope = card.parentElement || drawerListEl;
      scope.querySelectorAll(':scope > .hr-drawer-card').forEach((c) => {
        c.classList.remove('is-open');
        const b = c.querySelector('.hr-drawer-card-body');
        if (b) b.hidden = true;
      });
      body.hidden = !willOpen;
      card.classList.toggle('is-open', willOpen);
      if (willOpen) {
        setTimeout(() => {
          if (!drawerListEl) return;
          const cRect = card.getBoundingClientRect();
          const pRect = drawerListEl.getBoundingClientRect();
          if (cRect.bottom > pRect.bottom - 8) {
            drawerListEl.scrollBy({ top: cRect.bottom - pRect.bottom + 12, behavior: 'smooth' });
          } else if (cRect.top < pRect.top + 8) {
            drawerListEl.scrollBy({ top: cRect.top - (pRect.top + 8), behavior: 'smooth' });
          }
        }, 30);
      }
    });

    card.append(head, body);
    return card;
  }

  function renderDrawer(mode) {
    if (!drawerEl || !drawerListEl || !drawerTitleEl) return;
    closeAllLandingPopovers('drawer');
    activeDrawerMode = mode;
    const storageKey = mode === 'trash' ? 'trashedRules' : 'archivedRules';
    drawerEl.dataset.mode = mode;
    drawerTitleEl.textContent = mode === 'trash' ? 'КОРЗИНА ФИЛЬТРОВ' : 'АРХИВ ФИЛЬТРОВ';
    if (dockArchiveBtn) dockArchiveBtn.classList.toggle('drawer-open', mode === 'archive');
    if (dockTrashBtn) dockTrashBtn.classList.toggle('drawer-open', mode === 'trash');
    if (drawerClearBtn) drawerClearBtn.hidden = mode !== 'trash';

    chrome.storage.local.get([storageKey, 'landingGroups'], (res) => {
      const norm = normalizeAndCleanDrawerList(res && res[storageKey], mode, res && res.landingGroups);
      if (norm.changed) {
        const patch = {};
        patch[storageKey] = norm.items;
        chrome.storage.local.set(patch, () => syncHrDrawerBadges());
      }
      const items = norm.items;
      if (drawerClearBtn && mode === 'trash') drawerClearBtn.hidden = items.length === 0;
      drawerListEl.innerHTML = '';
      if (!items.length) {
        drawerListEl.innerHTML = `<div class="hr-drawer-empty">${mode === 'trash' ? 'Корзина пуста' : 'Архив пуст'}</div>`;
        drawerEl.classList.add('open');
        return;
      }

      // Группируем фильтры в единые папки (автосклейка по groupId или названию группы)
      const buckets = [];
      const bucketByKey = new Map();
      const ungrouped = [];

      items.forEach((it) => {
        if (!it) return;
        const gName = String(it.groupName || '').trim();
        const gId = (it.groupId && it.groupId !== SINK_GROUP_ID) ? String(it.groupId) : '';
        if (!gName && !gId) {
          ungrouped.push(it);
          return;
        }
        let b = gId ? bucketByKey.get('id:' + gId) : null;
        if (!b && gName) b = bucketByKey.get('nm:' + gName.toLowerCase());
        if (!b) {
          const bKey = gId ? ('id:' + gId) : ('nm:' + gName.toLowerCase());
          b = {
            key: bKey,
            groupId: gId,
            groupName: gName || 'Группа',
            groupColor: it.groupColor || '',
            groupDistMode: it.groupDistMode === 'balanced' ? 'balanced' : 'order',
            items: []
          };
          buckets.push(b);
          if (gId) bucketByKey.set('id:' + gId, b);
          if (gName) bucketByKey.set('nm:' + gName.toLowerCase(), b);
        } else {
          if (!b.groupColor && it.groupColor) b.groupColor = it.groupColor;
          if (!b.groupId && gId) {
            b.groupId = gId;
            bucketByKey.set('id:' + gId, b);
          }
          if (gName) bucketByKey.set('nm:' + gName.toLowerCase(), b);
        }
        b.items.push(it);
      });

      buckets.forEach((bucket) => {
        const isOpen = openDrawerGroupKeys.has(bucket.key);
        const allFromArch = mode === 'trash' && bucket.items.every(x => !!x.fromArchive);
        const mixedFromArch = mode === 'trash' && !allFromArch && bucket.items.some(x => !!x.fromArchive);

        const box = document.createElement('div');
        box.className = 'hr-drawer-group-box' + (isOpen ? ' is-open' : '');
        applyGroupColorToDrawerEl(box, bucket.groupColor);

        const head = document.createElement('div');
        head.className = 'hr-drawer-group-head';
        const latestDate = bucket.items.map(x => (mode === 'trash' ? x.deletedAt : x.archivedAt)).find(Boolean) || '';
        const distTitle = bucket.groupDistMode === 'balanced' ? 'Равномерно' : 'По порядку';
        head.title = `${distTitle}${latestDate ? ' · ' + (mode === 'trash' ? 'Удалено ' : 'Архив ') + latestDate : ''}`;

        const folderIcon = document.createElement('span');
        folderIcon.className = 'hr-drawer-folder-toggle';
        folderIcon.innerHTML = GROUP_CHEVRON;

        const nameEl = document.createElement('span');
        nameEl.className = 'hr-drawer-group-name';
        nameEl.textContent = bucket.groupName;

        const cntPill = document.createElement('span');
        cntPill.className = 'hr-drawer-pill';
        cntPill.textContent = String(bucket.items.length);

        head.append(folderIcon, nameEl, cntPill);

        if (allFromArch) {
          const originPill = document.createElement('span');
          originPill.className = 'hr-drawer-pill is-from-archive';
          originPill.title = 'Удалена из Архива — при возврате переместится обратно в Архив';
          originPill.textContent = 'Из архива';
          head.appendChild(originPill);
        }

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'hr-drawer-card-actions';

        const restoreGrpBtn = document.createElement('button');
        restoreGrpBtn.type = 'button';
        restoreGrpBtn.className = 'hr-drawer-restore-btn';
        const rTitle = allFromArch ? 'Вернуть группу в Архив' : 'Вернуть всю группу';
        restoreGrpBtn.title = rTitle;
        restoreGrpBtn.setAttribute('aria-label', rTitle);
        restoreGrpBtn.innerHTML = DRAWER_RESTORE_SVG;
        restoreGrpBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          restoreDrawerItems(bucket.items, mode, true);
        });
        actionsWrap.appendChild(restoreGrpBtn);

        const delGrpBtn = document.createElement('button');
        delGrpBtn.type = 'button';
        delGrpBtn.className = 'hr-drawer-del-btn';
        const dTitle = mode === 'trash' ? 'Удалить группу навсегда' : 'Удалить группу в Корзину';
        delGrpBtn.title = dTitle;
        delGrpBtn.setAttribute('aria-label', dTitle);
        delGrpBtn.innerHTML = DRAWER_TRASH_SVG;
        delGrpBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (document.documentElement.classList.contains('run-locked')) return;
          triggerTwoClickConfirm(delGrpBtn, () => {
            deleteDrawerItems(bucket.items, mode);
          }, { confirmTitle: mode === 'trash' ? 'Нажмите ещё раз, чтобы удалить группу навсегда' : 'Нажмите ещё раз, чтобы удалить группу в Корзину' });
        });
        actionsWrap.appendChild(delGrpBtn);
        head.appendChild(actionsWrap);

        const bodyWrap = document.createElement('div');
        bodyWrap.className = 'hr-drawer-group-items';
        bodyWrap.hidden = !isOpen;
        bucket.items.forEach((it) => {
          bodyWrap.appendChild(buildDrawerRuleCard(it, mode, true, mixedFromArch));
        });

        head.addEventListener('click', (ev) => {
          if (ev.target.closest('.hr-drawer-card-actions')) return;
          const willOpen = Boolean(bodyWrap.hidden);
          bodyWrap.hidden = !willOpen;
          box.classList.toggle('is-open', willOpen);
          if (willOpen) openDrawerGroupKeys.add(bucket.key);
          else openDrawerGroupKeys.delete(bucket.key);
        });

        box.append(head, bodyWrap);
        drawerListEl.appendChild(box);
      });

      if (ungrouped.length) {
        if (buckets.length) {
          const sepLabel = document.createElement('div');
          sepLabel.className = 'hr-drawer-section-label';
          sepLabel.textContent = 'Без группы';
          drawerListEl.appendChild(sepLabel);
        }
        ungrouped.forEach((it) => {
          drawerListEl.appendChild(buildDrawerRuleCard(it, mode, false, true));
        });
      }

      drawerEl.classList.add('open');
    });
  }

  if (dockArchiveBtn) {
    dockArchiveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      if (drawerEl && drawerEl.classList.contains('open') && activeDrawerMode === 'archive') {
        closeHrDrawer();
        return;
      }
      renderDrawer('archive');
    });
  }
  if (dockTrashBtn) {
    dockTrashBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      if (drawerEl && drawerEl.classList.contains('open') && activeDrawerMode === 'trash') {
        closeHrDrawer();
        return;
      }
      renderDrawer('trash');
    });
  }
  if (drawerCloseBtn) {
    drawerCloseBtn.addEventListener('click', closeHrDrawer);
  }
  if (drawerClearBtn) {
    drawerClearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.documentElement.classList.contains('run-locked')) return;
      triggerTwoClickConfirm(drawerClearBtn, () => {
        playNotificationSound('ui-reset');
        cancelPendingUndoDelete();
        chrome.storage.local.set({ trashedRules: [] }, () => {
          syncHrDrawerBadges();
          renderDrawer('trash');
        });
      }, { confirmTitle: 'Нажмите ещё раз, чтобы очистить всю Корзину' });
    });
  }
})();
