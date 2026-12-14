# The Aadhaar App flow (OVSE): what is public, what UIDAI must give, the build

**14 December 2026. A design, not a build.** The owner's D14-3 (Kyadou registers
with UIDAI as an Offline Verification Seeking Entity, OVSE), D14-6, D14-12,
D14-18, D14-20 and D14-22 (`docs/briefs/decisions-2026-12-14.md`). Written by
the lane aadhaar-app after reading everything UIDAI publishes for verifiers.

## 1 · In short

UIDAI publishes a developer site for the Aadhaar App (docs.uidai.gov.in). It
is detailed in places, but **it is not specific enough to build against
without guessing**, so nothing is built:

1. **The key that proves UIDAI signed the record is not published.** The
   credential spec says its `kid` points to "the JWKS endpoint" and names no
   address; another page says the key "is available at www.uidai.gov.in" and
   names no file. Without it the callback cannot be checked, and an unchecked
   callback is the one thing D14-6 forbids.
2. **UIDAI's own pages contradict each other** on the credential: the spec
   says ES256, `typ` `vc+sd-jwt`, `iss` `https://uidai.gov.in`, a `kid`, a
   holder key (`cnf`) and an expiry; UIDAI's published sample is RS256,
   `typ` `sd-JWT`, `"issuer": "UIDAI"`, no `kid`, no `cnf`, no `exp`. The
   spec's digest formula differs from RFC 9901; the sample follows RFC 9901
   (checked: its one disclosure hashes to an entry of its `_sd`).
3. **Two different request protocols are published**, and an integrator
   uses a third QR address. Which one an OVSE uses is not said.
4. **The callback of the QR (portal) flow is unwritten**: UIDAI's page reads
   "<< Header to be looked into >>" and "<< Response from Callback URL to be
   looked into >>".
5. **Nothing in the record says the face check passed.** D14-12 makes a fully
   desk-less check-in depend on it, so we need UIDAI's word on where that is.
