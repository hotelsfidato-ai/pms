import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import { AlertTriangle, Building2, Handshake, Home, Plus, Search, Users, Wallet } from "lucide-react";
import { searchBookingsFor } from "@/modules/reservations";
import { seesGuest360, guest360Path } from "@/modules/crm";
import { cn } from "@/lib/cn";
import { money, dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { Page, PageHeader, Card, FigureRow, FigureTile, DataTable, StatusPill, Avatar, EmptyState, Input, Button, type Column, type Tone } from "@/components/ui";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import { CompanyDialog, listCompanyRecords, type CompanyRow } from "@/modules/contracts";
import { listGuests, listCompanies, type GuestRecord, type CompanyRecord } from "@/modules/guests/data/directory";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* Split out of Directory.tsx on 15 September in the service-folder move
   (docs/SERVICE-FOLDERS-PLAN.md). Service: guests. Unchanged. */

/* ══════════════════════════════════════════════════════════════════
   GUESTS · COMPANIES · PROPERTIES · NOTIFICATIONS
   ROOM TYPES · RATE PLANS

   All derived. A guest is not a separate record in Stage 1 — it is
   what you get when you group stays by name, and duplicates are shown
   rather than silently merged, because the merge rules are not
   decided and a wrong merge is far harder to undo than a visible one.
   ══════════════════════════════════════════════════════════════════ */

function useHotel() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params.code ?? fallback;
}

/* ── Guests ──────────────────────────────────────────────────────── */

