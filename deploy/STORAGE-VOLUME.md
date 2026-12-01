# The file store on its own 100 GB disk

> **OPTIONAL, WHEN THE OWNER CHOOSES (the owner, 2 December 2026).** Nothing
> here is needed for the PMS to work. Without it the file store stays exactly
> where it is today (`UPLOAD_DIR`, `/var/lib/fidato/uploads` on the 47 GB boot
> disk), and everything built on 2 December uses it as it is: the kept copies
> of invoices and vouchers, and **Connection health → File store**, which shows
> that folder's disk, its used and free space, red under 10% free. The account
> stays on Oracle Always Free; the volume below is inside its free allowance.
>
> Every step is the owner's, typed by the owner. Nothing here is run by an
> agent, and nothing is a deploy.

## What the file store holds

One folder, `UPLOAD_DIR` (`api/src/storage.ts`), the API's own (`fidato`):

| What | Where in the folder | Since |
|---|---|---|
| Bills, receipts, repair and bar bills, slips: every attachment | `<hotel id>/<id>.jpg|png|webp|heic|pdf` | 077 |
| **The copy we kept** of every tax invoice and credit note as issued, and every voucher as sent: never written over, never deleted but by the owner's full reset | `<hotel id>/kept/<id>.pdf` | 2 December |
| Guests' ID photos, **only once `ID_PHOTO_STORE=disk` is set (step B)**: the same encrypted bundle Drive gets today, never an open image | `id-photos/<HOTEL CODE>/<id>.zip` | 2 December |

Invoices are kept at least 72 months (CGST Act s.36(1), Rule 56). A kept copy
is a few tens of KB: a 100 GB disk is many years of them.

The nightly copy off the server (`fidato-uploads-backup`, 03:15, D27-377) sends
every file in the folder, these new ones included, to the `pms-uploads` bucket,
which never deletes. Nothing about it changes here.

## The one decision in this page

**The volume is mounted AT the folder the API already uses,
`/var/lib/fidato/uploads`, not at a new path.** The brief named
`/srv/fidato-files`; a new path would mean a new `UPLOAD_DIR` in `api/.env`, a
new writable path in the API's service unit (it runs under
`ProtectSystem=strict`), a new nightly-copy cron line and new `.sent` and
`.status` files - and the next `launch.sh` would put all four back to
`/var/lib/fidato/uploads`, because that is what `deploy/customer.sh` says. At the
same path, nothing in the API, the unit, the cron or the backups changes:
`UPLOAD_DIR` stays as it is. *(Recommendation, built under D27-396; the owner may
say otherwise.)*

When the volume is mounted, the folder under it is root's and the API cannot
write there: a volume that failed to mount shows **File store** red on
Connection health (and in the alert email), instead of bills quietly landing on
the boot disk.

## A1 · Create the volume (10 minutes)

*The Oracle console*: Storage → Block Volumes → **Create Block Volume**.

- Name `fidato-files`; compartment: the instance's.
- Availability domain: **the instance's own, `AP-MUMBAI-1-AD-1`** (a volume
  attaches only in its own availability domain - check it on the instance's
  page).
- Size **100 GB**; Volume performance **Balanced (10 VPU)**.
- Encryption: Oracle-managed keys.
- Backup policy: none (the nightly copy to `pms-uploads` is the backup).

Always Free: block storage is free up to **200 GB in total**, boot volumes
included. Today: the 47 GB boot disk + this 100 GB = **147 of 200 GB**. Check
Governance → Limits, Quotas and Usage before creating it if any other volume
exists.

## A2 · Attach it to the instance (5 minutes)

*The Oracle console*: Compute → Instances → the PMS's instance → Attached
block volumes → **Attach block volume**: `fidato-files`, attachment type
**Paravirtualized**, access **Read/write**. (Paravirtualized needs no iSCSI
commands on the server.) Wait for **Attached**.

## A3 · Partition, format and mount it (15 minutes)

*The server, over ssh as `opc`*. First, which disk is new: the one of about
100 GB with nothing on it.

```bash
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT
```

It is usually `sdb`. **Every command below names it; if yours is another
letter, use that one.** A wrong letter here erases the boot disk, so check
twice that it is the 100 GB one with no `FSTYPE` and no `MOUNTPOINT`.

