"""
finance_dashboard.py — Tableau de bord de l'agent finance (Projet 6)

Affiche les résultats calculés par finance_signaux.ipynb (dossier sorties/) :
fournisseurs et signaux du jour, crises de validation, historique de chaque signal, règles suivies.

Lancement :
    streamlit run finance_dashboard.py
"""
from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

SORTIES = Path(__file__).parent / "sorties"

st.set_page_config(page_title="Agent finance · Projet 6", layout="wide")


@st.cache_data
def lire(nom: str, **kwargs) -> pd.DataFrame:
    chemin = SORTIES / f"{nom}.csv"
    return pd.read_csv(chemin, **kwargs) if chemin.exists() else pd.DataFrame()


def oui(x) -> bool:
    return str(x).strip().lower() in ("true", "1", "oui")


fournisseurs = lire("finance_fournisseurs")
alertes = lire("finance_alertes_live")
validation = lire("finance_validation_cas")
seuils = lire("finance_seuils")
episodes = lire("finance_episodes_par_an", index_col=0)
regles = lire("finance_regles")

st.title("Agent finance : signaux de crise chez les fournisseurs")

if fournisseurs.empty and validation.empty:
    st.warning("Le dossier sorties/ est vide : il se remplit en exécutant finance_signaux.ipynb.")
    st.stop()

# Chiffres clés
nb_f = int(fournisseurs["en_alerte"].map(oui).sum()) if len(fournisseurs) else 0
nb_s = int(alertes["en_alerte"].map(oui).sum()) if len(alertes) else 0
detectes = validation[validation["alerte_avant_impact"].map(oui)] if len(validation) else validation
c1, c2, c3, c4 = st.columns(4)
c1.metric("Fournisseurs en alerte", f"{nb_f} / {len(fournisseurs)}")
c2.metric("Signaux de marché en alerte", f"{nb_s} / {len(alertes)}")
c3.metric("Crises vues à l'avance", f"{detectes['cas'].nunique() if len(detectes) else 0} / {validation['cas'].nunique() if len(validation) else 0}")
c4.metric("Meilleure avance", f"{int(detectes['jours_avance'].max())} jours" if len(detectes) else "-")

onglet1, onglet2, onglet3, onglet4 = st.tabs(["Aujourd'hui", "Crises passées", "Signaux", "Règles"])

# --------------------------------------------------------------------------
with onglet1:
    st.subheader("Fournisseurs")
    if len(fournisseurs):
        f = fournisseurs.copy()
        f.insert(0, "état", f["en_alerte"].map(lambda x: "🔴 alerte" if oui(x) else "🟢 normal"))
        f = f.drop(columns=["en_alerte"])
        texte = f.select_dtypes(exclude="number").columns
        f[texte] = f[texte].fillna("")
        st.dataframe(f, hide_index=True, width="stretch")
    st.subheader("Signaux de marché")
    if len(alertes):
        a = alertes.copy()
        a.insert(0, "état", a["en_alerte"].map(lambda x: "🔴 alerte" if oui(x) else "🟢 normal"))
        colonnes = [c for c in ["état", "nom", "famille", "date_valeur", "indicateur", "seuil", "impact"] if c in a]
        st.dataframe(a[colonnes].sort_values("état", ascending=False), hide_index=True, width="stretch")
        st.caption("indicateur : variation en % sur la période du signal (niveau pour le GSCPI) ; "
                   "alerte quand l'indicateur dépasse son seuil.")

