import React, { useCallback, useEffect, useState } from 'react';
import {
  Store,
  Package,
  ShoppingBag,
  IndianRupee,
  Star,
  Plus,
  Trash2,
  Edit3,
  Upload,
  ShieldCheck,
  FileCheck2,
  Save,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, uploadFileAsBase64 } from '../lib/api';
import { IndiaStateNode, SellerProfile, ShopOrder, ShopOrderStatus, ShopProduct, User } from '../types';
import { PartnerPayoutSection } from './PartnerPayoutSection';

interface DocumentRow {
  id: string;
  doc_type: string;
  doc_number_masked: string;
  file_url: string;
  status: string;
  admin_notes: string;
  created_at: string;
}

interface SellerDashboardProps {
  user: User | null;
  indiaLocations: IndiaStateNode[];
  onRequireAuth: () => void;
  onRefreshCatalog: () => void;
}

const PRODUCT_CATEGORIES = [
  'Kirana & Groceries',
  'Mobile & Electronics',
  'Fashion & Apparel',
  'Food & Tiffin',
  'Electrical & Tools',
  'Plumbing & Hardware',
  'Agriculture & Farm',
  'Home & Essentials',
  'Beauty & Personal Care',
  'Books & Stationery',
];

const SHOP_CATEGORIES = [
  'Grocery & Daily Needs',
  'Mobile & Electronics',
  'Fashion & Shopping',
  'Food & Tiffin',
  'Hardware, Electrical & Tools',
  'Agriculture & Farm Supplies',
  'Beauty & Salon Supplies',
  'Books & Stationery',
  'General Local Store',
];

