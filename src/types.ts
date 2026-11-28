export type User = {
  id: number;
  username: string;
  displayName: string;
  role: "admin" | "operator";
};

export type Package = {
  id: number;
  name: string;
  price: number;
  durationDays: number;
  channels: number | null;
  description: string | null;
  isActive: boolean;
  subscriberCount?: number;
  createdAt: string;
};

export type RenewalState = "overdue" | "due-soon" | "ok" | "unscheduled" | "inactive";

export type Subscriber = {
  id: number;
  name: string;
  vcNo: string;
  stbNo: string;
  mobile: string | null;
  address: string | null;
  status: "active" | "deactivated";
  packageId: number | null;
  packageName: string | null;
  packagePrice: number | null;
  activationDate: string | null;
  nextRenewalDate: string | null;
  notes: string | null;
  totalPaid: number;
  paymentCount: number;
  lastPaymentOn: string | null;
  renewalState: RenewalState;
  createdAt: string;
  updatedAt: string;
};

export type Payment = {
  id: number;
  subscriberId: number;
  subscriberName?: string;
  vcNo?: string;
  packageId: number | null;
  packageName: string | null;
  amount: number;
  method: "cash" | "upi" | "card" | "bank" | "other";
  reference: string | null;
  paidOn: string;
  periodStart: string | null;
  periodEnd: string | null;
  note: string | null;
  recordedByName: string | null;
  createdAt: string;
};

export type PackageChange = {
  id: number;
  oldPackageId: number | null;
  oldPackageName: string | null;
  newPackageId: number;
  newPackageName: string;
  changedOn: string;
  note: string | null;
  changedByName: string | null;
};

export type SubscriberDetail = {
  subscriber: Subscriber;
  payments: Payment[];
  packageHistory: PackageChange[];
  metrics: { averagePayment: number; renewalState: RenewalState };
};

export type AuditEntry = {
  id: number;
  entity: string;
  entityId: number | null;
  action: string;
  summary: string;
  actorName: string | null;
  createdAt: string;
};

export type DashboardSummary = {
  today: string;
  stats: {
    total: number;
    active: number;
    deactivated: number;
    overdue: number;
    dueSoon: number;
    unscheduled: number;
    collected: number;
  };
  money: { today: number; thisMonth: number; receiptsThisMonth: number };
  monthly: { month: string; total: number; receipts: number }[];
  upcoming: {
    id: number;
    name: string;
    vcNo: string;
    nextRenewalDate: string | null;
    packageName: string | null;
    totalPaid: number;
  }[];
  activity: AuditEntry[];
  packages: { id: number; name: string; price: number; connections: number; revenue: number }[];
};

export type SubscriberPage = {
  items: Subscriber[];
  total: number;
  totalPaid: number;
  page: number;
  pageSize: number;
  today: string;
};

export type MonthlyRow = {
  id: number;
  name: string;
  vcNo: string;
  stbNo: string;
  status: "active" | "deactivated";
  packageName: string | null;
  expected: number;
  paid: number;
  balance: number;
  receipts: number;
  lastPaidOn: string | null;
  paymentState: "paid" | "partial" | "unpaid";
  hasPackage: boolean;
};

export type MonthlyReport = {
  month: string;
  range: { start: string; end: string };
  today: string;
  totals: {
    subscribers: number;
    paid: number;
    fullyPaid: number;
    unpaid: number;
    expected: number;
    collected: number;
    active: number;
  };
  overall: { collected: number; receipts: number };
  months: { month: string; collected: number; receipts: number }[];
  items: MonthlyRow[];
};

export type PaymentPage = {
  items: Payment[];
  total: number;
  totalAmount: number;
  page: number;
  pageSize: number;
  today: string;
};
