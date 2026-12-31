#!/usr/bin/env node

/**
 * RIDDASTORE account scraper.
 * Returns account URLs or detailed account data; never downloads/returns images.
 *
 * CLI: node riddastore.js [--url <URL>]... [--all] [--limit 8] [--text] [--links]
 * ESM: import { scrapeRiddastore, scrapeRiddastoreDetails } from './riddastore.js'
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_BASE = "https://www.riddastore.com";
const API_BASE = "https://api.riddastore.com";
const OFFICIAL_WEB_HOSTS = ["www.riddastore.com", "riddastore.com"];
const OFFICIAL_API_HOSTS = ["api.riddastore.com"];
const OFFICIAL_CONTACT_HOSTS = ["wa.me", "api.whatsapp.com", "www.wa.me", "www.api.whatsapp.com"];
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 100;
const DEFAULT_DELAY_MS = 200;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const DESCRIPTION_LIMIT = 2000;
const WARRANTY_LABELS = Object.freeze({
  NONE: "Tidak Ada",
  REFF_PLAYER: "Reff Player",
  REFF_FULL: "Reff Full",
  FREE: "Gratis"
});

export const TARGET_URLS = [
  `${SITE_BASE}/`,
  `${SITE_BASE}/?tab=popular`,
  `${SITE_BASE}/?tab=popular&game=rental-free-fire`,
  `${SITE_BASE}/?tab=popular&game=ff-100-2jt`,
  `${SITE_BASE}/?tab=popular&game=ff-2jt-10jt`,
  `${SITE_BASE}/?tab=popular&game=free-fire-10jt`,
  `${SITE_BASE}/?tab=popular&game=sold-out`,
  `${SITE_BASE}/?tab=popular&game=mobile-legends`,
  `${SITE_BASE}/check-transaction`,
  `${SITE_BASE}/account-problem`,
  `${SITE_BASE}/?game=rental-free-fire`,
  `${SITE_BASE}/?game=ff-100-2jt`,
  `${SITE_BASE}/?game=ff-2jt-10jt`,
  `${SITE_BASE}/?game=free-fire-10jt`,
  `${SITE_BASE}/?game=sold-out`,
  `${SITE_BASE}/?game=mobile-legends`
];

function decodeEntities(value) {
  const named = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };
  return String(value ?? "").replace(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith("#x") || lower.startsWith("#")) {
      const hex = lower.startsWith("#x");
      const point = Number.parseInt(lower.slice(hex ? 2 : 1), hex ? 16 : 10);
      try {
        return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
      } catch {
        return entity;
      }
    }
    return named[lower] ?? entity;
  });
}

function cleanText(value) {
  return decodeEntities(String(value ?? "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-+*]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/(^|[^\w])\*\*(?=\S)([\s\S]*?\S)\*\*(?=$|[^\w])/g, "$1$2")
    .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?=$|[^\w])/g, "$1$2")
    .replace(/(^|[^*])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function truncateText(value, limit = DESCRIPTION_LIMIT) {
  const text = cleanText(value);
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit + 1);
  const word = slice.match(/^([\s\S]*)\s+\S*$/);
  return `${(word?.[1] || slice.slice(0, limit)).trim()}…`;
}

function normalizeInputUrl(input) {
  let url;
  try {
    url = new URL(String(input), SITE_BASE);
  } catch {
    throw new Error(`URL tidak valid: ${input}`);
  }
  if (!OFFICIAL_WEB_HOSTS.includes(url.hostname.toLowerCase())) {
    throw new Error(`Host bukan riddastore.com: ${url.hostname}`);
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) {
    throw new Error("URL harus menggunakan HTTPS pada port standar tanpa kredensial.");
  }
  url.hostname = "www.riddastore.com";
  url.hash = "";
  url.username = "";
  url.password = "";
  return url;
}

/** Converts supported site URLs into API queries or a direct account URL. */
export function parseListingUrl(input) {
  const url = normalizeInputUrl(input);
  if (url.pathname === "/account" || url.pathname === "/account/") return null;

  if (url.pathname.startsWith("/account/")) {
    const match = /^\/account\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) {
      if (url.pathname === "/account/") return null;
      throw new Error(`Path detail akun tidak valid: ${url.pathname}`);
    }
    const encodedSlug = match[1];
    let slug;
    try {
      slug = decodeURIComponent(encodedSlug);
    } catch {
      throw new Error("Slug akun mengandung encoding URL yang tidak valid.");
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) throw new Error(`Slug akun tidak valid: ${slug}`);
    return { directUrl: `${SITE_BASE}/account/${encodeURIComponent(slug)}` };
  }

  if (url.pathname === "/check-transaction" || url.pathname === "/account-problem") return null;
  if (url.pathname !== "/") throw new Error(`Halaman tidak didukung: ${url.pathname}`);

  const tab = url.searchParams.get("tab") === "popular" ? "popular" : "newest";
  const game = url.searchParams.get("game") || "all";
  if (!/^[a-z0-9-]+$/.test(game)) throw new Error(`Slug game tidak valid: ${game}`);
  return { tab, game };
}

