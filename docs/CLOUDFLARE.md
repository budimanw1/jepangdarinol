# Deployment Jepang Dari Nol di Cloudflare

Worker `jepangdarinol` menyajikan aset di `public/` dan API pada origin yang sama. D1 menyimpan akun, kuis, progres, pesan, pesanan, bukti, dan langganan. `server.py` adalah referensi runtime lama. Jangan pilih perintah build Python atau deploy folder `public` saja.

## Konfigurasi pertama

1. Masuk ke Cloudflare akun yang memiliki subdomain `devnoca.workers.dev`. Pastikan kamu memilih Worker **jepangdarinol** dan branch GitHub **main** pada **budimanw1/jepangdarinol**.
2. Dari dashboard **Storage & databases → D1**, buat database `jepangdarinol-db`. Alternatif CLI:

   ```sh
   npm ci
   npx wrangler login
   npx wrangler d1 create jepangdarinol-db
   ```

   Salin UUID database ke `d1_databases[0].database_id` pada `wrangler.jsonc` dan commit ke `main`. Jangan mengganti nama binding `DB`. UUID database bukan secret. Wrangler tidak bisa menebak database milikmu. Untuk mengganti deployment yang sudah ada, pastikan database yang dipilih memang milik proyek ini.

3. Terapkan migrasi pada database itu, sebelum menerima akun atau pembayaran:

   ```sh
   npx wrangler d1 migrations apply DB --remote
   # Periksa tabel dan migrasi yang tercatat:
   npx wrangler d1 migrations list DB --remote
   ```

4. Isi **Workers & Pages → jepangdarinol → Settings → Variables and Secrets**. Buat secret `ADMIN_PASSWORD` dengan kata sandi acak minimal 16 karakter. Simpan di password manager. Alternatif CLI:

   ```sh
   npx wrangler secret put ADMIN_PASSWORD
   ```

5. Ganti atau tambahkan **`public/qris.png` dengan gambar QRIS merchant milikmu** dan commit ke GitHub. Repo tidak menyertakan gambar QR palsu. Tombol buat pesanan baru hanya aktif jika Worker bisa menyajikan file PNG tersebut. Sebelum peluncuran, pindai gambar, cocokkan nama penerima, dan pastikan QRIS mendukung nominal yang diisi pembayar. Jangan taruh nomor rekening atau kredensial gateway dalam file konfigurasi. Gambar QRIS yang ditampilkan adalah informasi pembayaran publik.
6. Di Worker yang sama buka **Settings → Builds → Connect**. Pilih repo **budimanw1/jepangdarinol**, production branch **main**, root directory repo, build command `npm run check`, dan deploy command `npx wrangler deploy`. Workers Builds memasang dependency dari lockfile. Pastikan **Automatic deployments** untuk production branch aktif. Setelah commit UUID database dan QRIS, push ulang atau pilih build/deploy dari `main`. Push berikutnya akan memicu Workers Builds sesuai pengaturan ini. Jika mengubah skema kelak, terapkan migrasi yang kompatibel terlebih dahulu.
7. Lengkapi identitas pengelola, saluran bantuan resmi dan kebijakan penjualan sesuai usahamu. Halaman `/privasi`, `/syarat`, dan `/kontak` berisi pemberitahuan produk dan alur bantuan melalui kotak masuk/TikTok.

## Checklist sebelum menerima pembayaran nyata

