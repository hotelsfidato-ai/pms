import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { Link2, Mail, MessageCircle, Star } from "lucide-react";
import { dateShort, dateTime, NO_DATE } from "@/lib/format";
import {
  Page, PageHeader, Card, CardBody, CardHeader, Button, Input, InfoButton, Segmented,
  DataTable, type Column, StatusPill, Skeleton, ErrorState, EmptyState, toast,
} from "@/components/ui";
import {
  getReviews, setReviewLink, askForReview, type Departure,
} from "@/modules/reputation/data/reputation";
import { GoogleReviews } from "@/modules/reputation/components/GoogleReviews";
import { getModules } from "@/data/repositories";
import { NOTHING_SENT, useIsTestHotel } from "@/lib/testHotel";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* Who left and who was asked, in a file (D27-383 item 1). Nobody asked is a dash. */
const DEPARTURE_EXPORT: ExportColumn<Departure>[] = [
  { label: "Booking", value: (d) => d.reference },
  { label: "Guest", value: (d) => d.guest },
  { label: "Phone", value: (d) => d.phone },
  { label: "Email", value: (d) => d.email },
  { label: "Arrived", value: (d) => d.arrived, kind: "date" },
  { label: "Left", value: (d) => d.departed, kind: "date" },
  { label: "Group's lead", value: (d) => d.leadReference },
  { label: "Asked", value: (d) => (d.askStatus === "sent" ? "Sent" : d.askStatus === "failed" ? "Failed" : null) },
  { label: "By", value: (d) => (d.askChannel === "whatsapp" ? "WhatsApp" : d.askChannel === "email" ? "Email" : null) },
  { label: "Asked at", value: (d) => d.askedAt, kind: "datetime" },
  { label: "Detail", value: (d) => d.askDetail },
];

/* ══════════════════════════════════════════════════════════════════
   REVIEWS — who was asked, who has not been, and what came back

   The owner's D18-14. Three things on this screen and nothing else.

   ⚠ THE GROUP'S REVIEW LINK DOES NOT EXIST YET, and this screen is
   written so that a person reading it cannot come away thinking it does.
   The link shows a DASH, the same as any figure nobody has set. There is
   no example address in the box, no greyed-out suggestion and no
   "https://g.page/..." placeholder - somebody would copy it. Until a link
   is typed in, no row offers to send, and the card at the top says so in
   one sentence.

   AND NOTHING IS PULLED IN. No Google, no TripAdvisor, no booking sites
   (D18-14). "What came back" is therefore the state of the ASK, not a
   rating - and the last card says that where somebody would go looking
   for the reviews themselves, rather than leaving them to wonder.

   NOT ASKED IS A DASH TOO, not "Pending". Pending reads as if something
   were already on its way.
   ══════════════════════════════════════════════════════════════════ */

/** What a person reads for the state of the ask. */
function AskState({ row }: { row: Departure }) {
  /* grey-500: the dash of a figure not held (ink-400 is no token, so it
     drew in the cell's own ink). */
  if (row.askStatus === null) return <span className="text-grey-500">{NO_DATE}</span>;
  if (row.askStatus === "sent") {
    return <StatusPill tone="success">Asked</StatusPill>;
  }
  return <StatusPill tone="danger">Did not go</StatusPill>;
}