const GUEST_COLUMNS: Column<GuestRecord>[] = [
  {
    key: "name", header: "Guest",
    cell: (g) => (
      <div className="flex items-center gap-2.5 min-w-0">
        <Avatar name={g.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate">{g.name}</p>
          {g.possibleDuplicate && (
            <p className="text-xs text-brand-yellow-800 flex items-center gap-1 mt-0.5">
              <AlertTriangle className="size-3 text-brand-yellow" />
              overlapping stays
            </p>
          )}
        </div>
      </div>
    ),
  },
  { key: "stays", header: "Stays", numeric: true, cell: (g) => <span className="tabular">{g.stays}</span> },
  { key: "nights", header: "Nights", numeric: true, hideBelow: "sm", cell: (g) => <span className="tabular">{g.nights}</span> },
  {
    key: "last", header: "Last stay", hideBelow: "md",
    cell: (g) => (
      <div className="whitespace-nowrap">
        <p className="tabular text-grey-600">
          {g.lastStay ? dateShort(g.lastStay) : <span className="text-grey-500">first visit</span>}
        </p>
        {g.nextStay && (
          <p className="text-xs text-info tabular mt-0.5">back {dateShort(g.nextStay)}</p>
        )}
      </div>
    ),
  },
  {
    key: "sources", header: "Booked via", hideBelow: "lg",
    cell: (g) => <span className="text-grey-600 truncate">{g.sources.join(", ")}</span>,
  },
  { key: "spend", header: "Total spend", numeric: true, cell: (g) => <span className="tabular">{money(g.totalSpend)}</span> },
  {
    key: "balance", header: "Balance", numeric: true,
    cell: (g) => (
      <span className={cn("tabular font-medium", g.openBalance > 0 ? "text-danger" : g.openBalance < 0 ? "text-info" : "text-grey-500")}>
        {g.openBalance === 0 ? "-" : money(Math.abs(g.openBalance))}
      </span>
    ),
  },
];

/* The list in a file (D27-383 item 1). A balance is signed: negative is owed to the guest. */
const GUEST_EXPORT: ExportColumn<GuestRecord>[] = [
  { label: "Guest", value: (g) => g.name },
  { label: "Overlapping stays", value: (g) => (g.possibleDuplicate ? "Yes" : null) },
  { label: "Stays", value: (g) => g.stays, kind: "count" },
  { label: "Nights", value: (g) => g.nights, kind: "count" },
  { label: "Last stay", value: (g) => g.lastStay, kind: "date" },
  { label: "Next stay", value: (g) => g.nextStay, kind: "date" },
  { label: "Booked via", value: (g) => g.sources.join(", ") },
  { label: "Total spend", value: (g) => g.totalSpend, kind: "money" },
  { label: "Balance", value: (g) => g.openBalance, kind: "money" },
];

export function GuestsPage() {
  const hotelId = useHotel();
  const navigate = useNavigate();
  const role = useRole();
  /* A search, and a word while the list loads (QA GU-5: 437 names, none). */
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  /* BY PHONE TOO (UXF-28): a search of digits only, three or more, asks the
     server which guests' phones hold them - the list carries no phones. */
  const digits = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const [phone, setPhone] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setPhone(digits.length >= 3 ? digits : ""), 300);
    return () => clearTimeout(t);
  }, [digits]);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["guests", hotelId, phone],
    queryFn: () => listGuests(hotelId, phone),
  });

  const dupes = (data ?? []).filter((g) => g.possibleDuplicate);
  /* The banner's one act (UXF-28): only the names it counts, to open each. */
  const [onlyDupes, setOnlyDupes] = useState(false);
  const shown = (data ?? []).filter((g) => (digits || !q || g.name.toLowerCase().includes(q))
    && (!onlyDupes || g.possibleDuplicate));
  /* A row opens the guest (UXF-28): Guest 360 for the three who may see it
     (D21-4, PII), else All bookings searching their name, handed in memory,
     never in the address (PAT-12). */
  const sees360 = seesGuest360(role);
  const mayOpen = can(role, "view", "reservation");
  const open = (g: GuestRecord) => {
    if (sees360 && g.guestId) return navigate(guest360Path(g.guestId));
    searchBookingsFor(g.name);
    navigate(`/h/${hotelId}/reservations`);
  };

  return (
    <Page>
      <PageHeader
        title="Guests"
        description={isLoading ? "Loading…" : "Grouped by name from every stay. Repeat guests rise to the top."}
        badge={data ? <StatusPill tone="neutral">{data.length} guests</StatusPill> : undefined}
        actions={<>
          {/* A leading search mark with the words (UXF-33): a search box, not a field. */}
          <Input aria-label="Find a guest by name or phone" placeholder="Name or phone"
                 leadingIcon={<Search className="size-4" />}
                 value={search} onChange={(e) => setSearch(e.target.value)} className="w-64 max-w-full" />
          <ExportButtons screen="guests" rows={data ? shown : undefined} columns={GUEST_EXPORT}
            facts={[["Search", search.trim()], ["Sorted", "repeat guests first"],
              ...(onlyDupes ? [["Shown", "overlapping stays only"] as [string, string]] : [])]} />
        </>}
      />

      {dupes.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-brand-yellow-100 bg-brand-yellow-50 px-4 py-3.5 mb-5">
          <AlertTriangle className="size-4 text-brand-yellow shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-base font-medium text-ink-900">
              {dupes.length} name{dupes.length === 1 ? " has" : "s have"} stays that overlap
            </p>
            <p className="text-sm text-grey-600 mt-0.5">
              One person cannot be in two rooms on the same night, so either these are
              two people sharing a name or something was entered twice. Shown, not
              merged - a wrong merge is far harder to undo than a visible duplicate.
            </p>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto shrink-0" aria-pressed={onlyDupes}
            onClick={() => setOnlyDupes((o) => !o)}>
            {onlyDupes ? "Show every guest" : "Show only these"}
          </Button>
        </div>
      )}

      <Card>
        <DataTable<GuestRecord>
          rows={shown}
          columns={GUEST_COLUMNS}
          rowKey={(g) => g.id}
          loading={isLoading}
          error={error}
          onRetry={() => refetch()}
          {...(mayOpen ? { onRowClick: open } : {})}
          empty={
            q ? <EmptyState compact icon={<Users />} title="No guest found"
                  description="Try part of the surname, or the last digits of the phone." />
              : <EmptyState compact icon={<Users />} title="No guests yet"
                  description="A guest is added here the first time they are booked."
                  {...(can(role, "create", "reservation") ? { to: `/h/${hotelId}/book`, actionLabel: "New booking" } : {})} />
          }
        />
      </Card>
    </Page>
  );
}

/* ── Companies and agents ────────────────────────────────────────
   Headed "Booking sources" until 17 September — which is also the
   name of the commission list under Configuration, so the heading now
   says what the menu says (GUE-1; `nav.ts`). The history below is why
   it stopped being "Companies" alone.

   CALLED "COMPANIES" UNTIL SOMEBODY LOOKED AT IT. In hotel software a
   company is a corporate account — a firm that books rooms for its own
   staff and settles monthly on the city ledger. This screen is not that.
   It is where the business came FROM: Agoda, Expedia, Booking.com,
   go-MMT, the walk-in, the property's own site.

   The data was always right; `kind` has carried OTA / Direct /
   Corporate from the start. The NAME was wrong, and a wrong name on a
   screen is not cosmetic — it is what somebody looking for their OTA
   performance reads and moves past.

   GROUPED BY CHANNEL, because the question this screen exists to
   answer is "which OTA sent what", and that cannot be read off a list
   sorted by revenue with the channels interleaved.
   ──────────────────────────────────────────────────────────────── */

