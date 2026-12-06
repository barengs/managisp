# Roadmap & Fase Pengerjaan — ManagISP (Rewrite MIKHMON v3)

Dokumen ini memantau seluruh fase penulisan ulang **MIKHMON v3** ke arsitektur modern **Rust (Loco.rs + Axum + SeaORM + Tokio WebSocket)** dan **React (Vite + TypeScript + Tailwind CSS)** dalam satu repositori (`managisp`).

---

## Ringkasan Progres

| Fase | Judul Fase | Status | Keterangan |
| :--- | :--- | :---: | :--- |
| **Fase 0** | Inisialisasi Proyek, Git & Roadmap | `[x]` | Monorepo, `.gitignore`, `PHASES.md`, `docker-compose.yml`, initial git commit |
| **Fase 1** | Core Backend Loco.rs, Database & Autentikasi | `[x]` | SeaORM migrations, Argon2id auth, AES-256-GCM crypto, CRUD Multi-Router + Ping |
| **Fase 2** | RouterOS Binary API Client & WebSocket Telemetry | `[x]` | Async `RouterosClient` (pre/post v6.43), `TelemetryHub` broadcast, WS `/ws/monitor/{id}` |
| **Fase 3** | Hotspot Profiles, Users, Voucher Generator & Quick Print | `[x]` | Full profile script generator (`on-login` & `bgservice`), bulk generator, Quick Print |
| **Fase 4** | Cetak Voucher, QR Code, Template Editor Aman & Status Publik | `[x]` | Render template deklaratif aman (anti-RCE), upload logo, QR client-side, `/status` |
| **Fase 5** | Monitoring Jaringan, DHCP, System Tools & PPP | `[x]` | Active, Hosts, IP Binding, Cookies, Logs, DHCP, Scheduler, Reboot/Shutdown, PPP |
| **Fase 6** | Billing, Sales Report Sync & Analytics | `[x]` | Sinkronisasi `/system/script` ke DB lokal, grafik penjualan harian, ekspor CSV/Print |
| **Fase 7** | Pengujian, Integrasi Frontend-Backend & Build Produksi | `[x]` | Unit tests Rust (`7/7` pass), `npm run build` pass, static SPA serving `frontend/dist` |
| **Fase 8** | Cache Database Lokal & Sinkronisasi Otomatis MikroTik | `[x]` | Tabel `hotspot_profiles`, `hotspot_vouchers`, `ppp_profiles`, `ppp_secrets`, auto-sync scheduler & write-through fallback |
| **Fase 9** | Pengaturan Auto Isolir PPPoE & Periode Pembayaran | `[x]` | Tabel `ppp_isolir_settings` & `ppp_isolir_logs`, periode pembayaran pada `ppp_secrets`, scheduler auto-isolir, dan modal peta Palengaan Dajah |
| **Fase 10** | Manajemen Keuangan Akuntabel, Tagihan & Tunggakan PPPoE | `[x]` | COA, Jurnal Double-Entry (Void/Reversal + Bukti Nota), Invoice/Tunggakan FIFO, Rekap Voucher, Laba Rugi, Neraca, Buku Besar & Tutup Buku |

> **Catatan Verifikasi:** Seluruh unit test Rust, migrasi SeaORM SQLite, registrasi route Loco (`cargo run -- routes`), dan kompilasi production bundle React (`tsc -b && vite build`) telah diuji lulus. Uji end-to-end terhadap router MikroTik aktif (`docker-compose up -d`) disiapkan untuk tahap *live lab testing*.

---

## Rincian Pekerjaan Per Fase

### Fase 0: Inisialisasi Proyek, Git & Roadmap
- [x] Membuat direktori proyek `managisp/`
- [x] Menyiapkan `.gitignore`, `README.md`, `PHASES.md`, dan `docker-compose.yml` (test-lab RouterOS)
- [x] Inisialisasi repositori Git (`git init`) dan commit awal

### Fase 1: Core Backend Loco.rs, Database & Autentikasi
- [x] Setup Cargo workspace (`managisp` + `migration`) berbasis `loco-rs 1.4.0`, `sea-orm 2.0.4`, `axum 0.8.9`
- [x] Skema database relasional (`users`, `routers`, `app_settings`, `voucher_batches`, `quick_prints`, `sales_records`, `voucher_templates`) menggantikan `include/config.php`
- [x] Hashing password admin dengan **Argon2id** & autentikasi **JWT** (menggantikan cipher `128`)
- [x] Enkripsi password API RouterOS menggunakan **AES-256-GCM** (`src/crypto.rs`)
- [x] Endpoint `/api/auth/*`, `/api/routers/*` (CRUD, TCP Ping Test, API Connect Test), `/api/settings/*`

