import { Button } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   RECORD ONLY (289, the owner, 2 December): a booking saved to send the
   guest nothing. A desk press on one is answered with this question (the
   server's 409, in these words), and one explicit yes sends it anyway.
   Send voucher, Send check-in link and Send invoice all ask it here.
   ══════════════════════════════════════════════════════════════════ */

/** The server's question, word for word (api/src/sending.ts ASK_FIRST). */
export const RECORD_ONLY_ASK = "This booking was saved as record only. Send anyway?";

/** Was this refusal the record-only question? Read from the sentence, which
    survives the same way in the browser and under the tests. */
export const asksFirst = (reason: unknown): boolean =>
  (reason instanceof Error ? reason.message : reason) === RECORD_ONLY_ASK;

export function SendAnyway({ busy, onYes, onNo }: { busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div className="space-y-2" role="alert">
      <p className="text-sm text-ink-900">{RECORD_ONLY_ASK}</p>
      <div className="flex gap-2">
        <Button variant="primary" loading={busy} onClick={onYes}>Yes, send</Button>
        <Button variant="ghost" disabled={busy} onClick={onNo}>No</Button>
      </div>
    </div>
  );
}
