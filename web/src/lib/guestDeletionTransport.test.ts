import { expect, it, vi } from 'vitest';
import { sendDeletionRequest } from './guestDeletionTransport';

const requestId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
it('uses only an existing session, with no anonymous sign-up', async () => {
  const request = vi.fn();
  await expect(sendDeletionRequest({ existingSession: async () => null, request }, new AbortController().signal))
    .rejects.toThrow('EXISTING_GENIE_SESSION_REQUIRED');
  expect(request).not.toHaveBeenCalled();
});
it('preserves the backend status instead of promoting a receipt to completion', async () => {
  const signal = new AbortController().signal;
  const request = vi.fn().mockResolvedValue({ requestId, status: 'received' });
  await expect(sendDeletionRequest({ existingSession: async () => 'fixture-session', request }, signal))
    .resolves.toEqual({ requestId, status: 'received' });
  expect(request).toHaveBeenCalledWith('fixture-session', signal);
});
it('does not send after a canceled session lookup', async () => {
  const controller = new AbortController();
  const request = vi.fn();
  await expect(sendDeletionRequest({
    existingSession: async () => { controller.abort(); return 'fixture-session'; },
    request,
  }, controller.signal)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
it('rejects malformed or ambiguous receipt data', async () => {
  await expect(sendDeletionRequest({
    existingSession: async () => 'fixture-session',
    request: async () => ({requestId: ' ', status: 'complete'}),
  }, new AbortController().signal)).rejects.toThrow('INVALID_DELETION_RECEIPT');
});