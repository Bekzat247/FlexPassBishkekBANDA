"""Подключение к PostgreSQL (psycopg 3). Одно соединение на запрос: бэкенд работает на одном компьютере."""
from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from . import settings

SCHEMA = Path(__file__).with_name("schema.sql")


def connect(url: str | None = None) -> psycopg.Connection:
    return psycopg.connect(url or settings.DATABASE_URL, row_factory=dict_row)


@contextmanager
def transaction(url: str | None = None):
    """Всё внутри — одна транзакция: ошибка — откатываем целиком."""
    conn = connect(url)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_conn():
    """Зависимость FastAPI: соединение на время запроса, commit в конце, rollback при ошибке."""
    with transaction() as conn:
        yield conn


def create_schema(conn: psycopg.Connection, reset: bool = False) -> None:
    if reset:
        conn.execute("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;")
    conn.execute(SCHEMA.read_text(encoding="utf-8"))