function queryKey(query) {
  return `${query.tab}:${query.game}`;
}

function buildAccountApiUrl(query, page, limit) {
  const url = new URL("/v1/account", API_BASE);
  url.searchParams.set("page", String(page));
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("filter", query.game === "all" ? "" : `games.slug:${query.game}`);
  url.searchParams.set("sort", query.tab === "popular" ? "accounts.views" : "accounts.created_at");
  return url;
}

function buildDetailApiUrl(accountUrl) {
  const parsed = normalizeInputUrl(accountUrl);
  const match = /^\/account\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i.exec(parsed.pathname);
  if (!match) throw new Error(`URL detail akun tidak valid: ${accountUrl}`);
  return new URL(`/v1/account/${encodeURIComponent(match[1])}`, API_BASE);
}

function accountUrlFromSlug(slug) {
  if (typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug.trim())) return null;
  return `${SITE_BASE}/account/${encodeURIComponent(slug.trim())}`;
}

function validatePayload(payload, context = "API RIDDASTORE") {
  if (!payload || payload.rc !== "20000" || !Object.hasOwn(payload, "data")) {
    throw new Error(payload?.message || `${context}: respons tidak valid.`);
  }
  return payload.data;
}

function extractAccountLinks(payload) {
  const data = validatePayload(payload);
  if (!Array.isArray(data)) throw new Error("API RIDDASTORE: field data listing bukan array.");
  return data.map((account, index) => {
    const url = accountUrlFromSlug(account?.slug);
    if (!url) throw new Error(`API RIDDASTORE: slug akun pada indeks ${index} tidak valid.`);
    return url;
  });
}

function normalizeHttpUrl(input, base = SITE_BASE, allowedHosts = null) {
  let url;
  try {
    url = new URL(decodeEntities(String(input).trim()), base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  if (/\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(url.pathname)) return null;
  if (allowedHosts && !allowedHosts.includes(url.hostname.toLowerCase())) return null;
  url.hash = "";
  return url.href;
}

function getAnchors(html) {
  return [...String(html).matchAll(/<a\b([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    href: match[3],
    text: cleanText(match[5])
  }));
}

function normalizeContactUrl(input) {
  const link = normalizeHttpUrl(input, SITE_BASE, OFFICIAL_CONTACT_HOSTS);
  if (!link) return null;
  const url = new URL(link);
  const decode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  };
  if (url.hostname.toLowerCase().endsWith("wa.me")) {
    // WhatsApp canonical URLs use digits only; some sellers store "+62...".
    const rawPath = url.pathname.slice(1);
    if (!rawPath || rawPath.includes("/")) return null;
    const phone = decode(rawPath);
    if (phone === null || !/^\+?[\d\s().-]+$/.test(phone)) return null;
    const normalized = phone.replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(normalized)) return null;
    url.pathname = `/${normalized}`;
    url.search = "";
  } else if (url.hostname.toLowerCase().endsWith("api.whatsapp.com")) {
    const phone = url.searchParams.get("phone") || "";
    if (!/^\+?[\d\s().-]+$/.test(phone)) return null;
    const normalized = phone.replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(normalized)) return null;
    url.searchParams.set("phone", normalized);
  }
  return url.href;
}

function extractButton(html, label) {
  const anchor = getAnchors(html).find((item) => item.text.toLowerCase() === label.toLowerCase());
  if (!anchor) return null;
  const link = normalizeContactUrl(anchor.href);
  if (!link) throw new Error(`Link ${label} tidak valid atau keluar dari host yang diizinkan.`);
  return { teks: anchor.text, link };
}

