# The owner's decisions, 14 December 2026

Asked in `.local/dec14/self-checkin-kyadou.html` and the chat of 14 December. The owner: "all yes as recommended,
start building".

| # | Question | Answer |
|---|---|---|
| D14-1 (K-1) | Keep the full 12-digit Aadhaar number (D21-17) or only the last four | **Last four only**, everywhere. The desk may type all 12 to validate the check digit; only the last four are kept. The 71 full numbers on live are cut to their last four by a migration in the next release (the owner runs the release). Supersedes D21-17 |
| D14-2 (S-1) | Scan the Aadhaar Secure QR (letter, PVC card, e-Aadhaar) on the guest's page and at the desk | **Yes, first.** UIDAI's signature is checked on our server; no UIDAI registration (regulation 13A covers only e-KYC and the Aadhaar App); fixes regulation 16C(1) |
| D14-3 (S-2) | Kyadou registers with UIDAI as an OVSE in its own name, as YCS did | **Yes.** The owner submits as Kyadou's signatory; the master prepares every field. Fidato is Kyadou's first customer |
| D14-4 (S-3) | Ask UIDAI in writing whether Kyadou may pass verified details to its hotel customers with the guest's consent (16A(2)) | **Yes.** The master drafts, the owner sends. If UIDAI says no, each hotel registers with Kyadou as technology provider |
| D14-5 (S-4) | DigiLocker: direct on API Setu or through an integrator | **Direct, no integrator.** The owner registers on API Setu |
| D14-6 (S-5) | A guest verified by UIDAI's signature (QR or Aadhaar App) skips the desk check | **Yes.** Checked in without the desk confirming; the desk still sees each one and the QR's photo at key handover. Manual ID photos (passport, licence) still need the desk. Changes D21-8 for verified guests only |
| D14-7 (S-6) | Room service from the guest's page, priced, to the kitchen ticket and the room's bill | **Yes.** Off until a hotel switches it on and picks the outlet whose menu it uses; no spending limit (the master's recommendation, the owner gave no limit) |
| D14-8 (S-7) | Online payment on the guest's page | **Yes, after the launch**, once the company has a payment account |
| D14-9 (S-8) | OTA bookings without a guest contact | **Send to the OTA's relay email where given**; otherwise the desk sends the link |
| D14-10 (S-9) | Foreign guests | **Photo upload of passport and visa stays; the desk files Form III within 24 hours** |
| D14-11 (S-10) | Phone room keys | **Wait**; depends on the lock brand |
| D14-12 (S-11) | Face check required for a fully desk-less check-in once the Aadhaar App works | **Yes**; QR alone still needs the glance at handover. Lawyer: the consent words |
| D14-13 (S-12) | Kyadou's pricing and plans | **Wait** until Fidato has run self check-in live for a month |
| D14-14 | A hotel stamp on bills | **Yes**: uploaded per hotel in Settings beside the hotel's logo, PNG (transparent, at least 500 px) or SVG, 200 KB at most; printed bottom right, about 30 mm, over the authorised-signatory line |
| D14-15 | Which documents carry the stamp | **The tax invoice, the proforma bill and the VAT bill.** Not the till's thermal slips |
| D14-16 | The stamp on invoices issued before it was set | **No.** Each invoice prints the stamp in force when it was issued, none if none; an issued invoice never changes |
| D14-17 | A second upload for the signatory's signature image | **No, for now**; an image is not a legal signature. A real digital signature on the PDF may come later |
| D14-18 | The kept copy (16A(3), (4)) | **The signed record, not a photocopy**, kept encrypted with the guest's consent; deleted verifiably with an acknowledgement when the guest withdraws |
| D14-19 | The QR's photo (JPEG 2000) at the key handover | **Look at the guest's card** for now; no decoder library |
| D14-20 | Name match for a verified QR to skip the desk | **Keep the rule**: every word of the shorter name in the longer, titles ignored, an initial does not count |
| D14-21 | Migration 332 also cuts the full numbers in the audit log | **Yes** |
| D14-22 | How long the kept copy is kept | **1 year**, then deleted; the lawyer checks the consent words |
| D14-23 | Rewording the guest notice ("only the last 4 digits are kept") | **Wait for the lawyer's review** (rewording asks every guest again) |
| D14-24 | A guest verified through DigiLocker | **Skips the desk too**, as a QR-verified guest (D14-6) |
| D14-25 | NeGD's written approval for Fidato to use Kyadou's DigiLocker registration (Terms clause 17) | **Yes**: the master drafts, the owner sends |
| D14-26 | Room service: charged to the room at delivery; "The guest's page" account; open orders; hours | **At delivery, as built; hide `@service.invalid` accounts from staff lists; no limit on open orders; no hours for now** |
| D14-27 | Hotel stamp: format; credit notes; the guest's page; the samples | **PNG only; credit notes stamped as in force at issue; none on the guest's page; samples show the real stamp** |
| D14-28 | UIDAI's public certificate for the QR check | **Downloaded** by the master from UIDAI's Aadhaar Paperless Offline e-KYC page (backend.uidai.gov.in, okyc-publickey.cer, 1,281 bytes) into `api/certs/` |
| D14-29 | Registrations, applications and approvals (UIDAI, API Setu, NeGD, Udyam, GST, CERT-In, ISO, trade marks, payment accounts) | **The owner does every one.** Nothing is registered, applied for or sent in the owner's or a company's name by an agent; agents build what is needed and prepare the papers, and leave each switch off until the owner supplies the values |
| D14-30 | All open questions of 14 December (the owner: "go with recommended") | **As recommended**: R-1 (launch 44, not 41), R-2, A-1 (live desk QR for walk-ins, standee to the guest's page; built with the Aadhaar App), K-7 (no Aadhaar photos once the QR is live; passport, licence, voter ID photos stay), K-8, K-9 (ID photos deleted a year after check-out; the register line stays), K-10 (ID from adults only; children by name and age), K-12 (one data-protection contact on the guest page; the owner gives the name), Y-1, Y-2, QB-1, GB-1 to GB-4, DU-1, RM-1, OR-1, OR-2, BC-1, BC-2, ST-1 to ST-3, the lanes' questions (kept copy's year from consent; DigiLocker full name first; till = cashier who took the payment; time = paid; laundry close short by those who record returns, reason required; linen not off stock; "Asked for"; the Till's change log, card-to-card and the guest-page filter left as they are) |
| D14-31 | Online payment on the guest's page (G-1) | **Left open**: the owner goes with Su's own payment gateway; not built until the owner says |
| D14-32 | L-1 to L-10 (certifications and legal) | **Left for later**: decided after the builds are complete. Legal points are always asked |
| D14-33 | The evening's open answers (the owner: "all yes as recommended") | **As recommended**: QB-1 as built (advance held as the guest's credit, no Balance line); a group's voucher goes to the organiser's phone and email until room 1 is named; a host-pays group billed to nobody is invoiced in the organiser's name (from now on; issued invoices unchanged); money paid ahead reads "paid ahead" on the stay lists and is its own "Paid ahead" column in their files, not a minus Balance; RM-1 keeps the guide's weighting and the line says the uplift was "counted"; the uplift range stays 0.01 to 100%; no screen listing staff photo views for now (ST-2); the data-protection contact edited by the owner and Admin only (K-12); "Other" IDs refused as photos. The lawyer points (OCI-13 notices, a foreign child's Form III, deletion timing, the staff notice, the contact label, the kept copy's consent words) go to the owner's lawyer in a brief the master drafts; nothing changes until the lawyer answers |
| D14-34 | The group voucher's three follow-ups (the owner: "all yes as recommended") | **As recommended**: a group booking gets an optional organiser's email on New booking, the booker's email when left empty, so the voucher also goes by email (migration 342); the voucher PDF names the organiser as its guest while room 1 is unnamed; the host-pays invoice stays in the organiser's name after room 1 is named (no change) |
