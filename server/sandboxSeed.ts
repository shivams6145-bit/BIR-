import type { SQLInputValue } from 'node:sqlite';
import { db, testDb } from './db.ts';
import { getCurrentAppMode } from './envConfig.ts';

function assertTestSandboxMode(): void {
  if (getCurrentAppMode() !== 'test') {
    throw new Error('SECURITY VIOLATION: Sandbox test seeding attempted outside TEST mode.');
  }
}

export function seedSandboxTestData(): void {
  assertTestSandboxMode();

  const existingCustomer = db.prepare("SELECT id FROM users WHERE id = 'usr_test_customer'").get();
  if (existingCustomer) return;

  const now = new Date().toISOString();

  // Ensure platform settings reflect Chandauli / BIR sandbox identity
  db.prepare(`
    INSERT INTO platform_settings (key, value, updated_at)
    VALUES ('support_email', 'support@bir.in', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(now);
  db.prepare(`
    INSERT INTO platform_settings (key, value, updated_at)
    VALUES ('upi_merchant_vpa', 'bir.sandbox@upi', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(now);

  // 1. Seed Sandbox Test Users across ALL User Roles (never touching liveDb)
  const testUsers = [
    {
      id: 'usr_test_customer',
      fullName: 'Aarav Singh (Test Customer)',
      email: 'test.customer@bir.sandbox',
      mobile: '9000000001',
      role: 'customer',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chandauli Sadar',
      pin: '232104',
      address: 'Station Road, Ward 4, Chandauli Sadar',
      lat: 25.2602,
      lng: 83.2683,
      ref: 'BIRTEST01',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_provider',
      fullName: 'Rakesh Tiwari (Test Electrician & RO)',
      email: 'test.provider@bir.sandbox',
      mobile: '9000000002',
      role: 'service_provider',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Pt. DDU Nagar (Mughalsarai)',
      pin: '232101',
      address: 'Subhash Nagar, Mughalsarai',
      lat: 25.2838,
      lng: 83.1156,
      ref: 'BIRTEST02',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_technician',
      fullName: 'Sandeep Maurya (Test Mobile & Laptop Tech)',
      email: 'test.tech@bir.sandbox',
      mobile: '9000000003',
      role: 'technician',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chandauli Sadar',
      pin: '232104',
      address: 'GT Road Market, Chandauli',
      lat: 25.2645,
      lng: 83.2721,
      ref: 'BIRTEST03',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_driver',
      fullName: 'Vikas Yadav (Test Ride Driver)',
      email: 'test.driver@bir.sandbox',
      mobile: '9000000004',
      role: 'worker',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Pt. DDU Nagar (Mughalsarai)',
      pin: '232101',
      address: 'DDU Junction Stand, Mughalsarai',
      lat: 25.2812,
      lng: 83.1205,
      ref: 'BIRTEST04',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_mechanic',
      fullName: 'Imran Ansari (Test 24x7 Mechanic)',
      email: 'test.mechanic@bir.sandbox',
      mobile: '9000000005',
      role: 'worker',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Saiyadraja',
      pin: '232110',
      address: 'NH-19 Highway Service Bay, Saiyadraja',
      lat: 25.2496,
      lng: 83.3774,
      ref: 'BIRTEST05',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_delivery',
      fullName: 'Deepak Bind (Test Delivery Partner)',
      email: 'test.delivery@bir.sandbox',
      mobile: '9000000006',
      role: 'delivery_partner',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Sakaldiha',
      pin: '232109',
      address: 'Bazar Chauraha, Sakaldiha',
      lat: 25.3494,
      lng: 83.2712,
      ref: 'BIRTEST06',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_seller',
      fullName: 'Manoj Gupta (Test Local Seller)',
      email: 'test.seller@bir.sandbox',
      mobile: '9000000007',
      role: 'seller',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chandauli Sadar',
      pin: '232104',
      address: 'Main Market Road, Chandauli',
      lat: 25.2618,
      lng: 83.2669,
      ref: 'BIRTEST07',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_owner',
      fullName: 'Brijesh Patel (Test Machine Owner)',
      email: 'test.owner@bir.sandbox',
      mobile: '9000000008',
      role: 'machine_owner',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chakia',
      pin: '232103',
      address: 'Gandhi Chowk, Chakia',
      lat: 25.0545,
      lng: 83.2202,
      ref: 'BIRTEST08',
      isSuperAdmin: 0,
    },
    {
      id: 'usr_test_admin',
      fullName: 'Sandbox Admin (Test Super Admin)',
      email: 'test.admin@bir.sandbox',
      mobile: '9000000009',
      role: 'admin',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chandauli Sadar',
      pin: '232104',
      address: 'BIR Sandbox HQ, Chandauli',
      lat: 25.2602,
      lng: 83.2683,
      ref: 'BIRTEST09',
      isSuperAdmin: 1,
    },
    {
      id: 'usr_test_manager',
      fullName: 'Priya Verma (Test Operations Manager)',
      email: 'test.manager@bir.sandbox',
      mobile: '9000000010',
      role: 'manager',
      state: 'Uttar Pradesh',
      district: 'Chandauli',
      village: 'Chandauli Sadar',
      pin: '232104',
      address: 'BIR Chandauli Ops Hub',
      lat: 25.2609,
      lng: 83.2695,
      ref: 'BIRTEST10',
      isSuperAdmin: 0,
    },
  ];

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (
      id, full_name, email, mobile, role, status, avatar_url, preferred_language,
      state, district, village, pin_code, address, lat, lng,
      email_verified, mobile_verified, is_catalog_provider, referral_code, is_super_admin, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'active', '/src/assets/images/worker_avatar_verified_1795840804965.jpg', 'en', ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, ?)
  `);
  const insertCustProfile = db.prepare(`
    INSERT OR IGNORE INTO customer_profiles (user_id, saved_worker_ids_json, saved_machine_ids_json, favourite_service_ids_json, updated_at)
    VALUES (?, '[]', '[]', '[]', ?)
  `);

  for (const u of testUsers) {
    insertUser.run(
      u.id,
      u.fullName,
      u.email,
      u.mobile,
      u.role,
      u.state,
      u.district,
      u.village,
      u.pin,
      u.address,
      u.lat,
      u.lng,
      u.ref,
      u.isSuperAdmin,
      now,
      now
    );
    insertCustProfile.run(u.id, now);
  }

  db.prepare(`
    INSERT OR IGNORE INTO addresses (id, user_id, label, full_address, state, district, village, pin_code, lat, lng, is_default, created_at)
    VALUES ('addr_test_home', 'usr_test_customer', 'Home (Test)', 'Near District Hospital, Station Road, Chandauli Sadar', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683, 1, ?)
  `).run(now);
  db.prepare(`
    INSERT OR IGNORE INTO addresses (id, user_id, label, full_address, state, district, village, pin_code, lat, lng, is_default, created_at)
    VALUES ('addr_test_ddu', 'usr_test_customer', 'DDU Station (Test)', 'Platform 1 Exit, Pt. Deen Dayal Upadhyaya Nagar', 'Uttar Pradesh', 'Chandauli', 'Pt. DDU Nagar (Mughalsarai)', '232101', 25.2838, 83.1156, 0, ?)
  `).run(now);

  db.prepare(`
    INSERT OR IGNORE INTO staff_profiles (id, user_id, staff_code, staff_role, manager_user_id, department, designation, bio, permissions_json, is_active, created_by, created_at, updated_at)
    VALUES ('sp_test_mgr', 'usr_test_manager', 'MGR-TEST1', 'manager', NULL, 'Chandauli Sandbox Ops', 'Operations Manager', 'Sandbox verification & dispatch manager.', '["view_analytics","manage_bookings","verify_kyc","manage_support","manage_catalog","view_team","manage_delivery","manage_resale"]', 1, 'usr_test_admin', ?, ?)
  `).run(now, now);

  // 2. Verified Test Workers, Repair Techs, Mock Ride Drivers, Delivery Partners, Emergency Mechanics
  const insertWp = db.prepare(`
    INSERT OR IGNORE INTO worker_profiles (
      id, user_id, full_name, bio, skills_json, worker_category, category_ids_json,
      experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng,
      hourly_rate, daily_rate, languages_json, available_dates_json, is_available,
      verification_status, rating_avg, review_count, completed_jobs, avatar_url,
      vehicle_type, vehicle_number, payout_upi, emergency_ready, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 35, 'Uttar Pradesh', 'Chandauli', ?, ?, ?, ?, ?, ?, '["Hindi","English"]', '[]', 1, 'verified', 4.8, 12, 34, '/src/assets/images/worker_avatar_verified_1795840804965.jpg', ?, ?, ?, ?, ?, ?)
  `);

  insertWp.run(
    'wp_test_provider',
    'usr_test_provider',
    'Rakesh Tiwari (Test Electrician & RO)',
    'Test verified Electrician, Plumber, AC & RO Water Purifier specialist serving Chandauli & Mughalsarai.',
    JSON.stringify(['Electricians', 'Plumbers', 'AC Repair', 'RO Water Purifier', 'Home Maintenance']),
    'Home Service Professionals',
    JSON.stringify(['cat_hc_electrician', 'cat_hc_plumber', 'cat_rep_ac', 'cat_bir_ac_fridge', 'cat_bir_home_maint']),
    7,
    'Chandauli & DDU Nagar (35 km)',
    'Pt. DDU Nagar (Mughalsarai)',
    '232101',
    25.2838,
    83.1156,
    299,
    1299,
    '',
    '',
    'rakesh.test@upi',
    0,
    now,
    now
  );

  insertWp.run(
    'wp_test_technician',
    'usr_test_technician',
    'Sandeep Maurya (Test Mobile & Laptop Tech)',
    'Test doorstep Mobile screen/battery, Laptop SSD/OS, and Smart LED TV repair technician in Chandauli.',
    JSON.stringify(['Mobile Repair', 'Laptop and Computer Repair', 'Computer Repair', 'TV Repair', 'TV and Appliance Repair']),
    'Mobile & Appliance Technicians',
    JSON.stringify(['cat_rep_mobile', 'cat_bir_laptop_comp', 'cat_rep_tv', 'cat_bir_tv_appliance']),
    6,
    'Chandauli Sadar & Sakaldiha (30 km)',
    'Chandauli Sadar',
    '232104',
    25.2645,
    83.2721,
    349,
    1499,
    '',
    '',
    'sandeep.test@upi',
    0,
    now,
    now
  );

  insertWp.run(
    'wp_test_driver',
    'usr_test_driver',
    'Vikas Yadav (Test Ride Driver)',
    'Test Bike, Auto & Cab driver covering DDU Nagar Railway Station, Chandauli, and Varanasi corridor.',
    JSON.stringify(['Ride Partner', 'Auto Driver', 'Bike Taxi', 'Cab Driver']),
    'Ride Drivers',
    JSON.stringify(['cat_oth_driver', 'cat_bir_transport']),
    5,
    'Chandauli – DDU Nagar – Varanasi',
    'Pt. DDU Nagar (Mughalsarai)',
    '232101',
    25.2812,
    83.1205,
    200,
    1200,
    'Auto / Cab / Bike',
    'UP67AT4521',
    'vikas.driver@upi',
    0,
    now,
    now
  );

  insertWp.run(
    'wp_test_mechanic',
    'usr_test_mechanic',
    'Imran Ansari (Test 24x7 Mechanic)',
    'Test 24x7 emergency roadside Car & Bike mechanic with jump-start, puncture, clutch & towing kit.',
    JSON.stringify(['Vehicle Repair', 'Bike and Car Repair', 'Car & Bike Emergency Mechanic', 'Towing']),
    'Emergency Mechanics',
    JSON.stringify(['cat_rep_vehicle', 'cat_bir_bike_car', 'cat_bir_vehicle_svc']),
    9,
    'NH-19 Highway & Chandauli (40 km)',
    'Saiyadraja',
    '232110',
    25.2496,
    83.3774,
    399,
    1800,
    'Utility Bike',
    'UP67EM9005',
    'imran.mech@upi',
    1,
    now,
    now
  );

  insertWp.run(
    'wp_test_delivery',
    'usr_test_delivery',
    'Deepak Bind (Test Delivery Partner)',
    'Test fast local parcel pickup & shop order delivery partner across Chandauli & Sakaldiha.',
    JSON.stringify(['Local Delivery', 'Parcel Pickup & Drop', 'Courier']),
    'Delivery Partners',
    JSON.stringify(['cat_oth_delivery', 'cat_bir_transport']),
    4,
    'Chandauli & Sakaldiha (25 km)',
    'Sakaldiha',
    '232109',
    25.3494,
    83.2712,
    180,
    950,
    'Delivery Bike',
    'UP67DL3306',
    'deepak.del@upi',
    0,
    now,
    now
  );

  // 3. Verified Test Local Shop + Products
  db.prepare(`
    INSERT OR IGNORE INTO seller_profiles (
      id, user_id, shop_name, owner_name, category, description, address,
      state, district, village, pin_code, lat, lng, shop_image_url,
      verification_status, is_open, rating_avg, review_count, payout_upi, created_at, updated_at
    ) VALUES (
      'sel_test_chandauli', 'usr_test_seller', 'Chandauli Super Mart & Electronics (Test Shop)', 'Manoj Gupta',
      'Kirana & Electronics', 'Sandbox verified neighborhood store for groceries, electricals, and mobile accessories.',
      'Main Market Road, Chandauli Sadar', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104',
      25.2618, 83.2669, '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
      'verified', 1, 4.9, 18, 'gupta.store@upi', ?, ?
    )
  `).run(now, now);

  // Link sample shop products to test seller and add a few Chandauli local items
  db.prepare("UPDATE shop_products SET seller_id = 'sel_test_chandauli' WHERE seller_id IS NULL").run();
  db.prepare(`
    INSERT OR IGNORE INTO shop_products (id, seller_id, name, name_hi, category, description, price, mrp, unit, image_url, stock_qty, is_active, sort_order, created_at, updated_at)
    VALUES
      ('prod_test_powerbank', 'sel_test_chandauli', 'FastCharge 20000mAh Power Bank (Test Item)', 'फास्टचार्ज 20000mAh पावर बैंक (टेस्ट)', 'Electrical & Tools', 'Dual USB-C fast charging backup tested in Sandbox Shop.', 1199, 1599, '1 Unit', '/src/assets/images/bir_resale_electronics_1796296789058.jpg', 25, 1, 1, ?, ?),
      ('prod_test_rice', 'sel_test_chandauli', 'Chandauli Kalanamak Aromatic Rice (Test)', 'चंदौली कालानामक सुगंधित चावल (टेस्ट)', 'Kirana & Groceries', 'Authentic Chandauli GI-region Kalanamak rice packed for test shopping orders.', 540, 650, '5 kg Pack', '/src/assets/images/bir_kirana_groceries_1796296787299.jpg', 40, 1, 2, ?, ?)
  `).run(now, now, now, now);

  // 4. Verified Test Machine Owner & Listing
  db.prepare(`
    INSERT OR IGNORE INTO machine_owners (
      id, user_id, business_name, owner_name, state, district, village, pin_code,
      lat, lng, verification_status, total_machines, completed_bookings, rating_avg, payout_upi, created_at, updated_at
    ) VALUES (
      'mo_test_chandauli', 'usr_test_owner', 'Vindhya Agro Machinery (Test)', 'Brijesh Patel',
      'Uttar Pradesh', 'Chandauli', 'Chakia', '232103', 25.0545, 83.2202,
      'verified', 1, 4, 4.8, 'brijesh.mach@upi', ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO machine_listings (
      id, owner_id, owner_user_id, machine_type, machine_name, description, photos_json, video_url,
      state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, per_acre_rate,
      operator_included, operator_name, delivery_charge, availability_dates_json,
      booking_status, approval_status, rating_avg, review_count, created_at, updated_at
    ) VALUES (
      'mach_test_chakia_01', 'mo_test_chandauli', 'usr_test_owner', 'Tractor',
      'Swaraj 855 FE + Cultivator (Test Chandauli)', 'Test agricultural tractor with operator ready in Chakia / Chandauli.',
      '["/src/assets/images/cat_agriculture_tractor_1795840804093.jpg"]', '',
      'Uttar Pradesh', 'Chandauli', 'Chakia', '232103', 25.0545, 83.2202,
      800, 5500, 1100, 1, 'Ramesh Driver', 250, '[]', 'available', 'approved', 4.8, 3, ?, ?
    )
  `).run(now, now);

  // 5. Dummy Booking (Home Service / Repair), Dummy Shop Order, Dummy Ride, Dummy Parcel Delivery & Notifications
  db.prepare(`
    INSERT OR IGNORE INTO bookings (
      id, booking_code, customer_id, provider_user_id, provider_type, worker_profile_id,
      service_title, job_details, scheduled_date, scheduled_time, duration_value, duration_unit,
      service_address, state, district, village, pin_code, lat, lng,
      estimated_price, platform_commission, provider_earnings, total_amount, status, urgency, created_at, updated_at
    ) VALUES (
      'bk_test_repair_01', 'BIR-TEST-101', 'usr_test_customer', 'usr_test_technician', 'worker', 'wp_test_technician',
      'Mobile Repair (Screen & Battery Check)', 'Sandbox test repair booking — display touch check & fast charger port test.',
      '2026-12-06', '11:00', 1, 'visit',
      'Station Road, Ward 4, Chandauli Sadar', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683,
      399, 40, 359, 399, 'Accepted', 'standard', ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO payments (
      id, booking_id, customer_id, provider_user_id, method, payment_channel, gateway_mode,
      amount, platform_commission, provider_payout, currency, status, created_at, updated_at
    ) VALUES (
      'pay_test_repair_01', 'bk_test_repair_01', 'usr_test_customer', 'usr_test_technician',
      'razorpay', 'razorpay', 'test', 399, 40, 359, 'INR', 'awaiting_payment', ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO shop_orders (
      id, order_code, customer_id, seller_id, order_type, items_json,
      delivery_address, state, district, pin_code, lat, lng, contact_mobile,
      delivery_fee, subtotal_amount, coupon_code, coupon_discount, total_amount,
      payment_method, payment_channel, gateway_mode, payment_status, order_status, created_at, updated_at
    ) VALUES (
      'shp_test_order_01', 'SHP-TEST-201', 'usr_test_customer', 'sel_test_chandauli', 'catalog',
      '[{"productId":"prod_test_rice","name":"Chandauli Kalanamak Aromatic Rice (Test)","unit":"5 kg Pack","price":540,"quantity":1,"sellerId":"sel_test_chandauli"}]',
      'Station Road, Ward 4, Chandauli Sadar', 'Uttar Pradesh', 'Chandauli', '232104', 25.2602, 83.2683, '9000000001',
      0, 540, '', 0, 540, 'razorpay', 'razorpay', 'test', 'verified_paid', 'Packed', ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO rides (
      id, ride_code, customer_id, driver_user_id, vehicle_type, trip_type,
      pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng,
      distance_km, estimated_fare, coupon_code, coupon_discount, final_fare,
      payment_method, payment_status, state, district, pin_code,
      contact_mobile, notes, scheduled_time, ride_otp, status, created_at, updated_at
    ) VALUES (
      'ride_test_01', 'BIR-RIDE-9001', 'usr_test_customer', 'usr_test_driver', 'auto', 'now',
      'Chandauli Sadar Bus Stand', 'Pt. DDU Nagar Junction', 25.2602, 83.2683, 25.2838, 83.1156,
      15.5, 195, '', 0, 195,
      'cash', 'pending', 'Uttar Pradesh', 'Chandauli', '232104',
      '9000000001', 'Sandbox Test Auto Ride', '', '4521', 'Accepted', ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO deliveries (
      id, tracking_code, customer_id, partner_user_id, parcel_title, parcel_category,
      weight_kg, pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng,
      distance_km, fee, payment_method, payment_status, delivery_otp, status, notes, recipient_mobile, eta_minutes, created_at, updated_at
    ) VALUES (
      'del_test_01', 'DEL-TEST-8001', 'usr_test_customer', 'usr_test_delivery',
      'Laptop Charger & Documents (Test Parcel)', 'Electronics & Gadgets',
      1.5, 'Main Market Road, Chandauli Sadar', 'Subhash Nagar, Pt. DDU Nagar', 25.2618, 83.2669, 25.2838, 83.1156,
      15.2, 125, 'cash', 'cash_pending_confirmation', '7890', 'Picked Up',
      'Sandbox simulated parcel delivery', '9000000002', 22, ?, ?
    )
  `).run(now, now);

  db.prepare(`
    INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link_tab, related_id, is_read, created_at)
    VALUES
      ('notif_test_1', 'usr_test_customer', 'sandbox_ready', 'Sandbox Test Mode Active', 'All rides, parcels, repairs, and Razorpay Test payments run safely in marketplace_test.db.', 'home', '', 0, ?),
      ('notif_test_2', 'usr_test_customer', 'delivery_updated', 'Parcel DEL-TEST-8001 — Picked Up', 'Deepak Bind picked up your test parcel. Simulated tracking is active.', 'one_track', 'del_test_01', 0, ?)
  `).run(now, now);
}

export function resetSandboxTestDatabase(): { ok: boolean; wipedTables: number } {
  assertTestSandboxMode();

  const tablesToClear = [
    'booking_messages',
    'reviews',
    'platform_commissions',
    'payments',
    'bookings',
    'rides',
    'deliveries',
    'shop_orders',
    'resale_orders',
    'resale_offers',
    'resale_listings',
    'open_request_bids',
    'open_requests',
    'smart_quotes',
    'price_watches',
    'notifications',
    'complaints',
    'support_messages',
    'documents',
    'addresses',
    'role_switch_requests',
    'referral_rewards',
    'referrals',
    'reward_transactions',
    'partner_payouts',
    'sessions',
    'otp_tokens',
    'staff_profiles',
    'customer_profiles',
    'worker_profiles',
    'seller_profiles',
    'machine_listings',
    'machine_owners',
    'security_login_events',
    'security_alerts',
    'security_recovery_codes',
    'uploaded_files',
    'webhook_events',
    'users',
  ];

  testDb.exec('PRAGMA foreign_keys = OFF;');
  testDb.exec('BEGIN IMMEDIATE');
  let wiped = 0;
  try {
    for (const tbl of tablesToClear) {
      const exists = testDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tbl) as { name: string } | undefined;
      if (exists) {
        testDb.exec(`DELETE FROM ${tbl}`);
        wiped += 1;
      }
    }
    testDb.exec('COMMIT');
  } catch (err) {
    testDb.exec('ROLLBACK');
    testDb.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
  testDb.exec('PRAGMA foreign_keys = ON;');

  // Re-initialize baseline catalog + sandbox test seed cleanly on testDb ONLY
  const now = new Date().toISOString();
  testDb.prepare("DELETE FROM shop_products WHERE id LIKE 'prod_test_%'").run();
  testDb.prepare("UPDATE shop_products SET seller_id = NULL, updated_at = ?").run(now);
  seedSandboxTestData();
  return { ok: true, wipedTables: wiped };
}

export function getSandboxSummary(): Record<string, SQLInputValue> {
  assertTestSandboxMode();
  const count = (tbl: string) =>
    (db.prepare(`SELECT COUNT(*) as c FROM ${tbl}`).get() as { c: number }).c;
  return {
    users: count('users'),
    workers: count('worker_profiles'),
    sellers: count('seller_profiles'),
    bookings: count('bookings'),
    shopOrders: count('shop_orders'),
    rides: count('rides'),
    deliveries: count('deliveries'),
    payments: count('payments'),
    notifications: count('notifications'),
  };
}
