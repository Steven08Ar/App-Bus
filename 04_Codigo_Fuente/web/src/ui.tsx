import {
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { errorText } from "./api";
import { t } from "./text";

export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p
      className={error ? "notice error" : "notice"}
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

export function Loading() {
  return (
    <p className="muted" role="status">
      {t.loading}
    </p>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const node = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = node.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={node}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="quiet icon-button"
          aria-label={t.cancel}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function useAction() {
  const inFlight = useRef(false);
  const [state, set] = useState<{
    pending: boolean;
    error?: string;
    success?: string;
  }>({ pending: false });
  const run = async (
    operation: () => Promise<void>,
    success?: string,
    describe = errorText,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    set({ pending: true });
    try {
      await operation();
      set({ pending: false, success });
    } catch (error) {
      set({ pending: false, error: describe(error) });
    } finally {
      inFlight.current = false;
    }
  };
  return { ...state, run };
}

export function ActionFeedback({
  action,
}: {
  action: ReturnType<typeof useAction>;
}) {
  return (
    <>
      {action.error && <Notice error>{action.error}</Notice>}
      {action.success && <Notice>{action.success}</Notice>}
    </>
  );
}

export function formData(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

export const field = (data: FormData, name: string) =>
  String(data.get(name) ?? "");
