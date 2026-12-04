"""Archive des collectes live : chaque événement collecté est gardé une seule fois, puis rejoué sur une plage de dates.

Pourquoi une table à part : les agents numérotent leurs événements médias par exécution (evt_0001, evt_0002...),
si bien que la table `events` de l'historique écrase d'une collecte à l'autre des articles différents portant le
même numéro. L'archive donne à chaque événement une clé stable et ne garde jamais deux fois le même article.

Clés et doublons
    médias   un article est reconnu par son identifiant de source (URL hachée) ET par son titre normalisé (sans
             accents, ponctuation ni suffixe « - Reuters ») : le même article reçu par Google News puis par un flux
             RSS, ou collecté deux jours de suite, rejoint l'événement existant au lieu d'en créer un second.
    météo    une prévision est gardée par site, jour prévu et jour d'émission : la prévision du 4 pour le 7 et celle
             du 5 pour le 7 sont deux connaissances différentes ; au replay, seule la plus récente compte.
    finance  identifiant de l'événement (instrument et date de la mesure), déjà stable ; au replay, la dernière
             valeur connue de chaque instrument.

Ce qui est visible un jour J du replay (même fenêtre que le direct, `settings.lookback_days`) :
    médias et météo  événements datés entre J - 6 et J (date de parution, date d'émission de la prévision) ;
    finance          dernière mesure de chaque instrument à J (marchés : 14 jours au plus, indicateurs mensuels :
                     120 jours), sanctions et procédures en cours quelle que soit leur date.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import unicodedata
from datetime import date, timedelta
from typing import Iterable, Optional

import pandas as pd

from src.config import settings
from src.schemas.events import NormalizedEvent
from src.storage import db

log = logging.getLogger("supplychain.archive")

SCHEMA = """
CREATE TABLE IF NOT EXISTS archive_events (
    topology VARCHAR, event_key VARCHAR, agent VARCHAR, type VARCHAR, date DATE, series VARCHAR, kind VARCHAR,
    payload JSON, extractor VARCHAR, first_collected DATE, last_collected DATE, n_collected INTEGER,
    PRIMARY KEY (topology, event_key));
CREATE TABLE IF NOT EXISTS archive_meta (cle VARCHAR PRIMARY KEY, valeur VARCHAR);
CREATE TABLE IF NOT EXISTS archive_articles (
    topology VARCHAR, article_key VARCHAR, event_key VARCHAR, source_id VARCHAR, title VARCHAR, published VARCHAR,
    PRIMARY KEY (topology, article_key));
