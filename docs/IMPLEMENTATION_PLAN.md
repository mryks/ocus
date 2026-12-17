# Rencana implementasi

21. Rilis Pedo UAM disetujui pengguna:165 soal/4 gambar, versi2864f507da5700836fc1b38961ab1e380c97d4aee593f862375786b1e3622822, terintegrasi lokal. Arahan terakhir memublikasikan ke GitHub Pages saja tanpa Sites. Katalog frontend mempertahankan modul baru saat layanan/cache lama belum memuatnya, sambil menjaga keputusan pengelola lama. Pelaporan Pedo UAM belum tersedia pada backend lama; UI menjelaskannya. Push/workflow/verifikasi URL dicatat terpisah dan tidak diasumsikan sudah selesai dari build lokal.

19. Materi Pedo UAM, 16 Desember 2026: indeks incremental delapan PDF/523 halaman sebelum soal tersedia. Simpan teks per halaman, OCR lokal, gambar/penempatan, topik, catatan pemeriksaan dan izin gambar berdasarkan SHA256. Saat soal menyusul, pakai hasil indeks yang sama dan proses hanya sumber baru/berubah. Belum membuat bank latihan Pedo UAM; tahap berikutnya pencocokan dan kurasi soal nyata, persetujuan kunci, lalu publikasi. Status akhir pemeriksaan tersedia pada `content/private/pedo-uam/work-state.json`.

18. Tambahan Pedo Jopin:62entri/4halaman ditinjau,22kandidat dikonversi/dipulihkan dengan opsi dan pembahasan, menjadi Pedo76. Pengguna memilih hafalan sebagai MCQ dan menahan P036 serta catatanB9 untuk review. Lima thread yang kini aktif tetap menyimpan usulan lama. Riwayat Pedo54 dipertahankan untuk sesi lama; koreksi diskusi yang terkait soal aktif mengganti satu wakil. Rilis memakai GitHub Pages dan backend Sites/D1 yang sama.

Jenis produk: software, aplikasi latihan CBT kedokteran gigi.

## Keputusan pengguna

- Satu jawaban benar per soal.
- Tenggat habis: otomatis submit jawaban terakhir, termasuk setelah tab dibuka kembali.
- React + Vite + TypeScript; frontend statis, mahasiswa tanpa akun. Pengguna kemudian mengizinkan backend kecil untuk protes langsung di website dan halaman pengelola; layanan berbayar belum disetujui.
- Instruksi terbaru 18 November 2026 mengizinkan publikasi versi yang ditinjau, deployment online dan akses publik; sumber asli dan catatan privat tetap lokal.

## Tahapan

1. Fondasi: skema dan validator, data publik terpisah, inventarisasi berulang.
2. Mesin sesi: semua soal, ID opsi stabil, acak tersimpan, deadline absolut, autosave dan pemulihan.
3. Antarmuka: katalog → persiapan → pengerjaan → hasil → pembahasan; panduan dan error states.
4. QA: unit, integrasi browser, responsive, aksesibilitas, lint, typecheck, build dan pemeriksaan bundle.
5. Bahan GSM: ekstraksi internal dan laporan awal; normalisasi/validasi ilmiah dan persetujuan terpisah.

## Arah desain

Arahan terbaru pengguna menggantikan arah visual awal: aplikasi utilitas mahasiswa dengan identitas logo SVG OCUS. saja. Homepage langsung menampilkan modul; tidak ada hero, slogan, panel manfaat, ajakan komersial, atau alur pemasaran. Kanvas abu netral, panel putih dengan kedalaman tipis, DM Sans untuk seluruh UI, kontrol plum gelap dari identitas OCUS. serta fokus magenta. Path dan warna logo pengguna dipertahankan. Status tetap memiliki teks/ikon. Skala spasi 4/8/12/16/24/32/48/64; radius utama 10/16/20. Panel navigasi desktop di kanan, panel modal pada HP. Petunjuk hanya yang membantu mengerjakan soal. Kartu modul memakai grid intrinsik dan container query agar susunan isi mengikuti lebar kartu.

Keputusan konten lanjutan: entri tidak lengkap tetap di laporan internal dan ditahan dari paket aktif sampai lengkap. Kandidat yang lengkap secara struktur dapat lanjut verifikasi ilmiah, tanpa persetujuan publikasi otomatis.

