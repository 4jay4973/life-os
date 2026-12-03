import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDueDate,
  computeEmiEndDate,
  computeInitialDueDate,
  computeInstallmentCount,
  monthlyEquivalent,
  shouldRolloverToNextCycle,
} from "../src/lib/recurrence";

test("advanceDueDate handles Dec->Jan year rollover and 31st->Feb clamping", () => {
  assert.equal(advanceDueDate("2026-12-03", "monthly", 3), "2027-01-03");
  assert.equal(advanceDueDate("2026-01-31", "monthly", 31), "2026-02-28");
  assert.equal(advanceDueDate("2024-01-31", "monthly", 31), "2024-02-29");
  assert.equal(advanceDueDate("2026-02-28", "monthly", 31), "2026-03-31");
  assert.equal(advanceDueDate("2026-12-01", "weekly", 1), "2026-12-08");
  assert.equal(advanceDueDate("2026-12-01", "quarterly", 1), "2027-03-01");
  assert.equal(advanceDueDate("2026-12-01", "yearly", 1), "2027-12-01");
  assert.equal(advanceDueDate("2026-12-01", "one_time", 1), null);
});

test("computeInitialDueDate keeps past start_date in current month", () => {
  assert.equal(computeInitialDueDate("2022-01-05", 5, "2026-12-03"), "2026-12-05");
  assert.equal(computeInitialDueDate("2026-12-01", 1, "2026-12-03"), "2026-12-01");
  assert.equal(computeInitialDueDate("2027-02-10", 10, "2026-12-03"), "2027-02-10");
});

test("shouldRolloverToNextCycle only flips when next month/period begins", () => {
  const nextDue = advanceDueDate("2026-12-03", "monthly", 3);
  assert.equal(nextDue, "2027-01-03");
  assert.equal(shouldRolloverToNextCycle(nextDue, "monthly", "2026-12-03"), false);
  assert.equal(shouldRolloverToNextCycle(nextDue, "monthly", "2026-12-31"), false);
  assert.equal(shouldRolloverToNextCycle(nextDue, "monthly", "2027-01-01"), true);
});

test("EMI end date and installment count round-trip accurately", () => {
  const end = computeEmiEndDate("2022-01-05", 240);
  assert.equal(end, "2041-12-05");
  assert.equal(computeInstallmentCount("2022-01-05", "2041-12-05"), 240);
});

test("monthlyEquivalent normalizes frequencies", () => {
  assert.equal(monthlyEquivalent(6000, "monthly"), 6000);
  assert.equal(monthlyEquivalent(12000, "yearly"), 1000);
  assert.equal(monthlyEquivalent(3000, "quarterly"), 1000);
  assert.equal(monthlyEquivalent(500, "one_time"), 0);
});
