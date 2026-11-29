const assert = require('node:assert/strict');
const test = require('node:test');
const WorkoutReps = require('../reps.js');
const FeelDiary = require('../feel.js');
const DoctorReport = require('../report.js');
const ReportPdf = require('../report-pdf.js');

const PLAN = { 1: 'train', 3: 'train', 5: 'train', 2: 'bike', 4: 'bike' };
const UNITS = { 8: 'reps', 10: 'reps', 25: 'reps', 30: 'min', 12: 'sec' };
const CATALOG = {
  8: { title: 'Птица-собака', how: 'На четвереньках', bilateral: true },
  10: { title: 'Моллюск', how: 'На боку', bilateral: true },
  25: { title: 'Тяга гантели', bilateral: true },
  30: { title: 'Велотренажёр' }
};

function build(extra) {
  return DoctorReport.build(Object.assign({
    WorkoutReps, FeelDiary, units: UNITS, catalog: CATALOG, plan: PLAN,
    total: 16, needRatio: 0.6, today: '2026-05-20'
  }, extra));
}

test('resolves report periods including custom range and all history', () => {
  assert.deepEqual(DoctorReport.resolvePeriod('7', null, null, '2026-05-20'), {
    from: '2026-05-14', to: '2026-05-20', label: 'последние 7 дней'
  });
  assert.deepEqual(DoctorReport.resolvePeriod('14', null, null, '2026-05-20').from, '2026-05-07');
  assert.deepEqual(DoctorReport.resolvePeriod('30', null, null, '2026-05-20').from, '2026-04-21');
  assert.equal(DoctorReport.resolvePeriod('all', null, null, '2026-05-20').from, null);
  assert.deepEqual(DoctorReport.resolvePeriod('custom', '2026-05-10', '2026-05-05', '2026-05-20'), {
    from: '2026-05-05', to: '2026-05-10', label: 'с 2026-05-05 по 2026-05-10'
  });
});

test('builds empty period without inventing workouts or pain', () => {
  const report = build({
    kind: '7', log: {}, rec: {}, feel: [],
    period: DoctorReport.resolvePeriod('7', null, null, '2026-05-20')
  });
  assert.equal(report.summary.trainCount, 0);
  assert.equal(report.summary.feelCount, 0);
  assert.match(report.text, /записей нет|Тренировочных дней: 0/);
  assert.match(report.text, /не означает отсутствие боли/);
  assert.match(report.text, /Диагнозы и медицинские рекомендации не формируются/);
});

test('uses actual load and snapshots; does not invent sides or deleted exercise facts', () => {
  const rec = {
    '2026-05-16': {
      8: { n: '2×10', title: 'Птица-собака (снимок)', how: 'старая техника', nL: '2×9', nR: '2×11' },
      99: { n: '3×5', title: 'Удалённое упражнение', how: 'больше нет в программе' }
    },
    '2026-05-19': {
      8: { n: '2×12' },
      25: { n: '2×10', kg: '3' }
    }
  };
  const log = { '2026-05-16': 16, '2026-05-19': 16 };
  const report = build({
    kind: 'custom', from: '2026-05-16', to: '2026-05-19',
    period: DoctorReport.resolvePeriod('custom', '2026-05-16', '2026-05-19', '2026-05-20'),
    log, rec, feel: []
  });
  assert.equal(report.summary.trainCount, 2);
  assert.match(report.text, /Птица-собака \(снимок\)/);
  assert.match(report.text, /старая техника/);
  assert.match(report.text, /Левая сторона: 2×9/);
  assert.match(report.text, /Правая сторона: 2×11/);
  assert.match(report.text, /Удалённое упражнение/);
  assert.match(report.text, /Доп\. вес: 3 кг/);
  assert.match(report.text, /Динамика нагрузки/);
  assert.equal(report.text.includes('Левая сторона: 2×12'), false);
  const day19 = report.days.find(d => d.date === '2026-05-19');
  const bird = day19.exercises.find(e => e.id === '8');
  assert.equal(bird.left, null);
  assert.equal(bird.right, null);
});

test('keeps several workouts and feel notes on one day and backdated feel in chronology', () => {
  const log = { '2026-05-18': 16, '2026-05-19': 10 };
  const rec = {
    '2026-05-18': { 30: { n: '1×35 мин', k: 'bike' }, 8: { n: '2×8' } },
    '2026-05-19': { 10: { n: '2×12', b: 'лёгкая' } }
  };
  const feel = FeelDiary.migrate([
    { id: 'a', at: '2026-05-18T08:00', pain: 1, note: 'до' },
    { id: 'b', at: '2026-05-18T20:00', pain: 4, loc: 'поясница', when: 'after' },
    { id: 'c', at: '2026-05-17T12:00', pain: 2, note: 'день отдыха' }
  ]);
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-17', '2026-05-19', '2026-05-20'),
    log, rec, feel
  });
  const d18 = report.days.find(d => d.date === '2026-05-18');
  assert.equal(d18.feels.length, 2);
  assert.equal(d18.exercises.length, 2);
  assert.match(report.text, /день отдыха/);
  assert.match(report.text, /Резинка: лёгкая/);
  assert.equal(report.summary.feelCount, 3);
});

