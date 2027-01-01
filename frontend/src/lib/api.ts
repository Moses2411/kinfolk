// Thin fetch wrapper around the KinFolk API.

const API = "/api";
const TOKEN_KEY = "kinfolk.token";
const HOUSE_KEY = "kinfolk.house";

let token: string | null = localStorage.getItem(TOKEN_KEY);
let activeHouse: string | null = localStorage.getItem(HOUSE_KEY);

export function getToken(): string | null {
  return token;
}

export function setToken(value: string | null): void {
  token = value;
  if (value) localStorage.setItem(TOKEN_KEY, value);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getActiveHouse(): string | null {
  return activeHouse;
}

export function setActiveHouse(value: string | null): void {
  activeHouse = value;
  if (value) localStorage.setItem(HOUSE_KEY, value);
  else localStorage.removeItem(HOUSE_KEY);
}

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

interface ApiOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
  params?: Record<string, string | number | boolean | null | undefined>;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = "GET", body, formData, params } = options;
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (activeHouse) headers.set("X-House", activeHouse);

  let url = API + path;
  if (params) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") qs.set(key, String(value));
    }
    const query = qs.toString();
    if (query) url += `?${query}`;
  }

  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }

  const res = await fetch(url, { method, headers, body: payload });

  if (res.status === 401) {
    setToken(null);
    // Let the auth provider drop the stale user object and re-render guests.
    window.dispatchEvent(new Event("kinfolk:unauthorized"));
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const data = await res.json();
      detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail ?? data);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(detail, res.status);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function clearToken(): void {
  setToken(null);
}
