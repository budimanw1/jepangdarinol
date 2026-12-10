# Jepang Dari Nol

Landing page dan ruang belajar dengan jalur 16 materi dan 53 soal latihan N5, kuis yang dinilai di server, dasbor, progres lintas perangkat, PWA, mode gelap/terang, dan kotak pesan internal. Gratis (Rp0) serta empat paket minat Rp17.900, Rp27.900, Rp47.900, dan Rp199.000 per bulan. Tautan video mengarah ke https://www.tiktok.com/@jepangdarinol.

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

## Jalur N5 dan rekomendasi belajar

Jalur terbagi dalam lima tahap: huruf dan bunyi, kosakata dan kanji, tata bahasa, membaca dan menyimak, serta simulasi mini. Kerjakan secara berurutan atau buka materi tertentu untuk mengulang. Rekomendasi memilih materi pertama yang belum selesai dan menyarankan pengulangan jika materi itu sudah pernah dikerjakan. Dasbor menampilkan keterampilan yang sudah dikerjakan dan nilai terbaik per materi. Materi berstatus selesai jika sedikitnya 70% jawaban benar. Progres tiga materi dari versi sebelumnya tetap berlaku. Audio menyimak menggunakan tiga klip MP3 bawaan hasil sintesis bahasa Jepang yang dilayani oleh backend tanpa API suara eksternal. Simulasi mini menggunakan soal latihan buatan situs, dengan tujuan latihan yang berbeda dari penilaian resmi JLPT.

## Prioritas menuju operasi enterprise

1. **Mutu N5.** Tinjau bahasa Jepang bersama pengajar, tambahkan bank soal berversi, rekam audio yang konsisten, dan ukur keberhasilan peserta per keterampilan.
2. **Operasi dan akses.** Siapkan peran operator, pengajar, dan pelajar, MFA admin, audit perubahan kurikulum, privasi dan retensi, pemantauan, serta latihan pemulihan cadangan.
3. **Penjualan.** Hubungkan checkout dan akses paket setelah proses pembayaran, refund, dan verifikasi webhook siap. Pertahankan materi gratis sebagai alur utama percobaan.
4. **Skala.** Jalankan uji campuran autentikasi, materi, penilaian, dan penulisan progres. Gunakan ambang kapasitas terukur sebelum menambah infrastruktur dan ikuti tahapan skala di atas.

Versi saat ini menggunakan satu aplikasi dan SQLite. Operasi enterprise, sertifikasi ISO, dan kesiapan JLPT penuh perlu dibuktikan sebelum dinyatakan siap.

## Instalasi opsional — Supabase PostgreSQL

SQLite tetap merupakan pilihan awal tanpa layanan tambahan. Backend menggunakan Supabase sebagai penyedia PostgreSQL jika `JDN_DATABASE_URL` diatur. Login, sesi, dan penilaian tetap ditangani Python. Supabase Auth, SDK frontend, dan service-role API key tidak diperlukan.

1. Buat proyek pada paket Supabase yang sesuai. Buka **Connect** lalu salin URI **Session pooler** jika host origin hanya punya IPv4. Gunakan URI **Direct** bila host punya akses IPv6 dan koneksi itu sesuai kebutuhan. Ambil sertifikat CA proyek dari pengaturan database dan simpan di direktori privat.
2. Siapkan lingkungan virtual. Simpan URI utuh di pengelola rahasia atau konfigurasi proses privat. Encode karakter khusus pada kata sandi URI. Atur `sslmode=verify-full` dan `sslrootcert` ke sertifikat CA yang diunduh. Gunakan nama host persis seperti pada URI Supabase.

   ```sh
   python3 -m venv .venv
   . .venv/bin/activate
   python -m pip install -r requirements-postgres.txt
   # Set JDN_DATABASE_URL di konfigurasi privat sebelum menjalankan perintah ini.
   python server.py init
   waitress-serve --listen=127.0.0.1:3000 --threads=6 server:application
   ```

   Bentuk URI dengan parameter TLS:

   ```text
   postgresql://USER:PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=/path/to/ca.crt
   ```

3. Inisialisasi membuat skema privat `jdn`. Biarkan skema tersebut di luar daftar skema yang diekspos melalui Supabase Data API. Untuk publik, buat role runtime berhak minimum: koneksi database, `USAGE` pada skema `jdn`, akses baca/tulis ke tabel aplikasi, dan `USAGE` pada sequence yang dipakai. Jalankan `init` hanya dengan role pemilik skema. Gunakan URI role terbatas saat memulai Waitress.
4. Uji dengan akun baru, kuis, progres setelah reload, dan kotak pesan. Supabase kosong tidak otomatis menyalin data SQLite. Untuk migrasi, cadangkan SQLite, lakukan impor terpisah di lingkungan uji, validasi ID, jumlah baris dan relasi, lalu jadwalkan perpindahan. Untuk cadangan PostgreSQL gunakan `pg_dump` atau fitur cadangan Supabase yang tersedia pada paket.

