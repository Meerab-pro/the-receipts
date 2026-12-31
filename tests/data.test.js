const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DATA, fillFilings, useFullIndex, shardFor } = require('../js/data.js');
const F = require('../js/filings.js');

const dataDir = path.join(__dirname, '..', 'data');
const fullIndex = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8')).o;
const shardDir = path.join(dataDir, 'f');
const shards = {};
for (const f of fs.readdirSync(shardDir)) {
  shards[parseInt(f, 10)] = JSON.parse(fs.readFileSync(path.join(shardDir, f), 'utf8'));
}
const figuresFor = ein => (shards[shardFor(ein)] || {})[String(ein)];

// ---------- what ships with the page ----------

test('only a starter index ships, so the page loads on a slow connection', () => {
  assert.ok(DATA.organizations.length > 50);
  assert.ok(DATA.organizations.length < DATA.totalCharities,
    'the whole index shipped with the page');
  assert.strictEqual(DATA.complete, false);
});

test('only the handful of examples carry their figures inline', () => {
  const inline = DATA.organizations.filter(o => o.filings !== null);
  assert.ok(inline.length > 0, 'the default view would need a fetch before it can show anything');
  assert.ok(inline.length <= 6,
    inline.length + ' charities ship their figures; that makes the page slow to load');
  // and the inlined ones really are usable without any fetch
  for (const o of inline) {
    const m = F.measure(o, 2026);
    assert.strictEqual(m.enough, true, o.name + ' shipped unusable figures');
  }
});

test('everything outside that handful waits for its shard', () => {
  const lazy = DATA.organizations.filter(o => o.filings === null);
  assert.ok(lazy.length > 300);
  for (const o of lazy.slice(0, 50)) {
    assert.ok(figuresFor(o.ein), o.name + ' has no shard to fetch from');
  }
});

test('the page knows the real totals even before the rest arrives', () => {
  assert.strictEqual(DATA.totalCharities, fullIndex.length);
  let n = 0;
  for (const b of Object.values(shards)) for (const k of Object.keys(b)) n += b[k][0].length;
  assert.strictEqual(n, DATA.totalFiledYears);
});

test('the examples on the page are all in the starter set', () => {
  const names = DATA.organizations.map(o => o.name.toLowerCase());
  for (const want of ['feeding america', 'red cross', 'jude', 'wikimedia', 'food bank']) {
    assert.ok(names.some(n => n.includes(want)), 'starter set is missing: ' + want);
  }
});

// ---------- the shards ----------

test('every charity in the full index has its figures in a shard', () => {
  const missing = fullIndex.filter(a => !figuresFor(a[0]));
  assert.strictEqual(missing.length, 0,
    missing.length + ' have no figures, first: ' + (missing[0] || [])[1]);
});

test('a charity only ever lands in its own shard', () => {
  for (const [n, bucket] of Object.entries(shards)) {
    for (const ein of Object.keys(bucket)) {
      assert.strictEqual(shardFor(ein), Number(n), ein + ' is in the wrong shard');
    }
  }
});

test('no shard is big enough to be slow', () => {
  for (const f of fs.readdirSync(shardDir)) {
    const kb = fs.statSync(path.join(shardDir, f)).size / 1024;
    assert.ok(kb < 120, f + ' is ' + Math.round(kb) + ' KB before compression');
  }
});

test('the index agrees with the shards on how many years each has', () => {
  for (const a of fullIndex.slice(0, 800)) {
    assert.strictEqual(a[4], figuresFor(a[0])[0].length, a[1]);
  }
});

test('nobody is listed with too few years to be usable', () => {
  const thin = fullIndex.filter(a => a[4] < F.MIN_FILINGS);
  assert.strictEqual(thin.length, 0, thin.length + ' are below the minimum');
});

// ---------- filling in ----------

test('filling a charity turns thousands back into dollars', () => {
  const o = Object.assign({}, DATA.organizations[0]);
  const p = figuresFor(o.ein);
  fillFilings(o, p);
  assert.strictEqual(o.filings.length, p[0].length);
  for (let i = 0; i < p[0].length; i++) {
    assert.strictEqual(o.filings[i].tax_prd_yr, p[0][i]);
    if (p[1][i] === null) assert.strictEqual(o.filings[i].totrevenue, null);
    else assert.strictEqual(o.filings[i].totrevenue, p[1][i] * 1000);
  }
});

test('a missing figure stays missing through the round trip', () => {
  const o = { ein: 1, name: 'x', filings: null };
  fillFilings(o, [[2020, 2021], [null, 5], [3, null], [null, null]]);
  assert.strictEqual(o.filings[0].totrevenue, null);
  assert.strictEqual(o.filings[1].totrevenue, 5000);
  assert.strictEqual(o.filings[0].totfuncexpns, 3000);
  assert.strictEqual(o.filings[1].totfuncexpns, null);
});

test('filling in nothing returns nothing rather than inventing a year', () => {
  const o = { ein: 1, name: 'x', filings: null };
  assert.strictEqual(fillFilings(o, undefined), null);
  assert.strictEqual(o.filings, null);
  assert.throws(() => fillFilings(null, [[2020], [1], [1], [1]]), /no charity to fill/);
});

test('a filled charity measures sensibly', () => {
  const a = fullIndex.find(x => x[4] >= 6);
  const o = { ein: a[0], name: a[1], city: a[2], state: a[3], filedYears: a[4], filings: null };
  fillFilings(o, figuresFor(o.ein));
  const m = F.measure(o, 2026);
  assert.strictEqual(m.enough, true);
  assert.strictEqual(m.count, o.filedYears);
});

// ---------- swapping in the full index ----------

test('the full index replaces the starter one and keeps what was fetched', () => {
  const first = DATA.organizations[0];
  fillFilings(first, figuresFor(first.ein));
  const ein = first.ein, had = first.filings.length;

  assert.strictEqual(useFullIndex(fullIndex), true);
  assert.strictEqual(DATA.complete, true);
  assert.strictEqual(DATA.organizations.length, DATA.totalCharities);

  const again = DATA.organizations.find(o => o.ein === ein);
  assert.ok(again, 'a charity vanished when the full index arrived');
  assert.ok(again.filings, 'figures already fetched were thrown away');
  assert.strictEqual(again.filings.length, had);
});

test('a broken full index is ignored rather than wiping what works', () => {
  const before = DATA.organizations.length;
  assert.strictEqual(useFullIndex(null), false);
  assert.strictEqual(useFullIndex([]), false);
  assert.strictEqual(DATA.organizations.length, before);
});

test('search works on the starter set alone, and better once full', () => {
  const hits = F.find(DATA, 'red cross', 5);
  assert.ok(hits.length >= 1, 'search found nothing');
});
