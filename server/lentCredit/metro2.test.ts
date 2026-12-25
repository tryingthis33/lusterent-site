import assert from "node:assert/strict";
import { test } from "node:test";
import { generateMetro2File, validateMetro2File, metro2StatusForAccount, historyCodeFor, rollPaymentHistory, RECORD_LENGTH, type Metro2AccountInput } from "./metro2";
import { closeCycle } from "./service";

const consumer = { firstName: "Jane", lastName: "Doe", ssn: "123456789", dateOfBirth: "1990-04-02", phone: "(314) 555-0100", addressLine1: "1 Main St", city: "Saint Louis", state: "MO", zipCode: "63101" };
const baseAccount = {
  id: 7, accountModel: "spend", limitCents: 250000, balanceCents: 40000, minimumDueCents: 2500, pastDueCents: 0, highestBalanceCents: 60000,
  paymentHistory: "00", daysPastDue: 0, dateFirstDelinquency: null, chargeOffAmountCents: 0, lastPaymentAmountCents: 2500,
  openedDate: new Date("2026-10-01T00:00:00Z"), lastPaymentDate: new Date("2026-12-10T00:00:00Z"), lastStatementDate: new Date("2026-12-20T00:00:00Z"),
  closedDate: null, firstReportedAt: null, status: "active",
} as const;
const input = (patch: Partial<typeof baseAccount> = {}, extra: Partial<Metro2AccountInput> = {}): Metro2AccountInput => ({ account: { ...baseAccount, ...patch } as any, consumer, actualPaymentCents: 2500, ...extra });
const field = (line: string, from: number, to: number) => line.slice(from - 1, to);

test("every record is 426 characters and the file passes its checks", () => {
  const { content, recordCount } = generateMetro2File([input()], { reportDate: new Date("2026-12-24T12:00:00Z"), identificationNumber: "TESTID" });
  const lines = content.split("\r\n").filter(Boolean);
  assert.equal(recordCount, 1);
  assert.equal(lines.length, 3);
  for (const l of lines) assert.equal(l.length, RECORD_LENGTH);
  assert.deepEqual(validateMetro2File(content), { valid: true, errors: [] });
});

test("base segment fields land in their Metro 2 positions", () => {
  const { content } = generateMetro2File([input()], { reportDate: new Date("2026-12-24T12:00:00Z"), identificationNumber: "TESTID" });
  const b = content.split("\r\n")[1];
  assert.equal(field(b, 1, 4), "0426");
  assert.equal(field(b, 21, 40).trim(), "TESTID");
  assert.equal(field(b, 73, 73), "R");
  assert.equal(field(b, 74, 75), "07");
  assert.equal(field(b, 76, 83), "10012026");
  assert.equal(field(b, 84, 92), "000002500"); // $2,500 limit
  assert.equal(field(b, 93, 101), "000000600"); // highest balance $600, not current balance
  assert.equal(field(b, 102, 105), "REVM");
  assert.equal(field(b, 106, 114), "000000025"); // scheduled payment = minimum
  assert.equal(field(b, 115, 123), "000000025"); // actual payment
  assert.equal(field(b, 124, 125), "11");
  assert.equal(field(b, 127, 150), "00BBBBBBBBBBBBBBBBBBBBBB");
  assert.equal(field(b, 155, 163), "000000400"); // balance
  assert.equal(field(b, 164, 172), "000000000"); // nothing past due when current
  assert.equal(field(b, 190, 197), "00000000"); // no DOFD when current
  assert.equal(field(b, 214, 214), "F");
  assert.equal(field(b, 232, 256).trim(), "DOE");
  assert.equal(field(b, 257, 276).trim(), "JANE");
  assert.equal(field(b, 298, 306), "123456789");
  assert.equal(field(b, 307, 314), "04021990");
  assert.equal(field(b, 315, 324), "3145550100");
  assert.equal(field(b, 325, 325), "1");
  assert.equal(field(b, 328, 329), "US");
  assert.equal(field(b, 414, 415), "MO");
  assert.equal(field(b, 425, 425), "N");
});

