const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/filings.js');

// A made-up charity, so the maths is checked against numbers I control.
function org(name, rows) {
  return { ein: 1, name, city: 'Town', state: 'NY', ntee_code: 'P20', subseccd: 3,
           filings: rows };
}
const row = (y, rev, exp, assets) => ({
  tax_prd_yr: y, totrevenue: rev, totfuncexpns: exp, totassetsend: assets,
  gftgrntsrcvd170: null, compnsatncurrofcr: null });

const steady = org('Steady House', [
  row(2018, 100, 90, 600), row(2019, 100, 95, 620), row(2020, 110, 100, 640),
  row(2021, 120, 110, 660), row(2022, 130, 120, 680), row(2023, 140, 130, 700)
]);

// ---------- the refusal is the feature ----------

test('it refuses to score a charity on overhead', () => {
  const r = F.overheadRatio();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'overhead');
  assert.match(r.says, /Charity Navigator/);
  assert.match(r.says, /BBB Wise Giving Alliance/);
  assert.strictEqual(r.ratio, undefined, 'it handed back a ratio anyway');
});

test('nothing in the module computes an overhead ratio', () => {
  const src = require('fs').readFileSync(require.resolve('../js/filings.js'), 'utf8');
  // a ratio of program spend to total spend is exactly what must not appear
  assert.ok(!/progsrvcexpns|program\s*\/\s*total|overheadPct|efficiencyRatio/i.test(src));
});

// ---------- it will not say anything is good or bad ----------

test('no verdict words anywhere in what it outputs', () => {
  const m = F.measure(steady, 2026);
  const text = JSON.stringify([F.plainFacts(m), F.freshness(m), F.overheadRatio()]);
  const verdicts = /\b(best|worst|good charity|bad charity|recommend|you should donate|scam|trustworthy|efficient|wasteful|avoid)\b/i;
  assert.ok(!verdicts.test(text), 'it passed judgement: ' + text.slice(0, 200));
});

// ---------- the measurements ----------

test('counts the years where money in covered money out', () => {
  const m = F.measure(steady, 2026);
  assert.strictEqual(m.enough, true);
  assert.strictEqual(m.usableYears, 6);
  assert.strictEqual(m.surplusYears, 6);
  assert.strictEqual(m.deficitYears, 0);
});

test('spots the years that did not cover themselves', () => {
  const shaky = org('Shaky Trust', [
    row(2019, 80, 100, 300), row(2020, 90, 100, 280),
    row(2021, 120, 100, 300), row(2022, 70, 110, 250), row(2023, 95, 100, 240)
  ]);
  const m = F.measure(shaky, 2026);
  assert.strictEqual(m.usableYears, 5);
  assert.strictEqual(m.surplusYears, 1);
  assert.strictEqual(m.deficitYears, 4);
});

test('months of assets is assets divided by a month of spending', () => {
  const m = F.measure(steady, 2026);
  // 2023: assets 700, expenses 130 -> 700 / (130/12) = 64.6 months
  assert.ok(Math.abs(m.monthsOfAssets - 64.615) < 0.01, String(m.monthsOfAssets));
});

test('the trend compares the last three filed years with the three before', () => {
  const m = F.measure(steady, 2026);
  // (130+120+140... ) last3 = (120+130+140)/3 = 130; prior3 = (100+100+110)/3 = 103.33
  assert.ok(Math.abs(m.trendPct - 25.806) < 0.01, String(m.trendPct));
});

test('no trend is claimed without six filed years', () => {
  const short = org('Short Record', [
    row(2020, 100, 90, 500), row(2021, 110, 95, 520),
    row(2022, 120, 100, 540), row(2023, 130, 110, 560)
  ]);
  assert.strictEqual(F.measure(short, 2026).trendPct, null);
});

test('a missing figure stays missing and is never read as zero', () => {
  const gappy = org('Gappy Aid', [
    row(2019, null, 100, 400), row(2020, 100, null, 420),
    row(2021, 110, 100, 440), row(2022, 120, 110, 460), row(2023, 130, 120, 480)
  ]);
  const m = F.measure(gappy, 2026);
  assert.strictEqual(m.usableYears, 3, 'it counted a year that was missing a number');
  const facts = F.plainFacts(m);
  assert.ok(facts.every(f => f.v !== '$0'), 'a missing figure was shown as zero');
});

test('assets with no expenses figure gives no months, not infinity', () => {
  const o = org('No Spend', [
    row(2019, 100, 90, 400), row(2020, 100, 95, 400),
    row(2021, 100, 95, 400), row(2022, 100, 0, 400)
  ]);
  const m = F.measure(o, 2026);
  assert.strictEqual(m.monthsOfAssets, null);
});

// ---------- it says when it cannot say ----------

test('too few filings means it says so instead of guessing', () => {
  const thin = org('Thin Records', [row(2022, 10, 9, 20), row(2023, 11, 10, 21)]);
  const m = F.measure(thin, 2026);
  assert.strictEqual(m.enough, false);
  assert.strictEqual(m.count, 2);
  assert.strictEqual(m.need, 4);
  assert.deepStrictEqual(F.plainFacts(m), []);
  assert.strictEqual(F.freshness(m), null);
});

test('it says out loud how old the newest filing is', () => {
  const m = F.measure(steady, 2026);
  assert.strictEqual(m.year, 2023);
  assert.strictEqual(m.staleYears, 3);
  const fr = F.freshness(m);
  assert.match(fr.says, /3 years old/);
  assert.match(fr.says, /right now/);
});

test('a filing from last year is not called stale', () => {
  const m = F.measure(steady, 2024);
  assert.strictEqual(m.staleYears, 1);
  assert.match(F.freshness(m).says, /most recent filing there is/);
});

test('measure refuses rubbish input', () => {
  assert.throws(() => F.measure(null, 2026), /not a charity record/);
  assert.throws(() => F.measure({ name: 'x' }, 2026), /not a charity record/);
});

// ---------- finding the charity you meant ----------

const data = { organizations: [
  org('American National Red Cross', steady.filings),
  org('Red Cross Civitans', steady.filings),
  org('Feeding America', steady.filings),
  org('Doctors Without Borders USA Inc', steady.filings)
]};

test('an exact-ish name comes first', () => {
  assert.strictEqual(F.find(data, 'american red cross')[0].name, 'American National Red Cross');
  assert.strictEqual(F.find(data, 'feeding america')[0].name, 'Feeding America');
});

test('filler words do not break the match', () => {
  assert.strictEqual(F.find(data, 'doctors without borders')[0].name,
                     'Doctors Without Borders USA Inc');
});

test('nonsense finds nothing rather than something', () => {
  assert.deepStrictEqual(F.find(data, 'qqqq zzzz'), []);
  assert.deepStrictEqual(F.find(data, ''), []);
});
