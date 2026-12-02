// Typographie française de la vitrine : pas de petit mot seul en fin de ligne, pas de « : » ou « ? » rejeté
// au début de la ligne suivante, nombre jamais séparé de son unité.
// Complète `text-wrap: pretty` / `balance` (index.css), qui équilibre les lignes mais ignore ces règles.

const INSECABLE = "\u00A0";        // espace insécable
const FINE = "\u202F";             // espace fine insécable, avant ; ! ? et dans les guillemets

// mots courts qui ne doivent jamais finir une ligne : ils restent collés au mot suivant
const COURTS = ["à", "a", "au", "aux", "de", "des", "du", "la", "le", "les", "un", "une", "et", "en", "ou", "sa", "son", "ses", "sur", "par", "pour", "ne", "ni", "que", "qui", "vos", "votre", "nos", "notre", "leur", "leurs", "chaque", "avec", "sans", "dans", "y"];
const RE_COURTS = new RegExp(`(^|[\\s(«${INSECABLE}])(${COURTS.join("|")}) `, "giu");

/** Remplace les espaces qui ne doivent pas permettre de retour à la ligne. */
export function insec(texte: string): string {
  return texte
    .replace(RE_COURTS, (_, avant: string, mot: string) => `${avant}${mot}${INSECABLE}`)
    .replace(RE_COURTS, (_, avant: string, mot: string) => `${avant}${mot}${INSECABLE}`)   // deux mots courts de suite
    .replace(/ ([:])/g, `${INSECABLE}$1`)
    .replace(/ ([;!?»])/g, `${FINE}$1`)
    .replace(/« /g, `«${FINE}`)
    .replace(/(\d) (%|jours?|minutes?|°C|km)/g, `$1${INSECABLE}$2`);
}
