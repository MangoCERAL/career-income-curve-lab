import {
  DEFAULT_INPUTS,
  PARAMETER_RULES,
  SCENARIOS,
  calculateModel,
  incomeAt,
  validateParameter,
} from "./calculator.mjs";

const palette = { stay: "#5ee4de", jump: "#ffe052", layoff: "#ff75ae" };
const chartBackground = "#1b163d";
const lineStyles = { stay: "10 8", jump: "", layoff: "18 7 3 7" };
const lineWidths = { stay: 1.25, jump: 1.75, layoff: 1.75 };
const labels = Object.fromEntries(SCENARIOS.map(({ key, label }) => [key, label]));
const pairLabels = {
  "stay-jump": "留任 ↔ 主动跳槽",
  "jump-layoff": "主动跳槽 ↔ 被裁后再入职",
  "stay-layoff": "留任 ↔ 被裁后再入职",
};

const elements = {
  chart: document.querySelector("#incomeChart"),
  cursorValues: document.querySelector("#cursorValues"),
  selectedMonth: document.querySelector("#selectedMonthValue"),
  outcomeMonth: document.querySelector("#outcomeMonth"),
  outcomeGrid: document.querySelector("#outcomeGrid"),
  intersectionList: document.querySelector("#intersectionList"),
  severanceValue: document.querySelector("#severanceValue"),
  severanceFormula: document.querySelector("#severanceFormula"),
  nMonthsValue: document.querySelector("#nMonthsValue"),
  salaryDeltaValue: document.querySelector("#salaryDeltaValue"),
  resetButton: document.querySelector("#resetButton"),
  legendButtons: [...document.querySelectorAll("[data-visibility]")],
  allHiddenState: document.querySelector("#allHiddenState"),
  showAllCurves: document.querySelector("#showAllCurves"),
};

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const state = {
  values: { ...DEFAULT_INPUTS },
  selectedMonth: DEFAULT_INPUTS.horizonMonths,
  model: calculateModel(DEFAULT_INPUTS),
  chartScale: null,
  chartRenderTimer: null,
  curveCleanupTimer: null,
  lastIntersectionSignature: "",
  activeDifference: null,
  visibleScenarios: { stay: true, jump: true, layoff: true },
};

const currencyFormatter = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  maximumFractionDigits: 0,
});
const numberFormatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });

function formatExactCurrency(value) {
  return currencyFormatter.format(Math.round(value)).replace("CN¥", "¥");
}

function formatCurrency(value) {
  const sign = value < 0 ? "−" : "";
  const absoluteValue = Math.abs(value);
  if (absoluteValue < 10_000) return `${sign}${formatExactCurrency(absoluteValue)}`;
  const amountInWan = Math.round((absoluteValue / 10_000) * 10) / 10;
  const compactValue = Number.isInteger(amountInWan) ? amountInWan.toFixed(0) : amountInWan.toFixed(1);
  return `${sign}¥${compactValue}w`;
}

function formatAccessibleCurrency(value) {
  const sign = value < 0 ? "负" : "";
  const absoluteValue = Math.abs(value);
  if (absoluteValue < 10_000) return `${sign}${numberFormatter.format(Math.round(absoluteValue))}元`;
  const amountInWan = Math.round((absoluteValue / 10_000) * 10) / 10;
  const compactValue = Number.isInteger(amountInWan) ? amountInWan.toFixed(0) : amountInWan.toFixed(1);
  return `${sign}${compactValue}万元`;
}

function formatSignedCurrency(value) {
  if (Math.abs(value) < 0.5) return "¥0";
  return `${value > 0 ? "+" : "−"}${formatCurrency(Math.abs(value))}`;
}

function formatAxisCurrency(value) {
  return formatCurrency(value);
}

