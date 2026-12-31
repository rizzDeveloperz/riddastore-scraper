#!/usr/bin/env node

/**
 * RIDDASTORE account-link scraper.
 * Outputs account/product URLs only. It never downloads or returns images.
 *
 * CLI: node riddastore.js [--url <URL>] [--all] [--limit <1-100>] [--text]
 * ESM: import { scrapeRiddastore } from './riddastore.js'
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_BASE = "https://www.riddastore.com";
const API_BASE = "https://api.riddastore.com";
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 100;
const DEFAULT_DELAY_MS = 200;
const REQUEST_TIMEOUT_MS = 15000;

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

function normalizeInputUrl(input) {
  let url;
  try {
    url = new URL(String(input), SITE_BASE);
  } catch {
    throw new Error(`URL tidak valid: ${input}`);
  }

  if (!["www.riddastore.com", "riddastore.com"].includes(url.hostname.toLowerCase())) {
    throw new Error(`Host bukan riddastore.com: ${url.hostname}`);
  }
  if (url.protocol !== "https:") {
    throw new Error("URL harus menggunakan HTTPS.");
  }

  return url;
}

/**
 * Converts a supported RIDDASTORE listing URL into the equivalent public API query.
 * Informational pages are ignored because they are not product listings.
 */
export function parseListingUrl(input) {
  const url = normalizeInputUrl(input);

  if (url.pathname === "/account" || url.pathname === "/account/") {
    return null;
  }

  if (url.pathname.startsWith("/account/")) {
    const encodedSlug = url.pathname.slice("/account/".length).split("/")[0];
    if (!encodedSlug) return null;

    let slug;
    try {
      slug = decodeURIComponent(encodedSlug);
    } catch {
      throw new Error("Slug akun mengandung encoding URL yang tidak valid.");
    }
    return { directUrl: `${SITE_BASE}/account/${encodeURIComponent(slug)}` };
  }

  if (url.pathname === "/check-transaction" || url.pathname === "/account-problem") {
    return null;
  }

  if (url.pathname !== "/") {
    throw new Error(`Halaman tidak didukung: ${url.pathname}`);
  }

  const tab = url.searchParams.get("tab") === "popular" ? "popular" : "newest";
  const game = url.searchParams.get("game") || "all";
  if (!/^[a-z0-9-]+$/.test(game)) {
    throw new Error(`Slug game tidak valid: ${game}`);
  }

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

function extractAccountLinks(payload) {
  if (!payload || payload.rc !== "20000" || !Array.isArray(payload.data)) {
    throw new Error(payload?.message || "Respons API RIDDASTORE tidak valid.");
  }

  return payload.data
    .filter((account) => typeof account?.slug === "string" && account.slug.trim())
    .map((account) => `${SITE_BASE}/account/${encodeURIComponent(account.slug.trim())}`);
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      accept: "application/json",
      origin: SITE_BASE,
      referer: `${SITE_BASE}/`,
      "user-agent": "Mozilla/5.0 (compatible; RiddastoreLinkScraper/1.0)"
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`API RIDDASTORE HTTP ${response.status}. Coba lagi nanti; scraper tidak melewati pembatasan akses.`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error("Respons API RIDDASTORE bukan JSON valid.");
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Scrapes account URLs for one or more supported site pages.
 *
 * @param {string|string[]} urls Site URLs or paths. Defaults to all requested pages.
 * @param {{all?: boolean, limit?: number, delayMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {Promise<string[]>} Deduplicated account URLs only.
 */
export async function scrapeRiddastore(urls = TARGET_URLS, options = {}) {
  const {
    all = false,
    limit = DEFAULT_LIMIT,
    delayMs = DEFAULT_DELAY_MS,
    fetchImpl = fetch
  } = options;

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error(`--limit harus bilangan bulat antara 1 dan ${MAX_LIMIT}.`);
  }
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new Error("delayMs tidak boleh negatif.");
  }

  const inputs = Array.isArray(urls) ? urls : [urls];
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
  for (const query of queries.values()) {
    let page = 1;
    let totalPages = 1;

    while (page <= totalPages) {
      if (requestCount > 0) await wait(delayMs);
      const payload = await fetchJson(buildAccountApiUrl(query, page, limit), fetchImpl);
      requestCount += 1;
      for (const link of extractAccountLinks(payload)) links.add(link);

      const reportedTotal = Number(payload.pagination?.totalPages);
      if (all && Number.isFinite(reportedTotal) && reportedTotal >= 0) {
        totalPages = reportedTotal;
      }
      page += 1;
    }
  }

  return [...links];
}

function parseArgs(argv) {
  const options = { urls: [], all: false, limit: DEFAULT_LIMIT, text: false };
  let explicitUrl = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--all") {
      options.all = true;
    } else if (arg === "--text") {
      options.text = true;
    } else if (arg === "--url") {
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
    } else {
      throw new Error(`Opsi tidak dikenal: ${arg}`);
    }
  }

  if (!explicitUrl) options.urls = TARGET_URLS;
  return options;
}

function printHelp() {
  console.log(`
RIDDASTORE Scraper — hanya menampilkan tautan akun/produk; tidak mengambil gambar.

Usage:
  node riddastore.js [--url <URL>]... [--all] [--limit 8] [--text]

Options:
  --url <URL>   Batasi ke URL halaman RIDDASTORE tertentu (boleh diulang).
  --all         Ambil semua halaman API untuk setiap kombinasi tab/game.
  --limit <n>   Ukuran halaman API, 1-${MAX_LIMIT}; default ${DEFAULT_LIMIT}.
  --text        Cetak satu URL per baris (default: JSON array).

Tanpa --url, scraper memakai seluruh 16 URL bawaan. --all dapat menghasilkan
banyak permintaan, khususnya untuk kategori SOLD OUT. Permintaan dijalankan
berurutan dengan jeda; scraper tidak mencoba melewati pembatasan akses.

ESM:
  import { scrapeRiddastore } from './riddastore.js';
  const links = await scrapeRiddastore('https://www.riddastore.com/?tab=popular');
`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) {
      printHelp();
      return;
    }

    const links = await scrapeRiddastore(options.urls, options);
    if (options.text) {
      console.log(links.join("\n"));
    } else {
      console.log(JSON.stringify(links, null, 2));
    }
  } catch (error) {
    console.error(JSON.stringify({ error: error?.message || String(error) }, null, 2));
    process.exitCode = 1;
  }
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error(JSON.stringify({ error: error?.message || String(error) }, null, 2));
    process.exitCode = 1;
  });
}
