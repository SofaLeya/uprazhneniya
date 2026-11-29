/* Отчёт для врача: сводка и хронология по фактическим записям тренировок и самочувствия. */
const DoctorReport = (() => {
  const DISCLAIMER =
    'Отчёт составлен по записям пользователя. Отсутствие записи о боли не означает отсутствие боли. ' +
    'Хронология нагрузок и симптомов приведена рядом для удобства, без автоматических выводов о причине. ' +
    'Диагнозы и медицинские рекомендации не формируются.';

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

  function resolvePeriod(kind, from, to, today) {
    const t = today || ymd(new Date());
    if (kind === '7') return { from: addDays(t, -6), to: t, label: 'последние 7 дней' };
    if (kind === '14') return { from: addDays(t, -13), to: t, label: 'последние 14 дней' };
    if (kind === '30') return { from: addDays(t, -29), to: t, label: 'последние 30 дней' };
    if (kind === 'all') return { from: null, to: t, label: 'вся история' };
    const f = from || t, e = to || t;
    return { from: f <= e ? f : e, to: f <= e ? e : f, label: 'с ' + (f <= e ? f : e) + ' по ' + (f <= e ? e : f) };
  }

  function needFor(planOf, total, needRatio, d) {
    return planOf(d) === 'bike' ? 5 : Math.ceil(total * needRatio);
  }

  function isTrained(log, planOf, total, needRatio, d) {
    return (log[ymd(d)] || 0) >= needFor(planOf, total, needRatio, d);
  }

  function isPaused(log, sick, planOf, total, needRatio, d) {
    const k = ymd(d);
    return log[k] === -1 || (sick && k >= sick && !isTrained(log, planOf, total, needRatio, d));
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
    return {
      title: entry.title || cat.title || ('Упражнение ' + id),
      how: entry.how || '',
      start: entry.start || '',
      dose: entry.dose || '',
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
    const lines = [meta.title];
    if (meta.start) lines.push('Исходное положение: ' + meta.start);
    if (meta.how) lines.push('Техника: ' + meta.how);
    if (meta.dose) lines.push('Как в программе на момент записи: ' + meta.dose);
    const main = parseLoad(WorkoutReps, unit, entry.n);
    if (main) lines.push('Факт: ' + main.label + (entry.legacyN ? ' (исходная запись: ' + entry.legacyN + ')' : ''));
    const left = parseLoad(WorkoutReps, unit, entry.nL);
    const right = parseLoad(WorkoutReps, unit, entry.nR);
    if (left) lines.push('Левая сторона: ' + left.label);
    if (right) lines.push('Правая сторона: ' + right.label);
    if (entry.kg) lines.push('Доп. вес: ' + entry.kg + ' кг');
    if (entry.b) lines.push('Резинка: ' + entry.b);
    if (id === '30' && entry.k) lines.push(entry.k === 'walk' ? 'Вид: прогулка' : 'Вид: велотренажёр');
    if (!main && !left && !right && (entry.marked || entry.k)) lines.push('Отмечено выполненным без числового результата');
    return { id, meta, lines, main, left, right, kg: entry.kg || '', band: entry.b || '', cardio: entry.k || '' };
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

  function build(opts) {
    const WorkoutReps = opts.WorkoutReps;
    const units = opts.units || {};
    const catalog = opts.catalog || {};
    const log = opts.log || {};
    const rec = opts.rec || {};
    const feelStore = opts.FeelDiary ? opts.FeelDiary.list(opts.feel) : (Array.isArray(opts.feel) ? opts.feel : []);
    const plan = opts.plan || { 1: 'train', 3: 'train', 5: 'train', 2: 'bike', 4: 'bike' };
    const total = opts.total == null ? 16 : opts.total;
    const needRatio = opts.needRatio == null ? 0.6 : opts.needRatio;
    const planOf = planOfFactory(opts.moves, plan);
    const isLight = isLightFactory(opts.moves, plan, opts.light);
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
    let trainCount = 0, lightCount = 0, pauseCount = 0, restTrainPlan = 0, cardioDays = 0;
    const trainDayKeys = [];

    for (let k = from; k <= to; k = addDays(k, 1)) {
      const d = parseDay(k);
      const tp = planOf(d);
      const trained = isTrained(log, planOf, total, needRatio, d);
      const paused = !trained && isPaused(log, opts.sick, planOf, total, needRatio, d);
      const dayRec = rec[k] || {};
      const exercises = Object.keys(dayRec)
        .filter(id => hasActual(WorkoutReps, units, id, dayRec[id]))
        .sort((a, b) => Number(a) - Number(b) || (a < b ? -1 : 1))
        .map(id => formatExercise(WorkoutReps, units, id, dayRec[id], catalog));
      const dayFeels = feels.filter(e => String(e.at).slice(0, 10) === k);
      const hasCardio = exercises.some(ex => ex.id === '30');

      if (trained) {
        trainCount++;
        trainDayKeys.push(k);
        if (isLight(d)) lightCount++;
      }
      if (paused) pauseCount++;
      if (tp === 'train' && !trained && !paused && k < today) restTrainPlan++;
      if (hasCardio) cardioDays++;

      if (!trained && !paused && !exercises.length && !dayFeels.length && tp !== 'train' && tp !== 'bike') {
        continue;
      }

      let kind = 'empty';
      if (trained) kind = isLight(d) ? 'light' : 'train';
      else if (paused) kind = 'pause';
      else if (exercises.length) kind = 'partial';
      else if (dayFeels.length) kind = 'feel';
      else if (tp === 'train' || tp === 'bike') kind = 'missed';

      days.push({
        date: k,
        plan: tp,
        kind,
        trained,
        paused,
        light: trained && isLight(d),
        doneCount: log[k] > 0 ? log[k] : 0,
        exercises,
        feels: dayFeels.map(e => ({
          entry: e,
          line: FeelDiary ? FeelDiary.formatLine(e) : JSON.stringify(e)
        }))
      });
    }

    const gapList = findGaps(trainDayKeys, from, to).filter(g => g.days >= 2);
    const dyn = dynamics(WorkoutReps, units, rec, from, to, catalog);

    const summary = {
      periodLabel: period.label,
      from,
      to,
      trainCount,
      lightCount,
      pauseCount,
      missedPlan: restTrainPlan,
      cardioDays,
      feelCount: feels.length,
      gapCount: gapList.length,
      longestGap: gapList.reduce((m, g) => Math.max(m, g.days), 0),
      exerciseDays: days.filter(d => d.exercises.length).length,
      noteAbsence: 'Если записи о самочувствии нет — это не значит, что боли не было.'
    };

    const text = renderText({ summary, days, gaps: gapList, dynamics: dyn, disclaimer: DISCLAIMER, FeelDiary });
    return { period, summary, days, gaps: gapList, dynamics: dyn, feels, text, disclaimer: DISCLAIMER };
  }

  function renderText(model) {
    const s = model.summary;
    const lines = [];
    lines.push('Отчёт для врача');
    lines.push('Период: ' + s.periodLabel + ' (' + s.from + ' — ' + s.to + ')');
    lines.push('');
    lines.push('Краткая сводка');
    lines.push('Тренировочных дней: ' + s.trainCount + (s.lightCount ? ' (из них облегчённых: ' + s.lightCount + ')' : ''));
    lines.push('Дней с записанной нагрузкой: ' + s.exerciseDays);
    lines.push('Кардио-дней с записью: ' + s.cardioDays);
    lines.push('Пауз по болезни: ' + s.pauseCount);
    lines.push('Пропусков плановых тренировок (без паузы): ' + s.missedPlan);
    lines.push('Записей самочувствия: ' + s.feelCount);
    if (s.gapCount) {
      lines.push('Перерывов без тренировки ≥2 дней: ' + s.gapCount +
        (s.longestGap ? ', самый длинный: ' + s.longestGap + ' ' + plural(s.longestGap, 'день', 'дня', 'дней') : ''));
    } else {
      lines.push('Длительных перерывов (≥2 дней) в выбранном периоде не отмечено.');
    }
    lines.push(s.noteAbsence);
    lines.push('');
    lines.push(model.disclaimer);
    lines.push('');

    if (model.dynamics && model.dynamics.length) {
      lines.push('Динамика нагрузки');
      model.dynamics.forEach(d => {
        lines.push(d.title + ':');
        d.points.forEach(p => {
          let row = '  ' + p.day + ' — ' + (p.label || '—');
          if (p.kg) row += ', ' + p.kg + ' кг';
          if (p.left) row += '; левая: ' + p.left;
          if (p.right) row += '; правая: ' + p.right;
          lines.push(row);
        });
      });
      lines.push('');
    }

    if (model.gaps && model.gaps.length) {
      lines.push('Дни без тренировок и перерывы');
      model.gaps.forEach(g => {
        lines.push('  ' + g.from + ' — ' + g.to + ' (' + g.days + ' ' + plural(g.days, 'день', 'дня', 'дней') + ')');
      });
      lines.push('');
    }

    lines.push('Подробная хронология');
    if (!model.days.length) {
      lines.push('За выбранный период записей нет.');
    }
    model.days.forEach(day => {
      const flags = [];
      if (day.kind === 'train') flags.push('тренировка');
      if (day.kind === 'light') flags.push('облегчённая тренировка');
      if (day.kind === 'pause') flags.push('пауза');
      if (day.kind === 'partial') flags.push('есть нагрузка, день не засчитан как тренировка');
      if (day.kind === 'missed') flags.push('плановый день без зачёта');
      if (day.kind === 'feel') flags.push('только самочувствие');
      if (day.plan === 'bike') flags.push('по плану: кардио');
      if (day.plan === 'train') flags.push('по плану: тренировка');
      if (day.doneCount) flags.push('отметок упражнений: ' + day.doneCount);
      lines.push('');
      lines.push(day.date + (flags.length ? ' — ' + flags.join('; ') : ''));
      if (day.exercises.length) {
        day.exercises.forEach(ex => {
          ex.lines.forEach((ln, i) => lines.push((i ? '    ' : '  • ') + ln));
        });
      } else if (day.trained) {
        lines.push('  • Состав упражнений и числовые результаты за этот день не сохранены.');
      }
      if (day.feels.length) {
        lines.push('  Самочувствие:');
        day.feels.forEach(f => lines.push('  • ' + f.line));
      }
    });

    lines.push('');
    lines.push('Конец отчёта.');
    return lines.join('\n');
  }

  /* Снимок описания упражнения из карточки — чтобы отчёт не зависел от поздних правок программы. */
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
    DISCLAIMER, ymd, addDays, resolvePeriod, build, renderText, snapshotFromCard,
    ensureSnapshot, catalogFromDom, hasActual, formatExercise, dynamics, findGaps
  };
})();

if (typeof module === 'object' && module.exports) module.exports = DoctorReport;
