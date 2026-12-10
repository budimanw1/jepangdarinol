# Jepang Dari Nol

Landing page dan ruang belajar dengan tiga materi N5, kuis yang dinilai di server, dasbor, progres lintas perangkat, PWA, mode gelap/terang, dan kotak pesan internal. Gratis (Rp0) serta empat paket minat Rp17.900, Rp27.900, Rp47.900, dan Rp199.000 per bulan. Tautan video mengarah ke https://www.tiktok.com/@jepangdarinol.

## Stack dan biaya awal

- Frontend: HTML5, CSS responsif, JavaScript tanpa framework, Web App Manifest dan Service Worker. Gambar WebP dan font sistem dilayani tanpa CDN pihak ketiga.
- Backend: Python 3.12+, aplikasi WSGI. Mode pratinjau memakai server bawaan dengan batas 24 pekerja HTTP dan tiga operasi scrypt serentak. Untuk layanan publik gunakan server WSGI produksi seperti Waitress di belakang HTTPS.
- Data: SQLite dengan WAL, transaksi, kueri berparameter, foreign key, dan indeks. Simpan direktori data di disk persisten di luar folder publik.
- Infrastruktur tahap 1: satu mesin yang sudah dimiliki, hosting dengan kuota gratis yang sesuai, atau lingkungan pratinjau untuk demo. Tidak membutuhkan langganan software, SMTP, domain berbayar, maupun pembelian server untuk uji coba. Kuota dan syarat hosting publik perlu diperiksa. Hosting publik harus memiliki penyimpanan persisten dan HTTPS. Pratinjau bersifat pribadi dan bergantung pada lingkungan Cloud.

## Menjalankan

```sh
python3 server.py serve
```

Gunakan http://localhost:3000. Untuk publik, tetapkan `JDN_ORIGIN` ke origin HTTPS yang tepat dan `JDN_DATABASE` ke lokasi disk persisten. Jalankan `python3 server.py init` sekali sebelum memulai server WSGI produksi dengan entry point `server:application`. Aktifkan batas ukuran request, rate limit per IP dan batas koneksi di reverse proxy. Aplikasi memperlakukan alamat peer sebagai alamat bersama jika ada proxy dan tidak mempercayai header alamat klien dari pengguna.

PWA menyimpan halaman, aset, dan materi publik untuk dibaca offline. Penilaian kuis, masuk akun, progres akun, dan kotak masuk memerlukan jaringan. Pada perangkat yang mendukung pemasangan PWA, gunakan opsi instal di browser. Di iOS gunakan Safari dan Tambahkan ke Layar Utama.

## Operasional kotak masuk dan minat paket

```sh
python3 server.py support
python3 server.py reply 1 'Terima kasih. Tim kami akan membantu.'
python3 server.py interests
python3 server.py backup /lokasi-privat/backup-jdn.sqlite3
```

Jalankan perintah dengan konfigurasi database yang sama. Akses operator memakai akses OS. Amankan hasil ekspor dan cadangan karena memuat data pengguna. Cadangan SQLite dapat dipulihkan ke lokasi database baru, diuji dalam mode terisolasi, lalu ditukar saat aplikasi berhenti. Uji pemulihan sebelum menerima pelanggan. Pengiriman pesan berjalan di dalam web. Verifikasi alamat email, reset kata sandi melalui email, panel admin grafis, dan checkout berbayar belum terhubung. Minat paket tersimpan untuk ditindaklanjuti operator tanpa menagih pelanggan.

## Rencana kapasitas

Angka berikut adalah jumlah akun, dengan asumsi awal sekitar 2% aktif bersamaan sebagai beban uji pertama. Trafik aktual, pola login, ukuran media, batas RAM, dan I/O menentukan kapasitas. Gunakan angka puncak aktual untuk memutuskan migrasi.

