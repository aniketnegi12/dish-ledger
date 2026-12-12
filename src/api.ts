import type {
  ActivityPage,
  AnalyticsReport,
  LedgerOption,
  BackupStatus,
  DashboardSummary,
  MonthlyReport,
  Package,
  Payment,
  PaymentPage,
  ReminderPage,
  Subscriber,
  SubscriberDetail,
  SubscriberPage,
  User,
} from "./types";

const LEDGER_KEY = "dl-ledger-id";

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  // The platform admin can pick a ledger; the server ignores this header for
  // every other role.
  const ledgerId = localStorage.getItem(LEDGER_KEY);
  if (ledgerId) headers.set("X-Ledger-Id", ledgerId);

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check that it is running.");
  }

  if (response.status === 401 && !path.startsWith("/auth/")) {
    window.dispatchEvent(new Event("dl:unauthorized"));
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const data = payload as { error?: string; fields?: Record<string, string> } | null;
    throw new ApiError(response.status, data?.error || `Request failed (${response.status}).`, data?.fields);
  }
  return payload as T;
}

const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};

export type SubscriberInput = {
  name: string;
  vcNo: string;
  stbNo: string;
  mobile?: string;
  address?: string;
  packageId?: number | null;
  activationDate?: string;
  nextRenewalDate?: string;
  notes?: string;
  status?: "active" | "deactivated";
  initialPayment?: {
    amount: string;
    paidOn?: string;
    method?: string;
    reference?: string;
    note?: string;
  } | null;
};

export type PaymentInput = {
  subscriberId: number;
  amount: string;
  paidOn?: string;
  packageId?: number | null;
  method?: string;
  reference?: string;
  note?: string;
  periodStart?: string;
  durationDays?: number;
  applyPackage?: boolean;
  advanceRenewal?: boolean;
};

export const api = {
  auth: {
    me: () => request<{ user: User | null }>("/auth/me"),
    login: (username: string, password: string) =>
      request<{ user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      }),
    signup: (input: { username: string; displayName: string; password: string; email?: string }) =>
      request<{ user: User }>("/auth/signup", { method: "POST", body: JSON.stringify(input) }),
    logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: true }>("/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },
  dashboard: () => request<DashboardSummary>("/dashboard/summary"),
  analytics: () => request<AnalyticsReport>("/analytics"),
  subscribers: {
    list: (params: {
      page?: number;
      pageSize?: number;
      search?: string;
      status?: string;
      due?: string;
      sort?: string;
      dir?: string;
      packageId?: number;
    }) => request<SubscriberPage>(`/subscribers${qs(params)}`),
    get: (id: number) => request<SubscriberDetail>(`/subscribers/${id}`),
    create: (input: SubscriberInput) =>
      request<{ subscriber: Subscriber }>("/subscribers", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    update: (id: number, input: Partial<SubscriberInput>) =>
      request<{ subscriber: Subscriber }>(`/subscribers/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    changePackage: (id: number, packageId: number, note?: string) =>
      request<{ subscriber: Subscriber }>(`/subscribers/${id}/package`, {
        method: "POST",
        body: JSON.stringify({ packageId, note }),
      }),
    remove: (id: number) => request<{ ok: true }>(`/subscribers/${id}`, { method: "DELETE" }),
  },
  payments: {
    list: (params: { page?: number; pageSize?: number; search?: string; from?: string; to?: string }) =>
      request<PaymentPage>(`/payments${qs(params)}`),
    create: (input: PaymentInput) =>
      request<{
        payment: Payment;
        subscriber: Subscriber;
        nextRenewalDate: string | null;
        reactivated: boolean;
        packageChanged: boolean;
      }>("/payments", { method: "POST", body: JSON.stringify(input) }),
    remove: (id: number) =>
      request<{ ok: true; subscriber: Subscriber; nextRenewalDate: string | null }>(
        `/payments/${id}`,
        { method: "DELETE" },
      ),
  },
  monthly: (params: { month: string; search?: string; filter?: string }) =>
    request<MonthlyReport>(`/monthly${qs(params)}`),
  activity: (params: { page?: number; pageSize?: number; entity?: string; action?: string; search?: string }) =>
    request<ActivityPage>(`/activity${qs(params)}`),
  reminders: {
    list: (params: { days?: number } = {}) => request<ReminderPage>(`/reminders${qs(params)}`),
    mark: (id: number, input: { channel?: string; note?: string }) =>
      request<{ ok: true; sentOn: string }>(`/reminders/${id}/mark`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
  },
  ledgers: {
    list: () => request<{ items: LedgerOption[] }>("/ledgers"),
  },
  contact: {
    send: (input: { subject: string; message: string }) =>
      request<{ ok: boolean; sent: boolean }>("/contact", {
        method: "POST",
        body: JSON.stringify(input),
      }),
  },
  backup: {
    status: () => request<BackupStatus>("/backup"),
    run: () => request<{ backup: { name: string } }>("/backup/run", { method: "POST" }),
    downloadUrl: (name: string) => `/api/backup/download/${encodeURIComponent(name)}`,
    exportUrl: "/api/backup/export",
    import: (payload: unknown) =>
      request<{ ok: true; counts: Record<string, number> }>("/backup/import", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },
  packages: {
    list: () => request<{ items: Package[] }>("/packages"),
    create: (input: {
      name: string;
      price: string;
      durationDays: number | string;
      channels?: string;
      description?: string;
      isActive?: boolean;
    }) => request<{ package: Package }>("/packages", { method: "POST", body: JSON.stringify(input) }),
    update: (
      id: number,
      input: Partial<{
        name: string;
        price: string;
        durationDays: number | string;
        channels: string;
        description: string;
        isActive: boolean;
      }>,
    ) => request<{ package: Package }>(`/packages/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
    remove: (id: number) => request<{ ok: true }>(`/packages/${id}`, { method: "DELETE" }),
  },
};

export const exportCsvUrl = "/api/subscribers/export.csv";
