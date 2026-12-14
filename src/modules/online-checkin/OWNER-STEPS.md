# Online check-in: the owner's steps (D27-207 to D27-212)

**Who does this:** the owner. Nothing here changes what is live until the
settings are put on the server on a release day, with the master guiding.
Parts 1 and 2 hold no secret. Part 3 has two kinds (a workflow's secret, and
one password per hotel): they go from your password manager to the server
and nowhere else.

Three ways a guest proves who they are on their page: a code on WhatsApp, a
code by email, or Continue with Google. The first two need only the sending
workflow (`deploy/n8n/IMPORT.md`). The third needs the steps in part 2.
Guests' ID photos, encrypted and kept in Google Drive, are part 3.

---

## Part 1 · The code by email (nothing new to set)

The code goes through the same workflow as every other guest message
(`pms-send-crs.json`, `deploy/n8n/IMPORT.md` part B). Two things to know:

1. **Import the current file.** A copy imported before 30 September has no
   email for the check-in code. Import `pms-send-crs.json` again (switch the
   old one off and delete it once the new one works), or paste the
   `guest-link-code` entry into `EMAILS` in its **Read the message** node.
2. **`FROM` must be filled in**, as for every email.

The words of the email are the `guest-link-code` draft in `EMAILS`, yours to
change there: "Your check-in code for {hotel}" and, inside, the six digits
and "It works for 10 minutes. Do not share it with anyone."

---

## Part 2 · Continue with Google: a client ID

**Where:** a web browser, signed in with the Google account that owns the
PMS's project, **poms-fad05**. **Time:** about 10 minutes.

**What it makes:** a "client ID", a public name by which Google knows the
guest's page. It is not a password and unlocks nothing by itself. No Google
account is created for a guest, and no guest is added to the staff's sign-in.

### 2a · What the guest sees in Google's window (once)

1. Open **https://console.cloud.google.com/** and choose the project
   **poms-fad05** in the project picker (top left).
2. **Menu → APIs & Services → OAuth consent screen.** (Newer screens call
   this **Google Auth Platform**, with **Branding** and **Audience** pages.)
3. If it has never been set up, press **Get started** and fill in:
   - **App name:** the name a guest reads in Google's window, "Continue to
     …". Your choice; the group's name is the usual one.
   - **User support email:** an address a guest could write to.
   - **Audience:** **External** (guests are not in your organisation).
   - **Contact email:** yours.
4. On **Audience**, the **Publishing status** must read **In production**.
   If it reads **Testing**, press **Publish app**: in Testing only the
   people you list by hand can use it, and every guest would be refused.
   Nothing here needs Google's review: the page asks only for the account's
   name and email.

### 2b · The client ID

5. **Menu → APIs & Services → Credentials** (newer screens: **Google Auth
   Platform → Clients**).
6. **+ Create credentials → OAuth client ID** (or **Create client**).
7. **Application type:** **Web application**. **Name:** `PMS guest page`.
8. Under **Authorised JavaScript origins**, press **+ Add URI** and type
   exactly: `https://pms.fidatohotels.com` (no slash at the end, no path).
9. Under **Authorised redirect URIs**, press **+ Add URI** and type exactly:
   `https://pms.fidatohotels.com/g-return` (OCI-10: Google sends the guest
   back to this address, so no script of Google's runs on the guest's page).
   Press **Create**.

   > **Already made the client before 2 October?** Open it (**Credentials**
   > → `PMS guest page`), add that same redirect URI, and **Save**. Until it
   > is there, Google refuses the sign-in with "redirect_uri_mismatch" and
   > the guest uses a code instead.
10. Copy the **Client ID**. It ends `.apps.googleusercontent.com`. You may
    tell it to the master: it is not a secret.

> The same box shows a **Client secret**. It is not used. Do not copy it
> anywhere.

### 2c · On the release day

The master gives you the exact command, labelled with where it runs, to put
one setting on the PMS server:

| Setting | What goes in it |
|---|---|
| `GOOGLE_CLIENT_ID` | the Client ID from step 10 |

Until it is set, the guest's page does not show "Continue with Google" and
the other two ways work as they are.

### 2d · Try it

Make a booking with **your own Gmail address** as the guest's email, send
yourself its check-in link, open it on your phone, press **Continue with
Google** and choose that account. The page should say "Verified on this
phone". Then try with a different Google account: it must say "That Google
account is not the one on this booking."

## What to expect

- **The address must be the booking's.** A guest who booked with one
  address and signs in with another is refused, and can use a code instead.
- **Bookings from booking sites** often carry the site's own relay address
  for the guest. Google will never match one; the email code still reaches
  the guest if the site forwards it.
- **Opened inside some apps** (Facebook, Instagram), Google refuses to sign
  in. Opened from WhatsApp, email or the phone's browser it works. A guest
  who meets this can use a code.
- **To switch it off:** remove `GOOGLE_CLIENT_ID` from the server's settings
  and restart. To end it for good, delete the client in step 5's list.

---

## Part 3 · ID photos: encrypted, in Google Drive (D27-207 to D27-212)

**What this is.** A guest may add a photo of their ID on their page, and the
desk may add one at check-in. The photo is **never kept on the PMS server**:
the server encrypts it with **that hotel's own password** and stores it in
Google Drive, and fetches it back only when somebody at the desk opens it.
In Drive it is a file with a name like `3f2c9a1e-….zip` that nobody can open
without the password.

**Until all of this is done, the upload is simply not offered**, and Online
check-in says "ID photos are off for this hotel".

### 3a · Install 7-Zip on your own PC (once)

You open a bundle by hand with **7-Zip** (free, from **7-zip.org**).
Windows' own "Extract" cannot open a password-protected file of this kind.
You install it yourself.

### 3b · The folders in Drive

In the Google Drive **the CRS's n8n saves vouchers to** (the account behind
its "Google Drive" login):

1. **New → Folder**, name it `ID photos`.
2. Open it, and inside make one folder per hotel, named by the PMS's code:
   `5EL`, `AMR` and `GLM` (5 Elements takes ID photos too, D27-235).
3. Open `5EL`. In the browser's address, the folder's **id** is the last
   part, after `/folders/`. Copy it. Do the same for `AMR` and `GLM`.
4. **Do not share these folders** with anybody. They need no sharing: the
   workflow reaches them through the CRS's own Drive login.

The folder ids are not secrets; they go into the workflow
(`deploy/n8n/IMPORT.md`, part D, step 4).

### 3c · One password per hotel

In your password manager, make one password for each hotel:

- **Letters and digits only, 24 or more.** Switch symbols off in the
  generator. (The PMS treats a password shorter than 20, or with any other
  character in it, as not set. The file format's own protection is weak for
  a short password.)
- Save each under a clear name, such as `ID photos AMR`.
- **Never** type one into a chat, an email or a document.

> ⚠ **If a password is lost, that hotel's photos cannot be opened by
> anybody, ever.** There is no master password and no way round it.
>
> ⚠ **Do not change a password once photos exist.** The PMS can no longer
> open the earlier ones (you still can, by hand, with the old password). If
> one must change, tell the master first.

### 3d · The workflow

`deploy/n8n/IMPORT.md`, **part D**: import `pms-id-photos-crs.json` into the
CRS's n8n, give it its own new secret and the Drive login, paste the three
folder ids, switch it Active.

### 3e · On the release day

The master gives you the exact commands, each labelled with where it runs.
You type the values yourself; they are never pasted into a chat.

| Setting | What goes in it |
|---|---|
| `ID_PHOTO_N8N_URL` | the ID photos workflow's Production URL |
| `ID_PHOTO_N8N_SECRET` | that workflow's secret |
| `ID_PHOTO_PASSWORD_5EL` | 5 Elements' password from 3c |
| `ID_PHOTO_PASSWORD_AMR` | Amrapali's password from 3c |
| `ID_PHOTO_PASSWORD_GLM` | Grand Lucent's password from 3c |