function formatMonth(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 个月`;
}

function describeDifference(value, baseline, baselineLabel) {
  const delta = value - baseline;
  if (Math.abs(delta) < 0.5) {
    return { delta: 0, direction: "相同", text: `与${baselineLabel}相同`, accessibleText: `与${baselineLabel}相同` };
  }
  const direction = delta > 0 ? "多" : "少";
  return {
    delta,
    direction,
    text: `比${baselineLabel}${direction} ${formatCurrency(Math.abs(delta))}`,
    accessibleText: `比${baselineLabel}${direction}${formatAccessibleCurrency(Math.abs(delta))}`,
  };
}

function isScenarioVisible(key) {
  return state.visibleScenarios[key];
}

function areScenariosVisible(...keys) {
  return keys.every(isScenarioVisible);
}

function areAllScenariosHidden() {
  return SCENARIOS.every(({ key }) => !isScenarioVisible(key));
}

function niceStep(rawStep) {
  const safeStep = Math.max(1, rawStep);
  const magnitude = 10 ** Math.floor(Math.log10(safeStep));
  const fraction = safeStep / magnitude;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return niceFraction * magnitude;
}

function parseFieldValue(name, rawValue) {
  if (String(rawValue).trim() === "") return Number.NaN;
  if (name === "oldMonthlySalary" || name === "newMonthlySalary") {
    return Number(String(rawValue).replace(/[¥,，\s]/g, ""));
  }
  return Number(rawValue);
}

function formatField(name) {
  const input = document.querySelector(`[data-param="${name}"]`);
  const value = state.values[name];
  if (name === "oldMonthlySalary" || name === "newMonthlySalary") {
    input.value = numberFormatter.format(value);
  } else if (name === "tenureYears") {
    input.value = value.toFixed(1);
  } else {
    input.value = String(value);
  }
}

function setFieldError(name, message) {
  const field = document.querySelector(`[data-field="${name}"]`);
  const input = document.querySelector(`[data-param="${name}"]`);
  const error = document.querySelector(`#${name}Error`);
  field.classList.toggle("has-error", Boolean(message));
  input.setAttribute("aria-invalid", message ? "true" : "false");
  input.setAttribute("aria-describedby", `${name}Error`);
  error.textContent = message;
}

function buildPath(points, xScale, yScale) {
  return points.map(({ month, amount }, index) => `${index ? "L" : "M"}${xScale(month).toFixed(2)} ${yScale(amount).toFixed(2)}`).join(" ");
}

function captureCurrentCurves() {
  return [...elements.chart.querySelectorAll(".current-curves .curve-line")].map((path) => ({
    scenario: path.dataset.scenario,
    d: path.getAttribute("d"),
    stroke: path.getAttribute("stroke"),
    strokeWidth: path.getAttribute("stroke-width"),
    dashArray: path.getAttribute("stroke-dasharray") || "",
  }));
}

function collectMarkers(model) {
  const markerMap = new Map();
  model.comparisons.forEach((comparison) => {
    if (!areScenariosVisible(comparison.first, comparison.second)) return;
    comparison.points.filter(({ month }) => month > 0.001).forEach((point) => {
      const key = `${point.month.toFixed(5)}:${point.amount.toFixed(2)}`;
      const existing = markerMap.get(key);
      if (existing) {
        existing.pairIds.push(comparison.id);
      } else {
        markerMap.set(key, { ...point, pairIds: [comparison.id] });
      }
    });
  });
  return [...markerMap.values()];
}

