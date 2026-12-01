import policy from "./legal/POLITICA_PRIVACIDAD.md?raw";
import authorization from "./legal/AUTORIZACION_TRATAMIENTO_DATOS.md?raw";
import { t } from "./text";
export function LegalLinks() {
  return (
    <span className="legal-links">
      <a href="#/privacidad" target="_blank" rel="noopener">
        {t.policy} ({t.draft.toLowerCase()})
      </a>
      <a href="#/autorizacion" target="_blank" rel="noopener">
        {t.authorization} ({t.draft.toLowerCase()})
      </a>
    </span>
  );
}
export default function Legal({ kind }: { kind: "policy" | "authorization" }) {
  return (
    <main className="container legal-document" id="contenido">
      <a href="#/">{t.brand}</a>
      <h1>{t[kind]}</h1>
      <p className="badge">{t.draft} · Pendiente de revisión legal</p>
      <pre tabIndex={0}>{kind === "policy" ? policy : authorization}</pre>
    </main>
  );
}
