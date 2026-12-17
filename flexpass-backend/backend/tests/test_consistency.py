# Один зал — одни данные везде (шаг 35): название, категория, район, часы, вместимость, цены и места
# совпадают в gyms.json (демо-сайт), /api/site (клиент), кабинете зала (/api/admin/…/dashboard, /api/gym/me),
# /api/state (текущие настройки) и каталоге мест (/api/places).
import json

from app import db, settings

from conftest import gym_form, owner_headers, signup

FACTS = ("name", "district", "class", "type", "capacity", "open_hour", "close_hour", "is_demo", "lat", "lon")
PRICES = ("price_min", "price_max", "max_our_per_hour")


def site_gyms(api, headers=None) -> dict:
    return {g["id"]: g for g in api.get("/api/site", headers=headers or {}).json()["gyms"]}


def test_examples_same_in_demo_file_site_and_cabinet(api):
    demo = {g["id"]: g for g in json.loads((settings.DATA_DIR / "gyms.json").read_text(encoding="utf-8"))["gyms"]}
    site = site_gyms(api)
    examples = {gid for gid, g in site.items() if g["is_demo"]}
    assert examples == set(demo), "демо-сайт и сервер показывают разные залы-примеры"
    state = api.get("/api/state").json()["settings"]
    for gid in examples:
        dash = api.get(f"/api/admin/gyms/{gid}/dashboard").json()
        for key in FACTS:
            assert site[gid][key] == demo[gid][key] == dash["gym"][key], (gid, key)
        for key in PRICES:   # по умолчанию (до правок зала) цены и места одинаковые везде
            assert site[gid][key] == demo[gid][key] == dash["gym"][key], (gid, key)
        assert state[gid] == dash["settings"], gid


def test_owner_settings_show_up_everywhere(api):
    gid = "g1"
    h = owner_headers(api, gid)
    new = {"price_min": 250, "price_max": 450, "max_our_per_hour": 6, "closed_hours": [12]}
    try:
        assert api.put(f"/api/admin/gyms/{gid}/settings", json=new, headers=h).status_code == 200
        state = api.get("/api/state").json()["settings"][gid]
        dash = api.get(f"/api/admin/gyms/{gid}/dashboard").json()["settings"]
        mine = api.get("/api/gym/me", headers=h).json()["settings"]
        assert state == dash == mine == new
        # факты зала от его цен не зависят и остаются прежними
        assert api.get(f"/api/admin/gyms/{gid}/dashboard").json()["gym"]["name"] == site_gyms(api)[gid]["name"]
    finally:
        api.post(f"/api/admin/gyms/{gid}/settings/reset", headers=h)
    assert api.get("/api/state").json()["settings"][gid]["closed_hours"] == []


def test_connected_place_is_one_gym(api):
    places = json.loads((settings.DATA_DIR / "catalog.json").read_text(encoding="utf-8"))["places"]
    place = places[-1]
    g = signup(api, "gym", gym=gym_form(place_id=place["id"], name="Другое имя", capacity=25, open_hour=9, close_hour=21))
    mine = api.get("/api/gym/me", headers=g["headers"]).json()["gym"]
    with db.transaction() as conn:
        from app import gym_owner
        gym_owner.set_status(conn, mine["id"], "approved")
    gid = mine["id"]
    site = site_gyms(api)[gid]
    dash = api.get(f"/api/admin/gyms/{gid}/dashboard", headers=g["headers"]).json()["gym"]
    catalog = {p["id"]: p for p in api.get("/api/places").json()["places"]}[place["id"]]
    # название и место — из каталога (факты OSM), а не то, что ввели руками
    assert site["name"] == dash["name"] == mine["name"] == catalog["name"] == place["name"]
    assert (site["lat"], site["lon"]) == (dash["lat"], dash["lon"]) == (catalog["lat"], catalog["lon"])
    assert catalog["gym_id"] == gid and site["place_id"] == place["id"]
    for key in ("capacity", "open_hour", "close_hour", "district", "price_min", "price_max", "memberships"):
        assert site[key] == dash[key] == mine[key], key
    # «закрывается в 21:00» → в базе начало последнего часа (20), на экране снова «09:00–21:00»
    assert (site["capacity"], site["open_hour"], site["close_hour"]) == (25, 9, 20)
