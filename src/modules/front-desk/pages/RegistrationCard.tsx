import type { ReactNode } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button, DocBlank, DocLabel, DocMasthead, DocPage, DocFooter, DocSignature } from "@/components/ui";
import { TestDocumentMark } from "@/components/app/TestHotel";
import { useGroupSettings } from "@/modules/admin";
import { placeLine } from "@/modules/finance";
import { useDocumentTitle } from "@/lib/documentTitle";
import { useIsTestHotel } from "@/lib/testHotel";
import { moneyPrecise } from "@/lib/format";
import { getRegistrationCard, type RegistrationCard } from "../data/stays";
import { ID_WORDS } from "../flows/CheckInFlow";
import { MEAL_PLAN_CHOICES } from "../data/operations";
import { printPage } from "@/lib/printPage";

/* ══════════════════════════════════════════════════════════════════
   THE GUEST REGISTRATION CARD (the owner's D27-344, D27-345, 19 October;
   eZee's card, box for box, the owner's 3 December, lane GR)

   eZee's printed card in its order and with its labels: the hotel's address
   in lines and its contacts, then Name | GR Card No. | Folio No. | Res. No.,
   the address beside Arrival Date, Room, Departure Date, Adults, Children,
   E-Mail, Mobile | Tariff, the billing company and the travel agent each
   with its voucher, Identity | Nationality, Arrival From | Next Destination,
   a Remark to write in, the hotel's house policies as the notice over the
   Guest Signature, the box to initial for no offers, and Printed On.
   Printed from "Print registration card" on the stay, never by itself.
   Its number (GR Card No.) is given at check-in; a stay checked in before
   the cards were numbered prints a dash. Aadhaar is its last four only.
   ══════════════════════════════════════════════════════════════════ */

const region = (code: string | null) => {
  if (!code) return null;
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; }
};

/** The meal plan in the desk's own words (MEAL_PLAN_CHOICES): EP "Room only". */
const planWords = (plan: string) =>
  plan === "Room Only" ? "Room only" : MEAL_PLAN_CHOICES.find((c) => c.value === plan)?.label.split(" · ")[1] ?? plan;

/** Lines, one under another; none, null (a dash in its box). */
const lines = (...parts: (string | null | undefined)[]) => {
  const kept = parts.filter(Boolean);
  return kept.length ? kept.map((l, i) => <span key={i} className="block">{l}</span>) : null;
};

/** One labelled box, as eZee's card: a label over its value. */
function Box({ label, children, after, className = "" }: {
  label: string; children?: ReactNode; className?: string;
  /** A second labelled line under the value: the company's GSTIN. */
  after?: ReactNode;
}) {
  return (
    <div className={`px-3 py-1.5 min-w-0 ${className}`}>
      <DocLabel>{label}</DocLabel>
      <div className="mt-0.5 text-sm font-semibold break-words">{children ?? "-"}</div>
      {after}
    </div>
  );
}

/** An e-mail may break after its @ in a narrow box, never mid-word. */
const mail = (e: string | null | undefined) => e?.replace("@", "@\u200b");

/** A row of the card's grid, on hairlines: eZee's two halves, ~45% and ~55%. */
const Row = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-[9fr_11fr] divide-x divide-grey-200 border-b border-grey-200">{children}</div>
);

/** Boxes side by side inside a half. */
const Cells = ({ cols, children }: { cols: string; children: ReactNode }) => (
  <div className={`grid ${cols} divide-x divide-grey-200`}>{children}</div>
);

