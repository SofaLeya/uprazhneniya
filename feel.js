/* Дневник самочувствия: записи о боли и симптомах, независимо от тренировки. */
const FeelDiary = (() => {
  const KEY = 'back-routine-feel-v1';
  const WHEN = {
    before: 'до тренировки',
    during: 'во время тренировки',
    after: 'после тренировки',
    nextday: 'на следующий день',
    outside: 'вне тренировки'
  };
  const CHARACTERS = ['ноющая', 'острая', 'жгучая', 'тянущая', 'простреливающая', 'тупая', 'пульсирующая'];
  const SIDES = { left: 'слева', right: 'справа', both: 'с обеих сторон' };

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function trim(v) {
    return v == null ? '' : String(v).trim();
  }

  function clampPain(v) {
    if (v === '' || v == null) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    return Math.max(0, Math.min(10, Math.round(n)));
  }

  function dayOf(at) {
    const s = trim(at);
    return s.length >= 10 ? s.slice(0, 10) : '';
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const at = trim(raw.at);
    if (!/^\d{4}-\d{2}-\d{2}/.test(at)) return null;
    const entry = { id: trim(raw.id) || uid(), at: at.length === 10 ? at + 'T12:00' : at };
    const pain = clampPain(raw.pain);
    if (pain != null) entry.pain = pain;
    const loc = trim(raw.loc); if (loc) entry.loc = loc;
    const side = trim(raw.side);
    if (side === 'left' || side === 'right' || side === 'both') entry.side = side;
    const character = trim(raw.character); if (character) entry.character = character;
    const radiate = trim(raw.radiate); if (radiate) entry.radiate = radiate;
    const when = trim(raw.when);
    if (WHEN[when]) entry.when = when;
    const exerciseId = trim(raw.exerciseId); if (exerciseId) entry.exerciseId = exerciseId;
    const exerciseName = trim(raw.exerciseName); if (exerciseName) entry.exerciseName = exerciseName;
    const worse = trim(raw.worse); if (worse) entry.worse = worse;
    const better = trim(raw.better); if (better) entry.better = better;
    const symptoms = trim(raw.symptoms); if (symptoms) entry.symptoms = symptoms;
    const note = trim(raw.note); if (note) entry.note = note;
    return entry;
  }

  /* Старые данные: массив, объект по id или одиночная запись → массив с id. */
  function migrate(raw) {
    if (raw == null) return [];
    let list;
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'object') {
      if (raw.at || raw.date) list = [raw];
      else list = Object.keys(raw).map(k => {
        const v = raw[k];
        if (v && typeof v === 'object') return Object.assign({ id: v.id || k }, v);
        return null;
      });
    } else return [];
    const out = [];
    const seen = {};
    list.forEach(item => {
      const n = normalize(item && item.date && !item.at ? Object.assign({}, item, { at: item.date }) : item);
      if (!n) return;
      while (seen[n.id]) n.id = uid();
      seen[n.id] = 1;
      out.push(n);
    });
    out.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    return out;
  }

  function list(store) {
    return migrate(store);
  }

  function byRange(store, from, to) {
    return list(store).filter(e => {
      const d = dayOf(e.at);
      return d && (!from || d >= from) && (!to || d <= to);
    });
  }

  function byDay(store, day) {
    return byRange(store, day, day);
  }

  function upsert(store, patch) {
    const items = list(store);
    const next = normalize(patch);
    if (!next) return items;
    const i = items.findIndex(e => e.id === next.id);
    if (i >= 0) items[i] = next;
    else items.push(next);
    items.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
    return items;
  }

  function remove(store, id) {
    return list(store).filter(e => e.id !== id);
  }

  function labelWhen(when) {
    return WHEN[when] || '';
  }

  function labelSide(side) {
    return SIDES[side] || '';
  }

  function formatLine(entry) {
    const parts = [];
    const time = trim(entry.at);
    parts.push(time.length > 10 ? time.slice(0, 16).replace('T', ' ') : time.slice(0, 10));
    if (entry.pain != null) parts.push('боль ' + entry.pain + '/10');
    if (entry.loc) parts.push(entry.loc + (entry.side ? ' (' + labelSide(entry.side) + ')' : ''));
    else if (entry.side) parts.push(labelSide(entry.side));
    if (entry.character) parts.push(entry.character);
    if (entry.radiate) parts.push('отдаёт: ' + entry.radiate);
    if (entry.when) parts.push(labelWhen(entry.when));
    if (entry.exerciseName || entry.exerciseId) {
      parts.push('упр.: ' + (entry.exerciseName || ('№' + entry.exerciseId)));
    }
    if (entry.worse) parts.push('усиливает: ' + entry.worse);
    if (entry.better) parts.push('облегчает: ' + entry.better);
    if (entry.symptoms) parts.push('симптомы: ' + entry.symptoms);
    if (entry.note) parts.push(entry.note);
    return parts.join('; ');
  }

  /* Копия для облака: без дневника, пока нет согласия. Локальный снимок не трогает. */
  function filterCloudData(data, cloudOn, feelKey) {
    const key = feelKey || KEY;
    const out = {};
    Object.keys(data || {}).forEach(k => {
      if (!cloudOn && k === key) return;
      out[k] = data[k];
    });
    return out;
  }

  return {
    KEY, WHEN, CHARACTERS, SIDES, uid, dayOf, normalize, migrate, list, byRange, byDay,
    upsert, remove, labelWhen, labelSide, formatLine, clampPain, filterCloudData
  };
})();

if (typeof module === 'object' && module.exports) module.exports = FeelDiary;
