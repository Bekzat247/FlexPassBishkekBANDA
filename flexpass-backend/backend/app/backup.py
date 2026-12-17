"""Резервная копия базы: pg_dump → runtime/backups/ (храним 7 последних), восстановление — pg_restore.

Пароль базы не попадает в командную строку и в лог: передаём его pg_dump через переменную PGPASSWORD.
Файл копии пишем через Python (stdout), поэтому русские буквы в пути не мешают программам PostgreSQL.
"""
import os
import subprocess
from datetime import datetime
from pathlib import Path

from psycopg.conninfo import conninfo_to_dict

from . import settings


def _tool(name: str) -> str:
    """pg_dump.exe / pg_restore.exe из runtime (их ставит setup.ps1), иначе — из PATH."""
    path = settings.RUNTIME_DIR / "pgsql" / "bin" / f"{name}.exe"
    return str(path) if path.exists() else name


def _connection(url: str) -> tuple[list[str], str, dict]:
    d = conninfo_to_dict(url)
    env = dict(os.environ)
    if d.get("password"):
        env["PGPASSWORD"] = d["password"]
    args = ["-h", d.get("host") or "127.0.0.1", "-p", str(d.get("port") or 5432), "-U", d.get("user") or "flexpass"]
    return args, d.get("dbname") or "flexpass", env


def _run(cmd: list[str], env: dict, stdin=None, stdout=None) -> None:
    r = subprocess.run(cmd, env=env, stdin=stdin, stdout=stdout, stderr=subprocess.PIPE)
    if r.returncode:
        raise RuntimeError(f"{Path(cmd[0]).name}: {r.stderr.decode('utf-8', 'replace').strip()}")


def backup(url: str | None = None, folder: Path | None = None, keep: int | None = None, tag: str = "") -> Path:
    """Сделать копию базы. Возвращает путь к файлу. Старые копии сверх keep удаляет."""
    folder = folder or settings.BACKUP_DIR
    keep = keep or settings.BACKUP_KEEP
    folder.mkdir(parents=True, exist_ok=True)
    args, dbname, env = _connection(url or settings.DATABASE_URL)
    path = folder / f"flexpass_{datetime.now():%Y-%m-%d_%H%M%S}{tag}.dump"
    part = path.with_suffix(".part")
    try:
        with open(part, "wb") as out:
            _run([_tool("pg_dump"), *args, "--format=custom", "--no-owner", "-d", dbname], env, stdout=out)
        part.replace(path)
    finally:
        part.unlink(missing_ok=True)
    for old in sorted(folder.glob("flexpass_*.dump"))[:-keep]:
        old.unlink()
    return path


def resolve(file: str, folder: Path | None = None) -> Path:
    """Файл копии: полный путь или просто имя файла из runtime/backups/."""
    path = Path(file)
    if not path.exists():
        path = (folder or settings.BACKUP_DIR) / file
    if not path.exists():
        raise FileNotFoundError(f"Нет такой копии: {file}")
    return path


def restore(file: str, url: str | None = None, folder: Path | None = None) -> Path:
    """Вернуть базу из копии. Перед этим сохраняем текущее состояние (на случай ошибки)."""
    path = resolve(file, folder)
    backup(url, folder, tag="_before_restore")
    args, dbname, env = _connection(url or settings.DATABASE_URL)
    with open(path, "rb") as f:
        _run([_tool("pg_restore"), *args, "--clean", "--if-exists", "--no-owner", "-d", dbname], env, stdin=f)
    return path


def list_backups(folder: Path | None = None) -> list[Path]:
    return sorted((folder or settings.BACKUP_DIR).glob("flexpass_*.dump"))
