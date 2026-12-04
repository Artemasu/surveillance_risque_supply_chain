// Mode d'affichage de l'application : « client » (vue simplifiée pour un public non technique) ou « dev »
// (interface complète : scénarios, LLM, graphes, volets, base). Le choix est mémorisé dans le navigateur.
import { useEffect, useState } from "react";

export type UiMode = "client" | "dev";

const CLE = "aegis.ui";
const EVENEMENT = "aegis-ui";

function lire(): UiMode {
  try {
    return localStorage.getItem(CLE) === "dev" ? "dev" : "client";
  } catch {
    return "client";
  }
}

export function setUiMode(m: UiMode) {
  try {
    localStorage.setItem(CLE, m);
  } catch {
    /* stockage indisponible : le choix ne survivra pas au rechargement */
  }
  window.dispatchEvent(new Event(EVENEMENT));
  window.scrollTo({ top: 0 });
}

export function useUiMode(): [UiMode, (m: UiMode) => void] {
  const [mode, setMode] = useState<UiMode>(lire);
  useEffect(() => {
    const maj = () => setMode(lire());
    window.addEventListener(EVENEMENT, maj);
    window.addEventListener("storage", maj);
    return () => {
      window.removeEventListener(EVENEMENT, maj);
      window.removeEventListener("storage", maj);
    };
  }, []);
  return [mode, setUiMode];
}