Panduan resmi: [Koneksi PostgreSQL Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Skema dan Data API](https://supabase.com/docs/guides/api/using-custom-schemas).

## Hosting HTTPS melalui Cloudflare Tunnel

Cloudflare menyediakan jalur akses HTTPS menuju backend Python di host origin. Gunakan komputer atau server yang sudah tersedia dan bisa tetap menyala. Deploy frontend saja di Cloudflare Pages tidak menjalankan backend WSGI, akun, atau SQLite.

1. Jika sudah memiliki domain yang dikelola Cloudflare, buat **Cloudflare Tunnel** melalui dasbor Cloudflare Zero Trust dan pilih konektor `cloudflared`. Ikuti perintah instalasi yang ditampilkan Cloudflare pada mesin origin. Simpan token tunnel di luar repositori.
2. Buat rute aplikasi dengan hostname milik sendiri, misalnya `belajar.example.com`, dan target layanan `http://127.0.0.1:3000`.
3. Jalankan aplikasi dengan `JDN_ORIGIN` yang sama persis dengan hostname publik, tanpa path. Pilih database sesuai bagian sebelumnya. Jalankan origin di loopback sehingga pengguna mengakses melalui tunnel.

   ```sh
   export JDN_ORIGIN=https://belajar.example.com
   # Supabase: siapkan JDN_DATABASE_URL secara privat. SQLite: kosongkan variabel tersebut.
   python server.py init
   waitress-serve --listen=127.0.0.1:3000 --threads=6 server:application
   ```

4. Buka URL HTTPS dan coba daftar, masuk, kuis, kotak pesan, dan instal PWA. Gunakan pengaturan cache Cloudflare standar atau aturan khusus untuk aset statis. Lewati cache untuk `/api/*`, `/auth/login`, `/akun`, dan `/dashboard`. Terapkan pembatasan akses admin serta pemantauan di host origin.

Jika belum punya domain dan hanya perlu demonstrasi visual sementara, [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) memberi subdomain acak. Setelah URL muncul, jalankan ulang aplikasi dengan `JDN_ORIGIN` persis sama untuk menguji mutasi. URL berubah ketika tunnel diganti. Gunakan domain yang sudah dimiliki jika perlu alamat stabil tanpa pembelian baru. Kuota dan tarif layanan dikelola penyedia. Belum ada proyek Supabase atau tunnel Cloudflare yang dibuat untuk repositori ini.

Panduan resmi: [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/).

## Fondasi, rujukan resmi, dan sesi harian

Latihan fondasi menampilkan 46 hiragana dan 46 katakana dasar dengan nomor dan titik mulai goresan, romaji Hepburn, serta terjemahan kata contoh. Mulai dari sepuluh vokal sebelum membuka kelompok huruf dasar lainnya. Mulai dengan menyalin di kertas atau bidang latihan, lalu baca huruf tanpa melihat romaji. Kana lainnya diperkenalkan dalam materi berikutnya. Pengatur waktu di dasbor memberi pilihan 2 atau 3 sesi sehari, masing-masing 25 menit fokus + 5 menit istirahat. Target serta hitungan timer tersimpan di browser perangkat.

Rujukan desain kurikulum:

- [JF Standard for Japanese-Language Education](https://www.jfstandard.jpf.go.jp/summary/ja/render.do) untuk tujuan komunikasi berbasis Can-do.
- [Irodori — The Japan Foundation](https://www.irodori.jpf.go.jp/en/) untuk konteks bahasa Jepang sehari-hari dan bahan pemula.
- [Kerangka Pendidikan Bahasa Jepang — Agency for Cultural Affairs, Jepang](https://www.nihongo-ews.bunka.go.jp/infomation/framework_of_reference) untuk pendekatan pengajaran berbasis kemampuan.
- [JLPT — Ringkasan tingkat N1–N5](https://www.jlpt.jp/e/about/levelsummary.html) dan [contoh soal resmi](https://www.jlpt.jp/e/samples/forlearners.html) untuk cakupan latihan.
- [CEFR — Council of Europe](https://www.coe.int/en/web/common-european-framework-reference-languages) untuk rujukan internasional pembelajaran bahasa.

Rujukan ini membantu merancang materi. Kajian oleh pengajar, uji keterbacaan untuk pelajar Indonesia, akreditasi resmi, dan klaim kesiapan penuh JLPT memerlukan bukti terpisah.

## Kunci cakupan

[Master prompt dan kriteria penerimaan](docs/MASTER_PROMPT.md) menetapkan urutan Fondasi → N5, standar konten, latihan harian, biaya, dan syarat sebelum menambah tingkat atau fitur. Agen yang mengerjakan repositori mengikuti [AGENTS.md](AGENTS.md).


## Pemulihan akun dan aset pembelajaran

Di dasbor pilih **Keamanan → Buat kode pemulihan** dan konfirmasi kata sandi. Simpan kode satu kali pakai di pengelola kata sandi. Jika lupa kata sandi, buka **Lupa kata sandi?** di halaman masuk, isi alamat akun, kode yang sudah disimpan, dan kata sandi baru. Pemulihan mengakhiri sesi di semua perangkat. Buat kode baru setelah berhasil masuk. Fitur ini tidak mengirim email dan tidak memverifikasi kepemilikan alamat email.

- Data goresan di `public/kana-data.js` diadaptasi dari [KanjiVG](https://kanjivg.tagaini.net/), © Ulrich Apel dan kontributor, lisensi [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Jalur SVG asal diubah menjadi data untuk bidang latihan.
- Tiga klip menyimak dibuat dengan [Open JTalk](https://open-jtalk.sourceforge.net/) dan suara Nitech Japanese ATR503 M001 oleh Nagoya Institute of Technology serta Tokyo Institute of Technology, berlisensi [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Hasil sintesis dikonversi ke MP3.
