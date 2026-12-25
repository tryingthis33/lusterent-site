import { addDays, subDays, subMonths } from "date-fns";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { audit } from "./audit";
import { decrypt } from "./encryption";
import {
  generateMetro2File,
  historyCodeFor,
  isReportable,
  metro2StatusForAccount,
  rollPaymentHistory,
  validateMetro2File,
  type Metro2AccountInput,
} from "./metro2";
import { getReportingProvider } from "./reportingProvider";
import { creditAccounts, creditTransactions, type CreditAccount, type CreditDispute, type Metro2Report } from "@shared/schema";

const MIN_PAYMENT_FLOOR_CENTS = 2500; // $25 minimum payment floor
const PAYMENT_GRACE_DAYS = 25;
const CHARGE_OFF_DAYS = 180;
const FCRA_DISPUTE_DAYS = 30;

// LENT lines are zero-interest store credit. Nothing in this module adds interest or fees.
export const LENT_APR_BASIS_POINTS = 0;

export function minimumDueFor(balanceCents: number): number {
  if (balanceCents <= 0) return 0;
  const onePercent = Math.ceil(balanceCents * 0.01);
  return Math.min(balanceCents, Math.max(MIN_PAYMENT_FLOOR_CENTS, onePercent));
}

export interface CycleInput {
  balanceCents: number;
  previousMinimumDueCents: number;
  paymentsCents: number;
  daysPastDue: number;
  pastDueCents: number;
  paymentHistory: string;
  dateFirstDelinquency: Date | null;
  chargeOffAmountCents: number;
  now: Date;
}

export interface CycleResult {
  minimumDueCents: number;
  pastDueCents: number;
  daysPastDue: number;
  paymentHistory: string;
  dateFirstDelinquency: Date | null;
  chargeOffAmountCents: number;
  chargedOffNow: boolean;
}

/**
 * One billing cycle, with no interest. Payments first go to what was past due, then to
 * last cycle's minimum. Whatever is left unpaid of those becomes the new amount past due,
 * and the account rolls 30 days further behind. Paying it all brings it current.
 */
export function closeCycle(i: CycleInput): CycleResult {
  const owedFromLastCycle = i.previousMinimumDueCents; // already includes any earlier past-due amount
  const unpaid = Math.max(0, Math.min(i.balanceCents, owedFromLastCycle - i.paymentsCents));
  const behind = unpaid > 0;

  const daysPastDue = behind ? i.daysPastDue + 30 : 0;
  const pastDueCents = behind ? unpaid : 0;
  // Date of first delinquency: the due date that was first missed in this run of missed payments.
  const dateFirstDelinquency = behind ? (i.dateFirstDelinquency ?? subDays(i.now, 30)) : null;

  const alreadyChargedOff = i.chargeOffAmountCents > 0;
  const chargedOffNow = !alreadyChargedOff && daysPastDue >= CHARGE_OFF_DAYS && i.balanceCents > 0;
  const chargeOffAmountCents = chargedOffNow ? i.balanceCents : i.chargeOffAmountCents;

  // New minimum: this cycle's regular minimum plus what's still past due, never more than the balance.
  const minimumDueCents = Math.min(i.balanceCents, minimumDueFor(i.balanceCents) + pastDueCents);

  const code = historyCodeFor(daysPastDue, i.balanceCents, chargeOffAmountCents > 0 && i.balanceCents > 0);
  return {
    minimumDueCents,
    pastDueCents,
    daysPastDue,
    paymentHistory: rollPaymentHistory(i.paymentHistory, code),
    dateFirstDelinquency,
    chargeOffAmountCents,
    chargedOffNow,
  };
}