function renderChart({ animate = true, allowRipple = true } = {}) {
  const previousCurves = animate && !reducedMotionQuery.matches ? captureCurrentCurves() : [];
  const { model } = state;
  const dimensions = { width: 960, height: 520, left: 86, right: 30, top: 38, bottom: 72 };
  const plotWidth = dimensions.width - dimensions.left - dimensions.right;
  const plotHeight = dimensions.height - dimensions.top - dimensions.bottom;
  const maxAmount = Math.max(
    10_000,
    model.severance,
    ...Object.values(model.series).flat().map(({ amount }) => amount),
  );
  const yStep = niceStep((maxAmount * 1.08) / 4);
  const yMax = yStep * 4;
  const xScale = (month) => dimensions.left + (month / model.inputs.horizonMonths) * plotWidth;
  const yScale = (amount) => dimensions.top + (1 - amount / yMax) * plotHeight;
  state.chartScale = { ...dimensions, plotWidth, plotHeight, yMax, xScale, yScale };

  const xTicks = Array.from({ length: 7 }, (_, index) => Math.round((model.inputs.horizonMonths * index) / 6))
    .filter((value, index, values) => index === 0 || value !== values[index - 1]);
  const yTicks = Array.from({ length: 5 }, (_, index) => yStep * index);
  const gridMarkup = [
    ...yTicks.map((value) => {
      const y = yScale(value);
      return `<line class="grid-line" x1="${dimensions.left}" y1="${y}" x2="${dimensions.width - dimensions.right}" y2="${y}"></line>
        <text class="tick-label" x="${dimensions.left - 12}" y="${y + 4}" text-anchor="end">${formatAxisCurrency(value)}</text>`;
    }),
    ...xTicks.map((month) => {
      const x = xScale(month);
      return `<line class="grid-line" x1="${x}" y1="${dimensions.top}" x2="${x}" y2="${dimensions.height - dimensions.bottom}"></line>
        <text class="tick-label" x="${x}" y="${dimensions.height - dimensions.bottom + 28}" text-anchor="middle">${month}</text>`;
    }),
  ].join("");

  const gapEnd = Math.min(model.inputs.gapMonths, model.inputs.horizonMonths);
  const gapX = xScale(gapEnd);
  const severanceY = yScale(model.severance);
  const gapMarkup = model.inputs.gapMonths > 0 ? `
    <rect class="gap-band" x="${dimensions.left}" y="${dimensions.top}" width="${Math.max(0, gapX - dimensions.left)}" height="${plotHeight}"></rect>
    <line class="gap-line" x1="${gapX}" y1="${dimensions.top}" x2="${gapX}" y2="${dimensions.height - dimensions.bottom}"></line>
    <g transform="translate(${Math.min(gapX + 8, dimensions.width - 134)} ${Math.max(dimensions.top + 7, severanceY - 34)})">
      <rect class="gap-tag" width="124" height="24" rx="12"></rect>
      <text class="gap-tag-text" x="62" y="16" text-anchor="middle">零收入 ${model.inputs.gapMonths} 个月</text>
    </g>` : "";

  const hasPreviousCurves = previousCurves.length > 0;
  const previousCurveMarkup = previousCurves.map((curve) => `
    <path class="previous-curve" data-scenario="${curve.scenario}" d="${curve.d}" stroke="${curve.stroke}" stroke-width="${curve.strokeWidth}" ${curve.dashArray ? `stroke-dasharray="${curve.dashArray}"` : ""}></path>`).join("");
  const curvesMarkup = SCENARIOS.filter(({ key }) => isScenarioVisible(key)).map(({ key }) => `
    <path class="curve-line current-curve${hasPreviousCurves ? " is-entering" : ""}" data-scenario="${key}" d="${buildPath(model.series[key], xScale, yScale)}"
      stroke="${palette[key]}" stroke-width="${lineWidths[key]}" ${lineStyles[key] ? `stroke-dasharray="${lineStyles[key]}"` : ""}>
      <title>${labels[key]}</title>
    </path>`).join("");

  const markers = collectMarkers(model);
  const markerSignature = markers.map((point) => `${point.month.toFixed(4)}:${point.amount.toFixed(0)}:${point.pairIds.join("+")}`).join("|");
  const shouldRipple = allowRipple && animate && !reducedMotionQuery.matches && markerSignature !== state.lastIntersectionSignature;
  state.lastIntersectionSignature = markerSignature;
  const markerMarkup = markers.map((point) => {
    const x = xScale(point.month);
    const y = yScale(point.amount);
    const pairText = point.pairIds.map((pairId) => pairLabels[pairId]).join("、");
    return `<g class="intersection-group" tabindex="0" role="button" aria-label="${pairText}在第 ${formatMonth(point.month)}相交，累计${formatAccessibleCurrency(point.amount)}">
      <title>${pairText} · ${formatMonth(point.month)} · ${formatCurrency(point.amount)}</title>
      <circle class="intersection-marker" cx="${x}" cy="${y}" r="4"></circle>
      ${shouldRipple ? `<circle class="intersection-ripple" cx="${x}" cy="${y}" r="6"></circle><circle class="intersection-ripple is-second" cx="${x}" cy="${y}" r="6"></circle>` : ""}
    </g>`;
  }).join("");

  elements.chart.innerHTML = `
    <title>三条职业路径累计税前收入曲线</title>
    <desc>横轴是从今天起经过的月份，纵轴是累计税前收入。粉色点划线中的水平段表示被裁后的零收入空窗期。</desc>
    ${gapMarkup}
    <g>${gridMarkup}</g>
    <line class="axis-line" x1="${dimensions.left}" y1="${dimensions.height - dimensions.bottom}" x2="${dimensions.width - dimensions.right}" y2="${dimensions.height - dimensions.bottom}"></line>
    <line class="axis-line" x1="${dimensions.left}" y1="${dimensions.top}" x2="${dimensions.left}" y2="${dimensions.height - dimensions.bottom}"></line>
    <text class="axis-label" x="${dimensions.left}" y="20">累计税前收入</text>
    <text class="axis-label" x="${dimensions.width - dimensions.right}" y="${dimensions.height - 18}" text-anchor="end">从今天起 / 月</text>
    <g class="previous-curves">${previousCurveMarkup}</g>
    <g class="current-curves">${curvesMarkup}</g>
    <g class="intersection-markers">${markerMarkup}</g>
    <g id="cursorLayer"></g>
    <g id="differenceBracketLayer" aria-hidden="true"></g>
    <rect id="interactionOverlay" x="${dimensions.left}" y="${dimensions.top}" width="${plotWidth}" height="${plotHeight}" fill="transparent"></rect>`;

  window.clearTimeout(state.curveCleanupTimer);
  if (hasPreviousCurves) {
    state.curveCleanupTimer = window.setTimeout(() => {
      elements.chart.querySelector(".previous-curves")?.replaceChildren();
    }, 700);
  }
  updateCursor(state.selectedMonth);
}

