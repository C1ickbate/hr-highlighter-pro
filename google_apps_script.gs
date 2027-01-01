// =========================================================================
// СКРИПТ ДЛЯ GOOGLE ТАБЛИЦЫ (Расширения -> Apps Script) — Версия 8
// Подходит как для вашей основной таблицы, так и для таблиц партнёров.
// Вставьте этот код в редактор скриптов, нажмите Ctrl+S (Сохранить)
// и выберите: "Начать развертывание" -> "Новое развертывание"
// (или "Управление развертываниями" -> "Изменить" -> "Версия: Новая версия")
// Тип: Веб-приложение, Запуск от имени: От моего имени, Доступ: Все (Anyone).
// =========================================================================

const SHEET_HEADER = [
  'ФИО CRM',
  'Время CRM',
  'ФИО',
  'Пол',
  'Телефон',
  'Город',
  'Роль',
  'Фильтр',
  'Добавлен',
  'Статус',
  'Обновлён',
  'Комментарий'
];

function getMainColIndexes(headerRow) {
  const h1 = String((headerRow && headerRow[1]) || '').trim().toLowerCase();
  const h7 = String((headerRow && headerRow[7]) || '').trim().toLowerCase();
  const h8 = String((headerRow && headerRow[8]) || '').trim().toLowerCase();
  let commentIdx = 11;
  if (headerRow && headerRow.length) {
    for (let i = 0; i < headerRow.length; i++) {
      if (String(headerRow[i] || '').trim().toLowerCase().indexOf('комментар') !== -1) {
        commentIdx = i;
        break;
      }
    }
  }
  if (h1.indexOf('время') !== -1) {
    return { rawName: 0, crmTime: 1, cleanName: 2, gender: 3, phone: 4, city: 5, role: 6, filter: 7, added: 8, status: 9, updated: 10, comment: commentIdx, isNewOrder: true };
  }
  const isLegacy = h8 === 'фильтр' || h7.indexOf('добав') !== -1;
  if (isLegacy) {
    return { rawName: 0, cleanName: 1, gender: 2, phone: 3, city: 4, role: 5, crmTime: 6, added: 7, filter: 8, status: 9, updated: 10, comment: commentIdx, isNewOrder: false };
  }
  return { rawName: 0, cleanName: 1, gender: 2, phone: 3, city: 4, role: 5, crmTime: 6, filter: 7, added: 8, status: 9, updated: 10, comment: commentIdx, isNewOrder: false };
}

const PARTNER_SHEET_HEADER = [
  'Имя и Фамилия',
  'Номер телефона',
  'Роль',
  'Город'
];

const MONTHS_RU = {
  'января': '01', 'февраля': '02', 'марта': '03', 'апреля': '04',
  'мая': '05', 'июня': '06', 'июля': '07', 'августа': '08',
  'сентября': '09', 'октября': '10', 'ноября': '11', 'декабря': '12'
};

function normalizePhoneDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1);
  return d;
}

// Формат телефона для партнёрской таблицы — строго без плюса (например, 79991234567)
function formatPhoneNoPlus(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10) return '7' + d;
  if (d.length === 11 && d[0] === '8') return '7' + d.slice(1);
  return d;
}

function normalizeFioText(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
}

// Отрезает одиночные буквы-инициалы (например, "Иван С" -> "Иван")
function isServiceSheetName(name) {
  const n = String(name || '').trim().toLowerCase();
  return !n || n === 'лог' || n === '_log' || n === '_settings' || n.charAt(0) === '_';
}

function safeSheetText(val) {
  const s = String(val == null ? '' : val);
  return /^[=+\-@\t\r]/.test(s) ? ("'" + s) : s;
}

function sanitizeCleanFullName(nameStr) {
  const parts = String(nameStr || '')
    .replace(/[^a-zA-Zа-яА-ЯёЁ\s-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map(function(w) { return w.replace(/^-+|-+$/g, ''); })
    .filter(function(w) {
      const letters = w.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
      return letters.length >= 2;
    });
  return parts.join(' ');
}

function parseMinutes(timeStr) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const mn = Number(m[2]);
  if (h === 24 && mn === 0) return 1440;
  return h * 60 + mn;
}

// Приводит любую дату ("16.11.26", "16.11.2026", "2026-11-16", "16 ноября") к формату DD.MM.YYYY
function normalizeDateString(val) {
  if (val instanceof Date) {
    const dd = String(val.getDate()).padStart(2, '0');
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const yyyy = val.getFullYear();
    return dd + '.' + mm + '.' + yyyy;
  }
  const s = String(val == null ? '' : val).trim();
  if (!s) return '';

  let m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) {
    const dd = String(m[1]).padStart(2, '0');
    const mm = String(m[2]).padStart(2, '0');
    let yyyy = String(m[3]);
    if (yyyy.length === 2) yyyy = '20' + yyyy;
    return dd + '.' + mm + '.' + yyyy;
  }

  m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return m[3] + '.' + m[2] + '.' + m[1];
  }

  const lower = s.toLowerCase().replace(/ё/g, 'е');
  m = lower.match(/^(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?/);
  if (m && MONTHS_RU[m[2]]) {
    const dd = String(m[1]).padStart(2, '0');
    const mm = MONTHS_RU[m[2]];
    const yyyy = m[3] || String(new Date().getFullYear());
    return dd + '.' + mm + '.' + yyyy;
  }

  return '';
}

function toShortDateString(normDate) {
  const m = String(normDate || '').match(/^(\d{2})\.(\d{2})\.\d{2}(\d{2})$/);
  if (!m) return '';
  return m[1] + '.' + m[2] + '.' + m[3];
}

function formatCellDate(val) {
  const norm = normalizeDateString(val);
  if (norm) return norm;
  return String(val == null ? '' : val).trim();
}

function formatCellTime(val) {
  if (val instanceof Date) {
    const hh = String(val.getHours()).padStart(2, '0');
    const min = String(val.getMinutes()).padStart(2, '0');
    return hh + ':' + min;
  }
  return String(val == null ? '' : val).trim();
}

function splitCrmDateTimeCell(val) {
  if (val instanceof Date) {
    const dd = String(val.getDate()).padStart(2, '0');
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const yyyy = val.getFullYear();
    const hh = String(val.getHours()).padStart(2, '0');
    const min = String(val.getMinutes()).padStart(2, '0');
    return { date: dd + '.' + mm + '.' + yyyy, time: hh + ':' + min };
  }
  const s = String(val == null ? '' : val).trim();
  const d = normalizeDateString(s);
  const tm = s.match(/(\d{1,2}:\d{2})/);
  return { date: d, time: tm ? tm[1] : '' };
}

function extractItemDate(item) {
  const candidates = [item && item.crmDate, item && item.sheetDate, item && item.addedAt];
  for (let i = 0; i < candidates.length; i++) {
    const norm = normalizeDateString(candidates[i]);
    if (norm) return norm;
  }
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
}

function openSpreadsheetByUrlOrId(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (!s) return null;
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m && m[1]) {
    return SpreadsheetApp.openById(m[1]);
  }
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) {
    return SpreadsheetApp.openById(s);
  }
  if (s.indexOf('docs.google.com/spreadsheets') !== -1) {
    return SpreadsheetApp.openByUrl(s);
  }
  return null;
}

