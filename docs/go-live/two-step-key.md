# The two-step sign-in key: the owner's steps

What it does: each person's authenticator key (what the 6-digit codes are made from) is kept **encrypted** in the
database, with a key only the server's settings hold. Without it, somebody who got a copy of the database, or of a
backup, could make everybody's codes. Until you do this, two-step sign-in works as it does today and the keys are kept
unencrypted; **Settings, Modules and connections, Connection health** says so on the row **Two-step sign-in keys**.

**Before you start**

- Do this after the release with it is on the server, and working. Not on the same evening: an older release cannot
  read an encrypted key, so if the release had to be taken back, people would need a recovery code.
- Have your own ten recovery codes at hand. Your account menu, **Two-step sign-in**, says how many are left.
- Nobody sets two-step sign-in up again. Each person's key is encrypted at their next right code.

## 1. Make the key

*Where: the server (your SSH window).*

```bash
openssl rand -base64 32
```

It prints one line of 44 characters ending in `=`. That is the key.

## 2. Keep a copy, before anything else

*Where: your password manager.*

Save the line as **Fidato two-step key**, with today's date. Never in a chat, an email or a file, and not beside the
database backups: a backup and the key together are what this is meant to keep apart.

## 3. Put it on the server

*Where: the server.*

```bash
sudo nano /opt/fidato/api/.env
```

Add one line at the end, the key right after the `=`:

```
TWO_STEP_KEY=
```

Save (Ctrl+O, Enter, Ctrl+X), then:

```bash
sudo systemctl restart fidato-api
```

Clear the window afterwards (`clear`), so the key is not left on the screen.

## 4. Check it

*Where: Fidato, as the owner.*

1. **Settings, Modules and connections, Connection health**: **Two-step sign-in keys** reads Working, "Encrypted, except
   ...": the people who have not typed a code since.
2. Sign out, sign in, and type the code from your app. It works as before, and the count goes down by one.

"Not working" with "is not a key": the line was not copied whole. Codes still work; repeat step 3 with the copy from
your password manager.

## If the key is lost or changed

What happens: the server cannot check anybody's 6-digit code. The page says "This server cannot check codes from the
app just now. Use one of your recovery codes...". Nobody who is already signed in and past the code is stopped,
nobody's password changes, and these tries do not count towards the five. Connection health turns red and emails you.

**You have the copy:** put it back (step 3). Everybody's app works again at once.

**The copy is gone too:**

1. Sign in with your password, choose **Use a recovery code instead**, and type one of your ten.
2. **People**, your own card, **Two-step off**, with a reason. Then your account menu, **Two-step sign-in**, **Set it up**.
3. Do the same for each person: **Two-step off** on their card; they set it up again.
4. Make a new key (steps 1 to 4).

**No recovery codes left either** (you, the owner, and nobody who can switch yours off):

*Where: the server. It switches off two-step sign-in for the one email you type, and nothing else.*

```bash
sudo -u postgres psql -d fidato -c "delete from staff_two_step where staff_id = (select id from staff where email = 'YOUR EMAIL')"
```

`DELETE 1` means it is off: your password alone lets you in. Set it up again straight away.

**A new server** (`deploy/IF-THE-SERVER-DIES.md`): `TWO_STEP_KEY` is one of the lines you type again. It must be the
same key, or the steps above apply.
