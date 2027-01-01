/* HR Highlighter Pro — UI-доработки: подсказки нижней панели и подписи для экранных программ чтения.
   Подключается после options.js. Логику расширения не меняет. */
(function () {
  'use strict';

  var DOCK = '.grouped-bar .bar-icon-btn';

  function textOf(n) {
    return ((n && n.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function parts(t) {
    return String(t || '').split(/\s*\|\s*/).filter(Boolean);
  }

  // Кнопки нижней панели: title -> быстрая подсказка (data-tip) + aria-label
  function convertDockTitle(el) {
    if (!el.hasAttribute('title')) return;
    var t = el.getAttribute('title');
    if (!t) {
      el.removeAttribute('title');
      el.removeAttribute('data-tip');
      return;
    }
    var p = parts(t);
    el.setAttribute('data-tip', p.join('\n'));
    el.setAttribute('aria-label', p[0] || t);
    el.removeAttribute('title');
  }

  function convertAllDock() {
    document.querySelectorAll(DOCK).forEach(convertDockTitle);
  }

  // Подпись для поля: title -> placeholder -> ближайший заголовок поля рядом
  function guessFieldLabel(el) {
    var t = el.getAttribute('title');
    if (t) return parts(t)[0];
    if (el.placeholder) return el.placeholder;
    var n = el;
    for (var i = 0; i < 4 && n && n !== document.body; i++, n = n.parentElement) {
      var p = n.previousElementSibling;
      var guard = 0;
      while (p && guard++ < 3) {
        var isLabelish = p.tagName === 'LABEL' || /(^|[\s-_])(field-label|label|caption|title|head)([\s-_]|$)/i.test(String(p.className || ''));
        if (isLabelish && !p.querySelector('input,select,textarea,button')) {
          var s = textOf(p);
          if (s && s.length <= 60) return s;
        }
        p = p.previousElementSibling;
      }
    }
    return '';
  }

  function fixA11y() {
    // Кнопки только со значком
    document.querySelectorAll('button:not([aria-label]), [role="button"]:not([aria-label])').forEach(function (b) {
      if (textOf(b)) return;
      var t = b.getAttribute('title') || b.getAttribute('data-tip');
      if (!t) {
        var img = b.querySelector('img[alt]');
        if (img) t = img.getAttribute('alt');
      }
      if (t) b.setAttribute('aria-label', parts(t)[0]);
    });
    // Поля без подписи
    document.querySelectorAll('input:not([type="hidden"]):not([type="file"]):not([aria-label]):not([aria-labelledby]), select:not([aria-label]):not([aria-labelledby]), textarea:not([aria-label]):not([aria-labelledby])').forEach(function (f) {
      if ((f.labels && f.labels.length) || f.closest('label')) return;
      var s = guessFieldLabel(f);
      if (s) f.setAttribute('aria-label', s);
    });
  }

  var timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      convertAllDock();
      fixA11y();
    }, 250);
  }

  function parseVer(v) {
    return String(v || '').trim().replace(/^v/i, '').split('.').map(function (n) { return parseInt(n, 10) || 0; });
  }

  function isNewerVer(remoteVer, localVer) {
    var a = parseVer(remoteVer);
    var b = parseVer(localVer);
    var len = Math.max(a.length, b.length);
    for (var i = 0; i < len; i++) {
      var x = a[i] || 0;
      var y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }

  function syncUpdateToastVisibility() {
    var undo = document.getElementById('undo-delete-toast');
    var undoVisible = !!(undo && !undo.hidden);
    var anyPopoverOpen = !!document.querySelector(
      '.landing-export-row.open, .landing-search-row.open, #dock-backup-row.open, #notif-popover-wrap.open'
    );
    var vis = (undoVisible || anyPopoverOpen) ? 'hidden' : 'visible';
    ['hr-update-toast', 'hr-post-update-toast'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.visibility = vis;
    });
  }

  function renderPostUpdateToast() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['pendingPostUpdateToast', 'gasScriptVersionStatus'], function (st) {
      if (chrome.runtime && chrome.runtime.lastError) return;
      var existing = document.getElementById('hr-post-update-toast');
      var info = st && st.pendingPostUpdateToast;
      // Если уже показана плашка нового доступного обновления — не дублируем две плашки
      if (!info || !info.version || document.getElementById('hr-update-toast')) {
        if (existing) existing.remove();
        return;
      }
      var gasSt = st && st.gasScriptVersionStatus;
      var showGasHint = !!(gasSt && gasSt.outdated) || (!!info.hasGasUrl && (!gasSt || gasSt.outdated !== false));

      if (existing) existing.remove();
      var toast = document.createElement('div');
      toast.id = 'hr-post-update-toast';
      toast.className = 'hr-update-toast';
      toast.setAttribute('role', 'status');

      var notes = document.createElement('div');
      notes.className = 'hr-update-notes-body';
      notes.hidden = true;
      var notesText = String(info.notes || 'Расширение успешно обновлено.');
      if (showGasHint) {
        notesText += '\n\n⚠️ Рекомендуется обновить Google Apps Script в таблице (Управление развёртываниями → Изменить → Новая версия).';
      }
      notes.textContent = notesText;

      var row = document.createElement('div');
      row.className = 'hr-update-toast-row';

      var txt = document.createElement('span');
      txt.className = 'hr-update-toast-text';
      txt.textContent = showGasHint
        ? ('Обновлено до v' + info.version + ' · Обновите скрипт БД')
        : ('Обновлено до v' + info.version);

      var actions = document.createElement('div');
      actions.className = 'hr-update-toast-actions';

      var notesBtn = document.createElement('button');
      notesBtn.type = 'button';
      notesBtn.className = 'hr-update-notes-btn';
      notesBtn.textContent = 'Что нового';
      notesBtn.addEventListener('click', function () {
        notes.hidden = !notes.hidden;
        notesBtn.textContent = notes.hidden ? 'Что нового' : 'Скрыть';
      });

      var close = document.createElement('button');
      close.type = 'button';
      close.className = 'hr-update-close-btn';
      close.setAttribute('aria-label', 'Закрыть уведомление об обновлении');
      close.textContent = '×';
      close.addEventListener('click', function () {
        chrome.storage.local.remove('pendingPostUpdateToast', function () {
          void (chrome.runtime && chrome.runtime.lastError);
        });
        toast.remove();
      });

      actions.appendChild(notesBtn);
      actions.appendChild(close);
      row.appendChild(txt);
      row.appendChild(actions);
      toast.appendChild(notes);
      toast.appendChild(row);
      document.body.appendChild(toast);
      syncUpdateToastVisibility();
    });
  }

  function renderUpdateToast(forceShow) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || !chrome.runtime || !chrome.runtime.getManifest) return;
    chrome.storage.local.get(['availableUpdate', 'dismissedUpdateTag'], function (st) {
      if (chrome.runtime.lastError) return;
      var existing = document.getElementById('hr-update-toast');
      var info = st && st.availableUpdate;
      var localVer = chrome.runtime.getManifest().version || '0';
      var verBtn = document.getElementById('hr-version-btn');
      var hasNew = !!(info && info.tag && isNewerVer(info.tag, localVer));
      if (verBtn) {
        verBtn.classList.toggle('is-update', hasNew);
      }
      if (!hasNew || (!forceShow && st.dismissedUpdateTag === info.tag)) {
        if (existing) existing.remove();
        return;
      }
      if (existing) {
        existing.remove();
      }
      var toast = document.createElement('div');
      toast.id = 'hr-update-toast';
      toast.className = 'hr-update-toast';
      toast.setAttribute('role', 'status');

      var notes = document.createElement('div');
      notes.className = 'hr-update-notes-body';
      notes.hidden = true;
      notes.textContent = info.body || 'Описание изменений не указано.';

      var row = document.createElement('div');
      row.className = 'hr-update-toast-row';

      var txt = document.createElement('span');
      txt.className = 'hr-update-toast-text';
      txt.textContent = 'Доступно обновление ' + info.tag;

      var actions = document.createElement('div');
      actions.className = 'hr-update-toast-actions';

      var notesBtn = document.createElement('button');
      notesBtn.type = 'button';
      notesBtn.className = 'hr-update-notes-btn';
      notesBtn.textContent = 'Что нового';
      notesBtn.addEventListener('click', function () {
        notes.hidden = !notes.hidden;
        notesBtn.textContent = notes.hidden ? 'Что нового' : 'Скрыть';
      });

      var link = document.createElement('a');
      link.className = 'hr-update-dl-link';
      link.href = info.url || 'https://github.com/C1ickbate/hr-highlighter-pro/releases/latest';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Скачать';

      var close = document.createElement('button');
      close.type = 'button';
      close.className = 'hr-update-close-btn';
      close.setAttribute('aria-label', 'Скрыть уведомление об обновлении');
      close.textContent = '×';
      close.addEventListener('click', function () {
        chrome.storage.local.set({ dismissedUpdateTag: info.tag }, function () {
          void chrome.runtime.lastError;
        });
        toast.remove();
      });

      actions.appendChild(notesBtn);
      actions.appendChild(link);
      actions.appendChild(close);
      row.appendChild(txt);
      row.appendChild(actions);
      toast.appendChild(notes);
      toast.appendChild(row);
      document.body.appendChild(toast);
      syncUpdateToastVisibility();
    });
  }

  function initVersionButton() {
    var btn = document.getElementById('hr-version-btn');
    if (!btn || typeof chrome === 'undefined' || !chrome.runtime) return;
    var ver = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '';
    var defaultLabel = ver ? 'v' + ver : btn.textContent;
    btn.textContent = defaultLabel;
    var resetTimer = null;

    btn.addEventListener('click', function () {
      if (btn.classList.contains('is-checking')) return;
      clearTimeout(resetTimer);
      btn.classList.remove('is-ok', 'is-err');
      btn.classList.add('is-checking');
      btn.textContent = 'Проверяю…';

      chrome.runtime.sendMessage({ action: 'checkForUpdatesNow' }, function (resp) {
        btn.classList.remove('is-checking');
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          btn.classList.add('is-err');
          btn.textContent = 'Ошибка';
          resetTimer = setTimeout(function () {
            btn.classList.remove('is-err');
            btn.textContent = defaultLabel;
          }, 2500);
          return;
        }
        if (resp.update) {
          btn.classList.add('is-update');
          btn.textContent = defaultLabel;
          renderUpdateToast(true);
        } else {
          btn.classList.add('is-ok');
          btn.textContent = 'Актуально';
          resetTimer = setTimeout(function () {
            btn.classList.remove('is-ok');
            btn.textContent = defaultLabel;
          }, 2500);
        }
      });
    });
  }

  function init() {
    convertAllDock();
    fixA11y();
    initVersionButton();
    renderUpdateToast(false);
    renderPostUpdateToast();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area === 'local' && (changes.pendingPostUpdateToast || changes.gasScriptVersionStatus)) {
          renderPostUpdateToast();
        }
      });
    }

    new MutationObserver(function () {
      syncUpdateToastVisibility();
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'class']
    });

    // Когда options.js меняет title кнопки панели — снова превращаем в быструю подсказку
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        var el = m.target;
        if (el && el.matches && el.matches(DOCK)) convertDockTitle(el);
      });
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['title'] });

    // Новые карточки фильтров, окна и т.п. — подписываем после отрисовки
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