function getTargetSpreadsheet(payload) {
  if (payload && payload.sheetUrl) {
    try {
      const opened = openSpreadsheetByUrlOrId(payload.sheetUrl);
      if (opened) return opened;
    } catch (e) {}
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function isDefaultEmptySheet(sheet, expectedHeaderFirst) {
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  if (lastRow === 0) return true;
  if (lastRow === 1) {
    const lastCol = Math.max(1, sheet.getLastColumn());
    const firstRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const nonEmpty = firstRow.filter(function(c) { return String(c == null ? '' : c).trim() !== ''; });
    if (nonEmpty.length === 0) return true;
    const firstVal = String(firstRow[0] || '').trim();
    if (firstVal === SHEET_HEADER[0] || firstVal === 'ФИО из CRM' || (expectedHeaderFirst && firstVal === expectedHeaderFirst)) {
      return true;
    }
  }
  return false;
}

function findSheetByDate(ss, normDate) {
  if (!ss || !normDate) return null;
  let sheet = ss.getSheetByName(normDate);
  if (sheet) return sheet;
  const shortDate = toShortDateString(normDate);
  if (shortDate) {
    sheet = ss.getSheetByName(shortDate);
    if (sheet) return sheet;
  }
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const sName = String(sheets[i].getName() || '').trim();
    if (normalizeDateString(sName) === normDate) {
      return sheets[i];
    }
  }
  return null;
}

function applyMainSheetStyle(sheet, headerLen) {
  if (!sheet || headerLen !== SHEET_HEADER.length) return;
  try {
    sheet.setFrozenRows(1);
    const hdrRange = sheet.getRange(1, 1, 1, headerLen);
    hdrRange.setFontWeight('bold')
      .setBackground('#f1f5f9')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    if (!sheet.getFilter()) {
      hdrRange.createFilter();
    }
    const widths = [200, 135, 165, 48, 130, 135, 125, 175, 145, 125, 145, 240];
    for (let c = 0; c < widths.length; c++) {
      sheet.setColumnWidth(c + 1, widths[c]);
    }
    sheet.hideColumns(1, 2);
  } catch (e) {}
}

function formatMainSheetRows(sheet, startRow, numRows, knownHeaderRow) {
  if (!sheet || numRows <= 0) return;
  try {
    const hdr = knownHeaderRow || sheet.getRange(1, 1, 1, Math.max(10, sheet.getLastColumn())).getValues()[0];
    const cols = getMainColIndexes(hdr);
    const totalCols = SHEET_HEADER.length;
    const centerSet = cols.isNewOrder
      ? { 2: true, 4: true, 5: true, 9: true, 10: true, 11: true }
      : { 3: true, 4: true, 7: true, 9: true, 10: true, 11: true };
    const rowAlign = [];
    for (let c = 1; c <= totalCols; c++) {
      rowAlign.push(centerSet[c] ? 'center' : 'left');
    }
    const alignMatrix = [];
    for (let r = 0; r < numRows; r++) alignMatrix.push(rowAlign);
    const rng = sheet.getRange(startRow, 1, numRows, totalCols);
    rng.setVerticalAlignment('middle');
    rng.setHorizontalAlignments(alignMatrix);
  } catch (e) {}
}

function ensureHeaderOnSheet(sheet, headerArr) {
  const hdr = headerArr || SHEET_HEADER;
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(hdr);
    sheet.getRange(1, 1, 1, hdr.length).setFontWeight('bold');
    applyMainSheetStyle(sheet, hdr.length);
  } else {
    const firstCell = String(sheet.getRange(1, 1).getValue() || '').trim();
    const isMainHeader = (hdr === SHEET_HEADER) && (firstCell === hdr[0] || firstCell === 'ФИО из CRM');
    if (firstCell !== hdr[0] && !isMainHeader) {
      sheet.insertRowBefore(1);
      sheet.getRange(1, 1, 1, hdr.length).setValues([hdr]);
      sheet.getRange(1, 1, 1, hdr.length).setFontWeight('bold');
      applyMainSheetStyle(sheet, hdr.length);
    } else if (isMainHeader && sheet.getLastColumn() < SHEET_HEADER.length) {
      const col11 = sheet.getRange(1, 11);
      if (!String(col11.getValue() || '').trim()) {
        col11.setValue(SHEET_HEADER[10]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
        sheet.setColumnWidth(11, 145);
      }
      const col12 = sheet.getRange(1, 12);
      if (!String(col12.getValue() || '').trim()) {
        col12.setValue(SHEET_HEADER[11]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
        sheet.setColumnWidth(12, 240);
      }
    }
  }
}

// Автоматическое создание или переименование листа по дате (понимает и DD.MM.YYYY, и DD.MM.YY)
function ensureDateSheet(ss, dateStr, headerArr) {
  const hdr = headerArr || SHEET_HEADER;
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
  const normDate = normalizeDateString(dateStr) || todayStr;
  const safeName = String(normDate)
    .replace(/[\[\]\*\?\/\\:]/g, '.')
    .trim()
    .slice(0, 95) || todayStr;

  let sheet = findSheetByDate(ss, safeName);
  if (!sheet) {
    const allSheets = ss.getSheets();
    let reusable = null;
    for (let i = 0; i < allSheets.length; i++) {
      const s = allSheets[i];
      const sName = String(s.getName() || '').trim();
      if (/^(Лист\s*\d*|Sheet\s*\d*)$/i.test(sName) && isDefaultEmptySheet(s, hdr[0])) {
        reusable = s;
        break;
      }
    }
    if (!reusable && allSheets.length === 1 && isDefaultEmptySheet(allSheets[0], hdr[0])) {
      reusable = allSheets[0];
    }

    if (reusable) {
      reusable.setName(safeName);
      sheet = reusable;
    } else {
      sheet = ss.insertSheet(safeName);
    }
  }

  ensureHeaderOnSheet(sheet, hdr);
  return sheet;
}

// Цветовое кодирование ячеек статуса в основной таблице
function statusColors(statusText) {
  const s = String(statusText || '').trim().toLowerCase();
  if (s === 'отправлено') {
    return { bg: '#dcfce7', fg: '#166534' }; // Мягкий зелёный
  }
  if (s === 'дубль') {
    return { bg: '#fef9c3', fg: '#854d0e' }; // Мягкий жёлтый
  }
  if (s === 'нет города') {
    return { bg: '#ffedd5', fg: '#9a3412' }; // Мягкий янтарно-оранжевый
  }
  if (s.indexOf('пропущен') === 0 || s === 'без лендинга') {
    return { bg: '#f1f5f9', fg: '#475569' }; // Нейтральный серый
  }
  if (s.indexOf('ошибка') === 0) {
    return { bg: '#fee2e2', fg: '#991b1b' }; // Мягкий красный
  }
  return { bg: '#e0f2fe', fg: '#0369a1' }; // Ожидает — спокойный голубой
}

function applyStatusCellStyle(sheet, rowIndex, statusText, commentText) {
  const c = statusColors(statusText);
  const stVal = String(statusText || 'Ожидает');
  const updStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm:ss');
  const hasComment = commentText !== undefined && commentText !== null && String(commentText).trim() !== '';
  const commentVal = hasComment ? safeSheetText(String(commentText).trim()) : null;
  try {
    const hdrRow = sheet.getRange(1, 11, 1, 2).getValues()[0];
    if (!String(hdrRow[0] || '').trim()) {
      sheet.getRange(1, 11).setValue(SHEET_HEADER[10]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
      sheet.setColumnWidth(11, 145);
    }
    if (hasComment && !String(hdrRow[1] || '').trim()) {
      sheet.getRange(1, 12).setValue(SHEET_HEADER[11]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
      sheet.setColumnWidth(12, 240);
    }
    if (hasComment) {
      const rng = sheet.getRange(rowIndex, 10, 1, 3);
      sheet.getRange(rowIndex, 12).setNumberFormat('@');
      rng.setValues([[stVal, updStr, commentVal]]);
      rng.setVerticalAlignment('middle');
      rng.setHorizontalAlignments([['center', 'center', 'left']]);
      sheet.getRange(rowIndex, 11).setNumberFormat('@');
    } else {
      const rng = sheet.getRange(rowIndex, 10, 1, 2);
      rng.setValues([[stVal, updStr]]);
      rng.setVerticalAlignment('middle').setHorizontalAlignment('center');
      sheet.getRange(rowIndex, 11).setNumberFormat('@');
    }
    sheet.getRange(rowIndex, 10).setBackground(c.bg).setFontColor(c.fg).setFontWeight('bold');
  } catch (e) {
    const cell = sheet.getRange(rowIndex, 10);
    cell.setValue(stVal).setBackground(c.bg).setFontColor(c.fg).setFontWeight('bold');
  }
}

function applyBatchStatusColors(sheet, startRow, statuses) {
  if (!statuses || !statuses.length) return;
  const bgMatrix = [];
  const fgMatrix = [];
  const weightMatrix = [];
  for (let i = 0; i < statuses.length; i++) {
    const c = statusColors(statuses[i]);
    bgMatrix.push([c.bg]);
    fgMatrix.push([c.fg]);
    weightMatrix.push(['bold']);
  }
  const statusRange = sheet.getRange(startRow, 10, statuses.length, 1);
  statusRange.setBackgrounds(bgMatrix);
  statusRange.setFontColors(fgMatrix);
  statusRange.setFontWeights(weightMatrix);
  statusRange.setDataValidation(buildStatusValidation());
}

const STATUS_DROPDOWN_VALUES = [
  'Ожидает',
  'Отправлено',
  'Дубль',
  'Ошибка',
  'Пропущен'
];

function buildStatusValidation() {
  return SpreadsheetApp.newDataValidation()
    .requireValueInList(STATUS_DROPDOWN_VALUES, true)
    .setAllowInvalid(true)
    .build();
}

// Можно один раз запустить вручную из редактора Apps Script, чтобы добавить выпадающий список на все уже существующие листы
function applyStatusDropdownToAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;
  const rule = buildStatusValidation();
  ss.getSheets().forEach(function(sh) {
    if (isServiceSheetName(sh.getName())) return;
    const lastRow = sh.getLastRow();
    if (lastRow < 2) return;
    const hdr = sh.getRange(1, 1, 1, Math.max(10, sh.getLastColumn())).getValues()[0];
    const cols = getMainColIndexes(hdr);
    if (cols.status >= 0) {
      sh.getRange(2, cols.status + 1, lastRow - 1, 1).setDataValidation(rule);
    }
  });
}

// Автоматическая перекраска ячейки и отметка времени в «Обновлён» при ручном выборе статуса из выпадающего списка
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    const sheet = e.range.getSheet();
    if (!sheet) return;
    if (isServiceSheetName(sheet.getName())) return;
    const row = e.range.getRow();
    if (row < 2) return;
    const hdr = sheet.getRange(1, 1, 1, Math.max(10, sheet.getLastColumn())).getValues()[0];
    const cols = getMainColIndexes(hdr);
    if (e.range.getColumn() !== cols.status + 1) return;
    const newVal = String(e.range.getValue() || '').trim();
    if (!newVal) return;
    const c = statusColors(newVal);
    e.range.setBackground(c.bg).setFontColor(c.fg).setFontWeight('bold');
    if (cols.updated >= 0) {
      const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm:ss');
      sheet.getRange(row, cols.updated + 1).setValue(nowStr);
    }
  } catch (_) {}
}

function isDuplicateOnSheet(existingRows, item) {
  const phoneDigits = normalizePhoneDigits(item.phone);
  const cleanFio = normalizeFioText(item.cleanName);
  const rawFio = normalizeFioText(item.rawName);
  const itemDate = normalizeDateString(item.crmDate) || extractItemDate(item);
  const itemMin = parseMinutes(item.crmTime);
  const itemFilter = String(item.filterName || item.filter || 'Общий').trim() || 'Общий';

  const cols = getMainColIndexes(existingRows[0]);
  for (let i = 1; i < existingRows.length; i++) {
    const r = existingRows[i];
    const rRawFio = normalizeFioText(r[cols.rawName]);
    const rCleanFio = normalizeFioText(r[cols.cleanName]);
    const rPhone = normalizePhoneDigits(r[cols.phone]);
    const dt = splitCrmDateTimeCell(r[cols.crmTime]);
    const rDate = dt.date;
    const rMin = parseMinutes(dt.time);
    const rFilter = String(r[cols.filter] || 'Общий').trim() || 'Общий';

    if (rFilter !== itemFilter) continue;

    if (phoneDigits && rPhone && phoneDigits === rPhone) {
      return true;
    }

    const sameFio = (cleanFio && rCleanFio && cleanFio === rCleanFio) ||
                    (rawFio && rRawFio && rawFio === rRawFio);
    if (sameFio && (!itemDate || !rDate || itemDate === rDate)) {
      if (itemMin !== null && rMin !== null) {
        if (Math.abs(itemMin - rMin) <= 30) return true;
      } else {
        return true;
      }
    }
  }
  return false;
}

function updateMainSheetRowStatus(ss, upd) {
  if (!ss || !upd) return false;
  const targetSheetName = String(upd.sheetName || '').trim();
  let sheet = targetSheetName ? ss.getSheetByName(targetSheetName) : null;
  if (!sheet && targetSheetName) {
    sheet = findSheetByDate(ss, normalizeDateString(targetSheetName));
  }
  if (!sheet && upd.crmDate) {
    sheet = findSheetByDate(ss, normalizeDateString(upd.crmDate));
  }
  if (!sheet && upd.addedAt) {
    sheet = findSheetByDate(ss, normalizeDateString(upd.addedAt));
  }

  const rowIndex = Number(upd.rowIndex) || 0;
  const newStatus = String(upd.status || 'Отправлено');
  const phoneKey = normalizePhoneDigits(upd.phone);
  const filterKey = String(upd.filterName || '').trim();

  if (sheet && rowIndex >= 2 && rowIndex <= sheet.getLastRow()) {
    const hdrRow = sheet.getRange(1, 1, 1, Math.max(10, sheet.getLastColumn())).getValues()[0];
    const cols = getMainColIndexes(hdrRow);
    const rowVals = sheet.getRange(rowIndex, 1, 1, Math.max(10, sheet.getLastColumn())).getValues()[0];
    const rowPhone = normalizePhoneDigits(rowVals[cols.phone]);
    const rowFilter = String(rowVals[cols.filter] || '').trim();
    const phoneOk = !phoneKey || !rowPhone || rowPhone === phoneKey;
    const filterOk = !filterKey || !rowFilter || rowFilter === filterKey;
    if (phoneOk && filterOk) {
      applyStatusCellStyle(sheet, rowIndex, newStatus, upd.comment);
      return true;
    }
  }
  const searchSheets = sheet ? [sheet] : ss.getSheets();
  for (let s = 0; s < searchSheets.length; s++) {
    const sh = searchSheets[s];
    if (!sh || isServiceSheetName(sh.getName())) continue;
    const vals = sh.getDataRange().getValues();
    const cols = getMainColIndexes(vals[0]);
    for (let i = 1; i < vals.length; i++) {
      const rPhone = normalizePhoneDigits(vals[i][cols.phone]);
      const rFilter = String(vals[i][cols.filter] || '').trim();
      if (phoneKey && rPhone === phoneKey && (!filterKey || rFilter === filterKey)) {
        applyStatusCellStyle(sh, i + 1, newStatus, upd.comment);
        return true;
      }
    }
  }
  return false;
}

function batchUpdateMainSheetRows(ss, updates) {
  if (!ss || !Array.isArray(updates) || !updates.length) return 0;
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm:ss');
  const bySheet = {};
  const fallbackList = [];

  updates.forEach(function(upd) {
    if (!upd) return;
    const targetSheetName = String(upd.sheetName || '').trim();
    let sheet = targetSheetName ? ss.getSheetByName(targetSheetName) : null;
    if (!sheet && targetSheetName) sheet = findSheetByDate(ss, normalizeDateString(targetSheetName));
    if (!sheet && upd.crmDate) sheet = findSheetByDate(ss, normalizeDateString(upd.crmDate));
    if (!sheet && upd.addedAt) sheet = findSheetByDate(ss, normalizeDateString(upd.addedAt));
    if (!sheet) {
      fallbackList.push(upd);
      return;
    }
    const sKey = sheet.getName();
    if (!bySheet[sKey]) bySheet[sKey] = { sheet: sheet, items: [] };
    bySheet[sKey].items.push(upd);
  });

  let updatedCount = 0;

  Object.keys(bySheet).forEach(function(sKey) {
    const entry = bySheet[sKey];
    const sheet = entry.sheet;
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    const dataRowsCount = lastRow - 1;
    const vals = sheet.getDataRange().getValues();
    const cols = getMainColIndexes(vals[0]);
    const statusColIdx = cols.status;      // 0-based
    const updatedColIdx = cols.updated;    // 0-based or -1
    const filterColIdx = cols.filter;      // 0-based

    // Индекс "phone::filterName" -> последний индекс строки (0-based в массиве vals)
    const lookupIndex = {};
    for (let i = 1; i < vals.length; i++) {
      const rPhone = normalizePhoneDigits(vals[i][cols.phone]);
      const rFilter = String(vals[i][filterColIdx] || '').trim();
      if (rPhone) {
        lookupIndex[rPhone + '::' + rFilter] = i;
        if (!lookupIndex[rPhone + '::']) lookupIndex[rPhone + '::'] = i;
      }
    }

    const commentColIdx = cols.comment >= 0 ? cols.comment : 11;
    const matchedOps = [];
    let minArrIdx = vals.length;
    let maxArrIdx = -1;
    let hasAnyComment = false;

    entry.items.forEach(function(upd) {
      const newStatus = String(upd.status || 'Отправлено');
      const phoneKey = normalizePhoneDigits(upd.phone);
      const filterKey = String(upd.filterName || '').trim();
      const reqRowIdx = Number(upd.rowIndex) || 0; // 1-based

      let targetArrIdx = -1; // 0-based in vals (1..lastRow-1)
      if (reqRowIdx >= 2 && reqRowIdx <= vals.length) {
        const candRow = vals[reqRowIdx - 1];
        const rowPhone = normalizePhoneDigits(candRow[cols.phone]);
        const rowFilter = String(candRow[filterColIdx] || '').trim();
        const phoneOk = !phoneKey || !rowPhone || rowPhone === phoneKey;
        const filterOk = !filterKey || !rowFilter || rowFilter === filterKey;
        if (phoneOk && filterOk) targetArrIdx = reqRowIdx - 1;
      }
      if (targetArrIdx < 0 && phoneKey) {
        if (lookupIndex[phoneKey + '::' + filterKey] !== undefined) {
          targetArrIdx = lookupIndex[phoneKey + '::' + filterKey];
        } else if (!filterKey && lookupIndex[phoneKey + '::'] !== undefined) {
          targetArrIdx = lookupIndex[phoneKey + '::'];
        }
      }

      if (targetArrIdx >= 1 && targetArrIdx < vals.length) {
        const commentStr = (upd.comment !== undefined && upd.comment !== null) ? String(upd.comment).trim() : '';
        if (commentStr) hasAnyComment = true;
        matchedOps.push({ idx: targetArrIdx, status: newStatus, comment: commentStr });
        if (targetArrIdx < minArrIdx) minArrIdx = targetArrIdx;
        if (targetArrIdx > maxArrIdx) maxArrIdx = targetArrIdx;
        updatedCount += 1;
      } else {
        fallbackList.push(upd);
      }
    });

    if (matchedOps.length > 0 && minArrIdx <= maxArrIdx) {
      const spanStartRow = minArrIdx + 1; // 1-based
      const spanLen = maxArrIdx - minArrIdx + 1;
      const statusRange = sheet.getRange(spanStartRow, statusColIdx + 1, spanLen, 1);
      const stValues = [];
      for (let i = minArrIdx; i <= maxArrIdx; i++) stValues.push([vals[i][statusColIdx] != null ? vals[i][statusColIdx] : '']);
      const stBgs = statusRange.getBackgrounds();
      const stFgs = statusRange.getFontColors();
      const stWeights = statusRange.getFontWeights();

      let updRange = null;
      let updValues = null;
      if (updatedColIdx >= 0) {
        updRange = sheet.getRange(spanStartRow, updatedColIdx + 1, spanLen, 1);
        updValues = [];
        for (let i = minArrIdx; i <= maxArrIdx; i++) updValues.push([vals[i][updatedColIdx] != null ? vals[i][updatedColIdx] : '']);
      }

      let commentRange = null;
      let commentValues = null;
      if (hasAnyComment) {
        if (!String((vals[0] && vals[0][commentColIdx]) || '').trim()) {
          sheet.getRange(1, commentColIdx + 1).setValue(SHEET_HEADER[11]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
          sheet.setColumnWidth(commentColIdx + 1, 240);
        }
        commentRange = sheet.getRange(spanStartRow, commentColIdx + 1, spanLen, 1);
        commentValues = [];
        for (let i = minArrIdx; i <= maxArrIdx; i++) commentValues.push([vals[i][commentColIdx] != null ? vals[i][commentColIdx] : '']);
      }

      matchedOps.forEach(function(op) {
        const rel = op.idx - minArrIdx;
        const c = statusColors(op.status);
        stValues[rel][0] = op.status;
        stBgs[rel][0] = c.bg;
        stFgs[rel][0] = c.fg;
        stWeights[rel][0] = 'bold';
        if (updValues) updValues[rel][0] = nowStr;
        if (commentValues && op.comment) commentValues[rel][0] = safeSheetText(op.comment);
      });

      statusRange.setValues(stValues);
      statusRange.setBackgrounds(stBgs);
      statusRange.setFontColors(stFgs);
      statusRange.setFontWeights(stWeights);
      if (updRange && updValues) updRange.setValues(updValues);
      if (commentRange && commentValues) commentRange.setNumberFormat('@').setValues(commentValues);
    }
  });

  if (fallbackList.length > 0) {
    const remaining = fallbackList.slice();
    const allSheets = ss.getSheets();
    for (let s = 0; s < allSheets.length && remaining.length > 0; s++) {
      const sh = allSheets[s];
      if (!sh || isServiceSheetName(sh.getName()) || sh.getLastRow() < 2) continue;
      const vals = sh.getDataRange().getValues();
      if (!vals || vals.length < 2) continue;
      const cols = getMainColIndexes(vals[0]);
      const stIdx = cols.status >= 0 ? cols.status : 9;
      const updIdx = cols.updated >= 0 ? cols.updated : 10;
      const cmtIdx = cols.comment >= 0 ? cols.comment : 11;
      const fltIdx = cols.filter >= 0 ? cols.filter : 7;

      const idxMap = {};
      for (let i = 1; i < vals.length; i++) {
        const rp = normalizePhoneDigits(vals[i][cols.phone]);
        if (!rp) continue;
        const rf = String(vals[i][fltIdx] || '').trim();
        if (idxMap[rp + '::' + rf] === undefined) idxMap[rp + '::' + rf] = i;
        if (idxMap[rp + '::'] === undefined) idxMap[rp + '::'] = i;
      }

      const ops = [];
      let minIdx = Infinity;
      let maxIdx = -1;
      let anyCmt = false;
      for (let k = remaining.length - 1; k >= 0; k--) {
        const u = remaining[k];
        const pk = normalizePhoneDigits(u.phone);
        if (!pk) continue;
        const fk = String(u.filterName || '').trim();
        let hit = idxMap[pk + '::' + fk];
        if (hit === undefined && !fk) hit = idxMap[pk + '::'];
        if (hit !== undefined && hit >= 1) {
          const cmt = (u.comment !== undefined && u.comment !== null) ? String(u.comment).trim() : '';
          if (cmt) anyCmt = true;
          ops.push({ idx: hit, status: String(u.status || 'Отправлено'), comment: cmt });
          if (hit < minIdx) minIdx = hit;
          if (hit > maxIdx) maxIdx = hit;
          remaining.splice(k, 1);
          updatedCount += 1;
        }
      }

      if (ops.length > 0 && minIdx <= maxIdx) {
        const startR = minIdx + 1;
        const len = maxIdx - minIdx + 1;
        const stRange = sh.getRange(startR, stIdx + 1, len, 1);
        const stVals = [];
        for (let i = minIdx; i <= maxIdx; i++) stVals.push([vals[i][stIdx] != null ? vals[i][stIdx] : '']);
        const stBgs = stRange.getBackgrounds();
        const stFgs = stRange.getFontColors();
        const stWts = stRange.getFontWeights();

        const updRange = sh.getRange(startR, updIdx + 1, len, 1);
        const updVals = [];
        for (let i = minIdx; i <= maxIdx; i++) updVals.push([vals[i][updIdx] != null ? vals[i][updIdx] : '']);

        let cmtRange = null;
        let cmtVals = null;
        if (anyCmt) {
          if (!String((vals[0] && vals[0][cmtIdx]) || '').trim()) {
            sh.getRange(1, cmtIdx + 1).setValue(SHEET_HEADER[11]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('center').setVerticalAlignment('middle');
            sh.setColumnWidth(cmtIdx + 1, 240);
          }
          cmtRange = sh.getRange(startR, cmtIdx + 1, len, 1);
          cmtVals = [];
          for (let i = minIdx; i <= maxIdx; i++) cmtVals.push([vals[i][cmtIdx] != null ? vals[i][cmtIdx] : '']);
        }

        ops.forEach(function(op) {
          const rel = op.idx - minIdx;
          const c = statusColors(op.status);
          stVals[rel][0] = op.status;
          stBgs[rel][0] = c.bg;
          stFgs[rel][0] = c.fg;
          stWts[rel][0] = 'bold';
          updVals[rel][0] = nowStr;
          if (cmtVals && op.comment) cmtVals[rel][0] = safeSheetText(op.comment);
        });

        stRange.setValues(stVals);
        stRange.setBackgrounds(stBgs);
        stRange.setFontColors(stFgs);
        stRange.setFontWeights(stWts);
        updRange.setValues(updVals);
        if (cmtRange && cmtVals) cmtRange.setNumberFormat('@').setValues(cmtVals);
      }
    }
  }
  return updatedCount;
}

const GAS_SCRIPT_VERSION = '8.0.2';

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    success: true,
    scriptVersion: GAS_SCRIPT_VERSION,
    message: 'Google Apps Script (v' + GAS_SCRIPT_VERSION + ') активен и готов к работе'
  })).setMimeType(ContentService.MimeType.JSON);
}