### Fase 2: RouterOS Binary API Client & WebSocket Telemetry
- [x] Implementasi async `RouterosClient` di `src/mikrotik/` (1–5 byte `encode_length`/`read_length`, parser `!re`/`!done`/`!trap`/`!fatal`, handshake pre/post v6.43, opsional API-SSL TLS)
- [x] Implementasi `TelemetryHub` (`tokio::sync::broadcast` + `DashMap`) dengan *auto-stop* saat subscriber 0
- [x] Endpoint WebSocket `/ws/monitor/{router_id}` (switch interface 2 arah, telemetry traffic, resource, active count, hotspot log)

### Fase 3: Hotspot Profiles, Users, Voucher Generator & Quick Print
- [x] Generator skrip `on-login` & `bgservice` scheduler MikroTik di Rust (`src/mikrotik/scripts.rs`) termasuk perbaikan edge-case `expt <= curtime`
- [x] Endpoint & UI Hotspot Profiles (list + indikator scheduler, add, edit, delete)
- [x] Endpoint & UI Hotspot Users (list, filter, add, edit, enable/disable, reset counter, bulk remove by comment/expired, export RouterOS script/CSV)
- [x] Voucher Generator (1–500 user, mode `up`/`vc`, ambiguity-reduced charset, prefix, collision check terhadap user existing, simpan batch ke DB `voucher_batches`)
- [x] Quick Print Presets (`quick_prints` di DB, 1-click generate & cetak)

### Fase 4: Cetak Voucher, QR Code, Template Editor Aman & Status Publik
- [x] Template Editor aman menggunakan placeholder deklaratif (`{{username}}`, `{{password}}`, `{{qrcode}}`, dll.) — menghilangkan kerentanan RCE PHP pada Mikhmon v3
- [x] 3 template bawaan (`default`, `thermal`, `small`) + fitur reset ke default
- [x] Upload logo per router (`uploads/logo-router-{id}.png|jpg`) dengan validasi magic-bytes PNG/JPEG
- [x] Endpoint publik `GET /api/public/status/{session_name}/{username}` dan halaman `/status-check`

### Fase 5: Monitoring Jaringan, DHCP, System Tools & PPP
- [x] Hotspot Active (list + kick + remove cookie), Hosts, IP Bindings (toggle + remove dengan cleanup queue/scheduler/ARP/DHCP), Cookies, Hotspot Log
- [x] DHCP Leases, Traffic Monitor per-interface (via WebSocket), System Scheduler (list, toggle, remove), Reboot & Shutdown router
- [x] Modul **PPP** lengkap (`/ppp/secrets`, `/ppp/profiles`, `/ppp/active`) yang pada Mikhmon v3 tidak tersedia berkasnya

### Fase 6: Billing, Sales Report Sync & Analytics
- [x] Sinkronisasi catatan penjualan dari `/system/script` (`comment=mikhmon`) ke tabel `sales_records` (idempoten, tahan penghapusan di router)
- [x] Laporan harian/bulanan, filter prefix, ringkasan grafik harian (*Resume Report*), ekspor CSV, cetak, dan hapus data

### Fase 7: Pengujian, Integrasi Frontend-Backend & Build Produksi
- [x] Frontend React lengkap (`frontend/src/`) dengan Vite + TypeScript + Tailwind CSS + Recharts + QRCode
- [x] Static SPA serving `frontend/dist` dari Loco.rs
- [x] Unit tests Rust (`cargo test`: 7/7 pass) & migrasi DB (`cargo run -- db migrate`)
- [x] Verifikasi build produksi frontend (`npm run build`) dan registrasi route Loco (`cargo run -- routes`)

