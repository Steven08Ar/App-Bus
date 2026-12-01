import { lazy, Suspense, useEffect, useState } from "react";
import type { Theme } from "./config";
import Account from "./Account";
import AuthPage from "./AuthPage";
import { useHash, useSession } from "./hooks";
import Legal, { LegalLinks } from "./Legal";
import { session } from "./session";
import { t } from "./text";
import { Loading, Notice } from "./ui";

const Passenger = lazy(() => import("./Passenger"));
const QrPage = lazy(() => import("./QrPage"));
const Admin = lazy(() => import("./admin/Admin"));

function initialTheme(): Theme {
  try {
    const stored = window.localStorage.getItem("app-bus.theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* preferencias no disponibles */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export default function App() {
  const path = useHash();
  const publicPath = window.location.pathname.replace(/\/$/, "");
  const publicPage = publicPath === "/privacidad" || publicPath === "/soporte";
  const currentPath = publicPage ? publicPath : path;
  const { user, phase } = useSession();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [message, setMessage] = useState("");
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!publicPage) void session.restore();
  }, [publicPage]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("app-bus.theme", theme);
    } catch {
      /* preferencias no disponibles */
    }
  }, [theme]);
  const legal =
    currentPath === "/privacidad"
      ? "policy"
      : currentPath === "/soporte"
        ? "support"
        : currentPath === "/autorizacion"
          ? "authorization"
          : null;
  const onExit = (notice: string) => {
    setMessage(notice);
    window.location.hash = "/ingresar";
  };
  const canSeeMap = user?.role === "USUARIO" || user?.role === "ADMIN";
  const adminPath = path === "/admin" || path.startsWith("/admin/");
  const nav = (href: string, label: string, active = href === path) => (
    <a href={"#" + href} aria-current={active ? "page" : undefined}>
      {label}
    </a>
  );

  return (
    <>
      <a
        className="skip"
        href="#contenido"
        onClick={(event) => {
          event.preventDefault();
          const target = document.getElementById("contenido");
          if (target) {
            target.tabIndex = -1;
            target.focus();
          }
        }}
      >
        {t.skipContent}
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/#/">
            <span className="brand-mark" aria-hidden="true">
              ▰
            </span>
            <span>
              {t.brand}
              <small>{t.university}</small>
            </span>
          </a>
          {user && !legal && (
            <nav className="topnav" aria-label={t.mainNavigation}>
              {canSeeMap &&
                nav(
                  "/",
                  t.map,
                  !adminPath && !["/cuenta", "/qr"].includes(path),
                )}
              {user.role === "USUARIO" && nav("/qr", t.qr)}
              {user.role === "ADMIN" && nav("/admin", t.admin, adminPath)}
              {nav("/cuenta", t.account)}
            </nav>
          )}
          <div className="top-actions">
            <button
              className="quiet theme-toggle"
              type="button"
              aria-label={theme === "light" ? t.dark : t.light}
              onClick={() =>
                setTheme((current) => (current === "light" ? "dark" : "light"))
              }
            >
              <span aria-hidden="true">{theme === "light" ? "◐" : "☀"}</span>
            </button>
            {user && !legal && (
              <button
                className="quiet"
                disabled={closing}
                onClick={() => {
                  setClosing(true);
                  void session
                    .logout()
                    .then(() => onExit(t.signedOut))
                    .catch(() => onExit(t.logoutNotConfirmed))
                    .finally(() => setClosing(false));
                }}
              >
                {t.exit}
              </button>
            )}
          </div>
        </div>
      </header>
      {!user && message && !legal && (
        <div className="container narrow">
          <Notice>{message}</Notice>
        </div>
      )}
      <Suspense
        fallback={
          <main className="container" id="contenido">
            <Loading />
          </main>
        }
      >
        {legal ? (
          <Legal kind={legal} />
        ) : phase === "checking" ? (
          <main className="container" id="contenido">
            <Loading />
          </main>
        ) : phase === "unavailable" ? (
          <main className="container narrow" id="contenido">
            <Notice error>{t.network}</Notice>
            <button onClick={() => void session.restore()}>
              {t.retry}
            </button>{" "}
            <button onClick={() => session.clear()}>{t.login}</button>
          </main>
        ) : !user ? (
          <AuthPage
            key={path === "/registro" ? "register" : "login"}
            registration={path === "/registro"}
          />
        ) : adminPath ? (
          user.role === "ADMIN" ? (
            <Admin path={path} theme={theme} />
          ) : (
            <main className="container narrow" id="contenido">
              <Notice error>{t.adminRequired}</Notice>
              <a href="#/">{t.map}</a>
            </main>
          )
        ) : path === "/qr" && user.role === "USUARIO" ? (
          <QrPage />
        ) : path === "/cuenta" || !canSeeMap ? (
          <Account key={user.id} user={user} onExit={onExit} />
        ) : (
          <Passenger theme={theme} />
        )}
      </Suspense>
      <footer className="site-footer container">
        <span>{t.brand}</span>
        <LegalLinks support />
      </footer>
    </>
  );
}
