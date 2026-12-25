/* Run from the site folder:  node --test "_tests/*.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const E = require('../assets/js/salary-engine.js');

const near = (actual, expected, within, note) =>
  assert.ok(Math.abs(actual - expected) <= within, `${note || ''} expected ${expected}, got ${actual}`);
const tax = (income, regime, age) => Math.round(E.incomeTax(income, regime, age).total);

/* ---------- Tax worked out by hand from the slabs ---------- */

test('new regime: known answers', () => {
  assert.equal(tax(400000, 'new'), 0);
  assert.equal(tax(1200000, 'new'), 0, 'rebate wipes out the tax at 12 lakh');
  assert.equal(tax(1210000, 'new'), 10400, 'marginal relief: 10,000 over the limit costs 10,000 plus cess');
  assert.equal(tax(1425000, 'new'), 97500, 'salary of 15 lakh');
  assert.equal(tax(2925000, 'new'), 475800, 'salary of 30 lakh');
});

test('old regime: known answers', () => {
  assert.equal(tax(500000, 'old'), 0);
  assert.equal(tax(1275000, 'old'), 202800);
  assert.equal(tax(2775000, 'old'), 670800);
  assert.equal(tax(1000000, 'old', 'senior'), 114400);
  assert.equal(tax(1000000, 'old', 'super'), 104000);
});

test('surcharge starts above 50 lakh and never costs more than the extra income', () => {
  const at = E.incomeTax(5000000, 'new'), just = E.incomeTax(5010000, 'new');
  assert.equal(at.surcharge, 0);
  near(just.total - at.total, 10000 * 1.04, 1, 'relief just above 50 lakh');
  const well = E.incomeTax(8000000, 'new'); // slab tax 3,00,000 + 56 lakh at 30% = 19,80,000
  near(well.total, 1980000 * 1.1 * 1.04, 1, '80 lakh');
  near(E.incomeTax(60000000, 'new').surcharge / (300000 + 57600000 * 0.3), 0.25, 1e-9, 'new regime stops at 25%');
  near(E.incomeTax(90000000, 'old').surcharge / (112500 + 89000000 * 0.3), 0.37, 1e-9, 'old regime goes to 37%');
});

/* ---------- Pay structure and the 2026 rule changes ---------- */

test('PF limit: 1,800 a month before 17 September 2026, 3,000 after, 2,360 in September', () => {
  const pay = m => Math.round(E.pfForMonth(60000, 'capped', m));
  assert.equal(pay(0), 1800);
  assert.equal(pay(4), 1800);
  assert.equal(pay(5), 2360);
  assert.equal(pay(6), 3000);
  assert.equal(Math.round(E.pfForMonth(60000, 'full', 0)), 7200);
  assert.equal(E.pfForMonth(60000, 'none', 8), 0);
  assert.equal(Math.round(E.pfForMonth(12000, 'capped', 8)), 1440, 'basic below the limit is not raised');
});

