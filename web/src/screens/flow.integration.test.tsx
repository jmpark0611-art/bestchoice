import { StrictMode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';

// Real React router, api.ts and Supabase SDK; only the network is replaced.
const poll = { id: '11111111-1111-4111-8111-111111111111', a: '짜장면', b: '짬뽕', pick: 'b', reason: '국물이 좋아요', isOwner: true, votes: { a: 0, b: 0 } };
beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://genie-test.invalid');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-publishable');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it('consent gates anonymous auth and the exact decision request; cancel and each new attempt are independent', async () => {
  const calls: string[] = [];
  const decisionBodies: unknown[] = [];
  let finishAuth!: () => void;
  const authGate = new Promise<void>((resolve) => { finishAuth = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); calls.push(url);
    let body: unknown;
    if (url.includes('/auth/v1/signup')) body = { access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer', user: { id: 'test-user', aud: 'authenticated', role: 'authenticated', is_anonymous: true } };
    else if (url.includes('/functions/v1/vs-decide')) {
      decisionBodies.push(JSON.parse(String(init?.body)));
      body = { kind: 'pick', id: poll.id };
    }
    else if (url.includes('/rest/v1/rpc/vs_my_poll')) body = poll;
    else if (url.includes('/rest/v1/vs_polls')) body = [{ id:poll.id, option_a:poll.a, option_b:poll.b, pick:poll.pick, created_at:'2026-11-19' }];
    else throw Error(`Unexpected request: ${url}`);
    if (url.includes('/auth/v1/signup')) await authGate;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  const user = userEvent.setup();
  render(<StrictMode><MemoryRouter><App /></MemoryRouter></StrictMode>);
  await user.click(screen.getByRole('button', { name: '짜장면 vs 짬뽕' }));
  await user.click(screen.getByRole('radio', { name: '시간 절약' }));
  await user.type(screen.getByLabelText(/상황 한 줄/), '테스트 상황');
  expect(calls).toEqual([]);
  await user.click(screen.getByRole('button', { name: '딱 정해줘' }));
  const normal = within(screen.getByRole('dialog', { name: 'OpenAI에 보낼까요?' }));
  expect(normal.getByText('선택지 A')).toBeInTheDocument();
  expect(normal.getByText('선택지 B')).toBeInTheDocument();
  expect(normal.getByText('선택한 기준')).toBeInTheDocument();
  expect(normal.getByText('입력한 상황')).toBeInTheDocument();
  expect(normal.getByText('테스트 상황')).toBeInTheDocument();
  expect(normal.getByRole('button', { name: '취소' })).toHaveFocus();
  expect(calls).toEqual([]);
  await user.click(normal.getByRole('button', { name: '취소' }));
  expect(screen.getByLabelText('A')).toHaveValue('짜장면');
  expect(screen.getByLabelText('B')).toHaveValue('짬뽕');
  expect(screen.getByLabelText(/상황 한 줄/)).toHaveValue('테스트 상황');
  expect(screen.getByRole('radio', { name: '시간 절약' })).toBeChecked();
  expect(screen.getByRole('button', { name: '딱 정해줘' })).toHaveFocus();
  expect(calls).toEqual([]);

  await user.click(screen.getByRole('button', { name: '빠른 결정' }));
  await user.click(screen.getByRole('button', { name: '빠르게 결정하기' }));
  let quick = within(screen.getByRole('dialog', { name: 'OpenAI에 보낼까요?' }));
  expect(quick.getByText('선택한 기준')).toBeInTheDocument();
  expect(quick.queryByText('테스트 상황')).not.toBeInTheDocument();
  expect(quick.getByText('빠른 결정에서는 상황 설명을 보내지 않아요.')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(calls).toEqual([]);
  await user.click(screen.getByRole('button', { name: '빠르게 결정하기' }));
  quick = within(screen.getByRole('dialog', { name: 'OpenAI에 보낼까요?' }));
  await user.dblClick(quick.getByRole('button', { name: '동의하고 보내기' }));
  await waitFor(() => expect(calls.filter(x => x.includes('/auth/v1/signup'))).toHaveLength(1));
  expect(calls.some(x => x.includes('/functions/v1/vs-decide'))).toBe(false);
  finishAuth();
  expect(await screen.findByText('짬뽕!')).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name:'다른 것도 정하기' }));
  expect(await screen.findByRole('link', { name:'짜장면 vs 짬뽕 짬뽕' })).toHaveAttribute('href', '/p/'+poll.id);
  expect(calls.filter(x => x.includes('/rest/v1/vs_polls')).length).toBeGreaterThan(0);
  expect(calls.filter(x => x.includes('/auth/v1/signup'))).toHaveLength(1);
  expect(calls.filter(x => x.includes('/functions/v1/vs-decide'))).toHaveLength(1);
  expect(decisionBodies).toEqual([{ a: '짜장면', b: '짬뽕', note: '중요한 기준: 시간 절약' }]);

  await user.click(screen.getByRole('button', { name: '짜장면 vs 짬뽕' }));
  await user.click(screen.getByRole('button', { name: '딱 정해줘' }));
  expect(screen.getByRole('dialog', { name: 'OpenAI에 보낼까요?' })).toBeInTheDocument();
  expect(decisionBodies).toHaveLength(1);
});
