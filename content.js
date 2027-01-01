// Строгая проверка домена: точное совпадение или поддомен (а не просто «содержит строку»)
const hrHostIs = (d) => window.location.hostname === d || window.location.hostname.endsWith('.' + d);
const isKuper = hrHostIs('crm.kuper.ru');
const isKuperCpaTracker = hrHostIs('cpa.kuper.ru');
const isKuperRabota = !isKuper && !isKuperCpaTracker && hrHostIs('kuper.ru') && window.location.pathname.includes('/rabota');
const isLarina = hrHostIs('job-larina.ru');
const isRabotaVkusvill = hrHostIs('rabota-vkusvill.ru');
const isVkusvill = hrHostIs('vkusvill.ru') && !isRabotaVkusvill;
const isLeadsTracker = hrHostIs('pxl.leads.su');
const isYandexForms = hrHostIs('forms.yandex.ru');
const isEfin = hrHostIs('team.efin.ru');
const isStaffJet = hrHostIs('staffjet.ru');
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Удержание экрана включённым на активной вкладке CRM или лендинга во время парсинга / автоотправки
const isExtensionWorkPage = isKuper || isKuperCpaTracker || isKuperRabota || isLarina || isRabotaVkusvill || isVkusvill || isLeadsTracker || isYandexForms || isEfin || isStaffJet || hrHostIs('hh.ru') || window.location.hostname.includes('pampadu') || window.location.hostname.includes('ozon') || (window.location.hash && window.location.hash.includes('hr_'));
if (isExtensionWorkPage && window === window.top && typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
  let contentWakeLock = null;
  let wantContentWakeLock = false;
  const syncContentWakeLock = async (shouldKeepAwake) => {
    wantContentWakeLock = !!shouldKeepAwake;
    try {
      if (wantContentWakeLock) {
        if (!contentWakeLock && document.visibilityState === 'visible') {
          const sentinel = await navigator.wakeLock.request('screen');
          contentWakeLock = sentinel;
          sentinel.addEventListener('release', () => {
            if (contentWakeLock === sentinel) contentWakeLock = null;
          });
        }
      } else if (contentWakeLock) {
        const old = contentWakeLock;
        contentWakeLock = null;
        await old.release();
      }
    } catch (_) {}
  };
  const applyPipelineWakeState = (st) => {
    const active = !!(st && ((st.parsing && !st.parsePaused) || (st.dispatching && !st.paused)));
    syncContentWakeLock(active);
  };
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['pipelineState'], (res) => {
      void chrome.runtime?.lastError;
      applyPipelineWakeState(res && res.pipelineState);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.pipelineState) {
        applyPipelineWakeState(changes.pipelineState.newValue);
      }
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantContentWakeLock && !contentWakeLock) {
      syncContentWakeLock(true);
    }
  });
}

