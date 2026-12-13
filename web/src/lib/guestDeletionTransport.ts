// Local contract adapter; no app route uses it until a real deletion backend is verified.
export type DeletionState = 'received' | 'processing' | 'complete';
export type DeletionStatus = { requestId: string; status: DeletionState };
type Transport = {
  existingSession: () => Promise<string | null>;
  request: (token: string, signal: AbortSignal) => Promise<unknown>;
};

export function parseDeletionStatus(value: unknown): DeletionStatus {
  if (!value || typeof value !== 'object') throw new Error('INVALID_DELETION_RECEIPT');
  const { requestId, status } = value as Record<string, unknown>;
  if (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId) ||
      (status !== 'received' && status !== 'processing' && status !== 'complete')) {
    throw new Error('INVALID_DELETION_RECEIPT');
  }
  return { requestId, status };
}

export async function sendDeletionRequest(transport: Transport, signal: AbortSignal): Promise<DeletionStatus> {
  signal.throwIfAborted();
  const existing = await transport.existingSession();
  signal.throwIfAborted();
  if (!existing) throw new Error('EXISTING_GENIE_SESSION_REQUIRED');
  const response = await transport.request(existing, signal);
  signal.throwIfAborted();
  return parseDeletionStatus(response);
}