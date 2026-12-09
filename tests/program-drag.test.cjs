const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const src = html.slice(html.indexOf('let programDrag=null;'), html.indexOf("document.getElementById('program-open').addEventListener"));

function setup(opts = {}) {
  const handlers = {}, frames = new Map(), saved = [];
  let seq = 0, panelTop = 0, captured = false;
  const hit = opts.hit || { id: 'inside' };
  const panel = {
    get scrollTop() { return panelTop; },
    set scrollTop(v) { panelTop = Math.min(1000, Math.max(0, v)); },
    getBoundingClientRect: () => ({ top: 0, bottom: 200 }),
    contains: el => opts.outsidePanel ? false : !!el,
    classList: { add() {}, remove() {} }
  };
  const list = {
    children: [],
    classList: { add() {}, remove() {} },
    get lastElementChild() { return this.children.at(-1); },
    setPointerCapture() { captured = true; },
    hasPointerCapture() { return captured; },
    releasePointerCapture() { captured = false; },
    append(row) { this.children = this.children.filter(x => x !== row); this.children.push(row); },
    insertBefore(row, target) {
      this.children = this.children.filter(x => x !== row);
      this.children.splice(this.children.indexOf(target), 0, row);
    }
  };
  const row = id => ({
    dataset: { programId: String(id) },
    parentElement: list,
    classList: { add() {}, remove() {} },
    get nextElementSibling() { return list.children[list.children.indexOf(this) + 1]; },
    getBoundingClientRect() { return { top: list.children.indexOf(this) * 50 - panelTop, height: 50 }; }
  });
  list.children = [1, 2, 3, 4, 5].map(row);
  const doc = {
    addEventListener: (n, fn) => { handlers[n] = fn; },
    querySelector: sel => sel === '.program-sheet-body' ? panel : null,
    getElementById: () => panel,
    elementFromPoint: () => hit
  };
  const api = new Function(
    'document', 'requestAnimationFrame', 'cancelAnimationFrame',
    'programOrderFor', 'programSave', 'openProgram',
    'programPlanSet', 'programPausedSet', 'programMergeActive', 'skipLoad',
    "let sheetMode='program',programMode='train';" + src + '\nreturn {finishProgramDrag,programDropShouldCancel};'
  )(
    doc,
    fn => { frames.set(++seq, fn); return seq; },
    id => frames.delete(id),
    () => [1, 2, 3, 4, 5],
    ids => { saved.push(ids); return true; },
    () => {},
    () => new Set([1, 2, 3, 4, 5]),
    () => new Set(),
    (full, active) => active,
    () => ({})
  );
  const handle = { closest: () => list.children.find(x => x.dataset.programId === '1') };
  const evt = (y, id = 1, type = 'pointermove') => ({
    pointerId: id, clientX: 10, clientY: y, button: 0, type,
    preventDefault() {}, target: { closest: () => handle }
  });
  return {
    handlers, frames, saved, api, panel, list, handle, evt,
    order: () => list.children.map(x => +x.dataset.programId),
    captured: () => captured
  };
}

test('drag preview changes order; cancel restores without persistence', () => {
  const x = setup();
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(145));
  assert.deepEqual(x.order(), [2, 3, 1, 4, 5]);
  x.handlers.pointercancel(x.evt(145, 1, 'pointercancel'));
  assert.deepEqual(x.order(), [1, 2, 3, 4, 5]);
  assert.equal(x.saved.length, 0);
  assert.equal(x.captured(), false);
});

test('edge scroll continues without another pointer event; closing cancels scheduled frame', () => {
  const x = setup();
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(190));
  const old = x.panel.scrollTop;
  const f = [...x.frames.entries()][0];
  assert.ok(f);
  x.frames.delete(f[0]);
  f[1]();
  assert.ok(x.panel.scrollTop > old);
  x.api.finishProgramDrag(null, true);
  assert.equal(x.frames.size, 0);
  assert.deepEqual(x.order(), [1, 2, 3, 4, 5]);
  assert.equal(x.saved.length, 0);
});

test('implicit capture loss on handle does not cancel list capture; drop saves once', () => {
  const x = setup();
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(145));
  x.handlers.lostpointercapture({ ...x.evt(145), target: x.handle });
  assert.deepEqual(x.order(), [2, 3, 1, 4, 5]);
  assert.equal(x.captured(), true);
  x.handlers.pointerup(x.evt(145, 1, 'pointerup'));
  x.handlers.lostpointercapture({ ...x.evt(145), target: x.list });
  assert.deepEqual(x.saved, [[2, 3, 1, 4, 5]]);
});

test('capture loss on list restores original order; foreign pointer is ignored', () => {
  const x = setup();
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(145, 2));
  assert.deepEqual(x.order(), [1, 2, 3, 4, 5]);
  x.handlers.pointermove(x.evt(145));
  x.handlers.lostpointercapture({ ...x.evt(145), target: x.list });
  assert.deepEqual(x.order(), [1, 2, 3, 4, 5]);
  assert.equal(x.saved.length, 0);
});

test('release on sheet backdrop cancels unsaved order', () => {
  const x = setup({ hit: { id: 'app-sheet' }, outsidePanel: true });
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(145));
  assert.deepEqual(x.order(), [2, 3, 1, 4, 5]);
  x.handlers.pointerup(x.evt(145, 1, 'pointerup'));
  assert.deepEqual(x.order(), [1, 2, 3, 4, 5]);
  assert.equal(x.saved.length, 0);
});

test('release inside sheet card still persists order', () => {
  const x = setup({ hit: { id: 'inside' } });
  x.handlers.pointerdown(x.evt(25, 1, 'pointerdown'));
  x.handlers.pointermove(x.evt(145));
  x.handlers.pointerup(x.evt(145, 1, 'pointerup'));
  assert.deepEqual(x.saved, [[2, 3, 1, 4, 5]]);
});

test('merge keeps paused slots while active rows reorder', () => {
  const htmlSrc = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const start = htmlSrc.indexOf('function programPlanSet(mode)');
  const end = htmlSrc.indexOf('function programRowHtml');
  const helpers = new Function(htmlSrc.slice(start, end) + '; return {programPlanSet,programPausedSet,programMergeActive};')();
  const full = [30, 1, 2, 3, 4, 5];
  const plan = new Set([1, 2, 3, 4, 5]);
  const paused = new Set([3]);
  assert.deepEqual(helpers.programMergeActive(full, [2, 1, 5, 4], plan, paused), [30, 2, 1, 3, 5, 4]);
});
