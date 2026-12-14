import { useState } from "react";
import { useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Page, PageHeader, Card, CardHeader, CardBody, DetailList, DetailRow, Button, Skeleton,
  ErrorState, Dialog, DialogContent, Field, fieldProps, Input, Textarea, NativeSelect, toast,
} from "@/components/ui";
import { dateShort } from "@/lib/format";
import { shrinkPhoto } from "@/modules/online-checkin";
import {
  addStaffPhoto, getStaffPhotos, getStaffRecord, saveStaffRecord,
  type StaffPhotoKind, type StaffRecord, type StaffRecordFields,
} from "@/modules/admin/data/admin";

/* ══════════════════════════════════════════════════════════════════
   ONE PERSON'S RECORD (the owner, 6 December 2026; migration 304)

   Who they are beyond how they sign in: a photo, date of birth, address,
   designation, joining date, an emergency contact, and their ID.

   The server decides who sees it - the person, their property's manager
   and the owner - and who changes it - the manager and the owner. This
   page draws Edit and the photo buttons only where `mayEdit` says the
   server will take them; a person opening their own sees it read-only.

   AADHAAR is its last four digits: the box takes four, and the server
   keeps no more whatever is sent. Its photo is taken only with the first
   8 digits covered.

   THE PHOTOS are not on this server: encrypted with a hotel's own
   password and kept as a guest's ID photo is. They are fetched only when
   somebody asks to see them, and not kept in this browser. Every view of
   the ID photo is written down on the server (D14-30 ST-2).

   THE NOTICE (D14-30 ST-1): what is kept, why, and who sees it, in a
   sentence each; no consent tick (employment, DPDP Act s.7(i)). A draft
   for the lawyer (MODULE.md).
   ══════════════════════════════════════════════════════════════════ */

const DASH = "-";

/* ST-1: a draft for the lawyer. */
const STAFF_NOTICE = "These details are kept for this person's employment: who works here, "
  + "whom to call in an emergency, and proof of identity. They are seen only by this person, the "
  + "manager of the property they work at, and the owner. Every view of the ID photo is recorded.";

const ID_TYPES: [string, string][] = [
  ["aadhaar", "Aadhaar"], ["pan", "PAN card"], ["passport", "Passport"],
  ["driving_licence", "Driving licence"], ["voter", "Voter ID"], ["other", "Other"],
];
const idTypeLabel = (t: string | null) => ID_TYPES.find(([v]) => v === t)?.[1] ?? DASH;
const idNumberText = (t: string | null, n: string | null) =>
  !n ? DASH : t === "aadhaar" ? `XXXX XXXX ${n}` : n;

export default function StaffRecordPage() {
  const id = useParams().id ?? "";
  const q = useQuery({ queryKey: ["staff-record", id], queryFn: () => getStaffRecord(id) });
  const [editing, setEditing] = useState(false);

  if (q.isLoading) {
    return <Page className="max-w-4xl"><PageHeader title="Record" /><Skeleton className="h-64" /></Page>;
  }
  if (q.error || !q.data) {
    return (
      <Page className="max-w-4xl">
        <PageHeader title="Record" />
        <Card><ErrorState title="This record could not be opened" error={q.error}
                          onRetry={() => void q.refetch()} /></Card>
      </Page>
    );
  }

  const s = q.data;
  const r = s.record;
  return (
    <Page className="max-w-4xl">
      <PageHeader
        title={s.name}
        breadcrumbs={s.mayEdit ? [{ label: "People", to: "/people" }] : undefined}
        description={s.mayEdit ? r.designation ?? undefined
          : "Your record. To change anything on it, ask your manager."}
        actions={s.mayEdit ? <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button> : undefined}
      />

      <p className="mb-3 max-w-prose text-sm text-grey-600" data-staff-notice="">{STAFF_NOTICE}</p>

      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <DetailList>
              <DetailRow label="Designation">{r.designation ?? DASH}</DetailRow>
              <DetailRow label="Date of birth"><span className="tabular">{r.dateOfBirth ? dateShort(r.dateOfBirth) : DASH}</span></DetailRow>
              <DetailRow label="Joined"><span className="tabular">{r.joiningDate ? dateShort(r.joiningDate) : DASH}</span></DetailRow>
              <DetailRow label="Address"><span className="whitespace-pre-line">{r.address ?? DASH}</span></DetailRow>
            </DetailList>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Photo" />
          <CardBody>
            <PhotoBlock record={s} kind="photo" kept={r.hasPhoto} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="In an emergency" />
          <CardBody>
            <DetailList>
              <DetailRow label="Call">{r.emergencyName ?? DASH}</DetailRow>
              <DetailRow label="Relation">{r.emergencyRelation ?? DASH}</DetailRow>
              <DetailRow label="Phone"><span className="tabular">{r.emergencyPhone ?? DASH}</span></DetailRow>
            </DetailList>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="ID" />
          <CardBody className="space-y-3">
            <DetailList>
              <DetailRow label="Kind">{idTypeLabel(r.idType)}</DetailRow>
              <DetailRow label="Number"><span className="tabular">{idNumberText(r.idType, r.idNumber)}</span></DetailRow>
            </DetailList>
            <PhotoBlock record={s} kind="id-photo" kept={r.idPhotoSides !== null} />
          </CardBody>
        </Card>
      </div>

      {editing && <EditRecord record={s} onClose={() => setEditing(false)} />}
    </Page>
  );
}