function renderDifferenceBracket(first, second) {
  const layer = elements.chart.querySelector("#differenceBracketLayer");
  if (!layer || !state.chartScale) return;
  if (!areScenariosVisible(first, second)) {
    layer.replaceChildren();
    return;
  }
  const { xScale, yScale, top, height, bottom, width, right } = state.chartScale;
  const month = state.selectedMonth;
  const firstValue = incomeAt(first, month, state.values);
  const secondValue = incomeAt(second, month, state.values);
  const description = describeDifference(firstValue, secondValue, labels[second]);
  const x = xScale(month);
  const yFirst = yScale(firstValue);
  const ySecond = yScale(secondValue);
  const highY = Math.min(yFirst, ySecond);
  const lowY = Math.max(yFirst, ySecond);
  const placeLeft = x > width - right - 145;
  const bracketX = x + (placeLeft ? -14 : 14);
  const labelWidth = 108;
  const labelX = placeLeft ? bracketX - labelWidth - 10 : bracketX + 10;
  const labelY = Math.max(top + 4, Math.min(height - bottom - 28, (highY + lowY) / 2 - 12));
  const labelText = description.delta === 0 ? "相同" : `${description.direction} ${formatCurrency(Math.abs(description.delta))}`;

  if (description.delta === 0 || lowY - highY < 8) {
    layer.innerHTML = `<g class="difference-label"><rect class="difference-label-bg" x="${labelX}" y="${labelY}" width="${labelWidth}" height="24" rx="12"></rect><text class="difference-label-text" x="${labelX + labelWidth / 2}" y="${labelY + 16}" text-anchor="middle">${labelText}</text></g>`;
    return;
  }
  const tick = placeLeft ? -6 : 6;
  const bracketPath = `M${bracketX} ${highY} h${tick} M${bracketX + tick / 2} ${highY} V${lowY} M${bracketX} ${lowY} h${tick}`;
  layer.innerHTML = `<path class="difference-bracket" pathLength="1" d="${bracketPath}"></path><g class="difference-label"><rect class="difference-label-bg" x="${labelX}" y="${labelY}" width="${labelWidth}" height="24" rx="12"></rect><text class="difference-label-text" x="${labelX + labelWidth / 2}" y="${labelY + 16}" text-anchor="middle">${labelText}</text></g>`;
}

