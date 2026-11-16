export type AssetPaymentSource = 'cash' | 'bank' | 'other' | 'opening' | 'payable';
export type AssetStatus = 'active' | 'disposed';
export type AssetDisposalMethod = 'cash' | 'bank' | 'other';

export interface AssetCategory {
  id: string;
  name: string;
  default_useful_life_months: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** One row of the `asset_register()` function. Money values arrive as numbers. */
export interface AssetRow {
  id: string;
  asset_code: string;
  name: string;
  category_id: string;
  category_name: string;
  description: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  invoice_grn_no: string | null;
  serial_no: string | null;
  location: string | null;
  purchase_date: string;
  quantity: number;
  cost: number;
  residual_value: number;
  useful_life_months: number;
  depreciation_start: string;
  payment_source: AssetPaymentSource;
  status: AssetStatus;
  disposed_on: string | null;
  disposal_proceeds: number | null;
  disposal_method: AssetDisposalMethod | null;
  disposal_reason: string | null;
  accumulated_depreciation: number;
  net_book_value: number;
  monthly_charge: number;
  months_posted: number;
  months_remaining: number;
  pending_months: number;
}

export interface AssetScheduleRow {
  period: string;
  amount: number;
  is_posted: boolean;
  accumulated: number;
  book_value: number;
}

export interface AssetSupplierOption {
  id: string;
  name: string;
}

export interface RegisterAssetInput {
  name: string;
  category_id: string;
  cost: number;
  purchase_date: string;
  payment_source: AssetPaymentSource;
  useful_life_months: number;
  residual_value: number;
  quantity: number;
  description?: string;
  supplier_id?: string | null;
  invoice_grn_no?: string;
  serial_no?: string;
  location?: string;
  /** Only used when payment_source is 'payable' (bought on supplier credit). */
  due_date?: string | null;
  request_key: string;
}

export interface UpdateAssetInput {
  asset_id: string;
  name: string;
  category_id: string;
  description: string;
  supplier_id: string | null;
  invoice_grn_no: string;
  serial_no: string;
  location: string;
  cost: number;
  residual_value: number;
  useful_life_months: number;
  depreciation_start: string;
}

export interface DisposeAssetInput {
  asset_id: string;
  disposed_on: string;
  proceeds: number;
  method: AssetDisposalMethod | null;
  reason: string;
}

export type ActionResult<T = unknown> = { error: string } | { error?: undefined; data: T };
