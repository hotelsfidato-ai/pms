/* The staff day-to-day guide's pictures that the manual's chapters lack
   (5 December 2026): My shift as release 37 has it, counting and closing a
   drawer, and Cash deposits. The local demo hotel only (5EL), made-up data.
   The close dialog is opened and never confirmed. */
const SLOW = 45000;

export const SHOTS = [
  {
    id: "S-01", title: "My shift: To do, You are holding, End my shift", as: "Reception",
    path: "/h/5EL/my-shift", size: "tall",
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Rooms to assign", ms: SLOW }, { waitFor: "text:You are holding", ms: SLOW }],
    marks: [
      { n: 1, at: "text:Rooms to assign", side: "bottom" },
      { n: 2, at: "text:You are holding", side: "left" },
      { n: 3, at: "text:End my shift", side: "right" },
    ],
  },
  {
    id: "S-02", title: "Cashiering: count the drawer", as: "Reception",
    path: "/h/5EL/cashiering", size: "tall",
    steps: [
      { clickIf: "text:Got it" }, { waitFor: "text:Count the drawer", ms: SLOW },
      { type: ["label:Number of ₹100 notes", "3"] },
      { type: ["label:Number of ₹50 notes", "1"] },
      { scroll: "text:Count the drawer" },
    ],
    marks: [
      { n: 1, at: "text:Count the drawer", side: "left" },
      { n: 2, at: "label:Number of ₹100 notes", side: "left" },
      { n: 3, at: "text:Save the count", side: "top" },
    ],
  },
  {
    id: "S-03", title: "Close and hand over: to whom, and the float kept", as: "Reception",
    path: "/h/5EL/cashiering",
    steps: [
      { clickIf: "text:Got it" }, { waitFor: "text:Count the drawer", ms: SLOW },
      { type: ["label:Number of ₹100 notes", "3"] },
      { type: ["label:Number of ₹50 notes", "1"] },
      { click: "text:Save the count" }, { wait: 2500 }, { settle: true },
      { click: "text:Close and hand over" }, { waitFor: "text:Hand the drawer to" },
    ],
    marks: [
      { n: 1, at: "text:Hand the drawer to", side: "left" },
      { n: 2, at: "text:Float kept for the next shift", side: "left" },
    ],
  },
  {
    id: "S-04", title: "Cash deposits: what is waiting to go to the bank", as: "General Manager",
    path: "/h/5EL/cash-deposits",
    steps: [{ clickIf: "text:Got it" }, { waitFor: "text:Cash to deposit", ms: SLOW }],
    marks: [
      { n: 1, at: "text:Cash to deposit", side: "left" },
      { n: 2, at: "text:Record deposit", side: "top" },
      { n: 3, at: "text:Add slip photo", side: "bottom" },
    ],
  },
];