Taste Skill 2.5.1 dibaca: prinsip satu sistem visual, equal edges, kontras, focus ring, touch target dan pemeriksaan screenshot diterapkan. Aturan hero satu layar, efek shader, foto pemasaran, dan scroll moments dikesampingkan karena bertentangan dengan instruksi pengguna untuk CBT yang fokus. Fixture nonmedis wajib diberi label sesuai instruksi pengguna, meskipun skill pemasaran melarang label contoh. Jangan menyalin seluruh kit visual ke bundle.

Modern Web Guidance: cari dan baca panduan yang relevan sebelum implementasi komponen; dokumentasikan penerapan nyata pada laporan QA. Data medis belum dinyatakan terverifikasi.

## Status dan urutan berikutnya — 18 November 2026

1. Fondasi CBT tersedia. Polesan UI kedua sudah diterapkan dan diperiksa di browser, termasuk katalog kosong serta katalog fixture nonmedis. Laporan: `reports/UI-OCUS-polish.md`.
2. Pemeriksaan GSM berjalan terpisah dari katalog publik. Ledger internal membedakan entri tidak lengkap, draf jawaban berujukan, persoalan konteks/kunci/aset, dan kandidat yang belum diperiksa. Draf jawaban tidak otomatis menjadi verified.
3. Tahap 4 menerapkan keputusan pengguna R01-R34: 22 dipertahankan, 12 skip (termasuk balasan terbaru R10). Draf utama 47 soal; opsi tambahan hanya R01/R12, polesan ringan hanya R04, gambar R18 disetujui. Catatan ilmiah terpisah: 26 verified, 21 ambiguous yang dipertahankan mengikuti keputusan sumber. Mulai dari `reports/GSM-REVIEW.md` dan `reports/review-gsm-user-decisions.md`. Baseline 25 dan ledger tahap 3 tetap menjadi riwayat; izin publikasi terbaru diterapkan pada tahap 9.
4. Isi/aset versi 47 soal telah diizinkan pada instruksi publikasi terbaru dan diintegrasikan. QA produksi memakai katalog nyata, termasuk diagram dan laporan protes.
5. Hosting disiapkan melalui Sites yang tersedia, menggunakan Cloudflare Worker dan D1 tanpa login mahasiswa. Project sudah terdaftar pada `.openai/hosting.json`. React/Vite dan API laporan yang sama dipakai ulang; tidak perlu membuka akun hosting/GitHub baru. Rincian di `docs/DEPLOYMENT.md`.
6. Protes langsung di pembahasan dan halaman `/pengelola/laporan` dikembangkan dengan SQLite lokal serta adapter Functions/D1 untuk hosting mendatang. Akses pengelola memakai secret server; tidak ada fitur balasan. Petunjuk: `docs/REPORTING.md`.
7. UTM 2019 no.25 tetap hold sesuai keputusan pengguna. Usulan perubahan kunci dikumpulkan di `reports/key-review-queue.md`, tidak ditanyakan satu per satu. Katalog publik hanya berisi 47 soal yang sudah melalui seleksi pengguna.
8. Preview privat `/preview` memuat 47 soal pending melalui server development, beserta gambar staging R18 dan endpoint protes khusus lokal. Namespace sesi terpisah; data/route preview tidak masuk hasil build. QA selesai: 40 unit, 30 regresi browser, 9 skenario preview di tiga viewport, build/audit dan isolasi produksi lulus. Batas pemeriksaan serta bukti visual ada di `reports/QA-private-preview.md`. Ini memungkinkan peninjauan konten nyata sebelum izin integrasi/publikasi.
9. Instruksi publikasi terbaru telah diikat ke versi `ea497ac93f7364814f45871e2c448666fc7d8a97b63c9e4e9a77e6fad97fc825`. Katalog berisi 47 soal dan aset R18; 21 keputusan kunci sumber dicatat pada approval tanpa menyatakan semuanya verified. Menyelesaikan build Worker, QA produksi, migrasi D1 dan deployment publik melalui Sites.

