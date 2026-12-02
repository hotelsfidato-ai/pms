# The monitor screen (the HP laptop)

The owner, 25 November (D27-401): the HP laptop is **the server's screen**. You sign
in with a password and it shows the server live: requests a second, errors, response
times, CPU, memory, disk, the database and the API's crashes. It is also the machine
you SSH from to deploy. The main PC stays the development machine.

**How it works.** Netdata runs on the server and answers on `127.0.0.1:19999`, so only
the server itself can reach it. When you sign in, the HP opens an SSH tunnel to the
server and shows that page full screen. No new port is opened on the server and no
firewall rule changes. The HP's tunnel key can do one thing, reach that page: it
cannot open a shell or reach anything else.

Every step is yours to type, in order. Each one says where it runs. Nothing here
touches the PMS's code, its database or its users.

| What | Cost on the server |
|---|---|
| Netdata | A few percent of one core and a couple of hundred MB of memory. Its history sits on the server's disk; Connection health's **Disk** row shows it |
| The tunnel | One SSH connection while the HP is signed in |

---

## A1 · The HP: Linux, with a password and an encrypted disk

*The HP, from a USB stick made on your PC with Rufus.* Install Ubuntu 26.04 LTS.
During the install:

- tick **Encrypt the disk** (LUKS) and keep that passphrase in your password manager;
- choose **Require my password to log in** (no automatic login).

This laptop holds keys to a live hotel's server: if it is lost, the disk must be
unreadable without the passphrase.

## A2 · The server: install Netdata, the server only

*Your PC, PowerShell:*

```powershell
ssh -i "$HOME\Downloads\ssh-key-2026-09-01.key" opc@130.210.49.220
```

*The server, over ssh as `opc`:*

```bash
curl -fsSL https://get.netdata.cloud/kickstart.sh -o /tmp/netdata-kickstart.sh
sudo sh /tmp/netdata-kickstart.sh --stable-channel --disable-telemetry --non-interactive
```

`--disable-telemetry` stops Netdata sending its usage statistics. Do **not** connect it
to Netdata Cloud, here or later on its page: that would send the server's figures to
Netdata's servers.

Then keep it on the server alone:

```bash
printf '\n[web]\n    bind to = 127.0.0.1\n' | sudo tee -a /etc/netdata/netdata.conf >/dev/null
sudo systemctl restart netdata
sudo ss -ltnp | grep 19999
```

The last line must show `127.0.0.1:19999` and **nothing else** (no `0.0.0.0`, no `*`,
no `[::]`). If it shows anything else, stop here and send the master chat what it
printed.

## A3 · The server: can Netdata read nginx's log?

That log is where requests a second, error rates and response times come from.
*The same place:*

```bash
sudo -u netdata head -c1 /var/log/nginx/access.log >/dev/null && echo readable
```

It should print `readable`. If it prints `Permission denied` instead, send the master
chat that line. Do not change the log's permissions yourself: it holds every
request, and it is kept a year for CERT-In.

## A4 · The server: the database's charts (optional, recommended)

A login that can read the database's statistics (connections, queries a second,
locks, size) and nothing else: no table, no hotel's data. It is a change on the live
database, so it is your call. *The same place:*

```bash
sudo -u postgres psql -c "create role netdata login" -c "grant pg_monitor to netdata"
printf 'jobs:\n  - name: local\n    dsn: "host=/var/run/postgresql dbname=postgres user=netdata"\n' | sudo tee /etc/netdata/go.d/postgres.conf >/dev/null
sudo systemctl restart netdata
```

The first line should print `CREATE ROLE` and `GRANT ROLE`. Roles belong to the whole
server, so customers' databases on this server show in the same charts.

Then `exit` to leave the server.

## A5 · The HP: the tunnel's own key

*The HP, Terminal:*

```bash
ssh-keygen -t ed25519 -N '' -C hp-monitor -f ~/.ssh/fidato_monitor
cat ~/.ssh/fidato_monitor.pub
```

The second line prints one line starting `ssh-ed25519`. It is the **public** half and
safe to send yourself by email or USB. The key has no passphrase so it can open at
sign-in. A6 limits what it can do on the server, and A1's disk encryption guards
it on the HP.

## A6 · The server: let that key reach Netdata, and nothing else

