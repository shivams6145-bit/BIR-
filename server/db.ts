import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureEnvDirectories, getCurrentAppMode, runWithAppMode, type AppMode } from './envConfig.ts';

const livePaths = ensureEnvDirectories('live');
const testPaths = ensureEnvDirectories('test');

export const liveDb = new DatabaseSync(livePaths.dbPath);
liveDb.exec('PRAGMA journal_mode = WAL;');
liveDb.exec('PRAGMA foreign_keys = ON;');

export const testDb = new DatabaseSync(testPaths.dbPath);
testDb.exec('PRAGMA journal_mode = WAL;');
testDb.exec('PRAGMA foreign_keys = ON;');

export function getDbForMode(mode: AppMode): DatabaseSync {
  return mode === 'test' ? testDb : liveDb;
}

export function getActiveDb(): DatabaseSync {
  return getDbForMode(getCurrentAppMode());
}

export const db = new Proxy({} as DatabaseSync, {
  get(_target, prop) {
    const active = getActiveDb();
    const val = Reflect.get(active, prop, active);
    return typeof val === 'function' ? val.bind(active) : val;
  },
});

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE,
      mobile TEXT UNIQUE,
      password_hash TEXT,
      google_sub TEXT UNIQUE,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'worker', 'service_provider', 'technician', 'delivery_partner', 'seller', 'machine_owner', 'support', 'admin', 'manager', 'employee')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      avatar_url TEXT DEFAULT '',
      preferred_language TEXT NOT NULL DEFAULT 'en',
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      address TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      mobile_verified INTEGER NOT NULL DEFAULT 0,
      is_catalog_provider INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS otp_tokens (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_profiles (
      user_id TEXT PRIMARY KEY,
      default_address_id TEXT,
      saved_worker_ids_json TEXT NOT NULL DEFAULT '[]',
      saved_machine_ids_json TEXT NOT NULL DEFAULT '[]',
      favourite_service_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS worker_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      bio TEXT DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      category_ids_json TEXT NOT NULL DEFAULT '[]',
      experience_years INTEGER NOT NULL DEFAULT 1,
      service_area TEXT DEFAULT '',
      radius_km INTEGER NOT NULL DEFAULT 25,
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      hourly_rate REAL NOT NULL DEFAULT 250,
      daily_rate REAL NOT NULL DEFAULT 1200,
      languages_json TEXT NOT NULL DEFAULT '["Hindi","English"]',
      available_dates_json TEXT NOT NULL DEFAULT '[]',
      is_available INTEGER NOT NULL DEFAULT 1,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('unverified','pending','verified','rejected')),
      rating_avg REAL NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      completed_jobs INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS machine_owners (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      business_name TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('unverified','pending','verified','rejected')),
      total_machines INTEGER NOT NULL DEFAULT 0,
      completed_bookings INTEGER NOT NULL DEFAULT 0,
      rating_avg REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      icon_name TEXT DEFAULT 'Wrench',
      image_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      unit_label TEXT NOT NULL DEFAULT 'per visit',
      base_price_min REAL NOT NULL DEFAULT 300,
      base_price_max REAL NOT NULL DEFAULT 1500,
      estimated_duration TEXT DEFAULT '2-4 hours',
      image_url TEXT DEFAULT '',
      is_popular INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS machine_listings (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      machine_type TEXT NOT NULL,
      machine_name TEXT NOT NULL,
      description TEXT DEFAULT '',
      photos_json TEXT NOT NULL DEFAULT '[]',
      video_url TEXT DEFAULT '',
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      hourly_rate REAL NOT NULL DEFAULT 800,
      daily_rate REAL NOT NULL DEFAULT 5500,
      per_acre_rate REAL NOT NULL DEFAULT 1400,
      operator_included INTEGER NOT NULL DEFAULT 1,
      operator_name TEXT DEFAULT '',
      delivery_charge REAL NOT NULL DEFAULT 500,
      availability_dates_json TEXT NOT NULL DEFAULT '[]',
      booking_status TEXT NOT NULL DEFAULT 'available' CHECK(booking_status IN ('available','booked','maintenance')),
      approval_status TEXT NOT NULL DEFAULT 'pending' CHECK(approval_status IN ('pending','approved','rejected')),
      rating_avg REAL NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES machine_owners(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      provider_type TEXT NOT NULL CHECK(provider_type IN ('worker','machine_owner')),
      worker_profile_id TEXT,
      machine_id TEXT,
      service_id TEXT,
      category_id TEXT,
      service_title TEXT NOT NULL,
      job_details TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      scheduled_time TEXT NOT NULL,
      duration_value REAL NOT NULL DEFAULT 1,
      duration_unit TEXT NOT NULL DEFAULT 'hours',
      service_address TEXT NOT NULL,
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      photos_json TEXT NOT NULL DEFAULT '[]',
      estimated_price REAL NOT NULL,
      platform_commission REAL NOT NULL DEFAULT 0,
      provider_earnings REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Accepted','Rejected','Confirmed','In Progress','Completed','Cancelled','Disputed')),
      customer_confirmed_completion INTEGER NOT NULL DEFAULT 0,
      cancellation_reason TEXT DEFAULT '',
      cancelled_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (provider_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      method TEXT NOT NULL CHECK(method IN ('cash','upi','razorpay')),
      amount REAL NOT NULL,
      platform_commission REAL NOT NULL DEFAULT 0,
      provider_payout REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK(status IN ('awaiting_payment','cash_pending_confirmation','upi_reference_submitted','verified_paid','refund_requested','refunded','failed')),
      upi_reference_id TEXT DEFAULT '',
      gateway_order_id TEXT DEFAULT '',
      gateway_payment_id TEXT DEFAULT '',
      gateway_signature TEXT DEFAULT '',
      receipt_number TEXT DEFAULT '',
      verified_by TEXT DEFAULT '',
      verified_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL UNIQUE,
      reviewer_id TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK(target_type IN ('worker','machine')),
      target_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_tab TEXT DEFAULT 'bookings',
      related_id TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      full_address TEXT NOT NULL,
      state TEXT NOT NULL,
      district TEXT NOT NULL,
      village TEXT DEFAULT '',
      pin_code TEXT NOT NULL,
      lat REAL,
      lng REAL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK(doc_type IN ('aadhaar_masked','pan','driving_license','rc_book','skill_certificate')),
      doc_number_masked TEXT NOT NULL,
      file_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','rejected')),
      admin_notes TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id TEXT PRIMARY KEY,
      booking_id TEXT DEFAULT '',
      user_id TEXT NOT NULL,
      against_user_id TEXT DEFAULT '',
      category TEXT NOT NULL CHECK(category IN ('booking_dispute','payment_issue','safety','fraud','service_quality','other')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','resolved','closed')),
      admin_resolution TEXT DEFAULT '',
      refund_approved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      sender_role TEXT NOT NULL CHECK(sender_role IN ('user','support','admin')),
      sender_name TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_commissions (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL UNIQUE,
      payment_id TEXT DEFAULT '',
      gross_amount REAL NOT NULL,
      commission_rate REAL NOT NULL,
      commission_amount REAL NOT NULL,
      provider_payout REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'accrued' CHECK(status IN ('accrued','settled','refunded')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS role_switch_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      requested_role TEXT NOT NULL CHECK(requested_role IN ('worker','service_provider','technician','delivery_partner','seller','machine_owner')),
      details_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      admin_notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS seller_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      shop_name TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Kirana & Groceries',
      description TEXT DEFAULT '',
      address TEXT DEFAULT '',
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('unverified','pending','verified','rejected')),
      is_open INTEGER NOT NULL DEFAULT 1,
      rating_avg REAL NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS booking_messages (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL,
      sender_user_id TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_booking_messages_booking ON booking_messages(booking_id, created_at);

    CREATE TABLE IF NOT EXISTS rides (
      id TEXT PRIMARY KEY,
      ride_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      driver_user_id TEXT DEFAULT NULL,
      vehicle_type TEXT NOT NULL CHECK(vehicle_type IN ('bike','auto','cab','pickup_tempo')),
      trip_type TEXT NOT NULL DEFAULT 'now' CHECK(trip_type IN ('now','scheduled')),
      pickup_address TEXT NOT NULL,
      drop_address TEXT NOT NULL,
      pickup_lat REAL,
      pickup_lng REAL,
      drop_lat REAL,
      drop_lng REAL,
      distance_km REAL NOT NULL DEFAULT 5,
      estimated_fare REAL NOT NULL,
      coupon_code TEXT DEFAULT '',
      coupon_discount REAL NOT NULL DEFAULT 0,
      final_fare REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash' CHECK(payment_method IN ('cash','upi','razorpay')),
      payment_status TEXT NOT NULL DEFAULT 'pending',
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      contact_mobile TEXT NOT NULL DEFAULT '',
      notes TEXT DEFAULT '',
      scheduled_time TEXT DEFAULT '',
      ride_otp TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested','Accepted','Arriving','In Progress','Completed','Cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (driver_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rides_customer ON rides(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_rides_status ON rides(status, created_at);

    CREATE TABLE IF NOT EXISTS advertisements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      offer_code TEXT NOT NULL,
      discount_text TEXT NOT NULL,
      target_group TEXT NOT NULL DEFAULT 'all',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      referrer_user_id TEXT NOT NULL,
      referred_user_id TEXT NOT NULL UNIQUE,
      referral_code TEXT NOT NULL,
      discount_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'credited' CHECK(status IN ('credited','voided')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS referral_rewards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      referral_id TEXT NOT NULL,
      role_side TEXT NOT NULL CHECK(role_side IN ('referrer','referred')),
      discount_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','redeemed','expired')),
      booking_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      redeemed_at TEXT DEFAULT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS staff_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      staff_code TEXT NOT NULL UNIQUE,
      staff_role TEXT NOT NULL CHECK(staff_role IN ('manager', 'employee', 'support')),
      manager_user_id TEXT DEFAULT NULL,
      department TEXT NOT NULL DEFAULT 'Operations',
      designation TEXT NOT NULL DEFAULT '',
      bio TEXT DEFAULT '',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (manager_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_staff_profiles_manager ON staff_profiles(manager_user_id);
    CREATE INDEX IF NOT EXISTS idx_staff_profiles_role_active ON staff_profiles(staff_role, is_active);

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT DEFAULT '',
      actor_role TEXT DEFAULT 'anonymous',
      actor_label TEXT DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'success' CHECK(status IN ('success','denied','alert')),
      metadata_json TEXT NOT NULL DEFAULT '{}',
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_login_events (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      identifier_masked TEXT NOT NULL,
      role_attempted TEXT DEFAULT 'user',
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      success INTEGER NOT NULL DEFAULT 0,
      failure_reason TEXT DEFAULT '',
      is_suspicious INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_alerts (
      id TEXT PRIMARY KEY,
      severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      user_id TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','acknowledged','resolved')),
      resolved_by TEXT DEFAULT '',
      resolved_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_backups (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256_checksum TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK(trigger_type IN ('auto','manual','pre_restore')),
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','restored','failed')),
      created_by TEXT DEFAULT 'system',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_recovery_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON security_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_login_events_created ON security_login_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_alerts_status ON security_alerts(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON security_recovery_codes(user_id, used);

    CREATE TABLE IF NOT EXISTS uploaded_files (
      filename TEXT PRIMARY KEY,
      uploader_user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'general' CHECK(scope IN ('general','kyc','booking','avatar','machine','product','resale')),
      mime_type TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (uploader_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_uploaded_files_uploader ON uploaded_files(uploader_user_id);
  `);

  runSchemaMigrations();
  seedMarketplaceData();
}

function runSchemaMigrations(): void {
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const userColNames = new Set(userCols.map((c) => c.name));
  if (!userColNames.has('referral_code')) {
    db.exec('ALTER TABLE users ADD COLUMN referral_code TEXT');
  }
  if (!userColNames.has('referred_by_user_id')) {
    db.exec('ALTER TABLE users ADD COLUMN referred_by_user_id TEXT');
  }
  if (!userColNames.has('is_super_admin')) {
    db.exec('ALTER TABLE users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColNames.has('failed_login_count')) {
    db.exec('ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColNames.has('locked_until')) {
    db.exec('ALTER TABLE users ADD COLUMN locked_until TEXT DEFAULT NULL');
  }
  if (!userColNames.has('last_login_at')) {
    db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT DEFAULT NULL');
  }
  if (!userColNames.has('last_login_ip')) {
    db.exec('ALTER TABLE users ADD COLUMN last_login_ip TEXT DEFAULT NULL');
  }
  if (!userColNames.has('last_login_ua')) {
    db.exec('ALTER TABLE users ADD COLUMN last_login_ua TEXT DEFAULT NULL');
  }
  if (!userColNames.has('mfa_enabled')) {
    db.exec('ALTER TABLE users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColNames.has('mfa_secret_enc')) {
    db.exec('ALTER TABLE users ADD COLUMN mfa_secret_enc TEXT DEFAULT NULL');
  }
  if (!userColNames.has('password_updated_at')) {
    db.exec('ALTER TABLE users ADD COLUMN password_updated_at TEXT DEFAULT NULL');
  }
  if (!userColNames.has('suspicious_flag')) {
    db.exec('ALTER TABLE users ADD COLUMN suspicious_flag INTEGER NOT NULL DEFAULT 0');
  }

  // Safely migrate users.role CHECK constraint to allow 'seller', 'manager', and 'employee' while preserving all rows
  const usersTableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  const usersSql = usersTableMeta?.sql || '';
  if (usersSql && (!usersSql.includes("'manager'") || !usersSql.includes("'employee'") || !usersSql.includes("'seller'") || !usersSql.includes("'technician'") || !usersSql.includes("'delivery_partner'") || !usersSql.includes("'support'"))) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          email TEXT UNIQUE,
          mobile TEXT UNIQUE,
          password_hash TEXT,
          google_sub TEXT UNIQUE,
          role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'worker', 'service_provider', 'technician', 'delivery_partner', 'seller', 'machine_owner', 'support', 'admin', 'manager', 'employee')),
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
          avatar_url TEXT DEFAULT '',
          preferred_language TEXT NOT NULL DEFAULT 'en',
          state TEXT DEFAULT '',
          district TEXT DEFAULT '',
          village TEXT DEFAULT '',
          pin_code TEXT DEFAULT '',
          address TEXT DEFAULT '',
          lat REAL,
          lng REAL,
          email_verified INTEGER NOT NULL DEFAULT 0,
          mobile_verified INTEGER NOT NULL DEFAULT 0,
          is_catalog_provider INTEGER NOT NULL DEFAULT 0,
          referral_code TEXT,
          referred_by_user_id TEXT,
          is_super_admin INTEGER NOT NULL DEFAULT 0,
          failed_login_count INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT DEFAULT NULL,
          last_login_at TEXT DEFAULT NULL,
          last_login_ip TEXT DEFAULT NULL,
          last_login_ua TEXT DEFAULT NULL,
          mfa_enabled INTEGER NOT NULL DEFAULT 0,
          mfa_secret_enc TEXT DEFAULT NULL,
          password_updated_at TEXT DEFAULT NULL,
          suspicious_flag INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        INSERT INTO users_new (
          id, full_name, email, mobile, password_hash, google_sub, role, status, avatar_url,
          preferred_language, state, district, village, pin_code, address, lat, lng,
          email_verified, mobile_verified, is_catalog_provider, referral_code, referred_by_user_id,
          is_super_admin, failed_login_count, locked_until, last_login_at, last_login_ip, last_login_ua,
          mfa_enabled, mfa_secret_enc, password_updated_at, suspicious_flag,
          created_at, updated_at
        )
        SELECT
          id, full_name, email, mobile, password_hash, google_sub, role, status, avatar_url,
          preferred_language, state, district, village, pin_code, address, lat, lng,
          email_verified, mobile_verified, is_catalog_provider, referral_code, referred_by_user_id,
          COALESCE(is_super_admin, 0), COALESCE(failed_login_count, 0), locked_until, last_login_at, last_login_ip, last_login_ua,
          COALESCE(mfa_enabled, 0), mfa_secret_enc, password_updated_at, COALESCE(suspicious_flag, 0),
          created_at, updated_at
        FROM users;

        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.exec('PRAGMA foreign_keys = ON;');
      throw err;
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code)');

  // Designate the earliest claimed admin as Super Admin if none exists yet
  const superAdminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_super_admin = 1").get() as { c: number }).c;
  if (superAdminCount === 0) {
    const firstAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1").get() as { id: string } | undefined;
    if (firstAdmin) {
      db.prepare('UPDATE users SET is_super_admin = 1 WHERE id = ?').run(firstAdmin.id);
    }
  }

  // Upgrade sessions table with device, IP, idle timeout, and session id metadata
  const sessionCols = db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
  const sessionColNames = new Set(sessionCols.map((c) => c.name));
  if (!sessionColNames.has('id')) {
    db.exec('ALTER TABLE sessions ADD COLUMN id TEXT');
  }
  if (!sessionColNames.has('ip_address')) {
    db.exec("ALTER TABLE sessions ADD COLUMN ip_address TEXT DEFAULT ''");
  }
  if (!sessionColNames.has('user_agent')) {
    db.exec("ALTER TABLE sessions ADD COLUMN user_agent TEXT DEFAULT ''");
  }
  if (!sessionColNames.has('last_seen_at')) {
    db.exec("ALTER TABLE sessions ADD COLUMN last_seen_at TEXT DEFAULT ''");
  }
  if (!sessionColNames.has('idle_expires_at')) {
    db.exec("ALTER TABLE sessions ADD COLUMN idle_expires_at TEXT DEFAULT ''");
  }
  if (!sessionColNames.has('mfa_verified')) {
    db.exec('ALTER TABLE sessions ADD COLUMN mfa_verified INTEGER NOT NULL DEFAULT 0');
  }
  const missingSessionIds = db.prepare("SELECT token_hash, created_at, expires_at FROM sessions WHERE id IS NULL OR id = ''").all() as Array<{
    token_hash: string;
    created_at: string;
    expires_at: string;
  }>;
  const updSession = db.prepare("UPDATE sessions SET id = ?, last_seen_at = COALESCE(NULLIF(last_seen_at, ''), ?), idle_expires_at = COALESCE(NULLIF(idle_expires_at, ''), ?) WHERE token_hash = ?");
  for (const s of missingSessionIds) {
    updSession.run(newId('ses'), s.created_at, s.expires_at, s.token_hash);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');

  // Upgrade payments table with channel, mode, transaction ID, failure info, webhook event, and refund tracking
  const paymentCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
  const paymentColNames = new Set(paymentCols.map((c) => c.name));
  const paymentMigrations: Array<[string, string]> = [
    ['payment_channel', "ALTER TABLE payments ADD COLUMN payment_channel TEXT NOT NULL DEFAULT 'razorpay'"],
    ['gateway_mode', "ALTER TABLE payments ADD COLUMN gateway_mode TEXT NOT NULL DEFAULT 'test'"],
    ['transaction_id', "ALTER TABLE payments ADD COLUMN transaction_id TEXT NOT NULL DEFAULT ''"],
    ['failure_code', "ALTER TABLE payments ADD COLUMN failure_code TEXT NOT NULL DEFAULT ''"],
    ['failure_reason', "ALTER TABLE payments ADD COLUMN failure_reason TEXT NOT NULL DEFAULT ''"],
    ['webhook_event', "ALTER TABLE payments ADD COLUMN webhook_event TEXT NOT NULL DEFAULT ''"],
    ['refund_status', "ALTER TABLE payments ADD COLUMN refund_status TEXT NOT NULL DEFAULT 'none'"],
    ['refund_id', "ALTER TABLE payments ADD COLUMN refund_id TEXT NOT NULL DEFAULT ''"],
    ['refund_amount', 'ALTER TABLE payments ADD COLUMN refund_amount REAL NOT NULL DEFAULT 0'],
    ['refund_reason', "ALTER TABLE payments ADD COLUMN refund_reason TEXT NOT NULL DEFAULT ''"],
    ['refund_updated_at', "ALTER TABLE payments ADD COLUMN refund_updated_at TEXT NOT NULL DEFAULT ''"],
    ['updated_at', "ALTER TABLE payments ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [colName, ddl] of paymentMigrations) {
    if (!paymentColNames.has(colName)) {
      db.exec(ddl);
    }
  }

  // Anti-fraud partial unique indexes on payments
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_gateway_oid ON payments(gateway_order_id) WHERE gateway_order_id != ''");
  } catch {
    // Existing legacy duplicate data, enforced at application layer
  }
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_gateway_pid ON payments(gateway_payment_id) WHERE gateway_payment_id != ''");
  } catch {
    // Existing legacy duplicate data, enforced at application layer
  }
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_verified_booking ON payments(booking_id) WHERE status = 'verified_paid'");
  } catch {
    // Enforced at application layer
  }
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_upi_ref ON payments(UPPER(upi_reference_id)) WHERE upi_reference_id != '' AND status IN ('upi_reference_submitted', 'verified_paid')");
  } catch {
    // Existing legacy duplicate data, enforced at application layer
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_bookings_slot_dup ON bookings(customer_id, provider_user_id, scheduled_date, scheduled_time)');

  const bookingCols = db.prepare('PRAGMA table_info(bookings)').all() as Array<{ name: string }>;
  const bookingColNames = new Set(bookingCols.map((c) => c.name));
  if (!bookingColNames.has('discount_amount')) {
    db.exec('ALTER TABLE bookings ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0');
  }
  if (!bookingColNames.has('referral_reward_id')) {
    db.exec('ALTER TABLE bookings ADD COLUMN referral_reward_id TEXT DEFAULT NULL');
  }
  if (!bookingColNames.has('pickup_drop_required')) {
    db.exec('ALTER TABLE bookings ADD COLUMN pickup_drop_required INTEGER NOT NULL DEFAULT 0');
  }
  if (!bookingColNames.has('video_url')) {
    db.exec("ALTER TABLE bookings ADD COLUMN video_url TEXT DEFAULT ''");
  }
  if (!bookingColNames.has('quoted_amount')) {
    db.exec('ALTER TABLE bookings ADD COLUMN quoted_amount REAL DEFAULT NULL');
  }
  if (!bookingColNames.has('quote_status')) {
    db.exec("ALTER TABLE bookings ADD COLUMN quote_status TEXT NOT NULL DEFAULT 'none'");
  }
  if (!bookingColNames.has('quote_notes')) {
    db.exec("ALTER TABLE bookings ADD COLUMN quote_notes TEXT DEFAULT ''");
  }
  if (!bookingColNames.has('coupon_code')) {
    db.exec("ALTER TABLE bookings ADD COLUMN coupon_code TEXT DEFAULT ''");
  }
  if (!bookingColNames.has('coupon_discount')) {
    db.exec('ALTER TABLE bookings ADD COLUMN coupon_discount REAL NOT NULL DEFAULT 0');
  }

  const otpCols = db.prepare('PRAGMA table_info(otp_tokens)').all() as Array<{ name: string }>;
  const otpColNames = new Set(otpCols.map((c) => c.name));
  if (!otpColNames.has('failed_attempts')) {
    db.exec('ALTER TABLE otp_tokens ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0');
  }

  const workerCols = db.prepare('PRAGMA table_info(worker_profiles)').all() as Array<{ name: string }>;
  const workerColNames = new Set(workerCols.map((c) => c.name));
  if (!workerColNames.has('worker_category')) {
    db.exec("ALTER TABLE worker_profiles ADD COLUMN worker_category TEXT NOT NULL DEFAULT 'Independent Professionals'");
  }

  // Safely migrate role_switch_requests.requested_role CHECK constraint to allow 'seller'
  const rreqMeta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'role_switch_requests'").get() as { sql?: string } | undefined;
  const rreqSql = rreqMeta?.sql || '';
  if (rreqSql && (!rreqSql.includes("'seller'") || !rreqSql.includes("'technician'") || !rreqSql.includes("'delivery_partner'"))) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE role_switch_requests_new (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          requested_role TEXT NOT NULL CHECK(requested_role IN ('worker','service_provider','technician','delivery_partner','seller','machine_owner')),
          details_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
          admin_notes TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO role_switch_requests_new (id, user_id, requested_role, details_json, status, admin_notes, created_at, updated_at)
        SELECT id, user_id, requested_role, details_json, status, admin_notes, created_at, updated_at FROM role_switch_requests;
        DROP TABLE role_switch_requests;
        ALTER TABLE role_switch_requests_new RENAME TO role_switch_requests;
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.exec('PRAGMA foreign_keys = ON;');
      throw err;
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Safely migrate staff_profiles.staff_role CHECK constraint to allow 'support'
  const spMeta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'staff_profiles'").get() as { sql?: string } | undefined;
  const spSql = spMeta?.sql || '';
  if (spSql && !spSql.includes("'support'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE staff_profiles_new (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE,
          staff_code TEXT NOT NULL UNIQUE,
          staff_role TEXT NOT NULL CHECK(staff_role IN ('manager', 'employee', 'support')),
          manager_user_id TEXT DEFAULT NULL,
          department TEXT NOT NULL DEFAULT 'Operations',
          designation TEXT NOT NULL DEFAULT '',
          bio TEXT DEFAULT '',
          permissions_json TEXT NOT NULL DEFAULT '[]',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_by TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (manager_user_id) REFERENCES users(id) ON DELETE SET NULL
        );
        INSERT INTO staff_profiles_new (id, user_id, staff_code, staff_role, manager_user_id, department, designation, bio, permissions_json, is_active, created_by, created_at, updated_at)
        SELECT id, user_id, staff_code, staff_role, manager_user_id, department, designation, bio, permissions_json, is_active, created_by, created_at, updated_at FROM staff_profiles;
        DROP TABLE staff_profiles;
        ALTER TABLE staff_profiles_new RENAME TO staff_profiles;
        CREATE INDEX IF NOT EXISTS idx_staff_profiles_manager ON staff_profiles(manager_user_id);
        CREATE INDEX IF NOT EXISTS idx_staff_profiles_role_active ON staff_profiles(staff_role, is_active);
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.exec('PRAGMA foreign_keys = ON;');
      throw err;
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Safely migrate uploaded_files.scope CHECK constraint to allow 'product' and 'resale'
  const ufMeta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'uploaded_files'").get() as { sql?: string } | undefined;
  const ufSql = ufMeta?.sql || '';
  if (ufSql && (!ufSql.includes("'product'") || !ufSql.includes("'resale'"))) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE uploaded_files_new (
          filename TEXT PRIMARY KEY,
          uploader_user_id TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT 'general' CHECK(scope IN ('general','kyc','booking','avatar','machine','product','resale')),
          mime_type TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (uploader_user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO uploaded_files_new (filename, uploader_user_id, scope, mime_type, created_at)
        SELECT filename, uploader_user_id, scope, mime_type, created_at FROM uploaded_files;
        DROP TABLE uploaded_files;
        ALTER TABLE uploaded_files_new RENAME TO uploaded_files;
        CREATE INDEX IF NOT EXISTS idx_uploaded_files_uploader ON uploaded_files(uploader_user_id);
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.exec('PRAGMA foreign_keys = ON;');
      throw err;
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Backfill unique referral codes for any existing real users without one
  const usersWithoutCode = db
    .prepare("SELECT id FROM users WHERE is_catalog_provider = 0 AND (referral_code IS NULL OR referral_code = '')")
    .all() as Array<{ id: string }>;
  const updateCode = db.prepare('UPDATE users SET referral_code = ? WHERE id = ?');
  for (const u of usersWithoutCode) {
    updateCode.run(generateUniqueReferralCode(), u.id);
  }

  // Shopping catalog & customer orders ("Order Anything")
  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_hi TEXT DEFAULT '',
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      price REAL NOT NULL,
      mrp REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT '1 unit',
      image_url TEXT DEFAULT '',
      stock_qty INTEGER NOT NULL DEFAULT 50,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shop_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      order_type TEXT NOT NULL DEFAULT 'catalog' CHECK(order_type IN ('catalog','custom')),
      items_json TEXT NOT NULL DEFAULT '[]',
      custom_item_title TEXT DEFAULT '',
      custom_item_details TEXT DEFAULT '',
      delivery_address TEXT NOT NULL,
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      contact_mobile TEXT DEFAULT '',
      delivery_fee REAL NOT NULL DEFAULT 30,
      subtotal_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cod' CHECK(payment_method IN ('cod','upi','razorpay')),
      payment_channel TEXT DEFAULT '',
      gateway_mode TEXT DEFAULT 'test',
      payment_status TEXT NOT NULL DEFAULT 'cod_pending' CHECK(payment_status IN ('awaiting_payment','cod_pending','verified_paid','failed','refund_requested','refunded')),
      gateway_order_id TEXT DEFAULT '',
      gateway_payment_id TEXT DEFAULT '',
      gateway_signature TEXT DEFAULT '',
      transaction_id TEXT DEFAULT '',
      receipt_number TEXT DEFAULT '',
      failure_reason TEXT DEFAULT '',
      order_status TEXT NOT NULL DEFAULT 'Placed' CHECK(order_status IN ('Placed','Confirmed','Packed','Out for Delivery','Delivered','Cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_shop_orders_customer ON shop_orders(customer_id, created_at);
  `);
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_orders_gateway_oid ON shop_orders(gateway_order_id) WHERE gateway_order_id != ''");
  } catch {
    // Enforced at application layer
  }
  try {
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_orders_gateway_pid ON shop_orders(gateway_payment_id) WHERE gateway_payment_id != ''");
  } catch {
    // Enforced at application layer
  }

  const prodCols = db.prepare('PRAGMA table_info(shop_products)').all() as Array<{ name: string }>;
  const prodColNames = new Set(prodCols.map((c) => c.name));
  if (!prodColNames.has('seller_id')) {
    db.exec('ALTER TABLE shop_products ADD COLUMN seller_id TEXT DEFAULT NULL');
  }
  if (!prodColNames.has('seller_name')) {
    db.exec("ALTER TABLE shop_products ADD COLUMN seller_name TEXT DEFAULT ''");
  }

  const orderCols = db.prepare('PRAGMA table_info(shop_orders)').all() as Array<{ name: string }>;
  const orderColNames = new Set(orderCols.map((c) => c.name));
  if (!orderColNames.has('seller_id')) {
    db.exec('ALTER TABLE shop_orders ADD COLUMN seller_id TEXT DEFAULT NULL');
  }
  if (!orderColNames.has('coupon_code')) {
    db.exec("ALTER TABLE shop_orders ADD COLUMN coupon_code TEXT DEFAULT ''");
  }
  if (!orderColNames.has('coupon_discount')) {
    db.exec('ALTER TABLE shop_orders ADD COLUMN coupon_discount REAL NOT NULL DEFAULT 0');
  }

  const sellerCols = db.prepare('PRAGMA table_info(seller_profiles)').all() as Array<{ name: string }>;
  const sellerColNames = new Set(sellerCols.map((c) => c.name));
  if (!sellerColNames.has('shop_image_url')) {
    db.exec("ALTER TABLE seller_profiles ADD COLUMN shop_image_url TEXT DEFAULT ''");
  }

  // Add Razorpay & payment tracking columns to rides table
  const rideCols = db.prepare('PRAGMA table_info(rides)').all() as Array<{ name: string }>;
  const rideColNames = new Set(rideCols.map((c) => c.name));
  const rideMigrations: Array<[string, string]> = [
    ['gateway_order_id', "ALTER TABLE rides ADD COLUMN gateway_order_id TEXT DEFAULT ''"],
    ['gateway_payment_id', "ALTER TABLE rides ADD COLUMN gateway_payment_id TEXT DEFAULT ''"],
    ['gateway_signature', "ALTER TABLE rides ADD COLUMN gateway_signature TEXT DEFAULT ''"],
    ['gateway_mode', "ALTER TABLE rides ADD COLUMN gateway_mode TEXT DEFAULT 'test'"],
    ['payment_channel', "ALTER TABLE rides ADD COLUMN payment_channel TEXT DEFAULT ''"],
    ['receipt_number', "ALTER TABLE rides ADD COLUMN receipt_number TEXT DEFAULT ''"],
    ['transaction_id', "ALTER TABLE rides ADD COLUMN transaction_id TEXT DEFAULT ''"],
    ['failure_reason', "ALTER TABLE rides ADD COLUMN failure_reason TEXT DEFAULT ''"],
  ];
  for (const [colName, ddl] of rideMigrations) {
    if (!rideColNames.has(colName)) {
      db.exec(ddl);
    }
  }

  // Additive Next-Gen Super-App tables (zero loss for existing tables)
  db.exec(`
    CREATE TABLE IF NOT EXISTS resale_listings (
      id TEXT PRIMARY KEY,
      seller_user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      condition TEXT NOT NULL DEFAULT 'Good' CHECK(condition IN ('Like New','Good','Fair','For Parts')),
      price REAL NOT NULL,
      negotiable INTEGER NOT NULL DEFAULT 1,
      description TEXT DEFAULT '',
      photos_json TEXT NOT NULL DEFAULT '[]',
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      village TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      is_verified INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reserved','sold','removed')),
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (seller_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_resale_listings_status ON resale_listings(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS resale_offers (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL,
      buyer_user_id TEXT NOT NULL,
      offer_price REAL NOT NULL,
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','countered')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (listing_id) REFERENCES resale_listings(id) ON DELETE CASCADE,
      FOREIGN KEY (buyer_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS resale_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL UNIQUE,
      listing_id TEXT NOT NULL,
      buyer_user_id TEXT NOT NULL,
      seller_user_id TEXT NOT NULL,
      agreed_price REAL NOT NULL,
      delivery_fee REAL NOT NULL DEFAULT 40,
      total_amount REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      contact_mobile TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cod' CHECK(payment_method IN ('cod','upi','razorpay')),
      payment_status TEXT NOT NULL DEFAULT 'cod_pending',
      gateway_order_id TEXT DEFAULT '',
      gateway_payment_id TEXT DEFAULT '',
      gateway_signature TEXT DEFAULT '',
      receipt_number TEXT DEFAULT '',
      failure_reason TEXT DEFAULT '',
      order_status TEXT NOT NULL DEFAULT 'Placed' CHECK(order_status IN ('Placed','Confirmed','Picked Up','Delivered','Cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (listing_id) REFERENCES resale_listings(id) ON DELETE CASCADE,
      FOREIGN KEY (buyer_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (seller_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT PRIMARY KEY,
      tracking_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      partner_user_id TEXT DEFAULT NULL,
      shop_order_id TEXT DEFAULT NULL,
      parcel_title TEXT NOT NULL,
      parcel_category TEXT NOT NULL DEFAULT 'Documents & Packages',
      weight_kg REAL NOT NULL DEFAULT 1,
      pickup_address TEXT NOT NULL,
      drop_address TEXT NOT NULL,
      pickup_lat REAL,
      pickup_lng REAL,
      drop_lat REAL,
      drop_lng REAL,
      distance_km REAL NOT NULL DEFAULT 4,
      fee REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash' CHECK(payment_method IN ('cash','upi','razorpay')),
      payment_status TEXT NOT NULL DEFAULT 'pending',
      gateway_order_id TEXT DEFAULT '',
      gateway_payment_id TEXT DEFAULT '',
      gateway_signature TEXT DEFAULT '',
      receipt_number TEXT DEFAULT '',
      delivery_otp TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested','Assigned','Picked Up','In Transit','Delivered','Cancelled')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (partner_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_deliveries_customer ON deliveries(customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS open_requests (
      id TEXT PRIMARY KEY,
      request_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      budget_min REAL NOT NULL DEFAULT 200,
      budget_max REAL NOT NULL DEFAULT 2000,
      preferred_date TEXT DEFAULT '',
      address TEXT NOT NULL,
      state TEXT DEFAULT '',
      district TEXT DEFAULT '',
      pin_code TEXT DEFAULT '',
      photos_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','awarded','completed','cancelled')),
      awarded_bid_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS open_request_bids (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      bidder_user_id TEXT NOT NULL,
      bidder_role TEXT NOT NULL,
      bidder_name TEXT NOT NULL,
      amount REAL NOT NULL,
      estimated_time TEXT NOT NULL,
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES open_requests(id) ON DELETE CASCADE,
      FOREIGN KEY (bidder_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS smart_quotes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      labor_cost REAL NOT NULL DEFAULT 0,
      parts_cost REAL NOT NULL DEFAULT 0,
      total_estimate REAL NOT NULL DEFAULT 0,
      ai_summary TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'rule',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS price_watches (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK(target_type IN ('shop_product','service','resale')),
      target_id TEXT NOT NULL,
      item_title TEXT NOT NULL,
      current_price REAL NOT NULL,
      target_price REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'watching' CHECK(status IN ('watching','triggered','paused')),
      last_checked_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS family_groups (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL UNIQUE,
      family_name TEXT NOT NULL,
      shared_budget REAL NOT NULL DEFAULT 5000,
      wallet_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS family_members (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      member_user_id TEXT DEFAULT NULL,
      member_name TEXT NOT NULL,
      member_mobile TEXT NOT NULL,
      relationship TEXT NOT NULL DEFAULT 'Family',
      can_order INTEGER NOT NULL DEFAULT 1,
      spending_limit REAL NOT NULL DEFAULT 1500,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (group_id) REFERENCES family_groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reward_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      points INTEGER NOT NULL,
      txn_type TEXT NOT NULL CHECK(txn_type IN ('earn','redeem','bonus')),
      title TEXT NOT NULL,
      reference_id TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT NULL,
      mode TEXT NOT NULL DEFAULT 'chat' CHECK(mode IN ('chat','photo_diagnosis','smart_quote')),
      prompt TEXT NOT NULL,
      response_text TEXT NOT NULL,
      structured_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      event_key TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'razorpay',
      event_name TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS partner_payouts (
      id TEXT PRIMARY KEY,
      partner_user_id TEXT NOT NULL,
      partner_role TEXT NOT NULL,
      amount REAL NOT NULL,
      payout_method TEXT NOT NULL DEFAULT 'upi' CHECK(payout_method IN ('upi','bank')),
      payout_destination TEXT NOT NULL,
      account_holder_name TEXT DEFAULT '',
      ifsc_code TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','paid','rejected')),
      utr_number TEXT DEFAULT '',
      admin_notes TEXT DEFAULT '',
      processed_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (partner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_partner_payouts_user ON partner_payouts(partner_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_partner_payouts_status ON partner_payouts(status, created_at DESC);
  `);

  const ensureColumns = (table: string, cols: Array<[string, string]>) => {
    const existing = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
    );
    for (const [col, ddl] of cols) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
      }
    }
  };

  ensureColumns('worker_profiles', [
    ['vehicle_type', "TEXT DEFAULT ''"],
    ['vehicle_number', "TEXT DEFAULT ''"],
    ['payout_upi', "TEXT DEFAULT ''"],
    ['emergency_ready', 'INTEGER NOT NULL DEFAULT 0'],
  ]);
  ensureColumns('seller_profiles', [
    ['payout_upi', "TEXT DEFAULT ''"],
  ]);
  ensureColumns('machine_owners', [
    ['payout_upi', "TEXT DEFAULT ''"],
  ]);
  ensureColumns('shop_orders', [
    ['return_status', "TEXT NOT NULL DEFAULT 'none'"],
    ['return_reason', "TEXT DEFAULT ''"],
    ['cancelled_at', "TEXT DEFAULT ''"],
  ]);
  ensureColumns('bookings', [
    ['urgency', "TEXT NOT NULL DEFAULT 'standard'"],
    ['emergency_vehicle', "TEXT DEFAULT ''"],
    ['emergency_issue', "TEXT DEFAULT ''"],
    ['eta_minutes', 'INTEGER DEFAULT NULL'],
  ]);
  ensureColumns('rides', [
    ['rating', 'INTEGER DEFAULT NULL'],
    ['review_comment', "TEXT DEFAULT ''"],
    ['current_lat', 'REAL DEFAULT NULL'],
    ['current_lng', 'REAL DEFAULT NULL'],
  ]);
  ensureColumns('deliveries', [
    ['recipient_mobile', "TEXT DEFAULT ''"],
    ['eta_minutes', 'INTEGER DEFAULT 25'],
    ['rating', 'INTEGER DEFAULT NULL'],
    ['review_comment', "TEXT DEFAULT ''"],
    ['upi_reference_id', "TEXT DEFAULT ''"],
    ['gateway_mode', "TEXT DEFAULT 'test'"],
    ['payment_channel', "TEXT DEFAULT 'cash'"],
    ['transaction_id', "TEXT DEFAULT ''"],
    ['failure_reason', "TEXT DEFAULT ''"],
    ['current_lat', 'REAL DEFAULT NULL'],
    ['current_lng', 'REAL DEFAULT NULL'],
  ]);
}

export function verifyDatabaseIntegrityOnStartup(): { ok: boolean; tableCount: number; foreignKeyViolations: number; detail: string } {
  const integrityRow = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
  const ok = integrityRow?.integrity_check === 'ok';
  const fkRows = db.prepare('PRAGMA foreign_key_check').all() as Array<unknown>;
  const tableRows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  if (!ok) {
    throw new Error(`SQLite integrity_check failed: ${integrityRow?.integrity_check || 'unknown'}`);
  }
  return {
    ok,
    tableCount: tableRows.length,
    foreignKeyViolations: fkRows.length,
    detail: ok ? 'ok' : String(integrityRow?.integrity_check || 'error'),
  };
}

export function generateUniqueReferralCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const checkStmt = db.prepare('SELECT id FROM users WHERE referral_code = ?');
  for (let attempt = 0; attempt < 15; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    const candidate = `AISM${suffix}`;
    if (!checkStmt.get(candidate)) {
      return candidate;
    }
  }
  return `AISM${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateUniqueStaffCode(prefix: 'EMP' | 'MGR' | 'SUP'): string {
  const checkStmt = db.prepare('SELECT id FROM staff_profiles WHERE UPPER(staff_code) = ?');
  const staffRoleTarget = prefix === 'MGR' ? 'manager' : prefix === 'SUP' ? 'support' : 'employee';
  const existingRows = db
    .prepare('SELECT staff_code FROM staff_profiles WHERE staff_role = ?')
    .all(staffRoleTarget) as Array<{ staff_code: string }>;
  let maxNum = 1000;
  for (const row of existingRows) {
    const m = row.staff_code.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  for (let i = 1; i <= 50; i++) {
    const candidate = `${prefix}-${maxNum + i}`;
    if (!checkStmt.get(candidate)) return candidate;
  }
  return `${prefix}-${crypto.randomInt(10000, 99999)}`;
}

function seedMarketplaceData(): void {
  const now = new Date().toISOString();

  // Default platform settings
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)
  `);
  insertSetting.run('commission_rate_pct', '10', now);
  insertSetting.run('support_phone', '+91-1800-120-4590', now);
  insertSetting.run('support_email', 'support@allinoneservicemarketplace.in', now);
  insertSetting.run('upi_merchant_vpa', 'marketplace@upi', now);
  insertSetting.run('upi_merchant_name', 'BIR', now);
  insertSetting.run('cancellation_free_window_hours', '4', now);
  insertSetting.run('referral_discount_amount', '100', now);
  insertSetting.run('referral_max_discount_pct', '50', now);
  db.prepare("UPDATE platform_settings SET value = 'BIR' WHERE key = 'upi_merchant_name' AND value = 'All-In-One Service Marketplace'").run();

  // Check if categories already seeded
  const catCount = db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number };
  if (catCount.c === 0) {
    const categoriesData: Array<{
      id: string;
      group_name: string;
      name: string;
      slug: string;
      description: string;
      icon_name: string;
      image_url: string;
      min: number;
      max: number;
      unit: string;
      popular: number;
    }> = [
      // HOME AND CONSTRUCTION
      { id: 'cat_hc_house', group_name: 'HOME AND CONSTRUCTION', name: 'House Construction', slug: 'house-construction', description: 'Turnkey residential & rural home building', icon_name: 'Home', image_url: '/src/assets/images/cat_home_construction_1795840803463.jpg', min: 1500, max: 3500, unit: 'per day team', popular: 1 },
      { id: 'cat_hc_mason', group_name: 'HOME AND CONSTRUCTION', name: 'Masons', slug: 'masons', description: 'Brickwork, plastering, foundation & concrete work', icon_name: 'Hammer', image_url: '/src/assets/images/cat_home_construction_1795840803463.jpg', min: 700, max: 1200, unit: 'per day', popular: 1 },
      { id: 'cat_hc_labour', group_name: 'HOME AND CONSTRUCTION', name: 'Labour Workers', slug: 'labour-workers', description: 'Skilled & helper construction site labour', icon_name: 'HardHat', image_url: '', min: 450, max: 750, unit: 'per day', popular: 0 },
      { id: 'cat_hc_contractor', group_name: 'HOME AND CONSTRUCTION', name: 'Contractors', slug: 'contractors', description: 'Civil & renovation project contractors', icon_name: 'ClipboardCheck', image_url: '', min: 2000, max: 15000, unit: 'per project phase', popular: 0 },
      { id: 'cat_hc_painter', group_name: 'HOME AND CONSTRUCTION', name: 'Painters', slug: 'painters', description: 'Interior, exterior, putty & waterproofing paint', icon_name: 'Paintbrush', image_url: '', min: 600, max: 1100, unit: 'per day', popular: 0 },
      { id: 'cat_hc_tile', group_name: 'HOME AND CONSTRUCTION', name: 'Tile Workers', slug: 'tile-workers', description: 'Flooring, marble, granite & wall tiling', icon_name: 'Grid2x2', image_url: '', min: 750, max: 1400, unit: 'per day', popular: 0 },
      { id: 'cat_hc_roof', group_name: 'HOME AND CONSTRUCTION', name: 'Roof Workers', slug: 'roof-workers', description: 'RCC slab, tin shed & roof waterproofing', icon_name: 'Warehouse', image_url: '', min: 800, max: 1600, unit: 'per day', popular: 0 },
      { id: 'cat_hc_carpenter', group_name: 'HOME AND CONSTRUCTION', name: 'Carpenters', slug: 'carpenters', description: 'Doors, windows, modular furniture & repairs', icon_name: 'Axe', image_url: '', min: 650, max: 1200, unit: 'per day', popular: 1 },
      { id: 'cat_hc_plumber', group_name: 'HOME AND CONSTRUCTION', name: 'Plumbers', slug: 'plumbers', description: 'Pipe fitting, borewell lines, taps & tank work', icon_name: 'Droplets', image_url: '', min: 350, max: 900, unit: 'per visit', popular: 1 },
      { id: 'cat_hc_electrician', group_name: 'HOME AND CONSTRUCTION', name: 'Electricians', slug: 'electricians', description: 'House wiring, MCB panels, inverter & motor setup', icon_name: 'Zap', image_url: '/src/assets/images/cat_home_construction_1795840803463.jpg', min: 300, max: 950, unit: 'per visit', popular: 1 },
      { id: 'cat_hc_welder', group_name: 'HOME AND CONSTRUCTION', name: 'Welders', slug: 'welders', description: 'Gate fabrication, grills, sheds & iron repair', icon_name: 'Flame', image_url: '', min: 600, max: 1300, unit: 'per day', popular: 0 },
      { id: 'cat_hc_pop', group_name: 'HOME AND CONSTRUCTION', name: 'POP Workers', slug: 'pop-workers', description: 'False ceiling, gypsum & wall POP finishing', icon_name: 'Layers', image_url: '', min: 700, max: 1400, unit: 'per day', popular: 0 },
      { id: 'cat_hc_interior', group_name: 'HOME AND CONSTRUCTION', name: 'Interior Designers', slug: 'interior-designers', description: 'Home & shop layout, lighting & decor planning', icon_name: 'Compass', image_url: '', min: 1500, max: 8000, unit: 'per consultation', popular: 0 },

      // REPAIR SERVICES
      { id: 'cat_rep_ac', group_name: 'REPAIR SERVICES', name: 'AC Repair', slug: 'ac-repair', description: 'Split & window AC servicing, gas refill & install', icon_name: 'Wind', image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg', min: 400, max: 1800, unit: 'per service', popular: 1 },
      { id: 'cat_rep_fridge', group_name: 'REPAIR SERVICES', name: 'Refrigerator Repair', slug: 'refrigerator-repair', description: 'Single & double door fridge cooling & compressor fix', icon_name: 'ThermometerSnowflake', image_url: '', min: 350, max: 1400, unit: 'per visit', popular: 0 },
      { id: 'cat_rep_washer', group_name: 'REPAIR SERVICES', name: 'Washing Machine Repair', slug: 'washing-machine-repair', description: 'Top & front load drum, drain & PCB repair', icon_name: 'RotateCw', image_url: '', min: 350, max: 1200, unit: 'per visit', popular: 0 },
      { id: 'cat_rep_tv', group_name: 'REPAIR SERVICES', name: 'TV Repair', slug: 'tv-repair', description: 'LED, Smart TV display, power board & wall mount', icon_name: 'Tv', image_url: '', min: 350, max: 1600, unit: 'per visit', popular: 0 },
      { id: 'cat_rep_mobile', group_name: 'REPAIR SERVICES', name: 'Mobile Repair', slug: 'mobile-repair', description: 'Screen, battery, charging port & software repair', icon_name: 'Smartphone', image_url: '', min: 250, max: 1500, unit: 'per repair', popular: 0 },
      { id: 'cat_rep_computer', group_name: 'REPAIR SERVICES', name: 'Computer Repair', slug: 'computer-repair', description: 'Laptop, desktop, SSD upgrade & printer setup', icon_name: 'Laptop', image_url: '', min: 400, max: 1800, unit: 'per visit', popular: 0 },
      { id: 'cat_rep_elec', group_name: 'REPAIR SERVICES', name: 'Electrical Repair', slug: 'electrical-repair', description: 'Fault finding, starter, pump & stabilizer repair', icon_name: 'PlugZap', image_url: '', min: 250, max: 800, unit: 'per visit', popular: 1 },
      { id: 'cat_rep_plumb', group_name: 'REPAIR SERVICES', name: 'Plumbing Repair', slug: 'plumbing-repair', description: 'Leakage fix, blockage clearing & motor valve repair', icon_name: 'Wrench', image_url: '', min: 250, max: 750, unit: 'per visit', popular: 0 },
      { id: 'cat_rep_vehicle', group_name: 'REPAIR SERVICES', name: 'Vehicle Repair', slug: 'vehicle-repair', description: 'Two-wheeler, car & tractor mechanic breakdown help', icon_name: 'CarFront', image_url: '', min: 350, max: 1500, unit: 'per visit', popular: 1 },

      // AGRICULTURE SERVICES
      { id: 'cat_ag_wheat', group_name: 'AGRICULTURE SERVICES', name: 'Wheat Harvesting', slug: 'wheat-harvesting', description: 'Mechanized & manual wheat crop harvesting', icon_name: 'Wheat', image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg', min: 1400, max: 2400, unit: 'per acre', popular: 1 },
      { id: 'cat_ag_paddy', group_name: 'AGRICULTURE SERVICES', name: 'Paddy Harvesting', slug: 'paddy-harvesting', description: 'Chain harvester & paddy reaping teams', icon_name: 'Sprout', image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg', min: 1600, max: 2800, unit: 'per acre', popular: 1 },
      { id: 'cat_ag_tractor', group_name: 'AGRICULTURE SERVICES', name: 'Tractor Services', slug: 'tractor-services', description: 'Ploughing, trolley transport & field preparation', icon_name: 'Tractor', image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg', min: 700, max: 1200, unit: 'per hour', popular: 1 },
      { id: 'cat_ag_rotavator', group_name: 'AGRICULTURE SERVICES', name: 'Rotavator', slug: 'rotavator', description: 'Deep rotary soil tilling & residue mixing', icon_name: 'Cog', image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg', min: 900, max: 1400, unit: 'per acre', popular: 1 },
      { id: 'cat_ag_cultivator', group_name: 'AGRICULTURE SERVICES', name: 'Cultivator', slug: 'cultivator', description: '9-tyne / 11-tyne field harrowing & weeding', icon_name: 'SlidersHorizontal', image_url: '', min: 650, max: 1000, unit: 'per acre', popular: 0 },
      { id: 'cat_ag_seeddrill', group_name: 'AGRICULTURE SERVICES', name: 'Seed Drilling Machine', slug: 'seed-drilling-machine', description: 'Zero-till & multi-crop precision seed sowing', icon_name: 'Grid', image_url: '', min: 800, max: 1300, unit: 'per acre', popular: 0 },
      { id: 'cat_ag_thresher', group_name: 'AGRICULTURE SERVICES', name: 'Thresher', slug: 'thresher', description: 'High-output multi-crop grain threshing', icon_name: 'Settings', image_url: '', min: 900, max: 1600, unit: 'per hour', popular: 0 },
      { id: 'cat_ag_combine', group_name: 'AGRICULTURE SERVICES', name: 'Combine Harvester', slug: 'combine-harvester', description: 'Full combine cutting, threshing & grain unloading', icon_name: 'Truck', image_url: '', min: 1800, max: 2600, unit: 'per acre', popular: 1 },
      { id: 'cat_ag_spray', group_name: 'AGRICULTURE SERVICES', name: 'Spraying Machine', slug: 'spraying-machine', description: 'Boom sprayer & orchard pesticide/nutrient spray', icon_name: 'CloudRain', image_url: '', min: 350, max: 700, unit: 'per acre', popular: 0 },
      { id: 'cat_ag_irrigation', group_name: 'AGRICULTURE SERVICES', name: 'Irrigation Services', slug: 'irrigation-services', description: 'Drip line setup, sprinkler & water pump service', icon_name: 'Waves', image_url: '', min: 500, max: 1500, unit: 'per day', popular: 0 },
      { id: 'cat_ag_labour', group_name: 'AGRICULTURE SERVICES', name: 'Agricultural Labourers', slug: 'agricultural-labourers', description: 'Sowing, weeding, transplanting & loading crews', icon_name: 'Users', image_url: '', min: 400, max: 650, unit: 'per worker/day', popular: 0 },
      { id: 'cat_ag_clean', group_name: 'AGRICULTURE SERVICES', name: 'Farm Cleaning', slug: 'farm-cleaning', description: 'Weed clearing, bund repair & land levelling prep', icon_name: 'Leaf', image_url: '', min: 500, max: 1400, unit: 'per day', popular: 0 },

      // OTHER SERVICES
      { id: 'cat_oth_cleaning', group_name: 'OTHER SERVICES', name: 'Cleaning', slug: 'cleaning', description: 'Deep home, water tank, shop & office cleaning', icon_name: 'Sparkles', image_url: '', min: 499, max: 2499, unit: 'per job', popular: 1 },
      { id: 'cat_oth_shifting', group_name: 'OTHER SERVICES', name: 'House Shifting', slug: 'house-shifting', description: 'Packing, loading & local transport helpers', icon_name: 'PackageCheck', image_url: '', min: 1500, max: 6500, unit: 'per move', popular: 0 },
      { id: 'cat_oth_delivery', group_name: 'OTHER SERVICES', name: 'Delivery', slug: 'delivery', description: 'Local tempo, pickup & farm-to-mandi goods transport', icon_name: 'Package', image_url: '', min: 300, max: 1800, unit: 'per trip', popular: 0 },
      { id: 'cat_oth_garden', group_name: 'OTHER SERVICES', name: 'Gardening', slug: 'gardening', description: 'Lawn trimming, tree pruning & kitchen garden care', icon_name: 'Flower2', image_url: '', min: 400, max: 900, unit: 'per visit', popular: 0 },
      { id: 'cat_oth_security', group_name: 'OTHER SERVICES', name: 'Security Guards', slug: 'security-guards', description: 'Day & night site, godown & residential guards', icon_name: 'ShieldCheck', image_url: '', min: 600, max: 1000, unit: 'per shift', popular: 0 },
      { id: 'cat_oth_driver', group_name: 'OTHER SERVICES', name: 'Drivers', slug: 'drivers', description: 'Car, tractor, commercial pickup & outstation drivers', icon_name: 'Navigation', image_url: '', min: 600, max: 1200, unit: 'per day', popular: 0 },
      { id: 'cat_oth_catering', group_name: 'OTHER SERVICES', name: 'Catering', slug: 'catering', description: 'Family functions, halwai & village feast catering', icon_name: 'Utensils', image_url: '', min: 2500, max: 15000, unit: 'per event', popular: 0 },
      { id: 'cat_oth_tent', group_name: 'OTHER SERVICES', name: 'Tent Services', slug: 'tent-services', description: 'Pandal, chairs, lighting & stage setup', icon_name: 'Tent', image_url: '', min: 3000, max: 20000, unit: 'per event', popular: 0 },
      { id: 'cat_oth_event', group_name: 'OTHER SERVICES', name: 'Event Workers', slug: 'event-workers', description: 'Serving, setup, decoration & cleanup helpers', icon_name: 'CalendarCheck', image_url: '', min: 500, max: 900, unit: 'per worker/day', popular: 0 },
      { id: 'cat_oth_daily', group_name: 'OTHER SERVICES', name: 'Daily Wage Labourers', slug: 'daily-wage-labourers', description: 'General loading, digging & helper assistance', icon_name: 'UserCheck', image_url: '', min: 450, max: 700, unit: 'per day', popular: 0 }
    ];

    const insertCat = db.prepare(`
      INSERT INTO categories (id, group_name, name, slug, description, icon_name, image_url, sort_order, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const insertSvc = db.prepare(`
      INSERT INTO services (id, category_id, name, description, unit_label, base_price_min, base_price_max, estimated_duration, image_url, is_popular, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    categoriesData.forEach((c, idx) => {
      insertCat.run(c.id, c.group_name, c.name, c.slug, c.description, c.icon_name, c.image_url, idx + 1, now);
      insertSvc.run(
        `svc_${c.slug}`,
        c.id,
        c.name,
        c.description,
        c.unit,
        c.min,
        c.max,
        '2–8 hours',
        c.image_url,
        c.popular,
        now
      );
    });
  }

  // Idempotently ensure all 21 Module 1 marketplace & doorstep repair categories exist on existing and new DBs
  const extraModule1Categories = [
    { id: 'cat_bir_mobile_elec', group_name: 'SHOPPING & ELECTRONICS', name: 'Mobile and Electronics', slug: 'mobile-electronics', description: 'Smartphones, chargers, accessories, gadgets & setup help', icon_name: 'Smartphone', image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg', min: 199, max: 1999, unit: 'per item/visit', popular: 1 },
    { id: 'cat_bir_laptop_comp', group_name: 'REPAIR SERVICES', name: 'Laptop and Computer Repair', slug: 'laptop-computer-repair', description: 'OS install, SSD/RAM upgrade, hinge & screen repair', icon_name: 'Laptop', image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg', min: 399, max: 1800, unit: 'per visit', popular: 1 },
    { id: 'cat_bir_tv_appliance', group_name: 'REPAIR SERVICES', name: 'TV and Appliance Repair', slug: 'tv-appliance-repair', description: 'Smart TV, microwave, geyser, mixer & RO purifier repair', icon_name: 'Tv', image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg', min: 349, max: 1500, unit: 'per visit', popular: 1 },
    { id: 'cat_bir_ac_fridge', group_name: 'REPAIR SERVICES', name: 'AC and Refrigerator Repair', slug: 'ac-refrigerator-repair', description: 'AC jet servicing, gas refill & refrigerator cooling fix', icon_name: 'Wind', image_url: '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg', min: 399, max: 1900, unit: 'per service', popular: 1 },
    { id: 'cat_bir_home_maint', group_name: 'HOME AND CONSTRUCTION', name: 'Home Maintenance', slug: 'home-maintenance', description: 'Door locks, waterproofing, false ceiling & general handyman', icon_name: 'Home', image_url: '/src/assets/images/hero_home_services_1796036031880.jpg', min: 299, max: 1200, unit: 'per visit', popular: 1 },
    { id: 'cat_bir_bike_car', group_name: 'REPAIR SERVICES', name: 'Bike and Car Repair', slug: 'bike-car-repair', description: 'Doorstep two-wheeler & car servicing, battery & puncture help', icon_name: 'CarFront', image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg', min: 299, max: 1600, unit: 'per service', popular: 1 },
    { id: 'cat_bir_vehicle_svc', group_name: 'TRANSPORT & VEHICLES', name: 'Vehicle Services', slug: 'vehicle-services', description: 'Car wash, detailing, towing, battery jumpstart & drivers', icon_name: 'Navigation', image_url: '/src/assets/images/cat_machinery_jcb_1795840804918.jpg', min: 250, max: 1500, unit: 'per service', popular: 0 },
    { id: 'cat_bir_grocery', group_name: 'DAILY NEEDS & SHOPPING', name: 'Grocery and Daily Needs', slug: 'grocery-daily-needs', description: 'Kirana ration, atta, oil, vegetables & dairy doorstep delivery', icon_name: 'Package', image_url: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', min: 99, max: 1500, unit: 'per order', popular: 1 },
    { id: 'cat_bir_food_tiffin', group_name: 'DAILY NEEDS & SHOPPING', name: 'Food and Tiffin', slug: 'food-tiffin', description: 'Fresh homestyle meals, daily lunch tiffins & local kitchens', icon_name: 'Utensils', image_url: '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg', min: 120, max: 450, unit: 'per meal', popular: 1 },
    { id: 'cat_bir_fashion', group_name: 'DAILY NEEDS & SHOPPING', name: 'Fashion and Shopping', slug: 'fashion-shopping', description: 'Clothing, footwear, local boutique & household shopping', icon_name: 'Sparkles', image_url: '/src/assets/images/fashion_apparel_footwear_1796038760400.jpg', min: 299, max: 2500, unit: 'per item', popular: 1 },
    { id: 'cat_bir_beauty', group_name: 'LIFESTYLE & PERSONAL', name: 'Beauty and Salon', slug: 'beauty-salon', description: 'Home haircut, grooming, bridal mehndi & parlour professionals', icon_name: 'Sparkles', image_url: '/src/assets/images/hero_home_services_1796036031880.jpg', min: 249, max: 2500, unit: 'per session', popular: 1 },
    { id: 'cat_bir_education', group_name: 'EDUCATION & PRO SERVICES', name: 'Education and Tutors', slug: 'education-tutors', description: 'Home tuition, maths/science coaching, computer & skill classes', icon_name: 'Compass', image_url: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', min: 400, max: 3000, unit: 'per week/session', popular: 0 },
    { id: 'cat_bir_professional', group_name: 'EDUCATION & PRO SERVICES', name: 'Professional Services', slug: 'professional-services', description: 'Documentation, CSC help, photography, GST & legal assistance', icon_name: 'ClipboardCheck', image_url: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', min: 300, max: 2500, unit: 'per service', popular: 0 },
    { id: 'cat_bir_transport', group_name: 'TRANSPORT & VEHICLES', name: 'Transport and Delivery', slug: 'transport-delivery', description: 'Mini tempo, goods shifting, parcel pickup & drop service', icon_name: 'Truck', image_url: '/src/assets/images/cat_machinery_jcb_1795840804918.jpg', min: 199, max: 2500, unit: 'per trip', popular: 1 },
    { id: 'cat_bir_other_local', group_name: 'OTHER SERVICES', name: 'Other Local Services', slug: 'other-local-services', description: 'Verified local helpers, custom errands & community assistance', icon_name: 'Users', image_url: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', min: 200, max: 1500, unit: 'per job', popular: 0 },
  ];

  const insertExtraCat = db.prepare(`
    INSERT OR IGNORE INTO categories (id, group_name, name, slug, description, icon_name, image_url, sort_order, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  const insertExtraSvc = db.prepare(`
    INSERT OR IGNORE INTO services (id, category_id, name, description, unit_label, base_price_min, base_price_max, estimated_duration, image_url, is_popular, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  extraModule1Categories.forEach((c, idx) => {
    insertExtraCat.run(c.id, c.group_name, c.name, c.slug, c.description, c.icon_name, c.image_url, 100 + idx, now);
    insertExtraSvc.run(`svc_${c.slug}`, c.id, c.name, c.description, c.unit, c.min, c.max, '1–4 hours', c.image_url, c.popular, now);
  });

  // Seed verified regional worker & machine owner catalog listings (NOT bookings or payments)
  const workerCount = db.prepare('SELECT COUNT(*) as c FROM worker_profiles').get() as { c: number };
  if (workerCount.c === 0) {
    const seedProviders = [
      {
        userId: 'prov_user_ramesh',
        name: 'Ramesh Vishwakarma',
        role: 'worker',
        state: 'Maharashtra',
        district: 'Pune',
        village: 'Baramati',
        pin: '413102',
        lat: 18.1517,
        lng: 74.5772,
        avatar: '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        skills: ['Electricians', 'Electrical Repair', 'AC Repair'],
        catIds: ['cat_hc_electrician', 'cat_rep_elec', 'cat_rep_ac'],
        exp: 9,
        hourly: 300,
        daily: 1200,
        langs: ['Marathi', 'Hindi', 'English'],
        bio: 'Licensed electrician & split AC technician serving Baramati and Pune rural-urban belt with 3-phase motor and home wiring expertise.'
      },
      {
        userId: 'prov_user_mahesh',
        name: 'Mahesh Kumar Yadav',
        role: 'worker',
        state: 'Uttar Pradesh',
        district: 'Lucknow',
        village: 'Malihabad',
        pin: '226102',
        lat: 26.9195,
        lng: 80.7135,
        avatar: '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        skills: ['Masons', 'House Construction', 'Tile Workers', 'POP Workers'],
        catIds: ['cat_hc_mason', 'cat_hc_house', 'cat_hc_tile'],
        exp: 12,
        hourly: 250,
        daily: 1100,
        langs: ['Hindi', 'Urdu'],
        bio: 'Experienced head mason leading a 4-member residential brick, plaster, and granite flooring crew across Lucknow & Malihabad.'
      },
      {
        userId: 'prov_user_murugan',
        name: 'Murugan Selvam',
        role: 'worker',
        state: 'Tamil Nadu',
        district: 'Madurai',
        village: 'Melur',
        pin: '625106',
        lat: 10.0321,
        lng: 78.3389,
        avatar: '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        skills: ['Plumbers', 'Plumbing Repair', 'Irrigation Services'],
        catIds: ['cat_hc_plumber', 'cat_rep_plumb', 'cat_ag_irrigation'],
        exp: 8,
        hourly: 280,
        daily: 1150,
        langs: ['Tamil', 'English'],
        bio: 'Specialist in borewell submersible pumps, drip irrigation pipelines, and residential bathroom & kitchen plumbing.'
      },
      {
        userId: 'prov_user_harpreet',
        name: 'Harpreet Singh Gill',
        role: 'worker',
        state: 'Haryana',
        district: 'Karnal',
        village: 'Nilokheri',
        pin: '132117',
        lat: 29.8342,
        lng: 76.9255,
        avatar: '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        skills: ['Vehicle Repair', 'Carpenters', 'Welders'],
        catIds: ['cat_rep_vehicle', 'cat_hc_welder', 'cat_hc_carpenter'],
        exp: 11,
        hourly: 320,
        daily: 1350,
        langs: ['Punjabi', 'Hindi', 'English'],
        bio: 'Certified diesel tractor mechanic and farm implement fabricator offering on-field breakdown service within 35 km of Karnal.'
      }
    ];

    const insertUser = db.prepare(`
      INSERT INTO users (id, full_name, email, mobile, password_hash, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, is_catalog_provider, created_at, updated_at)
      VALUES (?, ?, ?, ?, NULL, ?, 'active', ?, 'en', ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?)
    `);
    const insertWorker = db.prepare(`
      INSERT INTO worker_profiles (id, user_id, full_name, bio, skills_json, category_ids_json, experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, languages_json, available_dates_json, is_available, verification_status, rating_avg, review_count, completed_jobs, avatar_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 30, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, 'verified', 0, 0, 0, ?, ?, ?)
    `);

    seedProviders.forEach((p) => {
      insertUser.run(
        p.userId, p.name, `${p.userId}@providers.local`, null, p.role, p.avatar,
        p.state, p.district, p.village, p.pin, `${p.village}, ${p.district}, ${p.state}`, p.lat, p.lng, now, now
      );
      insertWorker.run(
        `wp_${p.userId}`, p.userId, p.name, p.bio, JSON.stringify(p.skills), JSON.stringify(p.catIds),
        p.exp, `${p.village} & ${p.district} (30 km)`, p.state, p.district, p.village, p.pin, p.lat, p.lng,
        p.hourly, p.daily, JSON.stringify(p.langs), p.avatar, now, now
      );
    });

    // Seed machine owners & machinery listings
    const machineOwners = [
      {
        userId: 'owner_user_patel',
        ownerId: 'mo_patel_agro',
        businessName: 'Patel Agro & Infra Machinery',
        ownerName: 'Kiranbhai Patel',
        state: 'Gujarat',
        district: 'Anand',
        village: 'Karamsad',
        pin: '388325',
        lat: 22.5484,
        lng: 72.9054,
        machines: [
          {
            id: 'mach_tractor_rotavator_01',
            type: 'Tractor',
            name: 'Mahindra 575 DI XP Plus + 6ft Rotavator',
            desc: '47 HP high-torque agricultural tractor paired with heavy-duty rotavator and cultivator for deep soil preparation.',
            photos: ['/src/assets/images/cat_agriculture_tractor_1795840804093.jpg'],
            hourly: 850,
            daily: 5800,
            acre: 1200,
            opInc: 1,
            opName: 'Suresh Parmar',
            delivery: 300
          },
          {
            id: 'mach_jcb_3dx_01',
            type: 'JCB',
            name: 'JCB 3DX Backhoe Loader & Excavator',
            desc: 'Well-maintained backhoe loader ideal for foundation digging, pond excavation, road grading, and trenching.',
            photos: ['/src/assets/images/cat_machinery_jcb_1795840804918.jpg'],
            hourly: 1250,
            daily: 8800,
            acre: 0,
            opInc: 1,
            opName: 'Vikram Solanki',
            delivery: 800
          }
        ]
      },
      {
        userId: 'owner_user_sharma',
        ownerId: 'mo_sharma_harvesters',
        businessName: 'Sharma Combine & Earthmovers',
        ownerName: 'Devendra Sharma',
        state: 'Madhya Pradesh',
        district: 'Indore',
        village: 'Sanwer',
        pin: '453551',
        lat: 22.9718,
        lng: 75.8286,
        machines: [
          {
            id: 'mach_combine_01',
            type: 'Combine Harvester',
            name: 'Kartar 4000 Self-Propelled Combine Harvester',
            desc: 'High-capacity wheat, soybean, and paddy combine harvester with minimal grain loss and experienced operator.',
            photos: ['/src/assets/images/cat_agriculture_tractor_1795840804093.jpg'],
            hourly: 2200,
            daily: 16500,
            acre: 1950,
            opInc: 1,
            opName: 'Raju Chauhan',
            delivery: 1000
          },
          {
            id: 'mach_crane_trolley_01',
            type: 'Crane',
            name: 'Escorts Hydra 14T Mobile Crane & Hydraulic Trolley',
            desc: '14-ton pick-and-carry crane for slab girders, borewell rigs, and heavy construction lifting.',
            photos: ['/src/assets/images/cat_machinery_jcb_1795840804918.jpg'],
            hourly: 1600,
            daily: 11000,
            acre: 0,
            opInc: 1,
            opName: 'Imran Khan',
            delivery: 1200
          }
        ]
      }
    ];

    const insertOwner = db.prepare(`
      INSERT INTO machine_owners (id, user_id, business_name, owner_name, state, district, village, pin_code, lat, lng, verification_status, total_machines, completed_bookings, rating_avg, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, 0, 0, ?, ?)
    `);
    const insertMachine = db.prepare(`
      INSERT INTO machine_listings (id, owner_id, owner_user_id, machine_type, machine_name, description, photos_json, video_url, state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, per_acre_rate, operator_included, operator_name, delivery_charge, availability_dates_json, booking_status, approval_status, rating_avg, review_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'available', 'approved', 0, 0, ?, ?)
    `);

    machineOwners.forEach((o) => {
      insertUser.run(
        o.userId, o.ownerName, `${o.userId}@providers.local`, null, 'machine_owner',
        '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        o.state, o.district, o.village, o.pin, `${o.village}, ${o.district}, ${o.state}`, o.lat, o.lng, now, now
      );
      insertOwner.run(
        o.ownerId, o.userId, o.businessName, o.ownerName, o.state, o.district, o.village, o.pin, o.lat, o.lng,
        o.machines.length, now, now
      );
      o.machines.forEach((m) => {
        insertMachine.run(
          m.id, o.ownerId, o.userId, m.type, m.name, m.desc, JSON.stringify(m.photos),
          o.state, o.district, o.village, o.pin, o.lat, o.lng, m.hourly, m.daily, m.acre,
          m.opInc, m.opName, m.delivery, now, now
        );
      });
    });
  }

  // Seed promotional offers
  const adCount = db.prepare('SELECT COUNT(*) as c FROM advertisements').get() as { c: number };
  if (adCount.c === 0) {
    const insertAd = db.prepare(`
      INSERT INTO advertisements (id, title, subtitle, offer_code, discount_text, target_group, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertAd.run(
      'ad_kharif_rabi',
      'Harvest & Tractor Season Support',
      'Zero booking fee on Tractor, Rotavator & Combine Harvester orders across rural blocks.',
      'KISAN0',
      '₹0 Platform Fee',
      'AGRICULTURE SERVICES',
      now
    );
    insertAd.run(
      'ad_home_safety',
      'Verified Home Repair & Electrical Check',
      'Book background-checked Electricians, Plumbers & AC technicians with digital GST-ready receipts.',
      'HOMECARE',
      'Verified Pros',
      'REPAIR SERVICES',
      now
    );
  }

  db.prepare(`
    INSERT OR IGNORE INTO advertisements (id, title, subtitle, offer_code, discount_text, target_group, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    'ad_bir50',
    'BIR Welcome Savings',
    'Get ₹50 instant discount on any service booking or local shop order above ₹199.',
    'BIR50',
    '₹50 Instant Off',
    'all',
    now
  );

  // Seed everyday shopping products
  const shopCount = db.prepare('SELECT COUNT(*) as c FROM shop_products').get() as { c: number };
  if (shopCount.c === 0) {
    const shopItems = [
      {
        id: 'prod_kirana_atta',
        name: 'Daily Ration Atta & Toor Dal Combo',
        name_hi: 'आटा + अरहर दाल डेली राशन कॉम्बो',
        category: 'Kirana & Groceries',
        description: 'Fresh 5 kg whole wheat chakki atta + 2 kg unpolished toor dal packed cleanly for doorstep delivery.',
        price: 420,
        mrp: 485,
        unit: '7 kg Combo',
        image_url: '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
        stock_qty: 80,
        sort_order: 1,
      },
      {
        id: 'prod_kirana_oil',
        name: 'Pure Mustard Oil + Everyday Masala Kit',
        name_hi: 'सरसों का तेल (1L) + रोज़मर्रा मसाला पैक',
        category: 'Kirana & Groceries',
        description: 'Cold-pressed 1L kachi ghani mustard oil with haldi, mirchi, dhaniya & jeera kitchen pouch.',
        price: 245,
        mrp: 290,
        unit: '1L + Masala Pack',
        image_url: '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
        stock_qty: 95,
        sort_order: 2,
      },
      {
        id: 'prod_kirana_dairy',
        name: 'Fresh Milk, Curd & Breakfast Bread Pack',
        name_hi: 'ताज़ा दूध, दही और ब्रेड सुबह का पैक',
        category: 'Kirana & Groceries',
        description: 'Same-day local delivery pack containing 1L full-cream milk, 400g curd & fresh bread loaf.',
        price: 125,
        mrp: 140,
        unit: 'Daily Pack',
        image_url: '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
        stock_qty: 60,
        sort_order: 3,
      },
      {
        id: 'prod_elec_board',
        name: 'Heavy-Duty 4-Socket Spike Extension Board',
        name_hi: 'हेवी ड्यूटी 4-सॉकेट एक्सटेंशन बोर्ड (2m)',
        category: 'Electrical & Tools',
        description: 'Copper-wired 6A/16A surge-protected extension board with master switch and 2-meter cord.',
        price: 349,
        mrp: 450,
        unit: '1 Piece',
        image_url: '/src/assets/images/bir_repair_technician_1796296787609.jpg',
        stock_qty: 45,
        sort_order: 4,
      },
      {
        id: 'prod_elec_led',
        name: '12W Cool White LED Bulb Value Pack',
        name_hi: '12W LED बल्ब वैल्यू पैक (4 पीस)',
        category: 'Electrical & Tools',
        description: 'High-lumen energy-saving B22 LED bulbs ideal for homes, shops, and verandas (Pack of 4).',
        price: 320,
        mrp: 440,
        unit: 'Pack of 4',
        image_url: '/src/assets/images/bir_repair_technician_1796296787609.jpg',
        stock_qty: 70,
        sort_order: 5,
      },
      {
        id: 'prod_elec_toolkit',
        name: '14-Piece Home Electrician & Mechanic Toolkit',
        name_hi: '14-पीस इलेक्ट्रीशियन और मिस्त्री टूल किट',
        category: 'Electrical & Tools',
        description: 'Includes insulated pliers, digital tester, screwdriver bits, hammer, measuring tape & PVC tape.',
        price: 699,
        mrp: 899,
        unit: '14-Piece Box',
        image_url: '/src/assets/images/cat_repair_services_1795840804502.jpg',
        stock_qty: 30,
        sort_order: 6,
      },
      {
        id: 'prod_plumb_tap',
        name: 'Brass Bib Cock Water Tap & Teflon Kit',
        name_hi: 'पीतल पानी नल + टेफलॉन सील टेप किट',
        category: 'Plumbing & Hardware',
        description: 'Rust-proof chrome-finish brass tap (Set of 2) with 3 rolls of waterproof PTFE thread seal tape.',
        price: 390,
        mrp: 490,
        unit: 'Set of 2',
        image_url: '/src/assets/images/hero_home_services_1796036031880.jpg',
        stock_qty: 40,
        sort_order: 7,
      },
      {
        id: 'prod_plumb_sealant',
        name: 'Waterproof Pipe & Overhead Tank Sealant',
        name_hi: 'पाइप और पानी टंकी लीकेज सीलेंट पेस्ट',
        category: 'Plumbing & Hardware',
        description: 'Fast-setting waterproof epoxy & sealant compound for roof cracks, PVC joints, and water tanks.',
        price: 210,
        mrp: 260,
        unit: '250g Pack',
        image_url: '/src/assets/images/cat_home_construction_1795840803463.jpg',
        stock_qty: 55,
        sort_order: 8,
      },
      {
        id: 'prod_agri_seeds',
        name: 'High-Yield Kitchen & Kharif Vegetable Seed Kit',
        name_hi: 'उन्नत सब्ज़ी और खेत बीज कॉम्बो (6 पैक)',
        category: 'Agriculture & Farm',
        description: 'Certified high-germination tomato, okra, chilli, brinjal, bottle gourd & coriander seed packs.',
        price: 360,
        mrp: 450,
        unit: '6 Seed Packs',
        image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg',
        stock_qty: 65,
        sort_order: 9,
      },
      {
        id: 'prod_agri_compost',
        name: 'Organic Vermicompost & Crop Growth Tonic',
        name_hi: 'जैविक वर्मीकम्पोस्ट खाद (10 किलो बैग)',
        category: 'Agriculture & Farm',
        description: 'Nutrient-rich organic earthworm manure + neem cake booster for kitchen gardens & farm nurseries.',
        price: 280,
        mrp: 350,
        unit: '10 kg Bag',
        image_url: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg',
        stock_qty: 50,
        sort_order: 10,
      },
      {
        id: 'prod_home_firstaid',
        name: 'Complete Family & Workshop First-Aid Box',
        name_hi: 'परिवार और काम के लिए फर्स्ट-एड मेडिकल बॉक्स',
        category: 'Home & Essentials',
        description: 'Antiseptic liquid, cotton roll, sterile gauze, crepe bandage, thermometer & pain-relief gel.',
        price: 295,
        mrp: 360,
        unit: '1 Kit Box',
        image_url: '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg',
        stock_qty: 50,
        sort_order: 11,
      },
      {
        id: 'prod_home_ro',
        name: 'Universal RO Water Filter Sediment & Carbon Kit',
        name_hi: 'RO वॉटर प्यूरीफायर फिल्टर कैंडल सेट',
        category: 'Home & Essentials',
        description: 'Spun sediment + inline pre-carbon cartridge replacement pack compatible with standard home RO units.',
        price: 450,
        mrp: 580,
        unit: 'Set of 2 Filters',
        image_url: '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg',
        stock_qty: 40,
        sort_order: 12,
      },
    ];
    const insertShop = db.prepare(`
      INSERT INTO shop_products (id, name, name_hi, category, description, price, mrp, unit, image_url, stock_qty, is_active, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `);
    for (const p of shopItems) {
      insertShop.run(
        p.id,
        p.name,
        p.name_hi,
        p.category,
        p.description,
        p.price,
        p.mrp,
        p.unit,
        p.image_url,
        p.stock_qty,
        p.sort_order,
        now,
        now
      );
    }
  }

  // Ensure Food & Fashion catalog items with dedicated photography exist idempotently
  const foodAndFashionItems = [
    {
      id: 'prod_food_biryani_combo',
      name: 'Special Veg Biryani & Paneer Thali Combo',
      name_hi: 'स्पेशल वेज बिरयानी और पनीर थाली कॉम्बो',
      category: 'Food & Tiffin',
      description: 'Freshly prepared aromatic dum biryani, paneer butter masala, naan, raita & gulab jamun meal box.',
      price: 249,
      mrp: 320,
      unit: 'Full Meal Box',
      image_url: '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg',
      stock_qty: 60,
      sort_order: 2,
    },
    {
      id: 'prod_food_daily_tiffin',
      name: 'Homestyle Fresh Tiffin & Curry Pack',
      name_hi: 'होमस्टाइल ताज़ा टिफिन और करी पैक',
      category: 'Food & Tiffin',
      description: 'Hygienic daily lunch/dinner tiffin with 4 chapatis, dal tadka, seasonal sabzi, rice & salad.',
      price: 149,
      mrp: 185,
      unit: '1 Meal Pack',
      image_url: '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg',
      stock_qty: 80,
      sort_order: 13,
    },
    {
      id: 'prod_fashion_casual_edit',
      name: 'Cotton Casual Shirt & Classic Denim Set',
      name_hi: 'कॉटन कैज़ुअल शर्ट और क्लासिक डेनिम सेट',
      category: 'Fashion & Apparel',
      description: 'Breathable 100% cotton everyday shirt paired with stretch-comfort classic indigo denim.',
      price: 999,
      mrp: 1499,
      unit: '2-Piece Set',
      image_url: '/src/assets/images/fashion_apparel_footwear_1796038760400.jpg',
      stock_qty: 45,
      sort_order: 3,
    },
    {
      id: 'prod_fashion_sneakers',
      name: 'Everyday Comfort Casual Sneakers & Kurti Edit',
      name_hi: 'एवरीडे कम्फर्ट स्नीकर्स और कुर्ती फैशन एडिट',
      category: 'Fashion & Apparel',
      description: 'Lightweight cushioned casual footwear and tailored everyday wear delivered from verified local stores.',
      price: 799,
      mrp: 1199,
      unit: 'Per Item',
      image_url: '/src/assets/images/fashion_apparel_footwear_1796038760400.jpg',
      stock_qty: 55,
      sort_order: 14,
    },
  ];
  const insertFoodFashion = db.prepare(`
    INSERT OR IGNORE INTO shop_products (id, name, name_hi, category, description, price, mrp, unit, image_url, stock_qty, is_active, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);
  for (const p of foodAndFashionItems) {
    insertFoodFashion.run(
      p.id,
      p.name,
      p.name_hi,
      p.category,
      p.description,
      p.price,
      p.mrp,
      p.unit,
      p.image_url,
      p.stock_qty,
      p.sort_order,
      now,
      now
    );
  }

  // Idempotently ensure every category, service, and seeded product uses an accurate local photo
  const productPhotoUpdates: Array<[string, string]> = [
    ['prod_kirana_atta', '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'],
    ['prod_kirana_oil', '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'],
    ['prod_kirana_dairy', '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'],
    ['prod_elec_board', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['prod_elec_led', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['prod_home_firstaid', '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg'],
    ['prod_home_ro', '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg'],
  ];
  const updProdImg = db.prepare("UPDATE shop_products SET image_url = ? WHERE id = ? AND (image_url = '' OR image_url LIKE '%brand_hero_marketplace%')");
  for (const [pid, img] of productPhotoUpdates) {
    updProdImg.run(img, pid);
  }

  const categoryPhotoMap: Array<[string, string]> = [
    ['cat_bir_grocery', '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'],
    ['cat_bir_mobile_elec', '/src/assets/images/bir_resale_electronics_1796296789058.jpg'],
    ['cat_bir_laptop_comp', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['cat_bir_tv_appliance', '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg'],
    ['cat_bir_bike_car', '/src/assets/images/bir_ride_vehicles_1796296787942.jpg'],
    ['cat_bir_vehicle_svc', '/src/assets/images/bir_ride_vehicles_1796296787942.jpg'],
    ['cat_bir_beauty', '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg'],
    ['cat_bir_transport', '/src/assets/images/bir_parcel_delivery_1796296789892.jpg'],
    ['cat_rep_mobile', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['cat_rep_computer', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['cat_rep_tv', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['cat_rep_fridge', '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg'],
    ['cat_rep_washer', '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg'],
    ['cat_rep_elec', '/src/assets/images/bir_repair_technician_1796296787609.jpg'],
    ['cat_rep_plumb', '/src/assets/images/hero_home_services_1796036031880.jpg'],
    ['cat_rep_vehicle', '/src/assets/images/bir_ride_vehicles_1796296787942.jpg'],
    ['cat_oth_cleaning', '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg'],
    ['cat_oth_shifting', '/src/assets/images/bir_parcel_delivery_1796296789892.jpg'],
    ['cat_oth_delivery', '/src/assets/images/bir_parcel_delivery_1796296789892.jpg'],
    ['cat_oth_driver', '/src/assets/images/bir_ride_vehicles_1796296787942.jpg'],
    ['cat_oth_catering', '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg'],
  ];
  const updCatSpecific = db.prepare('UPDATE categories SET image_url = ? WHERE id = ?');
  const updSvcSpecific = db.prepare('UPDATE services SET image_url = ? WHERE category_id = ?');
  for (const [cid, img] of categoryPhotoMap) {
    updCatSpecific.run(img, cid);
    updSvcSpecific.run(img, cid);
  }

  db.prepare(`
    UPDATE categories
    SET image_url = CASE
      WHEN group_name = 'HOME AND CONSTRUCTION' THEN '/src/assets/images/cat_home_construction_1795840803463.jpg'
      WHEN group_name = 'REPAIR SERVICES' THEN '/src/assets/images/bir_repair_technician_1796296787609.jpg'
      WHEN group_name = 'AGRICULTURE SERVICES' THEN '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg'
      WHEN group_name = 'TRANSPORT & VEHICLES' THEN '/src/assets/images/bir_ride_vehicles_1796296787942.jpg'
      WHEN group_name = 'LIFESTYLE & PERSONAL' THEN '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg'
      ELSE '/src/assets/images/brand_hero_marketplace_1795840803226.jpg'
    END
    WHERE image_url IS NULL OR image_url = ''
  `).run();

  db.prepare(`
    UPDATE services
    SET image_url = (SELECT c.image_url FROM categories c WHERE c.id = services.category_id)
    WHERE (image_url IS NULL OR image_url = '')
      AND EXISTS (SELECT 1 FROM categories c WHERE c.id = services.category_id AND c.image_url != '')
  `).run();
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function initAllEnvironmentDatabases(onTestInit?: () => void): void {
  runWithAppMode('live', () => {
    initDatabase();
    verifyDatabaseIntegrityOnStartup();
  });
  runWithAppMode('test', () => {
    initDatabase();
    verifyDatabaseIntegrityOnStartup();
    if (onTestInit) onTestInit();
  });
}