const KIND_TONE: Record<CompanyRecord["kind"], Tone> = {
  OTA: "accent",
  Direct: "info",
  Corporate: "neutral",
};

/* Order matters: OTAs first, because they are the ones with a
   commission against them and the ones somebody is checking. */
const KIND_ORDER: CompanyRecord["kind"][] = ["OTA", "Direct", "Corporate"];

const KIND_COPY: Record<CompanyRecord["kind"], { title: string; blurb: string }> = {
  OTA: {
    title: "Travel agents",
    blurb: "Booked through a channel, and charged a commission for it.",
  },
  Direct: {
    title: "Direct",
    blurb: "Straight to the property. No commission on any of it.",
  },
  Corporate: {
    title: "Corporate accounts",
    blurb: "A firm booking for its own people, settled on the city ledger.",
  },
};

const SOURCE_COLUMNS: Column<CompanyRecord>[] = [
  { key: "name", header: "Source", cell: (c) => <span className="font-medium">{c.name}</span> },
  { key: "bookings", header: "Bookings", numeric: true, cell: (c) => <span className="tabular">{c.bookings}</span> },
  { key: "nights", header: "Room nights", numeric: true, hideBelow: "sm", cell: (c) => <span className="tabular">{c.roomNights}</span> },
  {
    key: "revenue", header: "Revenue", numeric: true,
    /* No booking yet: nothing has been earned, so a dash, not ₹0. */
    cell: (c) => <span className="tabular">{c.bookings === 0 ? "-" : money(c.revenue)}</span>,
  },
  {
    key: "commission", header: "Commission", numeric: true, hideBelow: "lg",
    cell: (c) => <span className="text-grey-500">{c.commissionPct === null ? "-" : `${c.commissionPct}%`}</span>,
  },
  {
    key: "balance", header: "Owed", numeric: true,
    cell: (c) => (
      <span className={cn("tabular font-medium", c.openBalance > 0 ? "text-danger" : c.openBalance < 0 ? "text-info" : "text-grey-500")}>
        {c.openBalance === 0 ? "-" : money(Math.abs(c.openBalance))}
      </span>
    ),
  },
];

/* In a file, grouped as on screen: agents, direct, companies. A company with
   no booking yet has no revenue: a dash, never a zero. */
const COMPANY_EXPORT: ExportColumn<CompanyRecord>[] = [
  { label: "Source", value: (c) => c.name },
  { label: "Kind", value: (c) => c.kind },
  { label: "Bookings", value: (c) => c.bookings, kind: "count" },
  { label: "Room nights", value: (c) => c.roomNights, kind: "count" },
  { label: "Revenue", value: (c) => (c.bookings === 0 ? null : c.revenue), kind: "money" },
  { label: "Commission", value: (c) => c.commissionPct, kind: "percent" },
  { label: "Owed", value: (c) => c.openBalance, kind: "money" },
];