"""

MAX_RANGE_DAYS = 92                       # trois mois : au-delà, le recalcul jour par jour devient long
PERSISTENT_FINANCE = {"sanction", "procedure"}
FINANCE_MAX_AGE = {"signal": 120}         # indicateurs mensuels ; marchés et bourse : 14 jours
_SUFFIXE_SOURCE = re.compile(r"\s+[-–|]\s+[^-–|]{2,40}$")


def _h(texte: str) -> str:
    return hashlib.sha1(texte.encode("utf-8")).hexdigest()[:16]


def titre_normalise(titre: str) -> str:
    """Titre comparable d'une source à l'autre : sans suffixe de source, accents, casse ni ponctuation."""
    t = _SUFFIXE_SOURCE.sub("", titre or "")
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", t)).strip()


def cles_article(source_id: str, titre: str) -> list[str]:
    cles = [f"src:{source_id}"] if source_id else []
    norm = titre_normalise(titre)
    if len(norm) >= 12:                   # un titre trop court ne suffit pas à reconnaître un article
        cles.append(f"tit:{_h(norm)}")
    return cles


def _serie_et_cle(ev: NormalizedEvent) -> tuple[str, Optional[str], Optional[str]]:
    """(clé de l'événement, série, nature) pour la météo et la finance."""
    if ev.meta.agent == "weather" and ev.weather is not None:
        serie = ev.weather.source_id or ev.event.id
        return f"wx_{_h(f'{serie}|{ev.date}')}", serie, "prevision" if getattr(ev.weather, "forecast", False) else "releve"
    if ev.meta.agent == "finance" and ev.finance is not None:
        f = ev.finance
        return ev.event.id, getattr(f, "instrument", None) or ev.event.id, getattr(f, "kind", None)
    return ev.event.id, None, None


def _un(curseur):
    """Première ligne d'une requête, résultat lu jusqu'au bout (DuckDB refuse un résultat inachevé)."""
    lignes = curseur.fetchall()
    return lignes[0] if lignes else None


def _schema(con) -> None:
    con.execute(SCHEMA)


# --------------------------------------------------------------------------- écriture
def store(topology: str, collected_on: str, events: Iterable[NormalizedEvent], con=None) -> dict:
    """Ajoute une collecte à l'archive. Renvoie {nouveaux, fusionnes, doublons} (articles ou événements)."""
    events = list(events)
    if not events:
        return {"nouveaux": 0, "fusionnes": 0, "doublons": 0}
    if con is None:
        with db.connect() as c:
            return store(topology, collected_on, events, c)
    _schema(con)
    jour = date.fromisoformat(collected_on[:10])
    stats = {"nouveaux": 0, "fusionnes": 0, "doublons": 0}

    # articles déjà connus, en une requête
    toutes = sorted({k for ev in events if ev.meta.agent == "media" for m in ev.media for k in cles_article(m.source_id, m.titre)})
    connus: dict[str, str] = {}
    if toutes:
        connus = dict(con.execute(
            f"SELECT article_key, event_key FROM archive_articles WHERE topology=? AND article_key IN ({','.join('?' * len(toutes))})",
            [topology, *toutes]).fetchall())

    lignes: dict[str, dict] = {}          # événements écrits par cette collecte, par clé
    articles: list[dict] = []

    def existant(cle: str) -> Optional[dict]:
        if cle in lignes:
            return lignes[cle]
        r = _un(con.execute("SELECT agent, type, date, series, kind, payload, extractor, first_collected, n_collected "
                        "FROM archive_events WHERE topology=? AND event_key=?", [topology, cle]))
        if r is None:
            return None
        return {"topology": topology, "event_key": cle, "agent": r[0], "type": r[1], "date": r[2], "series": r[3],
                "kind": r[4], "payload": json.loads(r[5]), "extractor": r[6], "first_collected": r[7],
                "last_collected": jour, "n_collected": (r[8] or 0) + 1, "_ancien": True}

    def nouvelle(cle: str, ev: NormalizedEvent, serie, nature) -> dict:
        payload = ev.model_dump(mode="json")
        payload["event"]["id"] = cle
        return {"topology": topology, "event_key": cle, "agent": ev.meta.agent, "type": ev.event.type, "date": ev.date,
                "series": serie, "kind": nature, "payload": payload, "extractor": ev.meta.extractor,
                "first_collected": jour, "last_collected": jour, "n_collected": 1}

    for ev in events:
        if ev.meta.agent == "media":
            par_article = [(m, cles_article(m.source_id, m.titre)) for m in ev.media]
            cibles = [connus[k] for _, ks in par_article for k in ks if k in connus]
            if cibles:
                cible = existant(cibles[0])
                if cible is None:                         # article orphelin (événement supprimé) : on repart de zéro
                    cibles = []
                    for _, ks in par_article:
                        for k in ks:
                            connus.pop(k, None)
            if cibles:
                ajout = [m for m, ks in par_article if not any(k in connus for k in ks)]
                if ajout:
                    cible["payload"]["media"].extend(m.model_dump(mode="json") for m in ajout)
                    stats["fusionnes"] += len(ajout)
                # extraction LLM plus riche que la baseline : elle remplace la description, les articles restent
                if ev.meta.extractor != "baseline" and cible["extractor"] == "baseline":
                    neuf = ev.model_dump(mode="json")
                    for champ in ("event", "location", "entities", "meta", "donnees_manquantes"):
                        cible["payload"][champ] = neuf[champ]
                    cible["payload"]["event"]["id"] = cible["event_key"]
                    cible["type"], cible["extractor"] = ev.event.type, ev.meta.extractor
                stats["doublons"] += len(par_article) - len(ajout)
            else:
                ks0 = sorted(k for _, ks in par_article for k in ks) or [ev.event.label]
                cible = nouvelle(f"med_{_h('|'.join(ks0))}", ev, None, None)
                ajout = [m for m, _ in par_article]
                stats["nouveaux"] += 1
            lignes[cible["event_key"]] = cible
            for m, ks in par_article:
                if m in ajout:
                    for k in ks:
                        if k not in connus:
                            connus[k] = cible["event_key"]
                            articles.append({"topology": topology, "article_key": k, "event_key": cible["event_key"],
                                             "source_id": m.source_id, "title": m.titre, "published": m.date})
        else:
            cle, serie, nature = _serie_et_cle(ev)
            ancien = existant(cle)
            if ancien is not None:
                stats["doublons"] += 1
                if ev.meta.agent == "weather":            # même jour d'émission : la prévision la plus récente
                    neuf = nouvelle(cle, ev, serie, nature)
                    ancien["payload"] = neuf["payload"]
                lignes[cle] = ancien
            else:
                lignes[cle] = nouvelle(cle, ev, serie, nature)
                stats["nouveaux"] += 1

    if lignes:
        def valeur(k, v):
            if k == "payload":
                return json.dumps(v, ensure_ascii=False)
            if k in ("date", "first_collected", "last_collected"):
                return str(v)[:10] if v else None      # dates de types mêlés (base / collecte) : texte ISO
            return v
        df = pd.DataFrame([{k: valeur(k, v) for k, v in r.items() if not k.startswith("_")} for r in lignes.values()])
        db.upsert("archive_events", df, con)
    if articles:
        db.upsert("archive_articles", pd.DataFrame(articles).drop_duplicates(["topology", "article_key"]), con)
    return stats


_REPRISE_FAITE: set[str] = set()         # bases déjà reprises (une fois par fichier et par processus)


def reprise_historique(con=None) -> int:
    """Une seule fois : verse dans l'archive les événements live déjà enregistrés dans la table `events`."""
    base = str(settings.db_path)
    if base in _REPRISE_FAITE:
        return 0
    if con is None:
        with db.connect() as c:
            return reprise_historique(c)
    _schema(con)
    _REPRISE_FAITE.add(base)
    if _un(con.execute("SELECT valeur FROM archive_meta WHERE cle='reprise_events'")):
        return 0                                          # déjà faite (l'anti-doublon la rendrait de toute façon sans effet)
    lignes = con.execute("SELECT topology, payload, first_seen FROM events WHERE mode='live' ORDER BY first_seen").fetchall()
    n = 0
    par_jour: dict[tuple[str, str], list[NormalizedEvent]] = {}
    for topo, payload, vu in lignes:
        try:
            ev = NormalizedEvent.model_validate(json.loads(payload))
        except Exception:                                 # ancien format : ignoré, l'archive reste cohérente
            continue
        par_jour.setdefault((topo, str(vu)[:10]), []).append(ev)
    for (topo, jour), evs in sorted(par_jour.items(), key=lambda x: x[0][1]):
        store(topo, jour, evs, con)
        n += len(evs)
    con.execute("INSERT OR REPLACE INTO archive_meta VALUES ('reprise_events', ?)", [str(n)])
    if n:
        log.info("archive : %d événement(s) repris de l'historique des exécutions", n)
    return n


# --------------------------------------------------------------------------- lecture
def load_range(topology: str, start: date, end: date) -> list[dict]:
    """Événements archivés utiles pour rejouer [start, end] (fenêtre de collecte et finance comprises)."""
    with db.connect() as con:
        _schema(con)
        reprise_historique(con)
        debut = start - timedelta(days=max(settings.lookback_days, 1) - 1)
        rows = con.execute(
            "SELECT agent, date, series, kind, payload FROM archive_events WHERE topology=? AND date <= ? "
            "AND (date >= ? OR agent='finance') ORDER BY date, event_key",
            [topology, end, debut]).fetchall()
    out = []
    for agent, d, serie, nature, payload in rows:
        try:
            out.append({"agent": agent, "date": d, "series": serie, "kind": nature,
                        "event": NormalizedEvent.model_validate(json.loads(payload))})
        except Exception as e:
            log.warning("événement archivé illisible ignoré : %s", e)
    return out


def visible_on(rows: list[dict], jour: date) -> list[NormalizedEvent]:
    """Ce qu'une collecte live faite le jour `jour` aurait vu (voir la docstring du module)."""
    fenetre = jour - timedelta(days=max(settings.lookback_days, 1) - 1)
    out: list[NormalizedEvent] = []
    derniers: dict[tuple[str, str], dict] = {}
    for r in rows:
        d = r["date"]
        if d is None or d > jour:
            continue
        if r["agent"] == "media":
            if d >= fenetre:
                out.append(r["event"])
        elif r["agent"] == "weather":
            if d >= fenetre:
                cle = ("weather", r["series"])
                if cle not in derniers or d >= derniers[cle]["date"]:
                    derniers[cle] = r
        else:
            nature = r["kind"] or ""
            age = (jour - d).days
            if nature in PERSISTENT_FINANCE or age <= FINANCE_MAX_AGE.get(nature, 14):
                cle = ("finance", r["series"])
                if cle not in derniers or d >= derniers[cle]["date"]:
                    derniers[cle] = r
    return out + [r["event"] for r in derniers.values()]


def bounds(topology: str) -> dict:
    """Période couverte par l'archive d'une chaîne, pour borner le choix des dates."""
    try:
        with db.connect() as con:
            _schema(con)
            reprise_historique(con)
            r = _un(con.execute(
                "SELECT min(date) FILTER (WHERE agent <> 'finance'), max(date) FILTER (WHERE agent <> 'finance'), "
                "min(first_collected), max(last_collected), count(*) FROM archive_events WHERE topology=?",
                [topology]))
            agents = dict(con.execute("SELECT agent, count(*) FROM archive_events WHERE topology=? GROUP BY 1",
                                      [topology]).fetchall())
            n_articles = _un(con.execute("SELECT count(DISTINCT source_id) FROM archive_articles WHERE topology=?",
                                     [topology]))[0]
    except db.StorageUnavailable:
        return {"ready": False, "first": None, "last": None, "n_events": 0, "n_articles": 0, "agents": {}}
    iso = lambda d: d.isoformat() if d else None
    return {"ready": bool(r[4]), "first": iso(r[0]), "last": iso(r[1]), "first_collected": iso(r[2]),
            "last_collected": iso(r[3]), "n_events": r[4], "n_articles": n_articles, "agents": agents,
            "max_days": MAX_RANGE_DAYS}
