const assert = require('node:assert/strict');
const test = require('node:test');
const FeelDiary = require('../feel.js');

test('migrates empty, array, map and single legacy shapes without inventing pain', () => {
  assert.deepEqual(FeelDiary.migrate(null), []);
  assert.deepEqual(FeelDiary.migrate([]), []);
  const fromMap = FeelDiary.migrate({
    a: { at: '2026-01-02T10:00', note: 'устала' },
    b: { date: '2026-01-01', pain: 3 }
  });
  assert.equal(fromMap.length, 2);
  assert.equal(fromMap[0].at.startsWith('2026-01-01'), true);
  assert.equal(fromMap[0].pain, 3);
  assert.equal(fromMap[1].note, 'устала');
  assert.equal('pain' in fromMap[1], false);
  const one = FeelDiary.migrate({ at: '2026-03-04', loc: 'поясница' });
  assert.equal(one.length, 1);
  assert.equal(one[0].loc, 'поясница');
});

test('supports several entries per day and backdated edit/delete', () => {
  let store = [];
  store = FeelDiary.upsert(store, { id: '1', at: '2026-05-01T09:00', pain: 2, note: 'утро' });
  store = FeelDiary.upsert(store, { id: '2', at: '2026-05-01T21:00', pain: 5, note: 'вечер' });
  store = FeelDiary.upsert(store, { id: '3', at: '2026-04-30T12:00', character: 'ноющая' });
  assert.equal(FeelDiary.byDay(store, '2026-05-01').length, 2);
  store = FeelDiary.upsert(store, { id: '3', at: '2026-04-29T18:30', character: 'острая', loc: 'шея' });
  assert.equal(FeelDiary.byDay(store, '2026-04-30').length, 0);
  assert.equal(FeelDiary.byDay(store, '2026-04-29')[0].character, 'острая');
  store = FeelDiary.remove(store, '1');
  assert.equal(FeelDiary.byDay(store, '2026-05-01').length, 1);
  assert.equal(FeelDiary.byDay(store, '2026-05-01')[0].id, '2');
});

test('all fields except date stay optional and clamp pain', () => {
  const e = FeelDiary.normalize({ at: '2026-01-01', pain: 99, side: 'left' });
  assert.equal(e.pain, 10);
  assert.equal(e.side, 'left');
  assert.equal(FeelDiary.normalize({ at: '2026-01-01', pain: '' }).pain, undefined);
  assert.equal(FeelDiary.normalize({ note: 'без даты' }), null);
});

test('cloud filter omits feel diary unless consent is on; local snapshot stays full', () => {
  const data = {
    'back-routine-log-v1': '{"2026-01-01":16}',
    'back-routine-rec-v1': '{}',
    [FeelDiary.KEY]: '[{"id":"1","at":"2026-01-01T12:00","pain":4}]',
    'back-routine-feel-cloud-v1': 'false'
  };
  const local = FeelDiary.filterCloudData(data, true);
  assert.equal(local[FeelDiary.KEY], data[FeelDiary.KEY]);
  const cloudOff = FeelDiary.filterCloudData(data, false);
  assert.equal(FeelDiary.KEY in cloudOff, false);
  assert.equal(cloudOff['back-routine-log-v1'], data['back-routine-log-v1']);
  const cloudOn = FeelDiary.filterCloudData(data, true);
  assert.equal(cloudOn[FeelDiary.KEY], data[FeelDiary.KEY]);
});

test('backdated edit keeps other entries and allows several per day', () => {
  let store = FeelDiary.migrate([
    { id: 'a', at: '2026-02-01T10:00', pain: 1 },
    { id: 'b', at: '2026-02-01T18:00', pain: 2 },
    { id: 'c', at: '2026-02-03T09:00', note: 'позже' }
  ]);
  store = FeelDiary.upsert(store, { id: 'c', at: '2026-01-15T21:15', note: 'задним числом', pain: 7 });
  assert.equal(FeelDiary.byDay(store, '2026-02-03').length, 0);
  assert.equal(FeelDiary.byDay(store, '2026-01-15')[0].pain, 7);
  assert.equal(FeelDiary.byDay(store, '2026-02-01').length, 2);
  assert.equal(store.find(e => e.id === 'a').pain, 1);
});
