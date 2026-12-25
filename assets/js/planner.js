/* Salary planner page: reads the form, asks salary-engine.js for the answers, draws them. */
(function () {
  'use strict';

  const E = window.SalaryEngine;
  const $ = id => document.getElementById(id);
  const inr = n => window.formatINR(n);
  const STORE = 'toolshub-planner-v1';
  const LONG_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
  const NOW = window.__plannerToday ? new Date(window.__plannerToday) : new Date();

  // The page leads with the question people have at that time of year, then goes back to a plain title.
  const Y = E.RULES.startYear, on = (y, m) => new Date(y, m, 1);
  const SEASON = NOW >= on(Y, 10) && NOW < on(Y + 1, 1) ? 'before' : NOW >= on(Y + 1, 1) && NOW < on(Y + 1, 3) ? 'after' : null;

  /* ---------- State ---------- */

  const EXAMPLE = {
    me: { ctc: 1800000, variable: 150000, rent: 25000, city: 'Bengaluru', basicPct: 50, pfMode: 'capped', employerNpsPct: 0, hraMonthly: null, profTax: 2400, gratuityInCtc: true, other80C: 50000, ownNps: 0, healthSelf: 20000, healthParents: 0, parentsSenior: false, homeLoanInterest: 0, otherDeductions: 0, age: 'below60' },
    plan: { regime: null, lastPayslip: null, taxSoFar: null, proofMonth: 9, bonus: 0, bonusMonth: 11, startMonth: 0, earlierIncome: 0, earlierTax: 0 },
    offers: [{ name: 'Offer A', ctc: 2300000, variable: 200000, joiningBonus: 100000, rent: 25000, city: 'Bengaluru', pfMode: 'capped' }],
    ask: 150000,
    done: {},
    tab: SEASON ? 'march' : 'take',
    example: true
  };
  const CHOICES = { city: E.RULES.hraCities.concat('Other'), pfMode: ['capped', 'full', 'none'], age: ['below60', 'senior', 'super'], regime: ['new', 'old'], tab: ['march', 'take', 'tax', 'offers'] };
  const MAX_OFFERS = 3;
  const clone = o => JSON.parse(JSON.stringify(o));

  let state = clone(EXAMPLE), shared = false;

  // Anything loaded from a link or from storage is rebuilt field by field, so odd values cannot get in.
  function clean(raw) {
    const out = clone(EXAMPLE);
    if (!raw || typeof raw !== 'object') return out;
    const take = (into, from) => {
      if (!from || typeof from !== 'object') return;
      Object.keys(into).forEach(k => {
        const v = from[k], d = into[k];
        if (v === undefined) return;
        if (CHOICES[k]) { if (CHOICES[k].includes(v)) into[k] = v; }
        else if (typeof d === 'boolean') into[k] = v === true;
        else if (k === 'name') into[k] = String(v).slice(0, 40);
        else if (v === null) { if (d === null) into[k] = null; }
        else if (isFinite(v) && Number(v) >= 0) into[k] = Math.min(Number(v), 1e10);
      });
    };
    take(out.me, raw.me);
    take(out.plan, raw.plan);
    if (Array.isArray(raw.offers)) {
      out.offers = raw.offers.slice(0, MAX_OFFERS).map(o => { const base = clone(EXAMPLE.offers[0]); take(base, o); return base; });
    }
    if (isFinite(raw.ask) && raw.ask >= 0) out.ask = Math.min(Number(raw.ask), 1e9);
    if (raw.done && typeof raw.done === 'object') Object.keys(raw.done).slice(0, 20).forEach(k => { if (raw.done[k] === true) out.done[String(k).slice(0, 20)] = true; });
    if (CHOICES.tab.includes(raw.tab)) out.tab = raw.tab;
    out.example = raw.example === true;
    return out;
  }

  function save() {
    if (shared) return; // someone else's numbers never overwrite yours
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private window: carry on without saving */ }
  }
  function load() {
    try { const s = localStorage.getItem(STORE); return s ? clean(JSON.parse(s)) : null; } catch (e) { return null; }
  }
  function encodePlan() {
    const bytes = new TextEncoder().encode(JSON.stringify({ me: state.me, plan: state.plan, offers: state.offers, ask: state.ask, tab: state.tab }));
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodePlan(text) {
    try {
      const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
      return clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))));
    } catch (e) { return null; }
  }

  /* ---------- Small helpers ---------- */

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(c => { if (c !== null && c !== undefined && c !== false) el.append(c); });
    return el;
  }
  function svg(tag, attrs, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const trim2 = n => String(Math.round(n * 100) / 100);
  function words(n) {
    if (n >= 1e7) return '₹' + trim2(n / 1e7) + ' crore';
    if (n >= 1e5) return '₹' + trim2(n / 1e5) + ' lakh';
    return inr(n);
  }
  const short = n => n >= 99.95e5 ? '₹' + trim2(n / 1e7) + 'Cr' : n >= 99500 ? '₹' + trim2(n / 1e5) + 'L' : n >= 1000 ? '₹' + Math.round(n / 1000) + 'K' : '₹' + Math.round(n);
  const regimeName = r => (r === 'old' ? 'old' : 'new') + ' regime';
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const strong = t => h('strong', {}, t);
  function fill(el, ...kids) { el.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false)); }

  function row(label, cells, cls) {
    return h('tr', { class: cls }, h('th', { scope: 'row' }, label), cells.map(c => h('td', {}, c)));
  }

  /* ---------- Money boxes: Indian commas while you type ---------- */

  const digits = s => s.replace(/\D/g, '');
  const grouped = raw => raw === '' ? '' : Number(raw).toLocaleString('en-IN');
  function formatWhileTyping(el) {
    const before = digits(el.value.slice(0, el.selectionStart)).length;
    const raw = digits(el.value).slice(0, 11);
    el.value = grouped(raw);
    let pos = 0, seen = 0;
    while (seen < before && pos < el.value.length) { if (/\d/.test(el.value[pos])) seen++; pos++; }
    if (document.activeElement === el) el.setSelectionRange(pos, pos);
    return raw === '' ? null : Number(raw);
  }
  const show = v => v === null || v === undefined || v === 0 ? '' : grouped(String(Math.round(v)));

  /* ---------- Fill the form from state ---------- */

  function option(value, label) { return h('option', { value }, label); }

  function buildSelects() {
    fill($('city'), CHOICES.city.map(c => option(c, c === 'Other' ? 'Another city' : c)));
    fill($('startMonth'), LONG_MONTHS.map((m, i) => option(i, i === 0 ? 'April or before' : m)));
    fill($('bonusMonth'), LONG_MONTHS.map((m, i) => option(i, m)));
    fill($('lastPayslip'), LONG_MONTHS.map((m, i) => option(i, m)));
  }

  // Months of the tax year that should already have a payslip. Pay usually lands around the 28th.
  function defaultLastPayslip() {
    const start = E.RULES.startYear;
    const index = (NOW.getFullYear() - start) * 12 + NOW.getMonth() - 3 - (NOW.getDate() >= 28 ? 0 : 1);
    return Math.min(11, Math.max(0, index));
  }
  const lastPayslip = () => Math.max(state.plan.startMonth, state.plan.lastPayslip === null ? defaultLastPayslip() : state.plan.lastPayslip);
  const employerRegime = () => state.plan.regime || 'new';

  function syncForm() {
    document.querySelectorAll('[data-money]').forEach(el => { el.value = show(state.me[el.dataset.money]); });
    document.querySelectorAll('[data-percent]').forEach(el => { el.value = String(state.me[el.dataset.percent]); });
    document.querySelectorAll('[data-field]').forEach(el => { el.value = state.me[el.dataset.field]; });
    document.querySelectorAll('[data-check]').forEach(el => { el.checked = state.me[el.dataset.check]; });
    document.querySelectorAll('[data-plan]').forEach(el => { el.value = show(state.plan[el.dataset.plan]); });
    $('proofMonth').value = state.plan.proofMonth;
    $('bonusMonth').value = state.plan.bonusMonth;
    $('startMonth').value = state.plan.startMonth;
    $('lastPayslip').value = lastPayslip();
    document.querySelectorAll('input[name="planRegime"]').forEach(el => { el.checked = el.value === (state.plan.regime || 'unsure'); });
    if (state.plan.regime === 'old') $('savings').open = true;
    document.querySelectorAll('[data-joined]').forEach(el => { el.hidden = state.plan.startMonth === 0; });
    $('askInHand').value = show(state.ask);
    buildOfferCards();
  }

  /* ---------- Hints beside the form ---------- */

  function renderHints(e) {
    const c = $('ctcHint'), me = state.me;
    if (me.ctc > 0 && me.ctc < 1000) {
      const meant = me.ctc * 100000;
      fill(c, 'Did you mean ', h('button', { type: 'button', class: 'btn-text', onclick: () => { state.me.ctc = meant; $('ctc').value = show(meant); changed(); } }, words(meant)), '?');
    } else if (!me.ctc) fill(c, 'Your full yearly package, for example 18,00,000.');
    else fill(c, words(me.ctc) + ' a year.' + (state.example ? ' This is an example: type yours over it.' : ''));

    const basic = e.pay.basic / 12;
    fill($('basicHint'), inr(basic) + ' a month.' + (me.basicPct < 50 ? ' The labour codes count at least half your pay for PF and gratuity.' : ''));
    const pf = e.pay.employeePf / 12;
    fill($('pfHint'), me.pfMode === 'none' ? '' : inr(pf) + ' a month from you, and the same from your employer.');
    const own = Math.min(150000, e.pay.employeePf);
    fill($('regimeHint'), state.plan.regime === 'new' ? '' : state.plan.regime === 'old' ? 'Add your rent here, and your savings and insurance below.' : 'If you never chose one at work, you are on the new regime.');
    fill($('hint80C'), own > 0 ? 'A year. Your own PF already uses ' + inr(own) + ' of the ₹1,50,000 limit.' : 'A year. The limit is ₹1,50,000 in all.');
  }

  /* ---------- Take-home ---------- */

  const PARTS = [
    ['bank', 'Reaches your bank', 'var(--c1)', false],
    ['tax', 'Income tax', 'var(--c2)', true],
    ['ownPf', 'Your PF', 'var(--c3)', true],
    ['theirPf', 'Employer PF', 'var(--c4)', true],
    ['gratuity', 'Gratuity', 'var(--c5)', true],
    ['rest', 'Professional tax', 'var(--c-rest)', true]
  ];

  function renderTake(e) {
    const best = e[e.best], p = e.pay;
    $('heroValue').textContent = inr(e.inHand);
    const note = [];
    if (e.tax < 1) note.push('You pay no income tax under the ' + regimeName(e.best) + '.');
    else if (e.saving < 1) note.push('Both tax regimes cost you the same.');
    else note.push('On the ' + regimeName(e.best) + ', which is ' + inr(e.saving) + ' a year cheaper for you.');
    if (p.variable > 0) note.push(' Your ' + inr(p.variable) + ' bonus adds about ' + inr(e.bonusAfterTax) + ' after tax.');
    fill($('heroNote'), note);

    $('splitTitle').textContent = 'Where your ' + words(p.ctc) + ' goes in a year';
    const amounts = { bank: best.cash.yearly + e.bonusAfterTax, tax: e.tax, ownPf: p.employeePf, theirPf: p.employerPf, gratuity: p.gratuity, rest: p.employerNps + e.input.profTax };
    const width = panelWidth();
    const lastName = !p.employerNps ? 'Professional tax' : !e.input.profTax ? 'Employer NPS' : 'Employer NPS and professional tax';
    const live = PARTS.filter(([k]) => amounts[k] >= 1).map(part => part[0] === 'rest' ? ['rest', lastName, part[2], part[3]] : part);
    fill($('split'), live.map(([k, name, colour, dark]) => {
      const share = amounts[k] / p.ctc, pct = Math.round(share * 100) + '%';
      const seg = h('div', { class: dark ? 'dark-ink' : null, style: 'background:' + colour + ';flex:' + Math.max(share, 0.004) + ' 1 0', tabindex: '0', role: 'img', 'aria-label': name + ': ' + inr(amounts[k]) + ', ' + pct }, share * width > 46 ? h('span', {}, pct) : null);
      return withTip(seg, $('split'), () => [name, [[colour, inr(amounts[k]), pct + ' of CTC']]]);
    }));
    fill($('splitLegend'), live.map(([k, name, colour]) => h('li', {}, h('i', { style: 'background:' + colour }), h('span', {}, name), h('b', {}, inr(amounts[k])))));

    const callout = $('pfCallout');
    const before = Math.min(p.basic / 12, 15000) * 0.12, now = p.employeePf / 12;
    callout.hidden = !(e.input.pfMode === 'capped' && now - before >= 1);
    if (!callout.hidden) fill(callout, 'If you were in this job before 17 September 2026, your PF went from ' + inr(before) + ' to ' + inr(now) + ' a month that day, and your take-home fell by ' + inr(now - before) + '. The money is still yours, in your PF account.');

    const tag = r => e.saving >= 1 && e.best === r ? h('span', { class: 'tag' }, 'Cheaper') : null;
    fill($('regimeTable').tHead.rows[0], h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Figure')), h('th', { scope: 'col' }, 'New ', tag('new')), h('th', { scope: 'col' }, 'Old ', tag('old')));
    fill($('regimeTable').tBodies[0],
      row('Deductions you can use', ['new', 'old'].map(r => inr(e[r].standard + e[r].deductions.total))),
      row('Taxed income', ['new', 'old'].map(r => inr(e[r].taxable))),
      row('Income tax a year', ['new', 'old'].map(r => inr(e[r].tax)), 'total'),
      row('In hand each month', ['new', 'old'].map(r => inr(e[r].cash.monthly)), 'total'));

    const line = (label, yearly, cls) => row(label, [inr(yearly / 12), inr(yearly)], cls);
    fill($('linesTable').tBodies[0],
      line('Basic pay', p.basic), line('HRA', p.hra), line('Other allowances', Math.max(0, p.gross - p.basic - p.hra)),
      line('Gross pay', p.gross, 'total'),
      line('Your PF', -p.employeePf), line('Professional tax', -e.input.profTax), line('Income tax', -best.taxOnFixed),
      line('In hand', best.cash.yearly, 'total'),
      p.variable > 0 ? row('Bonus, before tax', ['', inr(p.variable)]) : null,
      p.variable > 0 ? row('Bonus, after tax', ['', inr(e.bonusAfterTax)]) : null,
      line('Employer PF', p.employerPf), line('Gratuity', p.gratuity),
      p.employerNps > 0 ? line('Employer NPS', p.employerNps) : null,
      row('CTC', ['', inr(p.ctc)], 'total'));
  }

  /* ---------- Pay less tax ---------- */

  function renderTax(e) {
    const w = E.waysToSave(state.me), b = E.breakEven(state.me);
    let title, lines;
    if (e.tax < 1 && e.best === 'new') {
      title = 'You pay no income tax. Don\'t buy anything to save tax.';
      lines = ['On the new regime, salary up to ₹12,75,000 a year is tax-free. Insurance and tax-saving funds would only make sense for their own sake.'];
    } else if (e.best === 'new' && !w.oldCanWin) {
      title = 'Don\'t buy anything just to save tax.';
      lines = ['The new regime costs you ' + inr(e.new.tax) + ' this year. Even with the full deduction for savings, NPS and health insurance, the old regime would cost ' + inr(w.oldAtBest - e.new.tax) + ' more.'];
    } else if (e.best === 'new') {
      title = 'The new regime is cheaper today, but the old one could win.';
      lines = ['Filling the usual deductions would cut your tax by a further ' + inr(e.new.tax - w.oldAtBest) + '. To get there you would have to spend or lock away ' + inr(w.extraNeeded) + ' more this year.'];
    } else {
      title = 'The old regime is cheaper for you by ' + inr(e.saving) + '.';
      lines = ['That holds only if you can prove your ' + inr(b.claimed) + ' of deductions. Below ' + inr(b.amount) + ', the new regime wins.'];
    }
    fill($('taxVerdict'), h('h3', {}, title), lines.map(t => h('p', {}, t)));

    const curve = E.breakEvenCurve(state.me, 60);
    drawBreakEven($('breakEvenChart'), curve);
    const every = curve.points.filter((_, i) => i % 6 === 0);
    fill($('breakEvenTable').tBodies[0], every.map(pt => row(inr(pt.deductions), [inr(pt.old), inr(pt.new)])),
      row('Same tax at ' + inr(curve.amount), [inr(curve.newTax), inr(curve.newTax)], 'total'),
      row('You now, ' + inr(curve.claimed), [inr(curve.oldTax), inr(curve.newTax)], 'total'));

    const steps = [];
    if (employerRegime() !== e.best && e.saving >= 1) {
      steps.push(step('Pay under the ' + regimeName(e.best) + ', not the ' + regimeName(employerRegime()), 'Your employer is cutting tax under the ' + regimeName(employerRegime()) + '. If payroll will not switch now, choose the ' + regimeName(e.best) + ' when you file your return.', e.saving));
    }
    w.steps.forEach(s => {
      const drop = -s.takeHomeChange, old = s.regime === 'old';
      const only = e.best === 'new' && old ? ' This moves you to the old regime.' : '';
      if (s.id === 'employerNps') steps.push(step('Have ' + s.change.employerNpsPct + '% of your basic paid into NPS by your employer', 'It comes out of your CTC before tax. Take-home falls by ' + inr(drop) + ' a month, because ' + inr(s.cost / 12) + ' goes into your pension account and mostly stays there until you are 60. Ask HR if they offer it.', s.saves));
      if (s.id === 'fill80C') steps.push(step('Put ' + inr(s.cost) + ' more into PPF, ELSS or similar', 'Fills the ₹1,50,000 limit under section 123, the old 80C.' + only, s.saves));
      if (s.id === 'ownNps') steps.push(step('Pay ' + inr(s.cost) + ' into your own NPS account', 'An extra ₹50,000 limit under section 124, on top of the ₹1,50,000. Locked until you are 60.' + only, s.saves));
      if (s.id === 'health') steps.push(step('Cover your family with health insurance', 'Premiums up to ' + inr(s.change.healthSelf) + ' count under section 126, the old 80D. Worth having even without the tax saving.' + only, s.saves));
    });
    if (!steps.length) steps.push(h('li', {}, h('p', {}, e.tax < 1 ? 'Nothing to do. Your tax is already zero.' : 'Nothing left from the usual list. You are already using what helps you.')));
    fill($('steps'), steps);
  }
  function step(title, body, saves) {
    return h('li', {}, h('h4', {}, title), h('div', { class: 'amount' }, inr(saves), h('small', {}, 'less tax a year')), h('p', {}, body));
  }

  /* ---------- Until March ---------- */

  function planOptions(proofs) {
    const p = state.plan;
    return { regime: employerRegime(), proofs, proofMonth: p.proofMonth, startMonth: p.startMonth, bonus: p.bonus, bonusMonth: p.bonusMonth, taxSoFar: p.taxSoFar, paidMonths: lastPayslip() + 1, earlierIncome: p.startMonth ? p.earlierIncome : 0, earlierTax: p.startMonth ? p.earlierTax : 0 };
  }

  function renderMarch(e) {
    const known = state.plan.regime, regime = known || 'old'; // until they choose, show what the old one puts at stake
    const plan = proofs => E.monthPlan(state.me, Object.assign(planOptions(proofs), { regime }));
    const yes = plan(true), no = plan(false), old = regime === 'old';
    const from = Math.max(state.plan.proofMonth, lastPayslip() + 1);
    const gap = from <= 11 ? yes.rows[from].inHand - no.rows[from].inHand : 0;
    const drop = old && gap >= 1;
    const span = from >= 11 ? 'March' : LONG_MONTHS[from] + ' to March', each = from >= 11 ? '' : ' a month';
    const v = $('marchVerdict');
    v.classList.toggle('warn', known === 'old' && drop);
    if (from > 11) {
      fill(v, h('h3', {}, 'This tax year\'s pay is done.'), h('p', {}, 'You can still claim any deduction you did not prove when you file your return.'));
    } else if (!known && drop) {
      fill(v, h('h3', {}, 'It depends on your tax regime.'),
        h('p', {}, strong('Old regime, no proofs handed in: '), inr(gap) + ' less' + (each && ' each month') + ', ' + span + (state.example ? ', in this example.' : '.')),
        h('p', {}, strong('New regime: '), 'no drop. There is nothing to prove.'));
    } else if (!known) {
      fill(v, h('h3', {}, 'Probably not.'), h('p', {}, 'Pay drops when old-regime deductions go unproved, and you have not entered any. Add your rent, savings and insurance to check.'));
    } else if (drop) {
      fill(v, h('h3', {}, from === 9 && SEASON === 'before' ? 'Yes, by ' + inr(gap) + ' a month, unless you hand in your proofs.' : 'Unless you hand in your proofs, your ' + span + ' pay drops by ' + inr(gap) + each + '.'),
        h('p', {}, 'With proofs you take home ' + inr(yes.rows[from].inHand) + '. Without them, ' + inr(no.rows[from].inHand) + '. In all, ' + inr(gap * (12 - from)) + ' is held back until you file your return.'));
    } else if (old) {
      fill(v, h('h3', {}, 'Not from what you have entered.'), h('p', {}, 'Nothing here needs proof yet. Add your rent, savings and insurance to see what is at stake.'));
    } else {
      fill(v, h('h3', {}, SEASON === 'after' ? 'It was not missing proofs. The new regime has none.' : 'No. The new regime has no proofs to hand in.'),
        h('p', {}, 'Your pay stays level until March, unless something below applies to you.'));
    }
    $('proofWhen').hidden = !old || from > 11;
    const before = Math.min(e.pay.basic / 12, 15000) * 0.12, now = e.pay.employeePf / 12, pf = $('pfReason');
    pf.hidden = !(state.me.pfMode === 'capped' && now - before >= 1);
    if (!pf.hidden) fill(pf, strong('Your PF went up on 17 September 2026. '), 'If it is held at the PF limit, it went from ' + inr(before) + ' to ' + inr(now) + ' a month. That money is still yours.');
    $('mobileLabel').textContent = drop ? LONG_MONTHS[from] + ', with no proofs' : 'In hand each month';
    $('mobileValue').textContent = inr(from <= 11 ? no.rows[from].inHand : e.inHand);

    $('monthTitle').textContent = (known || !drop ? 'Your take-home month by month' : 'Old regime, month by month') + (drop ? ', if you hand in no proofs' : '');
    drawMonths($('monthChart'), no.rows, drop ? { value: yes.rows[from].inHand, label: 'With proofs' } : null, from);
    fill($('monthTable').tHead.rows[0], ['Month', 'Tax', 'PF', drop ? 'In hand, no proofs' : 'In hand', drop ? 'With proofs' : null].filter(Boolean).map(t => h('th', { scope: 'col' }, t)));
    fill($('monthTable').tBodies[0], no.rows.map((r, i) => row(LONG_MONTHS[i], r.worked ? [inr(r.tax), inr(r.pf), inr(r.inHand)].concat(drop ? [inr(yes.rows[i].inHand)] : []) : ['', '', 'Not here yet'].concat(drop ? [''] : []))));

    $('filing').hidden = !known; // it would only confuse before they pick a regime
    const bal = yes.balance, two = state.plan.startMonth > 0 && state.plan.earlierIncome > 0, parts = [strong('When you file your return: ')];
    if (bal >= 100) {
      parts.push('you may still owe ' + inr(bal) + '.');
      if (two) parts.push(' Each employer gave you the full tax-free limit. Tell payroll about your earlier salary now and they can spread the tax until March.');
    } else if (bal <= -100) {
      parts.push('you should get about ' + inr(-bal) + ' back.');
      if (yes.finalRegime !== regime) parts.push(' The ' + regimeName(yes.finalRegime) + ' is cheaper for you than the one payroll uses, and you can choose it then.');
    } else parts.push(old ? 'with your proofs in, payroll will have cut the right amount.' : 'payroll will have cut the right amount.');
    if (drop) parts.push(' If you miss the proof deadline, about ' + inr(Math.max(0, bal - no.balance)) + ' more comes back as a refund, months later.');
    fill($('filing'), parts);

    const me = state.me, list = [];
    if (known === 'old') {
      if (me.rent > 0 && e.old.deductions.hra > 0) list.push(['rent', 'Rent receipts and your rent agreement for ' + inr(me.rent) + ' a month. The form also asks for your landlord\'s details and whether you are related.']);
      if (me.other80C > 0) list.push(['80c', 'Receipts for ' + inr(me.other80C) + ' of PPF, ELSS, life insurance, school fees or home loan principal. Your own PF counts by itself.']);
      if (me.ownNps > 0) list.push(['nps', 'NPS statement showing ' + inr(me.ownNps) + ' paid in.']);
      if (me.healthSelf > 0) list.push(['health', 'Health insurance receipt for your family, ' + inr(me.healthSelf) + '.']);
      if (me.healthParents > 0) list.push(['parents', 'Health insurance receipt for your parents, ' + inr(me.healthParents) + '.']);
      if (me.homeLoanInterest > 0) list.push(['loan', 'Interest certificate from your home loan bank.']);
      if (me.otherDeductions > 0) list.push(['other', 'Papers for your other deductions, ' + inr(me.otherDeductions) + '.']);
    }
    $('proofBlock').hidden = !list.length;
    fill($('proofList'), list.map(([id, text]) => h('li', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.done[id] === true, onchange: ev => { state.done[id] = ev.target.checked; save(); } }), h('span', {}, text)))));
  }

  /* ---------- Offers ---------- */

  const asSalary = o => Object.assign({}, state.me, { hraMonthly: null }, o);

  function renderOffers() {
    const columns = [{ name: 'Your job now', data: state.me }].concat(state.offers.map((o, i) => ({ name: o.name.trim() || 'Offer ' + (i + 1), data: asSalary(o) })));
    const results = E.compareOffers(columns.map(c => c.data));
    const now = results[0];
    let top = 0;
    results.forEach((r, i) => { if (r.afterRent > results[top].afterRent + 0.5) top = i; });

    const v = $('offerVerdict');
    if (columns.length === 1) fill(v, h('h3', {}, 'Add an offer to compare it with your job.'));
    else if (top === 0) {
      fill(v, h('h3', {}, 'Your job now leaves you the most each month.'),
        h('p', {}, 'After rent you keep ' + inr(now.afterRent) + '. See the last row for the CTC each offer would need to match it.'));
    } else {
      fill(v, h('h3', {}, columns[top].name + ' leaves you ' + inr(results[top].afterRent - now.afterRent) + ' more a month.'),
        h('p', {}, 'That is after tax, PF and rent. The CTC is ' + pctMore(columns[top].data.ctc, state.me.ctc) + ', but what you keep after rent is ' + pctMore(results[top].afterRent, now.afterRent) + '.'));
    }

    $('offerTable').style.setProperty('--n', columns.length);
    fill($('offerTable').tHead, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Figure')), columns.map(c => h('th', { scope: 'col' }, c.name))));
    const line = (label, pick, cls) => row(label, results.map((r, i) => pick(r, i)), cls);
    fill($('offerTable').tBodies[0],
      line('CTC', (r, i) => inr(columns[i].data.ctc)),
      line('In hand each month', r => inr(r.inHand)),
      line('Rent', r => inr(r.result.input.rent)),
      line('Left after rent', (r, i) => i === top && columns.length > 1 ? [inr(r.afterRent), h('br'), h('span', { class: 'tag' }, 'Most')] : inr(r.afterRent), 'total'),
      line('Cash in the first year', r => inr(r.firstYearCash)),
      line('PF and NPS put aside a year', r => inr(r.savedForYou)),
      line('Income tax a year', r => inr(r.result.tax)),
      line('Cheaper tax regime', r => cap(r.result.best)),
      columns.length > 1 ? line('CTC to match your job now', (r, i) => {
        if (i === 0) return '';
        const need = E.ctcForInHand(Math.max(1, now.afterRent + r.result.input.rent), columns[i].data);
        return need ? inr(need) : 'Out of range';
      }, 'total') : null);
    $('addOffer').hidden = state.offers.length >= MAX_OFFERS;

    const ask = E.ctcForInHand(state.ask, state.me);
    fill($('askAnswer'), !state.ask ? 'Type an amount to see the CTC to ask for.' : !ask ? 'That is beyond what this planner covers.' :
      h('span', {}, 'Ask for ', strong(inr(ask)), ' CTC. ', state.me.ctc ? 'That is ' + pctMore(ask, state.me.ctc) + ' than now, with the same bonus share and PF.' : ''));
  }
  function pctMore(a, b) {
    if (!b) return 'more';
    const p = Math.round((a / b - 1) * 100);
    return p === 0 ? 'about the same' : Math.abs(p) + '% ' + (p > 0 ? 'more' : 'less');
  }

  function buildOfferCards() {
    fill($('offerCards'), state.offers.map((o, i) => {
      const id = k => 'offer' + i + k;
      const money = (key, label) => h('div', { class: 'field' }, h('label', { for: id(key) }, label), h('div', { class: 'money' }, h('input', { id: id(key), type: 'text', inputmode: 'numeric', value: show(o[key]), 'data-offer': i, 'data-key': key })));
      const pick = (key, label, options) => { const s = h('select', { id: id(key), 'data-offer': i, 'data-key': key }, options.map(([v, t]) => option(v, t))); s.value = o[key]; return h('div', { class: 'field' }, h('label', { for: id(key) }, label), s); };
      return h('div', { class: 'offer-card' },
        h('div', { class: 'field' }, h('label', { for: id('name') }, 'Name'), h('input', { id: id('name'), type: 'text', maxlength: '40', value: o.name, 'data-offer': i, 'data-key': 'name' })),
        money('ctc', 'CTC a year'), money('variable', 'Bonus or variable pay in that CTC'), money('joiningBonus', 'Joining bonus, on top'), money('rent', 'Rent a month'),
        pick('city', 'City', CHOICES.city.map(c => [c, c === 'Other' ? 'Another city' : c])),
        pick('pfMode', 'Provident fund (PF)', [['capped', '12% up to the PF limit'], ['full', '12% of full basic pay'], ['none', 'No PF']]),
        h('button', { type: 'button', class: 'btn-text', onclick: () => { state.offers.splice(i, 1); buildOfferCards(); changed(); $('addOffer').focus(); } }, 'Remove this offer'));
    }));
  }

  /* ---------- Charts ---------- */

  const panelWidth = () => {
    const p = document.querySelector('.results > [role="tabpanel"]:not([hidden])');
    const cs = getComputedStyle(p);
    return Math.max(260, p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
  };

  function tipFor(box) {
    let t = box.querySelector(':scope > .tip');
    if (!t) { t = h('div', { class: 'tip', hidden: true }); box.style.position = 'relative'; box.append(t); }
    return t;
  }
  function showTip(box, x, y, title, lines) {
    const t = tipFor(box);
    fill(t, h('p', { class: 'tip-title' }, title), lines.map(([colour, value, label]) => h('div', {}, h('i', { style: 'background:' + colour }), h('b', {}, value), h('span', {}, label))));
    t.hidden = false;
    const w = t.offsetWidth, room = box.clientWidth;
    t.style.left = Math.max(0, Math.min(room - w, x + 14 + w > room ? x - w - 14 : x + 14)) + 'px';
    t.style.top = Math.max(-8, y - t.offsetHeight - 10) + 'px';
  }
  const hideTip = box => { tipFor(box).hidden = true; };

  function withTip(el, box, content) {
    const open = () => { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); const [title, lines] = content(); showTip(box, a.left - b.left + a.width / 2 - 14, a.top - b.top, title, lines); };
    el.addEventListener('pointerenter', open);
    el.addEventListener('focus', open);
    el.addEventListener('pointerleave', () => hideTip(box));
    el.addEventListener('blur', () => hideTip(box));
    return el;
  }

  function niceStep(max, count) {
    const raw = max / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  }

  function frame(box, W, H, m, yMax, label) {
    const root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': label });
    const y = v => H - m.b - (v / yMax) * (H - m.t - m.b);
    const st = niceStep(yMax, 4);
    for (let v = 0; v <= yMax * 1.0001; v += st) {
      root.append(svg('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      root.append(svg('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, v === 0 ? '0' : short(v)));
    }
    return { root, y };
  }

  function drawBreakEven(box, c) {
    const W = panelWidth(), H = 300, m = { t: 24, r: 14, b: 48, l: 54 };
    const top = Math.max(c.points[0].old, c.newTax, 1) * 1.08;
    const { root, y } = frame(box, W, H, m, top, 'Line chart. Your old-regime tax falls as deductions grow and meets the new regime at ' + inr(c.amount) + '. You have ' + inr(c.claimed) + '.');
    const x = d => m.l + d / c.max * (W - m.l - m.r);
    const xs = niceStep(c.max, W < 480 ? 3 : 6);
    for (let d = 0; d <= c.max * 1.0001; d += xs) root.append(svg('text', { x: x(d), y: H - m.b + 20, 'text-anchor': d === 0 ? 'start' : x(d) > W - 30 ? 'end' : 'middle' }, d === 0 ? '0' : short(d)));
    root.append(svg('text', { x: m.l + (W - m.l - m.r) / 2, y: H - 6, 'text-anchor': 'middle' }, 'Deductions, besides the standard one'));

    const path = key => c.points.map((p, i) => (i ? 'L' : 'M') + x(p.deductions).toFixed(1) + ' ' + y(p[key]).toFixed(1)).join('');
    root.append(svg('path', { d: path('new'), fill: 'none', stroke: 'var(--c1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    root.append(svg('path', { d: path('old'), fill: 'none', stroke: 'var(--c2)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));

    const dot = (d, t, colour) => root.append(svg('circle', { cx: x(d), cy: y(t), r: 5, fill: colour, stroke: 'var(--surface)', 'stroke-width': 2 }));
    // The old line falls to the right, so above-right and below-left of any point on it are empty.
    const label = (d, t, text, below) => {
      const wide = text.length * 6.8, px = x(d);
      const at = below ? { x: Math.max(m.l + wide, px - 8), y: y(t) + 22, 'text-anchor': 'end' } : { x: Math.min(px + 8, W - m.r - wide), y: y(t) - 13, 'text-anchor': 'start' };
      root.append(svg('text', Object.assign({ class: 'strong' }, at), text));
    };
    const close = Math.abs(x(c.amount) - x(c.claimed)) < 6;
    if (c.amount > 0) { dot(c.amount, c.newTax, 'var(--ink)'); label(c.amount, c.newTax, 'Same tax at ' + short(c.amount), false); }
    if (!close || !c.amount) dot(c.claimed, c.oldTax, 'var(--c2)');
    label(c.claimed, c.oldTax, 'You: ' + short(c.claimed), c.amount > 0 && c.claimed > c.amount * 0.6);

    const hair = svg('line', { y1: m.t, y2: H - m.b, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
    const hit = svg('rect', { class: 'hit', x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, tabindex: 0, role: 'img', 'aria-label': 'Move with the arrow keys to read values' });
    root.append(hair, hit);
    let at = Math.round(c.points.length / 2);
    const point = i => {
      at = Math.max(0, Math.min(c.points.length - 1, i));
      const p = c.points[at], px = x(p.deductions), scale = box.clientWidth / W;
      hair.setAttribute('x1', px); hair.setAttribute('x2', px); hair.setAttribute('visibility', 'visible');
      showTip(box, px * scale, 120, inr(p.deductions) + ' of deductions', [['var(--c2)', inr(p.old), 'old regime'], ['var(--c1)', inr(p.new), 'new regime']]);
    };
    const leave = () => { hair.setAttribute('visibility', 'hidden'); hideTip(box); };
    hit.addEventListener('pointermove', ev => { const r = hit.getBoundingClientRect(); point(Math.round((ev.clientX - r.left) / r.width * (c.points.length - 1))); });
    hit.addEventListener('pointerleave', leave);
    hit.addEventListener('focus', () => point(at));
    hit.addEventListener('blur', leave);
    hit.addEventListener('keydown', ev => { const d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (d) { ev.preventDefault(); point(at + d); } });

    fill(box, h('ul', { class: 'legend chart-legend' }, h('li', {}, h('i', { style: 'background:var(--c2);height:3px' }), h('span', {}, 'Old regime')), h('li', {}, h('i', { style: 'background:var(--c1);height:3px' }), h('span', {}, 'New regime'))), root);
  }

  function drawMonths(box, rows, ref, from) {
    const W = panelWidth(), H = 270, m = { t: 30, r: 6, b: 30, l: 54 };
    const top = Math.max(1, ...rows.map(r => r.inHand), ref ? ref.value : 0) * 1.1;
    const { root, y } = frame(box, W, H, m, top, 'Column chart of take-home pay from April to March');
    const band = (W - m.l - m.r) / 12, bw = Math.min(24, band * 0.62), paid = lastPayslip();
    const col = (cx, v) => { const yt = y(v), yb = y(0), r = Math.min(4, Math.max(0, yb - yt)), l = cx - bw / 2, rt = cx + bw / 2; return 'M' + l + ' ' + yb + 'V' + (yt + r) + 'Q' + l + ' ' + yt + ' ' + (l + r) + ' ' + yt + 'H' + (rt - r) + 'Q' + rt + ' ' + yt + ' ' + rt + ' ' + (yt + r) + 'V' + yb + 'Z'; };
    rows.forEach((r, i) => {
      const cx = m.l + band * (i + 0.5);
      if (r.worked && r.inHand > 0) root.append(svg('path', { d: col(cx, r.inHand), fill: i <= paid ? 'var(--c1-soft)' : 'var(--c1)' }));
      root.append(svg('text', { x: cx, y: H - 10, 'text-anchor': 'middle' }, band < 30 ? r.month[0] : r.month));
    });
    const mark = (a, b) => {
      if (a > 11 || !rows[a].worked) return;
      const mid = Math.min(m.l + band * (a + b + 1) / 2, W - m.r - 26);
      root.append(svg('text', { x: mid, y: y(rows[a].inHand) - 7, 'text-anchor': 'middle', class: 'strong' }, inr(rows[a].inHand)));
    };
    if (ref) {
      mark(from, 11);
      root.append(svg('line', { x1: m.l, x2: W - m.r, y1: y(ref.value), y2: y(ref.value), stroke: 'var(--ink-2)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
      root.append(svg('text', { x: W - m.r, y: y(ref.value) - 8, 'text-anchor': 'end', class: 'strong' }, ref.label + ' ' + inr(ref.value)));
    } else mark(Math.min(11, paid + 1), 11);

    rows.forEach((r, i) => {
      if (!r.worked) return;
      const hit = svg('rect', { class: 'hit', x: m.l + band * i, y: m.t, width: band, height: H - m.t - m.b, tabindex: 0, role: 'img', 'aria-label': LONG_MONTHS[i] + ': ' + inr(r.inHand) + ' in hand, ' + inr(r.tax) + ' tax' });
      const open = () => showTip(box, (m.l + band * (i + 0.5)) * box.clientWidth / W, y(Math.max(r.inHand, 0)) + 20, LONG_MONTHS[i] + (i <= paid ? ', already paid' : ''), [['var(--c1)', inr(r.inHand), 'in hand'], ['var(--c2)', inr(r.tax), 'tax'], ['var(--c3)', inr(r.pf), 'your PF']].concat(r.bonus ? [['var(--c5)', inr(r.bonus), 'bonus, before tax']] : []));
      hit.addEventListener('pointerenter', open); hit.addEventListener('focus', open);
      hit.addEventListener('pointerleave', () => hideTip(box)); hit.addEventListener('blur', () => hideTip(box));
      root.append(hit);
    });
    const older = state.me.pfMode === 'capped' && rows[4].worked && rows[4].pf < rows[11].pf - 1;
    fill(box, root, h('p', { class: 'hint' }, (paid < 11 ? 'Lighter months are already paid. ' : '') + (older ? 'PF was lower until 17 September, so these can differ a little from the Take-home view.' : '')));
  }

  /* ---------- Draw everything that is on screen ---------- */

  const VIEWS = { take: renderTake, tax: renderTax, march: renderMarch, offers: renderOffers };

  function render(all) {
    const e = E.evaluate(state.me);
    renderHints(e);
    const empty = !state.me.ctc;
    $('results').classList.toggle('is-empty', empty);
    if (empty) {
      $('heroValue').textContent = '₹0'; $('mobileValue').textContent = '₹0';
    }
    (all ? CHOICES.tab : [state.tab]).forEach(t => VIEWS[t](e));
    if (state.tab !== 'march') { $('mobileLabel').textContent = 'In hand each month'; $('mobileValue').textContent = inr(e.inHand); }
  }
  let queued = false;
  function changed() {
    save();
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }

  function openTab(name, focus) {
    state.tab = name;
    CHOICES.tab.forEach(t => {
      const on = t === name, b = $('tab-' + t);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $('panel-' + t).hidden = !on;
      if (on && focus) b.focus();
    });
    save();
    render();
  }

  /* ---------- Events ---------- */

  const mine = () => { state.example = false; };

  document.addEventListener('input', ev => {
    const el = ev.target, d = el.dataset;
    if (d.money) { const v = formatWhileTyping(el); state.me[d.money] = v === null && d.money !== 'hraMonthly' ? 0 : v; mine(); }
    else if (d.percent) { const v = parseFloat(el.value.replace(/[^\d.]/g, '')); state.me[d.percent] = isFinite(v) ? Math.min(v, d.percent === 'employerNpsPct' ? 14 : 100) : 0; mine(); }
    else if (d.plan) { const v = formatWhileTyping(el); state.plan[d.plan] = v === null && d.plan !== 'taxSoFar' ? 0 : v; }
    else if (d.ask !== undefined) state.ask = formatWhileTyping(el) || 0;
    else if (d.offer !== undefined) {
      const o = state.offers[Number(d.offer)];
      if (!o) return;
      o[d.key] = d.key === 'name' ? el.value.slice(0, 40) : CHOICES[d.key] ? el.value : formatWhileTyping(el) || 0;
    } else return;
    changed();
  });

  document.addEventListener('change', ev => {
    const el = ev.target, d = el.dataset;
    if (d.field) { state.me[d.field] = el.value; mine(); }
    else if (d.check) { state.me[d.check] = el.checked; mine(); }
    else if (d.percent) el.value = String(state.me[d.percent]);
    else if (el.name === 'planRegime') { state.plan.regime = el.value === 'unsure' ? null : el.value; if (el.value === 'old') $('savings').open = true; }
    else if (el.id === 'proofMonth' || el.id === 'bonusMonth' || el.id === 'lastPayslip') state.plan[el.id] = Number(el.value);
    else if (el.id === 'startMonth') { state.plan.startMonth = Number(el.value); document.querySelectorAll('[data-joined]').forEach(x => { x.hidden = state.plan.startMonth === 0; }); $('lastPayslip').value = lastPayslip(); }
    else return;
    changed();
  });

  $('meForm').addEventListener('submit', ev => ev.preventDefault());

  // "Add my bonus" and "Add my earlier job" open the box that holds those fields
  $('panel-march').addEventListener('click', ev => { const id = ev.target.dataset.open; if (id) { $('planMore').open = true; $(id).focus(); } });

  document.querySelector('.tabs').addEventListener('click', ev => { const b = ev.target.closest('[role="tab"]'); if (b) openTab(b.id.slice(4)); });
  document.querySelector('.tabs').addEventListener('keydown', ev => {
    const i = CHOICES.tab.indexOf(state.tab), n = CHOICES.tab.length;
    const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[ev.key];
    if (to !== undefined) { ev.preventDefault(); openTab(CHOICES.tab[to], true); }
  });

  $('clearAll').addEventListener('click', () => {
    try { localStorage.removeItem(STORE); } catch (e) { /* nothing stored */ }
    const tab = state.tab;
    state = clone(EXAMPLE);
    Object.assign(state.me, { ctc: 0, variable: 0, rent: 0, profTax: 0, other80C: 0, healthSelf: 0 });
    Object.assign(state, { offers: [], ask: 0, example: false, tab });
    syncForm(); render(); $('ctc').focus();
  });

  $('addOffer').addEventListener('click', () => {
    if (state.offers.length >= MAX_OFFERS) return;
    const base = clone(EXAMPLE.offers[0]);
    Object.assign(base, { name: 'Offer ' + 'ABC'[state.offers.length], ctc: Math.round(state.me.ctc * 1.2 / 100000) * 100000, variable: 0, joiningBonus: 0, rent: state.me.rent, city: state.me.city, pfMode: state.me.pfMode });
    state.offers.push(base);
    buildOfferCards(); changed();
    $('offer' + (state.offers.length - 1) + 'ctc').focus();
  });

  const say = t => { $('shareStatus').textContent = t; };
  const HOME = 'https://tools.akibsaify.in/planner/';
  $('copyLink').addEventListener('click', async () => {
    const link = (location.protocol.startsWith('http') ? location.origin + location.pathname : HOME) + '#p=' + encodePlan();
    try { await navigator.clipboard.writeText(link); say('Link copied. It includes the numbers you typed, so send it only to people you trust.'); }
    catch (e) { say('Could not copy. Select the address bar and copy it from there.'); }
  });
  $('shareWhatsApp').addEventListener('click', () => {
    const text = (SEASON === 'before' ? 'Will your pay drop in January? Check in a minute: ' : SEASON === 'after' ? 'Did your pay drop this month? See why: ' : 'See your real take-home and the tax steps worth taking: ') + HOME;
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    say('WhatsApp gets a link to this page only, not your numbers.');
  });
  $('printPlan').addEventListener('click', () => window.print());
  window.addEventListener('beforeprint', () => render(true));

  $('sharedKeep').addEventListener('click', () => { shared = false; save(); $('sharedNotice').hidden = true; });
  $('sharedDrop').addEventListener('click', () => { shared = false; $('sharedNotice').hidden = true; state = load() || clone(EXAMPLE); syncForm(); openTab(state.tab); });

  let lastWidth = 0;
  new ResizeObserver(() => { const w = $('results').clientWidth; if (Math.abs(w - lastWidth) > 2) { lastWidth = w; render(); } }).observe($('results'));

  // The bar at the bottom of a phone hides once the real figure is on screen.
  new IntersectionObserver(([en]) => $('mobileBar').classList.toggle('is-hidden', en.isIntersecting || en.boundingClientRect.top < 0), { threshold: 0.1 }).observe($('results'));

  /* ---------- Start ---------- */

  buildSelects();
  if (window.__sharedPlan) {
    const plan = decodePlan(window.__sharedPlan);
    if (plan) { state = plan; state.example = false; shared = true; $('sharedNotice').hidden = false; }
  }
  if (!shared) state = load() || state;
  const y0 = E.RULES.startYear;
  $('yearNotice').hidden = NOW >= new Date(y0, 3, 1) && NOW < new Date(y0 + 1, 3, 1);
  $('footerYear').textContent = NOW.getFullYear();
  if (SEASON === 'after') {
    $('pageTitle').textContent = 'Why did your pay drop?';
    $('pageLead').textContent = 'On the old tax regime, unproved rent and investments can cut your pay from January to March. See if that is what happened, and what you get back.';
  } else if (!SEASON) {
    $('pageTitle').textContent = 'Salary planner';
    $('pageLead').textContent = 'See your real take-home, pay the least tax, and know what to ask for in your next offer.';
    document.title = 'Salary Planner: Take-Home Pay, Tax and Job Offers | ToolsHub';
  }
  syncForm();
  openTab(state.tab);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/planner/sw.js').catch(() => {});
  }
})();