function formatPrice(value) {
  if (!((typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && /^\d+$/.test(value.trim())))) {
    throw new Error(`Harga akun tidak valid: ${value}`);
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`Harga akun tidak valid: ${value}`);
  return {
    amount,
    currency: "IDR",
    formatted: new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0
    }).format(amount).replace(/\s/g, " ")
  };
}

/** Converts API detail and rendered detail HTML into the public output shape. */
export function extractAccountDetails(payload, html, accountUrl) {
  const account = validatePayload(payload, "Detail akun");
  if (!account || Array.isArray(account) || typeof account !== "object") {
    throw new Error("Detail akun: field data bukan objek.");
  }
  const canonicalUrl = accountUrlFromSlug(account.slug);
  if (!canonicalUrl || canonicalUrl !== accountUrl) {
    throw new Error(`Slug detail tidak cocok dengan URL yang diminta: ${accountUrl}`);
  }
  if (typeof html !== "string" || !html.includes("Spesifikasi Akun")) {
    throw new Error(`HTML detail tidak valid untuk ${accountUrl}.`);
  }

  const name = cleanText(account.name);
  const game = cleanText(account.game?.name);
  if (!name || !game) throw new Error(`Nama akun/game tidak lengkap untuk ${accountUrl}.`);
  const price = formatPrice(account.price);
  const sku = cleanText(account.code);
  const warrantyCode = cleanText(account.warranty).toUpperCase();
  const warranty = WARRANTY_LABELS[warrantyCode] || cleanText(account.warranty);
  const status = cleanText(account.statusDesc || account.statusCode);
  if (!sku || !warranty || !status) throw new Error(`Spesifikasi akun tidak lengkap untuk ${accountUrl}.`);

  const pesanSekarang = extractButton(html, "Pesan Sekarang");
  const hubungiPenjual = extractButton(html, "Hubungi Penjual");
  if (["SOLD", "SUSPENDED"].includes(String(account.statusCode).toUpperCase()) && pesanSekarang) {
    throw new Error(`Akun ${accountUrl} berstatus ${account.statusCode} tetapi memiliki tombol pesan.`);
  }

  return {
    url: canonicalUrl,
    nama: name,
    game,
    harga: price,
    spesifikasiAkun: {
      sku,
      garansi: warranty,
      status
    },
    deskripsiAkun: truncateText(account.description),
    tentang: truncateText(account.game?.description),
    pesanSekarang,
    hubungiPenjual
  };
}

function validateAccountDetails(promo) {
  const label = promo?.url || "akun tanpa URL";
  if (normalizeHttpUrl(promo?.url, SITE_BASE, OFFICIAL_WEB_HOSTS) !== promo.url) {
    throw new Error(`URL akun tidak valid: ${label}`);
  }
  for (const field of ["nama", "game"]) {
    if (typeof promo[field] !== "string" || !promo[field].trim()) throw new Error(`Field ${field} kosong untuk ${label}.`);
  }
  if (!promo.harga || !Number.isSafeInteger(promo.harga.amount) || promo.harga.amount < 0 || promo.harga.currency !== "IDR" || !promo.harga.formatted) {
    throw new Error(`Harga tidak valid untuk ${label}.`);
  }
  for (const field of ["sku", "garansi", "status"]) {
    if (typeof promo.spesifikasiAkun?.[field] !== "string" || !promo.spesifikasiAkun[field].trim()) {
      throw new Error(`Spesifikasi ${field} kosong untuk ${label}.`);
    }
  }
  for (const field of ["deskripsiAkun", "tentang"]) {
    if (typeof promo[field] !== "string") throw new Error(`Field ${field} tidak valid untuk ${label}.`);
  }
  for (const field of ["pesanSekarang", "hubungiPenjual"]) {
    const button = promo[field];
    if (button !== null && (!button || typeof button.teks !== "string" || normalizeContactUrl(button.link) !== button.link)) {
      throw new Error(`Tombol ${field} tidak valid untuk ${label}.`);
    }
  }
  const serialized = JSON.stringify(promo);
  if (Object.hasOwn(promo, "images") || Object.hasOwn(promo, "image") || /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:$|\?)/i.test(serialized)) {
    throw new Error(`Output mengandung gambar untuk ${label}.`);
  }
  return promo;
}

