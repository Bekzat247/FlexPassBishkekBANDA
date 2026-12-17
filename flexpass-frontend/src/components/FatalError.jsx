// Понятная ошибка вместо пустой страницы (нет связи, не загрузился JSON, не отвечает пилот).
import * as store from "../lib/store.js";
import { t, tr } from "../i18n/index.js";

const code = (kids) => <code>{kids}</code>;

export default function FatalError({ error }) {
  console.warn(error);
  return (
    <div className="card error-box">
      <b>{t("fatal.loadFailed")}</b><br />{error.message}<br />
      {store.IS_SERVER ? tr("fatal.server", { api: store.API_BASE }, { code })
        : store.IS_DEMO ? tr("fatal.dev", {}, { code })
          : tr("fatal.backendUnavailableHelp", { api: store.SERVER_DOWN || t("fatal.apiMissing") }, { code })}
    </div>
  );
}
