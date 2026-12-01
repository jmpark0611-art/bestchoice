// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GuestDeletionRequest, type GuestDeletionReceipt } from './GuestDeletionRequest';

afterEach(cleanup);
const receipt = { requestId: 'fixture-12', status: 'received' } as const;
function open(submit: () => Promise<GuestDeletionReceipt>) {
  render(<GuestDeletionRequest submit={submit} />);
  const button = screen.getByRole<HTMLButtonElement>('button', {name: '삭제 요청 보내기'});
  const confirmation = screen.getByRole('checkbox');
  return { button, confirmation };
}
it('requires explicit confirmation and does not auto-submit', () => {
  const submit = vi.fn().mockResolvedValue(receipt);
  const { button } = open(submit);
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(submit).not.toHaveBeenCalled();
});
it('submits once for a repeated action and reports receipt, not deletion', async () => {
  let finish!: (value: GuestDeletionReceipt) => void;
  const submit = vi.fn(() => new Promise<GuestDeletionReceipt>(resolve => { finish = resolve; }));
  const { button, confirmation } = open(submit);
  fireEvent.click(confirmation);
  fireEvent.submit(button.form!);
  fireEvent.submit(button.form!);
  expect(submit).toHaveBeenCalledTimes(1);
  finish(receipt);
  expect((await screen.findByRole('status')).textContent).toContain('아직 삭제가 완료된 건 아니에요');
  expect(screen.getByText(/fixture-12/)).toBeTruthy();
});
it('shows a retryable failure and never shows a false receipt', async () => {
  const submit = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(receipt);
  const { button, confirmation } = open(submit);
  fireEvent.click(confirmation);
  fireEvent.click(button);
  await screen.findByRole('alert');
  expect(screen.queryByRole('status')).toBeNull();
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await screen.findByRole('status');
  expect(submit).toHaveBeenCalledTimes(2);
});
it('rejects an empty receipt even if a response came back', async () => {
  const { button, confirmation } = open(vi.fn().mockResolvedValue({...receipt, requestId: ' '}));
  fireEvent.click(confirmation);
  fireEvent.click(button);
  await screen.findByRole('alert');
  expect(screen.queryByRole('status')).toBeNull();
});