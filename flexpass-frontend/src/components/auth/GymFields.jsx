// Данные зала — одна форма для регистрации зала и для «Настроек» владельца.
//   value — { place_id, category, name, address, district, capacity, open_hour, close_hour,
//             price_min, price_max, memberships: [{ name, price, kind, amount }], legal: { org_name, inn, license_no } }
//   onChange(новое value); withPrices / withLegal — показывать ли эти блоки.
// Проверяет сервер (backend/app/gym_owner.py) — его текст ошибки форма показывает как есть.
import { useMemo, useState } from "react";
import { DISTRICTS, districtName, CATEGORIES } from "../../lib/config.js";
import { t } from "../../i18n/index.js";
import { useLoad } from "../../hooks/useSiteData.js";
import { loadPlaces } from "../../lib/data.js";

export const EMPTY_GYM = {
  place_id: null, category: "fitness", name: "", address: "", district: "", capacity: 30, open_hour: 7, close_hour: 22,
  price_min: 200, price_max: 400, memberships: [], legal: { org_name: "", inn: "", license_no: "" },
};

const OPEN = Array.from({ length: 16 }, (_, i) => 7 + i);   // 07…22
const CLOSE = Array.from({ length: 16 }, (_, i) => 8 + i);  // 08…23
const hhmm = (h) => `${String(h).padStart(2, "0")}:00`;

// Поиск места в каталоге (тот же, что на карте) по названию. Уже подключённые места не предлагаем.
function PlacePicker({ value, onPick }) {
  const loaded = useLoad("places", loadPlaces);
  const places = loaded.data ? loaded.data.places : loaded.error ? [] : null;
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!places || q.length < 2) return [];
    return places.filter((p) => !p.gym_id && p.name.toLowerCase().includes(q)).slice(0, 8);
  }, [places, query]);
  const chosen = places?.find((p) => p.id === value);

  if (chosen) {
    return (
      <div className="picked-place">
        <div><b>{chosen.name}</b><div className="muted small">{chosen.address || t("auth.place.noOsmAddress")}</div></div>
        <button type="button" className="btn ghost small" onClick={() => onPick(null)}>{t("auth.place.notListed")}</button>
      </div>
    );
  }
  return (
    <div>
      <label>{t("auth.place.search")}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("auth.place.searchHint")} autoComplete="off" />
      </label>
      {found.length > 0 && (
        <div className="place-results">
          {found.map((p) => (
            <button type="button" key={p.id} className="place-result" onClick={() => onPick(p)}>
              <b>{p.name}</b><span className="muted small">{CATEGORIES[p.category]} · {p.address || t("auth.place.noAddress")}</span>
            </button>
          ))}
        </div>
      )}
      {query.trim().length >= 2 && places && !found.length && <p className="muted small">{t("auth.place.notFound")}</p>}
      <p className="muted small">{t("auth.place.source")}</p>
    </div>
  );
}