function hideDifferenceBracket() {
  state.activeDifference = null;
  elements.chart.querySelector("#differenceBracketLayer")?.replaceChildren();
}

function activateDifference(button) {
  state.activeDifference = { first: button.dataset.first, second: button.dataset.second };
  renderDifferenceBracket(state.activeDifference.first, state.activeDifference.second);
}

function bindDifferenceButtons() {
  elements.cursorValues.querySelectorAll(".difference-button").forEach((button) => {
    button.addEventListener("mouseenter", () => activateDifference(button));
    button.addEventListener("mouseleave", () => {
      if (document.activeElement !== button) hideDifferenceBracket();
    });
    button.addEventListener("focus", () => activateDifference(button));
    button.addEventListener("blur", hideDifferenceBracket);
  });
}

function differenceButtonMarkup(description, first, second) {
  const enabled = areScenariosVisible(first, second);
  const hint = enabled ? "在图中显示差额括号" : "先显示两条相关曲线才能在图中查看括号";
  return `<button class="difference-button" type="button" data-first="${first}" data-second="${second}" aria-label="${description.accessibleText}，${hint}" title="${hint}" ${enabled ? "" : "disabled"}>${description.text}</button>`;
}

function curveHiddenRow(key) {
  if (isScenarioVisible(key)) return "";
  return `<div class="curve-hidden-row"><span>曲线已隐藏</span><button class="restore-curve" type="button" data-restore-curve="${key}">重新显示</button></div>`;
}

function bindRestoreButtons() {
  elements.cursorValues.querySelectorAll("[data-restore-curve]").forEach((button) => {
    button.addEventListener("click", () => setScenarioVisibility(button.dataset.restoreCurve, true));
  });
}

function renderCursorValues(month) {
  const values = Object.fromEntries(SCENARIOS.map(({ key }) => [key, incomeAt(key, month, state.values)]));
  const jumpVsStay = describeDifference(values.jump, values.stay, "留任");
  const layoffVsJump = describeDifference(values.layoff, values.jump, "主动跳槽");
  const layoffVsStay = describeDifference(values.layoff, values.stay, "留任");
  elements.cursorValues.innerHTML = `
    <div class="cursor-value${isScenarioVisible("stay") ? "" : " is-curve-hidden"}" style="--scenario-color:${palette.stay}" aria-label="${labels.stay}，累计${formatAccessibleCurrency(values.stay)}">
      <span>${labels.stay}</span><strong>${formatCurrency(values.stay)}</strong>
      <div class="difference-list"><span class="difference-note">对比基线</span></div>
      ${curveHiddenRow("stay")}
    </div>
    <div class="cursor-value${isScenarioVisible("jump") ? "" : " is-curve-hidden"}" style="--scenario-color:${palette.jump}" aria-label="${labels.jump}，累计${formatAccessibleCurrency(values.jump)}，${jumpVsStay.accessibleText}">
      <span>${labels.jump}</span><strong>${formatCurrency(values.jump)}</strong>
      <div class="difference-list">${differenceButtonMarkup(jumpVsStay, "jump", "stay")}</div>
      ${curveHiddenRow("jump")}
    </div>
    <div class="cursor-value${isScenarioVisible("layoff") ? "" : " is-curve-hidden"}" style="--scenario-color:${palette.layoff}" aria-label="${labels.layoff}，累计${formatAccessibleCurrency(values.layoff)}，${layoffVsJump.accessibleText}，${layoffVsStay.accessibleText}">
      <span>${labels.layoff}</span><strong>${formatCurrency(values.layoff)}</strong>
      <div class="difference-list">
        ${differenceButtonMarkup(layoffVsJump, "layoff", "jump")}
        ${differenceButtonMarkup(layoffVsStay, "layoff", "stay")}
      </div>
      ${curveHiddenRow("layoff")}
    </div>`;
  bindDifferenceButtons();
  bindRestoreButtons();
}

