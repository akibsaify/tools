/*
 * Salary engine: the maths behind the salary planner.
 * Pure functions with no page access, so the same file runs in the browser
 * (window.SalaryEngine) and in the Node tests (_tests/).
 *
 * Rules are for tax year 2026-27 (1 April 2026 to 31 March 2027), checked on 25 December 2026.
 * When a Budget changes them, RULES is the only part that needs editing.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SalaryEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RULES = {
    taxYear: '2026-27',
    startYear: 2026,
    checkedOn: '2026-12-25',
    cess: 0.04,
    employerPerkLimit: 750000, // employer PF + NPS above this is taxed as salary
    'new': {
      standard: 75000,
      slabs: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]],
      rebateLimit: 1200000,
      rebateMax: 60000,
      marginalRelief: true,
      surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [Infinity, 0.25]],
      employerNps: 0.14
    },
    'old': {
      standard: 50000,
      slabs: {
        below60: [[250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]],
        senior: [[300000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]],
        super: [[500000, 0], [1000000, 0.20], [Infinity, 0.30]]
      },
      rebateLimit: 500000,
      rebateMax: 12500,
      marginalRelief: false,
      surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [50000000, 0.25], [Infinity, 0.37]],
      employerNps: 0.10,
      cap80C: 150000,
      capOwnNps: 50000,
      capHealth: 25000,
      capHealthSenior: 50000,
      capHomeLoan: 200000
    },
    pf: { rate: 0.12, ceiling: 25000, ceilingBefore: 15000 }, // ceiling rose on 17 September 2026
    gratuity: 15 / 26 / 12, // 15 days' basic for each year of service, about 4.81% of basic
    hraCities: ['Ahmedabad', 'Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Kolkata', 'Mumbai', 'Pune'],
    hraCityShare: 0.50,
    hraOtherShare: 0.40
  };

  var MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

  var DEFAULTS = {
    ctc: 0,
    variable: 0,          // part of CTC paid as bonus
    age: 'below60',       // below60 | senior | super
    basicPct: 50,         // % of fixed CTC
    pfMode: 'capped',     // capped | full | none
    gratuityInCtc: true,
    employerNpsPct: 0,    // % of basic, inside CTC
    profTax: 0,           // a year
    city: 'Bengaluru',    // one of hraCities, or 'Other'
    rent: 0,              // a month
    hraMonthly: null,     // null = usual share of basic for the city
    other80C: 0,          // a year, on top of own PF
    ownNps: 0,
    healthSelf: 0,
    healthParents: 0,
    parentsSenior: false,
    homeLoanInterest: 0,
    otherDeductions: 0
  };

  function num(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function normalise(input) {
    var out = {}, k;
    for (k in DEFAULTS) out[k] = input && input[k] !== undefined ? input[k] : DEFAULTS[k];
    ['ctc', 'variable', 'profTax', 'rent', 'other80C', 'ownNps', 'healthSelf', 'healthParents', 'homeLoanInterest', 'otherDeductions'].forEach(function (f) { out[f] = num(out[f]); });
    out.variable = Math.min(out.variable, out.ctc);
    out.basicPct = clamp(num(out.basicPct), 0, 100);
    out.employerNpsPct = clamp(num(out.employerNpsPct), 0, 14);
    out.hraMonthly = out.hraMonthly === null || out.hraMonthly === '' ? null : num(out.hraMonthly);
    if (!RULES.old.slabs[out.age]) out.age = 'below60';
    return out;
  }

  /* ---------- Income tax ---------- */

  function slabTax(income, slabs) {
    var tax = 0, from = 0;
    for (var i = 0; i < slabs.length && income > from; i++) {
      tax += (Math.min(income, slabs[i][0]) - from) * slabs[i][1];
      from = slabs[i][0];
    }
    return tax;
  }

  function surchargeOn(taxable, tax, slabs, bands) {
    var i = 0;
    while (taxable > bands[i][0]) i++;
    if (!bands[i][1]) return 0;
    // Marginal relief: crossing a threshold never costs more than the income above it.
    var threshold = bands[i - 1][0];
    var most = slabTax(threshold, slabs) * (1 + bands[i - 1][1]) + (taxable - threshold);
    return Math.max(0, Math.min(tax * (1 + bands[i][1]), most) - tax);
  }

  function incomeTax(taxable, regime, age) {
    var r = RULES[regime];
    var slabs = regime === 'old' ? r.slabs[age || 'below60'] : r.slabs;
    taxable = Math.max(0, taxable);
    var slab = slabTax(taxable, slabs), rebate = 0;
    if (taxable <= r.rebateLimit) rebate = Math.min(slab, r.rebateMax);
    else if (r.marginalRelief) rebate = Math.max(0, slab - (taxable - r.rebateLimit));
    var tax = slab - rebate;
    var surcharge = surchargeOn(taxable, tax, slabs, r.surcharge);
    var cess = (tax + surcharge) * RULES.cess;
    return { slab: slab, rebate: rebate, surcharge: surcharge, cess: cess, total: tax + surcharge + cess };
  }

  /* ---------- Pay structure ---------- */

  function pfMonthly(basicMonthly, mode, ceiling) {
    if (mode === 'none') return 0;
    var base = mode === 'capped' ? Math.min(basicMonthly, ceiling || RULES.pf.ceiling) : basicMonthly;
    return base * RULES.pf.rate;
  }

  // Splits CTC into what reaches you in cash and what the employer puts aside. Yearly figures.
  function payStructure(input) {
    var fixed = input.ctc - input.variable;
    var basic = fixed * input.basicPct / 100;
    var pf = pfMonthly(basic / 12, input.pfMode) * 12;
    var gratuity = input.gratuityInCtc ? basic * RULES.gratuity : 0;
    var employerNps = basic * input.employerNpsPct / 100;
    var gross = Math.max(0, fixed - pf - gratuity - employerNps);
    var share = isHraCity(input.city) ? RULES.hraCityShare : RULES.hraOtherShare;
    var wanted = input.hraMonthly === null ? basic * share : input.hraMonthly * 12;
    var hra = clamp(wanted, 0, Math.max(0, gross - basic));
    return { ctc: input.ctc, fixed: fixed, variable: input.variable, basic: basic, employerPf: pf, employeePf: pf, gratuity: gratuity, employerNps: employerNps, gross: gross, hra: hra };
  }

  function isHraCity(city) { return RULES.hraCities.indexOf(city) !== -1; }

  function hraExemption(input, p) {
    if (!input.rent || !p.hra) return 0;
    var share = isHraCity(input.city) ? RULES.hraCityShare : RULES.hraOtherShare;
    return Math.max(0, Math.min(p.hra, input.rent * 12 - p.basic * 0.10, p.basic * share));
  }

  // Deductions other than the standard deduction. ownPf lets a caller pass this year's actual PF.
  function deductionsFor(regime, input, p, ownPf) {
    var r = RULES[regime];
    var employerNps = Math.min(p.employerNps, p.basic * r.employerNps);
    if (regime === 'new') return { employerNps: employerNps, total: employerNps };
    var healthCap = input.age === 'below60' ? r.capHealth : r.capHealthSenior;
    var parentCap = input.parentsSenior ? r.capHealthSenior : r.capHealth;
    var d = {
      hra: hraExemption(input, p),
      profTax: input.profTax,
      s80C: Math.min(r.cap80C, (ownPf === undefined ? p.employeePf : ownPf) + input.other80C),
      ownNps: Math.min(r.capOwnNps, input.ownNps),
      health: Math.min(healthCap, input.healthSelf) + Math.min(parentCap, input.healthParents),
      homeLoan: Math.min(r.capHomeLoan, input.homeLoanInterest),
      employerNps: employerNps,
      other: input.otherDeductions
    };
    d.total = d.hra + d.profTax + d.s80C + d.ownNps + d.health + d.homeLoan + d.employerNps + d.other;
    return d;
  }

  function salaryIncome(p, includeVariable) {
    var extraPerk = Math.max(0, p.employerPf + p.employerNps - RULES.employerPerkLimit);
    return p.gross + p.employerNps + extraPerk + (includeVariable ? p.variable : 0);
  }

  function regimeResult(regime, input, p) {
    var d = deductionsFor(regime, input, p);
    var off = RULES[regime].standard + d.total;
    var taxable = Math.max(0, salaryIncome(p, true) - off);
    var taxableFixed = Math.max(0, salaryIncome(p, false) - off);
    var tax = incomeTax(taxable, regime, input.age);
    return { regime: regime, standard: RULES[regime].standard, deductions: d, taxable: taxable, tax: tax.total, parts: tax, taxOnFixed: incomeTax(taxableFixed, regime, input.age).total };
  }

  /* ---------- Whole-year picture ---------- */

  function evaluate(rawInput) {
    var input = normalise(rawInput);
    var p = payStructure(input);
    var byRegime = { 'new': regimeResult('new', input, p), 'old': regimeResult('old', input, p) };
    // A tie goes to the new regime: it is the default and needs no proofs.
    var best = byRegime.old.tax < byRegime['new'].tax - 0.5 ? 'old' : 'new';
    var other = best === 'old' ? 'new' : 'old';
    function cash(regime) {
      var t = byRegime[regime];
      var yearly = p.gross - p.employeePf - input.profTax - t.taxOnFixed;
      return { monthly: yearly / 12, yearly: yearly, bonusAfterTax: p.variable - (t.tax - t.taxOnFixed) };
    }
    byRegime['new'].cash = cash('new');
    byRegime.old.cash = cash('old');
    return {
      input: input, pay: p, 'new': byRegime['new'], old: byRegime.old, best: best, other: other,
      saving: byRegime[other].tax - byRegime[best].tax,
      tax: byRegime[best].tax,
      inHand: byRegime[best].cash.monthly,
      bonusAfterTax: byRegime[best].cash.bonusAfterTax
    };
  }

  // Old-regime deductions (besides the standard one) at which both regimes cost the same.
  function breakEven(rawInput) {
    var e = evaluate(rawInput);
    var income = salaryIncome(e.pay, true) - RULES.old.standard;
    var target = e['new'].tax;
    function oldTax(d) { return incomeTax(income - d, 'old', e.input.age).total; }
    var claimed = e.old.deductions.total;
    if (oldTax(0) <= target) return { amount: 0, claimed: claimed, newTax: target };
    var lo = 0, hi = Math.max(0, income);
    for (var i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (oldTax(mid) > target) lo = mid; else hi = mid; }
    return { amount: hi, claimed: claimed, newTax: target };
  }

  function breakEvenCurve(rawInput, points) {
    var e = evaluate(rawInput), b = breakEven(rawInput);
    var income = salaryIncome(e.pay, true) - RULES.old.standard;
    var step = 50000;
    var top = Math.max(300000, Math.ceil(Math.max(b.amount, b.claimed) * 1.35 / step) * step);
    var n = points || 60, list = [];
    for (var i = 0; i <= n; i++) {
      var d = top * i / n;
      list.push({ deductions: d, old: incomeTax(income - d, 'old', e.input.age).total, 'new': e['new'].tax });
    }
    return { points: list, max: top, amount: b.amount, claimed: b.claimed, newTax: b.newTax, oldTax: e.old.tax };
  }

  /* ---------- Ways to pay less ---------- */

  function copy(input, change) {
    var out = {}, k;
    for (k in input) out[k] = input[k];
    for (k in change) out[k] = change[k];
    return out;
  }

  // Every step is priced by re-running the whole calculation, never by multiplying a slab rate.
  function waysToSave(rawInput) {
    var now = evaluate(rawInput), input = now.input, r = RULES.old, list = [];
    function add(id, change, detail) {
      var after = evaluate(copy(input, change));
      var saves = now.tax - after.tax;
      if (saves >= 1) list.push({ id: id, saves: saves, regime: after.best, cost: detail.cost || 0, takeHomeChange: after.inHand - now.inHand, change: change });
    }
    // Employer NPS: up to 14% of basic (new regime) or 10% (old), and within the 7.5 lakh employer limit.
    var limitPct = Math.round(RULES[now.best].employerNps * 100);
    var room = p100(RULES.employerPerkLimit - now.pay.employerPf, now.pay.basic);
    var toPct = Math.floor(Math.min(limitPct, room));
    if (input.employerNpsPct < toPct) add('employerNps', { employerNpsPct: toPct }, { cost: now.pay.basic * (toPct - input.employerNpsPct) / 100 });
    var gap80C = Math.max(0, r.cap80C - now.pay.employeePf - input.other80C);
    if (gap80C) add('fill80C', { other80C: input.other80C + gap80C }, { cost: gap80C });
    var gapNps = Math.max(0, r.capOwnNps - input.ownNps);
    if (gapNps) add('ownNps', { ownNps: r.capOwnNps }, { cost: gapNps });
    var healthCap = input.age === 'below60' ? r.capHealth : r.capHealthSenior;
    if (input.healthSelf < healthCap) add('health', { healthSelf: healthCap }, { cost: healthCap - input.healthSelf });
    list.sort(function (a, b) { return b.saves - a.saves; });

    var all = evaluate(copy(input, { other80C: input.other80C + gap80C, ownNps: Math.max(input.ownNps, r.capOwnNps), healthSelf: Math.max(input.healthSelf, healthCap) }));
    return {
      now: now,
      steps: list,
      oldAtBest: all.old.tax,             // old regime with every common deduction used
      oldCanWin: all.old.tax < now['new'].tax - 0.5,
      extraNeeded: gap80C + gapNps + Math.max(0, healthCap - input.healthSelf)
    };
  }
  function p100(part, whole) { return whole > 0 ? Math.max(0, part) / whole * 100 : 0; }

  /* ---------- Month by month to 31 March ---------- */

  function pfForMonth(basicMonthly, mode, month) {
    if (mode !== 'capped') return pfMonthly(basicMonthly, mode);
    var before = pfMonthly(basicMonthly, mode, RULES.pf.ceilingBefore), after = pfMonthly(basicMonthly, mode);
    if (month < 5) return before;
    if (month === 5) return before * 16 / 30 + after * 14 / 30; // 17 September split
    return after;
  }

  var NO_PROOFS = { rent: 0, other80C: 0, ownNps: 0, healthSelf: 0, healthParents: 0, homeLoanInterest: 0, otherDeductions: 0 };

  /*
   * opts.regime        regime your employer is deducting tax under
   * opts.proofMonth    first month payroll uses only proved deductions (9 = January)
   * opts.proofs        true = everything declared is proved, false = nothing is
   * opts.startMonth    first month with this employer (0 = April)
   * opts.bonus, opts.bonusMonth
   * opts.taxSoFar      tax this employer has already cut, with opts.paidMonths = months already paid
   * opts.earlierIncome, opts.earlierTax   salary and tax from a previous employer this tax year
   */
  function monthPlan(rawInput, opts) {
    var input = normalise(rawInput), p = payStructure(input);
    var regime = opts.regime === 'old' ? 'old' : 'new';
    var start = clamp(Math.floor(Number(opts.startMonth) || 0), 0, 11);
    var proofMonth = clamp(opts.proofMonth === undefined ? 9 : Number(opts.proofMonth), start, 11);
    var worked = 12 - start, share = worked / 12;
    var bonus = num(opts.bonus), bonusMonth = clamp(opts.bonusMonth === undefined ? 11 : Number(opts.bonusMonth), start, 11);
    var paidMonths = clamp(Math.floor(Number(opts.paidMonths) || 0), start, 12);
    var known = opts.taxSoFar !== undefined && opts.taxSoFar !== null && opts.taxSoFar !== '';

    var pf = MONTHS.map(function (_, m) { return m < start ? 0 : pfForMonth(p.basic / 12, input.pfMode, m); });
    var pfYear = pf.reduce(function (a, b) { return a + b; }, 0);
    // The same pay for only the months worked here.
    var part = {};
    for (var k in p) part[k] = p[k] * share;

    function yearTax(inp, withBonus) {
      var part2 = copy(inp, { rent: inp.rent * share, profTax: inp.profTax * share });
      var d = deductionsFor(regime, part2, part, pfYear);
      var income = salaryIncome(part, false) + (withBonus ? bonus : 0);
      return incomeTax(income - RULES[regime].standard - d.total, regime, inp.age).total;
    }
    var proved = opts.proofs === false ? copy(input, NO_PROOFS) : input;
    var declaredTax = yearTax(input, false), provedTax = yearTax(proved, false);
    var bonusTax = yearTax(proved, true) - provedTax;

    var paid = 0, rows = [];
    for (var m = 0; m < 12; m++) {
      if (m < start) { rows.push({ month: MONTHS[m], index: m, worked: false, gross: 0, pf: 0, profTax: 0, tax: 0, inHand: 0 }); continue; }
      var target = m >= proofMonth ? provedTax : declaredTax, tax;
      if (known && m < paidMonths) tax = num(opts.taxSoFar) / Math.max(1, paidMonths - start);
      else tax = Math.max(0, target - paid) / (12 - m);
      paid += tax;
      var extra = m === bonusMonth ? bonus : 0, extraTax = m === bonusMonth ? bonusTax : 0;
      var gross = p.gross / 12;
      rows.push({ month: MONTHS[m], index: m, worked: true, past: m < paidMonths, gross: gross, bonus: extra, pf: pf[m], profTax: input.profTax / 12, tax: tax + extraTax, inHand: gross + extra - pf[m] - input.profTax / 12 - tax - extraTax });
    }

    // What the return will say: every deduction can still be claimed there, in whichever regime is cheaper.
    var cut = rows.reduce(function (a, r) { return a + r.tax; }, 0) + num(opts.earlierTax);
    function finalTax(reg) {
      var inp = copy(input, { rent: input.rent * share, profTax: input.profTax * share });
      var d = deductionsFor(reg, inp, part, pfYear);
      return incomeTax(salaryIncome(part, false) + bonus + num(opts.earlierIncome) - RULES[reg].standard - d.total, reg, input.age).total;
    }
    var fin = { 'new': finalTax('new'), old: finalTax('old') };
    var bestReg = fin.old < fin['new'] - 0.5 ? 'old' : 'new';
    return { rows: rows, taxCut: cut, finalTax: fin[bestReg], finalRegime: bestReg, byRegime: fin, balance: fin[bestReg] - cut, pfYear: pfYear, declaredTax: declaredTax, provedTax: provedTax };
  }

  /* ---------- Offers ---------- */

  /*
   * Smallest CTC, to the nearest 1,000, that gives at least this much in hand each month.
   * In-hand pay dips slightly just above the 12 lakh rebate limit, so scan for the first
   * CTC that works before narrowing down; plain halving could land past the dip.
   */
  function ctcForInHand(target, rawInput) {
    target = num(target);
    if (!target) return 0;
    var base = normalise(rawInput), variableShare = base.ctc ? base.variable / base.ctc : 0;
    function enough(ctc) { return evaluate(copy(base, { ctc: ctc, variable: ctc * variableShare })).inHand >= target; }
    var top = 100000;
    while (!enough(top)) { top *= 2; if (top > 1e10) return null; }
    var cell = top / 500, hi = cell;
    while (!enough(hi)) hi += cell;
    var lo = hi - cell;
    for (var i = 0; i < 50; i++) { var mid = (lo + hi) / 2; if (enough(mid)) hi = mid; else lo = mid; }
    var rounded = Math.ceil(hi / 1000 - 1e-6) * 1000;
    return enough(rounded) ? rounded : Math.ceil(hi);
  }

  function compareOffers(offers) {
    return offers.map(function (o) {
      var e = evaluate(o), joining = num(o.joiningBonus);
      return {
        result: e,
        inHand: e.inHand,
        afterRent: e.inHand - e.input.rent,
        joiningAfterTax: joining - taxOnExtra(e, joining),
        firstYearCash: e.inHand * 12 + e.bonusAfterTax + joining - taxOnExtra(e, joining),
        savedForYou: e.pay.employeePf + e.pay.employerPf + e.pay.employerNps
      };
    });
  }

  // Extra tax if this much more salary arrived this year.
  function taxOnExtra(e, extra) {
    var r = e[e.best];
    return incomeTax(r.taxable + extra, e.best, e.input.age).total - r.tax;
  }

  // Share of the next 1,000 rupees that goes to tax.
  function marginalRate(e) {
    return clamp(taxOnExtra(e, 1000) / 1000, 0, 1);
  }

  return {
    RULES: RULES, MONTHS: MONTHS, DEFAULTS: DEFAULTS,
    normalise: normalise, slabTax: slabTax, incomeTax: incomeTax, payStructure: payStructure, isHraCity: isHraCity,
    hraExemption: hraExemption, evaluate: evaluate, breakEven: breakEven, breakEvenCurve: breakEvenCurve,
    waysToSave: waysToSave, monthPlan: monthPlan, pfForMonth: pfForMonth, ctcForInHand: ctcForInHand,
    compareOffers: compareOffers, marginalRate: marginalRate
  };
});
