# Deploying Smart Farm (production)

Production runs on **one Linux server with Docker**. Local development on the
laptop does **not** use Docker (see the READMEs).

| Service | What it does | Reachable from the internet |
|---|---|---|
| `web` | Caddy: HTTPS certificate (Let's Encrypt, renewed automatically), the web app, `/api` → server | 80, 443 |
| `server` | The API (Node) | no (through `web`) |
| `migrate` | Applies database migrations, then exits | no |
| `db` | PostgreSQL 17 | no |
| `mqtt` | Mosquitto for the Raspberry Pis, **TLS only** | 8883 |
| `backup` | Daily backup of the database and uploads, encrypted copy to Google Drive | no |

Everything is configured in **`.env.production`** (copied from
`.env.production.example`). It is never committed.

---

## 1. What you need

- A server with Ubuntu 22.04 or 24.04, at least 1 GB RAM (2 GB or more is better), 20 GB disk.
  A free option is in [section 9](#9-free-option-oracle-cloud-always-free-vm).
- A domain name (or a subdomain) whose **A record** points to the server's public IP.
- Ports **80, 443 (TCP and UDP) and 8883 (TCP)** open to the internet.
- An email account that can send mail by SMTP (Gmail with an App Password works).

## 2. Install Docker and get the code

```bash
# Docker Engine + the compose plugin (official script)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER      # then log out and in again

# The code (private repository: log in with `gh auth login`, or use a deploy key)
git clone https://github.com/<you>/smart-farm.git
cd smart-farm
```

## 3. Settings

```bash
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```

Fill every value. Generate passwords and secrets with `openssl rand -base64 48`:

- `APP_DOMAIN`, `APP_URL`, `CORS_ORIGINS`: your domain (`https://` in the last two).
- `POSTGRES_PASSWORD` and the **same** password inside `DATABASE_URL`.
- `JWT_ACCESS_SECRET`: at least 32 characters.
- `SMTP_*`, `MAIL_FROM`: the email account.
- `SEED_OWNER_*`: the Owner account. Keep `SEED_DEMO=false`: production starts
  with the Owner only — no demo farm, no sample accounts.
- `MQTT_PASSWORD`: the password of the server's broker account (step 4).

## 4. Broker accounts (Mosquitto)

Every connection needs an account: `server` for the API, and one per Raspberry
Pi (username = device ID, password = device secret). The topic rules are in
`pi/deploy/acl` (each Pi only reaches its own topics).

```bash
# The server's account (type the MQTT_PASSWORD from .env.production when asked)
docker run --rm -it -v "$PWD/deploy/mosquitto:/work" eclipse-mosquitto:2 \
  mosquitto_passwd -c /work/passwd server
sudo chown 1883:1883 deploy/mosquitto/passwd && sudo chmod 600 deploy/mosquitto/passwd
```

## 5. First start

```bash
mkdir -p backups deploy/rclone
sudo chown 1000:1000 backups deploy/rclone   # the backup container runs as user 1000

docker compose up -d --build
docker compose run --rm migrate node prisma/seed.js   # creates the Owner (once)
docker compose ps                                     # all "running" / "healthy"; migrate "exited (0)"
```

Open `https://<your domain>` and log in as the Owner. The first start can take
a minute while Caddy gets the certificate.

## 6. Adding a Raspberry Pi

1. In the website (Owner/Admin → Devices), add the controller: it shows the
   **device ID** and **secret** once.
2. Give it a broker account and reload the broker:
   ```bash
   docker run --rm -it -v "$PWD/deploy/mosquitto:/work" eclipse-mosquitto:2 \
     mosquitto_passwd /work/passwd <device-id>          # type the secret
   docker compose kill -s HUP mqtt                      # reload accounts and ACL
   ```
3. On the Pi, in `config.yaml` (details in `pi/docs/MQTT.md`):
   ```yaml
   mqtt:
     host: <your domain>
     port: 8883
     tls: true
     ca_file: null
   ```
   and the same device ID / secret. Restart the Pi service
   (`sudo systemctl restart smartfarm`). It shows as online within a minute.

## 7. Everyday operations

```bash
git pull && docker compose up -d --build   # update to the latest version (migrations run by themselves)
docker compose logs -f server              # follow a log: server, web, mqtt, backup, db
docker compose restart server
docker compose ps
```

Logs are rotated automatically (5 × 10 MB per service).

## 8. Backups

Every day at `BACKUP_TIME` (03:00 Cairo time) the `backup` service writes a
folder `backups/<YYYY-MM-DD_HHmm>/` with:

- `db.dump`: the whole database (`pg_dump`, custom format),
- `uploads.tar.gz`: the uploaded files (payment screenshots).

Local copies older than `BACKUP_KEEP_DAYS` (14) are deleted. Then the folder is
**encrypted and uploaded to Google Drive** (rclone "crypt"), and copies older
than `BACKUP_REMOTE_KEEP_DAYS` (30) are deleted there. If any step fails, the
Owner gets an email and the error is in `docker compose logs backup`.

```bash
docker compose run --rm backup node scripts/backup.mjs   # a backup now
ls backups/
```

### 8.1 One-time Google Drive setup (rclone)

The server has no browser, so Google's sign-in is done on your laptop.

1. On the laptop install rclone (https://rclone.org/install/) — needed only for this sign-in.
2. On the server:
   ```bash
   docker compose run --rm backup rclone config
   ```
   - `n` (new remote) → name **`gdrive`** → storage **`drive`**.
   - `client_id` / `client_secret`: leave empty.
   - scope: **`drive.file`** (rclone only sees the files it creates).
   - `root_folder_id`, `service_account_file`: empty. Advanced config: `n`.
   - "Use web browser to automatically authenticate?": **`n`**. It prints a
     command: run `rclone authorize "drive"` **on the laptop**, sign in to Google
     in the browser that opens, and paste the result back on the server.
   - Shared drive: `n`. Confirm with `y`.
3. Still in `rclone config`, add the encrypted layer:
   - `n` → name **`gdrive-crypt`** → storage **`crypt`**.
   - remote: **`gdrive:smartfarm-backups`**.
   - filename encryption: `standard`; directory name encryption: `true`.
   - password: `g` (generate), length 128 → **save it**. Salt password: `g` again → **save it**.
   - Confirm with `y`, then `q` to quit.
4. **Store the two crypt passwords outside the server** (e.g. in a password
   manager). Without them the copies on Google Drive cannot be decrypted — not
   even by you.
5. In `.env.production`: `BACKUP_RCLONE_REMOTE=gdrive-crypt:`, then
   ```bash
   docker compose up -d backup
   docker compose run --rm backup node scripts/backup.mjs
   docker compose run --rm backup rclone lsf -R gdrive-crypt:   # the backup, readable through the crypt remote
   ```
   On drive.google.com the folder `smartfarm-backups` only shows scrambled names.

### 8.2 Restoring

**This replaces the current data.** Stop the server first.

```bash
docker compose stop server backup
# From a local copy:
docker compose run --rm backup node scripts/restore.mjs /app/backups/<YYYY-MM-DD_HHmm> --yes
# Or from Google Drive (download it first):
docker compose run --rm backup rclone copy gdrive-crypt:<YYYY-MM-DD_HHmm> /app/backups/<YYYY-MM-DD_HHmm>
docker compose run --rm backup node scripts/restore.mjs /app/backups/<YYYY-MM-DD_HHmm> --yes
docker compose start server backup
```

On a brand-new server: do steps 2–4, copy the rclone config folder
(`deploy/rclone/`) from your safe place, `docker compose up -d db`, restore as
above, then `docker compose up -d`.

## 9. Free option: Oracle Cloud "Always Free" VM

Oracle Cloud's free tier includes a VM that is enough for this project.

1. Create an account at https://www.oracle.com/cloud/free/ (a card is asked for
   verification; Always Free resources are not charged).
2. **Compute → Instances → Create instance**:
   - Image: **Canonical Ubuntu 24.04**.
   - Shape: **Ampere (VM.Standard.A1.Flex)**, e.g. 2 OCPU / 12 GB RAM (inside
     the free limits). All images used here run on ARM.
   - Add your SSH public key. Create.
3. **Open the ports in Oracle's firewall**: Instance → its subnet → Security
   List → *Add Ingress Rules* from `0.0.0.0/0`: TCP **80**, TCP **443**,
   UDP **443**, TCP **8883**.
4. **Open them in Ubuntu too** (Oracle's Ubuntu images block them by default):
   ```bash
   sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443,8883 -j ACCEPT
   sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
5. Point your domain's A record to the instance's public IP, then follow
   sections 2–8 (connect with `ssh ubuntu@<public IP>`).

Note: Oracle may reclaim an Always Free VM that stays almost idle for a long
time; the daily backups on Google Drive are what protects the data.

## 10. Security checklist

- `.env.production`, `deploy/mosquitto/passwd` and `deploy/rclone/` are on the
  server only (all are in `.gitignore`).
- Only ports 80, 443 and 8883 are open; the database and the internal broker
  port are not published.
- MQTT from the internet is TLS only; every Pi has its own account and the ACL
  keeps it to its own topics.
- Backups leave the server encrypted; the crypt passwords are kept elsewhere.
