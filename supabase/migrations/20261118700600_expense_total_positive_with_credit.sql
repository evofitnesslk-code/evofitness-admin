-- NOT YET APPLIED (needs approval: it drops a constraint).
-- expenses_total_positive currently requires cash + bank + other > 0, which makes a
-- fully on-credit expense impossible. Include the credit part.
alter table public.expenses drop constraint expenses_total_positive;
alter table public.expenses add constraint expenses_total_positive
  check (cash_amount + bank_amount + other_amount + payable_amount > 0);
