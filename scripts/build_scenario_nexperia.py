"""Génère le scénario de replay de la crise Nexperia (29/09/2025 -> 29/10/2025).

    python scripts/build_scenario_nexperia.py        # écrit data/replay_scenarios/nexperia_2025.json

Ce scénario n'est pas fictif, mais il n'est pas non plus une copie de la presse :
  - les 11 signaux sont les articles publics montrés dans la vidéo d'ouverture (source, titre, date) ;
    chaque article est daté de sa date de PUBLICATION (pas de la date des faits) : le replay ne voit
    un fait que le jour où il a été rendu public (ex. : la décision néerlandaise du 30/09, publiée le 12/10) ;
  - le texte de chaque article est un résumé de quelques lignes rédigé par l'équipe, pas le texte original ;
  - 3 articles sans rapport sont ajoutés pour montrer le filtrage ; ils sont marqués « hors sujet » ;
  - les fiches fournisseurs reprennent les sanctions réelles (Wingtech sur l'Entity List le 02/12/2024,
    règle « Affiliates » du 29/09/2025) ;
  - le cours de Wingtech (Shanghai, 600745.SS) est la série réelle collectée par le volet Finance
    (finance/sorties/finance_brut.csv), depuis 2010 pour calibrer les seuils ; il s'arrête au dernier jour du scénario ;
  - la météo est un relevé calme simulé (graine fixe) : la crise n'est pas climatique ;
  - les liens de la chaîne (data/topologies/nexperia_2025.yaml) sont illustratifs.
"""
from __future__ import annotations

import json
import random
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.scenario_tools import build_finance, build_weather, day_map  # noqa: E402
from src.graph.ontology_engine import OntologyEngine  # noqa: E402

TOPOLOGY = "topologies/nexperia_2025.yaml"
START, DAYS = date(2025, 9, 29), 31
# Cours réels du volet Finance : dossier de travail à la racine, sinon la copie du notebook d'origine
BRUT_FINANCE = [ROOT / "finance" / "sorties" / "finance_brut.csv",
                ROOT / "surveillance_risque_supply_chain-main" / "finance" / "sorties" / "finance_brut.csv"]
SIGNAUX_WINGTECH = ["bourse_wingtech", "chute_wingtech"]       # même cours, mesuré sur 20 et sur 5 séances

