import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ShieldAlert, Globe2, Check, Printer, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useCurrentHotel } from "@/lib/session";
import { useGroupSettings } from "@/modules/admin";
import { useIsTestHotel } from "@/lib/testHotel";
import { TestDocumentMark } from "@/components/app/TestHotel";
import {
  Page, PageHeader, Card, CardBody, DataTable, StatusPill, EmptyState,
  Button, Field, Input, NativeSelect, fieldProps, Dialog, DialogContent, DocPage, DocMasthead,
  DocLabel, type Column,
} from "@/components/ui";
import { describeError } from "@/components/ui/States";
import {
  getFormC, recordFormC, completeFormIII, type FormCRow, type FormCRegister,
} from "@/modules/guests/data/formC";
import {
  ForeignGuestFields, particularsPayload, PURPOSES, ID_TYPES, type Particulars,
} from "@/modules/guests/components/ForeignGuestFields";
import { peopleWords } from "@/modules/guests/components/StayCompanions";
import { idNumberProblem } from "../../../../api/src/validate.ts";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { printPage } from "@/lib/printPage";

/* The register in a file (D27-383 item 1). The passport number is masked to
   its last four by the server: a file never carries an ID number whole. */
const FORM_III_EXPORT: ExportColumn<FormCRow>[] = [
  { label: "Guest", value: (r) => r.guest },
  { label: "Nationality", value: (r) => r.nationality },
  { label: "Room", value: (r) => r.room },
  { label: "Passport number", value: (r) => r.passport, kind: "id" },
  { label: "Adults", value: (r) => r.adults, kind: "count" },
  { label: "Recorded", value: (r) => r.recorded, kind: "count" },
  { label: "Children", value: (r) => r.children, kind: "count" },
  { label: "Arrived", value: (r) => r.arrivedAt ?? r.arrived },
  { label: "Arrival due by", value: (r) => r.dueBy },
  { label: "Arrival portal numbers", value: (r) => r.arrivalNumbers.join(", ") },
  { label: "Departed", value: (r) => (r.status === "checked_out" ? r.departedAt ?? r.checkOut : "In house") },
  { label: "Departure due by", value: (r) => r.departureDueBy },
  { label: "Departure portal numbers", value: (r) => r.departureNumbers.join(", ") },
  { label: "Overdue", value: (r) => (r.overdue || r.departureOverdue ? "Yes" : null) },
];

/* ══════════════════════════════════════════════════════════════════
   FORM III (Form C until the 2025 Act, D27-25)

   Immigration and Foreigners Rules 2025, Rule 17: Form III to the FRRO
   portal within 24 hours of a foreigner's ARRIVAL, and the departure
   within 24 hours of LEAVING. The obligation is the PROPERTY's, and the
   penalty falls on the property.

   THIS SCREEN DOES NOT FILE. The portal has no upload and no API (its
   public page code, read 27 September), so the desk files by hand -
   from this register and the printed card. Saying otherwise would be
   worse than not helping: a hotel that believed the PMS had filed
   would stop filing, and find out during an inspection.

   So it is a REGISTER: who owes a filing, by when - both clocks run
   from the actual check-in and check-out - and the portal's number as
   evidence. EVERY FOREIGNER ON A STAY HAS A ROW OF THEIR OWN (D27-382):
   their details, their numbers, the stay's two clocks; a person not
   recorded is a warning, never a refusal. Each signs the printed card on
   arrival and on departure (the owner, 27 September).
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params.code ?? fallback;
}

type Kind = "arrival" | "departure";

/** A row is a person on a stay. */
const rowOf = (r: FormCRow) => `${r.reservationId}|${r.guestId}`;

/** A row's answers as the shared fields hold them (the address abroad
    comes back as home*, and is sent as the document's own address). */
const HOME: Record<string, string> = { homeAddress: "addressLine", homeCity: "city", homeCountry: "country" };
const particularsOf = (r: FormCRow): Particulars => Object.fromEntries(
  Object.entries(r)
    .filter(([, v]) => typeof v === "string" || typeof v === "boolean")
    .map(([k, v]) => [HOME[k] ?? k, typeof v === "boolean" ? (v ? "yes" : "no") : v as string]));

