import { expect, it, vi } from 'vitest';
import { guestDeletionActions, guestDeletionEnabled } from './guestDeletion';

const id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
function fakeClient(result: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn(() => ({ abortSignal: () => Promise.resolve(result) }));
  return { client: (() => ({ rpc })) as never, rpc };
}

it('files the request through public.genie_request_deletion with the existing session', async () => {
  const f = fakeClient({ data: [{ request_id: id, status: 'received' }] });
  const actions = guestDeletionActions(f.client, async () => 'session');
  await expect(actions.submit()).resolves.toEqual({ requestId: id, status: 'received' });
  expect(f.rpc).toHaveBeenCalledWith('genie_request_deletion', undefined);
});
it('never signs in just to file a request', async () => {
  const f = fakeClient({ data: [] });
  await expect(guestDeletionActions(f.client, async () => null).submit()).rejects.toThrow('EXISTING_GENIE_SESSION_REQUIRED');
  expect(f.rpc).not.toHaveBeenCalled();
});
it('reads only the same receipt and keeps the backend status', async () => {
  const f = fakeClient({ data: [{ request_id: id, status: 'complete' }] });
  await expect(guestDeletionActions(f.client, async () => 'session').refresh(id)).resolves.toEqual({ requestId: id, status: 'complete' });
  expect(f.rpc).toHaveBeenCalledWith('genie_get_deletion_receipt', { p_receipt: id });
});
it('treats an empty receipt (not the owner) and backend errors as failures', async () => {
  await expect(guestDeletionActions(fakeClient({ data: [] }).client, async () => 's').refresh(id)).rejects.toThrow();
  await expect(guestDeletionActions(fakeClient({ error: { message: 'x' } }).client, async () => 's').submit()).rejects.toThrow('GENIE_DELETION_BACKEND');
});
it('is off unless the build flag is exactly on', () => {
  expect(guestDeletionEnabled(undefined)).toBe(false);
  expect(guestDeletionEnabled('true')).toBe(false);
  expect(guestDeletionEnabled('on')).toBe(true);
});