### Fase 8: Cache Database Lokal & Sinkronisasi Otomatis MikroTik
- [x] Migrasi PostgreSQL/SQLite (`m20261205_000002_create_sync_cache_tables`) untuk `hotspot_profiles`, `hotspot_vouchers`, `ppp_profiles`, `ppp_secrets`, dan metadata sync pada `routers` (`sync_interval_sec`, `last_synced_at`, `last_sync_status`, `last_sync_error`)
- [x] Service sinkronisasi dua arah (`src/services/sync_service.rs`) dengan mutex per-router: push item `pending_push`/`pending_delete` ke MikroTik lalu pull rekonsiliasi data otoritatif + sales record dari MikroTik ke PostgreSQL
- [x] Background auto-sync scheduler di `Hooks::before_run` untuk menyinkronkan tiap router sesuai `sync_interval_sec`
- [x] Controller DB-first (`hotspot`, `ppp`, `quick_print`, `public_status`) dengan write-through ke MikroTik & fallback antrean `pending_push`/`pending_delete` saat router offline
- [x] Pembaruan UI React (`SessionsPage`, `HotspotProfilesPage`, `HotspotUsersPage`, `PppPage`) untuk pengaturan interval sync, status sinkronisasi, tombol Sync manual, dan badge `pending sync`
- [x] Kolom kelengkapan data pelanggan lokal (nullable) pada `ppp_secrets`: `nama_pengguna`, `alamat`, `no_hp`, `lat`, `lang` (tidak dikirim ke MikroTik)

### Fase 9: Pengaturan Auto Isolir PPPoE & Periode Pembayaran
- [x] Migrasi PostgreSQL/SQLite (`m20261206_000004_create_ppp_isolir_and_billing`) untuk tabel `ppp_isolir_settings`, `ppp_isolir_logs`, dan kolom periode pembayaran/isolir pada `ppp_secrets` (`monthly_price`, `billing_cycle_day`, `paid_until`, `is_isolated`, `isolated_at`, `original_profile`, `auto_isolir_exempt`)
- [x] Engine auto-isolir & billing (`src/services/isolir_service.rs`) dengan background loop di `Hooks::before_run`, dukungan siklus `fixed_date` (Tanggal Batas Pembatasan `cutoff_at`), `fixed_day`, & `per_user`, `grace_days`, aksi `change_profile`/`disable_secret` + auto-kick sesi aktif, serta pemulihan profile asli saat pembayaran dicatat
- [x] Migrasi lanjutan (`m20261206_000005_add_cutoff_at_to_ppp_isolir_settings`) menambahkan kolom `cutoff_at` & `isolate_unpaid_without_date`
- [x] Endpoint API `/ppp/isolir/settings`, `/ppp/isolir/run`, `/ppp/isolir/logs`, `/ppp/secrets/{id}/pay`, `/ppp/secrets/{id}/isolir`, `/ppp/secrets/bulk-period`
- [x] UI Modal PPP Secret dengan Leaflet `MapPicker` (default area Palengaan Dajah) & menu terpusat **Auto Isolir PPPoE** (`/r/:routerId/auto-isolir` -> `AutoIsolirPage.tsx`)

### Fase 10: Manajemen Keuangan Akuntabel, Tagihan & Tunggakan PPPoE
- [x] Migrasi PostgreSQL/SQLite (`m20261206_000006_create_accounting_and_billing_tables`) untuk `finance_accounts` (COA), `journal_entries`, `journal_lines`, `customer_invoices`, `customer_payments`, `accounting_periods`, serta `sales_records.journal_entry_id`
- [x] Engine akuntansi double-entry (`src/services/finance_service.rs`): penomoran dokumen otomatis, keseimbangan Debit=Kredit, mekanisme Void/Jurnal Pembalik, kunci tutup buku periode, settlement invoice FIFO + auto un-isolir, serta rekap `sales_records` voucher Hotspot
- [x] Controller REST `/api/finance/*` & `/api/routers/{id}/finance/*` (`src/controllers/finance.rs`) termasuk upload bukti nota PNG/JPEG/PDF
- [x] Master COA CRUD, Master Jenis Transaksi & Pengaturan Mapping COA (`m20261206_000007_create_transaction_types_and_coa_mapping`), serta pencatatan jurnal otomatis cukup menggunakan Kode Transaksi
- [x] Halaman terpadu `FinancePage.tsx` (`/finance` & `/r/:routerId/finance`) dengan seluruh form berbasis `<Modal>` serta desain *border-radius* minimal (`rounded-xs`) & sidebar full-width (`rounded-none`)
