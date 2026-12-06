import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Users,
  UserCheck,
  UserX,
  Search,
  Eye,
  Pencil,
  Power,
  Shield,
  CheckCircle2,
  XCircle,
  X,
  RefreshCw,
  BarChart3,
  Receipt,
  FileCheck2,
  MessageSquareWarning,
  Tractor,
  Send,
  Lock,
} from 'lucide-react';
import { apiRequest, fetchProtectedFileObjectUrl } from '../lib/api';
import {
  MANAGER_OPERATIONAL_PERMISSION_KEYS,
  STAFF_PERMISSION_OPTIONS,
  StaffMember,
  StaffPermissionKey,
  StaffSummary,
  User,
} from '../types';

interface StaffPortalViewProps {
  user: User | null;
  onRequireAuth: () => void;
}

interface StaffMeResponse {
  role: string;
  staff: StaffMember | null;
  manager: StaffMember | null;
  assignedEmployees: StaffMember[];
  permissions: StaffPermissionKey[];
}

export function StaffPortalView({ user, onRequireAuth }: StaffPortalViewProps) {
  const [meData, setMeData] = useState<StaffMeResponse | null>(null);
  const [summary, setSummary] = useState<StaffSummary | null>(null);
  const [team, setTeam] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Manager filters & edit modals
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [detailEmp, setDetailEmp] = useState<StaffMember | null>(null);
  const [editEmp, setEditEmp] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editDesig, setEditDesig] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editPerms, setEditPerms] = useState<StaffPermissionKey[]>([]);
  const [editActive, setEditActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Employee permitted workspace tabs
  const [empTab, setEmpTab] = useState<StaffPermissionKey | null>(null);
  const [analyticsData, setAnalyticsData] = useState<Record<string, number> | null>(null);
  const [bookingsData, setBookingsData] = useState<Array<Record<string, unknown>>>([]);
  const [kycData, setKycData] = useState<Array<Record<string, unknown>>>([]);
  const [supportData, setSupportData] = useState<{
    messages: Array<Record<string, unknown>>;
    complaints: Array<Record<string, unknown>>;
  }>({ messages: [], complaints: [] });
  const [catalogData, setCatalogData] = useState<{
    categories: Array<Record<string, unknown>>;
    machines: Array<Record<string, unknown>>;
  }>({ categories: [], machines: [] });
  const [teammatesData, setTeammatesData] = useState<Array<Record<string, string>>>([]);
  const [replyTargetUserId, setReplyTargetUserId] = useState('');
  const [replyText, setReplyText] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<{
    objectUrl: string;
    mimeType: string;
    title: string;
    docType: string;
  } | null>(null);

  const closeDocPreview = () => {
    setDocPreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  };

  const handleInspectKycDoc = async (doc: Record<string, unknown>) => {
    const fileUrl = typeof doc.file_url === 'string' ? doc.file_url : '';
    if (!fileUrl) return;
    const id = String(doc.id || 'doc');
    setActionBusyId(`view-${id}`);
    setFeedback(null);
    try {
      const { objectUrl, mimeType } = await fetchProtectedFileObjectUrl(fileUrl);
      setDocPreview((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return {
          objectUrl,
          mimeType,
          title: `${String(doc.full_name || 'Partner')} (${String(doc.doc_number_masked || '')})`,
          docType: String(doc.doc_type || 'kyc'),
        };
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load KYC file.' });
    } finally {
      setActionBusyId(null);
    }
  };

  const loadPortal = useCallback(async () => {
    if (!user || (user.role !== 'manager' && user.role !== 'employee' && user.role !== 'support')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [meRes, sumRes] = await Promise.all([
        apiRequest<StaffMeResponse>('/api/staff/me'),
        apiRequest<StaffSummary>('/api/staff/summary'),
      ]);
      setMeData(meRes);
      setSummary(sumRes);

      if (user.role === 'manager') {
        const memRes = await apiRequest<{ members: StaffMember[] }>('/api/staff/members');
        setTeam(memRes.members || []);
      } else if (meRes.permissions.length > 0) {
        setEmpTab((prev) =>
          prev && meRes.permissions.includes(prev)
            ? prev
            : user.role === 'support' && meRes.permissions.includes('manage_support')
              ? 'manage_support'
              : meRes.permissions[0]
        );
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load staff portal.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const loadEmployeeTab = useCallback(async (tab: StaffPermissionKey | null) => {
    if (!tab || (user?.role !== 'employee' && user?.role !== 'support')) return;
    try {
      if (tab === 'view_analytics') {
        setAnalyticsData(await apiRequest<Record<string, number>>('/api/staff/workspace/analytics'));
      } else if (tab === 'manage_bookings') {
        const res = await apiRequest<{ bookings: Array<Record<string, unknown>> }>('/api/staff/workspace/bookings');
        setBookingsData(res.bookings || []);
      } else if (tab === 'verify_kyc') {
        const res = await apiRequest<{ documents: Array<Record<string, unknown>> }>('/api/staff/workspace/kyc');
        setKycData(res.documents || []);
      } else if (tab === 'manage_support') {
        const res = await apiRequest<{
          messages: Array<Record<string, unknown>>;
          complaints: Array<Record<string, unknown>>;
        }>('/api/staff/workspace/support');
        setSupportData({ messages: res.messages || [], complaints: res.complaints || [] });
      } else if (tab === 'manage_catalog') {
        const res = await apiRequest<{
          categories: Array<Record<string, unknown>>;
          machines: Array<Record<string, unknown>>;
        }>('/api/staff/workspace/catalog');
        setCatalogData({ categories: res.categories || [], machines: res.machines || [] });
      } else if (tab === 'view_team') {
        const res = await apiRequest<{ teammates: Array<Record<string, string>> }>('/api/staff/workspace/team');
        setTeammatesData(res.teammates || []);
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Access denied for this module.' });
    }
  }, [user?.role]);

  useEffect(() => {
    loadEmployeeTab(empTab);
  }, [empTab, loadEmployeeTab]);

  const filteredTeam = useMemo(() => {
    const q = search.trim().toLowerCase();
    return team.filter((emp) => {
      if (statusFilter === 'active' && !emp.isActive) return false;
      if (statusFilter === 'inactive' && emp.isActive) return false;
      if (q) {
        const hay = `${emp.fullName} ${emp.staffCode} ${emp.email} ${emp.phone} ${emp.department} ${emp.designation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [team, search, statusFilter]);

  if (!user || (user.role !== 'manager' && user.role !== 'employee' && user.role !== 'support')) {
    return (
      <div className="p-8 rounded-3xl border border-blue-100 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-4">
        <Shield className="w-10 h-10 text-blue-700 mx-auto" />
        <h2 className="font-display font-bold text-xl">Staff, Support &amp; Manager Workspace</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Sign in with your Employee ID (EMP-...), Support ID (SUP-...), or Manager ID (MGR-...) to access your role-permitted workspace.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
        >
          Staff Sign In
        </button>
      </div>
    );
  }

  const openEditAssigned = (emp: StaffMember) => {
    setEditEmp(emp);
    setEditName(emp.fullName);
    setEditEmail(emp.email);
    setEditPhone(emp.phone);
    setEditDept(emp.department);
    setEditDesig(emp.designation);
    setEditBio(emp.bio);
    setEditPerms(emp.permissions);
    setEditActive(emp.isActive);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmp) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/staff/members/${editEmp.id}`, {
        method: 'PATCH',
        body: {
          fullName: editName.trim(),
          email: editEmail.trim(),
          phone: editPhone.trim(),
          department: editDept.trim(),
          designation: editDesig.trim(),
          bio: editBio.trim(),
          permissions: editPerms,
          isActive: editActive,
        },
      });
      setEditEmp(null);
      setFeedback({ kind: 'info', text: `Updated ${editName.trim()} (${editEmp.staffCode}).` });
      await loadPortal();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAssignedStatus = async (emp: StaffMember) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/staff/members/${emp.id}`, {
        method: 'PATCH',
        body: { isActive: !emp.isActive },
      });
      setFeedback({ kind: 'info', text: `${emp.fullName} has been ${emp.isActive ? 'deactivated' : 'activated'}.` });
      await loadPortal();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update status.' });
    }
  };

  if (loading) {
    return <div className="p-10 text-center text-xs text-slate-500">Loading your staff workspace...</div>;
  }

  const self = meData?.staff;

  return (
    <div className="space-y-5">
      {/* Blue & White Staff Identity Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-blue-800 to-blue-700 text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-[11px] font-mono-num font-bold">
              <span>{self?.staffCode || (user.role === 'manager' ? 'MANAGER' : user.role === 'support' ? 'SUPPORT' : 'EMPLOYEE')}</span>
              <span>·</span>
              <span className="capitalize">{user.role === 'support' ? 'Support Desk' : `${user.role} Portal`}</span>
            </div>
            <h1 className="font-display font-bold text-xl sm:text-2xl">{user.full_name}</h1>
            <p className="text-xs text-blue-100">
              {self?.department || (user.role === 'support' ? 'Customer Support' : 'Operations')}
              {self?.designation ? ` — ${self.designation}` : ''}
              {(user.role === 'employee' || user.role === 'support') && meData?.manager
                ? ` · Reporting to ${meData.manager.fullName} (${meData.manager.staffCode})`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={loadPortal}
            className="min-h-[40px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            feedback.kind === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* MANAGER VIEW */}
      {user.role === 'manager' && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-4 h-4 text-blue-700" /> Assigned Employees</div>
              <div className="font-display font-extrabold text-2xl font-mono-num text-blue-900 dark:text-white mt-1">
                {summary?.totalEmployees ?? team.length}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-emerald-600" /> Active</div>
              <div className="font-display font-extrabold text-2xl font-mono-num text-emerald-700 mt-1">
                {summary?.activeMembers ?? team.filter((t) => t.isActive).length}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5"><UserX className="w-4 h-4 text-slate-500" /> Inactive</div>
              <div className="font-display font-extrabold text-2xl font-mono-num text-slate-700 dark:text-slate-300 mt-1">
                {summary?.inactiveMembers ?? team.filter((t) => !t.isActive).length}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-blue-700" />
                  <span>My Assigned Team</span>
                </h2>
                <p className="text-xs text-slate-500">
                  You can view, edit, manage permissions, and toggle active status exclusively for employees assigned to you.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search assigned employees..."
                    className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {filteredTeam.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-blue-50/40 dark:bg-slate-950 text-xs text-slate-500">
                {team.length === 0
                  ? 'No employees have been assigned to you yet. Super Admin can assign employees from the Admin Console.'
                  : 'No assigned employees match your filter.'}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-3.5">
                {filteredTeam.map((emp) => (
                  <div
                    key={emp.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm">{emp.fullName}</div>
                        <div className="text-[11px] font-mono-num font-bold text-blue-700 dark:text-blue-400">
                          {emp.staffCode} · {emp.department}
                        </div>
                        {emp.designation && <div className="text-xs text-slate-500">{emp.designation}</div>}
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          emp.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {emp.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                      <div>{emp.email}</div>
                      <div className="font-mono-num">{emp.phone}</div>
                      <div className="text-[11px] text-slate-500">
                        Permitted Features: {emp.permissions.length}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailEmp(emp)}
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditAssigned(emp)}
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Manage
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleAssignedStatus(emp)}
                        className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                          emp.isActive ? 'border-red-200 text-red-700' : 'border-emerald-200 text-emerald-700'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {emp.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* EMPLOYEE & SUPPORT VIEW (STRICTLY PERMITTED FEATURES ONLY) */}
      {(user.role === 'employee' || user.role === 'support') && (
        <div className="space-y-5">
          {!meData || meData.permissions.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 text-center space-y-2">
              <Lock className="w-8 h-8 text-blue-700 mx-auto" />
              <h2 className="font-display font-bold text-base">No Feature Permissions Assigned Yet</h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Your Employee account is active, but no operational modules have been granted yet. Contact your Manager or Super Admin to enable features.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 overflow-x-auto">
                {STAFF_PERMISSION_OPTIONS.filter((opt) => meData.permissions.includes(opt.key)).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setEmpTab(opt.key)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                      empTab === opt.key
                        ? 'bg-blue-700 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {empTab === 'view_analytics' && analyticsData && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {[
                    ['Registered Users', analyticsData.usersCount],
                    ['Service Workers', analyticsData.workersCount],
                    ['Total Bookings', analyticsData.bookingsCount],
                    ['Completed Jobs', analyticsData.completedBookings],
                    ['Pending KYC', analyticsData.pendingKyc],
                    ['Open Complaints', analyticsData.openComplaints],
                    ['Machine Listings', analyticsData.machinesCount],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <BarChart3 className="w-3.5 h-3.5 text-blue-700" /> {label}
                      </div>
                      <div className="font-display font-extrabold text-2xl font-mono-num text-blue-900 dark:text-white mt-1">
                        {val ?? 0}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {empTab === 'manage_bookings' && (
                <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-blue-700" /> Bookings &amp; Operations Desk
                  </h2>
                  {bookingsData.length === 0 ? (
                    <p className="text-xs text-slate-500">No bookings recorded yet.</p>
                  ) : (
                    bookingsData.map((b) => {
                      const bId = String(b.id);
                      const curStatus = String(b.status || '');
                      const nextChoices: string[] =
                        curStatus === 'Pending'
                          ? ['Accepted', 'Cancelled']
                          : curStatus === 'Accepted'
                            ? ['Confirmed', 'In Progress', 'Cancelled']
                            : curStatus === 'Confirmed'
                              ? ['In Progress', 'Cancelled']
                              : curStatus === 'In Progress'
                                ? ['Completed', 'Disputed']
                                : curStatus === 'Completed'
                                  ? ['Disputed']
                                  : [];
                      return (
                        <div key={bId} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-mono-num font-bold">{String(b.booking_code)} · {curStatus}</div>
                            <div>{String(b.service_title)} ({String(b.customer_name)} → {String(b.provider_name)})</div>
                            <div className="text-slate-500">
                              Total ₹{String(b.total_amount)} · Payment: {String(b.payment_status || 'unpaid')}
                              {b.payment_status === 'verified_paid' && b.receipt_number ? ` · Receipt ${String(b.receipt_number)}` : ''}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {nextChoices.map((nextStatus) => (
                              <button
                                key={nextStatus}
                                type="button"
                                disabled={actionBusyId === bId}
                                onClick={async () => {
                                  setActionBusyId(bId);
                                  setFeedback(null);
                                  try {
                                    await apiRequest(`/api/staff/workspace/bookings/${bId}/status`, {
                                      method: 'PATCH',
                                      body: { status: nextStatus, reason: `Updated by operations staff (${nextStatus})` },
                                    });
                                    setFeedback({ kind: 'info', text: `Booking ${String(b.booking_code)} updated to ${nextStatus}.` });
                                    await loadEmployeeTab('manage_bookings');
                                  } catch (err) {
                                    setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Booking update failed.' });
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                                className={`px-2.5 py-1.5 rounded-lg font-semibold ${
                                  nextStatus === 'Cancelled' || nextStatus === 'Disputed'
                                    ? 'border border-red-300 text-red-700 dark:text-red-400'
                                    : 'bg-blue-700 text-white'
                                }`}
                              >
                                {nextStatus}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {empTab === 'verify_kyc' && (
                <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-blue-700" /> KYC Document Review Queue
                  </h2>
                  {kycData.length === 0 ? (
                    <p className="text-xs text-slate-500">No KYC documents pending review.</p>
                  ) : (
                    kycData.map((d) => {
                      const docId = String(d.id);
                      return (
                        <div key={docId} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold">{String(d.full_name)} ({String(d.role)})</div>
                            <div className="font-mono-num text-slate-500">{String(d.doc_type)} · {String(d.doc_number_masked)} · {String(d.status)}</div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {typeof d.file_url === 'string' && d.file_url && (
                              <button
                                type="button"
                                disabled={actionBusyId === `view-${docId}`}
                                onClick={() => handleInspectKycDoc(d)}
                                className="px-3 py-1.5 rounded-lg border border-blue-300 text-blue-700 dark:text-blue-400 font-semibold inline-flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{actionBusyId === `view-${docId}` ? 'Loading...' : 'Inspect File'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionBusyId === docId}
                              onClick={async () => {
                                setActionBusyId(docId);
                                setFeedback(null);
                                try {
                                  await apiRequest(`/api/staff/workspace/kyc/${docId}`, {
                                    method: 'PATCH',
                                    body: { status: 'verified' },
                                  });
                                  setFeedback({ kind: 'info', text: 'KYC document approved.' });
                                  await loadEmployeeTab('verify_kyc');
                                } catch (err) {
                                  setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'KYC approval failed.' });
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={actionBusyId === docId}
                              onClick={async () => {
                                setActionBusyId(docId);
                                setFeedback(null);
                                try {
                                  await apiRequest(`/api/staff/workspace/kyc/${docId}`, {
                                    method: 'PATCH',
                                    body: { status: 'rejected', adminNotes: 'Unclear or mismatched document' },
                                  });
                                  setFeedback({ kind: 'info', text: 'KYC document rejected.' });
                                  await loadEmployeeTab('verify_kyc');
                                } catch (err) {
                                  setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'KYC rejection failed.' });
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {empTab === 'manage_support' && (
                <div className="grid lg:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h2 className="font-display font-bold text-base flex items-center gap-2">
                      <MessageSquareWarning className="w-4 h-4 text-blue-700" /> Complaints Queue
                    </h2>
                    {supportData.complaints.length === 0 ? (
                      <p className="text-xs text-slate-500">No complaints filed.</p>
                    ) : (
                      supportData.complaints.map((c) => {
                        const cId = String(c.id);
                        return (
                          <div key={cId} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                            <div className="flex justify-between font-bold">
                              <span>{String(c.subject)}</span>
                              <span className="capitalize">{String(c.status)}</span>
                            </div>
                            <p className="text-slate-500">{String(c.description)}</p>
                            <button
                              type="button"
                              disabled={actionBusyId === cId}
                              onClick={async () => {
                                setActionBusyId(cId);
                                setFeedback(null);
                                try {
                                  await apiRequest(`/api/staff/workspace/complaints/${cId}`, {
                                    method: 'PATCH',
                                    body: { status: 'resolved', adminResolution: 'Resolved by Support Staff' },
                                  });
                                  setFeedback({ kind: 'info', text: 'Complaint marked resolved.' });
                                  await loadEmployeeTab('manage_support');
                                } catch (err) {
                                  setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not resolve complaint.' });
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold"
                            >
                              Mark Resolved
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h2 className="font-display font-bold text-base">Support Tickets</h2>
                    <div className="max-h-60 overflow-y-auto space-y-2 text-xs">
                      {supportData.messages.length === 0 ? (
                        <p className="text-slate-500">No support messages yet.</p>
                      ) : (
                        supportData.messages.map((m) => (
                          <button
                            key={String(m.id)}
                            type="button"
                            onClick={() => setReplyTargetUserId(String(m.user_id))}
                            className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                          >
                            <div className="font-semibold">{String(m.sender_name)} ({String(m.ticket_id)})</div>
                            <p className="mt-0.5 text-slate-600 dark:text-slate-300">{String(m.message)}</p>
                          </button>
                        ))
                      )}
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!replyTargetUserId || !replyText.trim()) return;
                        setActionBusyId('reply');
                        setFeedback(null);
                        try {
                          await apiRequest('/api/staff/workspace/support/reply', {
                            method: 'POST',
                            body: { targetUserId: replyTargetUserId, message: replyText },
                          });
                          setReplyText('');
                          setFeedback({ kind: 'info', text: 'Support reply dispatched.' });
                          await loadEmployeeTab('manage_support');
                        } catch (err) {
                          setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to send reply.' });
                        } finally {
                          setActionBusyId(null);
                        }
                      }}
                      className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                    >
                      <input
                        type="text"
                        required
                        value={replyTargetUserId}
                        onChange={(e) => setReplyTargetUserId(e.target.value)}
                        placeholder="Click ticket above or enter User ID"
                        className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Reply to customer..."
                          className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                        <button type="submit" disabled={actionBusyId === 'reply'} className="min-h-[38px] px-3.5 rounded-xl bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1">
                          <Send className="w-3.5 h-3.5" /> Reply
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {empTab === 'manage_catalog' && (
                <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <Tractor className="w-4 h-4 text-blue-700" /> Machinery Approvals &amp; Categories ({catalogData.categories.length})
                  </h2>
                  {catalogData.machines.map((m) => {
                    const mId = String(m.id);
                    return (
                      <div key={mId} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold">{String(m.machine_name)} ({String(m.machine_type)})</div>
                          <div className="text-slate-500">{String(m.business_name)} · Status: {String(m.approval_status)}</div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={actionBusyId === mId}
                            onClick={async () => {
                              setActionBusyId(mId);
                              setFeedback(null);
                              try {
                                await apiRequest(`/api/staff/workspace/machines/${mId}/approval`, {
                                  method: 'PATCH',
                                  body: { approvalStatus: 'approved' },
                                });
                                setFeedback({ kind: 'info', text: 'Machine approved.' });
                                await loadEmployeeTab('manage_catalog');
                              } catch (err) {
                                setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Approval failed.' });
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId === mId}
                            onClick={async () => {
                              setActionBusyId(mId);
                              setFeedback(null);
                              try {
                                await apiRequest(`/api/staff/workspace/machines/${mId}/approval`, {
                                  method: 'PATCH',
                                  body: { approvalStatus: 'rejected' },
                                });
                                setFeedback({ kind: 'info', text: 'Machine rejected.' });
                                await loadEmployeeTab('manage_catalog');
                              } catch (err) {
                                setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Rejection failed.' });
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {empTab === 'view_team' && (
                <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="font-display font-bold text-base flex items-center gap-2">
                    <Users className="w-4 h-4 text-blue-700" /> My Team Colleagues
                  </h2>
                  {teammatesData.length === 0 ? (
                    <p className="text-xs text-slate-500">No teammates assigned under your manager yet.</p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {teammatesData.map((t) => (
                        <div key={t.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                          <div className="font-bold">{t.fullName}</div>
                          <div className="font-mono-num text-blue-700 font-semibold">{t.staffCode}</div>
                          <div className="text-slate-500">{t.department} · {t.designation}</div>
                          <div className="text-slate-500 mt-1">{t.email}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Manager: View Assigned Employee Modal */}
      {detailEmp && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-blue-800 text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">{detailEmp.fullName}</h3>
                <div className="text-[11px] font-mono-num text-blue-100">{detailEmp.staffCode} · {detailEmp.department}</div>
              </div>
              <button type="button" onClick={() => setDetailEmp(null)} className="p-2 rounded-xl hover:bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-blue-50/50 dark:bg-slate-950">
                <div><span className="text-slate-500 block">Email</span><strong>{detailEmp.email}</strong></div>
                <div><span className="text-slate-500 block">Phone</span><strong className="font-mono-num">{detailEmp.phone}</strong></div>
                <div><span className="text-slate-500 block">Designation</span><strong>{detailEmp.designation || 'Executive'}</strong></div>
                <div><span className="text-slate-500 block">Status</span><strong>{detailEmp.isActive ? 'Active' : 'Inactive'}</strong></div>
              </div>
              {detailEmp.bio && <p className="text-slate-600 dark:text-slate-300">{detailEmp.bio}</p>}
              <div>
                <div className="font-bold mb-1.5">Enabled Features</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STAFF_PERMISSION_OPTIONS.map((opt) => {
                    const has = detailEmp.permissions.includes(opt.key);
                    return (
                      <div key={opt.key} className={`p-2 rounded-lg border flex items-center gap-1.5 ${has ? 'bg-blue-50 border-blue-200 text-blue-900' : 'text-slate-400 border-slate-200'}`}>
                        {has ? <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" /> : <XCircle className="w-3.5 h-3.5" />}
                        <span>{opt.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manager: Edit Assigned Employee Modal */}
      {editEmp && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-2xl">
            <div className="px-5 py-4 bg-blue-800 text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">Manage Employee ({editEmp.staffCode})</h3>
                <p className="text-[11px] text-blue-100">Update assigned employee details and permissions</p>
              </div>
              <button type="button" onClick={() => setEditEmp(null)} className="p-2 rounded-xl hover:bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEmployee} className="p-5 space-y-3 text-xs">
              <div className="grid sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Full Name</label>
                  <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input type="tel" required value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Email</label>
                  <input type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Department</label>
                  <input type="text" value={editDept} onChange={(e) => setEditDept(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Designation</label>
                <input type="text" value={editDesig} onChange={(e) => setEditDesig(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Profile Bio / Notes</label>
                <textarea rows={2} value={editBio} onChange={(e) => setEditBio(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold">Permitted Features</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {STAFF_PERMISSION_OPTIONS.filter((opt) => MANAGER_OPERATIONAL_PERMISSION_KEYS.includes(opt.key)).map((opt) => (
                    <label key={opt.key} className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editPerms.includes(opt.key)}
                        onChange={() =>
                          setEditPerms((prev) =>
                            prev.includes(opt.key) ? prev.filter((p) => p !== opt.key) : [...prev, opt.key]
                          )
                        }
                        className="w-4 h-4 accent-blue-700"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 font-semibold cursor-pointer pt-1">
                <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} className="w-4 h-4 accent-blue-700" />
                <span>Active Account</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditEmp(null)} className="min-h-[40px] px-4 rounded-xl border border-slate-300">Cancel</button>
                <button type="submit" disabled={saving} className="min-h-[40px] px-5 rounded-xl bg-blue-700 text-white font-semibold">
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {docPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-sm">{docPreview.title}</h3>
                <p className="text-[11px] text-slate-500">Protected KYC Document ({docPreview.docType})</p>
              </div>
              <button type="button" onClick={closeDocPreview} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center max-h-[75vh] overflow-auto">
              {docPreview.mimeType.startsWith('image/') ? (
                <img src={docPreview.objectUrl} alt={docPreview.title} className="max-h-[68vh] w-auto rounded-xl object-contain" />
              ) : (
                <iframe title={docPreview.title} src={docPreview.objectUrl} className="w-full h-[65vh] rounded-xl bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
