// Check-out (A5): the pictures the VIDEOS need that the day check did not take,
// and the day check's misleading ones taken again. They are named A5-T<n> and are
// listed in C:\videos\script\a5.json ("pictures"). chapters/a5.html (written
// 14 Oct, D27-326 (3)) shows them under its own figure numbers, in reading order -
// the <img src="img/A5-T<n>.png"> says which picture is which figure. Its A5-02,
// A5-05, A5-08, A5-09, A5-10 and A5-11 (cash round-off, the Check out window, the
// leaving-early step, the refund) are still "to be taken" boxes.
// Local demo, business date 11 Oct 2026, made-up guests only.
//
// Set-up and demo changes (13 Oct 2026, the demo as the day check left it):
//   - A5-S1 makes "A5 Test Rane": a walk-in into room 303 for today and 2 nights
//     (leaving 13 Oct, so a day early), checked in at the desk with an Aadhaar.
//   - A5-T3 and A5-T4 take his interim bill and his payment (UPI, what is posted);
//     he is not checked out, so he stays in house with a settled bill (a green
//     zero on the In house list, A1-T8). He leaves a day early: since D27-314 (2)
//     (migration 217) nobody is asked "why" for that, so the late window (A5-T1)
//     is taken for a guest leaving ON the day: A4 Test Kulkarni (room 305, due out
//     11 Oct), who pays his bill by UPI and is not checked out (Cancel).
//   - A5-S6 / A5-T6: A5 Test Wagh, a walk-in into room 302 for 1 night, pays by UPI
//     (balance zero, Check out open); not checked out.
//   - A5-T2 is "A3 Test Smith" (a3.mjs checks him in, GB): his bill is settled
//     by UPI first (A5-S2), and he is not checked out.
//   - A5-T5 opens Invoices' "Issue this tax invoice" window and CLOSES it (Keep it).
// A5-T1 must be taken after the hotel's check-out time (11:00, the property's clock).
// Retaken 20 Oct after midnight for D27-344 (A5-S1 to A5-T7, A5-P1, A5-P2): the old
// A5 Test Rane checked out first; the hotel's check-in time was set to 00:00 for the
// run (else every walk-in is an early arrival asking a reason) and put back to 14:00.
// A5-T1 was not retaken: it needs a guest due out on the demo's business date.
// Taken by: node C:\videos\day\check.mjs run <this file> [ids]   (CDP_PORT=9385)

const SLOW = 90000;
/* The guest who pays twice what is posted (A5-S7, S8, A5-09, A5-10), and his room: a second run names another. */
const OVER = process.env.A5_OVER ?? "A5 Test Pawar";
const ROOM = process.env.A5_ROOM ?? "304";