export function CompaniesPage() {
  const hotelId = useHotel();
  /* Add company (QA GU-6; D27-184, C-13): the Contracts dialog, here too. */
  const role = useRole();
  const mayAdd = can(role, "create", "company");
  /* EDIT (D27-382): the owner, an Admin and the GM, as the server's rule on
     PATCH /companies/:id; nobody else sees the button. */
  const mayEdit = can(role, "edit", "company");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CompanyRow | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["companies", hotelId],
    queryFn: () => listCompanies(hotelId),
  });
  const records = useQuery({
    queryKey: ["company-records", hotelId],
    queryFn: () => listCompanyRecords(hotelId),
    enabled: !!hotelId,
  });

  /* The list is by name, from the bookings (a booking source has no company
     behind it, so no Edit); a company with no booking here yet is added under
     Corporate accounts, or the one the duplicate refusal names could not be
     found. */
  const recordOf = new Map((records.data ?? []).map((r) => [r.name.trim().toLowerCase(), r]));
  const booked = data ?? [];
  const named = new Set(booked.map((r) => r.name.trim().toLowerCase()));
  const rows: CompanyRecord[] = [
    ...booked,
    ...(records.data ?? []).filter((r) => !named.has(r.name.trim().toLowerCase())).map((r) => ({
      id: r.id, name: r.name, kind: "Corporate" as const, bookings: 0, roomNights: 0,
      revenue: 0, openBalance: 0, commissionPct: null,
    })),
  ];
  const columns: Column<CompanyRecord>[] = mayEdit ? [...SOURCE_COLUMNS, {
    key: "edit", header: "",
    cell: (c) => {
      const record = recordOf.get(c.name.trim().toLowerCase());
      return record ? (
        <Button size="sm" variant="secondary" aria-label={`Edit ${c.name}`} onClick={() => setEditing(record)}>
          Edit
        </Button>
      ) : null;
    },
  }] : SOURCE_COLUMNS;
  const groups = KIND_ORDER
    .map((kind) => ({ kind, rows: rows.filter((r) => r.kind === kind) }))
    .filter((g) => g.rows.length > 0);

  const sum = (rs: CompanyRecord[], f: (r: CompanyRecord) => number) =>
    rs.reduce((n, r) => n + f(r), 0);

  const otaRevenue = sum(rows.filter((r) => r.kind === "OTA"), (r) => r.revenue);
  const directRevenue = sum(rows.filter((r) => r.kind === "Direct"), (r) => r.revenue);
  const total = otaRevenue + directRevenue
    + sum(rows.filter((r) => r.kind === "Corporate"), (r) => r.revenue);

  return (
    <Page>
      {/* The menu's words (GUE-1; the owner, 17 September, D17-22).
          It said "Booking sources" — the name of a different screen,
          under Configuration — so one name meant two places. */}
      <PageHeader
        title="Companies and agents"
        description="Where the business came from, and what each channel is worth."
        actions={<>
          <ExportButtons screen="companies" rows={data ? groups.flatMap((g) => g.rows) : undefined}
            columns={COMPANY_EXPORT} facts={[["Grouped", "agents, direct, companies"]]} />
          {mayAdd && (
            <Button variant="primary" leadingIcon={<Plus />} onClick={() => setAdding(true)}>
              Add company
            </Button>
          )}
        </>}
      />
      <CompanyDialog hotelId={hotelId} open={adding} onOpenChange={setAdding} />
      {editing && (
        <CompanyDialog hotelId={hotelId} company={editing} open
          onOpenChange={(o) => { if (!o) setEditing(null); }} />
      )}

      {/* THE SPLIT, before the detail. "How much of this did we pay
          commission on" is the first question, and reading it off six
          rows of a table is arithmetic somebody should not have to do.
          Percentages are of revenue that HAS a source; nothing is
          invented when the list is empty. */}
      {!isLoading && !error && total > 0 && (
        <FigureRow className="sm:grid-cols-3 mb-6">
          <FigureTile
            icon={<Handshake />} tone="orange"
            label="Through an agent"
            value={money(otaRevenue)}
            note={`${Math.round((otaRevenue / total) * 100)}% of the revenue`}
          />
          <FigureTile
            icon={<Home />} tone="blue"
            label="Direct"
            value={money(directRevenue)}
            note={`${Math.round((directRevenue / total) * 100)}% of the revenue`}
          />
          <FigureTile
            icon={<Wallet />}
            label="Owed to the property"
            value={money(sum(rows, (r) => Math.max(r.openBalance, 0)))}
            note="Across every source that owes anything"
          />
        </FigureRow>
      )}

      {error || isLoading || groups.length === 0 ? (
        <Card>
          <DataTable<CompanyRecord>
            rows={rows}
            columns={columns}
            rowKey={(c) => c.id}
            loading={isLoading}
            error={error}
            onRetry={() => refetch()}
            empty={
              <EmptyState compact icon={<Building2 />} title="No bookings yet"
                description="Each company, agent and booking site shows here once a booking comes through it." />
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.kind}>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mb-3">
                <h2 className="text-md font-semibold text-ink-900">
                  {KIND_COPY[g.kind].title}
                </h2>
                <StatusPill tone={KIND_TONE[g.kind]}>{g.rows.length}</StatusPill>
                <span className="text-sm text-grey-500">
                  {KIND_COPY[g.kind].blurb}
                </span>
                <span className="ml-auto text-sm text-grey-600 tabular">
                  {money(sum(g.rows, (r) => r.revenue))}
                  {" · "}
                  {sum(g.rows, (r) => r.bookings)} bookings
                </span>
              </div>
              <Card>
                <DataTable<CompanyRecord>
                  rows={g.rows}
                  columns={columns}
                  rowKey={(c) => c.id}
                />
              </Card>
            </section>
          ))}
        </div>
      )}

      <p className="text-xs text-grey-500 mt-4 leading-relaxed">
        Commission is charged outside this system today and prints as a dash rather
        than a zero. It fills once a channel manager is connected.
      </p>
    </Page>
  );
}