test("delinquent account reports status, amount past due and date of first delinquency", () => {
  const dofd = new Date("2026-10-25T00:00:00Z");
  const { content } = generateMetro2File([input({ daysPastDue: 60, pastDueCents: 5000, dateFirstDelinquency: dofd as any, paymentHistory: "21" })]);
  const b = content.split("\r\n")[1];
  assert.equal(field(b, 124, 125), "78");
  assert.equal(field(b, 164, 172), "000000050");
  assert.equal(field(b, 190, 197), "10252026");
  const t = content.split("\r\n")[2];
  assert.equal(Number(field(t, 12, 20)), 1);
});

test("status codes follow the Metro 2 table", () => {
  const s = (dpd: number, extra: any = {}) => metro2StatusForAccount({ status: "active", daysPastDue: dpd, balanceCents: 100, chargeOffAmountCents: 0, ...extra });
  assert.deepEqual([0, 30, 60, 90, 120, 150, 180].map((d) => s(d)), ["11", "71", "78", "80", "82", "83", "84"]);
  assert.equal(s(180, { chargeOffAmountCents: 100 }), "97");
  assert.equal(s(0, { status: "closed", balanceCents: 0 }), "13");
  assert.equal(historyCodeFor(0, 0), "E");
  assert.equal(historyCodeFor(95, 10), "3");
  assert.equal(rollPaymentHistory("0".repeat(24), "1"), "1" + "0".repeat(23));
});

test("report-only builder plans and records without an SSN are kept out", () => {
  const r = generateMetro2File([input({ accountModel: "builder" as any }), { ...input(), consumer: { ...consumer, ssn: "" } }]);
  assert.equal(r.recordCount, 0);
  assert.equal(r.skipped.length, 2);
});

test("compliance condition code goes in 153-154", () => {
  const { content } = generateMetro2File([input({}, { complianceConditionCode: "XB" })]);
  assert.equal(field(content.split("\r\n")[1], 153, 154), "XB");
});

test("a cycle with no interest: missed minimum rolls 30 days, paying brings it current", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const missed = closeCycle({ balanceCents: 40000, previousMinimumDueCents: 2500, paymentsCents: 0, daysPastDue: 0, pastDueCents: 0, paymentHistory: "0", dateFirstDelinquency: null, chargeOffAmountCents: 0, now });
  assert.equal(missed.daysPastDue, 30);
  assert.equal(missed.pastDueCents, 2500);
  assert.equal(missed.minimumDueCents, 2500 + 2500);
  assert.equal(missed.paymentHistory, "10");
  assert.ok(missed.dateFirstDelinquency);

  const paid = closeCycle({ balanceCents: 35000, previousMinimumDueCents: missed.minimumDueCents, paymentsCents: 5000, daysPastDue: 30, pastDueCents: 2500, paymentHistory: missed.paymentHistory, dateFirstDelinquency: missed.dateFirstDelinquency, chargeOffAmountCents: 0, now });
  assert.equal(paid.daysPastDue, 0);
  assert.equal(paid.pastDueCents, 0);
  assert.equal(paid.dateFirstDelinquency, null);
  assert.equal(paid.paymentHistory, "010");
});

test("charge-off at 180 days records the balance once", () => {
  const r = closeCycle({ balanceCents: 30000, previousMinimumDueCents: 9000, paymentsCents: 0, daysPastDue: 150, pastDueCents: 7500, paymentHistory: "54321", dateFirstDelinquency: new Date("2026-06-01"), chargeOffAmountCents: 0, now: new Date("2026-12-24") });
  assert.equal(r.daysPastDue, 180);
  assert.equal(r.chargedOffNow, true);
  assert.equal(r.chargeOffAmountCents, 30000);
  assert.equal(r.paymentHistory[0], "L");
});
