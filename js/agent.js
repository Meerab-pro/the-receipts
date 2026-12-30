// agent.js — runs the agent and shows its working: find the charity, open its
// filings, measure what is measurable, check how old the newest one is, and
// report. It stops out loud when it cannot answer.

(function () {
  'use strict';

  const form = document.getElementById('form');
  const input = document.getElementById('who');
  const go = document.getElementById('go');
  const agentEl = document.getElementById('agent');
  const resultEl = document.getElementById('result');
  const stackEl = document.getElementById('stack');
  const capEl = document.getElementById('stack-cap');

  document.getElementById('overhead').textContent = OVERHEAD_REFUSAL;

  const nOrgs = DATA.organizations.length;
  const nYears = DATA.organizations.reduce((a, o) => a + o.filings.length, 0);
  document.getElementById('counts').textContent =
    nOrgs.toLocaleString() + ' charities, ' + nYears.toLocaleString() +
    ' filed years, collected ' + DATA.source.fetched + '.';

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GAP = still ? 0 : 280;
  const TODAY = new Date().getFullYear();

  const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 6.5 4.5 9.5 10.5 2.5"/></svg>';
  const BANG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.2V7 M6 9.3v.2"/></svg>';

  const esc = s => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let runId = 0;

  function step(html, kind) {
    const d = document.createElement('div');
    d.className = 'step ' + (kind || 'done');
    d.innerHTML = '<span class="dot">' + (kind === 'stop' ? BANG : TICK) +
                  '</span><span>' + html + '</span>';
    agentEl.appendChild(d);
  }

  // ---- the stack of filings, one sheet per filed year, in real 3D ----
  function drawStack(m) {
    stackEl.innerHTML = '';
    if (!m || !m.enough) {
      capEl.textContent = 'one sheet for every year they filed';
      return;
    }
    const rows = m.series.filter(r => r.exp !== null);
    if (!rows.length) return;
    const max = Math.max.apply(null, rows.map(r => r.exp));
    rows.forEach((r, i) => {
      const s = document.createElement('div');
      // width tracks that year's spending, so a thin sheet is a smaller year
      const scale = max > 0 ? Math.max(0.3, Math.sqrt(r.exp / max)) : 1;
      const w = Math.round(230 * scale), h = Math.round(150 * scale);
      s.className = 'sheet' + (r.rev !== null && r.rev < r.exp ? ' short' : '');
      s.style.width = w + 'px';
      s.style.height = h + 'px';
      s.style.marginLeft = (-w / 2) + 'px';
      s.style.marginTop = (-h / 2) + 'px';
      s.style.transform = 'translateZ(' + (i * 7) + 'px)';
      stackEl.appendChild(s);
    });
    const short = rows.filter(r => r.rev !== null && r.rev < r.exp).length;
    capEl.innerHTML = '<b>' + rows.length + '</b> filed years' +
      (short ? ' · <b>' + short + '</b> where money out beat money in (gold)' : '');
  }

  function money(n) {
    if (n === null || n === undefined) return 'not stated';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'bn';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'm';
    if (a >= 1e3) return '$' + Math.round(n / 1e3).toLocaleString() + 'k';
    return '$' + Math.round(n).toLocaleString();
  }

  // money in against money out, year by year
  function chart(m) {
    const rows = m.series.filter(r => r.rev !== null || r.exp !== null);
    if (rows.length < 2) return '';
    const W = 640, H = 150, pad = 18;
    const vals = [];
    rows.forEach(r => { if (r.rev !== null) vals.push(r.rev); if (r.exp !== null) vals.push(r.exp); });
    const max = Math.max.apply(null, vals) || 1;
    const x = i => pad + (i * (W - pad * 2)) / (rows.length - 1);
    const y = v => H - pad - (v / max) * (H - pad * 2);
    const path = key => {
      let d = '', open = false;
      rows.forEach((r, i) => {
        const v = r[key];
        if (v === null) { open = false; return; }
        d += (open ? ' L' : ' M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
        open = true;
      });
      return d.trim();
    };
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" ' +
      'aria-label="Money in and money out for each filed year">' +
      // money out is drawn wider and underneath, so when the two lines sit on
      // top of each other you can still see that both are there
      '<path d="' + path('exp') + '" fill="none" stroke="#8ea2c8" stroke-width="6" ' +
      'stroke-opacity=".55" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<path d="' + path('rev') + '" fill="none" stroke="#5ad1a0" stroke-width="2.4" ' +
      'stroke-linejoin="round" stroke-linecap="round"/>' +
      '<text x="' + pad + '" y="' + (H - 3) + '" fill="#93a0ba" font-size="12">' +
      rows[0].y + '</text>' +
      '<text x="' + (W - pad) + '" y="' + (H - 3) + '" fill="#93a0ba" font-size="12" ' +
      'text-anchor="end">' + rows[rows.length - 1].y + '</text>' +
      '</svg>' +
      '<p class="legend"><span><i class="in">●</i> money in</span>' +
      '<span><i class="out">●</i> money out</span></p>';
  }

  function refuse(title, says) {
    resultEl.innerHTML = '<div class="card refuse"><h2>' + esc(title) + '</h2>' +
      '<p class="big">' + esc(says) + '</p></div>';
  }

  async function run(query) {
    const me = ++runId;
    agentEl.innerHTML = '';
    resultEl.innerHTML = '';
    go.disabled = true;
    const alive = () => me === runId;

    step('Looking for <b>' + esc(query) + '</b> among ' + nOrgs.toLocaleString() +
         ' charities I hold filings for.');
    await wait(GAP); if (!alive()) return;

    const hits = find(DATA, query, 6);

    if (!hits.length) {
      step('<b>Not in my records.</b>', 'stop');
      await wait(GAP); if (!alive()) return;
      step('I will not go and guess at one that sounds similar.', 'stop');
      drawStack(null);
      refuse('No filings here',
        'I hold filings for ' + nOrgs.toLocaleString() + ' US charities, and this is not ' +
        'one of them. That does not mean it is not real — only that I have nothing ' +
        'filed to show you, so I am not going to describe it.');
      go.disabled = false;
      return;
    }

    if (hits.length > 1 && norm(hits[0].name) !== norm(query)) {
      step('Found <b>' + hits.length + '</b> that could be it. I am not picking for you.');
      resultEl.innerHTML = '<div class="card"><h2>Which one did you mean?</h2>' +
        '<div class="picks">' + hits.map((o, i) =>
          '<button class="pick" type="button" data-i="' + i + '">' + esc(o.name) +
          '<span>' + esc([o.city, o.state].filter(Boolean).join(', ')) +
          ' · EIN ' + o.ein + '</span></button>').join('') + '</div></div>';
      resultEl.querySelectorAll('.pick').forEach(b => {
        b.addEventListener('click', () => show(hits[+b.dataset.i]));
      });
      go.disabled = false;
      return;
    }
    show(hits[0]);
  }

  async function show(o) {
    const me = ++runId;
    const alive = () => me === runId;
    agentEl.innerHTML = '';
    resultEl.innerHTML = '';
    go.disabled = true;

    step('Opened the filings for <b>' + esc(o.name) + '</b>' +
         (o.state ? ', ' + esc(o.state) : '') + '.');
    await wait(GAP); if (!alive()) return;

    const m = measure(o, TODAY);

    if (!m.enough) {
      step('Only <b>' + m.count + '</b> filed year' + (m.count === 1 ? '' : 's') +
           ' on record. I need at least ' + m.need + '.', 'stop');
      await wait(GAP); if (!alive()) return;
      step('A run that short cannot show a direction, so I am not drawing one.', 'stop');
      drawStack(null);
      refuse('Not enough filed years',
        'I have ' + m.count + ' year' + (m.count === 1 ? '' : 's') + ' for ' + o.name +
        '. Anything I said about a trend from that would be me filling in gaps.');
      go.disabled = false;
      return;
    }

    step('Read <b>' + m.count + ' filed years</b>, ' + m.firstYear + ' to ' + m.year + '.');
    await wait(GAP); if (!alive()) return;

    drawStack(m);

    step('Counted the years where money in covered money out: <b>' +
         m.surplusYears + ' of ' + m.usableYears + '</b>.');
    await wait(GAP); if (!alive()) return;

    const fr = freshness(m);
    step('Checked how old the newest filing is: <b>' + m.year + '</b>. ' +
         (m.staleYears > 1 ? '<b>' + m.staleYears + ' years behind today.</b>' : 'As fresh as it gets.'),
         m.staleYears > 1 ? 'stop' : 'done');
    await wait(GAP); if (!alive()) return;

    step('Reporting the figures as filed. <b>I am not scoring them.</b>');

    const facts = plainFacts(m);
    const trendLine = m.trendPct === null ? '' :
      '<p class="note" style="margin-top:16px">Money coming in over the last three filed ' +
      'years is <b>' + (m.trendPct >= 0 ? 'up' : 'down') + ' ' +
      Math.abs(m.trendPct).toFixed(0) + '%</b> on the three years before them.</p>';

    resultEl.innerHTML =
      '<div class="card">' +
        '<p class="who">' + esc(o.name) + '</p>' +
        '<p class="where">' + esc([o.city, o.state].filter(Boolean).join(', ')) +
        ' · EIN ' + o.ein + ' · last filed for <b>' + m.year + '</b></p>' +
        chart(m) +
      '</div>' +
      '<div class="card"><h2>Off their own Form 990, year ' + m.year + '</h2>' +
        '<dl class="facts">' + facts.map(f =>
          '<dt>' + esc(f.k) + '</dt><dd>' + esc(f.v) + '</dd>').join('') + '</dl>' +
        trendLine +
      '</div>' +
      '<div class="card"><h2>How old this is</h2>' +
        '<p class="note' + (m.staleYears > 1 ? ' stale' : '') + '">' + esc(fr.says) + '</p>' +
      '</div>';

    go.disabled = false;
  }

  form.addEventListener('submit', e => { e.preventDefault(); run(input.value); });
  document.querySelectorAll('.eg').forEach(b => {
    b.addEventListener('click', () => { input.value = b.textContent.trim(); run(input.value); });
  });

  run(input.value);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
