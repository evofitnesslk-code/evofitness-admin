# Accounting conventions

How money events reach the books. Read this before touching anything that
records or reports money.

## The ledger

| Object | Purpose |
| :--- | :--- |
| `accounts` | Chart of accounts. `system_key` is the stable handle for accounts the system posts to. |
| `journal_entries` / `journal_lines` | Double-entry ledger. Immutable; admin read-only through RLS; no write policies. |
| `v_ledger_lines` | One row per line joined to its entry and account (admin only). |
| `account_balances(p_from, p_to)` | Debit/credit totals and signed balance per account (admin only). |
| `app_settings` | Key/value settings (`vat`, `books`). Readable by signed-in users, writable by admins. |

Defined in `supabase/migrations/20261118000100_accounting_foundation.sql`.

### Posting

Nothing inserts into the journal tables directly. A module posts from its own
`SECURITY DEFINER` function or trigger function by calling:

```sql
perform public.post_journal(
  p_date        => <business date>,
  p_memo        => 'Expense EX0007 - Electricity',
  p_source_type => 'expense',
  p_source_id   => <row id>,
  p_source_key  => 'expense:' || <row id>,
  p_lines       => jsonb_build_array(
    jsonb_build_object('account_id', v_category_account, 'debit', 12500),
    jsonb_build_object('account', 'cash', 'credit', 12500)
  )
);
```

- A line names its account by `account` (a `system_key`) or `account_id`.
- Debits must equal credits; zero lines are skipped; an all-zero entry returns `null`.
- `p_source_key` makes the call idempotent: the same key returns the existing entry.
- To undo an entry call `public.post_journal_reversal(entry_id, date, memo)`. It is
  idempotent per entry. Never update or delete journal rows.
- When a source row changes after posting, reverse the old entry and post a new
  one with a versioned key (`payment:<id>:v2`), or post an adjusting entry for
  the difference. Pick one approach per module and keep it consistent.
- `public.payment_account(method)` maps `cash` to Cash in Hand, `bank` and `card`
  to Bank Account, and `other` to Other Funds.
- Business dates use Sri Lanka time: `(ts at time zone 'Asia/Colombo')::date`.
- `post_journal` and `post_journal_reversal` are revoked from API roles. Trigger
  functions that call them must be `security definer` with `set search_path = public`.

### System accounts

| Key | Account | Key | Account |
| :--- | :--- | :--- | :--- |
| `cash` | 1000 Cash in Hand | `owner_capital` | 3000 Owner's Capital |
| `bank` | 1010 Bank Account | `opening_equity` | 3100 Opening Balance Equity |
| `other_funds` | 1020 Other Funds | `owner_drawings` | 3200 Owner's Drawings |
| `members_receivable` | 1100 Members Receivable | `membership_income` | 4000 Membership Income |
| `vendor_receivable` | 1110 Vendor App Receivable | `pt_income` | 4010 Personal Training Income |
| `inventory` | 1200 Shop Inventory | `shop_income` | 4020 Shop Sales |
| `vat_receivable` | 1300 VAT Receivable | `other_income` | 4900 Other Income |
| `fixed_assets` | 1500 Fixed Assets | `cogs` | 5000 Cost of Goods Sold |
| `accumulated_depreciation` | 1590 Accumulated Depreciation | `vendor_commission` | 5100 Vendor App Commission |
| `accounts_payable` | 2000 Accounts Payable | `trainer_commission` | 5200 Trainer Commissions |
| `vat_payable` | 2100 VAT Payable | `depreciation_expense` | 5300 Depreciation Expense |
| `loans_payable` | 2500 Loans Payable | `asset_disposal` | 5310 Loss on Asset Disposal |
| | | `general_expenses` | 5900 General Expenses |

Custom accounts are created with `public.create_account(type, name, code, description)`.

## Posting recipes

Income is recognised in full on the sale date. Unpaid balances sit in a
receivable until collected.

| Event | Source type / key | Debit | Credit |
| :--- | :--- | :--- | :--- |
| Membership sold directly | `membership_sale` / `membership_sale:<id>` | `members_receivable` total due | `membership_income` net plan, `pt_income` net PT |
| Membership sold through a vendor app | same | `vendor_receivable` (total due - commission), `vendor_commission` | `membership_income`, `pt_income` |
| Member payment | `payment` / `payment:<id>` | payment account | `members_receivable` |
| Membership cancelled | `membership_cancel` | `membership_income` (refund + unpaid balance) | payment account (refund), `members_receivable` (unpaid balance) |
| Vendor payout received | `vendor_payout` | payment account | `vendor_receivable` |
| Shop sale | `shop_sale` | payment account; `cogs` | `shop_income`; `inventory` |
| Stock purchase | `stock_purchase` | `inventory` | payment account, or `accounts_payable` when bought on credit |
| Trainer payout | `trainer_payout` | `trainer_commission` | payment account |
| Expense | `expense` | the category's expense account | `cash` / `bank` / `other_funds` per split |
| Asset bought | `asset_purchase` | `fixed_assets` | payment account (or `opening_equity` for assets owned before the books opened) |
| Monthly depreciation | `depreciation` / `depreciation:<asset id>:<YYYY-MM>` | `depreciation_expense` | `accumulated_depreciation` |
| Asset disposed | `asset_disposal` | payment account (proceeds), `accumulated_depreciation`, `asset_disposal` (loss) | `fixed_assets` (cost) |
| Opening balances | `opening_balance` | each account's opening amount | `opening_equity` (balancing) |

Net PT fee is `round(trainer_fee * total_due / subtotal, 2)` (the trainer's share
of any discount removed); net plan is `total_due` minus net PT. This matches
`v_trainer_commission_lines`.

## Access

- The accounting area is admin-only: assets, vendors, liabilities, journal,
  financial reports. Staff may enter and view expenses only.
- RLS is the boundary. Every new table has RLS enabled with explicit policies;
  writes that must also post to the ledger go through `SECURITY DEFINER`
  functions that check `public.is_admin()` (or the staff rule) themselves.
- New functions: `set search_path = public`, `revoke all ... from public, anon`,
  then grant `authenticated` only where the UI calls them.
- Sensitive actions write an `audit_log` row.

## Email

All outbound email goes through `getResendClient()` in `src/lib/email/resend.ts`,
which sends nothing unless `EMAIL_SENDING_ENABLED=true`. The daily
`expiry-reminders-daily` cron job is paused (see
`20261118000000_pause_expiry_reminders.sql`). Set the variable and re-enable the
job when the accounting work goes live.

## Shared front-end pieces

| Need | Use |
| :--- | :--- |
| Navigation entries | `src/lib/navigation.ts` (sidebar, mobile tab bar and `/more` read from it) |
| Excel / PDF download | `ExportMenu` in `src/components/shared/export-menu.tsx` (`src/lib/export.ts`) |
| From/to date filter | `DateRangeFilter` in `src/components/shared/date-range-filter.tsx` |
| Money / date formatting | `formatLKR`, `formatDate` in `src/lib/utils.ts` |
| Accounting types | `Account`, `JournalEntry`, `LedgerLine`, `AccountBalance` in `src/types/database.ts` |
