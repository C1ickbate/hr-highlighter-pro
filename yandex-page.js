// MAIN world: видит React fiber. Isolated content.js шлёт событие/postMessage.
(function () {
  if (window.__kuperYfPageHook) return;
  window.__kuperYfPageHook = true;

  function digits(el) {
    return ((el && el.value) || '').replace(/\D/g, '');
  }

  function fillDate(inputId, iso) {
    const el = document.getElementById(inputId);
    if (!el || !iso) return false;
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
    if (!key) return false;

    let pickerFn = null;
    let questionFn = null;
    let fallbackQuestionFn = null;
    let n = el[key];
    for (let i = 0; i < 30 && n; i++) {
      const p = n.memoizedProps || n.pendingProps || {};
      if (typeof p.onUpdate === 'function') {
        const src = Function.prototype.toString.call(p.onUpdate);
        if (src.indexOf('YYYY-MM-DD') !== -1) pickerFn = p.onUpdate;
        if (src.indexOf('clearAll') === -1 && src.indexOf('YYYY-MM-DD') === -1) {
          if (p.min || p.max || p.format || p.placeholder || p.name || p.id || typeof p.value === 'string' || src.indexOf('onChange') !== -1) {
            questionFn = p.onUpdate;
          } else if (!fallbackQuestionFn) {
            fallbackQuestionFn = p.onUpdate;
          }
        }
      }
      n = n.return;
    }
    if (!questionFn) questionFn = fallbackQuestionFn;

    const fake = { format: function () { return iso; }, toString: function () { return iso; } };
    // Маркет: стейт формы принимает ISO-строку. Лавка: DatePicker.format().
    if (questionFn) {
      try { questionFn(iso); } catch (e1) { /* noop */ }
    }
    if (digits(el).length < 8 && pickerFn) {
      try { pickerFn(fake); } catch (e2) { /* noop */ }
    }
    if (digits(el).length < 8 && questionFn) {
      try { questionFn(iso); } catch (e3) { /* noop */ }
    }
    return digits(el).length >= 8;
  }

  function onFill(d) {
    if (!d) return;
    fillDate(d.inputId, d.iso);
  }

  document.addEventListener('kuper-yf-fill-date', function (e) { onFill(e.detail || {}); });
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.type !== 'kuper-yf-fill-date') return;
    onFill(e.data);
  });
})();
