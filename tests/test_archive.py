"""Archive des collectes live (src/storage/archive.py) et replay historique sur une plage de dates."""
import asyncio
import json
from datetime import date, timedelta

import pytest

from src.schemas.events import (EntityRef, EventInfo, EventMeta, FinanceBlock, Location, MediaRef, NormalizedEvent,
                                PipelineRunRequest)
from src.service import InvalidRange
from src.storage import archive, db
from tests.conftest import media_event, weather_event

TOPO = "topology.yaml"


def article(eid, day, titre, source_id, etype="greve", node="port_rotterdam", name="Port of Rotterdam"):
    return NormalizedEvent(
        event=EventInfo(id=eid, type=etype, label=titre), date=day, location=Location(name=None),
        entities=[EntityRef(id=f"NODE:{node}", name=name, role="touché")],
        media=[MediaRef(titre=titre, date=f"{day}T08:00:00Z", source_id=source_id)],
        meta=EventMeta(agent="media", confidence=0.6, extractor="baseline"))


def compter(table):
    with db.connect() as con:
        archive._schema(con)
        return con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


def test_titre_normalise_ignore_source_accents_et_ponctuation():
    a = archive.titre_normalise("Grève des remorqueurs : les ports français menacés - Reuters")
    b = archive.titre_normalise("Greve des remorqueurs, les ports francais menaces")
    assert a == b


def test_meme_article_jamais_stocke_deux_fois():
    # collecte 1 : l'article arrive par Google News, numéroté evt_0001
    s1 = archive.store(TOPO, "2026-12-01", [article("evt_0001", "2026-12-01", "Tug strike threatens French ports - Reuters", "gnews:aaa")])
    # collecte 2 : le même article par un flux RSS (autre identifiant) et un autre article qui reprend le numéro evt_0001
    s2 = archive.store(TOPO, "2026-12-02", [
        article("evt_0003", "2026-12-01", "Tug strike threatens French ports", "rss:reuters:bbb"),
        article("evt_0001", "2026-12-02", "Typhoon hits Kaohsiung harbour", "gnews:ccc", etype="catastrophe"),
    ])
    # collecte 3 : exactement le même article que la collecte 1
    s3 = archive.store(TOPO, "2026-12-03", [article("evt_0007", "2026-12-01", "Tug strike threatens French ports - Reuters", "gnews:aaa")])
    assert s1["nouveaux"] == 1 and s2["nouveaux"] == 1 and s2["doublons"] == 1 and s3["nouveaux"] == 0
    assert compter("archive_events") == 2, "deux articles différents, malgré le numéro evt_0001 réutilisé"
    with db.connect() as con:
        row = con.execute("SELECT payload, n_collected, first_collected, last_collected FROM archive_events "
                          "WHERE type='greve'").fetchone()
    payload = json.loads(row[0])
    assert len(payload["media"]) == 1 and payload["event"]["id"].startswith("med_")
    assert row[1] == 3 and str(row[2]) == "2026-12-01" and str(row[3]) == "2026-12-03"


def test_article_de_plus_rejoint_l_evenement_existant():
    archive.store(TOPO, "2026-12-01", [article("evt_0001", "2026-12-01", "Port of Rotterdam dockworkers strike", "gnews:1")])
    ev = article("evt_0002", "2026-12-01", "Port of Rotterdam dockworkers strike", "gnews:1")
    ev.media.append(MediaRef(titre="Rotterdam : les dockers en grève", date="2026-12-01T10:00:00Z", source_id="rss:lemonde:2"))
    stats = archive.store(TOPO, "2026-12-02", [ev])
    assert stats == {"nouveaux": 0, "fusionnes": 1, "doublons": 1}
    rows = archive.load_range(TOPO, date(2026, 12, 1), date(2026, 12, 1))
    assert len(rows) == 1 and len(rows[0]["event"].media) == 2


def test_prevision_meteo_la_plus_recente_au_replay():
    archive.store(TOPO, "2026-12-04", [weather_event("wx_a", "2026-12-04", "port_rotterdam", "Port of Rotterdam", gust=120)])
    archive.store(TOPO, "2026-12-04", [weather_event("wx_b", "2026-12-04", "port_rotterdam", "Port of Rotterdam", gust=125)])
    assert compter("archive_events") == 2           # identifiants de source différents dans le gabarit de test
    meme = weather_event("wx_a", "2026-12-04", "port_rotterdam", "Port of Rotterdam", gust=150)
    archive.store(TOPO, "2026-12-04", [meme])        # même prévision recollectée le même jour : remplacée
    assert compter("archive_events") == 2
    rows = archive.load_range(TOPO, date(2026, 12, 4), date(2026, 12, 4))
    gusts = sorted(r["event"].weather.gust_max_kmh for r in rows)
    assert gusts == [125, 150]