function updateCursor(month) {
  const safeMonth = Math.max(0, Math.min(state.model.inputs.horizonMonths, Math.round(month)));
  state.selectedMonth = safeMonth;
  elements.selectedMonth.textContent = `第 ${safeMonth} 个月`;
  renderCursorValues(safeMonth);
  if (!state.chartScale) return;

  const { xScale, yScale, top, height, bottom, width, right } = state.chartScale;
  const x = xScale(safeMonth);
  const cursorLayer = elements.chart.querySelector("#cursorLayer");
  if (!cursorLayer) return;
  const values = Object.fromEntries(SCENARIOS.map(({ key }) => [key, incomeAt(key, safeMonth, state.values)]));
  const labelX = Math.min(Math.max(x - 29, 88), width - right - 58);
  const cursorNodes = [
    isScenarioVisible("stay") ? `<circle class="cursor-node" data-scenario="stay" cx="${x}" cy="${yScale(values.stay)}" r="3.25" fill="${chartBackground}" stroke="${palette.stay}" stroke-width="1.25"></circle>` : "",
    isScenarioVisible("jump") ? `<rect class="cursor-node" data-scenario="jump" x="${x - 3.25}" y="${yScale(values.jump) - 3.25}" width="6.5" height="6.5" rx="1.5" fill="${chartBackground}" stroke="${palette.jump}" stroke-width="1.25"></rect>` : "",
    isScenarioVisible("layoff") ? `<path class="cursor-node" data-scenario="layoff" d="M${x} ${yScale(values.layoff) - 4} L${x + 4} ${yScale(values.layoff) + 3.5} L${x - 4} ${yScale(values.layoff) + 3.5} Z" fill="${chartBackground}" stroke="${palette.layoff}" stroke-width="1.25"></path>` : "",
  ].join("");
  cursorLayer.innerHTML = `
    <line class="cursor-line" x1="${x}" y1="${top}" x2="${x}" y2="${height - bottom}"></line>
    <g transform="translate(${labelX} ${top + 7})"><rect class="cursor-label-bg" width="58" height="23" rx="11.5"></rect><text class="cursor-label" x="29" y="15" text-anchor="middle">${safeMonth} 月</text></g>
    ${cursorNodes}`;
  if (state.activeDifference) renderDifferenceBracket(state.activeDifference.first, state.activeDifference.second);
}

