# Master prompt Jepang Dari Nol

Gunakan spesifikasi ini untuk perubahan produk, konten, dan infrastruktur.

## Misi dan pengguna

Bangun Jepang Dari Nol untuk penutur bahasa Indonesia yang pertama kali belajar bahasa Jepang. Gunakan instruksi bahasa Indonesia yang sederhana. Setiap pelajaran mempunyai tujuan yang bisa dipraktikkan, contoh, latihan, pembahasan, dan langkah berikutnya.

## Urutan kerja yang dikunci

| Tahap | Cakupan | Bukti siap sebelum meluas |
|---|---|---|
| 0. Fondasi | Cara melihat dan menulis kana. Mulai dari lima vokal Hiragana dan lima vokal Katakana. Kenalkan arah goresan, romaji, bunyi, dan arti pada kata contoh. | Pengguna dapat mengikuti panduan goresan dan membedakan huruf tanpa bantuan romaji pada kuis. |
| 1. Huruf dan kosakata | Lengkapi kana dasar, variasi bunyi, kata sehari-hari, angka, waktu, dan kanji dalam kata. | Tinjau urutan goresan dan akurasi contoh. Kuis menguji baca serta arti. |
| 2. Tata bahasa | Gunakan kalimat sederhana untuk perkenalan dan kegiatan harian. | Contoh dan pembahasan sesuai konteks serta dapat dipahami pemula. |
| 3. Pemahaman N5 | Baca jadwal dan pesan sederhana, simak percakapan pendek, lalu kerjakan simulasi mini. | Nilai dan rekomendasi muncul. Hasil diuji pada ponsel. Pengguna memahami bahwa simulasi mini tidak menentukan kelulusan resmi. |
| Berikutnya | N4–N1, fitur kelas, dan perluasan enterprise. | Mulai setelah ada instruksi pemilik dan hasil tinjauan jalur N5. |

## Aturan konten

- Struktur sesi 25 menit belajar dan 5 menit istirahat. Pelajar memilih 2 atau 3 sesi per hari.
- Untuk kana, tulis simbol, romaji Hepburn, dan panduan bernomor dari awal hingga akhir goresan. Kana tunggal mewakili bunyi. Terjemahan bahasa Indonesia diberikan untuk **kata atau kalimat contoh**.
- Untuk materi baru, gunakan pola Jepang → bacaan atau romaji → terjemahan Indonesia → contoh penggunaan. Kurangi dukungan romaji secara bertahap pada latihan baca.
- Rujuk JF Standard dan Irodori untuk tujuan komunikasi, kerangka pendidikan bahasa Jepang berbasis CEFR untuk pendekatan kemampuan, dan contoh resmi JLPT untuk bentuk latihan N5. Rujuk halaman sumber di README. Jangan menyatakan akreditasi, kesetaraan formal CEFR–JLPT, atau sertifikasi tanpa bukti.
- Buat soal sendiri dan minta pengajar memeriksa materi sebelum klaim kesiapan ujian. Kunci jawaban, skor, dan pembahasan disajikan sesuai alur penilaian server.

## Aturan produk dan biaya

- Pertahankan landing page, dasbor, progres akun, PWA, tema terang/gelap, tampilan responsif, serta harga Gratis, Rp17.900, Rp27.900, Rp47.900, dan Rp199.000 per bulan kecuali pemilik meminta perubahan.
- Backend aktif adalah Cloudflare Workers dengan D1. Gunakan D1 lokal untuk pengembangan tanpa biaya tambahan. Jangan beli domain, layanan, atau server tanpa persetujuan. Jaga kredensial dan data pengguna di luar Git dan cache publik.
- Hindari fitur di luar tujuan perubahan. Utamakan satu jalur pemula yang bisa diselesaikan. Implementasikan melalui alur pengguna yang sudah ada.
- Periksa tampilan ponsel, akses papan ketik, persistensi progres, serta keamanan data. Dokumentasikan apa yang teruji, apa yang masih belum tersedia, dan batas hasil uji.
