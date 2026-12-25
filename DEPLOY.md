# Panduan Deploy ManagISP ke VPS via CI/CD (GitHub Actions)

Panduan ini menjelaskan cara deploy **ManagISP** (backend **Rust / Loco.rs** + frontend **React / Vite**) ke VPS Linux (Ubuntu 22.04/24.04 atau Debian 12) secara otomatis setiap kali ada `push` ke branch `main` menggunakan **GitHub Actions**.

## Arsitektur Deploy

```text
Push ke branch main
  └─> GitHub Actions
        ├─ 1. Build frontend React (frontend/dist)
        ├─ 2. Build backend Rust release (target/release/main)
        ├─ 3. Upload artefak ke VPS via SSH/rsync (/opt/managisp)
        └─ 4. Restart service systemd (managisp) + cek status
                └─> Nginx (HTTPS / WSS) ──> http://127.0.0.1:5157
```

---

## 1. Persiapan Awal di VPS

Login ke VPS sebagai `root` atau user dengan akses `sudo`.

### a. Install dependensi sistem

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx certbot python3-certbot-nginx postgresql postgresql-contrib rsync curl ca-certificates
```

### b. Siapkan database PostgreSQL

```bash
sudo -u postgres psql
```

```sql
CREATE USER managisp WITH PASSWORD 'GANTI_PASSWORD_KUAT';
CREATE DATABASE managisp OWNER managisp;
\c managisp
GRANT ALL ON SCHEMA public TO managisp;
\q
```

### c. Buat user deploy dan struktur direktori

```bash
sudo useradd -m -s /bin/bash deploy || true
sudo mkdir -p /opt/managisp/frontend/dist /opt/managisp/config /opt/managisp/uploads
sudo chown -R deploy:deploy /opt/managisp
```

> **Catatan izin restart service:** agar user `deploy` dapat me-restart service tanpa password sudo:
> ```bash
> echo "deploy ALL=(ALL) NOPASSWD: /usr/bin/systemctl restart managisp, /usr/bin/systemctl status managisp, /usr/bin/systemctl is-active managisp" | sudo tee /etc/sudoers.d/managisp-deploy
> sudo chmod 440 /etc/sudoers.d/managisp-deploy
> ```

### d. Siapkan SSH Key untuk GitHub Actions

Di laptop lokal (atau langsung di VPS):

```bash
ssh-keygen -t ed25519 -C "github-actions-managisp" -f ~/.ssh/managisp_deploy -N ""
```

- Salin isi `~/.ssh/managisp_deploy.pub` ke `/home/deploy/.ssh/authorized_keys` di VPS:
  ```bash
  sudo mkdir -p /home/deploy/.ssh
  sudo touch /home/deploy/.ssh/authorized_keys
  # paste isi managisp_deploy.pub ke file tersebut
  sudo chown -R deploy:deploy /home/deploy/.ssh
  sudo chmod 700 /home/deploy/.ssh
  sudo chmod 600 /home/deploy/.ssh/authorized_keys
  ```
- Simpan isi `~/.ssh/managisp_deploy` (private key) untuk dimasukkan ke GitHub Secret `VPS_SSH_KEY`.

### e. Buat file `.env` produksi di VPS

Buat file `/opt/managisp/.env` (hanya ada di VPS, **jangan** di-commit ke Git):

```env
APP_NAME=ManagISP
APP_ENV=production
APP_KEY=base64:GANTI_DENGAN_KEY_RANDOM_32_BYTE_BASE64
APP_URL=https://panel.domainanda.com
APP_HOST=https://panel.domainanda.com
APP_PORT=5157

DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5432
DB_DATABASE=managisp
DB_USERNAME=managisp
DB_PASSWORD=GANTI_PASSWORD_KUAT

MANAGISP_ADMIN_USER=admin
MANAGISP_ADMIN_PASS=GANTI_PASSWORD_ADMIN_KUAT
```

Generate `APP_KEY` baru:

```bash
echo "base64:$(openssl rand -base64 32)"
```

Amankan file `.env`:

```bash
sudo chown deploy:deploy /opt/managisp/.env
sudo chmod 600 /opt/managisp/.env
```

---

## 2. Konfigurasi `systemd` Service

Buat `/etc/systemd/system/managisp.service`:

```ini
[Unit]
Description=ManagISP Backend & SPA Server (Loco.rs)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=deploy
Group=deploy
WorkingDirectory=/opt/managisp
EnvironmentFile=/opt/managisp/.env
ExecStart=/opt/managisp/main start -e production
Restart=always
RestartSec=5
LimitNOFILE=65536