6. **The request needs codes UIDAI assigns** (`ac`, "a unique code for the
   AUA which is assigned by UIDAI"; `sa`; the OpenID4VP `client_id`) and its
   staging hosts (`myaadhaarstage.uidai.gov.in`) are not open to the public.

What it takes: section 5 is the list the owner asks UIDAI for once Kyadou is
approved; section 6 is the build (about 6 to 7 working days after that).
**One finding changes the owner's steps now (section 4): the certificate's
private key has to sign every request on our server.**

## 2 · What is public (read 14 December 2026)

| Source | Version, date | What it gives |
|---|---|---|
| UIDAI, *Aadhaar App* developer docs, index: https://docs.uidai.gov.in/llms.txt | No version or dates on any page; read 14 Dec 2026 | Pages listed below; feedback to authsupport@uidai.net.in |
| *Aadhaar SD-JWT Specifications*: https://docs.uidai.gov.in/readme/verifiable-credential-specifications/aadhaar-sd-jwt-specifications | none | The credential: SD-JWT (RFC 9901), W3C VC v1 aligned; header ES256, `vc+sd-jwt`, `kid`; payload `iss`, `id`, `iat`, `exp`, `status`, `_sd_alg`, `_sd`, `cnf` (EC P-256 holder key); the claims (MaskedUID, ResidentName, Dob, Gender, ResidentImage, address parts, AgeAbove18 …); status at `https://pehchaan.uidai.gov.in/credentials/status/<id>` (active, suspended, revoked; "digitally signed") |
| *OPENID4VP Cross-Device Flow*: https://docs.uidai.gov.in/readme/app-to-app-credential-flows/openid4vp-specifications/openid4vp-cross-device-flow | "conforms to OpenID4VP draft 29" | QR = `https://maadhaar.com/openid?value=<decimal>` (JWT → ISO-8859-1 bytes + byte 255 → gzip → big-endian integer → decimal, the same packing as the Secure QR); the app GETs `request_uri` with `Authorization: Bearer <the QR's JWT>`; we answer a request object signed RS256 (`call_back`, `nonce`, `txn`, `ac`, `sc`, `presentation_definition`); the app runs FaceAuth, then POSTs `{ "txn", "token": "<sd-jwt>" }` with a Bearer JWT; we answer `{ "txn", "responseCode": "200", "responseMsg": "Success" }` |
| *OPENID4VP Same Device Flow*: https://docs.uidai.gov.in/readme/app-to-app-credential-flows/openid4vp-specifications/openid4vp-same-device-flow-specifications | none | The same for an app on the same phone; `ac` and `sc` marked "To be verified"; no link format for a web page |
| *Portal Initiated Credential Exchange Journey*: https://docs.uidai.gov.in/readme/app-to-app-credential-flows/uidai-specifications/portal-initiated-credential-exchange-journey | none | UIDAI's own request: header RS256, `typ` `credential-req+jwt`, `kid`; claims `txn`, `i` (CREDENTIAL), `lang`, `sc` (claim bitmap), `m` (0 offline, 1 online face authentication), `pop`, `ac`, `sa`, `cb`, `aud`, `iss`, `exp`, `iat`, `ht`, `jti`; response `txn`, `response` (SD-JWT, base64), `dateTime`, `errCode`, `errInfo`; the callback itself "to be looked into" |
| *App Intiated Credential Exchange Journey*: https://docs.uidai.gov.in/readme/app-to-app-credential-flows/uidai-specifications/app-intiated-credential-exchange-journey | none | The same request from an Android app (intent `in.gov.uidai.rdservice.face.CREDENTIAL`); verification steps ("validates the SD-JWT signature using the UIDAI public key … available at www.uidai.gov.in"); the sample SD-JWT; best practice: request expiry about 5 minutes, check `jti`, keep the signing key in an HSM or USB device, rotate "as per the provisions of the CCA" |
| *Error Codes*: https://docs.uidai.gov.in/readme/app-to-app-credential-flows/uidai-specifications/error-codes | none | 000 "Image capture or match performed successfully", 001 "Face match failed", 111 "Invalid AUA Code", 192 "Unauthorised callback domain", 193 / 197 wrong `iss` / `aud`, 905 "Callback failed. HTTP {status}" … |
| UIDAI, OVSE page: https://uidai.gov.in/en/ovse | content updated 23 Nov 2026; "last reviewed and updated on December 02, 2026" | Apply at ovse.uidai.gov.in; give an SVG logo under 10 KB, a callback URL "where UIDAI posts response data", the name shown in the app, a domain, a Class 3 or Class 2 public certificate valid 2 years, and an Android/iOS application id for app-to-app calls only; the OVSE Handbook and the "OVSE Technology Service Providers" list are downloads (not opened: no downloads in this lane) |
| UIDAI, OVSE FAQ: https://uidai.gov.in/en/ovse-faq | "Last Updated: 16 Sep 2026" | No SDK needed, follow UIDAI's QR guidelines; the credential can carry the last 4 digits, name, address, gender, date of birth, photo; store only with explicit consent, delete verifiably on withdrawal with an acknowledgement; onward sharing only with the recipient and purpose named in writing and granular consent; "cannot be performed on behalf of another entity" |
| SignCare (integrator): https://docs.signcare.io/core/api/aadhaar/aadhaar-ovse-offline-verification | undated | QR `https://maadhaar.com/getIntent?value=...` (not `/openid`), `intent://` on Android and `pehchaan://` on iOS; SD-JWT; a `face_auth` switch on by default; no key source named |
| OpenID for Verifiable Presentations: https://openid.net/specs/openid-4-verifiable-presentations-1_0.html | 1.0 (the page UIDAI links) | The standard UIDAI's cross-device page says it follows. The 1.0 text queries with DCQL; UIDAI still uses `presentation_definition` |
| RFC 9901 (SD-JWT): https://datatracker.ietf.org/doc/rfc9901/ | RFC | Disclosure `[salt, name, value]`, digest = SHA-256 over the base64url disclosure |

Not read, on purpose: the OVSE Playbook PDF (uidai.gov.in/images/OVSE_Playbook.pdf),
the OVSE Handbook and the TSP list (downloads). The master or the owner may
read them; they may answer some of section 5.

## 3 · The gaps, one by one

| # | What we need to build | What the public pages say | Why we cannot pick one |
|---|---|---|---|
| G1 | UIDAI's key to check the record's signature | "the JWKS endpoint" (no address); "available at www.uidai.gov.in" (no file). UIDAI's certificate page (developer section, "UIDAI Certificate Details") answers 404 | Without it every record would pass or fail on trust. `aadhaarQr.ts` refuses with "not set up" when it has no key; this must too |
| G2 | The credential's shape | Spec: ES256, `vc+sd-jwt`, `iss` `https://uidai.gov.in`, `kid`, `cnf`, `exp`. Sample: RS256, `sd-JWT`, `issuer` "UIDAI", none of the others | A checker that insists on either refuses the other. Which one the live app sends is UIDAI's answer |
| G3 | The digest of a disclosure | Spec: SHA-256(b64(salt) ‖ b64(name) ‖ b64(value)), disclosure `[name, value, salt]`. Sample and RFC 9901: SHA-256 of the base64url disclosure `[salt, name, value]` | We would follow RFC 9901 (the sample agrees), but it is UIDAI's to confirm |
| G4 | Which request protocol an OVSE uses | OpenID4VP (QR `…/openid?value=`, `client_id`, `request_uri`, `presentation_definition`) or UIDAI's own (`credential-req+jwt`, `i`, `sc`, `cb`); SignCare's QR is `…/getIntent?value=` | Two different builds. The OVSE form asks for "a callback URL where UIDAI posts", which fits UIDAI's own (`cb`) better than OpenID4VP's `request_uri` |
| G5 | The callback: who calls, what body, how it is authenticated | OpenID4VP: the app POSTs `{txn, token}` with "a valid JWT" in `Authorization` (which JWT is not said; if it is the QR's own, it is printed in the QR and proves nothing). UIDAI's own flow: "to be looked into"; the OVSE page says UIDAI (not the app) posts | We would trust only the SD-JWT's own signature, never the header. Still need the body's field names |
| G6 | The face check (D14-12) | Request: `m` 1 = "online face authentication"; error 001 "Face match failed". OpenID4VP: the app "prompts … FaceAuth". The credential has no face field | Is "a record came back for a request with `m` 1" the same as "the face matched"? D14-12 rests on this |
| G7 | The last four digits (D14-1) | The credential has `MaskedUID`; the request bitmap `sc` has no bit for it (bits 1-40 list name, photo, dob, gender, address … but not MaskedUID) | If it cannot be asked for, the register has no last four from the app |
| G8 | Whose key signs our request, and how the app checks it | "Sign the JWT using the private key", `kid` "verifier key ID" (sample `did:myaadhaarstage.uidai.gov.in:123#1`); the app "validates the JWT signature using JWKS" and asks UIDAI's backend to verify the intent | Presumably the registered Class 2/3 certificate's key; the `kid` format and any JWKS we must host are UIDAI's to say |
| G9 | Opening the app from the guest's own phone (our page is a web page) | Same-device is written for Android apps (intent, application id). SignCare uses `intent://` and `pehchaan://` | Whether a plain `https://maadhaar.com/...` link on a phone opens the app is not written |
| G10 | Staging | Sample hosts `myaadhaarstage.uidai.gov.in`; nothing says how to get access | Every build needs one run against UIDAI's staging before it is switched on |

## 4 · Found: the certificate's private key must sign on our server

UIDAI's request is a JWT "signed using the private key" and the pages advise
keeping that key "in CloudHSM / Local HSM or USB device", rotated "as per the
provisions of the CCA". Every guest's QR needs a fresh request (its own
`txn`, `jti` and an expiry of about 5 minutes), so **our server signs one
per guest, with the key of the certificate Kyadou registers.**

`.local/dec14/steps-kyadou-uidai.html` (section "Before you start") tells the
owner to buy the certificate and "send me the public part only (never the
private key or its PIN)". That is right for the registration form and
**not enough for the build**: a key that lives only on a USB token in an
office cannot sign on the Oracle server. Before buying, the owner asks the
certifying authority for a certificate whose key can be used by a server
(their names for it vary, often a "document signer" certificate, with the key
in a hardware security module or a cloud HSM), and its price. To check with
the CA, not settled here: CCA rules on where the key may live, and whether
Class 2 is still issued (UIDAI's page still names it).

## 5 · What the owner asks UIDAI for, once Kyadou is approved

Send to ovse.registration@uidai.net.in (technical points may go to
authsupport@uidai.net.in, the address the developer docs give). Ask for the
answers in writing, with document versions.

1. **The integration document for an approved OVSE**, with its version and
   date, and which of the published flows applies to an OVSE using a web
   page and a QR: OpenID4VP cross-device, or the "Portal Initiated
   Credential Exchange Journey" (G4).
2. **The codes issued to Kyadou**: the `ac` (and `sa` if any), the
   `client_id`, and what goes in `aud` and `iss` for staging and production
   (G4, G8).
3. **UIDAI's public key(s) that sign the Aadhaar credential**: the JWKS
   address or the certificate files, how a key change is announced, and how
   long an old key stays valid (G1).
4. **One real sample from staging**: a complete callback request (headers and
   body) and the SD-JWT with its disclosures, with the key that verifies it,
   so our check is tested on UIDAI's own bytes (G2, G3, G5).
5. **The callback**: who calls it (the app or UIDAI's server), the body's
   fields, what `Authorization` carries and how we verify it, the answer
   UIDAI expects, and the source addresses or certificate to allow (G5).
6. **The face check**: when the request asks for face authentication (`m`
   1), is a returned credential proof the face matched, and which field says
   so; is "offline face verification" (the 2025 amendment) a different value
   (G6). This is what D14-12 turns on.
7. **The last four digits**: how to request `MaskedUID` (no bit in `sc`)
   (G7).
8. **Our request's signature**: which key (the registered certificate's?),
   the `kid` format, and whether we host a JWKS (G8).
9. **The guest's own phone**: the link a mobile web page uses to open the
   Aadhaar App on Android and iOS, and whether that needs the application id
   field of the form (G9).
10. **Staging access**: the hosts, test Aadhaar profiles, and how long
    staging testing takes before production (G10).
11. **Fees and limits**: any fee per check (regulation 13A(9)) and any rate
    limit.
12. **The credential's status URL**: must an OVSE check it at each
    verification, and how is its signature verified.
13. **The answer to D14-4** (Kyadou passing verified details to its hotel
    customers) if not already given; the build is the same either way, only
    the name the app shows changes.

## 6 · The build, once section 5 is answered

Reuses the Aadhaar QR lane's pieces; nothing new on the guest's register.

**Switch.** Off unless all its settings are on the server; with any missing,
the guest's page and the desk show no button and the routes answer 503 "The
Aadhaar App is not set up yet." (as `QR_NOT_SET_UP`). Proposed names, final
once UIDAI's papers name the values: `AADHAAR_APP_AC` (and `AADHAAR_APP_SA`),
`AADHAAR_APP_CLIENT_ID`, `AADHAAR_APP_KEY` (the signing key or its HSM
reference) with `AADHAAR_APP_KID`, and UIDAI's keys as files
`api/certs/uidai-app-*.pem` (or `AADHAAR_APP_JWKS_URL`, by G1's answer). Each
goes into `src/modules/online-checkin/OWNER-STEPS.md` (a new part 5) and the
release steps, typed by the owner.

| Piece | Where | Reuses | Days |
|---|---|---|---|
| The request: a signed JWT per guest (`txn`, `jti`, about 5 minutes), packed as the decimal QR | `api/src/aadhaarApp.ts` | `node:crypto` sign; the packing is `aadhaarQr.ts`'s read run backwards (gzip, big-endian integer, decimal) | 1 |
| The callback: check UIDAI's signature, each disclosure against `_sd` (RFC 9901), `iss`, expiry, our `txn` unused and unexpired; then the details | `api/src/aadhaarApp.ts`, `api/src/routes/guestAadhaarApp.ts`; a public route listed in `roleGate.ts` | `node:crypto` verify (ES256 or RS256, by G2); no new library. Refusals in words, never a pass without a key | 1.5 |
| Migration 338: the open requests (`txn` hash, the link's hash, expiry, used once); `guest_detail_submissions.source` gains `aadhaar_app`, with a face-checked mark; `guest_aadhaar_records` takes either source | `db/migrations/338_…`, `db/tests/modules/online-checkin.sql` | 332's `guest_aadhaar_qr_submit` pattern (definer function, both hashes), `verified_at`, the one-card-per-stay rule | 1 |
| The guest's page: "Verify with the Aadhaar App" beside "Verify with Aadhaar QR"; opens the app (G9), then waits for the callback and shows the result | `src/modules/online-checkin/` (one line in `Behind`) | `AadhaarQrSection.tsx`'s states and wording | 1 |
| The desk: a live QR on Online check-in for a walk-in (a printed standee cannot carry a request that expires in minutes; the standee points to the guest's page instead) | Online check-in screen | the `qrcode` package already used for the room card (`HotelCard.tsx`) and UPI | 0.5 |
| The outcome: name matches the booking (D14-20, `sameName`) and the face check passed: verified, no desk at all (D14-12); name matches, no face check: verified as the QR is, the desk glances at the handover (D14-6); another name: waits for the desk | the submit function | `sameName`, the `verified` status, the desk's "Seen at the key handover" | in the above |
| The kept copy (D14-18, D14-22): the SD-JWT with its disclosures, on the guest's tick, encrypted where ID photos go; withdraw deletes it; 1 year | the route | `putFiles`, `guest_aadhaar_kept`, `_withdraw`, `_deleted`, `keepWords` | 0.5 |
| Tests with our own keys (a fake UIDAI key pair, a fake holder): a good record, a changed byte, a stranger's key, a replayed `txn`, an expired request, a disclosure not in `_sd`, no key on the server; then one run on UIDAI's staging with the sample of 5.4 | `api/test/guestAadhaarApp.test.ts`, DB tests | `guestAadhaarQr.test.ts`'s shape | 1 |
| Manual A3 (the new button, the desk's QR), MODULE, CHANGELOG, OWNER-STEPS part 5 | docs | | 0.5 |

About **6 to 7 working days**, plus however long UIDAI's staging test takes.
Only the last four digits are kept (D14-1); the photo (`ResidentImage`, a
JPEG we can show) is in the kept copy only, never in the register.

## 7 · Questions for the owner

1. **The certificate (section 4).** Buy one whose key our server can use,
   after asking the CA for options and price? *Recommendation: yes; ask the
   CA before buying, and change step "Before you start" of the UIDAI steps
   accordingly.*
2. **The section 5 letter.** Send these questions to UIDAI as soon as Kyadou
   is approved (or with the application, as a covering note)? *Recommendation:
   with the application: the answers decide the build and do not depend on
   approval.* The master drafts; the owner sends (D14-29).
3. **The desk standee.** A live QR on the desk's screen for walk-ins, the
   printed standee pointing to the guest's own page? *Recommendation: yes; a
   printed request expires in minutes (UIDAI's 5-minute advice).*
