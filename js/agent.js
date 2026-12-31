// agent.js — runs the agent and shows its working: find the charity, open its
// filings, measure what is measurable, check how old the newest one is, and
// report. It stops out loud when it cannot answer.

(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const form = $('form'), input = $('who'), go = $('go'), suggestEl = $('suggest');
  const agentEl = $('agent'), resultEl = $('result');
  const stackEl = $('stack'), capEl = $('stack-cap');
  const compareCard = $('compare-card'), compareEl = $('compare');

  $('overhead').textContent = OVERHEAD_REFUSAL;

  const nTotal = DATA.totalCharities;
  const nYears = DATA.totalFiledYears;

  function sayCoverage() {
    const held = DATA.organizations.length;
    $('counts').textContent = nTotal.toLocaleString() + ' charities, ' +
      nYears.toLocaleString() + ' filed years, collected ' + DATA.source.fetched + '.';
    $('holding').textContent = DATA.complete
      ? 'Searching all ' + nTotal.toLocaleString() + ' US charities on file.'
      : 'Searching ' + held.toLocaleString() + ' of ' + nTotal.toLocaleString() +
        ' so far — still loading the rest.';
  }
  sayCoverage();

  // The full index arrives in the background. Until it does, search runs over
  // the starter set that shipped with the page, and the page says so.
  const indexReady = fetch('data/index.json')
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(j => { const ok = useFullIndex(j.o); if (ok) sayCoverage(); return ok; })
    .catch(() => false);

  function byEin(ein) {
    return DATA.organizations.find(x => String(x.ein) === String(ein));
  }

  // Figures come one shard at a time — about 13 KB, not 845 KB.
  const shardCache = {}, shardPromise = {};
  let fetchFailed = false;
  function loadShard(n) {
    if (shardCache[n]) return Promise.resolve(shardCache[n]);
    if (!shardPromise[n]) {
      shardPromise[n] = fetch('data/f/' + n + '.json')
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(j => { shardCache[n] = j; return j; })
        .catch(e => { fetchFailed = true; delete shardPromise[n]; throw e; });
    }
    return shardPromise[n];
  }

  // Make sure one charity's figures are in place before anything measures them.
  async function ensureFilings(org) {
    if (org.filings) return true;
    const shard = await loadShard(shardFor(org.ein));
    return !!fillFilings(org, shard[String(org.ein)]);
  }

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GAP = still ? 0 : 280;
  const TODAY = new Date().getFullYear();

  const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 6.5 4.5 9.5 10.5 2.5"/></svg>';
  const BANG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.2V7 M6 9.3v.2"/></svg>';

  const esc = s => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const SHORT_STATE = o => [o.city, o.state].filter(Boolean).join(', ');

  let runId = 0;
  let current = null;   // the charity on screen, so compare has something to compare to

  // ---------- suggestions, shared by both inputs ----------

  function attachSuggest(inp, list, onPick) {
    let items = [], active = -1, timer = null;

    function close() {
      list.hidden = true; list.innerHTML = '';
      items = []; active = -1;
      inp.setAttribute('aria-expanded', 'false');
      inp.removeAttribute('aria-activedescendant');
    }

    function paint() {
      list.innerHTML = items.map((o, i) =>
        '<li role="option" id="' + list.id + '-o' + i + '" class="sg' +
        (i === active ? ' on' : '') + '" aria-selected="' + (i === active) + '">' +
        '<b>' + esc(o.name) + '</b><span>' + esc(SHORT_STATE(o)) +
        ' · ' + o.filedYears + ' filed years</span></li>').join('');
      list.hidden = !items.length;
      inp.setAttribute('aria-expanded', String(!!items.length));
      if (active >= 0) inp.setAttribute('aria-activedescendant', list.id + '-o' + active);
      else inp.removeAttribute('aria-activedescendant');
      Array.prototype.forEach.call(list.children, (li, i) => {
        li.addEventListener('mousedown', e => { e.preventDefault(); onPick(items[i]); close(); });
      });
    }

    inp.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const q = inp.value.trim();
        if (q.length < 2) return close();
        items = find(DATA, q, 7);
        active = -1;
        paint();
      }, 90);
    });

    inp.addEventListener('keydown', e => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, items.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, -1); paint(); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); onPick(items[active]); close(); }
      else if (e.key === 'Escape') { close(); }
    });

    inp.addEventListener('blur', () => setTimeout(close, 120));
    return { close };
  }

  const mainSuggest = attachSuggest(input, suggestEl, o => { input.value = o.name; show(o); });

  // ---------- the stack of filings, one sheet per filed year ----------

  function drawStack(m) {
    stackEl.innerHTML = '';
    if (!m || !m.enough) { capEl.textContent = 'one sheet for every year they filed'; return; }
    const rows = m.series.filter(r => r.exp !== null);
    if (!rows.length) return;
    const max = Math.max.apply(null, rows.map(r => r.exp));
    rows.forEach((r, i) => {
      const s = document.createElement('div');
      const scale = max > 0 ? Math.max(0.3, Math.sqrt(r.exp / max)) : 1;
      const w = Math.round(230 * scale), h = Math.round(150 * scale);
      s.className = 'sheet' + (r.rev !== null && r.rev < r.exp ? ' short' : '');
      s.style.width = w + 'px'; s.style.height = h + 'px';
      s.style.marginLeft = (-w / 2) + 'px'; s.style.marginTop = (-h / 2) + 'px';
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
      'aria-label="Money in and money out for each filed year, ' + rows[0].y +
      ' to ' + rows[rows.length - 1].y + '">' +
      // money out is drawn wider and underneath, so when the two lines sit on
      // top of each other you can still see that both are there
      '<path d="' + path('exp') + '" fill="none" stroke="#8ea2c8" stroke-width="6" ' +
      'stroke-opacity=".55" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<path d="' + path('rev') + '" fill="none" stroke="#5ad1a0" stroke-width="2.4" ' +
      'stroke-linejoin="round" stroke-linecap="round"/>' +
      '<text x="' + pad + '" y="' + (H - 3) + '" fill="#93a0ba" font-size="12">' + rows[0].y + '</text>' +
      '<text x="' + (W - pad) + '" y="' + (H - 3) + '" fill="#93a0ba" font-size="12" ' +
      'text-anchor="end">' + rows[rows.length - 1].y + '</text></svg>' +
      '<p class="legend"><span><i class="in">●</i> money in</span>' +
      '<span><i class="out">●</i> money out</span></p>';
  }

  function step(html, kind) {
    const d = document.createElement('div');
    d.className = 'step ' + (kind || 'done');
    d.innerHTML = '<span class="dot">' + (kind === 'stop' ? BANG : TICK) +
                  '</span><span>' + html + '</span>';
    agentEl.appendChild(d);
  }

  function refuse(title, says) {
    resultEl.innerHTML = '<div class="card refuse"><h2>' + esc(title) + '</h2>' +
      '<p class="big">' + esc(says) + '</p></div>';
  }

  function reset() {
    agentEl.innerHTML = ''; resultEl.innerHTML = '';
    compareCard.hidden = true; compareEl.innerHTML = '';
    go.disabled = true;
  }

  // ---------- searching by what was typed ----------

  async function run(query) {
    const me = ++runId;
    reset();
    const alive = () => me === runId;

    step('Looking for <b>' + esc(query) + '</b> among ' +
         (DATA.complete ? nTotal.toLocaleString() + ' charities'
                        : DATA.organizations.length.toLocaleString() + ' charities loaded so far') +
         ' I hold filings for.');
    await wait(GAP); if (!alive()) return;

    const hits = find(DATA, query, 8);

    if (!hits.length) {
      step('<b>Not in my records.</b>', 'stop');
      await wait(GAP); if (!alive()) return;
      step('I will not go and guess at one that sounds similar.', 'stop');
      drawStack(null);
      refuse('No filings here',
        'I hold filings for ' + nTotal.toLocaleString() + ' US charities, and this is not ' +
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
          '<span>' + esc(SHORT_STATE(o)) + ' · EIN ' + o.ein +
          ' · ' + o.filedYears + ' filed years</span></button>').join('') +
        '</div></div>';
      resultEl.querySelectorAll('.pick').forEach(b => {
        b.addEventListener('click', () => show(hits[+b.dataset.i]));
      });
      go.disabled = false;
      return;
    }
    show(hits[0]);
  }

  // ---------- showing one charity ----------

  async function show(o, skipUrl) {
    const me = ++runId;
    const alive = () => me === runId;
    reset();
    current = o;

    if (!skipUrl) {
      const u = new URL(location.href);
      u.searchParams.set('c', o.ein);
      history.replaceState({ ein: o.ein }, '', u);
    }
    document.title = o.name + ' — The Receipts';

    step('Opened the filings for <b>' + esc(o.name) + '</b>' +
         (o.state ? ', ' + esc(o.state) : '') + '.');
    await wait(GAP); if (!alive()) return;

    // The figures are one download, once. Say so while it happens, rather than
    // sitting there looking broken.
    let waiting = null;
    if (!o.filings && !shardCache[shardFor(o.ein)]) {
      waiting = document.createElement('div');
      waiting.className = 'step wait';
      waiting.innerHTML = '<span class="dot spin"></span><span>Fetching the figures. ' +
        'This is <b>one download</b>, the first time only — after that it works offline.</span>';
      agentEl.appendChild(waiting);
    }
    let got = false;
    try { got = await ensureFilings(o); } catch (e) { got = false; }
    if (waiting) waiting.remove();
    if (!alive()) return;
    if (got) step('Fetched the figures: <b>' + nYears.toLocaleString() +
                  ' filed years</b>, now held on this device.');
    if (!got) {
      step(fetchFailed
        ? 'Could not fetch the figures. <b>I am not going to describe them from memory.</b>'
        : 'I hold this charity in my index but <b>not its figures</b>.', 'stop');
      drawStack(null);
      refuse('Could not read the filings',
        fetchFailed
          ? 'The file holding the figures did not load. Rather than show you numbers ' +
            'I cannot stand behind, I am showing you nothing. Reload and try again.'
          : 'I know this charity exists but I do not hold its filings, so there is ' +
            'nothing for me to report.');
      go.disabled = false;
      return;
    }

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
        '<p class="where">' + esc(SHORT_STATE(o)) + ' · EIN ' + o.ein +
        ' · last filed for <b>' + m.year + '</b></p>' +
        chart(m) +
        '<div class="rowbtns">' +
          '<button class="ghost" type="button" id="copy-link">Copy link to this charity</button>' +
          '<button class="ghost" type="button" id="open-compare">Compare with another charity</button>' +
        '</div>' +
      '</div>' +
      '<div class="card"><h2>Off their own Form 990, year ' + m.year + '</h2>' +
        '<dl class="facts">' + facts.map(f =>
          '<dt>' + esc(f.k) + '</dt><dd>' + esc(f.v) + '</dd>').join('') + '</dl>' +
        trendLine +
      '</div>' +
      '<div class="card"><h2>How old this is</h2>' +
        '<p class="note' + (m.staleYears > 1 ? ' stale' : '') + '">' + esc(fr.says) + '</p>' +
      '</div>';

    $('copy-link').addEventListener('click', e => {
      const b = e.currentTarget;
      navigator.clipboard.writeText(location.href).then(
        () => { b.textContent = 'Link copied'; setTimeout(() => b.textContent = 'Copy link to this charity', 1800); },
        () => { b.textContent = 'Could not copy — the link is in your address bar'; });
    });
    $('open-compare').addEventListener('click', openCompare);

    go.disabled = false;
  }

  // ---------- compare, which still refuses to pick a winner ----------

  function openCompare() {
    compareCard.hidden = false;
    compareEl.innerHTML =
      '<p class="note" style="margin-bottom:14px">Comparing <b>' + esc(current.name) +
      '</b> with another charity. These are different organisations doing different ' +
      'things, so the figures sit beside each other — they do not rank anybody.</p>' +
      '<div class="combo"><label class="vis" for="who2">Second charity name</label>' +
      '<input id="who2" type="text" placeholder="Start typing a second charity" ' +
      'role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="suggest2">' +
      '<ul id="suggest2" class="suggest" role="listbox" aria-label="Matching charities" hidden></ul></div>' +
      '<div id="side"></div>';
    const inp2 = $('who2');
    attachSuggest(inp2, $('suggest2'), o => { inp2.value = o.name; renderCompare(o); });
    inp2.focus();
    compareCard.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  }

  async function renderCompare(other) {
    $('side').innerHTML = '<p class="note" style="margin-top:16px">Opening the filings…</p>';
    let ok = false;
    try { ok = await ensureFilings(other) && await ensureFilings(current); }
    catch (e) { ok = false; }
    if (!ok) {
      $('side').innerHTML = '<p class="note stale" style="margin-top:16px">I could not read ' +
        'the filings for one of these, so there is nothing to put side by side.</p>';
      return;
    }
    const a = measure(current, TODAY), b = measure(other, TODAY);
    if (!a.enough || !b.enough) {
      $('side').innerHTML = '<p class="note stale" style="margin-top:16px">One of these has ' +
        'fewer than ' + MIN_FILINGS + ' filed years, so there is nothing to put side by side.</p>';
      return;
    }
    const fa = plainFacts(a), fb = plainFacts(b);
    let rows = '';
    for (let i = 0; i < fa.length; i++) {
      rows += '<tr><th scope="row">' + esc(fa[i].k) + '</th>' +
              '<td>' + esc(fa[i].v) + '</td><td>' + esc(fb[i].v) + '</td></tr>';
    }
    rows += '<tr><th scope="row">Newest filing</th><td' +
            (a.staleYears > 1 ? ' class="stale"' : '') + '>' + a.year + '</td><td' +
            (b.staleYears > 1 ? ' class="stale"' : '') + '>' + b.year + '</td></tr>';
    $('side').innerHTML =
      '<table class="side"><thead><tr><th></th>' +
      '<th scope="col">' + esc(current.name) + '</th>' +
      '<th scope="col">' + esc(other.name) + '</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<p class="note" style="margin-top:16px">Neither column is the winner. A bigger ' +
      'charity is not a better one, and a charity that spent more than it raised may ' +
      'have been doing exactly what it promised with money raised the year before.</p>';
  }

  // ---------- wiring ----------

  form.addEventListener('submit', e => { e.preventDefault(); mainSuggest.close(); run(input.value); });
  $('egs').addEventListener('click', e => {
    const b = e.target.closest('.eg');
    if (!b) return;
    input.value = b.textContent.trim();
    run(input.value);
  });

  window.addEventListener('popstate', () => startFromUrl());

  async function startFromUrl() {
    const ein = new URL(location.href).searchParams.get('c');
    if (!ein) { input.value = 'Feeding America'; run(input.value); return; }

    let o = byEin(ein);
    if (!o) {
      // A shared link can point at any of the charities on file, not just the
      // few that ship with the page. Wait for the full index rather than
      // quietly showing somebody else.
      agentEl.innerHTML = '';
      resultEl.innerHTML = '';
      go.disabled = true;
      const waiting = document.createElement('div');
      waiting.className = 'step wait';
      waiting.innerHTML = '<span class="dot spin"></span>' +
        '<span>Looking up the charity in this link…</span>';
      agentEl.appendChild(waiting);
      await indexReady;
      waiting.remove();
      o = byEin(ein);
    }
    if (o) { input.value = o.name; show(o, true); return; }

    go.disabled = false;
    agentEl.innerHTML = '';
    step('That link points at EIN <b>' + esc(ein) + '</b>.');
    step('<b>I hold no charity with that number.</b>', 'stop');
    refuse('No such charity here',
      'The link you opened names a charity I do not have on file, so there is ' +
      'nothing for me to show. I am not going to guess at a different one.');
  }
  startFromUrl();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
