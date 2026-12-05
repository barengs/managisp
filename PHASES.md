# Roadmap & Fase Pengerjaan — ManagISP (Rewrite MIKHMON v3)

Dokumen ini memantau seluruh fase penulisan ulang **MIKHMON v3** ke arsitektur modern **Rust (Loco.rs + Axum + SeaORM + Tokio WebSocket)** dan **React (Vite + TypeScript + Tailwind CSS)** dalam satu repositori (`managisp`).

---

## Ringkasan Progres

| Fase | Judul Fase | Status | Keterangan |
| :--- | :--- | :---: | :--- |
| **Fase 0** | Inisialisasi Proyek, Git & Roadmap | `[x]` | Monorepo, `.gitignore`, `PHASES.md`, `docker-compose.yml`, initial git commit |
| **Fase 1** | Core Backend Loco.rs, Database & Autentikasi | `[ ]` | SeaORM migrations, Argon2 auth, AES-256-GCM crypto, CRUD Multi-Router + Ping |
| **Fase 2** | RouterOS Binary API Client & WebSocket Telemetry | `[ ]` | Async `RouterosClient` (pre/post v6.43), `TelemetryHub` broadcast, WS `/ws/monitor/{id}` |
| **Fase 3** | Hotspot Profiles, Users, Voucher Generator & Quick Print | `[ ]` | Full profile script generator (`on-login` & `bgservice`), bulk generator, Quick Print |
| **Fase 4** | Cetak Voucher, QR Code, Template Editor Aman & Status Publik | `[ ]` | Render template deklaratif aman (anti-RCE), upload logo, QR client-side, `/status` |
| **Fase 5** | Monitoring Jaringan, DHCP, System Tools & PPP | `[ ]` | Active, Hosts, IP Binding, Cookies, Logs, DHCP, Scheduler, Reboot/Shutdown, PPP |
| **Fase 6** | Billing, Sales Report Sync & Analytics | `[ ]` | Sinkronisasi `/system/script` ke DB lokal, grafik penjualan harian, ekspor CSV/Print |
| **Fase 7** | Pengujian, Integrasi Frontend-Backend & Build Produksi | `[ ]` | Unit tests Rust, `npm run build`, `cargo test`, static serving `frontend/dist` |

---

## Rincian Pekerjaan Per Fase

### Fase 0: Inisialisasi Proyek, Git & Roadmap
- [x] Membuat direktori proyek `managisp/`
- [x] Menyiapkan `.gitignore`, `README.md`, `PHASES.md`, dan `docker-compose.yml` (test-lab RouterOS)
- [x] Inisialisasi repositori Git (`git init`) dan commit awal

### Fase 1: Core Backend Loco.rs, Database & Autentikasi
- [ ] Setup Cargo workspace (`managisp` + `migration`) berbasis `loco-rs 1.4`, `sea-orm 2.0`, `axum 0.8`
- [ ] Skema database relasional (`users`, `routers`, `app_settings`, `voucher_batches`, `quick_prints`, `sales_records`, `voucher_templates`) menggantikan `include/config.php`
- [ ] Hashing password admin dengan **Argon2id** & autentikasi **JWT** (menggantikan cipher `128`)
- [ ] Enkripsi password API RouterOS menggunakan **AES-256-GCM** (`src/crypto.rs`)
- [ ] Endpoint `/api/auth/*`, `/api/routers/*` (CRUD, TCP Ping Test, API Connect Test), `/api/settings/*`

### Fase 2: RouterOS Binary API Client & WebSocket Telemetry
- [ ] Implementasi async `RouterosClient` di `src/mikrotik/` (1–5 byte `encode_length`/`decode_length`, parser `!re`/`!done`/`!trap`/`!fatal`, handshake pre/post v6.43)
- [ ] Implementasi `TelemetryHub` (`tokio::sync::broadcast` + `DashMap`) dengan *auto-stop* saat subscriber 0
- [ ] Endpoint WebSocket `/ws/monitor/{router_id}` (switch interface 2 arah, telemetry traffic, resource, active count, hotspot log)

### Fase 3: Hotspot Profiles, Users, Voucher Generator & Quick Print
- [ ] Generator skrip `on-login` & `bgservice` scheduler MikroTik di Rust (`src/mikrotik/scripts.rs`) termasuk perbaikan edge-case komparasi waktu & validasi
- [ ] Endpoint Hotspot Profiles (list + indikator scheduler, add, edit, delete)
- [ ] Endpoint Hotspot Users (list, filter, add, edit, enable/disable, reset counter, bulk remove by comment/expired, export RouterOS script/CSV)
- [ ] Voucher Generator (1–500 user, mode `up`/`vc`, ambiguity-reduced charset, prefix, collision check terhadap user existing, simpan batch ke DB `voucher_batches`)
- [ ] Quick Print Presets (`quick_prints` di DB + opsional sync RouterOS, 1-click generate & cetak)

### Fase 4: Cetak Voucher, QR Code, Template Editor Aman & Status Publik
- [ ] Template Editor aman menggunakan placeholder deklaratif (`{{username}}`, `{{password}}`, `{{qrcode}}`, dll.) — menghilangkan kerentanan RCE PHP pada Mikhmon v3
- [ ] 3 template bawaan (`default`, `thermal`, `small`) + fitur reset ke default
- [ ] Upload logo per router (`uploads/logo-{router_id}.png`) dengan validasi MIME/magic-bytes
- [ ] Endpoint publik `GET /api/public/status/{router_id}/{username}` untuk halaman cek status voucher captive portal

### Fase 5: Monitoring Jaringan, DHCP, System Tools & PPP
- [ ] Hotspot Active (list + kick + remove cookie), Hosts (All/Authorized/Bypassed), IP Bindings (CRUD + cleanup), Cookies, Hotspot Log
- [ ] DHCP Leases, Traffic Monitor per-interface (via WebSocket), System Scheduler (list, enable/disable, remove), Reboot & Shutdown router
- [ ] Modul **PPP** lengkap (`/ppp/secret`, `/ppp/profile`, `/ppp/active`) yang pada Mikhmon v3 belum tersedia berkasnya

### Fase 6: Billing, Sales Report Sync & Analytics
- [ ] Sinkronisasi catatan penjualan dari `/system/script` (`comment=mikhmon`) ke tabel `sales_records` (idempoten, tahan penghapusan di router)
- [ ] Laporan harian/bulanan, filter prefix/comment, ringkasan grafik harian (*Resume Report*), ekspor CSV, dan hapus data

### Fase 7: Pengujian, Integrasi Frontend-Backend & Build Produksi
- [ ] Frontend React lengkap (Vite + TypeScript + Tailwind CSS + Lucide Icons + Recharts + QRCode)
- [ ] Static asset serving `frontend/dist` dari Loco.rs + SPA fallback
- [ ] Unit tests modul RouterOS protocol, crypto AES-GCM, voucher generator, formatter, dan script builder (`cargo test`)
- [ ] Verifikasi build produksi penuh (`npm run build` + `cargo build`)