export function RegistrationCardSheet({ card, test, hotelCode, label }: {
  card: RegistrationCard; test: boolean; hotelCode: string;
  /** Settings › Documents' sample: SAMPLE · NOT VALID (D27-348). */
  label?: string;
}) {
  const { hotel, stay, guest } = card;
  const group = useGroupSettings(hotelCode);
  /* The town once (FI-16), as the invoice prints it: the footer's fallback. */
  const place = placeLine(hotel.address, hotel.city, hotel.state);
  const office = group.office;
  /* The hotel's address in lines, as eZee: each part of the address, then
     the town, state and pincode the address does not already name (FI-16). */
  const addr = hotel.address ?? "";
  const named = (part: string | null) => !!part && addr.toLowerCase().includes(part.toLowerCase());
  const hotelLines = [...addr.split(", "), ...(named(hotel.city) ? [] : [hotel.city, hotel.state]),
    named(hotel.pincode) ? null : hotel.pincode];
  const a = guest.address;
  /* The company's and the agent's own boxes: name and voucher, then e-mail and
     phone. Neither has a country stored, so eZee's country line is left out. */
  const party = (p: { email: string | null; phone: string | null } | null) => (
    <Cells cols="grid-cols-2">
      <Box label="E-Mail">{mail(p?.email)}</Box>
      <Box label="Phone">{p?.phone}</Box>
    </Cells>
  );
  return (
    <div className="text-ink-700" data-registration-card>
      {test && <TestDocumentMark {...(label ? { label } : {})} />}
      {/* ONE logo, the hotel's own, else the group's (the owner, 2 December, as the invoice). */}
      <DocMasthead logo={group.hotelLogo ?? group.groupLogo} name={hotel.name} group={group.name}
        title="Registration Card" />

      {/* eZee's masthead: the address in lines on the left, the contacts on
          the right. No fax is stored, so none is printed. */}
      <div className="grid grid-cols-[9fr_11fr] gap-6 text-xs leading-[1.5] text-grey-500 -mt-1 mb-3" data-registration-hotel>
        <div>
          {lines(...hotelLines)}
          {!test && <p className="text-ink-700">GSTIN <span className="font-semibold tabular">{hotel.gstin ?? "-"}</span></p>}
        </div>
        <div>
          {hotel.website && <p>URL : {hotel.website}</p>}
          {hotel.email && <p>Email : {hotel.email}</p>}
          {hotel.phone && <p>Phone : {hotel.phone}</p>}
        </div>
      </div>

      <div className="border-t-2 border-ink-700">
        <Row>
          <Box label="Name">{[guest.title, guest.name].filter(Boolean).join(" ")}</Box>
          <Cells cols="grid-cols-[5fr_4fr_6fr]">
            <Box label="GR Card No.">{card.grCardNo ?? "-"}</Box>
            <Box label="Folio No.">{card.folioNo ?? "-"}</Box>
            <Box label="Res. No.">{stay.reference}</Box>
          </Cells>
        </Row>
        <Row>
          <Box label="Address">{lines(a.line, a.city, [a.state, a.pincode].filter(Boolean).join(" "), region(a.country))}</Box>
          <div className="divide-y divide-grey-200">
            <Cells cols="grid-cols-2">
              <Box label="Arrival Date">{stay.arrival}</Box>
              <Box label="Room">{stay.room ? `${stay.room} - ${stay.roomType}` : "-"}</Box>
            </Cells>
            <Cells cols="grid-cols-[2fr_1fr_1fr]">
              <Box label="Departure Date">{stay.departure}</Box>
              <Box label="Adults">{stay.adults}</Box>
              <Box label="Children">{stay.children}</Box>
            </Cells>
          </div>
        </Row>
        <div className="border-b border-grey-200">
          <Box label="E-Mail">{mail(guest.email)}</Box>
        </div>
        <Row>
          {/* The guest record holds one number: eZee's Mobile. */}
          <Box label="Mobile">{guest.phone}</Box>
          <Box label="Tariff">
            {card.rate === null ? "-" : moneyPrecise(Number(card.rate))}
            {stay.plan && ` (${planWords(stay.plan)})`}
          </Box>
        </Row>
        <Row>
          <div>
            {/* Company and GSTIN always printed, blank when none (the owner,
                2 December). Not on a test hotel's card: no GSTIN there at all
                (D27-296 (8)). No company voucher is stored: a line to write on. */}
            <Cells cols="grid-cols-[2fr_1fr]">
              {/* Its GSTIN on a line under the name, so the card stays one page. */}
              <Box label="Direct Billing Company" after={!test && (
                <div className="mt-1 flex items-baseline gap-2">
                  <DocLabel>GSTIN</DocLabel>
                  <span className="min-w-0 flex-1 text-sm font-semibold tabular">{card.company?.gstin ?? <DocBlank />}</span>
                </div>
              )}>{card.company?.name ?? <DocBlank />}</Box>
              <Box label="Voucher No."><DocBlank /></Box>
            </Cells>
            {party(card.company)}
          </div>
          <div>
            <Cells cols="grid-cols-[2fr_1fr]">
              <Box label="Travel Agent">{card.agent?.name}</Box>
              <Box label="Voucher No.">{card.agent?.voucher}</Box>
            </Cells>
            {party(card.agent)}
          </div>
        </Row>
        <Row>
          <Box label="Identity">
            {guest.idType ? `${ID_WORDS[guest.idType] ?? guest.idType}${guest.idNumber ? ` - ${guest.idNumber}` : ""}` : "-"}
          </Box>
          <Box label="Nationality">{region(guest.nationality)}</Box>
        </Row>
        {/* D27-382: every adult in the room. Their ID as the guest's above. */}
        {card.companions.length > 0 && (
          <div className="border-b border-grey-200 px-3 py-2" data-registration-companions>
            <DocLabel>Other adults in the room</DocLabel>
            <ul className="mt-0.5 text-sm font-semibold">
              {card.companions.map((c, i) => (
                <li key={i}>
                  {c.name} · {region(c.nationality)} · {c.idType
                    ? `${ID_WORDS[c.idType] ?? c.idType}${c.idNumber ? ` - ${c.idNumber}` : ""}` : "-"}
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* One box each: the place is stored as one line, not Place, City, State. */}
        <Row>
          <Box label="Arrival From">{card.arrivedFrom}</Box>
          <Box label="Next Destination">{card.nextDestination}</Box>
        </Row>
        {/* Blank, to write in (D27-345): a booking's notes can be internal. */}
        <div className="border-b border-grey-200 px-3 py-1.5 h-14" data-registration-remark>
          <DocLabel>Remark</DocLabel>
        </div>
      </div>

      {card.housePolicies.length > 0 && (
        <section className="mt-3 break-inside-avoid" data-registration-policies>
          <DocLabel>Notice</DocLabel>
          <ul className="mt-1 list-disc pl-5 text-xs leading-[1.5] text-ink-700">
            {card.housePolicies.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </section>
      )}

      <div className="break-inside-avoid">
        {/* Room to sign over the line, its label under it (the owner, 2 December),
            beside the box for no offers so the card stays one page. */}
        <div className="mt-2 grid grid-cols-2 items-end gap-6">
        <DocSignature label="Guest Signature" />
        <div className="flex items-center justify-between gap-4 border border-grey-200 rounded-md px-3 py-2.5">
          <p className="text-xs">
            {hotel.name} regularly has special offers and promotions. If you would prefer not to receive
            this information, please initial in this box.
          </p>
          <div className="size-9 shrink-0 border border-ink-700" />
        </div>
        </div>

        <DocFooter
          name={group.name ?? hotel.name}
          left={office?.address ?? place}
          right={<span data-registration-printed>Printed On: {card.printedAt}</span>}
        />
      </div>
    </div>
  );
}

export default function RegistrationCardPage() {
  const { code = "", id = "" } = useParams();
  const card = useQuery({ queryKey: ["registration-card", code, id], queryFn: () => getRegistrationCard(code, id) });
  const test = useIsTestHotel();
  useDocumentTitle("Registration card");

  return (
    <DocPage
      toolbar={
        <Button variant="primary" onClick={() => void printPage()} disabled={!card.data} data-registration-print>
          <Printer className="size-4" />
          Print
        </Button>
      }
    >
      {card.data ? (
        <RegistrationCardSheet card={card.data} test={test} hotelCode={code} />
      ) : card.isError ? (
        <p className="text-sm text-brand-red-700">The registration card could not be read. Try again.</p>
      ) : (
        <p className="text-sm text-grey-600">One moment…</p>
      )}
    </DocPage>
  );
}
