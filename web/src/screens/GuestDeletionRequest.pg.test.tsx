// @vitest-environment jsdom
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { GuestDeletionRequest } from './GuestDeletionRequest';
import { parseDeletionStatus } from '../lib/guestDeletionTransport';

afterEach(cleanup);
const fixtureDir = process.env.GENIE_LOCAL_PG_FIXTURE;
const run = promisify(execFile);
const evidenceScript = `
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
const db = new PGlite();
const a = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
await db.exec(\`
  create role authenticated;
  create role anon;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  create table public.genie_fixture(id uuid primary key);
  create table public.toss_fixture(id uuid primary key);
\`);
for (const t of ['auth.users','public.genie_fixture','public.toss_fixture']) {
  await db.query('insert into '+t+' values ($1)',[a]);
}
await db.exec(await readFile('intake.sql','utf8'));
await db.query('insert into genie_ops.members values ($1,true)',[a]);
async function readReceipt() {
  await db.exec('begin; set local role authenticated');
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[a]);
    return (await db.query('select request_id as "requestId",status from genie_ops.request_deletion()')).rows[0];
  } finally {
    await db.exec('commit');
  }
}
const received = await readReceipt();
await db.exec('begin');
await db.query('delete from public.genie_fixture where id=$1',[a]);
await db.exec('rollback');
const afterFault = await readReceipt();
await db.exec('begin');
await db.query('delete from public.genie_fixture where id=$1',[a]);
await db.query("update genie_ops.requests set status='complete' where user_id=$1",[a]);
await db.exec('commit');
const complete = await readReceipt();
const counts = {};
for (const t of ['public.genie_fixture','public.toss_fixture','auth.users']) {
  counts[t] = (await db.query('select count(*)::int as n from '+t)).rows[0].n;
}
await db.close();
process.stdout.write(JSON.stringify({ received, afterFault, complete, counts }));
`;

it.skipIf(!fixtureDir)('renders separately observed receipt, rolled-back state and committed deletion', async () => {
  const { stdout } = await run(process.execPath, ['--input-type=module','-e', evidenceScript], {
    cwd: resolve(fixtureDir!),
    timeout: 12_000,
  });
  const db = JSON.parse(stdout);
  expect(db.counts).toEqual({'public.genie_fixture': 0, 'public.toss_fixture': 1, 'auth.users': 1});
  expect(db.afterFault).toEqual(db.received);
  expect(db.complete.requestId).toBe(db.received.requestId);
  const results = [db.afterFault, db.complete];
  render(<GuestDeletionRequest submit={async () => parseDeletionStatus(db.received)}
    refresh={async () => parseDeletionStatus(results.shift())} />);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: '삭제 요청 보내기' }));
  expect((await screen.findByRole('status')).textContent).toContain('아직 삭제가 완료된 건 아니에요.');
  fireEvent.click(screen.getByRole('button', { name: '진행 상태 확인' }));
  await waitFor(() => expect((screen.getByRole('button', { name: '진행 상태 확인' }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByRole('status').textContent).toContain('아직 삭제가 완료된 건 아니에요.');
  fireEvent.click(screen.getByRole('button', { name: '진행 상태 확인' }));
  await screen.findByText('결정해지니 게스트 계정 삭제가 완료됐어요.');
},18_000);