# ManagISP

Penulisan ulang **MIKHMON v3 (MikroTik Hotspot Monitor)** ke arsitektur modern **Rust (Loco.rs + Axum + SeaORM + Tokio WebSocket)** dan **React (Vite + TypeScript + Tailwind CSS)** dalam satu repositori monorepo.

## Fitur Utama & Peningkatan dari MIKHMON v3

- **Database Relasional (SQLite / PostgreSQL via SeaORM):** Menggantikan flat-file `config.php` dan penyimpanan laporan sementara di `/system/script` MikroTik.
- **Konfigurasi `.env` Ala Laravel:** Mendukung variabel `APP_ENV`, `APP_KEY`, `APP_URL`, `APP_PORT`, `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` (otomatis dipetakan ke `DATABASE_URL`, `LOCO_ENV`, `JWT_SECRET`, dan `MANAGISP_MASTER_KEY`).
- **Keamanan Modern:** Password admin di-hash dengan **Argon2id**, autentikasi **JWT**, password API MikroTik dienkripsi **AES-256-GCM**, serta template voucher deklaratif bebas RCE.
- **Real-Time WebSocket Multiplexer:** Menggantikan AJAX polling berulang dengan 1 koneksi collector per router dan *broadcast channel* (`tokio::sync::broadcast`) ke seluruh tab browser.
- **Native Async RouterOS Binary API:** Mendukung autentikasi RouterOS pre-v6.43 (MD5 challenge) maupun post-v6.43 (plaintext), tanpa dependensi PHP.
- **Modul Lengkap:** Termasuk manajemen **Hotspot, Voucher Generator, Quick Print, DHCP, Traffic Monitor, System Scheduler, Sales Report**, serta modul **PPP** (`Secrets`, `Profiles`, `Active`).

Lihat [PHASES.md](./PHASES.md) untuk daftar fase pengerjaan dan status implementasi.

## Konfigurasi `.env` & Migrasi Database (Ala Laravel)

1. Salin `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
2. Pilih driver database di `.env` (`sqlite` atau `pgsql`):
   - **SQLite (default):**
     ```env
     DB_CONNECTION=sqlite
     DB_DATABASE=managisp_dev.sqlite
     ```
   - **PostgreSQL:**
     ```env
     DB_CONNECTION=pgsql
     DB_HOST=127.0.0.1
     DB_PORT=5432
     DB_DATABASE=managisp
     DB_USERNAME=postgres
     DB_PASSWORD=secret
     ```
3. Perintah migrasi database (ekuivalen `php artisan migrate*`):
   ```bash
   cargo run -- db migrate          # Jalankan migrasi pending
   cargo run -- db status           # Cek status migrasi
   cargo run -p migration -- fresh  # Reset & migrasi ulang semua tabel
   cargo run -p migration -- down   # Rollback migrasi terakhir
   ```

   > **Catatan PostgreSQL 15+:** Jika muncul error `permission denied for schema public`, pastikan user `DB_USERNAME` menjadi pemilik database atau diberi hak akses schema `public`:
   >
   > ```sql
   > ALTER DATABASE managisp OWNER TO <db_username>;
   > GRANT ALL ON SCHEMA public TO <db_username>;
   > ```
   >

## Menjalankan Development

```bash
# 1. Jalankan backend Loco.rs (dari folder managisp/)
cargo run -- start

# 2. Jalankan frontend Vite React (terminal terpisah)
cd frontend && npm install && npm run dev
```

## Build Produksi & Deploy VPS

```bash
cd frontend && npm run build
cd .. && cargo build --release
./target/release/main start -e production
```

Untuk panduan deploy otomatis ke VPS menggunakan **GitHub Actions CI/CD**, **systemd**, dan **Nginx + SSL**, lihat [DEPLOY.md](./DEPLOY.md).
