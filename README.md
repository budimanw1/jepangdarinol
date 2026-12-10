# Jepang Dari Nol

Platform belajar Bahasa Jepang dari dasar hingga simulasi mini JLPT N5. Produksi memakai **Cloudflare Workers + D1**. Worker menyajikan frontend, API, dan pembayaran QRIS manual dalam satu origin.

**Deployment dari GitHub, migrasi D1, secret, QRIS merchant, dan checklist penjualan:** [Panduan Cloudflare](docs/CLOUDFLARE.md).

## Menjalankan lokal

```sh
npm ci
npm run check
npm run db:local
npm run dev
```

Gunakan URL lokal yang ditampilkan Wrangler. D1 lokal memakai penyimpanan di `.wrangler/`. Untuk menjalankan checkout, lihat panduan fixture pada dokumen deployment.

## Stack dan alur

- HTML/CSS/JavaScript, manifest dan Service Worker untuk aset/materi publik.
- Cloudflare Worker JavaScript dengan binding `ASSETS` dan D1 `DB`.
- PBKDF2 via Web Crypto, token sesi ter-hash, pemulihan sekali pakai, pembatasan login, dan verifikasi origin.
- Harga bulanan tetap Gratis, Rp17.900, Rp27.900, Rp47.900, dan Rp199.000. QRIS manual menampilkan nominal akhir dengan kode unik. Pemilik memeriksa mutasi dan mengaktifkan akses dari `/admin`.
- [Kebijakan Privasi](public/privasi.html), [Syarat Layanan](public/syarat.html), dan [Kontak](public/kontak.html) tersedia di footer. [Master prompt](docs/MASTER_PROMPT.md) mengunci jalur Fondasi → N5.
- Runtime Python WSGI ada sebagai referensi lama. Deploy Workers menjalankan `worker/index.js`, sehingga server Python tidak dibutuhkan.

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
