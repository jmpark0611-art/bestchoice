import { useRef, useState, type FormEvent } from 'react';

// Render only once an authenticated, operational deletion service is wired.
// The service derives the guest identity from an existing verified session.
export type GuestDeletionReceipt = { requestId: string; status: 'received' };

export function GuestDeletionRequest({ submit }: { submit: () => Promise<GuestDeletionReceipt> }) {
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [receipt, setReceipt] = useState<GuestDeletionReceipt | null>(null);
  const writing = useRef(false);
  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || receipt || writing.current) return;
    writing.current = true;
    setFailed(false);
    setPending(true);
    try {
      const result = await submit();
      if (result.status !== 'received' || !result.requestId.trim()) throw new Error('invalid receipt');
      setReceipt(result);
    } catch {
      setFailed(true);
    } finally {
      writing.current = false;
      setPending(false);
    }
  }
  return (
    <section className="legal-section" aria-labelledby="guest-deletion-title">
      <h2 id="guest-deletion-title">게스트 계정 삭제 요청</h2>
      <p>이 요청은 결정해지니의 게스트 계정과 연결된 기록에만 적용돼요. 토스 미니앱 기록은 이 요청의 대상이 아니에요.</p>
      {receipt ? (
        <div role="status">
          <p>요청을 접수했어요. 아직 삭제가 완료된 건 아니에요.</p>
          <p>접수 번호: {receipt.requestId}</p>
        </div>
      ) : (
        <form onSubmit={request}>
          <label><input type="checkbox" checked={confirmed} disabled={pending}
            onChange={event => setConfirmed(event.currentTarget.checked)} /> 결정해지니 게스트 계정 삭제를 요청할게요.</label>
          <button className="btn ghost" type="submit" disabled={!confirmed || pending}>
            {pending ? '접수 중…' : '삭제 요청 보내기'}
          </button>
          {failed && <p role="alert">접수를 확인하지 못했어요. 다시 시도해 주세요.</p>}
        </form>
      )}
    </section>
  );
}