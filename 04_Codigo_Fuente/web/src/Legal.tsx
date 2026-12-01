import policy from "./legal/POLITICA_PRIVACIDAD.md?raw";
import authorization from "./legal/AUTORIZACION_TRATAMIENTO_DATOS.md?raw";
import { t } from "./text";
export function LegalLinks({ support = false }: { support?: boolean }) {
  return (
    <span className="legal-links">
      <a href="/privacidad" target="_blank" rel="noopener">
        {t.policy} ({t.draft.toLowerCase()})
      </a>
      <a href="/#/autorizacion" target="_blank" rel="noopener">
        {t.authorization} ({t.draft.toLowerCase()})
      </a>
      {support && (
        <a href="/soporte">
          {t.support} ({t.draft.toLowerCase()})
        </a>
      )}
    </span>
  );
}
export default function Legal({
  kind,
}: {
  kind: "policy" | "authorization" | "support";
}) {
  return (
    <main className="container legal-document" id="contenido">
      <h1>{t[kind]}</h1>
      <p className="badge">BORRADOR · Pendiente de revisión humana y legal</p>
      {kind === "support" ? (
        <section className="surface pane support-document">
          <h2>Cuenta y datos personales</h2>
          <p>
            Desde Mi cuenta puedes descargar tus datos o solicitar la
            eliminación de tu cuenta.
          </p>
          <p>
            <a href="/#/cuenta">Ir a Mi cuenta</a>
          </p>
          <h2>Consultas y reportes</h2>
          <p>
            El canal oficial de soporte y privacidad está por definir. Los
            términos de uso y la política de privacidad están sujetos a revisión
            antes de publicarse como documentos definitivos.
          </p>
          <p>
            <a href="/privacidad">Leer la política de privacidad</a>
          </p>
        </section>
      ) : (
        <pre tabIndex={0}>{kind === "policy" ? policy : authorization}</pre>
      )}
    </main>
  );
}
