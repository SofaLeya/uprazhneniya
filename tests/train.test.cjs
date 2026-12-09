const assert = require('node:assert/strict');
const test = require('node:test');
const WorkoutCredit = require('../train.js');
const AdaptSkip = require('../adapt.js');

test('ordinary train and bike thresholds stay 60% and 5 of 6', () => {
  assert.equal(WorkoutCredit.baseNeed('train', 16, 0.6), 10);
  assert.equal(WorkoutCredit.baseNeed('bike', 16, 0.6), 5);
  assert.equal(WorkoutCredit.needFor({ planType: 'train', total: 16, needRatio: 0.6 }), 10);
  assert.equal(WorkoutCredit.needFor({ planType: 'bike', total: 16, needRatio: 0.6 }), 5);
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': 10 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6
  }), true);
  assert.equal(WorkoutCredit.isTrained({ '2026-05-19': 4 }, '2026-05-19', {
    planType: 'bike', total: 16, needRatio: 0.6
  }), false);
  assert.equal(WorkoutCredit.isTrained({ '2026-05-19': 5 }, '2026-05-19', {
    planType: 'bike', total: 16, needRatio: 0.6
  }), true);
});

test('adapted need scales from remaining mandatory; all excluded blocks credit', () => {
  assert.equal(WorkoutCredit.adaptedNeed('train', 14, 0.6), 9);
  assert.equal(WorkoutCredit.adaptedNeed('train', 7, 0.6), 5);
  assert.equal(WorkoutCredit.adaptedNeed('bike', 5, 0.6), 5);
  assert.equal(WorkoutCredit.adaptedNeed('bike', 4, 0.6), 4);
  assert.equal(WorkoutCredit.adaptedNeed('bike', 3, 0.6), 3);
  assert.equal(WorkoutCredit.adaptedNeed('train', 0, 0.6), null);
  assert.equal(WorkoutCredit.needFor({
    planType: 'train', total: 16, needRatio: 0.6, available: 0
  }), null);
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': 16 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6, available: 0
  }), false);
});

test('day meta freezes historical need after restore of active skips', () => {
  const meta = { adapted: true, excluded: ['12', '14'], available: 14, need: 9, done: 9 };
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': 9 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6, dayMeta: meta
  }), true);
  // без снимка и без исключений порог снова 10 — история опирается на meta
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': 9 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6
  }), false);
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': 5 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6,
    dayMeta: { adapted: true, excluded: ['1'], available: 0, need: 0, done: 5 }
  }), false);
});

test('progress label separates done, available and excluded', () => {
  assert.equal(WorkoutCredit.progressLabel(5, 7, 3), '5 из 7 выполнено · 3 исключено');
  assert.equal(WorkoutCredit.progressLabel(10, 16, 0), '10 из 16 выполнено');
});

test('pause marker is never trained', () => {
  assert.equal(WorkoutCredit.isTrained({ '2026-05-18': -1 }, '2026-05-18', {
    planType: 'train', total: 16, needRatio: 0.6
  }), false);
});

test('adapt skip periods expire and manual restore clears active entry', () => {
  let store = AdaptSkip.emptyStore();
  let priv = AdaptSkip.emptyPriv();
  const next = AdaptSkip.skip(store, priv, '12', {
    from: '2026-05-18', period: 'days3', reason: 'pain', note: 'колено'
  });
  store = next.store; priv = next.priv;
  assert.equal(AdaptSkip.isActive(store, '12', '2026-05-18'), true);
  assert.equal(AdaptSkip.isActive(store, '12', '2026-05-20'), true);
  assert.equal(AdaptSkip.isActive(store, '12', '2026-05-21'), false);
  assert.equal(priv.active['12'].reason, 'pain');
  assert.equal(priv.active['12'].note, 'колено');

  const week = AdaptSkip.skip(store, priv, '14', { from: '2026-05-18', period: 'week', reason: 'doctor' });
  assert.equal(AdaptSkip.isActive(week.store, '14', '2026-05-24'), true);
  assert.equal(AdaptSkip.isActive(week.store, '14', '2026-05-25'), false);

  const manual = AdaptSkip.skip(week.store, week.priv, '8', { from: '2026-05-18', period: 'manual', reason: 'unwell' });
  assert.equal(AdaptSkip.isActive(manual.store, '8', '2026-12-01'), true);
  const restored = AdaptSkip.restore(manual.store, manual.priv, '8');
  assert.equal(AdaptSkip.isActive(restored.store, '8', '2026-12-01'), false);
  assert.equal('8' in restored.priv.active, false);

  const pruned = AdaptSkip.pruneExpired(restored.store, restored.priv, '2026-05-25');
  assert.equal(AdaptSkip.isActive(pruned.store, '12', '2026-05-25'), false);
  assert.equal(AdaptSkip.isActive(pruned.store, '14', '2026-05-25'), false);
});

