"""Бэкенд отдаёт только API: сайт — отдельный репозиторий flexpass-frontend и ходит сюда через API."""
import json

from app import settings


def test_root_is_api_only(api):
    r = api.get("/")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["health"] == "/api/health" and body["docs"] == "/docs"
    assert "text/html" not in r.headers["content-type"]


def test_old_site_address_is_gone(api):
    assert api.get("/flexpass-bishkek/").status_code == 404
    assert api.get("/flexpass-bishkek/index.html").status_code == 404


def test_model_files_come_from_data_folder(api):
    r = api.get("/api/model/metrics")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
    expected = json.loads((settings.DATA_DIR / "metrics.json").read_text(encoding="utf-8"))
    assert r.json() == expected
    assert 0 < r.json()["share_hours_err_lt_10pp"] <= 1
    for name in ("metrics_public", "test_week", "test_public", "month_estimate", "feature_importance"):
        assert api.get(f"/api/model/{name}").status_code == 200, name


def test_model_files_only_from_the_list(api):
    for name in ("gyms", "catalog", "revenue_weeks", "metrics.json", "nope"):
        r = api.get(f"/api/model/{name}")
        assert r.status_code == 404, name
        assert r.json()["error"] == "not_found"
    for path in ("/api/model/..%2Fbackend%2F.env", "/api/model/../../backend/.env", "/api/model/%2e%2e%2fgyms"):
        r = api.get(path)
        assert r.status_code == 404, path
        assert "DATABASE_URL" not in r.text


def _preflight(api, origin):
    return api.options("/api/health", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})


def test_cors_allows_local_site_and_tunnel(api):
    for origin in ("http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173",
                   "https://abc-def-ghi.trycloudflare.com"):
        r = _preflight(api, origin)
        assert r.status_code == 200, origin
        assert r.headers["access-control-allow-origin"] == origin


def test_cors_blocks_other_sites(api):
    for origin in ("https://evil.example.com", "https://aktilek-baibachaev.github.io",
                   "https://abc.trycloudflare.com.evil.com", "http://abc.trycloudflare.com"):
        r = _preflight(api, origin)
        assert "access-control-allow-origin" not in r.headers, origin
