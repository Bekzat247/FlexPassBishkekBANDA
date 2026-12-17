// Три языка обязательны: каждый ключ есть в ru.json, ky.json и en.json, пустых текстов нет,
// подстановки {x} и теги <b> одинаковые, у форм слова по числу есть «other».
import { describe, it, expect } from "vitest";
import ru from "./ru.json";
import ky from "./ky.json";
import en from "./en.json";
import { t, tp, labels, setLang } from "./index.js";
import { ApiError } from "../lib/api.js";

// Формы слова по числу: объект только из категорий Intl.PluralRules, обязательно с «other»
const FORMS = ["zero", "one", "two", "few", "many", "other"];
const isPlural = (v) => v && typeof v === "object" && "other" in v && Object.keys(v).every((k) => FORMS.includes(k));

// Исходники сайта: каждый ключ t("…") / tp("…") / tr("…") должен быть в словаре
const SOURCES = import.meta.glob(["../**/*.js", "../**/*.jsx", "!../**/*.test.js"], { query: "?raw", import: "default", eager: true });

// Все тексты: { "pay.title": "…" }; формы слова — одним листом { "client.visits": { one, few, … } }
function leaves(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string" || isPlural(v)) out[key] = v;
    else if (v && typeof v === "object") leaves(v, key, out);
    else out[key] = v;
  }
  return out;
}
const texts = (v) => (typeof v === "string" ? [v] : Object.values(v));
const marks = (s) => [...s.matchAll(/\{\w+\}|<\/?\w+>/g)].map((m) => m[0]).sort().join(" ");

const dicts = { ru: leaves(ru), ky: leaves(ky), en: leaves(en) };

describe("словари", () => {
  it("одинаковые ключи во всех трёх языках", () => {
    const keys = Object.keys(dicts.ru).sort();
    expect(keys.length).toBeGreaterThan(50);
    expect(Object.keys(dicts.ky).sort()).toEqual(keys);
    expect(Object.keys(dicts.en).sort()).toEqual(keys);
  });

  it("пустых текстов нет", () => {
    for (const [lang, d] of Object.entries(dicts)) {
      for (const [key, v] of Object.entries(d)) {
        expect(typeof v === "string" || isPlural(v), `${lang}: ${key}`).toBe(true);
        for (const s of texts(v)) expect(typeof s === "string" && s.trim().length > 0, `${lang}: ${key}`).toBe(true);
      }
    }
  });

  it("подстановки и разметка совпадают с русским", () => {
    for (const [key, v] of Object.entries(dicts.ru)) {
      const want = marks(typeof v === "string" ? v : v.other);
      for (const lang of ["ky", "en"]) {
        const other = dicts[lang][key];
        expect(isPlural(other), `${lang}: ${key} — формы слова`).toBe(isPlural(v));
        for (const s of texts(other)) {
          // в формах слова {n} может быть не во всех вариантах — сверяем только набор без {n}
          const got = marks(s);
          if (isPlural(v)) expect(got.replace(/\{n\}\s?/g, "").trim(), `${lang}: ${key}`).toBe(want.replace(/\{n\}\s?/g, "").trim());
          else expect(got, `${lang}: ${key}`).toBe(want);
        }
      }
    }
  });
});

describe("код и словарь", () => {
  it("каждый ключ из кода есть в словаре", () => {
    const keys = new Set(Object.keys(dicts.ru));
    const missing = [];
    for (const [file, text] of Object.entries(SOURCES)) {
      for (const m of text.matchAll(/\bt[pr]?\(\s*"([a-zA-Z0-9_.]+)"/g)) {
        if (!keys.has(m[1]) && !Object.keys(dicts.ru).some((k) => k.startsWith(`${m[1]}.`))) missing.push(`${file}: ${m[1]}`);
      }
    }
    expect(Object.keys(SOURCES).length).toBeGreaterThan(40);
    expect(missing.filter((x) => !x.startsWith("./index.js"))).toEqual([]);
  });
});

describe("t, tp, labels", () => {
  it("подставляют значения и формы слова (по-русски)", () => {
    expect(t("unit.som", { n: "500" })).toBe("500 сом");
    expect(t("нет.такого.ключа")).toBe("нет.такого.ключа");
    expect(labels("class", ["standard"]).standard).toBe("Стандарт");
    expect(Object.keys(labels("goal", ["fit", "stress"]))).toEqual(["fit", "stress"]);
  });
  it("tp выбирает форму по числу", () => {
    const key = Object.keys(dicts.ru).find((k) => isPlural(dicts.ru[k]) && dicts.ru[k].few);
    if (!key) return;   // форм слова пока нет — нечего проверять
    expect(tp(key, 1)).not.toBe(tp(key, 5));
  });
});

describe("ошибки сервера", () => {
  const data = { ok: false, error: "code_wrong", message: "Неверный код. Осталось попыток: 3.", attempts_left: 3 };
  it("по-русски — точный текст сервера, на KY и EN — из словаря с числами", () => {
    try {
      expect(new ApiError(400, data).message).toBe(data.message);
      setLang("en");
      expect(new ApiError(400, data).message).toBe(t("err.code_wrong", data));
      expect(new ApiError(400, data).message).toContain("3");
      setLang("ky");
      expect(new ApiError(400, data).message).not.toBe(data.message);
      expect(new ApiError(400, { error: "nope_unknown" }).message).toBe(t("fatal.serverError", { status: 400 }));
    } finally {
      setLang("ru");
    }
  });
});
