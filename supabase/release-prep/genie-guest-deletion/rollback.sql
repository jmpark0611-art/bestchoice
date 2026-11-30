-- Rollback for the Genie guest deletion migration. Run only after checking genie_ops.requests:
-- received requests are lost by this rollback (handle them first). Does not restore deleted Genie data.
select cron.unschedule('genie-process-deletion-requests');
drop trigger if exists genie_guard_write on public.vs_polls;
drop trigger if exists genie_guard_write on public.vs_votes;
drop trigger if exists genie_guard_write on genie_reporting_private.result_reports;
drop trigger if exists genie_guard_write on genie_question_safety_private.question_reports;
drop trigger if exists genie_guard_write on genie_question_safety_private.author_blocks;
drop function if exists public.genie_request_deletion();
drop function if exists public.genie_get_deletion_receipt(uuid);
drop schema if exists genie_ops cascade;