function parseNormDateUtc(normDateStr) {
  const m = String(normDateStr || '').trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

function doPost(e) {
  let lock = null;
  let lockAcquired = false;
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = payload.action || 'appendRows';
    const isReadOnly = (action === 'healthCheck' || action === 'fetchQueue' || action === 'fetchDailyCounts' || action === 'fetchCardStatuses' || action === 'fetchCalendarDates' || action === 'loadBackup' || action === 'listBackups');
    if (!isReadOnly) {
      lock = LockService.getScriptLock();
      lock.waitLock(25000);
      lockAcquired = true;
    }

    // 4. Мгновенная пакетная (или одиночная) отправка кандидатов в таблицу партнёра
    //    Лист у партнёра всегда называется СЕГОДНЯШНЕЙ фактической датой (DD.MM.YYYY).
    //    Шапка: Имя и фамилия | Телефон | Город. Телефон — строго без плюса.
    //    Дубли проверяются только сегодняшним днём (на сегодняшнем листе партнёра).
    if (action === 'healthCheck') {
      const mainUrl = String(payload.sheetUrl || '').trim();
      let mainOk = false;
      let mainErr = '';
      if (!mainUrl) {
        mainErr = 'Ссылка не указана';
      } else {
        try {
          const ssMain = openSpreadsheetByUrlOrId(mainUrl);
          if (ssMain) {
            ssMain.getName();
            mainOk = true;
          } else {
            mainErr = 'Не удалось открыть';
          }
        } catch (errMain) {
          mainErr = 'Нет доступа к таблице';
        }
      }

      const rawPartners = Array.isArray(payload.partnerUrls) ? payload.partnerUrls : [];
      const seenUrls = {};
      let partnersTotal = 0;
      let partnersOk = 0;
      const partnerErrors = [];
      for (let i = 0; i < rawPartners.length; i++) {
        const entry = rawPartners[i] || {};
        const pUrl = String(entry.url || '').trim();
        const pName = String(entry.name || 'Фильтр').trim();
        if (!pUrl) {
          partnersTotal += 1;
          partnerErrors.push(pName + ': нет ссылки');
          continue;
        }
        if (seenUrls[pUrl] !== undefined) {
          partnersTotal += 1;
          if (seenUrls[pUrl]) partnersOk += 1;
          else partnerErrors.push(pName + ': нет доступа');
          continue;
        }
        partnersTotal += 1;
        try {
          const pss = openSpreadsheetByUrlOrId(pUrl);
          if (pss) {
            pss.getName();
            seenUrls[pUrl] = true;
            partnersOk += 1;
          } else {
            seenUrls[pUrl] = false;
            partnerErrors.push(pName + ': не открылась');
          }
        } catch (pErr) {
          seenUrls[pUrl] = false;
          partnerErrors.push(pName + ': нет доступа');
        }
      }

      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        scriptVersion: GAS_SCRIPT_VERSION,
        mainOk: mainOk,
        mainErr: mainErr,
        partnersTotal: partnersTotal,
        partnersOk: partnersOk,
        partnerErrors: partnerErrors.slice(0, 5)
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'appendPartnerBatch' || action === 'appendPartnerRow') {
      const partnerUrl = String(payload.partnerSheetUrl || payload.targetSheetUrl || '').trim();
      let partnerSS = null;
      if (partnerUrl && partnerUrl.indexOf('docs.google.com/spreadsheets') !== -1) {
        try {
          partnerSS = openSpreadsheetByUrlOrId(partnerUrl);
        } catch (openErr) {
          return ContentService.createTextOutput(JSON.stringify({
            success: false,
            error: 'Нет доступа к таблице партнёра: ' + openErr.toString()
          })).setMimeType(ContentService.MimeType.JSON);
        }
      }
      if (!partnerSS) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: 'Не указана или не открывается таблица партнёра (проверьте ссылку и права доступа)'
        })).setMimeType(ContentService.MimeType.JSON);
      }

      const todayActual = normalizeDateString(payload.clientToday) || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
      const partnerSheet = ensureDateSheet(partnerSS, todayActual, PARTNER_SHEET_HEADER);
      const existingData = partnerSheet.getDataRange().getValues();
      const existingPhonesToday = {};

      for (let i = 1; i < existingData.length; i++) {
        const row = existingData[i];
        const p2 = normalizePhoneDigits(row[1]);
        const p1 = normalizePhoneDigits(row[0]);
        if (p2) existingPhonesToday[p2] = true;
        if (p1 && p1.length === 10) existingPhonesToday[p1] = true;
      }

      const rawItems = Array.isArray(payload.items) ? payload.items : (payload.item ? [payload.item] : []);
      const maxToAdd = (payload.maxToAdd != null && Number(payload.maxToAdd) > 0)
        ? Number(payload.maxToAdd)
        : Infinity;

      const rowsToInsert = [];
      const results = [];
      let addedCount = 0;
      let duplicateCount = 0;

      for (let idx = 0; idx < rawItems.length; idx++) {
        const it = rawItems[idx] || {};
        if (addedCount >= maxToAdd) {
          results.push({ index: idx, status: 'limit', rowIndex: it.rowIndex, sheetName: it.sheetName });
          continue;
        }

        const pDigits = normalizePhoneDigits(it.phone);
        if (pDigits && existingPhonesToday[pDigits]) {
          duplicateCount++;
          results.push({ index: idx, status: 'skip', rowIndex: it.rowIndex, sheetName: it.sheetName });
          continue;
        }

        const cleanFullName = sanitizeCleanFullName(it.cleanName || it.fullName || it.rawName || '');
        if (!cleanFullName) {
          results.push({ index: idx, status: 'fail', rowIndex: it.rowIndex, sheetName: it.sheetName });
          continue;
        }

        const phoneNoPlus = formatPhoneNoPlus(it.phone);
        const roleStr = String(it.role || '').trim();
        const cityStr = String(it.city || '').trim();

        if (pDigits) existingPhonesToday[pDigits] = true;
        rowsToInsert.push([safeSheetText(cleanFullName), phoneNoPlus, safeSheetText(roleStr), safeSheetText(cityStr)]);
        addedCount++;
        results.push({ index: idx, status: 'ok', rowIndex: it.rowIndex, sheetName: it.sheetName });
      }

      if (rowsToInsert.length > 0) {
        const startRow = partnerSheet.getLastRow() + 1;
        partnerSheet.getRange(startRow, 1, rowsToInsert.length, 4).setNumberFormat('@');
        partnerSheet.getRange(startRow, 1, rowsToInsert.length, 4).setValues(rowsToInsert);
      }

      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        added: addedCount,
        duplicates: duplicateCount,
        sheetName: partnerSheet.getName(),
        results: results
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const ss = getTargetSpreadsheet(payload);
    if (!ss) {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: 'Не удалось открыть вашу основную таблицу. Проверьте ссылку на таблицу.'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 1. Запись спарсенных или одиночных кандидатов в вашу основную таблицу (разделение листов по дате CRM)
    if (action === 'appendRows' || !payload.action) {
      const items = Array.isArray(payload.rows) ? payload.rows : [payload];
      let added = 0;
      let skipped = 0;

      const byDate = {};
      items.forEach(function(item) {
        if (!item || (!item.rawName && !item.cleanName && !item.fullName && !item.phone)) return;
        const dateKey = extractItemDate(item);
        if (!byDate[dateKey]) byDate[dateKey] = [];
        byDate[dateKey].push(item);
      });

      // Опорная дата для окна 7 дней — максимальная из сегодняшней даты и дат в текущей пачке
      const todayNorm = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
      let refUtc = parseNormDateUtc(todayNorm) || Date.now();
      const targetDateNormSet = {};
      Object.keys(byDate).forEach(function(dk) {
        const normDk = normalizeDateString(dk) || dk;
        targetDateNormSet[normDk] = true;
        const u = parseNormDateUtc(normDk);
        if (u && u > refUtc) refUtc = u;
      });
      const cutoffUtc = refUtc - 7 * 86400000;

      // Быстрый индекс дублей (Телефон + Фильтр) только за последние 7 дней (+ целевые листы)
      const globalPhoneFilterSeen = {};
      const sheetRowsCache = {};
      ss.getSheets().forEach(function(sh) {
        const shName = String(sh.getName() || '').trim();
        if (isServiceSheetName(shName)) return;
        const lr = sh.getLastRow();
        if (lr < 2) return;

        const shDateNorm = normalizeDateString(shName);
        const isTargetSheet = !!(shDateNorm && targetDateNormSet[shDateNorm]);
        if (!isTargetSheet && shDateNorm) {
          const shUtc = parseNormDateUtc(shDateNorm);
          if (shUtc !== null && shUtc < cutoffUtc) return; // Старше 7 дней — пропускаем без чтения
        }

        if (isTargetSheet) {
          const lc = Math.max(10, sh.getLastColumn());
          const vals = sh.getRange(1, 1, lr, lc).getValues();
          sheetRowsCache[shName] = vals;
          const cols = getMainColIndexes(vals[0]);
          const phoneIdx = cols.phone;
          const filterIdx = cols.filter;
          for (let i = 1; i < vals.length; i++) {
            const pDig = normalizePhoneDigits(vals[i][phoneIdx]);
            const fStr = String(vals[i][filterIdx] || 'Общий').trim() || 'Общий';
            if (pDig) globalPhoneFilterSeen[pDig + '::' + fStr] = true;
          }
        } else {
          // На прошлых листах (в пределах 7 дней) читаем только узкий блок колонок от Телефона до Фильтра
          const lc = Math.max(10, sh.getLastColumn());
          const hdrRow = sh.getRange(1, 1, 1, lc).getValues()[0];
          const cols = getMainColIndexes(hdrRow);
          const minColIdx = Math.min(cols.phone, cols.filter);
          const maxColIdx = Math.max(cols.phone, cols.filter);
          const spanCols = maxColIdx - minColIdx + 1;
          const subVals = sh.getRange(2, minColIdx + 1, lr - 1, spanCols).getValues();
          const pOff = cols.phone - minColIdx;
          const fOff = cols.filter - minColIdx;
          for (let i = 0; i < subVals.length; i++) {
            const pDig = normalizePhoneDigits(subVals[i][pOff]);
            const fStr = String(subVals[i][fOff] || 'Общий').trim() || 'Общий';
            if (pDig) globalPhoneFilterSeen[pDig + '::' + fStr] = true;
          }
        }
      });

      Object.keys(byDate).forEach(function(dateKey) {
        const sheet = ensureDateSheet(ss, dateKey, SHEET_HEADER);
        const shName = String(sheet.getName() || '').trim();
        const existingRows = sheetRowsCache[shName] || sheet.getDataRange().getValues();
        const toInsert = [];
        const insertedStatuses = [];
        const insertedRichLinks = [];

        byDate[dateKey].forEach(function(item) {
          const fName = String(item.filterName || item.filter || 'Общий').trim() || 'Общий';
          const pDigItem = normalizePhoneDigits(item.phone);
          if ((pDigItem && globalPhoneFilterSeen[pDigItem + '::' + fName]) || isDuplicateOnSheet(existingRows, item)) {
            skipped++;
            return;
          }
          if (pDigItem) globalPhoneFilterSeen[pDigItem + '::' + fName] = true;
          const crmDateNorm = normalizeDateString(item.crmDate) || dateKey;
          const crmTimeStr = String(item.crmTime || '').trim();
          const crmDateTimeStr = (crmDateNorm + (crmTimeStr ? ' ' + crmTimeStr : '')).trim();
          const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm:ss');
          const statusVal = String(item.status || 'Ожидает');
          const cleanFioVal = sanitizeCleanFullName(item.cleanName || item.fullName || '') || String(item.cleanName || item.fullName || '');
          const cols = getMainColIndexes(existingRows[0]);
          const addedVal = String(item.addedAt || nowStr);
          let filterHref = '';
          const rawLandingUrl = String(item.landingUrl || '').trim();
          if (rawLandingUrl && /^https?:\/\//i.test(rawLandingUrl) && rawLandingUrl.indexOf('docs.google.com/spreadsheets') === -1) {
            try {
              const baseUrl = rawLandingUrl.split('#')[0];
              const fillPayload = JSON.stringify({
                n: cleanFioVal || String(item.rawName || item.fullName || ''),
                g: String(item.gender || ''),
                p: String(item.phone || ''),
                c: String(item.city || ''),
                r: String(item.role || ''),
                f: fName,
                s: dateKey
              });
              const b64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(fillPayload, 'UTF-8').getBytes());
              filterHref = baseUrl + '#hr_fill=' + b64;
            } catch (eLink) {
              filterHref = '';
            }
          }
          const buildRowWithFilter = (fVal) => cols.isNewOrder
            ? [
                String(item.rawName || item.fullName || ''),
                crmDateTimeStr,
                cleanFioVal,
                String(item.gender || ''),
                String(item.phone || ''),
                String(item.city || ''),
                String(item.role || ''),
                fVal,
                addedVal,
                statusVal,
                '',
                String(item.comment || '')
              ]
            : (cols.filter === 8
              ? [
                  String(item.rawName || item.fullName || ''),
                  cleanFioVal,
                  String(item.gender || ''),
                  String(item.phone || ''),
                  String(item.city || ''),
                  String(item.role || ''),
                  crmDateTimeStr,
                  addedVal,
                  fVal,
                  statusVal,
                  '',
                  String(item.comment || '')
                ]
              : [
                  safeSheetText(item.rawName || item.fullName || ''),
                  safeSheetText(cleanFioVal),
                  safeSheetText(item.gender || ''),
                  String(item.phone || ''),
                  safeSheetText(item.city || ''),
                  safeSheetText(item.role || ''),
                  crmDateTimeStr,
                  safeSheetText(fVal),
                  addedVal,
                  statusVal,
                  '',
                  safeSheetText(item.comment || '')
                ]);
          existingRows.push(buildRowWithFilter(fName));
          toInsert.push(buildRowWithFilter(fName));
          insertedRichLinks.push({ text: fName, href: filterHref });
          insertedStatuses.push(statusVal);
          added++;
        });

        if (toInsert.length > 0) {
          const startRow = sheet.getLastRow() + 1;
          const range = sheet.getRange(startRow, 1, toInsert.length, SHEET_HEADER.length);
          const colsHdr = getMainColIndexes(existingRows[0]);
          const rowFmt = ['@', '@', '@', '@', '@', '@', '@', '@', '@', '@', '@', '@'];
          const fmtMatrix = [];
          for (let r = 0; r < toInsert.length; r++) fmtMatrix.push(rowFmt);
          range.setNumberFormats(fmtMatrix);
          range.setValues(toInsert);
          if (colsHdr && colsHdr.filter >= 0 && insertedRichLinks.some(x => !!x.href)) {
            const richMatrix = insertedRichLinks.map(x => {
              const b = SpreadsheetApp.newRichTextValue().setText(x.text || '');
              if (x.href) b.setLinkUrl(x.href);
              return [b.build()];
            });
            sheet.getRange(startRow, colsHdr.filter + 1, toInsert.length, 1).setRichTextValues(richMatrix);
          }
          formatMainSheetRows(sheet, startRow, toInsert.length, existingRows[0]);
          applyBatchStatusColors(sheet, startRow, insertedStatuses);
        }
      });

      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        added: added,
        skipped: skipped
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 2. Получение очереди кандидатов за выбранную дату и интервал времени (понимает и DD.MM.YY, и DD.MM.YYYY)
    if (action === 'fetchQueue') {
      const targetDate = normalizeDateString(payload.date) || String(payload.date || '').trim();
      const targetShort = toShortDateString(targetDate);
      const minFrom = parseMinutes(payload.timeFrom);
      const minTo = parseMinutes(payload.timeTo);
      const hasTimeFilter = (minFrom !== null || minTo !== null);
      const lowMin = minFrom !== null ? minFrom : 0;
      const highMin = minTo !== null ? minTo : 1440;
      const minBound = Math.min(lowMin, highMin);
      const maxBound = Math.max(lowMin, highMin);

      const exactSheet = targetDate ? findSheetByDate(ss, targetDate) : null;
      const sheets = exactSheet ? [exactSheet] : (targetDate ? [] : ss.getSheets());
      const queue = [];

      sheets.forEach(function(sheet) {
        const sheetName = String(sheet.getName() || '').trim();
        const lowName = sheetName.toLowerCase();
        if (lowName === 'лог' || lowName === '_settings' || lowName === '_log') return;
        const sheetDateNorm = normalizeDateString(sheetName);
        if (targetDate && sheetDateNorm && sheetDateNorm !== targetDate) return;
        const isTargetDateSheet = targetDate && (
          sheetName === targetDate ||
          sheetDateNorm === targetDate ||
          (targetShort && sheetName === targetShort)
        );
        const values = sheet.getDataRange().getValues();
        if (!values || values.length < 2) return;
        const cols = getMainColIndexes(values[0]);

        for (let i = 1; i < values.length; i++) {
          const r = values[i];
          if (!r[cols.rawName] && !r[cols.cleanName] && !r[cols.phone]) continue;

          const rawStatus = r[cols.status];
          const statusStr = rawStatus ? String(rawStatus).trim().toLowerCase() : '';
          if (
            statusStr === 'отправлено' ||
            statusStr === 'дубль' ||
            statusStr === 'без лендинга' ||
            statusStr.indexOf('пропущен') === 0
          ) {
            continue;
          }

          const crmRaw = r[cols.crmTime];
          const addedRaw = r[cols.added];
          let crmDateStr = '';
          let crmTimeStr = '';
          if (isTargetDateSheet) {
            crmDateStr = sheetDateNorm || targetDate;
            crmTimeStr = (hasTimeFilter || crmRaw instanceof Date) ? splitCrmDateTimeCell(crmRaw).time : (crmRaw ? String(crmRaw).trim() : '');
            if (crmTimeStr.length > 5) {
              const mT = crmTimeStr.match(/(\d{1,2}:\d{2})/);
              crmTimeStr = mT ? mT[1] : '';
            }
          } else {
            const dt = splitCrmDateTimeCell(crmRaw);
            crmDateStr = dt.date;
            crmTimeStr = dt.time;
            if (targetDate) {
              const addedAtStr = formatCellDate(addedRaw);
              const matchesDate = crmDateStr === targetDate ||
                                  addedAtStr === targetDate ||
                                  (targetShort && (String(crmRaw || '').indexOf(targetShort) === 0 || String(addedRaw || '').indexOf(targetShort) === 0)) ||
                                  String(crmRaw || '').indexOf(targetDate) === 0 ||
                                  String(addedRaw || '').indexOf(targetDate) === 0;
              if (!matchesDate) continue;
            }
          }

          if (hasTimeFilter) {
            const rowMin = parseMinutes(crmTimeStr);
            if (rowMin !== null && (rowMin < minBound || rowMin > maxBound)) {
              continue;
            }
          }

          const filterName = String(r[cols.filter] || '').trim() || 'Общий';

          queue.push({
            sheetName: sheetName,
            rowIndex: i + 1,
            rawName: String(r[cols.rawName] || ''),
            cleanName: String(r[cols.cleanName] || ''),
            gender: String(r[cols.gender] || ''),
            phone: String(r[cols.phone] || ''),
            city: String(r[cols.city] || ''),
            role: String(r[cols.role] || ''),
            crmDate: crmDateStr || sheetDateNorm || targetDate,
            crmTime: crmTimeStr,
            addedAt: String(addedRaw || ''),
            status: String(r[cols.status] || 'Ожидает'),
            filterName: filterName
          });
        }
      });

      return ContentService.createTextOutput(JSON.stringify({ success: true, queue: queue }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 3. Обновление статуса одной или пачки строк в вашей основной таблице (с цветовой подсветкой)
    // 2b. Сводка отправленных и спарсенных по фильтрам за дату (для восстановления счётчиков)
    if (action === 'fetchDailyCounts') {
      const targetDate = normalizeDateString(payload.date) || String(payload.date || '').trim();
      const targetShort = toShortDateString(targetDate);
      const sentDate = normalizeDateString(payload.sentDate) || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
      const sentShort = toShortDateString(sentDate);
      const allSheets = ss.getSheets().filter(function(sh) {
        const low = String(sh.getName() || '').trim().toLowerCase();
        return low !== 'лог' && low !== '_settings' && low !== '_log';
      });
      const exactSheet = targetDate ? findSheetByDate(ss, targetDate) : null;
      const sentSheet = sentDate ? findSheetByDate(ss, sentDate) : null;
      const datedList = allSheets.map(function(sh, idx) {
        const nm = String(sh.getName() || '').trim();
        const norm = normalizeDateString(nm);
        const utc = norm ? (parseNormDateUtc(norm) || 0) : 0;
        return { sh: sh, nm: nm, utc: utc, idx: idx };
      });
      datedList.sort(function(a, b) {
        if (b.utc !== a.utc) return b.utc - a.utc;
        return b.idx - a.idx;
      });
      const seenSheets = {};
      const sheets = [];
      const addSheetOnce = function(sh) {
        if (!sh) return;
        const nm = String(sh.getName() || '').trim();
        if (!nm || seenSheets[nm]) return;
        seenSheets[nm] = true;
        sheets.push(sh);
      };
      addSheetOnce(exactSheet);
      addSheetOnce(sentSheet);
      datedList.slice(0, 31).forEach(function(entry) { addSheetOnce(entry.sh); });
      const byFilter = {};

      sheets.forEach(function(sheet) {
        const sheetName = String(sheet.getName() || '').trim();
        const sheetDateNorm = normalizeDateString(sheetName);
        const isTargetDateSheet = !!(targetDate && (
          sheetName === targetDate ||
          sheetDateNorm === targetDate ||
          (targetShort && sheetName === targetShort)
        ));
        const isSentDateSheet = !!(sentDate && (
          sheetName === sentDate ||
          sheetDateNorm === sentDate ||
          (sentShort && sheetName === sentShort)
        ));
        const values = sheet.getDataRange().getValues();
        if (!values || values.length < 2) return;
        const cols = getMainColIndexes(values[0]);

        for (let i = 1; i < values.length; i++) {
          const r = values[i];
          if (!r[cols.rawName] && !r[cols.cleanName] && !r[cols.phone]) continue;

          const fName = cols.filter >= 0 ? String(r[cols.filter] || '').trim() : '';
          if (!fName) continue;
          const statusStr = r[cols.status] ? String(r[cols.status]).trim().toLowerCase() : '';

          // 1) Счётчики parsed / dup считаются по выбранной дате листа (targetDate)
          let belongsToTargetDate = !targetDate || isTargetDateSheet;
          if (!belongsToTargetDate && !sheetDateNorm && targetDate) {
            const crmRaw = r[cols.crmTime];
            const addedRaw = r[cols.added];
            const dt = splitCrmDateTimeCell(crmRaw);
            const addedAtStr = formatCellDate(addedRaw);
            belongsToTargetDate = dt.date === targetDate ||
                                  addedAtStr === targetDate ||
                                  (targetShort && (String(crmRaw || '').indexOf(targetShort) === 0 || String(addedRaw || '').indexOf(targetShort) === 0)) ||
                                  String(crmRaw || '').indexOf(targetDate) === 0 ||
                                  String(addedRaw || '').indexOf(targetDate) === 0;
          }
          if (belongsToTargetDate) {
            if (!byFilter[fName]) byFilter[fName] = { parsed: 0, sent: 0, dup: 0 };
            byFilter[fName].parsed += 1;
            if (statusStr === 'дубль') byFilter[fName].dup += 1;
          }

          // 2) Дневной лимит отправок (sent) считается строго по фактической дате отправки (колонка «Обновлён» === sentDate)
          if (statusStr === 'отправлено') {
            const updRaw = cols.updated >= 0 ? r[cols.updated] : '';
            const updNorm = normalizeDateString(updRaw);
            const sentToday = (updNorm && updNorm === sentDate) || (!updNorm && isSentDateSheet);
            if (sentToday) {
              if (!byFilter[fName]) byFilter[fName] = { parsed: 0, sent: 0, dup: 0 };
              byFilter[fName].sent += 1;
            }
          }
        }
      });

      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        success: true,
        exact: true,
        date: targetDate,
        sentDate: sentDate,
        byFilter: byFilter
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'updateStatus') {
      updateMainSheetRowStatus(ss, payload);
      return ContentService.createTextOutput(JSON.stringify({ success: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'batchUpdateStatus') {
      const updates = Array.isArray(payload.updates) ? payload.updates : [];
      const updatedCount = batchUpdateMainSheetRows(ss, updates);
      return ContentService.createTextOutput(JSON.stringify({ success: true, count: updatedCount, total: updates.length }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 5. Список дат с данными для календаря автоотправки
    function ensureScriptUrlInSettings(ss, explicitUrl) {
      try {
        if (!ss) return;
        let url = String(explicitUrl || '').trim();
        if (!url) {
          try { url = String((ScriptApp.getService && ScriptApp.getService().getUrl()) || '').trim(); } catch (_) {}
        }
        if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(url)) return;
        let sh = ss.getSheetByName('_Settings');
        if (!sh) sh = ss.insertSheet('_Settings');
        const cur = String(sh.getRange(1, 3).getValue() || '').trim();
        if (cur !== url) {
          sh.getRange(1, 3).setValue(url);
        }
        try { if (!sh.isSheetHidden()) sh.hideSheet(); } catch (_) {}
      } catch (_) {}
    }

    if (action === 'saveBackup') {
      const ss = getTargetSpreadsheet(payload);
      const backupObj = payload.backup || {};
      const jsonStr = JSON.stringify(backupObj);
      const updatedAt = payload.updatedAt || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Europe/Moscow', 'dd.MM.yyyy HH:mm:ss');
      let sh = ss.getSheetByName('_Settings');
      if (!sh) {
        sh = ss.insertSheet('_Settings');
      }

      const CHUNK = 45000;
      const chunks = [];
      for (let i = 0; i < jsonStr.length; i += CHUNK) {
        chunks.push([jsonStr.slice(i, i + CHUNK)]);
      }
      if (!chunks.length) chunks.push(['{}']);

      // Читаем предыдущую историю (до 9 последних снимков из колонок E..M)
      const HISTORY_START_COL = 5;
      const MAX_HISTORY = 10;
      const prevSlots = [];
      const lastRow = Math.max(2, sh.getLastRow());
      if (sh.getLastColumn() >= HISTORY_START_COL) {
        const histMatrix = sh.getRange(1, HISTORY_START_COL, lastRow, MAX_HISTORY - 1).getValues();
        for (let c = 0; c < MAX_HISTORY - 1; c++) {
          const ts = String(histMatrix[0][c] || '').trim();
          const cnt = Number(histMatrix[1][c]) || 0;
          if (ts && cnt > 0) {
            const colChunks = [];
            for (let r = 0; r < cnt && (2 + r) < histMatrix.length; r++) {
              colChunks.push(String(histMatrix[2 + r][c] || ''));
            }
            if (colChunks.length > 0) prevSlots.push({ ts: ts, chunks: colChunks });
          }
        }
      } else {
        const oldMeta = sh.getRange(1, 1, 1, 2).getValues()[0];
        const oldTs = String(oldMeta[0] || '').trim();
        const oldCnt = Number(oldMeta[1]) || 0;
        if (oldTs && oldCnt > 0) {
          const oldVals = sh.getRange(2, 1, oldCnt, 1).getValues().map(r => String(r[0] || ''));
          if (oldVals.join('')) prevSlots.push({ ts: oldTs, chunks: oldVals });
        }
      }

      if (prevSlots.length > 0 && prevSlots[0].chunks.join('') === jsonStr) {
        ensureScriptUrlInSettings(ss, payload.scriptUrl);
        try { if (!sh.isSheetHidden()) sh.hideSheet(); } catch (_) {}
        return ContentService.createTextOutput(JSON.stringify({
          success: true,
          unchanged: true,
          updatedAt: prevSlots[0].ts,
          size: jsonStr.length,
          historyCount: prevSlots.length
        })).setMimeType(ContentService.MimeType.JSON);
      }

      const newHistory = [{ ts: updatedAt, chunks: chunks.map(c => c[0]) }].concat(prevSlots).slice(0, MAX_HISTORY);

      const savedScriptUrl = String(sh.getRange(1, 3).getValue() || '').trim();
      sh.getRange(1, 1, Math.max(sh.getMaxRows(), chunks.length + 2), 2).clearContent();
      sh.getRange(1, HISTORY_START_COL, sh.getMaxRows(), MAX_HISTORY).clearContent();

      sh.getRange(1, 1, 1, 1).setNumberFormat('@');
      sh.getRange(1, 1, 1, 2).setValues([[updatedAt, chunks.length]]);
      sh.getRange(2, 1, chunks.length, 1).setNumberFormat('@').setValues(chunks);
      if (savedScriptUrl) sh.getRange(1, 3).setNumberFormat('@').setValue(savedScriptUrl);

      let maxHistRows = 2;
      for (let i = 0; i < newHistory.length; i++) {
        maxHistRows = Math.max(maxHistRows, 2 + newHistory[i].chunks.length);
      }
      const histOut = [];
      for (let r = 0; r < maxHistRows; r++) {
        const rowArr = [];
        for (let c = 0; c < MAX_HISTORY; c++) {
          if (c >= newHistory.length) {
            rowArr.push('');
          } else if (r === 0) {
            rowArr.push(newHistory[c].ts);
          } else if (r === 1) {
            rowArr.push(newHistory[c].chunks.length);
          } else {
            rowArr.push(newHistory[c].chunks[r - 2] || '');
          }
        }
        histOut.push(rowArr);
      }
      sh.getRange(1, HISTORY_START_COL, maxHistRows, MAX_HISTORY).setNumberFormat('@').setValues(histOut);

      ensureScriptUrlInSettings(ss, payload.scriptUrl);
      try { if (!sh.isSheetHidden()) sh.hideSheet(); } catch (_) {}
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        updatedAt: updatedAt,
        size: jsonStr.length,
        historyCount: newHistory.length
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'listBackups') {
      const ss = getTargetSpreadsheet(payload);
      const sh = ss.getSheetByName('_Settings');
      if (!sh) {
        return ContentService.createTextOutput(JSON.stringify({
          success: true,
          backups: []
        })).setMimeType(ContentService.MimeType.JSON);
      }
      const HISTORY_START_COL = 5;
      const MAX_HISTORY = 10;
      const backups = [];
      if (sh.getLastColumn() >= HISTORY_START_COL) {
        const metaRow = sh.getRange(1, HISTORY_START_COL, 2, MAX_HISTORY).getValues();
        for (let c = 0; c < MAX_HISTORY; c++) {
          const ts = String(metaRow[0][c] || '').trim();
          const cnt = Number(metaRow[1][c]) || 0;
          if (ts && cnt > 0) backups.push({ slot: c, updatedAt: ts });
        }
      }
      if (!backups.length) {
        const meta = sh.getRange(1, 1, 1, 2).getValues()[0];
        const ts = String(meta[0] || '').trim();
        const cnt = Number(meta[1]) || 0;
        if (ts && cnt > 0) backups.push({ slot: -1, updatedAt: ts });
      }
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        backups: backups
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'loadBackup') {
      const ss = getTargetSpreadsheet(payload);
      const sh = ss.getSheetByName('_Settings');
      if (!sh) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: 'Резервная копия в Базе данных ещё не создавалась'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      const slot = (payload.slot !== undefined && payload.slot !== null && payload.slot !== '') ? Number(payload.slot) : -1;
      let updatedAt = '';
      let joined = '';
      if (slot >= 0 && slot < 10) {
        const col = 5 + slot;
        const meta = sh.getRange(1, col, 2, 1).getValues();
        updatedAt = String(meta[0][0] || '').trim();
        const chunkCount = Math.max(1, Number(meta[1][0]) || 1);
        const rawVals = sh.getRange(3, col, chunkCount, 1).getValues();
        joined = rawVals.map(r => String(r[0] || '')).join('');
      } else {
        const meta = sh.getRange(1, 1, 1, 2).getValues()[0];
        updatedAt = String(meta[0] || '').trim();
        const chunkCount = Math.max(1, Number(meta[1]) || 1);
        const rawVals = sh.getRange(2, 1, chunkCount, 1).getValues();
        joined = rawVals.map(r => String(r[0] || '')).join('');
      }
      if (!joined) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: 'Резервная копия пуста'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      const backup = JSON.parse(joined);
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        updatedAt: updatedAt,
        backup: backup
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'fetchCalendarDates') {
      if (ss && payload.scriptUrl) ensureScriptUrlInSettings(ss, payload.scriptUrl);
      const datesMap = {};
      ss.getSheets().forEach(function(sh) {
        const sName = String(sh.getName() || '').trim();
        const norm = normalizeDateString(sName);
        if (norm && sh.getLastRow() > 1) {
          datesMap[norm] = true;
        }
      });
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        dates: Object.keys(datesMap)
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 6. Статусы контактов по фильтрам + счётчики спарсенных за выбранную дату для пинов CRM
    if (action === 'fetchCardStatuses') {
      const targetDate = normalizeDateString(payload.date) || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
      const statuses = [];
      const parsedCounts = {};
      const sheets = ss.getSheets();
      const startIdx = Math.max(0, sheets.length - 7);
      const processedNames = {};

      function collectFromSheet(sh, countForTarget) {
        if (!sh) return;
        const sName = String(sh.getName() || '').trim();
        const lowName = sName.toLowerCase();
        if (lowName === 'лог' || lowName === '_settings' || lowName === '_log') return;
        const lr = sh.getLastRow();
        if (lr < 2) return;
        const sDateNorm = normalizeDateString(sName);
        const lc = Math.max(12, sh.getLastColumn());
        if (countForTarget) {
          const vals = sh.getRange(1, 1, lr, lc).getValues();
          const cols = getMainColIndexes(vals[0]);
          for (let i = 1; i < vals.length; i++) {
            const r = vals[i];
            const fName = String(r[cols.filter] || '').trim();
            if (!fName) continue;
            const p = normalizePhoneDigits(r[cols.phone]);
            const rawN = r[cols.rawName];
            if (!p && !rawN) continue;
            const st = String(r[cols.status] || 'Ожидает').trim();
            const dt = splitCrmDateTimeCell(r[cols.crmTime]);
            const crmDateVal = dt.date || sDateNorm || '';
            statuses.push({
              phone: p,
              rawName: normalizeFioText(rawN),
              origRawName: String(rawN || '').trim(),
              cleanName: String(r[cols.cleanName] || '').trim(),
              gender: String(r[cols.gender] || '').trim(),
              crmDate: crmDateVal,
              filterName: fName,
              status: st,
              addedAt: String(r[cols.added] || '').trim(),
              updatedAt: String(r[cols.updated] || '').trim()
            });
            if (sDateNorm === targetDate || crmDateVal === targetDate) {
              parsedCounts[fName] = (parsedCounts[fName] || 0) + 1;
            }
          }
        } else {
          const hdrRow = sh.getRange(1, 1, 1, lc).getValues()[0];
          const cols = getMainColIndexes(hdrRow);
          const minCol = Math.min(cols.phone, cols.rawName, cols.crmTime, cols.filter, cols.status);
          const maxCol = Math.max(cols.phone, cols.rawName, cols.crmTime, cols.filter, cols.status);
          const subVals = sh.getRange(2, minCol + 1, lr - 1, maxCol - minCol + 1).getValues();
          const pOff = cols.phone - minCol;
          const rOff = cols.rawName - minCol;
          const tOff = cols.crmTime - minCol;
          const fOff = cols.filter - minCol;
          const sOff = cols.status - minCol;
          for (let i = 0; i < subVals.length; i++) {
            const r = subVals[i];
            const fName = String(r[fOff] || '').trim();
            if (!fName) continue;
            const p = normalizePhoneDigits(r[pOff]);
            const rawN = r[rOff];
            if (!p && !rawN) continue;
            const dt = splitCrmDateTimeCell(r[tOff]);
            statuses.push({
              phone: p,
              rawName: normalizeFioText(rawN),
              crmDate: dt.date || sDateNorm || '',
              filterName: fName,
              status: String(r[sOff] || 'Ожидает').trim()
            });
          }
        }
      }

      const targetSheet = findSheetByDate(ss, targetDate);
      if (targetSheet) {
        processedNames[targetSheet.getName()] = true;
        collectFromSheet(targetSheet, true);
      }
      for (let s = startIdx; s < sheets.length; s++) {
        const sh = sheets[s];
        if (processedNames[sh.getName()]) continue;
        processedNames[sh.getName()] = true;
        const sDateNorm = normalizeDateString(sh.getName());
        collectFromSheet(sh, sDateNorm === targetDate);
      }
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        date: targetDate,
        statuses: statuses,
        parsedCounts: parsedCounts
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 7. Запись строки отчёта о прогоне в служебный лист «Лог»
    if (action === 'backfillFilterLinks') {
      const targetDate = normalizeDateString(payload.date) || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy');
      const sheet = findSheetByDate(ss, targetDate);
      if (!sheet || sheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ success: true, updated: 0, sheet: targetDate }))
          .setMimeType(ContentService.MimeType.JSON);
      }
      const linksMap = (payload.linksMap && typeof payload.linksMap === 'object') ? payload.linksMap : {};
      const lastRow = sheet.getLastRow();
      const lastCol = Math.max(SHEET_HEADER.length, sheet.getLastColumn());
      const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
      const cols = getMainColIndexes(values[0]);
      const fCol = cols.filter + 1;
      const filterRange = sheet.getRange(2, fCol, lastRow - 1, 1);
      const formulas = filterRange.getFormulas();
      const existingRich = filterRange.getRichTextValues();
      const nextRich = [];
      let updatedCount = 0;

      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        const existingFormula = String(formulas[i - 1][0] || '').trim();
        let fName = String(row[cols.filter] || '').trim();
        if (existingFormula && existingFormula.indexOf('=HYPERLINK') === 0) {
          const mLabel = existingFormula.match(/,\s*"([^"]+)"\s*\)\s*$/);
          if (mLabel && mLabel[1]) fName = mLabel[1].replace(/""/g, '"').trim();
        }
        const curRich = existingRich[i - 1] && existingRich[i - 1][0];
        const curLink = curRich ? curRich.getLinkUrl() : '';
        if (curLink && !existingFormula) {
          nextRich.push([curRich]);
          continue;
        }
        const rawUrl = fName ? String(linksMap[fName] || '').trim() : '';
        if (!fName || !rawUrl || !/^https?:\/\//i.test(rawUrl) || rawUrl.indexOf('docs.google.com/spreadsheets') !== -1) {
          nextRich.push([SpreadsheetApp.newRichTextValue().setText(fName).build()]);
          if (existingFormula) updatedCount++;
          continue;
        }

        const cleanFioVal = String(row[cols.cleanName] || row[cols.rawName] || '').trim();
        const genderVal = String(row[cols.gender] || '').trim();
        const phoneVal = String(row[cols.phone] || '').trim();
        const cityVal = String(row[cols.city] || '').trim();
        const roleVal = String(row[cols.role] || '').trim();

        const baseUrl = rawUrl.split('#')[0];
        const fillPayload = JSON.stringify({
          n: cleanFioVal,
          g: genderVal,
          p: phoneVal,
          c: cityVal,
          r: roleVal,
          f: fName,
          s: targetDate
        });
        const b64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(fillPayload, 'UTF-8').getBytes());
        const fullHref = baseUrl + '#hr_fill=' + b64;
        nextRich.push([SpreadsheetApp.newRichTextValue().setText(fName).setLinkUrl(fullHref).build()]);
        updatedCount++;
      }

      if (updatedCount > 0) {
        const fmtCol = [];
        for (let r = 0; r < nextRich.length; r++) fmtCol.push(['@']);
        filterRange.setNumberFormats(fmtCol);
        filterRange.setRichTextValues(nextRich);
      }

      return ContentService.createTextOutput(JSON.stringify({ success: true, updated: updatedCount, sheet: sheet.getName() }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'appendRunLog') {
      const LOG_HEADER = ['Дата', 'Этап', 'Старт', 'Финиш', 'Длительность', 'Успешно', 'Дубли', 'Ошибки', 'Нет города', 'Потоки / Окна', 'Заметка'];
      let logSheet = ss.getSheetByName('Лог');
      if (!logSheet) {
        logSheet = ss.insertSheet('Лог');
        logSheet.appendRow(LOG_HEADER);
        logSheet.setFrozenRows(1);
        logSheet.getRange(1, 1, 1, LOG_HEADER.length)
          .setFontWeight('bold')
          .setBackground('#f1f5f9')
          .setHorizontalAlignment('center')
          .setVerticalAlignment('middle');
        const lw = [95, 115, 75, 75, 100, 80, 70, 75, 90, 105, 320];
        for (let c = 0; c < lw.length; c++) logSheet.setColumnWidth(c + 1, lw[c]);
      }
      const row = [
        safeSheetText(String(payload.date || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy'))),
        safeSheetText(String(payload.stage || '')),
        safeSheetText(String(payload.startedAt || '')),
        safeSheetText(String(payload.finishedAt || '')),
        safeSheetText(String(payload.durationText || '')),
        Number(payload.sent) || 0,
        Number(payload.dup) || 0,
        Number(payload.err) || 0,
        Number(payload.noCity) || 0,
        safeSheetText(String(payload.threadsInfo || '')),
        safeSheetText(String(payload.note || ''))
      ];
      const nextR = logSheet.getLastRow() + 1;
      logSheet.getRange(nextR, 1, 1, 5).setNumberFormat('@');
      logSheet.getRange(nextR, 10, 1, 2).setNumberFormat('@');
      logSheet.getRange(nextR, 1, 1, LOG_HEADER.length).setValues([row]).setVerticalAlignment('middle');
      logSheet.getRange(nextR, 1, 1, 10).setHorizontalAlignment('center');
      logSheet.getRange(nextR, 11, 1, 1).setHorizontalAlignment('left');
      return ContentService.createTextOutput(JSON.stringify({ success: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ success: false, error: 'Неизвестное действие' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (lockAcquired && lock) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}