async function fetchResponse(url, fetchImpl, allowedHosts, accept) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        accept,
        origin: SITE_BASE,
        referer: `${SITE_BASE}/`,
        "user-agent": "Mozilla/5.0 (compatible; RiddastoreScraper/2.0)"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "TimeoutError") {
      throw new Error(`Permintaan melebihi batas 15 detik untuk ${url}.`);
    }
    throw new Error(`Gagal menghubungi ${url}: ${error?.message || String(error)}`);
  }

  if (!response.ok) throw new Error(`RIDDASTORE HTTP ${response.status} untuk ${url}. Coba lagi nanti.`);
  if (response.url) {
    let finalUrl;
    try {
      finalUrl = new URL(response.url);
    } catch {
      throw new Error(`URL redirect tidak valid untuk ${url}.`);
    }
    if (finalUrl.protocol !== "https:" || finalUrl.port || finalUrl.username || finalUrl.password || !allowedHosts.includes(finalUrl.hostname.toLowerCase())) {
      throw new Error(`Redirect keluar dari host resmi atau tidak aman: ${response.url}`);
    }
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Ukuran respons melebihi batas 5 MiB.");
  }
  return response;
}

async function readLimitedBody(response, url) {
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error("Ukuran respons melebihi batas 5 MiB.");
    return decodeUtf8(buffer, url);
  }
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Ukuran respons melebihi batas 5 MiB.");
    }
    chunks.push(value);
  }
  return decodeUtf8(Buffer.concat(chunks), url);
}

