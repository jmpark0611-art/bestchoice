// Browser E2E of the real app bundle (built with the local stack URL and VITE_GENIE_GUEST_DELETION=on)
// against the disposable local Supabase. vs-decide is stood in by a route handler that saves the poll for the
// calling guest (same table/trigger path as the real function) — no model call.
// Env: GENIE_E2E_APP_URL, GENIE_E2E_API_URL, GENIE_E2E_DB_URL, GENIE_E2E_SHOTS (dir), GENIE_E2E_OUT.
import { chromium } from 'playwright';
import pg from 'pg';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const APP = process.env.GENIE_E2E_APP_URL;
const API = process.env.GENIE_E2E_API_URL;
const DB = process.env.GENIE_E2E_DB_URL;
const SHOTS = process.env.GENIE_E2E_SHOTS;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(APP ?? '') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(API ?? '') || !/@127\.0\.0\.1:\d+\//.test(DB ?? '')) {
  console.error('LOCAL_STACK_ONLY'); process.exit(2);
}
mkdirSync(SHOTS, { recursive: true });
const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) });
const db = new pg.Client({ connectionString: DB }); await db.connect();
const n = async (sql, p = []) => Number((await db.query(sql, p)).rows[0].n);
const sub = (auth) => JSON.parse(Buffer.from((auth ?? '').replace(/^Bearer /, '').split('.')[1] ?? '', 'base64url').toString() || '{}').sub;

// In-app navigation (the app's own router), like tapping the link inside the app. A direct load of
// /delete-data would hit the public web/public/delete-data.html policy page on a static server.
const openInApp = async (page, route) => {
  if (!page.url().startsWith(APP)) await page.goto(APP + '/');
  await page.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, route);
};
const browser = await chromium.launch();
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
const decideCalls = [];
async function guestContext(label) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  await ctx.route(`${API}/functions/v1/vs-decide`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    const body = JSON.parse(req.postData() ?? '{}');
    const user = sub(req.headers()['authorization']);
    decideCalls.push({ label, keys: Object.keys(body).sort() });
    const { rows } = await db.query(`insert into public.vs_polls(user_id, option_a, option_b, note, pick, reason)
      values ($1,$2,$3,nullif($4,''),'a','fixture reason') returning id`, [user, body.a, body.b, body.note ?? '']);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ kind: 'pick', id: rows[0].id }) });
  });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}

// Guest A: consent -> recommendation -> share
const A = await guestContext('A');
await A.page.goto(APP + '/');
await A.page.fill('#in-a', '짜장면'); await A.page.fill('#in-b', '짬뽕');
await A.page.getByRole('button', { name: /딱 정해줘|빠르게 결정하기/ }).click();
const consent = A.page.getByRole('dialog', { name: 'OpenAI에 보낼까요?' });
await consent.waitFor();
await shot(A.page, '01-consent');
check('consent dialog shown before anything is sent', decideCalls.length === 0);
await consent.getByRole('button', { name: '취소' }).click();
await A.page.waitForTimeout(500);
check('cancel sends nothing and keeps the input', decideCalls.length === 0 && (await A.page.inputValue('#in-a')) === '짜장면');
await A.page.getByRole('button', { name: /딱 정해줘|빠르게 결정하기/ }).click();
await A.page.getByRole('dialog', { name: 'OpenAI에 보낼까요?' }).getByRole('button', { name: '동의하고 보내기' }).click();
await A.page.waitForURL(/\/p\/[0-9a-f-]+$/, { timeout: 20000 });
check('one request after consent, only the previewed fields', decideCalls.length === 1 && decideCalls[0].keys.join(',') === 'a,b,note', decideCalls);
const aId = sub(await A.page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.includes('auth-token')); return 'Bearer ' + JSON.parse(localStorage.getItem(k)).access_token; }));
await A.page.getByRole('button', { name: '친구한테 물어보기' }).click();
const policy = A.page.getByRole('checkbox', { name: /공유 콘텐츠 이용정책을 확인했고 동의해요/ });
if (await policy.isVisible().catch(() => false)) { await policy.check(); await A.page.getByRole('button', { name: '동의하고 공유하기' }).click(); }
const link = (await A.page.locator('code.share-url').textContent({ timeout: 15000 })).trim();
await shot(A.page, '02-shared');
check('share link created', /\/v\/[A-Za-z0-9_-]+$/.test(link), link.replace(APP, ''));

