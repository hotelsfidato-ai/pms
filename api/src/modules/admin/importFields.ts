import { TEMPLATE_SPECS, type ImportSpec } from "../../importFiles.ts";

/* An old system's guests and bookings: the fields oldSystem.ts reads, the
   headings old systems give them, and the two standard templates made from
   them (the owner, 5 December). Apart from the routes so that
   scripts/import-templates.ts can make the files without the server's
   configuration. */

export type Kind = "guests" | "bookings";

/* ── The fields, and the headings old systems give them ─────────────
   Lower case, letters and digits only. A heading that is the field's own
   label matches too (matchColumns), so the template needs no matching. */
export interface Field { key: string; label: string; required?: true; note?: string; names: string[] }

const GUEST_FIELDS: Field[] = [
  { key: "name", label: "Guest name", required: true, names: ["name", "guestname", "guestsname", "fullname", "guest", "nameofguest"] },
  { key: "phone", label: "Phone", names: ["phone", "mobile", "mobileno", "phoneno", "phonenumber", "mobilenumber", "contact", "contactno", "cell"] },
  { key: "email", label: "Email", names: ["email", "emailid", "mail", "emailaddress"] },
  { key: "address", label: "Address", names: ["address", "addressline", "address1", "street"] },
  { key: "city", label: "City", names: ["city", "town"] },
  { key: "state", label: "State", names: ["state", "province"] },
  { key: "pincode", label: "Pincode", names: ["pincode", "pin", "zip", "zipcode", "postcode", "postalcode"] },
  { key: "country", label: "Country", names: ["country"] },
  { key: "nationality", label: "Nationality", note: "Two letters (IN, GB, US), or India. Blank: IN.", names: ["nationality", "nation", "citizenship"] },
  { key: "idType", label: "ID type", note: "Aadhaar, Passport, Driving licence, Voter ID or Other.", names: ["idtype", "documenttype", "idproof", "proof", "typeofid", "proofofid"] },
  { key: "idNumber", label: "ID number", note: "Only its last four are kept, never the whole number.", names: ["idnumber", "idno", "documentnumber", "documentno", "proofnumber", "proofno", "idlast4", "last4", "aadhaar", "aadhar", "aadhaarno", "passportno"] },
  { key: "dob", label: "Date of birth", names: ["dob", "dateofbirth", "birthdate", "birthday"] },
  { key: "company", label: "Company", names: ["company", "companyname", "organisation", "organization", "firm"] },
  { key: "gstin", label: "GSTIN", names: ["gstin", "gst", "gstno", "gstnumber", "gstin no"] },
  { key: "notes", label: "Notes", names: ["notes", "note", "remarks", "comments", "remark"] },
];

