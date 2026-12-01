# Genie guest deletion — production record

- Applied to the production project on 2026-12-01 as migration `20261201035229 genie_guest_deletion`
  (file: `supabase/migrations/20261201035229_genie_guest_deletion.sql`, sha256 `decb5d70a2ae648f569d429ef6e67bd88be3bb9b9db10b5224ec769ef4ce93fd`), owner-approved.
- Verified before applying with this exact file in the disposable local Supabase E2E (`.github/workflows/genie-deletion-e2e.yml`).
- Checked after applying: 5 guard triggers, 2 existing Genie users backfilled as members, cron job
  `genie-process-deletion-requests` (*/5), authenticated can call the two public wrappers, anon cannot,
  nobody can call `genie_ops.complete_deletion` through the API. Advisors: only the expected
  "anonymous access policies" WARN for `genie_ops.members` / `genie_ops.requests` (self-only rows, same as `vs_polls`).
- Rollback: `rollback.sql` (unschedules the job, drops triggers/wrappers, drops `genie_ops`; pending requests are lost).
- The app uses it only in builds with `VITE_GENIE_GUEST_DELETION=on`.