function renderIntersections() {
  elements.intersectionList.innerHTML = state.model.comparisons.map((comparison) => {
    const nonOriginPoints = comparison.points.filter(({ month }) => month > 0.001);
    let text;
    if (comparison.overlaps.length) {
      const overlap = comparison.overlaps[0];
      text = overlap.start <= 0.001 && overlap.end >= state.values.horizonMonths - 0.001
        ? "两条曲线在整个观察期内重合。"
        : `第 ${formatMonth(overlap.start)}至第 ${formatMonth(overlap.end)}重合。`;
    } else if (nonOriginPoints.length) {
      text = nonOriginPoints.map(({ month, amount }) => `第 ${formatMonth(month)}，累计 ${formatCurrency(amount)}`).join("；");
    } else if (comparison.points.some(({ month }) => month <= 0.001)) {
      const probe = Math.min(1, state.values.horizonMonths);
      const firstValue = incomeAt(comparison.first, probe, state.values);
      const secondValue = incomeAt(comparison.second, probe, state.values);
      const leader = firstValue === secondValue ? "之后仍保持一致" : `${labels[firstValue > secondValue ? comparison.first : comparison.second]}随后领先`;
      text = `第 0 月从同一点出发，${leader}。`;
    } else {
      const firstEnd = incomeAt(comparison.first, state.values.horizonMonths, state.values);
      const secondEnd = incomeAt(comparison.second, state.values.horizonMonths, state.values);
      const leader = firstEnd === secondEnd ? "期末金额相同" : `${labels[firstEnd > secondEnd ? comparison.first : comparison.second]}保持领先`;
      text = `观察期内不相交，${leader}。`;
    }
    return `<article class="intersection-item"><strong>${pairLabels[comparison.id]}</strong><p>${text}</p></article>`;
  }).join("");
}

function renderOutcomes() {
  const maxTotal = Math.max(...Object.values(state.model.totals));
  elements.outcomeMonth.textContent = state.values.horizonMonths;
  elements.outcomeGrid.innerHTML = SCENARIOS.map(({ key, label }) => {
    const total = state.model.totals[key];
    const difference = maxTotal - total;
    const isBest = Math.abs(difference) < 0.5;
    const detail = isBest ? "当前参数下，这条路径的期末累计收入最高。" : `距离最高路径少 ${formatCurrency(difference)}。`;
    return `<article class="outcome-card${isScenarioVisible(key) ? "" : " is-curve-hidden"}" style="--scenario-color:${palette[key]}" aria-label="${label}，累计${formatAccessibleCurrency(total)}">
      <div class="route-name"><span>${label}</span>${isScenarioVisible(key) ? (isBest ? '<span class="best-tag">当前最高</span>' : "") : '<span class="curve-hidden-label">曲线已隐藏</span>'}</div>
      <strong class="total">${formatCurrency(total)}</strong>
      <p>${detail}</p>
    </article>`;
  }).join("");
}

function renderSummary() {
  elements.severanceValue.textContent = formatCurrency(state.model.severance);
  elements.severanceValue.setAttribute("aria-label", formatAccessibleCurrency(state.model.severance));
  elements.severanceFormula.textContent = `（${state.values.tenureYears} + 1）× ${formatExactCurrency(state.values.oldMonthlySalary)}`;
  elements.nMonthsValue.textContent = `${(state.values.tenureYears + 1).toFixed(1)} 个月`;
  elements.salaryDeltaValue.textContent = formatSignedCurrency(state.values.newMonthlySalary - state.values.oldMonthlySalary);
  elements.salaryDeltaValue.setAttribute("aria-label", formatAccessibleCurrency(state.values.newMonthlySalary - state.values.oldMonthlySalary));
}

function updateVisibilityControls() {
  elements.legendButtons.forEach((button) => {
    const key = button.dataset.visibility;
    const visible = isScenarioVisible(key);
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", `${visible ? "隐藏" : "显示"}${labels[key]}曲线`);
  });
  elements.allHiddenState.hidden = !areAllScenariosHidden();
}

function refreshVisibilityPresentation() {
  if (state.activeDifference && !areScenariosVisible(state.activeDifference.first, state.activeDifference.second)) {
    hideDifferenceBracket();
  }
  updateVisibilityControls();
  renderCursorValues(state.selectedMonth);
  renderOutcomes();
  renderChart({ animate: true, allowRipple: false });
}

