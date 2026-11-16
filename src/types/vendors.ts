export interface Vendor {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  commission_rate: number;
  payout_cycle: string;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Row of the vendor_balances() function. */
export interface VendorBalance {
  vendor_id: string;
  vendor_name: string;
  commission_rate: number;
  is_active: boolean;
  orders: number;
  sold: number;
  commission: number;
  net_owed: number;
  paid_out: number;
  outstanding: number;
}

/** Row of the vendor_orders() function. */
export interface VendorOrder {
  membership_id: string;
  invoice_number: string;
  member_name: string;
  plan_name: string;
  sale_date: string;
  start_date: string;
  status: string;
  total_due: number;
  commission_rate: number | null;
  commission: number | null;
  net_amount: number | null;
  payout_id: string | null;
  payout_no: string | null;
  payout_date: string | null;
}

export interface VendorPayout {
  id: string;
  payout_no: string;
  vendor_id: string;
  payout_date: string;
  period_from: string | null;
  period_to: string | null;
  amount_received: number;
  payment_method: 'cash' | 'bank';
  adjustment: number;
  notes: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  orders?: number;
}
