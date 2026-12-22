// The Settings chapter's pictures (A17): every page of the Settings space on
// the local demo (5 Elements Akkalkot), signed in as the Owner unless a
// picture says otherwise. NOTHING IS SAVED: a form is filled and pictured
// before its Save, and closed with Cancel. Switches that save the moment they
// are tapped (amenities, payment methods, lists, Front desk rules, guest
// messages, modules, rivals' prices) are never touched.
// Each: id (docs/manual/img/<id>.png), who signs in, the address, the steps,
// and the numbered arrows - whose numbers match the list under the picture.
//
// Taken by: CDP_PORT=9348 node docs/manual/tools/shoot.mjs a17 [ids...]

const DIALOG = "css:[role=dialog]";
/* Wait until nothing on the page is still drawing as a grey block: a list that has not come back yet. */
const LOADED = { eval: `new Promise((done) => {
  const t = setInterval(() => { if (!document.querySelector('.animate-pulse, [aria-busy="true"]')) { clearInterval(t); done(); } }, 200);
  setTimeout(() => { clearInterval(t); done(); }, 30000);
})` };

/* Bring in old data: a file of the old system's, handed to the page's file
   input. Checked only - the page saves nothing until Bring in, never pressed. */
const OLD_FILE = (kind) => `(async () => {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n);
    return [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((x) => String(x).padStart(2, "0")).join("/"); };
  let csv;
  if (${JSON.stringify(kind)} === "guests") {
    const { api } = await import("/src/lib/api.ts");
    const stays = await api("/api/hotels/5EL/stays");
    const known = stays.find((s) => s.phone) ?? { guest: "Ravi Kumar", phone: "9811100711" };
    csv = ["Guest Name,Mobile No,Email ID,City,Nationality,ID Proof,ID No,DOB,Company,GSTIN,Remarks",
      "Asha Rao,9811100901,asha.rao@example.com,Pune,Indian,Aadhaar,2345 6789 0123,14/02/1985,,,Prefers a high floor",
      known.guest.replace(/ \\[DH\\]$/, "") + "," + known.phone + ",,Delhi,IN,,,,Kumar Exports,27AAPFU0939F1ZV,",
      "Priya Sen,98111,,Kolkata,IN,,,21/02/1990,,,"].join("\\n");
  } else {
    const first = (document.body.innerText.match(/before (\\d+ \\w+ \\d{4})\\)/) ?? [])[1];
    const f = first ? new Date(first + " 12:00") : new Date();
    f.setDate(f.getDate() - 9);
    const paid = [f.getDate(), f.getMonth() + 1, f.getFullYear()].map((x) => String(x).padStart(2, "0")).join("/");
    csv = ["Res No,Guest Name,Mobile,Check In,Check Out,Category,Room,Tariff,Plan,Pax,Source,Advance,Advance Date,Mode",
      "IDS-3001,Farhan Ali,9811100941," + day(40) + "," + day(42) + ",Deluxe,303,,EP,2,Website,1000," + paid + ",Cash",
      "IDS-3002,Leela Menon,9811100942," + day(46) + "," + day(49) + ",Superior,,3800,CP,2,Booking.com,,,",
      "IDS-2901,Farhan Ali,9811100941," + day(-90) + "," + day(-88) + ",Deluxe,301,4100,EP,2,Walk-in,,,",
      "IDS-3003,Omar Khan,9811100943," + day(50) + "," + day(52) + ",Executive,,5200,EP,2,Website,,,"].join("\\n");
  }
  const input = document.querySelector('input[type=file][aria-label="The old system\\'s file"]');
  const dt = new DataTransfer();
  dt.items.add(new File([csv], "ids-" + ${JSON.stringify(kind)} + ".csv", { type: "text/csv" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
})()`;