- [ ] Buka `https://jepangdarinol.devnoca.workers.dev/api/session` tanpa login. Respons berupa HTTP 200 dan JSON `{"user":null}`.
- [ ] Dari beranda, buka **Daftar Gratis**. Daftar dengan akun uji, keluar, lalu masuk lewat `/auth/login`. Periksa `/akun` dan `/dashboard`.
- [ ] Buat kode pemulihan di dasbor, keluar, ubah kata sandi lewat **Lupa kata sandi?**, lalu masuk dengan kata sandi baru. Kode lama hanya bisa dipakai sekali.
- [ ] Kerjakan kuis gratis dan muat ulang. Pastikan progres tersimpan. Kirim satu pesan dan uji balasan melalui `/admin`.
- [ ] Sebelum membayar, pastikan materi premium terkunci dan endpoint premium tidak mengirim isi pelajaran ke akun gratis.
- [ ] Pilih Plus. Pastikan nomor pesanan baru, nominal dasar Rp17.900 dengan kode unik tambahan, batas waktu, dan gambar QRIS yang benar.
- [ ] Lakukan transaksi uji yang disetujui pemilik ke merchant sendiri dengan nominal persis. Klik **Saya sudah bayar** dan isi nama pengirim atau unggah bukti JPG/PNG hingga 512 KB. Status **Menunggu verifikasi**.
- [ ] Masuk `/admin`, cocokkan mutasi dengan nominal dan bukti, centang konfirmasi, lalu klik **Aktifkan 30 hari**. Ulangi akses/refresh untuk memastikan pesanan yang sama tidak memperpanjang dua kali.
- [ ] Masuk kembali sebagai pelajar. Pastikan status aktif, tanggal kedaluwarsa, dan materi premium dapat dibuka. Cek kebijakan privasi, syarat, kontak, dan tampilan ponsel.
- [ ] Periksa kuota dan log Worker/D1 di dashboard Cloudflare. Paket Free tetap memiliki kuota. Harga yang ditampilkan tidak menjamin semua beban produksi muat dalam paket Free.

Lindungi akses Cloudflare dengan MFA dan gunakan kata sandi admin unik. Admin hanya boleh mengaktifkan transaksi yang benar-benar masuk di mutasi rekening. Jika pesanan kedaluwarsa, salah nominal, atau dipakai dua kali, selesaikan lewat kotak masuk sebelum meminta pembayaran ulang. Empat paket berbayar menggunakan manfaat premium yang sama pada rilis ini. Tidak ada tagihan ulang otomatis.

## Webhook opsional

- **Midtrans:** `POST /api/webhooks/midtrans`. Isi secret `MIDTRANS_SERVER_KEY` dan set `MIDTRANS_MODE=production` hanya untuk produksi. Worker memeriksa signature SHA-512 dan memeriksa status transaksi ke API Midtrans sebelum aktivasi.
- **Tripay:** `POST /api/webhooks/tripay`. Isi secret `TRIPAY_PRIVATE_KEY`. Worker memeriksa HMAC SHA-256 terhadap body mentah, jenis callback, status, nominal, dan pesanan.

Route webhook nonaktif tanpa secret masing-masing. Webhook hanya menerima pembayaran untuk baris pesanan yang telah dibuat dengan provider yang sama. Checkout bawaan hanya membuat pesanan manual `qris`. Mengisi secret saja tidak membuat invoice gateway dan tidak mengubah metode default.

## Data lama dan pengujian lokal

Cadangkan database produksi dari lingkungan yang berwenang dengan `npx wrangler d1 export DB --remote --output /path/privat/jdn-backup.sql`. Simpan hasil ekspor di lokasi akses terbatas dan uji pemulihan ke database terpisah sebelum mengubah produksi.

D1 dimulai dengan skema baru. Data SQLite lama tidak tersalin otomatis. Kata sandi Python lama menggunakan scrypt dan tidak dapat dipindahkan sebagai hash PBKDF2. Jika ada akun nyata di SQLite, cadangkan dan rencanakan verifikasi identitas/pengaturan ulang kata sandi sebelum memindahkan data. Jangan unggah database pengembangan ke repositori.

```sh
npm ci
npm run check
npm run db:local
npm run dev
```

Untuk pengujian admin lokal, buat `.dev.vars` sendiri dan isi `ADMIN_PASSWORD` hanya untuk tes. File ini diabaikan Git. Gunakan gambar fixture berlabel TEST hanya di lingkungan lokal saat menguji checkout. Pada HTTPS, cookie sesi memakai Secure, HttpOnly, SameSite=Lax, dan prefiks `__Host-`. HTTP localhost menggunakan cookie khusus pengembangan agar alur bisa diuji. PBKDF2-SHA-256 memakai salt acak dan 100.000 iterasi sesuai batas Workers untuk operasi Web Crypto ini. Uji performa login di lingkungan live sebelum membuka pendaftaran luas.
