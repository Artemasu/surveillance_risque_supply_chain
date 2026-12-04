"""Édition des chaînes depuis l'interface : normalisation (src/chaines.py) et routes /chaines (copie isolée de data/)."""
import shutil
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from src.api.main import create_app
from src.chaines import normaliser
from src.service import SupplyChainService

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def donnees(tmp_path):
    """Copie de data/ (chaîne par défaut, une chaîne de secteur, scénarios) : les tests n'écrivent jamais dans data/."""
    d = tmp_path / "data"
    (d / "topologies").mkdir(parents=True)
    shutil.copy(ROOT / "data" / "topology.yaml", d / "topology.yaml")
    shutil.copy(ROOT / "data" / "topologies" / "pharma_helvia.yaml", d / "topologies" / "pharma_helvia.yaml")
    shutil.copytree(ROOT / "data" / "replay_scenarios", d / "replay_scenarios")
    return d


@pytest.fixture
def client(donnees):
    svc = SupplyChainService(topology_path=donnees / "topology.yaml", scenario_dir=donnees / "replay_scenarios")
    return TestClient(create_app(svc))


def chaine_simple():
    return {"meta": {"company": "Garage Martin"}, "nodes": [
        {"name": "Acier", "type": "matiere_premiere"},
        {"name": "Forges du Nord", "type": "fournisseur", "place": "Lille", "country": "France", "lat": 50.63, "lon": 3.06},
        {"name": "Aciéries Sud", "type": "fournisseur"},
        {"name": "Usine de Douai", "type": "usine", "stock_days": 12},
        {"name": "Vélo cargo", "type": "produit_fini"},
    ], "edges": []}


def test_identifiants_rangs_et_parts():
    out = normaliser(chaine_simple())
    ids = [n["id"] for n in out["nodes"]]
    assert ids == ["rm_acier", "sup_forges_du_nord", "sup_acieries_sud", "plant_usine_de_douai", "prod_velo_cargo"]
    assert [n["tier"] for n in out["nodes"]] == [4, 2, 2, 1, 0]
    assert out["nodes"][1]["weather_watch"] and not out["nodes"][2]["weather_watch"]
    doc = {**chaine_simple(), "nodes": out["nodes"], "edges": [
        {"source": "sup_forges_du_nord", "target": "plant_usine_de_douai", "input": "Pièces forgées", "dependency": 0.6},
        {"source": "sup_acieries_sud", "target": "plant_usine_de_douai", "input": "Pièces forgées", "dependency": 0.6},
        {"source": "plant_usine_de_douai", "target": "prod_velo_cargo"},
        {"source": "sup_acieries_sud", "target": "plant_usine_de_douai", "input": "Pièces forgées", "backup": True},
    ]}
    e = normaliser(doc)["edges"]
    assert [x["dependency"] for x in e] == [0.5, 0.5, 1, 0.0], "parts ramenées à 100 % au prorata"
    assert e[0]["input"] == "pièces forgées" and e[2]["input"] == "production"
    assert e[3]["backup"] and e[3]["capacity"] == 0.3


def test_suppression_retire_liens_et_liaisons():
    base = yaml.safe_load((ROOT / "data" / "topologies" / "pharma_helvia.yaml").read_text(encoding="utf-8"))
    nodes = [n for n in base["nodes"] if n["id"] != "port_nhava_sheva"]
    out = normaliser({"meta": base["meta"], "nodes": nodes, "edges": base["edges"]}, base)
    assert all("port_nhava_sheva" not in (e["source"], e["target"]) for e in out["edges"])
    assert all("port_nhava_sheva" not in m["nodes"] for m in out.get("market_watch", []))


def test_boucle_refusee():
    out = normaliser(chaine_simple())
    with pytest.raises(ValueError, match="cycle"):
        normaliser({**chaine_simple(), "nodes": out["nodes"], "edges": [
            {"source": "sup_forges_du_nord", "target": "plant_usine_de_douai"},
            {"source": "plant_usine_de_douai", "target": "sup_forges_du_nord"}]})


