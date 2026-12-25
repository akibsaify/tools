"""
Opens every page of the site on a phone and a desktop, and checks links and the corrected calculators.

Run from the site folder:  python _tests/site.py links | phone | desktop | maths  [folder for screenshots]
The four parts do not depend on each other, so they can run at the same time.
Everything outside this computer is blocked, so tests never reach analytics or ads.
"""
import functools
import http.server
import json
import pathlib
import re
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PART = sys.argv[1] if len(sys.argv) > 1 else "links"
SHOTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
sys.stdout.reconfigure(encoding="utf-8")
bad = []


def check(name, ok, detail=""):
    if not ok:
        bad.append(name)
        print(f"  FAIL {name}  -> {detail}")


def number(text):
    return int(re.sub(r"[^\d-]", "", text) or 0)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("localhost", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://localhost:{server.server_port}"
pages = sorted(p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*.html") if "_tests" not in p.parts)

if PART == "links":
    links = 0
    for page in pages:
        html = (ROOT / page).read_text(encoding="utf-8")
        for href in set(re.findall(r'(?:href|src)="(/[^"#?]*)', html)):
            links += 1
            target = ROOT / href.lstrip("/")
            check(f"{page} links to {href}", target.is_file() or (target / "index.html").is_file(), "missing")
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
            try:
                json.loads(block)
            except ValueError as e:
                check(f"{page} structured data", False, e)
        check(f"{page} has the planner in its menu", 'href="/planner/"' in html)
        check(f"{page} has no dead ad box", 'data-ad-slot="auto"' not in html)
    listed = re.findall(r"<loc>https://tools\.akibsaify\.in/([^<]*)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))
    for loc in listed:
        target = ROOT / loc
        check(f"sitemap entry {loc or 'home'}", target.is_file() or (target / "index.html").is_file())
    print(f"{len(pages)} pages, {links} internal links, {len(listed)} sitemap entries checked")

if PART in ("phone", "desktop", "maths"):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        width = 360 if PART == "phone" else 1280
        ctx = browser.new_context(viewport={"width": width, "height": 800}, service_workers="block")
        ctx.route(re.compile(r"^https?://(?!localhost)"), lambda r: r.abort())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def press(selector):  # click without waiting for smooth scrolling
            page.eval_on_selector(selector, "e => e.click()")

        if PART != "maths":
            for name in pages:
                errors.clear()
                page.goto(f"{BASE}/{name}", wait_until="domcontentloaded")
                wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                check(f"{width}px {name} fits the screen", wide <= 0, f"{wide}px too wide")
                check(f"{width}px {name} has no script errors", not errors, errors[:2])
            print(f"{len(pages)} pages opened at {width}px")
            if SHOTS:
                page.goto(BASE + "/", wait_until="domcontentloaded")
                page.screenshot(path=str(SHOTS / f"home-{width}.png"))
        else:
            # Salary: all three PF choices must agree with the tested engine (new regime, no bonus)
            page.goto(BASE + "/tools/salary-calculator.html", wait_until="domcontentloaded")
            page.add_script_tag(url="/assets/js/salary-engine.js")
            for ctc in (1200000, 1500000, 3000000):
                page.fill("#annualCTC", str(ctc))
                for mode in ("full", "capped", "none"):
                    press(f'#pfToggle button[data-val="{mode}"]')
                    shown = number(page.inner_text("#monthlyInHand"))
                    truth = page.evaluate("([c, m]) => SalaryEngine.evaluate({ctc: c, basicPct: 40, pfMode: m, profTax: 2400}).new.cash.monthly", [ctc, mode])
                    check(f"salary page {ctc} {mode}", abs(shown - truth) <= 2, f"{shown} vs {truth:.0f}")
                    if ctc == 1200000:
                        print(f"12 lakh CTC, PF {mode}: {shown}")

            # HRA: basic 50,000, HRA 25,000, rent 40,000 -> the city rule decides
            page.goto(BASE + "/tools/hra-calculator.html", wait_until="domcontentloaded")
            for field, value in (("basicSalary", 50000), ("hraReceived", 30000), ("rentPaid", 40000)):
                page.fill("#" + field, str(value))
            press("#metroBtn")
            check("HRA in a big city", number(page.inner_text("#exemptHRA")) == 25000, page.inner_text("#exemptHRA"))
            press("#nonMetroBtn")
            check("HRA elsewhere", number(page.inner_text("#exemptHRA")) == 20000, page.inner_text("#exemptHRA"))

            # GST: every rate on offer
            page.goto(BASE + "/tools/gst-calculator.html", wait_until="domcontentloaded")
            rates = page.eval_on_selector_all("#gstRate option", "o => o.map(x => x.value)")
            check("GST rates offered", rates == ["3", "5", "18", "40", "12", "28"], rates)
            page.fill("#amount", "10000")
            for rate in rates:
                page.select_option("#gstRate", rate)
                page.wait_for_timeout(350)
                check(f"GST at {rate}%", str(f"{10000 + int(rate) * 100:,}") in page.inner_text("body"), "total not shown")
        ctx.close()
        browser.close()

server.shutdown()
print("all good" if not bad else f"{len(bad)} problems")
sys.exit(1 if bad else 0)