```bash
DISK=/dev/sdb
sudo parted -s "$DISK" mklabel gpt mkpart fidato-files xfs 1MiB 100%
sudo mkfs.xfs -L fidato-files "${DISK}1"
sudo blkid "${DISK}1"            # note the UUID="..." it prints
```

Mount it somewhere temporary first, to copy today's files in (A4):

```bash
sudo mkdir -p /mnt/fidato-files
sudo mount "${DISK}1" /mnt/fidato-files
```

## A4 · Copy today's files onto it (5-15 minutes)

*The server, over ssh as `opc`*. Stop the API so nothing is written while the
files move (the desk is offline for these few minutes - do it at night):

```bash
sudo systemctl stop fidato-api
sudo rsync -a /var/lib/fidato/uploads/ /mnt/fidato-files/
sudo diff -r /var/lib/fidato/uploads /mnt/fidato-files && echo SAME
```

It must print `SAME`. Then set the old folder aside (kept until A6 has
passed), make the empty mount point root's, and mount the volume there, by
its UUID, every boot, with `nofail` so a missing volume never stops the
server starting:

```bash
sudo umount /mnt/fidato-files
sudo mv /var/lib/fidato/uploads /var/lib/fidato/uploads.before-volume
sudo install -d -o root -g root -m 755 /var/lib/fidato/uploads
echo 'UUID=<the UUID from A3> /var/lib/fidato/uploads xfs defaults,nofail 0 2' | sudo tee -a /etc/fstab
sudo systemctl daemon-reload
sudo mount /var/lib/fidato/uploads
sudo chown fidato:fidato /var/lib/fidato/uploads
sudo chmod 700 /var/lib/fidato/uploads
findmnt /var/lib/fidato/uploads
```

`findmnt` must show the volume. The `chown` and `chmod` apply to the volume's
own top folder (`fidato`, as `launch.sh` makes it); the mount point under it
stays root's.

## A5 · Start the API again (1 minute)

*The server, over ssh as `opc`*. `UPLOAD_DIR` does not change - it is still
`/var/lib/fidato/uploads`:

```bash
sudo systemctl start fidato-api
sudo systemctl is-active fidato-api
```

## A6 · Check it (5 minutes)

1. *The PMS, signed in as the owner*: **Settings → Connection health**. The
   **File store** row is green and reads
   `/var/lib/fidato/uploads: … GB used, about 98 GB free (…%)`.
2. *The PMS*: attach any bill photo (Petty cash, a paid-out), or issue a tax
   invoice on a test-free stay, and open it again.
3. *The server, over ssh as `opc`*: the newest file is on the volume:

   ```bash
   sudo ls -lt /var/lib/fidato/uploads/*/ | head
   df -h /var/lib/fidato/uploads
   ```

4. After a day of normal use, the old copy can go:
   `sudo rm -r /var/lib/fidato/uploads.before-volume` *(the server, as `opc`)*.

## A7 · The nightly copy includes it (nothing to do)

`fidato-uploads-backup /var/lib/fidato/uploads fidato` runs at 03:15
(`/etc/cron.d/fidato-uploads`) on the same folder, now the volume, and sends
every file not yet sent, the `kept/` and `id-photos/` folders included. Its
record (`/var/lib/fidato/uploads.sent`) and status line (`.status`) sit beside
the folder, on the boot disk, as before. To see the next night's result,
*the server, over ssh as `opc`*:

```bash
cat /var/lib/fidato/uploads.status
```

Getting files back after a lost server is unchanged
(`deploy/IF-THE-SERVER-DIES.md`): `fidato-uploads-backup get` now also takes a
kept copy's name and an ID bundle's.

## B · Later, the owner's decision: guests' ID photos on this disk

Today guests' ID photos go, encrypted, to Google Drive through the CRS's n8n
(D27-209), and **they stay there until the owner says otherwise in their own
words**. To keep NEW ones on the file store instead - the same encrypted
bundle, never an open image - *the server, over ssh as `opc`*:

```bash
echo 'ID_PHOTO_STORE=disk' | sudo tee -a /opt/fidato/api/.env
sudo systemctl restart fidato-api
```

Photos already in Drive stay there and still open and delete from Drive: each
photo's row says where it is. Keep `ID_PHOTO_N8N_URL` and
`ID_PHOTO_N8N_SECRET` set while any remain in Drive. Back to Drive: remove the
line and restart.
