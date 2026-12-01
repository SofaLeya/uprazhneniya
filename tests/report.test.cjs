const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const WorkoutReps = require('../reps.js');
const FeelDiary = require('../feel.js');
const WorkoutCredit = require('../train.js');
const AdaptSkip = require('../adapt.js');
const DoctorReport = require('../report.js');
const ReportPdf = require('../report-pdf.js');
const PdfFont = require('../pdf-font.js');

const PLAN = { 1: 'train', 3: 'train', 5: 'train', 2: 'bike', 4: 'bike' };
const UNITS = { 8: 'reps', 10: 'reps', 25: 'reps', 30: 'min', 12: 'sec' };
const CATALOG = {
  8: { title: 'Птица-собака', how: 'На четвереньках', dose: '8–10 раз', bilateral: true },
  10: { title: 'Моллюск', how: 'На боку', bilateral: true },
  25: { title: 'Тяга гантели', bilateral: true },
  30: { title: 'Велотренажёр' },
  12: { title: 'Присед у стены' }
};

function build(extra) {
  return DoctorReport.build(Object.assign({
    WorkoutReps, FeelDiary, WorkoutCredit, AdaptSkip, units: UNITS, catalog: CATALOG, plan: PLAN,
    total: 16, needRatio: 0.6, today: '2026-05-20', format: 'brief'
  }, extra));
}

const fontPair = {
  regular: fs.readFileSync(path.join(__dirname, '../fonts/LiberationSans-Report.ttf')),
  bold: fs.readFileSync(path.join(__dirname, '../fonts/LiberationSans-Bold-Report.ttf'))
};

test('resolves report periods including custom range and all history', () => {
  assert.deepEqual(DoctorReport.resolvePeriod('7', null, null, '2026-05-20'), {
    from: '2026-05-14', to: '2026-05-20', label: 'последние 7 дней'
  });
  assert.equal(DoctorReport.resolvePeriod('custom', '2026-05-10', '2026-05-05', '2026-05-20').label, '05.05.2026 — 10.05.2026');
});

test('brief report puts symptoms after summary and uses DD.MM.YYYY', () => {
  const feel = FeelDiary.migrate([{ id: 'a', at: '2026-05-18T20:00', pain: 4, loc: 'поясница' }]);
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-18', '2026-05-18', '2026-05-20'),
    log: { '2026-05-18': 16 },
    rec: { '2026-05-18': { 8: { n: '2×10', title: 'Птица-собака' } } },
    feel
  });
  assert.match(report.text, /Отчёт для врача \(краткий\)/);
  assert.match(report.text, /18\.05\.2026/);
  assert.equal(report.text.includes('Конец отчёта'), false);
  const summaryAt = report.text.indexOf('Сводка');
  const symptomsAt = report.text.indexOf('Симптомы');
  const loadsAt = report.text.indexOf('Нагрузки');
  assert.ok(summaryAt >= 0 && symptomsAt > summaryAt && loadsAt > symptomsAt);
  assert.match(report.text, /Календарь/);
});

test('groups bare workouts by week and flags mark/load mismatches', () => {
  const log = {
    '2026-05-04': 16, // пн
    '2026-05-06': 16, // ср
    '2026-05-11': 16,
    '2026-05-13': 16
  };
  const rec = {
    '2026-05-13': { 8: { n: '2×8', title: 'Птица-собака' } }
  };
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-04', '2026-05-13', '2026-05-20'),
    log, rec, feel: []
  });
  assert.match(report.text, /Тренировки без подробностей/);
  assert.match(report.text, /Расхождения отметок и записей нагрузки/);
  assert.match(report.text, /зачёт без деталей/);
  assert.ok(report.bareWeeks.length >= 1);
  assert.ok(report.summary.mismatches.some(m => m.loads === 0));
  const detailed = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-04', '2026-05-13', '2026-05-20'),
    log, rec, feel: [], format: 'detailed'
  });
  assert.match(detailed.text, /Расхождения по дням/);
  assert.match(detailed.text, /зачёт есть, записей нагрузки нет/);
});