# Hardening dasar
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Aktifkan service (akan berjalan otomatis setelah deploy pertama):

```bash
sudo systemctl daemon-reload
sudo systemctl enable managisp
```

> Karena `config/production.yaml` sudah mengaktifkan `auto_migrate: true` dan `spa.must_exist: true`, pastikan `frontend/dist` selalu terupload bersamaan dengan binary `main`.

---

## 3. Konfigurasi Nginx Reverse Proxy + WebSocket + SSL

Buat `/etc/nginx/sites-available/managisp`:

```nginx
server {
    listen 80;
    server_name panel.domainanda.com;

    client_max_body_size 10M;

    # WebSocket (Traffic Monitor / Telemetry)
    location /ws {
        proxy_pass http://127.0.0.1:5157;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400;
    }

    # REST API & SPA Frontend
    location / {
        proxy_pass http://127.0.0.1:5157;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Aktifkan konfigurasi Nginx dan pasang SSL gratis via Let's Encrypt:

```bash
sudo ln -s /etc/nginx/sites-available/managisp /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d panel.domainanda.com
```

---

## 4. Konfigurasi GitHub Secrets

Buka repositori di GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, lalu tambahkan:

| Secret | Contoh Nilai | Keterangan |
| --- | --- | --- |
| `VPS_HOST` | `103.xx.xx.xx` atau `panel.domainanda.com` | IP atau domain VPS |
| `VPS_USER` | `deploy` | User SSH non-root di VPS |
| `VPS_PORT` | `22` | Port SSH VPS (opsional, default `22`) |
| `VPS_SSH_KEY` | `-----BEGIN OPENSSH PRIVATE KEY----- ...` | Private key SSH (`~/.ssh/managisp_deploy`) |

---

## 5. Workflow CI/CD (`.github/workflows/deploy.yml`)

Workflow sudah tersedia di [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml). Alurnya:

1. Berjalan otomatis saat `push` ke branch `main` (atau manual lewat tab **Actions → Run workflow**).
2. **Build frontend**: `npm ci && npm run build` di folder `frontend/`.
3. **Build backend**: `cargo build --release` (dengan cache Cargo agar build berikutnya jauh lebih cepat).
4. **Backup binary lama** di VPS (`main.bak`) untuk memudahkan rollback cepat.
5. **Sinkronisasi artefak** ke `/opt/managisp` menggunakan `rsync`:
   - `target/release/main` → `/opt/managisp/main`
   - `frontend/dist/` → `/opt/managisp/frontend/dist/`
   - `config/` → `/opt/managisp/config/`
   - File `.env` dan folder `uploads/` di VPS **tidak ditimpa**.
6. **Restart service**: `sudo systemctl restart managisp` lalu verifikasi status `is-active`.

---

## 6. Operasional, Log, & Rollback

### Cek status & log aplikasi

```bash
sudo systemctl status managisp
sudo journalctl -u managisp -f -n 100
```

### Rollback cepat ke versi sebelumnya

Jika deploy baru bermasalah:

```bash
cd /opt/managisp
mv main main.bad && mv main.bak main
sudo systemctl restart managisp
```

### Troubleshooting Umum

- **Error `Address already in use` (port 5157)**: cek proses lain dengan `sudo ss -tlnp | grep 5157`, atau ganti `APP_PORT` di `/opt/managisp/.env` dan sesuaikan `proxy_pass` di Nginx.
- **Error `frontend/dist` tidak ditemukan**: `config/production.yaml` memakai `must_exist: true`. Pastikan step rsync `frontend/dist/` berhasil dan kepemilikan file milik `deploy:deploy`.
- **Error `permission denied for schema public` (PostgreSQL 15+)**: jalankan `GRANT ALL ON SCHEMA public TO managisp;` sebagai user `postgres`.
- **WebSocket Traffic Monitor gagal konek**: pastikan header `Upgrade` dan `Connection "upgrade"` sudah ada di block `location /ws` Nginx.
- **Koneksi ke MikroTik dari VPS**: pastikan firewall VPS membuka koneksi keluar ke port API MikroTik (`8728` / `8729`) atau gunakan VPN (WireGuard/L2TP) antara VPS dan router MikroTik.
