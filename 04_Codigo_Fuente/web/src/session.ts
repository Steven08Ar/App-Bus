import { ApiClient, ApiError, type RequestOptions } from "./api";
import { apiOrigin } from "./config";
import type { Auth, Tokens, User } from "./contracts";
import { t } from "./text";

export const refreshKey = "app-bus.refresh";
type State = {
  phase: "checking" | "anonymous" | "ready" | "unavailable";
  user: User | null;
  revision: number;
};
type RefreshStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

export class Session {
  private access: string | undefined;
  private refreshValue: string | undefined;
  private expiresAt = 0;
  private state: State = { phase: "checking", user: null, revision: 0 };
  private listeners = new Set<() => void>();
  private pendingRefresh?: Promise<string>;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly api: ApiClient,
    private readonly storage?: RefreshStorage,
  ) {
    try {
      this.refreshValue = storage?.getItem(refreshKey) || undefined;
    } catch {
      /* almacenamiento restringido */
    }
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  accessToken = () => this.access;

  private update(phase: State["phase"], user: User | null) {
    this.state = { phase, user, revision: this.state.revision + 1 };
    this.listeners.forEach((listener) => listener());
  }

  async restore() {
    if (!this.refreshValue) {
      this.update("anonymous", null);
      return;
    }
    this.update("checking", null);
    const epoch = this.generation;
    try {
      const access = await this.refresh();
      const user = await this.api.request<User>("/me", {}, access);
      if (epoch === this.generation) this.update("ready", user);
    } catch (error) {
      if (epoch !== this.generation) return;
      if (
        error instanceof ApiError &&
        [400, 401, 403].includes(error.statusCode)
      )
        this.clear();
      else this.update("unavailable", null);
    }
  }

  async authenticate(
    mode: "login" | "register",
    body: Record<string, unknown>,
  ) {
    const epoch = ++this.generation;
    const auth = await this.api.request<Auth>("/auth/" + mode, {
      method: "POST",
      body,
    });
    if (epoch !== this.generation) return;
    this.setTokens(auth);
    this.update("ready", auth.user);
  }

  private setTokens(tokens: Tokens) {
    this.access = tokens.accessToken;
    this.refreshValue = tokens.refreshToken;
    this.expiresAt = Date.now() + tokens.expiresIn * 1000;
    try {
      this.storage?.setItem(refreshKey, tokens.refreshToken);
    } catch {
      /* sesión en memoria */
    }
    this.schedule(
      Math.max(
        1000,
        tokens.expiresIn * 1000 - Math.min(30000, tokens.expiresIn * 250),
      ),
    );
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.refresh().catch(() => {
        if (this.refreshValue && this.state.phase === "ready")
          this.schedule(5000);
      });
    }, ms);
  }

  refresh(): Promise<string> {
    if (this.pendingRefresh) return this.pendingRefresh;
    if (!this.refreshValue)
      return Promise.reject(
        new ApiError(401, "Unauthorized", t.sessionExpired),
      );
    const epoch = this.generation;
    const pending = this.api
      .request<Tokens>("/auth/refresh", {
        method: "POST",
        body: { refreshToken: this.refreshValue },
      })
      .then((tokens) => {
        if (epoch !== this.generation)
          throw new ApiError(401, "Unauthorized", t.sessionExpired);
        this.setTokens(tokens);
        this.update(this.state.phase, this.state.user);
        return tokens.accessToken;
      })
      .catch((error: unknown) => {
        if (
          epoch === this.generation &&
          error instanceof ApiError &&
          [400, 401, 403].includes(error.statusCode)
        )
          this.clear();
        throw error;
      })
      .finally(() => {
        if (this.pendingRefresh === pending) this.pendingRefresh = undefined;
      });
    this.pendingRefresh = pending;
    return pending;
  }

  async request<T>(
    path: string,
    options?: RequestOptions,
    reauthenticate = true,
  ): Promise<T> {
    const access =
      this.access && this.expiresAt > Date.now()
        ? this.access
        : await this.refresh();
    try {
      return await this.api.request<T>(path, options, access);
    } catch (error) {
      if (
        !reauthenticate ||
        !(error instanceof ApiError) ||
        error.statusCode !== 401 ||
        options?.signal?.aborted
      )
        throw error;
      const renewed =
        this.access && this.access !== access
          ? this.access
          : await this.refresh();
      return this.api.request<T>(path, options, renewed);
    }
  }

  updateUser(user: User) {
    this.update("ready", user);
  }

  async logout() {
    clearTimeout(this.timer);
    try {
      await this.pendingRefresh;
      if (!this.refreshValue) return;
      const access =
        this.access && this.expiresAt > Date.now()
          ? this.access
          : await this.refresh();
      await this.api.request(
        "/auth/logout",
        {
          method: "POST",
          body: { refreshToken: this.refreshValue, allSessions: false },
        },
        access,
      );
    } finally {
      this.clear();
    }
  }

  clear() {
    ++this.generation;
    clearTimeout(this.timer);
    this.pendingRefresh = undefined;
    this.access = undefined;
    this.refreshValue = undefined;
    this.expiresAt = 0;
    try {
      this.storage?.removeItem(refreshKey);
    } catch {
      /* almacenamiento restringido */
    }
    this.update("anonymous", null);
  }
}

export const publicApi = new ApiClient(apiOrigin);
export const session = new Session(publicApi, browserStorage());
