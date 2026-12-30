// filings.js — reads what a charity put on its own IRS Form 990.
// It reports. It does not rank, score, recommend or warn.

// The three biggest charity raters asked people to stop judging charities by
// overhead in a joint open letter, "The Overhead Myth" (2013). So this refuses
// to compute that ratio, and says why, rather than quietly obliging.
const OVERHEAD_REFUSAL =
  'I will not score a charity on overhead. In 2013 the three largest charity ' +
  'raters — Charity Navigator, GuideStar and the BBB Wise Giving Alliance — ' +
  'wrote jointly to donors asking them to stop using that ratio, because it ' +
  'tells you nothing about whether the work succeeds and it punishes charities ' +
  'for paying staff and keeping records. These filings are reported here as ' +
  'filed, and left for you to read.';

const MIN_FILINGS = 4;

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|of|for|and|inc|incorporated|foundation|fund|usa|us|national|international|america|american)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Find charities whose name looks like what was typed. Returns best first.
function find(data, query, limit) {
  const q = norm(query);
  if (!q) return [];
  const qt = q.split(' ').filter(Boolean);
  const out = [];
  for (const o of data.organizations) {
    const n = norm(o.name);
    if (!n) continue;
    let score = 0;
    if (n === q) score = 1000;
    else if (n.indexOf(q) === 0) score = 600;
    else if (n.indexOf(q) !== -1) score = 400;
    const nt = n.split(' ');
    let hits = 0;
    for (const t of qt) if (nt.indexOf(t) !== -1) hits++;
    if (qt.length) score += (hits / qt.length) * 300;
    // a charity whose every word you typed is a strong match
    if (hits === qt.length && qt.length > 0) score += 120;
    if (score > 150) out.push({ org: o, score: score });
  }
  out.sort((a, b) => b.score - a.score || a.org.name.length - b.org.name.length);
  return out.slice(0, limit || 6).map(x => x.org);
}

const num = v => (typeof v === 'number' && isFinite(v) ? v : null);

// Everything measurable, with nothing inferred. Values that are missing on the
// filing come back null rather than zero, because zero is a claim.
function measure(org, todayYear) {
  if (!org || !Array.isArray(org.filings)) throw new Error('not a charity record');
  const f = org.filings.filter(r => num(r.tax_prd_yr) !== null)
                       .slice().sort((a, b) => a.tax_prd_yr - b.tax_prd_yr);
  if (f.length < MIN_FILINGS) {
    return { enough: false, count: f.length, need: MIN_FILINGS };
  }
  const last = f[f.length - 1];
  const first = f[0];
  const year = last.tax_prd_yr;

  // Years where what came in covered what went out. Only years where the
  // filing carries both numbers can be counted at all.
  let usable = 0, surplus = 0;
  for (const r of f) {
    const rev = num(r.totrevenue), exp = num(r.totfuncexpns);
    if (rev === null || exp === null) continue;
    usable++;
    if (rev >= exp) surplus++;
  }

  // How long the money already on the books would cover a year like the last
  // one. Total assets, NOT cash: buildings and restricted gifts are in here.
  const exp = num(last.totfuncexpns), assets = num(last.totassetsend);
  const monthsOfAssets = (exp && exp > 0 && assets !== null)
    ? (assets / (exp / 12)) : null;

  // Direction of travel: the mean of the last three filed years against the
  // mean of the three before them. Needs six usable years or it stays null.
  let trendPct = null;
  const revs = f.map(r => num(r.totrevenue));
  if (revs.length >= 6 && revs.slice(-6).every(v => v !== null)) {
    const recent = revs.slice(-3).reduce((a, b) => a + b, 0) / 3;
    const older = revs.slice(-6, -3).reduce((a, b) => a + b, 0) / 3;
    if (older > 0) trendPct = ((recent - older) / older) * 100;
  }

  return {
    enough: true,
    year, staleYears: todayYear - year,
    firstYear: first.tax_prd_yr, count: f.length,
    revenue: num(last.totrevenue),
    expenses: exp,
    assets: assets,
    gifts: num(last.gftgrntsrcvd170),
    officerPay: num(last.compnsatncurrofcr),
    usableYears: usable,
    surplusYears: surplus,
    deficitYears: usable - surplus,
    monthsOfAssets: monthsOfAssets,
    trendPct: trendPct,
    series: f.map(r => ({ y: r.tax_prd_yr, rev: num(r.totrevenue), exp: num(r.totfuncexpns) }))
  };
}

// Refused on purpose. Kept as a named function so the refusal is part of the
// code, not an omission somebody could mistake for an oversight.
function overheadRatio() {
  return { ok: false, why: 'overhead', says: OVERHEAD_REFUSAL };
}

// The facts in sentences, still with no verdict attached.
function plainFacts(m) {
  if (!m.enough) return [];
  const out = [];
  const money = n => {
    if (n === null) return 'not stated';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + ' billion';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + ' million';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + ' thousand';
    return '$' + Math.round(n);
  };
  out.push({ k: 'Money in, last filed year', v: money(m.revenue) });
  out.push({ k: 'Money out, same year', v: money(m.expenses) });
  out.push({ k: 'What they held at year end', v: money(m.assets) });
  out.push({
    k: 'Years where money in covered money out',
    v: m.surplusYears + ' of ' + m.usableYears
  });
  out.push({
    k: 'Months that year-end assets would cover',
    v: m.monthsOfAssets === null ? 'not stated'
       : (r => r + (r === 1 ? ' month' : ' months') + ' of spending')(Math.round(m.monthsOfAssets))
  });
  out.push({
    k: 'Money in, last 3 years vs 3 before',
    v: m.trendPct === null ? 'not enough filed years'
       : (m.trendPct >= 0 ? 'up ' : 'down ') + Math.abs(m.trendPct).toFixed(0) + '%'
  });
  return out;
}

// How old the newest filing is. Form 990s arrive late; saying so is the point.
function freshness(m) {
  if (!m.enough) return null;
  return {
    year: m.year,
    staleYears: m.staleYears,
    says: m.staleYears <= 1
      ? 'That is the most recent filing there is.'
      : 'That is ' + m.staleYears + ' years old. Form 990s are filed months after a '
        + 'year ends and published later still, so nothing here describes what the '
        + 'charity is doing right now.'
  };
}

if (typeof module !== 'undefined') {
  module.exports = { OVERHEAD_REFUSAL, MIN_FILINGS, norm, find, measure,
                     overheadRatio, plainFacts, freshness };
}
