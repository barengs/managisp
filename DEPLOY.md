# Panduan Deploy ManagISP ke VPS dengan Docker & CI/CD

Panduan ini menjelaskan cara deploy **ManagISP** (backend **Rust / Loco.rs** + frontend **React / Vite** + **PostgreSQL**) ke VPS Linux menggunakan **Docker**, **Docker Compose**, dan **GitHub Actions (GHCR)**.

## Arsitektur Deploy

```text
Push ke branch main
  └─> GitHub Actions
        ├─ 1. Build multi-stage Docker image (frontend/dist + Rust release binary)
        ├─ 2. Push image ke GHCR (ghcr.io/<owner>/<repo>:latest & :<sha>)
        └─ 3. SSH ke VPS → upload docker-compose.prod.yml → pull & up -d
                └─> Nginx (HTTPS / WSS) ──> 127.0.0.1:5157 ──> Container managisp_app
                                                                  └─> Container managisp_postgres
```

File terkait:

- [Dockerfile](./Dockerfile) — multi-stage build (`node:22-alpine` → `rust:1-bookworm` → `debian:bookworm-slim`)
- [.dockerignore](./.dockerignore) — mengecualikan `target/`, `node_modules/`, `.env`, dll.
- [docker-compose.prod.yml](./docker-compose.prod.yml) — stack produksi (`postgres` + `managisp`)
- [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) — pipeline CI/CD GitHub Actions

---

## 1. Persiapan Awal di VPS

Login ke VPS sebagai `root` atau user dengan akses `sudo`.

### a. Install Docker, Docker Compose plugin, Nginx, & Certbot

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl nginx certbot python3-certbot-nginx

# Install Docker Engine resmi
curl -fsSL https://get.docker.com | sh
```

### b. Buat user deploy & direktori aplikasi

### b. Siapkan akses Docker & direktori aplikasi

Gunakan user sistem yang sedang aktif (mis. user SSH Anda):

```bash
sudo useradd -m -s /bin/bash deploy || true
sudo usermod -aG docker deploy
sudo usermod -aG docker $USER
sudo mkdir -p /var/www/managisp/uploads
sudo chown -R deploy:deploy /var/www/managisp
sudo chown -R $USER:$(id -gn) /var/www/managisp
```

> Setelah `usermod -aG docker $USER`, logout lalu login ulang agar keanggotaan grup `docker` aktif.

### c. Siapkan SSH Key untuk GitHub Actions

Di laptop lokal:

```bash
ssh-keygen -t ed25519 -C "github-actions-managisp" -f ~/.ssh/managisp_deploy -N ""
```

Salin isi `~/.ssh/managisp_deploy.pub` ke `/home/deploy/.ssh/authorized_keys` di VPS:
Salin isi `~/.ssh/managisp_deploy.pub` ke `~/.ssh/authorized_keys` milik user sistem di VPS:

```bash
sudo mkdir -p /home/deploy/.ssh
sudo touch /home/deploy/.ssh/authorized_keys
mkdir -p ~/.ssh
touch ~/.ssh/authorized_keys
# paste isi managisp_deploy.pub ke file tersebut
sudo chown -R deploy:deploy /home/deploy/.ssh
sudo chmod 700 /home/deploy/.ssh
sudo chmod 600 /home/deploy/.ssh/authorized_keys
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

### d. Buat file `.env` produksi di VPS

Buat `/var/www/managisp/.env` (hanya ada di VPS, **jangan** di-commit ke Git):

```env
APP_NAME=ManagISP
APP_ENV=production
APP_KEY=base64:GANTI_DENGAN_KEY_RANDOM_32_BYTE_BASE64
APP_URL=https://panel.domainanda.com
APP_HOST=https://panel.domainanda.com
APP_PORT=5157

DB_CONNECTION=pgsql
DB_HOST=postgres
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
sudo chown deploy:deploy /var/www/managisp/.env
sudo chown $USER:$(id -gn) /var/www/managisp/.env
sudo chmod 600 /var/www/managisp/.env
```

> Catatan: `DB_HOST=postgres` merujuk ke nama service database di [docker-compose.prod.yml](./docker-compose.prod.yml). Migrasi database berjalan otomatis saat container start (`auto_migrate: true`).

---

## 2. Konfigurasi Nginx Reverse Proxy + WebSocket + SSL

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

Aktifkan Nginx dan pasang SSL gratis via Let's Encrypt:

```bash
sudo ln -s /etc/nginx/sites-available/managisp /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d panel.domainanda.com
```

---

## 3. Konfigurasi GitHub Secrets

Buka repositori di GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Secret          | Contoh Nilai                                   | Keterangan                                                        |
| --------------- | ---------------------------------------------- | ----------------------------------------------------------------- |
| `VPS_HOST`    | `103.xx.xx.xx` atau `panel.domainanda.com` | IP atau domain VPS                                                |
| `VPS_USER`    | `deploy`                                     | User SSH di VPS (anggota grup `docker`)                         |
| `VPS_USER`    | `<username-vps>`                             | User sistem SSH di VPS (anggota grup `docker`)                  |
| `VPS_PORT`    | `22`                                         | Port SSH VPS (opsional, default `22`)                           |
| `VPS_SSH_KEY` | `-----BEGIN OPENSSH PRIVATE KEY----- ...`    | Private key SSH (`~/.ssh/managisp_deploy`)                      |
| `GHCR_TOKEN`  | `ghp_...`                                    | Opsional (jika repo/package private, PAT scope `read:packages`) |

---

## 4. Menjalankan Deploy

### Otomatis via CI/CD

Cukup `push` ke branch `main` (atau jalankan manual dari tab **Actions → Deploy ManagISP (Docker) to VPS → Run workflow**).

### Manual Build & Run di VPS (tanpa GHCR)

Jika ingin build langsung di VPS:

```bash
cd /var/www/managisp
docker compose -f docker-compose.prod.yml up -d --build
```

---

## 5. Operasional, Log, & Rollback

### Cek status & log container

```bash
cd /var/www/managisp
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f --tail=100 managisp
```

### Rollback ke commit sebelumnya

Karena setiap deploy mem-push tag `:<7-digit-sha>`, rollback cukup jalankan:

```bash
cd /var/www/managisp
MANAGISP_IMAGE=ghcr.io/<owner>/<repo>:<sha-lama> docker compose -f docker-compose.prod.yml pull managisp
MANAGISP_IMAGE=ghcr.io/<owner>/<repo>:<sha-lama> docker compose -f docker-compose.prod.yml up -d
```

### Backup database PostgreSQL

```bash
docker exec managisp_postgres pg_dump -U managisp managisp > backup_$(date +%F).sql
```

### Troubleshooting Umum

- **Port `5157` sudah dipakai**: ubah `APP_PORT` di `/var/www/managisp/.env` dan sesuaikan `proxy_pass` di Nginx.
- **Error `DB_PASSWORD wajib diisi di .env`**: pastikan file `/var/www/managisp/.env` ada dan berisi `DB_PASSWORD`.
- **Gagal pull dari GHCR (`unauthorized`)**: untuk repositori private, buat GitHub PAT dengan scope `read:packages` lalu simpan di secret `GHCR_TOKEN`.
- **WebSocket Traffic Monitor gagal konek**: pastikan header `Upgrade` dan `Connection "upgrade"` sudah ada di block `location /ws` Nginx.
- **Koneksi container ke MikroTik**: pastikan firewall VPS mengizinkan koneksi keluar ke port API MikroTik (`8728` / `8729`) atau gunakan VPN (WireGuard/L2TP) ke jaringan MikroTik.