test('catalog titles are marked planned; snapshots stay historical; no invented sides', () => {
  const rec = {
    '2026-05-16': {
      8: { n: '2×10', title: 'Птица-собака (снимок)', how: 'старая техника', nL: '2×9', nR: '2×11' },
      99: { n: '3×5', title: 'Удалённое упражнение' }
    },
    '2026-05-19': {
      8: { n: '2×12' },
      25: { n: '2×10', kg: '3' }
    }
  };
  const log = { '2026-05-16': 16, '2026-05-19': 16 };
  const brief = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-16', '2026-05-19', '2026-05-20'),
    log, rec, feel: [], format: 'brief'
  });
  assert.match(brief.text, /Птица-собака \(снимок\)/);
  assert.match(brief.text, /Удалённое упражнение/);
  assert.match(brief.text, /Птица-собака \*/);
  assert.match(brief.text, /название по текущей программе/);
  assert.equal(brief.text.includes('старая техника'), false); // brief table only
  const detailed = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-16', '2026-05-19', '2026-05-20'),
    log, rec, feel: [], format: 'detailed'
  });
  assert.match(detailed.text, /старая техника/);
  assert.match(detailed.text, /Техника плановая по программе/);
  const day19 = detailed.days.find(d => d.date === '2026-05-19');
  assert.equal(day19.exercises.find(e => e.id === '8').left, null);
});

test('does not invent pain or loads; empty period stays honest', () => {
  const report = build({
    period: DoctorReport.resolvePeriod('7', null, null, '2026-05-20'),
    log: {}, rec: {}, feel: []
  });
  assert.equal(report.summary.trainCount, 0);
  assert.match(report.text, /самочувствие: 0|Записей самочувствия за период нет/);
  assert.match(report.text, /без диагнозов/);
});

test('detailed format keeps several feel notes and cardio facts', () => {
  const log = { '2026-05-18': 16, '2026-05-19': 10 };
  const rec = {
    '2026-05-18': { 30: { n: '1×35 мин', k: 'bike' }, 8: { n: '2×8', title: 'Птица-собака' } },
    '2026-05-19': { 10: { n: '2×12', b: 'лёгкая', title: 'Моллюск' } }
  };
  const feel = FeelDiary.migrate([
    { id: 'a', at: '2026-05-18T08:00', pain: 1, note: 'до' },
    { id: 'b', at: '2026-05-18T20:00', pain: 4, loc: 'поясница', when: 'after' }
  ]);
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-18', '2026-05-19', '2026-05-20'),
    log, rec, feel, format: 'detailed'
  });
  assert.match(report.text, /Отчёт для врача \(подробный\)/);
  assert.match(report.text, /Подробная хронология/);
  assert.match(report.text, /велик|1×35/);
  assert.match(report.text, /лёгкая/);
  assert.equal(report.summary.feelCount, 2);
});

test('old records without snapshots stay unchanged', () => {
  const old = { n: '3×12', kg: '2' };
  const copy = JSON.parse(JSON.stringify(old));
  const formatted = DoctorReport.formatExercise(WorkoutReps, UNITS, '25', old, CATALOG);
  assert.deepEqual(old, copy);
  assert.equal(formatted.meta.titleSource, 'catalog');
  assert.match(formatted.titleLabel, /\*$/);
});

test('adding feel notes does not alter workout history', () => {
  const log = { '2026-05-10': 16 };
  const rec = { '2026-05-10': { 8: { n: '2×10', title: 'X' } } };
  const before = JSON.stringify({ log, rec });
  FeelDiary.upsert([], { id: 'x', at: '2026-05-10T22:00', pain: 6 });
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-10', '2026-05-10', '2026-05-20'),
    log, rec, feel: [{ id: 'x', at: '2026-05-10T22:00', pain: 6 }]
  });
  assert.equal(JSON.stringify({ log, rec }), before);
  assert.equal(report.summary.feelCount, 1);
});

