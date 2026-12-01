/* Временные исключения упражнений и снимки условий зачёта по дням. */
const AdaptSkip = (() => {
  const KEY = 'back-routine-skip-v1';
  const PRIVKEY = 'back-routine-skip-priv-v1';
  const REASONS = {
    pain: 'Боль или дискомфорт',
    doctor: 'Ограничение по рекомендации врача',
    unwell: 'Плохое самочувствие',
    other: 'Другое'
  };
  const PERIODS = {
    today: { label: 'Сегодня', days: 1 },
    days3: { label: '3 дня', days: 3 },
    week: { label: 'Неделя', days: 7 },
    manual: { label: 'До ручного восстановления', days: null }
  };

  function trim(v) {
    return v == null ? '' : String(v).trim();
  }

  function ymd(d) {
    if (typeof d === 'string') return String(d).slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addDays(k, n) {
    const d = new Date(k + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  function untilFor(period, from) {
    const p = PERIODS[period] || PERIODS.today;
    if (p.days == null) return null;
    return addDays(from, p.days - 1);
  }

  function emptyStore() {
    return { active: {}, days: {} };
  }

  function emptyPriv() {
    return { active: {}, days: {} };
  }

  function migrate(raw) {
    if (!raw || typeof raw !== 'object') return emptyStore();
    const out = emptyStore();
    const activeIn = raw.active && typeof raw.active === 'object' ? raw.active : raw;
    if (raw.active || raw.days) {
      Object.keys(raw.active || {}).forEach(id => {
        const e = normalizeActive(id, raw.active[id]);
        if (e) out.active[String(id)] = e;
      });
      Object.keys(raw.days || {}).forEach(day => {
        const snap = normalizeDay(raw.days[day]);
        if (snap) out.days[day] = snap;
      });
      return out;
    }
    // плоский словарь id → запись
    Object.keys(activeIn).forEach(id => {
      if (id === 'active' || id === 'days') return;
      const e = normalizeActive(id, activeIn[id]);
      if (e) out.active[String(id)] = e;
    });
    return out;
  }

  function migratePriv(raw) {
    if (!raw || typeof raw !== 'object') return emptyPriv();
    const out = emptyPriv();
    Object.keys(raw.active || {}).forEach(id => {
      const p = normalizePriv(raw.active[id]);
      if (p) out.active[String(id)] = p;
    });
    Object.keys(raw.days || {}).forEach(day => {
      const map = raw.days[day];
      if (!map || typeof map !== 'object') return;
      out.days[day] = {};
      Object.keys(map).forEach(id => {
        const p = normalizePriv(map[id]);
        if (p) out.days[day][String(id)] = p;
      });
      if (!Object.keys(out.days[day]).length) delete out.days[day];
    });
    return out;
  }

  function normalizeActive(id, raw) {
    if (!raw || typeof raw !== 'object') return null;
    const from = trim(raw.from) || trim(raw.since);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return null;
    const entry = { from: from };
    if (raw.until == null || raw.until === '' || raw.until === false) entry.until = null;
    else {
      const u = trim(raw.until);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(u)) return null;
      entry.until = u;
    }
    if (raw.period && PERIODS[raw.period]) entry.period = raw.period;
    return entry;
  }

  function normalizePriv(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    const reason = trim(raw.reason);
    if (reason && REASONS[reason]) out.reason = reason;
    const note = trim(raw.note);
    if (note) out.note = note;
    return Object.keys(out).length ? out : null;
  }

  function normalizeDay(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const excluded = Array.isArray(raw.excluded)
      ? raw.excluded.map(String)
      : (Array.isArray(raw.ids) ? raw.ids.map(String) : []);
    const snap = {
      excluded: excluded,
      available: raw.available != null ? +raw.available : Math.max(0, (+raw.total || 0) - excluded.length),
      need: raw.need == null ? null : +raw.need,
      done: raw.done == null ? 0 : +raw.done,
      adapted: !!(raw.adapted || excluded.length)
    };
    if (raw.titles && typeof raw.titles === 'object') {
      snap.titles = {};
      Object.keys(raw.titles).forEach(id => {
        const t = trim(raw.titles[id]);
        if (t) snap.titles[String(id)] = t;
      });
    }
    if (raw.planType === 'bike' || raw.planType === 'train') snap.planType = raw.planType;
    return snap;
  }

  function isActiveOn(entry, day) {
    if (!entry) return false;
    const k = ymd(day);
    if (k < entry.from) return false;
    if (entry.until == null) return true;
    return k <= entry.until;
  }

  function activeIds(store, day) {
    const s = migrate(store);
    const k = ymd(day);
    return Object.keys(s.active).filter(id => isActiveOn(s.active[id], k));
  }

  function isActive(store, id, day) {
    const s = migrate(store);
    return isActiveOn(s.active[String(id)], day);
  }

  function skip(store, priv, id, patch) {
    const s = migrate(store);
    const p = migratePriv(priv);
    const from = ymd(patch.from || patch.day || new Date());
    const period = patch.period && PERIODS[patch.period] ? patch.period : 'today';
    const entry = {
      from: from,
      until: untilFor(period, from),
      period: period
    };
    s.active[String(id)] = entry;
    const pr = normalizePriv({ reason: patch.reason, note: patch.note });
    if (pr) p.active[String(id)] = pr;
    else delete p.active[String(id)];
    return { store: s, priv: p };
  }

  function restore(store, priv, id) {
    const s = migrate(store);
    const p = migratePriv(priv);
    delete s.active[String(id)];
    delete p.active[String(id)];
    return { store: s, priv: p };
  }

  function pruneExpired(store, priv, today) {
    const s = migrate(store);
    const p = migratePriv(priv);
    const k = ymd(today || new Date());
    let changed = false;
    Object.keys(s.active).forEach(id => {
      if (!isActiveOn(s.active[id], k)) {
        delete s.active[id];
        delete p.active[id];
        changed = true;
      }
    });
    return { store: s, priv: p, changed: changed };
  }

  function dayMeta(store, day) {
    const s = migrate(store);
    return s.days[ymd(day)] || null;
  }

  function setDayMeta(store, day, snap) {
    const s = migrate(store);
    const k = ymd(day);
    const n = normalizeDay(snap);
    if (!n || (!n.adapted && !(n.excluded && n.excluded.length))) {
      delete s.days[k];
    } else {
      s.days[k] = n;
    }
    return s;
  }

  function setDayPriv(priv, day, byId) {
    const p = migratePriv(priv);
    const k = ymd(day);
    if (!byId || !Object.keys(byId).length) {
      delete p.days[k];
      return p;
    }
    p.days[k] = {};
    Object.keys(byId).forEach(id => {
      const pr = normalizePriv(byId[id]);
      if (pr) p.days[k][String(id)] = pr;
    });
    if (!Object.keys(p.days[k]).length) delete p.days[k];
    return p;
  }

  function reasonLabel(code) {
    return REASONS[code] || '';
  }

  function periodLabel(code) {
    return (PERIODS[code] && PERIODS[code].label) || '';
  }

  /* Облако без согласия: оставляем структуру зачёта, убираем причины и комментарии. */
  function filterCloudData(data, cloudOn, feelKey, skipPrivKey) {
    const out = {};
    const fk = feelKey || 'back-routine-feel-v1';
    const pk = skipPrivKey || PRIVKEY;
    Object.keys(data || {}).forEach(k => {
      if (!cloudOn && (k === fk || k === pk)) return;
      out[k] = data[k];
    });
    return out;
  }

  function mergePrivIntoExcluded(store, priv, day) {
    const meta = dayMeta(store, day);
    if (!meta) return [];
    const p = migratePriv(priv);
    const dayP = (p.days && p.days[ymd(day)]) || {};
    const activeP = p.active || {};
    return (meta.excluded || []).map(id => {
      const pr = dayP[id] || activeP[id] || {};
      return {
        id: String(id),
        title: (meta.titles && meta.titles[id]) || ('Упражнение ' + id),
        reason: pr.reason || '',
        reasonLabel: reasonLabel(pr.reason),
        note: pr.note || ''
      };
    });
  }

  function countAdaptedDays(store, from, to) {
    const s = migrate(store);
    return Object.keys(s.days).filter(k => {
      if (from && k < from) return false;
      if (to && k > to) return false;
      const d = s.days[k];
      return d && d.adapted;
    }).length;
  }

  return {
    KEY, PRIVKEY, REASONS, PERIODS, ymd, addDays, untilFor, migrate, migratePriv,
    emptyStore, emptyPriv, isActiveOn, activeIds, isActive, skip, restore,
    pruneExpired, dayMeta, setDayMeta, setDayPriv, reasonLabel, periodLabel,
    filterCloudData, mergePrivIntoExcluded, countAdaptedDays, normalizeDay
  };
})();

if (typeof module === 'object' && module.exports) module.exports = AdaptSkip;
