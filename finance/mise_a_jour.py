"""
mise_a_jour.py - Mise à jour quotidienne de la base finance (data/finance.db)

Recharge chaque signal depuis sa source (avec le cache disque de finance_collecte.py), recalcule indicateurs, seuils,
alertes, épisodes et score avec LES MÊMES FONCTIONS que le notebook, puis met à jour les fiches fournisseurs, les règles
et le gazole par pays.

    python mise_a_jour.py                      # mise à jour immédiate
    python mise_a_jour.py --planifier 18:30    # automatique chaque jour à 18 h 30 (Windows ou macOS)
    python mise_a_jour.py --deplanifier        # supprimer la planification

Une source qui ne répond pas garde ses valeurs précédentes : la mise à jour ne perd jamais de données.
Le déroulement est écrit dans data/mise_a_jour.log.
"""
from __future__ import annotations

import argparse
import os
import plistlib
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

import pandas as pd

DOSSIER = Path(__file__).resolve().parent
os.chdir(DOSSIER)          # la tâche planifiée démarre ailleurs : on se place dans le dossier finance

import base_finance  # noqa: E402
import finance_collecte as fc  # noqa: E402

NOM_TACHE = "Projet6 - mise a jour finance"
LABEL_MAC = "fr.esme.projet6.finance"
JOURNAL = DOSSIER / "data" / "mise_a_jour.log"
TABLES_GARDEES = ["validation_cas", "transmission"]      # résultats du notebook, recalculés seulement par le notebook


