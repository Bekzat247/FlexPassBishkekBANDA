"""Резервная копия базы: копия → изменили данные → восстановили → данные как были. Старые копии сверх 7 удаляются."""
from app import backup, db
from conftest import TEST_DB


def _gym_name(gym_id: str) -> str:
    with db.transaction() as conn:
        return conn.execute("SELECT name FROM gyms WHERE id = %s", (gym_id,)).fetchone()["name"]


def test_backup_and_restore(seeded, tmp_path):
    before = _gym_name("g1")
    path = backup.backup(TEST_DB, folder=tmp_path)
    assert path.exists() and path.stat().st_size > 1000
    with db.transaction() as conn:
        conn.execute("UPDATE gyms SET name = 'испорчено' WHERE id = 'g1'")
    assert _gym_name("g1") == "испорчено"
    backup.restore(path.name, TEST_DB, folder=tmp_path)
    assert _gym_name("g1") == before
    assert any("before_restore" in p.name for p in backup.list_backups(tmp_path))


def test_keeps_only_last_copies(seeded, tmp_path):
    for i in range(9):
        (tmp_path / f"flexpass_2026-01-0{i + 1}_000000.dump").write_bytes(b"x")
    backup.backup(TEST_DB, folder=tmp_path, keep=7)
    files = backup.list_backups(tmp_path)
    assert len(files) == 7 and files[0].name.startswith("flexpass_2026-01-04")
