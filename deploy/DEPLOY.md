# Putting naniprioz online (Ubuntu VPS + Caddy)

Works on any fresh Ubuntu 22.04 or 24.04 VPS: Hetzner, Hostinger VPS, DigitalOcean, Vultr.
Cost: about $4-7 a month for the server. HTTPS, backups and Cloudflare are free.

## What you need
1. A VPS with Ubuntu 24.04 (1 GB RAM is enough) and its IP address.
2. Your domain, with access to its DNS settings.
3. An SSH login to the server (the provider shows the root password or lets you add a key).

## Steps
1. **Point the domain at the server.** In your domain's DNS add two `A` records:
   - `@` (the bare domain) -> your server IP
   - `www` -> your server IP
   If you use Cloudflare, set both to "DNS only" (grey cloud) for the first setup.
2. **Log in** to the server: `ssh root@YOUR.SERVER.IP`
3. **Run the setup** (replace the domain):
   ```
   curl -fsSLO https://raw.githubusercontent.com/arperkata/naniprioz/main/deploy/setup.sh
   bash setup.sh yourdomain.com
   ```
   It takes about 3 minutes. At the end it prints your admin password once. Copy it.
4. **Open** `https://yourdomain.com` and `https://yourdomain.com/admin`. Change the password in Admin > Account.
5. **Order emails:** `nano /etc/naniprioz.env`, remove the `#` from the SMTP lines and fill them in (Brevo free works), then `systemctl restart naniprioz`. Test it in Admin > Layout & content > Order emails.
6. **Card payments:** Admin > Payments. Start in test mode, and set your website address to `https://yourdomain.com`.
7. Make a real test order before you share the link.

## Everyday commands (run on the server)
| What | Command |
|---|---|
| See live logs | `journalctl -u naniprioz -f` |
| Restart the shop | `systemctl restart naniprioz` |
| Update to the newest code from GitHub | `naniprioz-update` |
| Back up now | `naniprioz-backup` (also runs daily at 03:30) |
| Edit settings | `nano /etc/naniprioz.env` then restart |

Your shop data lives in `/var/lib/naniprioz` (data and uploads). Updates never touch it.
Backups are in `/var/backups/naniprioz` (last 14 days). **A backup on the same server is not enough.** Either set `RCLONE_REMOTE` in `/etc/naniprioz.env` (Backblaze B2 or Google Drive via rclone) or turn on the provider's snapshot feature, and download a backup now and then from Admin > Account.

## Using Cloudflare in front (optional, free)
1. Move your domain's DNS to Cloudflare and turn the orange cloud on.
2. SSL/TLS mode: **Full (strict)**.
3. In `/etc/naniprioz.env` set `TRUST_CLOUDFLARE=1`, then `systemctl restart naniprioz`. (This makes login and checkout limits use the visitor's real address.)

## Update with one click from GitHub (optional)
Add three repository secrets (Settings > Secrets and variables > Actions): `SERVER_HOST` (the IP), `SERVER_USER` (`root`), `SERVER_SSH_KEY` (a private key whose public half is in the server's `~/.ssh/authorized_keys`). Then Actions > Deploy > Run workflow.

## Hostinger notes
- Choose a **VPS** plan (KVM), template **Ubuntu 24.04 plain OS** (not a control-panel template). Then follow the steps above.
- Regular Hostinger *web hosting* (hPanel, shared) is not the same thing. It can run Node apps only on some plans and you cannot use Caddy, systemd or the backup timer there, so these files do not apply to it.
- Pick the server location nearest the UAE that the plan offers.

## If something is wrong
- Page does not load: DNS may not have updated yet (wait 10-30 minutes), or run `systemctl status caddy` and `journalctl -u caddy -n 50`.
- "Too many attempts" on login: wait 15 minutes. Limits are per visitor address.
- Lost admin password: `rm /var/lib/naniprioz/data/auth.json`, add `ADMIN_PASSWORD=newlongpassword` to `/etc/naniprioz.env`, `systemctl restart naniprioz`, sign in, then delete that line again. (This also signs out all staff and removes two-step login.)