| Tahap | Akun | Beban serentak awal | Infrastruktur |
|---|---:|---:|---|
| 1 | 100–1.000 | 2–20 | Satu host yang tersedia, SQLite pada SSD, HTTPS, cadangan di media terpisah, media terkompresi. Mulai dari biaya tambahan Rp0 selama perangkat dan koneksi yang ada mencukupi. |
| 2 | 1.000–10.000 | 20–200 | CDN untuk aset, PostgreSQL terkelola atau satu instance, aplikasi WSGI stateless, dan antrean pekerjaan bila volume mendukung. Belanja setelah pendapatan dan hasil uji membenarkan kapasitas. |
| 3 | 10.000–100.000 | 200–2.000 | Load balancer, beberapa replika backend, PostgreSQL dengan connection pool, backup dan point-in-time recovery, object storage, antrean pekerja, pengukuran kinerja. |
| 4 | 100.000–1.000.000 | 2.000–20.000 | Backend multi-zona dan autoscaling, CDN untuk media, replika baca berdasarkan pola beban, pemulihan lintas zona, observabilitas, pengujian kapasitas berkala. |

Ukur latensi p95, tingkat kesalahan, kapasitas koneksi, memori, durasi kunci tulis SQLite, dan tren penggunaan kuota. Titik awal evaluasi: p95 API non-login >500 ms atau tingkat galat server >1% selama 15 menit pada beban terukur. Migrasi SQLite ke PostgreSQL dengan uji salinan skema, validasi jumlah baris dan relasi, cutover terjadwal, dan rencana rollback. Target operasi awal untuk direview: RPO 24 jam dan RTO 4 jam. Target perlu dibuktikan lewat latihan restore.

## Keamanan dan standar ISO

Desain merujuk pada ISO/IEC 27001:2022 untuk pengelolaan keamanan informasi dan ISO/IEC 27002:2022 untuk panduan kontrol. Penerapan kontrol teknis saja belum membuktikan kesesuaian organisasi atau sertifikasi.

| Acuan ISO/IEC 27002:2022 | Penerapan dan pekerjaan organisasi |
|---|---|
| 5.15, 5.16 dan 8.5 — akses, identitas dan autentikasi | Kata sandi scrypt dengan salt unik, minimum 12 karakter, cookie HttpOnly/SameSite/Secure di HTTPS, token sesi di-hash dan kedaluwarsa, rate limit, akses tiap pesan berdasarkan pemilik. Tentukan proses onboarding/offboarding operator dan MFA untuk admin infrastruktur. |
| 8.13 dan 8.14 — cadangan dan redundansi | Cadangan konsisten via SQLite backup API. Jadwalkan cadangan, enkripsi penyimpanannya, dan catat hasil pemulihan sebelum menambah beban. |
| 8.15 dan 8.16 — pencatatan dan pemantauan | Log server dasar. Tetapkan akses, retensi, metrik login, kegagalan HTTP, anomali, serta proses respons insiden sebelum peluncuran publik. |
| 8.24, 8.26, 8.29 — kriptografi, keamanan aplikasi dan pengujian | HTTPS, pembatasan origin untuk mutasi, CSP, kueri berparameter, validasi data dan penilaian kuis server-side. Rekam pengujian dan lakukan peninjauan kode serta keamanan berkala. |
| 5.34 — privasi dan data pribadi | Minimalisasi data akun dan tanpa SMTP untuk pilot. Tetapkan kebijakan privasi, jadwal retensi, serta prosedur akses, ekspor dan penghapusan data sebelum akses publik. |

Untuk program ISO/IEC 27001, tentukan ruang lingkup, pemilik risiko, penilaian risiko, Statement of Applicability, bukti operasi kontrol, audit internal, tinjauan manajemen, dan penilaian independen sesuai kebutuhan.

### Hasil pengujian pratinjau

Jalur akun, kuis dan progres, kotak masuk, minat paket, mode gelap, tampilan responsif, serta cache materi offline telah diuji di Chromium. Isolasi pesan lintas akun dan penolakan origin asing diperiksa. Backup SQLite lolos pemeriksaan integritas. Tolok ukur lokal API materi publik menghasilkan 120/120 respons sukses pada 20 klien serentak dengan p95 sekitar 70 ms. Uji ini tidak mengukur gabungan login, penulisan progres, trafik media, atau kapasitas hosting publik.
