export type UserRole =
  | 'customer'
  | 'worker'
  | 'service_provider'
  | 'technician'
  | 'delivery_partner'
  | 'seller'
  | 'machine_owner'
  | 'support'
  | 'manager'
  | 'employee'
  | 'admin'
  | 'super_admin';

export type StaffPermissionKey =
  | 'view_analytics'
  | 'manage_bookings'
  | 'verify_kyc'
  | 'manage_support'
  | 'manage_catalog'
  | 'view_team'
  | 'manage_delivery'
  | 'manage_resale'
  | 'manage_finance'
  | 'manage_users'
  | 'manage_security'
  | 'manage_settings';

export const MANAGER_OPERATIONAL_PERMISSION_KEYS: StaffPermissionKey[] = [
  'view_analytics',
  'manage_bookings',
  'verify_kyc',
  'manage_support',
  'manage_catalog',
  'view_team',
  'manage_delivery',
  'manage_resale',
];

export const STAFF_PERMISSION_OPTIONS: Array<{
  key: StaffPermissionKey;
  label: string;
  description: string;
}> = [
  {
    key: 'view_analytics',
    label: 'Analytics Overview',
    description: 'View marketplace booking, worker, and KYC volume KPIs',
  },
  {
    key: 'manage_bookings',
    label: 'Bookings & Payments',
    description: 'Inspect bookings and verify cash or UPI payment receipts',
  },
  {
    key: 'verify_kyc',
    label: 'KYC Verification',
    description: 'Review and approve/reject uploaded provider KYC documents',
  },
  {
    key: 'manage_support',
    label: 'Support & Disputes',
    description: 'Reply to customer support tickets and resolve complaints',
  },
  {
    key: 'manage_catalog',
    label: 'Catalog & Machine Approvals',
    description: 'View service categories and approve/reject machine listings',
  },
  {
    key: 'view_team',
    label: 'Team Directory',
    description: 'View colleagues assigned under the same manager',
  },
  {
    key: 'manage_delivery',
    label: 'Delivery Dispatch',
    description: 'Monitor parcel deliveries and delivery partner fleet assignments',
  },
  {
    key: 'manage_resale',
    label: 'Resale Moderation',
    description: 'Verify or moderate customer-to-customer resale listings',
  },
  {
    key: 'manage_finance',
    label: 'Finance & Commissions',
    description: 'Review payouts, refunds, and platform commission settlements',
  },
  {
    key: 'manage_users',
    label: 'User & Staff Governance',
    description: 'Manage team members and user operational accounts (Admin governed)',
  },
  {
    key: 'manage_settings',
    label: 'Platform Settings',
    description: 'Configure commission, support, and marketplace settings (Admin governed)',
  },
  {
    key: 'manage_security',
    label: 'Security & Backups (Super Admin Only)',
    description: 'Security monitoring, audit logs, and database backups (Super Admin exclusive)',
  },
];

export interface StaffProfileSummary {
  id: string;
  staff_code: string;
  staff_role: 'manager' | 'employee' | 'support';
  manager_user_id: string | null;
  department: string;
  designation: string;
  bio: string;
  permissions: StaffPermissionKey[];
  is_active: number;
}