# --------------------------------------------------------------------------
with onglet2:
    st.subheader("Jours d'avance sur chaque crise")
    if len(validation):
        v = validation.copy()
        v["résultat"] = v.apply(lambda r: f"alerte {int(r.jours_avance)} j avant" if oui(r.alerte_avant_impact)
                                else "pas d'alerte avant l'impact", axis=1)
        graphe = v[v["alerte_avant_impact"].map(oui)].assign(libelle=lambda d: d["cas"] + " · " + d["signal"])
        if len(graphe):
            st.altair_chart(
                alt.Chart(graphe).mark_bar(color="#2a78d6").encode(
                    x=alt.X("jours_avance:Q", title="jours d'avance avant l'impact"),
                    y=alt.Y("libelle:N", title=None, sort="-x"),
                    tooltip=["cas", "signal", "type", "debut_episode", "impact", "jours_avance"]),
                width="stretch")
        st.dataframe(v[["cas", "signal", "type", "impact", "debut_episode", "résultat", "note"]].astype(str).replace("nan", ""),
                     hide_index=True, width="stretch")
    if len(episodes):
        st.subheader("Bruit : épisodes d'alerte par an")
        e = episodes.reset_index().rename(columns={"index": "signal"})
        st.altair_chart(
            alt.Chart(e).mark_bar(color="#eb6834").encode(
                x=alt.X("episodes_par_an:Q", title="épisodes d'alerte par an"),
                y=alt.Y("signal:N", title=None, sort="-x"),
                tooltip=["signal", "episodes_par_an", "total_jours_en_alerte_par_an"]),
            width="stretch")

# --------------------------------------------------------------------------
with onglet3:
    jours = lire("finance_indicateurs_journaliers", parse_dates=["date"])
    if jours.empty:
        st.info("finance_indicateurs_journaliers.csv absent.")
    else:
        noms = dict(zip(seuils["signal"], seuils["nom"])) if len(seuils) else {}
        signaux = [c for c in jours.columns if f"alerte_{c}" in jours.columns]
        choix = st.selectbox("Signal", signaux, format_func=lambda s: noms.get(s, s))
        debut, fin = jours["date"].min().date(), jours["date"].max().date()
        periode = st.slider("Période", min_value=debut, max_value=fin,
                            value=(max(debut, pd.Timestamp("2020-01-01").date()), fin), format="YYYY-MM")
        d = jours[(jours["date"].dt.date >= periode[0]) & (jours["date"].dt.date <= periode[1])]
        d = d[["date", choix, f"alerte_{choix}"]].dropna(subset=[choix]).rename(columns={choix: "valeur", f"alerte_{choix}": "alerte"})
        d["alerte"] = d["alerte"].map(oui)
        ligne = alt.Chart(d).mark_line(color="#2a78d6").encode(
            x=alt.X("date:T", title=None), y=alt.Y("valeur:Q", title="indicateur"))
        points = alt.Chart(d[d["alerte"]]).mark_circle(color="#d62728", size=30).encode(
            x="date:T", y="valeur:Q", tooltip=["date:T", alt.Tooltip("valeur:Q", format=".1f")])
        couches = [ligne, points]
        s = seuils.set_index("signal")["seuil"].get(choix) if len(seuils) else None
        if s is not None and pd.notna(s):
            couches.append(alt.Chart(pd.DataFrame({"seuil": [s]})).mark_rule(color="#eb6834", strokeDash=[6, 4]).encode(y="seuil:Q"))
        st.altair_chart(alt.layer(*couches), width="stretch")
        st.caption(f"Ligne bleue : indicateur · tirets orange : seuil d'alerte ({s if s is not None else '-'}) · "
                   f"points rouges : jours en alerte ({int(d['alerte'].sum())} sur la période).")

# --------------------------------------------------------------------------
with onglet4:
    if regles.empty:
        st.info("finance_regles.csv absent.")
    else:
        r = regles.copy()
        r["publication"] = pd.to_datetime(r["publication"], errors="coerce")
        zones = st.multiselect("Zone", sorted(r["zone"].dropna().unique()), default=sorted(r["zone"].dropna().unique()))
        r = r[r["zone"].isin(zones)].sort_values("publication", ascending=False)
        r["publication"] = r["publication"].dt.date
        st.dataframe(r[[c for c in ["zone", "famille", "publication", "entree_en_vigueur", "delai_jours", "titre", "url"] if c in r]],
                     hide_index=True, width="stretch",
                     column_config={"url": st.column_config.LinkColumn("source")})
        st.caption("delai_jours : jours entre la publication d'une règle et son entrée en vigueur.")

st.caption("Données : sorties/ produites par finance_signaux.ipynb.")
