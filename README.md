# RIDDASTORE Scraper

CLI dan module ESM untuk mengambil **tautan akun/produk** dari halaman daftar RIDDASTORE. Output hanya URL akun; scraper tidak mengunduh gambar dan tidak mengembalikan data gambar.

Pola CLI/module ESM mengikuti contoh repo scraper `mailnesia-scraper` milik [rizzDeveloperz](https://github.com/rizzDeveloperz/mailnesia-scraper).

## Syarat

- Node.js 18 atau lebih baru (`fetch` bawaan Node.js).
- Tidak ada dependensi npm.

## Jalankan CLI

```bash
node riddastore.js
```

Tanpa opsi `--url`, CLI memproses 16 URL yang diminta, termasuk dua halaman informasi. Halaman `check-transaction` dan `account-problem` bukan daftar produk sehingga tidak menambahkan URL akun ke output. Hasil default berupa JSON array URL:

```json
[
  "https://www.riddastore.com/account/contoh-slug"
]
```

Tampilkan satu URL per baris:

```bash
node riddastore.js --text
```

Scrape satu kategori/tab tertentu:

```bash
node riddastore.js --url 'https://www.riddastore.com/?tab=popular&game=rental-free-fire' --text
node riddastore.js --url 'https://www.riddastore.com/?game=mobile-legends'
```

Secara default, ukuran halaman API adalah 8 hasil (sesuai tampilan daftar situs). Ubah dengan `--limit` (1–100). `--all` akan mengikuti seluruh halaman API untuk setiap pasangan tab/kategori yang dipilih:

```bash
node riddastore.js --url 'https://www.riddastore.com/?tab=popular&game=mobile-legends' --all
```

`--all` pada kategori besar seperti SOLD OUT dapat membutuhkan banyak permintaan dan waktu lebih lama. Permintaan berjalan berurutan dengan jeda 200 ms. Gunakan dengan wajar.

## Pakai sebagai module ESM

```js
import { scrapeRiddastore } from './riddastore.js';

const links = await scrapeRiddastore(
  'https://www.riddastore.com/?tab=popular&game=rental-free-fire'
);
console.log(links); // string[] berisi URL akun saja
```

Terima beberapa URL sekaligus atau ambil semua halaman:

```js
import { TARGET_URLS, scrapeRiddastore } from './riddastore.js';

const links = await scrapeRiddastore(TARGET_URLS, { all: true, limit: 100 });
```

## Cara kerja dan batasan

- Membaca daftar melalui endpoint JSON publik `/v1/account` yang digunakan frontend RIDDASTORE, dengan filter kategori, urutan terbaru/populer, dan pagination yang sama.
- Membentuk URL detail dengan pola `https://www.riddastore.com/account/<slug>`.
- Hanya URL detail yang dikembalikan; nama, harga, deskripsi, URL gambar, dan berkas gambar tidak disimpan atau ditampilkan.
- URL input dibatasi ke `riddastore.com`; halaman lain yang tidak dikenal ditolak.
- Endpoint, format API, atau aturan situs dapat berubah. Tool tidak mencoba menghindari blokir, login, atau rate limit. Jika mendapat HTTP 403/429, hentikan sementara dan coba lagi nanti.
- Gunakan scraper sesuai ketentuan dan izin situs. Jangan memakai hasilnya untuk mengambil alih akun atau melakukan transaksi tanpa izin.

## Tes

```bash
npm test
node --check riddastore.js
```

Tes unit menggunakan respons tiruan lokal dan tidak menghubungi situs.
