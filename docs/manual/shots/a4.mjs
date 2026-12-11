// The guest's bill (A4): its pictures, taken as ONE RUN on the local demo
// through a test stay's bill, the front desk's cash drawer and the Finance
// screens. Each: id (docs/manual/img/<id>.png), who signs in (a test
// sign-in's label), the address, the steps a person takes, and the numbered
// arrows - whose numbers match the numbered list under the picture.
//
// Needs: the local web and API, and fresh test data made first (9 Oct 2026,
// the demo's business date then), all with made-up names:
//   - "A4 Test Traders", a company with credit allowed (as the GM:
//     POST /api/hotels/5EL/companies {name, kind: corporate, creditAllowed: true})
//   - "A4 Test Kulkarni", a walk-in in a Deluxe room, 2 nights, checked in to
//     room 305 (as Reception: POST /bookings, then /stays/:id/check-in)
//   - "A5 Test More", the same, room 304 (for the offline picture; A5 checks it out)
//   - Reception's and the Hotel Manager's drawers both closed.
// Put the two stays' ids below. The run posts charges, a reversal, a
// correction, a split, payments and a check-out on A4 Test Kulkarni only, runs
// Reception's drawer from open to close (handing the float to the Hotel
// Manager, whose drawer then opens and closes on it), records a company's
// payment from A4 Test Traders, and issues a tax invoice and a credit note
// for A4 Test Kulkarni. Nothing else is touched.
// Taken by: CDP_PORT=9342 node docs/manual/tools/shoot.mjs a4 [ids...]

const KULKARNI = process.env.A4_STAY ?? "a551c684-aaa9-4b75-8f4b-011ca36af514";   // A4 Test Kulkarni, room 305 (made again 20 Oct for D27-344)
const MORE = "b454d1c4-74d9-49f8-9ec4-38e7491315ac";       // A5 Test More, room 304
const STAY = `/h/5EL/in-house?res=${KULKARNI}`;
const TOAST = "css:[role=region] [role=status]";
const SLOW = 45000;
/* A native select, chosen as a person would: React hears the change. */
const pick = (css, value) => `(() => { const s = document.querySelector(${JSON.stringify(css)});
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)});
  s.dispatchEvent(new Event('change', { bubbles: true })); })()`;
/* The stay panel, open on its Bill tab. */
const openBill = [
  { waitFor: `text:${process.env.A4_REF ?? "FH-5EL-2610-5057"}`, ms: SLOW }, { clickIf: "text:Got it" },
  { click: "text:Settle and check out" }, { waitFor: "css:[data-bill-closing]", ms: SLOW }, { wait: 9000 },
];
const DLG = "css:[role=dialog] [role=dialog], [role=alertdialog]";

/* The walk-in set-up of A4-06m (21 Nov, D27-399): the form's fields set as a person would (a5.mjs). */
const FINDF = `const find = (t, nth = 0) => { const l = [...document.querySelectorAll('label')]
  .filter((l) => l.firstChild && l.firstChild.textContent.trim() === t)[nth];
  if (!l) throw new Error('No field ' + t); return document.getElementById(l.htmlFor); };
  const put = (el, v) => {
    if (el instanceof HTMLSelectElement) {
      const o = [...el.options].find((o) => o.textContent.trim() === v);
      if (!o) throw new Error('No choice ' + v); v = o.value;
    }
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  };`;
const SETF = (label, value) =>
  ({ eval: `(() => { ${FINDF} put(find(${JSON.stringify(label)}), ${JSON.stringify(value)}); })()` });
const DAYF = (label, days) => ({ eval: `(() => { ${FINDF}
  window.__bd ??= find('Arrival').value;
  const d = new Date(window.__bd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + ${days});
  put(find(${JSON.stringify(label)}), d.toISOString().slice(0, 10)); })()` });

