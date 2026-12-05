# ManagISP

Penulisan ulang **MIKHMON v3 (MikroTik Hotspot Monitor)** ke arsitektur modern **Rust (Loco.rs + Axum + SeaORM + Tokio WebSocket)** dan **React (Vite + TypeScript + Tailwind CSS)** dalam satu repositori monorepo.

## Fitur Utama & Peningkatan dari MIKHMON v3
- **Database Relasional (SQLite / PostgreSQL via SeaORM):** Menggantikan flat-file `config.php` dan penyimpanan laporan sementara di `/system/script` MikroTik.
- **Keamanan Modern:** Password admin di-hash dengan **Argon2id**, autentikasi **JWT**, password API MikroTik dienkripsi **AES-256-GCM**, serta template voucher deklaratif bebas RCE.
- **Real-Time WebSocket Multiplexer:** Menggantikan AJAX polling berulang dengan 1 koneksi collector per router dan *broadcast channel* (`tokio::sync::broadcast`) ke seluruh tab browser.
- **Native Async RouterOS Binary API:** Mendukung autentikasi RouterOS pre-v6.43 (MD5 challenge) maupun post-v6.43 (plaintext), tanpa dependensi PHP.
- **Modul Lengkap:** Termasuk manajemen **Hotspot, Voucher Generator, Quick Print, DHCP, Traffic Monitor, System Scheduler, Sales Report**, serta modul **PPP** (`Secrets`, `Profiles`, `Active`).

Lihat [PHASES.md](./PHASES.md) untuk daftar fase pengerjaan dan status implementasi.

## Menjalankan Development

```bash
# 1. Jalankan backend Loco.rs (dari folder managisp/)
cargo run -- start

# 2. Jalankan frontend Vite React (terminal terpisah)
cd frontend && npm install && npm run dev
```

## Build Produksi
```bash
cd frontend && npm run build
cd .. && cargo build --release
./target/release/managisp start -e production
```