test('marks gaps, pauses and trained days without exercise details honestly', () => {
  const log = {
    '2026-05-05': 16,
    '2026-05-07': -1,
    '2026-05-12': 16
  };
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-05', '2026-05-12', '2026-05-20'),
    log, rec: {}, feel: []
  });
  assert.equal(report.summary.trainCount, 2);
  assert.equal(report.summary.pauseCount, 1);
  assert.ok(report.gaps.some(g => g.days >= 2));
  assert.match(report.text, /не сохранены/);
  assert.match(report.text, /пауза/i);
});

test('preserves history when later catalog changes and exports PDF bytes', () => {
  const rec = {
    '2026-01-10': { 8: { n: '2×10', title: 'Старое имя', how: 'как было' } }
  };
  const log = { '2026-01-10': 16 };
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-01-10', '2026-01-10', '2026-05-20'),
    log, rec, feel: [],
    catalog: { 8: { title: 'Новое имя', how: 'новая техника' } }
  });
  assert.match(report.text, /Старое имя/);
  assert.match(report.text, /как было/);
  assert.equal(report.text.includes('Новое имя'), false);

  const bytes = ReportPdf.textToPdfBytes('Отчёт для врача\nБоль 3/10');
  const head = Buffer.from(bytes.slice(0, 8)).toString('latin1');
  assert.equal(head.startsWith('%PDF-1.'), true);
  assert.ok(bytes.length > 100);
  assert.match(Buffer.from(bytes).toString('latin1'), /endobj/);
  assert.match(Buffer.from(bytes).toString('latin1'), /%%EOF/);
});

test('old records without snapshots stay unchanged and do not gain fake sides', () => {
  const old = { n: '3×12', kg: '2' };
  const copy = JSON.parse(JSON.stringify(old));
  const formatted = DoctorReport.formatExercise(WorkoutReps, UNITS, '25', old, CATALOG);
  assert.deepEqual(old, copy);
  assert.match(formatted.lines.join('\n'), /Тяга гантели/);
  assert.equal(formatted.left, null);
  assert.equal(formatted.right, null);
  assert.equal('title' in old, false);
});

test('adding feel notes does not alter workout history keys or values', () => {
  const log = { '2026-05-10': 16 };
  const rec = { '2026-05-10': { 8: { n: '2×10' } } };
  const logBefore = JSON.stringify(log);
  const recBefore = JSON.stringify(rec);
  let feel = [];
  feel = FeelDiary.upsert(feel, { id: 'x', at: '2026-05-10T22:00', pain: 6 });
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-10', '2026-05-10', '2026-05-20'),
    log, rec, feel
  });
  assert.equal(JSON.stringify(log), logBefore);
  assert.equal(JSON.stringify(rec), recBefore);
  assert.equal(report.summary.feelCount, 1);
  assert.equal(report.summary.trainCount, 1);
});

test('report shows only performed load from rec, not planned WED doses', () => {
  const rec = {
    '2026-05-13': { // среда
      8: { n: '1×6', title: 'Птица-собака' },
      12: { n: '2×20 сек' }
    }
  };
  const log = { '2026-05-13': 16 };
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-13', '2026-05-13', '2026-05-20'),
    log, rec, feel: [], light: { '2026-05-13': 1 }
  });
  assert.match(report.text, /1×6/);
  assert.match(report.text, /2×20 сек/);
  assert.equal(report.text.includes('Облегчённый день: 6–8'), false);
  assert.equal(report.text.includes('8–10 раз на каждую сторону'), false);
});

test('PDF paginates long Cyrillic text and builds multi-page document', () => {
  const longLine = 'Очень длинная строка отчёта про поясницу и нагрузку: ' + 'повтор '.repeat(40);
  const lines = [];
  for (let i = 0; i < 120; i++) lines.push((i % 15 === 0 ? 'Подробная хронология' : '') + ' День ' + i + ': ' + longLine);
  const text = 'Отчёт для врача\n' + lines.join('\n');
  const pages = ReportPdf.paginate(text);
  assert.ok(pages.length >= 2, 'expected multiple pages, got ' + pages.length);
  pages.forEach(page => {
    const height = page.reduce((s, b) => s + b.parts.length * ReportPdf.LINE + (b.title ? 4 : 0), 0);
    assert.ok(height <= ReportPdf.A4_H - ReportPdf.MARGIN * 2 + ReportPdf.LINE, 'page overflow: ' + height);
  });
  const wrapped = ReportPdf.wrapLine(
    { measureText: s => ({ width: [...String(s)].length * 7 }) },
    'Кириллица и перенос: ' + 'слово'.repeat(30),
    200
  );
  assert.ok(wrapped.length >= 2);
  wrapped.forEach(w => assert.match(w, /[А-Яа-яЁё]/));
  const bytes = ReportPdf.textToPdfBytes(text);
  const asText = Buffer.from(bytes).toString('latin1');
  assert.equal(asText.startsWith('%PDF-1.'), true);
  assert.match(asText, new RegExp('/Count ' + pages.length));
  assert.match(asText, /MediaBox \[0 0 595\.27 841\.89\]/);
  assert.ok((asText.match(/\/Type \/Page /g) || []).length >= 2);
});
