# Decisions, 15 December 2026

| # | Question | The owner's decision |
|---|---|---|
| D15-1 | Aadhaar verification at launch | **The QR scan and DigiLocker only.** The Aadhaar App with UIDAI's face check (OVSE) is a future implementation: no OVSE registration and no Class 2/3 certificate for now (the design stays in docs/architecture/aadhaar-app.md) |
| D15-2 | The guest's self check-in | **Two choices for verifying the Aadhaar, side by side:** scan the Aadhaar QR, or verify with DigiLocker. DigiLocker shows only while it is switched on (API Setu keys) |
| D15-3 | Fact: the server's region | **ap-mumbai-1 (Mumbai)**, read from the server's cloud metadata (read-only, 15 Dec): DigiLocker's server-in-India rule is met |
| D15-4 | UIDAI OVSE registration | **Not now.** The owner: getting the product out and selling comes first. Launch with the QR scan and DigiLocker; no OVSE registration, no certificate, not added to the lawyer brief. Revisit with the face check (D15-1) |