/* ── A photo: shown when asked for, added or replaced by whoever edits ── */

function PhotoBlock({ record, kind, kept }: { record: StaffRecord; kind: StaffPhotoKind; kept: boolean }) {
  const qc = useQueryClient();
  const [shown, setShown] = useState<{ side: string; image: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [masked, setMasked] = useState(false);
  const isId = kind === "id-photo";
  const aadhaar = isId && record.record.idType === "aadhaar";
  const what = isId ? "the ID" : "them";

  const show = async () => {
    setBusy(true);
    try {
      setShown((await getStaffPhotos(record.id, kind)).photos);
    } catch (e) {
      toast.error("The photo could not be shown", e instanceof Error ? e.message : undefined);
    }
    setBusy(false);
  };

  /* An image is made small (and its location dropped) first; a PDF scan goes as it is. */
  const ready = (f: File) => (f.type === "application/pdf" ? Promise.resolve(f) : shrinkPhoto(f));
  const send = async () => {
    if (!front) return;
    setBusy(true);
    const res = await addStaffPhoto(record.id, kind, await ready(front), back ? await ready(back) : null, masked);
    setBusy(false);
    if (!res.ok) return toast.error("Not kept", res.reason);
    toast.success(isId ? "The ID photo is kept" : "The photo is kept");
    setFront(null); setBack(null); setMasked(false); setShown(null);
    void qc.invalidateQueries({ queryKey: ["staff-record", record.id] });
  };

  return (
    <div className="space-y-3">
      {shown ? (
        <div className="flex flex-wrap gap-3">
          {shown.map((p) => p.image.startsWith("data:application/pdf")
            ? <a key={p.side} href={p.image} target="_blank" rel="noreferrer"
                 className="text-sm text-brand-orange-700 hover:underline underline-offset-4">Open the {p.side} (PDF)</a>
            : <img key={p.side} src={p.image} alt={`${isId ? "ID" : record.name}, ${p.side}`}
                   className="max-h-56 rounded-md border border-grey-200" />)}
        </div>
      ) : kept ? (
        <Button variant="secondary" loading={busy} onClick={() => void show()}>
          {isId ? "Show the ID photo" : "Show the photo"}
        </Button>
      ) : (
        <p className="text-sm text-grey-500">{isId ? "- no photo of the ID" : "- no photo"}</p>
      )}

      {record.mayEdit && (record.photosOffered ? (
        <div className="space-y-2.5">
          <Field label={kept ? `A new photo of ${what}` : `A photo of ${what}`}
                 hint={isId ? "The front. A JPEG, a PNG or a PDF scan." : "A JPEG or a PNG."}>
            {(f) => <input {...fieldProps(f)} type="file"
                           accept={isId ? "image/jpeg,image/png,application/pdf" : "image/jpeg,image/png"}
                           className="text-sm" onChange={(e) => setFront(e.target.files?.[0] ?? null)} />}
          </Field>
          {isId && (
            <Field label="The back, if it has one">
              {(f) => <input {...fieldProps(f)} type="file" accept="image/jpeg,image/png,application/pdf"
                             className="text-sm" onChange={(e) => setBack(e.target.files?.[0] ?? null)} />}
            </Field>
          )}
          {aadhaar && (
            <label className="flex items-start gap-2.5 text-sm text-ink-900 pointer-coarse:min-h-11 cursor-pointer">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-orange cursor-pointer"
                     checked={masked} onChange={(e) => setMasked(e.target.checked)} />
              The first 8 digits of the Aadhaar number are covered in the photo
            </label>
          )}
          <Button variant="secondary" loading={busy} disabled={!front || (aadhaar && !masked)}
                  onClick={() => void send()}>
            {kept ? "Replace" : "Keep this photo"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-grey-500">
          Photos cannot be kept for this person: none of the properties they work at has its
          ID photo password and store set up on the server.
        </p>
      ))}
    </div>
  );
}

/* ── Edit ───────────────────────────────────────────────────────────── */

function EditRecord({ record, onClose }: { record: StaffRecord; onClose: () => void }) {
  const qc = useQueryClient();
  const r = record.record;
  const [f, setF] = useState<StaffRecordFields>({
    dateOfBirth: r.dateOfBirth, address: r.address, designation: r.designation,
    joiningDate: r.joiningDate, emergencyName: r.emergencyName,
    emergencyRelation: r.emergencyRelation, emergencyPhone: r.emergencyPhone,
    idType: r.idType, idNumber: r.idNumber,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof StaffRecordFields) => (v: string) => setF((o) => ({ ...o, [k]: v || null }));
  const aadhaar = f.idType === "aadhaar";

  const save = async () => {
    setBusy(true);
    const res = await saveStaffRecord(record.id, f);
    setBusy(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    toast.success(`${record.name}'s record is saved`);
    void qc.invalidateQueries({ queryKey: ["staff-record", record.id] });
    onClose();
  };

  const text = (k: keyof StaffRecordFields, label: string, extra: Record<string, unknown> = {}) => (
    <Field label={label}>
      {(p) => <Input {...fieldProps(p)} value={f[k] ?? ""} onChange={(e) => set(k)(e.target.value)} {...extra} />}
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${record.name}'s record`}
        footer={<>
          <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="lg" loading={busy} onClick={() => void save()}>Save</Button>
        </>}
      >
        <div className="space-y-3">
          {text("designation", "Designation", { maxLength: 100, placeholder: "Front office executive" })}
          <div className="grid gap-3 sm:grid-cols-2">
            {text("dateOfBirth", "Date of birth", { type: "date" })}
            {text("joiningDate", "Joined on", { type: "date" })}
          </div>
          <Field label="Address">
            {(p) => <Textarea {...fieldProps(p)} rows={3} maxLength={500} value={f.address ?? ""}
                              onChange={(e) => set("address")(e.target.value)} />}
          </Field>
          <h3 className="text-md font-semibold text-ink-900 pt-1">In an emergency</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {text("emergencyName", "Whom to call", { maxLength: 100 })}
            {text("emergencyRelation", "Their relation", { maxLength: 50, placeholder: "Mother" })}
          </div>
          {text("emergencyPhone", "Their phone", { type: "tel", maxLength: 20, placeholder: "+91 98765 43210" })}
          <h3 className="text-md font-semibold text-ink-900 pt-1">ID</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kind">
              {(p) => (
                <NativeSelect {...fieldProps(p)} value={f.idType ?? ""}
                              onChange={(e) => setF((o) => ({ ...o, idType: e.target.value || null, idNumber: null }))}>
                  <option value="">None</option>
                  {ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label={aadhaar ? "Last 4 digits" : "Number"}
                   hint={aadhaar ? "Only the last 4 digits of an Aadhaar number are kept." : undefined}>
              {(p) => <Input {...fieldProps(p)} numeric value={f.idNumber ?? ""} disabled={!f.idType}
                             maxLength={aadhaar ? 4 : 30} inputMode={aadhaar ? "numeric" : undefined}
                             onChange={(e) => set("idNumber")(aadhaar ? e.target.value.replace(/\D/g, "") : e.target.value)} />}
            </Field>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
