import { useState } from "react";
import type { Consents, User } from "./contracts";
import { policyVersion } from "./config";
import { useQuery } from "./hooks";
import { LegalLinks } from "./Legal";
import { session } from "./session";
import { date, roles, t } from "./text";
import {
  ActionFeedback,
  Dialog,
  Loading,
  Notice,
  field,
  formData,
  useAction,
} from "./ui";

function downloadJson(value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "app-bus-mis-datos.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Account({
  user,
  onExit,
}: {
  user: User;
  onExit: (message: string) => void;
}) {
  const profile = useAction();
  const consentsAction = useAction();
  const privacy = useAction();
  const removal = useAction();
  const [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const consents = useQuery<Consents>("/me/consents", undefined, revision);
  const version = consents.data?.currentPrivacyPolicyVersion;
  const accepted = consents.data?.items.some(
    (item) =>
      item.consentType === "PRIVACY_POLICY" &&
      item.version === version &&
      !item.revokedAt,
  );

  return (
    <main className="container account" id="contenido">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{roles[user.role]}</p>
          <h1>{t.account}</h1>
        </div>
      </header>
      <div className="account-grid">
        <section className="surface pane">
          <h2>{t.accountProfile}</h2>
          <p className="muted">{user.email}</p>
          <form
            className="form-stack"
            onSubmit={(event) => {
              const data = formData(event);
              const currentPassword = field(data, "current");
              const newPassword = field(data, "new");
              void profile.run(async () => {
                const updated = await session.request<User>(
                  "/me",
                  {
                    method: "PATCH",
                    body: {
                      name: field(data, "name").trim(),
                      ...(newPassword ? { currentPassword, newPassword } : {}),
                    },
                  },
                  !newPassword,
                );
                if (newPassword) {
                  session.clear();
                  onExit(t.passwordChanged);
                } else session.updateUser(updated);
              }, t.done);
            }}
          >
            <label>
              {t.name}
              <input
                name="name"
                defaultValue={user.name}
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
              />
            </label>
            <details>
              <summary>{t.changePassword}</summary>
              <div className="form-stack">
                <label>
                  {t.currentPassword}
                  <input
                    name="current"
                    type="password"
                    autoComplete="current-password"
                  />
                </label>
                <label>
                  {t.newPassword}
                  <input
                    name="new"
                    type="password"
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
              </div>
            </details>
            <ActionFeedback action={profile} />
            <button className="primary" disabled={profile.pending}>
              {profile.pending ? t.saving : t.save}
            </button>
          </form>
        </section>
        <section className="surface pane">
          <h2>{t.consents}</h2>
          <LegalLinks />
          {consents.loading && <Loading />}
          {consents.error && (
            <>
              <Notice error>{consents.error}</Notice>
              <button onClick={() => setRevision((value) => value + 1)}>
                {t.retry}
              </button>
            </>
          )}
          {consents.data &&
            (consents.data.items.length ? (
              <ul className="consent-list">
                {consents.data.items.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.consentType === "PRIVACY_POLICY"
                        ? t.policy
                        : t.shiftLocation}{" "}
                      · {item.version}
                    </strong>
                    <small>
                      {date(item.acceptedAt)} ·{" "}
                      {item.revokedAt
                        ? t.revokedOn + date(item.revokedAt)
                        : t.validConsent}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t.empty}</p>
            ))}
          {version &&
            !accepted &&
            (version === policyVersion ? (
              <form
                className="form-stack"
                onSubmit={(event) => {
                  const data = formData(event);
                  if (!data.has("accept")) return;
                  void consentsAction.run(async () => {
                    await session.request("/me/consents", {
                      method: "POST",
                      body: { consentType: "PRIVACY_POLICY", version },
                    });
                    setRevision((value) => value + 1);
                  }, t.consentSaved);
                }}
              >
                <label className="check">
                  <input type="checkbox" name="accept" required />
                  {t.acceptPolicyVersion(version)}
                </label>
                <ActionFeedback action={consentsAction} />
                <button disabled={consentsAction.pending}>
                  {t.recordConsent}
                </button>
              </form>
            ) : (
              <Notice error>{t.unavailablePolicy}</Notice>
            ))}
        </section>
        <section className="surface pane privacy-pane">
          <h2>{t.personalData}</h2>
          <p className="muted">{t.personalDataIntro}</p>
          <ActionFeedback action={privacy} />
          <div className="button-row">
            <button
              disabled={privacy.pending}
              onClick={() =>
                void privacy.run(
                  async () =>
                    downloadJson(await session.request("/me/privacy/export")),
                  t.downloadReady,
                )
              }
            >
              {t.downloadData}
            </button>
            <button
              className="danger-outline"
              onClick={() => setDeleting(true)}
            >
              {t.deleteAccount}
            </button>
          </div>
        </section>
      </div>
      {deleting && (
        <Dialog
          title={t.deleteAccount}
          onClose={() => {
            if (!removal.pending) setDeleting(false);
          }}
        >
          <p>{t.deleteAccountAlert}</p>
          <form
            className="form-stack"
            onSubmit={(event) => {
              const data = formData(event);
              const reason = field(data, "reason").trim();
              void removal.run(async () => {
                await session.request(
                  "/me/privacy/delete",
                  {
                    method: "POST",
                    body: {
                      currentPassword: field(data, "password"),
                      ...(reason ? { reason } : {}),
                    },
                  },
                  false,
                );
                session.clear();
                onExit(t.deletedAccount);
              });
            }}
          >
            <label>
              {t.currentPassword}
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </label>
            <label>
              {t.deleteReason}
              <textarea name="reason" maxLength={300} rows={3} />
            </label>
            <label className="check">
              <input type="checkbox" required />
              {t.confirmAccountDeletion}
            </label>
            <ActionFeedback action={removal} />
            <button className="danger" disabled={removal.pending}>
              {removal.pending ? t.saving : t.deletePermanently}
            </button>
          </form>
        </Dialog>
      )}
    </main>
  );
}
