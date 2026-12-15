# Decisions, 15 December 2026

| # | Question | The owner's decision |
|---|---|---|
| D15-1 | Aadhaar verification at launch | **The QR scan and DigiLocker only.** The Aadhaar App with UIDAI's face check (OVSE) is a future implementation: no OVSE registration and no Class 2/3 certificate for now (the design stays in docs/architecture/aadhaar-app.md) |
| D15-2 | The guest's self check-in | **Two choices for verifying the Aadhaar, side by side:** scan the Aadhaar QR, or verify with DigiLocker. DigiLocker shows only while it is switched on (API Setu keys) |
| D15-3 | Fact: the server's region | **ap-mumbai-1 (Mumbai)**, read from the server's cloud metadata (read-only, 15 Dec): DigiLocker's server-in-India rule is met |
| D15-4 | UIDAI OVSE registration | **Not now.** The owner: getting the product out and selling comes first. Launch with the QR scan and DigiLocker; no OVSE registration, no certificate, not added to the lawyer brief. Revisit with the face check (D15-1) |
| D15-5 | What the guest's details say after DigiLocker | **"Verified by DigiLocker"** when the ID came from DigiLocker, "Verified by your Aadhaar QR" when it came from the QR. The answer carries the ID's source (a small server change, with a test) |
| D15-6 | DigiLocker on the code screen | **Keep it.** "Continue with DigiLocker" stays on the screen before the guest's page opens, as a way in instead of the emailed code |
| D15-7 | "This link is not usable" after a reload while the PC was busy | **A helper investigates and fixes it**, since a guest could hit it at check-in |
| D15-8 | The guest link's limit per minute | **120 opens a minute for a phone holding a valid unlock, 30 without one.** One load of the guest's page asks about eighteen routes; a stranger with no unlock still gets 30 |
| D15-9 | The Owner's own takings | **Shown under the Owner's name** on Business activity's Collection and on Cashier shift, not "Not on record" (a group administrator is not in the hotel's staff list, so the name lookup missed them) |
| D15-10 | Room amenities, "Give to a room" | **The From store starts on the main store**, not on Bar counter |
| D15-11 | The front office video ids | **Keep "R44A-n"** |
| D15-12 | The "Change my password" video | **Accepted** as made: it shows the password box opened directly |
| D15-13 | The web server's limit for guest links (nginx) | **120 a minute a source, a burst of 30**, so a busy phone is not refused before the API's own 120. In `deploy/nginx.conf`; it reaches the server with the owner's next release steps |
| D15-14 | Cashiering's drawer screens | **Name the Owner** (a group administrator), not "-": the same `app.colleague_name` lookup as D15-9 |