export interface StaffMember {
  id: string;
  userId: string;
  staffCode: string;
  staffRole: 'manager' | 'employee';
  managerUserId: string | null;
  managerName: string | null;
  managerCode: string | null;
  assignedCount: number;
  department: string;
  designation: string;
  bio: string;
  permissions: StaffPermissionKey[];
  isActive: boolean;
  status: 'active' | 'inactive';
  fullName: string;
  email: string;
  phone: string;
  state: string;
  district: string;
  address: string;
  avatarUrl: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffSummary {
  totalEmployees: number;
  totalManagers: number;
  activeMembers: number;
  inactiveMembers: number;
  unassignedEmployees: number;
  totalMembers: number;
}

export type BookingStatus =
  | 'Pending'
  | 'Accepted'
  | 'Rejected'
  | 'Confirmed'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled'
  | 'Disputed';

export type PaymentStatus =
  | 'awaiting_payment'
  | 'cash_pending_confirmation'
  | 'upi_reference_submitted'
  | 'verified_paid'
  | 'refund_requested'
  | 'refunded'
  | 'failed';

export type RefundStatus =
  | 'none'
  | 'refund_requested'
  | 'refund_processing'
  | 'refunded'
  | 'refund_failed'
  | 'refund_rejected';

export interface User {
  id: string;
  full_name: string;
  email: string | null;
  mobile: string | null;
  role: UserRole;
  status: 'active' | 'suspended';
  avatar_url: string;
  preferred_language: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  address: string;
  lat: number | null;
  lng: number | null;
  email_verified: number;
  mobile_verified: number;
  referral_code?: string | null;
  referred_by_user_id?: string | null;
  is_super_admin?: number;
  mfa_enabled?: number;
  session_id?: string;
  staff_profile?: StaffProfileSummary | null;
}

export interface PublicConfig {
  appMode?: 'test' | 'live';
  allowEnvSwitch?: boolean;
  sandboxEnabled?: boolean;
  dbLabel?: string;
  googleMapsConfigured: boolean;
  simulatedMapsActive?: boolean;
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  razorpayMode?: 'test' | 'live' | 'live_locked' | 'unconfigured';
  razorpayLiveApproved?: boolean;
  razorpaySandboxSimulated?: boolean;
  firebaseConfigured?: boolean;
  firebaseTestAuthEnabled?: boolean;
  googleOAuthConfigured: boolean;
  googleOAuthClientId: string | null;
  smsOtpConfigured: boolean;
  encryptionConfigured?: boolean;
  simpleModeSupported?: boolean;
  adminPasscodeConfigured: boolean;
  adminClaimed: boolean;
  adminNeedsMobileBind?: boolean;
  serverStartedAt?: string;
  commissionRatePct: number;
  supportPhone: string;
  supportEmail: string;
  upiMerchantVpa: string;
  upiMerchantName: string;
  cancellationFreeWindowHours: number;
  referralDiscountAmount?: number;
  referralMaxDiscountPct?: number;
}

export interface Category {
  id: string;
  group_name: string;
  name: string;
  slug: string;
  description: string;
  icon_name: string;
  image_url: string;
  sort_order: number;
  is_active: number;
}

export interface ServiceItem {
  id: string;
  category_id: string;
  category_name: string;
  group_name: string;
  icon_name: string;
  name: string;
  description: string;
  unit_label: string;
  base_price_min: number;
  base_price_max: number;
  estimated_duration: string;
  image_url: string;
  is_popular: number;
  created_at?: string;
  active_providers_count?: number;
  verified_providers_count?: number;
  top_provider_name?: string | null;
  top_provider_kind?: 'worker' | 'machine' | null;
  top_provider_id?: string | null;
  top_provider_verified?: boolean;
  top_provider_location?: string | null;
  rating_avg?: number;
  review_count?: number;
  nearest_distance_km?: number | null;
  is_available_now?: boolean;
}

export interface WorkerListing {
  id: string;
  userId: string;
  fullName: string;
  bio: string;
  workerCategory?: string;
  skills: string[];
  categoryIds: string[];
  experienceYears: number;
  serviceArea: string;
  radiusKm: number;
  state: string;
  district: string;
  village: string;
  pinCode: string;
  lat: number | null;
  lng: number | null;
  hourlyRate: number;
  dailyRate: number;
  languages: string[];
  availableDates: string[];
  isAvailable: boolean;
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  ratingAvg: number;
  reviewCount: number;
  completedJobs: number;
  avatarUrl: string;
  contactMasked: string;
  distanceKm: number | null;
  vehicleType?: string;
  vehicleNumber?: string;
  payoutUpi?: string;
  emergencyReady?: boolean;
}

export interface MachineListing {
  id: string;
  ownerId: string;
  ownerUserId: string;
  businessName: string;
  ownerName: string;
  ownerVerified: string;
  machineType: string;
  machineName: string;
  description: string;
  photos: string[];
  videoUrl: string;
  state: string;
  district: string;
  village: string;
  pinCode: string;
  lat: number | null;
  lng: number | null;
  hourlyRate: number;
  dailyRate: number;
  perAcreRate: number;
  operatorIncluded: boolean;
  operatorName: string;
  deliveryCharge: number;
  availabilityDates: string[];
  bookingStatus: 'available' | 'booked' | 'maintenance';
  approvalStatus: 'pending' | 'approved' | 'rejected';
  ratingAvg: number;
  reviewCount: number;
  distanceKm: number | null;
}

export interface Booking {
  id: string;
  booking_code: string;
  customer_id: string;
  provider_user_id: string;
  provider_type: 'worker' | 'machine_owner';
  worker_profile_id: string | null;
  machine_id: string | null;
  service_id: string | null;
  category_id: string | null;
  service_title: string;
  job_details: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_value: number;
  duration_unit: 'hours' | 'days' | 'acres' | 'job';
  service_address: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  lat: number | null;
  lng: number | null;
  photos: string[];
  video_url?: string;
  pickup_drop_required?: number;
  estimated_price: number;
  discount_amount?: number;
  coupon_code?: string;
  coupon_discount?: number;
  quoted_amount?: number | null;
  quote_status?: 'none' | 'pending_customer' | 'approved' | 'rejected' | string;
  quote_notes?: string;
  referral_reward_id?: string | null;
  platform_commission: number;
  provider_earnings: number;
  total_amount: number;
  status: BookingStatus;
  customer_confirmed_completion: number;
  cancellation_reason: string;
  customer_name: string;
  customer_mobile: string;
  provider_name: string;
  provider_mobile: string;
  machine_name?: string;
  machine_type?: string;
  payment_id?: string | null;
  payment_method?: 'cash' | 'upi' | 'razorpay' | null;
  payment_channel?: string | null;
  gateway_mode?: 'test' | 'live' | null;
  gateway_order_id?: string | null;
  gateway_payment_id?: string | null;
  transaction_id?: string | null;
  payment_status?: PaymentStatus | null;
  refund_status?: RefundStatus | null;
  refund_id?: string | null;
  refund_amount?: number | null;
  failure_reason?: string | null;
  receipt_number?: string | null;
  upi_reference_id?: string | null;
  review_id?: string | null;
  review_rating?: number | null;
  review_comment?: string | null;
  urgency?: 'standard' | 'emergency' | string;
  emergency_vehicle?: string;
  emergency_issue?: string;
  eta_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentTransaction {
  id: string;
  booking_id: string;
  booking_code: string;
  service_title: string;
  booking_status: BookingStatus;
  scheduled_date: string;
  customer_id: string;
  customer_name: string;
  customer_mobile: string | null;
  provider_user_id: string;
  provider_name: string;
  method: 'cash' | 'upi' | 'razorpay';
  payment_channel: string;
  gateway_mode: 'test' | 'live';
  amount: number;
  platform_commission: number;
  provider_payout: number;
  currency: string;
  status: PaymentStatus;
  gateway_order_id: string;
  gateway_payment_id: string;
  transaction_id: string;
  receipt_number: string;
  verified_by: string;
  verified_at: string;
  failure_code: string;
  failure_reason: string;
  webhook_event: string;
  refund_status: RefundStatus;
  refund_id: string;
  refund_amount: number;
  refund_reason: string;
  refund_updated_at: string;
  created_at: string;
  updated_at: string;
}

export interface AdminPaymentsSummary {
  totalCount: number;
  successfulCount: number;
  successfulAmount: number;
  pendingCount: number;
  pendingAmount: number;
  failedCount: number;
  failedAmount: number;
  refundRequestedCount: number;
  refundProcessingCount: number;
  refundedCount: number;
  refundedAmount: number;
  totalCommission: number;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link_tab: string;
  related_id: string;
  is_read: number;
  created_at: string;
}

export interface AddressItem {
  id: string;
  label: string;
  full_address: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  lat: number | null;
  lng: number | null;
  is_default: number;
}

export interface Advertisement {
  id: string;
  title: string;
  subtitle: string;
  offer_code: string;
  discount_text: string;
  target_group: string;
}

export interface IndiaStateNode {
  state: string;
  districts: Array<{
    district: string;
    villagesAndTowns: Array<{ name: string; pin: string; lat: number; lng: number }>;
  }>;
}

export interface LocationSelection {
  label: string;
  state: string;
  district: string;
  village: string;
  pinCode: string;
  lat: number | null;
  lng: number | null;
  radiusKm: number;
}

export interface ReferralReward {
  id: string;
  user_id: string;
  referral_id: string;
  role_side: 'referrer' | 'referred';
  discount_amount: number;
  status: 'available' | 'redeemed' | 'expired';
  booking_id: string | null;
  booking_code?: string | null;
  created_at: string;
  redeemed_at: string | null;
}

export interface ReferralInviteItem {
  id: string;
  referred_name: string;
  discount_amount: number;
  status: string;
  created_at: string;
}

export interface ReferralSummary {
  referralCode: string;
  referredByUserId: string | null;
  discountAmount: number;
  maxDiscountPct: number;
  canClaimCode: boolean;
  availableRewards: ReferralReward[];
  redeemedRewards: ReferralReward[];
  invitedFriends: ReferralInviteItem[];
  stats: {
    invitedCount: number;
    availableCount: number;
    availableDiscountTotal: number;
    redeemedCount: number;
    totalSaved: number;
  };
}

export interface UserSessionItem {
  id: string;
  ip_address: string;
  user_agent: string;
  last_seen_at: string | null;
  idle_expires_at: string | null;
  expires_at: string;
  mfa_verified: number;
  created_at: string;
  is_current: number;
}

export interface AdminSecurityOverview {
  metrics: {
    totalLoginAttempts: number;
    failedLoginAttempts: number;
    suspiciousLoginCount: number;
    activeSessionsCount: number;
    openAlertsCount: number;
    criticalAlertsCount: number;
    lockedAccountsCount: number;
    mfaAdminCount: number;
    totalAdminCount: number;
  };
  auditIntegrity: {
    intact: boolean;
    checkedCount: number;
    brokenLogId: string | null;
    reason: string | null;
  };
  latestBackup: SecurityBackupItem | null;
  adminsList: Array<{
    id: string;
    full_name: string;
    email: string | null;
    mobile?: string | null;
    status: string;
    is_super_admin: number;
    mfa_enabled: number;
    failed_login_count: number;
    locked_until: string | null;
    last_login_at: string | null;
    last_login_ip: string | null;
    created_at: string;
  }>;
  flaggedAccounts: Array<{
    id: string;
    full_name: string;
    email: string | null;
    mobile: string | null;
    role: string;
    status: string;
    failed_login_count: number;
    locked_until: string | null;
    suspicious_flag: number;
    last_login_ip: string | null;
    last_login_at: string | null;
  }>;
  configStatus: {
    adminPasscodeConfigured: boolean;
    bcryptPasswordHashing: boolean;
    csrfProtection: boolean;
    securityHeadersAndCsp: boolean;
    rateLimitingActive: boolean;
    magicByteUploadValidation: boolean;
    fieldEncryptionSource: string;
    fieldEncryptionPersistent: boolean;
    razorpayWebhookSecretConfigured: boolean;
    smsOtpConfigured: boolean;
    autoBackupIntervalHours: number;
    sqliteAppScopedRls: boolean;
  };
}

export interface AuditLogEntry {
  id: string;
  actor_user_id: string;
  actor_role: string;
  actor_label: string;
  action: string;
  target_type: string;
  target_id: string;
  ip_address: string;
  user_agent: string;
  status: string;
  metadata_json: string;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

export interface LoginEventEntry {
  id: string;
  user_id: string;
  identifier_masked: string;
  role_attempted: string;
  ip_address: string;
  user_agent: string;
  success: number;
  failure_reason: string;
  is_suspicious: number;
  created_at: string;
}

export interface SecurityAlertItem {
  id: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  title: string;
  description: string;
  user_id: string;
  ip_address: string;
  metadata_json: string;
  status: 'open' | 'acknowledged' | 'resolved';
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
}

export interface AdminActiveSessionItem extends UserSessionItem {
  user_id: string;
  full_name: string;
  email: string | null;
  mobile: string | null;
  role: string;
  is_super_admin: number;
}

export interface SecurityBackupItem {
  id: string;
  filename: string;
  size_bytes: number;
  sha256_checksum: string;
  trigger_type: string;
  status: string;
  file_exists?: boolean | number;
  created_by: string;
  created_at: string;
}

export interface ShopProduct {
  id: string;
  seller_id?: string | null;
  seller_name?: string;
  name: string;
  name_hi: string;
  category: string;
  description: string;
  price: number;
  mrp: number;
  unit: string;
  image_url: string;
  stock_qty: number;
  is_active: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ShopOrderItem {
  productId: string;
  name: string;
  unit: string;
  price: number;
  quantity: number;
}

export type ShopOrderStatus = 'Placed' | 'Confirmed' | 'Packed' | 'Out for Delivery' | 'Delivered' | 'Cancelled';

export type ShopPaymentStatus = 'awaiting_payment' | 'cod_pending' | 'verified_paid' | 'failed' | 'refund_requested' | 'refunded';

export interface ShopOrder {
  id: string;
  order_code: string;
  customer_id: string;
  seller_id?: string | null;
  customer_name?: string;
  customer_mobile?: string | null;
  order_type: 'catalog' | 'custom';
  items: ShopOrderItem[];
  custom_item_title: string;
  custom_item_details: string;
  delivery_address: string;
  state: string;
  district: string;
  pin_code: string;
  lat: number | null;
  lng: number | null;
  contact_mobile: string;
  delivery_fee: number;
  subtotal_amount: number;
  coupon_code?: string;
  coupon_discount?: number;
  total_amount: number;
  payment_method: 'cod' | 'upi' | 'razorpay';
  payment_channel: string;
  gateway_mode: 'test' | 'live';
  payment_status: ShopPaymentStatus;
  gateway_order_id: string;
  gateway_payment_id: string;
  transaction_id: string;
  receipt_number: string;
  failure_reason: string;
  order_status: ShopOrderStatus;
  return_status?: 'none' | 'requested' | 'approved' | 'rejected' | 'refunded';
  return_reason?: string;
  cancelled_at?: string;
  created_at: string;
  updated_at: string;
}

export interface SellerProfile {
  id: string;
  user_id: string;
  shop_name: string;
  owner_name: string;
  category: string;
  description: string;
  address: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  lat: number | null;
  lng: number | null;
  verification_status: 'unverified' | 'pending' | 'verified' | 'rejected' | string;
  is_open: number;
  rating_avg: number;
  review_count: number;
  shop_image_url?: string;
  payout_upi?: string;
  created_at: string;
  updated_at: string;
}

export interface LocalMarketShop extends SellerProfile {
  active_products: number;
  distanceKm: number | null;
  sample_products?: Array<{
    id: string;
    name: string;
    name_hi: string;
    price: number;
    mrp: number;
    unit: string;
    image_url: string;
    category: string;
  }>;
}

export interface BookingMessage {
  id: string;
  booking_id: string;
  sender_user_id: string;
  sender_role: string;
  sender_name: string;
  message: string;
  created_at: string;
}

export type RideVehicleType = 'bike' | 'auto' | 'cab' | 'pickup_tempo';

export type RideStatus = 'Requested' | 'Accepted' | 'Arriving' | 'In Progress' | 'Completed' | 'Cancelled';

export interface RideEstimate {
  vehicleType: RideVehicleType;
  label: string;
  distanceKm: number;
  baseFare: number;
  perKmRate: number;
  estimatedFare: number;
  couponCode: string;
  couponDiscount: number;
  finalFare: number;
  etaMinutes: number;
}

export interface RideBooking {
  id: string;
  ride_code: string;
  customer_id: string;
  driver_user_id: string | null;
  vehicle_type: RideVehicleType;
  trip_type: 'now' | 'scheduled';
  pickup_address: string;
  drop_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  drop_lat: number | null;
  drop_lng: number | null;
  current_lat?: number | null;
  current_lng?: number | null;
  distance_km: number;
  estimated_fare: number;
  coupon_code: string;
  coupon_discount: number;
  final_fare: number;
  payment_method: 'cash' | 'upi' | 'razorpay';
  payment_status: string;
  gateway_order_id?: string;
  gateway_payment_id?: string;
  receipt_number?: string;
  state: string;
  district: string;
  pin_code: string;
  contact_mobile: string;
  notes: string;
  scheduled_time: string;
  ride_otp: string;
  status: RideStatus;
  customer_name?: string;
  customer_mobile?: string;
  driver_name?: string | null;
  driver_mobile?: string | null;
  rating?: number | null;
  review_comment?: string;
  created_at: string;
  updated_at: string;
}

export interface ResaleListing {
  id: string;
  seller_user_id: string;
  seller_name?: string;
  seller_mobile?: string;
  seller_verified?: boolean;
  title: string;
  category: string;
  condition: 'Like New' | 'Good' | 'Fair' | 'For Parts';
  price: number;
  negotiable: number;
  description: string;
  photos: string[];
  state: string;
  district: string;
  village: string;
  pin_code: string;
  is_verified: number;
  status: 'active' | 'reserved' | 'sold' | 'removed';
  views_count: number;
  created_at: string;
  updated_at: string;
}

export interface ResaleOffer {
  id: string;
  listing_id: string;
  buyer_user_id: string;
  buyer_name?: string;
  offer_price: number;
  message: string;
  status: 'pending' | 'accepted' | 'rejected' | 'countered';
  created_at: string;
}

export interface ResaleOrder {
  id: string;
  order_code: string;
  listing_id: string;
  listing_title?: string;
  buyer_user_id: string;
  seller_user_id: string;
  agreed_price: number;
  delivery_fee: number;
  total_amount: number;
  delivery_address: string;
  contact_mobile: string;
  payment_method: 'cod' | 'upi' | 'razorpay';
  payment_status: string;
  order_status: 'Placed' | 'Confirmed' | 'Picked Up' | 'Delivered' | 'Cancelled';
  created_at: string;
}

export interface DeliveryJob {
  id: string;
  tracking_code: string;
  customer_id: string;
  partner_user_id: string | null;
  shop_order_id?: string | null;
  parcel_title: string;
  parcel_category: string;
  weight_kg: number;
  pickup_address: string;
  drop_address: string;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  drop_lat?: number | null;
  drop_lng?: number | null;
  current_lat?: number | null;
  current_lng?: number | null;
  distance_km: number;
  fee: number;
  payment_method: 'cash' | 'upi' | 'razorpay';
  payment_channel?: string;
  gateway_mode?: 'test' | 'live';
  payment_status: string;
  gateway_order_id?: string;
  gateway_payment_id?: string;
  transaction_id?: string;
  receipt_number?: string;
  failure_reason?: string;
  delivery_otp: string;
  status: 'Requested' | 'Assigned' | 'Picked Up' | 'In Transit' | 'Delivered' | 'Cancelled';
  notes: string;
  customer_name?: string;
  customer_mobile?: string;
  partner_name?: string | null;
  partner_mobile?: string | null;
  recipient_mobile?: string;
  eta_minutes?: number;
  rating?: number | null;
  review_comment?: string;
  upi_reference_id?: string;
  created_at: string;
  updated_at: string;
}

export interface OpenRequestBid {
  id: string;
  request_id: string;
  bidder_user_id: string;
  bidder_role: string;
  bidder_name: string;
  amount: number;
  estimated_time: string;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
}

export interface OpenRequest {
  id: string;
  request_code: string;
  customer_id: string;
  customer_name?: string;
  category: string;
  title: string;
  description: string;
  budget_min: number;
  budget_max: number;
  preferred_date: string;
  address: string;
  state: string;
  district: string;
  pin_code: string;
  photos: string[];
  status: 'open' | 'awarded' | 'completed' | 'cancelled';
  awarded_bid_id: string | null;
  bids?: OpenRequestBid[];
  bids_count?: number;
  created_at: string;
}

export interface SmartQuoteItem {
  label: string;
  amount: number;
}

export interface SmartQuoteResult {
  id: string;
  category: string;
  title: string;
  items: SmartQuoteItem[];
  labor_cost: number;
  parts_cost: number;
  total_estimate: number;
  ai_summary: string;
  source: string;
  created_at: string;
}

export interface PriceWatchItem {
  id: string;
  target_type: 'shop_product' | 'service' | 'resale';
  target_id: string;
  item_title: string;
  current_price: number;
  target_price: number;
  status: 'watching' | 'triggered' | 'paused';
  last_checked_at: string;
  created_at: string;
}

export interface FamilyMember {
  id: string;
  group_id: string;
  member_user_id: string | null;
  member_name: string;
  member_mobile: string;
  relationship: string;
  can_order: number;
  spending_limit: number;
  status: 'active' | 'paused';
  created_at: string;
}

export interface FamilyGroup {
  id: string;
  owner_user_id: string;
  family_name: string;
  shared_budget: number;
  wallet_balance: number;
  members: FamilyMember[];
  created_at: string;
}

export interface TrustScoreSummary {
  score: number;
  tier: 'Starter' | 'Verified' | 'Trusted' | 'BIR Elite';
  kycVerified: boolean;
  completedOrdersAndJobs: number;
  averageRating: number;
  disputeCount: number;
  badges: string[];
}

export interface RewardTransaction {
  id: string;
  points: number;
  txn_type: 'earn' | 'redeem' | 'bonus';
  title: string;
  reference_id: string;
  created_at: string;
}

export interface OneTrackingItem {
  kind: 'booking' | 'shop_order' | 'ride' | 'delivery' | 'resale_order';
  id: string;
  code: string;
  title: string;
  subtitle: string;
  status: string;
  amount: number;
  paymentStatus: string;
  otp?: string;
  updatedAt: string;
  createdAt: string;
}

export interface NearbyMechanic {
  workerProfileId: string;
  userId: string;
  fullName: string;
  workerCategory: string;
  skills: string[];
  vehicleType: string;
  experienceYears: number;
  district: string;
  state: string;
  lat?: number | null;
  lng?: number | null;
  ratingAvg: number;
  reviewCount: number;
  completedJobs: number;
  verificationStatus: string;
  emergencyReady: boolean;
  distanceKm: number;
  etaMinutes: number;
  estimatedCalloutFee: number;
  avatarUrl: string;
  contactMasked: string;
}

export interface NearbyDriver {
  workerProfileId: string;
  userId: string;
  fullName: string;
  vehicleType: string;
  vehicleNumber: string;
  district: string;
  lat?: number | null;
  lng?: number | null;
  ratingAvg: number;
  reviewCount: number;
  completedJobs: number;
  distanceKm: number;
  etaMinutes: number;
  avatarUrl: string;
}

export interface PartnerPayoutItem {
  id: string;
  partner_user_id: string;
  partner_role: string;
  partner_name?: string;
  partner_mobile?: string;
  amount: number;
  payout_method: 'upi' | 'bank';
  payout_destination: string;
  account_holder_name: string;
  ifsc_code: string;
  status: 'pending' | 'processing' | 'paid' | 'rejected';
  utr_number: string;
  admin_notes: string;
  processed_by: string;
  created_at: string;
  updated_at: string;
}

export interface PartnerEarningsSummary {
  commissionRatePct: number;
  payoutUpi: string;
  totalGross: number;
  totalCommission: number;
  totalNetEarned: number;
  totalPaidOut: number;
  pendingPayouts: number;
  withdrawableBalance: number;
  breakdown: {
    bookingsNet: number;
    bookingsCount: number;
    ridesNet: number;
    ridesCount: number;
    deliveriesNet: number;
    deliveriesCount: number;
    shopOrdersNet: number;
    shopOrdersCount: number;
  };
  payouts: PartnerPayoutItem[];
}