test('day meta snapshot survives active restore; private reasons stay out of cloud without consent', () => {
  let store = AdaptSkip.emptyStore();
  let priv = AdaptSkip.emptyPriv();
  const skipped = AdaptSkip.skip(store, priv, '12', {
    from: '2026-05-18', period: 'today', reason: 'pain', note: 'поясница'
  });
  store = AdaptSkip.setDayMeta(skipped.store, '2026-05-18', {
    excluded: ['12'], available: 15, need: 9, done: 9, adapted: true,
    titles: { 12: 'Присед у стены' }
  });
  priv = AdaptSkip.setDayPriv(skipped.priv, '2026-05-18', { 12: skipped.priv.active['12'] });
  const after = AdaptSkip.restore(store, priv, '12');
  assert.equal(AdaptSkip.dayMeta(after.store, '2026-05-18').need, 9);
  assert.deepEqual(AdaptSkip.dayMeta(after.store, '2026-05-18').excluded, ['12']);
  assert.equal(AdaptSkip.isActive(after.store, '12', '2026-05-18'), false);

  const data = {
    'back-routine-log-v1': '{"2026-05-18":9}',
    [AdaptSkip.KEY]: JSON.stringify(after.store),
    [AdaptSkip.PRIVKEY]: JSON.stringify(after.priv),
    'back-routine-feel-v1': '[]'
  };
  const cloudOff = AdaptSkip.filterCloudData(data, false);
  assert.equal(AdaptSkip.PRIVKEY in cloudOff, false);
  assert.equal('back-routine-feel-v1' in cloudOff, false);
  assert.equal(!!cloudOff[AdaptSkip.KEY], true);
  const cloudOn = AdaptSkip.filterCloudData(data, true);
  assert.equal(!!cloudOn[AdaptSkip.PRIVKEY], true);
  assert.equal(!!cloudOn['back-routine-feel-v1'], true);

  const items = AdaptSkip.mergePrivIntoExcluded(after.store, after.priv, '2026-05-18');
  assert.equal(items[0].title, 'Присед у стены');
  assert.equal(items[0].reasonLabel, 'Боль или дискомфорт');
  assert.equal(items[0].note, 'поясница');
});

test('program order is isolated per plan, normalizes duplicates and preserves new exercises', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
  const src = html.slice(html.indexOf('function programOrder(d)'), html.indexOf('function programSave(ids)'));
  const load = new Function('ORDER','programCards','lget','planOf','isLight','PROGRAMKEY',
    src + '\nreturn {programOrder,programOrderFor};');
  const order=[30,1,2,16,19,20];
  const cards=new Map(order.map(id=>[id,{}]));
  const saved={train:'2,2,999,1',light:'20,1',bike:'999'};
  const api=load(order,cards,()=>saved,d=>d.type,d=>d.light,'program');
  assert.deepEqual(api.programOrder({type:'train'}),[2,1,30,16,19,20]);
  assert.deepEqual(api.programOrder({type:'train',light:true}),[20,1,30,2,16,19]);
  assert.equal(api.programOrder({type:'bike'}),null);
  assert.deepEqual(api.programOrderFor('bike'),[30,1,2,19,16,20]);
  delete saved.train;
  assert.equal(api.programOrder({type:'train'}),null);
  assert.deepEqual(api.programOrderFor('train'),order);
});
