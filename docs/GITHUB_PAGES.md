# OCUS di GitHub Pages

Frontend utama: https://mryks.github.io/ocus/ dengan repositori khusus https://github.com/mryks/ocus.

## Rilis Pedo UAM — 17 Desember 2026

Pengguna menyetujui 165 soal dan empat gambar Pedo UAM, versi `2864f507da5700836fc1b38961ab1e380c97d4aee593f862375786b1e3622822`. Katalog statis menjadi 450 soal dalam tiga modul; isi GSM209 dan Pedo utm76 tetap identik. Modul terbaru tampil pertama.54 kode skip dan146 penahanan lainnya tetap di luar latihan;11 alias tidak diterbitkan sebagai soal kedua. Materi identik memakai cache yang sama untuk pembaruan berikutnya.

Instruksi publikasi terbaru memakai **GitHub Pages saja**, tanpa memperbarui Sites/backend. Katalog frontend mempertahankan modul baru ketika API/cache masih berisi modul lama, sekaligus memakai keputusan pengelola yang sesuai dengan versi rilis. Snapshot runtime tidak disalin menjadi data statis. Cache hanya menyimpan respons layanan asli.

Pelaporan jawaban dan diskusi publik tetap memakai layanan lama untuk modul yang sudah dikenalnya. Pelaporan Pedo UAM belum tersedia dan dijelaskan pada persiapan/pembahasan; tidak ada kiriman yang diklaim berhasil. Link diskusi per modul mengikuti daftar layanan yang tersedia. Tidak ada database, kredensial atau pengaturan akses layanan yang diubah dalam rilis frontend ini.

UI berbahasa Inggris; soal dan pembahasan berbahasa Indonesia. Panduan dan privasi memakai bahasa Indonesia. Satu bank gabungan per modul, subset soal pilihan mahasiswa, pengacakan soal/opsi wajib, timer opsional dengan deadline absolut.

## Build

`npm ci`, `npm run lint`, `npm test`, `npm run build:pages`.

Workflow `.github/workflows/pages.yml` membangun dan mengirim hanya `dist-pages/`. Pengaturan Pages menggunakan GitHub Actions. Basis aset `/ocus/`; navigasi memakai hash agar refresh URL latihan dapat bekerja di hosting statis. Worker, PDF sumber, ledger dan secret tidak masuk artefak frontend.

Pages tidak menyediakan konfigurasi header aplikasi. CSP pada meta membatasi skrip dengan hash/SRI, Trusted Types bila didukung, dan koneksi ke backend laporan yang ditentukan. Pembatasan framing/reporting yang membutuhkan header bukan jaminan pada hosting ini. Rujukan: https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages dan https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy.

## Backend laporan yang dipertahankan

API: https://ocus-latihan.vinoushawk2.chatgpt.site/api/complaints.

Halaman pengelola: https://mryks.github.io/ocus/#/admin/reports. Kunci hanya dimasukkan saat mengakses halaman tersebut; tidak disimpan dalam bundle, URL atau localStorage. Salinan pemilik berada di `.env.production.local`; jangan unggah atau kirim ke mahasiswa.

Runtime Sites mempunyai `REPORTING_ALLOWED_ORIGIN=https://mryks.github.io`. Origin lain ditolak sebelum autentikasi, preflight hanya mengizinkan metode/header yang diperlukan. Laporan mahasiswa anonim tidak memakai cookie; nama/inisial opsional. Laporan lama tetap dapat dibaca dari snapshot JSON yang sama. D1 tidak direset.

Progres latihan terikat origin dan browser. Progres pada alamat lama tidak otomatis berpindah ke GitHub Pages. Backend Sites dapat diperbarui melalui prosedur pada DEPLOYMENT.md dan project yang sama.

## Kurasi dan pembaruan

Instruksi 2 Desember 2026 menambahkan Question review (`/#/question-review`) dengan daftar GSM/Pedo terpisah dan usulan publik. Pengelola menetapkan jawaban melalui `/#/admin/review`; keputusan langsung aktif untuk sesi baru lewat `GET /api/catalog`. Frontend mengambil bank online dan menyimpan cache data publik; saat layanan tidak tersedia, bank terakhir dipakai dengan pemberitahuan. Kunci akses tidak ikut cache. Versi runtime mempertahankan soal lama agar sesi/nilai lama tidak berubah. Rilis statis263soal tetap menjadi baseline yang disetujui, bukan daftar yang otomatis memuat seluruh soal review. Detail API, migrasi dan moderasi ada di REPORTING.md.

Rilis Pedo utm 2 Desember 2026 menambahkan satu bank54soal teks, disetujui pengguna untuk versi `52983e036eb56c824ec95d93067ec2ec433b4843424c585db348d8f8d3d5f929`. Katalog menjadi GSM209 + Pedo utm54; GSM tetap identik. Empat PDF soal Pedo telah ditinjau; enam kode P018/P019/P020/P023/P032/P038 skip, sedangkan konflik/fragmen lain tetap privat. Pengguna mengizinkan seluruh gambar Pedo; ini tidak otomatis mengizinkan kunci yang belum jelas atau mendistribusikan PDF mentah. File tambahan dapat diproses kemudian dengan manifest hash dan registry ID yang sama.

Perapian bahasa20November2026 meninjau209soal dan merapikan208stem/opsi tanpa mengubah kunci, ID, gambar atau status ilmiah. Singkatan percakapan seperti yg/drg/tsb diperjelas; istilah resmi dipertahankan. Ledger before/after dan klarifikasi pengguna tetap privat. `scripts/polish_question_language.py` adalah tahap editorial sesudah kurasi G, bukan jalur integrasi otomatis. L02–L06 tetap sesuai pilihan pengguna; istilah ok pada soal posisi operator gigi26 belum ditafsirkan. Hash redaksi terbaru: `fd0f2ab51fad05fb7bc6893cb98edb5dfeb8c15d73da1314836071b681d3337d`.

