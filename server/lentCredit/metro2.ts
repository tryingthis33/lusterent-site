// Metro 2 (CDIA) character format: 426-byte Header, Base Segment and Trailer records.
//
// Field positions follow the published Base Segment layout (positions 1-426). Header and
// Trailer follow the CDIA layout. Before live reporting, each bureau checks a test file;
// run that test (or a vendor's validator) before the first real submission.
//
// LENT lines are reported as open-ended retail charge accounts:
//   Portfolio Type "R" (revolving), Account Type "07" (charge account), Terms "REV", monthly.
// Only real, spendable credit lines are reported. Report-only "builder" memberships are
// never put in the file: the bureaus don't accept non-credit data.

import type { CreditAccount } from "@shared/schema";

export const RECORD_LENGTH = 426;

export interface Metro2Consumer {
  firstName: string;
  lastName: string;
  middleName?: string;
  generationCode?: string; // J, S, 2, 3...
  ssn: string; // plaintext, 9 digits
  dateOfBirth: string; // ISO or MMDDYYYY
  phone?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  zipCode: string;
}

export type Metro2Account = Pick<
  CreditAccount,
  | "id"
  | "accountModel"
  | "limitCents"
  | "balanceCents"
  | "minimumDueCents"
  | "pastDueCents"
  | "highestBalanceCents"
  | "paymentHistory"
  | "daysPastDue"
  | "dateFirstDelinquency"
  | "chargeOffAmountCents"
  | "lastPaymentAmountCents"
  | "openedDate"
  | "lastPaymentDate"
  | "lastStatementDate"
  | "closedDate"
  | "firstReportedAt"
  | "status"
>;

export interface Metro2AccountInput {
  account: Metro2Account;
  consumer: Metro2Consumer;
  /** Payments received in the last cycle, in cents (Actual Payment Amount). */
  actualPaymentCents?: number;
  /** Compliance Condition Code: XB (in dispute), XC (consumer disagrees), XH (dispute resolved), "" (none). */
  complianceConditionCode?: "" | "XB" | "XC" | "XH" | "XR";
}

export interface Metro2FileOptions {
  reportDate?: Date;
  activityDate?: Date;
  /** Assigned by each bureau when you're approved. Put the one you use in Identification Number. */
  identificationNumber?: string;
  equifaxProgramId?: string;
  experianProgramId?: string;
  transunionProgramId?: string;
  innovisProgramId?: string;
  reporterName?: string;
  reporterAddress?: string;
  reporterPhone?: string;
  cycleIdentifier?: string;
}

// ---- field helpers ---------------------------------------------------------------------------------------

function alpha(value: string | null | undefined, len: number): string {
  // Alphanumeric fields: upper case, left-justified, blank-filled, printable ASCII only.
  const s = (value ?? "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").toUpperCase();
  return s.slice(0, len).padEnd(len, " ");
}

function numeric(value: number | string | null | undefined, len: number): string {
  // Numeric fields: right-justified, zero-filled.
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.slice(-len).padStart(len, "0");
}

/** Whole dollars, rounded down as the CRRG asks (amounts are never negative). */
function dollars(cents: number | null | undefined, len = 9): string {
  return numeric(Math.max(0, Math.floor((cents ?? 0) / 100)), len);
}

function mmddyyyy(input: string | Date | null | undefined): string {
  if (!input) return "00000000";
  if (typeof input === "string" && /^\d{8}$/.test(input)) return input; // already MMDDYYYY
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return "00000000";
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}${dd}${d.getUTCFullYear()}`;
}

function timestamp(d: Date): string {
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${mmddyyyy(d)}${hh}${mi}${ss}`;
}

function assemble(parts: Array<[string, number]>, what: string): string {
  let out = "";
  for (const [value, len] of parts) {
    if (value.length !== len) throw new Error(`${what}: field built as ${value.length} chars, expected ${len}`);
    out += value;
  }
  if (out.length !== RECORD_LENGTH) throw new Error(`${what}: record is ${out.length} chars, expected ${RECORD_LENGTH}`);
  return out;
}

// ---- status codes ----------------------------------------------------------------------------------------

/** Metro 2 Account Status (Base field 17A). */
export function metro2StatusForAccount(a: Pick<Metro2Account, "status" | "daysPastDue" | "balanceCents" | "chargeOffAmountCents">): string {
  if ((a.chargeOffAmountCents ?? 0) > 0 && (a.balanceCents ?? 0) > 0) return "97"; // unpaid balance charged off
  if (a.status === "closed" && (a.balanceCents ?? 0) <= 0) return "13"; // paid or closed, zero balance
  const dpd = a.daysPastDue ?? 0;
  if (dpd >= 180) return "84";
  if (dpd >= 150) return "83";
  if (dpd >= 120) return "82";
  if (dpd >= 90) return "80";
  if (dpd >= 60) return "78";
  if (dpd >= 30) return "71";
  return "11"; // current
}

