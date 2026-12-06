"""Volet Finance : chute rapide sur 5 séances, électricité Energy-Charts, replay Nexperia, agent LLM finance (finance/)."""
import asyncio
import importlib
import json
import sqlite3
import sys

import numpy as np
import pandas as pd
import pytest

from src.analytics import finance_indicators as fi
from src.connectors import markets
from src.connectors.http_cache import SourceError
from src.schemas.events import PipelineRunRequest
from src.service import SupplyChainService
from tests.conftest import ROOT

FINANCE = ROOT / "finance"
BRUT = FINANCE / "sorties" / "finance_brut.csv"
avec_sorties = pytest.mark.skipif(not BRUT.exists(), reason="sorties du volet finance absentes")


def wingtech() -> pd.DataFrame:
    b = pd.read_csv(BRUT, parse_dates=["date"])
    return b[b["signal"] == "bourse_wingtech"][["date", "valeur"]].reset_index(drop=True)


# ----------------------------------------------------------------------------- chute rapide (5 séances)
def test_each_listed_supplier_has_a_5_day_signal():
    cat = fi.all_signals().set_index("signal")
    cotes = [c for c in cat.index if c.startswith("bourse_")]
    assert cotes and all(f"chute_{c.split('_', 1)[1]}" in cat.index for c in cotes)
    assert cat.loc["chute_wingtech", "horizon"] == 5 and cat.loc["chute_wingtech", "sens"] == "bas"
    assert cat.loc["bourse_wingtech", "horizon"] == 20


def test_chute_signal_reads_the_same_prices(monkeypatch):
    serie = pd.DataFrame({"date": pd.bdate_range("2020-01-01", periods=30), "valeur": np.arange(30, dtype=float) + 10})
    monkeypatch.setattr(markets, "marche", lambda ticker, debut=None: serie)
    out = markets.charger_signal("chute_wingtech", tickers={"bourse_wingtech": "600745.SS"})
    assert out.equals(serie)


@avec_sorties
def test_wingtech_crash_is_seen_on_5_days_not_on_20():
    """13 et 14/10/2025 : deux séances au plancher (-10 %). Sur 20 séances la hausse de septembre masque la chute."""
    s = wingtech()
    jour = pd.Timestamp("2025-10-14")
    sit5, sit20 = fi.situation("chute_wingtech", s, jour), fi.situation("bourse_wingtech", s, jour)
    assert sit5["en_alerte"] and sit5["indicateur"] < sit5["seuil"] < -15
    assert not sit20["en_alerte"]
    assert not fi.situation("chute_wingtech", s, pd.Timestamp("2025-10-10"))["en_alerte"], "pas d'alerte avant la chute"


# ----------------------------------------------------------------------------- électricité (Energy-Charts)
def test_electricity_daily_mean_from_energy_charts(monkeypatch):
    def faux(url, params=None, **kw):
        assert "energy-charts" in url and params["bzn"] == "DE-LU"
        heures = pd.date_range(f"{params['start']} 00:00", periods=48, freq="h", tz="Europe/Berlin").tz_convert("UTC")
        prix = [50.0] * 24 + [150.0] * 24
        return json.dumps({"unix_seconds": [int(t.timestamp()) for t in heures], "price": prix, "unit": "EUR / MWh"}).encode()
    monkeypatch.setattr(markets, "fetch_bytes", faux)
    out = markets.electricite("DE", "2025-01-01")
    jan = out[out["date"] < "2025-01-03"]
    assert list(jan["valeur"]) == [50.0, 150.0], "moyenne par jour, heure de Berlin"


def test_electricity_falls_back_on_manual_file(monkeypatch, tmp_path):
    def panne(*a, **k):
        raise SourceError("hors ligne")
    monkeypatch.setattr(markets, "fetch_bytes", panne)
    monkeypatch.setattr(markets, "manual_dir", lambda: tmp_path)
    with pytest.raises(SourceError, match="fichier manuel absent"):
        markets.charger_signal("electricite_DE")
    (tmp_path / "electricite_DE.csv").write_text("date,valeur\n2024-01-01,80\n2024-01-02,90\n", encoding="utf-8")
    assert list(markets.charger_signal("electricite_DE")["valeur"]) == [80.0, 90.0]