def test_fenetre_de_sept_jours_et_finance_persistante():
    sanction = NormalizedEvent(
        event=EventInfo(id="fin_sanction_x_2024-12-02", type="sanction", label="sanction"), date="2024-12-02",
        location=Location(name="CN"), entities=[EntityRef(id="NODE:sup_chip_tw", name="Formoz", role="touché")],
        finance=FinanceBlock(instrument="sanction_x", name="Sanctions", date="2026-12-04", provider="csl", source_id="csl:1",
                             kind="sanction"),
        meta=EventMeta(agent="finance", confidence=0.9, extractor="regles"))
    archive.store(TOPO, "2026-12-04", [article("evt_1", "2026-11-20", "Old strike at Rotterdam port", "g:old"),
                                       article("evt_2", "2026-12-01", "New strike at Rotterdam port", "g:new"), sanction])
    rows = archive.load_range(TOPO, date(2026, 11, 20), date(2026, 12, 4))
    le_4 = {e.event.label for e in archive.visible_on(rows, date(2026, 12, 4))}
    le_21 = {e.event.label for e in archive.visible_on(rows, date(2026, 11, 21))}
    assert le_4 == {"New strike at Rotterdam port", "sanction"}
    assert le_21 == {"Old strike at Rotterdam port", "sanction"}


def test_replay_historique_sur_une_plage(service):
    jours = [(date(2026, 11, 23) + timedelta(days=k)).isoformat() for k in range(12)]
    archive.store(TOPO, jours[3], [article("evt_1", jours[3], "Strike paralyses Port of Rotterdam", "g:1")])
    archive.store(TOPO, jours[8], [weather_event("wx_1", jours[8], "port_kaohsiung", "Port of Kaohsiung")])
    res = asyncio.run(service.run_pipeline(PipelineRunRequest(mode="replay", range_start=jours[0], range_end=jours[-1], day=10)))
    assert res.mode == "replay" and res.scenario is None and not res.fictional
    assert res.range_start == jours[0] and res.range_end == jours[-1] and res.days_total == 12 and res.day == 10
    assert res.as_of == jours[9] and len(res.timeline) == 10
    index = [p.global_risk_index for p in res.timeline]
    assert index[0] == 0 and index[3] > 0, "la grève compte à partir de sa date de parution"
    assert index[8] > index[7], "la tempête s'ajoute le jour de la prévision"
    assert res.n_events == 2 and service.engine.mode == "replay:historique"


def test_replay_historique_plage_invalide(service):
    for debut, fin in (("2026-12-04", "2026-11-23"), ("2026-01-01", "2026-12-01")):
        with pytest.raises(InvalidRange):
            asyncio.run(service.run_pipeline(PipelineRunRequest(mode="replay", range_start=debut, range_end=fin)))


def test_collecte_live_archivee(service, monkeypatch):
    """Une analyse en direct alimente l'archive ; la relancer n'ajoute pas de doublon."""
    from src.agents.finance_agent import FinanceAgent
    from src.agents.media_agent import MediaAgent
    from src.agents.weather_agent import WeatherAgent

    async def tempete(self, report=None, **k):
        report["open_meteo"] = {"status": "ok"}
        return [{"node_id": "port_rotterdam", "date": date.today().isoformat(), "issued": date.today().isoformat(),
                 "gust_max_kmh": 150, "wind_max_kmh": 100, "precip_mm": 80,
                 "source_id": f"openmeteo:port_rotterdam:{date.today().isoformat()}"}]

    async def panne(self, report=None, **k):
        report[self.name] = {"status": "failed"}
        return []
    monkeypatch.setattr(WeatherAgent, "collect_live", tempete)
    monkeypatch.setattr(MediaAgent, "collect_live", panne)
    monkeypatch.setattr(FinanceAgent, "collect_live", panne)
    for _ in range(2):
        asyncio.run(service.run_pipeline(PipelineRunRequest(mode="live")))
    assert compter("archive_events") == 1
    b = archive.bounds(TOPO)
    assert b["ready"] and b["n_events"] == 1 and b["last"] == date.today().isoformat()
