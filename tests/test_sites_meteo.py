"""Sites météo lus dans la topologie (notebook = application) et indicateurs par défaut ajustés au climat."""
from pathlib import Path

from src.analytics.sites_meteo import sites_meteo
from src.analytics.weather_indicators import INDICATEURS, adapter_au_climat, default_indicators
from src.graph.ontology_engine import OntologyEngine
from src.jobs.meteo import slug

# Liste écrite à la main dans le notebook avant qu'il lise la topologie : elle ne doit pas changer.
ANCIENNE_LISTE = {
    "Spruce Pine": (35.915, -82.065, ["pluie_3j", "rafales", "neige", "crue"]),
    "Austin": (30.267, -97.743, ["gel", "chaleur", "pluie_3j", "crue"]),
    "Savannah": (32.080, -81.090, ["rafales", "pluie_3j"]),
    "Kaub (Rhin)": (50.085, 7.765, ["basses_eaux", "crue"]),
    "Rotterdam": (51.950, 4.140, ["rafales", "neige"]),
    "Hambourg": (53.546, 9.966, ["rafales", "neige", "crue", "basses_eaux"]),
    "Ayutthaya": (14.355, 100.568, ["pluie_90j", "crue"]),
    "Kaohsiung": (22.610, 120.300, ["rafales", "pluie_3j"]),
    "Shanghai": (30.620, 122.060, ["rafales", "pluie_3j"]),
    "Dongguan": (23.020, 113.750, ["pluie_3j", "rafales"]),
}


def test_le_notebook_retrouve_ses_dix_sites_depuis_la_topologie():
    sites = sites_meteo("semis_reels", climat_auto=False)
    assert list(sites["site"]) == list(ANCIENNE_LISTE)
    for r in sites.itertuples():
        lat, lon, inds = ANCIENNE_LISTE[r.site]
        assert (r.lat, r.lon) == (lat, lon)                # mêmes points : seuils et cache inchangés
        assert r.indicateurs == inds
        assert slug(r.site) == r.site_id                   # l'import des sorties du notebook retrouve le site
        assert r.climat                                    # classe de Köppen écrite dans la topologie


def test_sites_partages_regroupes():
    sites = sites_meteo("semis_reels", climat_auto=False).set_index("site")
    assert sites.loc["Hambourg", "noeuds"] == ["port_hamburg_r", "sup_nexperia"]
    assert sites.loc["Kaohsiung", "noeuds"] == ["port_kaohsiung_r", "sup_fab_kaohsiung"]


def test_regles_climat():
    assert default_indicators("fournisseur") == ["pluie_3j", "rafales", "chaleur", "gel"]      # sans climat : inchangé
    assert default_indicators("fournisseur", climat="Aw") == ["pluie_3j", "rafales", "chaleur", "pluie_90j"]
    assert default_indicators("port", climat="Am") == ["rafales", "pluie_3j"]                 # ni neige, ni 90 j au port
    assert default_indicators("port", climat="BSh") == ["rafales", "pluie_3j"]
    assert default_indicators("usine", climat="Dfb") == ["pluie_3j", "rafales", "chaleur", "gel", "neige"]
    assert default_indicators("port", climat="Cfa") == ["rafales", "pluie_3j", "neige"]       # neige rare = paralysante
    assert default_indicators("fournisseur", fluvial=True, climat="Aw")[-1] == "pluie_90j"
    assert adapter_au_climat(["gel", "gel", "rafales"], "port", None) == ["gel", "rafales"]
    for climat in ("Af", "Aw", "BWh", "Cfb", "Dfc", "ET", None):
        assert set(default_indicators("fournisseur", True, climat)) <= set(INDICATEURS.index)


def test_le_choix_de_la_topologie_reste_prioritaire():
    eng = OntologyEngine.from_yaml(Path(__file__).resolve().parents[1] / "data" / "topologies" / "semis_reels.yaml")
    cfg = eng.weather_site_config()
    assert cfg["sup_ayutthaya"]["indicators"] == ["pluie_90j", "crue"]
    assert cfg["sup_ayutthaya"]["climat"] == "Aw"
    assert cfg["sup_ayutthaya"]["indicators_source"] == "topologie"