def test_creer_puis_editer_une_entreprise(client, donnees):
    r = client.post("/chaines", json={"company": "Garage Martin", "sector": "mobilité"})
    assert r.status_code == 201
    ref = r.json()["ref"]
    assert ref == "topologies/garage_martin.yaml" and (donnees / ref).exists()
    assert any(t["ref"] == ref for t in client.get("/topologies").json())
    doc = client.get("/chaines/document", params={"ref": ref}).json()
    assert doc["nodes"] == [] and doc["meta"]["company"] == "Garage Martin"
    r = client.put("/chaines/document", params={"ref": ref}, json=chaine_simple())
    assert r.status_code == 200 and len(r.json()["nodes"]) == 5
    assert client.post("/chaines", json={"company": "Garage Martin"}).json()["ref"] == "topologies/garage_martin_2.yaml"
    # renommer : seule l'identité change
    r = client.put("/chaines/document", params={"ref": ref}, json={**r.json(), "meta": {"company": "Martin Cycles", "name": "Vélos"}})
    assert r.json()["meta"]["company"] == "Martin Cycles"
    assert {t["ref"]: t["company"] for t in client.get("/topologies").json()}[ref] == "Martin Cycles"


def test_chaine_incoherente_refusee_sans_ecrire(client, donnees):
    avant = (donnees / "topology.yaml").read_text(encoding="utf-8")
    doc = client.get("/chaines/document").json()
    doc["edges"].append({"source": doc["edges"][-1]["target"], "target": doc["edges"][0]["source"]})
    r = client.put("/chaines/document", json=doc)
    assert r.status_code == 422 and "cycle" in r.json()["detail"]
    assert (donnees / "topology.yaml").read_text(encoding="utf-8") == avant


def test_chaine_chargee_rechargee_et_version_gardee(client, donnees):
    doc = client.get("/chaines/document").json()
    assert doc["scenarios"], "la chaîne par défaut porte des scénarios de démonstration"
    doc["nodes"].append({"name": "Nouveau fournisseur", "type": "fournisseur"})
    r = client.put("/chaines/document", json=doc)
    assert r.status_code == 200
    assert client.get("/health").json()["nodes"] == len(doc["nodes"])        # le moteur a rechargé la chaîne
    assert list((donnees / "topologies" / ".versions").glob("topology-*.yaml"))


def test_identifiants_provisoires_de_l_interface():
    doc = {"meta": {"company": "X"}, "nodes": [
        {"id": "nouveau_fournisseur_a1", "name": "Bosch", "type": "fournisseur"},
        {"id": "nouveau_usine_b2", "name": "Usine A", "type": "usine"},
        {"id": "nouveau_produit_fini_c3", "name": "Auto", "type": "produit_fini"}],
        "edges": [{"source": "nouveau_fournisseur_a1", "target": "nouveau_usine_b2", "input": "pièces"},
                  {"source": "nouveau_usine_b2", "target": "nouveau_produit_fini_c3"}]}
    out = normaliser(doc)
    assert [n["id"] for n in out["nodes"]] == ["sup_bosch", "plant_usine_a", "prod_auto"]
    assert [(e["source"], e["target"]) for e in out["edges"]] == [("sup_bosch", "plant_usine_a"), ("plant_usine_a", "prod_auto")]


def test_supprimer_une_entreprise(client, donnees):
    ref = client.post("/chaines", json={"company": "Éphémère SA"}).json()["ref"]
    r = client.delete("/chaines", params={"ref": ref})
    assert r.status_code == 200 and not (donnees / ref).exists()
    assert list((donnees / "topologies" / ".versions").glob("ephemere_sa-*.yaml")), "copie gardée"
    assert all(t["ref"] != ref for t in client.get("/topologies").json())


def test_suppressions_refusees(client, donnees):
    assert client.delete("/chaines", params={"ref": ""}).status_code in (409, 422)      # chaîne par défaut
    r = client.delete("/chaines", params={"ref": "topologies/pharma_helvia.yaml"})       # porte un scénario
    assert r.status_code == 409 and "scénario" in r.json()["detail"]
    assert (donnees / "topologies" / "pharma_helvia.yaml").exists()


def test_supprimer_la_chaine_chargee(client, donnees):
    ref = client.post("/chaines", json={"company": "Chargée"}).json()["ref"]
    client.put("/chaines/document", params={"ref": ref}, json={"meta": {}, "nodes": [{"name": "Usine", "type": "usine"}], "edges": []})
    svc = client.app.state.service
    svc.use_topology(donnees / ref)                      # chaîne affichée au moment de la suppression
    assert client.get("/health").json()["nodes"] == 1
    assert client.delete("/chaines", params={"ref": ref}).status_code == 200
    assert svc.topology_path == svc.default_topology and client.get("/health").json()["nodes"] >= 25