if (!isKuper) {
  // ==========================================
  // ЦЕЛЕВОЙ САЙТ (Формы Озон, ВкусВилл и т.д.)
  // ==========================================
  function setNativeValue(element, value) {
    if (!element || !value) return;
    const valueSetter = Object.getOwnPropertyDescriptor(element, 'value')?.set;
    const prototype = Object.getPrototypeOf(element);
    const prototypeValueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    
    if (valueSetter && valueSetter !== prototypeValueSetter) valueSetter.call(element, value);
    else if (prototypeValueSetter) prototypeValueSetter.call(element, value);
    else element.value = value;
    
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Упрощённая нормализация текста для сверки названия города (регистр, "ё", лишние символы не мешают сравнению)
  function normalizeCityText(str) {
    return (str || '').toString().toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  }

  // Генератор правдоподобной даты совершеннолетнего возраста (18–35 лет)
  function getRandomBirthdateString() {
    const currentYear = new Date().getFullYear();
    const yMax = currentYear - 18;
    const yMin = currentYear - 35;
    const now = new Date();
    let month = String(now.getMonth() + 1).padStart(2, '0');
    let day = String(now.getDate()).padStart(2, '0');
    function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0); }
    if (month === '02' && day === '29' && !isLeap(yMax)) { month = '02'; day = '28'; }
    const maxDateObj = new Date(`${yMax}-${month}-${day}`);
    const minDateObj = new Date(`${yMin}-${month}-${day}`);
    const diffDays = Math.floor((maxDateObj - minDateObj) / (1000 * 60 * 60 * 24));
    const randomDays = Math.floor(Math.random() * (diffDays + 1));
    const targetDate = new Date(minDateObj.getTime());
    targetDate.setDate(minDateObj.getDate() + randomDays);
    const dd = String(targetDate.getDate()).padStart(2, '0');
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const yyyy = targetDate.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }

  function parseHrManualHash() {
    try {
      if (window !== window.top) return null;
      const h = String(window.location.hash || '');
      const idx = h.indexOf('#hr_fill=');
      if (idx === -1) return null;
      let b64 = h.slice(idx + 9).split('&')[0].trim();
      if (!b64) return null;
      b64 = b64.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const jsonStr = new TextDecoder('utf-8').decode(bytes);
      const parsed = JSON.parse(jsonStr);
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (eHist) {}
      return parsed;
    } catch (e) {
      return null;
    }
  }

  let landingAutoSubmitEnabled = false;
  let landingAutoSubmitLoaded = false;
  let landingAutoSubmitPromise = null;
  function ensureLandingAutoSubmitLoaded() {
    if (landingAutoSubmitLoaded) return Promise.resolve();
    if (landingAutoSubmitPromise) return landingAutoSubmitPromise;
    landingAutoSubmitPromise = new Promise((resolve) => {
      chrome.storage.local.get(['landingAutoSubmitEnabled'], (res) => {
        landingAutoSubmitEnabled = !!(res && res.landingAutoSubmitEnabled === true);
        landingAutoSubmitLoaded = true;
        resolve();
      });
    });
    return landingAutoSubmitPromise;
  }
  const landingAutoSubmitReady = new Promise((resolve) => {
    const manualHashData = parseHrManualHash();
    if (manualHashData) {
      ensureLandingAutoSubmitLoaded().then(() => {
        chrome.runtime.sendMessage({ action: 'registerManualSheetFill', data: manualHashData }, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      });
    } else if (isExtensionWorkPage) {
      ensureLandingAutoSubmitLoaded().then(resolve);
    } else {
      resolve();
    }
  });

  function getSubmitButtons() {
    return Array.from(document.querySelectorAll('button, input[type="submit"], a, div')).filter(el => {
      const text = (el.innerText || el.textContent || '').trim().toLowerCase();
      const role = el.getAttribute('role');
      const tag = el.tagName.toLowerCase();
      const rect = el.getBoundingClientRect();
      return (text === 'отправить' || text === 'откликнуться' || text === 'отправить отклик') &&
             (tag === 'button' || tag === 'input' || role === 'button' || el.classList.length > 0) &&
             rect.height > 0;
    });
  }

  function isCaptchaVisible() {
    try {
      const capEl = document.querySelector('[class*="SmartCaptcha" i], [data-testid*="smartcaptcha" i], iframe[src*="smartcaptcha"], iframe[src*="captcha-api.yandex"], iframe[src*="hcaptcha"], iframe[src*="recaptcha"]');
      if (capEl) {
        const r = capEl.getBoundingClientRect();
        if (r.height > 10 && r.width > 10) return true;
      }
      const bodyTxt = (document.body && (document.body.innerText || document.body.textContent) || '').toLowerCase();
      if (bodyTxt.length > 0 && bodyTxt.length < 1500) {
        if (bodyTxt.includes("i'm not a robot") || bodyTxt.includes('yandex smartcaptcha') || bodyTxt.includes('я не робот') || bodyTxt.includes('подтвердите, что запросы отправляли вы')) {
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  let captchaNotifiedThisPage = false;
  async function waitIfCaptchaAndPause() {
    if (!isCaptchaVisible()) return false;
    if (!captchaNotifiedThisPage) {
      captchaNotifiedThisPage = true;
      chrome.runtime.sendMessage({ action: 'landingCaptchaDetected', url: window.location.href }, () => void chrome.runtime.lastError);
    }
    let waitTicks = 0;
    while (isCaptchaVisible() && waitTicks < 600) {
      await sleep(500);
      waitTicks++;
    }
    if (!isCaptchaVisible()) {
      await sleep(350);
      return true;
    }
    return false;
  }

  function wantsAutoSubmit(macroData) {
    return (macroData && macroData.macroAutoSubmit !== undefined)
      ? macroData.macroAutoSubmit === true
      : landingAutoSubmitEnabled;
  }

  function beginAutoFill(macroData) {
    landingAttemptAuto = wantsAutoSubmit(macroData);
    if (!landingAttemptAuto) return Promise.resolve();
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'focusLandingForFill' }, () => {
        void chrome.runtime.lastError;
        setTimeout(resolve, 80);
      });
    });
  }

  function waitForPageFocus() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'focusLandingForFill' }, () => {
        void chrome.runtime.lastError;
        let tries = 0;
        const tick = () => {
          if (document.hasFocus() || tries >= 20) {
            setTimeout(resolve, 60);
            return;
          }
          tries += 1;
          setTimeout(tick, 50);
        };
        tick();
      });
    });
  }

  function releaseLandingFocus() {
    chrome.runtime.sendMessage({ action: 'releaseLandingFocus' }, () => void chrome.runtime.lastError);
  }

  let landingAttemptAuto = false;
  let lateWatchTimer = null;

  function finishLandingSubmit(result, then) {
    const status = result === true || result === 'ok'
      ? 'ok'
      : (result === 'skip' ? 'skip' : (result === 'city_not_found' ? 'city_not_found' : 'fail'));
    releaseLandingFocus();
    chrome.runtime.sendMessage({ action: 'landingSubmitResult', status }, () => {
      if (typeof then === 'function') then();
    });
    if (status === 'fail' || status === 'city_not_found') watchLandingAfterFail();
  }

  function watchLandingAfterFail() {
    if (lateWatchTimer) return;
    lateWatchTimer = setInterval(() => {
      const state = landingAcceptance();
      if (state !== 'ok' && state !== 'skip') return;
      clearInterval(lateWatchTimer);
      lateWatchTimer = null;
      chrome.runtime.sendMessage({
        action: state === 'ok' ? 'landingLateSuccess' : 'landingLateSkip'
      }, () => void chrome.runtime.lastError);
    }, 400);
    window.addEventListener('pagehide', () => {
      if (!lateWatchTimer) return;
      clearInterval(lateWatchTimer);
      lateWatchTimer = null;
    }, { once: true });
  }

  function nodeText(el) {
    return ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
  }

  function hasRateLimitNotice() {
    const body = nodeText(document.body);
    return /пожалуйста,\s*попробуйте\s*позже/i.test(body) ||
           /слишком\s*много\s*запросов/i.test(body) ||
           /превышен\s*лимит/i.test(body);
  }

  function landingAcceptance() {
    if (hasRateLimitNotice()) return 'fail';
    if (/\/success(?:\/|$)/i.test(location.pathname || '')) return 'ok';
    const thanks = document.querySelector('.thanks-modal__title');
    if (thanks && /спасибо за отклик/i.test(nodeText(thanks))) return 'ok';
    const vvTitle = document.querySelector('#js-lk-modal-alert-title');
    const vvText = document.querySelector('#js-lk-modal-alert-text');
    const vvBlob = nodeText(vvTitle) + ' ' + nodeText(vvText);
    if (/спасибо за вашу анкету/i.test(vvBlob)) return 'ok';
    if (/уже получили ваш отклик/i.test(vvBlob) || /повторный можно через/i.test(vvBlob)) return 'skip';
    const headings = document.querySelectorAll('h1, h2, h3');
    for (let i = 0; i < headings.length; i++) {
      if (/отклик отправлен/i.test(nodeText(headings[i]))) return 'ok';
    }
    const kuperSuccess = document.querySelector('[class*="SuccesModal_"], [class*="SuccessModal_"]');
    if (kuperSuccess && kuperSuccess.getBoundingClientRect().height > 0) return 'ok';
    const kuperError = document.querySelector('[class*="ErrorModal_"]');
    if (kuperError && kuperError.getBoundingClientRect().height > 0) return 'skip';
    const body = nodeText(document.body);
    if (/зарегистрируйтесь в приложении,\s*чтобы получать заказы/i.test(body)) return 'ok';
    if (/обязательно для сотрудничества с купером/i.test(body)) return 'ok';
    if (isKuperRabota && /что-то пошло не\s*так/i.test(body)) return 'skip';
    if (/заявка успешно отправлена/i.test(body)) return 'ok';
    if (/с вами свяжется наш менеджер/i.test(body)) return 'ok';
    if (/ваше сообщение отправлено/i.test(body)) return 'ok';
    return '';
  }

  async function waitForLandingAcceptance() {
    const deadline = Date.now() + (isKuperRabota ? 7500 : 5000);
    while (Date.now() < deadline) {
      const state = landingAcceptance();
      if (state === 'ok' || state === 'skip' || state === 'fail') return state;
      await sleep(300);
    }
    return 'fail';
  }

  async function clickThenConfirm(button) {
    if (landingAttemptAuto && (isStaffJet || isYandexForms)) {
      await sleep(1400 + Math.floor(Math.random() * 1400));
    }
    button.click();
    releaseLandingFocus();
    let state = await waitForLandingAcceptance();
    // Автодожим при срабатывании минутного лимита ("Пожалуйста, попробуйте позже")
    let retries = 0;
    while (state === 'fail' && hasRateLimitNotice() && retries < 3) {
      retries += 1;
      await sleep(12000);
      const freshBtns = getSubmitButtons();
      const retryBtn = (button && button.isConnected) ? button : (freshBtns.length ? freshBtns[freshBtns.length - 1] : null);
      if (!retryBtn) break;
      retryBtn.click();
      state = await waitForLandingAcceptance();
    }
    finishLandingSubmit(state);
  }

  async function clickSubmitButtonIfNeeded(macroData) {
    if (!wantsAutoSubmit(macroData)) {
      watchLandingAfterFail();
      return;
    }
    const submitBtns = getSubmitButtons();
    if (submitBtns.length === 0) {
      releaseLandingFocus();
      finishLandingSubmit(false);
      return;
    }
    const targetBtn = submitBtns[submitBtns.length - 1];
    targetBtn.scrollIntoView({ behavior: 'auto', block: 'center' });
    await sleep(200);
    await clickThenConfirm(targetBtn);
  }

  async function executeFullMacro(result) {
    await beginAutoFill(result);
    // Сразу показываем нижнюю часть анкеты без ожидания завершения автозаполнения
    const submitBtns = getSubmitButtons();
    if (submitBtns.length > 0) {
      submitBtns[submitBtns.length - 1].scrollIntoView({ behavior: 'auto', block: 'center' });
    }

    const lastNameEl = document.querySelector('input[name="lastname"]');
    const firstNameEl = document.querySelector('input[name="firstname"]');
    const citizenshipEl = document.querySelector('select[name="citizenship"]');
    const birthdateEl = document.querySelector('input[name="birthdate"]');
    const phoneEl = document.querySelector('input[name="mobile_phone"]');
    const carSelectEl = document.querySelector('select[name="has_own_car"]'); 
    const licenseSelectEl = document.querySelector('select[name="available_drivers_license"]');
    
    const cityEl = document.querySelector('input[name="vacancy_id"]') || 
                   document.querySelector('input[name="city"]') ||
                   document.querySelector('input[name="City"]') ||
                   Array.from(document.querySelectorAll('input')).find(el => {
                       const ph = (el.placeholder || '').toLowerCase();
                       const nm = (el.name || '').toLowerCase();
                       const id = (el.id || '').toLowerCase();
                       return ph.includes('город') || ph.includes('склад') ||
                              nm.includes('city') || nm.includes('warehouse') || nm.includes('sklad') ||
                              id.includes('city') || id.includes('warehouse') || id.includes('sklad');
                   });
    const citySelectEl = !cityEl ? (
      document.querySelector('select[name="vacancy_id"], select[name="city"], select[name="City"], select[name*="warehouse" i], select[name*="sklad" i]') ||
      Array.from(document.querySelectorAll('select')).find(sel => {
        const nm = (sel.name || '').toLowerCase();
        if (nm === 'citizenship' || nm === 'gender' || nm === 'has_own_car' || nm === 'available_drivers_license') return false;
        const ttl = (sel.title || '').toLowerCase();
        const firstOpt = sel.options && sel.options[0] ? (sel.options[0].textContent || '').toLowerCase() : '';
        return ttl.includes('склад') || ttl.includes('город') || firstOpt.includes('склад') || firstOpt.includes('город');
      })
    ) : null;
    
    if (lastNameEl) { setNativeValue(lastNameEl, result.macroLastName); await sleep(15); }
    if (firstNameEl) { setNativeValue(firstNameEl, result.macroFirstName); await sleep(15); }
    if (result.macroMiddleName) {
      const midEl = document.querySelector('input[name*="middle"], input[name*="patronym"]') ||
        Array.from(document.querySelectorAll('input[type="text"], input:not([type])')).find(el => (el.placeholder || '').toLowerCase().includes('отчеств'));
      if (midEl) { setNativeValue(midEl, result.macroMiddleName); await sleep(15); }
    }

    let isFemale = result.macroGender === 'Ж';
    let isMale = result.macroGender === 'М';
    
    if (!isFemale && !isMale && result.macroFirstName) {
        const lowerName = result.macroFirstName.toLowerCase().split(' ')[0];
        if (lowerName.endsWith('а') || lowerName.endsWith('я')) isFemale = true;
        const exceptions = ['илья', 'никита', 'данила', 'добрыня', 'савва', 'кузьма', 'фома'];
        if (exceptions.includes(lowerName)) isFemale = false;
    }
    const genderSelectEl = document.querySelector('select[name="gender"], select[title="Пол"]');
    if (genderSelectEl) {
      const wantVal = isFemale ? 'FEMALE' : 'MALE';
      const opt = Array.from(genderSelectEl.options || []).find(o => {
        const v = String(o.value || '').trim().toUpperCase();
        const t = String(o.textContent || '').trim().toLowerCase();
        return v === wantVal || (isFemale ? t.startsWith('жен') : t.startsWith('муж'));
      });
      setNativeValue(genderSelectEl, opt ? opt.value : wantVal);
      await sleep(15);
    } else {
      const genderText = isFemale ? 'Женщина' : 'Мужчина';
      const targetGender = Array.from(document.querySelectorAll('.form-radio__label, div, span, label, button'))
        .find(el => el.textContent.trim() === genderText && el.getBoundingClientRect().height > 0);
      if (targetGender) targetGender.click();
    }

    if (citizenshipEl) { setNativeValue(citizenshipEl, 'RU'); } 
    else {
        const allElements = Array.from(document.querySelectorAll('div, input, span, label'));
        const citField = allElements.find(el => (el.placeholder || el.textContent || '').trim().toLowerCase() === 'гражданство');
        if (citField) {
          citField.click();
          setTimeout(() => {
            const dropdownOptions = Array.from(document.querySelectorAll('div, li, span')).filter(el => {
              const txt = el.textContent.trim().toLowerCase();
              return txt === 'рф' || txt === 'россия' || txt === 'российская федерация' || txt === 'ru';
            });
            const targetOption = dropdownOptions.find(el => el.getBoundingClientRect().height > 0);
            if (targetOption) targetOption.click();
          }, 150);
        }
    }

    if (birthdateEl) {
      setNativeValue(birthdateEl, getRandomBirthdateString());
    }

    if (phoneEl) { setNativeValue(phoneEl, result.macroPhone || ''); await sleep(15); }
    if (carSelectEl) { const isCar = result.macroRole === 'car' || result.macroRole === 'auto'; setNativeValue(carSelectEl, isCar ? 'YES' : 'NO'); await sleep(15); }
    if (licenseSelectEl) { setNativeValue(licenseSelectEl, 'YES'); await sleep(15); }

    // Доп. селекты на формах (например, rabota-delivery.ru: Статус самозанятого, Устройство на базе Android)
    for (const sel of Array.from(document.querySelectorAll('select'))) {
      const nm = (sel.name || '').toLowerCase();
      const ttl = (sel.title || '').toLowerCase();
      const opts = Array.from(sel.options || []);
      const firstText = opts[0] ? (opts[0].textContent || '').trim().toLowerCase() : '';
      const allOptsText = opts.map(o => (o.textContent || '').trim().toLowerCase()).join(' | ');

      const isSelfEmployed = nm.includes('self') || nm.includes('samozan') || ttl.includes('самозанят') || firstText.includes('самозанят') || allOptsText.includes('готов(а) оформить');
      const isAndroid = nm.includes('android') || nm.includes('device') || ttl.includes('android') || ttl.includes('устройств') || firstText.includes('android') || firstText.includes('устройств') || allOptsText.includes('готов(а) приобрести');

      if (isSelfEmployed || isAndroid) {
        const positiveOpt = opts.slice(1).find(o => {
          const t = (o.textContent || '').trim().toLowerCase();
          return (t.includes('есть') || t.includes('готов') || t === 'да' || t === 'yes') && !t.includes('не готов') && !t.startsWith('нет');
        }) || opts.find(o => !o.disabled && String(o.value || '').trim() !== '' && o !== opts[0]);
        if (positiveOpt && positiveOpt.value) {
          setNativeValue(sel, positiveOpt.value);
          await sleep(15);
        }
      }
    }
    
    // Выбор города / склада из нативного <select> (например, Чижик: "Выбери склад")
    if (citySelectEl && result.macroCity) {
      const wantedCity = normalizeCityText(result.macroCity);
      const validOpts = Array.from(citySelectEl.options || []).filter(o => !o.disabled && String(o.value || '').trim() !== '');
      const matchedOpts = validOpts.filter(o => {
        const t = normalizeCityText(o.textContent || '');
        return t && wantedCity && (t.includes(wantedCity) || wantedCity.includes(t));
      });
      if (matchedOpts.length > 0) {
        let chosenOpt = matchedOpts[0];
        if (result.macroCityIndex >= 1) {
          chosenOpt = matchedOpts[Math.min(result.macroCityIndex - 1, matchedOpts.length - 1)];
        } else if (result.macroCityCarousel) {
          const key = 'cityIdx_' + result.macroCity.toLowerCase();
          await new Promise((resolve) => {
            chrome.storage.local.get([key], (cRes) => {
              let idx = cRes[key] || 0;
              if (idx >= matchedOpts.length) idx = 0;
              chosenOpt = matchedOpts[idx];
              let nextIdx = idx + 1;
              if (nextIdx >= matchedOpts.length) nextIdx = 0;
              chrome.storage.local.set({ [key]: nextIdx }, resolve);
            });
          });
        }
        setNativeValue(citySelectEl, chosenOpt.value);
        await sleep(100);
      } else if (wantsAutoSubmit(result)) {
        releaseLandingFocus();
        finishLandingSubmit('city_not_found');
        return;
      }
    }

    // Вставка города с прямым кликом по элементу списка (обход защиты React)
    if (cityEl && result.macroCity) { 
      cityEl.focus({ preventScroll: true }); 
      cityEl.click(); 
      setNativeValue(cityEl, result.macroCity); 
      
      const wantedCity = normalizeCityText(result.macroCity);
      let allOptions = [];
      let matchedOptions = [];
      // Первая проверка мгновенная, последующие — каждые 50 мс.
      // Общий резерв ожидания остается около 3,75 секунды для медленных сайтов.
      // ВАЖНО: ждём не просто "любой непустой список", а список, где хотя бы один пункт реально
      // содержит нужный город. На сайтах с динамическим поиском (например, Ozon, где поле города —
      // это поиск по вакансиям с сетевым запросом) при фокусе/клике может на мгновение показаться
      // "список по умолчанию" (обычно с Москвой), который заменяется настоящими результатами чуть позже.
      // Без этой проверки скрипт мог поймать и кликнуть именно этот промежуточный список не по адресу.
      for (let i = 0; i < 75; i++) {
          allOptions = Array.from(document.querySelectorAll('li, [role="option"], [class*="option" i], [class*="suggest" i], [class*="dropdown-item" i], [class*="menu-item" i], [class*="list-item" i], [class*="ListItem" i]'))
            .filter(el => {
                const r = el.getBoundingClientRect();
                return r.height > 10 && r.height < 120 && r.width > 20 && el.textContent.trim().length > 0;
            });
          
          allOptions = allOptions.filter(el => !el.querySelector('li, [role="option"]')); 
          const inputRect = cityEl.getBoundingClientRect();
          allOptions = allOptions.filter(el => el.getBoundingClientRect().top >= inputRect.top - 10);
          
          matchedOptions = allOptions.filter(el => normalizeCityText(el.textContent).includes(wantedCity));
          
          if (matchedOptions.length > 0) break;
          if (i < 74) await sleep(50);
      }
      
      // Приоритет — пунктам, текст которых реально содержит искомый город.
      // Если за всё время ожидания совпадений так и не нашлось (например, текст пункта устроен иначе,
      // чем название города) — используем то, что успело появиться, чтобы не сломать такие сайты.
      const optionsToUse = matchedOptions.length > 0 ? matchedOptions : allOptions;

      if (optionsToUse.length > 0) {
          if (result.macroCityIndex >= 1) {
              // Синтаксис "Город!N": всегда выбираем N-й пункт списка (счёт с 1; если пунктов меньше — берём последний)
              const fixedIdx = Math.min(result.macroCityIndex - 1, optionsToUse.length - 1);
              const targetOption = optionsToUse[fixedIdx];
              if (targetOption) {
                  targetOption.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
                  targetOption.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
                  targetOption.click();
              }
              await sleep(150); // Даем форме сохранить стейт
          } else if (result.macroCityCarousel) {
              const key = 'cityIdx_' + result.macroCity.toLowerCase();
              await new Promise((resolve) => {
                  chrome.storage.local.get([key], async (cRes) => {
                      let idx = cRes[key] || 0;
                      if (idx >= optionsToUse.length) idx = 0; 
                      
                      const targetOption = optionsToUse[idx];
                      if (targetOption) {
                          targetOption.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
                          targetOption.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
                          targetOption.click();
                      }
                      
                      await sleep(150); // Даем форме сохранить стейт
                      chrome.storage.local.set({ [key]: idx + 1 }, resolve);
                  });
              });
          } else {
              const targetOption = optionsToUse[0];
              if (targetOption) {
                  targetOption.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
                  targetOption.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
                  targetOption.click();
              }
              await sleep(150); // Даем форме сохранить стейт
          }
      } else {
          // Фолбэк, если список не найден
          cityEl.focus();
          cityEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          cityEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          
          await sleep(150); // Даем форме сохранить стейт
      }
    }

    await sleep(200);
    await clickSubmitButtonIfNeeded(result);
  }

  // Резиновый радар
  async function waitForForm() {
    await waitIfCaptchaAndPause();
    let attempts = 0;
    while (attempts < 300) { 
        if (document.querySelector('input[name="lastname"]') || document.querySelector('input[name="firstname"]')) {
            return true;
        }
        await sleep(50);
        attempts++;
    }
    return false;
  }

  async function initMacro() {
    await landingAutoSubmitReady;
    const isReady = await waitForForm();
    if (isReady) {
        chrome.runtime.sendMessage({ action: 'requestMacroData' }, (response) => {
            if (response && response.success && response.data) {
                executeFullMacro(response.data);
            }
        });
    }
  }

  // ==========================================
  // АДАПТЕР ДЛЯ САЙТА JOB-LARINA.RU
  // ==========================================

  // 1. Главная страница job-larina.ru: автовыбор направления по роли кандидата
  async function handleLarinaLanding() {
    await landingAutoSubmitReady;
    chrome.runtime.sendMessage({ action: 'requestMacroData', keepAlive: true }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      let attempts = 0;
      let skladLink = null;
      let curierLink = null;
      while (attempts < 60) {
        skladLink = document.querySelector('a[href*="department=sklad"]');
        curierLink = document.querySelector('a[href*="department=curier"]');
        if (skladLink || curierLink) break;
        await sleep(100);
        attempts++;
      }

      const role = (macroData.macroRole || '').toString().toLowerCase();
      const isSklad = role === 'cart' || role.includes('склад') || role.includes('сборщик') || role.includes('sklad');

      const targetLink = isSklad ? (skladLink || curierLink) : (curierLink || skladLink);

      // Пауза, чтобы встроенный utm-parser.js сайта гарантированно записал UTM в sessionStorage
      await sleep(250);

      if (targetLink) {
        targetLink.click();
      } else {
        window.location.href = isSklad ? '/form.html?department=sklad' : '/form.html?department=curier';
      }
    });
  }

  // 2. Страница анкеты job-larina.ru/form.html: заполнение и автоотправка
  async function handleLarinaForm() {
    await landingAutoSubmitReady;

    let attempts = 0;
    let form = null;
    while (attempts < 150) {
      form = document.getElementById('leadForm');
      if (form && document.getElementById('vacancy')) break;
      await sleep(100);
      attempts++;
    }
    if (!form) { finishLandingSubmit(false); return; }

    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      // 1. ФИО (Фамилия + Имя в одно поле)
      const fullNameInput = document.getElementById('fullName');
      if (fullNameInput) {
        const parts = [];
        if (macroData.macroLastName) parts.push(macroData.macroLastName.trim());
        if (macroData.macroFirstName) parts.push(macroData.macroFirstName.trim());
        let fullNameVal = parts.join(' ').replace(/[^А-ЯЁа-яё\s\-]/gi, ' ').replace(/\s+/g, ' ').trim();
        if (!fullNameVal) fullNameVal = (macroData.macroLastName || macroData.macroFirstName || '').trim();
        setNativeValue(fullNameInput, fullNameVal.substring(0, 50));
        await sleep(50);
      }

      // 2. Телефон (10 цифр) и селект страны (+7)
      const phoneCountrySelect = document.getElementById('phone-country');
      if (phoneCountrySelect) {
        let countryAttempts = 0;
        while (countryAttempts < 40 && phoneCountrySelect.options.length <= 1) {
          await sleep(100);
          countryAttempts++;
        }
        const rusOpt = Array.from(phoneCountrySelect.options).find(o => o.textContent.includes('+7') || o.value === '1');
        if (rusOpt && phoneCountrySelect.value !== rusOpt.value) {
          phoneCountrySelect.value = rusOpt.value;
          phoneCountrySelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      const phoneInput = document.getElementById('phone');
      if (phoneInput) {
        let digits = (macroData.macroPhone || '').replace(/\D/g, '');
        if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
          digits = digits.slice(1);
        } else if (digits.length > 10) {
          digits = digits.slice(-10);
        }
        setNativeValue(phoneInput, digits);
        phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
        phoneInput.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(50);
      }

      // 3. Выбор Вакансии
      const vacancySelect = document.getElementById('vacancy');
      if (vacancySelect) {
        let vacAttempts = 0;
        while (vacAttempts < 60 && vacancySelect.options.length <= 1) {
          await sleep(100);
          vacAttempts++;
        }
        if (vacancySelect.options.length > 1) {
          vacancySelect.selectedIndex = 1;
          vacancySelect.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(150);
        }
      }

      // 4. Выбор Города
      const citySelect = document.getElementById('city');
      if (citySelect) {
        let cityAttempts = 0;
        while (cityAttempts < 60 && (citySelect.disabled || citySelect.options.length <= 1)) {
          await sleep(100);
          cityAttempts++;
        }

        if (citySelect.options.length > 1) {
          const targetCity = (macroData.macroCity || '').trim();
          const normTarget = normalizeCityText(targetCity);
          const cityOptions = Array.from(citySelect.options).slice(1);

          let chosenIndex = -1;
          if (macroData.macroCityIndex && macroData.macroCityIndex > 0) {
            if (macroData.macroCityIndex <= cityOptions.length) {
              chosenIndex = macroData.macroCityIndex;
            }
          } else if (normTarget) {
            const found = cityOptions.findIndex(o => {
              const normOpt = normalizeCityText(o.textContent);
              return normOpt === normTarget || normOpt.includes(normTarget) || normTarget.includes(normOpt);
            });
            if (found !== -1) {
              chosenIndex = found + 1;
            }
          }

          if (chosenIndex === -1 && cityOptions.length > 0) {
            chosenIndex = 1;
          }

          if (chosenIndex > 0 && chosenIndex < citySelect.options.length) {
            citySelect.selectedIndex = chosenIndex;
            citySelect.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(150);
          }
        }
      }

      // 5. Выбор Адреса (склада / точки)
      const addressSelect = document.getElementById('address');
      if (addressSelect) {
        let addrAttempts = 0;
        while (addrAttempts < 60 && (addressSelect.disabled || addressSelect.options.length <= 1)) {
          await sleep(100);
          addrAttempts++;
        }

        if (addressSelect.options.length > 1) {
          addressSelect.selectedIndex = 1;
          addressSelect.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(150);
        }
      }

      // 6. Согласие на обработку персональных данных
      const consentCheckbox = document.getElementById('consent');
      if (consentCheckbox && !consentCheckbox.checked) {
        consentCheckbox.checked = true;
        consentCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(50);
      }

      // 7. Скролл к кнопке отправки и автоотправка (если активна)
      const shouldSubmit = wantsAutoSubmit(macroData);

      const submitBtn = document.getElementById('btn-submit');
      if (submitBtn) {
        submitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      if (shouldSubmit && submitBtn) {
        await sleep(350);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        finishLandingSubmit(false);
      } else {
        watchLandingAfterFail();
      }
    });
  }

  // ==========================================
  // АДАПТЕР ДЛЯ САЙТА VKUSVILL.RU
  // ==========================================
  async function typeMaskedDigits(input, digits) {
    input.focus({ preventScroll: true });
    input.click();
    await sleep(40);
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    proto.call(input, '');
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
    for (const digit of String(digits)) {
      const before = (input.value || '').replace(/\D/g, '').length;
      let inserted = false;
      try { inserted = document.execCommand('insertText', false, digit); } catch (e) { inserted = false; }
      const after = (input.value || '').replace(/\D/g, '').length;
      if (!inserted || after <= before) {
        proto.call(input, (input.value || '') + digit);
        input.dispatchEvent(new InputEvent('input', { bubbles: true, data: digit, inputType: 'insertText' }));
      }
      await sleep(35);
    }
  }

  function vkusvillPhoneReady(input) {
    if (!input) return true;
    const digits = (input.value || '').replace(/\D/g, '');
    const local = (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) ? digits.slice(1) : digits;
    if (local.length < 10) return false;
    const root = input.closest('form') || document.body;
    return !Array.from(root.querySelectorAll('span, div, p, small')).some((el) => {
      if (!(el.textContent || '').includes('Проверьте корректность номера')) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      return el.getBoundingClientRect().height > 0;
    });
  }

  function vkusvillCityReady(cityInput) {
    const shown = cityInput && (cityInput.value || '').trim();
    const hidden = document.querySelector('input[name="CITY"]');
    const hiddenVal = hidden && (hidden.value || '').trim();
    if (!shown && !hiddenVal) return false;
    const root = (cityInput && cityInput.closest('form')) || document.body;
    return !Array.from(root.querySelectorAll('span, div, p, small, label')).some((el) => {
      if (el.childElementCount > 0) return false;
      if ((el.textContent || '').replace(/\s+/g, ' ').trim() !== 'Укажите город') return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return false;
      const match = style.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!match) return true;
      const red = Number(match[1]);
      const green = Number(match[2]);
      const blue = Number(match[3]);
      return red > 160 && red > green + 30 && red > blue;
    });
  }

  async function handleVkusvillJob() {
    await landingAutoSubmitReady;

    let attempts = 0;
    let nameInput = null;
    let phoneInput = null;
    while (attempts < 240) {
      nameInput = document.querySelector('form input[name="NAME"], input[name="NAME"]:not(#js-user-name-form-login-api-value)');
      phoneInput = document.querySelector('input[name="PHONE"]');
      if (nameInput || phoneInput) break;
      await sleep(25);
      attempts++;
    }
    if (!nameInput && !phoneInput) { finishLandingSubmit(false); return; }

    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      // Независимые поля заполняем пачкой без пауз между ними
      if (nameInput) {
        const parts = [];
        if (macroData.macroLastName) parts.push(macroData.macroLastName.trim());
        if (macroData.macroFirstName) parts.push(macroData.macroFirstName.trim());
        let fullNameVal = parts.join(' ').replace(/[^А-ЯЁа-яё\s\-]/gi, ' ').replace(/\s+/g, ' ').trim();
        if (!fullNameVal) fullNameVal = (macroData.macroLastName || macroData.macroFirstName || '').trim();
        setNativeValue(nameInput, fullNameVal);
      }

      const bornInput = document.querySelector('input[name="BORN"]');
      if (bornInput) setNativeValue(bornInput, getRandomBirthdateString());

      if (phoneInput) {
        let digits = (macroData.macroPhone || '').replace(/\D/g, '');
        if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) digits = digits.slice(1);
        else if (digits.length > 10) digits = digits.slice(-10);
        await typeMaskedDigits(phoneInput, digits.slice(0, 10));
      }

      const citSelect = document.querySelector('select[name="CITIZENSHIP"]');
      if (citSelect) {
        const rfOpt = Array.from(citSelect.options).find(o => (o.textContent || '').trim().toLowerCase() === 'рф' || o.value === '84');
        if (rfOpt) {
          citSelect.value = rfOpt.value;
          citSelect.dispatchEvent(new Event('input', { bubbles: true }));
          citSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      // Город: сначала открыть список (иначе клик по скрытому пункту сайт игнорирует)
      const cityInput = document.querySelector('.js-request-city-input-name');
      const cityControl = document.querySelector('.js-request-city-input, .RequestForm__CityInput');
      if (cityInput) {
        cityInput.focus({ preventScroll: true });
        cityInput.click();
        if (cityControl) cityControl.click();
        await sleep(50);
      }

      const cityVisible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      let cityButtons = [];
      let cityAttempts = 0;
      while (cityAttempts < 80) {
        cityButtons = Array.from(document.querySelectorAll('.js-request-city-item')).filter(cityVisible);
        if (cityButtons.length === 0) {
          cityButtons = Array.from(document.querySelectorAll('.js-request-city-item'));
        }
        if (cityButtons.length > 0) break;
        await sleep(25);
        cityAttempts++;
      }

      let selectedCityText = (macroData.macroCity || '').trim();
      let cityChosen = !cityInput;

      if (cityButtons.length > 0) {
        const targetCity = (macroData.macroCity || '').trim();
        const cleanTarget = normalizeCityText(targetCity).replace(/\b(г|гор|город)\b/gi, '').trim();

        let targetBtn = null;
        if (macroData.macroCityIndex && macroData.macroCityIndex > 0 && macroData.macroCityIndex <= cityButtons.length) {
          targetBtn = cityButtons[macroData.macroCityIndex - 1];
        } else if (cleanTarget) {
          targetBtn = cityButtons.find(b => {
            const cityAttr = b.getAttribute('data-city') || b.textContent || '';
            const cleanAttr = normalizeCityText(cityAttr).replace(/\b(г|гор|город)\b/gi, '').trim();
            return cleanAttr === cleanTarget;
          }) || cityButtons.find(b => {
            const cityAttr = b.getAttribute('data-city') || b.textContent || '';
            const cleanAttr = normalizeCityText(cityAttr).replace(/\b(г|гор|город)\b/gi, '').trim();
            return cleanAttr.includes(cleanTarget) || cleanTarget.includes(cleanAttr);
          });
        }
        if (!targetBtn) targetBtn = cityButtons[0];

        if (targetBtn) {
          selectedCityText = (targetBtn.getAttribute('data-city') || targetBtn.textContent || selectedCityText).trim();
          targetBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
          targetBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
          targetBtn.click();
          cityChosen = false;
          for (let wait = 0; wait < 30; wait++) {
            if (vkusvillCityReady(cityInput)) { cityChosen = true; break; }
            await sleep(50);
          }
          for (let retry = 0; retry < 2 && !cityChosen && cityInput; retry++) {
            cityInput.focus();
            setNativeValue(cityInput, targetCity);
            cityInput.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(220);
            const retryBtns = Array.from(document.querySelectorAll('.js-request-city-item'));
            const rBtn = retryBtns.find(b => normalizeCityText(b.getAttribute('data-city') || b.textContent).includes(cleanTarget)) || retryBtns[0];
            if (rBtn) {
              rBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
              rBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
              rBtn.click();
              for (let w2 = 0; w2 < 25; w2++) {
                if (vkusvillCityReady(cityInput)) { cityChosen = true; break; }
                await sleep(50);
              }
            }
          }
        }
      }

      const metroInput = document.querySelector('input[name="METRO"]');
      if (metroInput && cityChosen) {
        let cityForMetro = ((cityInput && cityInput.value) || selectedCityText || '').trim();
        cityForMetro = cityForMetro.replace(/\b(г|гор|город)\b\.?\s*/gi, '').trim();
        setNativeValue(metroInput, cityForMetro);
      }

      if (citSelect) {
        const citWrap = citSelect.closest('.VV_Dropdown') || citSelect.parentElement;
        if (citWrap) {
          const rfCustom = Array.from(citWrap.querySelectorAll('.VV_Dropdown__option, li, button, [data-value="84"]'))
            .find(el => (el.textContent || '').trim().toLowerCase() === 'рф' || el.getAttribute('data-value') === '84');
          if (rfCustom) rfCustom.click();
        }
      }

      const hasCarVal = (macroData.macroRole === 'car') ? '92' : '93';
      const carRadio = document.querySelector(`input[name="HAS_CAR"][value="${hasCarVal}"]`);
      if (carRadio) {
        carRadio.checked = true;
        carRadio.dispatchEvent(new Event('change', { bubbles: true }));
        const parentLabel = carRadio.closest('label');
        if (parentLabel) parentLabel.click(); else carRadio.click();
      }

      const agreeCheckbox = document.querySelector('input[name="JOB_POLICY_AGREE"]');
      if (agreeCheckbox && !agreeCheckbox.checked) {
        agreeCheckbox.checked = true;
        agreeCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
      }

      const shouldSubmit = wantsAutoSubmit(macroData);

      const submitBtn = document.querySelector('.js-form-submit-btn') ||
        Array.from(document.querySelectorAll('button, input[type="submit"]')).find(b => ((b.innerText || b.value || '')).toLowerCase().includes('отправить'));

      if (submitBtn) {
        submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });
      }

      if (shouldSubmit && submitBtn && cityChosen && vkusvillPhoneReady(phoneInput)) {
        await sleep(350);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        finishLandingSubmit(!cityChosen ? 'city_not_found' : false);
      } else {
        watchLandingAfterFail();
      }
    });
  }

  // ==========================================
  // АДАПТЕР ДЛЯ ЯНДЕКС ФОРМ (Лавка / Маркет через pxl.leads.su)
  // ==========================================
  let yandexFormsStarted = false;

  async function handleLeadsTrackerKeepAlive() {
    if (window !== window.top) return;
    await landingAutoSubmitReady;
    chrome.runtime.sendMessage({ action: 'requestMacroData', keepAlive: true });
  }

  function yfText(el) {
    return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function yfSetValue(element, value) {
    if (!element) return;
    const str = value == null ? '' : String(value);
    try { element.focus({ preventScroll: true }); } catch (_) {}
    try {
      if (element._valueTracker && typeof element._valueTracker.setValue === 'function') {
        element._valueTracker.setValue('');
      }
    } catch (_) {}
    const proto = element.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    const ownSetter = Object.getOwnPropertyDescriptor(element, 'value')?.set;
    if (nativeSetter) nativeSetter.call(element, str);
    else if (ownSetter) ownSetter.call(element, str);
    else element.value = str;
    try {
      element.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: str }));
    } catch (_) {}
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    if (element.value !== str) {
      try {
        element.select && element.select();
        document.execCommand('insertText', false, str);
      } catch (_) {}
    }
  }

  async function yfFillDate(input, dateStr) {
    if (!input || !dateStr) return;
    const parts = String(dateStr).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!parts) return;
    const iso = `${parts[3]}-${parts[2]}-${parts[1]}`;
    if (!input.id) input.id = 'kuper-yf-date-' + Date.now();
    input.focus({ preventScroll: true });
    const payload = { type: 'kuper-yf-fill-date', inputId: input.id, iso };
    document.dispatchEvent(new CustomEvent('kuper-yf-fill-date', { bubbles: true, detail: payload }));
    window.postMessage(payload, window.location.origin);
    await sleep(120);
    input.blur();
  }

  function yfClick(el) {
    if (!el) return;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }));
    } catch (_) {}
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    try {
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch' }));
    } catch (_) {}
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  function yfQuestions() {
    const primary = Array.from(document.querySelectorAll('.QuestionMarkup.Question'));
    if (primary.length > 0) return primary;
    const alt = Array.from(document.querySelectorAll('[class*="QuestionMarkup"], [class*="Question_"], .Question'));
    if (alt.length > 0) return alt;
    const form = document.querySelector('form');
    if (form) {
      return Array.from(form.querySelectorAll('div')).filter(el => {
        if (!el.querySelector('input, button[aria-haspopup], [role="combobox"], [role="checkbox"]')) return false;
        const p = el.parentElement;
        return p === form || (p && p.parentElement === form);
      });
    }
    return [];
  }

  function yfLabel(q) {
    const t = q.querySelector('.QuestionLabel-Text, [class*="QuestionLabel"], label');
    return yfText(t || q).toLowerCase();
  }

  function yfFindQ(pred) {
    return yfQuestions().find(q => pred(yfLabel(q)));
  }

  function yfInput(q) {
    if (!q) return null;
    return q.querySelector('input.g-text-input__control:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea');
  }

  function yfSelectBtn(q) {
    if (!q) return null;
    return q.querySelector('button.g-select-control__button, button[role="combobox"], [role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="true"], [class*="select-control__button" i], [class*="select__control" i]') ||
      Array.from(q.querySelectorAll('button, [role="button"][tabindex="0"]')).find(b => {
        const r = b.getBoundingClientRect();
        const aria = (b.getAttribute('aria-label') || '').toLowerCase();
        return r.width > 80 && r.height > 20 && !aria.includes('очист') && !aria.includes('clear');
      }) || null;
  }

  async function yfOpenSelect(btn) {
    if (!btn) return;
    btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    yfClick(btn);
    await sleep(120);
  }

  function yfGetOpenOptions() {
    const popups = Array.from(document.querySelectorAll('.g-popup_open, .yc-popup_open, .g-sheet, .yc-sheet, .g-select-popup, [role="dialog"], [id^="popup-"], [role="listbox"], .g-popup[data-popper-placement]')).filter(p => {
      const r = p.getBoundingClientRect();
      return r.height > 0 && r.width > 0;
    });
    const root = popups.length ? popups[popups.length - 1] : document;
    let items = Array.from(root.querySelectorAll('[role="option"], [role="menuitem"], .SuggestQuestion-Item, .yc-suggest__item, .g-list__item, .g-select-list__option, .g-select-list__item'));
    if (items.length === 0 && !popups.length) {
      // Фолбэк для порталов вне .QuestionMarkup
      items = Array.from(document.querySelectorAll('body > div [role="option"], body > div [class*="option" i], body > div [class*="list__item" i], body > div li')).filter(el => !el.closest('.QuestionMarkup'));
    }
    items = items.filter(el => !el.querySelector('[role="option"], [role="menuitem"], .SuggestQuestion-Item, .g-list__item'));
    return items.filter(el => {
      const r = el.getBoundingClientRect();
      const txt = yfText(el);
      return r.height > 8 && r.width > 20 && txt.length > 0 && txt.toLowerCase() !== 'фильтр';
    });
  }

  function yfRuPhone(raw) {
    let digits = (raw || '').replace(/\D/g, '');
    if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) digits = digits.slice(1);
    else if (digits.length > 10) digits = digits.slice(-10);
    return digits.length === 10 ? '+7' + digits : '';
  }

  function yfIsFemale(macroData) {
    let isFemale = macroData.macroGender === 'Ж';
    let isMale = macroData.macroGender === 'М';
    if (!isFemale && !isMale && macroData.macroFirstName) {
      const lowerName = macroData.macroFirstName.toLowerCase().split(' ')[0];
      if (lowerName.endsWith('а') || lowerName.endsWith('я')) isFemale = true;
      const exceptions = ['илья', 'никита', 'данила', 'добрыня', 'савва', 'кузьма', 'фома'];
      if (exceptions.includes(lowerName)) isFemale = false;
    }
    return isFemale;
  }

  async function yfPickFromOptions(allOptions, matchedOptions, macroData) {
    const optionsToUse = matchedOptions.length > 0 ? matchedOptions : allOptions;
    if (optionsToUse.length === 0) return false;

    const clickAt = async (idx) => {
      const target = optionsToUse[Math.min(idx, optionsToUse.length - 1)];
      if (target) {
        yfClick(target);
        await sleep(80);
        return true;
      }
      return false;
    };

    if (macroData.macroCityIndex >= 1) {
      return clickAt(macroData.macroCityIndex - 1);
    }
    if (macroData.macroCityCarousel) {
      const key = 'cityIdx_' + (macroData.macroCity || '').toLowerCase();
      return new Promise((resolve) => {
        chrome.storage.local.get([key], async (cRes) => {
          let idx = cRes[key] || 0;
          if (idx >= optionsToUse.length) idx = 0;
          await clickAt(idx);
          chrome.storage.local.set({ [key]: idx + 1 }, () => resolve(true));
        });
      });
    }
    return clickAt(0);
  }

  async function yfPickDropdown(question, filterText, matchFn) {
    const btn = yfSelectBtn(question);
    if (!btn) return false;
    await yfOpenSelect(btn);
    const filter = document.querySelector('.g-popup_open .g-select-filter__input, .g-popup_open input, [role="listbox"] input, [id^="popup-"] input');
    if (filter && filterText) {
      filter.focus({ preventScroll: true });
      yfSetValue(filter, filterText);
      await sleep(80);
    }
    let opts = [];
    let matched = [];
    for (let i = 0; i < 40; i++) {
      opts = yfGetOpenOptions();
      matched = matchFn ? opts.filter(el => matchFn(yfText(el).toLowerCase())) : opts;
      if (matched.length > 0) break;
      await sleep(25);
    }
    const target = (matched.length ? matched : opts)[0];
    if (target) {
      yfClick(target);
      await sleep(80);
      return true;
    }
    document.body.click();
    return false;
  }

  async function yfPickSuggest(question, query, matchFn) {
    const input = yfInput(question);
    if (!input || !query) return false;
    input.focus({ preventScroll: true });
    input.click();
    yfSetValue(input, query);
    await sleep(80);
    let opts = [];
    let matched = [];
    for (let i = 0; i < 40; i++) {
      opts = yfGetOpenOptions();
      matched = matchFn ? opts.filter(el => matchFn(yfText(el).toLowerCase())) : opts;
      if (matched.length > 0) break;
      await sleep(25);
    }
    const target = (matched.length ? matched : opts)[0];
    if (target) {
      yfClick(target);
      await sleep(80);
      return true;
    }
    return false;
  }

  async function yfFillCity(question, macroData) {
    const city = (macroData.macroCity || '').trim();
    if (!question || !city) return false;
    const wanted = normalizeCityText(city).replace(/\b(г|гор|город)\b/gi, '').trim();
    const isSuggest = question.classList.contains('SuggestQuestion');

    if (isSuggest) {
      const input = yfInput(question);
      if (!input) return false;
      input.focus({ preventScroll: true });
      input.click();
      yfSetValue(input, city);
      await sleep(80);
    } else {
      const btn = yfSelectBtn(question);
      if (!btn) return false;
      await yfOpenSelect(btn);
      const filter = document.querySelector('.g-popup_open .g-select-filter__input, .g-popup_open input, [role="listbox"] input, [id^="popup-"] input');
      if (filter) {
        filter.focus({ preventScroll: true });
        yfSetValue(filter, city);
        await sleep(80);
      }
    }

    let allOptions = [];
    let matchedOptions = [];
    for (let i = 0; i < 75; i++) {
      allOptions = yfGetOpenOptions();
      matchedOptions = allOptions.filter(el => {
        const t = normalizeCityText(el.textContent).replace(/\b(г|гор|город)\b/gi, '').trim();
        return wanted && (t === wanted || t.includes(wanted) || wanted.includes(t));
      });
      if (matchedOptions.length > 0) break;
      await sleep(50);
    }
    if (matchedOptions.length === 0) {
      document.body.click();
      return false;
    }
    return yfPickFromOptions(allOptions, matchedOptions, macroData);
  }

  async function handleYandexForms() {
    if (yandexFormsStarted) return;
    if (/\/success(?:\/|$)/i.test(window.location.pathname)) {
      finishLandingSubmit(true);
      return;
    }
    yandexFormsStarted = true;
    const showYfDiag = (msg, ok) => {
      try {
        let el = document.getElementById('hr-yf-diag');
        if (!el) {
          el = document.createElement('div');
          el.id = 'hr-yf-diag';
          el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;color:#fff;padding:6px 12px;border-radius:8px;font:600 12px/1.3 sans-serif;box-shadow:0 4px 12px rgba(0,0,0,0.35);pointer-events:none;';
          (document.body || document.documentElement).appendChild(el);
        }
        el.style.background = ok ? '#14532d' : '#7f1d1d';
        el.textContent = 'HR: ' + msg;
      } catch (_) {}
    };
    if (window === window.top) showYfDiag('старт…', true);
    await landingAutoSubmitReady;
    await waitIfCaptchaAndPause();

    let attempts = 0;
    while (attempts < 240) {
      if (yfQuestions().length > 0) break;
      await sleep(50);
      attempts++;
    }
    if (yfQuestions().length === 0) {
      if (window !== window.top) return;
      showYfDiag(`вопросы не найдены (inputs:${document.querySelectorAll('input').length})`);
      try { chrome.runtime.sendMessage({ action: 'yfQuestionsMissing', url: window.location.href }, () => void chrome.runtime.lastError); } catch (_) {}
      finishLandingSubmit(false);
      return;
    }
    try { chrome.runtime.sendMessage({ action: 'yfQuestionsFound', url: window.location.href }, () => void chrome.runtime.lastError); } catch (_) {}
    const fetchMacroData = () => new Promise((resolve) => {
      let tries = 0;
      const ask = () => {
        chrome.runtime.sendMessage({ action: 'requestMacroData' }, (resp) => {
          void chrome.runtime?.lastError;
          if (resp && resp.success && resp.data) {
            resolve(resp.data);
            return;
          }
          tries += 1;
          if (tries < 4) setTimeout(ask, 300);
          else resolve(null);
        });
      };
      ask();
    });
    const macroData = await fetchMacroData();
    if (!macroData) {
      showYfDiag('нет данных анкеты (requestMacroData)');
      return;
    }
    try {
      showYfDiag('заполняю…', true);
      await beginAutoFill(macroData);

      const roleQ = yfFindQ(l => l.includes('роль'));
      if (roleQ) {
        const pageHeading = (document.title + ' ' + ((document.querySelector('h1') && document.querySelector('h1').textContent) || '')).toLowerCase();
        const preferKlad = pageHeading.includes('кладовщик');
        const picked = preferKlad
          ? await yfPickDropdown(roleQ, '', t => t.trim() === 'кладовщик' || (t.includes('кладовщик') && !t.includes('гпх')))
          : await yfPickDropdown(roleQ, '', t => t.includes('сборщик') || t.trim() === 'кладовщик' || (t.includes('кладовщик') && !t.includes('гпх')));
        if (!picked) {
          await yfPickDropdown(roleQ, '', t => t.includes('кладовщик') || t.includes('сборщик'));
        }
      }

      const lastInput = yfInput(yfFindQ(l => l.includes('фамилия'))) || document.getElementById('last_name');
      if (lastInput && macroData.macroLastName) yfSetValue(lastInput, macroData.macroLastName);

      const firstInput = yfInput(yfFindQ(l => l.includes('имя') && !l.includes('отчество'))) || document.getElementById('first_name');
      if (firstInput && macroData.macroFirstName) yfSetValue(firstInput, macroData.macroFirstName);

      const midInput = yfInput(yfFindQ(l => l.includes('отчество'))) || document.getElementById('middle_name');
      if (midInput) yfSetValue(midInput, (macroData.macroMiddleName || '').trim() || '-');

      const phoneQ = yfFindQ(l => l.includes('телефон'));
      const phoneInput = yfInput(phoneQ) || document.getElementById('phone');
      const phone10 = String(macroData.macroPhone || '').replace(/\D/g, '').slice(-10);
      const isX5Phone11 = /6b0581ce1f1eb51d9f0307d8|6b053f4db9e5ca33443d141f/i.test(window.location.pathname) ||
        (phoneInput && Number(phoneInput.maxLength) === 11) ||
        (phoneQ && /11\s*(символ|цифр)|без\s*\+/i.test(yfText(phoneQ)));
      const phoneVal = (isX5Phone11 && phone10.length === 10) ? ('7' + phone10) : yfRuPhone(macroData.macroPhone);
      if (phoneInput && phoneVal) yfSetValue(phoneInput, phoneVal);

      const citQ = yfQuestions().find(q => (yfSelectBtn(q) || q.classList.contains('SuggestQuestion')) && yfLabel(q).includes('гражданств'));
      if (citQ) {
        const citBtn = yfSelectBtn(citQ);
        const curCit = citBtn ? yfText(citBtn).toLowerCase() : '';
        const alreadyRu = curCit === 'рф' || curCit.includes('росси');
        if (!alreadyRu) {
          const citMatch = t => t === 'рф' || t.includes('росси') || t.includes('российская');
          if (citQ.classList.contains('SuggestQuestion')) {
            await yfPickSuggest(citQ, 'Россия', citMatch);
          } else {
            await yfPickDropdown(citQ, 'РФ', citMatch);
          }
        }
      }

      // Выберите вакансию (ищем именно вопрос с селектом, чтобы не зацепить текстовое описание сверху)
      const vacQ = yfQuestions().find(q => yfSelectBtn(q) && yfLabel(q).includes('ваканс'));
      if (vacQ) {
        const roleKey = String(macroData.macroRole || '').toLowerCase();
        let vacPred = t => t.includes('пеш');
        if (roleKey === 'car' || roleKey === 'auto' || roleKey.includes('авто') || roleKey.includes('водит')) {
          vacPred = t => t.includes('авто');
        } else if (roleKey === 'bike' || roleKey.includes('вело')) {
          vacPred = t => t.includes('вело');
        } else {
          vacPred = t => t.includes('пеш');
        }
        let vacPicked = await yfPickDropdown(vacQ, '', vacPred);
        if (!vacPicked) {
          vacPicked = await yfPickDropdown(vacQ, '', t => t.includes('пеш') || t.includes('курьер'));
        }
        const vacBtnAfter = yfSelectBtn(vacQ);
        const vacTxtAfter = vacBtnAfter ? yfText(vacBtnAfter) : '';
        if (!vacTxtAfter || vacTxtAfter === '–' || vacTxtAfter === '-') {
          await sleep(120);
          await yfPickDropdown(vacQ, '', vacPred);
        }
      }

      const genderQ = yfFindQ(l => l === 'пол' || l.startsWith('пол ') || l.startsWith('пол:')) ||
        yfQuestions().find(q => q.classList.contains('RadioQuestion') && q.querySelector('input[value="MALE"], input[value="FEMALE"]'));
      if (genderQ) {
        const wantFemale = yfIsFemale(macroData);
        if (yfSelectBtn(genderQ)) {
          await yfPickDropdown(genderQ, '', t => wantFemale ? t.includes('женск') : t.includes('мужск'));
        } else {
          const radioWraps = Array.from(genderQ.querySelectorAll('.g-radio, label, .g-control-label'));
          const target = radioWraps.find(el => {
            const t = yfText(el).toLowerCase();
            return wantFemale ? t.includes('женск') : t.includes('мужск');
          });
          if (target) yfClick(target);
          else {
            const radio = genderQ.querySelector(wantFemale ? 'input[value="FEMALE"]' : 'input[value="MALE"]');
            if (radio) {
              const wrap = radio.closest('.g-radio, label') || radio;
              yfClick(wrap);
            }
          }
        }
      }

      const birthQ = yfFindQ(l => l.includes('рождени')) ||
        yfQuestions().find(q => q.classList.contains('DateQuestion') && !/склад|приехать/.test(yfLabel(q)));
      const birthDateStr = getRandomBirthdateString();
      const birthInput = (birthQ && (
        birthQ.querySelector('.g-date-date-picker input, .DateQuestion-Input input, .DateQuestion-Control input, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])') || yfInput(birthQ)
      )) || document.getElementById('birth_date');
      if (birthInput) await yfFillDate(birthInput, birthDateStr);

      // Фолбэк для сегментированного DateField (spinbutton / contenteditable / span[tabindex=0] ДД.ММ.ГГГГ)
      const birthHasYear = () => {
        const v = birthInput ? String(birthInput.value || '') : '';
        const t = birthQ ? yfText(birthQ) : '';
        return /(19|20)\d{2}/.test(v) || /(19|20)\d{2}/.test(t);
      };
      if (birthQ && !birthHasYear()) {
        const segs = Array.from(birthQ.querySelectorAll('[role="spinbutton"], [contenteditable="true"], [data-section], [class*="segment" i], span[tabindex="0"]'));
        const dmY = birthDateStr.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (segs.length >= 3 && dmY) {
          const vals = [dmY[1], dmY[2], dmY[3]];
          for (let idx = 0; idx < 3; idx++) {
            const s = segs[idx];
            s.focus();
            for (const ch of vals[idx]) {
              s.dispatchEvent(new KeyboardEvent('keydown', { key: ch, code: 'Digit' + ch, bubbles: true, cancelable: true }));
              s.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: ch }));
              try { document.execCommand('insertText', false, ch); } catch (e) {}
              s.dispatchEvent(new KeyboardEvent('keyup', { key: ch, code: 'Digit' + ch, bubbles: true }));
            }
            await sleep(40);
          }
        } else if (birthInput && dmY) {
          birthInput.focus();
          yfSetValue(birthInput, birthDateStr);
        }
      }

      const consentQ = yfFindQ(l => l.includes('соглас') || l.includes('персональн')) ||
        yfQuestions().find(q => {
          const t = yfText(q).toLowerCase();
          return (t.includes('соглас') || t.includes('персональн')) && q.querySelector('input[type="checkbox"]');
        });
      if (consentQ) {
        const cb = consentQ.querySelector('input[type="checkbox"]');
        if (!cb || !cb.checked) {
          const clickable = consentQ.querySelector('.g-checkbox, .g-control-label, label') || cb;
          yfClick(clickable);
        }
      }

      const cityQ = yfQuestions().find(q => (yfSelectBtn(q) || q.classList.contains('SuggestQuestion') || yfInput(q)) && yfLabel(q).includes('город') && !yfLabel(q).includes('склад'));
      if (cityQ) {
        const cityOk = await yfFillCity(cityQ, macroData);
        if (cityOk === false && wantsAutoSubmit(macroData)) {
          finishLandingSubmit('city_not_found');
          return;
        }
      }

      const shouldSubmit = wantsAutoSubmit(macroData);

      const submitBtn = getSubmitButtons().pop() ||
        Array.from(document.querySelectorAll('button')).find(b => yfText(b).toLowerCase() === 'отправить');

      const hasAnyFilled = Boolean(
        (lastInput && lastInput.value && lastInput.value.trim()) ||
        (firstInput && firstInput.value && firstInput.value.trim()) ||
        (phoneInput && phoneInput.value && phoneInput.value.replace(/\D/g, '').length >= 10)
      );
      const missingRequiredText = Boolean(
        (lastInput && macroData.macroLastName && !lastInput.value.trim()) ||
        (firstInput && macroData.macroFirstName && !firstInput.value.trim()) ||
        (phoneInput && phoneVal && phoneInput.value.replace(/\D/g, '').length < 10)
      );

      if (submitBtn) submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });

      if (shouldSubmit && submitBtn && hasAnyFilled && !missingRequiredText) {
        showYfDiag('отправка…', true);
        await sleep(350);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        if (!hasAnyFilled || missingRequiredText) {
          showYfDiag(`не заполнены поля (вопр:${yfQuestions().length}, ф:${lastInput ? (lastInput.value ? 'ok' : 'пусто') : 'нет'}, и:${firstInput ? (firstInput.value ? 'ok' : 'пусто') : 'нет'})`);
        }
        finishLandingSubmit(false);
      } else {
        showYfDiag(`тест: заполнено (ф:${lastInput && lastInput.value ? 'ok' : 'нет'}, т:${phoneInput && phoneInput.value ? 'ok' : 'нет'})`, hasAnyFilled);
        watchLandingAfterFail();
      }
    } catch (err) {
      showYfDiag('ошибка: ' + (err && err.message ? err.message : String(err)));
      finishLandingSubmit(false);
    }
  }


  // ==========================================
  // АДАПТЕР ДЛЯ САЙТОВ STAFFJET.RU (X5 Digital и др.)
  // ==========================================
  let staffJetStarted = false;
  async function handleStaffJet() {
    if (staffJetStarted) return;
    staffJetStarted = true;
    await landingAutoSubmitReady;
    await waitIfCaptchaAndPause();

    let attempts = 0;
    while (attempts < 160) {
      if (document.querySelector('input[type="tel"], input[placeholder*="Фамил"], input[placeholder*="Имя"]')) break;
      await sleep(100);
      attempts++;
    }

    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      const allInputs = () => Array.from(document.querySelectorAll('input')).filter(el => el.type !== 'hidden' && el.getBoundingClientRect().height > 0);
      const findInp = (pred) => allInputs().find(el => {
        const ph = (el.placeholder || '').toLowerCase();
        const nm = (el.name || '').toLowerCase();
        const lb = (el.closest('label, .form-group, .field, div')?.textContent || '').toLowerCase();
        return pred(ph, nm, lb, el);
      });

      const lastEl = findInp((ph, nm) => ph.includes('фамил') || nm.includes('last') || nm.includes('surname'));
      if (lastEl && macroData.macroLastName) { setNativeValue(lastEl, macroData.macroLastName); await sleep(40); }

      const firstEl = findInp((ph, nm) => (ph.includes('имя') && !ph.includes('фамил')) || nm.includes('first') || nm === 'name');
      if (firstEl && macroData.macroFirstName) { setNativeValue(firstEl, macroData.macroFirstName); await sleep(40); }

      if (macroData.macroMiddleName) {
        const midEl = findInp((ph, nm) => ph.includes('отчеств') || nm.includes('middle') || nm.includes('patronym'));
        if (midEl) { setNativeValue(midEl, macroData.macroMiddleName); await sleep(40); }
      }

      // Пол (радиокнопки Мужской / Женский)
      const wantFemale = yfIsFemale(macroData);
      const wantGenderTxt = wantFemale ? 'женский' : 'мужской';
      const genderOpt = Array.from(document.querySelectorAll('label, span, div, button')).find(el => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.height < 60 && (el.textContent || '').trim().toLowerCase() === wantGenderTxt;
      });
      if (genderOpt) { genderOpt.click(); await sleep(50); }

      // Гражданство (выпадающий список -> РФ)
      const citSelect = Array.from(document.querySelectorAll('select')).find(s => {
        const txt = (s.textContent || '').toLowerCase();
        return txt.includes('гражданств') || txt.includes('беларусь') || txt.includes('казахстан');
      });
      if (citSelect) {
        const ruOpt = Array.from(citSelect.options || []).find(o => {
          const t = (o.textContent || '').trim().toLowerCase();
          return t === 'рф' || t.includes('росси');
        });
        if (ruOpt) { setNativeValue(citSelect, ruOpt.value); await sleep(50); }
      } else {
        const citTrigger = Array.from(document.querySelectorAll('button, div, span, input')).find(el => {
          const r = el.getBoundingClientRect();
          const t = (el.placeholder || el.textContent || '').trim().toLowerCase();
          return r.height > 18 && r.height < 64 && t === 'гражданство';
        });
        if (citTrigger) {
          citTrigger.click();
          await sleep(180);
          const ruItem = Array.from(document.querySelectorAll('li, div, span, button')).find(el => {
            const r = el.getBoundingClientRect();
            const t = (el.textContent || '').trim().toLowerCase();
            return r.height > 0 && r.height < 60 && (t === 'рф' || t === 'россия' || t === 'российская федерация');
          });
          if (ruItem) { ruItem.click(); await sleep(80); }
        }
      }

      // Дата рождения
      const birthEl = findInp((ph, nm, lb, el) => el.type === 'date' || ph.includes('рождени') || nm.includes('birth') || nm.includes('dob'));
      if (birthEl) {
        const bStr = getRandomBirthdateString();
        if (birthEl.type === 'date') {
          const m = bStr.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
          setNativeValue(birthEl, m ? `${m[3]}-${m[2]}-${m[1]}` : bStr);
        } else {
          setNativeValue(birthEl, bStr);
        }
        await sleep(50);
      }

      // Телефон
      const phoneEl = findInp((ph, nm, lb, el) => el.type === 'tel' || ph.includes('+7') || ph.includes('000') || nm.includes('phone') || nm.includes('tel'));
      if (phoneEl && macroData.macroPhone) {
        const digits10 = String(macroData.macroPhone).replace(/\D/g, '').slice(-10);
        phoneEl.focus();
        setNativeValue(phoneEl, '+7' + digits10);
        await sleep(60);
      }

      // Выберите город (выпадающий список с поиском)
      const targetCity = String(macroData.macroCity || '').trim();
      let cityOk = true;
      if (targetCity) {
        const citySelect = Array.from(document.querySelectorAll('select')).find(s => {
          const txt = (s.textContent || '').toLowerCase();
          return txt.includes('выберите город') || txt.includes('москва');
        });
        if (citySelect) {
          const opt = Array.from(citySelect.options || []).find(o => rvCityMatch(o.textContent || '', targetCity));
          if (opt) { setNativeValue(citySelect, opt.value); await sleep(60); }
          else cityOk = false;
        } else {
          const cityTrigger = Array.from(document.querySelectorAll('button, div, span, input')).find(el => {
            const r = el.getBoundingClientRect();
            const t = (el.placeholder || el.textContent || '').trim().toLowerCase();
            return r.height > 18 && r.height < 64 && t.includes('выберите город');
          });
          if (cityTrigger) {
            cityTrigger.click();
            await sleep(220);
            const searchInp = Array.from(document.querySelectorAll('input')).find(el => {
              const r = el.getBoundingClientRect();
              const ph = (el.placeholder || '').toLowerCase();
              return r.height > 0 && ph.includes('поиск');
            });
            if (searchInp) {
              searchInp.focus();
              setNativeValue(searchInp, targetCity);
              await sleep(200);
            }
            const cityOpt = Array.from(document.querySelectorAll('li, [role="option"], div, span, button')).find(el => {
              const r = el.getBoundingClientRect();
              if (r.height <= 0 || r.height > 64) return false;
              if (el === cityTrigger || el.contains(cityTrigger)) return false;
              const txt = (el.textContent || '').trim();
              return txt.length > 1 && txt.length < 60 && rvCityMatch(txt, targetCity);
            });
            if (cityOpt) { cityOpt.click(); await sleep(100); }
            else cityOk = false;
          }
        }
      }

      if (!cityOk && wantsAutoSubmit(macroData)) {
        finishLandingSubmit('city_not_found');
        return;
      }

      const submitBtn = Array.from(document.querySelectorAll('button, input[type="submit"]')).find(b => {
        const r = b.getBoundingClientRect();
        const t = (b.textContent || b.value || '').trim().toLowerCase();
        return r.height > 0 && (t.includes('откликнуться') || t.includes('отправить'));
      }) || getSubmitButtons().pop();

      if (submitBtn) submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });

      if (wantsAutoSubmit(macroData) && submitBtn) {
        await sleep(300);
        const startHref = window.location.href;
        submitBtn.click();
        const deadline = Date.now() + 18000;
        while (Date.now() < deadline) {
          await sleep(350);
          if (window.location.href !== startHref) {
            finishLandingSubmit(true);
            return;
          }
          const bodyTxt = (document.body.innerText || '').toLowerCase();
          if (bodyTxt.includes('уже существует') || bodyTxt.includes('уже откликались') || bodyTxt.includes('дубл') || bodyTxt.includes('ранее оставляли')) {
            finishLandingSubmit('skip');
            return;
          }
          if (bodyTxt.includes('спасибо') || bodyTxt.includes('отклик принят') || bodyTxt.includes('заявка принята') || bodyTxt.includes('заявка отправлена') || bodyTxt.includes('скоро свяжемся')) {
            finishLandingSubmit(true);
            return;
          }
        }
        watchLandingAfterFail();
      } else if (wantsAutoSubmit(macroData)) {
        finishLandingSubmit(false);
      } else {
        watchLandingAfterFail();
      }
    });
  }

  // ==========================================
  // АДАПТЕР ДЛЯ САЙТА RABOTA-VKUSVILL.RU
  // ==========================================
  function rvClick(el) {
    if (!el) return;
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  function rvCityMatch(optText, wanted) {
    const n = normalizeCityText(optText);
    const w = normalizeCityText(wanted).replace(/\b(г|гор|город)\b/g, '').trim();
    if (!w || !n) return false;
    if (n === w) return true;
    const tokens = n.split(' ').filter(Boolean);
    if (tokens.includes(w)) return true;
    if (n.startsWith(w + ' ') || n.endsWith(' ' + w) || n.includes(' ' + w + ' ')) return true;
    return false;
  }

  async function handleRabotaVkusvillLanding() {
    chrome.runtime.sendMessage({ action: 'requestMacroData', keepAlive: true }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      let attempts = 0;
      let autoLink = null;
      let bikeLink = null;
      let cartLink = null;
      while (attempts < 60) {
        const links = Array.from(document.querySelectorAll('a.card-row__button-icon, a[href]'));
        autoLink = links.find(a => /courier-na-avto/i.test(a.getAttribute('href') || ''));
        bikeLink = links.find(a => {
          const href = (a.getAttribute('href') || '').replace(/\/+$/, '');
          return /\/courier$/i.test(href) && !/courier-na-avto/i.test(href);
        });
        cartLink = links.find(a => /sborschik/i.test(a.getAttribute('href') || ''));
        if (autoLink || bikeLink || cartLink) break;
        await sleep(100);
        attempts++;
      }

      const role = (macroData.macroRole || '').toString().toLowerCase();
      let target = bikeLink;
      if (role === 'car') target = autoLink || bikeLink;
      else if (role === 'cart') target = cartLink || bikeLink;
      else if (role === 'bike' || role === 'walker') target = bikeLink || autoLink;
      else target = autoLink || bikeLink || cartLink;

      await sleep(250);
      if (target) target.click();
    });
  }

  async function handleRabotaVkusvillForm() {
    await landingAutoSubmitReady;

    let attempts = 0;
    while (attempts < 150) {
      if (document.querySelector('input[name="firstname"], input[name="lastname"]')) break;
      await sleep(100);
      attempts++;
    }
    if (!document.querySelector('input[name="firstname"], input[name="lastname"]')) { finishLandingSubmit(false); return; }

    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      const lastNameEl = document.querySelector('input[name="lastname"]');
      const firstNameEl = document.querySelector('input[name="firstname"]');
      const citizenshipEl = document.querySelector('select[name="citizenship"]');
      const birthdateEl = document.querySelector('input[name="birthdate"]');
      const phoneEl = document.querySelector('input[name="mobile_phone"]');
      const carSelectEl = document.querySelector('select[name="has_own_car"]');
      const cityEl = document.querySelector('input[name="vacancy_id"]') ||
        Array.from(document.querySelectorAll('input.form__field')).find(el =>
          (el.placeholder || '').toLowerCase().includes('город')
        );

      if (lastNameEl && macroData.macroLastName) setNativeValue(lastNameEl, macroData.macroLastName);
      if (firstNameEl && macroData.macroFirstName) setNativeValue(firstNameEl, macroData.macroFirstName);

      const genderText = yfIsFemale(macroData) ? 'Женщина' : 'Мужчина';
      const genderLabel = Array.from(document.querySelectorAll('.form-radio__label, label'))
        .find(el => (el.textContent || '').trim() === genderText);
      if (genderLabel) rvClick(genderLabel);
      else {
        const genderVal = yfIsFemale(macroData) ? 'FEMALE' : 'MALE';
        const genderRadio = document.querySelector(`input[name="gender"][value="${genderVal}"]`);
        if (genderRadio) {
          genderRadio.checked = true;
          genderRadio.dispatchEvent(new Event('change', { bubbles: true }));
          const wrap = genderRadio.closest('label, .form-radio__item') || genderRadio;
          rvClick(wrap);
        }
      }

      if (citizenshipEl) {
        const rfOpt = Array.from(citizenshipEl.options).find(o =>
          o.value === 'RU' || /^(рф|россия)$/i.test((o.textContent || '').trim())
        );
        setNativeValue(citizenshipEl, rfOpt ? rfOpt.value : 'RU');
      }

      if (birthdateEl) setNativeValue(birthdateEl, getRandomBirthdateString());

      if (phoneEl) {
        const phoneVal = yfRuPhone(macroData.macroPhone) || (macroData.macroPhone || '');
        if (phoneVal) setNativeValue(phoneEl, phoneVal);
      }

      if (carSelectEl) {
        const isCar = (macroData.macroRole || '').toString().toLowerCase() === 'car';
        setNativeValue(carSelectEl, isCar ? 'YES' : 'NO');
      }

      if (cityEl && macroData.macroCity) {
        cityEl.focus({ preventScroll: true });
        rvClick(cityEl);
        const ddRoot = cityEl.closest('.form-custom-dropdown') ||
          cityEl.parentElement?.querySelector('.form-custom-dropdown');
        if (ddRoot) rvClick(ddRoot);

        const wantedCity = macroData.macroCity;
        let allOptions = [];
        let matchedOptions = [];
        for (let i = 0; i < 40; i++) {
          const shownWrap = document.querySelector('.form-custom-dropdown__select-list-wrapper_showed');
          if (!shownWrap) {
            rvClick(cityEl);
            if (i === 8) setNativeValue(cityEl, wantedCity);
            await sleep(50);
            continue;
          }
          allOptions = Array.from(shownWrap.querySelectorAll('.form-custom-dropdown__select-list-item, li'))
            .filter(el => {
              const r = el.getBoundingClientRect();
              return r.height > 8 && r.width > 20 && (el.textContent || '').trim().length > 0;
            });
          matchedOptions = allOptions.filter(el => rvCityMatch(el.textContent, wantedCity));
          if (matchedOptions.length > 0 || (allOptions.length > 0 && i > 6)) break;
          await sleep(50);
        }

        const optionsToUse = matchedOptions.length > 0 ? matchedOptions : allOptions;
        if (optionsToUse.length > 0) {
          let targetOption = optionsToUse[0];
          if (macroData.macroCityIndex >= 1) {
            const fixedIdx = Math.min(macroData.macroCityIndex - 1, optionsToUse.length - 1);
            targetOption = optionsToUse[fixedIdx];
          } else if (macroData.macroCityCarousel) {
            const key = 'cityIdx_' + String(macroData.macroCity).toLowerCase();
            await new Promise((resolve) => {
              chrome.storage.local.get([key], (cRes) => {
                let idx = cRes[key] || 0;
                if (idx >= optionsToUse.length) idx = 0;
                targetOption = optionsToUse[idx];
                chrome.storage.local.set({ [key]: idx + 1 }, resolve);
              });
            });
          }
          if (targetOption) rvClick(targetOption);
          await sleep(80);
        }
      }

      const consentCb = document.querySelector('.form-personal-agreement__checkbox, input[name="personal_agreement"], input[type="checkbox"][class*="agreement"]');
      if (consentCb && !consentCb.checked) {
        consentCb.checked = true;
        consentCb.dispatchEvent(new Event('change', { bubbles: true }));
        const consentLabel = consentCb.closest('label') || consentCb;
        rvClick(consentLabel);
      }

      const shouldSubmit = wantsAutoSubmit(macroData);

      const submitBtn = document.querySelector('button.form__submit, .form__submit') ||
        getSubmitButtons().pop();
      if (submitBtn) submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });

      if (shouldSubmit && submitBtn) {
        await sleep(350);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        finishLandingSubmit(false);
      } else {
        watchLandingAfterFail();
      }
    });
  }

  async function handleRabotaVkusvill() {
    await landingAutoSubmitReady;
    let attempts = 0;
    while (attempts < 40) {
      const hasForm = !!document.querySelector('input[name="firstname"], input[name="lastname"]');
      const hasCards = !!document.querySelector('a.card-row__button-icon, a[href*="courier-na-avto"], a[href*="sborschik"]');
      if (hasForm) {
        handleRabotaVkusvillForm();
        return;
      }
      if (hasCards && attempts >= 6) {
        handleRabotaVkusvillLanding();
        return;
      }
      await sleep(50);
      attempts++;
    }
    if (document.querySelector('input[name="firstname"], input[name="lastname"]')) {
      handleRabotaVkusvillForm();
    } else {
      handleRabotaVkusvillLanding();
    }
  }

  function efinLabelInput(labelText) {
    const wanted = labelText.toLowerCase();
    const label = Array.from(document.querySelectorAll('label')).find((el) => nodeText(el).toLowerCase().startsWith(wanted));
    if (!label) return null;
    const id = label.getAttribute('for');
    return id ? document.getElementById(id) : null;
  }

  function efinVisibleOptions() {
    return Array.from(document.querySelectorAll('[role="option"]')).filter((el) => {
      const box = el.getBoundingClientRect();
      return box.height > 0 && box.width > 0;
    });
  }

  function efinClickOption(option) {
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    option.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    option.click();
  }

  function efinFieldRoot(input) {
    let node = input && input.parentElement;
    let root = node;
    while (node && node.parentElement && node.parentElement !== document.body) {
      const parent = node.parentElement;
      const fields = parent.querySelectorAll('[class*="choiceInput"] input, input[role="combobox"]');
      if (new Set(Array.from(fields)).size > 1) break;
      root = parent;
      node = parent;
    }
    return root;
  }

  function efinShownValue(input) {
    const root = efinFieldRoot(input);
    if (!root) return '';
    const single = Array.from(root.querySelectorAll('[class*="singleValue"], [class*="single-value"]'))
      .find((el) => !el.closest('[role="listbox"]'));
    if (single && nodeText(single)) return nodeText(single);
    const copy = root.cloneNode(true);
    copy.querySelectorAll('[role="listbox"], input').forEach((el) => el.remove());
    return (copy.textContent || '').replace(/\s+/g, ' ').trim();
  }

  async function efinSelectionSticks(input, test) {
    for (let i = 0; i < 25; i++) {
      if (test(efinShownValue(input))) return true;
      await sleep(80);
    }
    return false;
  }

  async function efinCheckPolicy() {
    for (let i = 0; i < 5; i++) {
      const policy = document.querySelector('input[name="policy"]');
      if (policy && policy.checked) return policy;
      if (policy && i === 0) {
        const label = policy.id && document.querySelector('label[for="' + CSS.escape(policy.id) + '"]');
        if (label) label.click();
        else policy.click();
      } else if (policy && !policy.checked) {
        const setChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set;
        setChecked.call(policy, true);
        policy.dispatchEvent(new Event('input', { bubbles: true }));
        policy.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(80);
    }
    return document.querySelector('input[name="policy"]');
  }

  async function efinPickCity(input, macroData) {
    const raw = (macroData.macroCity || '').trim();
    const cityName = raw.replace(/^г(?:ор(?:од)?)?\.?\s+/i, '').replace(/\bгород\b\.?\s*/gi, '').trim();
    if (!input || !cityName) return false;
    input.focus();
    input.click();
    setNativeValue(input, cityName);
    const needle = normalizeCityText(cityName);
    let options = [];
    for (let i = 0; i < 60; i++) {
      options = efinVisibleOptions();
      if (options.some((el) => normalizeCityText(el.textContent).includes(needle)) || (macroData.macroCityIndex >= 1 && options.length)) break;
      await sleep(50);
    }
    if (!options.length) return false;
    let target = null;
    if (macroData.macroCityIndex >= 1) {
      target = options[Math.min(macroData.macroCityIndex - 1, options.length - 1)];
    } else if (macroData.macroCityCarousel) {
      const key = 'cityIdx_' + cityName.toLowerCase();
      target = await new Promise((resolve) => {
        chrome.storage.local.get([key], (res) => {
          let idx = res[key] || 0;
          if (idx >= options.length) idx = 0;
          chrome.storage.local.set({ [key]: idx + 1 }, () => resolve(options[idx]));
        });
      });
    } else {
      target = options.find((el) => normalizeCityText(el.textContent).includes(needle)) || null;
    }
    if (!target) return false;
    efinClickOption(target);
    return efinSelectionSticks(input, (text) => normalizeCityText(text).includes(needle));
  }

  function efinType(input, text) {
    input.focus();
    input.click();
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    proto.call(input, '');
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
    let typed = false;
    try { typed = document.execCommand('insertText', false, text); } catch (e) { typed = false; }
    if (!typed || !(input.value || '').toLowerCase().includes('выезд')) setNativeValue(input, text);
  }

  async function efinPickVacancy(input) {
    if (!input) return false;
    if (document.activeElement && document.activeElement !== input) document.activeElement.blur();
    efinType(input, 'выезд');
    let target = null;
    for (let i = 0; i < 60; i++) {
      target = efinVisibleOptions().find((el) => /выезд/i.test(el.textContent || ''));
      if (target) break;
      if (i === 10) efinType(input, 'выезд');
      await sleep(50);
    }
    if (!target) return false;
    efinClickOption(target);
    return efinSelectionSticks(input, (text) => /выезд/i.test(text));
  }

  async function handleEfin() {
    await landingAutoSubmitReady;
    let attempts = 0;
    while (attempts < 80 && !document.querySelector('input[name="lastName"]')) {
      await sleep(50);
      attempts++;
    }
    const lastNameEl = document.querySelector('input[name="lastName"]');
    const firstNameEl = document.querySelector('input[name="firstName"]');
    if (!lastNameEl || !firstNameEl) {
      finishLandingSubmit(false);
      return;
    }
    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);
      if (!document.hasFocus() || !wantsAutoSubmit(macroData)) await waitForPageFocus();

      if (macroData.macroLastName) setNativeValue(lastNameEl, macroData.macroLastName.trim());
      if (macroData.macroFirstName) setNativeValue(firstNameEl, macroData.macroFirstName.trim());

      let digits = (macroData.macroPhone || '').replace(/\D/g, '');
      let mailDigits = digits;
      if (mailDigits.length === 10) mailDigits = '7' + mailDigits;
      if (mailDigits.length === 11 && mailDigits.startsWith('8')) mailDigits = '7' + mailDigits.slice(1);
      const emailEl = document.querySelector('input[name="email"]');
      if (emailEl && mailDigits) setNativeValue(emailEl, mailDigits + '@gmail.com');

      const phoneEl = document.querySelector('input[type="tel"]');
      if (phoneEl) {
        if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) digits = digits.slice(1);
        await typeMaskedDigits(phoneEl, digits.slice(0, 10));
      }
      const phoneDigits = (phoneEl && phoneEl.value || '').replace(/\D/g, '');
      const phoneReady = phoneDigits.length >= 11;

      const cityInput = efinLabelInput('город');
      const vacancyInput = efinLabelInput('вакансия');
      const cityChosen = await efinPickCity(cityInput, macroData);
      const vacancyChosen = await efinPickVacancy(vacancyInput);

      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const policy = await efinCheckPolicy();
      const cityName = (macroData.macroCity || '').trim().replace(/^г(?:ор(?:од)?)?\.?\s+/i, '').replace(/\bгород\b\.?\s*/gi, '').trim();
      const cityOk = cityChosen || (!!cityName && normalizeCityText(efinShownValue(cityInput)).includes(normalizeCityText(cityName)));
      const vacancyOk = vacancyChosen || /выезд/i.test(efinShownValue(vacancyInput));

      const shouldSubmit = wantsAutoSubmit(macroData);
      const submitBtn = Array.from(document.querySelectorAll('button')).filter((el) => {
        const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const box = el.getBoundingClientRect();
        return text === 'отправить' && box.height > 20 && box.width > 20;
      }).pop() || document.querySelector('form button[type="submit"]') || getSubmitButtons().pop();
      if (shouldSubmit && submitBtn && phoneReady && cityOk && vacancyOk && policy && policy.checked) {
        submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });
        await sleep(350);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        finishLandingSubmit(!cityOk ? 'city_not_found' : false);
      } else {
        watchLandingAfterFail();
      }
    });
  }


  // ==========================================
  // АДАПТЕР ДЛЯ КУПЕР РАБОТА (cpa.kuper.ru -> kuper.ru/rabota/...)
  // ==========================================
  let kuperRabotaStarted = false;

  function kuperFireClick(el) {
    if (!el) return;
    const opts = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch (_) {}
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  async function kuperEnsureChecked(checkbox) {
    if (!checkbox) return false;
    if (checkbox.checked) return true;
    checkbox.click();
    await sleep(70);
    if (checkbox.checked) return true;
    const lbl = (checkbox.id && document.querySelector(`label[for="${CSS.escape(checkbox.id)}"]`)) || checkbox.closest('label');
    if (lbl) {
      lbl.click();
      await sleep(70);
    }
    if (checkbox.checked) return true;
    const setChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set;
    if (setChecked) {
      setChecked.call(checkbox, true);
      checkbox.dispatchEvent(new Event('input', { bubbles: true }));
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return !!checkbox.checked;
  }

  function kuperClearAndType(input, text) {
    if (!input) return;
    input.focus({ preventScroll: true });
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (proto) proto.call(input, '');
    else input.value = '';
    try {
      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' }));
    } catch (_) {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    setNativeValue(input, text);
    try {
      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
    } catch (_) {}
  }

  function kuperVisibleSelectOptions(fieldId, toggleBtn) {
    const selectors = [
      `[id^="${fieldId}-item"]`,
      '[role="listbox"] [role="option"]',
      '[role="option"]',
      '[class*="Select_option"]',
      '[class*="Select_item"]',
      '[class*="Select_list"] li',
      '[class*="Select_menu"] li',
      '[class*="Select_dropdown"] li'
    ].join(', ');

    const wrapper = (toggleBtn && (toggleBtn.closest('[class*="Select_"]') || toggleBtn.closest('[class*="FormGroup_"]') || toggleBtn.parentElement)) || null;
    const scopes = wrapper ? [wrapper, document] : [document];
    for (const scope of scopes) {
      const found = Array.from(scope.querySelectorAll(selectors)).filter((el) => {
        if (!el || el === toggleBtn) return false;
        if (el.closest('button[class*="Select_toggle"]')) return false;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 0 || rect.width <= 0) return false;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        return nodeText(el).length > 0;
      });
      if (found.length) return found;
    }
    return [];
  }

  async function kuperPickCity(macroData) {
    const raw = (macroData.macroCity || '').trim();
    const cityName = raw.replace(/^г(?:ор(?:од)?)?\.?\s+/i, '').replace(/\bгород\b\.?\s*/gi, '').trim();
    const cityInput = document.getElementById('city');
    const cityToggle = document.getElementById('city-toggle');
    if (!cityName || (!cityInput && !cityToggle)) return false;

    const needle = normalizeCityText(cityName);
    const currentText = normalizeCityText((cityInput && (cityInput.value || nodeText(cityInput))) || '');
    // Если по умолчанию уже выбрана Москва и кандидат тоже из Москвы (без карусели/индекса) — оставляем её
    if (needle === 'москва' && currentText === 'москва' && !macroData.macroCityIndex && !macroData.macroCityCarousel) {
      return true;
    }

    // Кликаем по полю/стрелке, чтобы открыть поиск, и обязательно очищаем дефолтную «Москву»
    if (cityInput) {
      kuperFireClick(cityInput);
      await sleep(90);
    }
    if (cityToggle && cityToggle.getAttribute('aria-expanded') !== 'true') {
      kuperFireClick(cityToggle);
      await sleep(100);
    }

    const activeInput = (document.getElementById('city') && document.getElementById('city').tagName === 'INPUT')
      ? document.getElementById('city')
      : (cityToggle && cityToggle.closest('[class*="Select_"]')?.querySelector('input')) || null;

    if (activeInput && !activeInput.readOnly) {
      kuperClearAndType(activeInput, cityName);
    }

    let options = [];
    for (let i = 0; i < 45; i++) {
      options = kuperVisibleSelectOptions('city', cityToggle);
      if (options.some((el) => normalizeCityText(nodeText(el)).includes(needle)) || (macroData.macroCityIndex >= 1 && options.length)) {
        break;
      }
      if (i === 10 && activeInput && !activeInput.readOnly) {
        kuperClearAndType(activeInput, cityName);
      }
      await sleep(60);
    }
    if (!options.length) return false;

    let target = null;
    if (macroData.macroCityIndex >= 1) {
      target = options[Math.min(macroData.macroCityIndex - 1, options.length - 1)];
    } else if (macroData.macroCityCarousel) {
      const key = 'cityIdx_' + cityName.toLowerCase();
      target = await new Promise((resolve) => {
        chrome.storage.local.get([key], (res) => {
          let idx = res[key] || 0;
          if (idx >= options.length) idx = 0;
          chrome.storage.local.set({ [key]: idx + 1 }, () => resolve(options[idx]));
        });
      });
    } else {
      target = options.find((el) => normalizeCityText(nodeText(el)) === needle)
        || options.find((el) => normalizeCityText(nodeText(el)).startsWith(needle))
        || options.find((el) => normalizeCityText(nodeText(el)).includes(needle))
        || null;
    }
    if (!target) return false;
    target.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    await sleep(40);
    kuperFireClick(target);
    await sleep(180);
    return true;
  }

  async function kuperPickCitizenship() {
    const citInput = document.getElementById('citizenship');
    const citToggle = document.getElementById('citizenship-toggle');
    if (!citInput && !citToggle) return true;

    if (citToggle) {
      if (citToggle.getAttribute('aria-expanded') !== 'true') kuperFireClick(citToggle);
    } else if (citInput) {
      kuperFireClick(citInput);
    }

    let options = [];
    for (let i = 0; i < 30; i++) {
      options = kuperVisibleSelectOptions('citizenship', citToggle);
      if (options.length) break;
      if (i === 10) {
        const inp = (document.getElementById('citizenship') && document.getElementById('citizenship').tagName === 'INPUT')
          ? document.getElementById('citizenship')
          : (citToggle && citToggle.closest('[class*="Select_"]')?.querySelector('input')) || null;
        if (inp && !inp.readOnly) kuperClearAndType(inp, 'Российская Федерация');
      }
      await sleep(60);
    }
    if (!options.length) return false;

    const target = options.find((el) => /^российская федерация$/i.test(nodeText(el)))
      || options.find((el) => /^(рф|россия|гражданство рф)$/i.test(nodeText(el)))
      || options.find((el) => /российская федерация|росси|\bрф\b/i.test(nodeText(el)))
      || options[0];
    if (!target) return false;
    target.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    await sleep(40);
    kuperFireClick(target);
    await sleep(180);
    return true;
  }

  function kuperFindBikeCheckbox(form) {
    const scope = form || document;
    const boxes = Array.from(scope.querySelectorAll('input[type="checkbox"]'));
    for (const cb of boxes) {
      if (cb.id === 'acceptPolicy' || cb.getAttribute('data-qa') === 'acceptPolicyCheckbox') continue;
      const lbl = (cb.id && document.querySelector(`label[for="${CSS.escape(cb.id)}"]`)) || cb.closest('label') || cb.parentElement;
      const blob = [
        cb.id || '',
        cb.name || '',
        cb.title || '',
        cb.getAttribute('aria-label') || '',
        cb.getAttribute('data-qa') || '',
        nodeText(lbl),
        nodeText(cb.closest('div'))
      ].join(' ').toLowerCase();
      if (/велосипед|bike|bicycle|velo/.test(blob)) return cb;
    }
    return null;
  }

  async function handleKuperRabota() {
    if (window !== window.top || kuperRabotaStarted) return;
    kuperRabotaStarted = true;
    await landingAutoSubmitReady;

    let attempts = 0;
    while (attempts < 100 && !document.getElementById('phone') && !document.getElementById('name') && !document.getElementById('city-toggle')) {
      await sleep(50);
      attempts++;
    }
    const phoneEl = document.getElementById('phone');
    const nameEl = document.getElementById('name');
    const surnameEl = document.getElementById('surname');
    const policyEl = document.getElementById('acceptPolicy') || document.querySelector('[data-qa="acceptPolicyCheckbox"]');
    if (!phoneEl && !nameEl) {
      finishLandingSubmit(false);
      return;
    }

    chrome.runtime.sendMessage({ action: 'requestMacroData' }, async (response) => {
      if (!response || !response.success || !response.data) return;
      const macroData = response.data;
      await beginAutoFill(macroData);

      const form = (phoneEl || nameEl || policyEl).closest('form');
      if (form) form.scrollIntoView({ behavior: 'auto', block: 'center' });
      else (phoneEl || nameEl).scrollIntoView({ behavior: 'auto', block: 'center' });
      await sleep(150);

      // 1. Город (с очисткой дефолтной Москвы)
      const cityOk = await kuperPickCity(macroData);

      // 2. Гражданство (Российская Федерация)
      await kuperPickCitizenship();

      // 3. Имя и Фамилия
      if (nameEl && macroData.macroFirstName) {
        setNativeValue(nameEl, macroData.macroFirstName.trim());
        await sleep(30);
      }
      if (surnameEl && macroData.macroLastName) {
        setNativeValue(surnameEl, macroData.macroLastName.trim());
        await sleep(30);
      }

      // 4. Телефон (маска +7 (900) 000-00-00 при вводе 10 цифр)
      let phoneReady = true;
      if (phoneEl && macroData.macroPhone) {
        let digits = String(macroData.macroPhone || '').replace(/\D/g, '');
        if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) digits = digits.slice(1);
        const ten = digits.slice(0, 10);
        await typeMaskedDigits(phoneEl, ten);
        await sleep(80);
        if ((phoneEl.value || '').replace(/\D/g, '').length < 10) {
          setNativeValue(phoneEl, '+7' + ten);
          await sleep(60);
        }
        phoneReady = (phoneEl.value || '').replace(/\D/g, '').length >= 10;
      }

      // 5. Чекбокс «Готов доставлять на велосипеде» (на peshii-kurer — всегда ставим галочку)
      const bikeEl = kuperFindBikeCheckbox(form);
      if (bikeEl) {
        await kuperEnsureChecked(bikeEl);
        await sleep(50);
      }

      // 6. Чекбокс согласия на обработку ПДн
      if (policyEl) {
        await kuperEnsureChecked(policyEl);
        await sleep(50);
      }

      // 7. Кнопка отправки внутри формы («Стать сборщиком» / «Стать автокурьером» / «Стать пешим курьером»)
      const findFormSubmit = () => {
        if (form) {
          const byType = form.querySelector('button[type="submit"]');
          if (byType && byType.getBoundingClientRect().height > 0) return byType;
          const formBtns = Array.from(form.querySelectorAll('button')).filter((b) => {
            const cls = String(b.className || '');
            return !cls.includes('Select_toggle') && !cls.includes('join-button-block') && b.getBoundingClientRect().height > 20;
          });
          if (formBtns.length) return formBtns[formBtns.length - 1];
        }
        const fallback = Array.from(document.querySelectorAll('button')).filter((b) => {
          const cls = String(b.className || '');
          const txt = nodeText(b).toLowerCase();
          return !cls.includes('Select_toggle') && !cls.includes('join-button-block') && b.getBoundingClientRect().height > 20 &&
            (/стать\s+(сборщиком|автокурьером|пешим|курьером)|отправить|откликнуться/.test(txt));
        });
        return fallback.length ? fallback[fallback.length - 1] : null;
      };

      const submitBtn = findFormSubmit();
      const shouldSubmit = wantsAutoSubmit(macroData);
      if (shouldSubmit && submitBtn && phoneReady && cityOk && (!policyEl || policyEl.checked)) {
        submitBtn.scrollIntoView({ behavior: 'auto', block: 'center' });
        await sleep(300);
        await clickThenConfirm(submitBtn);
      } else if (shouldSubmit) {
        finishLandingSubmit(!cityOk ? 'city_not_found' : false);
      } else {
        watchLandingAfterFail();
      }
    });
  }

  // Быстрый пропуск белой страницы переадресации google.*/url и регистрация #hr_fill=
  function tryHandleGoogleRedirectUrl() {
    try {
      if (window !== window.top) return false;
      if (!/(^|\.)google\.[a-z.]+$/i.test(window.location.hostname) || window.location.pathname !== '/url') return false;
      const sp = new URLSearchParams(window.location.search);
      const target = sp.get('q') || sp.get('url');
      if (!target || !/^https?:\/\//i.test(target) || !/hr_fill(?:=|%3d)/i.test(target)) return false;
      let decodedStr = target;
      if (/%23hr_fill/i.test(decodedStr)) {
        try { decodedStr = decodeURIComponent(decodedStr); } catch (e) {}
      }
      const idx = decodedStr.indexOf('#hr_fill=');
      if (idx !== -1) {
        let b64 = decodedStr.slice(idx + 9).split('&')[0].split('#')[0].trim().replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        chrome.runtime.sendMessage({ action: 'registerManualSheetFill', data: parsed }, () => {
          void chrome.runtime.lastError;
          window.location.replace(target);
        });
        return true;
      }
    } catch (e) {}
    return false;
  }

  // Общая точка входа для внешних сайтов
  function runTargetSiteMacro() {
    if (/(^|\.)docs\.google\.com$/i.test(window.location.hostname)) return;
    if (tryHandleGoogleRedirectUrl()) return;

    const isKnownSite = isKuperCpaTracker || isKuperRabota || isLarina || isRabotaVkusvill || isVkusvill || isLeadsTracker || isYandexForms || isEfin || isStaffJet;

    const startTargetHandler = (hasActiveMacro) => {
      ensureLandingAutoSubmitLoaded();
      if (hasActiveMacro) {
        setTimeout(() => { try { watchLandingAfterFail(); } catch (_) {} }, 8000);
      }
      if (isKuperCpaTracker) {
        handleLeadsTrackerKeepAlive();
      } else if (isKuperRabota) {
        handleKuperRabota();
      } else if (isLarina) {
        if (window.location.pathname.includes('form.html') || document.getElementById('leadForm')) {
          handleLarinaForm();
        } else {
          handleLarinaLanding();
        }
      } else if (isRabotaVkusvill) {
        handleRabotaVkusvill();
      } else if (isVkusvill) {
        handleVkusvillJob();
      } else if (isLeadsTracker) {
        handleLeadsTrackerKeepAlive();
      } else if (isYandexForms) {
        handleYandexForms();
      } else if (isEfin) {
        handleEfin();
      } else if (isStaffJet) {
        handleStaffJet();
      } else if (hasActiveMacro) {
        initMacro();
      }
    };

    if (window !== window.top && !isKnownSite && !document.querySelector('form, input')) {
      return;
    }

    try {
      chrome.runtime.sendMessage({ action: 'hasPendingMacro' }, (res) => {
        void chrome.runtime?.lastError;
        const hasActiveMacro = !!(res && res.active);
        if (!hasActiveMacro && !isKnownSite) return;
        startTargetHandler(hasActiveMacro);
      });
    } catch (_) {
      if (isKnownSite) startTargetHandler(false);
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') { runTargetSiteMacro(); } 
  else { document.addEventListener('DOMContentLoaded', runTargetSiteMacro); window.addEventListener('load', runTargetSiteMacro); }

} else {
  // ==========================================
  // ЛОГИКА ДЛЯ ИНТЕРФЕЙСА CRM KUPER
  // ==========================================
  const ICON_SIGNATURES = { 'cart': 'M12.6189 9.59629', 'car': 'M8.9079 16.5006', 'walker': 'M7.88116 3.06283', 'bike': ['M3243 4740', 'M2470 3989', 'M995 2503', 'M3940 2499'] };
  const ROLE_NAMES_RU = { 'cart': 'Сборщик', 'car': 'Автокурьер', 'bike': 'Велокурьер', 'walker': 'Пеший курьер' };

  const style = document.createElement('style');
  style.textContent = `
    .kuper-highlighted-block { 
      scroll-margin-top: 74px !important; 
      position: relative !important; 
      overflow: hidden !important; 
      border-radius: 8px !important; 
    }
    /* Отступ первой карточки от верхнего бортика списка (8px — такой же, как расстояние между карточками) */
    [class*="styles_rootItem__"]:first-child { margin-top: 8px !important; }
    /* Сочная полоса-индикатор слева (ширина 38px: 44px отступ кнопок - 6px зазор) с закруглением под карточку */
    .kuper-left-indicator {
      position: absolute !important;
      left: 0 !important;
      top: 0 !important;
      bottom: 0 !important;
      width: 38px !important;
      border-top-left-radius: 8px !important;
      border-bottom-left-radius: 8px !important;
      z-index: 1 !important;
      pointer-events: none !important;
    }
    /* Чекбокс внутри карточки гарантированно поверх цветного индикатора */
    .kuper-highlighted-block .ant-checkbox-wrapper,
    .kuper-highlighted-block input[type="checkbox"],
    .kuper-highlighted-block [class*="checkbox" i] {
      position: relative !important;
      z-index: 2 !important;
    }
    .kuper-rule-container { position: absolute !important; bottom: 8px !important; left: 44px !important; right: 8px !important; display: flex !important; align-items: center !important; gap: 6px !important; z-index: 5 !important; }

    /* Карточка, подошедшая ТОЛЬКО под фильтр Таблицы (без совпадения с Лендингом) */
    .kuper-table-only-block {
      position: relative !important;
      overflow: hidden !important;
      border-radius: 8px !important;
    }
    .kuper-table-only-container { position: absolute !important; bottom: 8px !important; left: 44px !important; display: flex !important; align-items: center !important; gap: 6px !important; z-index: 5 !important; }
    
    .kuper-link-btn, .kuper-sheet-btn { width: 22px !important; height: 22px !important; border-radius: 6px !important; background: #ffffff !important; border: 1px solid #cbd5e1 !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; color: #475569 !important; text-decoration: none !important; padding: 0 !important; box-shadow: none !important; transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important; }
    .kuper-link-btn:hover, .kuper-sheet-btn:hover { background: #eff6ff !important; border-color: #93c5fd !important; color: #2563eb !important; }
    .kuper-link-btn.empty-link { color: #e53e3e !important; cursor: default !important; }
    .kuper-link-btn.empty-link:hover { background: #ffffff !important; box-shadow: none !important; transform: none !important; }

    /* Кнопка отправки кандидата в Базу данных на карточке */
    .kuper-auto-submit-btn {
      width: 22px !important;
      height: 22px !important;
      border-radius: 6px !important;
      background: #ffffff !important;
      border: 1px solid #cbd5e1 !important;
      cursor: pointer !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      color: #475569 !important;
      padding: 0 !important;
      box-shadow: none !important;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important;
    }
    .kuper-auto-submit-btn:hover {
      background: #fff7ed !important;
      border-color: #fdba74 !important;
      color: #ea580c !important;
    }
    .kuper-auto-submit-btn.active {
      background: #fff7ed !important;
      border: 1px solid #fed7aa !important;
      color: #ea580c !important;
    }
    .kuper-auto-submit-btn.active:hover {
      background: #ffedd5 !important;
      border-color: #fdba74 !important;
      color: #c2410c !important;
    }
    .kuper-auto-submit-btn.in-db {
      background: #e0f2fe !important;
      border-color: #7dd3fc !important;
      color: #0369a1 !important;
    }
    .kuper-auto-submit-btn.in-db:hover {
      background: #bae6fd !important;
      border-color: #38bdf8 !important;
      color: #075985 !important;
    }
    .kuper-auto-submit-btn.is-inactive,
    .kuper-auto-submit-btn:disabled {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
      color: #cbd5e1 !important;
      cursor: default !important;
    }
    .kuper-auto-submit-btn.is-inactive:hover,
    .kuper-auto-submit-btn:disabled:hover {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
      color: #cbd5e1 !important;
      transform: none !important;
    }

    .kuper-link-btn.kuper-link-queue { position: relative !important; background: #f5f3ff !important; border-color: #c4b5fd !important; color: #7c3aed !important; }
    .kuper-link-btn.kuper-link-queue:hover { background: #ede9fe !important; border-color: #a78bfa !important; color: #6d28d9 !important; }
    .kuper-link-btn.kuper-link-queue > svg:not(.kuper-queue-plane) { width: 10px !important; height: 10px !important; transform: translate(-2px, 2px); }
    .kuper-link-btn.kuper-link-queue .kuper-queue-plane { position: absolute; top: 2px; right: 2px; width: 8px; height: 8px; pointer-events: none; }
    .kuper-link-btn.kuper-link-live { background: #eff6ff !important; border-color: #93c5fd !important; color: #2563eb !important; }
    .kuper-link-btn.kuper-link-live:hover { background: #dbeafe !important; border-color: #60a5fa !important; }
    .kuper-link-btn.kuper-link-split { background: #eff6ff !important; border-color: var(--kt-link-border) !important; color: #2563eb !important; }
    .kuper-link-btn.kuper-link-split:hover { background: #dbeafe !important; }
    .kuper-link-btn.kuper-link-split .kuper-chain-b { stroke: var(--kt-link-fg) !important; }
    .kuper-link-btn.kuper-link-disabled { background: #f1f5f9 !important; border-color: #e2e8f0 !important; color: #cbd5e1 !important; cursor: default !important; }
    .kuper-link-btn.kuper-link-disabled:hover { background: #f1f5f9 !important; border-color: #e2e8f0 !important; color: #cbd5e1 !important; transform: none !important; }
    .kuper-link-btn.empty-link:not(.kuper-link-split) { color: #e53e3e !important; }
    .kuper-sheet-btn.active { background: var(--kt-bg) !important; border-color: var(--kt-border) !important; color: var(--kt-fg) !important; }
    .kuper-sheet-btn.active:hover { background: var(--kt-bg-hover) !important; }
    
    /* Кнопки навигации (спокойный стиль без прыжков + отступ от пары действий) */
    .kuper-next-btn { margin-left: 6px !important; }
    .kuper-prev-btn, .kuper-next-btn { width: 22px !important; height: 22px !important; border-radius: 6px !important; background-color: #ffffff !important; color: #64748b !important; border: 1px solid #cbd5e1 !important; display: flex !important; align-items: center !important; justify-content: center !important; cursor: pointer !important; box-shadow: none !important; padding: 0 !important; transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important; }
    .kuper-prev-btn:hover, .kuper-next-btn:hover { background-color: #f1f5f9 !important; border-color: #94a3b8 !important; color: #1e293b !important; }
    .kuper-prev-btn.nav-step-landing, .kuper-next-btn.nav-step-landing { background: #eff6ff !important; border-color: #93c5fd !important; color: #2563eb !important; }
    .kuper-prev-btn.nav-step-landing:hover, .kuper-next-btn.nav-step-landing:hover { background: #dbeafe !important; border-color: #60a5fa !important; }
    .kuper-prev-btn.nav-step-table, .kuper-next-btn.nav-step-table { background: var(--nav-bg) !important; border-color: var(--nav-border) !important; color: var(--nav-fg) !important; }
    
    .kuper-tag-chip { position: relative !important; display: inline-flex !important; align-items: center !important; font-size: 11px !important; font-weight: 600 !important; padding: 2px 10px !important; border-radius: 12px !important; background: rgba(255,255,255,0.9) !important; border: 1px solid rgba(0,0,0,0.12) !important; color: #1e293b !important; cursor: pointer !important; box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important; transition: all 0.2s ease !important; user-select: none !important; flex-shrink: 0 !important; }
    .kuper-tag-chip:hover { background: #ffffff !important; box-shadow: 0 2px 4px rgba(0,0,0,0.1) !important; }
    .kuper-chip-bang, .kuper-chip-pause { width: 12px !important; height: 12px !important; margin-right: 4px !important; flex-shrink: 0 !important; filter: drop-shadow(0 0 1px #fff) drop-shadow(0 0 2px #facc15) drop-shadow(0 0 4px #facc15) !important; }
    .kuper-tag-chip.excluded { background: #e2e8f0 !important; color: #94a3b8 !important; text-decoration: line-through !important; }
    .kuper-tag-chip.limit-hit { background: #e2e8f0 !important; color: #94a3b8 !important; cursor: default !important; box-shadow: none !important; }
    .kuper-tag-chip.limit-hit:hover { background: #e2e8f0 !important; box-shadow: none !important; }
    .kuper-chip-mark { width: 14px !important; height: 14px !important; margin-right: 5px !important; flex-shrink: 0 !important; filter: drop-shadow(0 1px 1px rgba(15, 23, 42, 0.22)) !important; }
    .kuper-stripe-q { position: absolute !important; z-index: 2 !important; width: 16px !important; height: 16px !important; pointer-events: none !important; filter: drop-shadow(0 0 1px #fff) drop-shadow(0 0 2px #facc15) drop-shadow(0 0 4px #facc15) !important; }
    .kuper-stripe-q svg { display: block; width: 16px; height: 16px; }
    .kuper-table-count { font-size: 11px !important; font-weight: 800 !important; line-height: 22px !important; flex-shrink: 0 !important; white-space: nowrap !important; pointer-events: none !important; }
    .kuper-chip-count { margin-left: 6px !important; padding: 0 5px !important; border-radius: 8px !important; background: rgba(15, 23, 42, 0.14) !important; font-size: 10px !important; font-weight: 700 !important; line-height: 16px !important; flex-shrink: 0 !important; }
    .kuper-chip-yellow { margin-right: 4px !important; flex-shrink: 0 !important; color: #a16207 !important; background: #fef9c3 !important; border-radius: 6px !important; padding: 0 4px !important; line-height: 16px !important; }
    .kuper-tag-chip.limit-hit .kuper-chip-count { color: #dc2626 !important; }

    .kuper-rule-details { display: none; position: fixed; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; font-size: 11px; color: #1e293b; box-shadow: 0 4px 6px rgba(0,0,0,0.15); white-space: nowrap; z-index: 1000; cursor: default; text-decoration: none; }
    .kuper-rule-details.show { display: block; }

    /* Карточка, ожидающая вердикт Gemini AI — нейтральный серый индикатор без кнопок */
    .kuper-pending-block { position: relative !important; overflow: hidden !important; border-radius: 8px !important; }

    /* Строка ФИО над кнопками. Лишние чипы встают следом за именем и полом. Первая линия у нижнего края, остальные растут вверх. */
    .kuper-name-row { position: absolute !important; left: 44px !important; right: 8px !important; bottom: 38px !important; display: flex !important; flex-wrap: wrap-reverse !important; align-items: center !important; gap: 6px !important; z-index: 4 !important; pointer-events: none !important; }
    .kuper-name-row .kuper-tag-chip { pointer-events: auto !important; }
    .kuper-name-badge { position: static !important; display: inline-flex !important; align-items: center !important; gap: 5px !important; flex-shrink: 0 !important; height: 22px !important; box-sizing: border-box !important; font-size: 11.5px !important; font-weight: 700 !important; color: #0f172a !important; background: #f8fafc !important; border: 1px solid #cbd5e1 !important; border-radius: 7px !important; padding: 0 9px !important; margin: 0 !important; box-shadow: 0 1px 2px rgba(15,23,42,0.06) !important; width: fit-content !important; line-height: 20px !important; white-space: nowrap !important; pointer-events: none !important; }
    .kuper-name-badge svg { width: 12px !important; height: 12px !important; flex-shrink: 0 !important; }
    /* Пустой слот той же ширины, что кнопка 22px — чтобы Таблица/навигация не съезжали, когда нет Лендинга и автоотправки */
    .kuper-btn-spacer { width: 22px !important; height: 22px !important; flex-shrink: 0 !important; pointer-events: none !important; visibility: hidden !important; }
  `;
  if (!document.head.contains(style)) document.head.appendChild(style);

  let cachedRules = [];
  let tableSettings = { enabled: false, strictNameCheck: false, postUrl: '', sheetUrl: '', cities: [], texts: [], roles: [], genders: [], color: '#4CAF50' };
  let landingAutoSubmitEnabled = false;
  let landingEnabled = true;
  let landingTimeWindow = null;
  let landingSendCounts = {};
  let landingYellow = {};
  let tableSendCount = 0;
  let dadataEnabled = true;
  let dadataMode = 'free';
  let dadataKey = '';
  let dadataSecret = '';
  let dadataCache = {};
  // Настройки Gemini AI: при включении и наличии ключа полностью замещает DaData
  // как источник нормализации ФИО, а также добавляет проверку валидности и пола.
  let geminiEnabled = false;
  let geminiApiKey = '';
  let geminiApiBase = '';
  let geminiModel = '';
  let geminiCache = {}; // rawName -> { pending } | { isValid, firstName, lastName, gender: 'male'|'female' }
  let geminiCacheSaveTimer = null;

  function scheduleSaveGeminiCache() {
    clearTimeout(geminiCacheSaveTimer);
    geminiCacheSaveTimer = setTimeout(() => {
      const compact = {};
      const keys = Object.keys(geminiCache).filter(k => geminiCache[k] && !geminiCache[k].pending);
      keys.slice(-3000).forEach(k => { compact[k] = geminiCache[k]; });
      chrome.storage.local.set({ geminiNameCache: compact });
    }, 800);
  }

  const JUNK_NAME_WORDS_CT = new Set([
    'тест', 'тестовый', 'тестовая', 'тестовое', 'test', 'testing', 'tester',
    'проверка', 'аноним', 'анонимный', 'user', 'admin', 'root', 'guest',
    'qwerty', 'asdf', 'zxcv', 'йцукен', 'фыва', 'нет', 'none', 'null', 'undefined',
    'имя', 'фамилия', 'отчество', 'фио', 'кандидат', 'клиент', 'заявка', 'соискатель',
    'курьер', 'сборщик', 'водитель', 'доставка', 'автокурьер', 'велокурьер', 'пеший',
    'работа', 'подработка', 'спам', 'фейк', 'фэйк', 'дубль', 'удален', 'удалён', 'неизвестно', 'xxx'
  ]);

  function isJunkNameTokenCt(word) {
    const s = String(word || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');
    if (!s || s.length < 2) return true;
    if (JUNK_NAME_WORDS_CT.has(s)) return true;
    if (/(.)\1{2,}/.test(s)) return true;
    return false;
  }

  function warmGeminiCacheFromDbStatus(it) {
    if (!it || !it.origRawName || !it.cleanName) return;
    const key = String(it.origRawName).trim();
    if (!key || (geminiCache[key] && !geminiCache[key].pending)) return;
    const parts = String(it.cleanName).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return;
    const firstName = parts[0] || '';
    const lastName = parts.slice(1).join(' ');
    const gRaw = String(it.gender || '').trim().toUpperCase();
    const genderKey = gRaw === 'Ж' || gRaw === 'F' ? 'female' : (gRaw === 'М' || gRaw === 'M' ? 'male' : '');
    if (firstName.length >= 2 && genderKey && !isJunkNameTokenCt(firstName) && (!lastName || !isJunkNameTokenCt(lastName))) {
      geminiCache[key] = {
        isValid: firstName.length >= 2 && lastName.length >= 2,
        firstName,
        lastName,
        gender: genderKey
      };
    }
  }
  let observer;
  const blockMatchedRules = new WeakMap(); // block -> [{ rule, cityToPass, useCarousel }]

  const SHEET_ICON_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>`;
  const TO_TABLE_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"></path><path d="M17 3h2a2 2 0 0 1 2 2v2"></path><path d="M21 17v2a2 2 0 0 1-2 2h-2"></path><path d="M7 21H5a2 2 0 0 1-2-2v-2"></path><circle cx="12" cy="12" r="3"></circle><path d="m16 16-1.9-1.9"></path></svg>`;
  const PLANE_ICON_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>`;
  const CHIP_BANG_SVG = `<svg class="kuper-chip-bang" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="12" y1="6.8" x2="12" y2="13.4" stroke="#475569" stroke-width="2.6" stroke-linecap="round"></line><circle cx="12" cy="17" r="1.5" fill="#475569"></circle></svg>`;
  const CHIP_PAUSE_SVG = `<svg class="kuper-chip-pause" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="9.5" y1="7.5" x2="9.5" y2="16.5" stroke="#d97706" stroke-width="2.6" stroke-linecap="round"></line><line x1="14.5" y1="7.5" x2="14.5" y2="16.5" stroke="#d97706" stroke-width="2.6" stroke-linecap="round"></line></svg>`;
  const CHIP_OK_SVG = `<svg class="kuper-chip-mark ok" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><polyline points="17 8.8 10.6 15.2 7.2 11.8" fill="none" stroke="#16a34a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  const CHIP_OK_SHEET_SVG = `<svg class="kuper-chip-mark ok-sheet" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="8.5" y1="15.5" x2="15.5" y2="8.5" stroke="#16a34a" stroke-width="2.6" stroke-linecap="round"></line><polyline points="9.5 8.5 15.5 8.5 15.5 14.5" fill="none" stroke="#16a34a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  const CHIP_SHEET_SVG = `<svg class="kuper-chip-mark sheet" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><circle cx="12" cy="12" r="6.5" fill="none" stroke="#0284c7" stroke-width="2.2"></circle><polyline points="12 8.5 12 12 14.4 13.4" fill="none" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  const CHIP_DUP_SVG = `<svg class="kuper-chip-mark dup" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="7.5" y1="9.6" x2="16.5" y2="9.6" stroke="#b45309" stroke-width="2.6" stroke-linecap="round"></line><line x1="7.5" y1="14.4" x2="16.5" y2="14.4" stroke="#b45309" stroke-width="2.6" stroke-linecap="round"></line></svg>`;
  const CHIP_FAIL_SVG = `<svg class="kuper-chip-mark fail" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="8.5" y1="8.5" x2="15.5" y2="15.5" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"></line><line x1="15.5" y1="8.5" x2="8.5" y2="15.5" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"></line></svg>`;
  const CHIP_SKIP_SVG = `<svg class="kuper-chip-mark skip" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"></circle><line x1="7.5" y1="12" x2="16.5" y2="12" stroke="#64748b" stroke-width="2.6" stroke-linecap="round"></line></svg>`;
  const CHIP_QUEUE_SVG = `<svg class="kuper-chip-mark queue" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" title="В очереди. Правый щелчок — снять только этот фильтр"><circle cx="12" cy="12" r="11" fill="#fff"></circle><path d="m22 2-7 20-4-9-9-4Z" fill="#7c3aed" transform="translate(12 12) scale(0.58) translate(-12 -12)"></path></svg>`;
  const QUEUE_CORNER_PLANE = `<svg class="kuper-queue-plane" viewBox="0 0 24 24" aria-hidden="true" width="8" height="8"><path d="m22 2-7 20-4-9-9-4Z" fill="currentColor"></path></svg>`;
  const CHECK_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  const MALE_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="14" r="5"></circle><line x1="19" y1="5" x2="13.6" y2="10.4"></line><polyline points="15 5 19 5 19 9"></polyline></svg>`;
  const FEMALE_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="#db2777" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="6"></circle><line x1="12" y1="15" x2="12" y2="21"></line><line x1="9" y1="18" x2="15" y2="18"></line></svg>`;

  let processTimer = null;
  function requestProcessDOM() {
    if (processTimer) clearTimeout(processTimer);
    processTimer = setTimeout(() => { processDOM(); }, 150); 
  }

  // САНИТАР ТЕКСТА
  function sanitizeText(str) {
    if (!str) return '';
    let s = str.toString().toLowerCase();
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    s = s.replace(/ё/g, 'е').replace(/й/g, 'и');
    const latinToCyr = { 'a': 'а', 'o': 'о', 'e': 'е', 'c': 'с', 'p': 'р', 'x': 'х', 'y': 'у' };
    s = s.replace(/[aoecpxy]/g, m => latinToCyr[m] || m);
    s = s.replace(/[-–—−]/g, '-').replace(/[\s\xA0]+/g, ' ').trim();
    return s;
  }

  // ИЗОЛИРОВАННЫЙ ПОИСК
  function getCityFingerprint(block) {
    let pureText = '';
    const secElements = block.querySelectorAll('[class*="styles_secondaryText__"]');
    secElements.forEach(el => { pureText += el.textContent + ' '; });
    return sanitizeText(pureText);
  }

  function getStageFingerprint(block) {
    let pureText = '';
    const stageElements = block.querySelectorAll('[class*="styles_stageTitle__"]');
    stageElements.forEach(el => { pureText += el.textContent + ' '; });
    return sanitizeText(pureText);
  }

  function clearHighlight(b) {
    if (!b.classList.contains('kuper-highlighted-block') && !b.dataset.appliedRuleNames) return;
    b.classList.remove('kuper-highlighted-block'); 
    b.style.removeProperty('background-color'); b.style.removeProperty('background-image'); 
    b.style.removeProperty('border-radius');
    b.style.removeProperty('overflow');
    b.style.removeProperty('position');
    b.style.removeProperty('padding-bottom');
    b.style.removeProperty('padding-top');
    delete b.dataset.ruleColor; delete b.dataset.appliedRuleNames; delete b.dataset.fingerprint; delete b.dataset.excludedRuleNames; delete b.dataset.hasTableMatch; delete b.dataset.autoSubmit; delete b.dataset.tableExport; delete b.dataset.tableCity; delete b.dataset.detectedRole;
    const nameNode = b.querySelector('[class*="styles_nameColumn__"]');
    if (nameNode && nameNode.dataset.originalName) {
      nameNode.textContent = nameNode.dataset.originalName;
      delete nameNode.dataset.originalName; nameNode.style.backgroundColor = '';
      nameNode.style.removeProperty('display'); nameNode.style.removeProperty('flex-direction');
    }
    const nameRow = b.querySelector('.kuper-name-row');
    if (nameRow) nameRow.remove();
    const indicator = b.querySelector('.kuper-left-indicator');
    if (indicator) indicator.remove();
    const container = b.querySelector('.kuper-rule-container');
    if (container) container.remove();
    blockMatchedRules.delete(b);
  }

  // Убирает оформление карточки, подошедшей ТОЛЬКО под фильтр Таблицы (без Лендинга)
  function clearTableOnlyBlock(b) {
    if (!b.classList.contains('kuper-table-only-block')) return;
    b.classList.remove('kuper-table-only-block');
    b.style.removeProperty('position');
    b.style.removeProperty('overflow');
    b.style.removeProperty('border-radius');
    b.style.removeProperty('padding-bottom');
    b.style.removeProperty('padding-top');
    b.style.removeProperty('background-color');
    delete b.dataset.tableSignature; delete b.dataset.tableFingerprint; delete b.dataset.hasTableMatch; delete b.dataset.tableExport; delete b.dataset.tableCity;
    const nameRow = b.querySelector('.kuper-name-row');
    if (nameRow) nameRow.remove();
    const indicator = b.querySelector('.kuper-left-indicator');
    if (indicator) indicator.remove();
    const container = b.querySelector('.kuper-table-only-container');
    if (container) container.remove();
  }

  // Проверяет совпадение города по списку правил.
  // Синтаксис строки: "Город", "Город = Другой", а также суффикс:
  //   "!"  (или устаревшее "!0") — карусель: пункты списка формы выбираются по кругу;
  //   "!N" / "! N" (N >= 1)      — всегда выбирать N-й пункт списка формы (счёт с 1).
  function ruleSetsOf(rule) {
    if (rule && Array.isArray(rule.sets) && rule.sets.length) return rule.sets;
    return [{ roles: (rule && rule.roles) || [], genders: (rule && rule.genders) || [], cities: (rule && rule.cities) || [], texts: (rule && rule.texts) || [] }];
  }

  function setIsBlank(set) {
    return !(set.roles || []).length && !(set.genders || []).length && !(set.cities || []).length && !(set.texts || []).length;
  }

  function stageExact(block, texts) {
    if (!texts || !texts.length) return true;
    const wanted = texts.map(sanitizeText).filter(Boolean);
    if (!wanted.length) return true;
    const titles = Array.from(block.querySelectorAll('[class*="styles_stageTitle__"]')).map((el) => sanitizeText(el.textContent));
    const results = Array.from(block.querySelectorAll('[class*="styles_stageResult__"]')).map((el) => sanitizeText(el.textContent)).filter(Boolean);
    return wanted.some((item) => titles.some((title) => title === item) || results.some((title) => title === item));
  }

  function matchSets(rule, block, cityFingerprint, detectedRole) {
    const hits = [];
    ruleSetsOf(rule).forEach((set) => {
      if (setIsBlank(set)) return;
      const cityRes = matchCityList(set.cities || [], cityFingerprint);
      if (!cityRes.matched || !stageExact(block, set.texts || [])) return;
      if ((set.roles || []).length && !(set.roles || []).includes(detectedRole)) return;
      const finalCityToPass = cityRes.cityStr.includes('=') ? cityRes.cityStr.split('=')[1].trim() : cityRes.cityStr;
      hits.push({ genders: set.genders || [], cityToPass: finalCityToPass, useCarousel: cityRes.useCarousel, cityIndex: cityRes.cityIndex });
    });
    return hits;
  }

  function pickGenderHit(hits, genderKey) {
    return (hits || []).find((hit) => !(hit.genders || []).length || (hit.genders || []).includes(genderKey)) || null;
  }

  function formatCardPhone(raw) {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) digits = digits.slice(1);
    if (digits.length !== 10) return '';
    return '+7' + digits;
  }

  function extractCardPhone(text) {
    const match = String(text || '').match(/\+7\s*\(?\d{3}\)?(?:[\s()-]*\d){7}/);
    return match ? formatCardPhone(match[0]) : '';
  }

  const CRM_SORT_LABELS = [
    'по дате добавления от новых к старым',
    'по дате добавления от старых к новым',
    'по дате обновления этапа от новых к старым',
    'по дате обновления этапа от старых к новым'
  ];

  function readCrmSortLabel() {
    const known = new Set(CRM_SORT_LABELS);
    const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
    const nodes = document.querySelectorAll('.ant-select-selection-item, .ant-select-item-option-selected');
    for (const node of nodes) {
      const label = clean(node.getAttribute('title') || node.textContent);
      if (known.has(label)) return label;
    }
    return '';
  }

  function readCandidateCard(block) {
    if (!block) return null;
    const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
    const name = ((nameNode && (nameNode.dataset.originalName || nameNode.textContent)) || '').replace(/\s+/g, ' ').trim();
    const phone = extractCardPhone(block.innerText || '');
    const cityNode = block.querySelector('[class*="styles_secondaryText__"]');
    let city = '';
    if (cityNode) {
      const copy = cityNode.cloneNode(true);
      copy.querySelectorAll('button, svg').forEach((el) => el.remove());
      city = (copy.textContent || '').replace(/\s+/g, ' ').trim();
    }
    const roleKey = block.dataset.detectedRole || '';
    const role = roleKey ? (ROLE_NAMES_RU[roleKey] || '') : '';
    return {
      name,
      phone,
      role,
      city,
      date: stageDateText(block),
      time: stageTimeText(block),
      sort: readCrmSortLabel()
    };
  }

  let landingRememberChain = Promise.resolve();
  let candidateLogChain = Promise.resolve();
  const CANDIDATE_LOG_MAX = 4000;

  function formatProcessedAt(date) {
    const pad = (value) => String(value).padStart(2, '0');
    return pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + '.' + date.getFullYear() + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function parsedFio(rawName) {
    const parsed = cachedIdentity(rawName) || applyFallback(rawName);
    if (!parsed || parsed.pending || parsed.latin) return applyFallback(rawName);
    return parsed;
  }

  function recordCandidate(block, rawName, filterName, outcome, city) {
    const card = readCandidateCard(block);
    if (!card) return;
    const sourceName = rawName || card.name;
    const parsed = parsedFio(sourceName);
    const id = [nameCacheKey(sourceName), card.date, card.time].join('|');
    if (!nameCacheKey(sourceName) && !card.date && !card.time) return;
    const role = ROLE_NAMES_RU[block.dataset.detectedRole] || ROLE_NAMES_RU.walker;
    candidateLogChain = candidateLogChain.then(() => new Promise((resolve) => {
      chrome.storage.local.get('candidateLog', (res) => {
        let rows = Array.isArray(res.candidateLog) ? res.candidateLog.slice() : [];
        let row = null;
        for (let i = 0; i < rows.length; i += 1) {
          if (rows[i] && rows[i].id === id) { row = rows[i]; break; }
        }
        if (!row) {
          row = {
            id,
            crmDate: card.date || '',
            crmTime: card.time || '',
            processedAt: formatProcessedAt(new Date()),
            fio: [parsed.surname, parsed.name, parsed.patronymic].filter(Boolean).join(' '),
            fioCrm: card.name || sourceName,
            phone: card.phone || '',
            role,
            city: city || card.city || '',
            filters: [],
            outcome: outcome === 'sent' ? 'sent' : 'fail'
          };
          rows.push(row);
        } else {
          row.processedAt = formatProcessedAt(new Date());
          if (city) row.city = city;
          if (!row.fio) row.fio = [parsed.surname, parsed.name, parsed.patronymic].filter(Boolean).join(' ');
          if (role) row.role = role;
        }
        if (outcome === 'sent') {
          row.outcome = 'sent';
          const name = String(filterName || '').trim();
          if (name && row.filters.indexOf(name) < 0) row.filters.push(name);
        } else if (row.outcome !== 'sent') row.outcome = 'fail';
        if (rows.length > CANDIDATE_LOG_MAX) rows = rows.slice(rows.length - CANDIDATE_LOG_MAX);
        chrome.storage.local.set({ candidateLog: rows }, () => {
          if (chrome.runtime.lastError && rows.length > 50) {
            chrome.storage.local.set({ candidateLog: rows.slice(Math.floor(rows.length / 2)) }, () => resolve());
            return;
          }
          resolve();
        });
      });
    })).catch(() => {});
  }

  function sameLandingCandidate(a, b) {
    return !!(a && b && a.name === b.name && a.phone === b.phone && (a.name || a.phone));
  }

  function rememberLandingCandidate(ruleId, ruleName, block) {
    const snap = readCandidateCard(block);
    if (!snap || (!snap.name && !snap.phone)) return;
    snap.sentAt = formatProcessedAt(new Date());
    const filterName = String(ruleName || '').trim();
    landingRememberChain = landingRememberChain.then(() => new Promise((resolve) => {
      chrome.storage.local.get(['landingLastByRule', 'landingLastCandidate'], (res) => {
        const map = Object.assign({}, res.landingLastByRule || {});
        const prev = res.landingLastCandidate;
        const filters = sameLandingCandidate(prev, snap) && Array.isArray(prev.filters) ? prev.filters.slice() : [];
        if (filterName && filters.indexOf(filterName) < 0) filters.push(filterName);
        snap.filters = filters;
        Object.keys(map).forEach((id) => {
          if (sameLandingCandidate(map[id], snap)) map[id] = Object.assign({}, map[id], snap, { filters: filters.slice() });
        });
        if (ruleId) map[ruleId] = Object.assign({}, snap, { filters: filters.slice() });
        const globalSnap = Object.assign({}, snap, { filters: filters.slice() });
        chrome.storage.local.set({ landingLastByRule: map, landingLastCandidate: globalSnap }, resolve);
      });
    })).catch(() => {});
  }

  function rememberTableCandidate(block) {
    const snap = readCandidateCard(block);
    if (!snap || (!snap.name && !snap.phone)) return;
    chrome.storage.local.set({ tableLastCandidate: snap });
  }

  function matchCityList(citiesList, cityFingerprint) {
    if (!citiesList || citiesList.length === 0) return { matched: true, cityStr: '', useCarousel: false, cityIndex: 0 };
    for (const c of citiesList) {
      const flagMatch = c.match(/!\s*(\d*)\s*$/);
      let useCarousel = false;
      let cityIndex = 0;
      if (flagMatch) {
        const n = flagMatch[1] ? parseInt(flagMatch[1], 10) : 0;
        if (n >= 1) cityIndex = n; else useCarousel = true;
      }
      const cleanStr = c.replace(/!\s*\d*\s*$/, '').trim();
      const searchCityRaw = cleanStr.includes('=') ? cleanStr.split('=')[0].trim() : cleanStr;
      const searchCity = sanitizeText(searchCityRaw);
      if (cityFingerprint.includes(searchCity)) {
        return { matched: true, cityStr: cleanStr, useCarousel, cityIndex };
      }
    }
    return { matched: false, cityStr: '', useCarousel: false, cityIndex: 0 };
  }

  // Разрешение конфликтов между фильтрами.
  // 1) Таблица главнее, пока её лимит не исчерпан: правила Лендинга из tableSettings.ignoredLandingRules отбрасываются, если кандидат подошёл под Таблицу.
  //    Когда лимит таблицы выбран, этот игнор снимается и те же люди начинают попадать в указанные фильтры.
  // 2) Правила Лендинга между собой: обрабатываются сверху вниз, побеждает верхнее (убитое правило других не убивает).
  // 3) Если оставшееся правило исключает Таблицу ("__table__") — Таблица отменяется, а приоритетные исключения Таблицы снимаются.
  function resolveFilterConflicts(matchedRules, tableMatch) {
    function applyRuleVsRule(list) {
      const killed = new Set();
      list.forEach(m => {
        if (killed.has(m.rule.name)) return;
        (m.rule.ignoredFilters || []).forEach(n => killed.add(n));
      });
      return list.filter(m => !killed.has(m.rule.name));
    }

    let rules = matchedRules;
    if (tableMatch && !isTableLimitExhausted()) {
      const tableIgnored = new Set(tableSettings.ignoredLandingRules || []);
      rules = rules.filter(m => !tableIgnored.has(m.rule.name));
    }
    let alive = applyRuleVsRule(rules);

    if (tableMatch && alive.some(m => (m.rule.ignoredFilters || []).includes('__table__'))) {
      tableMatch = null;
      alive = applyRuleVsRule(matchedRules);
    }
    return { matchedRules: alive, tableMatch };
  }

  // Набор имён правил, чьи ссылки исключены из массового открытия (хранится прямо в DOM карточки)
  function getExcludedSet(block) {
    const raw = block.dataset.excludedRuleNames || '';
    return new Set(raw.split('|').filter(Boolean));
  }
  function setExcludedSet(block, set) {
    block.dataset.excludedRuleNames = Array.from(set).join('|');
  }

  // Окрашивает сочную полосу-индикатор слева карточки в "зебру" из цветов совпавших правил (серый — для исключённых).
  // Если подошла и Таблица, слева формируется сплит-индикатор: 18px цвет Таблицы | 2px белый разделитель | 18px цвета Лендинга.
  function applyZebraBackground(block) {
    const matched = blockMatchedRules.get(block) || [];
    if (matched.length === 0) return;
    const excluded = getExcludedSet(block);
    const GRAY = '#cbd5e0';
    const roles = chipRoleMap(matched, excluded);
    const stripe = matched.filter((m) => roles.get(m.rule.id || m.rule.name) !== 'reserve');
    const n = stripe.length || matched.length;
    const source = stripe.length ? stripe : matched;
    const stops = source.map((m, i) => {
      const color = (excluded.has(m.rule.name) || isRuleExhausted(m.rule)) ? GRAY : m.rule.color;
      const start = (i / n) * 100;
      const end = ((i + 1) / n) * 100;
      return `${color} ${start}% ${end}%`;
    }).join(', ');

    let indicator = block.querySelector('.kuper-left-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.className = 'kuper-left-indicator';
      block.appendChild(indicator);
    }

    const hasTable = block.dataset.hasTableMatch === 'true';
    if (hasTable) {
      const tableColor = (tableSettings && tableSettings.color) || '#4CAF50';
      indicator.style.setProperty(
        'background-image',
        `linear-gradient(to right, ${tableColor} 0px, ${tableColor} 18px, #ffffff 18px, #ffffff 20px, transparent 20px, transparent 38px), linear-gradient(to bottom, ${stops})`,
        'important'
      );
    } else {
      indicator.style.setProperty('background-image', `linear-gradient(to bottom, ${stops})`, 'important');
    }
    indicator.style.setProperty('background-color', 'transparent', 'important');
    indicator.querySelectorAll('.kuper-stripe-q').forEach((el) => el.remove());
    source.forEach((m, i) => {
      if (!m.rule || excluded.has(m.rule.name) || isRuleExhausted(m.rule) || !prelimFull(m.rule)) return;
      const mark = document.createElement('span');
      mark.className = 'kuper-stripe-q';
      mark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="#fff" stroke-width="2"></circle><path d="M10 8.5v7M14 8.5v7" stroke="#fff" stroke-width="2" stroke-linecap="round"></path></svg>';
      mark.style.setProperty('top', `calc(${((i + 1) / n) * 100}% - 18px)`, 'important');
      mark.style.setProperty('left', hasTable ? '22px' : '2px', 'important');
      indicator.appendChild(mark);
    });
  }

  // Режим шага стрелками: all | landing | table. ПКМ считает серию кликов.
  let navStep = 'all';
  let navRmbCount = 0;
  let navRmbTimer = null;
  const CHAIN_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path class="kuper-chain-a" d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path class="kuper-chain-b" d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`;

  // Приглушает слишком светлый цвет (белый/жёлтый), чтобы иконка и рамка кнопки оставались видимыми
  function readableAccent(hex) {
    let c = (hex || '#4CAF50').replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return '#4CAF50';
    let r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (lum > 0.7) { r = Math.round(r * 0.55); g = Math.round(g * 0.55); b = Math.round(b * 0.55); }
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function applyNavModeStyles() {
    const accent = readableAccent((tableSettings && tableSettings.color) || '#4CAF50');
    document.querySelectorAll('.kuper-next-btn, .kuper-prev-btn').forEach(btn => {
      btn.classList.remove('nav-step-landing', 'nav-step-table');
      btn.style.removeProperty('--nav-bg');
      btn.style.removeProperty('--nav-border');
      btn.style.removeProperty('--nav-fg');
      if (navStep === 'landing') btn.classList.add('nav-step-landing');
      else if (navStep === 'table') {
        btn.classList.add('nav-step-table');
        btn.style.setProperty('--nav-bg', hexToRgba(accent, 0.12));
        btn.style.setProperty('--nav-border', hexToRgba(accent, 0.55));
        btn.style.setProperty('--nav-fg', accent);
      }
    });
  }

  function queueNavRightClick() {
    navRmbCount += 1;
    if (navRmbTimer) clearTimeout(navRmbTimer);
    navRmbTimer = setTimeout(() => {
      const n = ((navRmbCount - 1) % 4) + 1;
      navRmbCount = 0;
      navRmbTimer = null;
      if (n === 2) navStep = 'landing';
      else if (n === 3) navStep = 'table';
      else navStep = 'all';
      updateNavButtonsState();
      applyNavModeStyles();
    }, 500);
  }

  function isTableCard(block) {
    return block.classList.contains('kuper-table-only-block') || block.dataset.hasTableMatch === 'true';
  }
  function isLandingCard(block) {
    return block.classList.contains('kuper-highlighted-block');
  }
  // Подходит ли карточка под текущий режим навигации
  function isNavCandidate(block) {
    if (navStep === 'landing') return isLandingCard(block);
    if (navStep === 'table') return isTableCard(block);
    return isLandingCard(block) || isTableCard(block);
  }

  const NAV_ICON_NEXT = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
  const NAV_ICON_PREV = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>`;
  const NAV_ICON_END = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#e53e3e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;

  function setNavBtnState(btn, isNext, hasTarget) {
    if (!btn) return;
    const state = hasTarget ? 'active' : 'disabled';
    if (btn.dataset.btnState === state) return;
    btn.dataset.btnState = state;
    if (hasTarget) {
      btn.innerHTML = isNext ? NAV_ICON_NEXT : NAV_ICON_PREV;
      btn.title = isNext ? "Перейти к следующему кандидату" : "Перейти к предыдущему кандидату";
    } else {
      btn.innerHTML = NAV_ICON_END;
      btn.title = isNext ? "Кандидаты закончились" : "Вы в начале списка";
    }
  }

  // Для каждой карточки с кнопками навигации определяет, есть ли перед/после неё подходящий кандидат в текущем режиме
  function updateNavButtonsState() {
    const cards = Array.from(document.querySelectorAll('.kuper-highlighted-block, .kuper-table-only-block'));
    const flags = cards.map(isNavCandidate);
    const afterExists = new Array(cards.length).fill(false);
    let seen = false;
    for (let i = cards.length - 1; i >= 0; i--) { afterExists[i] = seen; if (flags[i]) seen = true; }
    seen = false;
    cards.forEach((card, i) => {
      setNavBtnState(card.querySelector('.kuper-next-btn'), true, afterExists[i]);
      setNavBtnState(card.querySelector('.kuper-prev-btn'), false, seen);
      if (flags[i]) seen = true;
    });
    applyNavModeStyles();
  }

  // Устанавливает состояние автоотправки карточки и внешний вид кнопки
  function setAutoSubmitState(block, btn, on) {
    block.dataset.autoSubmit = on ? 'true' : 'false';
    btn.classList.toggle('active', on);
    btn.innerHTML = PLANE_ICON_SVG;
    btn.title = on
      ? 'Автоотправка включена (ПКМ — выключить)'
      : 'Автоотправка выключена (ПКМ — включить)';
  }

  function readChipMarks(block) {
    try { return JSON.parse(block.dataset.chipMarks || '{}'); } catch (e) { return {}; }
  }

  let sheetCardStatusMap = new Map();
  let sheetKnownPhones = new Set();
  let sheetParsedCounts = {};
  let sheetCardStatusLastFetch = 0;

  function normSheetPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1);
    return d;
  }

  function normSheetFio(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  }

  function isRulePartnerTarget(rule) {
    if (!rule) return false;
    if (rule.targetType === 'sheet') return true;
    if (rule.partnerSheetUrl && rule.partnerSheetUrl.trim()) return true;
    return String(rule.link || '').toLowerCase().includes('docs.google.com/spreadsheets');
  }

  function mapStatusToPinKind(statusText, rule) {
    const s = String(statusText || '').trim().toLowerCase();
    if (s === 'отправлено') return isRulePartnerTarget(rule) ? 'ok_sheet' : 'ok';
    if (s === 'дубль') return 'dup';
    if (s.indexOf('ошибка') === 0 || s === 'нет города') return 'fail';
    if (s.indexOf('пропущен') === 0 || s === 'без лендинга') return 'skip';
    return 'sheet';
  }

  function statusRank(stText) {
    const s = String(stText || '').trim().toLowerCase();
    if (s === 'отправлено') return 5;
    if (s === 'дубль') return 4;
    if (s.indexOf('ошибка') === 0 || s === 'нет города') return 3;
    if (s.indexOf('пропущен') === 0 || s === 'без лендинга') return 2;
    return 1;
  }

  function refreshSheetCardStatuses(force, dateOverride, onDone) {
    const now = Date.now();
    if (!force && now - sheetCardStatusLastFetch < 20000) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    sheetCardStatusLastFetch = now;
    const reqDate = dateOverride
      ? String(dateOverride).trim()
      : ((landingTimeWindow && landingTimeWindow.date) ? String(landingTimeWindow.date).trim() : '');
    chrome.runtime.sendMessage({ action: 'fetchSheetCardStatuses', date: reqDate }, (res) => {
      void chrome.runtime.lastError;
      if (!res || !res.success || !Array.isArray(res.statuses)) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      const next = new Map();
      const phones = new Set();
      res.statuses.forEach((it) => {
        const f = String(it.filterName || '').trim();
        if (!f) return;
        const info = {
          status: String(it.status || 'Ожидает').trim(),
          addedAt: String(it.addedAt || '').trim(),
          updatedAt: String(it.updatedAt || '').trim(),
          crmDate: String(it.crmDate || '').trim()
        };
        const rank = statusRank(info.status);
        if (it.phone) {
          phones.add(it.phone);
          const k = 'p:' + it.phone + '::' + f;
          const prev = next.get(k);
          if (!prev || rank >= statusRank(prev.status)) next.set(k, info);
        }
        if (it.rawName && info.crmDate) {
          const k2 = 'n:' + it.rawName + '::' + info.crmDate + '::' + f;
          const prev2 = next.get(k2);
          if (!prev2 || rank >= statusRank(prev2.status)) next.set(k2, info);
        }
        warmGeminiCacheFromDbStatus(it);
      });
      scheduleSaveGeminiCache();
      sheetCardStatusMap = next;
      sheetKnownPhones = phones;
      sheetParsedCounts = (res.parsedCounts && typeof res.parsedCounts === 'object') ? res.parsedCounts : {};
      refreshLimitChips();
      document.querySelectorAll('.kuper-highlighted-block').forEach((block) => {
        const phone = normSheetPhone(extractCardPhone(block.innerText || ''));
        if (phone && sheetKnownPhones.has(phone)) {
          const toTableBtn = block.querySelector('.kuper-auto-submit-btn');
          if (toTableBtn) markSheetSent(toTableBtn);
        }
      });
      requestProcessDOM();
      if (typeof onDone === 'function') onDone();
    });
  }

  function refreshSheetCardStatusesAsync(dateOverride) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      const timer = setTimeout(done, 18000);
      refreshSheetCardStatuses(true, dateOverride, () => {
        clearTimeout(timer);
        done();
      });
    });
  }

  function getSheetPinInfo(block, ruleName) {
    const rTrim = String(ruleName || '').trim();
    if (!block || !rTrim || !sheetCardStatusMap.size) return null;
    const phone = normSheetPhone(extractCardPhone(block.innerText || ''));
    if (phone && sheetCardStatusMap.has('p:' + phone + '::' + rTrim)) {
      return sheetCardStatusMap.get('p:' + phone + '::' + rTrim);
    }
    const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
    const rawName = normSheetFio((nameNode && (nameNode.dataset.originalName || nameNode.textContent)) || '');
    const cardDate = stageDateText(block) || '';
    if (rawName && cardDate && sheetCardStatusMap.has('n:' + rawName + '::' + cardDate + '::' + rTrim)) {
      return sheetCardStatusMap.get('n:' + rawName + '::' + cardDate + '::' + rTrim);
    }
    return null;
  }

  function paintChipMark(chip, state) {
    chip.querySelectorAll('.kuper-chip-mark').forEach(el => el.remove());
    const mapSvg = {
      ok: CHIP_OK_SVG,
      ok_sheet: CHIP_OK_SHEET_SVG,
      sheet: CHIP_SHEET_SVG,
      dup: CHIP_DUP_SVG,
      fail: CHIP_FAIL_SVG,
      skip: CHIP_SKIP_SVG,
      queue: CHIP_QUEUE_SVG
    };
    const html = mapSvg[state];
    if (!html) return;
    const leads = chip.querySelectorAll('.kuper-chip-pause, .kuper-chip-bang');
    const lastLead = leads[leads.length - 1];
    if (lastLead) lastLead.insertAdjacentHTML('afterend', html);
    else chip.insertAdjacentHTML('afterbegin', html);
  }

  function setChipMark(block, ruleName, state) {
    if (!block) return;
    if (state === true) state = 'ok';
    else if (state === false) state = 'fail';
    const map = readChipMarks(block);
    if (state === 'ok' || state === 'fail') map[ruleName] = state;
    else delete map[ruleName];
    block.dataset.chipMarks = JSON.stringify(map);
    block.querySelectorAll('.kuper-tag-chip').forEach(chip => {
      if (chip.dataset.ruleName === ruleName) paintChipMark(chip, map[ruleName] || null);
    });
  }

  function flashLandingCheck(block) {
    const btn = block.querySelector('.kuper-link-btn:not(.kuper-sheet-btn):not(.kuper-link-disabled)');
    if (!btn) return;
    const html = btn.innerHTML;
    btn.innerHTML = CHECK_ICON_SVG;
    setTimeout(() => {
      if (btn.isConnected) btn.innerHTML = html;
    }, 2000);
  }

  function cardIsWaiting(block) {
    return landingBgQueue.some((job) => job.block === block && !job.running);
  }

  function paintLandingLink(btn, exportOn) {
    if (!btn || btn.classList.contains('kuper-link-disabled')) return;
    const block = btn.closest('[class*="styles_rootItem__"]');
    if (block && cardIsWaiting(block) && !block.classList.contains('kuper-table-only-block')) {
      btn.classList.add('kuper-link-queue');
      btn.classList.remove('kuper-link-live', 'kuper-link-split');
      if (!btn.querySelector('.kuper-queue-plane')) btn.insertAdjacentHTML('beforeend', QUEUE_CORNER_PLANE);
      btn.title = 'В очереди. Правый щелчок — снять карточку';
      return;
    }
    btn.classList.remove('kuper-link-queue');
    const queuePlane = btn.querySelector('.kuper-queue-plane');
    if (queuePlane) queuePlane.remove();
    const accent = readableAccent((tableSettings && tableSettings.color) || '#4CAF50');
    btn.classList.toggle('kuper-link-split', !!exportOn);
    btn.classList.toggle('kuper-link-live', !exportOn);
    if (exportOn) {
      btn.style.setProperty('--kt-link-border', hexToRgba(accent, 0.7));
      btn.style.setProperty('--kt-link-fg', accent);
      btn.title = 'Открыть ссылки и записать в таблицу. Двойной щелчок — фильтры сверх жёлтого лимита';
    } else {
      btn.style.removeProperty('--kt-link-border');
      btn.style.removeProperty('--kt-link-fg');
      btn.title = btn.classList.contains('empty-link')
        ? 'Ссылка не задана'
        : 'Открыть подходящие ссылки и передать данные. Двойной щелчок — фильтры сверх жёлтого лимита';
    }
  }

  function setTableExportState(block, btn, on) {
    block.dataset.tableExport = on ? 'true' : 'false';
    if (btn) {
      btn.classList.toggle('active', on);
      if (isTableLimitExhausted()) btn.title = 'Лимит таблицы исчерпан. ЛКМ — открыть таблицу';
      else btn.title = on
        ? "Выгрузка в таблицу включена (ПКМ — выключить). ЛКМ — открыть таблицу"
        : "Выгрузка в таблицу выключена (ПКМ — включить). ЛКМ — открыть таблицу";
    }
    const linkBtn = block.querySelector('.kuper-link-btn:not(.kuper-sheet-btn)');
    if (!linkBtn) return;
    if (block.classList.contains('kuper-table-only-block')) paintTableOnlyLink(block, linkBtn);
    else paintLandingLink(linkBtn, on && block.dataset.hasTableMatch === 'true');
  }

  function paintTableOnlyLink(block, linkBtn) {
    const accent = readableAccent((tableSettings && tableSettings.color) || '#4CAF50');
    const canSend = block.dataset.tableExport === 'true' && !isTableLimitExhausted();
    linkBtn.classList.remove('kuper-link-live', 'kuper-link-split', 'empty-link', 'kuper-link-disabled');
    linkBtn.style.removeProperty('background');
    linkBtn.style.removeProperty('border-color');
    linkBtn.style.removeProperty('color');
    if (!canSend) {
      linkBtn.classList.add('kuper-link-disabled');
      linkBtn.disabled = true;
      linkBtn.title = isTableLimitExhausted() ? 'Лимит таблицы исчерпан' : 'Запись в таблицу выключена';
      return;
    }
    linkBtn.disabled = false;
    linkBtn.style.setProperty('background', accent, 'important');
    linkBtn.style.setProperty('border-color', accent, 'important');
    linkBtn.style.setProperty('color', chipLuminance(accent) < 0.55 ? '#f8fafc' : '#1e293b', 'important');
    linkBtn.title = 'Записать в таблицу';
  }

  function openTableSheet() {
    const url = ((tableSettings && tableSettings.sheetUrl) || '').trim();
    if (!url) return;
    window.open(url, '_blank', 'noopener');
  }

  function cleanSingleLetterToken(word) {
    const w = String(word || '').replace(/^[^a-zA-Zа-яА-ЯёЁ]+|[^a-zA-Zа-яА-ЯёЁ]+$/g, '').trim();
    const lettersOnly = w.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
    if (lettersOnly.length < 2 || isJunkNameTokenCt(w)) return '';
    return w;
  }

  function collectPersonFromBlock(block, rawName) {
    const d = dadataCache[rawName] || {};
    const g = geminiCache[rawName] || {};
    let finalFirstName = cleanSingleLetterToken(d.name || g.firstName || '');
    let finalLastName = cleanSingleLetterToken(d.surname || g.lastName || '');
    let finalGender = d.gender || '';
    if (!finalGender && g.gender) {
      finalGender = (g.gender === 'female' || g.gender === 'Ж') ? 'Ж' : 'М';
    }
    if (!finalFirstName && !finalLastName) {
      const fallback = applyFallback(rawName);
      finalLastName = cleanSingleLetterToken(fallback.surname);
      finalFirstName = cleanSingleLetterToken(fallback.name);
    }
    const rowLines = block.innerText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const phoneIdx = rowLines.findIndex(l => /\+7[\s\(\)\d-]+/.test(l));
    let contactPhone = phoneIdx !== -1 ? rowLines[phoneIdx] : '';
    contactPhone = contactPhone.replace(/[^\d+]/g, '');
    const fallbackCity = phoneIdx !== -1 && phoneIdx + 1 < rowLines.length ? rowLines[phoneIdx + 1] : '';
    return { finalFirstName, finalLastName, finalGender, contactPhone, fallbackCity };
  }

  function ruleSendLimit(rule) {
    if (!rule || rule.sendLimit == null || rule.sendLimit === '') return null;
    const n = Number(rule.sendLimit);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }

  function ruleSent(rule) {
    if (!rule || !rule.id) return 0;
    return Number(landingSendCounts[rule.id]) || 0;
  }

  const landingInflight = {};

  function ruleInflight(rule) {
    if (!rule || !rule.id) return 0;
    return landingInflight[rule.id] || 0;
  }

  function reserveSend(rule) {
    if (!rule || !rule.id) return;
    landingInflight[rule.id] = ruleInflight(rule) + 1;
  }

  function releaseSend(rule) {
    if (!rule || !rule.id) return;
    const next = ruleInflight(rule) - 1;
    if (next > 0) landingInflight[rule.id] = next;
    else delete landingInflight[rule.id];
  }

  function isRuleExhausted(rule) {
    const limit = ruleSendLimit(rule);
    return limit != null && ruleSent(rule) >= limit;
  }

  function prelimOf(rule) {
    if (!rule || !rule.id || !Object.prototype.hasOwnProperty.call(landingYellow, rule.id)) return ruleSent(rule);
    return landingYellow[rule.id];
  }

  function prelimFull(rule) {
    const limit = ruleSendLimit(rule);
    return limit != null && prelimOf(rule) >= limit;
  }

  function persistYellow() {
    chrome.storage.local.set({ landingPrelim: landingYellow });
    refreshLimitChips();
  }

  function reserveClicks(matches) {
    matches.forEach((m) => {
      const id = m.rule && m.rule.id;
      if (!id) return;
      const base = Object.prototype.hasOwnProperty.call(landingYellow, id) ? landingYellow[id] : ruleSent(m.rule);
      landingYellow[id] = base + 1;
    });
    persistYellow();
  }

  function releaseClicks(matches) {
    matches.forEach((m) => {
      const id = m.rule && m.rule.id;
      if (!id || !Object.prototype.hasOwnProperty.call(landingYellow, id)) return;
      const next = landingYellow[id] - 1;
      if (next <= ruleSent(m.rule)) delete landingYellow[id];
      else landingYellow[id] = next;
    });
    persistYellow();
  }

  function maybeSnapYellow() {
    if (landingBgQueue.length || landingBgActive > 0) return;
    if (!Object.keys(landingYellow).length) return;
    landingYellow = {};
    persistYellow();
  }

  function pickClickMatches(matches) {
    const chosen = [];
    const takenGroups = new Set();
    matches.forEach((m) => {
      if (!m.rule || !m.rule.link || isRuleExhausted(m.rule) || prelimFull(m.rule)) return;
      const groupId = m.rule.groupId || '';
      if (groupId) {
        if (takenGroups.has(groupId)) return;
        takenGroups.add(groupId);
      }
      chosen.push(m);
    });
    return chosen;
  }

  function pickPrelimBlockedMatches(matches) {
    const chosen = [];
    const takenGroups = new Set();
    matches.forEach((m) => {
      if (!m.rule || !m.rule.link || isRuleExhausted(m.rule) || !prelimFull(m.rule)) return;
      const groupId = m.rule.groupId || '';
      if (groupId) {
        if (takenGroups.has(groupId)) return;
        takenGroups.add(groupId);
      }
      chosen.push(m);
    });
    return chosen;
  }

  function pickQueuedMatches(matches) {
    const chosen = [];
    const takenGroups = new Set();
    matches.forEach((m) => {
      if (!m.rule || !m.rule.link || isRuleExhausted(m.rule)) return;
      const groupId = m.rule.groupId || '';
      if (groupId) {
        if (takenGroups.has(groupId)) return;
        takenGroups.add(groupId);
      }
      chosen.push(m);
    });
    return chosen;
  }

  function fillChipLabel(chip, rule, sheetInfo) {
    const limit = ruleSendLimit(rule);
    const exhausted = isRuleExhausted(rule);
    chip.classList.toggle('limit-hit', exhausted);
    let nameEl = chip.querySelector('.kuper-chip-name');
    if (!nameEl) {
      nameEl = document.createElement('span');
      nameEl.className = 'kuper-chip-name';
      chip.appendChild(nameEl);
    }
    nameEl.textContent = rule.name || '';
    const parsedDayCount = Number(sheetParsedCounts[rule.name]) || 0;
    const countEl = chip.querySelector('.kuper-chip-count');
    if (countEl) countEl.remove();
    const oldYellow = chip.querySelector('.kuper-chip-yellow');
    if (oldYellow) oldYellow.remove();

    const fmtSheetTs = (rawVal) => {
      const s = String(rawVal || '').trim();
      if (!s || /^\d{2}\.\d{2}\.\d{4}/.test(s) || !/GMT/i.test(s)) return s;
      const d = new Date(s.replace(/\s*\([^)]*\)\s*$/, '').trim());
      if (isNaN(d.getTime())) return s;
      const p = (n) => String(n).padStart(2, '0');
      return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    const tipParts = [];
    if (sheetInfo && sheetInfo.status) {
      const targetSuffix = (sheetInfo.status.toLowerCase() === 'отправлено')
        ? (isRulePartnerTarget(rule) ? ' (в таблицу)' : ' (на лендинг)')
        : '';
      tipParts.push(`Статус: ${sheetInfo.status}${targetSuffix}`);
      if (sheetInfo.addedAt) tipParts.push(`В базе: ${fmtSheetTs(sheetInfo.addedAt)}`);
      if (sheetInfo.updatedAt) tipParts.push(`Обновлён: ${fmtSheetTs(sheetInfo.updatedAt)}`);
    }
    if (limit != null) {
      tipParts.push(`Спаршено за день: ${parsedDayCount} · Лимит: ${limit} (отправлено: ${ruleSent(rule)})`);
    } else if (parsedDayCount > 0) {
      tipParts.push(`Спаршено за день: ${parsedDayCount}`);
    }
    tipParts.push(exhausted
      ? 'Лимит исчерпан'
      : (isRulePartnerTarget(rule)
        ? 'ЛКМ — открыть таблицу партнёра · ПКМ — исключить из кнопки «Ссылки»'
        : 'ЛКМ — открыть лендинг · ПКМ — исключить из кнопки «Ссылки»'));
    chip.title = tipParts.join(' · ');
  }

  function chipLuminance(hex) {
    let c = String(hex || '').replace('#', '');
    if (c.length === 3) c = c.split('').map((ch) => ch + ch).join('');
    if (c.length !== 6) return 1;
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    if ([r, g, b].some((n) => Number.isNaN(n))) return 1;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function chipRoleMap(matches, excluded) {
    const openable = pickQueuedMatches(matches.filter((m) => m.rule && m.rule.link && !excluded.has(m.rule.name)));
    const primaryKeys = new Set(openable.map((m) => m.rule.id || m.rule.name));
    const roles = new Map();
    matches.forEach((m) => {
      if (!m.rule) return;
      const key = m.rule.id || m.rule.name;
      if (excluded.has(m.rule.name) || isRuleExhausted(m.rule)) {
        roles.set(key, 'idle');
        return;
      }
      if (primaryKeys.has(key)) {
        roles.set(key, 'primary');
        return;
      }
      roles.set(key, m.rule.groupId ? 'reserve' : 'primary');
    });
    return roles;
  }

  function paintChipRole(chip, rule, role) {
    chip.classList.remove('is-primary', 'is-reserve');
    chip.style.removeProperty('background');
    chip.style.removeProperty('color');
    chip.style.removeProperty('border-color');
    chip.querySelectorAll('.kuper-chip-bang').forEach((el) => el.remove());
    if (chip.classList.contains('limit-hit') || chip.classList.contains('excluded') || role === 'idle') return;
    const color = (rule.color || '').trim();
    if (!color) return;
    chip.style.setProperty('background', color, 'important');
    chip.style.setProperty('border-color', 'rgba(0,0,0,0.18)', 'important');
    chip.style.setProperty('color', chipLuminance(color) < 0.55 ? '#f8fafc' : '#1e293b', 'important');
    if (role === 'reserve') {
      chip.classList.add('is-reserve');
      chip.insertAdjacentHTML('afterbegin', CHIP_BANG_SVG);
      chip.title = 'Резерв: отправка идёт в верхний фильтр группы, пока у него есть лимит. ЛКМ — открыть эту ссылку';
    } else {
      chip.classList.add('is-primary');
    }
  }

  function paintChipQueue(block) {
    const matched = blockMatchedRules.get(block) || [];
    const excluded = getExcludedSet(block);
    const roles = chipRoleMap(matched, excluded);
    block.querySelectorAll('.kuper-tag-chip').forEach((chip) => {
      const ruleId = chip.dataset.ruleId || '';
      const match = matched.find((m) => (ruleId && m.rule.id) ? m.rule.id === ruleId : m.rule.name === chip.dataset.ruleName);
      if (!match) return;
      const key = match.rule.id || match.rule.name;
      const sheetInfo = getSheetPinInfo(block, match.rule.name);
      fillChipLabel(chip, match.rule, sheetInfo);
      paintChipRole(chip, match.rule, roles.get(key) || 'idle');
      chip.querySelectorAll('.kuper-chip-pause').forEach((el) => el.remove());
      if (!chip.classList.contains('limit-hit') && !chip.classList.contains('excluded') && prelimFull(match.rule)) {
        chip.insertAdjacentHTML('afterbegin', CHIP_PAUSE_SVG);
      }
      const stored = readChipMarks(block)[match.rule.name];
      const queued = rulesInQueue(block).has(match.rule.name);
      const sheetState = sheetInfo ? mapStatusToPinKind(sheetInfo.status, match.rule) : null;
      const finalMark = stored ? (stored === 'ok' && isRulePartnerTarget(match.rule) ? 'ok_sheet' : stored) : (queued ? 'queue' : sheetState);
      paintChipMark(chip, finalMark);
    });
  }

  function layoutFilterChips(block) {
    const container = block.querySelector('.kuper-rule-container');
    const row = block.querySelector('.kuper-name-row');
    if (!container || !row) return;
    const chips = [...block.querySelectorAll('.kuper-tag-chip')];
    chips.forEach((chip) => container.appendChild(chip));
    const available = container.clientWidth;
    if (!available) return;
    const gap = 6;
    let used = 0;
    let buttons = 0;
    [...container.children].forEach((el) => {
      if (el.classList.contains('kuper-tag-chip')) return;
      used += el.offsetWidth;
      buttons += 1;
    });
    if (buttons > 0) used += gap * buttons;
    chips.forEach((chip) => {
      const width = chip.offsetWidth;
      if (used + width <= available + 1) used += width + gap;
      else row.appendChild(chip);
    });
    const rowHeight = row.offsetHeight || 22;
    block.style.setProperty('padding-bottom', Math.max(64, 38 + rowHeight + 10) + 'px', 'important');
  }

  function refreshLimitChips() {
    document.querySelectorAll('.kuper-highlighted-block').forEach((block) => {
      paintChipQueue(block);
      applyZebraBackground(block);
      layoutFilterChips(block);
    });
  }

  function limitReached(rule, counts) {
    if (!rule) return false;
    const limit = rule.sendLimit == null || rule.sendLimit === '' ? null : Number(rule.sendLimit);
    if (limit == null || !Number.isFinite(limit) || limit < 0) return false;
    return (Number(counts[rule.id]) || 0) >= limit;
  }

  function deactivateExhaustedRules() {
    requestProcessDOM();
  }

  function addSendCounts(ids) {
    ids.forEach((id) => {
      landingSendCounts[id] = (Number(landingSendCounts[id]) || 0) + 1;
    });
    refreshLimitChips();
    const snapshot = Object.assign({}, landingSendCounts);
    return new Promise((resolve) => {
      chrome.storage.local.set({ landingSendCounts: snapshot }, () => {
        deactivateExhaustedRules();
        resolve();
      });
    });
  }

  const LANDING_BG_SLOTS = 1;
  const landingBgQueue = [];
  const landingLiveJobs = [];
  const landingBgCards = new WeakSet();
  const landingLateByToken = new Map();
  const tableSentKeys = new Set();
  let landingBgActive = 0;
  let landingBgPumping = false;

  function settleLandingJob(job) {
    if (job.pending.length || job.running || landingBgQueue.includes(job)) return;
    landingBgCards.delete(job.block);
    if (job.total > 0 && job.okCount === job.total) flashLandingCheck(job.block);
  }

  function launchLandingWave(job, wave) {
    const person = job.person;
    wave.forEach((m) => {
      const macroData = {
        macroFirstName: person.finalFirstName,
        macroLastName: person.finalLastName,
        macroGender: person.finalGender,
        macroPhone: person.contactPhone,
        macroCity: m.cityToPass || person.fallbackCity,
        macroCityCarousel: m.useCarousel,
        macroCityIndex: m.cityIndex || 0,
        macroRole: job.detectedRole,
        macroAutoSubmit: true
      };
      requestLandingTab(job.block, m.rule, macroData, true, true).then((ok) => {
        if (ok === true) {
          job.okCount += 1;
          rememberLandingCandidate(m.rule && m.rule.id, m.rule && m.rule.name, job.block);
          recordCandidate(job.block, job.rawName, m.rule && m.rule.name, 'sent', macroData.macroCity);
          if (m.rule.id) addSendCounts([m.rule.id]);
        } else if (ok === false) {
          recordCandidate(job.block, job.rawName, m.rule && m.rule.name, 'fail', macroData.macroCity);
        }
        job.inflight = (job.inflight || []).filter((item) => item !== m);
        if (!(job.inflight || []).length) {
          const liveIndex = landingLiveJobs.indexOf(job);
          if (liveIndex >= 0 && !landingBgQueue.includes(job)) landingLiveJobs.splice(liveIndex, 1);
        }
        releaseSend(m.rule);
        job.running -= 1;
        landingBgActive -= 1;
        settleLandingJob(job);
        pumpLandingBackground();
        maybeSnapYellow();
        refreshQueueChrome();
      });
    });
  }

  function pumpLandingBackground() {
    if (landingBgPumping) return;
    landingBgPumping = true;
    try {
      let guard = 0;
      while (landingBgActive < LANDING_BG_SLOTS && landingBgQueue.length && guard < 50) {
        guard += 1;
        let started = false;
        for (let i = 0; i < landingBgQueue.length && landingBgActive < LANDING_BG_SLOTS; i += 1) {
          const job = landingBgQueue[i];
          const slots = LANDING_BG_SLOTS - landingBgActive;
          const keep = [];
          const wave = [];
          let blockedOnSlots = false;
          job.pending.forEach((m) => {
            if (wave.length < slots) wave.push(m);
            else {
              keep.push(m);
              blockedOnSlots = true;
            }
          });
          job.pending = keep;
          if (!wave.length) {
            if (!job.pending.length && !job.running) {
              landingBgQueue.splice(i, 1);
              settleLandingJob(job);
              i -= 1;
            }
            continue;
          }
          job.inflight = job.inflight || [];
          wave.forEach((m) => {
            reserveSend(m.rule);
            job.inflight.push(m);
          });
          if (!landingLiveJobs.includes(job)) landingLiveJobs.push(job);
          job.running += wave.length;
          landingBgActive += wave.length;
          started = true;
          if (!job.pending.length) {
            landingBgQueue.splice(i, 1);
            i -= 1;
          }
          launchLandingWave(job, wave);
          if (blockedOnSlots) break;
        }
        if (!started) break;
      }
    } finally {
      landingBgPumping = false;
      publishLandingQueueCount();
    }
  }

  function landingQueueSize() {
    const pending = landingBgQueue.reduce((sum, job) => sum + job.pending.length, 0);
    return pending + landingBgActive;
  }

  function rulesInQueue(block) {
    const names = new Set();
    landingBgQueue.concat(landingLiveJobs).forEach((job) => {
      if (job.block !== block) return;
      (job.pending || []).forEach((m) => { if (m.rule) names.add(m.rule.name); });
      (job.inflight || []).forEach((m) => { if (m.rule) names.add(m.rule.name); });
    });
    return names;
  }

  function refreshQueueChrome() {
    document.querySelectorAll('.kuper-highlighted-block').forEach((block) => {
      const link = block.querySelector('.kuper-link-btn:not(.kuper-sheet-btn)');
      if (link && !link.classList.contains('kuper-link-disabled')) {
        paintLandingLink(link, block.dataset.tableExport === 'true' && block.dataset.hasTableMatch === 'true');
      }
      paintChipQueue(block);
    });
  }

  function publishLandingQueueCount() {
    refreshQueueChrome();
    if (window.top !== window) return;
    chrome.runtime.sendMessage({ action: 'setLandingQueueCount', count: landingQueueSize() }, () => void chrome.runtime.lastError);
  }

  function cancelWaitingLanding(block) {
    const index = landingBgQueue.findIndex((job) => job.block === block && !job.running);
    if (index < 0) return false;
    const job = landingBgQueue[index];
    landingBgQueue.splice(index, 1);
    landingBgCards.delete(block);
    releaseClicks(job.pending);
    publishLandingQueueCount();
    maybeSnapYellow();
    return true;
  }

  function enqueueLandingBackground(block, rawName, detectedRole, openable) {
    if (!openable.length || landingBgCards.has(block)) return false;
    reserveClicks(openable);
    landingBgCards.add(block);
    landingBgQueue.push({
      block,
      rawName,
      detectedRole,
      person: collectPersonFromBlock(block, rawName),
      pending: openable.slice(),
      total: openable.length,
      running: 0,
      okCount: 0
    });
    pumpLandingBackground();
    maybeSnapYellow();
    return true;
  }

  function enqueuePrelimBlocked(block, rawName, detectedRole, openable) {
    if (!openable.length) return false;
    const existing = landingBgQueue.find((job) => job.block === block)
      || landingLiveJobs.find((job) => job.block === block);
    if (!existing) return enqueueLandingBackground(block, rawName, detectedRole, openable);
    const busy = new Set();
    (existing.pending || []).concat(existing.inflight || []).forEach((m) => {
      if (m.rule) busy.add(m.rule.name);
    });
    const extra = openable.filter((m) => m.rule && !busy.has(m.rule.name));
    if (!extra.length) return false;
    reserveClicks(extra);
    existing.pending = (existing.pending || []).concat(extra);
    existing.total += extra.length;
    if (!landingBgQueue.includes(existing)) landingBgQueue.push(existing);
    landingBgCards.add(block);
    pumpLandingBackground();
    return true;
  }

  function cancelQueuedFilter(block, ruleName) {
    const removed = [];
    landingBgQueue.slice().forEach((job) => {
      if (job.block !== block) return;
      const stay = [];
      let dropped = 0;
      (job.pending || []).forEach((m) => {
        if (m.rule && m.rule.name === ruleName) {
          removed.push(m);
          dropped += 1;
        } else stay.push(m);
      });
      job.pending = stay;
      job.total = Math.max(0, (job.total || 0) - dropped);
      if (!job.pending.length && !job.running) {
        const index = landingBgQueue.indexOf(job);
        if (index >= 0) landingBgQueue.splice(index, 1);
        const live = landingLiveJobs.indexOf(job);
        if (live >= 0) landingLiveJobs.splice(live, 1);
        landingBgCards.delete(block);
      }
    });
    if (!removed.length) return false;
    releaseClicks(removed);
    publishLandingQueueCount();
    maybeSnapYellow();
    return true;
  }

  function reclaimReserveQueue(freedRule) {
    const groupId = freedRule && freedRule.groupId;
    if (!groupId || groupId === '__none__' || isRuleExhausted(freedRule) || prelimFull(freedRule)) return;
    const limit = ruleSendLimit(freedRule);
    if (limit == null) return;
    let room = limit - prelimOf(freedRule);
    if (!(room > 0)) return;
    const seen = new Set();
    const jobs = [];
    landingBgQueue.forEach((job) => { jobs.push(job); seen.add(job); });
    landingLiveJobs.forEach((job) => { if (!seen.has(job)) jobs.push(job); });
    let moved = false;
    const freedKey = freedRule.id || freedRule.name;
    jobs.forEach((job) => {
      const matched = blockMatchedRules.get(job.block) || [];
      const primary = matched.find((m) => m.rule && (m.rule.id || m.rule.name) === freedKey && m.rule.link && !isRuleExhausted(m.rule));
      if (!primary) return;
      const pending = job.pending || [];
      for (let i = 0; i < pending.length && room > 0; i += 1) {
        const item = pending[i];
        if (!item.rule || item.rule.groupId !== groupId) continue;
        if ((item.rule.id || item.rule.name) === freedKey) continue;
        releaseClicks([item]);
        pending[i] = Object.assign({}, primary);
        reserveClicks([pending[i]]);
        room -= 1;
        moved = true;
      }
    });
    if (moved) publishLandingQueueCount();
  }

  function releaseFailedLanding(entry, rule) {
    if (entry && entry.yellowReleased) return;
    if (entry) entry.yellowReleased = true;
    releaseClicks([{ rule }]);
    reclaimReserveQueue(rule);
  }

  function requestLandingTab(block, rule, macroData, background, waitForSubmit) {
    return new Promise((resolve) => {
      const token = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      landingLateByToken.set(token, { block, rule, city: macroData.macroCity || '', settled: false, yellowReleased: !waitForSubmit, manual: !waitForSubmit });
      const timer = setTimeout(() => {
        if (waitForSubmit) releaseFailedLanding(landingLateByToken.get(token), rule);
        resolve(false);
      }, 95000);
      chrome.runtime.sendMessage({
        action: 'openInSecondWindow',
        url: rule.link,
        background,
        waitForSubmit,
        token,
        macroData
      }, (res) => {
        clearTimeout(timer);
        const failed = chrome.runtime.lastError || !res;
        const status = failed ? 'fail' : (res.status || (res.success ? 'ok' : 'fail'));
        const entry = landingLateByToken.get(token);
        if (waitForSubmit && status === 'ok') {
          if (entry && entry.yellowReleased) reserveClicks([{ rule }]);
          if (entry) entry.settled = true;
          setChipMark(block, rule.name, 'ok');
          resolve(true);
          return;
        }
        if (waitForSubmit && status === 'skip') {
          if (entry) entry.settled = true;
          setChipMark(block, rule.name, null);
          if (!entry || !entry.yellowReleased) {
            releaseClicks([{ rule }]);
            reclaimReserveQueue(rule);
          }
          resolve('skip');
          return;
        }
        if (waitForSubmit) {
          setChipMark(block, rule.name, 'fail');
          releaseFailedLanding(entry, rule);
        }
        resolve(false);
      });
    });
  }

  function fieldText(node) {
    return ((node && node.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function addedInbox(block) {
    const marked = block.querySelector('svg[data-icon="inbox"]');
    if (marked) return marked;
    const svgs = block.querySelectorAll('svg');
    for (let i = 0; i < svgs.length; i += 1) {
      const path = svgs[i].querySelector('path');
      const d = (path && path.getAttribute('d')) || '';
      if (d.indexOf('M885.2 446.3') === 0) return svgs[i];
    }
    return null;
  }

  function nodeLeftOfInbox(nodes, icon) {
    if (!nodes.length) return null;
    if (!icon) return nodes[nodes.length - 1];
    const iconRect = icon.getBoundingClientRect();
    const iconX = iconRect.left + iconRect.width / 2;
    let pick = null;
    let best = -Infinity;
    nodes.forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 && rect.height < 1) return;
      const x = rect.left + rect.width / 2;
      if (x < iconX && x > best) { best = x; pick = node; }
    });
    return pick || nodes[nodes.length - 1];
  }

  function addedStagePair(block) {
    const icon = addedInbox(block);
    const dateNode = nodeLeftOfInbox(Array.from(block.querySelectorAll('[class*="styles_stageDate__"]')), icon);
    const timeNode = nodeLeftOfInbox(Array.from(block.querySelectorAll('[class*="styles_stageTime__"]')), icon);
    return { date: fieldText(dateNode), time: fieldText(timeNode) };
  }

  const CRM_MONTHS_RU = {
    'января': '01', 'февраля': '02', 'марта': '03', 'апреля': '04',
    'мая': '05', 'июня': '06', 'июля': '07', 'августа': '08',
    'сентября': '09', 'октября': '10', 'ноября': '11', 'декабря': '12'
  };

  function normalizeCrmDateText(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const lower = s.toLowerCase().replace(/ё/g, 'е');
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    if (lower === 'сегодня') {
      return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
    }
    if (lower === 'вчера') {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      return `${pad(y.getDate())}.${pad(y.getMonth() + 1)}.${y.getFullYear()}`;
    }
    let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
    if (m) {
      let yyyy = m[3];
      if (yyyy.length === 2) yyyy = '20' + yyyy;
      return `${pad(m[1])}.${pad(m[2])}.${yyyy}`;
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      return `${m[3]}.${m[2]}.${m[1]}`;
    }
    m = lower.match(/^(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?$/);
    if (m && CRM_MONTHS_RU[m[2]]) {
      const yyyy = m[3] || String(now.getFullYear());
      return `${pad(m[1])}.${CRM_MONTHS_RU[m[2]]}.${yyyy}`;
    }
    return s;
  }

  function stageDateText(block) {
    return normalizeCrmDateText(addedStagePair(block).date);
  }

  function stageTimeText(block) {
    return addedStagePair(block).time;
  }

  function clockMinutes(value) {
    const match = String(value || '').match(/(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours === 24 && minutes === 0) return 1440;
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function stageOrderStamp(dateText, timeText) {
    const match = String(dateText || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const minutes = clockMinutes(timeText);
    if (!match || minutes == null) return null;
    return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])) + minutes * 60000;
  }

  function cardMatchesTimeWindow(block, win) {
    if (!win || !win.date) return true;
    if (stageDateText(block) !== win.date) return false;
    const minutes = clockMinutes(stageTimeText(block));
    if (minutes == null) return false;
    const from = clockMinutes(win.from || '00:00');
    const to = clockMinutes(win.to || '23:59');
    if (from == null || to == null) return false;
    return minutes >= Math.min(from, to) && minutes <= Math.max(from, to);
  }


  chrome.runtime.onMessage.addListener((message) => {
    if (window.top !== window) return;
    if (!message) return;
    if (message.action === 'startCrmParsing') {
      crmParsePaused = false;
      crmParseProcessed = new Set();
      crmParseOverrideWin = (message.date || message.timeFrom || message.timeTo)
        ? { date: message.date || (landingTimeWindow && landingTimeWindow.date) || '', from: message.timeFrom || '00:00', to: message.timeTo || '23:59' }
        : null;
      runCrmAutoParser(false);
      return;
    }
    if (message.action === 'resumeCrmParsing') {
      crmParsePaused = false;
      runCrmAutoParser(true);
      return;
    }
    if (message.action === 'pauseCrmParsing') {
      crmParsePaused = true;
      crmParsingRunning = false;
      chrome.runtime.sendMessage({
        action: 'updateParseStatus',
        parsing: false,
        paused: true,
        finishedNaturally: false,
        text: ''
      }, () => void chrome.runtime.lastError);
      return;
    }
    if (message.action === 'refreshSheetCardStatuses') {
      refreshSheetCardStatuses(true);
      return;
    }
    if (message.action === 'stopCrmParsing') {
      crmParsePaused = false;
      crmParsingRunning = false;
      crmParseProcessed = new Set();
      chrome.runtime.sendMessage({
        action: 'updateParseStatus',
        parsing: false,
        paused: false,
        finishedNaturally: false,
        text: ''
      }, () => void chrome.runtime.lastError);
      return;
    }
    if (message.action !== 'landingLateSuccess' && message.action !== 'landingLateSkip') return;
    const entry = landingLateByToken.get(message.token);
    if (!entry || entry.settled) return;
    entry.settled = true;
    if (message.action === 'landingLateSuccess') {
      if (!entry.manual && entry.yellowReleased && entry.rule) reserveClicks([{ rule: entry.rule }]);
      if (entry.rule && entry.rule.id) addSendCounts([entry.rule.id]);
      rememberLandingCandidate(entry.rule && entry.rule.id, entry.rule && entry.rule.name, entry.block);
      recordCandidate(entry.block, '', entry.rule && entry.rule.name, 'sent', entry.city || '');
      if (entry.block && entry.block.isConnected) {
        setChipMark(entry.block, entry.rule.name, 'ok');
        flashLandingCheck(entry.block);
      }
      return;
    }
    if (entry.rule && !entry.yellowReleased) {
      releaseClicks([{ rule: entry.rule }]);
      reclaimReserveQueue(entry.rule);
    }
    if (entry.block && entry.block.isConnected) setChipMark(entry.block, entry.rule.name, null);
  });

  function isRulePartnerTableOnly(rule) {
    if (!rule) return false;
    if (rule.targetType === 'sheet') return true;
    const l = String(rule.link || '').toLowerCase();
    return l.includes('docs.google.com/spreadsheets') || l.includes('script.google.com/macros');
  }

  async function openLandingMatches(block, rawName, detectedRole, openable, autoSubmit) {
    const webOpenable = (openable || []).filter((m) => m && m.rule && !isRulePartnerTableOnly(m.rule));
    if (!webOpenable.length) return;
    const p = collectPersonFromBlock(block, rawName);
    const waitForSubmit = autoSubmit === true;
    const background = false;
    const jobs = webOpenable.filter((m) => !isRuleExhausted(m.rule)).map((m) => {
      const macroData = {
        macroFirstName: p.finalFirstName,
        macroLastName: p.finalLastName,
        macroGender: p.finalGender,
        macroPhone: p.contactPhone,
        macroCity: m.cityToPass || p.fallbackCity,
        macroCityCarousel: m.useCarousel,
        macroCityIndex: m.cityIndex || 0,
        macroRole: detectedRole,
        macroAutoSubmit: waitForSubmit
      };
      return requestLandingTab(block, m.rule, macroData, background, waitForSubmit).then((ok) => ({ rule: m.rule, ok, city: macroData.macroCity }));
    });
    if (!jobs.length) return;
    const results = await Promise.all(jobs);
    if (!waitForSubmit) return;
    results.forEach((result) => {
      if (result.ok === true) {
        rememberLandingCandidate(result.rule && result.rule.id, result.rule && result.rule.name, block);
        recordCandidate(block, rawName, result.rule && result.rule.name, 'sent', result.city);
      } else if (result.ok === false) {
        recordCandidate(block, rawName, result.rule && result.rule.name, 'fail', result.city);
      }
    });
    const bumpedIds = results.filter((result) => result.ok && result.rule.id).map((result) => result.rule.id);
    if (bumpedIds.length) await addSendCounts(bumpedIds);
    if (results.length > 0 && results.every((result) => result.ok)) flashLandingCheck(block);
  }

  function tableSendLimit(cfg) {
    if (!cfg || cfg.sendLimit == null || cfg.sendLimit === '') return null;
    const n = Number(cfg.sendLimit);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }

  function isTableLimitExhausted() {
    const limit = tableSendLimit(tableSettings);
    return limit != null && (Number(tableSendCount) || 0) >= limit;
  }

  function addTableSendCount() {
    const wasExhausted = isTableLimitExhausted();
    tableSendCount = (Number(tableSendCount) || 0) + 1;
    chrome.storage.local.set({ tableSendCount });
    document.querySelectorAll('.kuper-sheet-btn').forEach((btn) => {
      const card = btn.closest('[class*="styles_rootItem__"]');
      if (card) setTableExportState(card, btn, card.dataset.tableExport === 'true');
    });
    if (!wasExhausted && isTableLimitExhausted()) requestProcessDOM();
    paintAllTableCounts();
  }

  function tableCountText() {
    const limit = tableSendLimit(tableSettings);
    const sent = Number(tableSendCount) || 0;
    if (limit == null) return sent > 0 ? String(sent) : '';
    return `${sent} / ${limit}`;
  }

  function paintAllTableCounts() {
    const color = readableAccent((tableSettings && tableSettings.color) || '#4CAF50');
    document.querySelectorAll('.kuper-sheet-btn').forEach((btn) => {
      const block = btn.closest('[class*="styles_rootItem__"]');
      if (!block) return;
      let el = block.querySelector('.kuper-table-count');
      const text = tableCountText();
      if (!text) {
        if (el) el.remove();
        return;
      }
      if (!el) {
        el = document.createElement('span');
        el.className = 'kuper-table-count';
        btn.after(el);
      }
      el.textContent = text;
      el.style.setProperty('color', color, 'important');
    });
  }

  function markSheetSent(btn) {
    if (!btn) return;
    btn.classList.add('kuper-sheet-sent');
    btn.innerHTML = CHECK_ICON_SVG;
    btn.style.setProperty('color', '#16a34a', 'important');
    btn.style.setProperty('border-color', '#16a34a', 'important');
  }

  function buildSheetRowsForCard(block, rawName) {
    const matched = blockMatchedRules.get(block) || [];
    const excluded = getExcludedSet(block);
    const activeMatched = matched.filter(m => m && m.rule && !excluded.has(m.rule.name));
    if (!activeMatched.length) return [];

    const p = collectPersonFromBlock(block, rawName);
    const cleanName = `${p.finalFirstName} ${p.finalLastName}`.trim() || rawName;
    const roleKey = block.dataset.detectedRole || 'walker';
    const roleRu = ROLE_NAMES_RU[roleKey] || 'Пеший курьер';
    const crmDate = stageDateText(block) || '';
    const crmTime = stageTimeText(block) || '';
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const todayDate = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
    const addedAt = `${todayDate} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const sheetDate = crmDate || (landingTimeWindow && landingTimeWindow.date) || todayDate;

    return activeMatched.map(m => ({
      rawName: rawName,
      cleanName: cleanName,
      phone: p.contactPhone || '',
      city: p.fallbackCity || m.cityToPass || '',
      gender: p.finalGender || 'М',
      role: roleRu,
      crmDate: crmDate || sheetDate,
      crmTime: crmTime,
      addedAt: addedAt,
      sheetDate: sheetDate,
      status: 'Ожидает',
      filterName: (m.rule && m.rule.name) || 'Общий',
      _ruleId: (m.rule && m.rule.id) || ''
    }));
  }

  function exportSheetFromCard(block, rawName, fallbackCity, sheetBtn) {
    const rows = buildSheetRowsForCard(block, rawName);
    if (!rows.length) return Promise.resolve(0);
    const p = collectPersonFromBlock(block, rawName);
    const btn = sheetBtn || block.querySelector('.kuper-auto-submit-btn');
    let originalHTML = '';
    if (btn) {
      originalHTML = btn.innerHTML;
      btn.innerHTML = CHECK_ICON_SVG;
      btn.style.setProperty('color', '#16a34a', 'important');
      btn.style.setProperty('border-color', '#16a34a', 'important');
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'exportToGoogleSheet',
        rows: rows
      }, (res) => {
        if (res && res.success) {
          rememberTableCandidate(block);
          rows.forEach(r => recordCandidate(block, rawName, r.filterName, 'sent', r.city));
          if (p.contactPhone) tableSentKeys.add(p.contactPhone);
          markSheetSent(btn);
          resolve(Number(res.added) || 0);
          return;
        }
        const errMsg = (res && res.error) ? res.error : 'нет ответа от Базы данных';
        chrome.runtime.sendMessage({
          action: 'updateParseStatus',
          parsing: crmParsingRunning,
          text: `Ошибка связи с Базой данных: ${errMsg}`
        }, () => void chrome.runtime.lastError);
        if (btn) {
          btn.classList.remove('kuper-sheet-sent');
          btn.innerHTML = originalHTML || TO_TABLE_ICON_SVG;
          btn.style.setProperty('color', '#dc2626', 'important');
          btn.style.setProperty('border-color', '#dc2626', 'important');
          setTimeout(() => {
            if (!btn.isConnected || btn.classList.contains('kuper-sheet-sent')) return;
            btn.style.removeProperty('color');
            btn.style.removeProperty('border-color');
          }, 2500);
        }
        resolve(0);
      });
    });
  }

  // ==================== ЭТАП 1: БЫСТРЫЙ АВТОПАРСИНГ СТРАНИЦЫ CRM В GOOGLE ТАБЛИЦУ ====================
  let crmParsingRunning = false;
  let crmParsePaused = false;
  let crmParseProcessed = new Set();
  let crmParseOverrideWin = null;
  let crmParseTotals = { scanned: 0, exported: 0, skipped: 0 };

  function detectCrmSortDirection(cards) {
    if (!cards || cards.length < 2) return 'desc';
    const first = stageOrderStamp(stageDateText(cards[0]), stageTimeText(cards[0]) || '00:00');
    const last = stageOrderStamp(stageDateText(cards[cards.length - 1]), stageTimeText(cards[cards.length - 1]) || '00:00');
    if (first && last && last > first) return 'asc';
    return 'desc';
  }

  function isCardOlderThanTimeWindow(block, win) {
    if (!win || !win.date) return false;
    const cDate = stageDateText(block);
    const cTime = stageTimeText(block);
    if (!cDate) return false;
    const cardStamp = stageOrderStamp(cDate, cTime || '23:59');
    const winStartMin = clockMinutes(win.from || '00:00');
    const winEndMin = clockMinutes(win.to || '23:59');
    const minBound = Math.min(winStartMin != null ? winStartMin : 0, winEndMin != null ? winEndMin : 1439);
    const m = String(win.date).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m || cardStamp == null) return false;
    const winStartStamp = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) + minBound * 60000;
    return cardStamp < winStartStamp;
  }

  function hasPendingAiCards() {
    return document.querySelectorAll('.kuper-pending-block').length > 0;
  }

  function forceResolveStuckPendingCards() {
    const pendingBlocks = Array.from(document.querySelectorAll('.kuper-pending-block'));
    if (!pendingBlocks.length) return;
    pendingBlocks.forEach((block) => {
      const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
      const rawName = (nameNode && (nameNode.dataset.originalName || nameNode.textContent) || '').trim();
      if (rawName) {
        const local = applyFallback(rawName);
        if (dadataCache[rawName] && dadataCache[rawName].pending) {
          rememberNameParse(rawName, local, block);
        }
        if (geminiCache[rawName] && geminiCache[rawName].pending) {
          geminiCache[rawName] = {
            isValid: !!local.isValid,
            firstName: local.name || '',
            lastName: local.surname || '',
            gender: local.genderKey || 'male'
          };
        }
      }
      clearPendingBlock(block);
    });
    processDOM();
  }

  function findScrollableContainer() {
    const firstCard = document.querySelector('[class*="styles_rootItem__"]');
    let node = firstCard ? firstCard.parentElement : null;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 20) {
        return node;
      }
      node = node.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  async function runCrmAutoParser(isResume) {
    if (crmParsingRunning) return;
    crmParsingRunning = true;
    if (!isResume) {
      crmParseTotals = { scanned: 0, exported: 0, skipped: 0 };
      crmParseProcessed = new Set();
    }
    if (!isResume) {
      crmParseTotals.elapsedMs = 0;
      const nowD = new Date();
      const pad2 = n => String(n).padStart(2, '0');
      crmParseTotals.startedAt = `${pad2(nowD.getHours())}:${pad2(nowD.getMinutes())}`;
    }
    const baseElapsedMs = crmParseTotals.elapsedMs || 0;
    const parseSessionStartMs = Date.now();
    const getParseElapsedSec = () => Math.max(0, Math.round((baseElapsedMs + (Date.now() - parseSessionStartMs)) / 1000));
    const fmtParseDur = (sec) => {
      const s = Math.max(0, Math.round(sec || 0));
      if (s < 60) return `${s}с`;
      const m = Math.floor(s / 60), r = s % 60;
      return r > 0 ? `${m}м ${r}с` : `${m}м`;
    };
    let totalExported = crmParseTotals.exported;
    let totalSkipped = crmParseTotals.skipped;
    let totalCardsParsed = crmParseTotals.scanned;
    let lastSheetError = '';
    const processedBlocks = crmParseProcessed;
    const activeWin = crmParseOverrideWin || landingTimeWindow;
    let idleScrollTries = 0;
    let noNewCardsAtBottom = 0;

    // Фоновая очередь отправки пачек в Google Таблицу (не тормозит прокрутку страницы!)
    const exportQueue = [];
    let activeExportPromise = null;

    function flushNextBatch() {
      if (activeExportPromise || exportQueue.length === 0) return activeExportPromise || Promise.resolve();
      const rawBatch = exportQueue.splice(0, exportQueue.length);
      const batchRuleIds = rawBatch.map(r => r._ruleId || '');
      const rowsToSend = rawBatch.map(r => {
        const clean = Object.assign({}, r);
        delete clean._ruleId;
        return clean;
      });
      activeExportPromise = new Promise((resolve) => {
        let settled = false;
        const done = (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(guardTimer);
          if (res && res.success) {
            const addedNow = Number(res.added) || 0;
            totalExported += addedNow;
            totalSkipped += (Number(res.skipped) || 0);
            lastSheetError = '';
            // Засчитываем в оранжевый счётчик парсинга ТОЛЬКО реально добавленные (не дубли!) строки
            if (addedNow > 0 && typeof liveParseCounts === 'object' && liveParseCounts) {
              let toCredit = addedNow;
              let dirty = false;
              for (let idx = 0; idx < batchRuleIds.length && toCredit > 0; idx++) {
                const rid = batchRuleIds[idx];
                if (!rid) continue;
                liveParseCounts[rid] = (Number(liveParseCounts[rid]) || 0) + 1;
                toCredit -= 1;
                dirty = true;
              }
              if (dirty) {
                chrome.storage.local.set({
                  landingParseCounts: Object.assign({}, liveParseCounts),
                  landingParseCountsDate: parseTargetDate
                });
              }
            }
          } else {
            lastSheetError = (res && res.error) ? res.error : 'нет ответа от скрипта Базы данных';
          }
          if (crmParsingRunning) {
            const statusText = lastSheetError
              ? `Ошибка Базы данных: ${lastSheetError} (собрано: ${totalCardsParsed})`
              : `Спарсено: ${totalExported} · Уже в базе: ${totalSkipped}`;
            chrome.runtime.sendMessage({
              action: 'updateParseStatus',
              parsing: true,
              text: statusText
            }, () => void chrome.runtime.lastError);
          }
          resolve();
        };
        const guardTimer = setTimeout(() => done({ success: false, error: 'Таймаут записи в Базу данных' }), 50000);
        chrome.runtime.sendMessage({
          action: 'exportToGoogleSheet',
          rows: rowsToSend
        }, (res) => {
          void chrome.runtime.lastError;
          done(res);
        });
      }).then(() => {
        activeExportPromise = null;
        if (exportQueue.length > 0) return flushNextBatch();
      });
      return activeExportPromise;
    }

    async function waitAllExports() {
      while (exportQueue.length > 0 || activeExportPromise) {
        const pendingCnt = exportQueue.length;
        const isPausedNow = !!crmParsePaused;
        chrome.runtime.sendMessage({
          action: 'updateParseStatus',
          parsing: !isPausedNow && crmParsingRunning,
          paused: isPausedNow,
          text: isPausedNow
            ? (pendingCnt > 0 ? `Пауза · Запись в Базу данных… (${pendingCnt})` : 'Пауза · Запись остатка в Базу данных…')
            : (pendingCnt > 0 ? `Запись в Базу данных… (${pendingCnt})` : 'Запись в Базу данных…')
        }, () => void chrome.runtime.lastError);
        if (activeExportPromise) await activeExportPromise;
        else await flushNextBatch();
      }
    }

    chrome.runtime.sendMessage({
      action: 'updateParseStatus',
      parsing: true,
      text: 'Синхронизация с Базой данных...'
    }, () => void chrome.runtime.lastError);

    const sessionSentKeys = new Set();
    const parseTargetDate = (activeWin && activeWin.date) || (() => {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
    })();
    let liveParseCounts = await new Promise((resolve) => {
      chrome.storage.local.get(['landingParseCounts', 'landingParseCountsDate'], (st) => {
        const storedDate = (st && st.landingParseCountsDate) || '';
        if (!isResume && storedDate && storedDate !== parseTargetDate) {
          chrome.storage.local.set({ landingParseCounts: {}, landingParseCountsDate: parseTargetDate });
          resolve({});
          return;
        }
        if (!storedDate) {
          chrome.storage.local.set({ landingParseCountsDate: parseTargetDate });
        }
        resolve(Object.assign({}, (st && st.landingParseCounts) || {}));
      });
    });

    function getActiveParseLimitedRules() {
      return (cachedRules || []).filter(r => r && r.isActive !== false && !r.autoPausedReason && !limitReached(r, landingSendCounts));
    }
    function isRuleParseLimitHit(ruleId) {
      if (!ruleId) return false;
      const rule = (cachedRules || []).find(r => r && r.id === ruleId);
      if (!rule) return false;
      const lim = Number(rule.parseLimit);
      if (!Number.isFinite(lim) || lim <= 0) return false;
      return (Number(liveParseCounts[ruleId]) || 0) >= lim;
    }
    function allActiveParseLimitsReached() {
      const active = getActiveParseLimitedRules();
      if (!active.length) return false;
      // Приоритет лимитов: если у всех активных фильтров задан parseLimit > 0 и все достигли лимита — останавливаем парсинг досрочно
      const allHaveLimit = active.every(r => Number.isFinite(Number(r.parseLimit)) && Number(r.parseLimit) > 0);
      if (!allHaveLimit) return false;
      return active.every(r => (Number(liveParseCounts[r.id]) || 0) >= Number(r.parseLimit));
    }

    await refreshSheetCardStatusesAsync(activeWin && activeWin.date);
    if (!crmParsingRunning) return;

    try {
      while (crmParsingRunning) {
        // Мгновенный синхронный вызов processDOM без 150-мс дебаунса
        processDOM();

        // Короткое ожидание только если реально включен Gemini AI; зависшие карточки сразу раскрываем локально
        if (hasPendingAiCards()) {
          const useGemini = geminiEnabled && geminiApiKey && geminiModel;
          const maxAiTicks = useGemini ? 25 : 8;
          let aiWait = 0;
          while (crmParsingRunning && hasPendingAiCards() && aiWait < maxAiTicks) {
            await sleep(120);
            aiWait += 1;
          }
          if (hasPendingAiCards()) {
            forceResolveStuckPendingCards();
          }
        }
        if (!crmParsingRunning) break;

        const allCards = Array.from(document.querySelectorAll('[class*="styles_rootItem__"]'));
        const batchRows = [];
        let lastBatchSnap = null;
        const lastBatchByRule = {};
        let reachedOlder = false;
        let olderStreak = 0;

        const sortDir = detectCrmSortDirection(allCards);
        for (const block of allCards) {
          if (activeWin && (activeWin.date || activeWin.from || activeWin.to)) {
            const winCheck = Object.assign({}, activeWin, { date: activeWin.date || stageDateText(block) });
            const pastBoundary = sortDir === 'desc'
              ? isCardOlderThanTimeWindow(block, winCheck)
              : (!isCardOlderThanTimeWindow(block, winCheck) && !cardMatchesTimeWindow(block, winCheck));
            if (pastBoundary) {
              olderStreak += 1;
              if (olderStreak >= 2) reachedOlder = true;
            } else {
              olderStreak = 0;
            }
          }

          if (processedBlocks.has(block)) continue;
          if (!block.classList.contains('kuper-highlighted-block')) continue;
          if (activeWin && (activeWin.date || activeWin.from || activeWin.to)) {
            const winCheck = Object.assign({}, activeWin, { date: activeWin.date || stageDateText(block) });
            if (!cardMatchesTimeWindow(block, winCheck)) {
              processedBlocks.add(block);
              continue;
            }
          }

          processedBlocks.add(block);
          const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
          const rawName = (nameNode && (nameNode.dataset.originalName || nameNode.textContent) || '').trim();
          const rows = buildSheetRowsForCard(block, rawName);
          if (rows.length > 0) {
            const freshRows = [];
            let parseCountsDirty = false;
            rows.forEach(r => {
              if (r._ruleId && isRuleParseLimitHit(r._ruleId)) {
                return;
              }
              const fName = String(r.filterName || '').trim();
              const normPh = normSheetPhone(r.phone || '');
              const pKey = (normPh && fName) ? ('p:' + normPh + '::' + fName) : '';
              const nKey = (r.rawName && r.crmDate && fName) ? ('n:' + String(r.rawName).trim() + '::' + String(r.crmDate).trim() + '::' + fName) : '';
              const isDup = (pKey && (sheetCardStatusMap.has(pKey) || sessionSentKeys.has(pKey)))
                || (nKey && (sheetCardStatusMap.has(nKey) || sessionSentKeys.has(nKey)));
              if (isDup) {
                totalSkipped += 1;
              } else {
                if (pKey) sessionSentKeys.add(pKey);
                if (nKey) sessionSentKeys.add(nKey);
                freshRows.push(r);
              }
            });
            totalCardsParsed += 1;
            const toTableBtn = block.querySelector('.kuper-auto-submit-btn');
            if (toTableBtn) markSheetSent(toTableBtn);
            if (freshRows.length > 0) {
              const lastR = freshRows[freshRows.length - 1];
              const matchRules = blockMatchedRules.get(block) || [];
              const snap = {
                name: lastR.cleanName || lastR.rawName || rawName,
                phone: lastR.phone || '',
                role: lastR.role || '',
                city: lastR.city || '',
                date: lastR.crmDate || '',
                time: lastR.crmTime || '',
                sort: readCrmSortLabel(),
                sentAt: lastR.addedAt || formatProcessedAt(new Date()),
                filters: matchRules.map(m => m.rule && m.rule.name).filter(Boolean)
              };
              lastBatchSnap = snap;
              matchRules.forEach(m => { if (m.rule && m.rule.id) lastBatchByRule[m.rule.id] = snap; });
              batchRows.push(...freshRows);
            }
          }
        }

        if (lastBatchSnap) {
          const snapCopy = lastBatchSnap;
          const byRuleCopy = Object.assign({}, lastBatchByRule);
          chrome.storage.local.get(['tableLastByRule'], (st) => {
            const map = Object.assign({}, st.tableLastByRule || {}, byRuleCopy);
            chrome.storage.local.set({ tableLastCandidate: snapCopy, tableLastByRule: map });
          });
        }

        if (batchRows.length > 0) {
          exportQueue.push(...batchRows);
          // Отправляем пачку в фоне, не тормозя прокрутку CRM
          flushNextBatch();
        }
        chrome.runtime.sendMessage({
          action: 'updateParseStatus',
          parsing: true,
          text: lastSheetError
            ? `Ошибка Базы данных: ${lastSheetError}`
            : `Спарсено: ${totalExported} · Уже в базе: ${totalSkipped}`
        }, () => void chrome.runtime.lastError);

        const hitAllParseLimits = allActiveParseLimitsReached();
        if (hitAllParseLimits || reachedOlder) {
          await waitAllExports();
          refreshSheetCardStatuses(true, activeWin && activeWin.date);
          const durSec = getParseElapsedSec();
          const stopReason = hitAllParseLimits ? 'лимиты парсинга достигнуты, ' : '';
          const finalMsg = lastSheetError
            ? `Ошибка связи с Базой данных: ${lastSheetError}`
            : `Парсинг завершён (${stopReason}${fmtParseDur(durSec)}) · Спарсено: ${totalExported} · Уже в базе: ${totalSkipped}`;
          chrome.runtime.sendMessage({
            action: 'updateParseStatus',
            parsing: false,
            finishedNaturally: !lastSheetError,
            durationSec: durSec,
            startedAt: crmParseTotals.startedAt || '',
            scanned: totalCardsParsed,
            exported: totalExported,
            skipped: totalSkipped,
            text: finalMsg
          }, () => void chrome.runtime.lastError);
          crmParsingRunning = false;
          break;
        }

        crmParseTotals = {
          scanned: totalCardsParsed,
          exported: totalExported,
          skipped: totalSkipped,
          elapsedMs: baseElapsedMs + (Date.now() - parseSessionStartMs),
          startedAt: crmParseTotals.startedAt || ''
        };
        // Быстрая прокрутка списка вниз на целый экран + скролл-пинок при подвисании
        const scroller = findScrollableContainer();
        const prevCount = allCards.length;
        const prevScrollTop = scroller ? scroller.scrollTop : window.scrollY;
        const viewportH = (scroller && scroller.clientHeight) ? scroller.clientHeight : window.innerHeight;
        const step = Math.max(950, Math.floor(viewportH * 0.92));

        if (scroller && scroller !== document.documentElement && scroller !== document.body) {
          scroller.scrollTop += step;
        } else {
          window.scrollBy(0, step);
        }

        // Динамическое ожидание подгрузки DOM (120-360 мс вместо 950+300 мс)
        let waitTicks = 0;
        while (crmParsingRunning && waitTicks < 3) {
          await sleep(120);
          waitTicks += 1;
          const curCount = document.querySelectorAll('[class*="styles_rootItem__"]').length;
          if (curCount > prevCount) break;
        }

        const newCardsCount = document.querySelectorAll('[class*="styles_rootItem__"]').length;
        const newScrollTop = scroller ? scroller.scrollTop : window.scrollY;
        const atListBottom = scroller
          ? ((scroller.scrollTop + scroller.clientHeight) >= (scroller.scrollHeight - 80))
          : ((window.scrollY + window.innerHeight) >= (document.documentElement.scrollHeight - 80));

        if (newCardsCount <= prevCount && (atListBottom || Math.abs(newScrollTop - prevScrollTop) < 5)) {
          // Мягкий пинок скролла (чуть вверх и вниз), чтобы повторно сработал триггер ленивой подгрузки CRM
          if (scroller && scroller !== document.documentElement && scroller !== document.body) {
            scroller.scrollTop = Math.max(0, scroller.scrollTop - 90);
            await sleep(70);
            scroller.scrollTop = scroller.scrollHeight;
          } else {
            window.scrollBy(0, -90);
            await sleep(70);
            window.scrollBy(0, 140);
          }
          const lastCard = allCards[allCards.length - 1];
          if (lastCard) lastCard.scrollIntoView({ behavior: 'auto', block: 'end' });

          // Терпеливо ждём подгрузки DOM с сервера CRM (прерывается мгновенно, как только появятся новые карточки)
          const hasVisibleSpinner = () => {
            const sp = document.querySelector('[class*="spinner"], [class*="Spinner"], [class*="loader"], [class*="Loader"], [role="progressbar"]');
            return !!(sp && sp.offsetParent !== null);
          };
          let lazyTicks = 0;
          let maxLazyTicks = 12; // до ~2.4с за попытку, если карточек нет
          while (crmParsingRunning && lazyTicks < maxLazyTicks) {
            await sleep(200);
            lazyTicks += 1;
            const liveCount = document.querySelectorAll('[class*="styles_rootItem__"]').length;
            if (liveCount > prevCount) break;
            if (hasVisibleSpinner() && maxLazyTicks < 24) maxLazyTicks += 2;
          }

          const afterIntoViewCount = document.querySelectorAll('[class*="styles_rootItem__"]').length;
          const afterIntoViewTop = scroller ? scroller.scrollTop : window.scrollY;
          if (afterIntoViewCount > prevCount) {
            idleScrollTries = 0;
            noNewCardsAtBottom = 0;
          } else {
            if (batchRows.length === 0) noNewCardsAtBottom += 1;
            else noNewCardsAtBottom = 0;
          }
          if ((afterIntoViewCount <= prevCount && Math.abs(afterIntoViewTop - prevScrollTop) < 5) || noNewCardsAtBottom >= 5) {
            idleScrollTries += 1;
            if (idleScrollTries >= 4 || noNewCardsAtBottom >= 5) {
              await waitAllExports();
              refreshSheetCardStatuses(true, activeWin && activeWin.date);
              const durSec = getParseElapsedSec();
              const finalMsg = lastSheetError
                ? `Ошибка связи с Базой данных: ${lastSheetError}`
                : `Парсинг завершён (${fmtParseDur(durSec)}) · Спарсено: ${totalExported} · Уже в базе: ${totalSkipped}`;
              chrome.runtime.sendMessage({
                action: 'updateParseStatus',
                parsing: false,
                finishedNaturally: !lastSheetError,
                durationSec: durSec,
                startedAt: crmParseTotals.startedAt || '',
                scanned: totalCardsParsed,
                exported: totalExported,
                skipped: totalSkipped,
                text: finalMsg
              }, () => void chrome.runtime.lastError);
              crmParsingRunning = false;
              break;
            }
          } else {
            idleScrollTries = 0;
          }
        } else {
          idleScrollTries = 0;
          if (newCardsCount > prevCount) noNewCardsAtBottom = 0;
        }
      }
    } finally {
      try { await waitAllExports(); } catch (_) {}
      crmParseTotals.elapsedMs = baseElapsedMs + (Date.now() - parseSessionStartMs);
      crmParsingRunning = false;
      if (crmParsePaused) {
        chrome.runtime.sendMessage({
          action: 'updateParseStatus',
          parsing: false,
          paused: true,
          finishedNaturally: false,
          text: `Пауза · Спарсено: ${totalExported} · Уже в базе: ${totalSkipped}`
        }, () => void chrome.runtime.lastError);
      }
    }
  }

  function createBtnSpacer() {
    const el = document.createElement('span');
    el.className = 'kuper-btn-spacer';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }

  // Создаёт кнопки навигации "Вниз" и "Вверх"
  function createNavButtons() {
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'kuper-next-btn';
    nextBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
    nextBtn.title = "Перейти к следующему кандидату";

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'kuper-prev-btn';
    prevBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>`;
    prevBtn.title = "Перейти к предыдущему кандидату";
    return { nextBtn, prevBtn };
  }

  function createDisabledLandingButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kuper-link-btn kuper-link-disabled';
    btn.disabled = true;
    btn.innerHTML = CHAIN_ICON_SVG;
    btn.title = 'Лендинг для этой карточки недоступен';
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };
    return btn;
  }

  function createSheetButton(block, rawName, fallbackCity) {
    const sheetBtn = document.createElement('button');
    sheetBtn.type = 'button';
    sheetBtn.className = 'kuper-link-btn kuper-sheet-btn';
    sheetBtn.innerHTML = SHEET_ICON_SVG;

    const accent = readableAccent((tableSettings && tableSettings.color) || '#4CAF50');
    sheetBtn.style.setProperty('--kt-bg', hexToRgba(accent, 0.12));
    sheetBtn.style.setProperty('--kt-bg-hover', hexToRgba(accent, 0.22));
    sheetBtn.style.setProperty('--kt-border', hexToRgba(accent, 0.5));
    sheetBtn.style.setProperty('--kt-fg', accent);

    const initialOn = block.dataset.tableExport !== undefined
      ? block.dataset.tableExport === 'true'
      : true;
    setTableExportState(block, sheetBtn, initialOn);
    const sentPerson = collectPersonFromBlock(block, rawName);
    if (sentPerson.contactPhone && tableSentKeys.has(sentPerson.contactPhone)) markSheetSent(sheetBtn);

    sheetBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTableSheet();
    };

    return sheetBtn;
  }

  // Преобразует HEX-цвет в RGBA с заданной прозрачностью для мягкой фоновой тонировки карточки
  function hexToRgba(hex, alpha) {
    if (!hex) return 'transparent';
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return 'transparent';
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // Рисует оформление карточки, подошедшей ТОЛЬКО под фильтр "Таблицы" (без "Лендинга"):
  // полоса-индикатор слева, без заливки всей карточки. Кнопки в тех же слотах, что на лендинге.
  function renderTableOnlyBlock(block, rawName, tableMatch, combinedFingerprint) {
    const tableColor = (tableSettings && tableSettings.color) || '#4CAF50';
    const sig = `TBLONLY|btnv6|${tableMatch.cityToPass}|${tableMatch.useCarousel}|${tableColor}`;
    if (block.classList.contains('kuper-table-only-block') && block.dataset.tableSignature === sig && block.dataset.tableFingerprint === combinedFingerprint) return;

    block.style.setProperty('position', 'relative', 'important');
    block.style.setProperty('overflow', 'hidden', 'important');
    block.style.setProperty('border-radius', '8px', 'important');
    block.style.setProperty('padding-bottom', '64px', 'important');
    block.style.removeProperty('padding-top');
    block.style.removeProperty('background-color');
    block.classList.add('kuper-table-only-block');
    block.dataset.tableSignature = sig;
    block.dataset.tableFingerprint = combinedFingerprint;

    let indicator = block.querySelector('.kuper-left-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.className = 'kuper-left-indicator';
      block.appendChild(indicator);
    }
    indicator.style.setProperty('background-image', 'none', 'important');
    indicator.style.setProperty('background-color', tableColor, 'important');

    const oldContainer = block.querySelector('.kuper-table-only-container');
    if (oldContainer) oldContainer.remove();

    const container = document.createElement('div');
    container.className = 'kuper-table-only-container';
    const { nextBtn, prevBtn } = createNavButtons();
    const planeBtn = document.createElement('button');
    planeBtn.type = 'button';
    planeBtn.className = 'kuper-auto-submit-btn is-inactive';
    planeBtn.disabled = true;
    planeBtn.innerHTML = PLANE_ICON_SVG;
    planeBtn.title = 'Нет лендинга для этой карточки';
    planeBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };
    const linkBtn = document.createElement('button');
    linkBtn.type = 'button';
    linkBtn.className = 'kuper-link-btn';
    linkBtn.innerHTML = CHAIN_ICON_SVG;
    linkBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (linkBtn.disabled || block.dataset.tableExport !== 'true' || isTableLimitExhausted()) return;
      exportSheetFromCard(block, rawName, block.dataset.tableCity || tableMatch.cityToPass, linkBtn);
    };
    container.appendChild(planeBtn);
    container.appendChild(linkBtn);
    container.appendChild(nextBtn);
    container.appendChild(prevBtn);
    container.appendChild(createSheetButton(block, rawName, tableMatch.cityToPass));
    block.appendChild(container);
    block.dataset.hasTableMatch = 'true';
    if (tableMatch.cityToPass) block.dataset.tableCity = tableMatch.cityToPass;
    paintTableOnlyLink(block, linkBtn);
  }

  // Отображает нейтральный серый индикатор ожидания вердикта Gemini AI (без кнопок).
  function renderPendingBlock(block) {
    if (block.classList.contains('kuper-pending-block')) return;
    clearHighlight(block); clearTableOnlyBlock(block);
    block.style.setProperty('position', 'relative', 'important');
    block.style.setProperty('overflow', 'hidden', 'important');
    block.style.setProperty('border-radius', '8px', 'important');
    block.classList.add('kuper-pending-block');
    let indicator = block.querySelector('.kuper-left-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.className = 'kuper-left-indicator';
      block.appendChild(indicator);
    }
    indicator.style.setProperty('background-image', 'none', 'important');
    indicator.style.setProperty('background-color', '#cbd5e0', 'important');
  }

  function clearPendingBlock(block) {
    if (!block.classList.contains('kuper-pending-block')) return;
    block.classList.remove('kuper-pending-block');
    block.style.removeProperty('position');
    block.style.removeProperty('overflow');
    block.style.removeProperty('border-radius');
    block.style.removeProperty('padding-top');
    const nameRow = block.querySelector('.kuper-name-row');
    if (nameRow) nameRow.remove();
    const indicator = block.querySelector('.kuper-left-indicator');
    if (indicator) indicator.remove();
  }

  // Плашка с очищенным ФИО и полом: слева над рядом кнопок (8px зазор).
  function renderNameBadge(block, nameNode, firstName, lastName, genderKey) {
    let row = block.querySelector('.kuper-name-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'kuper-name-row';
      block.appendChild(row);
    }
    let badge = row.querySelector('.kuper-name-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.className = 'kuper-name-badge';
      row.prepend(badge);
    }
    const icon = genderKey === 'female' ? FEMALE_ICON_SVG : MALE_ICON_SVG;
    badge.innerHTML = '';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = [firstName, lastName].filter(Boolean).join(' ');
    badge.appendChild(nameSpan);
    badge.insertAdjacentHTML('beforeend', icon);

    if (nameNode) {
      const rawSpan = nameNode.querySelector('.kuper-raw-name-text');
      if (rawSpan) nameNode.textContent = rawSpan.textContent;
    }
  }

  // Приводит слово к паспортному виду: первая буква заглавная, остальные строчные ("ИВАНОВ" -> "Иванов")
  function toTitleCase(word) {
    if (!word) return '';
    const w = word.toLowerCase();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  // Локальное детерминированное определение пола по отчеству / фамилии / имени (без сети, мгновенно).
  // Используется как для чистого локального фолбэка, так и как "второй шаг" гибрида,
  // когда DaData отключена или не вернула точный пол.
  function detectGenderLocal(surname, name, patronymic) {
    const patFem = /(вна|чна|ична)$/i;
    const patMale = /(вич|ыч)$/i;
    if (patronymic) {
      if (patFem.test(patronymic)) return 'female';
      if (patMale.test(patronymic)) return 'male';
    }

    const surFem = /(ова|ева|ёва|ина|ына|ская|цкая)$/i;
    const surMale = /(ов|ев|ёв|ин|ын|ский|цкий)$/i;
    if (surname) {
      if (surFem.test(surname)) return 'female';
      if (surMale.test(surname)) return 'male';
    }

    if (name) {
      const lower = name.toLowerCase();
      const maleExceptions = ['илья', 'никита', 'данила', 'добрыня', 'савва', 'кузьма', 'фома'];
      if (maleExceptions.includes(lower)) return 'male';
      if (/[ая]$/i.test(lower)) return 'female';
    }

    return 'male'; // Не удалось определить точно — по умолчанию мужской (самый частый случай среди курьеров)
  }

  // Резервный вариант для Gemini (сеть/лимит/ошибка ключа): используем ровно тот же
  // локальный гибридный алгоритм, что и при отключённой DaData — никакой случайности.
  function buildGeminiFallback(rawName, extra) {
    const f = applyFallback(rawName);
    if (extra) Object.assign(f, extra);
    rememberNameParse(rawName, f);
    return { isValid: f.isValid, firstName: f.name, lastName: f.surname, gender: f.genderKey, latin: !!f.latin };
  }

  // Превращает "сырой" ответ DaData в единый формат идентичности (тот же, что и у Gemini):
  // паспортный регистр имени/фамилии, isValid (есть и имя, и фамилия), пол — из DaData,
  // а если DaData пол не вернула ("НД"/UNKNOWN) — доопределяем локально по фамилии/имени.
  function buildIdentityFromDaData(p) {
    let sur = toTitleCase(p.surname || '');
    const nam = toTitleCase(p.name || '');
    if (nam && sur && foldName(nam) === foldName(sur)) {
      sur = '';
    }

    let genderKey = null;
    if (p.gender === 'MALE') genderKey = 'male';
    else if (p.gender === 'FEMALE') genderKey = 'female';
    if (!genderKey) genderKey = detectGenderLocal(sur, nam, p.patronymic || '');

    const isValid = !!(sur && nam);
    return { surname: sur, name: nam, gender: genderKey === 'female' ? 'Ж' : 'М', isValid, genderKey };
  }

  const NAME_ROLE_TOKENS = new Set(['авто', 'вело', 'пеший']);
  const NAME_PARTICLES = new Set(['оглы', 'кызы']);
  const NAME_PLACEHOLDERS = ['не известно', 'неизвестно', 'не указано', 'нет', 'отсутствует'];
  const NAME_PAT_RE = /(вич|ыч|вна|ична|овна|евна)$/i;
  const NAME_SUR_RE = /(ов|ев|ёв|ин|ын|ский|цкий|ова|ева|ёва|ина|ына|ская|цкая|их|ых|енко|ко|ук|юк|ян|шин|шина)$/i;

  function foldName(word) {
    return String(word || '').toLowerCase().replace(/ё/g, 'е');
  }

  function nameTokens(raw) {
    return String(raw || '').trim().split(/\s+/).filter(Boolean);
  }

  function nameCacheKey(raw) {
    return nameTokens(raw).map(foldName).filter((token) => !NAME_ROLE_TOKENS.has(token)).join(' ');
  }

  function nameHasLatin(raw) {
    return nameTokens(raw).some((token) => !NAME_ROLE_TOKENS.has(foldName(token)) && /[A-Za-z]/.test(token));
  }

  function isPatronymicToken(word) {
    return NAME_PAT_RE.test(word || '');
  }

  function buildDiminutiveMap() {
    const map = {};
    const rows = [
      ['дима димка димок димочка митя митька димон', 'Дмитрий', ''],
      ['ваня ванька ванюша', 'Иван', ''],
      ['коля колян николаша колька', 'Николай', ''],
      ['леша леха алеша лешка алешка', 'Алексей', ''],
      ['сережа серега сережка', 'Сергей', ''],
      ['миша мишка мишаня', 'Михаил', ''],
      ['паша пашка павлик', 'Павел', ''],
      ['гриша гришка', 'Григорий', ''],
      ['федя федька', 'Федор', ''],
      ['толя толик толян', 'Анатолий', ''],
      ['витя витька', 'Виктор', ''],
      ['володя вова вовка вован', 'Владимир', ''],
      ['рома ромка', 'Роман', ''],
      ['андрюша андрюха дюша', 'Андрей', ''],
      ['боря борька', 'Борис', ''],
      ['гена генка', 'Геннадий', ''],
      ['илюша илюха', 'Илья', ''],
      ['кирюша кирюха', 'Кирилл', ''],
      ['костя костик костян', 'Константин', ''],
      ['макс максик', 'Максим', ''],
      ['степа степка', 'Степан', ''],
      ['тима тимоха тимошка', 'Тимофей', ''],
      ['юра юрка', 'Юрий', ''],
      ['тема темоха артемка', 'Артем', ''],
      ['олежка олежек', 'Олег', ''],
      ['стас стасик', 'Станислав', ''],
      ['ярик', 'Ярослав', ''],
      ['жека', 'Евгений', ''],
      ['петя петька петруха', 'Петр', ''],
      ['гоша', 'Георгий', ''],
      ['егорка', 'Егор', ''],
      ['катя катюша катенька катяха катюха катька', '', 'Екатерина'],
      ['наташа наташка натаха', '', 'Наталья'],
      ['лена ленка леночка', '', 'Елена'],
      ['оля олька олечка', '', 'Ольга'],
      ['ира ирка ирочка', '', 'Ирина'],
      ['маша машка машенька', '', 'Мария'],
      ['даша дашка дашенька', '', 'Дарья'],
      ['настя настюша', '', 'Анастасия'],
      ['юля юлька', '', 'Юлия'],
      ['аня анька анечка', '', 'Анна'],
      ['таня танька танюша', '', 'Татьяна'],
      ['света светик', '', 'Светлана'],
      ['люда людка', '', 'Людмила'],
      ['галя галка', '', 'Галина'],
      ['лиза лизка', '', 'Елизавета'],
      ['соня сонька сонечка', '', 'Софья'],
      ['поля', '', 'Полина'],
      ['вика викуля', '', 'Виктория'],
      ['ксюша ксюха ксюшка', '', 'Ксения'],
      ['рита ритка', '', 'Маргарита'],
      ['тома томочка', '', 'Тамара'],
      ['надя надюша', '', 'Надежда'],
      ['люба любаша любка', '', 'Любовь'],
      ['алена аленка', '', 'Алена'],
      ['лера лерка', '', 'Валерия'],
      ['саша сашка сашенька шура', 'Александр', 'Александра'],
      ['шурик сашок', 'Александр', ''],
      ['женя женечка женька', 'Евгений', 'Евгения'],
      ['валя валечка валюша валька', 'Валентин', 'Валентина']
    ];
    rows.forEach((row) => {
      row[0].split(' ').forEach((form) => {
        const item = {};
        if (row[1]) item.m = row[1];
        if (row[2]) item.f = row[2];
        map[form] = item;
      });
    });
    return map;
  }

  const DIMINUTIVES = buildDiminutiveMap();
  const KNOWN_GIVEN = new Set(Object.keys(DIMINUTIVES));
  Object.keys(DIMINUTIVES).forEach((key) => {
    const item = DIMINUTIVES[key];
    if (item.m) KNOWN_GIVEN.add(foldName(item.m));
    if (item.f) KNOWN_GIVEN.add(foldName(item.f));
  });
  'марина алина полина карина нина ангелина регина кристина зина дина элина'.split(' ').forEach((name) => KNOWN_GIVEN.add(name));

  function isKnownGiven(word) {
    return KNOWN_GIVEN.has(foldName(word));
  }

  function stripPlaceholderTokens(tokens) {
    const lower = tokens.map(foldName);
    const drop = new Set();
    for (let i = 0; i < lower.length; i += 1) {
      if (drop.has(i)) continue;
      NAME_PLACEHOLDERS.forEach((phrase) => {
        const parts = phrase.split(' ');
        if (parts.length === 2 && i + 1 < lower.length && lower[i] === parts[0] && lower[i + 1] === parts[1]) {
          drop.add(i);
          drop.add(i + 1);
        } else if (parts.length === 1 && lower[i] === parts[0]) drop.add(i);
      });
    }
    return tokens.filter((_, index) => !drop.has(index));
  }

  function assignNamePair(first, second) {
    const firstPat = isPatronymicToken(first);
    const secondPat = isPatronymicToken(second);
    if (secondPat && !firstPat) return { sur: '', nam: first, pat: second, guessed: false };
    if (firstPat && !secondPat) return { sur: '', nam: second, pat: first, guessed: false };
    const firstGiven = isKnownGiven(first);
    const secondGiven = isKnownGiven(second);
    const firstSur = NAME_SUR_RE.test(first) && !firstGiven;
    const secondSur = NAME_SUR_RE.test(second) && !secondGiven;
    if (firstSur && secondSur) return { sur: first, nam: second, pat: '', guessed: true };
    if (firstSur && secondGiven) return { sur: first, nam: second, pat: '', guessed: false };
    if (secondSur && firstGiven) return { sur: second, nam: first, pat: '', guessed: false };
    if (firstSur && !secondSur) return { sur: first, nam: second, pat: '', guessed: false };
    if (secondSur && !firstSur) return { sur: second, nam: first, pat: '', guessed: false };
    if (firstGiven && secondGiven) return { sur: '', nam: first, pat: '', guessed: false };
    if (firstGiven && !secondGiven) return { sur: second, nam: first, pat: '', guessed: false };
    if (secondGiven && !firstGiven) return { sur: first, nam: second, pat: '', guessed: false };
    return { sur: first, nam: second, pat: '', guessed: true };
  }

  function genderDecision(surname, name, patronymic) {
    if (patronymic && isPatronymicToken(patronymic)) {
      if (/(вна|ична|овна|евна)$/i.test(patronymic)) return { key: 'female', source: 'отчество' };
      if (/(вич|ыч)$/i.test(patronymic)) return { key: 'male', source: 'отчество' };
    }
    const row = DIMINUTIVES[foldName(name)];
    if (row && row.f && !row.m) return { key: 'female', source: 'уменьшительное' };
    if (row && row.m && !row.f) return { key: 'male', source: 'уменьшительное' };
    if (surname) {
      if (/(ова|ева|ёва|ина|ына|ская|цкая)$/i.test(surname)) return { key: 'female', source: 'окончание фамилии' };
      if (/(ов|ев|ёв|ин|ын|ский|цкий)$/i.test(surname)) return { key: 'male', source: 'окончание фамилии' };
    }
    if (row && row.m && row.f) return { key: 'male', source: 'два варианта уменьшительного' };
    const local = detectGenderLocal(surname, name, patronymic);
    if (local === 'female') return { key: 'female', source: 'окончание имени' };
    const lower = String(name || '').toLowerCase();
    if (['илья', 'никита', 'данила', 'добрыня', 'савва', 'кузьма', 'фома'].indexOf(lower) >= 0) return { key: 'male', source: 'имя' };
    return { key: 'male', source: 'по умолчанию мужской' };
  }

  function resolveParsedGender(surname, name, patronymic) {
    return genderDecision(surname, name, patronymic).key;
  }

  function expandGivenName(name, genderKey) {
    const row = DIMINUTIVES[foldName(name)];
    if (!row) return toTitleCase(name);
    if (genderKey === 'female' && row.f) return row.f;
    if (genderKey === 'male' && row.m) return row.m;
    if (row.m && !row.f) return row.m;
    if (row.f && !row.m) return row.f;
    return row.m || row.f || toTitleCase(name);
  }

  function packIdentity(identity) {
    return {
      surname: identity.surname || '',
      name: identity.name || '',
      patronymic: identity.patronymic || '',
      gender: identity.gender === 'Ж' ? 'Ж' : 'М',
      isValid: !!identity.isValid,
      genderKey: identity.genderKey === 'female' ? 'female' : 'male',
      latin: !!identity.latin
    };
  }

  let nameParseStore = {};
  let nameParseSaveTimer = null;

  function cachedIdentity(rawName) {
    const direct = rawName && dadataCache[rawName];
    if (direct && !direct.pending) return direct;
    const key = nameCacheKey(rawName);
    if (key && nameParseStore[key]) {
      dadataCache[rawName] = nameParseStore[key];
      return nameParseStore[key];
    }
    return direct || null;
  }

  function rememberNameParse(rawName, identity, block) {
    const packed = packIdentity(identity);
    dadataCache[rawName] = packed;
    const key = nameCacheKey(rawName);
    if (!key) return packed;
    dadataCache[key] = packed;
    nameParseStore[key] = packed;
    clearTimeout(nameParseSaveTimer);
    nameParseSaveTimer = setTimeout(() => {
      const keys = Object.keys(nameParseStore);
      if (keys.length > 5000) {
        const compact = {};
        keys.slice(-5000).forEach(k => { compact[k] = nameParseStore[k]; });
        nameParseStore = compact;
      }
      chrome.storage.local.set({ nameParseCache: nameParseStore });
    }, 400);
    noteNameParse(rawName, identity, block);
    return packed;
  }

  function acceptDaData(rawName, suggestion) {
    const source = new Set(nameTokens(rawName).map(foldName));
    const surname = foldName(suggestion.surname || '');
    const given = foldName(suggestion.name || '');
    const query = String(rawName || '').trim();
    const mode = dadataMode || 'free';
    const answer = formatDaDataAnswer(suggestion);
    if ((surname && !source.has(surname)) || (given && !source.has(given))) {
      const local = applyFallback(rawName);
      local.dadataMode = mode;
      local.dadataQuery = query;
      local.dadataAnswer = answer;
      local.dadataResult = 'отвергли';
      local.dadataWhy = dadataRejectWhy(suggestion, source);
      return local;
    }
    const local = buildIdentityFromDaData(suggestion);
    const patronymic = suggestion.patronymic || '';
    local.patronymic = patronymic && source.has(foldName(patronymic)) && isPatronymicToken(patronymic) ? toTitleCase(patronymic) : '';
    const givenBefore = local.name;
    const decision = genderDecision(local.surname, local.name, local.patronymic);
    local.genderKey = decision.key;
    local.name = expandGivenName(local.name, local.genderKey);
    local.name = cleanSingleLetterToken(local.name);
    local.surname = cleanSingleLetterToken(local.surname);
    local.patronymic = cleanSingleLetterToken(local.patronymic);
    if (!local.name && local.surname) {
      local.name = local.surname;
      local.surname = '';
    }
    local.gender = local.genderKey === 'female' ? 'Ж' : 'М';
    local.latin = false;
    local.isValid = !!(local.surname && local.surname.length >= 2 && local.name && local.name.length >= 2);
    local.guessed = false;
    local.genderSource = decision.source;
    local.givenBefore = givenBefore;
    const notes = rawNameNotes(rawName);
    if (local.patronymic && !local.surname) notes.push('отчество вместо фамилии');
    local.notes = notes.join(', ');
    local.service = 'DaData';
    local.dadataMode = mode;
    local.dadataQuery = query;
    local.dadataAnswer = answer;
    local.dadataResult = 'приняли';
    local.dadataWhy = '';
    local.geminiResult = 'не вызывали';
    return local;
  }

  function needsDaData(parsed) {
    return !!(parsed && parsed.guessed && !parsed.latin);
  }

  const dadataDwellTimers = {};

  function nameStillOnScreen(key) {
    return Array.from(document.querySelectorAll('[class*="styles_nameColumn__"]')).some((node) => {
      const raw = (node.dataset.originalName || node.textContent || '').trim();
      return nameCacheKey(raw) === key;
    });
  }

  function scheduleDaData(rawName) {
    const key = nameCacheKey(rawName);
    if (!key || dadataDwellTimers[key]) return;
    const delayMs = crmParsingRunning ? 20 : 400;
    dadataDwellTimers[key] = setTimeout(() => {
      delete dadataDwellTimers[key];
      if (!nameStillOnScreen(key)) {
        if (dadataCache[rawName] && dadataCache[rawName].pending) {
          rememberNameParse(rawName, applyFallback(rawName));
        }
        document.querySelectorAll('.kuper-pending-block').forEach(clearPendingBlock);
        requestProcessDOM();
        return;
      }
      chrome.runtime.sendMessage({ action: 'fetchDaData', name: rawName, key: dadataKey, secret: dadataSecret, mode: dadataMode }, (res) => {
        let parsed = applyFallback(rawName);
        const query = String(rawName || '').trim();
        const mode = dadataMode || 'free';
        if (chrome.runtime.lastError || !res || !res.success) {
          const err = (res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'нет ответа';
          parsed.dadataMode = mode;
          parsed.dadataQuery = query;
          parsed.dadataResult = /limit exceeded/i.test(err) ? 'лимит' : 'ошибка';
          parsed.dadataWhy = safeLogText(err);
        } else {
          let suggestion = null;
          if (dadataMode === 'pro' && Array.isArray(res.data) && res.data.length > 0) suggestion = res.data[0];
          else if (res.data && res.data.suggestions && res.data.suggestions.length > 0) suggestion = res.data.suggestions[0].data;
          if (suggestion && (suggestion.surname || suggestion.name)) parsed = acceptDaData(rawName, suggestion);
          else {
            parsed.dadataMode = mode;
            parsed.dadataQuery = query;
            parsed.dadataResult = 'ошибка';
            parsed.dadataWhy = 'пустой ответ';
          }
        }
        rememberNameParse(rawName, parsed);
        requestProcessDOM();
      });
    }, 400);
  }

  function blankNameTrace() {
    return {
      genderSource: 'по умолчанию мужской',
      givenBefore: '',
      notes: '',
      service: 'локально',
      dadataMode: '',
      dadataQuery: '',
      dadataAnswer: '',
      dadataResult: 'не вызывали',
      dadataWhy: '',
      geminiModel: '',
      geminiQuery: '',
      geminiAnswer: '',
      geminiResult: 'не вызывали'
    };
  }

  function safeLogText(value) {
    return String(value == null ? '' : value).replace(/key=[^&\s]+/gi, 'key=').replace(/Token\s+\S+/gi, 'Token').slice(0, 500);
  }

  function formatDaDataAnswer(suggestion) {
    if (!suggestion) return '';
    return [suggestion.surname || '', suggestion.name || '', suggestion.patronymic || '', suggestion.gender || ''].join(', ');
  }

  function dadataRejectWhy(suggestion, source) {
    const parts = [];
    const surname = foldName(suggestion.surname || '');
    const given = foldName(suggestion.name || '');
    if (surname && !source.has(surname)) parts.push('фамилии «' + (suggestion.surname || '') + '» нет в строке CRM');
    if (given && !source.has(given)) parts.push('имени «' + (suggestion.name || '') + '» нет в строке CRM');
    return parts.join('; ');
  }

  function geminiAnswerText(result) {
    if (!result) return '';
    return [
      'raw: ' + (result.raw || ''),
      'isValid: ' + !!result.isValid,
      'firstName: ' + (result.firstName || ''),
      'lastName: ' + (result.lastName || ''),
      'gender: ' + (result.gender || '')
    ].join('; ');
  }

  function rawNameNotes(rawName) {
    const notes = [];
    const tokens = nameTokens(rawName).filter((token) => !NAME_ROLE_TOKENS.has(foldName(token)));
    if (tokens.some((token) => /[A-Za-z]/.test(token))) notes.push('латиница');
    if (tokens.some((token) => NAME_PARTICLES.has(foldName(token)))) notes.push('оглы/кызы');
    if (stripPlaceholderTokens(tokens).length !== tokens.length) notes.push('заглушка');
    return notes;
  }

  function yesNoFlag(flag) {
    return flag ? 'да' : 'нет';
  }

  function blockByRawName(rawName) {
    const key = nameCacheKey(rawName);
    if (!key) return null;
    const node = Array.from(document.querySelectorAll('[class*="styles_nameColumn__"]')).find((item) => {
      const raw = (item.dataset.originalName || item.textContent || '').trim();
      return nameCacheKey(raw) === key;
    });
    return node ? node.closest('[class*="styles_rootItem__"]') : null;
  }

  function buildNameParseRow(rawName, identity, block) {
    const card = readCandidateCard(block || blockByRawName(rawName));
    const before = identity.givenBefore || '';
    const after = identity.name || '';
    const diminutive = before && foldName(before) !== foldName(after) ? (before + ' → ' + after) : '';
    return {
      id: nameCacheKey(rawName),
      at: formatProcessedAt(new Date()),
      crmDate: (card && card.date) || '',
      crmTime: (card && card.time) || '',
      crm: safeLogText(rawName),
      surname: identity.surname || '',
      name: identity.name || '',
      patronymic: identity.patronymic || '',
      gender: identity.gender === 'Ж' ? 'Ж' : 'М',
      genderSource: identity.genderSource || '',
      diminutive: diminutive,
      fullFio: yesNoFlag(!!identity.isValid),
      latin: yesNoFlag(!!identity.latin || nameHasLatin(rawName)),
      guessed: yesNoFlag(!!identity.guessed),
      note: safeLogText(identity.notes || ''),
      service: identity.service || 'локально',
      dadataMode: identity.dadataResult && identity.dadataResult !== 'не вызывали' ? (identity.dadataMode || '') : '',
      dadataQuery: safeLogText(identity.dadataQuery || ''),
      dadataAnswer: safeLogText(identity.dadataAnswer || ''),
      dadataResult: identity.dadataResult || 'не вызывали',
      dadataWhy: safeLogText(identity.dadataWhy || ''),
      geminiModel: identity.geminiModel || '',
      geminiQuery: safeLogText(identity.geminiQuery || ''),
      geminiAnswer: safeLogText(identity.geminiAnswer || ''),
      geminiResult: identity.geminiResult || 'не вызывали'
    };
  }

  function sameNameParse(prev, row) {
    const keys = ['crm', 'surname', 'name', 'patronymic', 'gender', 'genderSource', 'diminutive', 'fullFio', 'latin', 'guessed', 'note', 'service', 'dadataMode', 'dadataQuery', 'dadataAnswer', 'dadataResult', 'dadataWhy', 'geminiModel', 'geminiQuery', 'geminiAnswer', 'geminiResult'];
    return keys.every((key) => (prev[key] || '') === (row[key] || ''));
  }

  let nameParseLogChain = Promise.resolve();
  const NAME_PARSE_LOG_MAX = 4000;

  function noteNameParse(rawName, identity, block) {
    const key = nameCacheKey(rawName);
    if (!key || !identity || identity.pending) return;
    const row = buildNameParseRow(rawName, identity, block);
    nameParseLogChain = nameParseLogChain.then(() => new Promise((resolve) => {
      chrome.storage.local.get('nameParseLog', (res) => {
        let rows = Array.isArray(res.nameParseLog) ? res.nameParseLog.slice() : [];
        let prev = null;
        for (let i = 0; i < rows.length; i += 1) {
          if (rows[i] && rows[i].id === key) { prev = rows[i]; break; }
        }
        if (prev && sameNameParse(prev, row)) {
          let changed = false;
          if (!prev.crmDate && row.crmDate) { prev.crmDate = row.crmDate; changed = true; }
          if (!prev.crmTime && row.crmTime) { prev.crmTime = row.crmTime; changed = true; }
          if (!changed) { resolve(); return; }
          chrome.storage.local.set({ nameParseLog: rows }, () => resolve());
          return;
        }
        if (prev) {
          row.crmDate = row.crmDate || prev.crmDate || '';
          row.crmTime = row.crmTime || prev.crmTime || '';
          rows[rows.indexOf(prev)] = row;
        } else rows.push(row);
        if (rows.length > NAME_PARSE_LOG_MAX) rows = rows.slice(rows.length - NAME_PARSE_LOG_MAX);
        chrome.storage.local.set({ nameParseLog: rows }, () => {
          if (chrome.runtime.lastError && rows.length > 50) {
            chrome.storage.local.set({ nameParseLog: rows.slice(Math.floor(rows.length / 2)) }, () => resolve());
            return;
          }
          resolve();
        });
      });
    })).catch(() => {});
  }

  function rememberGeminiPrompt(meta) {
    const text = meta && meta.prompt ? String(meta.prompt) : '';
    if (!text) return;
    const model = meta.model || '';
    const temperature = meta.temperature == null ? '' : String(meta.temperature);
    chrome.storage.local.get('nameParsePrompts', (res) => {
      const list = Array.isArray(res.nameParsePrompts) ? res.nameParsePrompts.slice() : [];
      if (list.some((item) => item && item.text === text && item.model === model && String(item.temperature) === temperature)) return;
      list.push({
        at: formatProcessedAt(new Date()),
        model: model,
        temperature: temperature,
        text: text,
        sent: 'Массив имён кандидатов для обработки: JSON-массив строк ФИО из CRM'
      });
      chrome.storage.local.set({ nameParsePrompts: list.slice(-20) });
    });
  }

  // Локальный разбор ФИО: заглушки, отчество, оглы/кызы, латиница и уменьшительные.
  function applyFallback(rawName) {
    const empty = Object.assign({
      surname: '', name: '', patronymic: '', gender: 'М', isValid: false, genderKey: 'male', latin: false, guessed: false
    }, blankNameTrace());
    let tokens = nameTokens(rawName).filter((token) => !NAME_ROLE_TOKENS.has(foldName(token)) && !isJunkNameTokenCt(token));
    if (!tokens.length) return empty;
    if (tokens.some((token) => /[A-Za-z]/.test(token))) {
      empty.latin = true;
      empty.notes = 'латиница';
      return empty;
    }
    const notes = rawNameNotes(rawName);
    tokens = stripPlaceholderTokens(tokens).filter((token) => !NAME_PARTICLES.has(foldName(token)));
    if (!tokens.length) {
      empty.notes = notes.join(', ');
      return empty;
    }

    let patronymic = '';
    const patronymicIndex = tokens.findIndex(isPatronymicToken);
    if (patronymicIndex >= 0) {
      patronymic = tokens[patronymicIndex];
      tokens = tokens.filter((_, index) => index !== patronymicIndex);
    }

    let surname = '';
    let given = '';
    let guessed = false;
    if (tokens.length === 1) given = tokens[0];
    else if (tokens.length === 2) {
      const pair = assignNamePair(tokens[0], tokens[1]);
      surname = pair.sur;
      given = pair.nam;
      if (pair.pat) patronymic = pair.pat;
      guessed = !!pair.guessed;
    } else if (tokens.length > 2) {
      surname = tokens[0];
      given = tokens[1];
      guessed = true;
    }

    if (patronymic && !surname) notes.push('отчество вместо фамилии');
    const decision = genderDecision(surname, given, patronymic);
    const givenBefore = toTitleCase(given);
    given = cleanSingleLetterToken(expandGivenName(given, decision.key));
    surname = cleanSingleLetterToken(toTitleCase(surname));
    if (given && surname && foldName(given) === foldName(surname)) {
      surname = '';
    }
    patronymic = cleanSingleLetterToken(toTitleCase(patronymic));
    // Если одно из слов было одиночной буквой (например, "С Иван"), и оно попало в имя, а нормальное слово в фамилию — оставляем нормальное слово именем
    if (!given && surname) {
      given = surname;
      surname = '';
    }
    return Object.assign(blankNameTrace(), {
      surname: surname,
      name: given,
      patronymic: patronymic,
      gender: decision.key === 'female' ? 'Ж' : 'М',
      isValid: !!(surname && surname.length >= 2 && given && given.length >= 2),
      genderKey: decision.key,
      latin: false,
      guessed: guessed,
      genderSource: decision.source,
      givenBefore: givenBefore,
      notes: notes.join(', ')
    });
  }

  function processDOM() {
    refreshSheetCardStatuses(false);
    if (observer) observer.disconnect();

    // Имена, которые нужно отправить в Gemini AI одним пакетным запросом за этот проход
    const geminiBatchQueue = [];

    try {
      const blocks = document.querySelectorAll('[class*="styles_rootItem__"]');
      
      blocks.forEach(block => {
        const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
        if (!nameNode) return;

        const cityFingerprint = getCityFingerprint(block);
        const textFingerprint = getStageFingerprint(block);
        const combinedFingerprint = cityFingerprint + '|' + textFingerprint;

        const rawName = (nameNode.dataset.originalName || nameNode.textContent || '').trim();
        const roleCol = block.querySelector('[class*="styles_roleColumn__"]');
        const svgPaths = roleCol ? Array.from(roleCol.querySelectorAll('path')).map(p => p.getAttribute('d') || '') : [];

        let detectedRole = 'walker';
        for (const [rKey, sig] of Object.entries(ICON_SIGNATURES)) {
          const matched = svgPaths.some(p => Array.isArray(sig) ? sig.some(s => p.startsWith(s)) : p.startsWith(sig));
          if (matched) { detectedRole = rKey; break; }
        }

        // Собираем ВСЕ активные правила, подошедшие кандидату (а не только первое)
        let matchedRules = [];

        if (landingEnabled && cardMatchesTimeWindow(block, landingTimeWindow)) {
        for (const rule of cachedRules) {
          if (!rule.isActive || rule.autoPausedReason || limitReached(rule, landingSendCounts)) continue;
          
            const hits = matchSets(rule, block, cityFingerprint, detectedRole);
            if (hits.length) {
                const _pausedList = Array.isArray(rule.pausedCities) ? rule.pausedCities : [];
                const _nCityPass = String(hits[0].cityToPass || '').toLowerCase().replace(/ё/g, 'е').trim();
                const _nCityRaw = String(cityFingerprint || '').toLowerCase().replace(/ё/g, 'е').trim();
                const _cityPaused = _pausedList.some((pc) => {
                  const n = String((pc && (pc.norm || pc.city)) || '').toLowerCase().replace(/ё/g, 'е').trim();
                  return n && ((_nCityPass && n === _nCityPass) || (_nCityRaw && _nCityRaw.includes(n)));
                });
                if (!_cityPaused) {
                  matchedRules.push({ rule, hits, cityToPass: hits[0].cityToPass, useCarousel: hits[0].useCarousel, cityIndex: hits[0].cityIndex });
                }
            }
          }
        }

        // Независимая проверка фильтра "Таблицы" отключена (оставлена null для совместимости)
        let tableMatch = null;

        if (matchedRules.length === 0 && !tableMatch) { clearHighlight(block); clearTableOnlyBlock(block); clearPendingBlock(block); return; }

        const useGemini = geminiEnabled && geminiApiKey && geminiModel;
        let identity = null; // единый формат: { isValid, firstName, lastName, gender: 'male'|'female' } — от Gemini ИЛИ от DaData/локального гибрида

        if (useGemini) {
          // ===== ПУТЬ GEMINI AI: пакетная нормализация ФИО + проверка валидности и пола =====
          const cached = geminiCache[rawName];

          if (!cached) {
            geminiCache[rawName] = { pending: true };
            geminiBatchQueue.push(rawName);
            renderPendingBlock(block);
            return;
          }

          if (cached.pending) { renderPendingBlock(block); return; }
          identity = cached;

           } else {
          // ===== ПУТЬ DADATA + ЛОКАЛЬНЫЙ ГИБРИД: сначала DaData, а если отключена/недоступна/не ответила —
          // мгновенно доопределяем ФИО и пол локальным алгоритмом. Формат идентичности такой же, как у Gemini. =====
          if (!cachedIdentity(rawName)) {
             const local = applyFallback(rawName);
             if (crmParsingRunning || !dadataEnabled || !dadataKey || !needsDaData(local)) {
                 rememberNameParse(rawName, local, block);
             } else {
                 dadataCache[rawName] = { pending: true };
                 scheduleDaData(rawName);
                 renderPendingBlock(block);
                 return;
             }
          }

          const daCached = cachedIdentity(rawName);
          if (!daCached || daCached.pending) { renderPendingBlock(block); return; }
          identity = { isValid: daCached.isValid, firstName: daCached.name, lastName: daCached.surname, gender: daCached.genderKey, latin: !!daCached.latin };
        }

        clearPendingBlock(block);

        if (identity.latin || nameHasLatin(rawName)) {
          clearHighlight(block); clearTableOnlyBlock(block); clearPendingBlock(block);
          return;
        }

        const genderKey = identity.gender;

        // Очищаем одиночные буквы-инициалы: если в имени или фамилии 1 буква — она отрезается
        const cleanFirst = cleanSingleLetterToken(identity.firstName);
        const cleanLast = cleanSingleLetterToken(identity.lastName);
        identity.firstName = cleanFirst || cleanLast;
        identity.lastName = cleanFirst ? cleanLast : '';
        identity.isValid = !!(identity.firstName && identity.firstName.length >= 2 && identity.lastName && identity.lastName.length >= 2);

        // Если после отрезания одиночных букв вообще не осталось имени (кандидат из 1 буквы) — сразу отсеиваем
        if (!identity.firstName || identity.firstName.length < 2) {
          clearHighlight(block); clearTableOnlyBlock(block); clearPendingBlock(block);
          return;
        }

        // Проверка валидности ФИО индивидуально для каждого фильтра (по умолчанию strictNameCheck включён = true)
        const genderFilteredRules = matchedRules.filter(m => {
          const ruleStrictFio = (m.rule && m.rule.strictNameCheck !== undefined)
            ? m.rule.strictNameCheck !== false
            : true;
          if (ruleStrictFio && !identity.isValid) return false;
          if (!ruleStrictFio && (!identity.firstName || identity.firstName.length < 2)) return false;
          const hit = pickGenderHit(m.hits, genderKey);
          if (!hit) return false;
          m.cityToPass = hit.cityToPass;
          m.useCarousel = hit.useCarousel;
          m.cityIndex = hit.cityIndex;
          return true;
        });

        // Для "Таблицы" строгость ФИО и пол регулируются независимо своими настройками
        let finalTableMatch = null;
        if (tableMatch) {
          const hit = pickGenderHit(tableMatch.hits, genderKey);
          const nameOk = !identity.latin && (!tableSettings.strictNameCheck || identity.isValid);
          if (hit && nameOk) {
            finalTableMatch = { cityToPass: hit.cityToPass, useCarousel: hit.useCarousel, cityIndex: hit.cityIndex };
          }
        }

        if (genderFilteredRules.length === 0 && !finalTableMatch) {
          // Кандидат не прошёл проверку (невалидное ФИО или несовпавший пол) — просто убираем индикатор
          clearHighlight(block); clearTableOnlyBlock(block); clearPendingBlock(block);
          return;
        }

        matchedRules = genderFilteredRules;
        tableMatch = finalTableMatch;

        // Взаимные исключения фильтров (приоритет у Таблицы, затем сверху вниз по списку правил)
        const resolved = resolveFilterConflicts(matchedRules, tableMatch);
        matchedRules = resolved.matchedRules;
        tableMatch = resolved.tableMatch;
        if (matchedRules.length === 0 && !tableMatch) {
          clearHighlight(block); clearTableOnlyBlock(block); clearPendingBlock(block);
          return;
        }

        block.dataset.detectedRole = detectedRole;

        // ===== СЛУЧАЙ: подошёл ТОЛЬКО фильтр "Таблицы" (без "Лендинга") =====
        if (matchedRules.length === 0) {
          clearHighlight(block);
          renderTableOnlyBlock(block, rawName, tableMatch, combinedFingerprint);
          renderNameBadge(block, nameNode, identity.firstName, identity.lastName, genderKey);
          return;
        }

        // ===== СЛУЧАЙ: подошло хотя бы одно правило "Лендинга" =====
        clearTableOnlyBlock(block);

        const tableColor = (tableSettings && tableSettings.color) || '#4CAF50';
        const tableSig = tableMatch ? `TBL|${tableMatch.cityToPass}|${tableMatch.useCarousel}|${tableColor}` : 'TBL|none';
        const rulesSignature = matchedRules.map(m => `${m.rule.name}|${m.cityToPass}|${m.useCarousel}`).join(';;') + '::' + tableSig + '::btnv5';

        if (block.classList.contains('kuper-highlighted-block') && block.dataset.appliedRuleNames === rulesSignature && block.dataset.fingerprint === combinedFingerprint) return; 

        block.style.setProperty('position', 'relative', 'important'); 
        // overflow: hidden чтобы цветной индикатор идеально обрезался по радиусу карточки и не торчал
        block.style.setProperty('overflow', 'hidden', 'important');
        block.style.setProperty('border-radius', '8px', 'important');
        // Резервируем место под плашку ФИО и панель кнопок внизу карточки
        block.style.setProperty('padding-bottom', '64px', 'important');
        block.style.removeProperty('padding-top');
        block.style.removeProperty('background-color');
        block.classList.add('kuper-highlighted-block');
        block.dataset.ruleColor = matchedRules[0].rule.color; 
        block.dataset.appliedRuleNames = rulesSignature; 
        block.dataset.fingerprint = combinedFingerprint; 
        block.dataset.excludedRuleNames = '';
        block.dataset.hasTableMatch = tableMatch ? 'true' : 'false';
        block.dataset.detectedRole = detectedRole;
        if (tableMatch) block.dataset.tableCity = tableMatch.cityToPass || '';
        else delete block.dataset.tableCity;

        if (!nameNode.dataset.originalName) nameNode.dataset.originalName = nameNode.textContent.trim();
        nameNode.textContent = nameNode.dataset.originalName; nameNode.style.backgroundColor = 'transparent';
        nameNode.style.removeProperty('display'); nameNode.style.removeProperty('flex-direction');

        renderNameBadge(block, nameNode, identity.firstName, identity.lastName, identity.gender);

        blockMatchedRules.set(block, matchedRules);

        // Набор совпавших правил изменился — пересобираем кнопки и теги с нуля
        const oldContainer = block.querySelector('.kuper-rule-container');
        if (oldContainer) oldContainer.remove();

        const container = document.createElement('div'); 
        container.className = 'kuper-rule-container';

        // 1. Кнопка "Ссылка" — открывает сразу все подходящие (не исключённые серым) ссылки параллельно
        const linkBtn = document.createElement('button');
        linkBtn.type = 'button';
        const hasAnyLink = matchedRules.some(m => m.rule.link);
        linkBtn.innerHTML = CHAIN_ICON_SVG;
        
        if (hasAnyLink) {
          linkBtn.className = 'kuper-link-btn kuper-link-live';
          const runLinkClick = async (forcePrelim) => {
            const currentMatched = blockMatchedRules.get(block) || [];
            const excluded = getExcludedSet(block);
            const pool = currentMatched.filter(m => m.rule.link && !excluded.has(m.rule.name));
            if (forcePrelim) {
              enqueuePrelimBlocked(block, rawName, detectedRole, pickPrelimBlockedMatches(pool));
              return;
            }
            const openable = pickQueuedMatches(pool);
            await openLandingMatches(block, rawName, detectedRole, openable, false);

            if (block.dataset.hasTableMatch === 'true' && block.dataset.tableExport === 'true') {
              exportSheetFromCard(block, rawName, block.dataset.tableCity, block.querySelector('.kuper-sheet-btn'));
            }
          };
          linkBtn.onclick = (e) => {
            e.preventDefault(); e.stopPropagation();
            if (e.detail >= 2) {
              if (linkBtn._clickTimer) {
                clearTimeout(linkBtn._clickTimer);
                linkBtn._clickTimer = null;
              }
              runLinkClick(true);
              return;
            }
            if (linkBtn._clickTimer) clearTimeout(linkBtn._clickTimer);
            linkBtn._clickTimer = setTimeout(() => {
              linkBtn._clickTimer = null;
              if (!linkBtn.isConnected) return;
              runLinkClick(false);
            }, 400);
          };
        } else {
          linkBtn.className = 'kuper-link-btn kuper-link-live empty-link';
          linkBtn.onclick = (e) => {
            e.preventDefault();
            if (block.dataset.hasTableMatch === 'true' && block.dataset.tableExport === 'true') {
              exportSheetFromCard(block, rawName, block.dataset.tableCity, block.querySelector('.kuper-sheet-btn'));
            }
          };
        }

        // 2. Кнопка "В таблицу" (Вариант 1: ручная отправка кандидата в Google Таблицу по всем подошедшим фильтрам)
        const toTableBtn = document.createElement('button');
        toTableBtn.type = 'button';
        toTableBtn.className = 'kuper-auto-submit-btn active';
        toTableBtn.innerHTML = TO_TABLE_ICON_SVG;
        toTableBtn.title = 'Отправить кандидата в Базу данных';
        const cardPerson = collectPersonFromBlock(block, rawName);
        const normCardPhone = normSheetPhone(cardPerson.contactPhone || extractCardPhone(block.innerText || ''));
        if (cardPerson.contactPhone && tableSentKeys.has(cardPerson.contactPhone)) {
          markSheetSent(toTableBtn);
        } else if (normCardPhone && sheetKnownPhones.has(normCardPhone)) {
          toTableBtn.classList.remove('active');
          toTableBtn.classList.add('in-db');
          toTableBtn.title = 'Уже в Базе данных (нажмите, чтобы доотправить по новым фильтрам)';
        }
        toTableBtn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          exportSheetFromCard(block, rawName, '', toTableBtn);
        };

        // 3–4. Кнопки "Вниз" (следующий кандидат) и "Вверх" (предыдущий кандидат)
        const { nextBtn, prevBtn } = createNavButtons();

        container.appendChild(toTableBtn);
        container.appendChild(linkBtn); 
        container.appendChild(nextBtn); 
        container.appendChild(prevBtn);
        paintLandingLink(linkBtn, false);

        // Теги правил — после иконок. ЛКМ: открыть только эту ссылку без автоотправки. ПКМ: исключить из массового открытия.
        matchedRules.forEach(m => {
          const chip = document.createElement('div');
          chip.className = 'kuper-tag-chip';
          chip.dataset.ruleName = m.rule.name;
          chip.dataset.ruleId = m.rule.id || '';
          const chipLabel = document.createElement('span');
          chipLabel.className = 'kuper-chip-name';
          chip.appendChild(chipLabel);
          container.appendChild(chip);
        });

        block.appendChild(container);
        paintChipQueue(block);
        layoutFilterChips(block);

        applyZebraBackground(block);
      });

      // Если за этот проход набрались новые имена для Gemini AI — отправляем их ОДНИМ пакетным запросом
      if (geminiBatchQueue.length > 0 && geminiEnabled && geminiApiKey && geminiModel) {
        const uniqueNames = Array.from(new Set(geminiBatchQueue));
        chrome.runtime.sendMessage({ action: 'fetchGeminiBatch', apiKey: geminiApiKey, apiBase: geminiApiBase, model: geminiModel, names: uniqueNames }, (res) => {
          if (res && res.prompt) rememberGeminiPrompt(res);
          if (chrome.runtime.lastError || !res || !res.success || !Array.isArray(res.results)) {
            const err = safeLogText((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'нет ответа');
            uniqueNames.forEach(n => {
              geminiCache[n] = buildGeminiFallback(n, {
                geminiModel: geminiModel || '',
                geminiQuery: n,
                geminiAnswer: err,
                geminiResult: 'ошибка'
              });
            });
          } else {
            const byRaw = {};
            res.results.forEach(r => { if (r && typeof r.raw === 'string') byRaw[r.raw] = r; });
            uniqueNames.forEach(n => {
              const r = byRaw[n];
              if (r) {
                const genderKey = r.gender === 'F' ? 'female' : 'male';
                let firstName = cleanSingleLetterToken(r.firstName || '');
                let lastName = cleanSingleLetterToken(r.lastName || '');
                if (!firstName && lastName) { firstName = lastName; lastName = ''; }
                const validPair = !!(r.isValid && firstName.length >= 2 && lastName.length >= 2);
                geminiCache[n] = { isValid: validPair, firstName, lastName, gender: genderKey };
            scheduleSaveGeminiCache();
                dadataCache[n] = { surname: lastName, name: firstName, gender: genderKey === 'female' ? 'Ж' : 'М' };
                noteNameParse(n, Object.assign(blankNameTrace(), {
                  surname: lastName,
                  name: firstName,
                  patronymic: '',
                  gender: genderKey === 'female' ? 'Ж' : 'М',
                  genderKey: genderKey,
                  isValid: !!r.isValid,
                  latin: nameHasLatin(n),
                  guessed: false,
                  genderSource: 'Gemini',
                  notes: rawNameNotes(n).join(', '),
                  service: 'Gemini',
                  geminiModel: geminiModel || (res.model || ''),
                  geminiQuery: n,
                  geminiAnswer: geminiAnswerText(r),
                  geminiResult: 'приняли'
                }));
          } else {
                geminiCache[n] = buildGeminiFallback(n, {
                  geminiModel: geminiModel || '',
                  geminiQuery: n,
                  geminiAnswer: 'нет строки в ответе',
                  geminiResult: 'ошибка'
                });
              }
            });
          }
          requestProcessDOM();
        });
      }

      paintAllTableCounts();
      // Обновление состояния кнопок Навигации (Вверх/Вниз) — фон всегда белый, меняется только иконка/подсказка
      updateNavButtonsState();
    } finally { if (observer) observer.observe(document.body, { childList: true, subtree: true }); }
  }

  // Делегирование событий кликов интерфейса
  document.addEventListener('click', (e) => {
    // ЛКМ по тегу правила — открыть только эту ссылку, всегда без автоотправки
    const tagChip = e.target.closest('.kuper-tag-chip');
    if (tagChip) {
        e.stopPropagation(); e.preventDefault(); e.stopImmediatePropagation();
        const block = tagChip.closest('[class*="styles_rootItem__"]');
        if (!block) return;
        if (tagChip.classList.contains('limit-hit')) return;
        const ruleName = tagChip.dataset.ruleName;
        const ruleId = tagChip.dataset.ruleId || '';
        const match = (blockMatchedRules.get(block) || []).find(m => {
          if (!m.rule.link) return false;
          if (ruleId && m.rule.id) return m.rule.id === ruleId;
          return m.rule.name === ruleName;
        });
        if (!match) return;
        const nameNode = block.querySelector('[class*="styles_nameColumn__"]');
        const rawName = (nameNode && (nameNode.dataset.originalName || nameNode.textContent) || '').trim();
        const detectedRole = block.dataset.detectedRole || 'walker';
        openLandingMatches(block, rawName, detectedRole, [match], false);
        return;
    }

    const navBtn = e.target.closest('.kuper-next-btn') || e.target.closest('.kuper-prev-btn');
    if (!navBtn) return;
    
    e.stopPropagation(); e.preventDefault(); e.stopImmediatePropagation();
    const currentRow = navBtn.closest('[class*="styles_rootItem__"]');
    if (!currentRow) return;

    // Кандидаты навигации — карточки Лендинга и/или «Только Таблица» согласно текущему режиму (ПКМ по кнопкам «Ссылка»/«Таблица»)
    const navCards = Array.from(document.querySelectorAll('.kuper-highlighted-block, .kuper-table-only-block')).filter(isNavCandidate);
    const nextCard = navCards.find(c => c !== currentRow && (currentRow.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING));
    const prevCard = navCards.slice().reverse().find(c => c !== currentRow && (currentRow.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_PRECEDING));
    const isNext = navBtn.classList.contains('kuper-next-btn');
    
    // Функция плавного и точного скролла: карточка встает ровно под шапку с отступом 8px (как между карточками)
    function scrollToTargetCard(targetEl) {
      if (!targetEl) return;
      const stickyHeader = document.querySelector('[class*="styles_sticky__"]');
      const headerHeight = stickyHeader ? stickyHeader.getBoundingClientRect().height : 66;
      targetEl.style.scrollMarginTop = `${Math.round(headerHeight + 8)}px`;
      targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
    
    if (isNext) {
        if (nextCard) { 
            scrollToTargetCard(nextCard); 
        } else { 
            const allItems = Array.from(document.querySelectorAll('[class*="styles_rootItem__"]')); 
            if (allItems.length > 0) scrollToTargetCard(allItems[allItems.length - 1]); 
        }
    } else {
        if (prevCard) {
            scrollToTargetCard(prevCard); 
        } else {
            const allItems = Array.from(document.querySelectorAll('[class*="styles_rootItem__"]')); 
            if (allItems.length > 0) scrollToTargetCard(allItems[0]); 
        }
    }
  }, true);

  // ПКМ по кнопкам карточки
  document.addEventListener('contextmenu', (e) => {
    const navArrow = e.target.closest('.kuper-next-btn, .kuper-prev-btn');
    if (navArrow) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      queueNavRightClick();
      return;
    }
    // ПКМ по кнопке «В Базу данных» — не подменяем иконку старым обработчиком автоотправки
    const autoBtn = e.target.closest('.kuper-auto-submit-btn');
    if (autoBtn) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      return;
    }
    // ПКМ по «Таблице» — вкл/выкл выгрузку в таблицу (как автоотправка)
    const tableBtn = e.target.closest('.kuper-sheet-btn');
    if (tableBtn) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      const block = tableBtn.closest('[class*="styles_rootItem__"]');
      if (block) setTableExportState(block, tableBtn, block.dataset.tableExport !== 'true');
      return;
    }
    const landingBtn = e.target.closest('.kuper-link-btn:not(.kuper-sheet-btn)');
    if (landingBtn) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (landingBtn.classList.contains('kuper-link-queue')) {
        const block = landingBtn.closest('[class*="styles_rootItem__"]');
        if (block) cancelWaitingLanding(block);
      }
      return;
    }

    const queueMark = e.target.closest('.kuper-chip-mark.queue');
    if (queueMark) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      const block = queueMark.closest('[class*="styles_rootItem__"]');
      const chip = queueMark.closest('.kuper-tag-chip');
      if (block && chip) cancelQueuedFilter(block, chip.dataset.ruleName || '');
      return;
    }

    const tagChip = e.target.closest('.kuper-tag-chip');
    if (!tagChip) return;

    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const block = tagChip.closest('[class*="styles_rootItem__"]');
    if (!block) return;

    const ruleName = tagChip.dataset.ruleName;
    const excluded = getExcludedSet(block);
    if (excluded.has(ruleName)) excluded.delete(ruleName); else excluded.add(ruleName);
    setExcludedSet(block, excluded);
    tagChip.classList.toggle('excluded');
    paintChipQueue(block);
    applyZebraBackground(block);
  }, true);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes.landingSendCounts) {
        landingSendCounts = changes.landingSendCounts.newValue || {};
        refreshLimitChips();
        deactivateExhaustedRules();
      }
      if (changes.tableSendCount) {
        const wasExhausted = isTableLimitExhausted();
        tableSendCount = Number(changes.tableSendCount.newValue) || 0;
        document.querySelectorAll('.kuper-sheet-btn').forEach((btn) => {
          const card = btn.closest('[class*="styles_rootItem__"]');
          if (card) setTableExportState(card, btn, card.dataset.tableExport === 'true');
        });
        if (wasExhausted !== isTableLimitExhausted()) requestProcessDOM();
        paintAllTableCounts();
      }
      if (changes.landingTimeWindow) {
        const nextWindow = changes.landingTimeWindow.newValue;
        landingTimeWindow = nextWindow && nextWindow.date ? nextWindow : null;
        refreshSheetCardStatuses(true);
        requestProcessDOM();
      }
      const configChanged = changes.highlightRules || changes.tableSettings || changes.landingEnabled || changes.landingAutoSubmitEnabled || changes.dadataEnabled || changes.dadataMode || changes.dadataKey || changes.dadataSecret ||
                             changes.geminiEnabled || changes.geminiApiKey || changes.geminiApiBase || changes.geminiModel;
      const cacheBust = changes.geminiCacheBust;

      if (configChanged) {
        if (changes.highlightRules) cachedRules = changes.highlightRules.newValue || [];
        if (changes.tableSettings) {
          tableSettings = changes.tableSettings.newValue || { enabled: false, strictNameCheck: false, postUrl: '', sheetUrl: '', cities: [], texts: [], roles: [], genders: [], color: '#4CAF50' };
          if (!tableSettings.color) tableSettings.color = '#4CAF50';
        }
        landingEnabled = true;
        if (changes.landingAutoSubmitEnabled) landingAutoSubmitEnabled = changes.landingAutoSubmitEnabled.newValue === true;
        if (changes.dadataEnabled) dadataEnabled = changes.dadataEnabled.newValue;
        if (changes.dadataMode) dadataMode = changes.dadataMode.newValue || 'free';
        if (changes.dadataKey) dadataKey = changes.dadataKey.newValue || '';
        if (changes.dadataSecret) dadataSecret = changes.dadataSecret.newValue || '';
        if (changes.geminiEnabled) geminiEnabled = changes.geminiEnabled.newValue === true;
        if (changes.geminiApiKey) geminiApiKey = changes.geminiApiKey.newValue || '';
        if (changes.geminiApiBase) geminiApiBase = changes.geminiApiBase.newValue || '';
        if (changes.geminiModel) geminiModel = changes.geminiModel.newValue || '';
        
        dadataCache = {}; 
        Object.keys(nameParseStore).forEach((key) => { dadataCache[key] = nameParseStore[key]; });
        if (changes.geminiModel || changes.geminiApiKey || changes.geminiApiBase) {
          geminiCache = {};
          chrome.storage.local.remove('geminiNameCache');
        }
        document.querySelectorAll('.kuper-highlighted-block').forEach(b => clearHighlight(b));
        document.querySelectorAll('.kuper-table-only-block').forEach(b => clearTableOnlyBlock(b));
        document.querySelectorAll('.kuper-pending-block').forEach(b => clearPendingBlock(b));
        requestProcessDOM(); 
      } else if (cacheBust) {
        // Кнопка "Очистить кэш имён" во вкладке Сервисы — сбрасываем только кэш имён
        geminiCache = {};
        chrome.storage.local.remove('geminiNameCache');
        document.querySelectorAll('.kuper-highlighted-block').forEach(b => clearHighlight(b));
        document.querySelectorAll('.kuper-table-only-block').forEach(b => clearTableOnlyBlock(b));
        document.querySelectorAll('.kuper-pending-block').forEach(b => clearPendingBlock(b));
        requestProcessDOM(); 
      }
    }
  });

  window.addEventListener('pagehide', () => {
    if (window.top !== window) return;
    chrome.runtime.sendMessage({ action: 'setLandingQueueCount', count: 0 }, () => void chrome.runtime.lastError);
  });

  observer = new MutationObserver(() => requestProcessDOM());
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', () => {
    document.querySelectorAll('.kuper-highlighted-block').forEach(layoutFilterChips);
  });
  
  chrome.storage.local.get(['highlightRules', 'landingSendCounts', 'tableSendCount', 'tableSettings', 'landingEnabled', 'landingAutoSubmitEnabled', 'landingTimeWindow', 'dadataEnabled', 'dadataMode', 'dadataKey', 'dadataSecret', 'geminiEnabled', 'geminiApiKey', 'geminiApiBase', 'geminiModel', 'nameParseCache', 'geminiNameCache'], (result) => {
    if (result.geminiNameCache && typeof result.geminiNameCache === 'object') {
      Object.assign(geminiCache, result.geminiNameCache);
    }
    nameParseStore = result.nameParseCache && typeof result.nameParseCache === 'object' ? result.nameParseCache : {};
    Object.keys(nameParseStore).forEach((key) => { dadataCache[key] = nameParseStore[key]; });
    cachedRules = result.highlightRules || [];
    landingSendCounts = result.landingSendCounts || {};
    landingYellow = {};
    chrome.storage.local.set({ landingPrelim: {} });
    tableSendCount = Number(result.tableSendCount) || 0;
    tableSettings = result.tableSettings || { enabled: false, strictNameCheck: false, postUrl: '', sheetUrl: '', cities: [], texts: [], roles: [], genders: [], color: '#4CAF50' };
    if (!tableSettings.color) tableSettings.color = '#4CAF50';
    landingEnabled = true;
    landingTimeWindow = result.landingTimeWindow && result.landingTimeWindow.date ? result.landingTimeWindow : null;
    landingAutoSubmitEnabled = result.landingAutoSubmitEnabled === true;
    deactivateExhaustedRules();
    dadataEnabled = result.dadataEnabled !== false;
    dadataMode = result.dadataMode || 'free';
    dadataKey = result.dadataKey || '';
    dadataSecret = result.dadataSecret || '';
    geminiEnabled = result.geminiEnabled === true;
    geminiApiKey = result.geminiApiKey || '';
    geminiApiBase = result.geminiApiBase || '';
    geminiModel = result.geminiModel || '';
    publishLandingQueueCount();
    requestProcessDOM(); 
  });
}