export default function ReviewsPage() {
  const { code = "" } = useParams<{ code: string }>();
  const qc = useQueryClient();
  const [typed, setTyped] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  /* NOTHING LEAVES A TEST HOTEL (the owner's D27-296 (4)): the asks are
     shown off, with the sentence the server refuses a send with (409). */
  const test = useIsTestHotel(code);
  /* GOOGLE REVIEWS IS A SWITCH PER HOTEL, OFF (D22D-9; the menu's own read
     of the switches). Off, this page is as it was: no second view, and
     Google is never asked. On, its reviews are a view of their own, read
     when it is opened. */
  const modules = useQuery({
    queryKey: ["modules", code], queryFn: () => getModules(code), enabled: !!code, staleTime: 5 * 60_000,
  });
  const googleOn = modules.data?.["google_reviews"] === true;
  const [params, setParams] = useSearchParams();
  const google = googleOn && params.get("view") === "google";

  const q = useQuery({
    queryKey: ["reviews", code],
    queryFn: () => getReviews(code),
    enabled: !!code,
  });

  const refresh = () => void qc.invalidateQueries({ queryKey: ["reviews", code] });

  const saveLink = async (url: string) => {
    const out = await setReviewLink(code, url);
    if (!out.ok) { toast.error(out.reason); return; }
    toast.success(url.trim() === ""
      ? "The review link is cleared. Nothing will be sent until there is one."
      : "The review link is saved.");
    setTyped(null);
    refresh();
  };

  const ask = async (row: Departure, channel: "whatsapp" | "email") => {
    setSending(`${row.id}:${channel}`);
    const out = await askForReview(code, row.id, channel);
    setSending(null);
    if (!out.ok) { toast.error(out.reason); return; }
    toast.success(`${row.guest} has been asked for a review.`);
    refresh();
  };

  const body = (() => {
    if (q.data === undefined) {
      if (q.isError) {
        return (
          <Card><ErrorState
            title="Reviews did not load"
            error={q.error}
            onRetry={() => void q.refetch()}
          /></Card>
        );
      }
      return <Skeleton className="h-64" />;
    }

    const page = q.data;
    /* THE TWO THINGS THAT STOP A SEND, and each says its own sentence.
       Asked here as well as on the server, because a button that cannot
       work should not be drawn at all. */
    const noLink = page.link === null;
    const mayActuallySend = page.mayAsk && page.canSend && !noLink;

    const columns: Column<Departure>[] = [
      {
        key: "guest", header: "Guest",
        cell: (r) => (
          <div>
            <div className="font-medium text-ink-900">{r.guest}</div>
            <div className="text-xs text-grey-500 tabular">{r.reference}</div>
          </div>
        ),
      },
      {
        key: "departed", header: "Left", numeric: true, width: "w-[120px]",
        cell: (r) => dateShort(r.departed),
      },
      {
        key: "stay", header: "Stay", hideBelow: "md", numeric: true,
        cell: (r) => `${dateShort(r.arrived)} - ${dateShort(r.departed)}`,
      },
      {
        key: "asked", header: "Review asked", width: "w-[160px]",
        cell: (r) => (
          <div>
            <AskState row={r} />
            {r.askedAt && (
              <div className="text-xs text-grey-500 mt-0.5">{dateTime(r.askedAt)}</div>
            )}
            {r.askStatus === "failed" && r.askDetail && (
              <div className="text-xs text-brand-red-700 mt-0.5">{r.askDetail}</div>
            )}
          </div>
        ),
      },
      {
        key: "ask", header: "", width: "w-[200px]",
        cell: (r) => {
          /* Once per group, at its lead guest's room (D22-10). */
          if (r.leadId && r.leadId !== r.id) {
            return (
              <p className="text-xs text-grey-500 sm:text-right">
                The group is asked once, at {r.leadReference ?? "its lead room"}.
              </p>
            );
          }
          /* In a test hotel, drawn off for whoever may ask, rather than
             hidden: the reason is the card above (Rule 6). */
          if (!mayActuallySend && !(test && page.mayAsk)) return null;
          return (
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {/* A way is offered only where the booking carries an address
                  for it. Offering both and refusing one afterwards tells
                  somebody after the press what they could have known
                  before it. */}
              <Button
                size="sm" variant="secondary"
                disabled={test || !r.phone || sending !== null}
                loading={sending === `${r.id}:whatsapp`}
                onClick={() => void ask(r, "whatsapp")}
              >
                <MessageCircle className="size-4" aria-hidden />
                WhatsApp
              </Button>
              <Button
                size="sm" variant="secondary"
                disabled={test || !r.email || sending !== null}
                loading={sending === `${r.id}:email`}
                onClick={() => void ask(r, "email")}
              >
                <Mail className="size-4" aria-hidden />
                Email
              </Button>
            </div>
          );
        },
      },
    ];

    return (
      /* Cards 12px apart (the Rhythm Rule). */
      <div className="space-y-3">
        {/* ── nothing sends at all yet ───────────────────────────── */}
        {test ? (
          <Card>
            <CardBody className="text-sm text-grey-700">{NOTHING_SENT}</CardBody>
          </Card>
        ) : !page.canSend && page.notConnected && (
          <Card>
            <CardBody className="text-sm text-grey-700">{page.notConnected}</CardBody>
          </Card>
        )}

        {/* ── the link ───────────────────────────────────────────── */}
        <Card>
          {/* The section's note behind an (i), the same words (the owner, D27-82). */}
          <CardHeader>
            <div className="flex items-center gap-1 min-w-0">
              <h3 className="text-md font-semibold text-ink-900">The review link</h3>
              <InfoButton>{"The address a guest is sent to leave their review."}</InfoButton>
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            <dl className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
              <dt className="text-grey-500">This property sends:</dt>
              <dd className="font-medium text-ink-900 break-all">
                {page.link ?? <span className="text-grey-500">{NO_DATE}</span>}
              </dd>
            </dl>

            {page.link === null ? (
              <p className="text-sm text-grey-700">
                No review link has been set for this property, so nobody can be
                asked for a review yet. This hotel's own Google review link has not been given.
                Nothing is sent until somebody pastes one here.
              </p>
            ) : (
              <p className="text-xs text-grey-500">
                Set by {page.linkSetBy ?? NO_DATE}
                {page.linkSetAt ? ` on ${dateTime(page.linkSetAt)}` : ""}.
              </p>
            )}

            {page.maySetLink ? (
              <div className="flex flex-wrap gap-2 items-end">
                {/* 18rem was wider than a phone's card, so the box pushed
                    the page sideways at 390px; it takes the whole line
                    there and sits beside its buttons from 640px. */}
                <div className="w-full sm:w-auto sm:min-w-[18rem] sm:flex-1">
                  <label
                    htmlFor="review-link"
                    className="block text-sm font-medium text-grey-700 mb-1.5"
                  >
                    Paste the link
                  </label>
                  <Input
                    id="review-link"
                    /* NO PLACEHOLDER THAT LOOKS LIKE A LINK. Somebody would
                       copy it out, and it would go to a guest. */
                    placeholder=""
                    inputMode="url"
                    value={typed ?? page.link ?? ""}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                </div>
                <Button
                  onClick={() => void saveLink(typed ?? page.link ?? "")}
                  disabled={typed === null}
                >
                  <Link2 className="size-4" aria-hidden />
                  Save the link
                </Button>
                {page.link !== null && (
                  <Button variant="ghost" onClick={() => void saveLink("")}>
                    Clear it
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-sm text-grey-700">
                Setting this is for the owner or an administrator. Ask one of
                them.
              </p>
            )}
          </CardBody>
        </Card>

        {/* ── who was asked, who has not been ────────────────────── */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-1 min-w-0">
              <h3 className="text-md font-semibold text-ink-900">Departures</h3>
              <InfoButton>{`Guests who left in the last ${page.daysBack} days. A guest is asked after they have gone, never before.`}</InfoButton>
            </div>
          </CardHeader>
          {/* Straight in the card, which draws the frame: inside a body it
              drew a second one. */}
          <DataTable
            columns={columns}
            rows={page.departures}
            rowKey={(r) => r.id}
            className="border-0 rounded-t-none"
            empty={
              <EmptyState
                icon={<Star />}
                title="Nobody has left in the last 30 days"
                description="A guest can be asked for a review once they have checked out."
              />
            }
          />
        </Card>

        {/* ── what came back ─────────────────────────────────────── */}
        <Card>
          <CardHeader title="What guests wrote" />
          <CardBody className="text-sm text-grey-700">
            {googleOn ? (
              <>
                Reviews left on Google are under Google reviews, above. Those on
                TripAdvisor and the booking sites are not read into this system.
                Open the site itself to read them.
              </>
            ) : (
              <>
                Reviews left on Google, TripAdvisor and the booking sites are not
                read into this system. Nothing is pulled in from anywhere, so this
                screen can say who was asked and cannot say what they wrote. Open
                the site itself to read them.
              </>
            )}
          </CardBody>
        </Card>
      </div>
    );
  })();

  return (
    <Page>
      <PageHeader
        title="Reviews"
        description={google ? "This hotel's reviews on Google, as Google sends them."
          : "Ask a guest for a review after they have left, and see who has been asked."}
        actions={googleOn && (
          <Segmented
            value={google ? "google" : "asking"}
            onChange={(v) => setParams(v === "google" ? { view: "google" } : {}, { replace: true })}
            options={[{ value: "asking", label: "Asking guests" }, { value: "google", label: "Google reviews" }]}
          />
        )}
        /* No file of Google's reviews: Fidato keeps none of them. */
        exports={!google && <ExportButtons screen="reviews" rows={q.data?.departures} columns={DEPARTURE_EXPORT}
                    facts={[["Period", q.data && `left in the last ${q.data.daysBack} days`]]} />}
      />
      {google ? <GoogleReviews key={code} code={code} /> : body}
    </Page>
  );
}
