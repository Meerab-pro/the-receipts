const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DATA, fillFilings } = require('../js/data.js');
const F = require('../js/filings.js');

const packed = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'filings.json'), 'utf8'));

test('the index ships without any figures in it', () => {
  assert.ok(DATA.organizations.length > 100);
  assert.ok(DATA.organizations.every(o => o.filings === null),
    'a charity arrived with its figures already attached');
});

test('every charity in the index has its figures on file', () => {
  const missing = DATA.organizations.filter(o => !packed[String(o.ein)]);
  assert.strictEqual(missing.length, 0,
    missing.length + ' charities have no filings, first: ' + (missing[0] || {}).name);
});

test('the index year count matches the figures', () => {
  let n = 0;
  for (const o of DATA.organizations) n += packed[String(o.ein)][0].length;
  assert.strictEqual(n, DATA.totalFiledYears);
});

test('the index says how many years each charity has, and it is right', () => {
  for (const o of DATA.organizations.slice(0, 500)) {
    assert.strictEqual(o.filedYears, packed[String(o.ein)][0].length, o.name);
  }
});

test('nobody is in the index with too few years to be usable', () => {
  const thin = DATA.organizations.filter(o => o.filedYears < F.MIN_FILINGS);
  assert.strictEqual(thin.length, 0, thin.length + ' charities are below the minimum');
});

test('filling in a charity turns thousands back into dollars', () => {
  const o = Object.assign({}, DATA.organizations[0]);
  const p = packed[String(o.ein)];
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
  assert.strictEqual(o.filings[0].totassetsend, null);
});

test('filling in nothing returns nothing rather than inventing a year', () => {
  const o = { ein: 1, name: 'x', filings: null };
  assert.strictEqual(fillFilings(o, undefined), null);
  assert.strictEqual(o.filings, null);
  assert.throws(() => fillFilings(null, [[2020], [1], [1], [1]]), /no charity to fill/);
});

test('a filled charity measures the same as one built by hand', () => {
  const o = Object.assign({}, DATA.organizations.find(x => x.filedYears >= 6));
  fillFilings(o, packed[String(o.ein)]);
  const m = F.measure(o, 2026);
  assert.strictEqual(m.enough, true);
  assert.strictEqual(m.count, o.filedYears);
  assert.ok(m.year >= m.firstYear);
});

test('searching works on the index alone, before any figures load', () => {
  assert.ok(DATA.organizations.every(o => o.filings === null));
  const hits = F.find(DATA, 'red cross', 5);
  assert.ok(hits.length >= 1, 'search found nothing with only the index loaded');
});