*Your PC, PowerShell* (the same line as A2), then *the server, over ssh as `opc`*, with
the line from A5 pasted where it says:

```bash
echo 'restrict,port-forwarding,permitopen="127.0.0.1:19999",command="/bin/false" <the line from A5>' >> ~/.ssh/authorized_keys
tail -n 1 ~/.ssh/authorized_keys
```

The last line printed should start `restrict,port-forwarding` and end `hp-monitor`.
`restrict` and `command="/bin/false"` mean this key gets no shell and runs no command.
`permitopen` lets it reach Netdata's port only. This makes a fourth key on `opc` (the
audit of 10 November counted three), and it is the one ending `hp-monitor`.

## A7 · The HP: prove the tunnel

*The HP, Terminal:*

```bash
ssh -i ~/.ssh/fidato_monitor -N -L 19999:127.0.0.1:19999 opc@130.210.49.220
```

The first time, it asks to trust the server. Answer `yes`. Then it sits there with no
prompt, which is correct. Open Firefox at `http://localhost:19999`. You should see the
server's dashboard. If the page offers to sign in to Netdata Cloud, skip it. If it
gives no way to skip, tell the master chat.

Look for these sections (A3 and A4 decide whether the last two are there):

- **System**: CPU, memory, disk, network;
- **systemd** units: `fidato-api`, `nginx`, `postgresql`, `n8n`;
- **Logs**: the journal; filter by `fidato-api` for the API's errors and crashes;
- **Web log nginx**: requests a second, answers by code (4xx, 5xx), response time;
- **PostgreSQL**: connections, transactions, database size.

Press Ctrl+C in the Terminal to close the tunnel. Then prove the key cannot get a
shell:

```bash
ssh -i ~/.ssh/fidato_monitor opc@130.210.49.220 whoami
```

It must **not** print `opc`. It prints nothing, or a refusal, and returns.

## A8 · The HP: the screen at every sign-in

*The HP, Terminal.* The tunnel, kept open and restarted if the network drops:

```bash
mkdir -p ~/.config/systemd/user ~/.config/autostart
cat > ~/.config/systemd/user/fidato-monitor.service <<'EOF'
[Unit]
Description=Tunnel to the Fidato server's Netdata

[Service]
ExecStart=/usr/bin/ssh -i %h/.ssh/fidato_monitor -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 19999:127.0.0.1:19999 opc@130.210.49.220
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
EOF
systemctl --user enable --now fidato-monitor
systemctl --user is-active fidato-monitor
```

The last line should print `active`. Then the page, full screen, at sign-in:

```bash
cat > ~/.config/autostart/fidato-monitor.desktop <<'EOF'
[Desktop Entry]
Type=Application
Name=Fidato monitor
Exec=firefox --kiosk http://localhost:19999
EOF
```

Sign out and back in: the dashboard fills the screen. **Alt+F4** leaves it.

---

## Deploying from the HP

Deploy from the HP with a **second** key of its own. Don't use the tunnel key: that
one cannot run anything, by design. *The HP, Terminal:*

```bash
ssh-keygen -t ed25519 -C hp-deploy -f ~/.ssh/fidato_deploy_hp
cat ~/.ssh/fidato_deploy_hp.pub
```

Give this one a **passphrase** when asked: it can do everything `opc` can. Add its
line to the server **as it is**, with nothing in front (A6's way in, `echo '<line>'
>> ~/.ssh/authorized_keys`). From then on, the release steps' "*the server, over ssh
as `opc`*" start on the HP with:

```bash
ssh -i ~/.ssh/fidato_deploy_hp opc@130.210.49.220
```

## Undo

- *The HP:* `systemctl --user disable --now fidato-monitor` and delete
  `~/.config/autostart/fidato-monitor.desktop`.
- *The server, over ssh as `opc`:* `sed -i '/hp-monitor$/d' ~/.ssh/authorized_keys`
  removes the tunnel key. `sudo systemctl disable --now netdata` stops Netdata, and
  `sudo sh /tmp/netdata-kickstart.sh --uninstall --non-interactive` removes it.
  If A4 was done, `sudo -u postgres psql -c "drop role netdata"`.

## Not built until asked

Netdata's alerts by email or WhatsApp: n8n and Connection health already send
them. Tailscale on the server: this needs none. Locking the server's SSH to Tailscale
alone is a separate decision for the owner.