// Close out a billing cycle for every open account: write a statement, roll delinquency
// forward, and stamp the Metro 2 status and payment history.
export async function generateStatements(actorId: string | null, now = new Date()): Promise<{ generated: number }> {
  const accounts = await storage.listCreditAccounts();
  let generated = 0;

  for (const account of accounts) {
    if (account.status === "closed" && account.balanceCents <= 0) continue;

    const periodStart = account.lastStatementDate ?? account.openedDate ?? subMonths(now, 1);
    const periodEnd = now;
    const dueDate = addDays(now, PAYMENT_GRACE_DAYS);

    const txs = await storage.getCreditTransactionsByAccount(account.id);
    const inPeriod = txs.filter((t) => {
      const at = t.createdAt ? new Date(t.createdAt) : now;
      return at > new Date(periodStart) && at <= periodEnd;
    });
    const purchasesCents =
      inPeriod.filter((t) => t.type === "charge").reduce((sum, t) => sum + t.amountCents, 0) -
      inPeriod.filter((t) => t.type === "reversal").reduce((sum, t) => sum + t.amountCents, 0);
    const paymentsCents = inPeriod.filter((t) => t.type === "payment").reduce((sum, t) => sum + t.amountCents, 0);

    const cycle = closeCycle({
      balanceCents: account.balanceCents,
      previousMinimumDueCents: account.minimumDueCents,
      paymentsCents,
      daysPastDue: account.daysPastDue,
      pastDueCents: account.pastDueCents,
      paymentHistory: account.paymentHistory,
      dateFirstDelinquency: account.dateFirstDelinquency,
      chargeOffAmountCents: account.chargeOffAmountCents,
      now,
    });

    const metro2Status = metro2StatusForAccount({
      status: account.status,
      daysPastDue: cycle.daysPastDue,
      balanceCents: account.balanceCents,
      chargeOffAmountCents: cycle.chargeOffAmountCents,
    });

    await storage.createStatement({
      accountId: account.id,
      userId: account.userId,
      periodStart: new Date(periodStart),
      periodEnd,
      statementDate: now,
      dueDate,
      openingBalanceCents: account.statementBalanceCents,
      closingBalanceCents: account.balanceCents,
      minimumDueCents: cycle.minimumDueCents,
      purchasesCents,
      paymentsCents,
      daysPastDue: cycle.daysPastDue,
    });

    await storage.updateCreditAccount(account.id, {
      statementBalanceCents: account.balanceCents,
      minimumDueCents: cycle.minimumDueCents,
      pastDueCents: cycle.pastDueCents,
      lastStatementDate: now,
      paymentDueDate: dueDate,
      daysPastDue: cycle.daysPastDue,
      paymentHistory: cycle.paymentHistory,
      dateFirstDelinquency: cycle.dateFirstDelinquency,
      chargeOffAmountCents: cycle.chargeOffAmountCents,
      metro2Status,
      aprBasisPoints: LENT_APR_BASIS_POINTS,
      chargeOffDate: cycle.chargedOffNow ? now : account.chargeOffDate,
      // A charged-off line can't be spent.
      status: cycle.chargedOffNow ? "frozen" : account.status,
    });

    generated += 1;
  }

  await audit({
    actorId,
    actorType: actorId ? "admin" : "system",
    action: "statements.generated",
    entityType: "statement_run",
    metadata: { generated },
  });

  return { generated };
}

// ---- draws (spending the line on Luster Ent sites) ------------------------------------------------------

export class LentError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export interface DrawResult {
  transactionId: number;
  balanceCents: number;
  availableCents: number;
  duplicate: boolean;
}

/**
 * Charge a purchase to a user's LENT line. Idempotent on externalRef ("<site>:<orderId>"),
 * serialized per account with an advisory lock so two checkouts can't overspend the limit.
 */
