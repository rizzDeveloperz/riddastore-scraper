import test from "node:test";
import assert from "node:assert/strict";
import { parseListingUrl, scrapeRiddastore } from "../riddastore.js";

test("parses popular and newest listing routes", () => {
  assert.deepEqual(parseListingUrl("/?tab=popular&game=mobile-legends"), {
    tab: "popular",
    game: "mobile-legends"
  });
  assert.deepEqual(parseListingUrl("/?game=ff-100-2jt"), {
    tab: "newest",
    game: "ff-100-2jt"
  });
});

test("skips informational pages and rejects other hosts", () => {
  assert.equal(parseListingUrl("/check-transaction"), null);
  assert.equal(parseListingUrl("/account-problem"), null);
  assert.equal(parseListingUrl("/account"), null);
  assert.equal(parseListingUrl("/account/"), null);
  assert.throws(() => parseListingUrl("https://example.com/"), /Host bukan/);
});

test("normalizes a direct account URL without duplicating the path", () => {
  assert.deepEqual(parseListingUrl("/account/rf01"), {
    directUrl: "https://www.riddastore.com/account/rf01"
  });
  assert.throws(() => parseListingUrl("/account/%"), /encoding URL/);
});

test("returns deduplicated product URLs and never returns image fields", async () => {
  const requested = [];
  const fetchImpl = async (url, init) => {
    requested.push({ url: new URL(url), init });
    return new Response(JSON.stringify({
      rc: "20000",
      data: [
        { slug: "akun-satu", images: ["https://cdn.example/image.webp"] },
        { slug: "akun-dua", images: [] }
      ],
      pagination: { totalPages: 1 }
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const links = await scrapeRiddastore([
    "https://www.riddastore.com/?tab=popular&game=rental-free-fire",
    "https://www.riddastore.com/?tab=popular&game=rental-free-fire",
    "https://www.riddastore.com/check-transaction"
  ], { fetchImpl, delayMs: 0 });

  assert.deepEqual(links, [
    "https://www.riddastore.com/account/akun-satu",
    "https://www.riddastore.com/account/akun-dua"
  ]);
  assert.equal(requested.length, 1);
  assert.equal(requested[0].url.searchParams.get("sort"), "accounts.views");
  assert.equal(requested[0].url.searchParams.get("filter"), "games.slug:rental-free-fire");
  assert.equal(requested[0].init.headers.origin, "https://www.riddastore.com");
});

test("follows pagination only when --all is requested", async () => {
  const pages = [];
  const fetchImpl = async (url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    pages.push(page);
    return new Response(JSON.stringify({
      rc: "20000",
      data: [{ slug: `akun-${page}` }],
      pagination: { totalPages: 2 }
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const links = await scrapeRiddastore("/?game=mobile-legends", {
    all: true,
    delayMs: 0,
    fetchImpl
  });
  assert.deepEqual(pages, [1, 2]);
  assert.equal(links.length, 2);
});
