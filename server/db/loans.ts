import {
  computeLoanDeductionForMonth,
  round2,
  type EmployeeLoan,
  type LoanRepayment,
  type LoanRepaymentSource,
  type LoanStatus,
  type LoanType,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';

function mapLoanRepaymentRow(row: Record<string, unknown>): LoanRepayment {
  return {
    id: Number(row.id),
    loanId: Number(row.loanId),
    employeeId: String(row.employeeId || ''),
    monthKey: String(row.monthKey || ''),
    amount: round2(Number(row.amount) || 0),
    source: row.source === 'manual' ? 'manual' : 'payroll',
    paymentMethod: String(row.paymentMethod || ''),
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

function mapLoanRow(
  row: Record<string, unknown>,
  repayments: LoanRepayment[] = [],
  monthKey?: string
): EmployeeLoan {
  const principalAmount = round2(Number(row.principalAmount) || 0);
  const monthlyInstallment = round2(Number(row.monthlyInstallment) || 0);
  const paidAmount = round2(Number(row.paidAmount) || 0);
  const remainingBalance = round2(Math.max(0, principalAmount - paidAmount));
  const loanType: LoanType = row.loanType === 'loan' ? 'loan' : 'advance';
  const rawStatus = String(row.status || 'active');
  const status: LoanStatus =
    rawStatus === 'paused' || rawStatus === 'paid' || rawStatus === 'cancelled'
      ? rawStatus
      : 'active';

  const base: EmployeeLoan = {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    designation: row.designation ? String(row.designation) : undefined,
    loanType,
    principalAmount,
    monthlyInstallment,
    totalInstallments: Math.max(1, Number(row.totalInstallments) || 1),
    paidAmount,
    remainingBalance,
    startMonthKey: String(row.startMonthKey || ''),
    reason: String(row.reason || ''),
    status,
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
    repayments,
  };

  if (monthKey) {
    const calc = computeLoanDeductionForMonth(base, monthKey, repayments);
    base.scheduledForMonth = calc.amount;
    base.postedForMonth = calc.posted ? calc.amount : 0;
  }

  return base;
}

export function listLoans(options?: {
  monthKey?: string;
  includeRepayments?: boolean;
}): EmployeeLoan[] {
  const includeRepayments = options?.includeRepayments !== false;
  const rows = db
    .prepare(
      `SELECT l.id, l.employeeId, l.loanType, l.principalAmount, l.monthlyInstallment,
              l.totalInstallments, l.paidAmount, l.startMonthKey, l.reason, l.status,
              l.createdBy, l.createdAt, l.updatedAt,
              e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM employee_loans l
       LEFT JOIN employees e ON e.employeeId = l.employeeId
       ORDER BY
         CASE l.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'paid' THEN 2 ELSE 3 END,
         l.id DESC`
    )
    .all() as Record<string, unknown>[];

  const repaymentsByLoan = new Map<number, LoanRepayment[]>();
  if (includeRepayments || options?.monthKey) {
    const repRows = db
      .prepare(
        `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
         FROM loan_repayments
         ORDER BY monthKey DESC, id DESC`
      )
      .all() as Record<string, unknown>[];
    for (const rr of repRows) {
      const mapped = mapLoanRepaymentRow(rr);
      const list = repaymentsByLoan.get(mapped.loanId);
      if (list) list.push(mapped);
      else repaymentsByLoan.set(mapped.loanId, [mapped]);
    }
  }

  return rows.map((row) => {
    const id = Number(row.id);
    const reps = repaymentsByLoan.get(id) || [];
    return mapLoanRow(row, includeRepayments ? reps : [], options?.monthKey);
  });
}

export function getLoanById(id: number, monthKey?: string): EmployeeLoan | null {
  const row = db
    .prepare(
      `SELECT l.id, l.employeeId, l.loanType, l.principalAmount, l.monthlyInstallment,
              l.totalInstallments, l.paidAmount, l.startMonthKey, l.reason, l.status,
              l.createdBy, l.createdAt, l.updatedAt,
              e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM employee_loans l
       LEFT JOIN employees e ON e.employeeId = l.employeeId
       WHERE l.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;

  const repRows = db
    .prepare(
      `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
       FROM loan_repayments
       WHERE loanId = ?
       ORDER BY monthKey DESC, id DESC`
    )
    .all(id) as Record<string, unknown>[];
  return mapLoanRow(row, repRows.map(mapLoanRepaymentRow), monthKey);
}

export function getMonthLoanDeductionsMap(monthKey: string): Map<string, number> {
  const map = new Map<string, number>();
  const loans = db
    .prepare(
      `SELECT id, employeeId, principalAmount, monthlyInstallment, paidAmount, startMonthKey, status
       FROM employee_loans`
    )
    .all() as Record<string, unknown>[];

  const repRows = db
    .prepare(
      `SELECT loanId, monthKey, amount, source
       FROM loan_repayments
       WHERE monthKey = ? AND source = 'payroll'`
    )
    .all(monthKey) as Record<string, unknown>[];

  const postedByLoan = new Map<number, Pick<LoanRepayment, 'monthKey' | 'amount' | 'source'>[]>();
  for (const r of repRows) {
    const loanId = Number(r.loanId);
    const entry = {
      monthKey: String(r.monthKey || ''),
      amount: round2(Number(r.amount) || 0),
      source: 'payroll' as LoanRepaymentSource,
    };
    const list = postedByLoan.get(loanId);
    if (list) list.push(entry);
    else postedByLoan.set(loanId, [entry]);
  }

  for (const l of loans) {
    const id = Number(l.id);
    const empId = String(l.employeeId || '');
    const calc = computeLoanDeductionForMonth(
      {
        principalAmount: Number(l.principalAmount) || 0,
        monthlyInstallment: Number(l.monthlyInstallment) || 0,
        paidAmount: Number(l.paidAmount) || 0,
        startMonthKey: String(l.startMonthKey || ''),
        status: (String(l.status || 'active') as LoanStatus),
      },
      monthKey,
      postedByLoan.get(id) || []
    );
    if (calc.amount > 0) {
      map.set(empId, round2((map.get(empId) || 0) + calc.amount));
    }
  }
  return map;
}

export function createLoan(input: {
  employeeId: string;
  loanType: LoanType;
  principalAmount: number;
  monthlyInstallment: number;
  startMonthKey: string;
  reason?: string;
  createdBy?: string;
}): EmployeeLoan {
  const now = new Date().toISOString();
  const principal = round2(input.principalAmount);
  const installment = round2(Math.min(input.monthlyInstallment, principal));
  const totalInstallments = Math.max(1, Math.ceil(principal / Math.max(0.01, installment)));
  const reason = String(input.reason || '').trim().slice(0, 300);

  const info = db
    .prepare(
      `INSERT INTO employee_loans (
        employeeId, loanType, principalAmount, monthlyInstallment, totalInstallments,
        paidAmount, startMonthKey, reason, status, createdBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.loanType,
      principal,
      installment,
      totalInstallments,
      input.startMonthKey,
      reason,
      String(input.createdBy || ''),
      now,
      now
    );

  bumpDataRevision();
  const created = getLoanById(Number(info.lastInsertRowid), input.startMonthKey);
  if (!created) {
    throw new Error('Failed to load newly created loan.');
  }
  return created;
}

export function updateLoan(
  id: number,
  input: {
    monthlyInstallment?: number;
    startMonthKey?: string;
    reason?: string;
    status?: LoanStatus;
  }
): EmployeeLoan | null {
  const existing = getLoanById(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextInstallment =
    input.monthlyInstallment !== undefined
      ? round2(Math.min(Math.max(1, input.monthlyInstallment), existing.principalAmount))
      : existing.monthlyInstallment;
  const totalInstallments = Math.max(
    1,
    Math.ceil(existing.principalAmount / Math.max(0.01, nextInstallment))
  );
  const nextStartMonthKey = input.startMonthKey ?? existing.startMonthKey;
  const nextReason =
    input.reason !== undefined ? String(input.reason).trim().slice(0, 300) : existing.reason;

  let nextStatus: LoanStatus = input.status ?? existing.status;
  if (existing.paidAmount >= existing.principalAmount - 0.005) {
    nextStatus = 'paid';
  }

  db.prepare(
    `UPDATE employee_loans
     SET monthlyInstallment = ?, totalInstallments = ?, startMonthKey = ?, reason = ?, status = ?, updatedAt = ?
     WHERE id = ?`
  ).run(nextInstallment, totalInstallments, nextStartMonthKey, nextReason, nextStatus, now, id);

  bumpDataRevision();
  return getLoanById(id, nextStartMonthKey);
}

export function recalculateLoanPaidAmountTx(loanId: number): {paidAmount: number; status: LoanStatus} {
  const loanRow = db
    .prepare('SELECT principalAmount, status FROM employee_loans WHERE id = ?')
    .get(loanId) as {principalAmount: number; status: string} | undefined;
  if (!loanRow) throw new Error('Loan not found.');

  const sumRow = db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS totalPaid FROM loan_repayments WHERE loanId = ?')
    .get(loanId) as {totalPaid: number};
  const paidAmount = round2(Math.min(Number(loanRow.principalAmount), Number(sumRow.totalPaid) || 0));
  const currentStatus = loanRow.status as LoanStatus;
  let nextStatus: LoanStatus = currentStatus;
  if (paidAmount >= Number(loanRow.principalAmount) - 0.005) {
    nextStatus = 'paid';
  } else if (currentStatus === 'paid') {
    nextStatus = 'active';
  }

  db.prepare(
    'UPDATE employee_loans SET paidAmount = ?, status = ?, updatedAt = ? WHERE id = ?'
  ).run(paidAmount, nextStatus, new Date().toISOString(), loanId);

  return {paidAmount, status: nextStatus};
}

export function recordLoanRepayment(input: {
  loanId: number;
  monthKey: string;
  amount: number;
  source: LoanRepaymentSource;
  paymentMethod?: string;
  note?: string;
  recordedBy?: string;
}): {loan: EmployeeLoan; repayment: LoanRepayment} {
  const now = new Date().toISOString();
  let insertedId = 0;

  db.exec('BEGIN');
  try {
    const loan = db
      .prepare('SELECT id, employeeId, principalAmount, paidAmount, status FROM employee_loans WHERE id = ?')
      .get(input.loanId) as
      | {id: number; employeeId: string; principalAmount: number; paidAmount: number; status: string}
      | undefined;
    if (!loan) {
      throw new Error('Loan record not found.');
    }
    if (loan.status === 'cancelled') {
      throw new Error('Cannot record repayment on a cancelled loan.');
    }
    const remaining = round2(Math.max(0, Number(loan.principalAmount) - Number(loan.paidAmount)));
    const amount = round2(input.amount);
    if (amount <= 0) {
      throw new Error('Repayment amount must be greater than zero.');
    }
    if (amount > remaining + 0.01) {
      throw new Error(`Repayment amount exceeds remaining balance (${remaining}).`);
    }

    const cappedAmount = round2(Math.min(amount, remaining));
    const info = db
      .prepare(
        `INSERT INTO loan_repayments (
          loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        loan.id,
        loan.employeeId,
        input.monthKey,
        cappedAmount,
        input.source,
        String(input.paymentMethod || '').trim().slice(0, 80),
        String(input.note || '').trim().slice(0, 240),
        String(input.recordedBy || ''),
        now
      );
    insertedId = Number(info.lastInsertRowid);
    recalculateLoanPaidAmountTx(loan.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updatedLoan = getLoanById(input.loanId, input.monthKey);
  const repRow = db
    .prepare(
      `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
       FROM loan_repayments WHERE id = ?`
    )
    .get(insertedId) as Record<string, unknown>;
  if (!updatedLoan || !repRow) {
    throw new Error('Failed to load recorded repayment.');
  }
  return {loan: updatedLoan, repayment: mapLoanRepaymentRow(repRow)};
}

export function deleteLoanRepayment(loanId: number, repaymentId: number): EmployeeLoan | null {
  let deleted = false;
  db.exec('BEGIN');
  try {
    const info = db
      .prepare('DELETE FROM loan_repayments WHERE id = ? AND loanId = ?')
      .run(repaymentId, loanId);
    if (info.changes > 0) {
      deleted = true;
      recalculateLoanPaidAmountTx(loanId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (!deleted) return null;
  bumpDataRevision();
  return getLoanById(loanId);
}

export function applyMonthLoanEmis(
  monthKey: string,
  recordedBy: string,
  allowedEmployeeIds?: Set<string> | null,
  options?: {useExistingTransaction?: boolean}
): {postedCount: number; totalAmount: number; skippedCount: number} {
  const loans = listLoans({monthKey, includeRepayments: true});
  let postedCount = 0;
  let totalAmount = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();
  const useOuterTx = Boolean(options?.useExistingTransaction);

  if (!useOuterTx) db.exec('BEGIN');
  try {
    for (const loan of loans) {
      if (allowedEmployeeIds && !allowedEmployeeIds.has(loan.employeeId)) continue;
      if (loan.status !== 'active') continue;
      const calc = computeLoanDeductionForMonth(loan, monthKey, loan.repayments || []);
      if (calc.posted) {
        skippedCount++;
        continue;
      }
      if (calc.amount <= 0) continue;

      db.prepare(
        `INSERT INTO loan_repayments (
          loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, 'payroll', 'Salary Deduction', ?, ?, ?)`
      ).run(
        loan.id,
        loan.employeeId,
        monthKey,
        calc.amount,
        `Monthly EMI (${monthKey})`,
        recordedBy,
        now
      );
      recalculateLoanPaidAmountTx(loan.id);
      postedCount++;
      totalAmount = round2(totalAmount + calc.amount);
    }
    if (!useOuterTx) db.exec('COMMIT');
  } catch (err) {
    if (!useOuterTx) db.exec('ROLLBACK');
    throw err;
  }

  if (postedCount > 0) {
    bumpDataRevision();
  }
  return {postedCount, totalAmount, skippedCount};
}

// ===== Leave Management Helpers =====