export async function drawOnLine(params: {
  userId: string;
  amountCents: number;
  site: string;
  externalRef: string;
  merchantName: string;
  description?: string;
}): Promise<DrawResult> {
  if (!Number.isInteger(params.amountCents) || params.amountCents <= 0) throw new LentError("bad_amount", "Amount must be a positive number of cents.");

  return await db.transaction(async (tx) => {
    const [account] = await tx.select().from(creditAccounts).where(sql`${creditAccounts.userId} = ${params.userId}`);
    if (!account) throw new LentError("no_account", "No LENT Credit line on this account.", 404);
    await tx.execute(sql`select pg_advisory_xact_lock(${account.id})`);

    const [existing] = await tx.select().from(creditTransactions).where(sql`${creditTransactions.externalRef} = ${params.externalRef}`);
    if (existing) {
      const [fresh] = await tx.select().from(creditAccounts).where(sql`${creditAccounts.id} = ${account.id}`);
      return { transactionId: existing.id, balanceCents: fresh.balanceCents, availableCents: fresh.limitCents - fresh.balanceCents, duplicate: true };
    }

    const [locked] = await tx.select().from(creditAccounts).where(sql`${creditAccounts.id} = ${account.id}`);
    if (locked.accountModel !== "spend") throw new LentError("not_spendable", "This plan can't be spent.", 403);
    if (locked.status !== "active") throw new LentError("not_active", "This line is not active.", 403);
    if (locked.daysPastDue > 0) throw new LentError("past_due", "Bring the line current before new purchases.", 403);
    if (locked.balanceCents + params.amountCents > locked.limitCents) throw new LentError("over_limit", "Not enough available credit.", 402);

    const newBalance = locked.balanceCents + params.amountCents;
    const [row] = await tx
      .insert(creditTransactions)
      .values({
        accountId: locked.id,
        type: "charge",
        amountCents: params.amountCents,
        merchantName: params.merchantName,
        description: params.description ?? `Purchase on ${params.site}`,
        source: params.site,
        externalRef: params.externalRef,
      })
      .returning();
    await tx
      .update(creditAccounts)
      .set({ balanceCents: newBalance, highestBalanceCents: Math.max(locked.highestBalanceCents, newBalance) })
      .where(sql`${creditAccounts.id} = ${locked.id}`);
    return { transactionId: row.id, balanceCents: newBalance, availableCents: locked.limitCents - newBalance, duplicate: false };
  });
}

/** Undo a draw that the checkout couldn't confirm. Only reverses a charge it finds by ref, once. */
export async function reverseDraw(externalRef: string): Promise<boolean> {
  return await db.transaction(async (tx) => {
    const [charge] = await tx.select().from(creditTransactions).where(sql`${creditTransactions.externalRef} = ${externalRef}`);
    if (!charge || charge.type !== "charge") return false;
    const reversalRef = `reversal:${externalRef}`;
    const [already] = await tx.select().from(creditTransactions).where(sql`${creditTransactions.externalRef} = ${reversalRef}`);
    if (already) return false;
    await tx.execute(sql`select pg_advisory_xact_lock(${charge.accountId})`);
    await tx.insert(creditTransactions).values({
      accountId: charge.accountId,
      type: "reversal",
      amountCents: charge.amountCents,
      merchantName: charge.merchantName,
      description: "Checkout not completed, charge reversed",
      source: charge.source,
      externalRef: reversalRef,
    });
    await tx
      .update(creditAccounts)
      .set({ balanceCents: sql`greatest(0, ${creditAccounts.balanceCents} - ${charge.amountCents})` })
      .where(sql`${creditAccounts.id} = ${charge.accountId}`);
    return true;
  });
}

// ---- payments (money actually received) ----------------------------------------------------------------

/**
 * Record money that has really arrived (a paid Stripe Checkout Session or a confirmed crypto
 * order). Idempotent on externalRef. Never call this before the money is confirmed.
 */
