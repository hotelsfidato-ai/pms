import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import {
  Button, Card, CardBody, CardHeader, Dialog, DialogContent, EmptyState, ErrorState, Field, fieldProps,
  NativeSelect, Segmented, Skeleton, StarRating, Textarea, toast,
} from "@/components/ui";
import { dateShort, dateTime, NO_DATE, number } from "@/lib/format";
import { useIsTestHotel } from "@/lib/testHotel";
import {
  bytesOf, getGoogleProfiles, getGoogleReviews, REPLY_BYTES, replyOnGoogle, setGoogleProfile, type GoogleReview,
} from "@/modules/reputation/data/googleReviews";

/* ══════════════════════════════════════════════════════════════════
   GOOGLE REVIEWS, a view of the Reviews page (D22D-5, D22D-9)

   As Google sends them: its order, its average, its count, the words as
   written. Nothing is counted, summed up or judged here. A reply is written
   by a person and asked about once, because everybody can read it; there is
   no wording offered and nothing goes on its own.
   ══════════════════════════════════════════════════════════════════ */

const STATE = {
  pending: "Waiting for Google's check",
  approved: "Published on Google",
  rejected: "Rejected by Google",
} as const;

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function Reply({ review }: { review: GoogleReview }) {
  const { reply } = review;
  if (!reply) return null;
  return (
    <div className="mt-3 border-l-2 border-grey-200 pl-3">
      <p className="text-xs font-medium text-grey-500">
        The hotel's reply, {dateShort(reply.at)}
        {reply.state && (
          <span className={reply.state === "rejected" ? "text-brand-red-700" : undefined}>
            {" · "}{STATE[reply.state]}
            {reply.violation && `: ${reply.violation.toLowerCase().replace(/_/g, " ")}`}
          </span>
        )}
      </p>
      <p className="text-sm text-grey-700 mt-0.5 whitespace-pre-wrap break-words">{reply.text ?? NO_DATE}</p>
      {review.sentAt && (
        <p className="text-xs text-grey-500 mt-0.5">
          Last sent from Fidato by {review.sentBy ?? NO_DATE}, {dateTime(review.sentAt)}
        </p>
      )}
    </div>
  );
}