# ----------------------------------------------------------------------------- replay Nexperia
def test_nexperia_replay_sees_the_wingtech_crash():
    scenario = json.loads((ROOT / "data" / "replay_scenarios" / "nexperia_2025.json").read_text(encoding="utf-8"))
    assert set(scenario["finance_signals"]) == {"bourse_wingtech", "chute_wingtech"}
    assert scenario["finance_signals"]["chute_wingtech"][-1]["date"] <= "2025-10-29", "pas de cours après le scénario"
    svc = SupplyChainService()

    def fin_events(day):
        asyncio.run(svc.run_pipeline(PipelineRunRequest(mode="replay", scenario="nexperia_2025", day=day)))
        return [e for e in svc.agent_results["finance"].events if e.finance.kind == "signal"]

    assert fin_events(15) == [], "le 13/10, une seule séance au plancher : pas encore d'alerte"
    [ev] = fin_events(16)
    assert ev.finance.instrument == "chute_wingtech" and ev.date == "2025-10-14"
    assert {e.id for e in ev.entities} == {"NODE:sup_wingtech"}


def test_supplier_sheet_event_for_a_sudden_crash(service):
    fiche = {"cle": "wingtech", "fournisseur": "Wingtech", "pays": "CN", "produit": "Puces", "node": "sup_chip_nl",
             "date": "2025-10-14", "sanctions": [], "procedures_collectives": [],
             "bourse": {"variation_20j_%": -11.4, "seuil": -34.1, "en_alerte": False, "date_valeur": "2025-10-14",
                        "variation_5j_%": -21.8, "seuil_5j": -18.4, "chute_rapide": True, "rang_5j": 0.995}}
    [ev] = asyncio.run(service.agents["finance"].extract_events({"_suppliers": [fiche]}))
    assert ev.event.type == "difficulte_financiere" and ev.finance.horizon == 5 and "5 séances" in ev.event.label


# ----------------------------------------------------------------------------- agent LLM finance (dossier finance/)
@pytest.fixture
def finance_mod(tmp_path, monkeypatch):
    """Modules du dossier finance/, importés depuis un dossier temporaire (rien n'est écrit dans le dépôt)."""
    monkeypatch.chdir(tmp_path)
    monkeypatch.syspath_prepend(str(FINANCE))
    for nom in [m for m in sys.modules if m in ("finance_collecte", "base_finance", "mise_a_jour") or m == "llm" or m.startswith("llm.")]:
        monkeypatch.delitem(sys.modules, nom)
    base = importlib.import_module("base_finance")
    monkeypatch.setattr(base, "CHEMIN_BASE", tmp_path / "finance.db")
    return base


@avec_sorties
def test_finance_base_reproduces_notebook_thresholds(finance_mod):
    res = finance_mod.construire(FINANCE / "sorties", finance_mod.CHEMIN_BASE)
    assert res["signaux"] >= 20 and res["alertes"] > 0
    with sqlite3.connect(finance_mod.CHEMIN_BASE) as cx:
        seuils = dict(cx.execute("SELECT signal, seuil FROM signaux").fetchall())
        notebook = pd.read_csv(FINANCE / "sorties" / "finance_seuils.csv").set_index("signal")["seuil"]
        for sig, s in notebook.items():
            assert seuils[sig] == pytest.approx(s, abs=0.01), sig
        ep = cx.execute("SELECT debut FROM episodes WHERE signal='chute_wingtech' AND debut LIKE '2025-10%'").fetchall()
        assert ep == [("2025-10-14",)]
    assert "Table marche_obs" in finance_mod.decrire_schema(finance_mod.CHEMIN_BASE)


@avec_sorties
def test_finance_llm_tools(finance_mod):
    finance_mod.construire(FINANCE / "sorties", finance_mod.CHEMIN_BASE)
    outils = importlib.import_module("llm.outils")
    assert "erreur" in outils.executer("executer_sql", {"requete": "DELETE FROM signaux"})
    assert "erreur" in outils.executer("executer_sql", {"requete": "SELECT 1; SELECT 2"})
    sit = outils.executer("situation_marches", {"date": "2025-10-14", "famille": "fournisseurs"})
    ligne = dict(zip(sit["colonnes"], next(l for l in sit["lignes"] if l[0] == "chute_wingtech")))
    assert ligne["alerte"] == 1 and ligne["date_valeur"] == "2025-10-14" and sit["source_id"].startswith("base_finance:")
    fiche = outils.executer("fiche_fournisseur", {"fournisseur": "Nexperia"})
    assert fiche["fournisseur"]["cle"] == "nexperia" and fiche["fournisseur"]["en_alerte"] == 1
    assert any("Entity List" in r[4] for r in fiche["regles_qui_le_citent"]["lignes"]), "règle visant la maison mère"
    assert "erreur" in outils.executer("fiche_fournisseur", {"fournisseur": "Apple"})
    en_alerte = outils.executer("lister_fournisseurs", {"en_alerte_seulement": True})
    assert en_alerte["nb_en_alerte"] == en_alerte["nb_lignes"] >= 1 and {l[0] for l in en_alerte["lignes"]} >= {"nexperia"}


