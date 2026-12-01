/* Отчёт для врача: краткий (по умолчанию) и подробный форматы. */
const DoctorReport = (() => {
  const DISCLAIMER =
    'По записям пользователя, без диагнозов и рекомендаций. Нет записи о боли ≠ нет боли; хронология без выводов о причине.';

  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function parseDay(k) {
    return new Date(k + 'T00:00:00');
  }

  function addDays(k, n) {
    const d = parseDay(k);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  function daysBetween(a, b) {
    return Math.round((parseDay(b) - parseDay(a)) / 86400000);
  }

  function plural(n, a, b, c) {
    const m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c;
  }

  function fmtDate(k) {
    if (!k || k.length < 10) return k || '';
    return k.slice(8, 10) + '.' + k.slice(5, 7) + '.' + k.slice(0, 4);
  }

  function fmtDateTime(at) {
    const s = String(at || '');
    if (s.length >= 16) return fmtDate(s.slice(0, 10)) + ' ' + s.slice(11, 16);
    if (s.length >= 10) return fmtDate(s.slice(0, 10));
    return s;
  }

  function resolvePeriod(kind, from, to, today) {
    const t = today || ymd(new Date());
    if (kind === '7') return { from: addDays(t, -6), to: t, label: 'последние 7 дней' };
    if (kind === '14') return { from: addDays(t, -13), to: t, label: 'последние 14 дней' };
    if (kind === '30') return { from: addDays(t, -29), to: t, label: 'последние 30 дней' };
    if (kind === 'all') return { from: null, to: t, label: 'вся история' };
    const f = from || t, e = to || t;
    const a = f <= e ? f : e, b = f <= e ? e : f;
    return { from: a, to: b, label: fmtDate(a) + ' — ' + fmtDate(b) };
  }

  function creditOpts(planOfFn, total, needRatio, d, dayMetaMap, Credit) {
    const tp = planOfFn(d);
    const planType = tp === 'bike' ? 'bike' : 'train';
    const meta = dayMetaMap && dayMetaMap[ymd(d)];
    if (Credit) {
      return { planType: planType, total: total, needRatio: needRatio, dayMeta: meta || null };
    }
    return { planType: planType, total: total, needRatio: needRatio, dayMeta: meta || null };
  }

  function needFor(planOfFn, total, needRatio, d, dayMetaMap, Credit) {
    const opts = creditOpts(planOfFn, total, needRatio, d, dayMetaMap, Credit);
    if (Credit) return Credit.needFor(opts);
    if (opts.dayMeta && opts.dayMeta.need != null) {
      return opts.dayMeta.need > 0 ? opts.dayMeta.need : null;
    }
    return planOfFn(d) === 'bike' ? 5 : Math.ceil(total * needRatio);
  }

  function isTrained(log, planOfFn, total, needRatio, d, dayMetaMap, Credit) {
    const opts = creditOpts(planOfFn, total, needRatio, d, dayMetaMap, Credit);
    if (Credit) return Credit.isTrained(log, d, opts);
    const need = needFor(planOfFn, total, needRatio, d, dayMetaMap, null);
    if (need == null || need <= 0) return false;
    return (log[ymd(d)] || 0) >= need;
  }

  function isPaused(log, sick, planOfFn, total, needRatio, d, dayMetaMap, Credit) {
    const k = ymd(d);
    return log[k] === -1 || (sick && k >= sick && !isTrained(log, planOfFn, total, needRatio, d, dayMetaMap, Credit));
  }

  function planOfFactory(moves, plan) {
    return function planOf(d) {
      const k = ymd(d), m = moves || {};
      if (m[k]) return 'train';
      for (const t in m) if (m[t] === k) return 'moved';
      return plan[d.getDay()] || '';
    };
  }

  function isLightFactory(moves, plan, lightMap) {
    const planOf = planOfFactory(moves, plan);
    return function isLight(d) {
      if (planOf(d) !== 'train') return false;
      const m = moves || {};
      const src = m[ymd(d)] ? parseDay(m[ymd(d)]) : d;
      return src.getDay() === 3 || !!(lightMap || {})[ymd(d)];
    };
  }

  function catalogFallback(catalog, id) {
    return (catalog && catalog[id]) || null;
  }

  function entryMeta(id, entry, catalog) {
    const cat = catalogFallback(catalog, id) || {};
    const titleSource = entry.title ? 'snapshot' : cat.title ? 'catalog' : 'id';
    return {
      title: entry.title || cat.title || ('Упражнение ' + id),
      titleSource,
      how: entry.how || '',
      start: entry.start || '',
      dose: entry.dose || '',
      plannedHow: !entry.how && cat.how ? cat.how : '',
      plannedDose: !entry.dose && cat.dose ? cat.dose : '',
      fromSnapshot: !!(entry.title || entry.how || entry.start || entry.dose),
      bilateral: !!(entry.bilateral || cat.bilateral)
    };
  }

  function parseLoad(WorkoutReps, unit, raw) {
    if (!raw) return null;
    if (!WorkoutReps) return { label: String(raw), total: null, sets: null };
    const result = WorkoutReps.read(raw, unit || 'reps');
    if (!result) return { label: String(raw), total: null, sets: null };
    return {
      label: WorkoutReps.write(result, unit || 'reps'),
      total: WorkoutReps.total(result.sets),
      sets: result.sets.slice(),
      reps: result.reps
    };
  }

  function hasActual(WorkoutReps, units, id, entry) {
    if (!entry) return false;
    if (entry.nL || entry.nR) return true;
    if (entry.kg) return true;
    if (entry.b) return true;
    if (entry.k && !entry.n) return true;
    if (entry.marked && id === '30') return true;
    if (!entry.n) return false;
    if (!WorkoutReps) return !!entry.n;
    const unit = (units && units[id]) || 'reps';
    const result = WorkoutReps.read(entry.n, unit);
    if (result) return WorkoutReps.total(result.sets) > 0 || !!entry.legacyN;
    return !!entry.n;
  }

  function formatExercise(WorkoutReps, units, id, entry, catalog) {
    const meta = entryMeta(id, entry, catalog);
    const unit = (units && units[id]) || 'reps';
    const main = parseLoad(WorkoutReps, unit, entry.n);
    const left = parseLoad(WorkoutReps, unit, entry.nL);
    const right = parseLoad(WorkoutReps, unit, entry.nR);
    const titleLabel = meta.titleSource === 'catalog' ? meta.title + ' *' : meta.title;
    const lines = [titleLabel];
    if (meta.titleSource === 'catalog') lines.push('(название по текущей программе, не из записи тренировки)');
    if (meta.start) lines.push('Исходное положение: ' + meta.start);
    if (meta.how) lines.push('Техника (из записи): ' + meta.how);
    if (meta.dose) lines.push('Доза в записи: ' + meta.dose);
    if (meta.plannedHow) lines.push('Техника плановая по программе: ' + meta.plannedHow);
    if (meta.plannedDose) lines.push('Доза плановая по программе: ' + meta.plannedDose);
    if (main) lines.push('Факт: ' + main.label + (entry.legacyN ? ' (исходная запись: ' + entry.legacyN + ')' : ''));
    if (left) lines.push('Левая: ' + left.label);
    if (right) lines.push('Правая: ' + right.label);
    if (entry.kg) lines.push('Вес: ' + entry.kg + ' кг');
    if (entry.b) lines.push('Резинка: ' + entry.b);
    if (id === '30' && entry.k) lines.push(entry.k === 'walk' ? 'Вид: прогулка' : 'Вид: велотренажёр');
    if (!main && !left && !right && (entry.marked || entry.k)) lines.push('Отмечено без числового результата');
    const fact = [
      main ? main.label : '',
      left || right ? ('Л ' + (left ? left.label : '—') + ' / П ' + (right ? right.label : '—')) : '',
      entry.kg ? (entry.kg + ' кг') : '',
      entry.b || '',
      id === '30' && entry.k ? (entry.k === 'walk' ? 'прогулка' : 'велик') : ''
    ].filter(Boolean).join('; ');
    return {
      id, meta, lines, main, left, right,
      kg: entry.kg || '', band: entry.b || '', cardio: entry.k || '',
      titleLabel, fact: fact || (entry.marked ? 'отмечено' : '')
    };
  }

  function collectRangeBounds(log, rec, feel, from, to) {
    let min = from, max = to;
    function touch(k) {
      if (!k) return;
      if (from && k < from) return;
      if (to && k > to) return;
      if (!min || k < min) min = k;
      if (!max || k > max) max = k;
    }
    Object.keys(log || {}).forEach(touch);
    Object.keys(rec || {}).forEach(touch);
    (feel || []).forEach(e => touch(String(e.at || '').slice(0, 10)));
    return { min, max };
  }

  function weekStart(k) {
    const d = parseDay(k);
    const dow = (d.getDay() + 6) % 7; // пн=0
    d.setDate(d.getDate() - dow);
    return ymd(d);
  }

  function dynamics(WorkoutReps, units, rec, from, to, catalog) {
    const byId = {};
    Object.keys(rec || {}).sort().forEach(day => {
      if (from && day < from) return;
      if (to && day > to) return;
      const dayRec = rec[day] || {};
      Object.keys(dayRec).forEach(id => {
        const entry = dayRec[id];
        if (!hasActual(WorkoutReps, units, id, entry)) return;
        const unit = (units && units[id]) || 'reps';
        const load = parseLoad(WorkoutReps, unit, entry.n);
        const meta = entryMeta(id, entry, catalog);
        (byId[id] ||= { id, title: meta.title, points: [] }).points.push({
          day,
          label: load ? load.label : (entry.n || ''),
          total: load && load.total,
          kg: entry.kg || '',
          left: entry.nL || '',
          right: entry.nR || ''
        });
      });
    });
    return Object.keys(byId).map(id => byId[id]).filter(x => x.points.length >= 2);
  }

  function findGaps(trainDays, from, to) {
    if (!from || !to) return [];
    const set = {};
    trainDays.forEach(d => { set[d] = 1; });
    const gaps = [];
    let runStart = null, prev = null;
    for (let k = from; k <= to; k = addDays(k, 1)) {
      if (set[k]) {
        if (runStart && prev) gaps.push({ from: runStart, to: prev, days: daysBetween(runStart, prev) + 1 });
        runStart = null;
        prev = null;
      } else {
        if (!runStart) runStart = k;
        prev = k;
      }
    }
    if (runStart && prev) gaps.push({ from: runStart, to: prev, days: daysBetween(runStart, prev) + 1 });
    return gaps.filter(g => g.days >= 1);
  }

  function buildCalendar(from, to, dayMap) {
    const rows = [];
    const months = [];
    let cur = from.slice(0, 7);
    for (let k = from; k <= to; k = addDays(k, 1)) {
      const m = k.slice(0, 7);
      if (m !== cur) { months.push(cur); cur = m; }
    }
    months.push(cur);
    months.forEach(ym => {
      const [y, mo] = ym.split('-').map(Number);
      const first = ym + '-01';
      const dim = new Date(y, mo, 0).getDate();
      const lead = (parseDay(first).getDay() + 6) % 7;
      const cells = [];
      for (let i = 0; i < lead; i++) cells.push(' ');
      for (let d = 1; d <= dim; d++) {
        const k = ym + '-' + String(d).padStart(2, '0');
        if (k < from || k > to) { cells.push('·'); continue; }
        const info = dayMap[k];
        if (!info) cells.push('·');
        else if (info.kind === 'pause') cells.push('П');
        else if (info.kind === 'adapted_light') cells.push('ä');
        else if (info.kind === 'adapted') cells.push('А');
        else if (info.kind === 'light') cells.push('о');
        else if (info.kind === 'train') cells.push('Т');
        else if (info.kind === 'partial' || (info.exercises && info.exercises.length)) cells.push('н');
        else if (info.plan === 'bike') cells.push('к');
        else if (info.kind === 'missed') cells.push('п');
        else cells.push('·');
      }
      const title = parseDay(first).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '');
      rows.push({
        title: title.charAt(0).toUpperCase() + title.slice(1),
        header: 'пн вт ср чт пт сб вс',
        lines: []
      });
      for (let i = 0; i < cells.length; i += 7) {
        rows[rows.length - 1].lines.push(cells.slice(i, i + 7).map(c => (c + ' ').slice(0, 2)).join('').trimEnd());
      }
    });
    return rows;
  }

  function groupBareWeeks(days) {
    const bare = days.filter(d => d.trained && (!d.exercises || !d.exercises.length));
    const byWeek = {};
    bare.forEach(d => {
      const w = weekStart(d.date);
      (byWeek[w] ||= { from: w, to: addDays(w, 6), days: [], marks: 0 }).days.push(d);
      byWeek[w].marks += d.doneCount || 0;
      if (d.date > byWeek[w].to) byWeek[w].to = d.date;
      if (d.date < byWeek[w].from) byWeek[w].from = d.date;
    });
    return Object.keys(byWeek).sort().map(w => {
      const g = byWeek[w];
      const end = g.to < addDays(w, 6) ? g.to : addDays(w, 6);
      return {
        from: g.from,
        to: end,
        count: g.days.length,
        marks: g.marks,
        dates: g.days.map(d => d.date)
      };
    });
  }

  function build(opts) {
    const WorkoutReps = opts.WorkoutReps;
    const Credit = opts.WorkoutCredit || (typeof WorkoutCredit !== 'undefined' ? WorkoutCredit : null);
    const Adapt = opts.AdaptSkip || (typeof AdaptSkip !== 'undefined' ? AdaptSkip : null);
    const units = opts.units || {};
    const catalog = opts.catalog || {};
    const format = opts.format === 'detailed' ? 'detailed' : 'brief';
    const log = opts.log || {};
    const rec = opts.rec || {};
    const feelStore = opts.FeelDiary ? opts.FeelDiary.list(opts.feel) : (Array.isArray(opts.feel) ? opts.feel : []);
    const plan = opts.plan || { 1: 'train', 3: 'train', 5: 'train', 2: 'bike', 4: 'bike' };
    const total = opts.total == null ? 16 : opts.total;
    const needRatio = opts.needRatio == null ? 0.6 : opts.needRatio;
    const planOf = planOfFactory(opts.moves, plan);
    const isLight = isLightFactory(opts.moves, plan, opts.light);
    const skipStore = Adapt ? Adapt.migrate(opts.skip) : (opts.skip && opts.skip.days ? opts.skip : { active: {}, days: opts.skip || {} });
    const skipPriv = Adapt ? Adapt.migratePriv(opts.skipPriv) : (opts.skipPriv || { active: {}, days: {} });
    const dayMetaMap = skipStore.days || {};
    const today = opts.today || ymd(new Date());
    const period = opts.period || resolvePeriod(opts.kind || '30', opts.from, opts.to, today);
    let from = period.from, to = period.to || today;
    if (!from) {
      const bounds = collectRangeBounds(log, rec, feelStore, null, to);
      from = bounds.min || to;
    }

    const FeelDiary = opts.FeelDiary;
    const feels = FeelDiary ? FeelDiary.byRange(feelStore, from, to) : feelStore.filter(e => {
      const d = String(e.at || '').slice(0, 10);
      return d >= from && d <= to;
    });

    const days = [];
    const dayMap = {};
    let trainCount = 0, lightCount = 0, adaptedCount = 0, pauseCount = 0, restTrainPlan = 0, cardioDays = 0;
    const trainDayKeys = [];
    const mismatches = [];
    const excludedSummary = [];

    for (let k = from; k <= to; k = addDays(k, 1)) {
      const d = parseDay(k);
      const tp = planOf(d);
      const meta = dayMetaMap[k] || null;
      const trained = isTrained(log, planOf, total, needRatio, d, dayMetaMap, Credit);
      const paused = !trained && isPaused(log, opts.sick, planOf, total, needRatio, d, dayMetaMap, Credit);
      const dayRec = rec[k] || {};
      const excludedIds = new Set((meta && meta.excluded) || []);
      const exercises = Object.keys(dayRec)
        .filter(id => !excludedIds.has(String(id)) && hasActual(WorkoutReps, units, id, dayRec[id]))
        .sort((a, b) => Number(a) - Number(b) || (a < b ? -1 : 1))
        .map(id => formatExercise(WorkoutReps, units, id, dayRec[id], catalog));
      const dayFeels = feels.filter(e => String(e.at).slice(0, 10) === k);
      const hasCardio = exercises.some(ex => ex.id === '30');
      const doneCount = log[k] > 0 ? log[k] : 0;
      const adapted = !!(meta && meta.adapted && (meta.excluded || []).length);
      const light = trained && isLight(d);
      const excluded = Adapt
        ? Adapt.mergePrivIntoExcluded(skipStore, skipPriv, k)
        : (meta && meta.excluded || []).map(id => ({
          id: String(id),
          title: (meta.titles && meta.titles[id]) || ('Упражнение ' + id),
          reason: '',
          reasonLabel: '',
          note: ''
        }));

      if (trained) {
        trainCount++;
        trainDayKeys.push(k);
        if (light) lightCount++;
        if (adapted) adaptedCount++;
      }
      if (paused) pauseCount++;
      if (tp === 'train' && !trained && !paused && k < today) restTrainPlan++;
      if (hasCardio) cardioDays++;
      if (excluded.length) {
        excludedSummary.push({ date: k, items: excluded, trained: trained, need: meta && meta.need, available: meta && meta.available });
      }

      if (trained && doneCount > 0 && exercises.length === 0) {
        mismatches.push({ date: k, marks: doneCount, loads: 0, note: 'зачёт есть, записей нагрузки нет' });
      } else if (doneCount > 0 && exercises.length > 0 && doneCount !== exercises.length) {
        mismatches.push({ date: k, marks: doneCount, loads: exercises.length, note: 'отметок и записей нагрузки разное число' });
      }

      let kind = 'empty';
      if (trained && adapted && light) kind = 'adapted_light';
      else if (trained && adapted) kind = 'adapted';
      else if (trained && light) kind = 'light';
      else if (trained) kind = 'train';
      else if (paused) kind = 'pause';
      else if (exercises.length) kind = 'partial';
      else if (dayFeels.length) kind = 'feel';
      else if (tp === 'train' || tp === 'bike') kind = 'missed';

      const row = {
        date: k,
        plan: tp,
        kind,
        trained,
        paused,
        light: light,
        adapted: adapted,
        doneCount,
        need: meta && meta.need,
        available: meta && meta.available,
        excluded,
        exercises,
        feels: dayFeels.map(e => ({
          entry: e,
          line: FeelDiary ? FeelDiary.formatLine(e) : JSON.stringify(e)
        }))
      };
      dayMap[k] = row;

      if (!trained && !paused && !exercises.length && !dayFeels.length && !excluded.length && tp !== 'train' && tp !== 'bike') {
        continue;
      }
      days.push(row);
    }

    const gapList = findGaps(trainDayKeys, from, to).filter(g => g.days >= 2);
    const dyn = dynamics(WorkoutReps, units, rec, from, to, catalog);
    const bareWeeks = groupBareWeeks(days);
    const calendar = buildCalendar(from, to, dayMap);
    const loadDays = days.filter(d => d.exercises.length);

    const summary = {
      periodLabel: period.label,
      from,
      to,
      format,
      trainCount,
      lightCount,
      adaptedCount,
      pauseCount,
      missedPlan: restTrainPlan,
      cardioDays,
      feelCount: feels.length,
      gapCount: gapList.length,
      longestGap: gapList.reduce((m, g) => Math.max(m, g.days), 0),
      exerciseDays: loadDays.length,
      bareTrainDays: days.filter(d => d.trained && !d.exercises.length).length,
      excludedDays: excludedSummary.length,
      excludedTotal: excludedSummary.reduce((n, x) => n + x.items.length, 0),
      mismatches,
      noteAbsence: 'Нет записи о боли ≠ нет боли.'
    };

    const model = {
      summary, days, gaps: gapList, dynamics: dyn, feels, bareWeeks, calendar,
      loadDays, excludedSummary, disclaimer: DISCLAIMER, FeelDiary, format
    };
    const text = format === 'detailed' ? renderDetailed(model) : renderBrief(model);
    return Object.assign({ period, text }, model);
  }

  function pad(s, n) {
    s = String(s == null ? '' : s);
    if (s.length > n) return s.slice(0, n - 1) + '…';
    return s + ' '.repeat(n - s.length);
  }

  function renderSummary(lines, s) {
    lines.push('Сводка');
    lines.push('Тренировок: ' + s.trainCount +
      (s.lightCount ? ' (облегчённых ' + s.lightCount + ')' : '') +
      (s.adaptedCount ? ' (адаптированных ' + s.adaptedCount + ')' : '') +
      ' · с записью нагрузки: ' + s.exerciseDays +
      (s.bareTrainDays ? ' · без деталей: ' + s.bareTrainDays : ''));
    lines.push('Паузы: ' + s.pauseCount + ' · пропуски плана: ' + s.missedPlan +
      ' · кардио с записью: ' + s.cardioDays + ' · самочувствие: ' + s.feelCount);
    if (s.adaptedCount || s.excludedTotal) {
      lines.push('Адаптированные: ' + (s.adaptedCount || 0) +
        ' · исключений упражнений: ' + (s.excludedTotal || 0) +
        (s.excludedDays ? ' в ' + s.excludedDays + ' ' + plural(s.excludedDays, 'дне', 'днях', 'днях') : ''));
    }
    if (s.gapCount) {
      lines.push('Перерывы ≥2 дн.: ' + s.gapCount +
        (s.longestGap ? ', макс. ' + s.longestGap + ' ' + plural(s.longestGap, 'день', 'дня', 'дней') : ''));
    }
    if (s.mismatches && s.mismatches.length) {
      const bare = s.mismatches.filter(m => m.loads === 0).length;
      const other = s.mismatches.length - bare;
      lines.push('Расхождения отметок и записей нагрузки: ' + s.mismatches.length +
        (bare ? '; зачёт без деталей: ' + bare : '') +
        (other ? '; отметок ≠ числу записей: ' + other : ''));
    }
    lines.push(s.noteAbsence);
  }

  function renderCalendar(lines, calendar) {
    lines.push('');
    lines.push('Календарь');
    lines.push('Т тренировка · о облегчённая · А адаптированная · ä адаптированная облегчённая · П пауза · к план кардио · п пропуск · н нагрузка без зачёта · · нет');
    calendar.forEach(m => {
      lines.push(m.title);
      lines.push(m.header);
      m.lines.forEach(row => lines.push(row));
    });
  }

  function renderExcludedBrief(lines, excludedSummary) {
    if (!excludedSummary || !excludedSummary.length) return;
    lines.push('');
    lines.push('Исключённые упражнения');
    excludedSummary.forEach(block => {
      const names = block.items.map(it => it.title).join(', ');
      lines.push(fmtDate(block.date) + ': ' + block.items.length + ' — ' + names);
    });
  }

  function renderExcludedDetailed(lines, excludedSummary) {
    if (!excludedSummary || !excludedSummary.length) return;
    lines.push('');
    lines.push('Исключённые упражнения (подробно)');
    excludedSummary.forEach(block => {
      lines.push(fmtDate(block.date) +
        (block.trained ? ' (зачёт адаптированной)' : '') +
        (block.need != null ? ', порог ' + block.need + ' из ' + (block.available != null ? block.available : '?') : '') +
        ':');
      block.items.forEach(it => {
        const bits = [it.title];
        if (it.reasonLabel) bits.push(it.reasonLabel);
        if (it.note) bits.push(it.note);
        lines.push('  • ' + bits.join(' — '));
      });
    });
  }

  function symptomBody(e, FeelDiary) {
    if (!FeelDiary) return '';
    const full = FeelDiary.formatLine(e);
    return full.replace(/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?\s*;\s*/, '');
  }

  function renderSymptoms(lines, feels, FeelDiary) {
    lines.push('');
    lines.push('Симптомы');
    if (!feels.length) {
      lines.push('Записей самочувствия за период нет.');
      return;
    }
    feels.forEach(e => {
      lines.push(fmtDateTime(e.at) + ' — ' + symptomBody(e, FeelDiary));
    });
  }

  function renderLoadTable(lines, loadDays) {
    lines.push('');
    lines.push('Нагрузки');
    if (!loadDays.length) {
      lines.push('Числовых записей нагрузки нет.');
      return;
    }
    lines.push(pad('Дата', 11) + pad('Упражнение', 28) + pad('Факт', 22) + 'Доп.');
    loadDays.forEach(day => {
      day.exercises.forEach((ex, i) => {
        const date = i ? ''.padEnd(11) : pad(fmtDate(day.date), 11);
        const extra = [ex.kg ? ex.kg + 'кг' : '', ex.band, ex.cardio === 'walk' ? 'прогулка' : (ex.cardio === 'bike' ? 'велик' : '')].filter(Boolean).join(' ');
        lines.push(date + pad(ex.titleLabel, 28) + pad(ex.fact || '—', 22) + extra);
      });
      if (day.doneCount && day.doneCount !== day.exercises.length) {
        lines.push('  (отметок за день: ' + day.doneCount + ', в таблице: ' + day.exercises.length + ')');
      }
    });
    if (loadDays.some(d => d.exercises.some(e => e.meta.titleSource === 'catalog'))) {
      lines.push('* название по текущей программе (плановое обозначение), не снимок записи');
    }
  }

  function renderBareWeeks(lines, bareWeeks) {
    if (!bareWeeks.length) return;
    lines.push('');
    lines.push('Тренировки без подробностей');
    bareWeeks.forEach(w => {
      lines.push(fmtDate(w.from) + '–' + fmtDate(w.to) + ': ' + w.count + ' ' +
        plural(w.count, 'тренировка', 'тренировки', 'тренировок') +
        (w.marks ? ', отметок суммарно ' + w.marks : '') +
        '; состав и нагрузка не сохранены');
    });
  }

  function renderBrief(model) {
    const s = model.summary;
    const lines = [];
    lines.push('Отчёт для врача (краткий)');
    lines.push('Период: ' + s.periodLabel + ' (' + fmtDate(s.from) + ' — ' + fmtDate(s.to) + ')');
    lines.push(model.disclaimer);
    lines.push('');
    renderSummary(lines, s);
    renderCalendar(lines, model.calendar);
    renderExcludedBrief(lines, model.excludedSummary);
    renderSymptoms(lines, model.feels, model.FeelDiary);
    renderLoadTable(lines, model.loadDays);
    renderBareWeeks(lines, model.bareWeeks);
    if (model.gaps && model.gaps.length) {
      lines.push('');
      lines.push('Перерывы: ' + model.gaps.map(g =>
        fmtDate(g.from) + '–' + fmtDate(g.to) + ' (' + g.days + ' дн.)'
      ).join('; '));
    }
    return lines.join('\n');
  }

  function renderDetailed(model) {
    const s = model.summary;
    const lines = [];
    lines.push('Отчёт для врача (подробный)');
    lines.push('Период: ' + s.periodLabel + ' (' + fmtDate(s.from) + ' — ' + fmtDate(s.to) + ')');
    lines.push(model.disclaimer);
    lines.push('');
    renderSummary(lines, s);
    renderCalendar(lines, model.calendar);
    renderExcludedDetailed(lines, model.excludedSummary);
    renderSymptoms(lines, model.feels, model.FeelDiary);
    renderLoadTable(lines, model.loadDays);
    renderBareWeeks(lines, model.bareWeeks);

    if (model.dynamics && model.dynamics.length) {
      lines.push('');
      lines.push('Динамика');
      model.dynamics.forEach(d => {
        lines.push(d.title + ': ' + d.points.map(p =>
          fmtDate(p.day) + ' ' + (p.label || '—') +
          (p.kg ? ', ' + p.kg + ' кг' : '') +
          (p.left || p.right ? ' (Л ' + (p.left || '—') + ' / П ' + (p.right || '—') + ')' : '')
        ).join('; '));
      });
    }

    if (model.summary.mismatches && model.summary.mismatches.length) {
      lines.push('');
      lines.push('Расхождения по дням');
      model.summary.mismatches.forEach(m => {
        lines.push(fmtDate(m.date) + ' — отметок ' + m.marks + ', записей ' + m.loads + ' (' + m.note + ')');
      });
    }

    lines.push('');
    lines.push('Подробная хронология');
    if (!model.days.length) lines.push('За выбранный период записей нет.');
    model.days.forEach(day => {
      if (day.trained && !day.exercises.length && model.format === 'detailed') {
        // already in bare weeks; still show short line if has feels/pause extras
      }
      const flags = [];
      if (day.kind === 'train') flags.push('тренировка');
      if (day.kind === 'light') flags.push('облегчённая');
      if (day.kind === 'adapted') flags.push('адаптированная');
      if (day.kind === 'adapted_light') flags.push('адаптированная облегчённая');
      if (day.kind === 'pause') flags.push('пауза');
      if (day.kind === 'partial') flags.push('нагрузка без зачёта');
      if (day.kind === 'missed') flags.push('пропуск плана');
      if (day.doneCount) flags.push('отметок ' + day.doneCount);
      lines.push('');
      lines.push(fmtDate(day.date) + (flags.length ? ' — ' + flags.join('; ') : ''));
      if (day.exercises.length) {
        day.exercises.forEach(ex => {
          ex.lines.forEach((ln, i) => lines.push((i ? '    ' : '  • ') + ln));
        });
      } else if (day.trained) {
        lines.push('  • Состав и числовая нагрузка не сохранены.');
      }
      if (day.excluded && day.excluded.length) {
        day.excluded.forEach(it => {
          const bits = ['временно исключено: ' + it.title];
          if (it.reasonLabel) bits.push(it.reasonLabel);
          if (it.note) bits.push(it.note);
          lines.push('  • ' + bits.join(' — '));
        });
      }
      if (day.feels.length) {
        day.feels.forEach(f => lines.push('  • самочувствие: ' + symptomBody(f.entry, model.FeelDiary)));
      }
    });
    return lines.join('\n');
  }

  function snapshotFromCard(card) {
    if (!card) return null;
    const title = (card.querySelector('.card-title') && card.querySelector('.card-title').textContent || '').trim();
    const rows = [...card.querySelectorAll('.row')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
    const howRow = rows.find(r => /^Как:/i.test(r));
    const doseRow = rows.find(r => /^(Подходы|Время):/i.test(r));
    const how = howRow ? howRow.replace(/^Как:\s*/i, '') : '';
    const dose = doseRow ? doseRow.replace(/^(Подходы|Время):\s*/i, '') : '';
    const bilateral = /кажд(ую|ой)\s+(сторон|ног|рук)/i.test(dose + ' ' + how) || /на каждую руку/i.test(dose + ' ' + how);
    const snap = {};
    if (title) snap.title = title;
    if (how) snap.how = how;
    if (dose) snap.dose = dose;
    if (bilateral) snap.bilateral = true;
    return Object.keys(snap).length ? snap : null;
  }

  function ensureSnapshot(entry, card) {
    if (!entry || entry.title) return entry;
    const snap = snapshotFromCard(card);
    if (snap) Object.keys(snap).forEach(k => { if (entry[k] == null) entry[k] = snap[k]; });
    return entry;
  }

  function catalogFromDom(root) {
    const map = {};
    (root || document).querySelectorAll('.card[data-id]').forEach(card => {
      const snap = snapshotFromCard(card);
      if (snap) map[card.dataset.id] = snap;
    });
    return map;
  }

  return {
    DISCLAIMER, ymd, addDays, resolvePeriod, build, renderBrief, renderDetailed,
    snapshotFromCard, ensureSnapshot, catalogFromDom, hasActual, formatExercise,
    dynamics, findGaps, fmtDate, fmtDateTime, groupBareWeeks, buildCalendar
  };
})();

if (typeof module === 'object' && module.exports) module.exports = DoctorReport;
