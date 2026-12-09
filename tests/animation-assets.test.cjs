const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p));

test('each exercise card points to exactly one cached GIF and a still image', () => {
  const html = read('index.html').toString('utf8');
  const js = read('anim.js').toString('utf8');
  const sw = read('sw.js').toString('utf8');
  const cards = [...html.matchAll(/<div class="card" data-id="(\d+)"/g)].map(m=>Number(m[1]));
  const demos = [...html.matchAll(/<details class="demo" data-ex="(\d+)"/g)].map(m=>Number(m[1]));
  const ids = text => JSON.parse(text.match(/\b(?:GIFS|DEMOS)=(\[[\d,\s]+\])/)[1]);
  const sort = list => [...list].sort((a,b)=>a-b);
  assert.equal(cards.length,18);
  assert.deepEqual(sort(demos),sort(cards));
  assert.deepEqual(sort(ids(js)),sort(cards));
  assert.deepEqual(sort(ids(sw)),sort(cards));
  for (const id of cards) {
    const gif = read('gif/ex-'+id+'.gif');
    const still = read('gif/ex-'+id+'-still.webp');
    assert.match(gif.subarray(0,6).toString(),/^GIF8[79]a$/);
    assert.deepEqual([gif.readUInt16LE(6),gif.readUInt16LE(8)],[416,416]);
    assert.ok(gif.includes(Buffer.from('NETSCAPE2.0')));
    assert.equal(still.subarray(0,4).toString(),'RIFF');
    assert.equal(still.subarray(8,12).toString(),'WEBP');
    assert.equal(still.includes(Buffer.from('ANIM')),false);
  }
});