function decodeUtf8(buffer, url) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new Error(`Encoding respons bukan UTF-8 valid untuk ${url}.`);
  }
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchResponse(url, fetchImpl, OFFICIAL_API_HOSTS, "application/json");
  const contentType = response.headers.get("content-type") || "";
  if (!/^application\/json\b/i.test(contentType)) throw new Error(`Respons API bukan JSON untuk ${url}.`);
  const text = await readLimitedBody(response, url);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Respons API bukan JSON valid untuk ${url}.`);
  }
}

async function fetchHtml(url, fetchImpl) {
  const response = await fetchResponse(url, fetchImpl, OFFICIAL_WEB_HOSTS, "text/html,application/xhtml+xml");
  const contentType = response.headers.get("content-type") || "";
  if (!/^text\/html\b/i.test(contentType)) throw new Error(`Respons detail bukan HTML untuk ${url}.`);
  return readLimitedBody(response, url);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validateOptions({ all, limit, delayMs }) {
  if (typeof all !== "boolean") throw new Error("Opsi all harus berupa boolean.");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error(`--limit harus bilangan bulat antara 1 dan ${MAX_LIMIT}.`);
  }
  if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error("delayMs tidak boleh negatif.");
}

async function collectAccountLinks(urls, { all, limit, delayMs, fetchImpl, onRequest }) {
  validateOptions({ all, limit, delayMs });
  const inputs = Array.isArray(urls) ? urls : [urls];
  if (inputs.length === 0) throw new Error("Minimal satu URL harus diberikan.");
  const queries = new Map();
  const links = new Set();

  for (const input of inputs) {
    const query = parseListingUrl(input);
    if (!query) continue;
    if (query.directUrl) {
      links.add(query.directUrl);
      continue;
    }
    queries.set(queryKey(query), query);
  }

  let requestCount = 0;
  onRequest = async () => {
    if (requestCount > 0) await wait(delayMs);
    requestCount += 1;
  };
  for (const query of queries.values()) {
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages) {
      await onRequest();
      const payload = await fetchJson(buildAccountApiUrl(query, page, limit), fetchImpl);
      const data = validatePayload(payload);
      if (!Array.isArray(data)) throw new Error("API listing: field data bukan array.");
      for (const link of extractAccountLinks(payload)) links.add(link);

      const rawTotal = payload.pagination?.totalPages;
      const reportedTotal = typeof rawTotal === "number" || (typeof rawTotal === "string" && /^\d+$/.test(rawTotal.trim()))
        ? Number(rawTotal)
        : Number.NaN;
      if (all) {
        if (!Number.isSafeInteger(reportedTotal) || reportedTotal < 0) {
          throw new Error(`Pagination tidak valid pada halaman ${page}.`);
        }
        totalPages = reportedTotal;
      }
      page += 1;
    }
  }
  return { links: [...links], onRequest };
}

/** Returns deduplicated account URLs only (compatible with version 1). */
export async function scrapeRiddastore(urls = TARGET_URLS, options = {}) {
  const { all = false, limit = DEFAULT_LIMIT, delayMs = DEFAULT_DELAY_MS, fetchImpl = fetch } = options;
  const { links } = await collectAccountLinks(urls, { all, limit, delayMs, fetchImpl });
  return links;
}

/**
 * Returns detailed account objects. API and HTML detail are fetched sequentially.
 * No image URL is copied into the result and no image asset is requested.
 */
export async function scrapeRiddastoreDetails(urls = TARGET_URLS, options = {}) {
  const { all = false, limit = DEFAULT_LIMIT, delayMs = DEFAULT_DELAY_MS, fetchImpl = fetch } = options;
  const { links, onRequest } = await collectAccountLinks(urls, { all, limit, delayMs, fetchImpl });
  if (links.length === 0) throw new Error("Tidak ada akun yang dapat dibaca dari URL yang diberikan.");
  const accounts = [];

  for (let index = 0; index < links.length; index += 1) {
    await onRequest();
    const payload = await fetchJson(buildDetailApiUrl(links[index]), fetchImpl);
    await onRequest();
    const html = await fetchHtml(links[index], fetchImpl);
    accounts.push(validateAccountDetails(extractAccountDetails(payload, html, links[index])));
  }
  return accounts;
}

function parseArgs(argv) {
  const options = { urls: [], all: false, limit: DEFAULT_LIMIT, text: false, links: false, help: false };
  let explicitUrl = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--text") options.text = true;
    else if (arg === "--links") options.links = true;
    else if (arg === "--url") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("Nilai --url wajib diisi.");
      options.urls.push(value);
      explicitUrl = true;
      index += 1;
    } else if (arg === "--limit") {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value)) throw new Error("Nilai --limit wajib berupa bilangan bulat.");
      options.limit = value;
      index += 1;
    } else throw new Error(`Opsi tidak dikenal: ${arg}`);
  }
  if (!explicitUrl) options.urls = TARGET_URLS;
  return options;
}

function formatText(accounts) {
  return accounts.map((account) => [
    `Akun   : ${account.nama} (${account.game})`,
    `URL    : ${account.url}`,
    `Harga  : ${account.harga.formatted}`,
    `SKU    : ${account.spesifikasiAkun.sku}`,
    `Garansi: ${account.spesifikasiAkun.garansi}`,
    `Status : ${account.spesifikasiAkun.status}`,
    `Deskripsi Akun: ${account.deskripsiAkun || "-"}`,
    `Tentang: ${account.tentang || "-"}`,
    `Pesan Sekarang: ${account.pesanSekarang?.link || "Tidak tersedia"}`,
    `Hubungi Penjual: ${account.hubungiPenjual?.link || "Tidak tersedia"}`
  ].join("\n")).join("\n\n");
}

function printHelp() {
  console.log(`
RIDDASTORE Scraper — detail akun dan link WhatsApp; tidak mengambil gambar.

Usage:
  node riddastore.js [--url <URL>]... [--all] [--limit 8] [--text] [--links]

Default output: objek berisi url, nama, game, harga, spesifikasiAkun
(sku/garansi/status), deskripsiAkun, tentang, pesanSekarang, hubungiPenjual.
--text    Format teks yang mudah dibaca (default JSON).
--links   Hanya URL akun, kompatibel dengan output versi 1.
--all     Ambil semua halaman listing; dapat menghasilkan banyak permintaan.
--limit   Ukuran halaman listing, 1-${MAX_LIMIT}; default ${DEFAULT_LIMIT}.

Detail API dan HTML dibaca berurutan dengan jeda ${DEFAULT_DELAY_MS} ms.
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  if (options.links) {
    const links = await scrapeRiddastore(options.urls, options);
    console.log(options.text ? links.join("\n") : JSON.stringify(links, null, 2));
    return;
  }
  const accounts = await scrapeRiddastoreDetails(options.urls, options);
  console.log(options.text ? formatText(accounts) : JSON.stringify(accounts, null, 2));
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(JSON.stringify({ error: error?.message || String(error) }, null, 2));
    process.exitCode = 1;
  });
}