10. Revisi seluruh8sumber19November2026:230halaman ditinjau termasuk50halaman OCR lokal; bank GSM menjadi189soal (168verified/21ambiguous dengan keputusan lama),142tambahan unik. Ledger tambahan370kemunculan:155eligible,13duplikat persis (termasuk urutan opsi berbeda),214tertahan,1bukan soal. PASLUL100 dan scan40 dicatat sebagai provenance berulang. Tinjauan G terpisah dari R lama; PDF internal tidak masuk repo/build.
11. Frontend Inggris, Guide/privasi Indonesia, subset pilihan mahasiswa, pengacakan wajib, protes sebelum latihan dengan nama opsional, penjelasan pedagogis. GitHub Pages/ocus memakai HashRouter; Sites/D1 lama dipertahankan untuk laporan dengan CORS terbatas. Lihat GITHUB_PAGES.md untuk alur deploy terkini.
12. Tinjauan G diterapkan: katalog207soal (147verified/60ambiguous dengan keputusan per-ID), setelah41duplikat bank lama disatukan,1konflik akreditasi ditahan,40tambahan dari keputusan pengguna dan20pemulihan terverifikasi. Pasangan G041/G042 menunggu konsolidasi,49skip tetap. Pemeriksaan G102–G212 selesai;10kasus keputusan dihimpun pada PDF lanjutan privat. Skrip apply_g_review.py memakai baseline189 beku, bukan pipeline arsip47.
13. Keputusan lanjutan selesai: sembilan kode G041/G042/G118/G174/G177/G179/G187/G203/G208 skip. G181 kunciC dipertahankan; G185 satu soal MKE menggantikan wakil KE. Bank209soal (148verified/61ambiguous dengan keputusan per-ID);207soal rilis sebelumnya identik.27fragmen lain tetap ditahan. Tidak ada pertanyaan wajib tersisa dari PDF10kasus; overlay keputusan disimpan privat dan diterapkan oleh apply_g_review.py.
14. Perapian bahasa20November2026:209soal ditinjau,208stem/opsi diperhalus. Jumlah, ID, kunci, fakta numerik klinis, gambar, pembahasan dan status ilmiah tetap. Ledger privat/editorial menyimpan baseline dan perubahan; polish_question_language.py membangun proposal tanpa menerbitkan otomatis. L02–L06 diputuskan tetap sumber; L01 ok posisi operator gigi26 belum dijabarkan. Klarifikasi langsung di chat, tanpa PDF.

15. Batch awal Pedo utm: empat PDF soal/133 halaman ditinjau, sembilan PDF materi/650 halaman diindeks dengan halaman relevan sebagai bukti. Semua draf dan ledger tetap privat. Gunakan scanner incremental, kelompok semantik, registry P stabil, dan keputusan terikat signature; jangan menjalankan ulang pipeline GSM untuk modul ini. Enam keputusan pengguna terbaru: P018/P019/P020/P023/P032/P038 skip. Draf teks 54 kandidat menunggu persetujuan hash; konflik lain, fragmen, dan gambar yang belum diizinkan tetap ditahan. Status rinci dan hitungan terbaru ada di laporan privat, bukan jumlah kandidat parser mentah. Katalog GSM209 dan deployment yang berjalan belum berubah.

16. Persetujuan Pedo 2 Desember 2026: pengguna mengizinkan 54 soal versi `52983e036eb56c824ec95d93067ec2ec433b4843424c585db348d8f8d3d5f929` dan semua gambar Pedo. Receipt dicatat; integrasi lokal memakai filter modul agar draf GSM47 tidak menimpa GSM209. Katalog menjadi dua modul/263soal; isi GSM identik. Rilis54 bersifat teks. Soal bergambar lain tetap perlu lolos kurasi. Pemeriksaan produksi dan publikasi dilakukan pada frontend GitHub Pages serta backend laporan Sites/D1 yang sama.

17. Peninjauan publik: modul terbaru pertama melalui urutan data terbalik; halaman Question review memisahkan GSM58 dan Pedo52. Usulan publik, pengelola memilih kunci dan pembahasan. Pengguna memilih aktivasi langsung tanpa publikasi ulang. Backend D1 menyimpan keputusan append-only dan menyajikan katalog runtime; varian serta versi lama dipertahankan untuk sesi/nilai/laporan yang sudah ada. Soal review tetap di luar latihan sampai keputusan admin nyata. Fixture nonmedis terpisah dipakai untuk pengujian aktivasi/koreksi; rilis statis263soal tidak diubah.

20. Pedo UAM,17 Desember2026:18 PDF soal/447 halaman diproses;8 materi/523 halaman memakai cache identik. Preview privat165 soal (122 kanonis+43 hafalan),4 gambar, hash `2864f507da5700836fc1b38961ab1e380c97d4aee593f862375786b1e3622822` tervalidasi. Registry376:54 skip,11 alias,146 penahanan lain; bukan376 soal unik. Tidak ada pertanyaan chat pending.17 Python+65 unit/lint/typecheck/build:pages/audit dan Edge3 viewport lulus. Belum ada persetujuan publikasi/integrasi/push/deployment/D1 mutation. Berikutnya approval hash165 sebelum integrasi terfilter modul. Sumber baru memakai cache/registry/keputusan sama. Detail reports/validation-pedo-uam.md, docs/LOCAL_PREVIEW.md dan work-state privat.
