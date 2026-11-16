-- Pause the daily expiry-reminder job while the accounting/ERP work is in
-- progress, so no customer emails go out during data and schema changes.
-- Re-enable with:  select cron.alter_job(jobid, active := true) from cron.job
--                  where jobname = 'expiry-reminders-daily';
select cron.alter_job(jobid, active := false)
from cron.job
where jobname = 'expiry-reminders-daily';