# (date de publication, heure UTC, langue, source, adresse, titre, résumé rédigé par l'équipe)
ARTICLES = [
    ("2025-09-29", "13:00", "English", "bis.gov", "https://www.bis.gov/",
     "Department of Commerce expands Entity List restrictions to affiliates of listed companies",
     "Washington, 29 September. The US Bureau of Industry and Security published its affiliates rule: export controls "
     "of the Entity List now apply to any company at least 50% owned by a listed firm. Chipmaker Nexperia, owned by "
     "Wingtech, falls under the new export control rule."),
    ("2025-10-01", "09:00", "English", "hors sujet", None,
     "Carmaker unveils new electric SUV at the Paris motor show",
     "Article hors sujet ajouté pour montrer le filtrage : présentation d'un nouveau modèle, sans perturbation."),
    ("2025-10-04", "10:30", "English", "globaltradealert.org", "https://www.globaltradealert.org/",
     "China's Ministry of Commerce bans exports from Nexperia China",
     "Beijing, 4 October. China's commerce ministry imposed an export ban on Nexperia China and its subcontractors: "
     "chips assembled in Dongguan can no longer be exported. The export restriction hits European automotive suppliers."),
    ("2025-10-08", "08:15", "French", "hors sujet", None,
     "Le groupe annonce de bons résultats trimestriels",
     "Article hors sujet ajouté pour montrer le filtrage : résultats financiers, sans lien avec la chaîne."),
    ("2025-10-12", "18:00", "Dutch", "rijksoverheid.nl", "https://www.rijksoverheid.nl/",
     "Minister van Economische Zaken zet Wet beschikbaarheid goederen in bij Nexperia",
     "Den Haag, 12 oktober. Het kabinet maakt bekend dat de minister op 30 september de Wet beschikbaarheid goederen "
     "heeft ingezet bij chipfabrikant Nexperia in Nijmegen. The Dutch government takes control of key decisions at "
     "the Wingtech-owned company to secure the supply of chips for European industry."),
    ("2025-10-13", "07:40", "English", "malaymail.com", "https://www.malaymail.com/",
     "Wingtech shares plunge after Dutch government seizes control of Chinese-owned chipmaker Nexperia",
     "Shares of Wingtech hit their daily limit down in Shanghai after the Dutch government takes control of its "
     "chipmaker Nexperia. The seizure raises fears of supply disruption for carmakers."),
    ("2025-10-14", "12:00", "English", "nltimes.nl", "https://nltimes.nl/",
     "Dutch court suspends Nexperia's Chinese chief executive",
     "The Amsterdam Enterprise Chamber suspended Nexperia's chief executive, appointed by Wingtech, and placed his "
     "shares under the control of a court-appointed administrator."),
    ("2025-10-16", "09:00", "English", "acea.auto", "https://www.acea.auto/",
     "European carmakers call for quick resolution as Nexperia chip shortage threatens production",
     "The European automobile manufacturers' association warns that stocks of Nexperia chips will run out within "
     "weeks. A chip shortage would force production halts at vehicle plants across Europe."),
    ("2025-10-20", "19:30", "English", "hors sujet", None,
     "Football club wins the national championship",
     "Article hors sujet ajouté pour montrer le filtrage."),
    ("2025-10-22", "15:00", "German", "orf.at", "https://orf.at/",
     "Nexperia-Lieferstopp: VW warnt vor möglichen Engpässen",
     "Volkswagen informiert die Belegschaft: wegen des Lieferstopps von Nexperia drohe ein Lieferengpass bei "
     "Halbleitern. Ein Produktionsstopp im Werk Wolfsburg sei nicht ausgeschlossen."),
    ("2025-10-22", "11:40", "English", "dutchnews.nl", "https://www.dutchnews.nl/",
     "Nexperia warns customers over chips made in China",
     "Nexperia told its customers it can no longer guarantee deliveries of chips assembled by Nexperia China in "
     "Dongguan. Carmakers and their suppliers prepare for a shortage."),
    ("2025-10-24", "10:00", "German", "stuttgarter-zeitung.de", "https://www.stuttgarter-zeitung.de/",
     "Autozulieferer Bosch meldet in Ansbach und Salzgitter Kurzarbeit an",
     "Wegen des Lieferengpasses bei Nexperia-Chips meldet Bosch Kurzarbeit in den Werken Ansbach und Salzgitter an. "
     "Die Produktion von Steuergeräten wird gedrosselt."),
    ("2025-10-27", "16:00", "English", "goodcarbadcar.net", "https://www.goodcarbadcar.net/",
     "Honda's production cuts expose supply chain vulnerability",
     "Honda halts production at its Celaya plant in Mexico and cuts output in North America because of the Nexperia "
     "chip shortage. The production halt shows how one supplier can stop a vehicle line."),
    ("2025-10-29", "12:30", "German", "auto-motor-und-sport.de", "https://www.auto-motor-und-sport.de/",
     "Chip-Krise: VW setzt Produktion für Golf, Tiguan und E-Autos aus",
     "Produktionsstopp im Stammwerk Wolfsburg: Volkswagen setzt wegen des Chip-Mangels bei Nexperia die Fertigung "
     "von Golf und Tiguan aus. Der Lieferengpass trifft auch Zwickau."),
]

# Fiches fournisseurs (volet Finance) : sanctions réelles, publiées par le Federal Register
SANCTION_WINGTECH = {"entite": "Wingtech Technology Co., Ltd.", "liste": "US Entity List (BIS)",
                     "nom_sur_liste": "Wingtech Technology Co., Ltd.", "date_inscription": "2024-12-02",
                     "source_id": "federalregister:2024-12-05:entity-list-additions"}
