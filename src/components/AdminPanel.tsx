import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Users,
  Tractor,
  FileCheck2,
  Tags,
  MessageSquareWarning,
  Megaphone,
  Settings,
  IndianRupee,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  Send,
  KeyRound,
  CreditCard,
  RotateCcw,
  Lock,
  ShoppingBag,
  Store,
  X,
  CarFront,
  Activity,
} from 'lucide-react';
import { apiRequest, fetchProtectedFileObjectUrl } from '../lib/api';
import {
  AdminPaymentsSummary,
  Advertisement,
  Booking,
  Category,
  PartnerPayoutItem,
  PaymentTransaction,
  PublicConfig,
  SellerProfile,
  ServiceItem,
  ShopOrder,
  ShopOrderStatus,
  ShopProduct,
  User,
} from '../types';
import { StaffManagementTab } from './StaffManagementTab';
import { SecurityDashboardTab } from './SecurityDashboardTab';

interface AdminSellerRow extends SellerProfile {
  mobile: string | null;
  account_status: string;
  products_count: number;
}

interface AdminOverview {
  analytics: {
    usersCount: number;
    workersCount: number;
    sellersCount?: number;
    machinesCount: number;
    bookingsCount: number;
    productsCount?: number;
    shopOrdersCount?: number;
    ridesCount?: number;
    grossRevenue: number;
    commissionEarned: number;
  };
  users: Array<{
    id: string;
    full_name: string;
    email: string | null;
    mobile: string | null;
    role: string;
    status: 'active' | 'suspended';
    district: string;
    state: string;
    is_catalog_provider: number;
  }>;
  documents: Array<{
    id: string;
    user_id: string;
    full_name: string;
    role: string;
    doc_type: string;
    doc_number_masked: string;
    file_url: string;
    status: string;
  }>;
  machines: Array<{
    id: string;
    machine_name: string;
    machine_type: string;
    business_name: string;
    owner_name: string;
    district: string;
    state: string;
    hourly_rate: number;
    approval_status: string;
  }>;
  roleRequests: Array<{
    id: string;
    user_id: string;
    full_name: string;
    email: string | null;
    mobile: string | null;
    requested_role: string;
    details_json: string;
    status: string;
  }>;
  complaints: Array<{
    id: string;
    booking_id: string;
    reporter_name: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    refund_approved: number;
  }>;
  advertisements: Advertisement[];
  categories: Category[];
  services?: ServiceItem[];
  sellers?: AdminSellerRow[];
  bookings: Booking[];
}

interface SupportMsg {
  id: string;
  user_id: string;
  ticket_id: string;
  sender_role: string;
  sender_name: string;
  message: string;
  created_at: string;
}

interface AdminPanelProps {
  user: User | null;
  config: PublicConfig | null;
  onOpenAdminAuth: () => void;
  onRefreshCatalog: () => void;
}

type AdminTab =
  | 'analytics'
  | 'monitoring'
  | 'payments'
  | 'shop'
  | 'logistics'
  | 'sellers'
  | 'security'
  | 'staff'
  | 'users'
  | 'kyc'
  | 'machines'
  | 'roles'
  | 'categories'
  | 'bookings'
  | 'complaints'
  | 'offers'
  | 'settings';

interface MonitoringSnapshot {
  status: string;
  uptimeSeconds: number;
  memoryMb: { rss: number; heapUsed: number };
  database: {
    sizeMb: number;
    tables: Record<string, number>;
    activeSessions: number;
  };
  auditIntegrity: { intact: boolean; checkedCount: number; brokenAtId?: string };
  lastBackup: { id: string; filename: string; size_bytes: number; trigger_type: string; status: string; created_at: string } | null;
  integrations: Record<string, boolean>;
}

const ASSIGNABLE_ROLES = [
  'customer',
  'seller',
  'worker',
  'service_provider',
  'technician',
  'delivery_partner',
  'machine_owner',
  'support',
  'manager',
  'employee',
  'admin',
] as const;