def journal(message: str) -> None:
    ligne = f"{datetime.now():%Y-%m-%d %H:%M:%S}  {message}"
    print(ligne)
    JOURNAL.parent.mkdir(parents=True, exist_ok=True)
    with open(JOURNAL, "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


def _lire_table(cx: sqlite3.Connection, table: str) -> pd.DataFrame | None:
    try:
        return pd.read_sql(f"SELECT * FROM {table}", cx)
    except Exception:
        return None


# --------------------------------------------------------------------------- étapes
def series_a_jour(ancien: pd.DataFrame) -> tuple[pd.DataFrame, int, int]:
    """Séries brutes de tous les signaux (les chute_ se déduisent des bourse_) ; une source en panne garde ses valeurs."""
    morceaux, reussis, echecs = [], 0, 0
    signaux = [s for s in fc.tous_les_signaux()["signal"] if not s.startswith("chute_")]
    for signal in signaux:
        try:
            serie = fc.charger_signal(signal)
            serie = serie.assign(signal=signal)
            morceaux.append(serie)
            reussis += 1
            journal(f"  {signal:<20} ✓ {len(serie)} valeurs, dernière le {pd.Timestamp(serie['date'].max()).date()}")
        except fc.ErreurFinance as e:
            garde = ancien[ancien["signal"] == signal][["signal", "date", "valeur"]]
            if len(garde):
                morceaux.append(garde.assign(date=pd.to_datetime(garde["date"])))
            manuel = "fichier manuel absent" in str(e)
            echecs += 0 if manuel else 1
            journal(f"  {signal:<20} {'–' if manuel else '✗'} {str(e)[:120]}"
                    + (f" (valeurs précédentes gardées : {len(garde)})" if len(garde) else ""))
    brut = pd.concat(morceaux, ignore_index=True)
    brut["date"] = pd.to_datetime(brut["date"])
    return brut, reussis, echecs


def fournisseurs_a_jour(ancien: pd.DataFrame | None, obs: pd.DataFrame) -> pd.DataFrame | None:
    """Fiche de chaque fournisseur à la date du jour (bourse, maisons mères, sanctions, BODACC)."""
    try:
        listes = fc.listes_sanctions()
    except Exception as e:
        journal(f"  sanctions             ✗ {e}")
        return ancien
    lignes = []
    for cle in fc.FOURNISSEURS["cle"]:
        try:
            f = fc.fiche_fournisseur(cle, date.today(), listes)
        except Exception as e:
            journal(f"  fiche {cle:<14} ✗ {type(e).__name__} : {str(e)[:100]}")
            continue
        b = f.get("bourse") or {}
        lignes.append({"fournisseur": f["fournisseur"], "pays": f["pays"], "bourse_20j_%": b.get("variation_20j_%"),
                       "bourse_5j_%": b.get("variation_5j_%"),
                       "maisons_meres": ", ".join(p["nom"] for p in f["proprietaires"]) or "-",
                       "sanctions": len(f["sanctions"]), "procedures_collectives": len(f.get("procedures_collectives", [])),
                       "en_alerte": f["en_alerte"], "alertes": " ; ".join(f["alertes"]),
                       "donnees_manquantes": ", ".join(f["donnees_manquantes"])})
    if not lignes:
        return ancien
    journal(f"  fournisseurs          ✓ {len(lignes)} fiches, {sum(l['en_alerte'] for l in lignes)} en alerte")
    return base_finance.completer_bourse(base_finance.table_fournisseurs(pd.DataFrame(lignes)), obs)


def regles_a_jour(ancien: pd.DataFrame | None) -> pd.DataFrame | None:
    """Federal Register (Entity List, droits de douane, textes qui citent un fournisseur suivi) et règles UE."""
    try:
        entity = fc.federal_register("entity list", "industry-and-security-bureau", debut="2018-01-01")
        tarifs = fc.federal_register("tariff", types=("PRESDOCU",), debut="2025-01-01")
        citant = [fc.federal_register(n.split(",")[0].split(" ")[0], debut="2024-01-01", max_pages=1)
                  for n in fc.FOURNISSEURS["nom_legal"]]
    except fc.ErreurFinance as e:
        journal(f"  règles                ✗ {e}")
        return ancien
    ue = fc.REGLES_UE.assign(zone="UE", famille="règle UE", titre=fc.REGLES_UE["regle"])
    ue["delai_jours"] = (pd.to_datetime(ue["entree_en_vigueur"]) - pd.to_datetime(ue["publication"])).dt.days
    toutes = pd.concat([entity.assign(zone="US", famille="Entity List"), tarifs.assign(zone="US", famille="droits de douane"), ue],
                       ignore_index=True)
    textes = pd.concat(citant, ignore_index=True).assign(zone="US")
    out = base_finance.table_regles(toutes, textes)
    journal(f"  règles                ✓ {len(out)} textes ({len(textes)} citent un fournisseur suivi)")
    return out


def gazole_a_jour(ancien: pd.DataFrame | None) -> pd.DataFrame | None:
    try:
        g = fc.gazole_ue()
    except fc.ErreurFinance as e:
        journal(f"  gazole par pays       ✗ {e}")
        return ancien
    g = g.rename(columns={"valeur": "prix_eur_l"}).assign(date=lambda d: pd.to_datetime(d["date"]).dt.strftime("%Y-%m-%d"))
    return g[["date", "pays", "prix_eur_l"]]


def mettre_a_jour() -> int:
    if not base_finance.CHEMIN_BASE.exists():
        journal("Base absente : lancez d'abord « python base_finance.py ».")
        return 1
    journal(f"Début de la mise à jour ({date.today()})")
    with closing(sqlite3.connect(base_finance.CHEMIN_BASE)) as cx:
        anciennes = {t: _lire_table(cx, t) for t in ("signaux", "marche_obs", "fournisseurs", "regles", "gazole_pays",
                                                      "informations", *TABLES_GARDEES)}
    if anciennes["marche_obs"] is None:
        journal("Base illisible ou construite avec une ancienne version : relancez « python base_finance.py ».")
        return 1

    brut, reussis, echecs = series_a_jour(anciennes["marche_obs"])
    marche = base_finance.tables_marche(brut)
    signaux = base_finance.table_signaux(marche["_seuils"], marche["episodes"], marche["_periode"], None)
    if anciennes["signaux"] is not None:          # la performance sur les crises vient du notebook : on la garde
        perf = anciennes["signaux"].set_index("signal")
        for c in ("cas_testes", "cas_detectes", "meilleure_avance_j"):
            if c in perf:
                signaux[c] = signaux["signal"].map(perf[c])
    obs = marche["marche_obs"]

    infos = anciennes["informations"] if anciennes["informations"] is not None else pd.DataFrame(columns=["cle", "valeur"])
    infos = infos[~infos["cle"].isin(["derniere_mise_a_jour", "premier_jour", "dernier_jour", "nb_signaux"])]
    infos = pd.concat([infos, pd.DataFrame({"cle": ["derniere_mise_a_jour", "premier_jour", "dernier_jour", "nb_signaux"],
                                            "valeur": [datetime.now().isoformat(timespec="seconds"), obs["date"].min(),
                                                       obs["date"].max(), str(obs["signal"].nunique())]})])
    tables = {"signaux": signaux, "marche_obs": obs, "score_jour": marche["score_jour"], "alertes": marche["alertes"],
              "episodes": marche["episodes"],
              "fournisseurs": fournisseurs_a_jour(anciennes["fournisseurs"], obs),
              "regles": regles_a_jour(anciennes["regles"]),
              "gazole_pays": gazole_a_jour(anciennes["gazole_pays"]),
              **{t: anciennes[t] for t in TABLES_GARDEES}, "informations": infos}
    base_finance.ecrire(tables)
    dernier = marche["score_jour"].dropna(subset=["score_finance"]).iloc[-1]
    journal(f"Fin : {reussis} source(s) à jour, {echecs} en échec ; données jusqu'au {obs['date'].max()} ; "
            f"aujourd'hui {int(dernier['nb_signaux_en_alerte'])} signal(aux) en alerte"
            + (f" ({dernier['signaux_en_alerte']})" if dernier["signaux_en_alerte"] else ""))
    return 0 if echecs == 0 else 1


# --------------------------------------------------------------------------- planification
def _powershell(script: str) -> int:
    r = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True)
    if r.returncode:
        print(r.stderr.strip() or r.stdout.strip())
    return r.returncode


