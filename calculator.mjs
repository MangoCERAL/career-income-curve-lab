export const DEFAULT_INPUTS = Object.freeze({
  tenureYears: 3,
  oldMonthlySalary: 20_000,
  newMonthlySalary: 23_000,
  gapMonths: 3,
  horizonMonths: 36,
});

export const PARAMETER_RULES = Object.freeze({
  tenureYears: { min: 0, max: 40, step: 0.5, label: "原公司工作年限" },
  oldMonthlySalary: { min: 0, max: 1_000_000, label: "原公司月薪" },
  newMonthlySalary: { min: 0, max: 1_000_000, label: "新公司月薪" },
  gapMonths: { min: 0, max: 60, integer: true, label: "被裁后空窗期" },
  horizonMonths: { min: 6, max: 120, integer: true, label: "观察周期" },
});

export const SCENARIOS = Object.freeze([
  { key: "stay", label: "继续留在原公司" },
  { key: "jump", label: "主动跳槽" },
  { key: "layoff", label: "被裁后再入职" },
]);

const EPSILON = 1e-7;

export function validateParameter(name, value) {
  const rule = PARAMETER_RULES[name];
  if (!rule) return "未知参数";
  if (!Number.isFinite(value)) return `请输入${rule.label}`;
  if (value < rule.min || value > rule.max) {
    return `${rule.label}需在 ${rule.min}–${rule.max} 之间`;
  }
  if (rule.integer && !Number.isInteger(value)) return `${rule.label}需使用整月`;
  if (rule.step && Math.abs(value / rule.step - Math.round(value / rule.step)) > EPSILON) {
    return `${rule.label}需按 ${rule.step} 年递增`;
  }
  return "";
}

export function validateInputs(inputs) {
  return Object.fromEntries(
    Object.keys(PARAMETER_RULES).map((name) => [name, validateParameter(name, Number(inputs[name]))]),
  );
}

export function calculateSeverance({ tenureYears, oldMonthlySalary }) {
  return (tenureYears + 1) * oldMonthlySalary;
}

export function incomeAt(scenario, month, inputs) {
  const t = Math.max(0, month);
  if (scenario === "stay") return inputs.oldMonthlySalary * t;
  if (scenario === "jump") return inputs.newMonthlySalary * t;
  if (scenario === "layoff") {
    return calculateSeverance(inputs) + inputs.newMonthlySalary * Math.max(0, t - inputs.gapMonths);
  }
  throw new Error(`Unknown scenario: ${scenario}`);
}

function segmentsFor(scenario, inputs) {
  const horizon = inputs.horizonMonths;
  if (scenario === "stay") {
    return [{ start: 0, end: horizon, slope: inputs.oldMonthlySalary, intercept: 0 }];
  }
  if (scenario === "jump") {
    return [{ start: 0, end: horizon, slope: inputs.newMonthlySalary, intercept: 0 }];
  }
  if (scenario === "layoff") {
    const severance = calculateSeverance(inputs);
    const segments = [];
    if (inputs.gapMonths > 0) {
      segments.push({ start: 0, end: Math.min(inputs.gapMonths, horizon), slope: 0, intercept: severance });
    }
    if (inputs.gapMonths < horizon) {
      segments.push({
        start: Math.max(0, inputs.gapMonths),
        end: horizon,
        slope: inputs.newMonthlySalary,
        intercept: severance - inputs.newMonthlySalary * inputs.gapMonths,
      });
    }
    if (segments.length === 0) {
      segments.push({ start: 0, end: horizon, slope: 0, intercept: severance });
    }
    return segments;
  }
  throw new Error(`Unknown scenario: ${scenario}`);
}

function dedupePoints(points) {
  return points.filter(
    (point, index) => !points.some((candidate, candidateIndex) => (
      candidateIndex < index && Math.abs(candidate.month - point.month) < EPSILON
    )),
  );
}

export function findPairIntersections(first, second, inputs) {
  const points = [];
  const overlaps = [];
  for (const left of segmentsFor(first, inputs)) {
    for (const right of segmentsFor(second, inputs)) {
      const start = Math.max(left.start, right.start);
      const end = Math.min(left.end, right.end);
      if (end < start - EPSILON) continue;

      if (Math.abs(left.slope - right.slope) < EPSILON) {
        if (Math.abs(left.intercept - right.intercept) < EPSILON && end - start > EPSILON) {
          overlaps.push({ start, end });
        }
        continue;
      }

      const month = (right.intercept - left.intercept) / (left.slope - right.slope);
      if (month >= start - EPSILON && month <= end + EPSILON) {
        const safeMonth = Math.min(end, Math.max(start, month));
        points.push({
          month: safeMonth,
          amount: incomeAt(first, safeMonth, inputs),
        });
      }
    }
  }

  return { points: dedupePoints(points), overlaps };
}

export function calculateModel(rawInputs = DEFAULT_INPUTS) {
  const inputs = { ...DEFAULT_INPUTS, ...rawInputs };
  const errors = validateInputs(inputs);
  const firstError = Object.values(errors).find(Boolean);
  if (firstError) throw new RangeError(firstError);

  const severance = calculateSeverance(inputs);
  const months = Array.from({ length: inputs.horizonMonths + 1 }, (_, index) => index);
  const series = Object.fromEntries(
    SCENARIOS.map(({ key }) => [
      key,
      months.map((month) => ({ month, amount: incomeAt(key, month, inputs) })),
    ]),
  );

  const pairDefinitions = [
    { id: "stay-jump", first: "stay", second: "jump" },
    { id: "jump-layoff", first: "jump", second: "layoff" },
    { id: "stay-layoff", first: "stay", second: "layoff" },
  ];
  const comparisons = pairDefinitions.map((pair) => ({
    ...pair,
    ...findPairIntersections(pair.first, pair.second, inputs),
  }));
  const totals = Object.fromEntries(
    SCENARIOS.map(({ key }) => [key, incomeAt(key, inputs.horizonMonths, inputs)]),
  );

  return { inputs, severance, months, series, comparisons, totals };
}
