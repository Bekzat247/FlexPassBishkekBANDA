"""Команды бэкенда FlexPass. Запуск из корня репозитория:

    python backend/manage.py init-db [--reset]     создать таблицы (--reset — удалить всё и создать заново)
    python backend/manage.py seed [--reset]        наполнить базу: залы, прогноз, карта, рынок, синтетическая история
    python backend/manage.py export-static [--out ПАПКА]  снимок данных для демо-режима сайта (без сервера) →
                                                   ../flexpass-frontend/public/data (или --out)
    python backend/manage.py demo-accounts         логины демо-аккаунтов (пароли — в backend/.secrets/demo_accounts.json)
    python backend/manage.py gyms [--pending]      залы, которые зарегистрировались сами (--pending — ждут проверки)
    python backend/manage.py approve-gym ID        одобрить зал: клиенты его увидят и смогут бронировать
    python backend/manage.py reject-gym ID         отклонить зал
    python backend/manage.py reset-password ЛОГИН  задать новый пароль аккаунту (телефон или email)
    python backend/manage.py refresh-model         обновить прогноз: погода → синтетика → обучение → в базу
    python backend/manage.py backup                резервная копия базы → runtime/backups/ (храним 7 последних)
    python backend/manage.py restore [ФАЙЛ]        вернуть базу из копии (без файла — список копий)
    python backend/manage.py serve [--port 8000]   запустить API на http://127.0.0.1:8000 (сайт — репозиторий flexpass-frontend)
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import db, ml, seed, settings, timeutil  # noqa: E402

# Файлы из data/, которые нужны сайту в демо-режиме (когда сервер выключен)
SNAPSHOT_FILES = ("gyms.json", "forecast.json", "catalog.json", "metrics.json", "metrics_public.json", "test_week.json",
                  "test_public.json", "month_estimate.json", "feature_importance.json", "revenue_weeks.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="FlexPass backend")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init-db")
    p.add_argument("--reset", action="store_true")
    p = sub.add_parser("seed")
    p.add_argument("--reset", action="store_true")
    p.add_argument("--no-history", action="store_true")
    sub.add_parser("demo-accounts")
    p = sub.add_parser("gyms")
    p.add_argument("--pending", action="store_true")
    p = sub.add_parser("approve-gym")
    p.add_argument("gym_id")
    p = sub.add_parser("reject-gym")
    p.add_argument("gym_id")
    p = sub.add_parser("reset-password")
    p.add_argument("login", help="телефон (+996…) или email")
    p = sub.add_parser("refresh-model")
    p.add_argument("--today")
    p = sub.add_parser("export-static")
    p.add_argument("--out", help="папка public/data сайта (по умолчанию ../flexpass-frontend/public/data)")
    sub.add_parser("backup")
    p = sub.add_parser("restore")
    p.add_argument("file", nargs="?", help="файл копии из runtime/backups/ (без имени — список копий)")
    p = sub.add_parser("serve")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    if args.cmd == "init-db":
        with db.transaction() as conn:
            db.create_schema(conn, reset=args.reset)
        print("Таблицы готовы.")
    elif args.cmd == "seed":
        with db.transaction() as conn:
            report = seed.seed(conn, timeutil.now(), reset=args.reset, history=not args.no_history)
        print(json.dumps(report, ensure_ascii=False, indent=1))
        print(f"Демо-аккаунты: python backend/manage.py demo-accounts (пароли — в {seed.demo_file()})")
    elif args.cmd == "demo-accounts":
        if not seed.demo_file().exists():
            sys.exit("Демо-аккаунтов ещё нет: сначала python backend/manage.py seed")
        for key, a in json.loads(seed.demo_file().read_text(encoding="utf-8")).items():
            print(f"{key:8} {a['login']}")
        print(f"Пароли — только в {seed.demo_file()} (не пересылайте их в чат и не коммитьте).")
    elif args.cmd == "gyms":
        from app import gym_owner
        with db.transaction() as conn:
            rows = gym_owner.list_gyms(conn, "pending" if args.pending else None)
        if not rows:
            print("Залов нет." if not args.pending else "Нет залов, которые ждут проверки.")
        for r in rows:
            owner = " ".join(x for x in (r["first_name"], r["last_name"]) if x) or "аккаунт удалён"
            doc = gym_owner.doc_path(r)
            print(f"{r['id']}  [{r['status']}]  {r['name']} — {r['address']} ({r['district']}, {r['type']}, "
                  f"{r['capacity']} чел., {r['price_min']}–{r['price_max']} сом)\n"
                  f"    владелец: {owner}, {r['phone'] or r['email'] or '—'}; "
                  f"организация: {r['org_name']}, ИНН {r['inn']}, лицензия: {r['license_no'] or '—'}\n"
                  f"    место в каталоге: {r['place_id'] or 'нет'}; документ: {doc or 'не загружен'}; "
                  f"заявка: {r['created_at']:%d.%m.%Y %H:%M}")
    elif args.cmd in ("approve-gym", "reject-gym"):
        from app import gym_owner
        status = "approved" if args.cmd == "approve-gym" else "rejected"
        with db.transaction() as conn:
            row = gym_owner.set_status(conn, args.gym_id, status)
        print(f"{row['id']} «{row['name']}»: {'одобрен — клиенты его видят' if status == 'approved' else 'отклонён'}.")
    elif args.cmd == "reset-password":
        import getpass
        from app import auth
        password = getpass.getpass("Новый пароль (не показывается): ")
        if password != getpass.getpass("Ещё раз: "):
            sys.exit("Пароли не совпали.")
        with db.transaction() as conn:
            channel, target = auth.normalize_login(args.login)
            user = auth.find_user(conn, channel, target, lock=True)
            if not user:
                sys.exit("Аккаунта с таким телефоном или email нет.")
            auth.password_rules(password)
            conn.execute("UPDATE users SET password_hash = %s, failed_logins = 0, locked_until = NULL WHERE id = %s",
                         (auth.hash_password(password), user["id"]))
            conn.execute("DELETE FROM sessions WHERE user_id = %s", (user["id"],))
        print("Пароль изменён, все входы этого аккаунта закрыты.")
    elif args.cmd == "refresh-model":
        ml.refresh_model(args.today)
        with db.transaction() as conn:
            print("прогноз:", ml.load_forecasts(conn), "строк; посещаемость:", ml.load_attendance(conn), "строк")
    elif args.cmd == "export-static":
        from app import services
        now = timeutil.now()
        out = {"source": "synthetic", "note": "Синтетическая история залов-примеров: не реальные клиенты и не реальные деньги.",
               "generated_at": now.isoformat(timespec="minutes"), "gyms": {}}
        with db.transaction() as conn:
            for g in conn.execute("SELECT id FROM gyms WHERE is_demo ORDER BY id").fetchall():
                weeks = [w for w in services.payout_history(conn, g["id"], now) if w["status"] == "paid"]
                out["gyms"][g["id"]] = [{k: w[k] for k in ("from", "to", "visits", "share", "is_synthetic")} for w in reversed(weeks)]
        path = settings.DATA_DIR / "revenue_weeks.json"
        path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{path}: {sum(len(w) for w in out['gyms'].values())} недель")
        # Снимок для демо-режима сайта (репозиторий flexpass-frontend): те же файлы, что отдаёт API
        import shutil
        target = Path(args.out) if args.out else settings.APP_DIR.parent / "flexpass-frontend" / "public" / "data"
        if not target.exists():
            print(f"Папки {target} нет — снимок для сайта не скопирован (укажите --out путь\\к\\flexpass-frontend\\public\\data).")
            return
        for name in SNAPSHOT_FILES:
            if (settings.DATA_DIR / name).exists():
                shutil.copy2(settings.DATA_DIR / name, target / name)
        print(f"Снимок для демо-сайта → {target}: {len(SNAPSHOT_FILES)} файлов")
    elif args.cmd == "backup":
        from app import backup
        path = backup.backup()
        print(f"Копия базы: {path} ({path.stat().st_size // 1024} КБ)")
    elif args.cmd == "restore":
        from app import backup
        if not args.file:
            files = backup.list_backups()
            print("\n".join(f"{f.name}  ({f.stat().st_size // 1024} КБ)" for f in files) or "Копий ещё нет.")
            return
        path = backup.restore(args.file)
        print(f"База восстановлена из {path.name}. Копия того, что было до этого, — в {settings.BACKUP_DIR}")
    elif args.cmd == "serve":
        import uvicorn
        print(f"FlexPass API: http://{args.host}:{args.port}  ·  check: /api/health  ·  documentation: /docs"
              "  ·  sait — rep flexpass-frontend (npm run dev)")
        uvicorn.run("app.main:app", host=args.host, port=args.port, app_dir=str(Path(__file__).resolve().parent))


if __name__ == "__main__":
    main()