export function SellerDashboard({
  user,
  indiaLocations,
  onRequireAuth,
  onRefreshCatalog,
}: SellerDashboardProps) {
  const [profile, setProfile] = useState<SellerProfile | null>(null);
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [totalEarned, setTotalEarned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [activeSection, setActiveSection] = useState<'orders' | 'products' | 'profile'>('orders');

  // Shop profile form
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [shopCategory, setShopCategory] = useState('Grocery & Daily Needs');
  const [shopDesc, setShopDesc] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [stateName, setStateName] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [villageName, setVillageName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [isOpen, setIsOpen] = useState(true);
  const [payoutUpi, setPayoutUpi] = useState('');
  const [shopImageUrl, setShopImageUrl] = useState('');
  const [uploadingShopImg, setUploadingShopImg] = useState(false);

  // Add/Edit Product form
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodNameHi, setProdNameHi] = useState('');
  const [prodCategory, setProdCategory] = useState('Kirana & Groceries');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState(199);
  const [prodMrp, setProdMrp] = useState(249);
  const [prodUnit, setProdUnit] = useState('1 unit');
  const [prodStock, setProdStock] = useState(25);
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  // KYC Document form
  const [docType, setDocType] = useState('gst_or_shop_license');
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [docFileUrl, setDocFileUrl] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!user || (user.role !== 'seller' && user.role !== 'admin')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [dash, docsRes] = await Promise.all([
        apiRequest<{
          profile: SellerProfile | null;
          products: ShopProduct[];
          orders: ShopOrder[];
          totalEarned: number;
        }>('/api/seller/dashboard'),
        apiRequest<{ documents: DocumentRow[] }>('/api/documents'),
      ]);
      setProfile(dash.profile);
      setProducts(dash.products || []);
      setOrders(dash.orders || []);
      setTotalEarned(dash.totalEarned || 0);
      setDocuments(docsRes.documents || []);

      if (dash.profile) {
        const p = dash.profile;
        setShopName(p.shop_name || '');
        setOwnerName(p.owner_name || '');
        setShopCategory(p.category || 'Grocery & Daily Needs');
        setShopDesc(p.description || '');
        setShopAddress(p.address || '');
        setStateName(p.state || '');
        setDistrictName(p.district || '');
        setVillageName(p.village || '');
        setPinCode(p.pin_code || '');
        setIsOpen(Boolean(p.is_open));
        setPayoutUpi(p.payout_upi || '');
        setShopImageUrl(p.shop_image_url || '');
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to load seller dashboard.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!user) {
    return (
      <div className="p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <Store className="w-10 h-10 text-blue-700 mx-auto" />
        <h2 className="font-display font-bold text-xl">Seller &amp; Local Shop Dashboard</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Sign in or register as a Seller / Local Shop Owner to list products, manage stock, fulfill orders, and track your earnings.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
        >
          Sign In / Register Shop
        </button>
      </div>
    );
  }

  if (user.role !== 'seller' && user.role !== 'admin') {
    return (
      <div className="p-8 rounded-3xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200">
        Your current role is <strong>{user.role}</strong>. To open a Seller Shop on BIR, submit a verified Role Switch Request from your Account tab.
      </div>
    );
  }

  const handleToggleOpen = async () => {
    const next = !isOpen;
    setIsOpen(next);
    try {
      await apiRequest('/api/seller/profile', { method: 'PUT', body: { isOpen: next } });
      setFeedback({ kind: 'info', text: `Shop status updated to ${next ? 'Open for Orders' : 'Closed'}.` });
      onRefreshCatalog();
    } catch (err) {
      setIsOpen(!next);
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update shop status.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('profile');
    setFeedback(null);
    try {
      await apiRequest('/api/seller/profile', {
        method: 'PUT',
        body: {
          shopName,
          ownerName,
          category: shopCategory,
          description: shopDesc,
          address: shopAddress,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode,
          isOpen,
          payoutUpi: payoutUpi.trim(),
          shopImageUrl: shopImageUrl || undefined,
        },
      });
      setFeedback({ kind: 'info', text: 'Shop profile updated successfully.' });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to save shop profile.' });
    } finally {
      setBusyId(null);
    }
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProdName('');
    setProdNameHi('');
    setProdCategory('Kirana & Groceries');
    setProdDesc('');
    setProdPrice(199);
    setProdMrp(249);
    setProdUnit('1 unit');
    setProdStock(25);
    setProdImageUrl('');
  };

  const handleStartEditProduct = (p: ShopProduct) => {
    setEditingProductId(p.id);
    setProdName(p.name);
    setProdNameHi(p.name_hi || '');
    setProdCategory(p.category);
    setProdDesc(p.description || '');
    setProdPrice(p.price);
    setProdMrp(p.mrp);
    setProdUnit(p.unit || '1 unit');
    setProdStock(p.stock_qty);
    setProdImageUrl(p.image_url || '');
    setActiveSection('products');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('product-form');
    setFeedback(null);
    try {
      const payload = {
        name: prodName.trim(),
        nameHi: prodNameHi.trim(),
        category: prodCategory,
        description: prodDesc.trim(),
        price: Number(prodPrice),
        mrp: Number(prodMrp) >= Number(prodPrice) ? Number(prodMrp) : Number(prodPrice),
        unit: prodUnit.trim() || '1 unit',
        stockQty: Math.max(0, Math.floor(Number(prodStock) || 0)),
        imageUrl: prodImageUrl || undefined,
      };
      if (editingProductId) {
        await apiRequest(`/api/seller/products/${editingProductId}`, {
          method: 'PUT',
          body: payload,
        });
        setFeedback({ kind: 'info', text: 'Product updated in catalog.' });
      } else {
        await apiRequest('/api/seller/products', {
          method: 'POST',
          body: payload,
        });
        setFeedback({ kind: 'info', text: 'New product published to BIR Shop!' });
      }
      resetProductForm();
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save product.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleProductActive = async (p: ShopProduct) => {
    setBusyId(p.id);
    try {
      await apiRequest(`/api/seller/products/${p.id}`, {
        method: 'PUT',
        body: { isActive: p.is_active !== 1 },
      });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setBusyId(productId);
    try {
      await apiRequest(`/api/seller/products/${productId}`, { method: 'DELETE' });
      setFeedback({ kind: 'info', text: 'Product removed from catalog.' });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, orderStatus: ShopOrderStatus) => {
    setBusyId(orderId);
    setFeedback(null);
    try {
      await apiRequest(`/api/seller/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { orderStatus },
      });
      setFeedback({ kind: 'info', text: `Order status updated to ${orderStatus}.` });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update order.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleReturnAction = async (orderId: string, action: 'approved' | 'refunded' | 'rejected') => {
    setBusyId(orderId);
    setFeedback(null);
    try {
      await apiRequest(`/api/seller/orders/${orderId}/return`, {
        method: 'PATCH',
        body: { action },
      });
      setFeedback({ kind: 'info', text: `Return request marked ${action}.` });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update return status.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadShopImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingShopImg(true);
    setFeedback(null);
    try {
      const url = await uploadFileAsBase64(file, 'product');
      setShopImageUrl(url);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Shop photo upload failed.' });
    } finally {
      setUploadingShopImg(false);
    }
  };

  const handleUploadProdImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProdImg(true);
    setFeedback(null);
    try {
      const url = await uploadFileAsBase64(file, 'product');
      setProdImageUrl(url);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Image upload failed.' });
    } finally {
      setUploadingProdImg(false);
    }
  };

  const handleUploadDocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const url = await uploadFileAsBase64(file, 'kyc');
      setDocFileUrl(url);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('doc');
    setFeedback(null);
    try {
      await apiRequest('/api/documents', {
        method: 'POST',
        body: { docType, docNumberMasked, fileUrl: docFileUrl },
      });
      setDocNumberMasked('');
      setDocFileUrl('');
      setFeedback({ kind: 'info', text: 'Shop KYC document submitted for Admin verification.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Document submission failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const districts = indiaLocations.find((s) => s.state === stateName)?.districts || [];
  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    if (!nextState) {
      setDistrictName('');
      return;
    }
    const nextDistricts = indiaLocations.find((s) => s.state === nextState)?.districts || [];
    setDistrictName(nextDistricts[0]?.district || '');
  };

  const isVerified = profile?.verification_status === 'verified';

  return (
    <div className="space-y-6">
      {/* Header & KPIs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={shopImageUrl || '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'}
              alt={profile?.shop_name || 'Local Shop'}
              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <ShieldCheck className={`w-4 h-4 ${isVerified ? 'text-emerald-600' : 'text-amber-600'}`} />
                <span className={isVerified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}>
                  Shop KYC Status: {profile?.verification_status || 'pending'}
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-2 truncate">
                <Store className="w-6 h-6 text-blue-700 dark:text-blue-400 shrink-0" />
                <span className="truncate">{profile?.shop_name || 'Seller & Local Shop Dashboard'}</span>
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleOpen}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              isOpen
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {isOpen ? 'Shop Status: Open for Orders' : 'Shop Status: Temporarily Closed'}
          </button>
        </div>

        {!isVerified && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <strong>KYC Verification Pending:</strong> Upload your Shop License / Aadhaar in the{' '}
              <button
                type="button"
                onClick={() => setActiveSection('profile')}
                className="underline font-bold"
              >
                Shop Profile &amp; KYC
              </button>{' '}
              tab. Admin approval is required before confirming or delivering customer orders.
            </div>
          </div>
        )}

        {products.some((p) => p.is_active === 1 && p.stock_qty <= 5) && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>
              <strong>Low Stock Alert:</strong>{' '}
              {products.filter((p) => p.is_active === 1 && p.stock_qty <= 5).length} active product(s) have 5 or fewer units remaining.
            </span>
            <button
              type="button"
              onClick={() => setActiveSection('products')}
              className="font-bold underline shrink-0"
            >
              Restock Now
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Delivered Earnings</div>
            <div className="font-display font-bold text-xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-1 flex items-center">
              <IndianRupee className="w-4 h-4" />
              <span>{totalEarned}</span>
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Catalog Products</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{products.length}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Customer Orders</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{orders.length}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Shop Rating</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1 flex items-center gap-1">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span>{profile?.rating_avg || 0}</span>
              <span className="text-xs font-normal text-slate-500">({profile?.review_count || 0})</span>
            </div>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['orders', `Orders (${orders.length})`, ShoppingBag],
              ['products', `Inventory & Products (${products.length})`, Package],
              ['profile', 'Shop Profile & KYC', Store],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveSection(key)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeSection === key
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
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

      <PartnerPayoutSection user={user} />

      {/* Section 1: Customer Orders */}
      {activeSection === 'orders' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="font-display font-bold text-lg">Incoming Shop Orders &amp; Deliveries</h2>
          {loading ? (
            <p className="text-xs text-slate-500">Loading shop orders...</p>
          ) : orders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-2">
              <Clock className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
              <p>No customer orders yet. Add products to your catalog so nearby buyers can order.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-mono-num font-bold text-blue-700 dark:text-blue-400">
                        {ord.order_code} · {ord.order_status} · {ord.payment_method.toUpperCase()} ({ord.payment_status})
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white">
                        {ord.order_type === 'custom'
                          ? `Custom Order: ${ord.custom_item_title}`
                          : ord.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                      </div>
                      {ord.custom_item_details && (
                        <p className="text-slate-600 dark:text-slate-300">{ord.custom_item_details}</p>
                      )}
                      <div className="text-slate-500">
                        Buyer: <strong>{ord.customer_name || 'Customer'}</strong> ({ord.contact_mobile || ord.customer_mobile || 'Masked'}) ·{' '}
                        {ord.delivery_address}, {ord.district} ({ord.pin_code})
                      </div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="text-base font-bold">₹{ord.total_amount}</div>
                      {ord.coupon_code && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Coupon {ord.coupon_code} (-₹{ord.coupon_discount || 0})
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(['Confirmed', 'Packed', 'Out for Delivery', 'Delivered'] as ShopOrderStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busyId === ord.id || ord.order_status === st || (!isVerified && user.role !== 'admin')}
                        onClick={() => handleUpdateOrderStatus(ord.id, st)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-xl font-semibold inline-flex items-center gap-1 transition-colors ${
                          ord.order_status === st
                            ? 'bg-blue-700 text-white'
                            : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{st}</span>
                      </button>
                    ))}
                    {ord.order_status !== 'Delivered' && ord.order_status !== 'Cancelled' && (
                      <button
                        type="button"
                        disabled={busyId === ord.id}
                        onClick={() => handleUpdateOrderStatus(ord.id, 'Cancelled')}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl border border-red-300 text-red-700 dark:text-red-400 font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>

                  {ord.return_status && ord.return_status !== 'none' && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-amber-900 dark:text-amber-200 uppercase">
                          Return: {ord.return_status}
                        </span>
                        {ord.return_reason && (
                          <span className="text-amber-800 dark:text-amber-300"> — {ord.return_reason}</span>
                        )}
                      </div>
                      {['requested', 'approved'].includes(ord.return_status) && (
                        <div className="flex flex-wrap gap-1.5">
                          {ord.return_status === 'requested' && (
                            <button
                              type="button"
                              disabled={busyId === ord.id}
                              onClick={() => handleReturnAction(ord.id, 'approved')}
                              className="min-h-[34px] px-3 rounded-lg bg-blue-600 text-white font-semibold"
                            >
                              Approve Return
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => handleReturnAction(ord.id, 'refunded')}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                          >
                            Mark Refunded
                          </button>
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => handleReturnAction(ord.id, 'rejected')}
                            className="min-h-[34px] px-3 rounded-lg border border-red-300 text-red-700 dark:text-red-300 font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section 2: Products & Inventory */}
      {activeSection === 'products' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveProduct}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-700" />
                <span>{editingProductId ? 'Edit Product' : 'Add New Product'}</span>
              </h2>
              {editingProductId && (
                <button
                  type="button"
                  onClick={resetProductForm}
                  className="text-xs text-blue-700 dark:text-blue-400 underline font-semibold"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block font-semibold mb-1">Product Name (English) *</label>
              <input
                type="text"
                required
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="e.g. Sharbati Wheat Atta"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Product Name (Hindi - Optional)</label>
              <input
                type="text"
                value={prodNameHi}
                onChange={(e) => setProdNameHi(e.target.value)}
                placeholder="उदा. शरबती गेहूं आटा"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold mb-1">Category *</label>
                <select
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value)}
                  className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Pack / Unit *</label>
                <input
                  type="text"
                  required
                  value={prodUnit}
                  onChange={(e) => setProdUnit(e.target.value)}
                  placeholder="e.g. 5 kg, 1 pc"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold mb-1">Selling Price (₹) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={prodPrice}
                  onChange={(e) => setProdPrice(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">MRP (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={prodMrp}
                  onChange={(e) => setProdMrp(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Stock Qty</label>
                <input
                  type="number"
                  min={0}
                  value={prodStock}
                  onChange={(e) => setProdStock(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Description</label>
              <textarea
                rows={2}
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                placeholder="Brand, quality, freshness or warranty notes..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploadingProdImg ? 'Uploading...' : prodImageUrl ? 'Photo Attached' : 'Upload Product Photo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadProdImage}
                  className="hidden"
                />
              </label>
              {prodImageUrl && (
                <img
                  src={prodImageUrl}
                  alt="Preview"
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={busyId === 'product-form'}
              className="w-full min-h-[46px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
            >
              {busyId === 'product-form'
                ? 'Saving...'
                : editingProductId
                  ? 'Save Product Changes'
                  : 'Publish Product'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Your Shop Inventory ({products.length})</h2>
            {products.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No products listed yet. Use the form on the left to add your first item.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex gap-3"
                  >
                    <img
                      src={p.image_url || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg'}
                      alt={p.name}
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-800 shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{p.name}</div>
                      <div className="text-slate-500 truncate">
                        {p.category} · {p.unit}
                      </div>
                      <div className="font-mono-num font-bold text-blue-700 dark:text-blue-400">
                        ₹{p.price}{' '}
                        {p.mrp > p.price && <span className="line-through text-slate-400 font-normal">₹{p.mrp}</span>} · Stock:{' '}
                        <span className={p.stock_qty <= 5 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>
                          {p.stock_qty}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleStartEditProduct(p)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleToggleProductActive(p)}
                          className={`px-2.5 py-1 rounded-lg font-semibold ${
                            p.is_active === 1
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600'
                          }`}
                        >
                          {p.is_active === 1 ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleDeleteProduct(p.id)}
                          aria-label={`Delete ${p.name}`}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section 3: Shop Profile & KYC */}
      {activeSection === 'profile' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
          >
            <h2 className="font-display font-bold text-lg">Shop Details &amp; Location</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Shop / Store Name *</label>
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Owner Name *</label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Primary Shop Category</label>
              <select
                value={shopCategory}
                onChange={(e) => setShopCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {SHOP_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Shop Description</label>
              <textarea
                rows={2}
                value={shopDesc}
                onChange={(e) => setShopDesc(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Shop Address</label>
                <input
                  type="text"
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                  placeholder="Shop No, Market Road, Landmark"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Payout UPI ID (for Settlements)</label>
                <input
                  type="text"
                  value={payoutUpi}
                  onChange={(e) => setPayoutUpi(e.target.value)}
                  placeholder="e.g. myshop@okicici"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <select
                value={stateName}
                onChange={(e) => handleStateChange(e.target.value)}
                className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">State</option>
                {indiaLocations.map((s) => (
                  <option key={s.state} value={s.state}>
                    {s.state}
                  </option>
                ))}
              </select>
              <select
                value={districtName}
                onChange={(e) => setDistrictName(e.target.value)}
                className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">District</option>
                {districts.map((d) => (
                  <option key={d.district} value={d.district}>
                    {d.district}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={villageName}
                onChange={(e) => setVillageName(e.target.value)}
                placeholder="Town / Area"
                className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                placeholder="PIN Code"
                className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploadingShopImg ? 'Uploading...' : shopImageUrl ? 'Change Shop Storefront Photo' : 'Upload Shop Storefront Photo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadShopImage}
                  className="hidden"
                />
              </label>
              {shopImageUrl && (
                <img
                  src={shopImageUrl}
                  alt="Shop Storefront Preview"
                  className="w-14 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={busyId === 'profile'}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{busyId === 'profile' ? 'Saving...' : 'Save Shop Profile'}</span>
            </button>
          </form>

          <form
            onSubmit={handleSubmitDoc}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display font-bold text-lg">Shop KYC Verification</h2>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Document Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="gst_or_shop_license">Shop Act / GST Certificate</option>
                <option value="aadhaar_masked">Owner Masked Aadhaar</option>
                <option value="pan">Business / Owner PAN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Document Number (Masked) *</label>
              <input
                type="text"
                required
                value={docNumberMasked}
                onChange={(e) => setDocNumberMasked(e.target.value)}
                placeholder="e.g. XXXX-XXXX-7789 or GST-XXXX"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div className="flex items-center gap-3">
              <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploadingDoc ? 'Uploading...' : docFileUrl ? 'File Attached' : 'Upload License / ID'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleUploadDocFile}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                disabled={!docFileUrl || busyId === 'doc'}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Submit KYC
              </button>
            </div>

            {documents.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                {documents.map((d) => (
                  <div key={d.id} className="flex items-center justify-between">
                    <span className="font-mono-num">
                      {d.doc_type} ({d.doc_number_masked})
                    </span>
                    <span className="font-semibold capitalize">{d.status}</span>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