/** Which Google profile is this hotel's: chosen from Google's own list. */
function MatchCard({ code, onDone }: { code: string; onDone: () => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const q = useQuery({
    queryKey: ["google-profiles", code], queryFn: () => getGoogleProfiles(code), staleTime: 0, gcTime: 0,
  });
  const value = chosen ?? q.data?.matched ?? "";
  const save = async () => {
    setSaving(true);
    const out = await setGoogleProfile(code, value || null);
    setSaving(false);
    if (!out.ok) { toast.error(out.reason); return; }
    toast.success(value ? "This hotel is matched to its Google profile." : "This hotel is not matched to a Google profile any more.");
    onDone();
  };
  return (
    <Card>
      <CardHeader title="This hotel's Google profile" />
      {q.isError ? (
        <ErrorState title="Google's list did not load" error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? <Skeleton className="h-24" /> : (
        <CardBody className="flex flex-wrap items-end gap-2">
          <Field label="The profile, from Google's list" className="w-full sm:w-auto sm:min-w-[18rem] sm:flex-1"
                 {...(q.data.profiles.length === 0 ? { hint: "The connected Google account manages no profile." } : {})}>
            {(f) => (
              <NativeSelect {...fieldProps(f)} value={value} onChange={(e) => setChosen(e.target.value)}>
                <option value="">Not matched</option>
                {q.data.profiles.map((p) => (
                  <option key={p.profile} value={p.profile}>
                    {[p.title ?? p.storeCode ?? p.profile, p.address].filter(Boolean).join(", ")}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Button onClick={() => void save()} loading={saving} disabled={value === (q.data.matched ?? "")}>Save the profile</Button>
        </CardBody>
      )}
    </Card>
  );
}

/** Writing or changing a reply, and the one question before it goes. */
function ReplyDialog({ code, review, deleting, onClose, onSent }: {
  code: string; review: GoogleReview; deleting: boolean; onClose: () => void; onSent: () => void;
}) {
  const [text, setText] = useState(review.reply?.text ?? "");
  const [asking, setAsking] = useState(deleting);
  const [sending, setSending] = useState(false);
  const bytes = bytesOf(text);
  const over = bytes > REPLY_BYTES;

  const send = async () => {
    setSending(true);
    const out = await replyOnGoogle(code, review.id, deleting ? null : text.trim());
    setSending(false);
    if (!out.ok) { toast.error(out.reason); if (!deleting) setAsking(false); return; }
    toast.success(deleting ? "The reply is deleted from Google." : "The reply is sent to Google.");
    onSent();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose(); }}>
      <DialogContent
        title={deleting ? "Delete this reply from Google?" : asking ? "Send this reply to Google?"
          : review.reply ? "Change the reply" : "Reply on Google"}
        description={deleting ? "It goes from Google for everybody."
          : asking ? "Everybody can read it on Google, under the hotel's name." : undefined}
        footer={asking ? (
          <>
            <Button variant="secondary" disabled={sending} onClick={() => (deleting ? onClose() : setAsking(false))}>
              {deleting ? "Keep it" : "Back"}
            </Button>
            <Button variant={deleting ? "danger" : "primary"} loading={sending} onClick={() => void send()}>
              {deleting ? "Delete the reply" : "Send it"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={bytes === 0 || over} onClick={() => setAsking(true)}>Send to Google</Button>
          </>
        )}
      >
        {asking ? (
          <p className="text-sm text-grey-700 whitespace-pre-wrap break-words">{text.trim() || NO_DATE}</p>
        ) : (
          <div className="space-y-3">
            {review.text && <p className="text-sm text-grey-700 whitespace-pre-wrap break-words">{review.text}</p>}
            <Field label="The hotel's reply"
                   hint={`${number(bytes)} of ${number(REPLY_BYTES)} bytes`}
                   {...(over ? { error: `Google takes ${number(REPLY_BYTES)} bytes at most; this is ${number(bytes)}. Shorten it.` } : {})}>
              {(f) => <Textarea {...fieldProps(f)} rows={6} value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function GoogleReviews({ code }: { code: string }) {
  const test = useIsTestHotel(code);
  const [show, setShow] = useState<"all" | "unanswered">("all");
  const [matching, setMatching] = useState(false);
  const [open, setOpen] = useState<{ review: GoogleReview; deleting: boolean } | null>(null);

  /* Read when the view opens, and gone from the browser when it closes. */
  const q = useInfiniteQuery({
    queryKey: ["google-reviews", code],
    queryFn: ({ pageParam }) => getGoogleReviews(code, pageParam),
    initialPageParam: "",
    getNextPageParam: (last) => last.list?.next ?? undefined,
    enabled: !test, staleTime: 0, gcTime: 0,
  });

  if (test) {
    return <Card><CardBody className="text-sm text-grey-700">This is a test hotel: Google reviews are not used here.</CardBody></Card>;
  }
  /* A read that failed says so, in place of the list - except for one more
     page, which leaves what was read and says it under it. */
  if (q.isError && !q.isFetchNextPageError) {
    return <Card><ErrorState title="Google reviews did not load" error={q.error} onRetry={() => void q.refetch()} /></Card>;
  }
  if (!q.data) return <Skeleton className="h-64" />;

  const page = q.data.pages[0]!;
  const again = () => { setMatching(false); void q.refetch(); };

  if (!page.list) {
    return (
      <div className="space-y-3">
        <Card><CardBody className="text-sm text-grey-700">{page.reason}</CardBody></Card>
        {page.connected && page.mayMatch && <MatchCard code={code} onDone={again} />}
      </div>
    );
  }

  const read = q.data.pages.flatMap((p) => p.list?.reviews ?? []);
  const rows = show === "all" ? read : read.filter((r) => !r.reply);

  return (
    <div className="space-y-3">
      <Card>
        <CardBody className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <dt className="text-sm text-grey-600">Google's average</dt>
              <dd className="text-xl font-semibold text-ink-900 tabular">
                {page.list.average === null ? <span className="text-grey-500">{NO_DATE}</span> : `${page.list.average.toFixed(1)} of 5`}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-grey-600">Reviews on Google</dt>
              <dd className="text-xl font-semibold text-ink-900 tabular">
                {page.list.total === null ? <span className="text-grey-500">{NO_DATE}</span> : number(page.list.total)}
              </dd>
            </div>
          </dl>
          {page.mayMatch && !matching && (
            <Button size="sm" variant="secondary" onClick={() => setMatching(true)}>Change the Google profile</Button>
          )}
        </CardBody>
      </Card>

      {matching && <MatchCard code={code} onDone={again} />}

      <Card>
        <CardHeader
          title="Reviews, newest first"
          description={page.mayReply ? undefined : "Replying is for the owner, an administrator or the general manager."}
          actions={
            <Segmented value={show} onChange={setShow}
              options={[{ value: "all", label: "All" }, { value: "unanswered", label: "No reply yet" }]} />
          }
        />
        {rows.length === 0 ? (
          <EmptyState
            icon={<Star />}
            title={show === "all" ? "No reviews on Google yet" : "Every review read so far has a reply"}
          />
        ) : (
          <ul className="divide-y divide-grey-200">
            {rows.map((r) => (
              <li key={r.id} className="px-4 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink-900 break-words">{r.name ?? NO_DATE}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-grey-500 mt-0.5">
                      {r.stars === null ? NO_DATE : <><StarRating value={r.stars} /><span>{r.stars} of 5</span></>}
                      <span>{dateShort(r.writtenAt)}</span>
                      {r.changedAt && <span>changed {dateShort(r.changedAt)}</span>}
                      {r.photos > 0 && <span>{many(r.photos, "photo")}</span>}
                      {r.videos > 0 && <span>{many(r.videos, "video")}</span>}
                    </p>
                  </div>
                  {page.mayReply && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setOpen({ review: r, deleting: false })}>
                        {r.reply ? "Change the reply" : "Reply"}
                      </Button>
                      {r.reply && (
                        <Button size="sm" variant="ghost" onClick={() => setOpen({ review: r, deleting: true })}>Delete</Button>
                      )}
                    </div>
                  )}
                </div>
                {r.text && <p className="text-sm text-grey-700 mt-2 whitespace-pre-wrap break-words">{r.text}</p>}
                <Reply review={r} />
              </li>
            ))}
          </ul>
        )}
        {(q.hasNextPage || q.isFetchNextPageError) && (
          <CardBody className="flex flex-wrap items-center gap-3 border-t border-grey-200">
            <Button size="sm" variant="secondary" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              Show older reviews
            </Button>
            {q.isFetchNextPageError && (
              <p role="alert" className="text-sm text-brand-red-700">Older reviews did not load. {q.error?.message}</p>
            )}
          </CardBody>
        )}
      </Card>

      {open && (
        <ReplyDialog
          key={open.review.id} code={code} review={open.review} deleting={open.deleting}
          onClose={() => setOpen(null)} onSent={() => { setOpen(null); void q.refetch(); }}
        />
      )}
    </div>
  );
}