export const SHOTS = [
  /* ── The space and its menu ──────────────────────────────────────── */
  {
    id: "A17-01", title: "The Settings space: its menu and the Profile page", as: "Owner",
    path: "/settings/property/profile", steps: [{ waitFor: "text:A real GSTIN" }],
    marks: [
      { n: 1, at: "label:Module: Settings. Change module", side: "bottom" },
      { n: 2, at: "text:Back to front office", side: "right" },
      { n: 3, at: "text:PROPERTY", side: "right" },
      { n: 4, at: "text:Cancellation terms", nth: 0, side: "right" },
      { n: 5, at: "text:ROOMS", side: "right" },
    ],
  },

  /* ── Property ────────────────────────────────────────────────────── */
  {
    id: "A17-02", title: "Profile: the checklist and the profile", as: "Owner",
    path: "/settings/property/profile",
    steps: [{ waitFor: "text:A real GSTIN" }],
    marks: [
      { n: 1, at: "text:of 10 settled", side: "right" },
      { n: 2, at: "text:A real GSTIN", side: "left" },
      { n: 3, at: "text:Cancellation terms · not blocking", side: "left" },
      { n: 4, at: "text:Edit", side: "left" },
    ],
  },
  {
    id: "A17-03", title: "Edit the hotel: the form", as: "Owner",
    path: "/settings/property/profile",
    steps: [{ waitFor: "text:A real GSTIN" }, { click: "text:Edit" }, { waitFor: "text:Edit 5 Elements Akkalkot" }],
    marks: [
      { n: 1, at: "css:[role=dialog] input", nth: 0, side: "right" },
      { n: 2, at: "css:[role=dialog] input", nth: 1, side: "right" },
      { n: 3, at: "css:[role=dialog] input", nth: 7, side: "right" },
      { n: 4, at: "text:Save", nth: 1, side: "top" },
    ],
  },
  {
    id: "A17-04", title: "Profile: FSSAI and more registration numbers", as: "Owner",
    path: "/settings/property/profile",
    steps: [{ waitFor: "text:A real GSTIN" }, { waitFor: "text:More registration numbers" }, { scroll: "text:More registration numbers" }, { wait: 300 }],
    marks: [
      { n: 1, at: "text:FSSAI licence number", side: "right" },
      { n: 2, at: "text:More registration numbers", side: "right" },
      { n: 3, at: "label:Add a number", side: "right" },
    ],
  },
  {
    id: "A17-05", title: "Logo and photos", as: "Owner",
    path: "/settings/property/photos",
    marks: [
      { n: 1, at: "text:This hotel's logo", side: "right" },
      { n: 2, at: "text:Upload", side: "right" },
      { n: 3, at: "text:This hotel's stamp", side: "right" },
      { n: 4, at: "text:Add photos", side: "left" },
    ],
  },
  {
    id: "A17-06", title: "Highlights", as: "Owner",
    path: "/settings/property/highlights",
    marks: [
      { n: 1, at: "css:[role=tablist]", side: "bottom" },
      { n: 2, at: "css:textarea", side: "right" },
      { n: 3, at: "label:Save About the property", side: "left" },
    ],
  },
  {
    id: "A17-07", title: "Amenities", as: "Owner",
    path: "/settings/property/amenities",
    steps: [{ waitFor: "label:Rename Free Wi-Fi" }, { type: ["label:Find an amenity", "Wi-Fi"] }, { wait: 400 }],
    marks: [
      { n: 1, at: "label:Add an amenity", side: "left" },
      { n: 2, at: "label:Find an amenity", side: "bottom" },
      { n: 3, at: "css:main [role=switch]", side: "bottom" },
      { n: 4, at: "label:Rename Free Wi-Fi", side: "bottom" },
      { n: 5, at: "text:Turn Off", side: "bottom" },
      { n: 6, at: "label:Delete Free Wi-Fi", side: "bottom" },
    ],
  },
  {
    id: "A17-08", title: "Group: the group's name, logo and office details", as: "Owner",
    path: "/settings/property/group",
    marks: [
      { n: 1, at: "text:Group name and logo", side: "right" },
      { n: 2, at: "text:Change", side: "right" },
      { n: 3, at: "text:Change office details", side: "left" },
    ],
  },
  {
    id: "A17-09", title: "Policies", as: "Owner",
    path: "/settings/property/policies",
    marks: [
      { n: 1, at: "text:House policies", side: "right" },
      { n: 2, at: "text:Policy texts", side: "right" },
    ],
  },
  {
    id: "A17-10", title: "Policies: the child ages and the cancellation terms", as: "Owner",
    path: "/settings/property/policies",
    steps: [{ waitFor: "text:Child ages" }, { scroll: "text:Free up to age" }, { wait: 300 }],
    marks: [
      { n: 1, at: "css:main input[type=number]", nth: 0, side: "left" },
      { n: 2, at: "css:main input[type=number]", nth: 1, side: "bottom" },
      { n: 3, at: "label:Save the child ages", side: "left" },
      { n: 4, at: "text:What a guest pays when they cancel - set with the rates.", side: "right" },
    ],
  },
/* ── Rooms ───────────────────────────────────────────────────────── */
  {
    id: "A17-11", title: "Room types: the types and the rooms", as: "Owner",
    path: "/settings/rooms/room-types",
    steps: [{ waitFor: "text:Drag a room to put the rooms in order." }],
    marks: [
      { n: 1, at: "text:Import", side: "bottom" },
      { n: 2, at: "text:Add a room type", side: "bottom" },
      { n: 3, at: "text:Add a room", side: "bottom" },
      { n: 4, at: "text:Edit", nth: 1, side: "left" },
      { n: 5, at: "text:Drag a room to put the rooms in order.", side: "right" },
    ],
  },
  {
    id: "A17-12", title: "Add a room type: the form, filled, before Save", as: "Owner",
    path: "/settings/rooms/room-types",
    steps: [
      { click: "text:Add a room type" }, { waitFor: DIALOG },
      { type: ["css:input[placeholder='DLX']", "STE"] },
      { type: ["css:input[placeholder='Deluxe']", "Suite"] },
    ],
    marks: [
      { n: 1, at: "css:input[placeholder='DLX']", side: "right" },
      { n: 2, at: "css:input[placeholder='Deluxe']", side: "right" },
      { n: 3, at: "text:Adults the rate covers", side: "left" },
      { n: 4, at: "text:Sleeps at most", side: "left" },
      { n: 5, at: "text:Save", side: "top" },
    ],
  },
  {
    id: "A17-13", title: "Edit a room type: Basic, Amenities, Photos, Sold here", as: "Owner",
    path: "/settings/rooms/room-types",
    steps: [{ click: "text:Edit", nth: 1 }, { waitFor: "text:Edit Deluxe" }],
    marks: [
      { n: 1, at: "text:Basic", side: "bottom" },
      { n: 2, at: "text:Amenities", nth: 1, side: "bottom" },
      { n: 3, at: "text:Photos", side: "bottom" },
      { n: 4, at: "text:Remove", side: "top" },
    ],
  },
  {
    id: "A17-14", title: "Add a room", as: "Owner",
    path: "/settings/rooms/room-types",
    steps: [{ click: "text:Add a room" }, { waitFor: DIALOG }, { type: ["css:input[placeholder='308']", "309"] }],
    marks: [
      { n: 1, at: "css:input[placeholder='308']", side: "right" },
      { n: 2, at: "css:[role=dialog] select", side: "right" },
      { n: 3, at: "text:Smoking room", side: "right" },
    ],
  },

  /* ── Rates and tax ───────────────────────────────────────────────── */
  {
    id: "A17-15", title: "Rate plans", as: "Owner",
    path: "/settings/rates/plans",
    steps: [{ waitFor: "text:Superior · Room only (EP)" }],
    marks: [
      { n: 1, at: "text:Master", side: "left" },
      { n: 2, at: "css:main [role=switch]", side: "left" },
      { n: 3, at: "text:Independent", nth: 1, side: "right" },
      { n: 4, at: "text:₹3,699", side: "bottom" },
      { n: 5, at: "text:Edit", nth: 1, side: "bottom" },
    ],
  },
  {
    id: "A17-16", title: "A rate plan's editor, step 2: its price", as: "Owner",
    path: "/settings/rates/plans",
    steps: [
      { waitFor: "text:Superior · Room only (EP)" }, { click: "text:Edit" }, { waitFor: "text:Step 1 of 3: What it is" },
      { click: "text:Next" }, { waitFor: "text:Step 2 of 3: Its price" },
    ],
    marks: [
      { n: 1, at: "text:Step 2 of 3: Its price", side: "right" },
      { n: 2, at: "label:How it is priced", side: "left" },
      { n: 3, at: "label:Summary", side: "right" },
      { n: 4, at: "text:Next", side: "right" },
    ],
  },
  {
    id: "A17-17", title: "Meal plans", as: "Owner",
    path: "/settings/rates/meal-plans",
    steps: [{ waitFor: "text:All inclusive (AI)" }],
    marks: [
      { n: 1, at: "text:Breakfast (CP)", side: "right" },
      { n: 2, at: "label:Breakfast (CP): breakfast on the stay-over days", side: "bottom" },
      { n: 3, at: "text:Save", side: "right" },
    ],
  },
  {
    id: "A17-18", title: "Taxes: GST by heading", as: "Owner",
    path: "/settings/rates/taxes",
    steps: [{ waitFor: "text:above ₹7,500" }],
    marks: [
      { n: 1, at: "text:above ₹7,500", side: "right" },
      { n: 2, at: "text:HSN/SAC 996311", side: "left" },
      { n: 3, at: "text:Edit", side: "left" },
      { n: 4, at: "text:Set it", side: "left" },
    ],
  },
  {
    id: "A17-19", title: "Taxes: the till's half", as: "Owner",
    path: "/settings/rates/taxes",
    steps: [{ waitFor: "text:The till's half: which rate each part of the menu sells under." },
            { scroll: "text:The till's half: which rate each part of the menu sells under." }, { wait: 300 }],
    marks: [
      { n: 1, at: "text:The till's half: which rate each part of the menu sells under.", side: "right" },
      { n: 2, at: "label:GST heading for Beverages", side: "left" },
    ],
  },
  {
    id: "A17-20", title: "GST on rooms: the bands, before Save", as: "Owner",
    path: "/settings/rates/taxes",
    steps: [{ waitFor: "text:above ₹7,500" }, { click: "text:Edit" }, { waitFor: "text:GST on rooms" }],
    marks: [
      { n: 1, at: "text:On everything from", side: "left" },
      { n: 2, at: "text:Above", side: "left" },
      { n: 3, at: "text:GST %", nth: 0, side: "right" },
      { n: 4, at: "text:Save", side: "top" },
    ],
  },

  /* ── Money ───────────────────────────────────────────────────────── */
  {
    id: "A17-21", title: "Bank details: the form", as: "Owner",
    path: "/settings/money/bank",
    steps: [{ click: "text:Set bank details" }, { waitFor: "text:Account number" }],
    marks: [
      { n: 1, at: "css:[role=dialog] input", nth: 0, side: "right" },
      { n: 2, at: "css:[role=dialog] input", nth: 1, side: "right" },
      { n: 3, at: "text:IFSC", side: "left" },
      { n: 4, at: "text:UPI ID", side: "right" },
      { n: 5, at: "text:Save", side: "top" },
    ],
  },
  {
    id: "A17-22", title: "Payment methods", as: "Owner",
    path: "/settings/money/payment-methods",
    steps: [{ waitFor: "label:Edit Cash" }],
    marks: [
      { n: 1, at: "label:Add a method", side: "left" },
      { n: 2, at: "css:main [role=switch]", side: "left" },
      { n: 3, at: "text:Default", side: "right" },
      { n: 4, at: "label:Edit Cash", side: "left" },
      { n: 5, at: "label:Delete Bill to company", side: "left" },
    ],
  },
  {
    id: "A17-23", title: "Add a payment method, filled, before Save", as: "Owner",
    path: "/settings/money/payment-methods",
    steps: [
      { waitFor: "label:Edit Cash" }, { click: "label:Add a method" }, { waitFor: "text:Add a payment method" },
      { type: ["css:[role=dialog] input", "Paytm"] },
      { eval: "(() => { const s = document.querySelector('[role=dialog] select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'wallet'); s.dispatchEvent(new Event('change', { bubbles: true })); })()" },
      { wait: 300 },
    ],
    marks: [
      { n: 1, at: "css:[role=dialog] input", side: "top" },
      { n: 2, at: "css:[role=dialog] select", side: "top" },
      { n: 3, at: "text:Save", side: "top" },
    ],
  },
  {
    id: "A17-24", title: "Extra charges: the fees and the list", as: "Owner",
    path: "/settings/money/extra-charges",
    steps: [{ waitFor: "text:Save fees" }],
    marks: [
      { n: 1, at: "css:main input[type=number]", nth: 0, side: "bottom" },
      { n: 2, at: "css:main input[type=number]", nth: 1, side: "bottom" },
      { n: 3, at: "text:Save fees", side: "top" },
      { n: 4, at: "label:Add a charge", side: "left" },
    ],
  },
  {
    id: "A17-25", title: "Add a charge, filled, before Save", as: "Owner",
    path: "/settings/money/extra-charges",
    steps: [
      { waitFor: "text:Save fees" }, { click: "label:Add a charge" }, { waitFor: DIALOG },
      { type: ["css:[role=dialog] input", "Birthday cake"] },
      { type: ["css:[role=dialog] input[type=number]", "800"] },
      { eval: "(() => { const s = document.querySelector('[role=dialog] select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'food'); s.dispatchEvent(new Event('change', { bubbles: true })); })()" },
      { wait: 300 },
    ],
    marks: [
      { n: 1, at: "css:[role=dialog] input", side: "top" },
      { n: 2, at: "css:[role=dialog] input[type=number]", side: "top" },
      { n: 3, at: "css:[role=dialog] select", side: "top" },
      { n: 4, at: "css:[role=dialog] [role=switch]", side: "left" },
      { n: 5, at: "text:Save", side: "top" },
    ],
  },
  {
    id: "A17-26", title: "Add a discount, filled, before Save", as: "Owner",
    path: "/settings/money/discounts",
    steps: [
      { click: "label:Add a discount" }, { waitFor: DIALOG },
      { type: ["css:[role=dialog] input", "Long stay"] },
      { type: ["css:[role=dialog] input[type=number]", "15"] },
    ],
    marks: [
      { n: 1, at: "css:[role=dialog] input", side: "top" },
      { n: 2, at: "text:%", side: "left" },
      { n: 3, at: "css:[role=dialog] input[type=number]", side: "top" },
      { n: 4, at: "text:Save", side: "top" },
    ],
  },
  {
    id: "A17-27", title: "Commission", as: "Owner",
    path: "/settings/money/commission",
    steps: [{ waitFor: "text:Agent contracts" }],
    marks: [
      { n: 1, at: "text:Blank: no commission agreed (a dash, not 0%).", side: "right" },
      { n: 2, at: "label:Agoda commission %", side: "left" },
      { n: 3, at: "text:Save", side: "right" },
    ],
  },
  {
    id: "A17-28", title: "Pickup and drop", as: "Owner",
    path: "/settings/money/pickup",
    steps: [{ waitFor: "label:Add a pickup or drop" }],
    marks: [
      { n: 1, at: "label:Add a pickup or drop", side: "left" },
      { n: 2, at: "text:No pickup or drop yet.", side: "bottom" },
    ],
  },

  /* ── Lists ───────────────────────────────────────────────────────── */
  {
    id: "A17-29", title: "Market segments: the list pattern", as: "Owner",
    path: "/settings/lists/market-segments",
    steps: [{ waitFor: "label:Leisure on" }, { type: ["label:New segment", "Pilgrims"] }],
    marks: [
      { n: 1, at: "label:Search segments", side: "top" },
      { n: 2, at: "label:Add segment", side: "left" },
      { n: 3, at: "label:Move Leisure down", side: "left" },
      { n: 4, at: "text:Leisure", side: "right" },
      { n: 5, at: "label:Crew on", side: "left" },
      { n: 6, at: "label:Delete Government", side: "bottom" },
    ],
  },
  {
    id: "A17-30", title: "Reservation types: the Calendar's colours", as: "Owner",
    path: "/settings/lists/reservation-types",
    steps: [{ waitFor: "label:Colour of In house" }],
    marks: [
      { n: 1, at: "label:Colour of In house", side: "left" },
      { n: 2, at: "text:Built in", nth: 2, side: "left" },
      { n: 3, at: "text:Back to the built-in colours", side: "bottom" },
    ],
  },
  {
    id: "A17-31", title: "Ready reasons", as: "Owner",
    path: "/settings/lists/reasons",
    steps: [{ waitFor: "label:New reason" }],
    marks: [
      { n: 1, at: "text:Bill correction", side: "right" },
      { n: 2, at: "text:Taking a room out of service: offered under its note.", side: "right" },
      { n: 3, at: "label:New reason", side: "bottom" },
    ],
  },
  {
    id: "A17-32", title: "Holidays: one filled in, before Add", as: "Owner",
    path: "/settings/lists/holidays",
    steps: [
      { waitFor: "label:Day" },
      { eval: "(() => { const i = document.querySelector('input[aria-label=Day]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '2026-11-08'); i.dispatchEvent(new Event('input', { bubbles: true })); })()" },
      { type: ["label:Name", "Diwali"] }, { type: ["label:Uplift %", "20"] }, { wait: 300 },
    ],
    marks: [
      { n: 1, at: "label:Day", side: "left" },
      { n: 2, at: "label:Name", side: "bottom" },
      { n: 3, at: "label:Uplift %", side: "bottom" },
      { n: 4, at: "label:Colour", side: "bottom" },
      { n: 5, at: "text:Add", side: "bottom" },
    ],
  },
  {
    id: "A17-33", title: "ID types", as: "Owner",
    path: "/settings/lists/id-types",
    steps: [{ waitFor: "label:Passport on" }],
    marks: [{ n: 1, at: "label:Passport on", side: "left" }],
  },
  {
    id: "A17-34", title: "VIP levels", as: "Owner",
    path: "/settings/lists/vip",
    steps: [{ waitFor: "label:New level" }, LOADED, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Only the owner or an administrator changes it.", side: "right" },
      { n: 2, at: "label:New level", side: "bottom" },
    ],
  },

  /* ── Front desk ──────────────────────────────────────────────────── */
  {
    id: "A17-35", title: "Times and rules", as: "Owner",
    path: "/settings/front-desk/times-and-rules",
    steps: [{ waitFor: "text:Rooms ready from" }],
    marks: [
      { n: 1, at: "text:Rooms ready from", side: "bottom" },
      { n: 2, at: "text:Early arrival", side: "bottom" },
      { n: 3, at: "text:Edit", side: "left" },
      /* 4 below its label, not above it: above, it sat on top of arrow 1, which hangs under the first card's label. */
      { n: 4, at: "text:Way of paying", side: "bottom" },
      { n: 5, at: "text:Edit", nth: 1, side: "left" },
    ],
  },
  {
    id: "A17-36", title: "The front desk's hours: the form", as: "Owner",
    path: "/settings/front-desk/times-and-rules",
    steps: [{ waitFor: "text:Rooms ready from" }, { click: "text:Edit" }, { waitFor: "text:The front desk's hours" }],
    marks: [
      { n: 1, at: "css:[role=dialog] label", nth: 0, side: "left" },
      { n: 2, at: "css:[role=dialog] label", nth: 1, side: "right" },
      { n: 3, at: "text:The early arrival and late departure fees are set on Settings › Money › Extra charges.", side: "left" },
    ],
  },
  {
    id: "A17-37", title: "Front desk rules: the form", as: "Owner",
    path: "/settings/front-desk/times-and-rules",
    steps: [{ waitFor: "text:Rooms ready from" }, { waitFor: "text:Way of paying" }, { click: "text:Edit", nth: 1 }, { waitFor: "text:What the desk's screens start on, and what they allow." }],
    marks: [
      { n: 1, at: "text:Advance before check-in", nth: 1, side: "right" },
      { n: 2, at: "text:The desk may overbook", side: "right" },
      { n: 3, at: "text:Shaded on the Calendar and Rates. No price reads it.", side: "right" },
      { n: 4, at: "css:[role=dialog] select", nth: 1, side: "left" },
      { n: 5, at: "text:The GM may undo a check-in", side: "left" },
    ],
  },
  {
    id: "A17-38", title: "Front desk rules: how a booking starts and what it must carry", as: "Owner",
    path: "/settings/front-desk/front-desk",
    steps: [{ waitFor: "text:A new booking starts as" }, { scroll: "text:A booking must carry" }, { wait: 300 }],
    marks: [
      { n: 1, at: "text:A new booking starts as", side: "right" },
      { n: 2, at: "text:A booking must carry", side: "right" },
      { n: 3, at: "text:Housekeeping", side: "right" },
    ],
  },
  {
    id: "A17-39", title: "Front desk rules: the round-off and how the figures count", as: "Owner",
    path: "/settings/front-desk/front-desk",
    steps: [{ waitFor: "text:How the figures count" }, { scroll: "text:How the figures count" }, { wait: 300 }],
    marks: [
      { n: 1, at: "label:The restaurant's round-off", side: "right" },
      { n: 2, at: "text:How the figures count", side: "right" },
      { n: 3, at: "text:A complimentary room counts as sold", side: "right" },
    ],
  },
  /* D27-344: the tax invoice at check-out. */
  {
    id: "A17-54", title: "Front desk rules: the tax invoice at check-out", as: "Owner",
    path: "/settings/front-desk/front-desk",
    steps: [{ waitFor: "text:The tax invoice at check-out" }, { scroll: "text:The tax invoice at check-out" }, { wait: 300 }],
    marks: [
      { n: 1, at: "label:The tax invoice at check-out", side: "bottom" },
      { n: 2, at: "text:1 copy", side: "right" },
    ],
  },
  /* D27-348: Settings › Documents - each document, its sample, Print a sample. */
  {
    id: "A17-55", title: "Documents: the tax invoice sample and Print a sample", as: "Owner",
    path: "/settings/property/documents",
    steps: [{ waitFor: "css:[data-documents-sample=invoice] [data-invoice-sheet]", ms: 60000 }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Registration card", side: "bottom" },
      { n: 2, at: "css:[data-documents-print]", side: "bottom" },
      { n: 3, at: "text:Change it on Front desk rules", side: "left" },
      { n: 4, at: "css:[data-documents-sample] [data-test-document]", side: "left" },
    ],
  },

  /* D27-398: Settings › Backfill data. Needs a few backfilled lines on the
     demo hotel first (any added through the page); the Add window is
     filled and pictured, then closed with Cancel - nothing is saved. */
  {
    id: "A17-57", title: "Backfill data: the Stays tab", as: "Owner",
    path: "/settings/property/backfill-data",
    steps: [{ waitFor: "text:First day in the system" }, LOADED, { wait: 400 }],
    marks: [
      { n: 1, at: "text:First day in the system", side: "top", dx: 70 },
      { n: 2, at: "css:[role=tablist]", side: "bottom" },
      { n: 3, at: "text:Add a stay", side: "left", dx: 15 },
      { n: 4, at: "text:Export CSV", side: "right" },
      /* One stay was added through Add a stay: Rahul Deshmukh, 9-11 October, room 201, the hotel's own bill OLD-1042. */
      { n: 5, at: "text:Room 201", side: "left" },
      { n: 6, at: "text:More options", side: "bottom" },
    ],
  },
  /* The window's lower half: the dates, the figures and the send tick
     (the guest and the ID above it are as on New booking). */
  {
    id: "A17-58", title: "Backfill data: Add a stay", as: "Owner",
    path: "/settings/property/backfill-data",
    steps: [{ waitFor: "text:First day in the system" }, LOADED, { click: "text:Add a stay" }, { waitFor: DIALOG },
            { scroll: "text:Send the guest their bill and thank-you" }, { wait: 400 }],
    marks: [
      { n: 1, at: "text:Arrival", side: "left" },
      { n: 2, at: "text:Room charges", side: "left" },
      { n: 3, at: "text:Paid by", side: "right" },
      { n: 4, at: "text:The hotel's bill number", side: "left" },
      { n: 5, at: "text:Send the guest their bill and thank-you", side: "right" },
    ],
  },
  {
    id: "A17-59", title: "Backfill data: Day by day", as: "Owner", size: "wider",
    path: "/settings/property/backfill-data",
    steps: [{ waitFor: "text:First day in the system" }, LOADED, { click: "css:[role=tab]:nth-child(4)" },
            { waitFor: "text:Rooms sold count each night" }, { wait: 300 }],
    marks: [
      { n: 1, at: "text:Export CSV", side: "left", dx: 15 },
      { n: 2, at: "text:9 Oct 2026", side: "left" },
      { n: 3, at: "text:Total", side: "left" },
    ],
  },

  /* ── Bring in old data (D27-383 item 7) ──────────────────────────────
     A file is handed to the page's own file input and CHECKED: nothing is
     saved. The guests file names a guest the demo already has (read from the
     hotel's own stays, through the app's api), so a row shows "Already on
     file" and its choice. The bookings file's dates are counted from today,
     and its advance from the first day the page itself says. */
  {
    id: "A17-60", title: "Bring in old data: a guests file, checked", as: "Owner", size: "tall",
    path: "/settings/property/old-data",
    steps: [{ waitFor: "text:Brought in here" }, LOADED, { type: ["css:input[maxlength='60']", "IDS"] },
            { eval: OLD_FILE("guests") }, { waitFor: "text:Every row, before anything is saved" }, LOADED,
            { scroll: "text:Every row, before anything is saved" }, { wait: 400 }],
    marks: [
      { n: 1, at: "text:The file's columns", side: "right" },
      { n: 2, at: "text:Check again", side: "bottom" },
      { n: 3, at: "css:select[aria-label^='Row ']", side: "left" },
      { n: 4, at: "text:Fault in the file", side: "left" },
    ],
  },
  {
    id: "A17-61", title: "Bring in old data: a bookings file, checked", as: "Owner", size: "tall",
    path: "/settings/property/old-data",
    steps: [{ waitFor: "text:Brought in here" }, LOADED, { click: "text:Bookings and past stays" },
            { type: ["css:input[maxlength='60']", "IDS"] }, { eval: OLD_FILE("bookings") },
            { waitFor: "text:Every row, before anything is saved" }, LOADED,
            { scroll: "text:Every row, before anything is saved" }, { wait: 400 }],
    marks: [
      { n: 1, at: "text:Every row, before anything is saved", side: "right" },
      { n: 2, at: "text:No rate: a dash until the desk sets it", side: "left" },
      { n: 3, at: "text:History only", side: "left" },
      { n: 4, at: "text:Refused", nth: 0, side: "left" },
    ],
  },
  /* D27-396 (13 Nov): A17-62 needs imports on the page. Two are made on the demo copy: the bookings file
     (kept, so its booking with no rate shows) and the guests file (then undone, so "Undone" shows). */
  { id: "A17-S1", title: "set-up: bring in the bookings file (kept)", as: "Owner", size: "tall", noShot: true,
    path: "/settings/property/old-data",
    steps: [{ waitFor: "text:Brought in here" }, LOADED, { click: "text:Bookings and past stays" },
            { type: ["css:input[maxlength='60']", "IDS"] }, { eval: OLD_FILE("bookings") },
            { waitFor: "text:Every row, before anything is saved" }, LOADED,
            { eval: "[...document.querySelectorAll('button')].find((b) => /^Bring in \\d+ rows?$/.test(b.textContent.trim())).click()" },
            { wait: 6000 }, LOADED] },
  { id: "A17-S2", title: "set-up: bring in the guests file, then undo it", as: "Owner", size: "tall", noShot: true,
    path: "/settings/property/old-data",
    steps: [{ waitFor: "text:Brought in here" }, LOADED,
            { type: ["css:input[maxlength='60']", "IDS"] }, { eval: OLD_FILE("guests") },
            { waitFor: "text:Every row, before anything is saved" }, LOADED,
            { eval: "[...document.querySelectorAll('button')].find((b) => /^Bring in \\d+ rows?$/.test(b.textContent.trim())).click()" },
            { wait: 6000 }, LOADED,
            { click: "text:Undo", nth: 0 }, { wait: 1500 },
            { eval: "[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].filter((b) => /Undo/.test(b.textContent.trim())).pop()?.click()" },
            { wait: 5000 }, LOADED] },
  {
    id: "A17-62", title: "Bring in old data: the bookings with no rate, and the imports", as: "Owner", size: "tall",
    path: "/settings/property/old-data",
    steps: [{ waitFor: "text:Brought in here" }, LOADED, { scroll: "text:Brought in here" }, { wait: 400 }],
    marks: [
      { n: 1, at: "text:Bookings with no rate yet", side: "right" },
      { n: 2, at: "label:rows refused", side: "left" },
      { n: 3, at: "text:Undo", nth: 0, side: "left" },
      { n: 4, at: "text:Undone", nth: 0, side: "left" },
    ],
  },

  /* ── Messages ────────────────────────────────────────────────────── */
  {
    id: "A17-40", title: "Guest messages on/off", as: "Owner",
    path: "/settings/messages/switches",
    steps: [{ waitFor: "text:Review request" }],
    marks: [
      { n: 1, at: "text:Booking voucher", side: "left" },
      { n: 2, at: "css:main [role=switch]", side: "bottom" },
      { n: 3, at: "text:When the invoice is issued, by email. Only invoices issued after it is switched on.", side: "right" },
    ],
  },
  {
    id: "A17-41", title: "Daily report emails", as: "Owner",
    path: "/settings/messages/daily-report-emails",
    steps: [{ waitFor: "text:Night audit report" }],
    marks: [
      { n: 1, at: "text:Nothing is sent yet", side: "left" },
      { n: 2, at: "css:main [role=switch]", side: "left" },
      { n: 3, at: "label:Send the Night audit report to", side: "right" },
    ],
  },

  /* ── People and security ─────────────────────────────────────────── */
  {
    id: "A17-42", title: "Roles and permissions", as: "Owner",
    path: "/settings/people/roles",
    steps: [{ waitFor: "text:14 roles" }],
    marks: [
      { n: 1, at: "text:14 roles", side: "right" },
      { n: 2, at: "text:Room configuration", side: "right" },
    ],
  },
  {
    id: "A17-43", title: "Audit log", as: "Owner",
    path: "/settings/people/audit-log",
    steps: [{ waitFor: "text:SUBJECT" }],
    marks: [
      { n: 1, at: "css:main input[placeholder='Part of a name']", side: "bottom" },
      { n: 2, at: "css:main input[type=date]", nth: 0, side: "bottom" },
      { n: 3, at: "text:Older", side: "bottom" },
    ],
  },
  {
    id: "A17-44", title: "Activity", as: "Owner",
    path: "/settings/people/activity",
    steps: [{ waitFor: "text:WHAT CHANGED" }],
    marks: [
      { n: 1, at: "text:Across the group", side: "bottom" },
      { n: 2, at: "css:main select", nth: 0, side: "bottom" },
      { n: 3, at: "css:main select", nth: 1, side: "bottom" },
      { n: 4, at: "text:WHAT CHANGED", side: "bottom" },
    ],
  },
  /* Audit 18 Dec (352). Made first, on the demo, by a Guests list saved as Excel and PDF, a CSV of Bill history,
     and five wrong passwords for Test Reception's email at the sign-in page. */
  {
    id: "A17-90", title: "Activity: who took a list away as a file", as: "Owner",
    path: "/settings/people/activity",
    steps: [
      { waitFor: "css:main select option[value=files_taken]" },
      { eval: `(() => { const s = document.querySelectorAll('main select')[1];
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'files_taken');
          s.dispatchEvent(new Event('change', { bubbles: true })); })()` },
      { waitFor: "text:Downloaded" }, LOADED, { wait: 600 },
    ],
    marks: [
      { n: 1, at: "css:main select", nth: 1, side: "bottom" },
      { n: 2, at: "text:Guests · Excel", side: "bottom" },
    ],
  },
  {
    id: "A17-91", title: "Notifications: repeated failed sign-ins", as: "Owner",
    path: "/notifications",
    steps: [{ waitFor: "text:failed sign-ins for" }, LOADED, { wait: 600 }],
    marks: [{ n: 1, at: "text:failed sign-ins for", side: "bottom" }],
  },
  {
    id: "A17-45", title: "Sign-ins and devices: one person's sign-ins", as: "Owner",
    path: "/settings/people/devices",
    steps: [
      /* Test Reception has two sign-ins on the demo (put there with the app's own app.note_sign_in:
         the dev sign-in never writes the history), so "Sign out this device" shows. */
      { waitFor: "css:main select" },
      { eval: `new Promise((done, fail) => { const t0 = Date.now(); const t = setInterval(() => {
          const s = document.querySelector('main select'); const o = s && [...s.options].find((x) => x.text === 'Test Reception');
          if (o) { clearInterval(t); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
            set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); done(); }
          else if (Date.now() - t0 > 30000) { clearInterval(t); fail(new Error('Test Reception is not in the list')); } }, 200); })` },
      { waitFor: "text:Sign out this device", ms: 30000 }, { wait: 600 },
    ],
    marks: [
      { n: 1, at: "css:main select", side: "right" },
    ],
  },
  {
    id: "A17-46", title: "Signing in", as: "Owner",
    path: "/settings/people/signing-in",
    steps: [{ waitFor: "text:Required for the owner, Admins, GMs and Accountants" }, LOADED],
    marks: [
      { n: 1, at: "text:A password is at least 10 characters", side: "top" },
      { n: 2, at: "css:[data-two-step-required] [role=switch]", side: "left" },
    ],
  },
  {
    id: "A17-68", title: "Data protection: the contact, and the New guest ID rules switch (off)", as: "Owner",
    path: "/settings/people/data-protection",
    steps: [{ waitFor: "text:New guest ID rules (Aadhaar by its QR code)", ms: 45000 }, LOADED, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[data-data-contact-form]", side: "right" },
      { n: 2, at: "css:[data-new-guest-id-rules] [role=switch]", side: "left" },
    ],
  },

  /* ── Modules and connections ─────────────────────────────────────── */
  {
    id: "A17-47", title: "Modules", as: "Owner", size: "tall",
    path: "/settings/connections/modules",
    steps: [{ waitFor: "text:Reception can use the POS" }, LOADED, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Point of sale", side: "right" },
      { n: 2, at: "css:main [role=switch]", side: "left" },
      { n: 3, at: "text:Reception can use the POS", side: "right" },
      /* D27-396: the three modules added since (Loyalty, Bar stock, Feedback survey). */
      { n: 4, at: "text:Loyalty", nth: 0, side: "right" },
      { n: 5, at: "text:Bar stock", nth: 0, side: "right" },
      { n: 6, at: "text:Feedback survey", nth: 0, side: "right" },
    ],
  },
  {
    /* D22D-9: off, as every hotel has it until somebody turns it on. */
    id: "A17-80", title: "Google reviews' switch", as: "Owner",
    path: "/settings/connections/modules",
    steps: [{ waitFor: "text:Google reviews" }, LOADED, { scroll: "text:Google reviews" }, { wait: 600 }],
    marks: [{ n: 1, at: "text:Google reviews", nth: 0, side: "left" }],
  },
  {
    /* Release 40 (lane RV): the page made clearer. Taken on a copy's database with three rivals picked
       from TripAdvisor's list and one night's real TripAdvisor answer (9 Dec 2026). */
    id: "A17-48", title: "Rival prices", as: "Owner", size: "long",
    path: "/settings/connections/rivals-prices",
    steps: [{ waitFor: "text:Prices from TripAdvisor (free)" }, LOADED, { wait: 1000 }],
    marks: [
      { n: 1, at: "css:main p.max-w-3xl", side: "bottom" },
      { n: 2, at: "text:Find my five", nth: 0, side: "left" },
      { n: 3, at: "text:Against yours", nth: 0, side: "left" },
      { n: 4, at: "text:Every site", nth: 0, side: "right" },
      { n: 5, at: "text:Prices from TripAdvisor (free)", side: "right" },
    ],
  },
  {
    id: "A17-49", title: "Connection health", as: "Owner", size: "tall",
    path: "/settings/connections/connection-health",
    steps: [{ waitFor: "text:Emails (n8n)" }, LOADED, { wait: 1500 }],
    marks: [
      { n: 1, at: "text:Emails (n8n)", side: "right" },
      { n: 2, at: "text:Not set up", side: "left" },
      { n: 3, at: "text:Last success: -", side: "right" },
      /* D27-396: Backups and Disk in their own words; the demo has no nightly backup, so Backups reads Not set up. */
      { n: 4, at: "text:No nightly backup runs on this server.", side: "right" },
      { n: 5, at: "css:main li:nth-of-type(6) p", side: "right" },
    ],
  },

  /* D27-396 (13 Nov): Scheduled reports (the page, and its Add a schedule window, never saved) and the
     Optional group of Set up this hotel. The demo has no schedule, so the page shows its empty state. */
  {
    id: "A17-63", title: "Scheduled reports: the page", as: "Owner",
    path: "/settings/messages/scheduled-reports",
    steps: [{ waitFor: "text:Add a schedule" }, LOADED, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Add a schedule", side: "left" },
      { n: 2, at: "text:Nothing is sent yet", side: "bottom" },
      { n: 3, at: "text:No report goes on a schedule yet", side: "bottom" },
    ],
  },
  {
    id: "A17-64", title: "Scheduled reports: Add a schedule (not saved)", as: "Owner",
    path: "/settings/messages/scheduled-reports",
    steps: [{ waitFor: "text:Add a schedule" }, LOADED, { click: "text:Add a schedule" }, { waitFor: DIALOG }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Report", side: "left" },
      { n: 2, at: "text:Days it covers", side: "left" },
      { n: 3, at: "text:How often", side: "left" },
      { n: 4, at: "text:File", side: "left" },
      { n: 5, at: "text:Send to", side: "left" },
      { n: 6, at: "text:Save", side: "top" },
    ],
  },
  { id: "A17-64b", title: "Cancel", as: "Owner", noShot: true, steps: [{ click: "text:Cancel" }, { wait: 600 }] },
  {
    id: "A17-65", title: "Set up this hotel: the Optional group", as: "Owner", size: "tall",
    path: "/settings/property/set-up-this-hotel",
    steps: [{ waitFor: "text:Optional", ms: 60000 }, LOADED, { wait: 800 }, { scroll: "text:Optional" }, { wait: 600 }],
    marks: [
      { n: 1, at: "text:Optional", side: "top" },
      { n: 2, at: "text:Worth doing, and nothing waits on them.", side: "right" },
    ],
  },

  /* ── The GM's Settings ───────────────────────────────────────────── */
  {
    id: "A17-50", title: "The GM's Settings menu: People and security, Modules and connections", as: "General Manager",
    path: "/settings/people/signing-in",
    steps: [{ waitFor: "text:PEOPLE AND SECURITY" }, { scroll: "text:MODULES AND CONNECTIONS" }, { wait: 300 }],
    marks: [
      { n: 1, at: "text:PEOPLE AND SECURITY", side: "right" },
      { n: 2, at: "text:MODULES AND CONNECTIONS", side: "right" },
    ],
  },

  /* ── Set up this hotel (A17.2): taken 7 Nov 2026, D27-396 ───────────────
     The demo hotel is already set up, so a step that ticks itself reads Done;
     the open step is "Front desk times and rules", which never ticks itself,
     so it reads To do with its four choices. Nothing is pressed or saved. */
  {
    id: "A17-51", title: "Set up this hotel: the steps, and one of them open", as: "Owner", size: "tall",
    path: "/settings/property/set-up-this-hotel?step=front-desk",
    steps: [{ waitFor: "css:[data-step=front-desk] a", ms: 60000 }, LOADED, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Must be done before the first booking", side: "left" },
      { n: 2, at: "css:#setup-step-front-desk", side: "right" },
      { n: 3, at: "css:[data-step=front-desk] dl", side: "left" },
      { n: 4, at: "css:[data-step=front-desk] a", side: "top" },
      { n: 5, at: "css:[data-step=front-desk] [role=group]", side: "bottom" },
    ],
  },
  {
    id: "A17-52", title: "A screen opened from a step, with the way back", as: "Owner",
    path: "/settings/rates/taxes?setup=taxes",
    steps: [{ waitFor: "text:Back to setup", ms: 60000 }, LOADED, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Setting up this hotel", side: "bottom" },
      { n: 2, at: "text:Back to setup", side: "bottom" },
      { n: 3, at: "label:Close the setup bar", side: "bottom" },
    ],
  },
  {
    id: "A17-53", title: "Ready to go live: a summary that changes nothing", as: "Owner",
    path: "/settings/property/set-up-this-hotel?step=go-live",
    steps: [{ waitFor: "text:Still to do (", ms: 60000 }, LOADED, { wait: 800 },
      { eval: "document.querySelector('[data-ready], [data-not-ready]').scrollIntoView({ block: 'start' })" }, { wait: 600 }],
    marks: [
      { n: 1, at: "css:[data-ready], [data-not-ready]", side: "right" },
      { n: 2, at: "text:Still to do (", side: "left" },
      { n: 3, at: "text:Done (", side: "right" },
    ],
  },
  {
    id: "A17-56", title: "Several rooms: From, To, and the count on the button (not saved)", as: "Owner",
    path: "/settings/rooms/room-types",
    steps: [{ click: "text:Add a room" }, { waitFor: DIALOG }, { click: "text:Several rooms" }, { wait: 400 },
      { type: ["css:input[placeholder='101']", "401"] }, { type: ["css:input[placeholder='109']", "409"] },
      { type: ["css:[role=dialog] input[inputmode=numeric]", "4"] }, { waitFor: "text:Add 9 rooms" }, { wait: 400 }],
    marks: [
      { n: 1, at: "text:Several rooms", side: "right" },
      { n: 2, at: "css:input[placeholder='101']", side: "left" },
      { n: 3, at: "css:[role=dialog] input[inputmode=numeric]", side: "right" },
      { n: 4, at: "text:Add 9 rooms", side: "top" },
    ],
  },
  /* Release 42, lane FIN: the desk's discount at check-out, its cap and reasons. */
  {
    id: "A17-66", title: "Discount at check-out: the desk's cap and the reasons", as: "General Manager",
    path: "/settings/money/checkout-discount", steps: [{ waitFor: "css:[data-checkout-discount-settings]", ms: 45000 }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:The desk gives up to", side: "left" },
      { n: 2, at: "text:Reasons", side: "left" },
      { n: 3, at: "text:Save", side: "top" },
    ],
  },
  /* Release 44 FIN2 (330): the card machines (made first: HDFC counter, HDFC Bank, 1.8%;
     ICICI restaurant with no bank and no %). */
  {
    id: "A17-67", title: "Card machines: the list and the switch", as: "Owner",
    path: "/settings/money/card-machines", steps: [{ waitFor: "css:[data-card-machine-rules]", ms: 45000 }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:The machine is compulsory for card", side: "left" },
      { n: 2, at: "text:Add a machine", side: "top" },
      { n: 3, at: "text:HDFC counter", side: "left" },
      { n: 4, at: "text:commission -", side: "left" },
    ],
  },
  /* D22D-4 (349): pricing rules. SET UP FIRST, on the demo's copy: the switch on, and
     four rules - Weekend (Fri, Sat, 10% up), Christmas and New Year (20 Dec to 2 Jan,
     25% up, never over 6,000), Nearly full (80% to 100%, 15% up) and Last two days
     (2 days, 40% or less, 400 rupees down). Nothing is saved here. */
  {
    id: "A17-75", title: "Pricing rules, switched on", as: "Owner",
    path: "/settings/rates/pricing-rules", steps: [{ waitFor: "text:Your rules", ms: 45000 }, LOADED, { wait: 800 }],
    marks: [
      { n: 1, at: "css:main button[role=switch]", side: "left" },
      { n: 2, at: "text:Add a rule", side: "top" },
      { n: 3, at: "text:Weekend", side: "left" },
      { n: 4, at: "text:10% up", side: "top" },
      { n: 5, at: "label:Move Last two days up", side: "bottom" },
    ],
  },
  {
    id: "A17-76", title: "One rule", as: "Owner",
    path: "/settings/rates/pricing-rules",
    steps: [{ waitFor: "text:Your rules", ms: 45000 }, LOADED, { click: "label:Edit Weekend" }, { waitFor: DIALOG }, { wait: 800 }],
    marks: [
      { n: 1, at: "text:Applies by", side: "top" },
      { n: 2, at: "text:Every room type", nth: 0, side: "left" },
      { n: 3, at: "text:Rate goes", side: "left" },
      { n: 4, at: "text:Never under, ₹", side: "left" },
    ],
  },
  /* D22D-11 (350): Email wording. A17-85 with the switch off, as every hotel starts; A17-86
     and A2-45 with it switched on first, and the thank you saved in the hotel's own words. */
  {
    id: "A17-85", title: "Email wording, switched off", as: "Owner",
    path: "/settings/messages/email-wording", steps: [{ waitFor: "text:Our own email wording", ms: 45000 }, { wait: 800 }],
    marks: [{ n: 1, at: "css:main [role=switch]", side: "bottom" }],
  },
  {
    id: "A17-86", title: "An email in the hotel's own words, with its preview", as: "Owner", size: "tall",
    path: "/settings/messages/email-wording",
    steps: [{ waitFor: "text:Add a field to the message", ms: 45000 },
      { eval: `(() => { const s = document.querySelector('main select');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'thank-you');
        s.dispatchEvent(new Event('change', { bubbles: true })); })()` },
      { wait: 400 }, { click: "text:Preview" }, { waitFor: "css:[data-email-preview]", ms: 20000 },
      { eval: "document.querySelector('[data-email-preview]').closest('main')?.scrollTo?.(0, 0); scrollTo(0, 0)" }, { wait: 500 }],
    marks: [
      { n: 1, at: "css:main select", side: "left" },
      { n: 2, at: "css:main input[maxlength='200']", side: "left" },
      { n: 3, at: "css:main textarea", side: "left" },
      { n: 4, at: "css:main select", nth: 1, side: "left" },
      { n: 5, at: "text:Back to the standard wording", side: "left" },
      { n: 6, at: "css:main input[placeholder='Booking number']", side: "top" },
      { n: 7, at: "css:[data-email-preview]", side: "bottom", dy: 50 },
    ],
  },
];