/** Payment History Profile code for one month (Base field 18). */
export function historyCodeFor(daysPastDue: number, balanceCents: number, chargedOff = false): string {
  if (chargedOff) return "L";
  if (daysPastDue >= 180) return "6";
  if (daysPastDue >= 150) return "5";
  if (daysPastDue >= 120) return "4";
  if (daysPastDue >= 90) return "3";
  if (daysPastDue >= 60) return "2";
  if (daysPastDue >= 30) return "1";
  return balanceCents <= 0 ? "E" : "0";
}

/** Prepend this month's code and keep 24 months; months before the account opened read "B". */
export function rollPaymentHistory(previous: string, code: string): string {
  return (code + (previous ?? "")).slice(0, 24);
}

/** Payment Rating (field 17B) is required only with statuses 05, 13, 65, 88, 89, 94 and 95. */
function paymentRatingFor(status: string, dpd: number): string {
  if (!["05", "13", "65", "88", "89", "94", "95"].includes(status)) return " ";
  return historyCodeFor(dpd, 1).replace("E", "0");
}

// ---- records ---------------------------------------------------------------------------------------------

export function baseSegment(input: Metro2AccountInput, opts: Required<Pick<Metro2FileOptions, "reportDate" | "identificationNumber" | "cycleIdentifier">>): string {
  const { account: a, consumer: c } = input;
  const status = metro2StatusForAccount(a);
  const delinquent = !["11", "13"].includes(status);
  const history = (a.paymentHistory ?? "").padEnd(24, "B").slice(0, 24);
  const dateOfAccountInfo = a.lastStatementDate ?? opts.reportDate;
  const isNew = !a.firstReportedAt;
  const ssn = (c.ssn ?? "").replace(/\D/g, "");

  return assemble(
    [
      ["0426", 4],                                              // 1-4 Record Descriptor Word
      ["1", 1],                                                 // 5 Processing Indicator
      [timestamp(opts.reportDate), 14],                         // 6-19 Time Stamp
      ["0", 1],                                                 // 20 Correction Indicator
      [alpha(opts.identificationNumber, 20), 20],               // 21-40 Identification Number (bureau-assigned)
      [alpha(opts.cycleIdentifier, 2), 2],                      // 41-42 Cycle Identifier
      [alpha(`LENT${String(a.id).padStart(8, "0")}`, 30), 30],  // 43-72 Consumer Account Number
      ["R", 1],                                                 // 73 Portfolio Type: revolving
      ["07", 2],                                                // 74-75 Account Type: charge account
      [mmddyyyy(a.openedDate), 8],                              // 76-83 Date Opened
      [dollars(a.limitCents), 9],                               // 84-92 Credit Limit
      [dollars(Math.max(a.highestBalanceCents ?? 0, a.balanceCents ?? 0)), 9], // 93-101 Highest Credit
      ["REV", 3],                                               // 102-104 Terms Duration
      ["M", 1],                                                 // 105 Terms Frequency: monthly
      [dollars(a.minimumDueCents), 9],                          // 106-114 Scheduled Monthly Payment
      [dollars(input.actualPaymentCents ?? 0), 9],              // 115-123 Actual Payment Amount
      [status, 2],                                              // 124-125 Account Status
      [paymentRatingFor(status, a.daysPastDue ?? 0), 1],        // 126 Payment Rating
      [alpha(history, 24), 24],                                 // 127-150 Payment History Profile
      ["  ", 2],                                                // 151-152 Special Comment
      [alpha(input.complianceConditionCode ?? "", 2), 2],       // 153-154 Compliance Condition Code
      [dollars(a.balanceCents), 9],                             // 155-163 Current Balance
      [dollars(delinquent ? a.pastDueCents : 0), 9],            // 164-172 Amount Past Due (only when delinquent)
      [dollars(a.chargeOffAmountCents), 9],                     // 173-181 Original Charge-off Amount
      [mmddyyyy(dateOfAccountInfo), 8],                         // 182-189 Date of Account Information
      [delinquent ? mmddyyyy(a.dateFirstDelinquency) : "00000000", 8], // 190-197 FCRA Date of First Delinquency
      [mmddyyyy(a.closedDate), 8],                              // 198-205 Date Closed
      [mmddyyyy(a.lastPaymentDate), 8],                         // 206-213 Date of Last Payment
      ["F", 1],                                                 // 214 Interest Type Indicator (fixed: 0% APR)
      [" ".repeat(17), 17],                                     // 215-231 Reserved
      [alpha(c.lastName, 25), 25],                              // 232-256 Surname
      [alpha(c.firstName, 20), 20],                             // 257-276 First Name
      [alpha(c.middleName, 20), 20],                            // 277-296 Middle Name
      [alpha(c.generationCode, 1), 1],                          // 297 Generation Code
      [ssn.length === 9 ? ssn : "000000000", 9],                // 298-306 Social Security Number
      [mmddyyyy(c.dateOfBirth), 8],                             // 307-314 Date of Birth
      [numeric((c.phone ?? "").replace(/\D/g, "").slice(-10), 10), 10], // 315-324 Telephone Number
      ["1", 1],                                                 // 325 ECOA Code: individual
      ["  ", 2],                                                // 326-327 Consumer Information Indicator
      ["US", 2],                                                // 328-329 Country Code
      [alpha(c.addressLine1, 32), 32],                          // 330-361 First Line of Address
      [alpha(c.addressLine2, 32), 32],                          // 362-393 Second Line of Address
      [alpha(c.city, 20), 20],                                  // 394-413 City
      [alpha(c.state, 2), 2],                                   // 414-415 State
      [alpha((c.zipCode ?? "").replace(/\D/g, ""), 9), 9],      // 416-424 Postal/Zip Code
      [isNew ? "N" : " ", 1],                                   // 425 Address Indicator (N = new address)
      [" ", 1],                                                 // 426 Residence Code
    ],
    `Base segment for account ${a.id}`,
  );
}

