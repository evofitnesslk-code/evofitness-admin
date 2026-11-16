export interface ExpenseCategory {
  id: string;
  name: string;
  account_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  voucher_no: string;
  expense_date: string;
  category_id: string;
  description: string;
  payee: string | null;
  supplier_id: string | null;
  cash_amount: number;
  bank_amount: number;
  other_amount: number;
  payable_amount: number;
  due_date: string | null;
  total: number;
  remarks: string | null;
  recorded_by: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
  created_at: string;
  expense_categories: { name: string } | null;
}

export interface RecordExpenseInput {
  expense_date: string;
  category_id: string;
  description: string;
  payee: string;
  cash: number;
  bank: number;
  other: number;
  /** Part bought on supplier credit (admin only). Needs supplier_id. */
  payable?: number;
  supplier_id?: string | null;
  due_date?: string | null;
  remarks: string;
  request_key: string;
}