export default function FormCPage() {
  const hotelId = useHotel();
  const queryClient = useQueryClient();
  const [filing, setFiling] = useState<{ id: string; kind: Kind } | null>(null);
  const [reference, setReference] = useState("");
  const [editing, setEditing] = useState<FormCRow | null>(null);
  const [card, setCard] = useState<FormCRow | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["form-c", hotelId],
    queryFn: () => getFormC(hotelId),
  });

  const record = useMutation({
    mutationFn: (v: { r: FormCRow; kind: Kind; reference: string }) =>
      recordFormC(hotelId, v.r.reservationId, v.reference, v.kind,
        v.r.companion ? v.r.guestId : undefined),
    onSuccess: async () => {
      setFiling(null);
      setReference("");
      await queryClient.invalidateQueries({ queryKey: ["form-c", hotelId] });
    },
  });

  if (card) {
    return <FormIIICard hotelId={hotelId} row={card} premises={data?.premises ?? null} onBack={() => setCard(null)} />;
  }

  /* The portal's number for one filing, typed where the button was. */
  const numberEntry = (r: FormCRow, kind: Kind) =>
    filing?.id === rowOf(r) && filing.kind === kind ? (
      <div className="flex items-center gap-1.5 mt-1">
        <Input value={reference} onChange={(e) => setReference(e.target.value)}
          placeholder="Portal number" className="w-36"
          aria-label={`FRRO ${kind} number`} />
        <Button variant="primary" size="sm"
          disabled={!reference.trim() || record.isPending}
          onClick={() => record.mutate({ r, kind, reference: reference.trim() })}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setFiling(null)}>Cancel</Button>
      </div>
    ) : (
      <Button size="sm" variant="ghost" className="mt-1"
        onClick={() => { setFiling({ id: rowOf(r), kind }); setReference(""); }}>
        {(kind === "arrival" ? r.arrivalNumbers : r.departureNumbers).length
          ? "Add a number" : "Record number"}
      </Button>
    );

  const clock = (
    r: FormCRow, at: string | null, due: string, overdue: boolean, numbers: string[],
    kind: Kind,
  ) => (
    <div className="min-w-0">
      <p className="tabular text-grey-600">
        {at ? `${dateShort(at.slice(0, 10))}, ${at.slice(11)}` : "-"}
      </p>
      {numbers.length ? (
        <p className="text-2xs text-ink-900 tabular">
          <StatusPill tone="success">filed</StatusPill> {numbers.join(", ")}
        </p>
      ) : (
        <p className={cn("text-2xs tabular", overdue ? "text-danger font-medium" : "text-grey-600")}>
          <StatusPill tone={overdue ? "danger" : "warning"}>{overdue ? "overdue" : "due"}</StatusPill>{" "}
          by {due}
        </p>
      )}
      {numberEntry(r, kind)}
    </div>
  );

  const columns: Column<FormCRow>[] = [
    {
      key: "guest", header: "Guest",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate">{r.guest}</p>
          <p className="text-2xs text-grey-500 tabular">
            {r.nationality} · room {r.room} · {r.adults + r.children} in the room
          </p>
          {/* Every adult is recorded (D27-382). A warning, never a refusal. */}
          {r.recorded < r.adults && (
            <p className="text-2xs text-brand-yellow-800" data-form-iii-unrecorded>
              {peopleWords(r.adults, r.recorded)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "passport", header: "Passport", hideBelow: "md",
      cell: (r) =>
        r.passport ? (
          <span className="tabular">{r.passport}</span>
        ) : (
          /* Not hidden and not blank. No passport on record for a guest
             who must be reported is somebody's job this morning. */
          <span className="text-danger text-2xs">not on record</span>
        ),
    },
    {
      key: "arrival", header: "Arrival",
      cell: (r) => clock(r, r.arrivedAt, r.dueBy, r.overdue, r.arrivalNumbers, "arrival"),
    },
    {
      key: "departure", header: "Departure",
      cell: (r) => r.status === "checked_out"
        ? clock(r, r.departedAt, r.departureDueBy ?? "-", r.departureOverdue,
                r.departureNumbers, "departure")
        : <span className="text-2xs text-grey-500">In house</span>,
    },
    {
      key: "actions", header: "",
      cell: (r) => (
        <div className="flex items-center gap-1.5 justify-end">
          <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
            Complete details
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setCard(r)}
            aria-label={`Print the Form III card for ${r.guest}`}>
            <Printer className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        title="Form III"
        description="Foreign guests reported to the FRRO: arrival and departure, each within 24 hours (Form III, earlier called Form C)."
        exports={<ExportButtons screen="form-iii" rows={data?.rows} columns={FORM_III_EXPORT} />}
        badge={
          data ? (
            <StatusPill tone={data.overdue ? "danger" : data.due ? "warning" : "success"}>
              {data.overdue ? `${data.overdue} overdue` : `${data.due} due`}
            </StatusPill>
          ) : undefined
        }
      />

      {/* Said on the screen, not only in the code. Somebody reading this
          page must not walk away believing the filing has happened. */}
      <div className="flex items-start gap-3 rounded-lg border border-brand-yellow-100 bg-brand-yellow-50 px-4 py-3.5 mb-5">
        <ShieldAlert className="size-4 text-brand-yellow-800 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-base font-medium text-ink-900">
            This system does not file with the FRRO
          </p>
          <p className="text-sm text-grey-600 mt-0.5 leading-relaxed">
            Filing happens on the government portal, where the guest's photo
            is taken. This is a register: it names who owes a filing and
            records the number the portal gives back - one for each person in
            the room. The number is required - a register with no evidence
            reads as compliance and is not.
          </p>
        </div>
      </div>

      {/* An adult nobody has recorded may be a foreigner, and has no row
          here: said above the list (D27-382). */}
      {(data?.unrecorded ?? []).length > 0 && (
        <p className="text-sm text-brand-yellow-800 mb-5" data-form-iii-in-house>
          Adults not recorded in house, each may be a foreigner:{" "}
          {data!.unrecorded.map((u) => `room ${u.room} (${peopleWords(u.adults, u.recorded)})`).join(", ")}.
          {" "}Add them on the stay.
        </p>
      )}

      {record.isError && (
        <Card className="mb-5 border-brand-red-100 bg-brand-red-50">
          <CardBody>
            <p className="text-sm text-brand-red-700">
              {describeError(record.error).message ??
                "The filing was not recorded. Nothing was changed."}
            </p>
          </CardBody>
        </Card>
      )}

      <Card>
        <DataTable<FormCRow>
          rows={data?.rows ?? []}
          columns={columns}
          rowKey={rowOf}
          loading={isLoading}
          error={error}
          onRetry={() => refetch()}
          empty={
            <EmptyState compact icon={<Globe2 />} title="No foreign nationals have stayed"
              description="Nothing is owed to the FRRO. A guest whose nationality is anything other than IN appears here on arrival." />
          }
        />
      </Card>

      {data && data.due === 0 && data.rows.length > 0 && (
        <div className="flex items-center gap-2 mt-4 text-sm text-grey-600">
          <Check className="size-4 text-success" />
          Every foreign national on record has been filed.
        </div>
      )}

      {editing && (
        <CompleteDetails hotelId={hotelId} row={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await queryClient.invalidateQueries({ queryKey: ["form-c", hotelId] });
          }} />
      )}
    </Page>
  );
}

/* ── Complete details ─────────────────────────────────────────────── */

function CompleteDetails({
  hotelId, row, onClose, onSaved,
}: { hotelId: string; row: FormCRow; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState<Particulars>(() => particularsOf(row));
  /* GUE-5 (D27-382): the document skipped at check-in, recorded here. Sent
     only when changed: a number on file is not asked of today's rules because
     a clerk filled in another box. */
  const hadType = typeof row["idType"] === "string" ? row["idType"] : "";
  const hadNumber = row.passport ?? "";
  const [idType, setIdType] = useState(hadType);
  const [idNumber, setIdNumber] = useState(hadNumber);
  const idsOff = useCurrentHotel()?.deskRules?.idTypesOff ?? [];
  const changed = idType !== hadType || idNumber.trim() !== hadNumber;
  const wrong = !changed || !idType ? null
    : !idNumber.trim() ? "Type the document's number." : idNumberProblem(idType, idNumber);
  const save = useMutation({
    mutationFn: () => {
      const typed = particularsPayload(value);
      return completeFormIII(hotelId, row.reservationId, {
        ...typed,
        identity: changed && idType
          ? { ...typed.identity, idType, idNumber: idNumber.trim() } : typed.identity,
        ...(row.companion ? { guestId: row.guestId } : {}),
      });
    },
    onSuccess: onSaved,
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="lg" title="Complete details"
        description={`${row.guest} · ${row.nationality} · room ${row.room}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={save.isPending || wrong !== null} onClick={() => save.mutate()}>
              Save
            </Button>
          </>
        }>
        {save.isError && (
          <p className="text-sm text-brand-red-700 mb-3">
            {describeError(save.error).message ?? "Nothing was saved."}
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <Field label="Document">
            {(f) => (
              <NativeSelect {...fieldProps(f)} value={idType} onChange={(e) => setIdType(e.target.value)}>
                <option value="">Not recorded</option>
                {ID_TYPES.filter(([v]) => v === idType || !idsOff.includes(v))
                  .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field label="Number">
            {(f) => (
              <Input {...fieldProps(f)} value={idNumber} disabled={!idType}
                placeholder={idType === "passport" ? "P1234567" : "Document number"}
                onChange={(e) => setIdNumber(e.target.value)} />
            )}
          </Field>
          {wrong && <p className="sm:col-span-2 text-sm text-brand-red-700" data-id-wrong>{wrong}</p>}
        </div>
        <ForeignGuestFields value={value} onChange={setValue}
          nationality={row.nationality} idCaptured={Boolean(idType && idNumber.trim())}
          withNextDestination={row.status === "checked_out"} />
      </DialogContent>
    </Dialog>
  );
}

/* ── The card the guest signs ─────────────────────────────────────────
   Form III's own order (the Gazette, G.S.R. 596(E)), then the portal's
   other boxes, then two signature lines: on arrival and on departure
   (Rule 17(1)). A blank is a "-": the desk sees what is still to ask. */

function FormIIICard({
  hotelId, row: r, premises, onBack,
}: { hotelId: string; row: FormCRow; premises: FormCRegister["premises"]; onBack: () => void }) {
  const group = useGroupSettings(hotelId);
  /* A test hotel's Form III (the owner's D27-296 (8)): TEST · NOT VALID
     across its head, so a practice guest's card is never filed. */
  const test = useIsTestHotel(hotelId);
  const v = (x: unknown) => (x === null || x === undefined || x === "" ? "-" : String(x));
  const date = (x: unknown) => (typeof x === "string" && x ? dateShort(x) : "-");
  const [arrivedDate, arrivedTime] = (r.arrivedAt ?? "").split(" ");
  const [departedDate, departedTime] = (r.departedAt ?? "").split(" ");
  const purpose = PURPOSES.find(([k]) => k === r["purpose"])?.[1];
  const nights = Math.round(
    (new Date(r.checkOut).getTime() - new Date(r.arrived).getTime()) / 86_400_000);

  const lines: Array<[string, string] | string> = [
    "Premises",
    /* The address line already carries the town where one is set. */
    ["Name and address", [premises?.name, premises?.address
      ?? [premises?.city, premises?.state].filter(Boolean).join(", ")]
      .filter(Boolean).join(", ") || "-"],
    ["Phone of the place of stay", v(premises?.phone)],
    "Foreigner",
    ["Name in full (as in the passport)", r.guest],
    ["Nationality", r.nationality],
    ["Passport number", v(r.passport)],
    ["Visa or OCI number", v(r["visaNumber"])],
    ["Visa type", v(r["visaType"])],
    ["Contact phone in India", v(r["phoneInIndia"])],
    ["Mobile in India", v(r["mobileInIndia"])],
    ["Phone outside India", v(r["phoneAbroad"])],
    ["Mobile outside India", v(r["mobileAbroad"])],
    ["Email", v(r["email"])],
    ["Other details or remarks", v(r["remarks"])],
    "Arrival",
    ["Arrived from", v(r["arrivedFrom"])],
    ["Date of arrival", date(arrivedDate)],
    ["Time of arrival", v(arrivedTime)],
    ["Purpose of visit", r["purpose"] === "others" ? `Others: ${v(r["purposeOther"])}` : v(purpose)],
    ["Previous place of stay", v(r["previousStay"])],
    "Departure",
    ["Date of departure", date(departedDate)],
    ["Time", v(departedTime)],
    ["Next destination", v(r["nextDestination"])],
    "The portal's other boxes",
    ["Gender", typeof r["gender"] === "string"
      ? r["gender"].charAt(0).toUpperCase() + r["gender"].slice(1) : "-"],
    ["Date of birth", date(r["dateOfBirth"])],
    ["Passport issued on, at, by", [date(r["passportIssuedOn"]), v(r["passportIssuePlace"]), v(r["passportIssueCountry"])].join(" · ")],
    ["Passport expiry", date(r["passportExpiry"])],
    ["Visa issued on, at, by", [date(r["visaIssuedOn"]), v(r["visaIssuePlace"]), v(r["visaIssueCountry"])].join(" · ")],
    ["Visa expiry", date(r["visaExpiry"])],
    ["Arrived in India on, at", [date(r["arrivedInIndiaOn"]), v(r["arrivalPort"])].join(" · ")],
    ["Address abroad", [r["homeAddress"], r["homeCity"], r["homeCountry"]].filter(Boolean).join(", ") || "-"],
    ["Reference address in India", [r["refAddress"], r["refCity"], r["refState"], r["refPincode"]].filter(Boolean).join(", ") || "-"],
    ["Employed in India", r["employedInIndia"] === null || r["employedInIndia"] === undefined ? "-" : r["employedInIndia"] ? "Yes" : "No"],
    /* GU-4 (the owner, 28 September): the arrival above is the real clock
       of check-in, as the law asks; this line is the BOOKING's, worded so it
       cannot read as a second arrival date. */
    ["Length of stay", `${nights} night${nights === 1 ? "" : "s"} (booked), expected to leave ${dateShort(r.checkOut)}`],
    ["Portal number, arrival", r.arrivalNumbers.join(", ") || "-"],
    ["Portal number, departure", r.departureNumbers.join(", ") || "-"],
  ];

  return (
    /* The voucher's look, as every document (the owner, 27 September). */
    <DocPage
      toolbar={
        <>
          <Button variant="secondary" onClick={onBack}><ArrowLeft className="size-4" />Back</Button>
          <Button variant="primary" onClick={() => void printPage()}><Printer className="size-4" />Print</Button>
        </>
      }
    >
      <div data-form-iii-card>
        {test && <TestDocumentMark />}
        <DocMasthead name={premises?.name ?? "-"} group={group.name} logo={group.logo} title="Form III" />
        <p className="text-sm text-grey-600 mb-4">
          Report on a foreigner accommodated (Immigration and Foreigners Rules
          2025, Rule 17). The photograph is taken on the FRRO portal.
        </p>
        <dl className="text-sm">
          {lines.map((l) => typeof l === "string" ? (
            <DocLabel key={l} className="mt-4 mb-1 pb-1 border-b-2 border-ink-700">{l}</DocLabel>
          ) : (
            <div key={l[0]} className="grid grid-cols-[14rem_1fr] max-sm:grid-cols-1 gap-x-3 py-1 border-b border-grey-200 break-inside-avoid">
              <dt className="text-grey-500">{l[0]}</dt>
              <dd className="tabular text-ink-900">{l[1]}</dd>
            </div>
          ))}
        </dl>
        <div className="grid grid-cols-2 gap-8 mt-12 text-sm">
          <p className="border-t-2 border-ink-700 pt-1.5">Guest's signature on arrival, and date</p>
          <p className="border-t-2 border-ink-700 pt-1.5">Guest's signature on departure, and date</p>
        </div>
        <p className="text-xs text-grey-500 mt-3">
          A guest who cannot write signs with a thumb impression (Rule 17(7)).
          Keep this card; the record is kept for at least a year (Rule 17(1)).
        </p>
      </div>
    </DocPage>
  );
}