export function headerRecord(opts: Metro2FileOptions & { reportDate: Date }): string {
  return assemble(
    [
      ["0426", 4],                                   // 1-4 Record Descriptor Word
      ["HEADER", 6],                                 // 5-10 Record Identifier
      [alpha(opts.cycleIdentifier, 2), 2],           // 11-12 Cycle Identifier
      [alpha(opts.innovisProgramId, 10), 10],        // 13-22 Innovis Program Identifier
      [alpha(opts.equifaxProgramId, 10), 10],        // 23-32 Equifax Program Identifier
      [alpha(opts.experianProgramId, 5), 5],         // 33-37 Experian Program Identifier
      [alpha(opts.transunionProgramId, 10), 10],     // 38-47 TransUnion Program Identifier
      [mmddyyyy(opts.activityDate ?? opts.reportDate), 8], // 48-55 Activity Date
      [mmddyyyy(opts.reportDate), 8],                // 56-63 Date Created
      ["00000000", 8],                               // 64-71 Program Date
      ["00000000", 8],                               // 72-79 Program Revision Date
      [alpha(opts.reporterName ?? "LUSTER ENT INC", 40), 40], // 80-119 Reporter Name
      [alpha(opts.reporterAddress, 96), 96],         // 120-215 Reporter Address
      [numeric(opts.reporterPhone, 10), 10],         // 216-225 Reporter Telephone Number
      [alpha("LUSTER ENT INC", 40), 40],             // 226-265 Software Vendor Name (in-house)
      [alpha("2.0", 5), 5],                          // 266-270 Software Version Number
      [" ".repeat(10), 10],                          // 271-280 PRBC Program Identifier
      [" ".repeat(146), 146],                        // 281-426 Reserved
    ],
    "Header record",
  );
}

const TRAILER_STATUS_CODES = ["DA", "05", "11", "13", "61", "62", "63", "64", "65", "71", "72", "73", "78", "80", "82", "83", "84", "88", "89", "93", "94", "95", "96", "97"] as const;

