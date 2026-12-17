// Вместо действия в кабинете-примере («Пришёл», цены, «сейчас в зале»): управлять может только владелец зала.
import * as store from "../../lib/store.js";
import { t } from "../../i18n/index.js";

// text — свой призыв (уже переведённый); по умолчанию — «Зарегистрируйте свой зал, чтобы управлять им.»
export default function ManageCta({ text }) {
  const gymOwner = store.role() === "gym";
  return (
    <div className="manage-cta">
      <span className="small">{gymOwner ? t("admin.cta.ownerExample") : text || t("admin.cta.text")}</span>
      {!gymOwner && <button type="button" className="btn small" onClick={() => store.askLogin("gym", null, "gym")}>{t("admin.cta.register")}</button>}
    </div>
  );
}