Riwayat rilis209sebelum perapian bahasa:148verified/61ambiguous dengan keputusan per-ID. Seluruh10kasus PDF lanjutan sudah diputuskan: sembilan kode skip, G181 mengikuti C, G185 satu soal E MKE.207soal rilis sebelumnya tidak berubah pada tahap tersebut. Varian KE lama tetap alias, bukan soal kedua.27fragmen/masalah lain tetap ditahan; tidak ada keputusan wajib tersisa dari PDF tersebut. Overlay privat `g-followup-user-decisions.json` diterapkan sesudah ledger lama oleh `scripts/apply_g_review.py`. Hash sebelum perapian: `5eef6959c78ac0d9fb73da4da5a4a64c6c610e93198f8f2e0f7b22f2f4b73fad`.

Riwayat rilis207:

Pembaruan tinjauan G:207soal unik (147verified/60ambiguous dengan keputusan per-ID). Dari189soal sebelumnya,41duplikat disatukan dan1konflik nama bab SNARS1 ditahan. Keputusan pengguna menambahkan40wakil unik dan pemeriksaan catatan memulihkan20soal dengan44pengecoh buatan yang dicatat privat.49skip G tetap berlaku. G041/G042 masih menunggu pilihan satu wakil; G185 menunggu persetujuan MKE.

Gunakan `scripts/complete_g_reassessment.py` lalu `scripts/apply_g_review.py` untuk mereproduksi proposal privat dari baseline189, keputusan terikat signature, dan manifest deduplikasi yang ditinjau. Skrip ini tidak mengintegrasikan atau menerbitkan otomatis. `scripts/assemble_gsm.py` di bawah menjelaskan pipeline rilis sebelumnya dan tidak boleh menimpa katalog terbaru. Kode G tetap beku; PDF keputusan lanjutan terpisah dari dokumen212entri terdahulu. Hash katalog terkini: `1f4a40228d3accd47ef41ac5444e7f6e83bf79ab7e398fc9dd4fef4a5cbdbb11`.

Semua delapan PDF ditinjau secara lokal. Review ledger dan laporan lengkap tetap privat. `scripts/assemble_gsm.py` membuat proposal dari baseline47 dan ledger yang telah diperiksa; tidak menerbitkan otomatis. Hanya entri lengkap dengan dukungan verifikasi masuk tambahan bank. Konflik, opsi hilang, dan keputusan skip ditahan.

Setelah tinjauan, validator menghitung hash canonical, menyimpan receipt keputusan yang benar dan menguji katalog sebelum integrasi. Keputusan mengikuti kunci lama tetap terikat per-ID. Mengubah kunci yang diperselisihkan memerlukan keputusan eksplisit; izin deploy bukan pembenaran mengubah status ilmiah.

Pipeline lama `content:prepare-review`/preview47 mereproduksi tinjauan R01–R34; bukan bank akhir semua sumber. Integrasi menolak receipt historis menimpa rilis yang lebih baru. Materi baru harus melalui inventarisasi dan peninjauan baru, bukan langsung disalin ke direktori publik.
# Pembaruan Pedo UAM dan layanan usulan terpisah —18Desember2026

Frontend tetap `https://mryks.github.io/ocus/`. Navigasi atas dan kartu modul menyediakan **Review questions**. Bank Pedo UAM168soal;165soal sebelumnya identik. Tiga tambahan berasal dari `pedo par 1 2024 jopin.pdf`: definisi Ellis-Davey IX/V dan penilaian radiografis sebelum alat penahan ruang. Rilis165 disimpan di `src/content/release-history.json` untuk sesi lama.

Usulan/laporan/keputusan Pedo UAM memakai Worker gratis `https://ocus-review-uam.ocus-mryks.workers.dev` dan D1 terpisah `ocus-review-uam`, dikonfigurasi pada `wrangler.review.jsonc`.133soal yang dapat dibahas tersedia di review; fragmen, alias dan gambar wajib yang belum tersedia tetap privat. Sumber kunci, catatan klinis dan PDF mentah tidak ikut diproyeksikan. Pengguna mengizinkan backend gratis terpisah serta penggunaan ulang admin key secara eksplisit; kunci hanya berada pada secret Worker dan salinan lokal pemilik.

GSM/Pedo utm tetap memakai backend lama. Frontend menggabungkan indeks/katalog melalui baca kedua layanan dan mengirim setiap thread ke layanan pemiliknya; tidak memindahkan atau mengosongkan data lama. Pengelola tetap di `#/admin/review` dan `#/admin/reports`, dengan kunci yang sama. Aktivasi bersifat append-only dan langsung muncul pada sesi baru; skor/sesi lama mempertahankan versinya.

Pembaruan backend UAM: login Wrangler akun pemilik, kemudian `npx wrangler deploy --config wrangler.review.jsonc`. Untuk database baru saja, jalankan `npx wrangler d1 migrations apply ocus-review-uam --remote --config wrangler.review.jsonc`. Jangan reset database atau memasang secret dalam JSON/source. Origin frontend pada `src/content/services.json` harus cocok dengan CSP yang dibuat `scripts/build-pages.mjs`. Push GitHub hanya menerbitkan frontend; perubahan manifest/backend juga perlu deploy Worker tersendiri. Tidak memakai Sites untuk rilis ini dan tidak mengaktifkan paket berbayar.