test('adapted workouts count in summary and stay distinct from light; excluded are not loads', () => {
  const log = {
    '2026-05-18': 9, // пн адаптированная
    '2026-05-20': 10, // ср облегчённая обычная
    '2026-05-15': 4 // пт без зачёта при полном исключении
  };
  const skip = {
    active: {},
    days: {
      '2026-05-18': {
        adapted: true, excluded: ['12', '14'], available: 14, need: 9, done: 9,
        titles: { 12: 'Присед у стены', 14: 'Гиперэкстензия' }
      },
      '2026-05-15': {
        adapted: true, excluded: ['1','2','4','6','8','10','12','14','16','17','18','19','20','21','23','24'],
        available: 0, need: 0, done: 4
      }
    }
  };
  const skipPriv = {
    active: {},
    days: {
      '2026-05-18': {
        12: { reason: 'pain', note: 'колено' },
        14: { reason: 'doctor' }
      }
    }
  };
  const light = { '2026-05-20': 1 };
  const rec = {
    '2026-05-18': {
      8: { n: '2×10', title: 'Птица-собака' },
      12: { n: '0', title: 'Присед у стены' } // не должно попасть как нагрузка: исключено
    }
  };
  const brief = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-15', '2026-05-20', '2026-05-20'),
    log, rec, light, skip, skipPriv, feel: []
  });
  assert.equal(brief.summary.trainCount, 2);
  assert.equal(brief.summary.adaptedCount, 1);
  assert.equal(brief.summary.lightCount, 1);
  assert.equal(brief.summary.excludedTotal, 18);
  assert.match(brief.text, /адаптированных 1/);
  assert.match(brief.text, /Исключённые упражнения/);
  assert.match(brief.text, /Присед у стены/);
  assert.equal(brief.text.includes('0×') || /Присед у стены.*0/.test(brief.text.split('Нагрузки')[1] || ''), false);
  const day18 = brief.days.find(d => d.date === '2026-05-18');
  assert.equal(day18.adapted, true);
  assert.equal(day18.kind, 'adapted');
  assert.equal(day18.exercises.some(e => e.id === '12'), false);
  const day15 = brief.days.find(d => d.date === '2026-05-15');
  assert.equal(day15.trained, false);

  const detailed = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-18', '2026-05-18', '2026-05-20'),
    log, rec, light, skip, skipPriv, feel: [], format: 'detailed'
  });
  assert.match(detailed.text, /адаптированная/);
  assert.match(detailed.text, /Боль или дискомфорт/);
  assert.match(detailed.text, /колено/);
  assert.match(detailed.text, /Ограничение по рекомендации врача/);
});

test('adapted plus light day uses combined calendar mark and still credits streak-equivalent count', () => {
  const log = { '2026-05-20': 9 }; // среда
  const skip = {
    days: {
      '2026-05-20': { adapted: true, excluded: ['12'], available: 15, need: 9, done: 9, titles: { 12: 'Присед у стены' } }
    }
  };
  const report = build({
    period: DoctorReport.resolvePeriod('custom', '2026-05-20', '2026-05-20', '2026-05-20'),
    log, skip, light: {}, feel: [], rec: {}
  });
  // среда по плану всегда облегчённая
  assert.equal(report.summary.trainCount, 1);
  assert.equal(report.summary.adaptedCount, 1);
  assert.equal(report.summary.lightCount, 1);
  assert.equal(report.days[0].kind, 'adapted_light');
  assert.match(report.text, /ä|А/);
});

test('text PDF embeds font, paginates, numbers pages, keeps selectable markers', async () => {
  const font = PdfFont.parse(fontPair.regular);
  assert.ok(PdfFont.gidOf(font, 'Ж'.charCodeAt(0)) > 0);
  assert.ok(PdfFont.widthOf(font, 'Поясница', 10) > 20);

  const long = Array.from({ length: 80 }, (_, i) =>
    'Строка ' + i + ' с кириллицей: нагрузка и самочувствие, повтор текста для переноса.'
  ).join('\n');
  const text = 'Отчёт для врача (краткий)\nСводка\n' + long;
  const bytes = ReportPdf.textToPdfBytesSync(text, { fonts: fontPair });
  const asText = Buffer.from(bytes).toString('latin1');
  assert.equal(asText.startsWith('%PDF-1.'), true);
  assert.match(asText, /\/Subtype \/Type0/);
  assert.match(asText, /\/Identity-H/);
  assert.match(asText, /FontFile2/);
  assert.match(asText, /ToUnicode/);
  assert.match(asText, /MediaBox \[0 0 595\.27 841\.89\]/);
  assert.ok((asText.match(/\/Type \/Page /g) || []).length >= 2);
  // номер страницы кодируется GID-ами, но в content есть Tf и Tj
  assert.match(asText, /\/F1 8 Tf|\/F1 8\.0 Tf|\/F1 8 /);
});

test('async PDF loader works with provided fonts', async () => {
  const bytes = await ReportPdf.textToPdfBytes('Отчёт для врача\nБоль 3/10', {
    loader: () => Promise.resolve(fontPair)
  });
  assert.ok(bytes.length > 1000);
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
});