export const SHOTS = [
  /* A4 Test Kulkarni in room 305 for 2 nights (the guest of the chapter's other pictures), made through
     the Rooms screen's walk-in form on the demo of 11 Oct; run by name: shoot.mjs a4 A4-S6m. */
  { id: "A4-S6m", title: "set-up: A4 Test Kulkarni, a walk-in into room 305, 2 nights, checked in", as: "Reception", noShot: true,
    path: "/h/5EL/stay",
    steps: [
      { waitFor: "css:[data-room-tile='305']", ms: SLOW }, { waitFor: "css:[data-tile-guest]", ms: SLOW }, { wait: 2500 },
      { click: "css:[data-room-tile='305']" }, { waitFor: "text:A walk-in into room 305", ms: 30000 }, { wait: 1500 },
      { type: ["css:input[placeholder='Anil Sharma']", "A4 Test Kulkarni"] },
      SETF("Phone", "98200 00405"), DAYF("Departure", 2), { wait: 500 }, { waitFor: "text:Save booking", ms: 30000 }, { wait: 300 },
      SETF("Document", "Aadhaar"), { wait: 300 }, SETF("Number", "4567 8901 2341"), { wait: 800 },
      { click: "text:Check in now" }, { waitFor: "text:Open the booking", ms: SLOW }, { wait: 1500 },
    ] },
  /* ── Finance: where the screens are ─────────────────────────────── */
  {
    id: "A4-01", title: "Folios: every open bill", as: "General Manager",
    path: "/h/5EL/folios",
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:A5 Test Pawar", ms: SLOW }, { wait: 1500 }],
    marks: [
      { n: 1, at: "css:a[href='/h/5EL/folios']", side: "right" },
      { n: 2, at: "text:Outstanding", side: "bottom" },
      { n: 3, at: "text:Overpaid", nth: 0, side: "bottom" },
      { n: 4, at: "text:guests overpaid", side: "bottom" },
      { n: 5, at: "text:A5 Test Pawar", side: "right" },
      { n: 6, at: "text:PDF", side: "bottom" },
      { n: 7, at: "text:Excel", side: "bottom" },
    ],
  },
  {
    id: "A4-02", title: "The Finance section of the menu", as: "General Manager",
    path: "/h/5EL/folios",
    steps: [{ waitFor: "text:A5 Test Pawar", ms: SLOW },
      { eval: "document.querySelector(\"a[href='/coming-soon/payments']\").scrollIntoView({block:'end'})" }, { wait: 500 }],
    marks: [
      { n: 1, at: "css:a[href='/h/5EL/cashiering']", side: "right" },
      { n: 2, at: "css:a[href='/h/5EL/cash-deposits']", side: "right" },
      { n: 3, at: "css:a[href='/h/5EL/city-ledger']", side: "right" },
      { n: 4, at: "css:a[href='/h/5EL/form-c']", side: "right" },
      { n: 5, at: "css:a[href='/coming-soon/payments']", side: "right" },
    ],
  },

  /* ── The drawer before the first cash ───────────────────────────── */
  {
    id: "A4-20", title: "Cashiering: no drawer open yet", as: "Reception",
    path: "/h/5EL/cashiering",
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:No drawer open", ms: SLOW }],
    marks: [
      { n: 1, at: "text:Nothing was handed to you", side: "right" },
      { n: 2, at: "label:Number of ₹500 notes", side: "bottom" },
      { n: 3, at: "text:Count a float to open by hand", side: "right" },
    ],
  },

  /* ── The bill as it stands after check-in ───────────────────────── */
  {
    id: "A4-03", title: "The Bill tab after check-in", as: "Reception",
    path: STAY, steps: openBill,
    marks: [
      { n: 1, at: "css:[data-bill-headline] p", side: "right" },
      { n: 2, at: "text:Room 305 · 1 night", side: "bottom" },
      { n: 3, at: "css:[data-charges-to-come]", side: "left" },
      { n: 4, at: "text:Charged", side: "top" },
    ],
  },
  {
    id: "A4-04", title: "The foot of the bill: the buttons, and Check out with its reason", as: "Reception",
    steps: [{ scroll: "css:[data-checkout]" }, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Total charges", side: "left" },
      { n: 2, at: "text:Add charge", side: "top" },
      { n: 3, at: "text:Settle", side: "top" },
      { n: 4, at: "text:Proforma bill", side: "top" },
      { n: 5, at: "text:Split the bill", side: "top" },
      { n: 6, at: "css:[data-checkout-reason]", side: "left" },
    ],
  },

  /* ── A charge ───────────────────────────────────────────────────── */
  {
    id: "A4-05", title: "Post a charge", as: "Reception",
    steps: [
      { click: "text:Add charge" }, { waitFor: "text:Post a charge" },
      { eval: pick("[role=dialog] select", "Laundry") },
      { type: ["css:input[placeholder='Two coffees, room service']", "Laundry, 3 shirts"] },
      { type: ["css:[role=dialog] input[placeholder='0']", "250"] },
      { waitFor: "text:Taxable - GST 5%", ms: 15000 }, { wait: 500 },
    ],
    marks: [
      { n: 1, at: "css:[role=dialog] select", side: "right" },
      { n: 2, at: "css:input[placeholder='Two coffees, room service']", side: "right" },
      { n: 3, at: "css:[role=dialog] input[placeholder='0']", side: "right" },
      { n: 4, at: "css:[data-charge-rate]", side: "right" },
      { n: 5, at: "text:CGST 2.5%", side: "left" },
      { n: 6, at: "text:Post charge", side: "bottom" },
    ],
  },
  { id: "A4-05b", title: "Post it, then two more: room-service coffee, and a minibar water posted by mistake", as: "Reception", noShot: true,
    steps: [
      { click: "text:Post charge" }, { waitFor: TOAST, ms: 15000 }, { wait: 2500 },
      { click: "text:Add charge" }, { waitFor: "text:Post a charge" },
      { eval: pick("[role=dialog] select", "Food") },
      { type: ["css:input[placeholder='Two coffees, room service']", "Two coffees, room service"] },
      { type: ["css:[role=dialog] input[placeholder='0']", "180"] },
      { waitFor: "text:Taxable - GST 5%", ms: 15000 },
      { click: "text:Post charge" }, { wait: 3500 },
    ] },
  { id: "A4-05c", title: "And a minibar water, posted by mistake", as: "Reception", noShot: true,
    path: STAY, steps: [...openBill,
      { click: "text:Add charge" }, { waitFor: "text:Post a charge" },
      { eval: pick("[role=dialog] select", "Miscellaneous") },
      { type: ["css:input[placeholder='Two coffees, room service']", "Minibar - water"] },
      { type: ["css:[role=dialog] input[placeholder='0']", "120"] },
      { waitFor: "text:Taxable - GST 5%", ms: 15000 }, { wait: 1500 },
      { click: "text:Post charge" }, { waitFor: "text:Minibar - water", ms: 15000 }, { wait: 3000 },
    ] },
  {
    id: "A4-06", title: "The bill in sections, each line with who posted it", as: "Reception",
    path: STAY, steps: [...openBill, { scroll: "text:Laundry, 3 shirts" }, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Laundry, 3 shirts", side: "left" },
      { n: 2, at: "text:RESTAURANT", side: "left" },
      { n: 3, at: "text:OTHER CHARGES", side: "left" },
      { n: 4, at: "label:Reverse Minibar - water", side: "bottom" },
    ],
  },

  /* ── Taking a line off: Reverse ─────────────────────────────────── */
  {
    id: "A4-07", title: "Reverse this charge?", as: "Reception",
    steps: [
      { click: "label:Reverse Minibar - water" }, { waitFor: "text:Reverse this charge?" },
      { type: ["css:textarea[placeholder='Posted to the wrong room']", "Posted to the wrong room - it was room 304's"] },
    ],
    marks: [
      { n: 1, at: "text:Reverse this charge?", side: "bottom" },
      { n: 2, at: "css:textarea[placeholder='Posted to the wrong room']", side: "left" },
      { n: 3, at: "text:Reverse", side: "top" },
    ],
  },
  { id: "A4-07b", title: "Reverse it", as: "Reception", noShot: true,
    steps: [{ click: "text:Reverse" }, { waitFor: TOAST, ms: 15000 }, { wait: 2000 }] },
  {
    id: "A4-08", title: "Reversed: the line struck through, the reversal its own line", as: "Reception",
    path: STAY, steps: [...openBill, { scroll: "text:Reversal - Minibar - water" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Minibar - water", side: "left" },
      { n: 2, at: "text:Reversal - Minibar - water", side: "left" },
    ],
  },

  /* ── A manager corrects a charge, or the rate ───────────────────── */
  {
    id: "A4-09", title: "A manager's bill: a pencil on each charge, and Change rate", as: "General Manager",
    path: STAY, steps: [...openBill, { scroll: "text:Laundry, 3 shirts" }, { wait: 500 }],
    marks: [
      { n: 1, at: "label:Edit Laundry, 3 shirts", side: "top" },
      { n: 2, at: "label:Reverse Laundry, 3 shirts", side: "bottom" },
    ],
  },
  {
    id: "A4-09b", title: "Change rate, beside the other buttons", as: "General Manager",
    steps: [{ scroll: "text:Change rate" }, { wait: 500 }],
    marks: [{ n: 1, at: "text:Change rate", side: "right" }],
  },
  {
    id: "A4-10", title: "Edit this charge", as: "General Manager",
    steps: [
      { click: "label:Edit Laundry, 3 shirts" }, { waitFor: "text:Edit this charge" },
      { type: ["css:[role=dialog] input[inputmode=decimal]", "200"] },
      { type: ["css:[role=dialog] textarea", "Two shirts, not three - counted again with the guest"] },
    ],
    marks: [
      { n: 1, at: "text:Words", side: "left" },
      { n: 2, at: "css:[role=dialog] input[inputmode=decimal]", side: "left" },
      { n: 3, at: "css:[role=dialog] textarea", side: "left" },
      { n: 4, at: "text:Correct the charge", side: "top" },
    ],
  },
  {
    id: "A4-10b", title: "Corrected: the old line reversed with the reason, the new one posted", as: "General Manager",
    steps: [{ click: "text:Correct the charge" }, { waitFor: TOAST, ms: 15000 }, { wait: 3000 },
      { scroll: "text:Reversal - Laundry, 3 shirts" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Reversal - Laundry, 3 shirts", side: "left" },
      { n: 2, at: TOAST, side: "left" },
    ],
  },
  {
    id: "A4-11", title: "Change the rate (shown, not saved)", as: "General Manager",
    path: STAY, steps: [
      ...openBill, { scroll: "text:Change rate" }, { wait: 500 },
      { click: "text:Change rate" }, { waitFor: "text:Change the rate", nth: 0 },
      { type: ["css:[role=dialog] input[inputmode=decimal]", "3500"] },
      { type: ["css:[role=dialog] textarea", "Corporate rate agreed by the GM"] },
      /* D27-396: arrow 4 points at the window's own button, not at the window's corner. */
      { eval: "[...document.querySelectorAll('[role=dialog] button')].filter((b) => b.textContent.trim() === 'Change the rate').pop().setAttribute('data-m', 'go')" },
    ],
    marks: [
      { n: 1, at: "css:[role=dialog] input[inputmode=decimal]", side: "left" },
      { n: 2, at: "text:Includes GST", side: "left" },
      { n: 3, at: "css:[role=dialog] textarea", side: "left" },
      { n: 4, at: "css:[data-m=go]", side: "top" },
    ],
  },
  { id: "A4-11b", title: "Keep it: the rate is not changed", as: "General Manager", noShot: true,
    steps: [{ click: "text:Keep it" }, { wait: 800 }] },

  /* ── Two bills: the company pays the room ───────────────────────── */
  {
    id: "A4-12", title: "Split the bill", as: "Reception",
    path: STAY, steps: [...openBill,
      { click: "text:Split the bill" }, { waitFor: "text:Who is paying the second bill?", ms: 15000 },
      { eval: pick("[role=dialog] select", "bd836fc1-6a47-48a1-a866-7dd5d80a537d") }, { wait: 400 }],
    marks: [
      { n: 1, at: "css:[role=dialog] select", side: "bottom" },
      { n: 2, at: "text:Open the second bill", side: "top" },
    ],
  },
  {
    id: "A4-13", title: "Two bills on the stay: Everything, Guest, the company", as: "Reception",
    steps: [{ click: "text:Open the second bill" }, { waitFor: "text:Everything", ms: 15000 }, { wait: 2500 },
      { scroll: "text:Everything" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Everything", side: "bottom" },
      { n: 2, at: "text:Guest", side: "bottom" },
      { n: 3, at: "text:A4 Test Traders", side: "bottom" },
      { n: 4, at: "label:Move Room 305 · 1 night to another bill", side: "left" },
    ],
  },
  {
    id: "A4-14", title: "Move a line to the other bill", as: "Reception",
    /* "Move to" is drawn in capitals: the menu is waited for by its item. */
    steps: [{ click: "label:Move Room 305 · 1 night to another bill" }, { waitFor: "css:[role=menuitem]" }, { wait: 400 }],
    marks: [
      { n: 1, at: "css:[role=menu]", side: "left" },
      { n: 2, at: "css:[role=menuitem]", side: "left" },
    ],
  },
  {
    id: "A4-15", title: "The company's bill, settled Bill to company", as: "Reception",
    steps: [
      { click: "css:[role=menuitem]" }, { waitFor: TOAST, ms: 15000 }, { wait: 3000 },
      { click: "text:A4 Test Traders", nth: 0 }, { wait: 1500 },
      { click: "text:Settle" }, { waitFor: "text:Which bill", ms: 15000 },
      { eval: pick("[role=dialog] select:nth-of-type(1)", "") }, { wait: 200 },
      { eval: `(() => { const sel = [...document.querySelectorAll('[role=dialog] select')];
          const bill = sel[0]; const opt = [...bill.options].find(o => o.text.startsWith('A4 Test Traders'));
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(bill, opt.value);
          bill.dispatchEvent(new Event('change', { bubbles: true })); })()` },
      { wait: 400 },
      { eval: `(() => { const s = [...document.querySelectorAll('[role=dialog] select')][1];
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Bill to company');
          s.dispatchEvent(new Event('change', { bubbles: true })); })()` },
      { wait: 600 },
    ],
    marks: [
      { n: 1, at: "text:Which bill", side: "left" },
      { n: 2, at: "text:Method", side: "left" },
      { n: 3, at: "text:Transfers to the city ledger", side: "left" },
      { n: 4, at: "text:Take payment", side: "top" },
    ],
  },
  { id: "A4-15b", title: "Take it: the company's bill goes to its account", as: "Reception", noShot: true,
    steps: [{ click: "text:Take payment" }, { waitFor: TOAST, ms: 15000 }, { wait: 3000 }] },

  /* ── The guest pays their own bill in cash: the drawer opens ─────── */
  {
    id: "A4-16", title: "Settle bill: the guest's own bill, in cash", as: "Reception",
    steps: [
      { click: "text:Guest" }, { wait: 1500 },
      { click: "text:Settle" }, { waitFor: "text:Which bill", ms: 15000 },
      { eval: `(() => { const s = [...document.querySelectorAll('[role=dialog] select')][1];
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Cash');
          s.dispatchEvent(new Event('change', { bubbles: true })); })()` },
      { wait: 600 },
    ],
    marks: [
      { n: 1, at: "text:Settle bill", side: "bottom" },
      { n: 2, at: "text:Method", side: "left" },
      { n: 3, at: "css:[role=dialog] input[inputmode=decimal]", side: "left" },
      { n: 4, at: "text:Remaining", side: "left" },
      { n: 5, at: "text:Take payment", side: "top" },
    ],
  },
  {
    id: "A4-16b", title: "Take it: the guest pays their own bill in cash", as: "Reception", noShot: true,
    steps: [{ click: "text:Take payment" }, { waitFor: TOAST, ms: 15000 }, { wait: 3000 }],
  },
  /* The stay opened again: the message after Take payment is gone before the
     page is drawn (20 Oct), so the picture is the bill itself. */
  {
    id: "A4-17", title: "Paid: both bills settled", as: "Reception",
    path: STAY, steps: [...openBill, { click: "text:Everything" }, { wait: 2000 }, { scroll: "text:PAYMENTS RECEIVED" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:PAYMENTS RECEIVED", side: "left" },
      { n: 2, at: "text:Received - Cash", side: "left" },
      { n: 3, at: "text:Transferred to city ledger", side: "left" },
    ],
  },

  /* ── The proforma bill (D27-344; the interim bill until then) ───────── */
  {
    id: "A4-18", title: "Proforma bill: the print preview", as: "Reception",
    path: STAY, steps: [...openBill, { click: "text:Proforma bill" }, { waitFor: "css:[data-bill-print] [data-invoice-sheet]", ms: 20000 }, { wait: 1500 }],
    marks: [
      { n: 1, at: "text:Print", nth: 0, side: "left" },
      { n: 2, at: "css:[data-bill-print] header .border-l-4", side: "bottom" },
      { n: 3, at: "text:Booking ref", nth: 0, side: "left" },
    ],
  },
  {
    id: "A4-19", title: "The proforma bill, printed", as: "Reception",
    path: `/h/5EL/stays/${KULKARNI}/bill`, steps: [{ waitFor: "css:[data-bill-print] [data-invoice-sheet]", ms: SLOW }, { wait: 1500 },
      { scroll: "text:Balance due" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Received - Cash", nth: 0, side: "left" },
      { n: 2, at: "text:Paid", side: "left" },
      { n: 3, at: "text:Balance due", side: "left" },
    ],
  },
  /* The UPI QR on a proforma bill with a balance due (D27-396): needs a UPI
     ID in 5EL's bank details. A4_UPI_STAY: a guest in the house who owes
     (made 13 Nov 2026 in a helper's copy: Ganesh Patil). */
  {
    id: "A4-19u", title: "A proforma bill with a balance due, and its UPI QR code", as: "Reception",
    path: `/h/5EL/stays/${process.env.A4_UPI_STAY ?? "9add8932-5c4e-4082-b2c8-200f749e6d37"}/bill`,
    steps: [{ waitFor: "css:[data-upi-qr]", ms: SLOW }, { wait: 1500 }, { scroll: "text:Balance due" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Balance due", side: "left" },
      { n: 2, at: "css:[data-upi-qr] svg", side: "left" },
    ],
  },
  /* The minibar on the bill (D27-383 item 10): a guest in the house whose
     minibar housekeeping recorded (A6.12) - a soft drink at the restaurant's
     GST and a beer at the VAT on alcohol, which needs the hotel switched on
     for alcohol with a VAT rate, and a beer on the minibar list. Put that
     stay's id in MINIBAR_STAY (21 Nov 2026: A4 Test Kulkarni, room 305, with the water and the beer recorded through the Minibar screen's own record). */
  {
    id: "A4-06m", title: "Minibar lines on the bill", as: "Reception",
    path: "/h/5EL/in-house",
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:A4 Test Kulkarni", ms: SLOW }, { wait: 2500 }, { click: "text:A4 Test Kulkarni" },
      { waitFor: "text:Settle and check out", ms: SLOW }, { wait: 1000 }, { click: "text:Settle and check out" },
      { waitFor: "css:[data-bill-closing]", ms: SLOW }, { wait: 3000 }, { scroll: "text:BAR" }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Minibar - Beer 330ml x 2", side: "left" },
      { n: 2, at: "text:VAT 10%", side: "left" },
      { n: 3, at: "text:Minibar - Mineral water 1L", side: "left" },
    ],
  },
  /* The petty cash book (D27-370): a paid-out's category and the photo of its bill.
     Needs Reception's drawer open (A4-21's float, or a payment taken first). */
  {
    id: "A4-22", title: "A paid-out: its category, and the photo of its bill", as: "Reception",
    path: "/h/5EL/cashiering",
    steps: [
      { click: "text:Record" }, { waitFor: "text:Money in or out" },
      { type: ["css:[role=dialog] input[type='number']", "150"] },
      { type: ["css:[role=dialog] textarea", "Courier"] },
      { eval: `(() => { const s = document.querySelectorAll('[role=dialog] select')[1];
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Office');
        s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()` },
    ],
    marks: [
      { n: 1, at: "text:Category", side: "left" },
      { n: 2, at: "text:Photo of the bill", side: "left" },
      { n: 3, at: "text:Record", nth: 1, side: "top" },
    ],
  },

  /* ── D27-397: how a payment was taken. Tanvi Bhide of the demo (her id on this
     database), in house, with a payment on her bill; the window is filled and never saved. ──── */
  {
    id: "A4-23", title: "Change how it was paid", as: "General Manager",
    path: "/h/5EL/in-house?res=d0adb9bd-f4f9-4ffa-8e84-a61e74411755",
    steps: [
      { click: "text:Settle and check out" }, { waitFor: "css:[data-bill-closing]", ms: SLOW }, { wait: 3000 },
      { waitFor: "label:Change how it was paid", ms: 10000 },
      { scroll: "label:Change how it was paid" }, { wait: 400 },
      { click: "label:Change how it was paid" }, { waitFor: "text:How it was really paid" }, { wait: 600 },
    ],
    marks: [
      { n: 1, at: "text:The payment is reversed and the same amount is taken again", side: "left" },
      { n: 2, at: "css:[role=dialog] select", side: "left" },
      { n: 3, at: "css:[role=dialog] textarea", side: "left" },
      { n: 4, at: "text:Change it", side: "bottom" },
    ],
  },

  /* D27-383: Company accounts' Statement and Money owed by age. Read only; taken
     where companies, an agent and a booking site were sent bills. */
  {
    id: "A4-24", title: "Company accounts: each account's statement, and money owed by age", as: "Accountant",
    path: "/h/5EL/city-ledger", steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Statement", ms: SLOW }, { wait: 500 }],
    marks: [
      { n: 1, at: "text:Statement", nth: 0, side: "left" },
      { n: 2, at: "text:Money owed by age", side: "top" },
      { n: 3, at: "text:Record payment", side: "left" },
    ],
  },

  /* BT-1, BT-2 (the owner, 10 Dec): BTC bills, a company's payment against its bills with TDS,
     and a closed company bill's cash billed to the company instead. Taken 10 Dec on r41btc: Raana
     Hospitality Pvt Ltd and Sahyadri Travels sent bills, a UPI payment not matched, and Kiran
     Joshi's closed bill paid in cash (its stay id below). The payment and the correction are
     opened and left: nothing is recorded. */
  {
    id: "A4-29", title: "BTC bills: each bill sent to a company, what is paid and left", as: "Accountant",
    path: "/h/5EL/btc", steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Payments not matched to a bill", ms: SLOW }, { wait: 800 }],
    marks: [
      { n: 1, at: "css:[data-btc-left]", side: "bottom" },
      { n: 2, at: "text:Part paid", nth: 0, side: "left" },
      { n: 3, at: "text:Record payment", side: "left" },
      { n: 4, at: "text:CSV", side: "bottom" },
      { n: 5, at: "text:Match to bills", side: "left" },
    ],
  },
  {
    id: "A4-30", title: "Record a company's payment against its bills, with TDS", as: "Accountant",
    path: "/h/5EL/btc", steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Payments not matched to a bill", ms: SLOW },
      { click: "text:Record payment" }, { waitFor: "text:Who paid", ms: SLOW }, SETF("Who paid", "Raana Hospitality Pvt Ltd"),
      { wait: 500 }, SETF("TDS section", "194J"), SETF("TDS", "17.00"), SETF("Paid", "553.00"), { wait: 800 }],
    marks: [
      { n: 1, at: "text:Who paid", side: "left" },
      { n: 2, at: "text:TDS section", nth: 0, side: "top" },
      { n: 3, at: "text:All of it", nth: 0, side: "right" },
      { n: 4, at: "css:[data-btc-pay-total]", side: "left" },
      { n: 5, at: "text:Received on", side: "left" },
    ],
  },
  {
    id: "A4-31", title: "A closed company bill's cash payment, billed to the company instead", as: "General Manager",
    path: `/h/5EL/reservations?res=${process.env.A4_BTC_STAY ?? "228d8d35-421c-455a-aa51-100216c46057"}`,
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Kiran Joshi", ms: SLOW }, { waitFor: "css:[role=tab]", ms: SLOW },
      { wait: 1500 },
      { click: "css:[role=tab]", nth: 1 },
      { waitFor: "css:[data-bill-closing]", ms: SLOW }, { wait: 1500 },
      { click: "css:button[aria-label^='Bill it to the company instead']" }, { waitFor: "text:Kept on the line taken back", ms: SLOW },
      { wait: 800 }],
    marks: [
      { n: 1, at: "text:Why", side: "left" },
      { n: 2, at: "text:Bill Raana Hospitality Pvt Ltd", side: "bottom" },
    ],
  },

  /* D27-396 (13 Nov 2026): the credit note's own pictures, on the invoice of A5 Test Wagh (a5.mjs
     A5-S6, A5-T6, A5-T7 make it: checked out, its tax invoice issued). Opened and left: Keep it. */
  {
    id: "A4-25", title: "An issued invoice: Cancel this invoice", as: "General Manager",
    path: "/h/5EL/invoices", steps: [{ clickIf: "text:Got it" }, { waitFor: "text:A5 Test Wagh", ms: SLOW }, { settle: true },
      { eval: `[...document.querySelectorAll('tbody tr')].filter((r) => r.textContent.includes('A5 Test Wagh')).pop().querySelector('a').click()` },
      { waitFor: "text:Cancel this invoice", ms: SLOW }, { waitFor: "text:Add company GSTIN", ms: SLOW }, { wait: 1500 }],
    marks: [
      { n: 1, at: "text:Print", side: "left" },
      { n: 2, at: "text:Send invoice", side: "left" },
      { n: 3, at: "text:Cancel this invoice", side: "left" },
      { n: 4, at: "text:Add company GSTIN", side: "bottom" },
    ],
  },
  {
    id: "A4-26", title: "Cancel this invoice: why it was wrong, and Issue credit note", as: "General Manager",
    steps: [{ click: "text:Cancel this invoice" }, { waitFor: "text:A credit note is issued against it.", ms: 20000 }, { wait: 600 },
      { type: ["css:[role=dialog] textarea, [role=dialog] input", "Billed to the wrong name"] }, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[role=dialog] p.text-grey-600", side: "right" },
      { n: 2, at: "css:[role=dialog] textarea, [role=dialog] input", side: "right" },
      { n: 3, at: "text:Issue credit note", side: "top" },
    ],
  },
  { id: "A4-26b", title: "Keep it: nothing is cancelled", as: "General Manager", noShot: true,
    steps: [{ click: "text:Keep it" }, { wait: 800 }] },

  /* ── Release 42, lane FIN ──────────────────────────────────────────── */
  {
    id: "A4-32", title: "A discount at check-out, above the cap: it goes to the GM (not saved)", as: "Reception",
    path: STAY, steps: [...openBill, { click: "text:More" }, { click: "text:Discount" },
      { waitFor: "text:Percent off the room charges", ms: SLOW }, SETF("Reason", "Complaint"),
      SETF("Percent off the room charges", "15"), { wait: 800 }],
    marks: [
      { n: 1, at: "text:Reason", side: "left" },
      { n: 2, at: "text:Percent off the room charges", side: "left" },
      { n: 3, at: "css:[data-discount-to-gm]", side: "left" },
      { n: 4, at: "text:Ask the GM", side: "top" },
    ],
  },
  {
    id: "A4-33", title: "An advance receipt, printed again from its payment line", as: "Reception",
    path: `/h/5EL/stays/${process.env.A4_RECEIPT_STAY ?? KULKARNI}/receipts/${process.env.A4_RECEIPT_LINE ?? "0"}`,
    steps: [{ waitFor: "css:[data-advance-receipt]", ms: SLOW }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Receipt no.", side: "left" },
      { n: 2, at: "text:In words", side: "left" },
      { n: 3, at: "text:Reference", side: "top" },
    ],
  },
  {
    id: "A4-34", title: "A company's opening bill on BTC bills, and Opening bills (not saved)", as: "Accountant",
    path: "/h/5EL/btc", steps: [{ clickIf: "text:Got it" }, { waitFor: "css:[data-btc-opening]", ms: SLOW },
      { click: "text:Opening bills" }, { waitFor: "text:Old bill no.", ms: SLOW }, { wait: 800 }],
    marks: [
      { n: 1, at: "css:[role=dialog] select", side: "left" },
      { n: 2, at: "text:Old bill no.", side: "top" },
      { n: 3, at: "text:Add the bill", side: "top" },
    ],
  },
  /* Release 44 FIN2 (330): the card reconciliation, one machine's day with the bank's
     credit typed (made first: a ₹2,000 card payment on the HDFC counter machine, and a
     credit of ₹1,960.50 typed for its day). */
  {
    id: "A4-35", title: "Card reconciliation: one machine's day against the bank's credit", as: "Owner",
    path: "/h/5EL/card-reconciliation", steps: [{ clickIf: "text:Got it" }, { waitFor: "css:[data-card-reconciliation]", ms: SLOW }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:From", side: "top" },
      { n: 2, at: "text:at 1.8%", side: "bottom" },
      { n: 3, at: "text:short", side: "top" },
      { n: 4, at: "text:Change", side: "left" },
    ],
  },
];
