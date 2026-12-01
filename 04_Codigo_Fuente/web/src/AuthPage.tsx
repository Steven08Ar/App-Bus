import { useState } from "react";
import type { PrivacyPolicyVersion } from "./contracts";
import { useQuery } from "./hooks";
import { LegalLinks } from "./Legal";
import { session } from "./session";
import { t } from "./text";
import {
  ActionFeedback,
  field,
  formData,
  Loading,
  Notice,
  useAction,
} from "./ui";

export default function AuthPage({ registration }: { registration: boolean }) {
  const action = useAction();
  const [revision, setRevision] = useState(0);
  const policy = useQuery<PrivacyPolicyVersion>(
    registration ? "/privacy/policy-version" : null,
    undefined,
    revision,
    false,
  );
  const version = policy.data?.currentPrivacyPolicyVersion;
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
            if (registration && (!version || !data.has("accept"))) return;
            void action.run(async () => {
              await session.authenticate(
                registration ? "register" : "login",
                registration
                  ? {
                      ...credentials,
                      name: field(data, "name").trim(),
                      acceptedPrivacyVersion: version,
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
              {policy.loading && <Loading />}
              {policy.error && (
                <>
                  <Notice error>{policy.error}</Notice>
                  <button
                    type="button"
                    onClick={() => setRevision((value) => value + 1)}
                  >
                    {t.retry}
                  </button>
                </>
              )}
              {version && (
                <label className="check" key={version}>
                  <input type="checkbox" name="accept" required />
                  {t.acceptPolicyVersion(version)}
                </label>
              )}
            </fieldset>
          )}
          <ActionFeedback action={action} />
          <button
            className="primary"
            disabled={action.pending || (registration && !version)}
          >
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