function setScenarioVisibility(key, visible) {
  if (state.visibleScenarios[key] === visible) return;
  state.visibleScenarios[key] = visible;
  refreshVisibilityPresentation();
}

function showAllScenarios() {
  SCENARIOS.forEach(({ key }) => {
    state.visibleScenarios[key] = true;
  });
  refreshVisibilityPresentation();
}

function render({ immediateChart = false, animate = true } = {}) {
  state.model = calculateModel(state.values);
  state.selectedMonth = Math.min(state.selectedMonth, state.values.horizonMonths);
  hideDifferenceBracket();
  renderSummary();
  renderCursorValues(state.selectedMonth);
  elements.selectedMonth.textContent = `第 ${state.selectedMonth} 个月`;
  renderIntersections();
  renderOutcomes();
  updateVisibilityControls();
  window.clearTimeout(state.chartRenderTimer);
  if (immediateChart) {
    renderChart({ animate });
  } else {
    state.chartRenderTimer = window.setTimeout(() => renderChart({ animate }), 120);
  }
}

function handleParameterInput(event) {
  const input = event.currentTarget;
  const name = input.dataset.param;
  const value = parseFieldValue(name, input.value);
  const error = validateParameter(name, value);
  setFieldError(name, error);
  if (error) return;
  const previousHorizon = state.values.horizonMonths;
  state.values[name] = value;
  if (name === "horizonMonths" && state.selectedMonth === previousHorizon) state.selectedMonth = value;
  render();
}

document.querySelectorAll("[data-param]").forEach((input) => {
  input.addEventListener("input", handleParameterInput);
  input.addEventListener("blur", () => {
    const name = input.dataset.param;
    if (!validateParameter(name, parseFieldValue(name, input.value))) formatField(name);
  });
});

document.querySelectorAll("[data-step-target]").forEach((button) => {
  button.addEventListener("click", () => {
    const name = button.dataset.stepTarget;
    const rule = PARAMETER_RULES[name];
    const step = Number(button.dataset.step);
    const nextValue = Math.min(rule.max, Math.max(rule.min, state.values[name] + step));
    state.values[name] = name === "tenureYears" ? Math.round(nextValue * 2) / 2 : Math.round(nextValue);
    setFieldError(name, "");
    formatField(name);
    if (name === "horizonMonths") state.selectedMonth = state.values.horizonMonths;
    render();
  });
});

elements.resetButton.addEventListener("click", () => {
  state.values = { ...DEFAULT_INPUTS };
  state.selectedMonth = DEFAULT_INPUTS.horizonMonths;
  Object.keys(DEFAULT_INPUTS).forEach((name) => {
    setFieldError(name, "");
    formatField(name);
  });
  render();
});

elements.chart.addEventListener("pointermove", (event) => {
  if (!state.chartScale) return;
  const bounds = elements.chart.getBoundingClientRect();
  const viewBoxX = ((event.clientX - bounds.left) / bounds.width) * 960;
  const { left, plotWidth } = state.chartScale;
  const month = ((viewBoxX - left) / plotWidth) * state.values.horizonMonths;
  updateCursor(month);
});

elements.chart.addEventListener("keydown", (event) => {
  const keyActions = {
    ArrowLeft: () => updateCursor(state.selectedMonth - 1),
    ArrowRight: () => updateCursor(state.selectedMonth + 1),
    Home: () => updateCursor(0),
    End: () => updateCursor(state.values.horizonMonths),
  };
  if (keyActions[event.key]) {
    event.preventDefault();
    keyActions[event.key]();
  }
});

elements.legendButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const key = button.dataset.visibility;
    setScenarioVisibility(key, !isScenarioVisible(key));
  });
});

elements.showAllCurves.addEventListener("click", showAllScenarios);

reducedMotionQuery.addEventListener("change", () => render({ immediateChart: true, animate: false }));
render({ immediateChart: true, animate: false });
