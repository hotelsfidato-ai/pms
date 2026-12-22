# Google reviews in Fidato: the owner's steps

What it gives: each hotel's Google reviews on **Sales and guests, Reviews, Google reviews**, and replies sent
from there by the owner, an Admin or the GM. It is off at every hotel until you switch it on (step 6).
Decisions D22D-5 and D22D-9. Checked against Google's pages on 22 December 2026; the addresses are at each step.

**Before you start**

- Use **one** Google account for everything below: the one that is owner or manager of the hotels' Google
  profiles. Reviews are read, and replies are sent, as that account.
- Google asks for a profile that has been verified and active for 60 days or more, with the hotel's website on it.
- These steps come after the release with Google reviews is on the server and the website.
- The client secret and the refresh token are keys to your hotels' Google profiles. Type them only where a step
  says. Never in a chat, an email or a file.

## 1. Make the Google project

*Where: your browser, signed in as that Google account.*

1. Open https://console.cloud.google.com/auth/overview/personal
2. Choose **Create a new project**. Do not use the project Fidato's sign-in uses.
3. Application type: **Desktop app**. Accept the terms, then **Continue**.
4. The box **OAuth client created** shows the **Client ID** and the **Client secret**. Keep that box open, or put
   both in your password manager: Google does not show the secret again.

This is Google's Personal mode. Only your own account can use it, and Google asks for no app check.
Google's page: https://support.google.com/cloud/answer/15544987

If Google does not offer Personal mode, make an ordinary project with a Desktop app client, user type
**External**, and press **Publish app** on the **Audience** page. Left on "Testing", the connection stops after 7 days.
Google's page: https://support.google.com/cloud/answer/15549945

## 2. Ask Google for access

*Where: your browser, the same account.*

1. Open https://console.developers.google.com/project and choose the project from step 1. Copy its **Project number**
   from the **Project info** card.
2. Open https://support.google.com/business/contact/api_default
3. Choose **Application for Basic API Access**, give the project number, and fill in the rest. Use the email address
   that is owner or manager on the hotels' profiles.
4. Google answers by email. Its own page says requests are reviewed within 14 days.

Google's page: https://developers.google.com/my-business/content/prereqs. It also lists "Create an Organization
account"; the page it links to (https://support.google.com/business/answer/7663063) is for agencies that manage other
people's profiles. Leave it out unless Google's answer asks for it.

**To see whether it is approved:** in the project, look at the quota of the Business Profile APIs. 0 a minute is not
approved yet; 300 a minute is approved. Do not ask for more quota while it is 0.

## 3. Switch on three Google services

*Where: your browser, the same project, after Google has approved it.*

1. Open https://console.cloud.google.com/apis/library
2. Find each of these and press **Enable**:
   - **Google My Business API** (the reviews; it can be seen only after approval)
   - **My Business Account Management API**
   - **My Business Business Information API**

Google's page: https://developers.google.com/my-business/content/basic-setup

## 4. Get the refresh token

*Where: your PC, PowerShell.*

```powershell
cd "D:\fidato pms"
node api/scripts/google-reviews-connect.mjs
```

1. Paste the **Client ID**, Enter; then the **Client secret**, Enter. The window clears.
2. It prints a long Google address. Open it in your browser, choose the same Google account, and allow it.
3. The page says "Done". Back in PowerShell: "The refresh token is on the clipboard."

Go straight to step 5; the token is not shown or saved anywhere.

## 5. Put the three settings on the server

*Where: the server (your SSH window).*

```bash
sudo nano /opt/fidato/api/.env
```

Add three lines, with your own values after each `=`:

```
GOOGLE_REVIEWS_CLIENT_ID=
GOOGLE_REVIEWS_CLIENT_SECRET=
GOOGLE_REVIEWS_REFRESH_TOKEN=
```

Save (Ctrl+O, Enter, Ctrl+X), then:

```bash
sudo systemctl restart fidato-api
```

Then copy any other text on your PC, so the token leaves the clipboard.

## 6. Switch it on for one hotel

*Where: Fidato, as the owner or an Admin.*

1. **Settings, Modules and connections, Modules**, under **Sales and guests**: switch **Google reviews** on.
2. Open **Reviews**, then **Google reviews**.
3. Under **This hotel's Google profile**, choose the hotel from Google's list. Check the address, then
   **Save the profile**.
4. The reviews appear. Compare two or three with Google itself.

Do the first reply on a real review yourself: it is public as soon as Google accepts it.

## 7. The other hotels

*Where: Fidato.* Repeat step 6 for each hotel. One Google profile can be matched to one hotel only.

## If something is wrong

| The screen says | What to do |
|---|---|
| Google is not connected yet | One of the three settings is missing on the server (step 5). |
| Google refused Fidato's sign-in | Access was taken away, or the token was not used for six months. Do steps 4 and 5 again. |
| Google refused. Its access may not be approved yet… | Step 2 is not approved, a service in step 3 is off, or the account does not manage that profile. |
| Google did not answer | Wait a few minutes and open it again. |

**To stop it:** switch the module off (one hotel), or remove the three lines and restart (every hotel). To take the
access away at Google too: https://myaccount.google.com/connections

## What Fidato keeps

No review, reviewer, rating or reply is stored. They are read from Google when the screen opens and stay in the
server's memory for three minutes at most. Fidato keeps which Google profile is which hotel's, and for each reply who
sent it, when, and Google's number for the review. Google's rules:
https://developers.google.com/my-business/content/policies

A hotel outside your group (Kyadou) needs its own Google project and its own sign-in.