def _plist_mac() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{LABEL_MAC}.plist"


def planifier(heure: str) -> int:
    h, m = (int(x) for x in heure.split(":"))
    if os.name == "nt":
        python = Path(sys.executable)
        sans_fenetre = python.with_name("pythonw.exe")       # pas de fenêtre noire à l'heure prévue
        if sans_fenetre.exists():
            python = sans_fenetre
        script = (
            f"$a = New-ScheduledTaskAction -Execute '{python}' -Argument '\"{DOSSIER / 'mise_a_jour.py'}\"' "
            f"-WorkingDirectory '{DOSSIER}'; "
            f"$t = New-ScheduledTaskTrigger -Daily -At '{h:02d}:{m:02d}'; "
            "$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30); "
            f"Register-ScheduledTask -TaskName '{NOM_TACHE}' -Action $a -Trigger $t -Settings $s -Force | Out-Null")
        if _powershell(script):
            return 1
        print(f"✓ Tâche Windows « {NOM_TACHE} » créée : chaque jour à {h:02d}:{m:02d}.")
    elif sys.platform == "darwin":
        plist = _plist_mac()
        plist.parent.mkdir(parents=True, exist_ok=True)
        with open(plist, "wb") as f:
            plistlib.dump({"Label": LABEL_MAC, "ProgramArguments": [sys.executable, str(DOSSIER / "mise_a_jour.py")],
                           "WorkingDirectory": str(DOSSIER), "StartCalendarInterval": {"Hour": h, "Minute": m},
                           "StandardOutPath": str(DOSSIER / "data" / "planification.log"),
                           "StandardErrorPath": str(DOSSIER / "data" / "planification.log")}, f)
        subprocess.run(["launchctl", "unload", str(plist)], capture_output=True)
        r = subprocess.run(["launchctl", "load", "-w", str(plist)], capture_output=True, text=True)
        if r.returncode:
            print(r.stderr.strip() or r.stdout.strip())
            return 1
        print(f"✓ Tâche macOS « {LABEL_MAC} » créée : chaque jour à {h:02d}:{m:02d}.")
    else:
        print("Sous Linux, ajoutez cette ligne avec « crontab -e » :")
        print(f"  {m} {h} * * * cd '{DOSSIER}' && '{sys.executable}' mise_a_jour.py")
        return 1
    print("  Si l'ordinateur est éteint ou en veille à cette heure, elle s'exécute à son réveil.")
    print(f"  Suivi : {JOURNAL}")
    return 0


def deplanifier() -> int:
    if os.name == "nt":
        code = _powershell(f"Unregister-ScheduledTask -TaskName '{NOM_TACHE}' -Confirm:$false")
    elif sys.platform == "darwin":
        plist = _plist_mac()
        code = 1
        if plist.exists():
            subprocess.run(["launchctl", "unload", "-w", str(plist)], capture_output=True)
            plist.unlink()
            code = 0
    else:
        print("Sous Linux, supprimez la ligne avec « crontab -e ».")
        return 1
    print("✓ Planification supprimée." if code == 0 else "Planification introuvable ou suppression refusée.")
    return code


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Mise à jour quotidienne de la base finance")
    p.add_argument("--planifier", metavar="HH:MM", help="mise à jour automatique chaque jour à cette heure (ex. 18:30)")
    p.add_argument("--deplanifier", action="store_true", help="supprimer la mise à jour automatique")
    a = p.parse_args()
    if a.planifier:
        sys.exit(planifier(a.planifier))
    if a.deplanifier:
        sys.exit(deplanifier())
    sys.exit(mettre_a_jour())