export default function GymFields({ value, onChange, withPrices = true, withLegal = true, lockPlace = false }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const setLegal = (patch) => onChange({ ...value, legal: { ...value.legal, ...patch } });
  const [manual, setManual] = useState(!value.place_id && Boolean(value.name));
  const setMembership = (i, patch) => set({ memberships: value.memberships.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const num = (e) => (e.target.value === "" ? "" : Number(e.target.value));

  return (
    <div className="settings">
      <fieldset>
        <legend>{t("auth.gymForm.place")}</legend>
        {lockPlace ? (
          <p className="small"><b>{value.name}</b> · {value.address}<br /><span className="muted">{t("auth.gymForm.fromCatalog")}</span></p>
        ) : (
          <>
            {!manual && <PlacePicker value={value.place_id} onPick={(p) => set(p ? { place_id: p.id, name: p.name, address: p.address || "", category: p.category } : { place_id: null })} />}
            <label className="check">
              <input type="checkbox" checked={manual} onChange={(e) => { setManual(e.target.checked); if (e.target.checked) set({ place_id: null }); }} />
              {t("auth.gymForm.notListed")}
            </label>
            {manual && (
              <>
                <label>{t("auth.gymForm.name")}<input value={value.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} /></label>
                <label>{t("auth.gymForm.address")}<input value={value.address} onChange={(e) => set({ address: e.target.value })} maxLength={200} placeholder={t("auth.gymForm.addressHint")} /></label>
                <label>{t("auth.gymForm.category")}
                  <select value={value.category} onChange={(e) => set({ category: e.target.value })}>
                    {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              </>
            )}
          </>
        )}
        <label>{t("auth.field.district")}
          <select value={value.district} onChange={(e) => set({ district: e.target.value })}>
            <option value="">{t("auth.gymForm.choose")}</option>
            {DISTRICTS.map((d) => <option key={d} value={d}>{districtName(d)}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>{t("auth.gymForm.capacityHours")}</legend>
        <label>{t("auth.gymForm.capacity")}
          <input type="number" min="1" inputMode="numeric" value={value.capacity} onChange={(e) => set({ capacity: num(e) })} />
        </label>
        <div className="price-fields">
          <label>{t("auth.gymForm.opens")}
            <select value={value.open_hour} onChange={(e) => set({ open_hour: Number(e.target.value) })}>
              {OPEN.map((h) => <option key={h} value={h}>{hhmm(h)}</option>)}
            </select>
          </label>
          <label>{t("auth.gymForm.closes")}
            <select value={value.close_hour} onChange={(e) => set({ close_hour: Number(e.target.value) })}>
              {CLOSE.map((h) => <option key={h} value={h}>{hhmm(h)}</option>)}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("auth.gymForm.memberships")}</legend>
        <p className="muted small">{t("auth.gymForm.membershipsHint")}</p>
        {value.memberships.map((m, i) => (
          <div className="membership-row" key={i}>
            <label>{t("auth.gymForm.mName")}<input value={m.name} onChange={(e) => setMembership(i, { name: e.target.value })} placeholder={t("auth.gymForm.mNameHint")} /></label>
            <label>{t("auth.gymForm.mPrice")}<input type="number" min="1" inputMode="numeric" value={m.price} onChange={(e) => setMembership(i, { price: num(e) })} /></label>
            <label>{t("auth.gymForm.mTerm")}
              <span className="row">
                <input type="number" min="1" inputMode="numeric" value={m.amount} onChange={(e) => setMembership(i, { amount: num(e) })} />
                <select value={m.kind} onChange={(e) => setMembership(i, { kind: e.target.value })}>
                  <option value="days">{t("auth.gymForm.days")}</option><option value="visits">{t("auth.gymForm.visits")}</option>
                </select>
              </span>
            </label>
            <button type="button" className="btn ghost small" aria-label={t("auth.gymForm.removeAria")}
              onClick={() => set({ memberships: value.memberships.filter((_, j) => j !== i) })}>{t("auth.gymForm.remove")}</button>
          </div>
        ))}
        {value.memberships.length < 10 && (
          <button type="button" className="btn ghost small"
            onClick={() => set({ memberships: [...value.memberships, { name: "", price: "", kind: "days", amount: 30 }] })}>
            {t("auth.gymForm.add")}
          </button>
        )}
      </fieldset>

      {withPrices && (
        <fieldset>
          <legend>{t("auth.gymForm.priceTitle")}</legend>
          <p className="muted small">{t("auth.gymForm.priceHint")}</p>
          <div className="price-fields">
            <label>{t("auth.gymForm.priceMin")}<input type="number" min="50" step="10" inputMode="numeric" value={value.price_min} onChange={(e) => set({ price_min: num(e) })} /></label>
            <label>{t("auth.gymForm.priceMax")}<input type="number" min="50" step="10" inputMode="numeric" value={value.price_max} onChange={(e) => set({ price_max: num(e) })} /></label>
          </div>
        </fieldset>
      )}

      {withLegal && (
        <fieldset>
          <legend>{t("auth.gymForm.legal")}</legend>
          <p className="muted small">{t("auth.gymForm.legalHint")}</p>
          <label>{t("auth.gymForm.org")}<input value={value.legal.org_name} onChange={(e) => setLegal({ org_name: e.target.value })} maxLength={120} placeholder={t("auth.gymForm.orgHint")} /></label>
          <label>{t("auth.gymForm.inn")}<input value={value.legal.inn} onChange={(e) => setLegal({ inn: e.target.value })} inputMode="numeric" maxLength={14} /></label>
          <label>{t("auth.gymForm.license")}
            <input value={value.legal.license_no || ""} onChange={(e) => setLegal({ license_no: e.target.value })} maxLength={60} />
          </label>
        </fieldset>
      )}
    </div>
  );
}
