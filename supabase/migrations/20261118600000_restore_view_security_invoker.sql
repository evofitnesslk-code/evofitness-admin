-- `create or replace view` without a WITH clause resets view options, so the
-- three views redefined for vendor orders lost security_invoker and started
-- bypassing RLS. Restore it so they run with the caller's permissions again.
alter view public.v_pending_payments set (security_invoker = on);
alter view public.v_membership_status_summary set (security_invoker = on);
alter view public.v_trainer_commission_lines set (security_invoker = on);
