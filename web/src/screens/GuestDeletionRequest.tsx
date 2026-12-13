import { useRef, useState, type FormEvent } from 'react';
import type { DeletionStatus } from '../lib/guestDeletionTransport';

export type GuestDeletionReceipt = DeletionStatus;

// Mount only with a verified backend for this specific product.
export function GuestDeletionRequest({ submit, refresh }: {
  submit: () => Promise<DeletionStatus>;
  refresh?: (requestId: string) => Promise<DeletionStatus>;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [receipt, setReceipt] = useState<DeletionStatus | null>(null);
  const writing = useRef(false);
  async function run(operation: () => Promise<DeletionStatus>, expectedId?: string) {
    if (writing.current) return;
    writing.current = true;
    setFailed(false);
    setPending(true);
    try {
      const result = await operation();
      if (!result.requestId.trim() || (expectedId && result.requestId !== expectedId) ||
          !['received', 'processing', 'complete'].includes(result.status)) throw new Error('invalid receipt');
      setReceipt(result);
    } catch {
      setFailed(true);
    } finally {
      writing.current = false;
      setPending(false);
    }
  }
  function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmed && !receipt) void run(submit);
  }
  const requestId = receipt?.requestId;
  return (
    <section className="legal-section" aria-labelledby="guest-deletion-title">
      <h2 id="guest-deletion-title">게스트 계정 삭제 요청</h2>
      <p>이 요청은 결정해지니의 게스트 계정과 연결된 기록에만 적용돼요. 토스 미니앱 기록은 이 요청의 대상이 아니에요.</p>
      {receipt ? (
        <>
          <div role="status">
            <p>{receipt.status === 'complete' ? '결정해지니 게스트 계정 삭제가 완료됐어요.' :
              receipt.status === 'processing' ? '삭제를 처리 중이에요. 아직 완료된 건 아니에요.' :
              '요청을 접수했어요. 아직 삭제가 완료된 건 아니에요.'}</p>
            <p>접수 번호: {receipt.requestId}</p>
          </div>
          {requestId && refresh && receipt.status !== 'complete' && (
            <button className="btn ghost" type="button" disabled={pending}
              onClick={() => void run(() => refresh(requestId), requestId)}>
              진행 상태 확인
            </button>
          )}
        </>
      ) : (
        <form onSubmit={request}>
          <label><input type="checkbox" checked={confirmed} disabled={pending}
            onChange={event => setConfirmed(event.currentTarget.checked)} /> 결정해지니 게스트 계정 삭제를 요청할게요.</label>
          <button className="btn ghost" type="submit" disabled={!confirmed || pending}>
            {pending ? '접수 중…' : '삭제 요청 보내기'}
          </button>
        </form>
      )}
      {failed && <p role="alert">{receipt ? '진행 상태를 확인하지 못했어요. 다시 시도해 주세요.' :
        '접수를 확인하지 못했어요. 다시 시도해 주세요.'}</p>}
    </section>
  );
}