const BOOKING_FIELDS: Field[] = [
  { key: "reference", label: "Old reference", note: "The old system's booking number: the same booking is never brought in twice.", names: ["reference", "ref", "bookingno", "bookingid", "bookingref", "bookingnumber", "reservationno", "resno", "reservationnumber", "confirmation", "confirmationno"] },
  { key: "guestName", label: "Guest name", required: true, names: ["guest", "guestname", "name", "fullname", "guestsname", "nameofguest"] },
  { key: "phone", label: "Phone", names: ["phone", "mobile", "mobileno", "phoneno", "phonenumber", "mobilenumber", "contact", "contactno"] },
  { key: "email", label: "Email", names: ["email", "emailid", "mail", "emailaddress"] },
  { key: "arrival", label: "Arrival", required: true, names: ["arrival", "arrivaldate", "checkin", "checkindate", "from", "fromdate"] },
  { key: "departure", label: "Departure", required: true, names: ["departure", "departuredate", "checkout", "checkoutdate", "to", "todate"] },
  { key: "roomType", label: "Room type", note: "Its name or code here. A booking to come needs one this hotel has.", names: ["roomtype", "type", "category", "roomcategory"] },
  { key: "room", label: "Room", note: "If known: held for the booking when free.", names: ["room", "roomno", "roomnumber"] },
  { key: "rate", label: "Rate", note: "Per night, before GST. Blank: a dash, and the desk sets it before arrival.", names: ["rate", "tariff", "roomrate", "rateperday", "pernight", "nightlyrate", "roomtariff"] },
  { key: "plan", label: "Plan", note: "EP, CP, MAP or AP. Blank: EP.", names: ["plan", "mealplan", "meal"] },
  { key: "adults", label: "Adults", names: ["adults", "adult", "pax", "noofadults"] },
  { key: "children", label: "Children", names: ["children", "child", "kids", "noofchildren"] },
  { key: "source", label: "Source", note: "As it is named under Booking sources, e.g. Booking.com. Needed for a booking to come.", names: ["source", "bookingsource", "channel", "bookedvia", "via", "segment"] },
  { key: "advance", label: "Advance paid", names: ["advance", "advancepaid", "deposit", "amountpaid", "paid", "advanceamount"] },
  { key: "advanceDate", label: "Advance date", names: ["advancedate", "paidon", "depositdate", "paymentdate", "dateofpayment", "advancepaidon"] },
  { key: "advanceMethod", label: "Advance method", note: "One of this hotel's payment methods.", names: ["paymentmethod", "paidby", "mode", "paymentmode", "method", "advancemode"] },
  /* A past stay's own record (the owner, 5 December; 297): kept as history,
     never revenue, tax or a bill. A booking to come ignores them, except a
     cancelled one, which is not brought in. */
  { key: "amount", label: "Amount", note: "A past stay's total in the old system. A record only: never revenue or tax here.", names: ["amount", "total", "billamount", "totalamount", "grandtotal", "billtotal"] },
  { key: "nights", label: "Nights", note: "A past stay's nights, as the old system counts them.", names: ["nights", "noofnights", "los", "nightsstayed"] },
  { key: "status", label: "Status", note: "Checked out, Cancelled, No-show. A booking to come that is cancelled is not brought in.", names: ["status", "bookingstatus", "reservationstatus"] },
];

export const FIELDS: Record<Kind, Field[]> = { guests: GUEST_FIELDS, bookings: BOOKING_FIELDS };

/* ── The two templates ───────────────────────────────────────────────
   Their headings are the labels above; their example rows say what a row
   looks like. */
const specOf = (kind: Kind, sheet: string, what: string, example: Record<string, string>): ImportSpec => ({
  sheet, what, filename: `${kind}-template`, example,
  columns: FIELDS[kind].map((f) => ({ header: f.label, field: f.key, ...(f.required ? { required: true as const } : {}),
                                       note: f.note ?? "" })),
});

/** Every kind's template, as Settings, Import data offers them:
    items | opening-stock | suppliers | menu | guests | bookings. */
export const ALL_TEMPLATES: Readonly<Record<string, ImportSpec>> = {
  ...TEMPLATE_SPECS,
  guests: specOf("guests", "Guests", "guests", {
    name: "Ravi Kumar", phone: "9876543210", email: "ravi.kumar@example.com", address: "12 MG Road", city: "Agra",
    state: "Uttar Pradesh", pincode: "282001", country: "India", nationality: "IN", idType: "Aadhaar",
    idNumber: "1234", dob: "15/08/1985", company: "", gstin: "", notes: "Prefers a quiet room" }),
  bookings: specOf("bookings", "Bookings", "bookings and past stays", {
    reference: "IDS-1042", guestName: "Ravi Kumar", phone: "9876543210", email: "", arrival: "02/03/2026",
    departure: "05/03/2026", roomType: "Deluxe", room: "204", rate: "3500", plan: "CP", adults: "2", children: "0",
    source: "Booking.com", advance: "", advanceDate: "", advanceMethod: "", amount: "11760", nights: "3",
    status: "Checked out" }),
};