### 3f · The check that switches it on - before any guest's photo

This is the first time the Drive steps run, and the first time a bundle is
opened in 7-Zip. **Do all five with a made-up photo** (photograph a blank
card or a piece of paper, not anybody's ID):

1. **Add it.** On a test booking at the hotel, in the check-in, add the photo
   ("A photo or scan of the ID", tick the box, **Add the photo**). It should say
   "Added".
2. **See it in the PMS.** Front desk → **Online check-in** → **ID photos
   kept** → **Show the photo**. Your made-up photo appears.
3. **See it in Drive.** Open the hotel's folder inside `ID photos`. There is
   one new file, named with letters, digits and dashes and ending `.zip`.
   Download it.
4. **Open it in 7-Zip.** Right-click the downloaded file → **7-Zip → Open
   archive**. It lists `about.txt` and `front.jpg`. Double-click
   `front.jpg`: 7-Zip asks for a password. Type the hotel's. The photo
   opens. Close it, try again with a **wrong** password: it must be refused.
   `about.txt` (same password) says the hotel, the booking and the guest.
5. **Delete it.** Back in **ID photos kept** → **Delete the photo**, with a
   reason. The file disappears from the Drive folder, and it is not in
   Drive's bin. Delete the downloaded copy from your PC too.

**All five pass: leave it on.** If any one does not, remove the two
passwords from the server's settings (the upload switches itself off) and
tell the master exactly which step and what it said.

### Opening a bundle by hand, later

Download the file from the hotel's folder → right-click → **7-Zip → Open
archive** → open a file inside → the hotel's password. `about.txt` inside
says whose it is. The file's own name says nothing about the guest, on
purpose: to find one guest's file without opening several, ask the master
for that booking's record id, which is the file's name.

### Who sees a photo in the PMS

- **While the guest's details wait to be checked:** reception and the
  managers, on Online check-in, beside what the guest typed. They remove one
  that is not masked (an Aadhaar must have its first 8 digits hidden), not
  readable or not an ID; the guest's page then asks for another.
- **Once kept** (the desk has confirmed the details, or added the photo at
  check-in): only you, an administrator and the general manager, in **ID
  photos kept**. Only you three delete one, with a reason.
- **Every time anybody opens a photo, who and when is recorded.**
- A removed photo whose file Drive did not delete shows "not yet deleted
  from Drive" with **Try again**.

---

## Part 4 · DigiLocker: Kyadou registers as a requester on API Setu (D14-5, D14-3; 14 December)

**Who registers:** Kyadou, the software company, in its own name, directly on
API Setu with no integrator (D14-5). Fidato Hotels is Kyadou's first customer
(D14-3). You sign for Kyadou as its authorised person, unless you name
somebody else in 4a.

**DigiLocker stays OFF** until you have the keys AND the lawyer's answer
(D7-2). It is built and waiting: with any of its three settings empty, the
guest's page does not offer it.

**What the PMS will never do (D7-2):** run an Aadhaar OTP check or an
Aadhaar e-KYC itself, or fetch the eAadhaar XML. The guest signs in at
DigiLocker themselves, and the PMS keeps only the last four digits of the
Aadhaar (`xxxxxxxx1234`, D14-1) and the name, for the desk to check like any
other ID. The guest ticks the notice before they are sent there; the yes is
recorded when they come back.

**The rules these steps follow** (read 14 December 2026; if API Setu's own
pages say otherwise, they win and the master updates this part):
- *Requester - Meri Pehchaan API Specification*, version 2.4, 9 September
  2026 (apisetu.gov.in/digilocker). The PMS follows it.
- *Partner Organisation Onboarding SOP for DigiLocker*, 5 June 2024.
- *Terms of Use - Requester*, 2 June 2025.
- DigiLocker's onboarding FAQ, updated to 24 March 2025.

> **"Aadhaar login flow - we do not support this anymore"** (that FAQ). It
> means a partner can no longer sign a person in by their Aadhaar number:
> the old sign-up through Aadhaar details was taken out of the specification
> in version 2.3 (September 2023), and in 2.4 "aadhaar" is a sign-up method
> only. It does NOT stop what the PMS asks for: the guest signs in at
> DigiLocker with their mobile as usual, and DigiLocker hands over the masked
> Aadhaar it holds (the `acr aadhaar` request, still in 2.4). Nothing to
> change for us.

### 4a · Before you start (on paper; nothing is typed anywhere yet)

Have each of these ready. The blanks are yours to fill; the master does not
hold Kyadou's legal details.

| What | For Kyadou |
|---|---|
| Legal name, exactly as on the certificate of incorporation | ______ |
| Organisation type (as incorporated, e.g. private limited company) | ______ |
| CIN | ______ |
| PAN | ______ |
| GSTIN | ______ (API Setu checks it; a wrong one stops the sign-up with "GSTN verification failed") |
| Udyam number, if Kyadou has one | ______ |
| Registered address: state, district, PIN code | ______ |
| Kyadou's website, working and describing its online service | ______ (the SOP requires one) |
| **The authorised person** (the SOP: a senior authorised representative) | Name ______, designation ______ |
| Their **own DigiLocker account**, made with their own Aadhaar and mobile | yes / no |
| Their **Indian mobile number** | ______ (an Indian number is mandatory) |
| **An official email at Kyadou's own domain** (`name@<kyadou's domain>`) | ______ |
| Kyadou's digital signature certificate (DSC) | yes / no |

- **The email rule.** API Setu takes only an address at the organisation's
  own domain. Gmail, Yahoo, Outlook and the like "are liable to be
  rejected", and so is an address at `fidatohotels.com`, which is the hotels'
  domain, not Kyadou's. If Kyadou has no domain with mail yet, that comes
  first.
- **The server must be in India.** DigiLocker's FAQ: "a server located in
  India" is mandatory, and the Terms (clause 18) forbid storing or sending
  the data outside India. The PMS server is on Oracle Cloud and its region
  is **not yet confirmed**. **Where: your PC, a browser, signed in to the
  Oracle Cloud Console.** The region's name is at the top right. It must be
  an Indian one (for example "India West (Mumbai)" or "India South
  (Hyderabad)"). If it is anything else, stop here and tell the master.
- **The lawyer's answer first**: whether a hotel may receive the masked
  Aadhaar through Kyadou for its guest register, and the words of the notice
  the guest agrees to (`api/src/routes/guestConsent.ts`, version
  `2026-12-07`).
- **What Kyadou promises by signing the Terms** (read them before you tick):
  an annual audit of the integration by a CERT-In empanelled auditor
  (clause 15); a report of any data breach to DigiLocker within 24 hours
  (clause 13); a privacy notice before any data is taken (clause 12);
  DigiLocker's name and look kept on the button (clause 3); a usage report
  every quarter and a demo of the flow before going live (SOP).
- **Fidato uses what Kyadou registers.** Clause 17 of the Terms lets the
  requester extend the integration to affiliated entities "only upon prior
  written approval by NeGD". Say in the use case (4b, step 4) that Kyadou
  runs the PMS for its hotel customers, Fidato Hotels first, and ask for
  that approval in writing. The master drafts the email; you send it.

### 4b · Sign up as a requester (your PC, a browser, as the authorised person)

1. Open **https://partners.apisetu.gov.in/signin** and press **Continue
   with DigiLocker - MeriPehchaan**. Sign in with the authorised person's
   own DigiLocker (mobile and PIN). No DigiLocker yet: **Sign up** there
   with the same mobile, set a PIN, then sign in.
2. Tick the consent to the Terms of Use, and press **Allow** on DigiLocker's
   consent page.
3. **Personal information:**
   - **Name:** the authorised person's, as on their Aadhaar.
   - **Want to become:** the requester choice (one guide calls it
     **Consumer**). Not "Issuer".
   - **Organization Name:** Kyadou's legal name from 4a.
   - **Designation:** from 4a.
   - **Mobile Number:** the Indian mobile from 4a.
   - **Official Email:** the Kyadou address from 4a.
   Press **Submit**.
4. **Organisation details:**
   - **Organization Type**, **State**, **District**, **Pin Code**: from 4a.
   - **Website URL:** Kyadou's website.
   - **Specific Use Case:** type this, or the lawyer's version of it:
     "Kyadou provides hotel management software. A hotel guest, before
     arriving, opens their booking's page and chooses to prove who they are
     with DigiLocker. With the guest's consent we receive only the name and
     the masked Aadhaar (last four digits) from the OpenID token, for the
     hotel's guest register. We do not fetch the eAadhaar XML or any
     document. Our first customer is Fidato Hotels; we ask NeGD's written
     approval for use by our hotel customers (Terms of Use clause 17)."
   - **About the Organization:** two lines on Kyadou: what it is and since
     when. ______
   Press **Submit**.
5. **Entity verification:** API Setu sends you to Entity Locker. The
   authorised person confirms with an OTP on their Aadhaar's mobile; CIN,
   GSTIN, PAN and Udyam are checked there.
6. **Services:** from the list, choose DigiLocker's **Meri Pehchaan Auth**
   (the sign-in where the guest signs in at DigiLocker and is sent back).
   Submit the application. An email confirms it.
7. **Wait for DigiLocker's call.** Their team telephones the authorised
   person to check the details, and may ask for the demo flow; a committee
   then approves. There is no test environment and no "temporary access for
   testing": the first keys are the real ones.

The portal's own menus and words may differ from these; if a step does not
match what you see, stop and tell the master what the screen shows.

### 4c · The client (your PC, a browser, in the partner portal once approved)

1. Open the client's settings (**Meri Pehchaan Auth**).
2. **Callback (redirect) URL:** type exactly
   `https://pms.fidatohotels.com/g-digilocker`
   (no slash at the end). Changing it later is only by email to DigiLocker,
   with the client ID.
3. **What to ask for:** **OpenID** (the id_token) with **Aadhaar** (the
   masked number). Nothing else: not the eAadhaar XML, not issued or
   uploaded documents, not PAN, driving licence or APAAR. DigiLocker's FAQ
   warns that ticking everything makes the sign-in fail with "invalid
   scope".
4. Copy the **client ID** (not a secret; you may tell it to the master) and
   the **client secret** straight into your password manager. Never into a
   chat, an email or a file: DigiLocker blocks a client whose secret appears
   in public.

### 4d · The keys on the server (the PMS server, on a release day)

The master gives you each command, labelled with where it runs. You type
the values yourself into the server's settings (`api/.env` on the server)
and restart the API:

| Setting | What |
|---|---|
| `DIGILOCKER_CLIENT_ID` | the client ID from 4c |
| `DIGILOCKER_CLIENT_SECRET` | the client secret (from your password manager to the server only) |
| `DIGILOCKER_REDIRECT_URI` | `https://pms.fidatohotels.com/g-digilocker`, exactly as in 4c |

Leave any one empty and DigiLocker stays off.

### 4e · Try it (your phone)

DigiLocker is never offered at a test hotel (D27-296). Try it on a real
booking of your own whose mobile number is your DigiLocker's: open its
guest page, tick the notice, **Continue with DigiLocker**, sign in.
DigiLocker's consent screen names Kyadou, "<the hotel> online check in"
and the purpose "verification". You come back to your page, and the desk's
Online check-in shows an Aadhaar ending in your last four, "from
DigiLocker", waiting to be checked. A DigiLocker with another mobile is
refused; one with no Aadhaar in it is refused with "DigiLocker gave no
Aadhaar for that account".