/* A form field by the words of its label, set as a person would (a2.mjs). */
const FIND = `const find = (t, nth = 0) => { const l = [...document.querySelectorAll('label')]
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
const SET = (label, value) =>
  ({ eval: `(() => { ${FIND} put(find(${JSON.stringify(label)}), ${JSON.stringify(value)}); })()` });
const DAY = (label, days) => ({ eval: `(() => { ${FIND}
  window.__bd ??= find('Arrival').value;
  const d = new Date(window.__bd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + ${days});
  put(find(${JSON.stringify(label)}), d.toISOString().slice(0, 10)); })()` });
const FORM = [{ wait: 500 }, { waitFor: "text:Save booking", ms: 30000 }, { wait: 300 }];
const FRESH = { wait: 2500 };
/* A field's box, tagged so an arrow can point at it. */
const TAGF = (label, name) => ({ eval: `(() => { ${FIND} find(${JSON.stringify(label)}).setAttribute('data-m', ${JSON.stringify(name)}); })()` });
/* An element tagged by its words, N parents up. */
const TAG = (text, up, name, within = "[role=dialog] *") => ({
  eval: `(() => { const e = [...document.querySelectorAll(${JSON.stringify(within)})]
    .find((x) => x.children.length === 0 && x.textContent.trim() === ${JSON.stringify(text)});
    if (!e) throw new Error(${JSON.stringify("No " + text)});
    let p = e; for (let i = 0; i < ${up}; i++) p = p.parentElement;
    p.setAttribute("data-m", ${JSON.stringify(name)}); })()` });
/* A stay's panel from the In house list, on its Bill tab. */
const OPEN_BILL = (guest) => [
  { waitFor: `text:${guest}`, ms: SLOW }, FRESH,
  { click: `text:${guest}` }, { waitFor: "text:Settle and check out", ms: SLOW }, { wait: 1000 },
  { click: "text:Settle and check out" }, { waitFor: "text:Proforma bill", ms: SLOW }, { wait: 3500 },
];
/* Settle: the whole posted bill by UPI. */
const PAY_UPI = [
  { click: "text:Settle" }, { waitFor: "text:Take payment", ms: SLOW }, { wait: 1500 },
  SET("Method", "UPI"), { wait: 800 }, { click: "text:Take payment" }, { waitFor: "text:Received - UPI", ms: 120000 }, { wait: 2500 },
];
/* The window's own button of that name (the panel behind may have one too). */
const DIALOG_BUTTON = (words) => ({ eval: `[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].filter((b) => b.textContent.trim() === ${JSON.stringify(words)}).pop().click()` });

export const SHOTS = [
  { id: "A5-S1", title: "set-up: A5 Test Rane, a walk-in into room 303, 2 nights, checked in", as: "Reception", noShot: true,
    path: "/h/5EL/stay",
    steps: [
      { waitFor: "css:[data-room-tile='303']", ms: SLOW }, { waitFor: "css:[data-tile-guest]", ms: SLOW }, { wait: 2500 },
      { click: "css:[data-room-tile='303']" }, { waitFor: "text:A walk-in into room 303", ms: 30000 }, { wait: 1500 },
      { type: ["css:input[placeholder='Anil Sharma']", "A5 Test Rane"] },
      SET("Phone", "98765 00501"), DAY("Departure", 2), ...FORM,
      SET("Document", "Aadhaar"), { wait: 300 }, SET("Number", "3456 7890 1238"), { wait: 800 },
      { click: "text:Check in now" }, { waitFor: "text:Open the booking", ms: SLOW }, { wait: 1500 },
    ] },

  /* ── A5.3 The proforma bill (D27-344; the interim bill until then) ─── */
  {
    id: "A5-T3", title: "The proforma bill: the preview with its Proforma Bill heading, the totals and Print", as: "Reception", size: "tall",
    path: "/h/5EL/in-house", steps: [...OPEN_BILL("A5 Test Rane"),
      { click: "text:Proforma bill" }, { waitFor: "css:[role=dialog] [data-invoice-sheet]", ms: SLOW }, { wait: 1500 },
      { eval: "document.querySelector('[role=dialog] .overflow-y-auto')?.scrollTo(0, 0)" }, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[role=dialog] header .border-l-4", side: "left" },
      { n: 2, at: "text:Print", side: "left" },
      { n: 3, at: "text:Balance due", side: "left" },
    ],
  },
  { id: "A5-S3", title: "set-up: A5 Test Rane pays what is posted, by UPI", as: "Reception", noShot: true,
    steps: [{ key: "Escape" }, { wait: 1200 }, ...PAY_UPI] },
  /* ── A5.1 Paid, and Check out open (takes DAY-39 again) ──────────── */
  {
    id: "A5-T4", title: "Paid: the payment on the bill, Check out open", as: "Reception",
    steps: [{ waitFor: "text:Received - UPI", ms: SLOW }, { wait: 6000 },
      { eval: "document.querySelector('[data-checkout]')?.scrollIntoView({ block: 'center' })" }, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Received - UPI", side: "left" },
      { n: 2, at: "css:[data-checkout]", side: "top" },
    ],
  },
  /* ── A5.3 After the check-out time (A5-T1 must be taken after 11:00) ─ */
  {
    id: "A5-T1", title: "Leaving after check-out time: the window (a guest leaving on the day: the demo's Ganesh Patil, paid by A5-05's run)", as: "Reception",
    path: "/h/5EL/in-house", steps: [
      ...OPEN_BILL("Ganesh Patil"), { wait: 2500 },
      { click: "css:[data-checkout]" }, { waitFor: "text:Not yet", ms: 30000 }, { wait: 800 },
      DIALOG_BUTTON("Check out"), { waitFor: "text:Leaving after check-out time", ms: 30000 }, { wait: 800 },
      { type: ["css:[role=dialog] input", "Waiting for the airport taxi"] }, { wait: 600 },
      { eval: "[...document.querySelectorAll('[role=dialog] button')].filter((b) => b.textContent.trim() === 'Check out').pop().setAttribute('data-m', 'co')" }],
    marks: [
      { n: 1, at: "css:[role=dialog] [class*='border-brand-yellow-100']", side: "right" },
      { n: 2, at: "css:[role=dialog] input", side: "right" },
      { n: 3, at: "css:[role=dialog] p[class*='bg-grey-50']", side: "right" },
      { n: 4, at: "css:[data-m=co]", side: "top" },
    ],
  },
  { id: "A5-S4", title: "set-up: Cancel - A4 Test Kulkarni is not checked out", as: "Reception", noShot: true,
    steps: [DIALOG_BUTTON("Cancel"), { wait: 1500 }, { key: "Escape" }, { wait: 800 }] },

  /* ── A5.1 A guest on the last night: paid, nothing to come (DAY-39 again) ─ */
  { id: "A5-S6", title: "set-up: A5 Test Wagh, a walk-in into room 302, 1 night, checked in", as: "Reception", noShot: true,
    path: "/h/5EL/stay",
    steps: [
      { waitFor: "css:[data-room-tile='302']", ms: SLOW }, { waitFor: "css:[data-tile-guest]", ms: SLOW }, { wait: 2500 },
      { click: "css:[data-room-tile='302']" }, { waitFor: "text:A walk-in into room 302", ms: 30000 }, { wait: 1500 },
      { type: ["css:input[placeholder='Anil Sharma']", "A5 Test Wagh"] },
      SET("Phone", "98765 00502"), { wait: 500 }, ...FORM,
      SET("Document", "Aadhaar"), { wait: 300 }, SET("Number", "6789 0123 4560"), { wait: 2500 },
      { click: "text:Check in now" }, { waitFor: "text:Open the booking", ms: SLOW }, { wait: 1500 },
    ] },
  {
    id: "A5-T6", title: "Paid, nothing to come: the balance is zero and Check out is open", as: "Reception",
    path: "/h/5EL/in-house", steps: [...OPEN_BILL("A5 Test Wagh"), ...PAY_UPI,
      { waitFor: "text:Received - UPI", ms: SLOW }, { wait: 6000 },
      { eval: "document.querySelector('[data-checkout]')?.scrollIntoView({ block: 'center' })" }, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Received - UPI", side: "left" },
      { n: 2, at: "css:[data-checkout]", side: "bottom" },
    ],
  },

  /* ── A5.5 A foreign guest: the next destination ──────────────────── */
  { id: "A5-S2", title: "set-up: A3 Test Smith (GB, in house) pays what is posted, by UPI", as: "Reception", noShot: true,
    path: "/h/5EL/in-house", steps: [...OPEN_BILL("A3 Test Smith"), ...PAY_UPI] },
  {
    id: "A5-T2", title: "A foreign guest's bill: Next destination above the grey Check out", as: "Reception",
    path: "/h/5EL/in-house", steps: [...OPEN_BILL("A3 Test Smith"), { waitFor: "text:Received - UPI", ms: 90000 }, { wait: 2500 },
      TAGF("Next destination", "dest"),
      { eval: "document.querySelector('[data-checkout]')?.scrollIntoView({ block: 'center' })" }, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[data-m=dest]", side: "left" },
      { n: 2, at: "css:[data-checkout]", side: "top" },
    ],
  },

  /* ── A5.6 The tax invoice window (takes DAY-42 again, both arrows) ─── */
  {
    id: "A5-T5", title: "Invoices: Issue this tax invoice - who is billed, Issue the invoice", as: "General Manager",
    path: "/h/5EL/invoices", steps: [{ waitFor: "text:Issue", ms: SLOW }, { settle: true }, FRESH,
      { eval: "[...document.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('Ananya Bose')).querySelector('button').click()" },
      { waitFor: "text:Issue the invoice", ms: SLOW }, { wait: 1200 },
      { eval: "[...document.querySelectorAll('[role=dialog] p')].find((p) => p.textContent.trim().startsWith('Billed to')).setAttribute('data-m', 'billed')" }],
    marks: [
      { n: 1, at: "css:[data-m=billed]", side: "right" },
      { n: 2, at: "text:Issue the invoice", side: "top" },
    ],
  },
  { id: "A5-S5", title: "set-up: Keep it - nothing is issued", as: "General Manager", noShot: true,
    steps: [{ click: "text:Keep it" }, { wait: 1000 }] },

  /* ── A5.9 The tax invoice on the bill after check-out (D27-341, 17 Oct) ─
     A5 Test Wagh (paid by A5-T6) IS checked out here, a day early by the
     business date (the reason is typed if asked), and his invoice issued. */
  {
    id: "A5-T7", title: "Checked out: the tax invoice issued and printed by itself, Print again", as: "Reception",
    /* D27-344: the hotel's default prints at check-out; the print window
       (window.print) is a no-op in headless Chrome, so the run goes on. */
    path: "/h/5EL/in-house", steps: [...OPEN_BILL("A5 Test Wagh"),
      { click: "css:[data-checkout]" }, { waitFor: "text:Not yet", ms: 30000 }, { wait: 1500 },
      { eval: `(() => { ${FIND} try { put(find('Why are they leaving early?'), 'Plans changed'); } catch {} })()` },
      { wait: 600 }, DIALOG_BUTTON("Check out"),
      { waitFor: "css:[data-tax-invoice-print-again]", ms: SLOW }, { wait: 2500 },
      { eval: "document.querySelector('[data-tax-invoice-print-again]').scrollIntoView({ block: 'center' })" }, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[data-tax-invoice-open]", side: "top" },
      { n: 2, at: "css:[data-tax-invoice-print-again]", side: "bottom" },
    ],
  },
  /* The tax invoice as printed (D27-342 content, D27-343 Fidato style):
     A5 Test Wagh's, issued by A5-T7's check-out (A5-T8, issuing by hand, went
     with D27-344's default). Taken 17 Oct with two DEMO logos and a
     demo office line put in the local demo's group_settings and hotel_logos
     (.local/invoice-sample/*-logo.png), removed again after. A PDF in .local; the book's
     img/A5-P1.png (Figure A4-21) is its sheet, cut from the PDF at 130 dpi
     (PyMuPDF: page 1, clip 30,36 to width-30,780). */
  /* The proforma bill as printed (D27-344, the interim bill until then): a
     guest in house, A4 Test Kulkarni, from the Bill tab's print page. */
  {
    id: "A5-P2", title: "The printed proforma bill, A4", as: "Reception", pdf: true,
    path: "/h/5EL/in-house", steps: [{ waitFor: "text:A4 Test Kulkarni", ms: SLOW }, { settle: true },
      { click: "text:A4 Test Kulkarni" }, { wait: 2500 },
      { eval: "location.assign('/h/5EL/stays/' + new URLSearchParams(location.search).get('res') + '/bill')" },
      { waitFor: "css:[data-bill-print] [data-invoice-sheet]", ms: SLOW }, { wait: 2500 }],
  },
  {
    id: "A5-P1", title: "The printed tax invoice, A4", as: "Reception", pdf: true,
    path: "/h/5EL/invoices", steps: [{ waitFor: "text:A5 Test Wagh", ms: SLOW }, { settle: true },
      /* The newest of A5 Test Wagh's invoices: the one with a G.R. card no (D27-344). */
      { eval: `[...document.querySelectorAll('tbody tr')].filter((r) => r.textContent.includes('A5 Test Wagh'))
          .sort((a, b) => Number((b.textContent.match(/\\/(\\d{5})/) ?? [])[1] ?? 0) - Number((a.textContent.match(/\\/(\\d{5})/) ?? [])[1] ?? 0))[0]
          .querySelector('a').click()` },
      { waitFor: "css:[data-invoice-sheet]", ms: SLOW }, { wait: 2500 }],
  },

  /* ── The book's own A5-02 and A5-08 (7 Nov 2026, D27-396) ─────────────
     Both windows are opened and never confirmed. A5-02 is Priya Menon's
     (a made-up demo guest in house, room 205, an unpaid bill with paise):
     Settle, Method Cash, then nothing pressed. A5-08 is A5 Test Rane's
     (in house, bill paid, booked to leave 13 Oct): Check out opens the
     window that asks about leaving early; "Not yet" is left unpressed. */
  {
    id: "A5-02", title: "Settle bill in cash: the cash to take, and the round-off", as: "Reception",
    path: "/h/5EL/in-house", steps: [{ clickIf: "text:Got it" }, ...OPEN_BILL("Priya Menon"),
      { click: "text:Settle" }, { waitFor: "text:Take payment", ms: SLOW }, { wait: 1500 },
      SET("Method", "Cash"), { wait: 1200 }],
    marks: [
      { n: 1, at: "text:Method", side: "left" },
      { n: 2, at: "css:[role=dialog] input[inputmode=decimal]", side: "left" },
      { n: 3, at: "text:Cash to take", side: "left" },
      { n: 4, at: "text:Round-off", side: "right" },
      { n: 5, at: "text:Take payment", nth: 0, side: "bottom" },
      { n: 6, at: "text:Take payment and check out", side: "bottom" },
    ],
  },
  {
    id: "A5-08", title: "Leaving early: the nights not stayed, and why", as: "Reception",
    path: "/h/5EL/in-house", steps: [{ clickIf: "text:Got it" }, ...OPEN_BILL("A5 Test Rane"),
      { click: "css:[data-checkout]" }, { waitFor: "text:Not yet", ms: 30000 }, { wait: 2000 },
      { eval: `(() => { ${FIND} try { put(find('Why are they leaving early?'), 'Plans changed'); } catch {} })()` }, { wait: 600 },
      { eval: "[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].filter((b) => b.textContent.trim() === 'Check out').pop().setAttribute('data-m', 'co')" }],
    marks: [
      { n: 1, at: "text:Booked to leave", side: "left" },
      { n: 2, at: "text:Nights not stayed", side: "left" },
      { n: 3, at: "text:Why are they leaving early?", side: "left" },
      { n: 4, at: "css:[data-m=co]", side: "top" },
    ],
  },

  /* ── After check-out: the survey on the guest's own page (D27-383 item 10) ──
     Taken 7 Nov 2026 on a helper's own copy (fidato_prefs): the survey
     switched on at 5EL, and two guest links with known tokens and this
     phone's unlocks put in that copy's database (.local/seed-guest-care.sql)
     - Kalyani Rege, who left on 7 Nov, and Lata Bhosale, arriving that day.
     The unlock is kept on "this phone" as the page keeps it (localStorage,
     "guest-unlock:" and the token's first twelve characters). A5-F2 sends
     one answer; to take A5-F1 again, run the seed file first. */
  {
    id: "A5-F1", title: "The guest's page after check-out: the feedback survey", size: "phone",
    path: "/g/manual-survey-token-kalyani-rege-a5-feedback-0001",
    steps: [
      { eval: "localStorage.setItem('guest-unlock:manual-surve', 'manual-unlock-kalyani'); setTimeout(() => location.reload(), 50)" },
      { wait: 2500 }, { waitFor: "text:How was your stay?", ms: SLOW }, { scroll: "text:How was your stay?" }, { wait: 500 },
    ],
    marks: [
      { n: 1, at: "label:Your stay overall", side: "top" },
      { n: 2, at: "label:The room", side: "right" },
    ],
  },
  {
    id: "A5-F2", title: "The survey answered: thank you, and nothing more", size: "phone",
    path: "/g/manual-survey-token-kalyani-rege-a5-feedback-0001",
    steps: [
      { waitFor: "text:How was your stay?", ms: SLOW },
      { eval: "[...document.querySelector('[aria-label=\"Your stay overall\"]').querySelectorAll('[role=radio]')][3].click()" },
      { eval: "[...document.querySelector('[aria-label=\"Staff\"]').querySelectorAll('[role=radio]')][4].click()" },
      { wait: 300 }, { click: "text:Send my feedback" },
      { waitFor: "text:Thank you. Your answer reached 5 Elements Akkalkot.", ms: SLOW },
      { scroll: "text:Your feedback" }, { wait: 500 },
    ],
    marks: [{ n: 1, at: "text:Thank you. Your answer reached 5 Elements Akkalkot.", side: "bottom" }],
  },
  {
    id: "A5-F3", title: "The guest's page: their own preferences", size: "phone",
    path: "/g/manual-prefs-token-lata-bhosale-a5-preferences-01",
    steps: [
      { eval: "localStorage.setItem('guest-unlock:manual-prefs', 'manual-unlock-lata'); setTimeout(() => location.reload(), 50)" },
      { wait: 2500 }, { waitFor: "text:Your preferences", ms: SLOW }, { scroll: "css:[data-guest-preferences-section]" }, { wait: 500 },
    ],
    marks: [
      { n: 1, at: "text:Allergy: Peanuts", side: "top" },
      { n: 2, at: "text:Change my preferences", side: "top" },
    ],
  },

  /* ── D27-396 (13 Nov 2026): the book's own A5-05, A5-09, A5-10, A5-11, and A5-T1 again ──
     Taken on a copy loaded for 11 Oct 2026, in this order (the file's order is the run's order):
       A5-S10  the hotel's "Check-out by" put to 23:00, so no question comes first (the clock is later than 11:00)
       A5-05   the demo's Ganesh Patil (due out 11 Oct): his bill paid by UPI, Check out clicked, "Not yet" left
       A5-S11  "Not yet", and "Check-out by" put back to 11:00
       A5-T1   the same guest after 11:00: the window that asks why
       A5-S7   A5 Test Pawar: a walk-in into room 304, 1 night
       A5-S8   he pays twice what is posted, by UPI: his bill is overpaid
       (A4-01 of a4.mjs shows him on Folios, overpaid, before the refund)
       A5-09   the GM sees the refund step; A5-10 the Refund window typed and left (Cancel)
       A5-S9   the refund is given; A5-11 the refund receipt */
  { id: "A5-S10", title: "set-up: Check-out by 23:00 (for A5-05 only; A5-S11 puts 11:00 back)", as: "Owner", noShot: true,
    path: "/settings/front-desk/times-and-rules",
    steps: [{ waitFor: "text:Check-out by", ms: SLOW }, { settle: true }, { click: "text:Edit", nth: 0 }, { waitFor: "text:The front desk's hours" },
      SET("Check-out by", "23:00"), { wait: 500 }, { eval: "[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Save').click()" }, { wait: 3500 }] },
  {
    id: "A5-05", title: "Check out asks first", as: "Reception",
    path: "/h/5EL/in-house", steps: [{ clickIf: "text:Got it" }, ...OPEN_BILL("Ganesh Patil"), ...PAY_UPI,
      { click: "css:[data-checkout]" }, { waitFor: "text:Not yet", ms: 30000 }, { wait: 1000 },
      TAG("Not yet", 0, "notyet", "[role=dialog] *, [role=alertdialog] *"),
      { eval: "[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].filter((b) => b.textContent.trim() === 'Check out').pop().setAttribute('data-m', 'co')" },
      { eval: "(() => { const t = [...document.querySelectorAll('[role=dialog] *, [role=alertdialog] *')].find((e) => e.children.length === 0 && /^Check .* out\\?$/.test(e.textContent.trim())); if (!t) throw new Error('No title'); t.setAttribute('data-m', 'title'); })()" },
      { eval: "(() => { const t = [...document.querySelectorAll('[role=dialog] *, [role=alertdialog] *')].find((e) => e.children.length === 0 && e.textContent.trim().startsWith('The bill closes')); if (!t) throw new Error('No line'); t.setAttribute('data-m', 'line'); })()" }],
    marks: [
      { n: 1, at: "css:[data-m=title]", side: "right" },
      { n: 2, at: "css:[data-m=line]", side: "right" },
      { n: 3, at: "css:[data-m=notyet]", side: "top" },
      { n: 4, at: "css:[data-m=co]", side: "top" },
    ],
  },
  { id: "A5-S11", title: "set-up: Not yet; Check-out by put back to 11:00", as: "Owner", noShot: true,
    path: "/settings/front-desk/times-and-rules",
    steps: [{ waitFor: "text:Check-out by", ms: SLOW }, { settle: true }, { click: "text:Edit", nth: 0 }, { waitFor: "text:The front desk's hours" },
      SET("Check-out by", "11:00"), { wait: 500 }, { eval: "[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Save').click()" }, { wait: 3500 }] },
  { id: "A5-S7", title: "set-up: A5 Test Pawar, a walk-in into room 304, 1 night, checked in", as: "Reception", noShot: true,
    path: "/h/5EL/stay",
    steps: [
      { waitFor: `css:[data-room-tile='${ROOM}']`, ms: SLOW }, { waitFor: "css:[data-tile-guest]", ms: SLOW }, { wait: 2500 },
      { click: `css:[data-room-tile='${ROOM}']` }, { waitFor: `text:A walk-in into room ${ROOM}`, ms: 30000 }, { wait: 1500 },
      { type: ["css:input[placeholder='Anil Sharma']", OVER] },
      SET("Phone", process.env.A5_PHONE ?? "98765 00503"), { wait: 500 }, ...FORM,
      SET("Document", "Aadhaar"), { wait: 300 }, SET("Number", process.env.A5_AADHAAR ?? "7890 1234 5674"), { wait: 2500 },
      { click: "text:Check in now" }, { waitFor: "text:Open the booking", ms: SLOW }, { wait: 1500 },
    ] },
  { id: "A5-S8", title: "set-up: A5 Test Pawar pays twice what is posted, by UPI: the bill is overpaid", as: "Reception", noShot: true,
    path: "/h/5EL/in-house", steps: [...OPEN_BILL(OVER),
      { click: "text:Settle" }, { waitFor: "text:Take payment", ms: SLOW }, { wait: 1500 },
      SET("Method", "UPI"), { wait: 800 },
      { eval: `(() => { const i = document.querySelector('[role=dialog] input[inputmode=decimal]'); const v = Number(i.value.replace(/,/g, '')) * 2;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, String(v)); i.dispatchEvent(new Event('input', { bubbles: true })); })()` },
      { wait: 600 }, { click: "text:Hold it as the guest's credit" }, { wait: 400 }, { click: "text:Take payment" }, { waitFor: "text:Received - UPI", ms: 120000 }, { wait: 3000 }] },
  {
    id: "A5-09", title: "An overpaid bill: the refund step, and Check out waiting", as: "General Manager",
    path: "/h/5EL/in-house", steps: [{ clickIf: "text:Got it" }, ...OPEN_BILL(OVER),
      { waitFor: "css:[data-refund-step]", ms: SLOW }, { wait: 2500 },
      { eval: "document.querySelector('[data-checkout-reason]')?.scrollIntoView({ block: 'center' })" }, { wait: 600 },
      { eval: "[...document.querySelectorAll('[data-refund-step] button')].find((b) => b.textContent.trim() === 'Refund').setAttribute('data-m', 'refund')" }],
    marks: [
      { n: 1, at: "text:is owed back to the guest.", side: "left" },
      { n: 2, at: "css:[data-m=refund]", side: "top" },
      { n: 3, at: "css:[data-checkout-reason]", side: "left" },
    ],
  },
  {
    id: "A5-10", title: "Refund: the way, the amount, the reference and the reason", as: "General Manager",
    steps: [{ click: "css:[data-m=refund]" }, { waitFor: "text:is owed back on this bill", ms: 20000 }, { wait: 800 },
      { type: ["css:[role=dialog] input:not([inputmode])", "UPI-REF-5503"] }, { wait: 300 },
      { type: ["css:[role=dialog] textarea", "The guest paid for two nights and is staying one"] }, { wait: 600 },
      { eval: "[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Give refund').setAttribute('data-m', 'give')" }],
    marks: [
      { n: 1, at: "text:Back by", side: "left" },
      { n: 2, at: "text:Amount", side: "left" },
      { n: 3, at: "text:Reference", side: "left" },
      { n: 4, at: "text:Why", side: "left" },
      { n: 5, at: "css:[data-m=give]", side: "top" },
    ],
  },
  { id: "A5-S9", title: "set-up: Give refund", as: "General Manager", noShot: true,
    steps: [{ click: "css:[data-m=give]" }, { waitFor: "text:Print the refund receipt", ms: 60000 }, { wait: 2500 },
      { eval: "window.__receipt = document.querySelector('a[href*=\"/refunds/\"]').getAttribute('href')" }] },
  {
    id: "A5-11", title: "The refund receipt", as: "General Manager",
    steps: [{ eval: "location.assign(window.__receipt)" }, { waitFor: "text:Refund receipt", ms: SLOW }, { wait: 1500 }],
    marks: [
      { n: 1, at: "text:Refund receipt", side: "right" },
      { n: 2, at: "text:Amount refunded", side: "left" },
      { n: 3, at: "text:Back by", side: "left" },
      { n: 4, at: "text:A plain refund receipt.", side: "right" },
    ],
  },
];
