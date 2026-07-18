from pathlib import Path

from playwright.sync_api import sync_playwright


ARTIFACTS = Path(__file__).parent / "artifacts"
ARTIFACTS.mkdir(parents=True, exist_ok=True)


def replace_value(page, selector, value):
    page.locator(selector).fill(str(value))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
    console_errors = []
    page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: console_errors.append(str(error)))

    page.goto("http://127.0.0.1:4177", wait_until="networkidle")
    page.locator("#incomeChart .curve-line").first.wait_for(state="visible")

    assert page.locator(".app-shell").evaluate("el => getComputedStyle(el).backgroundColor") == "rgb(36, 28, 78)"
    assert page.locator("#severanceValue").inner_text() == "¥8w"
    assert page.locator("#severanceValue").get_attribute("aria-label") == "8万元"
    assert page.locator("#oldMonthlySalary").input_value() == "20,000"
    assert "¥20,000" in page.locator("#severanceFormula").inner_text()
    outcome_text = page.locator("#outcomeGrid").inner_text()
    assert "¥72w" in outcome_text
    assert "¥82.8w" in outcome_text
    assert "¥83.9w" in outcome_text

    curves = page.locator("#incomeChart .current-curves .curve-line")
    assert curves.count() == 3
    assert curves.nth(0).get_attribute("stroke-width") == "1.25"
    assert curves.nth(1).get_attribute("stroke-width") == "1.75"
    assert curves.nth(2).get_attribute("stroke-width") == "1.75"
    assert curves.nth(0).get_attribute("stroke-dasharray") == "10 8"
    assert curves.nth(1).get_attribute("stroke-dasharray") is None
    assert curves.nth(2).get_attribute("stroke-dasharray") == "18 7 3 7"
    assert "¥100w" in page.locator("#incomeChart").text_content()

    default_differences = page.locator("#cursorValues").inner_text()
    assert "比留任多 ¥10.8w" in default_differences
    assert "比主动跳槽多 ¥1.1w" in default_differences
    assert "比留任多 ¥11.9w" in default_differences
    assert page.locator(".difference-button").count() == 3
    assert "10.8万元" in page.locator('.difference-button[data-first="jump"][data-second="stay"]').get_attribute("aria-label")

    visibility_buttons = page.locator("[data-visibility]")
    assert visibility_buttons.count() == 3
    assert all(visibility_buttons.nth(index).get_attribute("aria-pressed") == "true" for index in range(3))
    stay_toggle = page.locator('[data-visibility="stay"]')
    jump_toggle = page.locator('[data-visibility="jump"]')
    layoff_toggle = page.locator('[data-visibility="layoff"]')

    stay_toggle.click()
    assert stay_toggle.get_attribute("aria-pressed") == "false"
    assert page.locator('.current-curve[data-scenario="stay"]').count() == 0
    assert page.locator('.current-curve[data-scenario="jump"]').count() == 1
    assert page.locator('.cursor-node[data-scenario="stay"]').count() == 0
    assert page.locator('.difference-button[data-first="jump"][data-second="stay"]').is_disabled()
    assert "¥72w" in page.locator("#cursorValues").inner_text()
    assert page.locator('[data-restore-curve="stay"]').count() == 1
    page.locator('[data-restore-curve="stay"]').click()
    assert stay_toggle.get_attribute("aria-pressed") == "true"
    assert page.locator('.current-curve[data-scenario="stay"]').count() == 1

    jump_toggle.focus()
    jump_toggle.press("Enter")
    assert jump_toggle.get_attribute("aria-pressed") == "false"
    jump_toggle.press("Enter")
    assert jump_toggle.get_attribute("aria-pressed") == "true"

    for toggle in (stay_toggle, jump_toggle, layoff_toggle):
        toggle.click()
    assert page.locator("#allHiddenState").is_visible()
    assert page.locator("#incomeChart .current-curve").count() == 0
    assert page.locator("#incomeChart .cursor-node").count() == 0
    assert "¥83.9w" in page.locator("#outcomeGrid").inner_text()
    page.screenshot(path=str(ARTIFACTS / "all-hidden.png"), full_page=False)
    page.locator("#showAllCurves").click()
    assert page.locator("#allHiddenState").is_hidden()
    assert page.locator("#incomeChart .current-curve").count() == 3
    assert all(visibility_buttons.nth(index).get_attribute("aria-pressed") == "true" for index in range(3))

    replace_value(page, "#tenureYears", "3.5")
    assert page.locator("#severanceValue").inner_text() == "¥9w"
    assert page.locator("#nMonthsValue").inner_text() == "4.5 个月"

    replace_value(page, "#newMonthlySalary", "26,000")
    assert page.locator("#salaryDeltaValue").inner_text() == "+¥6,000"
    assert "¥93.6w" in page.locator("#outcomeGrid").inner_text()
    page.wait_for_timeout(180)
    assert page.locator("#incomeChart .previous-curve").count() == 3
    assert page.locator("#incomeChart .current-curve.is-entering").count() == 3
    page.wait_for_timeout(650)
    assert page.locator("#incomeChart .previous-curve").count() == 0

    replace_value(page, "#gapMonths", "5")
    page.wait_for_timeout(180)
    assert "零收入 5 个月" in page.locator("#incomeChart").text_content()
    assert page.locator("#incomeChart .intersection-marker").count() >= 1
    assert page.locator("#incomeChart .intersection-ripple").count() >= 2
    ripple_count = page.locator("#incomeChart .intersection-ripple").count()
    page.locator("#incomeChart").focus()
    page.locator("#incomeChart").press("ArrowLeft")
    assert page.locator("#incomeChart .intersection-ripple").count() == ripple_count
    layoff_toggle.click()
    assert page.locator("#incomeChart .intersection-marker").count() == 0
    assert page.locator('.difference-button[data-first="layoff"]').first.is_disabled()
    layoff_toggle.click()
    assert page.locator("#incomeChart .intersection-marker").count() >= 1
    assert page.locator("#incomeChart .intersection-ripple").count() == 0

    replace_value(page, "#tenureYears", "3.25")
    assert page.locator("#tenureYearsError").inner_text()
    assert page.locator("#incomeChart .current-curves .curve-line").count() == 3
    replace_value(page, "#tenureYears", "")
    assert page.locator("#tenureYearsError").inner_text()

    page.locator("#resetButton").click()
    page.wait_for_timeout(850)
    assert page.locator("#severanceValue").inner_text() == "¥8w"
    assert page.locator("#gapMonths").input_value() == "3"

    jump_difference = page.locator('.difference-button[data-first="jump"][data-second="stay"]')
    jump_difference.focus()
    assert page.locator("#differenceBracketLayer .difference-bracket").count() == 1
    assert page.locator("#differenceBracketLayer .difference-label-text").text_content() == "多 ¥10.8w"
    page.wait_for_timeout(420)
    page.screenshot(path=str(ARTIFACTS / "difference-bracket.png"), full_page=False)
    stay_toggle.click()
    assert page.locator("#differenceBracketLayer").text_content() == ""
    assert page.locator('.difference-button[data-first="jump"][data-second="stay"]').is_disabled()
    stay_toggle.click()

    replace_value(page, "#newMonthlySalary", "15,000")
    assert "比留任少 ¥18w" in page.locator("#cursorValues").inner_text()
    replace_value(page, "#newMonthlySalary", "20,000")
    assert "与留任相同" in page.locator("#cursorValues").inner_text()
    replace_value(page, "#newMonthlySalary", "28,000")
    assert page.locator("#salaryDeltaValue").inner_text() == "+¥8,000"
    replace_value(page, "#newMonthlySalary", "30,000")
    assert page.locator("#salaryDeltaValue").inner_text() == "+¥1w"

    page.emulate_media(reduced_motion="reduce")
    replace_value(page, "#gapMonths", "5")
    page.wait_for_timeout(180)
    assert page.locator("#incomeChart .previous-curve").count() == 0
    assert page.locator("#incomeChart .intersection-ripple").count() == 0
    page.emulate_media(reduced_motion="no-preference")

    page.locator("#resetButton").click()
    page.wait_for_timeout(850)
    chart = page.locator("#incomeChart")
    chart.focus()
    chart.press("End")
    chart.press("ArrowLeft")
    assert page.locator("#selectedMonthValue").inner_text() == "第 35 个月"

    page.screenshot(path=str(ARTIFACTS / "desktop.png"), full_page=True)
    desktop_overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert desktop_overflow <= 1

    page.set_viewport_size({"width": 390, "height": 844})
    page.reload(wait_until="networkidle")
    page.locator("#incomeChart .curve-line").first.wait_for(state="visible")
    mobile_overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert mobile_overflow <= 1
    assert page.locator(".difference-button").count() == 3
    page.screenshot(path=str(ARTIFACTS / "mobile.png"), full_page=True)

    assert not console_errors, f"Browser errors: {console_errors}"
    print("BROWSER_TEST_OK")
    browser.close()
