"""Пополнение баланса через платёжного провайдера (шаг 31).

Как в настоящих сервисах: клиент выбирает сумму (или пакет-тариф с бонусом) и способ, мы создаём платёж
«создан» и отправляем клиента на страницу провайдера. Баланс растёт ТОЛЬКО когда провайдер сообщил
«оплачен» (у банка это вебхук). Повторное «оплачен» ничего не добавляет.

Номер карты, срок и CVV наш сервер никогда не получает и не хранит: карту вводят только на странице банка.

Провайдер — адаптер (класс с методами create и parse_webhook). Сейчас есть только TestProvider: банк
не подключён, деньги не списываются, «страница провайдера» — наша заглушка #/pay/<id> с кнопками
«Оплатить» / «Отмена». Настоящий банк КР — ещё один класс рядом (README, «Что дальше»).
"""
import uuid
from datetime import datetime

from . import pricing as P
from .services import ApiError

TOP_UP_MIN, TOP_UP_MAX = 100, 50_000          # сом за один платёж
METHODS = ("card", "wallet")                   # банковская карта (Элкарт, Visa, Mastercard) или электронный кошелёк
STATUSES = ("created", "paid", "cancelled", "error")


class PaymentProvider:
    """Что должен уметь провайдер. Настоящий банк: create — запрос в банк (сумма, номер заказа, адрес возврата)
    и ссылка на его страницу оплаты; parse_webhook — проверить подпись банка и вернуть (id платежа, статус)."""
    name = "base"

    def create(self, payment: dict) -> str:
        raise NotImplementedError

    def parse_webhook(self, headers: dict, body: dict) -> tuple[str, str]:
        raise NotImplementedError


class TestProvider(PaymentProvider):
    """Тестовый режим: банк не подключён, деньги не списываются. Страница «провайдера» — #/pay/<id> на нашем сайте."""
    name = "test"

    def create(self, payment: dict) -> str:
        return f"#/pay/{payment['id']}"

    def parse_webhook(self, headers: dict, body: dict) -> tuple[str, str]:
        raise ApiError(404, "no_webhook", "У тестового режима нет вебхука: оплату подтверждают на тестовой странице.")


PROVIDERS = {"test": TestProvider()}
PROVIDER = PROVIDERS["test"]


def payment_out(r: dict) -> dict:
    return {"id": str(r["id"]), "number": f"FP-{r['no']:06d}", "amount": r["amount"], "bonus": r["bonus"],
            "credit": r["amount"] + r["bonus"], "tariff": r["tariff"], "method": r["method"], "status": r["status"],
            "provider": r["provider"], "created_at": r["created_at"].isoformat(),
            "paid_at": r["paid_at"].isoformat() if r["paid_at"] else None}


def create(conn, client: dict, body: dict, now: datetime) -> dict:
    """Новый платёж «создан». Пакет (тариф): сумма — его цена, бонус — его процент. Иначе — своя сумма без бонуса."""
    body = body if isinstance(body, dict) else {}
    method = body.get("method")
    if method not in METHODS:
        raise ApiError(400, "bad_method", "Способ оплаты: банковская карта или электронный кошелёк.")
    tariff = body.get("tariff") or None
    if tariff:
        t = P.TARIFFS.get(tariff)
        if not t or not t["pay"]:
            raise ApiError(400, "bad_tariff", "Такого пакета нет.")
        amount, bonus = t["pay"], P.js_round(t["pay"] * t["bonus"])
    else:
        amount = body.get("amount")
        if not isinstance(amount, int) or isinstance(amount, bool) or not TOP_UP_MIN <= amount <= TOP_UP_MAX:
            raise ApiError(400, "bad_amount", f"Сумма — целое число от {TOP_UP_MIN} до {TOP_UP_MAX:,} сом.".replace(",", " "),
                           min=TOP_UP_MIN, max=TOP_UP_MAX)
        bonus = 0
    row = conn.execute(
        """INSERT INTO payments (id, client_id, amount, bonus, tariff, method, status, provider, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, 'created', %s, %s) RETURNING *""",
        (uuid.uuid4(), client["id"], amount, bonus, tariff, method, PROVIDER.name, now)).fetchone()
    out = payment_out(row)
    out["pay_url"] = PROVIDER.create(out)
    return out


def _own(conn, client: dict, payment_id: str, lock: bool = False) -> dict:
    """Платёж этого клиента. Чужой или несуществующий — 404 (не говорим, что такой есть)."""
    try:
        pid = uuid.UUID(str(payment_id))
    except ValueError:
        raise ApiError(404, "no_payment", "Такого платежа нет.") from None
    row = conn.execute("SELECT * FROM payments WHERE id = %s AND client_id = %s" + (" FOR UPDATE" if lock else ""),
                       (pid, client["id"])).fetchone()
    if not row:
        raise ApiError(404, "no_payment", "Такого платежа нет.")
    return row


def get(conn, client: dict, payment_id: str) -> dict:
    return payment_out(_own(conn, client, payment_id))


def settle(conn, row: dict, status: str, now: datetime) -> dict:
    """Итог от провайдера (у банка — вебхук). Только из «создан»: «оплачен» → баланс += сумма + бонус
    (пакет — ещё и тариф), «отменён» / «ошибка» → баланс не меняется. Повтор того же итога — ничего не делает."""
    if status not in ("paid", "cancelled", "error"):
        raise ApiError(400, "bad_status", "Итог платежа: оплачен, отменён или ошибка.")
    if row["status"] == status:
        return payment_out(row)                                  # повторный вебхук — второй раз не пополняем
    if row["status"] != "created":
        raise ApiError(409, "payment_final", "Этот платёж уже завершён.")
    row = conn.execute(
        """UPDATE payments SET status = %s, paid_at = %s, finished_at = %s
           WHERE id = %s AND status = 'created' RETURNING *""",
        (status, now if status == "paid" else None, now, row["id"])).fetchone()
    if row and status == "paid":
        credit = row["amount"] + row["bonus"]
        conn.execute("UPDATE users SET balance = balance + %s" + (", tariff = %s" if row["tariff"] else "") + " WHERE id = %s",
                     (credit, row["tariff"], row["client_id"]) if row["tariff"] else (credit, row["client_id"]))
        conn.execute("INSERT INTO balance_tx (client_id, amount, kind, payment_id, created_at) VALUES (%s, %s, 'topup', %s, %s)",
                     (row["client_id"], credit, row["id"], now))
    return payment_out(row)


def test_confirm(conn, client: dict, payment_id: str, result, now: datetime) -> dict:
    """Кнопки «Оплатить» / «Отмена» на тестовой странице провайдера. Только свой платёж и только тестовый."""
    row = _own(conn, client, payment_id, lock=True)
    if row["provider"] != "test":
        raise ApiError(403, "not_test", "Этот платёж подтверждает банк, а не страница.")
    return settle(conn, row, {"pay": "paid", "cancel": "cancelled"}.get(result, ""), now)


def history(conn, client: dict) -> list[dict]:
    """Чеки пополнений клиента — новые сверху."""
    rows = conn.execute("SELECT * FROM payments WHERE client_id = %s ORDER BY created_at DESC, no DESC LIMIT 100",
                        (client["id"],)).fetchall()
    return [payment_out(r) for r in rows]
