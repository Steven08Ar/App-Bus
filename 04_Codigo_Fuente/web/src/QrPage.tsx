import { useEffect, useState } from "react";
import { toDataURL } from "qrcode";
import { ApiError, errorText } from "./api";
import type { Qr } from "./contracts";
import { session } from "./session";
import { t } from "./text";
import { Loading, Notice } from "./ui";

let retryAfter = 0;
export function qrRetryDelay(error: ApiError) {
  return Math.max(1000, error.retryAfterMs ?? 60000);
}

type Code = { image: string; until: number };
export default function QrPage() {
  const [code, setCode] = useState<Code>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const active = new AbortController();
    let next: ReturnType<typeof setTimeout>;
    function schedule(delay: number) {
      next = setTimeout(() => setAttempt((value) => value + 1), delay);
    }
    async function load() {
      const start = Date.now();
      if (start < retryAfter) {
        setPending(false);
        setError(t.qrRateLimit);
        schedule(retryAfter - start);
        return;
      }
      setPending(true);
      setError(undefined);
      setCode(undefined);
      try {
        const qr = await session.request<Qr>("/qr/token", {
          method: "POST",
          body: {},
          signal: active.signal,
        });
        const ttl = Math.min(
          qr.ttlSeconds * 1000,
          Date.parse(qr.expiresAt) - Date.parse(qr.issuedAt),
        );
        if (!Number.isFinite(ttl) || ttl <= 0)
          throw new Error(t.invalidResponse);
        const image = await toDataURL(qr.qrToken, {
          width: 320,
          margin: 4,
          errorCorrectionLevel: "M",
        });
        if (active.signal.aborted) return;
        const until = start + ttl;
        setCode({ image, until });
        setNow(Date.now());
        schedule(Math.max(500, until - Date.now()));
      } catch (reason) {
        if (active.signal.aborted) return;
        setError(errorText(reason));
        if (reason instanceof ApiError && reason.statusCode === 429) {
          const delay = qrRetryDelay(reason);
          retryAfter = Date.now() + delay;
          schedule(delay);
        }
      } finally {
        if (!active.signal.aborted) setPending(false);
      }
    }
    void load();
    return () => {
      active.abort();
      clearTimeout(next);
    };
  }, [attempt]);
  const seconds = code ? Math.max(0, Math.ceil((code.until - now) / 1000)) : 0;
  const cooldown = Math.max(0, Math.ceil((retryAfter - now) / 1000));

  return (
    <main className="container narrow" id="contenido">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{t.boarding}</p>
          <h1>{t.qr}</h1>
        </div>
      </header>
      <section className="surface qr-card">
        <h2>{t.qrPrompt}</h2>
        {pending && <Loading />}
        {code && seconds > 0 && (
          <>
            <img
              className="qr-image"
              src={code.image}
              alt={t.qrImageLabel}
              width="320"
              height="320"
            />
            <p>
              Vence en{" "}
              <strong className="qr-count" role="timer">
                {seconds} s
              </strong>
            </p>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
        {cooldown > 0 && <p>Próximo intento en {cooldown} s.</p>}
        {error && !cooldown && (
          <button
            className="primary"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t.retry}
          </button>
        )}
        <p className="muted">{t.qrKeepPrivate}</p>
      </section>
    </main>
  );
}
