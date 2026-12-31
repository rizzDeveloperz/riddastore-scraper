# RIDDASTORE Scraper

CLI dan module ESM untuk mengambil detail akun dari halaman daftar RIDDASTORE. Output mencakup harga, spesifikasi akun, deskripsi, informasi game, serta link WhatsApp **Pesan Sekarang** dan **Hubungi Penjual**. Scraper tidak mengunduh atau mengembalikan gambar.

## Syarat

- Node.js 18 atau lebih baru.
- Tidak ada dependensi npm.
- Koneksi internet ke RIDDASTORE.

## CLI

Ambil detail akun dari seluruh URL bawaan:

```bash
node riddastore.js
```

Ambil satu akun atau satu kategori:

```bash
node riddastore.js --url 'https://www.riddastore.com/account/rf01'
node riddastore.js --url 'https://www.riddastore.com/?tab=popular&game=rental-free-fire'
```

Output default adalah JSON array. Bentuk setiap objek:

```json
{
  "url": "https://www.riddastore.com/account/rf01",
  "nama": "RF01",
  "game": "RENTAL FREE FIRE",
  "harga": {
    "amount": 100000,
    "currency": "IDR",
    "formatted": "Rp 100.000"
  },
  "spesifikasiAkun": {
    "sku": "RD1C8A7BB",
    "garansi": "Reff Player",
    "status": "Tersedia"
  },
  "deskripsiAkun": "STOK AMAN DAN BERGARANSI",
  "tentang": "Deskripsi game dari halaman akun",
  "pesanSekarang": {
    "teks": "Pesan Sekarang",
    "link": "https://api.whatsapp.com/send?phone=...&text=..."
  },
  "hubungiPenjual": {
    "teks": "Hubungi Penjual",
    "link": "https://wa.me/6285708640090"
  }
}
```

Field penting:

- `harga.amount`: harga numerik dalam Rupiah; `harga.formatted`: format IDR.
- `spesifikasiAkun`: objek berisi `sku`, `garansi`, dan `status`.
- `deskripsiAkun`: deskripsi akun dari API detail.
- `tentang`: deskripsi game dari API detail; markup Markdown diubah menjadi teks biasa.
- `pesanSekarang`: objek `{ teks, link }`, atau `null` untuk akun SOLD/SUSPENDED sesuai tampilan situs.
- `hubungiPenjual`: objek `{ teks, link }`, atau `null` jika memang tidak tersedia.
- Nomor WhatsApp dinormalisasi ke format kanonik; awalan `+`, spasi, dan tanda pisah pada nomor penjual dibersihkan.

Tampilkan format teks:

```bash
node riddastore.js --url 'https://www.riddastore.com/account/rf01' --text
```

Hanya ambil URL akun, kompatibel dengan output versi 1:

```bash
node riddastore.js --links
node riddastore.js --url 'https://www.riddastore.com/account/rf01' --links --text
```

Ambil semua halaman listing atau ubah ukuran halaman API:

```bash
node riddastore.js --url 'https://www.riddastore.com/?game=mobile-legends' --all
node riddastore.js --url 'https://www.riddastore.com/?game=mobile-legends' --limit 20
```

`--limit` menerima 1–100. `--all` pada kategori besar seperti SOLD OUT dapat membutuhkan banyak permintaan dan waktu lama. Detail API dan HTML setiap akun dibaca berurutan dengan jeda 200 ms. Gunakan dengan wajar.

Lihat bantuan:

```bash
node riddastore.js --help
```

## Module ESM

Output detail:

```js
import { scrapeRiddastoreDetails } from './riddastore.js';

const accounts = await scrapeRiddastoreDetails(
  'https://www.riddastore.com/?tab=popular&game=rental-free-fire'
);
console.log(accounts);
```

Hanya URL, kompatibel dengan versi 1:

```js
import { scrapeRiddastore } from './riddastore.js';

const links = await scrapeRiddastore(
  'https://www.riddastore.com/?tab=popular&game=rental-free-fire'
);
console.log(links); // string[]
```

Beberapa URL sekaligus:

```js
import { TARGET_URLS, scrapeRiddastoreDetails } from './riddastore.js';

const accounts = await scrapeRiddastoreDetails(TARGET_URLS, {
  all: false,
  limit: 8,
  delayMs: 200
});
```

Parser juga diekspor untuk data yang sudah dimiliki:

```js
import { parseListingUrl, extractAccountDetails } from './riddastore.js';

const query = parseListingUrl('/?tab=popular&game=mobile-legends');
const account = extractAccountDetails(apiPayload, detailHtml, accountUrl);
```

## Cara kerja dan validasi

- Listing dibaca melalui endpoint `/v1/account` dengan filter kategori, urutan terbaru/populer, dan pagination yang sama seperti frontend.
- Detail dibaca melalui `/v1/account/<slug>` dan HTML `/account/<slug>` untuk mengambil URL tombol aktual.
- Hanya field teks/angka/link yang disalin ke output. Field `images` dari API tidak disalin dan aset gambar tidak diminta.
- URL input dibatasi ke HTTPS pada host RIDDASTORE tanpa kredensial/port tidak standar; path, slug, harga, dan pagination divalidasi.
- Harga `null`, kosong, boolean, array, objek, negatif, atau desimal ditolak agar tidak berubah menjadi nilai yang salah.
- Teks `snake_case` dipertahankan; hanya markup Markdown yang benar-benar membungkus teks yang dibersihkan.
- Slug listing yang tidak valid menyebabkan error, tidak dibuang diam-diam.
- Semua request listing/API/HTML berjalan berurutan dengan jeda, termasuk direct account.
- Redirect ke luar host resmi atau ke URL tidak aman, content-type salah, respons di atas 5 MiB, encoding UTF-8 rusak, dan timeout 15 detik ditolak dengan error jelas.
- Nama, game, harga, SKU, garansi, dan status wajib valid. Deskripsi boleh kosong hanya jika memang kosong di sumber.
- Link tombol hanya menerima HTTPS WhatsApp resmi; URL gambar, JavaScript, host luar, dan nomor tidak valid ditolak.
- Kegagalan parser/data tidak dikembalikan sebagai output kosong yang tampak sukses.

Endpoint atau struktur situs dapat berubah. Jika terjadi HTTP 403/429, hentikan sementara dan periksa melalui browser. Scraper tidak mencoba melewati pembatasan akses. Gunakan sesuai ketentuan dan izin situs; jangan memakai data akun untuk mengambil alih akun atau transaksi tanpa izin.

## Cek sintaks

```bash
node --check riddastore.js
```

## Lisensi

MIT. Proyek ini independen dan tidak berafiliasi dengan RIDDASTORE.