// Guest B: open link, vote, block author
const B = await guestContext('B');
await B.page.goto(link);
await B.page.locator('button.vote.a').click();
await B.page.waitForTimeout(1500);
check('B vote stored', await n(`select count(*) n from public.vs_votes v join public.vs_polls p on p.id=v.poll_id where p.user_id=$1`, [aId]) === 1);
await shot(B.page, '03-voted');
await B.page.getByRole('button', { name: '이 작성자 차단' }).click();
await B.page.waitForTimeout(1500);
check('B block of A stored', await n(`select count(*) n from genie_question_safety_private.author_blocks where author_id=$1`, [aId]) === 1);

// Guest A: deletion request in the app
await openInApp(A.page, '/delete-data');
await A.page.getByRole('checkbox', { name: /결정해지니 게스트 계정 삭제를 요청할게요/ }).check();
await A.page.getByRole('button', { name: '삭제 요청 보내기' }).click();
const status = A.page.getByRole('status').filter({ hasText: '접수 번호' });
await status.waitFor({ timeout: 15000 });
await shot(A.page, '04-received');
const receivedText = await status.textContent();
check('app shows received (not complete) with a receipt number', /요청을 접수했어요/.test(receivedText) && /[0-9a-f]{8}-/.test(receivedText));
check('request stored for A only', await n(`select count(*) n from genie_ops.requests where user_id=$1 and status='received'`, [aId]) === 1);
const processed = Number((await db.query(`select genie_ops.process_deletion_requests() n`)).rows[0].n);
check('server processor completes the request', processed === 1 || await n(`select count(*) n from genie_ops.requests where user_id=$1 and status='complete'`, [aId]) === 1, { processed });
await A.page.getByRole('button', { name: '진행 상태 확인' }).click();
await A.page.getByText('결정해지니 게스트 계정 삭제가 완료됐어요.').waitFor({ timeout: 15000 });
await shot(A.page, '05-complete');
check('app shows complete only after the server finished', true);
check('A Genie data removed', await n(`select (select count(*) from public.vs_polls where user_id=$1) + (select count(*) from genie_question_safety_private.author_blocks where author_id=$1) n`, [aId]) === 0);
check('A auth user kept (shared auth)', await n(`select count(*) n from auth.users where id=$1`, [aId]) === 1);

// Guest B: link gone
await B.page.goto(link);
await B.page.waitForTimeout(2000);
await shot(B.page, '06-link-gone');
check('shared link no longer shows the question', !(await B.page.locator('button.vote.a').isVisible().catch(() => false)));

// Fresh visitor without a session: cannot file a request and no guest is created for it
const usersBefore = await n(`select count(*) n from auth.users`);
const C = await guestContext('C');
await openInApp(C.page, '/delete-data');
await C.page.getByRole('checkbox', { name: /결정해지니 게스트 계정 삭제를 요청할게요/ }).check();
await C.page.getByRole('button', { name: '삭제 요청 보내기' }).click();
await C.page.getByRole('alert').waitFor({ timeout: 15000 });
await shot(C.page, '07-no-session');
check('no-session visitor gets a failure, no anonymous sign-up', await n(`select count(*) n from auth.users`) === usersBefore);

await browser.close(); await db.end();
const failed = checks.filter((c) => !c.ok);
const report = { schemaVersion: 1, environment: 'disposable-local-supabase-ci + chromium (web build of the app)', checks, passed: checks.length - failed.length, failed: failed.length };
if (process.env.GENIE_E2E_OUT) writeFileSync(process.env.GENIE_E2E_OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failed.length ? 1 : 0);
