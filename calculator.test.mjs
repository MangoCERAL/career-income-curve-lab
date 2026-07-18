import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INPUTS,
  calculateModel,
  calculateSeverance,
  findPairIntersections,
  incomeAt,
  validateParameter,
} from "./calculator.mjs";

test("default scenario totals match the approved example", () => {
  const model = calculateModel(DEFAULT_INPUTS);
  assert.equal(model.severance, 80_000);
  assert.deepEqual(model.totals, { stay: 720_000, jump: 828_000, layoff: 839_000 });
});

test("tenure uses direct half-year N calculation", () => {
  assert.equal(calculateSeverance({ tenureYears: 3.5, oldMonthlySalary: 20_000 }), 90_000);
  assert.equal(validateParameter("tenureYears", 3.5), "");
  assert.match(validateParameter("tenureYears", 3.25), /0.5/);
});

test("zero gap starts salary growth immediately after severance", () => {
  const inputs = { ...DEFAULT_INPUTS, gapMonths: 0 };
  assert.equal(incomeAt("layoff", 0, inputs), 80_000);
  assert.equal(incomeAt("layoff", 1, inputs), 103_000);
});

test("a gap covering the horizon keeps layoff income flat", () => {
  const inputs = { ...DEFAULT_INPUTS, gapMonths: 60, horizonMonths: 36 };
  const model = calculateModel(inputs);
  assert.ok(model.series.layoff.every(({ amount }) => amount === 80_000));
});

test("salary edge cases remain finite", () => {
  const zero = calculateModel({
    ...DEFAULT_INPUTS,
    tenureYears: 0,
    oldMonthlySalary: 0,
    newMonthlySalary: 0,
    gapMonths: 0,
  });
  assert.deepEqual(zero.totals, { stay: 0, jump: 0, layoff: 0 });

  const payCut = calculateModel({ ...DEFAULT_INPUTS, newMonthlySalary: 15_000 });
  assert.ok(payCut.totals.jump < payCut.totals.stay);
});

test("piecewise intersections are found on both sides of the gap", () => {
  const inputs = { ...DEFAULT_INPUTS, gapMonths: 5 };
  const jumpLayoff = findPairIntersections("jump", "layoff", inputs);
  assert.equal(jumpLayoff.points.length, 1);
  assert.ok(Math.abs(jumpLayoff.points[0].month - 80 / 23) < 1e-7);

  const stayLayoff = findPairIntersections("stay", "layoff", inputs);
  assert.equal(stayLayoff.points.length, 2);
  assert.ok(Math.abs(stayLayoff.points[0].month - 4) < 1e-7);
  assert.ok(Math.abs(stayLayoff.points[1].month - 35 / 3) < 1e-7);
});

test("parallel and overlapping paths do not create fake points", () => {
  const parallel = findPairIntersections("jump", "layoff", { ...DEFAULT_INPUTS, gapMonths: 0 });
  assert.equal(parallel.points.length, 0);
  assert.equal(parallel.overlaps.length, 0);

  const sameSalary = findPairIntersections("stay", "jump", {
    ...DEFAULT_INPUTS,
    newMonthlySalary: DEFAULT_INPUTS.oldMonthlySalary,
  });
  assert.equal(sameSalary.points.length, 0);
  assert.equal(sameSalary.overlaps.length, 1);
});

test("intersections outside the observation window are omitted", () => {
  const shortWindow = findPairIntersections("stay", "layoff", {
    ...DEFAULT_INPUTS,
    tenureYears: 10,
    gapMonths: 20,
    horizonMonths: 6,
  });
  assert.equal(shortWindow.points.length, 0);
});
