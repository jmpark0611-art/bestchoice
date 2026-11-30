// Disposable local Supabase E2E for Genie guest deletion + sharing.
// Real local GoTrue (anonymous sessions), real PostgREST RPCs, real Postgres worker transaction.
// Env: GENIE_E2E_API_URL, GENIE_E2E_ANON_KEY, GENIE_E2E_DB_URL (local stack only), GENIE_E2E_OUT.
// Never prints keys or tokens. Poll creation stands in for vs-decide (service save) via SQL; no model call.
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const API = process.env.GENIE_E2E_API_URL;
const ANON = process.env.GENIE_E2E_ANON_KEY;
const DB = process.env.GENIE_E2E_DB_URL;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(API ?? '') || !/@127\.0\.0\.1:\d+\//.test(DB ?? '') || !ANON) {
  console.error('LOCAL_STACK_ONLY'); process.exit(2);
}

const checks = [];
const check = (name, ok, detail) => { checks.push({ name, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) }); };
const errCode = (e) => (e && (e.message || e.code)) ? String(e.message || e.code).slice(0, 80) : null;

async function guest() {
  const c = createClient(API, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInAnonymously();
  if (error) throw new Error('ANON_SIGNIN_FAILED ' + error.message);
  return { c, id: data.user.id, token: data.session.access_token };
}
const rpc = (g, fn, args = {}, schema) => (schema ? g.c.schema(schema) : g.c).rpc(fn, args);
const db = new pg.Client({ connectionString: DB });
await db.connect();
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const count = async (sql, params = []) => Number((await one(sql, params)).n);
async function savePoll(user, a, b) {
  // Stands in for vs-decide's service-role save (the guard trigger applies the same as for the real function).
  return (await one(`insert into public.vs_polls(user_id, option_a, option_b, pick, reason)
    values ($1,$2,$3,'a','fixture reason') returning id`, [user, a, b])).id;
}
async function asUser(client, user, sql, params = []) {
  await client.query(`select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)`,
    [JSON.stringify({ sub: user, role: 'authenticated' })]);
  return client.query(sql, params);
}

const A = await guest(); const B = await guest(); const T = await guest();
check('three distinct anonymous sessions', new Set([A.id, B.id, T.id]).size === 3);

// Toss-side record in the shared project (bc_* flow, never touched by Genie deletion).
const tReq = randomUUID();
const tCreate = await rpc(T, 'bc_create_decision', { p_id: tReq, p_concern: '이직을 할지 지금 회사에 남을지 고민이에요. 연봉은 조금 오르지만 출퇴근이 멀어요.' });
check('toss-side decision created via bc_create_decision', !tCreate.error, errCode(tCreate.error));
const tossBefore = await count(`select count(*) n from public.bc_decisions where user_id=$1`, [T.id]);
const authBefore = await count(`select count(*) n from auth.users`);

// Genie flow: A and B each get a saved decision, share it, and interact with each other's.
const aPoll = await savePoll(A.id, '짜장면', '짬뽕');
const bPoll = await savePoll(B.id, '버스', '지하철');
const aShare = await rpc(A, 'vs_share', { p_id: aPoll });
const bShare = await rpc(B, 'vs_share', { p_id: bPoll });
check('owners create share links', !aShare.error && !bShare.error, errCode(aShare.error || bShare.error));
const aCode = aShare.data, bCode = bShare.data;
check('owner reads own poll', !(await rpc(A, 'vs_my_poll', { p_id: aPoll })).error);
const bReadsAOwn = await rpc(B, 'vs_my_poll', { p_id: aPoll });
check('other guest cannot read poll as owner', Boolean(bReadsAOwn.error), errCode(bReadsAOwn.error));
check('B opens A shared link', !(await rpc(B, 'vs_shared_poll_guarded', { p_code: aCode })).error);
const bVote = await rpc(B, 'vs_vote_guarded', { p_code: aCode, p_choice: 'b' });
check('B votes on A poll', !bVote.error, errCode(bVote.error));
const aVote = await rpc(A, 'vs_vote_guarded', { p_code: bCode, p_choice: 'a' });
check('A votes on B poll', !aVote.error, errCode(aVote.error));
const ownerVote = await rpc(A, 'vs_vote_guarded', { p_code: aCode, p_choice: 'a' });
check('owner cannot vote on own poll', Boolean(ownerVote.error), errCode(ownerVote.error));
const bResultReport = await rpc(B, 'vs_report_result', { p_request_id: randomUUID(), p_category: 'incorrect', p_details: 'fixture', p_consent: true, p_poll_id: null, p_share_code: aCode });
check('B reports A result after voting', !bResultReport.error, errCode(bResultReport.error));
const bQuestionReport = await rpc(B, 'vs_report_question', { p_request_id: randomUUID(), p_category: 'other', p_details: 'fixture', p_consent: true, p_share_code: aCode });
check('B reports A question', !bQuestionReport.error, errCode(bQuestionReport.error));
const aQuestionReport = await rpc(A, 'vs_report_question', { p_request_id: randomUUID(), p_category: 'other', p_details: 'fixture', p_consent: true, p_share_code: bCode });
check('A reports B question', !aQuestionReport.error, errCode(aQuestionReport.error));
const aBlocksB = await rpc(A, 'vs_set_question_author_block', { p_share_code: bCode, p_blocked: true });
check('A blocks B', !aBlocksB.error, errCode(aBlocksB.error));
const bBlocksA = await rpc(B, 'vs_set_question_author_block', { p_share_code: aCode, p_blocked: true });
check('B blocks A', !bBlocksA.error, errCode(bBlocksA.error));
const blockedRead = await rpc(B, 'vs_shared_poll_guarded', { p_code: aCode });
check('blocked author link is refused', Boolean(blockedRead.error), errCode(blockedRead.error));
await rpc(B, 'vs_set_question_author_block', { p_share_code: aCode, p_blocked: false });
const bBlocksAagain = await rpc(B, 'vs_set_question_author_block', { p_share_code: aCode, p_blocked: true });
check('B re-blocks A (block row exists for deletion scope)', !bBlocksAagain.error);

// Toss-only account cannot file a Genie deletion request.
const tDel = await rpc(T, 'genie_request_deletion');
check('toss-only account is not a Genie member and cannot request deletion', Boolean(tDel.error), errCode(tDel.error));

// In-flight write: A starts a vote on a third poll and holds its transaction open.
const cPoll = await savePoll(B.id, '산', '바다');
const cCode = (await rpc(B, 'vs_share', { p_id: cPoll })).data;
const inflight = new pg.Client({ connectionString: DB }); await inflight.connect();
await inflight.query('begin');
await asUser(inflight, A.id, `select public.vs_vote($1,'a')`, [cCode]);

// A files the deletion request (idempotent), B cannot see it.
const r1 = await rpc(A, 'genie_request_deletion');
const r2 = await rpc(A, 'genie_request_deletion');
const receipt = r1.data?.[0]?.request_id;
check('A deletion request received', !r1.error && r1.data?.[0]?.status === 'received', errCode(r1.error));
check('repeated request returns the same receipt', receipt && r2.data?.[0]?.request_id === receipt);
const bPeek = await rpc(B, 'genie_get_deletion_receipt', { p_receipt: receipt });
check('B cannot read A receipt', !bPeek.error && Array.isArray(bPeek.data) && bPeek.data.length === 0, errCode(bPeek.error));
const bTable = await B.c.schema('genie_ops').from('requests').select('request_id');
check('genie_ops is not exposed through the API', Boolean(bTable.error), errCode(bTable.error));
const aStatus = await rpc(A, 'genie_get_deletion_receipt', { p_receipt: receipt });
check('A reads own receipt as received', aStatus.data?.[0]?.status === 'received', errCode(aStatus.error));

// New writes after the request are refused.
const dPoll = await savePoll(B.id, '커피', '차');
const dCode = (await rpc(B, 'vs_share', { p_id: dPoll })).data;
const wVote = await rpc(A, 'vs_vote', { p_code: dCode, p_choice: 'b' });
check('A new vote refused while deletion pending', /GENIE_DELETION_REQUESTED/.test(wVote.error?.message ?? ''), errCode(wVote.error));
const wDid = await rpc(A, 'vs_set_did', { p_id: aPoll, p_did: 'a' });
check('A poll update refused while deletion pending', /GENIE_DELETION_REQUESTED/.test(wDid.error?.message ?? ''), errCode(wDid.error));
let wPoll = null; try { await savePoll(A.id, '라면', '김밥'); } catch (e) { wPoll = e; }
check('new saved decision for A refused while deletion pending', /GENIE_DELETION_REQUESTED/.test(wPoll?.message ?? ''), errCode(wPoll));

// Rollback: a forged request for a non-member (Toss) user aborts and changes nothing.
const forged = (await one(`insert into genie_ops.requests(user_id) values ($1) returning request_id`, [T.id])).request_id;
let forgedErr = null; try { await db.query(`select genie_ops.complete_deletion($1)`, [forged]); } catch (e) { forgedErr = e; }
check('worker refuses non-member scope and rolls back', /GENIE_SCOPE_UNVERIFIED/.test(forgedErr?.message ?? ''));
check('forged request left unprocessed', (await one(`select status from genie_ops.requests where request_id=$1`, [forged])).status === 'received');
await db.query(`delete from genie_ops.requests where request_id=$1`, [forged]);
check('toss data intact after refused worker run', await count(`select count(*) n from public.bc_decisions where user_id=$1`, [T.id]) === tossBefore);

// Worker waits for the in-flight write, then deletes it.
const worker = new pg.Client({ connectionString: DB }); await worker.connect();
const started = Date.now();
const workerRun = worker.query(`select genie_ops.complete_deletion($1) ok`, [receipt]);
await new Promise((r) => setTimeout(r, 1500));
const waited = await one(`select count(*) n from pg_stat_activity where wait_event_type='Lock' and query like '%complete_deletion%'`);
check('worker waits for the in-flight Genie write', Number(waited.n) >= 1);
await inflight.query('commit'); await inflight.end();
const done = await workerRun;
// (A pg_cron processor runs every 5 minutes too; the explicit call above is the one under test.)
check('worker completes after the in-flight write commits', done.rows[0].ok === true, { ms: Date.now() - started });
check('in-flight vote removed by the worker', await count(`select count(*) n from public.vs_votes where voter_id=$1`, [A.id]) === 0);
const again = await worker.query(`select genie_ops.complete_deletion($1) ok`, [receipt]);
check('worker retry is idempotent', again.rows[0].ok === true);
await worker.end();

// After completion.
const done1 = await rpc(A, 'genie_get_deletion_receipt', { p_receipt: receipt });
check('A receipt shows complete with the same token', done1.data?.[0]?.status === 'complete', errCode(done1.error));
const done2 = await rpc(A, 'genie_request_deletion');
check('repeated request after completion returns the same completed receipt', done2.error ? false : done2.data?.[0]?.request_id === receipt && done2.data?.[0]?.status === 'complete', errCode(done2.error));
const gone = await rpc(A, 'vs_my_poll', { p_id: aPoll });
check('A poll gone for its owner', Boolean(gone.error), errCode(gone.error));
const goneShared = await rpc(B, 'vs_shared_poll', { p_code: aCode });
check('A shared link no longer opens', Boolean(goneShared.error), errCode(goneShared.error));
const postVote = await rpc(A, 'vs_vote', { p_code: dCode, p_choice: 'a' });
check('A writes stay refused after completion (token reuse)', /GENIE_DELETION_REQUESTED/.test(postVote.error?.message ?? ''), errCode(postVote.error));
const counts = {
  aPolls: await count(`select count(*) n from public.vs_polls where user_id=$1`, [A.id]),
  aVotes: await count(`select count(*) n from public.vs_votes where voter_id=$1`, [A.id]),
  aLimits: await count(`select count(*) n from public.vs_user_limits where user_id=$1`, [A.id]),
  aResultReports: await count(`select count(*) n from genie_reporting_private.result_reports where reporter_id=$1`, [A.id]),
  aQuestionReports: await count(`select count(*) n from genie_question_safety_private.question_reports where reporter_id=$1`, [A.id]),
  blocksByA: await count(`select count(*) n from genie_question_safety_private.author_blocks where blocker_id=$1`, [A.id]),
  blocksOfA: await count(`select count(*) n from genie_question_safety_private.author_blocks where author_id=$1`, [A.id]),
  othersReportsOnAPoll: await count(`select (select count(*) from genie_reporting_private.result_reports where poll_id=$1) + (select count(*) from genie_question_safety_private.question_reports where poll_id=$1) n`, [aPoll]),
  othersVotesOnAPoll: await count(`select count(*) n from public.vs_votes where poll_id=$1`, [aPoll]),
};
check('all A-owned Genie rows removed (policy: proposal scope)', Object.values(counts).every((n) => n === 0), counts);
const kept = {
  bPolls: await count(`select count(*) n from public.vs_polls where user_id=$1`, [B.id]),
  bVotes: await count(`select count(*) n from public.vs_votes where voter_id=$1`, [B.id]),
  bReportsOnOtherPolls: await count(`select count(*) n from genie_question_safety_private.question_reports where reporter_id=$1 and poll_id<>$2`, [B.id, aPoll]),
};
check('B own polls remain', kept.bPolls === 3, kept);
check('toss decisions preserved', await count(`select count(*) n from public.bc_decisions where user_id=$1`, [T.id]) === tossBefore);
check('no auth.users rows deleted (shared auth preserved)', await count(`select count(*) n from auth.users`) === authBefore);
check('B can still use Genie', !(await rpc(B, 'vs_my_poll', { p_id: bPoll })).error);

await db.end();
const failed = checks.filter((c) => !c.ok);
const report = { schemaVersion: 1, environment: 'disposable-local-supabase-ci', checks, passed: checks.length - failed.length, failed: failed.length };
if (process.env.GENIE_E2E_OUT) writeFileSync(process.env.GENIE_E2E_OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failed.length ? 1 : 0);
