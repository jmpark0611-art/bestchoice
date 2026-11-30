// Genie guest deletion backed by the genie_ops RPCs (request_deletion / get_deletion_receipt).
// Uses only the existing Genie session: it never signs in anonymously just to file a request.
import type { SupabaseClient } from '@supabase/supabase-js';
import { getExistingSessionToken, getSupabase } from './supabase';
import { parseDeletionStatus, sendDeletionRequest, type DeletionStatus } from './guestDeletionTransport';

type Row = { request_id?: unknown; status?: unknown };
const TIMEOUT_MS = 15_000;

function receiptFrom(data: unknown): unknown {
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  return row ? { requestId: row.request_id, status: row.status } : null;
}

export function guestDeletionActions(client: () => SupabaseClient = getSupabase,
  existingSession: () => Promise<string | null> = getExistingSessionToken) {
  const call = async (fn: string, args: Record<string, unknown> | undefined, signal: AbortSignal) => {
    const { data, error } = await client().schema('genie_ops').rpc(fn, args).abortSignal(signal);
    if (error) throw new Error('GENIE_DELETION_BACKEND');
    return receiptFrom(data);
  };
  return {
    submit: (): Promise<DeletionStatus> => sendDeletionRequest({
      existingSession,
      request: (_token, signal) => call('request_deletion', undefined, signal),
    }, AbortSignal.timeout(TIMEOUT_MS)),
    refresh: async (requestId: string): Promise<DeletionStatus> => {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      if (!(await existingSession())) throw new Error('EXISTING_GENIE_SESSION_REQUIRED');
      const status = parseDeletionStatus(await call('get_deletion_receipt', { p_receipt: requestId }, signal));
      if (status.requestId !== requestId) throw new Error('INVALID_DELETION_RECEIPT');
      return status;
    },
  };
}

/** On only for builds whose backend has the genie_ops deletion RPCs (VITE_GENIE_GUEST_DELETION=on). */
export function guestDeletionEnabled(flag = import.meta.env.VITE_GENIE_GUEST_DELETION): boolean {
  return flag === 'on';
}