export function trailerRecord(inputs: Metro2AccountInput[]): string {
  const statusCounts = new Map<string, number>();
  for (const i of inputs) {
    const s = metro2StatusForAccount(i.account);
    statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1);
  }
  const count = (n: number) => numeric(n, 9);
  const ssnCount = inputs.filter((i) => (i.consumer.ssn ?? "").replace(/\D/g, "").length === 9).length;
  const dobCount = inputs.filter((i) => mmddyyyy(i.consumer.dateOfBirth) !== "00000000").length;
  const phoneCount = inputs.filter((i) => (i.consumer.phone ?? "").replace(/\D/g, "").length >= 10).length;

  const parts: Array<[string, number]> = [
    ["0426", 4],                 // 1-4 Record Descriptor Word
    ["TRAILER", 7],              // 5-11 Record Identifier
    [count(inputs.length), 9],   // 12-20 Total Base Records
    [" ".repeat(9), 9],          // 21-29 Reserved
    [count(statusCounts.get("DF") ?? 0), 9], // 30-38 Total of Status Code DF
    [count(0), 9],               // 39-47 Total J1 Segments
    [count(0), 9],               // 48-56 Total J2 Segments
    [count(0), 9],               // 57-65 Block Count (character format: zero)
  ];
  for (const code of TRAILER_STATUS_CODES) parts.push([count(statusCounts.get(code) ?? 0), 9]); // 66-281
  parts.push(
    [count(0), 9],               // 282-290 Total ECOA Code Z
    [count(0), 9],               // 291-299 Total Employment Segments
    [count(0), 9],               // 300-308 Total Original Creditor Segments
    [count(0), 9],               // 309-317 Total Purchased From/Sold To Segments
    [count(0), 9],               // 318-326 Total Mortgage Information Segments
    [count(0), 9],               // 327-335 Total Specialized Payment Information Segments
    [count(0), 9],               // 336-344 Total Change Segments
    [count(ssnCount), 9],        // 345-353 Total SSNs (all segments)
    [count(ssnCount), 9],        // 354-362 Total SSNs in Base Segments
    [count(0), 9],               // 363-371 Total SSNs in J1
    [count(0), 9],               // 372-380 Total SSNs in J2
    [count(dobCount), 9],        // 381-389 Total Dates of Birth (all segments)
    [count(dobCount), 9],        // 390-398 Total Dates of Birth in Base Segments
    [count(0), 9],               // 399-407 Total Dates of Birth in J1
    [count(0), 9],               // 408-416 Total Dates of Birth in J2
    [count(phoneCount), 9],      // 417-425 Total Telephone Numbers (all segments)
    [" ", 1],                    // 426 Reserved
  );
  return assemble(parts, "Trailer record");
}

export interface Metro2GenerateResult {
  content: string;
  recordCount: number;
  skipped: Array<{ accountId: number; reason: string }>;
}

/** Accounts that may go in a bureau file: real spendable lines only. */
export function isReportable(a: Pick<Metro2Account, "accountModel">): boolean {
  return a.accountModel === "spend";
}

export function generateMetro2File(inputs: Metro2AccountInput[], opts: Metro2FileOptions = {}): Metro2GenerateResult {
  const reportDate = opts.reportDate ?? new Date();
  const identificationNumber = opts.identificationNumber ?? process.env.METRO2_IDENTIFICATION_NUMBER ?? "";
  const cycleIdentifier = opts.cycleIdentifier ?? "";
  const skipped: Metro2GenerateResult["skipped"] = [];
  const included: Metro2AccountInput[] = [];
  for (const i of inputs) {
    if (!isReportable(i.account)) { skipped.push({ accountId: i.account.id, reason: "not a spendable credit line" }); continue; }
    if ((i.consumer.ssn ?? "").replace(/\D/g, "").length !== 9) { skipped.push({ accountId: i.account.id, reason: "missing SSN" }); continue; }
    included.push(i);
  }
  const lines = [
    headerRecord({ ...opts, reportDate, cycleIdentifier }),
    ...included.map((i) => baseSegment(i, { reportDate, identificationNumber, cycleIdentifier })),
    trailerRecord(included),
  ];
  return { content: lines.join("\r\n") + "\r\n", recordCount: included.length, skipped };
}

/** Structural checks before a file may be sent: every record 426 characters, header first, trailer last, counts match. */
export function validateMetro2File(content: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const lines = content.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) errors.push("File must contain a header and a trailer.");
  lines.forEach((l, n) => { if (l.length !== RECORD_LENGTH) errors.push(`Record ${n + 1} is ${l.length} characters, expected ${RECORD_LENGTH}.`); });
  if (lines[0]?.slice(4, 10) !== "HEADER") errors.push("First record is not a HEADER.");
  const last = lines[lines.length - 1] ?? "";
  if (last.slice(4, 11) !== "TRAILER") errors.push("Last record is not a TRAILER.");
  const bases = lines.slice(1, -1);
  const total = Number(last.slice(11, 20));
  if (total !== bases.length) errors.push(`Trailer count (${total}) does not match base records (${bases.length}).`);
  if (!process.env.METRO2_IDENTIFICATION_NUMBER && bases.some((b) => b.slice(20, 40).trim() === "")) {
    errors.push("Identification Number is blank: set METRO2_IDENTIFICATION_NUMBER to the number a bureau assigns you.");
  }
  for (const b of bases) {
    const status = b.slice(123, 125);
    const pastDue = Number(b.slice(163, 172));
    if (status === "11" && pastDue > 0) errors.push(`Account ${b.slice(42, 72).trim()}: current (11) but shows an amount past due.`);
    if (!/^[0-9BDEGHJKL]{24}$/.test(b.slice(126, 150))) errors.push(`Account ${b.slice(42, 72).trim()}: bad payment history profile.`);
  }
  return { valid: errors.length === 0, errors };
}