test('HRA: 50% limit in eight cities, 40% elsewhere', () => {
  for (const c of ['Mumbai', 'Delhi', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad', 'Pune', 'Ahmedabad']) assert.ok(E.isHraCity(c), c);
  assert.ok(!E.isHraCity('Jaipur'));
  const p = { basic: 600000, hra: 300000 };
  assert.equal(E.hraExemption({ rent: 18000, city: 'Pune' }, p), 156000, 'rent rule');
  assert.equal(E.hraExemption({ rent: 60000, city: 'Pune' }, p), 300000);
  assert.equal(E.hraExemption({ rent: 60000, city: 'Jaipur' }, p), 240000);
  assert.equal(E.hraExemption({ rent: 4000, city: 'Pune' }, p), 0, 'rent under 10% of basic');
});

test('every rupee of CTC is accounted for', () => {
  for (const pfMode of ['capped', 'full', 'none']) {
    const e = E.evaluate({ ctc: 2400000, variable: 300000, pfMode, employerNpsPct: 8, profTax: 2400 });
    const p = e.pay, best = e[e.best];
    const total = best.cash.yearly + best.cash.bonusAfterTax + best.tax + p.employeePf + p.employerPf + p.gratuity + p.employerNps + 2400;
    near(total, 2400000, 0.01, pfMode);
  }
});

/* ---------- Two separate versions must agree ---------- */

test('agrees with the separately written reference on 3,000 random salaries', () => {
  const file = path.join(__dirname, 'fixtures', 'reference-cases.json');
  if (!fs.existsSync(file)) execFileSync('python', [path.join(__dirname, 'reference.py')]); // made on demand, not stored in Git
  const cases = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(cases.length >= 3000);
  for (const { input, expected } of cases) {
    const e = E.evaluate(input);
    for (const regime of ['new', 'old']) {
      const note = `${regime} ${JSON.stringify(input)}`;
      near(e[regime].tax, expected[regime].tax, 0.5, 'tax ' + note);
      near(e[regime].cash.monthly, expected[regime].monthly, 0.5, 'in hand ' + note);
      near(e[regime].cash.bonusAfterTax, expected[regime].bonusAfterTax, 0.5, 'bonus ' + note);
    }
    assert.equal(e.best, expected.old.tax < expected.new.tax - 0.5 ? 'old' : 'new');
  }
});

/* ---------- Break-even ---------- */

test('break-even: both regimes cost the same at that amount', () => {
  for (const ctc of [1500000, 2000000, 3000000, 6000000]) {
    const b = E.breakEven({ ctc }), e = E.evaluate({ ctc });
    const income = e.pay.gross - 50000;
    near(E.incomeTax(income - b.amount, 'old').total, e.new.tax, 1, String(ctc));
    assert.ok(E.incomeTax(income - b.amount + 5000, 'old').total > e.new.tax);
  }
});

test('break-even curve reaches past both markers', () => {
  const c = E.breakEvenCurve({ ctc: 2500000, rent: 40000, other80C: 100000 });
  assert.ok(c.max > c.amount && c.max > c.claimed);
  for (let i = 1; i < c.points.length; i++) assert.ok(c.points[i].old <= c.points[i - 1].old);
});

/* ---------- Ways to save ---------- */

test('each step saves what a full recalculation says it saves', () => {
  const input = { ctc: 3000000, rent: 60000, city: 'Mumbai', homeLoanInterest: 200000, healthSelf: 25000 };
  const w = E.waysToSave(input);
  assert.ok(w.steps.length > 0);
  for (const s of w.steps) near(w.now.tax - E.evaluate({ ...input, ...s.change }).tax, s.saves, 0.01, s.id);
  for (let i = 1; i < w.steps.length; i++) assert.ok(w.steps[i - 1].saves >= w.steps[i].saves);
});

test('employer NPS step stays inside the 7.5 lakh employer limit', () => {
  const w = E.waysToSave({ ctc: 9000000, pfMode: 'full' });
  const nps = w.steps.find(s => s.id === 'employerNps');
  const p = E.evaluate({ ctc: 9000000, pfMode: 'full', ...(nps ? nps.change : {}) }).pay;
  assert.ok(p.employerPf + p.employerNps <= 750000 + 1);
});

test('says plainly when the old regime cannot win', () => {
  const w = E.waysToSave({ ctc: 1300000 });
  assert.equal(w.now.best, 'new');
  assert.equal(w.oldCanWin, false);
});

/* ---------- Month by month ---------- */

const yearly = r => r.rows.reduce((a, m) => a + m.tax, 0);
const oldFan = { ctc: 2500000, rent: 50000, city: 'Mumbai', other80C: 120000, ownNps: 50000, healthSelf: 25000, healthParents: 25000, homeLoanInterest: 150000 };

test('tax cut over the year adds up to the year\'s tax', () => {
  for (const regime of ['new', 'old']) {
    const r = E.monthPlan(oldFan, { regime, proofs: true });
    near(yearly(r), r.provedTax, 0.01, regime);
  }
});

test('no proofs: old-regime pay drops from January, new-regime pay does not', () => {
  const yes = E.monthPlan(oldFan, { regime: 'old', proofs: true }), no = E.monthPlan(oldFan, { regime: 'old', proofs: false });
  assert.equal(Math.round(yes.rows[8].inHand), Math.round(no.rows[8].inHand), 'December is the same');
  assert.ok(no.rows[9].inHand < yes.rows[9].inHand - 1000, 'January drops');
  near(yearly(no), no.provedTax, 0.01, 'the full amount is recovered by March');
  assert.equal(Math.round(yes.finalTax), Math.round(no.finalTax), 'the return gives the same final tax');
  assert.ok(no.balance < yes.balance, 'and the difference comes back as a refund');
  const a = E.monthPlan(oldFan, { regime: 'new', proofs: true }), b = E.monthPlan(oldFan, { regime: 'new', proofs: false });
  assert.deepEqual(a.rows.map(m => Math.round(m.inHand)), b.rows.map(m => Math.round(m.inHand)));
});

test('PF rise shows up in September and October take-home', () => {
  const r = E.monthPlan({ ctc: 1200000, pfMode: 'capped' }, { regime: 'new', proofs: true }).rows;
  near(r[4].inHand - r[6].inHand, 1200, 0.01, 'August to October');
  near(r.reduce((a, m) => a + m.pf, 0), 5 * 1800 + 2360 + 6 * 3000, 0.01, 'PF for the year');
});

test('tax already cut is respected, and the rest is spread over the months left', () => {
  const r = E.monthPlan({ ctc: 3000000 }, { regime: 'new', proofs: true, taxSoFar: 180000, paidMonths: 9 });
  near(r.rows.slice(0, 9).reduce((a, m) => a + m.tax, 0), 180000, 0.01, 'first nine months');
  near(yearly(r), r.provedTax, 0.01, 'year');
  near(r.rows[9].tax, (r.provedTax - 180000) / 3, 0.01, 'January');
});

test('joining mid-year with undeclared earlier salary leaves tax to pay', () => {
  const r = E.monthPlan({ ctc: 2400000 }, { regime: 'new', proofs: true, startMonth: 6, earlierIncome: 900000, earlierTax: 0 });
  assert.equal(r.rows[5].worked, false);
  assert.ok(r.balance > 50000, 'two employers each gave the full exemption');
});

/* ---------- Offers ---------- */

test('ask-for CTC gives the take-home asked for, and 1,000 less does not', () => {
  for (const [target, input] of [[60000, {}], [100000, { pfMode: 'full' }], [150000, { ctc: 100, variable: 10 }], [250000, { rent: 40000 }]]) {
    const ctc = E.ctcForInHand(target, { ...input });
    const share = input.ctc ? input.variable / input.ctc : 0;
    const at = c => E.evaluate({ ...input, ctc: c, variable: c * share }).inHand;
    assert.ok(at(ctc) >= target, `at ${ctc}`);
    assert.ok(at(ctc - 1000) < target, `just below ${ctc}`);
  }
});

test('ask-for CTC finds the first salary that works, not one past the 12 lakh dip', () => {
  let peak = 0, peakCtc = 0;
  for (let c = 1200000; c <= 1500000; c += 1000) {
    const v = E.evaluate({ ctc: c }).inHand;
    if (v < peak - 1) break;
    if (v > peak) { peak = v; peakCtc = c; }
  }
  assert.ok(E.ctcForInHand(peak - 1, {}) <= peakCtc);
});

test('joining bonus is taxed exactly, even when it crosses a slab', () => {
  const o = { ctc: 2300000, joiningBonus: 500000 };
  const [r] = E.compareOffers([o]);
  const e = E.evaluate(o);
  const extra = E.incomeTax(e.new.taxable + 500000, 'new').total - e.new.tax;
  near(r.joiningAfterTax, 500000 - extra, 0.01);
  near(r.firstYearCash, e.inHand * 12 + 500000 - extra, 0.01);
});

test('empty and silly input never breaks it', () => {
  for (const bad of [{}, null, { ctc: -5 }, { ctc: 'abc' }, { ctc: 500000, variable: 9e9 }, { ctc: 1e9 }, { ctc: 600000, basicPct: 500 }]) {
    const e = E.evaluate(bad);
    assert.ok(Number.isFinite(e.inHand), JSON.stringify(bad));
    assert.ok(Number.isFinite(E.breakEven(bad).amount));
    E.monthPlan(bad, { regime: 'old', proofs: false });
    E.waysToSave(bad);
  }
});
