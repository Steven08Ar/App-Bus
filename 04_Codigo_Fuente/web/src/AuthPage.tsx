import { policyVersion } from "./config";
import { LegalLinks } from "./Legal";
import { session } from "./session";
import { t } from "./text";
import { ActionFeedback, field, formData, useAction } from "./ui";

export default function AuthPage({ registration }: { registration: boolean }) {
  const action = useAction();
  const title = registration ? t.register : t.login;
  return (
    <main className="auth-layout" id="contenido">
      <aside className="auth-feature">
        <span className="brand-mark" aria-hidden="true">
          ▰
        </span>
        <div>
          <p className="eyebrow">{t.university}</p>
          <h1>{t.brand}</h1>
          <p>{t.accessIntro}</p>
        </div>
        <div className="auth-route" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      </aside>
      <section className="surface auth-card">
        <h2>{title}</h2>
        <form
          className="form-stack"
          onSubmit={(event) => {
            const data = formData(event);
            const credentials = {
              email: field(data, "email"),
              password: field(data, "password"),
            };
            if (registration && !data.has("accept")) return;
            void action.run(async () => {
              await session.authenticate(
                registration ? "register" : "login",
                registration
                  ? {
                      ...credentials,
                      name: field(data, "name").trim(),
                      acceptedPrivacyVersion: policyVersion,
                    }
                  : credentials,
              );
              window.location.hash = "/";
            });
          }}
        >
          {registration && (
            <label>
              {t.name}
              <input
                name="name"
                autoComplete="name"
                required
                minLength={2}
                maxLength={120}
              />
            </label>
          )}
          <label>
            {t.email}
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
          <label>
            {t.password}
            <input
              name="password"
              type="password"
              autoComplete={registration ? "new-password" : "current-password"}
              minLength={registration ? 8 : undefined}
              maxLength={128}
              required
            />
          </label>
          {registration && (
            <fieldset>
              <legend>{t.policy}</legend>
              <LegalLinks />
              <label className="check">
                <input type="checkbox" name="accept" required />
                {t.acceptPolicyVersion(policyVersion)}
              </label>
            </fieldset>
          )}
          <ActionFeedback action={action} />
          <button className="primary" disabled={action.pending}>
            {action.pending ? t.loading : title}
          </button>
        </form>
        <a href={registration ? "#/ingresar" : "#/registro"}>
          {registration ? t.login : t.register}
        </a>
      </section>
    </main>
  );
}
