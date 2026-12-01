/* Общие правила зачёта тренировки: обычная, кардио и адаптированная. */
const WorkoutCredit = (() => {
  const NEED = 0.6;
  const BIKE_NEED = 5;
  const BIKE_BASE = 6;

  function ymd(d) {
    if (typeof d === 'string') return d.slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function logDone(log, k) {
    const v = (log || {})[k];
    if (v == null || v < 0) return 0;
    if (typeof v === 'object') return +(v.done != null ? v.done : v.n) || 0;
    return +v || 0;
  }

  function baseNeed(planType, total, needRatio) {
    if (planType === 'bike') return BIKE_NEED;
    const t = total == null ? 16 : total;
    const r = needRatio == null ? NEED : needRatio;
    return Math.ceil(t * r);
  }

  /* Порог от оставшихся обязательных. null — зачёт невозможен (все исключены). */
  function adaptedNeed(planType, available, needRatio) {
    const n = +available || 0;
    if (n <= 0) return null;
    if (planType === 'bike') return Math.max(1, Math.ceil(n * BIKE_NEED / BIKE_BASE));
    const r = needRatio == null ? NEED : needRatio;
    return Math.ceil(n * r);
  }

  function needFromMeta(meta) {
    if (!meta) return undefined;
    const adapted = !!(meta.adapted || (meta.excluded && meta.excluded.length));
    if (!adapted) return undefined;
    if (meta.need == null || meta.need <= 0) return null;
    return meta.need;
  }

  /**
   * needFor({ planType, total, needRatio, available, dayMeta })
   * dayMeta.need фиксирует исторический порог; available — живой расчёт на сегодня.
   */
  function needFor(opts) {
    opts = opts || {};
    const fromMeta = needFromMeta(opts.dayMeta);
    if (fromMeta !== undefined) return fromMeta;
    if (opts.available != null) {
      const excl = opts.excludedCount != null ? opts.excludedCount : null;
      if (excl === 0 && opts.useBaseWhenNone) {
        return baseNeed(opts.planType, opts.total, opts.needRatio);
      }
      return adaptedNeed(opts.planType, opts.available, opts.needRatio);
    }
    return baseNeed(opts.planType, opts.total, opts.needRatio);
  }

  function isTrained(log, day, opts) {
    opts = opts || {};
    const k = ymd(day);
    if ((log || {})[k] === -1) return false;
    const meta = opts.dayMeta || (opts.dayMetaMap && opts.dayMetaMap[k]) || null;
    const need = needFor(Object.assign({}, opts, { dayMeta: meta }));
    if (need == null || need <= 0) return false;
    return logDone(log, k) >= need;
  }

  function progressLabel(done, available, excluded) {
    let s = done + ' из ' + available + ' выполнено';
    if (excluded > 0) s += ' · ' + excluded + ' исключено';
    return s;
  }

  return {
    NEED, BIKE_NEED, BIKE_BASE, ymd, logDone, baseNeed, adaptedNeed,
    needFor, isTrained, progressLabel, needFromMeta
  };
})();

if (typeof module === 'object' && module.exports) module.exports = WorkoutCredit;
