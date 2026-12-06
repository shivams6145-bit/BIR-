import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Users,
  UserCheck,
  UserX,
  Briefcase,
  Search,
  Eye,
  Pencil,
  Link2,
  Power,
  Shield,
  CheckCircle2,
  XCircle,
  X,
  RefreshCw,
  Building2,
  Phone,
  Mail,
  MapPin,
  Lock,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  MANAGER_OPERATIONAL_PERMISSION_KEYS,
  STAFF_PERMISSION_OPTIONS,
  StaffMember,
  StaffPermissionKey,
  StaffSummary,
} from '../types';

interface StaffManagementTabProps {
  onError?: (msg: string) => void;
  onNotice?: (msg: string) => void;
}

const DEPARTMENTS = [
  'Operations',
  'Customer Support',
  'KYC & Verification',
  'Bookings & Finance',
  'Catalog & Machinery',
  'Field Management',
];

export function StaffManagementTab({ onError, onNotice }: StaffManagementTabProps) {
  const [summary, setSummary] = useState<StaffSummary>({
    totalEmployees: 0,
    totalManagers: 0,
    activeMembers: 0,
    inactiveMembers: 0,
    unassignedEmployees: 0,
    totalMembers: 0,
  });
  const [allMembers, setAllMembers] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'manager' | 'employee'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [managerFilter, setManagerFilter] = useState('');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [detailMember, setDetailMember] = useState<{ member: StaffMember; assignedEmployees: StaffMember[] } | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);

  // Add/Edit Form state
  const [staffRole, setStaffRole] = useState<'employee' | 'manager'>('employee');
  const [staffCode, setStaffCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [department, setDepartment] = useState('Operations');
  const [designation, setDesignation] = useState('');
  const [bio, setBio] = useState('');
  const [stateName, setStateName] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [address, setAddress] = useState('');
  const [managerUserId, setManagerUserId] = useState('');
  const [permissions, setPermissions] = useState<StaffPermissionKey[]>(['view_analytics', 'manage_support']);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Assign Modal State
  const [assignTargetManagerId, setAssignTargetManagerId] = useState('');
  const [assignSelectedEmpIds, setAssignSelectedEmpIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, memRes] = await Promise.all([
        apiRequest<StaffSummary>('/api/staff/summary'),
        apiRequest<{ members: StaffMember[] }>('/api/staff/members'),
      ]);
      setSummary(sumRes);
      setAllMembers(memRes.members || []);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const managers = useMemo(
    () => allMembers.filter((m) => m.staffRole === 'manager'),
    [allMembers]
  );

  const employees = useMemo(
    () => allMembers.filter((m) => m.staffRole === 'employee'),
    [allMembers]
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMembers.filter((m) => {
      if (roleFilter !== 'all' && m.staffRole !== roleFilter) return false;
      if (statusFilter === 'active' && !m.isActive) return false;
      if (statusFilter === 'inactive' && m.isActive) return false;
      if (managerFilter === 'unassigned') {
        if (m.staffRole !== 'employee' || m.managerUserId) return false;
      } else if (managerFilter) {
        if (m.managerUserId !== managerFilter && m.userId !== managerFilter) return false;
      }
      if (q) {
        const hay = `${m.fullName} ${m.staffCode} ${m.email} ${m.phone} ${m.department} ${m.designation} ${m.managerName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allMembers, search, roleFilter, statusFilter, managerFilter]);

  const fetchNextCode = async (role: 'employee' | 'manager') => {
    try {
      const res = await apiRequest<{ code: string }>(`/api/staff/next-code?role=${role}`);
      setStaffCode(res.code);
    } catch {
      setStaffCode(role === 'manager' ? 'MGR-1001' : 'EMP-1001');
    }
  };

  const openCreateModal = async (role: 'employee' | 'manager') => {
    setEditingMember(null);
    setFormError(null);
    setStaffRole(role);
    setFullName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setShowPassword(false);
    setDepartment('Operations');
    setDesignation(role === 'manager' ? 'Operations Manager' : 'Support & Operations Executive');
    setBio('');
    setStateName('');
    setDistrictName('');
    setAddress('');
    setManagerUserId('');
    setPermissions(role === 'employee' ? ['view_analytics', 'manage_support'] : [...MANAGER_OPERATIONAL_PERMISSION_KEYS]);
    setIsActive(true);
    setFormOpen(true);
    await fetchNextCode(role);
  };

  const openEditModal = (m: StaffMember) => {
    setEditingMember(m);
    setFormError(null);
    setStaffRole(m.staffRole);
    setStaffCode(m.staffCode);
    setFullName(m.fullName);
    setEmail(m.email);
    setPhone(m.phone);
    setPassword('');
    setShowPassword(false);
    setDepartment(m.department || 'Operations');
    setDesignation(m.designation || '');
    setBio(m.bio || '');
    setStateName(m.state || '');
    setDistrictName(m.district || '');
    setAddress(m.address || '');
    setManagerUserId(m.managerUserId || '');
    setPermissions(m.permissions || []);
    setIsActive(m.isActive);
    setFormOpen(true);
  };

  const openDetailModal = async (m: StaffMember) => {
    try {
      const res = await apiRequest<{ member: StaffMember; assignedEmployees: StaffMember[] }>(
        `/api/staff/members/${m.id}`
      );
      setDetailMember(res);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Could not load member details.');
    }
  };

  const openAssignModal = (preselectedManagerId = '', preselectedEmpId = '') => {
    setAssignError(null);
    setAssignSearch('');
    const activeMgrs = managers.filter((m) => m.isActive);
    setAssignTargetManagerId(preselectedManagerId || activeMgrs[0]?.userId || managers[0]?.userId || '');
    setAssignSelectedEmpIds(preselectedEmpId ? [preselectedEmpId] : []);
    setAssignModalOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const digitsPhone = phone.replace(/[^\d+]/g, '');
    if (digitsPhone.replace(/^\+?91/, '').length < 10) {
      setFormError('Please enter a valid 10-digit mobile number for OTP sign-in.');
      return;
    }
    if (password && !/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(password)) {
      setFormError('If provided, optional internal secret must be 8–128 characters with letters and numbers.');
      return;
    }
    setSaving(true);
    try {
      if (editingMember) {
        const body: Record<string, unknown> = {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          staffCode: staffCode.trim().toUpperCase(),
          department: department.trim(),
          designation: designation.trim(),
          bio: bio.trim(),
          state: stateName.trim(),
          district: districtName.trim(),
          address: address.trim(),
          isActive,
        };
        if (editingMember.staffRole === 'employee') {
          body.managerUserId = managerUserId || null;
          body.permissions = permissions;
        }
        if (password) {
          body.password = password;
        }
        await apiRequest(`/api/staff/members/${editingMember.id}`, {
          method: 'PATCH',
          body,
        });
        onNotice?.(`${fullName.trim()} (${staffCode.trim().toUpperCase()}) updated successfully.`);
      } else {
        const createBody: Record<string, unknown> = {
          staffRole,
          staffCode: staffCode.trim().toUpperCase(),
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          department: department.trim(),
          designation: designation.trim(),
          bio: bio.trim(),
          state: stateName.trim(),
          district: districtName.trim(),
          address: address.trim(),
          managerUserId: staffRole === 'employee' && managerUserId ? managerUserId : null,
          permissions: staffRole === 'employee' ? permissions : [],
          isActive,
        };
        if (password) {
          createBody.password = password;
        }
        await apiRequest('/api/staff/members', {
          method: 'POST',
          body: createBody,
        });
        onNotice?.(
          `New ${staffRole === 'manager' ? 'Manager' : 'Employee'} ${fullName.trim()} created (${staffCode.trim().toUpperCase()}).`
        );
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save member.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (m: StaffMember) => {
    try {
      await apiRequest(`/api/staff/members/${m.id}`, {
        method: 'PATCH',
        body: { isActive: !m.isActive },
      });
      onNotice?.(`${m.fullName} has been ${m.isActive ? 'deactivated' : 'reactivated'}.`);
      await loadData();
      if (detailMember?.member.id === m.id) {
        openDetailModal(m);
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignError(null);
    if (assignSelectedEmpIds.length === 0) {
      setAssignError('Please select at least one employee.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; updatedCount: number }>('/api/staff/assign', {
        method: 'POST',
        body: {
          managerUserId: assignTargetManagerId || null,
          employeeUserIds: assignSelectedEmpIds,
        },
      });
      onNotice?.(
        assignTargetManagerId
          ? `Assigned ${res.updatedCount} employee(s) to selected manager.`
          : `Unassigned ${res.updatedCount} employee(s).`
      );
      setAssignModalOpen(false);
      await loadData();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setSaving(false);
    }
  };

  const togglePermission = (perm: StaffPermissionKey) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  return (
    <div className="space-y-5">
      {/* Blue & White Summary Header */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Employees</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display font-extrabold text-2xl sm:text-3xl font-mono-num text-blue-900 dark:text-white mt-2">
            {summary.totalEmployees}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary.unassignedEmployees > 0
              ? `${summary.unassignedEmployees} awaiting manager`
              : 'All assigned to managers'}
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Managers</span>
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center">
              <Briefcase className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display font-extrabold text-2xl sm:text-3xl font-mono-num text-blue-900 dark:text-white mt-2">
            {summary.totalManagers}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Department & team leads</div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Active Members</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display font-extrabold text-2xl sm:text-3xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-2">
            {summary.activeMembers}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Enabled portal access</div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Inactive Members</span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display font-extrabold text-2xl sm:text-3xl font-mono-num text-slate-700 dark:text-slate-300 mt-2">
            {summary.inactiveMembers}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Deactivated accounts</div>
        </div>
      </div>

      {/* Controls & Filters Panel */}
      <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg text-blue-950 dark:text-white flex items-center gap-2">
              <Shield className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <span>Employee & Manager Directory</span>
            </h2>
            <p className="text-xs text-slate-500">
              Create staff accounts, assign unique EMP/MGR IDs, link employees to managers, and control feature permissions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openCreateModal('employee')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <UserPlus className="w-4 h-4" /> Add Employee
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('manager')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Briefcase className="w-4 h-4" /> Add Manager
            </button>
            <button
              type="button"
              onClick={() => openAssignModal()}
              disabled={employees.length === 0}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-blue-200 dark:border-slate-700 bg-blue-50/70 dark:bg-slate-800 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Link2 className="w-4 h-4" /> Assign Employees
            </button>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, EMP/MGR ID, email, phone, department..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | 'manager' | 'employee')}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
            >
              <option value="all">All Roles ({allMembers.length})</option>
              <option value="manager">Managers ({summary.totalManagers})</option>
              <option value="employee">Employees ({summary.totalEmployees})</option>
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
            >
              <option value="all">All Status</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>
          <div className="lg:col-span-3 flex gap-2">
            <select
              aria-label="Filter by assigned manager"
              value={managerFilter}
              onChange={(e) => setManagerFilter(e.target.value)}
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
            >
              <option value="">All Managers / Teams</option>
              <option value="unassigned">Unassigned Employees</option>
              {managers.map((mgr) => (
                <option key={mgr.userId} value={mgr.userId}>
                  {mgr.fullName} ({mgr.staffCode})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadData}
              title="Refresh directory"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Members List */}
        {loading && allMembers.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading staff and manager directory...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-10 rounded-2xl border border-dashed border-blue-200 dark:border-slate-800 bg-blue-50/40 dark:bg-slate-950/40 text-center space-y-3">
            <Users className="w-9 h-9 text-blue-700 dark:text-blue-400 mx-auto opacity-80" />
            <div className="font-display font-bold text-sm text-slate-800 dark:text-slate-200">
              {allMembers.length === 0 ? 'No employees or managers added yet' : 'No members match your current filters'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {allMembers.length === 0
                ? 'Start by adding Managers and Employees with unique IDs and granular permissions.'
                : 'Try clearing your search text or changing the role/status filter.'}
            </p>
            {allMembers.length === 0 && (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openCreateModal('manager')}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-900 text-white text-xs font-semibold"
                >
                  + Add First Manager
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('employee')}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-700 text-white text-xs font-semibold"
                >
                  + Add First Employee
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-blue-50/80 dark:bg-slate-950 border-b border-blue-100 dark:border-slate-800 text-blue-950 dark:text-slate-200">
                  <tr>
                    <th className="p-3 font-semibold">Member & ID</th>
                    <th className="p-3 font-semibold">Role & Dept</th>
                    <th className="p-3 font-semibold">Contact</th>
                    <th className="p-3 font-semibold">Reporting / Team</th>
                    <th className="p-3 font-semibold">Access</th>
                    <th className="p-3 font-semibold">Status</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {filteredMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                              m.staffRole === 'manager'
                                ? 'bg-blue-900 text-white'
                                : 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300'
                            }`}
                          >
                            {m.fullName.slice(0, 1).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{m.fullName}</div>
                            <span className="inline-block font-mono-num text-[11px] font-bold text-blue-700 dark:text-blue-400">
                              {m.staffCode}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            m.staffRole === 'manager'
                              ? 'bg-blue-900 text-white'
                              : 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900'
                          }`}
                        >
                          {m.staffRole === 'manager' ? 'Manager' : 'Employee'}
                        </span>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {m.department}
                          {m.designation ? ` · ${m.designation}` : ''}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{m.email}</div>
                        <div className="font-mono-num text-[11px] text-slate-500">{m.phone}</div>
                      </td>
                      <td className="p-3">
                        {m.staffRole === 'manager' ? (
                          <span className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                            {m.assignedCount} Assigned Employee{m.assignedCount === 1 ? '' : 's'}
                          </span>
                        ) : m.managerName ? (
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200">{m.managerName}</div>
                            <div className="font-mono-num text-[11px] text-slate-500">{m.managerCode}</div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openAssignModal('', m.userId)}
                            className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                          >
                            + Assign Manager
                          </button>
                        )}
                      </td>
                      <td className="p-3">
                        {m.staffRole === 'manager' ? (
                          <span className="text-[11px] text-slate-600 dark:text-slate-400">Team Management</span>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {m.permissions.length} feature{m.permissions.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            m.isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {m.isActive ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                          {m.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDetailModal(m)}
                            title="View Details"
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 text-blue-700 dark:text-blue-400"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            title="Edit Member"
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {m.staffRole === 'employee' && (
                            <button
                              type="button"
                              onClick={() => openAssignModal(m.managerUserId || '', m.userId)}
                              title="Assign Manager"
                              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 text-blue-700 dark:text-blue-400"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(m)}
                            title={m.isActive ? 'Deactivate' : 'Activate'}
                            className={`p-2 rounded-lg border text-xs font-semibold ${
                              m.isActive
                                ? 'border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30'
                                : 'border-emerald-200 dark:border-emerald-900 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Responsive Cards */}
            <div className="grid gap-3 md:hidden">
              {filteredMembers.map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-2xl border border-blue-100 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-display font-bold text-sm shrink-0 ${
                          m.staffRole === 'manager' ? 'bg-blue-900 text-white' : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {m.fullName.slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-bold text-sm">{m.fullName}</div>
                        <div className="text-[11px] font-mono-num text-blue-700 dark:text-blue-400 font-bold">
                          {m.staffCode} · {m.staffRole === 'manager' ? 'Manager' : 'Employee'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        m.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <div>{m.department}{m.designation ? ` — ${m.designation}` : ''}</div>
                    <div className="truncate">{m.email} · {m.phone}</div>
                    <div>
                      {m.staffRole === 'manager'
                        ? `Team Size: ${m.assignedCount} Employee(s)`
                        : m.managerName
                          ? `Manager: ${m.managerName} (${m.managerCode})`
                          : 'Manager: Unassigned'}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openDetailModal(m)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> Details
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(m)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(m)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                        m.isActive ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {m.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-blue-800 text-white rounded-t-3xl">
              <div>
                <h3 className="font-display font-bold text-base">
                  {editingMember
                    ? `Edit ${editingMember.staffRole === 'manager' ? 'Manager' : 'Employee'} (${editingMember.staffCode})`
                    : `Add New ${staffRole === 'manager' ? 'Manager' : 'Employee'}`}
                </h3>
                <p className="text-[11px] text-blue-100">
                  {editingMember
                    ? 'Update profile details, permissions, or status.'
                    : 'Assign unique ID, credentials, profile, and role permissions.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              {!editingMember && (
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-blue-50 dark:bg-slate-800">
                  {(['employee', 'manager'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setStaffRole(r);
                        setDesignation(r === 'manager' ? 'Operations Manager' : 'Support & Operations Executive');
                        fetchNextCode(r);
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize transition-colors ${
                        staffRole === r
                          ? 'bg-blue-700 text-white shadow-sm'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {r === 'manager' ? 'Manager Account' : 'Employee Account'}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {staffRole === 'manager' ? 'Unique Manager ID *' : 'Unique Employee ID *'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={staffCode}
                      onChange={(e) => setStaffCode(e.target.value.toUpperCase())}
                      placeholder={staffRole === 'manager' ? 'MGR-1001' : 'EMP-1001'}
                      className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => fetchNextCode(staffRole)}
                      className="min-h-[42px] px-3 rounded-xl border border-blue-200 dark:border-slate-700 bg-blue-50 dark:bg-slate-800 text-blue-800 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Auto
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.in"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Department</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Designation / Title</label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder={staffRole === 'manager' ? 'Regional Manager' : 'KYC & Support Executive'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {editingMember ? 'Optional Internal Recovery Secret' : 'Sign-In Mode: Mobile OTP Verified'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      minLength={password ? 8 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Optional (staff sign in via Mobile OTP)"
                      className="w-full min-h-[42px] pl-3 pr-14 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-blue-700 dark:text-blue-400 px-2 py-1"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Staff members sign in with Mobile OTP using the 10-digit Phone Number above.
                  </p>
                </div>

                {staffRole === 'employee' ? (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Assign Manager</label>
                    <select
                      value={managerUserId}
                      onChange={(e) => setManagerUserId(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="">Unassigned (Admin Managed)</option>
                      {managers.map((mgr) => (
                        <option key={mgr.userId} value={mgr.userId}>
                          {mgr.fullName} ({mgr.staffCode}){!mgr.isActive ? ' [Inactive]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <label className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-between cursor-pointer text-xs font-semibold">
                      <span>Account Active Status</span>
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="w-4 h-4 accent-blue-700"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">State</label>
                  <input
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    placeholder="e.g. Maharashtra"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">District / City</label>
                  <input
                    type="text"
                    value={districtName}
                    onChange={(e) => setDistrictName(e.target.value)}
                    placeholder="e.g. Pune"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Work Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Branch / Office"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Profile Bio / Notes</label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Responsibilities, shift timings, or regional coverage notes..."
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>

              {staffRole === 'employee' && (
                <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-slate-950 border border-blue-100 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-xs text-blue-950 dark:text-white flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-blue-700" />
                        <span>Permitted Employee Features (Server-Enforced)</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Employees can access only the modules checked below.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPermissions(['manage_support', 'view_analytics', 'view_team'])}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-blue-200 dark:border-slate-700 text-[11px] font-semibold text-blue-800 dark:text-blue-300"
                      >
                        Support Preset
                      </button>
                      <button
                        type="button"
                        onClick={() => setPermissions(['verify_kyc', 'manage_catalog', 'view_analytics'])}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-blue-200 dark:border-slate-700 text-[11px] font-semibold text-blue-800 dark:text-blue-300"
                      >
                        Verification Preset
                      </button>
                      <button
                        type="button"
                        onClick={() => setPermissions([...MANAGER_OPERATIONAL_PERMISSION_KEYS])}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-blue-200 dark:border-slate-700 text-[11px] font-semibold text-blue-800 dark:text-blue-300"
                      >
                        Select Operational
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2">
                    {STAFF_PERMISSION_OPTIONS.filter((opt) => opt.key !== 'manage_security' && opt.key !== 'manage_settings' && opt.key !== 'manage_users').map((opt) => {
                      const checked = permissions.includes(opt.key);
                      return (
                        <label
                          key={opt.key}
                          className={`p-2.5 rounded-xl border cursor-pointer flex items-start gap-2.5 text-xs transition-colors ${
                            checked
                              ? 'bg-white dark:bg-slate-900 border-blue-600 shadow-sm'
                              : 'bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-80'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePermission(opt.key)}
                            className="mt-0.5 w-4 h-4 accent-blue-700"
                          />
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{opt.label}</div>
                            <div className="text-[11px] text-slate-500">{opt.description}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <label className="pt-1 flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="w-4 h-4 accent-blue-700"
                    />
                    <span>Active Account (allow employee sign-in)</span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {saving ? 'Saving...' : editingMember ? 'Save Changes' : 'Create Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Employees to Manager Modal */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-blue-800 text-white rounded-t-3xl">
              <div>
                <h3 className="font-display font-bold text-base">Assign Employees to Manager</h3>
                <p className="text-[11px] text-blue-100">Managers can manage only employees assigned to them.</p>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignment} className="p-5 space-y-4">
              {assignError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{assignError}</div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Target Manager</label>
                <select
                  value={assignTargetManagerId}
                  onChange={(e) => setAssignTargetManagerId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Unassign (Remove Manager)</option>
                  {managers.map((mgr) => (
                    <option key={mgr.userId} value={mgr.userId}>
                      {mgr.fullName} ({mgr.staffCode}) — {mgr.assignedCount} assigned
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold">Select Employees ({assignSelectedEmpIds.length} selected)</label>
                  <button
                    type="button"
                    onClick={() =>
                      setAssignSelectedEmpIds(
                        assignSelectedEmpIds.length === employees.length ? [] : employees.map((e) => e.userId)
                      )
                    }
                    className="text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    {assignSelectedEmpIds.length === employees.length ? 'Clear All' : 'Select All'}
                  </button>
                </div>
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="Filter employees by name or EMP ID..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                  {employees
                    .filter((emp) => {
                      const q = assignSearch.trim().toLowerCase();
                      if (!q) return true;
                      return `${emp.fullName} ${emp.staffCode} ${emp.department}`.toLowerCase().includes(q);
                    })
                    .map((emp) => {
                      const checked = assignSelectedEmpIds.includes(emp.userId);
                      return (
                        <label
                          key={emp.userId}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs ${
                            checked
                              ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-600'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setAssignSelectedEmpIds((prev) =>
                                  prev.includes(emp.userId) ? prev.filter((id) => id !== emp.userId) : [...prev, emp.userId]
                                )
                              }
                              className="w-4 h-4 accent-blue-700"
                            />
                            <div>
                              <div className="font-semibold">{emp.fullName}</div>
                              <div className="text-[11px] text-slate-500 font-mono-num">
                                {emp.staffCode} · {emp.department}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {emp.managerName ? `${emp.managerCode}` : 'Unassigned'}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                >
                  {saving ? 'Assigning...' : 'Save Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Member Details Modal */}
      {detailMember && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-blue-900 text-white rounded-t-3xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center font-display font-bold text-base">
                  {detailMember.member.fullName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-display font-bold text-base">{detailMember.member.fullName}</h3>
                  <div className="text-[11px] text-blue-100 font-mono-num">
                    {detailMember.member.staffCode} · {detailMember.member.staffRole === 'manager' ? 'Manager' : 'Employee'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailMember(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-semibold ${
                    detailMember.member.isActive
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {detailMember.member.isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                  {detailMember.member.isActive ? 'Active Member' : 'Deactivated Member'}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const m = detailMember.member;
                      setDetailMember(null);
                      openEditModal(m);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-blue-700 text-white font-semibold inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(detailMember.member)}
                    className={`min-h-[36px] px-3 rounded-xl border font-semibold ${
                      detailMember.member.isActive
                        ? 'border-red-300 text-red-700'
                        : 'border-emerald-300 text-emerald-700'
                    }`}
                  >
                    {detailMember.member.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-blue-50/50 dark:bg-slate-950 border border-blue-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-700 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500">Email</div>
                    <div className="font-semibold">{detailMember.member.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-blue-700 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500">Phone</div>
                    <div className="font-semibold font-mono-num">{detailMember.member.phone}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-blue-700 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500">Department & Role</div>
                    <div className="font-semibold">
                      {detailMember.member.department}
                      {detailMember.member.designation ? ` · ${detailMember.member.designation}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500">Location</div>
                    <div className="font-semibold">
                      {[detailMember.member.address, detailMember.member.district, detailMember.member.state]
                        .filter(Boolean)
                        .join(', ') || 'Not specified'}
                    </div>
                  </div>
                </div>
              </div>

              {detailMember.member.bio && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Profile Notes</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{detailMember.member.bio}</p>
                </div>
              )}

              {detailMember.member.staffRole === 'employee' ? (
                <>
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] text-slate-500">Reporting Manager</div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {detailMember.member.managerName
                          ? `${detailMember.member.managerName} (${detailMember.member.managerCode})`
                          : 'Unassigned'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const m = detailMember.member;
                        setDetailMember(null);
                        openAssignModal(m.managerUserId || '', m.userId);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 font-semibold"
                    >
                      Change Manager
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="font-bold text-slate-800 dark:text-slate-200">Feature Access Permissions</div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {STAFF_PERMISSION_OPTIONS.map((opt) => {
                        const enabled = detailMember.member.permissions.includes(opt.key);
                        return (
                          <div
                            key={opt.key}
                            className={`p-2.5 rounded-xl border flex items-center gap-2 ${
                              enabled
                                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                            }`}
                          >
                            {enabled ? (
                              <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span className="font-semibold">{opt.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      Assigned Employees ({detailMember.assignedEmployees.length})
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const mgrId = detailMember.member.userId;
                        setDetailMember(null);
                        openAssignModal(mgrId);
                      }}
                      className="text-blue-700 font-semibold hover:underline"
                    >
                      + Assign Employees
                    </button>
                  </div>
                  {detailMember.assignedEmployees.length === 0 ? (
                    <p className="text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
                      No employees are assigned to this manager yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {detailMember.assignedEmployees.map((emp) => (
                        <div
                          key={emp.id}
                          className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                        >
                          <div>
                            <div className="font-semibold">{emp.fullName}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {emp.staffCode} · {emp.department}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              emp.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {emp.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                <span>Created: {new Date(detailMember.member.createdAt).toLocaleDateString()}</span>
                <span>Updated: {new Date(detailMember.member.updatedAt).toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