@avec_sorties
def test_finance_agent_answers_in_the_common_format(finance_mod):
    finance_mod.construire(FINANCE / "sorties", finance_mod.CHEMIN_BASE)
    agent_mod = importlib.import_module("llm.agent")
    four = importlib.import_module("llm.fournisseurs")
    config = importlib.import_module("llm.config")

    class LLMSimule(four.Fournisseur):
        def __init__(self):
            super().__init__(config.ConfigLLM("simule", "openai", "http://x", "test"))
            self.appels = 0

        def discuter(self, systeme, messages, outils):
            self.appels += 1
            assert "Table signaux" in systeme and {o["nom"] for o in outils} >= {"situation_marches", "fiche_fournisseur"}
            if self.appels == 1:
                return four.Reponse(None, [{"id": "1", "nom": "fiche_fournisseur", "arguments": {"fournisseur": "wingtech"}}])
            assert "Wingtech" in messages[-1]["resultat"]
            return four.Reponse("Wingtech est en alerte : sanction américaine. Sources : fournisseurs.")

    agent = agent_mod.Agent("finance", agent_mod.prompt_finance(), agent_mod.OUTILS_FINANCE, LLMSimule())
    res = agent.demander("Où en est Wingtech ?")
    assert res["agent"] == "finance" and res["reponse"].startswith("Wingtech")
    assert [s["outil"] for s in res["sources"]] == ["fiche_fournisseur"] and res["donnees_manquantes"] == []


@avec_sorties
def test_daily_update_keeps_values_of_a_failed_source(finance_mod, tmp_path, monkeypatch):
    finance_mod.construire(FINANCE / "sorties", finance_mod.CHEMIN_BASE)
    maj = importlib.import_module("mise_a_jour")
    monkeypatch.chdir(tmp_path)                       # mise_a_jour se place dans finance/ à l'import
    monkeypatch.setattr(maj, "JOURNAL", tmp_path / "maj.log")
    fc = maj.fc
    reel = pd.read_csv(BRUT, parse_dates=["date"])

    def charger(signal, debut=None):
        if signal == "brent":
            raise fc.ErreurFinance("HTTP 503 : https://query1.finance.yahoo.com")
        s = reel[reel["signal"] == signal][["date", "valeur"]]
        if s.empty:
            raise fc.ErreurFinance(f"fichier manuel absent : {signal}")
        nouveau = pd.DataFrame({"date": [s["date"].max() + pd.Timedelta(days=3)], "valeur": [s["valeur"].iloc[-1]]})
        return pd.concat([s, nouveau], ignore_index=True)

    monkeypatch.setattr(fc, "charger_signal", charger)
    monkeypatch.setattr(fc, "listes_sanctions", lambda: (_ for _ in ()).throw(fc.ErreurFinance("hors ligne")))
    monkeypatch.setattr(fc, "federal_register", lambda *a, **k: (_ for _ in ()).throw(fc.ErreurFinance("hors ligne")))
    monkeypatch.setattr(fc, "gazole_ue", lambda *a, **k: (_ for _ in ()).throw(fc.ErreurFinance("hors ligne")))
    with sqlite3.connect(finance_mod.CHEMIN_BASE) as cx:
        avant = dict(cx.execute("SELECT signal, COUNT(*) FROM marche_obs GROUP BY signal").fetchall())
        regles_avant = cx.execute("SELECT COUNT(*) FROM regles").fetchone()[0]
    assert maj.mettre_a_jour() == 1, "une source en échec : code 1"
    with sqlite3.connect(finance_mod.CHEMIN_BASE) as cx:
        apres = dict(cx.execute("SELECT signal, COUNT(*) FROM marche_obs GROUP BY signal").fetchall())
        infos = dict(cx.execute("SELECT cle, valeur FROM informations").fetchall())
        assert cx.execute("SELECT COUNT(*) FROM regles").fetchone()[0] == regles_avant
        assert cx.execute("SELECT COUNT(*) FROM validation_cas").fetchone()[0] > 0
    assert apres["brent"] == avant["brent"], "Brent en panne : ses valeurs sont gardées"
    assert apres["cuivre"] == avant["cuivre"] + 1 and "derniere_mise_a_jour" in infos
    log = (tmp_path / "maj.log").read_text(encoding="utf-8")
    assert "brent" in log and "valeurs précédentes gardées" in log
