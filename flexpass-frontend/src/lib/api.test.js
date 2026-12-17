// Где API: порядок адресов, ?api=off / ?api=auto, туннель и телефон, ошибка вместо демо-fallback.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const LOCAL = "http://127.0.0.1:8000";
const TUNNEL = "https://old-name-here.trycloudflare.com";

// Браузер для теста: адрес страницы и localStorage (fp_api_url)
function browser(href, stored = null) {
  const store = new Map(stored ? [["fp_api_url", stored]] : []);
  vi.stubGlobal("localStorage", {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  });
  const url = new URL(href);
  vi.stubGlobal("location", { href, search: url.search, hostname: url.hostname });
  return store;
}
// Модуль заново: у него своё состояние (API_BASE, IS_SERVER, SERVER_DOWN)
const fresh = async () => {
  vi.resetModules();
  return import("./api.js");
};
// fetch: какие адреса отвечают на /api/health
function answering(...ok) {
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const base = url.replace(/\/api\/health$/, "");
    if (!ok.includes(base)) throw new TypeError("Failed to fetch");
    return { ok: true, json: async () => ({ ok: true }) };
  }));
}

beforeEach(() => vi.stubEnv("VITE_API_URL", ""));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("где API", () => {
  it("по умолчанию — бэкенд на этом компьютере", async () => {
    browser("http://localhost:5173/#/");
    expect((await fresh()).candidates().list).toEqual([LOCAL]);
  });

  it("VITE_API_URL главнее адреса по умолчанию; off — только демо", async () => {
    browser("http://localhost:5173/");
    vi.stubEnv("VITE_API_URL", "https://abc.trycloudflare.com/");
    expect((await fresh()).candidates().list).toEqual(["https://abc.trycloudflare.com"]);
    vi.stubEnv("VITE_API_URL", "off");
    expect((await fresh()).candidates()).toMatchObject({ off: true, list: [] });

    browser(`http://localhost:5173/?api=${TUNNEL}`);
    expect((await fresh()).candidates().list).toEqual([TUNNEL]);
  });

  it("?api= запоминается и идёт первым; ?api=off — демо; ?api=auto — забыть", async () => {
    const store = browser(`http://localhost:5173/?api=${TUNNEL}#/gym/g1`);
    expect((await fresh()).candidates().list).toEqual([TUNNEL, LOCAL]);
    expect(store.get("fp_api_url")).toBe(TUNNEL);
    browser("http://localhost:5173/?api=off");
    expect((await fresh()).candidates().off).toBe(true);
    const s2 = browser("http://localhost:5173/?api=auto", TUNNEL);
    expect((await fresh()).candidates().list).toEqual([LOCAL]);
    expect(s2.has("fp_api_url")).toBe(false);
  });

  it("сайт открыт через туннель (телефон) — 127.0.0.1 не проверяем", async () => {
    browser("https://site-name.trycloudflare.com/#/");
    expect((await fresh()).candidates().list).toEqual([]);
    browser(`https://site-name.trycloudflare.com/?api=${TUNNEL}`);
    expect((await fresh()).candidates().list).toEqual([TUNNEL]);
  });
});

describe("checkServer", () => {
  it("сервер ответил — серверный режим", async () => {
    browser("http://localhost:5173/");
    answering(LOCAL);
    const api = await fresh();
    await api.checkServer();
    expect([api.IS_SERVER, api.IS_DEMO, api.API_BASE, api.SERVER_DOWN]).toEqual([true, false, LOCAL, ""]);
  });

  it("запомненный туннель умер, а этот компьютер отвечает — берём его и забываем туннель", async () => {
    const store = browser("http://localhost:5173/", TUNNEL);
    answering(LOCAL);
    const api = await fresh();
    await api.checkServer();
    expect([api.IS_SERVER, api.API_BASE]).toEqual([true, LOCAL]);
    expect(store.has("fp_api_url")).toBe(false);
  });

  it("никто не ответил — серверный режим без данных и адрес для ошибки", async () => {
    browser("http://localhost:5173/", TUNNEL);
    answering();
    const api = await fresh();
    await api.checkServer();
    expect([api.IS_SERVER, api.IS_DEMO, api.API_BASE, api.SERVER_DOWN]).toEqual([false, false, "", TUNNEL]);
  });

  it("только api=off включает демо-режим", async () => {
    browser("http://localhost:5173/?api=off");
    const api = await fresh();
    await api.checkServer();
    expect([api.IS_SERVER, api.IS_DEMO, api.SERVER_DOWN]).toEqual([false, true, ""]);
  });

  it("VITE_API_URL=off включает демо-режим", async () => {
    browser("http://localhost:5173/");
    vi.stubEnv("VITE_API_URL", "off");
    const api = await fresh();
    await api.checkServer();
    expect([api.IS_SERVER, api.IS_DEMO, api.SERVER_DOWN]).toEqual([false, true, ""]);
  });
});