SUPPLIERS = [
    {"cle": "wingtech", "fournisseur": "Wingtech (maison mère de Nexperia)", "node": "sup_wingtech",
     "date": "2025-09-29", "pays": "China", "produit": "Actionnaire de Nexperia",
     "bourse": {"en_alerte": False}, "sanctions": [dict(SANCTION_WINGTECH, role="sur lui-même")],
     "procedures_collectives": []},
    {"cle": "nexperia", "fournisseur": "Nexperia", "node": "sup_nexperia_eu",
     "date": "2025-09-29", "pays": "Netherlands", "produit": "Puces discrètes et logiques",
     "bourse": {"en_alerte": False},
     "sanctions": [dict(SANCTION_WINGTECH, role="maison mère ultime"),
                   {"entite": "Nexperia B.V.", "liste": "règle « Affiliates » (BIS, filiales à 50 %)",
                    "nom_sur_liste": "filiale à 100 % de Wingtech", "date_inscription": "2025-09-29",
                    "role": "filiale couverte", "source_id": "bis:2025-09-29:affiliates-rule"}],
     "procedures_collectives": []},
]

STORYLINE = {
    "1": "Washington étend l'Entity List aux filiales : Nexperia, détenue par Wingtech, est couverte.",
    "6": "Pékin interdit l'export des puces de Nexperia China (Dongguan).",
    "14": "La Haye rend publique la prise de contrôle de Nexperia, décidée le 30/09.",
    "15": "Wingtech s'effondre en bourse.",
    "16": "La justice néerlandaise suspend le patron de Nexperia.",
    "18": "Les constructeurs européens (ACEA) alertent sur une pénurie imminente.",
    "24": "Volkswagen prévient ses salariés ; Nexperia ne garantit plus les puces de Chine.",
    "26": "Bosch annonce du chômage partiel à Ansbach et Salzgitter.",
    "29": "Honda arrête son usine de Celaya et réduit sa production en Amérique du Nord.",
    "31": "Volkswagen suspend la production de la Golf à Wolfsburg.",
}


def finance_signals(fin: date) -> dict[str, list[dict]]:
    """Cours réel de Wingtech de 2010 au dernier jour du scénario (les seuils se calibrent sur 2010-2020)."""
    import pandas as pd
    chemin = next((p for p in BRUT_FINANCE if p.exists()), None)
    if chemin is None:
        print("finance_brut.csv introuvable : scénario sans cours de bourse")
        return {}
    brut = pd.read_csv(chemin, parse_dates=["date"])
    w = brut[(brut["signal"] == "bourse_wingtech") & (brut["date"] >= "2010-01-01") & (brut["date"] <= pd.Timestamp(fin))]
    rows = [{"date": d.date().isoformat(), "valeur": round(float(v), 4)} for d, v in zip(w["date"], w["valeur"])]
    return {s: rows for s in SIGNAUX_WINGTECH} if rows else {}


def build() -> dict:
    rng = random.Random(20250929)
    engine = OntologyEngine.from_yaml(ROOT / "data" / TOPOLOGY)
    days = day_map(START, DAYS)
    media = []
    for i, (day, hour, lang, source, url, title, text) in enumerate(sorted(ARTICLES, key=lambda a: (a[0], a[1])), 1):
        item = {"source_id": f"replay:nexperia:{i:03d}", "published_at": f"{day}T{hour}:00Z", "language": lang,
                "title": title, "text": text, "source": source}
        if url:
            item["url"] = url
        media.append(item)
    meta = {"id": "nexperia_2025", "title": "Crise Nexperia 2025 : de la règle américaine à l'arrêt de la Golf",
            "fictional": False,
            "notice": "Cas réel reconstitué : les 11 signaux sont des articles publics, datés de leur publication ; "
                      "leurs textes sont des résumés rédigés par l'équipe. Les sanctions sont réelles. La météo est "
                      "simulée et les liens de la chaîne (parts, stocks) sont illustratifs. 3 articles hors sujet "
                      "montrent le filtrage. Le cours de Wingtech est réel (Yahoo Finance, 600745.SS).",
            "start_date": days[1], "days": DAYS, "topology": TOPOLOGY, "storyline": STORYLINE}
    return {"meta": meta, "media": media, "weather": build_weather(engine, days, rng, {}),
            "finance": build_finance(engine, START, DAYS, rng, {}), "finance_signals": finance_signals(date.fromisoformat(days[DAYS])),
            "finance_suppliers": SUPPLIERS}


if __name__ == "__main__":
    out = ROOT / "data" / "replay_scenarios" / "nexperia_2025.json"
    out.write_text(json.dumps(build(), ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"écrit : {out.relative_to(ROOT)}")
