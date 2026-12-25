"""
Opens the planner in a real browser and uses it like a visitor would.

Run from the site folder:  python _tests/planner_ui.py [use | sizes] [folder for screenshots]
"use" clicks through every feature, "sizes" checks every view on phone, tablet and desktop.
The two parts do not depend on each other, so they can run at the same time.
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
PART = sys.argv[1] if len(sys.argv) > 1 else "all"
SHOTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
sys.stdout.reconfigure(encoding="utf-8")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("localhost", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://localhost:{server.server_port}"
URL = BASE + "/planner/"

passed, failed = [], []


def check(name, ok, detail=""):
    (passed if ok else failed).append(name)
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else f"  -> {detail}"))


def number(text):
    return int(re.sub(r"[^\d-]", "", text) or 0)


with sync_playwright() as p:
    browser = p.chromium.launch()

    def fresh(width=1280, height=900, scheme="light", workers="block", today="2026-12-25", **kw):
        ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=scheme, service_workers=workers, **kw)
        ctx.route(re.compile(r"^https?://(?!localhost)"), lambda r: r.abort())
        ctx.add_init_script(f"window.__plannerToday = '{today}T10:00:00';")
        page = ctx.new_page()
        page.problems = []
        page.on("pageerror", lambda e: page.problems.append(str(e)))
        page.on("console", lambda m: page.problems.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
        return ctx, page

    def tab(page, name):
        page.click(f"#tab-{name}")
        page.wait_for_timeout(60)

    if PART in ("all", "use"):
        # ---------- First visit ----------
        ctx, page = fresh()
        page.goto(URL)
        check("opens on the January question", page.inner_text("h1") == "Will your pay drop in January?" and page.is_visible("#panel-march"))
        first = page.inner_text("#marchVerdict")
        ex = "{ctc:1800000,variable:150000,rent:25000,city:'Bengaluru',other80C:50000,healthSelf:20000,profTax:2400}"
        lost = page.evaluate("(() => { const s = %s, o = p => ({regime:'old', proofs:p, proofMonth:9, paidMonths:8}); return Math.round(SalaryEngine.monthPlan(s, o(true)).rows[9].inHand - SalaryEngine.monthPlan(s, o(false)).rows[9].inHand) })()" % ex)
        check("before they pick a regime, it answers for both", "It depends" in first and f"{number(first.split('handed in:')[1].split('less')[0])}" == str(lost) and "no drop" in first, first)
        check("tells people who are not sure which regime they are on", "never chose" in page.inner_text("#regimeHint"))
        tab(page, "take")
        hero = number(page.inner_text("#heroValue"))
        engine = page.evaluate("Math.round(SalaryEngine.evaluate({ctc:1800000,variable:150000,rent:25000,city:'Bengaluru',other80C:50000,healthSelf:20000,profTax:2400}).inHand)")
        check("shows the example's take-home", hero == engine and hero > 100000, f"{hero} vs {engine}")
        check("says it is an example", "example" in page.inner_text("#ctcHint"))
        parts = [number(t) for t in page.locator("#splitLegend b").all_inner_texts()]
        check("the CTC split adds up", abs(sum(parts) - 1800000) <= 3, sum(parts))

        # ---------- Typing ----------
        page.fill("#ctc", "")
        page.type("#ctc", "2500000")
        check("adds Indian commas while typing", page.input_value("#ctc") == "25,00,000", page.input_value("#ctc"))
        page.wait_for_timeout(60)
        check("updates as you type", number(page.inner_text("#heroValue")) > hero)
        check("stops calling it an example", "example" not in page.inner_text("#ctcHint"))
        page.fill("#ctc", "")
        page.type("#ctc", "24")
        page.wait_for_timeout(60)
        page.click("#ctcHint button")
        check("offers to turn 24 into 24 lakh", page.input_value("#ctc") == "24,00,000", page.input_value("#ctc"))
        page.focus("#ctc")
        page.evaluate("document.getElementById('ctc').setSelectionRange(2, 2)")
        page.keyboard.press("5")
        check("keeps the cursor in place mid-number", page.input_value("#ctc") == "2,45,00,000" and page.evaluate("document.getElementById('ctc').selectionStart") == 4, page.input_value("#ctc") + " @" + str(page.evaluate("document.getElementById('ctc').selectionStart")))

        # ---------- Until March ----------
        page.fill("#ctc", "3000000")
        page.fill("#variable", "300000")
        page.fill("#rent", "60000")
        page.select_option("#city", "Mumbai")
        page.check("input[name=planRegime][value=old]", force=True)
        check("choosing Old opens the savings boxes", page.is_visible("#other80C"))
        for field, value in (("other80C", "114000"), ("ownNps", "50000"), ("healthSelf", "25000"), ("healthParents", "50000")):
            page.fill("#" + field, value)
        page.check("#parentsSenior")
        tab(page, "march")
        page.check("input[name=planRegime][value=new]", force=True)
        page.wait_for_timeout(60)
        check("new regime: a plain no", page.inner_text("#marchVerdict h3").startswith("No.") and not page.is_visible("#proofWhen"), page.inner_text("#marchVerdict"))
        check("new regime: still told what else can cut pay", "bonus" in page.inner_text(".reasons") and "₹1,800 to ₹3,000" in page.inner_text(".reasons"))
        page.click("button[data-open=planBonus]")
        check("the bonus link opens the right box", page.evaluate("document.activeElement.id") == "planBonus")
        check("new regime: no proof list", not page.is_visible("#proofBlock"))
        page.check("input[name=planRegime][value=old]", force=True)
        page.wait_for_timeout(60)
        verdict = page.inner_text("#marchVerdict h3")
        check("old regime: a plain yes, with the amount", verdict.startswith("Yes, by ₹") and "unless you hand in your proofs" in verdict, verdict)
        drop = number(verdict)
        truth = page.evaluate("""(() => { const s = JSON.parse(localStorage.getItem('toolshub-planner-v1')).me, o = p => ({regime:'old', proofs:p, proofMonth:9, paidMonths:8});
            return Math.round(SalaryEngine.monthPlan(s, o(true)).rows[9].inHand - SalaryEngine.monthPlan(s, o(false)).rows[9].inHand) })()""")
        check("the drop matches the engine", abs(drop - truth) <= 1 and drop > 50000, f"{drop} vs {truth}")
        page.select_option("#proofMonth", "10")
        page.wait_for_timeout(60)
        later = page.inner_text("#marchVerdict h3")
        check("a later proof month means a bigger monthly cut", "February to March" in later and number(later) > drop * 1.4, later)
        page.select_option("#proofMonth", "9")
        page.wait_for_timeout(60)
        check("lists the proofs that apply", page.locator("#proofList li").count() == 5, page.locator("#proofList li").count())
        check("last payslip defaults to November on 25 December", page.input_value("#lastPayslip") == "7", page.input_value("#lastPayslip"))
        page.locator("#proofList input").first.check()
        tab(page, "tax")
        check("old regime wins for this person", "old regime is cheaper" in page.inner_text("#taxVerdict"))

        # ---------- Reload keeps the numbers ----------
        page.reload()
        check("remembers numbers after a reload", page.input_value("#ctc") == "30,00,000" and page.get_attribute("#tab-tax", "aria-selected") == "true")

        # ---------- Offers ----------
        tab(page, "offers")
        check("compares one offer to start with", page.locator("#offerTable thead th").count() == 3)
        need = number(page.locator("#offerTable tbody tr").last.locator("td").nth(1).inner_text())
        page.fill("#offer0ctc", str(need))
        page.fill("#offer0variable", "0")
        page.wait_for_timeout(80)
        page.click("#addOffer")
        check("adds an offer and moves to it", page.evaluate("document.activeElement.id") == "offer1ctc")
        page.fill("#offer1name", "<img src=x onerror=window.__hacked=1>")
        page.wait_for_timeout(80)
        check("offer names are shown as plain text", "<img" in page.locator("#offerTable thead th").nth(3).inner_text() and page.evaluate("window.__hacked") is None)
        page.fill("#askInHand", "200000")
        page.wait_for_timeout(80)
        ask = number(page.inner_text("#askAnswer strong"))
        check("asking for that CTC gives that take-home", page.evaluate("c => { const s = JSON.parse(localStorage.getItem('toolshub-planner-v1')).me; return SalaryEngine.evaluate({...s, ctc:c, variable:c*s.variable/s.ctc}).inHand }", ask) >= 200000, ask)

        # ---------- Keyboard ----------
        page.focus("#tab-offers")
        page.keyboard.press("ArrowRight")
        check("arrow keys move between tabs", page.evaluate("document.activeElement.id") == "tab-march" and page.is_visible("#panel-march"))

        # ---------- Shared link ----------
        link = page.evaluate("""async () => { let got; navigator.clipboard.writeText = async t => { got = t }; document.getElementById('copyLink').click(); await new Promise(r => setTimeout(r, 80)); return got }""")
        check("no page errors in the main run", not page.problems, page.problems[:3])
        ctx2, other = fresh()
        other.goto(URL)
        other.fill("#ctc", "999999")
        other.wait_for_timeout(60)
        other.goto("about:blank")
        other.goto(link)
        check("a shared link opens with the sender's numbers", other.input_value("#ctc") == "30,00,000", other.input_value("#ctc"))
        check("salary is removed from the address at once", "#" not in other.url, other.url)
        check("it says the numbers are shared", other.is_visible("#sharedNotice"))
        other.fill("#rent", "1")
        other.wait_for_timeout(60)
        check("a shared link never overwrites your own numbers", "999999" in other.evaluate("localStorage.getItem('toolshub-planner-v1')"))
        other.click("#sharedDrop")
        check("your own numbers come back", other.input_value("#ctc") == "9,99,999", other.input_value("#ctc"))
        other.goto("about:blank")
        other.goto(URL + "#p=not-a-real-plan")
        check("a broken link falls back safely", other.input_value("#ctc") == "9,99,999" and not other.problems, other.problems[:2])
        ctx2.close()

        # ---------- Clear ----------
        tab(page, "take")
        page.click("#clearAll")
        page.wait_for_timeout(60)
        check("clearing removes the stored numbers from view", page.input_value("#ctc") == "" and page.is_visible(".empty-note") and not page.is_visible("#heroValue"))
        page.type("#ctc", "1200000")
        page.wait_for_timeout(60)
        check("works again after clearing", number(page.inner_text("#heroValue")) > 80000)
        ctx.close()

        # ---------- Under the real address: what could analytics and ads see? ----------
        ctx, page = fresh()
        asked = []
        ctx.route(re.compile(r"^https?://(?!localhost)"), lambda r: (asked.append(r.request.url + " " + (r.request.header_value("referer") or "")), r.abort()))

        def from_disk(route):
            f = ROOT / route.request.url.split("tools.akibsaify.in", 1)[1].split("?")[0].split("#")[0].lstrip("/")
            f = f / "index.html" if f.is_dir() else f
            route.fulfill(path=str(f)) if f.is_file() else route.fulfill(status=404)

        ctx.route("https://tools.akibsaify.in/**", from_disk)
        shared_part = link.split("#", 1)[1]
        page.goto("https://tools.akibsaify.in/planner/#" + shared_part)
        page.wait_for_timeout(250)
        told = page.evaluate("JSON.stringify([...dataLayer].map(a => [...a]))")
        check("live: analytics and ads do load", any("googletagmanager" in u for u in asked) and any("adsbygoogle" in u for u in asked), asked[:3])
        check("live: they are never told the salary", shared_part[:40] not in " ".join(asked) + told and "3000000" not in " ".join(asked) + told and page.input_value("#ctc") == "30,00,000", told)
        ctx.close()

        # ---------- The rest of the year ----------
        for today, title, first_tab in (("2027-02-10", "Why did your pay drop?", "march"), ("2027-04-20", "Salary planner", "take")):
            ctx, page = fresh(today=today)
            page.goto(URL)
            check(f"{today}: headline is '{title}'", page.inner_text("h1") == title and page.is_visible(f"#panel-{first_tab}"), page.inner_text("h1"))
            if first_tab == "march":
                page.check("input[name=planRegime][value=old]", force=True)
                page.wait_for_timeout(60)
                check("in February it counts only the months left", "February to March" in page.inner_text("#marchVerdict h3"), page.inner_text("#marchVerdict h3"))
            else:
                check("after March it says the rules may have changed", page.is_visible("#yearNotice"))
            check(f"{today}: no page errors", not page.problems, page.problems[:2])
            ctx.close()
        ctx, page = fresh(390, 800)
        page.goto(URL)
        check("the bar on a phone shows January's pay", page.inner_text("#mobileLabel") == "January, with no proofs" and number(page.inner_text("#mobileValue")) > 50000, page.inner_text("#mobileBar"))
        ctx.close()

        # ---------- Offline ----------
        ctx, page = fresh(workers="allow")
        page.goto(URL)
        page.evaluate("navigator.serviceWorker.ready")
        page.wait_for_timeout(400)
        page.reload()
        ctx.set_offline(True)
        page.reload()
        check("works with no internet", "It depends" in page.inner_text("#marchVerdict"))
        ctx.close()
    if PART in ("all", "sizes"):
        # ---------- Every view, every size, both themes ----------
        old_fan = {"me": {"ctc": 3000000, "variable": 300000, "rent": 60000, "city": "Mumbai", "other80C": 114000, "ownNps": 50000, "healthSelf": 25000, "healthParents": 50000, "parentsSenior": True, "profTax": 2500}, "plan": {"regime": "old"}, "offers": [{"name": "Offer A", "ctc": 3800000, "variable": 400000, "joiningBonus": 200000, "rent": 45000, "city": "Pune"}, {"name": "Offer B", "ctc": 3300000, "rent": 30000, "city": "Other"}]}
        for width, height, scheme in ((1280, 900, "light"), (1280, 900, "dark"), (768, 1000, "light"), (360, 740, "light"), (360, 740, "dark")):
            ctx, page = fresh(width, height, scheme)
            page.add_init_script(f"localStorage.setItem('toolshub-planner-v1', {json.dumps(json.dumps(old_fan))})")
            page.goto(URL)
            page.wait_for_timeout(120)
            check(f"{width}px {scheme}: opens at the top of the page", page.evaluate("window.scrollY") == 0, page.evaluate("window.scrollY"))
            for name in ("take", "tax", "march", "offers"):
                tab(page, name)
                wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                check(f"{width}px {scheme}: {name} fits without sideways scrolling", wide <= 0, f"{wide}px too wide")
                clipped = page.evaluate("""() => [...document.querySelectorAll('.results svg')].filter(s => s.clientWidth).flatMap(s => { const b = s.getBoundingClientRect(); return [...s.querySelectorAll('text')].filter(t => { const r = t.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1 }).map(t => t.textContent) })""")
                check(f"{width}px {scheme}: {name} chart labels are not cut off", not clipped, clipped)
                if SHOTS:
                    page.screenshot(path=str(SHOTS / f"{width}-{scheme}-{name}.png"), full_page=True)
            check(f"{width}px {scheme}: no page errors", not page.problems, page.problems[:3])
            if SHOTS and width == 1280 and scheme == "light":
                tab(page, "march")
                page.pdf(path=str(SHOTS / "print.pdf"), format="A4")
            ctx.close()

    browser.close()

server.shutdown()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