export function AdminPanel({ user, config, onOpenAdminAuth, onRefreshCatalog }: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [data, setData] = useState<AdminOverview | null>(null);
  const [monitoringData, setMonitoringData] = useState<MonitoringSnapshot | null>(null);
  const [paymentsData, setPaymentsData] = useState<{ summary: AdminPaymentsSummary; payments: PaymentTransaction[] } | null>(null);
  const [shopAdminData, setShopAdminData] = useState<{ orders: ShopOrder[]; products: ShopProduct[] } | null>(null);
  const [logisticsData, setLogisticsData] = useState<{
    deliveries: Array<{ id: string; tracking_code: string; parcel_title: string; customer_name: string; partner_name: string | null; fee: number; status: string }>;
    rides?: Array<{ id: string; ride_code: string; vehicle_type: string; pickup_address: string; drop_address: string; customer_name: string; driver_name: string | null; fare: number; payment_status?: string; status: string }>;
    resaleListings: Array<{ id: string; title: string; seller_name: string; category: string; price: number; is_verified: number; status: string }>;
    resaleOrders: Array<{ id: string; order_code: string; listing_title: string; buyer_name: string; total_amount: number; order_status: string }>;
  } | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [showCatalogProviders, setShowCatalogProviders] = useState(false);
  const [shopQuotes, setShopQuotes] = useState<Record<string, string>>({});
  const [prodName, setProdName] = useState('');
  const [prodNameHi, setProdNameHi] = useState('');
  const [prodCat, setProdCat] = useState('Kirana & Groceries');
  const [prodUnit, setProdUnit] = useState('1 unit');
  const [prodPrice, setProdPrice] = useState(199);
  const [prodMrp, setProdMrp] = useState(249);
  const [prodStock, setProdStock] = useState(50);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'successful' | 'pending' | 'failed' | 'refunds'>('all');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [payoutsList, setPayoutsList] = useState<PartnerPayoutItem[]>([]);
  const [payoutUtrs, setPayoutUtrs] = useState<Record<string, string>>({});
  const [supportMsgs, setSupportMsgs] = useState<SupportMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [docPreview, setDocPreview] = useState<{ title: string; objectUrl: string; mimeType: string } | null>(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);

  // Forms
  const [catGroup, setCatGroup] = useState('HOME AND CONSTRUCTION');
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catMin, setCatMin] = useState(350);
  const [catMax, setCatMax] = useState(1200);

  const [svcCatId, setSvcCatId] = useState('');
  const [svcName, setSvcName] = useState('');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcMin, setSvcMin] = useState(299);
  const [svcMax, setSvcMax] = useState(999);
  const [svcUnit, setSvcUnit] = useState('per visit');

  const [adTitle, setAdTitle] = useState('');
  const [adSub, setAdSub] = useState('');
  const [adCode, setAdCode] = useState('');
  const [adDisc, setAdDisc] = useState('');

  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');

  const [commRate, setCommRate] = useState(config?.commissionRatePct ?? 10);
  const [refDiscount, setRefDiscount] = useState(config?.referralDiscountAmount ?? 100);
  const [upiVpa, setUpiVpa] = useState(config?.upiMerchantVpa || 'marketplace@upi');
  const [supPhone, setSupPhone] = useState(config?.supportPhone || '+91-1800-120-4590');
  const [supEmail, setSupEmail] = useState(config?.supportEmail || 'support@allinoneservicemarketplace.in');

  const [replyTargetUserId, setReplyTargetUserId] = useState('');
  const [replyText, setReplyText] = useState('');

  useEffect(() => {
    if (!config) return;
    setCommRate(config.commissionRatePct ?? 10);
    setRefDiscount(config.referralDiscountAmount ?? 100);
    setUpiVpa(config.upiMerchantVpa || 'marketplace@upi');
    setSupPhone(config.supportPhone || '+91-1800-120-4590');
    setSupEmail(config.supportEmail || 'support@allinoneservicemarketplace.in');
  }, [config]);

  const loadAdmin = useCallback(async () => {
    if (!user || (user.role !== 'admin' && user.role !== 'super_admin')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [ov, sup, pays, shp, mon, logi, pytRes] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ messages: SupportMsg[] }>('/api/support').catch(() => ({ messages: [] })),
        apiRequest<{ summary: AdminPaymentsSummary; payments: PaymentTransaction[] }>('/api/admin/payments').catch(() => null),
        apiRequest<{ orders: ShopOrder[]; products: ShopProduct[] }>('/api/admin/shop/orders').catch(() => ({ orders: [], products: [] })),
        apiRequest<MonitoringSnapshot>('/api/admin/monitoring').catch(() => null),
        apiRequest<{
          deliveries: Array<{ id: string; tracking_code: string; parcel_title: string; customer_name: string; partner_name: string | null; fee: number; status: string }>;
          rides?: Array<{ id: string; ride_code: string; vehicle_type: string; pickup_address: string; drop_address: string; customer_name: string; driver_name: string | null; fare: number; payment_status?: string; status: string }>;
          resaleListings: Array<{ id: string; title: string; seller_name: string; category: string; price: number; is_verified: number; status: string }>;
          resaleOrders: Array<{ id: string; order_code: string; listing_title: string; buyer_name: string; total_amount: number; order_status: string }>;
        }>('/api/admin/logistics').catch(() => null),
        apiRequest<{ payouts: PartnerPayoutItem[] }>('/api/admin/payouts').catch(() => ({ payouts: [] })),
      ]);
      setData(ov);
      setSupportMsgs(sup.messages || []);
      setPaymentsData(pays);
      setShopAdminData(shp);
      setMonitoringData(mon);
      setLogisticsData(logi);
      setPayoutsList(pytRes.payouts || []);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load admin overview.' });
    } finally {
      setLoading(false);
    }
  }, [user, config?.appMode]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  if (!user || (user.role !== 'admin' && user.role !== 'super_admin')) {
    return (
      <div className="p-6 sm:p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-4">
        <KeyRound className="w-10 h-10 text-blue-800 dark:text-blue-400 mx-auto" />
        <h2 className="font-display font-bold text-xl">Protected Administrator Console</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {!config?.adminClaimed
            ? 'No administrator account has been registered yet. Register the first Administrator account securely to manage users, KYC, categories, payouts, and disputes.'
            : user
              ? `You are currently signed in as "${user.role}". Please sign in with an Administrator account to access platform controls.`
              : 'Sign in with your Administrator credentials to access platform analytics and approvals.'}
        </p>
        <div className="max-w-md mx-auto p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          {config?.adminPasscodeConfigured
            ? 'Server ADMIN_PASSCODE protection is enabled. You will need your server ADMIN_PASSCODE (configured in environment variables / Secrets).'
            : 'Tip: For production deployments, configure ADMIN_PASSCODE in your server environment variables or hosting Secrets manager.'}
        </div>
        <button
          type="button"
          onClick={onOpenAdminAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-800 text-white text-sm font-semibold"
        >
          {!config?.adminClaimed ? 'Register First Admin Account' : 'Administrator Sign In'}
        </button>
      </div>
    );
  }

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ kind: 'info', text: okMsg });
      await loadAdmin();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Action failed.' });
    }
  };

  const isSuperAdmin = user.role === 'super_admin' || (user.role === 'admin' && user.is_super_admin === 1);

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Admin Control Center
            </h1>
            <p className="text-xs text-slate-500">
              Platform verification, categories, payments, rides, deliveries, disputes, offers, and commission settings
            </p>
          </div>
          <button
            type="button"
            onClick={loadAdmin}
            disabled={loading}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            {loading ? 'Refreshing...' : 'Refresh Data'}
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
          {(
            [
              ['analytics', 'Analytics'],
              ['monitoring', 'System Monitoring'],
              ['payments', 'Payments & Refunds'],
              ['shop', 'Shop & Orders'],
              ['logistics', 'Rides, Delivery & Resale'],
              ['sellers', 'Sellers KYC'],
              ...(isSuperAdmin ? ([['security', 'Security Center']] as const) : []),
              ['staff', 'Employees & Managers'],
              ['users', 'Users'],
              ['kyc', 'KYC Docs'],
              ['machines', 'Machines'],
              ['roles', 'Role Requests'],
              ['categories', 'Categories & Services'],
              ['bookings', 'Bookings'],
              ['complaints', 'Disputes & Support'],
              ['offers', 'Offers & Broadcast'],
              ['settings', 'Settings'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === key
                  ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs ${
              feedback.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading admin metrics...</div>
      ) : !data ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 text-center space-y-3">
          <div className="text-sm font-bold text-red-700 dark:text-red-300">Unable to load Admin Overview</div>
          <p className="text-xs text-slate-500">Please verify your administrator session or refresh data below.</p>
          <button
            type="button"
            onClick={loadAdmin}
            className="min-h-[38px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold"
          >
            Retry Loading Admin Data
          </button>
        </div>
      ) : (
        <>
          {tab === 'analytics' && (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><Users className="w-4 h-4" /> Registered Accounts</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.usersCount}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4" /> Worker Profiles</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.workersCount}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><Tractor className="w-4 h-4" /> Machine Listings</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.machinesCount}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><Tags className="w-4 h-4" /> Total Bookings</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.bookingsCount}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><IndianRupee className="w-4 h-4" /> Verified Gross Revenue</div>
                <div className="font-display font-extrabold text-2xl font-mono-num text-blue-800 dark:text-blue-400 mt-1">₹{data.analytics.grossRevenue}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><IndianRupee className="w-4 h-4" /> Platform Commission</div>
                <div className="font-display font-extrabold text-2xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">₹{data.analytics.commissionEarned}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><Store className="w-4 h-4" /> Local Sellers / Shops</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.sellersCount ?? (data.sellers?.length || 0)}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><ShoppingBag className="w-4 h-4" /> Shop Products</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.productsCount ?? 0}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><ShoppingBag className="w-4 h-4" /> Shop Orders</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.shopOrdersCount ?? 0}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500"><CarFront className="w-4 h-4" /> Ride Bookings</div>
                <div className="font-display font-extrabold text-2xl font-mono-num mt-1">{data.analytics.ridesCount ?? 0}</div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 p-5 rounded-2xl bg-blue-50/70 dark:bg-slate-900 border border-blue-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-display font-bold text-sm text-blue-950 dark:text-white">
                    Employee & Manager Management System
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Add employees and managers, assign unique EMP/MGR IDs, link teams, and configure role-based feature access.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => setTab('security')}
                      className="min-h-[40px] px-4 rounded-xl border border-blue-800 text-blue-800 dark:text-blue-300 dark:border-blue-500 text-xs font-semibold"
                    >
                      Open Security Center
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('payments')}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Open Payment Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('staff')}
                    className="min-h-[40px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold"
                  >
                    Open Staff &amp; Manager Dashboard
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'monitoring' && (
            <div className="space-y-4">
              {!monitoringData ? (
                <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  Monitoring snapshot unavailable. Click Refresh Data above to reload.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500">
                        <Activity className="w-4 h-4 text-emerald-600" /> Server Status &amp; Uptime
                      </div>
                      <div className="font-display font-bold text-xl font-mono-num mt-1 uppercase text-emerald-700 dark:text-emerald-400">
                        {monitoringData.status || 'healthy'} · {Math.floor((monitoringData.uptimeSeconds ?? 0) / 60)}m
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        RSS {monitoringData.memoryMb?.rss ?? 0} MB · Heap {monitoringData.memoryMb?.heapUsed ?? 0} MB
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs text-slate-500">SQLite Database</div>
                      <div className="font-display font-bold text-xl font-mono-num mt-1">
                        {monitoringData.database?.sizeMb ?? 0} MB
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        Active Sessions: {monitoringData.database?.activeSessions ?? 0}
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs text-slate-500">Tamper-Evident Audit Chain</div>
                      <div
                        className={`font-display font-bold text-xl mt-1 ${
                          monitoringData.auditIntegrity?.intact ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'
                        }`}
                      >
                        {monitoringData.auditIntegrity?.intact ? 'VERIFIED INTACT' : 'ALERT'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        Checked {monitoringData.auditIntegrity?.checkedCount ?? 0} audit log entries
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs text-slate-500">Latest Backup Snapshot</div>
                      <div className="font-display font-bold text-sm font-mono-num mt-1 truncate">
                        {monitoringData.lastBackup ? monitoringData.lastBackup.filename : 'None recorded'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        {monitoringData.lastBackup
                          ? `${monitoringData.lastBackup.trigger_type} · ${(monitoringData.lastBackup.size_bytes / 1024).toFixed(0)} KB`
                          : 'Run backup in Security Center'}
                      </div>
                    </div>
                  </div>

                  <div className="grid lg:grid-cols-2 gap-4">
                    <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                      <h3 className="font-display font-bold text-sm">Live Database Table Counts</h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        {Object.entries(monitoringData.database?.tables || {}).map(([tbl, count]) => (
                          <div key={tbl} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <div className="text-slate-500 capitalize">{tbl.replace(/_/g, ' ')}</div>
                            <div className="font-mono-num font-bold text-base mt-0.5">{count}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                      <h3 className="font-display font-bold text-sm">Server Environment Integrations</h3>
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        {Object.entries(monitoringData.integrations || {}).map(([key, enabled]) => (
                          <div
                            key={key}
                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold capitalize">{key.replace(/([A-Z])/g, ' $1')}</span>
                            <span className={`font-bold ${enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}`}>
                              {enabled ? 'Configured' : 'Env Unset'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'payments' && !paymentsData && (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              Payment summary is currently unavailable. Click Refresh Data above to retry.
            </div>
          )}

          {tab === 'payments' && paymentsData && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-blue-950 dark:text-blue-100">
                  <Lock className="w-4 h-4 shrink-0 text-blue-700 dark:text-blue-400" />
                  <span>
                    <strong>Zero-Fake Payment Policy:</strong> Razorpay &amp; UPI payments are marked <span className="font-mono">verified_paid</span> exclusively by cryptographic HMAC signature or signed Razorpay webhooks. Administrators cannot manually fake successful payments.
                  </span>
                </div>
                <span className="font-mono-num font-semibold text-blue-800 dark:text-blue-300">
                  Gateway Mode: {config?.razorpayMode || 'unconfigured'}
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Successful Payments</div>
                  <div className="font-display font-extrabold text-2xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
                    {paymentsData.summary.successfulCount || 0}
                  </div>
                  <div className="text-xs font-mono-num text-slate-500">₹{paymentsData.summary.successfulAmount || 0}</div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Pending Transactions</div>
                  <div className="font-display font-extrabold text-2xl font-mono-num text-amber-600 dark:text-amber-400 mt-1">
                    {paymentsData.summary.pendingCount || 0}
                  </div>
                  <div className="text-xs font-mono-num text-slate-500">₹{paymentsData.summary.pendingAmount || 0}</div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Failed Transactions</div>
                  <div className="font-display font-extrabold text-2xl font-mono-num text-red-600 dark:text-red-400 mt-1">
                    {paymentsData.summary.failedCount || 0}
                  </div>
                  <div className="text-xs font-mono-num text-slate-500">₹{paymentsData.summary.failedAmount || 0}</div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Refund Tracking</div>
                  <div className="font-display font-extrabold text-2xl font-mono-num text-purple-700 dark:text-purple-400 mt-1">
                    {(paymentsData.summary.refundRequestedCount || 0) + (paymentsData.summary.refundProcessingCount || 0)} open
                  </div>
                  <div className="text-xs font-mono-num text-slate-500">
                    {paymentsData.summary.refundedCount || 0} refunded (₹{paymentsData.summary.refundedAmount || 0})
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-blue-700" /> Booking Payment History
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={paymentSearch}
                      onChange={(e) => setPaymentSearch(e.target.value)}
                      placeholder="Search booking, txn ID, order ID..."
                      className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(
                        [
                          ['all', 'All'],
                          ['successful', 'Successful'],
                          ['pending', 'Pending'],
                          ['failed', 'Failed'],
                          ['refunds', 'Refunds'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setPaymentFilter(k)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                            paymentFilter === k
                              ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-400 shadow-sm'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {(() => {
                  const q = paymentSearch.trim().toLowerCase();
                  const filteredPayments = paymentsData.payments.filter((p) => {
                    if (paymentFilter === 'successful' && p.status !== 'verified_paid') return false;
                    if (
                      paymentFilter === 'pending' &&
                      !['awaiting_payment', 'cash_pending_confirmation', 'upi_reference_submitted'].includes(p.status)
                    ) {
                      return false;
                    }
                    if (paymentFilter === 'failed' && p.status !== 'failed') return false;
                    if (paymentFilter === 'refunds' && (!p.refund_status || p.refund_status === 'none')) return false;
                    if (!q) return true;
                    return [p.booking_code, p.transaction_id, p.gateway_order_id, p.customer_name, p.provider_name, p.service_title]
                      .filter(Boolean)
                      .some((v) => String(v).toLowerCase().includes(q));
                  });

                  if (filteredPayments.length === 0) {
                    return <p className="text-xs text-slate-500">No matching payment transactions found.</p>;
                  }

                  return (
                    <div className="space-y-3">
                      {filteredPayments.map((p) => {
                        const isSuccess = p.status === 'verified_paid';
                        const isFailed = p.status === 'failed';
                        return (
                          <div key={p.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono-num font-bold text-blue-800 dark:text-blue-400">{p.booking_code}</span>
                                  <span className="font-semibold uppercase text-slate-700 dark:text-slate-200">
                                    {p.payment_channel || p.method} ({p.gateway_mode || 'test'})
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      isSuccess
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : isFailed
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    {p.status.replace(/_/g, ' ')}
                                  </span>
                                  {p.refund_status && p.refund_status !== 'none' && (
                                    <span className="font-semibold text-purple-700 dark:text-purple-400">
                                      Refund: {p.refund_status.replace(/_/g, ' ')}
                                    </span>
                                  )}
                                </div>
                                <div className="font-semibold">
                                  {p.service_title} — {p.customer_name} → {p.provider_name}
                                </div>
                                <div className="font-mono-num text-[11px] text-slate-500">
                                  Order: {p.gateway_order_id || '—'} · Txn: {p.transaction_id || p.gateway_payment_id || '—'}
                                  {p.receipt_number ? ` · Receipt: ${p.receipt_number}` : ''}
                                  {p.webhook_event ? ` · Webhook: ${p.webhook_event}` : ''}
                                </div>
                                {p.failure_reason && (
                                  <div className="text-red-600 dark:text-red-400">Failure: {p.failure_reason}</div>
                                )}
                                {p.refund_reason && (
                                  <div className="text-purple-700 dark:text-purple-300">
                                    Refund Note: {p.refund_reason} {p.refund_id ? `(Refund ID: ${p.refund_id})` : ''}
                                  </div>
                                )}
                              </div>
                              <div className="text-right font-mono-num">
                                <div className="text-sm font-bold">₹{p.amount}</div>
                                <div className="text-[11px] text-slate-500">Comm: ₹{p.platform_commission}</div>
                              </div>
                            </div>

                            {isSuccess && p.refund_status !== 'refunded' && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                                  <RotateCcw className="w-3.5 h-3.5" /> Refund Tracking:
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        apiRequest(`/api/admin/payments/${p.id}/refund`, {
                                          method: 'PATCH',
                                          body: {
                                            refundStatus: 'refund_processing',
                                            processViaRazorpay: Boolean(p.gateway_payment_id && config?.razorpayConfigured),
                                          },
                                        }),
                                      'Refund marked processing.'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-purple-300 dark:border-purple-800 text-purple-700 dark:text-purple-300 font-semibold"
                                >
                                  Start Refund Processing
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        apiRequest(`/api/admin/payments/${p.id}/refund`, {
                                          method: 'PATCH',
                                          body: { refundStatus: 'refunded', refundReason: 'Refund settled and verified' },
                                        }),
                                      'Refund marked refunded.'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-purple-700 text-white font-semibold"
                                >
                                  Mark Refunded
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        apiRequest(`/api/admin/payments/${p.id}/refund`, {
                                          method: 'PATCH',
                                          body: { refundStatus: 'refund_rejected', refundReason: 'Ineligible under booking policy' },
                                        }),
                                      'Refund request rejected.'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 font-semibold"
                                >
                                  Reject Refund
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Partner Payout Requests & UTR Settlement */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-bold text-base flex items-center gap-2">
                      <IndianRupee className="w-4 h-4 text-emerald-600" /> Partner Payout Requests &amp; UTR Settlement
                    </h2>
                    <p className="text-xs text-slate-500">
                      Review withdrawal requests from Workers, Mechanics, Drivers, Delivery Partners, Sellers &amp; Machine Owners.
                    </p>
                  </div>
                  <span className="text-xs font-mono-num font-bold text-slate-500">{payoutsList.length} requests</span>
                </div>

                {payoutsList.length === 0 ? (
                  <p className="text-xs text-slate-500">No partner payout requests submitted yet.</p>
                ) : (
                  <div className="space-y-3">
                    {payoutsList.map((p) => {
                      const utrVal = payoutUtrs[p.id] ?? p.utr_number ?? '';
                      return (
                        <div
                          key={p.id}
                          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                  {p.partner_name || 'Partner'}
                                </span>
                                <span className="uppercase font-semibold text-blue-700 dark:text-blue-400">
                                  {p.partner_role}
                                </span>
                                {p.partner_mobile && (
                                  <span className="font-mono-num text-slate-500">{p.partner_mobile}</span>
                                )}
                                <span
                                  className={`font-bold capitalize ${
                                    p.status === 'paid'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : p.status === 'rejected'
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  · {p.status}
                                </span>
                              </div>
                              <div className="font-mono-num text-slate-600 dark:text-slate-300">
                                {p.payout_method.toUpperCase()}: <strong>{p.payout_destination}</strong>
                                {p.ifsc_code ? ` · IFSC ${p.ifsc_code}` : ''} · Holder: {p.account_holder_name}
                              </div>
                              {p.utr_number && (
                                <div className="font-mono-num text-emerald-700 dark:text-emerald-400 font-semibold">
                                  Settled UTR: {p.utr_number}
                                </div>
                              )}
                            </div>
                            <div className="font-display font-extrabold text-lg font-mono-num text-slate-900 dark:text-white">
                              ₹{p.amount}
                            </div>
                          </div>

                          {p.status !== 'paid' && p.status !== 'rejected' && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <input
                                type="text"
                                value={utrVal}
                                onChange={(e) => setPayoutUtrs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                placeholder="Enter Bank/UPI UTR (min 6 chars)"
                                className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num text-xs"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/payouts/${p.id}`, {
                                        method: 'PATCH',
                                        body: { status: 'processing', utrNumber: utrVal.trim() },
                                      }),
                                    'Payout marked processing.'
                                  )
                                }
                                className="min-h-[38px] px-3 rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold"
                              >
                                Mark Processing
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (utrVal.trim().length < 6) {
                                    setFeedback({
                                      kind: 'error',
                                      text: 'Please enter a valid UTR / Reference Number (min 6 characters) before marking Paid.',
                                    });
                                    return;
                                  }
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/payouts/${p.id}`, {
                                        method: 'PATCH',
                                        body: { status: 'paid', utrNumber: utrVal.trim() },
                                      }),
                                    `Payout ₹${p.amount} settled with UTR ${utrVal.trim()}.`
                                  );
                                }}
                                className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 text-white font-semibold"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/payouts/${p.id}`, {
                                        method: 'PATCH',
                                        body: { status: 'rejected', adminNotes: 'Rejected by Admin after verification' },
                                      }),
                                    'Payout request rejected.'
                                  )
                                }
                                className="min-h-[38px] px-3 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'security' && (
            isSuperAdmin ? (
              <SecurityDashboardTab
                onError={(msg) => setFeedback({ kind: 'error', text: msg })}
                onNotice={(msg) => setFeedback({ kind: 'info', text: msg })}
              />
            ) : (
              <div className="p-6 rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
                Only the authorized Super Admin owner account can access the Enterprise Security &amp; Recovery Dashboard.
              </div>
            )
          )}

          {tab === 'sellers' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="font-display font-bold text-base flex items-center gap-2">
                <Store className="w-4 h-4 text-blue-700" /> Registered Shops &amp; Seller Verification ({data.sellers?.length || 0})
              </h2>
              {!data.sellers || data.sellers.length === 0 ? (
                <p className="text-xs text-slate-500">No local sellers or shops registered yet.</p>
              ) : (
                data.sellers.map((s) => (
                  <div key={s.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-sm">
                        {s.shop_name} <span className="text-slate-500 font-normal">({s.category})</span>
                      </div>
                      <div className="text-slate-500">
                        Owner: {s.owner_name} · {s.mobile || 'No mobile'} · {s.district}, {s.state} · Products: {s.products_count}
                      </div>
                      <div className="font-mono-num mt-0.5">
                        KYC Status: <strong className="capitalize">{s.verification_status}</strong> · {s.is_open ? 'Open' : 'Closed'}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            () =>
                              apiRequest(`/api/admin/sellers/${s.id}/verification`, {
                                method: 'PATCH',
                                body: { verificationStatus: 'verified' },
                              }),
                            `${s.shop_name} verified!`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verify Shop
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            () =>
                              apiRequest(`/api/admin/sellers/${s.id}/verification`, {
                                method: 'PATCH',
                                body: { verificationStatus: 'rejected' },
                              }),
                            `${s.shop_name} rejected.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'staff' && (
            <StaffManagementTab
              onError={(msg) => setFeedback({ kind: 'error', text: msg })}
              onNotice={(msg) => setFeedback({ kind: 'info', text: msg })}
            />
          )}

          {tab === 'users' && (() => {
            const q = userSearch.trim().toLowerCase();
            const filteredUsers = data.users.filter((u) => {
              if (!showCatalogProviders && u.is_catalog_provider === 1) return false;
              if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
              if (!q) return true;
              return [u.full_name, u.mobile, u.email, u.role, u.district, u.state]
                .filter(Boolean)
                .some((v) => String(v).toLowerCase().includes(q));
            });
            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, phone, role, city..."
                      className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={userRoleFilter}
                      onChange={(e) => setUserRoleFilter(e.target.value)}
                      className="min-h-[36px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 capitalize"
                    >
                      <option value="all">All Roles</option>
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCatalogProviders}
                      onChange={(e) => setShowCatalogProviders(e.target.checked)}
                    />
                    <span>Show Catalog Sample Providers ({data.users.filter((u) => u.is_catalog_provider === 1).length})</span>
                  </label>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-3">Name</th>
                        <th className="p-3">Contact</th>
                        <th className="p-3">Role</th>
                        <th className="p-3">Location</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-slate-500">
                            No matching accounts found.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.id}>
                            <td className="p-3 font-semibold">{u.full_name}</td>
                            <td className="p-3 font-mono-num">{u.mobile || u.email || '—'}</td>
                            <td className="p-3">
                              {isSuperAdmin && u.is_catalog_provider === 0 && u.id !== user.id ? (
                                <select
                                  aria-label={`Role for ${u.full_name}`}
                                  value={u.role}
                                  onChange={(e) => {
                                    const nextRole = e.target.value;
                                    if (nextRole === u.role) return;
                                    runAction(
                                      () =>
                                        apiRequest(`/api/admin/users/${u.id}/role`, {
                                          method: 'PATCH',
                                          body: { role: nextRole },
                                        }),
                                      `Updated ${u.full_name} role to ${nextRole}.`
                                    );
                                  }}
                                  className="min-h-[32px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold capitalize"
                                >
                                  {ASSIGNABLE_ROLES.map((r) => (
                                    <option key={r} value={r}>
                                      {r.replace(/_/g, ' ')}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="capitalize">{u.role.replace(/_/g, ' ')}</span>
                              )}
                            </td>
                            <td className="p-3">{[u.district, u.state].filter(Boolean).join(', ') || '—'}</td>
                            <td className="p-3 capitalize font-semibold">{u.status}</td>
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/users/${u.id}/status`, {
                                        method: 'PATCH',
                                        body: { status: u.status === 'active' ? 'suspended' : 'active' },
                                      }),
                                    `Updated ${u.full_name} status.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                              >
                                {u.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {tab === 'kyc' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="font-display font-bold text-base flex items-center gap-2"><FileCheck2 className="w-4 h-4" /> Identity & Skill Verification Queue</h2>
              {data.documents.length === 0 ? (
                <p className="text-xs text-slate-500">No KYC documents submitted yet.</p>
              ) : (
                data.documents.map((d) => (
                  <div key={d.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold">{d.full_name} ({d.role})</div>
                      <div className="font-mono-num text-slate-500">{d.doc_type} · {d.doc_number_masked} · Status: {d.status}</div>
                      {d.file_url && (
                        <button
                          type="button"
                          disabled={docPreviewLoading}
                          onClick={async () => {
                            setDocPreviewLoading(true);
                            setFeedback(null);
                            try {
                              if (docPreview?.objectUrl) URL.revokeObjectURL(docPreview.objectUrl);
                              const { objectUrl, mimeType } = await fetchProtectedFileObjectUrl(d.file_url);
                              setDocPreview({
                                title: `${d.full_name} · ${d.doc_type} (${d.doc_number_masked})`,
                                objectUrl,
                                mimeType,
                              });
                            } catch (err) {
                              setFeedback({
                                kind: 'error',
                                text: err instanceof Error ? err.message : 'Unable to load KYC document.',
                              });
                            } finally {
                              setDocPreviewLoading(false);
                            }
                          }}
                          className="text-blue-700 dark:text-blue-400 underline font-medium"
                        >
                          {docPreviewLoading ? 'Loading Document...' : 'Inspect Uploaded File'}
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            () => apiRequest(`/api/admin/documents/${d.id}`, { method: 'PATCH', body: { status: 'verified' } }),
                            'Document verified.'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Approve KYC
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            () => apiRequest(`/api/admin/documents/${d.id}`, { method: 'PATCH', body: { status: 'rejected', adminNotes: 'Blurry or mismatched document' } }),
                            'Document rejected.'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'machines' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="font-display font-bold text-base">Machine Listing Approvals</h2>
              {data.machines.map((m) => (
                <div key={m.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold">{m.machine_name} ({m.machine_type})</div>
                    <div className="text-slate-500">{m.business_name} · {m.district}, {m.state} · Status: <strong>{m.approval_status}</strong></div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => apiRequest(`/api/admin/machines/${m.id}/approval`, { method: 'PATCH', body: { approvalStatus: 'approved' } }),
                          'Machine approved.'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => apiRequest(`/api/admin/machines/${m.id}/approval`, { method: 'PATCH', body: { approvalStatus: 'rejected' } }),
                          'Machine rejected.'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'roles' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="font-display font-bold text-base">Approved Role-Switch Requests</h2>
              {data.roleRequests.length === 0 ? (
                <p className="text-xs text-slate-500">No role switch requests submitted.</p>
              ) : (
                data.roleRequests.map((r) => (
                  <div key={r.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold">{r.full_name} → {r.requested_role.replace('_', ' ')}</div>
                      <div className="text-slate-500">{r.mobile || r.email} · Status: {r.status}</div>
                    </div>
                    {r.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              () => apiRequest(`/api/admin/role-requests/${r.id}`, { method: 'PATCH', body: { status: 'approved' } }),
                              'Role upgrade approved.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                        >
                          Approve Switch
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              () => apiRequest(`/api/admin/role-requests/${r.id}`, { method: 'PATCH', body: { status: 'rejected' } }),
                              'Role request declined.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'categories' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(
                    () =>
                      apiRequest('/api/admin/categories', {
                        method: 'POST',
                        body: { groupName: catGroup, name: catName, description: catDesc, minPrice: catMin, maxPrice: catMax },
                      }).then(() => {
                        setCatName('');
                        setCatDesc('');
                      }),
                    'Service category added.'
                  );
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold mb-1">Group</label>
                  <select value={catGroup} onChange={(e) => setCatGroup(e.target.value)} className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
                    <option value="HOME AND CONSTRUCTION">HOME AND CONSTRUCTION</option>
                    <option value="REPAIR SERVICES">REPAIR SERVICES</option>
                    <option value="AGRICULTURE SERVICES">AGRICULTURE SERVICES</option>
                    <option value="SHOPPING & ELECTRONICS">SHOPPING & ELECTRONICS</option>
                    <option value="DAILY NEEDS & SHOPPING">DAILY NEEDS & SHOPPING</option>
                    <option value="TRANSPORT & VEHICLES">TRANSPORT & VEHICLES</option>
                    <option value="LIFESTYLE & PERSONAL">LIFESTYLE & PERSONAL</option>
                    <option value="EDUCATION & PRO SERVICES">EDUCATION & PRO SERVICES</option>
                    <option value="OTHER SERVICES">OTHER SERVICES</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Category Name *</label>
                  <input type="text" required value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="e.g. Borewell Drilling" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Description</label>
                  <input type="text" value={catDesc} onChange={(e) => setCatDesc(e.target.value)} placeholder="Short details" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                </div>
                <div className="flex gap-2">
                  <input type="number" value={catMin} onChange={(e) => setCatMin(Number(e.target.value))} className="w-1/2 min-h-[40px] px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
                  <input type="number" value={catMax} onChange={(e) => setCatMax(Number(e.target.value))} className="w-1/2 min-h-[40px] px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
                </div>
                <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1">
                  <Plus className="w-4 h-4" /> Add Category
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {data.categories.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{c.name}</div>
                      <div className="text-[11px] text-slate-500">{c.group_name}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(() => apiRequest(`/api/admin/categories/${c.id}`, { method: 'DELETE' }), 'Category removed.')
                      }
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Add Unlimited Services */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const chosenCatId = svcCatId || data.categories[0]?.id || '';
                  if (!chosenCatId) return;
                  runAction(
                    () =>
                      apiRequest('/api/admin/services', {
                        method: 'POST',
                        body: {
                          categoryId: chosenCatId,
                          name: svcName,
                          description: svcDesc,
                          unitLabel: svcUnit,
                          basePriceMin: svcMin,
                          basePriceMax: svcMax,
                          isPopular: true,
                        },
                      }).then(() => {
                        setSvcName('');
                        setSvcDesc('');
                      }),
                    'Service added to marketplace.'
                  );
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <h3 className="font-display font-bold text-base">Add Service Under Category</h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Category *</label>
                    <select
                      value={svcCatId || data.categories[0]?.id || ''}
                      onChange={(e) => setSvcCatId(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {data.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Service Title *</label>
                    <input
                      type="text"
                      required
                      value={svcName}
                      onChange={(e) => setSvcName(e.target.value)}
                      placeholder="e.g. AC Gas Refill"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Description</label>
                    <input
                      type="text"
                      value={svcDesc}
                      onChange={(e) => setSvcDesc(e.target.value)}
                      placeholder="Service details"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Unit</label>
                    <input
                      type="text"
                      value={svcUnit}
                      onChange={(e) => setSvcUnit(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={50}
                      value={svcMin}
                      onChange={(e) => setSvcMin(Number(e.target.value))}
                      className="w-1/2 min-h-[40px] px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                    <input
                      type="number"
                      min={50}
                      value={svcMax}
                      onChange={(e) => setSvcMax(Number(e.target.value))}
                      className="w-1/2 min-h-[40px] px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-4 h-4" /> Add Service
                  </button>
                </div>

                {data.services && data.services.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto text-xs">
                    {data.services.map((svc) => (
                      <div
                        key={svc.id}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold truncate">{svc.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {svc.category_name || 'Service'} · ₹{svc.base_price_min}–₹{svc.base_price_max}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => apiRequest(`/api/admin/services/${svc.id}`, { method: 'DELETE' }), 'Service removed.')
                          }
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>
          )}

          {tab === 'bookings' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base">Bookings & Payment Status</h2>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="px-3 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold"
                >
                  Open Payment & Refund Dashboard
                </button>
              </div>
              {data.bookings.length === 0 ? (
                <p className="text-xs text-slate-500">No bookings recorded yet.</p>
              ) : (
                data.bookings.map((b) => (
                  <div key={b.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-mono-num font-bold">{b.booking_code} · {b.status}</div>
                      <div>{b.service_title} ({b.customer_name} → {b.provider_name})</div>
                      <div className="text-slate-500 font-mono-num">
                        Total ₹{b.total_amount} · Commission ₹{b.platform_commission} · Payment: {b.payment_status || 'unpaid'}
                        {b.transaction_id ? ` · Txn: ${b.transaction_id}` : ''}
                        {b.refund_status && b.refund_status !== 'none' ? ` · Refund: ${b.refund_status}` : ''}
                      </div>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {b.payment_status === 'verified_paid'
                        ? `Verified (${b.receipt_number || 'Paid'})`
                        : 'Verified solely via Gateway / Provider Cash'}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'complaints' && (
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="font-display font-bold text-base flex items-center gap-2"><MessageSquareWarning className="w-4 h-4" /> Complaints & Refund Approvals</h2>
                {data.complaints.length === 0 ? (
                  <p className="text-xs text-slate-500">No complaints or disputes filed.</p>
                ) : (
                  data.complaints.map((c) => (
                    <div key={c.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                      <div className="flex justify-between font-bold">
                        <span>{c.subject}</span>
                        <span className="capitalize">{c.status}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{c.description}</p>
                      <div className="text-slate-500">By {c.reporter_name} · Category: {c.category}</div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              () => apiRequest(`/api/admin/complaints/${c.id}`, { method: 'PATCH', body: { status: 'resolved', adminResolution: 'Resolved by Admin', refundApproved: false } }),
                              'Complaint marked resolved.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-blue-800 text-white font-semibold"
                        >
                          Mark Resolved
                        </button>
                        {c.booking_id && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                () => apiRequest(`/api/admin/complaints/${c.id}`, { method: 'PATCH', body: { status: 'resolved', adminResolution: 'Refund approved by Admin', refundApproved: true } }),
                                'Refund approved and complaint resolved.'
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                          >
                            Approve Refund
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="font-display font-bold text-base">Customer Support Tickets</h2>
                <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                  {supportMsgs.length === 0 ? (
                    <p className="text-slate-500">No support messages yet.</p>
                  ) : (
                    supportMsgs.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setReplyTargetUserId(m.user_id)}
                        className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>{m.sender_name} ({m.sender_role})</span>
                          <span className="font-mono-num text-[11px] text-slate-400">{m.ticket_id}</span>
                        </div>
                        <p className="mt-1">{m.message}</p>
                      </button>
                    ))
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!replyTargetUserId) return;
                    runAction(
                      () => apiRequest('/api/support', { method: 'POST', body: { message: replyText, targetUserId: replyTargetUserId } }).then(() => setReplyText('')),
                      'Reply dispatched to user.'
                    );
                  }}
                  className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                >
                  <input
                    type="text"
                    required
                    value={replyTargetUserId}
                    onChange={(e) => setReplyTargetUserId(e.target.value)}
                    placeholder="Target User ID (click a message above)"
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write official support reply..."
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button type="submit" className="min-h-[40px] px-3.5 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1">
                      <Send className="w-3.5 h-3.5" /> Reply
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {tab === 'offers' && (
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="font-display font-bold text-base">Offers & Promotions</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      () =>
                        apiRequest('/api/admin/advertisements', {
                          method: 'POST',
                          body: { title: adTitle, subtitle: adSub, offerCode: adCode, discountText: adDisc },
                        }).then(() => {
                          setAdTitle('');
                          setAdSub('');
                          setAdCode('');
                          setAdDisc('');
                        }),
                      'Offer published.'
                    );
                  }}
                  className="space-y-2.5 text-xs"
                >
                  <input type="text" required value={adTitle} onChange={(e) => setAdTitle(e.target.value)} placeholder="Offer title" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <input type="text" value={adSub} onChange={(e) => setAdSub(e.target.value)} placeholder="Subtitle" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" required value={adCode} onChange={(e) => setAdCode(e.target.value)} placeholder="Code (e.g. HARVEST10)" className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                    <input type="text" value={adDisc} onChange={(e) => setAdDisc(e.target.value)} placeholder="Discount text" className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  </div>
                  <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white font-semibold">Publish Offer</button>
                </form>
                <div className="space-y-2 pt-2">
                  {data.advertisements.map((a) => (
                    <div key={a.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold">{a.title} ({a.offer_code})</div>
                        <div className="text-slate-500">{a.discount_text}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => runAction(() => apiRequest(`/api/admin/advertisements/${a.id}`, { method: 'DELETE' }), 'Offer removed.')}
                        className="p-1.5 text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(
                    () =>
                      apiRequest('/api/admin/broadcast', { method: 'POST', body: { title: bTitle, body: bBody } }).then(() => {
                        setBTitle('');
                        setBBody('');
                      }),
                    'Notification broadcast sent to all registered users.'
                  );
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <h2 className="font-display font-bold text-base flex items-center gap-2"><Megaphone className="w-4 h-4" /> Broadcast Announcement</h2>
                <input type="text" required value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="Announcement title" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                <textarea required rows={3} value={bBody} onChange={(e) => setBBody(e.target.value)} placeholder="Message to send via real-time notification stream..." className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                <button type="submit" className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold">
                  Send Real-Time Broadcast
                </button>
              </form>
            </div>
          )}

          {tab === 'settings' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  () =>
                    apiRequest('/api/admin/settings', {
                      method: 'PUT',
                      body: {
                        commissionRatePct: commRate,
                        referralDiscountAmount: refDiscount,
                        upiMerchantVpa: upiVpa,
                        supportPhone: supPhone,
                        supportEmail: supEmail,
                      },
                    }),
                  'Platform settings updated.'
                );
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 max-w-xl"
            >
              <h2 className="font-display font-bold text-base flex items-center gap-2"><Settings className="w-4 h-4" /> Commission & Marketplace Settings</h2>
              <div>
                <label className="block text-xs font-semibold mb-1">Platform Commission Rate (%)</label>
                <input type="number" min={0} max={35} value={commRate} onChange={(e) => setCommRate(Number(e.target.value))} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Referral Reward Discount (₹ for Referrer & Friend)</label>
                <input type="number" min={10} max={2000} value={refDiscount} onChange={(e) => setRefDiscount(Number(e.target.value))} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Merchant UPI VPA</label>
                <input type="text" value={upiVpa} onChange={(e) => setUpiVpa(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Support Helpline Phone</label>
                <input type="text" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Support Email</label>
                <input type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </div>
              <button type="submit" className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-800 text-white text-xs font-semibold">
                Save Platform Settings
              </button>
            </form>
          )}

          {tab === 'shop' && shopAdminData && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-emerald-600" /> Customer Shop &amp; Custom Delivery Orders ({shopAdminData.orders.length})
                  </h2>
                </div>
                {shopAdminData.orders.length === 0 ? (
                  <p className="text-xs text-slate-500">No shop orders received yet.</p>
                ) : (
                  <div className="space-y-3">
                    {shopAdminData.orders.map((ord) => (
                      <div key={ord.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-num font-bold mr-2">{ord.order_code}</span>
                            <span className="font-bold">{ord.customer_name || ord.customer_id}</span>
                            {ord.contact_mobile && <span className="ml-2 text-slate-500">({ord.contact_mobile})</span>}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 font-semibold">
                              {ord.order_status}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                              {ord.payment_method.toUpperCase()} · {ord.payment_status}
                            </span>
                            <span className="font-mono-num font-bold text-sm">
                              {ord.total_amount > 0 ? `₹${ord.total_amount}` : 'Quote needed'}
                            </span>
                          </div>
                        </div>

                        <div className="text-slate-600 dark:text-slate-300">
                          {ord.order_type === 'custom'
                            ? `Custom Request: ${ord.custom_item_title} ${ord.custom_item_details ? `— ${ord.custom_item_details}` : ''}`
                            : ord.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                        </div>
                        <div className="text-slate-500">Address: {ord.delivery_address}</div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {ord.order_type === 'custom' && ord.payment_status !== 'verified_paid' && (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                placeholder="Item ₹ quote"
                                value={shopQuotes[ord.id] ?? ''}
                                onChange={(e) => setShopQuotes((p) => ({ ...p, [ord.id]: e.target.value }))}
                                className="w-28 min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const qVal = Number(shopQuotes[ord.id]);
                                  if (!Number.isFinite(qVal) || qVal <= 0) return;
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/shop/orders/${ord.id}/status`, {
                                        method: 'PATCH',
                                        body: { orderStatus: 'Confirmed', quotedTotalAmount: qVal },
                                      }),
                                    `Quoted ₹${qVal} for ${ord.order_code}.`
                                  );
                                }}
                                className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                              >
                                Send Quote
                              </button>
                            </div>
                          )}

                          {(['Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'] as ShopOrderStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={ord.order_status === st}
                              onClick={() =>
                                runAction(
                                  () =>
                                    apiRequest(`/api/admin/shop/orders/${ord.id}/status`, {
                                      method: 'PATCH',
                                      body: { orderStatus: st },
                                    }),
                                  `Order ${ord.order_code} updated to ${st}.`
                                )
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg border font-semibold ${
                                ord.order_status === st
                                  ? 'bg-blue-800 text-white border-blue-800'
                                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid lg:grid-cols-2 gap-5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      () =>
                        apiRequest('/api/admin/shop/products', {
                          method: 'POST',
                          body: {
                            name: prodName,
                            nameHi: prodNameHi,
                            category: prodCat,
                            unit: prodUnit,
                            price: prodPrice,
                            mrp: prodMrp,
                            stockQty: prodStock,
                          },
                        }).then(() => {
                          setProdName('');
                          setProdNameHi('');
                        }),
                      'Shop product added.'
                    );
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 text-xs"
                >
                  <h3 className="font-display font-bold text-base flex items-center gap-2">
                    <Plus className="w-4 h-4" /> Add Shop Product
                  </h3>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Product Name (English)"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    value={prodNameHi}
                    onChange={(e) => setProdNameHi(e.target.value)}
                    placeholder="Product Name (Hindi - optional)"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={prodCat}
                      onChange={(e) => setProdCat(e.target.value)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option>Kirana &amp; Groceries</option>
                      <option>Electrical &amp; Tools</option>
                      <option>Plumbing &amp; Hardware</option>
                      <option>Agriculture &amp; Farm</option>
                      <option>Home &amp; Essentials</option>
                    </select>
                    <input
                      type="text"
                      value={prodUnit}
                      onChange={(e) => setProdUnit(e.target.value)}
                      placeholder="Unit (e.g. 5 kg, 1 pc)"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={1}
                      value={prodPrice}
                      onChange={(e) => setProdPrice(Number(e.target.value))}
                      placeholder="Price ₹"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                    <input
                      type="number"
                      min={1}
                      value={prodMrp}
                      onChange={(e) => setProdMrp(Number(e.target.value))}
                      placeholder="MRP ₹"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                    <input
                      type="number"
                      min={0}
                      value={prodStock}
                      onChange={(e) => setProdStock(Number(e.target.value))}
                      placeholder="Stock Qty"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                  </div>
                  <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-blue-800 text-white font-semibold">
                    Add Product
                  </button>
                </form>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
                  <h3 className="font-display font-bold text-base">Catalog Products ({shopAdminData.products.length})</h3>
                  <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
                    {shopAdminData.products.map((p) => (
                      <div key={p.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{p.name}</div>
                          <div className="text-slate-500">
                            {p.category} · {p.unit} · ₹{p.price} · Stock: {p.stock_qty}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => runAction(() => apiRequest(`/api/admin/shop/products/${p.id}`, { method: 'DELETE' }), 'Product deleted.')}
                          className="p-1.5 text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'logistics' && (
            <div className="space-y-5">
              {/* Rides Oversight */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="font-display font-bold text-lg flex items-center gap-2">
                  <CarFront className="w-4 h-4 text-blue-700" /> BIR Ride Bookings ({logisticsData?.rides?.length || 0})
                </h2>
                {!logisticsData?.rides || logisticsData.rides.length === 0 ? (
                  <p className="text-xs text-slate-500">No ride bookings recorded yet.</p>
                ) : (
                  <div className="space-y-2.5 max-h-80 overflow-y-auto text-xs">
                    {logisticsData.rides.map((r) => (
                      <div key={r.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">
                            <span className="font-mono-num text-blue-800 dark:text-blue-400 mr-1.5">{r.ride_code}</span>
                            {r.vehicle_type} · ₹{r.fare} · <span className="text-emerald-700 dark:text-emerald-400">{r.status}</span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">
                            {r.pickup_address} → {r.drop_address}
                          </div>
                          <div className="text-slate-500">
                            Customer: {r.customer_name} · Driver: {r.driver_name || 'Searching'}
                            {r.payment_status ? ` · Payment: ${r.payment_status}` : ''}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {r.status !== 'Completed' && r.status !== 'Cancelled' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/rides/${r.id}/status`, {
                                        method: 'PATCH',
                                        body: { status: 'Completed' },
                                      }),
                                    `Ride ${r.ride_code} marked Completed.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/rides/${r.id}/status`, {
                                        method: 'PATCH',
                                        body: { status: 'Cancelled' },
                                      }),
                                    `Ride ${r.ride_code} cancelled.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 font-semibold"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid lg:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-lg">
                    Resale Listings Moderation ({logisticsData?.resaleListings.length || 0})
                  </h2>
                  {!logisticsData || logisticsData.resaleListings.length === 0 ? (
                    <p className="text-xs text-slate-500">No resale listings submitted yet.</p>
                  ) : (
                    <div className="space-y-2.5 max-h-96 overflow-y-auto text-xs">
                      {logisticsData.resaleListings.map((rl) => (
                        <div key={rl.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold">{rl.title} · ₹{rl.price}</div>
                            <div className="text-slate-500">
                              Seller: {rl.seller_name} · {rl.category} · Status: {rl.status}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  () =>
                                    apiRequest(`/api/admin/resale/${rl.id}/verify`, {
                                      method: 'PATCH',
                                      body: { isVerified: rl.is_verified !== 1 },
                                    }),
                                  rl.is_verified === 1 ? 'Verification removed.' : 'Resale listing verified.'
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-lg font-bold ${
                                rl.is_verified === 1
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-blue-600 text-white'
                              }`}
                            >
                              {rl.is_verified === 1 ? 'Verified ✓' : 'Verify'}
                            </button>
                            {rl.status !== 'removed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    () =>
                                      apiRequest(`/api/admin/resale/${rl.id}/verify`, {
                                        method: 'PATCH',
                                        body: { status: 'removed' },
                                      }),
                                    'Resale listing removed.'
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-red-300 text-red-700 font-bold"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-lg">
                    Parcel Deliveries &amp; Resale Orders
                  </h2>
                  <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
                    {(logisticsData?.deliveries || []).map((d) => (
                      <div key={d.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{d.tracking_code} · {d.parcel_title}</div>
                          <div className="text-slate-500">
                            Sender: {d.customer_name} · Partner: {d.partner_name || 'Unassigned'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right">
                            <div className="font-bold tabular-nums">₹{d.fee}</div>
                            <div className="text-blue-700 dark:text-blue-400 font-semibold">{d.status}</div>
                          </div>
                          {d.status !== 'Delivered' && d.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  () =>
                                    apiRequest(`/api/admin/deliveries/${d.id}/status`, {
                                      method: 'PATCH',
                                      body: { status: 'Delivered' },
                                    }),
                                  `Delivery ${d.tracking_code} marked Delivered.`
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Deliver
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {(logisticsData?.resaleOrders || []).map((ro) => (
                      <div key={ro.id} className="p-3 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{ro.order_code} · {ro.listing_title}</div>
                          <div className="text-slate-500">Buyer: {ro.buyer_name}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold tabular-nums">₹{ro.total_amount}</div>
                          <div className="text-emerald-700 dark:text-emerald-400 font-semibold">{ro.order_status}</div>
                        </div>
                      </div>
                    ))}
                    {(!logisticsData || (logisticsData.deliveries.length === 0 && logisticsData.resaleOrders.length === 0)) && (
                      <p className="text-slate-500">No parcel deliveries or resale orders recorded yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {docPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold truncate pr-3">{docPreview.title}</div>
              <div className="flex items-center gap-2">
                <a
                  href={docPreview.objectUrl}
                  download="kyc-document"
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(docPreview.objectUrl);
                    setDocPreview(null);
                  }}
                  aria-label="Close document preview"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center min-h-[320px]">
              {docPreview.mimeType.includes('pdf') ? (
                <iframe src={docPreview.objectUrl} title={docPreview.title} className="w-full h-[65vh] rounded-lg border border-slate-200 dark:border-slate-800" />
              ) : (
                <img src={docPreview.objectUrl} alt={docPreview.title} className="max-w-full max-h-[70vh] rounded-lg object-contain" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
