"""
A second, separately written version of the salary maths, used only to check the first.

It is deliberately written in a different style from assets/js/salary-engine.js: monthly
amounts first, bracket tables with a fixed base tax, and no shared helpers. If both versions
agree on thousands of random salaries, a slip in either one would have to be made twice.

Run:  python _tests/reference.py      (writes _tests/fixtures/reference-cases.json)
"""
import json
import pathlib
import random

NEW = [(2400000, 300000, 30), (2000000, 200000, 25), (1600000, 120000, 20), (1200000, 60000, 15), (800000, 20000, 10), (400000, 0, 5)]
OLD = {
    "below60": [(1000000, 112500, 30), (500000, 12500, 20), (250000, 0, 5)],
    "senior": [(1000000, 110000, 30), (500000, 10000, 20), (300000, 0, 5)],
    "super": [(1000000, 100000, 30), (500000, 0, 20)],
}
BIG_CITIES = {"Mumbai", "Delhi", "Kolkata", "Chennai", "Bengaluru", "Hyderabad", "Pune", "Ahmedabad"}


def bracket(income, table):
    for floor, base, pct in table:
        if income > floor:
            return base + (income - floor) * pct / 100
    return 0.0


def total_tax(income, regime, age):
    income = max(income, 0)
    table = NEW if regime == "new" else OLD[age]
    tax = bracket(income, table)
    if regime == "new":
        if income <= 1200000:
            tax = 0.0
        else:
            tax = min(tax, income - 1200000)
        steps = [(5000000, 0, 10), (10000000, 10, 15), (20000000, 15, 25)]
    else:
        if income <= 500000:
            tax = max(0.0, tax - 12500)
        steps = [(5000000, 0, 10), (10000000, 10, 15), (20000000, 15, 25), (50000000, 25, 37)]
    with_surcharge = tax
    for limit, pct_below, pct_above in steps:
        if income > limit:
            normal = tax * (100 + pct_above) / 100
            ceiling = bracket(limit, table) * (100 + pct_below) / 100 + income - limit
            with_surcharge = max(tax, min(normal, ceiling))
    return with_surcharge * 1.04


def year(case):
    monthly_fixed = (case["ctc"] - case["variable"]) / 12
    basic = monthly_fixed * case["basicPct"] / 100
    pf_wage = {"none": 0, "full": basic, "capped": min(basic, 25000)}[case["pfMode"]]
    pf = pf_wage * 12 / 100
    gratuity = basic * 15 / 26 / 12 if case["gratuityInCtc"] else 0
    nps = basic * case["employerNpsPct"] / 100
    gross = max(0, monthly_fixed - pf - gratuity - nps)
    big = case["city"] in BIG_CITIES
    hra = max(0, min(basic * (0.5 if big else 0.4), gross - basic))
    perk = max(0, (pf + nps) * 12 - 750000)

    exempt = 0
    if case["rent"] > 0 and hra > 0:
        exempt = max(0, min(hra, case["rent"] - basic / 10, basic * (0.5 if big else 0.4)))

    self_cap = 25000 if case["age"] == "below60" else 50000
    parent_cap = 50000 if case["parentsSenior"] else 25000
    old_off = (
        50000 + exempt * 12 + case["profTax"]
        + min(150000, pf * 12 + case["other80C"])
        + min(50000, case["ownNps"])
        + min(self_cap, case["healthSelf"]) + min(parent_cap, case["healthParents"])
        + min(200000, case["homeLoanInterest"])
        + min(nps * 12, basic * 12 * 0.10)
        + case["otherDeductions"]
    )
    new_off = 75000 + min(nps * 12, basic * 12 * 0.14)
    fixed_income = (gross + nps) * 12 + perk
    out = {}
    for regime, off in (("new", new_off), ("old", old_off)):
        full = total_tax(fixed_income + case["variable"] - off, regime, case["age"])
        only_fixed = total_tax(fixed_income - off, regime, case["age"])
        out[regime] = {
            "tax": full,
            "monthly": gross - pf - case["profTax"] / 12 - only_fixed / 12,
            "bonusAfterTax": case["variable"] - (full - only_fixed),
        }
    return out


def random_case(rng):
    ctc = rng.choice([rng.randint(200000, 3000000), rng.randint(1200000, 1700000), rng.randint(3000000, 12000000), rng.randint(12000000, 90000000)])
    maybe = lambda top: rng.choice([0, rng.randint(0, top)])
    return {
        "ctc": ctc,
        "variable": rng.choice([0, 0, int(ctc * rng.uniform(0.05, 0.35))]),
        "age": rng.choice(["below60", "below60", "below60", "senior", "super"]),
        "basicPct": rng.choice([35, 40, 50, 50, 60]),
        "pfMode": rng.choice(["capped", "full", "none"]),
        "gratuityInCtc": rng.choice([True, False]),
        "employerNpsPct": rng.choice([0, 0, 5, 10, 14]),
        "profTax": rng.choice([0, 2400, 2500]),
        "city": rng.choice(["Mumbai", "Bengaluru", "Pune", "Other", "Other"]),
        "rent": maybe(90000),
        "hraMonthly": None,
        "other80C": maybe(200000),
        "ownNps": maybe(80000),
        "healthSelf": maybe(60000),
        "healthParents": maybe(60000),
        "parentsSenior": rng.choice([True, False]),
        "homeLoanInterest": maybe(350000),
        "otherDeductions": rng.choice([0, 0, 0, rng.randint(0, 100000)]),
    }


if __name__ == "__main__":
    rng = random.Random(20261225)
    cases = []
    for _ in range(3000):
        c = random_case(rng)
        cases.append({"input": c, "expected": year(c)})
    target = pathlib.Path(__file__).parent / "fixtures" / "reference-cases.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(cases, separators=(",", ":")), encoding="utf-8")
    print(len(cases), "cases written")
