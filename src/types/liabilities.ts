export type BillSource = 'stock_purchase' | 'expense' | 'asset' | 'manual';
export type BillStatus = 'unpaid' | 'part_paid' | 'paid' | 'void';
export type SettleMethod = 'cash' | 'bank';
export type LoanReceivedInto = 'cash' | 'bank' | 'opening';
export type LoanStatus = 'active' | 'settled';

/** One row of the `v_supplier_bills` view. Money values arrive as numbers. */
export interface SupplierBill {
  id: string;
  bill_no: string;
  supplier_id: string;
  supplier_name: string;
  bill_date: string;
  due_date: string | null;
  source_type: BillSource;
  source_id: string | null;
  category_id: string | null;
  reference: string | null;
  description: string;
  amount: number;
  paid: number;
  balance: number;
  status: BillStatus;
  days_overdue: number | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

export interface BillPayment {
  id: string;
  bill_id: string;
  amount: number;
  payment_method: SettleMethod;
  paid_on: string;
  notes: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

/** One row of the `v_loans` view. */
export interface Loan {
  id: string;
  loan_no: string;
  lender: string;
  description: string | null;
  principal: number;
  start_date: string;
  interest_rate: number | null;
  term_months: number | null;
  received_into: LoanReceivedInto;
  status: LoanStatus;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  principal_repaid: number;
  interest_paid: number;
  outstanding: number;
}

export interface LoanRepayment {
  id: string;
  loan_id: string;
  paid_on: string;
  principal_amount: number;
  interest_amount: number;
  payment_method: SettleMethod;
  notes: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

export interface LiabilityOption {
  id: string;
  name: string;
}

export interface CreateBillInput {
  supplier_id: string;
  category_id: string;
  bill_date: string;
  due_date: string;
  reference: string;
  description: string;
  amount: number;
  request_key: string;
}

export interface PayBillInput {
  bill_id: string;
  amount: number;
  method: SettleMethod;
  paid_on: string;
  notes: string;
  request_key: string;
}

export interface CreateLoanInput {
  lender: string;
  description: string;
  principal: number;
  start_date: string;
  interest_rate: number | null;
  term_months: number | null;
  received_into: LoanReceivedInto;
  request_key: string;
}

export interface RepaymentInput {
  loan_id: string;
  paid_on: string;
  principal: number;
  interest: number;
  method: SettleMethod;
  notes: string;
  request_key: string;
}

export type ActionResult<T = unknown> = { error: string } | { error?: undefined; data: T };