export async function recordPayment(params: {
  accountId: number;
  amountCents: number;
  source: string; // "stripe" | "pc-sol" | "usdc-sol" ...
  externalRef: string;
  description?: string;
  paidAt?: Date;
}): Promise<{ recorded: boolean; balanceCents: number }> {
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${params.accountId})`);
    const [existing] = await tx.select().from(creditTransactions).where(sql`${creditTransactions.externalRef} = ${params.externalRef}`);
    const [account] = await tx.select().from(creditAccounts).where(sql`${creditAccounts.id} = ${params.accountId}`);
    if (!account) throw new LentError("no_account", "Account not found.", 404);
    if (existing) return { recorded: false, balanceCents: account.balanceCents };

    const applied = Math.min(params.amountCents, account.balanceCents);
    const newBalance = account.balanceCents - applied;
    await tx.insert(creditTransactions).values({
      accountId: account.id,
      type: "payment",
      amountCents: params.amountCents,
      merchantName: "LENT Credit",
      description: params.description ?? `Payment (${params.source})`,
      source: params.source,
      externalRef: params.externalRef,
    });
    await tx
      .update(creditAccounts)
      .set({
        balanceCents: newBalance,
        lastPaymentDate: params.paidAt ?? new Date(),
        lastPaymentAmountCents: params.amountCents,
        // Paying a charged-off line to zero closes it out as paid.
        ...(account.chargeOffAmountCents > 0 && newBalance === 0 ? { status: "closed", closedDate: new Date() } : {}),
      })
      .where(sql`${creditAccounts.id} = ${account.id}`);
    return { recorded: true, balanceCents: newBalance };
  });
}

// ---- disputes (FCRA direct disputes) -------------------------------------------------------------------

export async function fileDispute(params: { userId: string; reasonCode: string; description: string; channel?: "direct" | "e-oscar" }): Promise<CreditDispute> {
  const account = await storage.getCreditAccountByUser(params.userId);
  if (!account) throw new LentError("no_account", "No LENT Credit line on this account.", 404);
  const dispute = await storage.createCreditDispute({
    accountId: account.id,
    userId: params.userId,
    channel: params.channel ?? "direct",
    reasonCode: params.reasonCode,
    description: params.description,
    status: "open",
    fcraDueDate: addDays(new Date(), FCRA_DISPUTE_DAYS),
  });
  await audit({ actorId: params.userId, actorType: "user", action: "dispute.filed", entityType: "credit_dispute", entityId: dispute.id, metadata: { reasonCode: params.reasonCode } });
  return dispute;
}

export async function resolveDispute(
  actorId: string | null,
  id: number,
  patch: { status: "investigating" | "resolved"; outcome?: "verified" | "corrected" | "deleted"; resolution?: string; consumerDisagrees?: boolean },
): Promise<CreditDispute> {
  const dispute = await storage.getCreditDispute(id);
  if (!dispute) throw new LentError("not_found", "Dispute not found.", 404);
  if (patch.status === "resolved" && !patch.outcome) throw new LentError("outcome_required", "Say whether the info was verified, corrected or deleted.");
  const updated = await storage.updateCreditDispute(id, {
    status: patch.status,
    outcome: patch.outcome ?? dispute.outcome,
    resolution: patch.resolution ?? dispute.resolution,
    consumerDisagrees: patch.consumerDisagrees ?? dispute.consumerDisagrees,
    resolvedAt: patch.status === "resolved" ? new Date() : null,
  });
  await audit({ actorId, actorType: "admin", action: `dispute.${patch.status}`, entityType: "credit_dispute", entityId: id, metadata: { outcome: patch.outcome } });
  return updated;
}

/** Compliance Condition Code for the next file, from the account's disputes. */
export function complianceCodeFor(disputes: CreditDispute[], now = new Date()): "" | "XB" | "XC" | "XH" {
  if (disputes.some((d) => d.status !== "resolved")) return "XB"; // under investigation
  const resolved = disputes.filter((d) => d.status === "resolved" && d.resolvedAt);
  if (resolved.some((d) => d.consumerDisagrees)) return "XC"; // investigation done, consumer still disagrees
  // Report XH once, on the first file after a resolution, so the bureau clears an earlier XB.
  if (resolved.some((d) => d.resolvedAt && now.getTime() - new Date(d.resolvedAt).getTime() < 35 * 86_400_000)) return "XH";
  return "";
}

// ---- Metro 2 ---------------------------------------------------------------------------------------------

function currentPeriodKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Build a Metro 2 file from every reportable account and persist it. Consumer
// PII (SSN/DOB) is decrypted only in-memory here, never logged or returned.
export async function generateMetro2Report(actorId: string | null, periodKey?: string): Promise<Metro2Report & { errors?: string[]; skipped?: unknown[] }> {
  const period = periodKey ?? currentPeriodKey();
  const accounts = await storage.listCreditAccounts();
  const now = new Date();

  const inputs: Metro2AccountInput[] = [];
  for (const account of accounts as CreditAccount[]) {
    // Only real spendable lines that have had at least one statement.
    if (!isReportable(account) || !account.lastStatementDate) continue;
    const application = account.userId ? await storage.getCreditApplicationByUser(account.userId) : undefined;
    if (!application) continue;

    const txs = await storage.getCreditTransactionsByAccount(account.id);
    const since = subMonths(account.lastStatementDate, 1);
    const actualPaymentCents = txs
      .filter((t) => t.type === "payment" && t.createdAt && new Date(t.createdAt) > since && new Date(t.createdAt) <= new Date(account.lastStatementDate!))
      .reduce((s, t) => s + t.amountCents, 0);
    const disputes = await storage.listCreditDisputesByAccount(account.id);

    inputs.push({
      account,
      actualPaymentCents,
      complianceConditionCode: complianceCodeFor(disputes, now),
      consumer: {
        firstName: application.firstName,
        lastName: application.lastName,
        ssn: decrypt(application.ssn),
        dateOfBirth: decrypt(application.dateOfBirth),
        phone: application.phone,
        addressLine1: application.addressLine1,
        addressLine2: application.addressLine2,
        city: application.city,
        state: application.state,
        zipCode: application.zipCode,
      },
    });
  }

  const { content, recordCount, skipped } = generateMetro2File(inputs, {
    reportDate: now,
    identificationNumber: process.env.METRO2_IDENTIFICATION_NUMBER,
    equifaxProgramId: process.env.METRO2_EQUIFAX_PROGRAM_ID,
    experianProgramId: process.env.METRO2_EXPERIAN_PROGRAM_ID,
    transunionProgramId: process.env.METRO2_TRANSUNION_PROGRAM_ID,
    reporterName: process.env.METRO2_REPORTER_NAME ?? "LUSTER ENT INC",
    reporterAddress: process.env.METRO2_REPORTER_ADDRESS,
    reporterPhone: process.env.METRO2_REPORTER_PHONE,
  });
  const validation = validateMetro2File(content);

  const report = await storage.createMetro2Report({
    periodKey: period,
    bureau: "all",
    recordCount,
    content,
    status: validation.valid ? "generated" : "failed",
    generatedBy: actorId,
  });

  await audit({
    actorId,
    actorType: actorId ? "admin" : "system",
    action: "metro2.generated",
    entityType: "metro2_report",
    entityId: report.id,
    metadata: { periodKey: period, recordCount, valid: validation.valid, errors: validation.errors, skipped },
  });

  return { ...report, errors: validation.errors, skipped };
}

export async function transmitMetro2Report(actorId: string | null, reportId: number): Promise<Metro2Report> {
  const report = await storage.getMetro2Report(reportId);
  if (!report) throw new Error("Report not found");
  if (report.status === "failed") throw new LentError("invalid_file", "This file failed its checks and can't be sent.", 409);

  const result = await getReportingProvider().transmit(report.periodKey, report.content);

  const updated = await storage.updateMetro2Report(reportId, {
    status: result.transmitted ? "transmitted" : report.status,
    transmittedAt: result.transmitted ? new Date() : null,
  });

  if (result.transmitted) {
    // After the first real send, later files stop flagging the address as new.
    const accounts = await storage.listCreditAccounts();
    for (const a of accounts) if (isReportable(a) && !a.firstReportedAt && a.lastStatementDate) await storage.updateCreditAccount(a.id, { firstReportedAt: new Date() });
  }

  await audit({
    actorId,
    actorType: actorId ? "admin" : "system",
    action: "metro2.transmitted",
    entityType: "metro2_report",
    entityId: reportId,
    metadata: { transmitted: result.transmitted, ref: result.ref, notes: result.notes },
  });

  return updated;
}
