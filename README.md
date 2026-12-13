# nobarYSU

Pemesanan Tiket Acara Nobar Film "The Sun Gazer" di CGV Cinema fX Sudirman, Sabtu 26 Desember 2026 Jam 9.30

Aplikasi web pemesanan tiket dengan pemilihan kursi langsung pada denah studio
(baris J–B kursi 3–17, baris A kursi 1–18, total 138 kursi).

## Alur Pemesan

1. **Data Pemesan** (`/`) – isi nama lengkap dan nomor WhatsApp (format Indonesia, mis. `081234567890`).
2. **Pilih Kursi** (`/seats`) – klik nomor kursi pada denah. Kursi yang sudah dipesan tampil bergaris
   dan tidak bisa diklik. Status kursi diperbarui otomatis setiap 5 detik. Tombol `?` bantuan,
   `F` layar penuh, `+`/`-` zoom.
3. **Selesai** (`/success`) – notifikasi pemesanan berhasil beserta **kode pemesanan**, detail kursi,
   dan tombol cetak / simpan PDF.

Kursi yang sudah dipesan dikunci di sisi server: jika dua orang menekan "Pesan" untuk kursi yang sama
pada saat bersamaan, hanya satu yang berhasil; yang lain mendapat pesan bahwa kursi sudah diambil.

## Dashboard Admin

- Login: `/admin/login` (username & password dari `ADMIN_USERNAME` / `ADMIN_PASSWORD`).
- Dashboard: `/admin` — hanya bisa dibuka setelah login admin.
  - Ringkasan: kursi terjual, keterisian, kursi tersisa, jumlah pemesanan, pemesan unik (dan pendapatan jika ada harga).
  - Denah keterisian kursi (arahkan kursor ke kursi untuk melihat nama pemesan).
  - Tabel daftar pemesanan dengan pencarian (nama / WhatsApp / kode / kursi) dan filter status.
  - Tautan WhatsApp langsung ke pemesan, tombol **Batalkan** (membebaskan kursi kembali), dan **Unduh CSV**.
- Login dikunci 5 menit setelah 5 kali salah password.

## Menjalankan Secara Lokal

Butuh Node.js 20.12 atau lebih baru.

```bash
npm install
cp .env.example .env   # lalu ubah ADMIN_PASSWORD
npm start
```

Buka http://localhost:3000 untuk pemesan dan http://localhost:3000/admin untuk admin.

Jalankan pengujian otomatis:

```bash
npm test
```

## Konfigurasi (`.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port server |
| `ADMIN_USERNAME` | `admin` | Username admin |
| `ADMIN_PASSWORD` | `admin123` | **Wajib diganti** |
| `SESSION_SECRET` | otomatis (`data/.secret`) | Kunci tanda tangan cookie |
| `EVENT_TITLE`, `EVENT_MOVIE`, `EVENT_VENUE`, `EVENT_DATE`, `EVENT_TIME` | info Nobar YSU | Info acara yang ditampilkan |
| `TICKET_PRICE` | `0` | Harga per kursi (Rp). `0` = harga tidak ditampilkan |
| `MAX_SEATS_PER_BOOKING` | `6` | Maksimal kursi per pemesanan |
| `DATA_DIR` | `./data` | Lokasi file `bookings.json` |
| `COOKIE_SECURE` | `false` | Set `true` bila memakai HTTPS |

## Struktur Proyek

```
server.js            Server Express: halaman, API pemesan & admin
src/layout.js        Denah kursi studio
src/store.js         Penyimpanan pemesanan (file JSON, anti double-booking)
src/auth.js          Cookie sesi bertanda tangan (HMAC)
views/               Halaman HTML (index, seats, success, admin-login, admin)
public/css, js       Tampilan & logika di browser (seatmap.js = denah kursi interaktif)
test/api.test.js     Pengujian API
```

## Catatan

- Data disimpan di `data/bookings.json` (tidak ikut ke git). Cadangkan file ini secara berkala.
- Penyimpanan file JSON cocok untuk satu server. Jika nanti di-deploy ke platform serverless
  (mis. Vercel) yang filesystem-nya tidak permanen, penyimpanan perlu diganti ke database.
