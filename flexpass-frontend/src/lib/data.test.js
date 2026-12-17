import { describe, it, expect, vi, afterEach } from "vitest";

const mode = vi.hoisted(() => ({ server: false, demo: false, down: "https://api.example.test" }));

vi.mock("./store.js", () => ({
  get IS_SERVER() { return mode.server; },
  get IS_DEMO() { return mode.demo; },
  get SERVER_DOWN() { return mode.down; },
  start: vi.fn(),
  serverSite: vi.fn(),
}));

vi.mock("./api.js", () => ({
  api: vi.fn(),
  get SERVER_DOWN() { return mode.down; },
}));

import { loadPlaces, loadSiteData } from "./data.js";

afterEach(() => {
  mode.server = false;
  mode.demo = false;
  vi.unstubAllGlobals();
});

describe("источник данных", () => {
  it("не загружает локальные данные, если API недоступно и демо не выбрано", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(loadSiteData()).rejects.toThrow("https://api.example.test");
    await expect(loadPlaces()).rejects.toThrow("https://api.example.test");
    expect(fetch).not.toHaveBeenCalled();
  });
});
