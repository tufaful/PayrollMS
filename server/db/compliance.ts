import {
  calculateGrossSalary,
  getDaysInMonth,
  getMonthCalendarStats,
  getMonthKey,
  round2,
  computeMonthlyPfContribution,
  type Employee,
  type EmployeeRecurringItem,
  type PayableDaysMode,
  type PfLedgerEntry,
  type PfLedgerSource,
  type RecurringCalcMode,
  type RecurringItemType,
  type SalaryArrear,
  type SalaryArrearStatus,
  type TdsChallan,
  type TdsChallanStatus,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {getSettings} from './settingsAndConfig.ts';
import {listEmployees} from './workforceAndPayroll.ts';
import {recalculateLoanPaidAmountTx} from './loans.ts';
import {parseYmdDate} from './leaves.ts';

function mapRecurringItemRow(row: Record<string, unknown>): EmployeeRecurringItem {
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    itemType: row.itemType === 'deduction' ? 'deduction' : 'allowance',
    name: String(row.name || ''),
    calcMode: row.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed',
    amount: round2(Number(row.amount) || 0),
    startMonthKey: String(row.startMonthKey || ''),
    endMonthKey: row.endMonthKey ? String(row.endMonthKey) : null,
    isActive: Boolean(Number(row.isActive)),
    note: String(row.note || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listRecurringItems(employeeId?: string): EmployeeRecurringItem[] {
  const rows = employeeId
    ? (db
        .prepare(
          `SELECT ri.*, e.name AS employeeName, e.department AS department
           FROM employee_recurring_items ri
           LEFT JOIN employees e ON e.employeeId = ri.employeeId
           WHERE ri.employeeId = ?
           ORDER BY ri.isActive DESC, ri.id DESC`
        )
        .all(employeeId) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT ri.*, e.name AS employeeName, e.department AS department
           FROM employee_recurring_items ri
           LEFT JOIN employees e ON e.employeeId = ri.employeeId
           ORDER BY ri.isActive DESC, ri.employeeId ASC, ri.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapRecurringItemRow);
}

export function saveRecurringItem(input: {
  id?: number;
  employeeId: string;
  itemType: RecurringItemType;
  name: string;
  calcMode: RecurringCalcMode;
  amount: number;
  startMonthKey: string;
  endMonthKey?: string | null;
  isActive?: boolean;
  note?: string;
  actorUsername?: string;
}): EmployeeRecurringItem {
  const now = new Date().toISOString();
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error('Item name is required.');
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (amount <= 0) throw new Error('Amount must be greater than zero.');
  const itemType: RecurringItemType = input.itemType === 'deduction' ? 'deduction' : 'allowance';
  const calcMode: RecurringCalcMode = input.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed';
  const startMonthKey = input.startMonthKey.trim();
  const endMonthKey = input.endMonthKey && input.endMonthKey.trim() ? input.endMonthKey.trim() : null;
  const isActive = input.isActive === false ? 0 : 1;
  const note = String(input.note || '').trim().slice(0, 240);

  if (input.id && input.id > 0) {
    const info = db
      .prepare(
        `UPDATE employee_recurring_items SET
          itemType = ?, name = ?, calcMode = ?, amount = ?, startMonthKey = ?, endMonthKey = ?, isActive = ?, note = ?, updatedAt = ?
         WHERE id = ? AND employeeId = ?`
      )
      .run(itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, now, input.id, input.employeeId);
    if (Number(info.changes) === 0) {
      throw new Error('Recurring item not found for this employee.');
    }
    bumpDataRevision();
    const row = db
      .prepare(
        `SELECT ri.*, e.name AS employeeName, e.department AS department
         FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
      )
      .get(input.id) as Record<string, unknown> | undefined;
    if (!row) throw new Error('Recurring item not found.');
    return mapRecurringItemRow(row);
  }

  const info = db
    .prepare(
      `INSERT INTO employee_recurring_items (
        employeeId, itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, createdBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(input.employeeId, itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, String(input.actorUsername || ''), now, now);
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT ri.*, e.name AS employeeName, e.department AS department
       FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapRecurringItemRow(row);
}

export function getRecurringItemById(id: number): EmployeeRecurringItem | null {
  const row = db
    .prepare(
      `SELECT ri.*, e.name AS employeeName, e.department AS department
       FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapRecurringItemRow(row) : null;
}

export function deleteRecurringItem(id: number): boolean {
  const info = db.prepare('DELETE FROM employee_recurring_items WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

// =========================================================================
// SALARY ARREARS (AUTO FROM BACKDATED INCREMENTS + MANUAL)
// =========================================================================

function mapArrearRow(row: Record<string, unknown>): SalaryArrear {
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    incrementId: row.incrementId != null ? Number(row.incrementId) : null,
    fromDate: String(row.fromDate || ''),
    toDate: String(row.toDate || ''),
    monthsCount: round2(Number(row.monthsCount) || 0),
    monthlyDiff: round2(Number(row.monthlyDiff) || 0),
    amount: round2(Number(row.amount) || 0),
    targetMonthKey: String(row.targetMonthKey || ''),
    status: row.status === 'posted' ? 'posted' : 'pending',
    note: String(row.note || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function maybeCreateAutoArrearTx(input: {
  employeeId: string;
  incrementId: number;
  effectiveDate: string;
  monthlyDiff: number;
  actorUsername: string;
}): void {
  if (input.monthlyDiff <= 0) return;
  const parsed = parseYmdDate(input.effectiveDate);
  if (!parsed) return;
  const nowDate = new Date();
  const curYear = nowDate.getFullYear();
  const curMonth = nowDate.getMonth() + 1;
  const curMonthKey = getMonthKey(curYear, curMonth);
  const effMonthKey = getMonthKey(parsed.year, parsed.month);
  if (effMonthKey >= curMonthKey) return; // Not backdated to a previous month

  // Calculate prorated months from effectiveDate through end of previous month
  let totalMonths = 0;
  let y = parsed.year;
  let m = parsed.month;
  while (getMonthKey(y, m) < curMonthKey) {
    const dim = getDaysInMonth(y, m);
    if (y === parsed.year && m === parsed.month && parsed.day > 1) {
      totalMonths += (dim - parsed.day + 1) / dim;
    } else {
      totalMonths += 1;
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  totalMonths = round2(totalMonths);
  if (totalMonths <= 0) return;
  const amount = round2(totalMonths * input.monthlyDiff);
  if (amount <= 0) return;

  const prevMonthEnd = new Date(Date.UTC(curYear, curMonth - 1, 0)).toISOString().slice(0, 10);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO salary_arrears (
      employeeId, incrementId, fromDate, toDate, monthsCount, monthlyDiff, amount, targetMonthKey, status, note, createdBy, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
  ).run(
    input.employeeId,
    input.incrementId,
    input.effectiveDate,
    prevMonthEnd,
    totalMonths,
    input.monthlyDiff,
    amount,
    curMonthKey,
    `Auto-arrear from increment #${input.incrementId} (${input.effectiveDate})`,
    input.actorUsername || 'system',
    now
  );
}

export function listSalaryArrears(filter?: {employeeId?: string; status?: SalaryArrearStatus}): SalaryArrear[] {
  const conds: string[] = [];
  const params: Array<string> = [];
  if (filter?.employeeId) {
    conds.push('sa.employeeId = ?');
    params.push(filter.employeeId);
  }
  if (filter?.status) {
    conds.push('sa.status = ?');
    params.push(filter.status);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa
       LEFT JOIN employees e ON e.employeeId = sa.employeeId
       ${where}
       ORDER BY CASE sa.status WHEN 'pending' THEN 0 ELSE 1 END, sa.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map(mapArrearRow);
}

export function createSalaryArrear(input: {
  employeeId: string;
  fromDate: string;
  toDate: string;
  monthsCount: number;
  monthlyDiff: number;
  amount: number;
  targetMonthKey: string;
  note?: string;
  createdBy?: string;
}): SalaryArrear {
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (amount <= 0) throw new Error('Arrear amount must be greater than zero.');
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO salary_arrears (
        employeeId, incrementId, fromDate, toDate, monthsCount, monthlyDiff, amount, targetMonthKey, status, note, createdBy, createdAt
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.fromDate,
      input.toDate,
      round2(Math.max(0, Number(input.monthsCount) || 1)),
      round2(Number(input.monthlyDiff) || 0),
      amount,
      input.targetMonthKey,
      String(input.note || '').trim().slice(0, 240),
      String(input.createdBy || ''),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa LEFT JOIN employees e ON e.employeeId = sa.employeeId WHERE sa.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapArrearRow(row);
}

export function getSalaryArrearById(id: number): SalaryArrear | null {
  const row = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa LEFT JOIN employees e ON e.employeeId = sa.employeeId WHERE sa.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapArrearRow(row) : null;
}

export function deleteSalaryArrear(id: number): boolean {
  const existing = db.prepare('SELECT status FROM salary_arrears WHERE id = ?').get(id) as {status?: string} | undefined;
  if (!existing) return false;
  if (existing.status === 'posted') {
    throw new Error('Posted arrears cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM salary_arrears WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function postPendingArrearsForMonth(monthKey: string): {postedCount: number; totalAmount: number} {
  const rows = db
    .prepare("SELECT id, amount FROM salary_arrears WHERE status = 'pending' AND targetMonthKey <= ?")
    .all(monthKey) as Array<{id: number; amount: number}>;
  if (rows.length === 0) return {postedCount: 0, totalAmount: 0};
  const totalAmount = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  db.prepare(
    "UPDATE salary_arrears SET status = 'posted', targetMonthKey = ? WHERE status = 'pending' AND targetMonthKey <= ?"
  ).run(monthKey, monthKey);
  bumpDataRevision();
  return {postedCount: rows.length, totalAmount};
}

// =========================================================================
// PROVIDENT FUND (PF) LEDGER
// =========================================================================

function mapPfLedgerRow(row: Record<string, unknown>): PfLedgerEntry {
  const rawSrc = String(row.source || 'payroll');
  const source: PfLedgerSource =
    rawSrc === 'manual' || rawSrc === 'settlement' || rawSrc === 'profit' || rawSrc === 'withdrawal'
      ? rawSrc
      : 'payroll';
  return {
    id: Number(row.id),
    monthKey: String(row.monthKey || ''),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    employeeShare: round2(Number(row.employeeShare) || 0),
    employerShare: round2(Number(row.employerShare) || 0),
    source,
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function listPfLedger(filter?: {employeeId?: string; monthKey?: string}): PfLedgerEntry[] {
  const conds: string[] = [];
  const params: Array<string> = [];
  if (filter?.employeeId) {
    conds.push('pf.employeeId = ?');
    params.push(filter.employeeId);
  }
  if (filter?.monthKey) {
    conds.push('pf.monthKey = ?');
    params.push(filter.monthKey);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf
       LEFT JOIN employees e ON e.employeeId = pf.employeeId
       ${where}
       ORDER BY pf.monthKey DESC, pf.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map(mapPfLedgerRow);
}

export function getEmployeePfBalance(employeeId: string): {
  employeeShare: number;
  employerShare: number;
  totalBalance: number;
} {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(employeeShare), 0) AS empSum, COALESCE(SUM(employerShare), 0) AS erSum
       FROM pf_ledger WHERE employeeId = ?`
    )
    .get(employeeId) as {empSum?: number; erSum?: number};
  const employeeShare = round2(Math.max(0, Number(row?.empSum) || 0));
  const employerShare = round2(Math.max(0, Number(row?.erSum) || 0));
  return {
    employeeShare,
    employerShare,
    totalBalance: round2(employeeShare + employerShare),
  };
}

export function addManualPfEntry(input: {
  monthKey: string;
  employeeId: string;
  employeeShare: number;
  employerShare: number;
  note?: string;
  recordedBy?: string;
}): PfLedgerEntry {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
       VALUES (?, ?, ?, ?, 'manual', ?, ?, ?)`
    )
    .run(
      input.monthKey,
      input.employeeId,
      round2(Number(input.employeeShare) || 0),
      round2(Number(input.employerShare) || 0),
      String(input.note || '').trim().slice(0, 240),
      String(input.recordedBy || ''),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapPfLedgerRow(row);
}

export function distributePfProfit(input: {
  monthKey: string;
  totalProfitAmount: number;
  method: 'proportional' | 'equal';
  note?: string;
  recordedBy?: string;
  allowedEmployeeIds?: Set<string> | null;
}): {
  distributedCount: number;
  totalDistributed: number;
  totalEmployeeProfit: number;
  totalEmployerProfit: number;
} {
  const totalProfit = round2(Number(input.totalProfitAmount));
  if (!Number.isFinite(totalProfit) || totalProfit <= 0) {
    throw new Error('Profit / interest amount must be a positive number.');
  }
  const method = input.method === 'equal' ? 'equal' : 'proportional';
  const rows = db
    .prepare(
      `SELECT employeeId, COALESCE(SUM(employeeShare), 0) AS empSum, COALESCE(SUM(employerShare), 0) AS erSum
       FROM pf_ledger
       GROUP BY employeeId`
    )
    .all() as Array<{employeeId: string; empSum: number; erSum: number}>;

  const eligible = rows
    .filter((r) => !input.allowedEmployeeIds || input.allowedEmployeeIds.has(r.employeeId))
    .map((r) => {
      const empBal = Math.max(0, round2(Number(r.empSum) || 0));
      const erBal = Math.max(0, round2(Number(r.erSum) || 0));
      return {
        employeeId: r.employeeId,
        empBal,
        erBal,
        totalBal: round2(empBal + erBal),
      };
    })
    .filter((r) => r.totalBal > 0);

  if (eligible.length === 0) {
    throw new Error('No employees with positive PF balance found to distribute profit.');
  }

  const grandTotalBal = eligible.reduce((sum, r) => sum + r.totalBal, 0);
  const allocations = eligible.map((r) => {
    const shareTotal =
      method === 'equal'
        ? round2(totalProfit / eligible.length)
        : round2((r.totalBal / grandTotalBal) * totalProfit);
    const empRatio = r.totalBal > 0 ? r.empBal / r.totalBal : 0.5;
    const empProfit = round2(shareTotal * empRatio);
    const erProfit = round2(shareTotal - empProfit);
    return {
      employeeId: r.employeeId,
      totalBal: r.totalBal,
      empProfit,
      erProfit,
      shareTotal,
      empRatio,
    };
  });

  // Assign rounding remainder to the largest-balance member so sum matches exact totalProfit
  const allocatedSum = round2(allocations.reduce((s, a) => s + a.shareTotal, 0));
  const diff = round2(totalProfit - allocatedSum);
  if (diff !== 0) {
    let largestIdx = 0;
    for (let i = 1; i < allocations.length; i++) {
      if (allocations[i].totalBal > allocations[largestIdx].totalBal) {
        largestIdx = i;
      }
    }
    const target = allocations[largestIdx];
    target.shareTotal = round2(target.shareTotal + diff);
    target.empProfit = round2(target.shareTotal * target.empRatio);
    target.erProfit = round2(target.shareTotal - target.empProfit);
  }

  const now = new Date().toISOString();
  const baseNote =
    String(input.note || '').trim().slice(0, 200) ||
    `PF profit/interest distribution (${method}) for ${input.monthKey}`;
  const insertStmt = db.prepare(
    `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
     VALUES (?, ?, ?, ?, 'profit', ?, ?, ?)`
  );

  let totalEmployeeProfit = 0;
  let totalEmployerProfit = 0;
  let distributedCount = 0;

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const a of allocations) {
      if (a.empProfit === 0 && a.erProfit === 0) continue;
      insertStmt.run(
        input.monthKey,
        a.employeeId,
        a.empProfit,
        a.erProfit,
        baseNote,
        String(input.recordedBy || ''),
        now
      );
      totalEmployeeProfit = round2(totalEmployeeProfit + a.empProfit);
      totalEmployerProfit = round2(totalEmployerProfit + a.erProfit);
      distributedCount += 1;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  if (distributedCount > 0) bumpDataRevision();
  return {
    distributedCount,
    totalDistributed: round2(totalEmployeeProfit + totalEmployerProfit),
    totalEmployeeProfit,
    totalEmployerProfit,
  };
}

export function recordPfWithdrawal(input: {
  monthKey: string;
  employeeId: string;
  employeeShare: number;
  employerShare: number;
  note?: string;
  recordedBy?: string;
}): PfLedgerEntry {
  const empW = round2(Number(input.employeeShare) || 0);
  const erW = round2(Number(input.employerShare) || 0);
  if (!Number.isFinite(empW) || !Number.isFinite(erW) || empW < 0 || erW < 0 || empW + erW <= 0) {
    throw new Error('Withdrawal amounts must be non-negative and total must be greater than zero.');
  }
  const now = new Date().toISOString();
  let insertedId = 0;
  db.exec('BEGIN IMMEDIATE;');
  try {
    const bal = getEmployeePfBalance(input.employeeId);
    if (empW > bal.employeeShare + 0.005 || erW > bal.employerShare + 0.005) {
      throw new Error(
        `Insufficient PF balance. Available — Employee: ${bal.employeeShare.toFixed(2)}, Employer: ${bal.employerShare.toFixed(2)}.`
      );
    }
    const info = db
      .prepare(
        `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
         VALUES (?, ?, ?, ?, 'withdrawal', ?, ?, ?)`
      )
      .run(
        input.monthKey,
        input.employeeId,
        empW > 0 ? -empW : 0,
        erW > 0 ? -erW : 0,
        String(input.note || '').trim().slice(0, 240) || `PF withdrawal (${input.monthKey})`,
        String(input.recordedBy || ''),
        now
      );
    insertedId = Number(info.lastInsertRowid);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(insertedId) as Record<string, unknown>;
  return mapPfLedgerRow(row);
}

// =========================================================================
// TDS CHALLANS / TREASURY DEPOSIT TRACKER
// =========================================================================

function mapTdsChallanRow(row: Record<string, unknown>): TdsChallan {
  return {
    id: Number(row.id),
    monthKey: String(row.monthKey || ''),
    challanNumber: String(row.challanNumber || ''),
    depositDate: String(row.depositDate || ''),
    bankName: String(row.bankName || ''),
    branchName: String(row.branchName || ''),
    amount: round2(Math.max(0, Number(row.amount) || 0)),
    employeeCount: Math.max(0, Math.floor(Number(row.employeeCount) || 0)),
    status: String(row.status) === 'pending' ? 'pending' : 'deposited',
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listTdsChallans(filter?: {monthKey?: string}): TdsChallan[] {
  if (filter?.monthKey) {
    const rows = db
      .prepare('SELECT * FROM tds_challans WHERE monthKey = ? ORDER BY monthKey DESC, id DESC')
      .all(filter.monthKey) as Record<string, unknown>[];
    return rows.map(mapTdsChallanRow);
  }
  const rows = db
    .prepare('SELECT * FROM tds_challans ORDER BY monthKey DESC, id DESC')
    .all() as Record<string, unknown>[];
  return rows.map(mapTdsChallanRow);
}

export function getTdsChallanById(id: number): TdsChallan | null {
  const row = db
    .prepare('SELECT * FROM tds_challans WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapTdsChallanRow(row) : null;
}

export function saveTdsChallan(input: {
  id?: number | null;
  monthKey: string;
  challanNumber?: string;
  depositDate?: string;
  bankName?: string;
  branchName?: string;
  amount: number;
  employeeCount?: number;
  status: TdsChallanStatus;
  note?: string;
  recordedBy?: string;
}): TdsChallan {
  const amt = round2(Number(input.amount));
  if (!Number.isFinite(amt) || amt < 0) {
    throw new Error('TDS challan amount must be a valid non-negative number.');
  }
  const empCount = Math.max(0, Math.floor(Number(input.employeeCount) || 0));
  const status: TdsChallanStatus = input.status === 'pending' ? 'pending' : 'deposited';
  const challanNumber = String(input.challanNumber || '').trim().slice(0, 80);
  const depositDate = String(input.depositDate || '').trim().slice(0, 20);
  const bankName = String(input.bankName || '').trim().slice(0, 120);
  const branchName = String(input.branchName || '').trim().slice(0, 120);
  const note = String(input.note || '').trim().slice(0, 240);
  const recordedBy = String(input.recordedBy || '').trim().slice(0, 80);
  const now = new Date().toISOString();

  if (input.id && Number.isInteger(input.id) && input.id > 0) {
    const existing = getTdsChallanById(input.id);
    if (!existing) {
      throw new Error('TDS challan record not found.');
    }
    db.prepare(
      `UPDATE tds_challans
       SET monthKey = ?, challanNumber = ?, depositDate = ?, bankName = ?, branchName = ?,
           amount = ?, employeeCount = ?, status = ?, note = ?, recordedBy = ?, updatedAt = ?
       WHERE id = ?`
    ).run(
      input.monthKey,
      challanNumber,
      depositDate,
      bankName,
      branchName,
      amt,
      empCount,
      status,
      note,
      recordedBy || existing.recordedBy,
      now,
      input.id
    );
    bumpDataRevision();
    return getTdsChallanById(input.id)!;
  }

  const info = db
    .prepare(
      `INSERT INTO tds_challans (
        monthKey, challanNumber, depositDate, bankName, branchName, amount, employeeCount, status, note, recordedBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.monthKey,
      challanNumber,
      depositDate,
      bankName,
      branchName,
      amt,
      empCount,
      status,
      note,
      recordedBy,
      now,
      now
    );
  bumpDataRevision();
  return getTdsChallanById(Number(info.lastInsertRowid))!;
}

export function deleteTdsChallan(id: number): boolean {
  const info = db.prepare('DELETE FROM tds_challans WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function getPfEntryById(id: number): PfLedgerEntry | null {
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapPfLedgerRow(row) : null;
}

export function deletePfEntry(id: number): boolean {
  const existing = db.prepare('SELECT source FROM pf_ledger WHERE id = ?').get(id) as {source?: string} | undefined;
  if (!existing) return false;
  if (existing.source === 'settlement') {
    throw new Error('Settlement PF payout entries cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM pf_ledger WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function applyMonthPfContributions(
  monthKey: string,
  actorUsername: string,
  allowedEmployeeIds?: Set<string> | null,
  options?: {useExistingTransaction?: boolean}
): {
  postedCount: number;
  totalEmployeeShare: number;
  totalEmployerShare: number;
} {
  const settings = getSettings();
  if (!settings.pfConfig?.enabled) {
    return {postedCount: 0, totalEmployeeShare: 0, totalEmployerShare: 0};
  }
  const activeEmployees = listEmployees().filter(
    (e) =>
      e.status === 'Active' &&
      e.isPfEnrolled !== false &&
      (!allowedEmployeeIds || allowedEmployeeIds.has(e.employeeId))
  );
  let postedCount = 0;
  let totalEmployeeShare = 0;
  let totalEmployerShare = 0;
  const useOuterTx = Boolean(options?.useExistingTransaction);
  if (!useOuterTx) db.exec('BEGIN IMMEDIATE;');
  try {
    const existingEmpIds = new Set(
      (
        db
          .prepare("SELECT employeeId FROM pf_ledger WHERE monthKey = ? AND source = 'payroll'")
          .all(monthKey) as Array<{employeeId: string}>
      ).map((r) => r.employeeId)
    );
    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
       VALUES (?, ?, ?, ?, 'payroll', ?, ?, ?)`
    );
    const proratePf = Boolean(settings.pfConfig.prorateByAttendance);
    let earnedRatioByEmp: Map<string, number> | null = null;
    if (proratePf) {
      earnedRatioByEmp = new Map();
      const cfgRow = db
        .prepare(
          'SELECT year, month, weeklyHolidays, payableDaysMode, customPayableDays FROM month_configs WHERE monthKey = ?'
        )
        .get(monthKey) as
        | {
            year: number;
            month: number;
            weeklyHolidays: string;
            payableDaysMode: string;
            customPayableDays: number;
          }
        | undefined;
      let year = Number(monthKey.slice(0, 4));
      let month = Number(monthKey.slice(5, 7));
      let weeklyHolidays: number[] = [5];
      let payableDaysMode: PayableDaysMode = 'fixed_30';
      let customPayableDays = 30;
      if (cfgRow) {
        year = Number(cfgRow.year);
        month = Number(cfgRow.month);
        try {
          const parsed = JSON.parse(cfgRow.weeklyHolidays);
          if (Array.isArray(parsed)) weeklyHolidays = parsed;
        } catch {
          weeklyHolidays = [5];
        }
        if (
          cfgRow.payableDaysMode === 'fixed_30' ||
          cfgRow.payableDaysMode === 'calendar_days' ||
          cfgRow.payableDaysMode === 'working_days' ||
          cfgRow.payableDaysMode === 'custom'
        ) {
          payableDaysMode = cfgRow.payableDaysMode;
        }
        customPayableDays = Number(cfgRow.customPayableDays) || 30;
      }
      const stats = getMonthCalendarStats(year, month, weeklyHolidays, payableDaysMode, customPayableDays);
      const attRows = db
        .prepare('SELECT employeeId, day, status FROM attendance WHERE monthKey = ?')
        .all(monthKey) as Array<{employeeId: string; day: number; status: string}>;
      const attMapByEmp = new Map<string, Map<number, string>>();
      for (const ar of attRows) {
        let dayMap = attMapByEmp.get(ar.employeeId);
        if (!dayMap) {
          dayMap = new Map();
          attMapByEmp.set(ar.employeeId, dayMap);
        }
        dayMap.set(Number(ar.day), String(ar.status || ''));
      }
      for (const emp of activeEmployees) {
        const dayMap = attMapByEmp.get(emp.employeeId);
        let joinBeforeDay = 0;
        const joinMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(emp.joiningDate || '').trim());
        if (joinMatch) {
          const jYear = Number(joinMatch[1]);
          const jMonth = Number(joinMatch[2]);
          const jDay = Number(joinMatch[3]);
          const currentMonthVal = year * 12 + month;
          const joinMonthVal = jYear * 12 + jMonth;
          if (joinMonthVal > currentMonthVal) {
            joinBeforeDay = stats.totalCalendarDays + 1;
          } else if (joinMonthVal === currentMonthVal && jDay > 1) {
            joinBeforeDay = Math.min(stats.totalCalendarDays + 1, jDay);
          }
        }
        let preJoiningDays = 0;
        let absentDays = 0;
        let halfDays = 0;
        for (let d = 1; d <= stats.totalCalendarDays; d++) {
          const st = dayMap?.get(d);
          if (!st && d < joinBeforeDay) {
            preJoiningDays++;
            continue;
          }
          if (st === 'A') absentDays++;
          else if (st === 'H') halfDays++;
        }
        const effectiveAbsentDays = round2(absentDays + halfDays * 0.5);
        const unpaidDaysTotal =
          preJoiningDays >= stats.totalCalendarDays
            ? stats.payableDaysUsed
            : round2(effectiveAbsentDays + preJoiningDays);
        const ratio =
          stats.payableDaysUsed > 0
            ? Math.max(0, Math.min(1, (stats.payableDaysUsed - unpaidDaysTotal) / stats.payableDaysUsed))
            : 1;
        earnedRatioByEmp.set(emp.employeeId, ratio);
      }
    }
    for (const emp of activeEmployees) {
      if (existingEmpIds.has(emp.employeeId)) continue;
      const gross = calculateGrossSalary(emp);
      const earnedRatio = earnedRatioByEmp ? (earnedRatioByEmp.get(emp.employeeId) ?? 1) : 1;
      const {employeeShare, employerShare} = computeMonthlyPfContribution(
        emp,
        settings.pfConfig,
        gross,
        {earnedRatio}
      );
      if (employeeShare <= 0 && employerShare <= 0) continue;
      insertStmt.run(
        monthKey,
        emp.employeeId,
        employeeShare,
        employerShare,
        `Auto PF posting for ${monthKey}`,
        actorUsername || 'system',
        now
      );
      postedCount++;
      totalEmployeeShare = round2(totalEmployeeShare + employeeShare);
      totalEmployerShare = round2(totalEmployerShare + employerShare);
    }
    if (!useOuterTx) db.exec('COMMIT;');
  } catch (err) {
    if (!useOuterTx) db.exec('ROLLBACK;');
    throw err;
  }
  if (!useOuterTx && postedCount > 0) bumpDataRevision();
  return {postedCount, totalEmployeeShare, totalEmployerShare};
}

/**
 * Reverses only auto-posted payroll ledger entries when a locked month is unlocked.
 * Preserves manual monthly_adjustments and salary_disbursements.
 */
export function reverseMonthAutoPostedLedgersTx(monthKey: string): {
  reversedPfCount: number;
  reversedEmiCount: number;
  reversedArrearCount: number;
} {
  const pfInfo = db
    .prepare("DELETE FROM pf_ledger WHERE monthKey = ? AND source = 'payroll'")
    .run(monthKey);
  const reversedPfCount = Number(pfInfo.changes) || 0;

  const arrearInfo = db
    .prepare("UPDATE salary_arrears SET status = 'pending' WHERE targetMonthKey = ? AND status = 'posted'")
    .run(monthKey);
  const reversedArrearCount = Number(arrearInfo.changes) || 0;

  const affectedLoans = db
    .prepare("SELECT DISTINCT loanId FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'")
    .all(monthKey) as Array<{loanId: number}>;
  const emiInfo = db
    .prepare("DELETE FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'")
    .run(monthKey);
  const reversedEmiCount = Number(emiInfo.changes) || 0;
  for (const row of affectedLoans) {
    recalculateLoanPaidAmountTx(row.loanId);
  }

  return {reversedPfCount, reversedEmiCount, reversedArrearCount};
}

export function rollbackMonthPayrollAdjustmentsTx(monthKey: string): void {
  db.prepare('DELETE FROM monthly_adjustments WHERE monthKey = ?').run(monthKey);
  db.prepare('DELETE FROM salary_disbursements WHERE monthKey = ?').run(monthKey);
  reverseMonthAutoPostedLedgersTx(monthKey);
}
