/**
 * Schema migrations, applied in order at startup. Never edit one that has
 * shipped: add a new entry instead. Money is stored in whole rupees.
 */
export const migrations: { id: number; name: string; sql: string; rebuildsTables?: boolean }[] = [
  {
    id: 1,
    name: 'initial',
    sql: `
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE drivers (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT,
  license_no TEXT,
  skill TEXT NOT NULL DEFAULT 'manual' CHECK (skill IN ('manual','automatic','both')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended')),
  is_online INTEGER NOT NULL DEFAULT 0,
  lat REAL,
  lng REAL,
  location_updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE vehicles (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  make_model TEXT NOT NULL,
  reg_no TEXT NOT NULL,
  transmission TEXT NOT NULL CHECK (transmission IN ('manual','automatic')),
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX vehicles_customer ON vehicles(customer_id);

CREATE TABLE bookings (
  id INTEGER PRIMARY KEY,
  city TEXT NOT NULL DEFAULT 'blr',
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  driver_id INTEGER REFERENCES drivers(id),
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  status TEXT NOT NULL CHECK (status IN ('searching','assigned','arrived','in_progress','completed','cancelled')),
  trip_type TEXT NOT NULL DEFAULT 'hourly',
  pickup_address TEXT NOT NULL,
  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  booked_hours INTEGER NOT NULL,
  start_otp TEXT NOT NULL,
  fare_estimate INTEGER NOT NULL,
  fare_json TEXT,
  fare_total INTEGER,
  commission INTEGER,
  driver_earning INTEGER,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','collected')),
  needs_manual INTEGER NOT NULL DEFAULT 0,
  requested_at TEXT NOT NULL,
  assigned_at TEXT,
  arrived_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  cancelled_at TEXT,
  cancelled_by TEXT,
  cancel_reason TEXT
);
CREATE INDEX bookings_status ON bookings(status);
CREATE INDEX bookings_customer ON bookings(customer_id);
CREATE INDEX bookings_driver ON bookings(driver_id);

-- Audit trail of everything that happens to a booking (useful for disputes).
CREATE TABLE booking_events (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  type TEXT NOT NULL,
  actor TEXT NOT NULL,
  data TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX booking_events_booking ON booking_events(booking_id);

CREATE TABLE ratings (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id),
  driver_id INTEGER NOT NULL REFERENCES drivers(id),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Cash model: the driver keeps the cash, so they owe us the commission.
-- commission_due adds to what the driver owes; settlement (negative) records a payment to us.
CREATE TABLE driver_ledger (
  id INTEGER PRIMARY KEY,
  driver_id INTEGER NOT NULL REFERENCES drivers(id),
  booking_id INTEGER REFERENCES bookings(id),
  type TEXT NOT NULL CHECK (type IN ('commission_due','settlement','adjustment')),
  amount INTEGER NOT NULL,
  note TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX driver_ledger_driver ON driver_ledger(driver_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE otp_codes (
  phone TEXT NOT NULL,
  role TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (phone, role)
);
`,
  },
  {
    id: 2,
    name: 'google_sign_in',
    rebuildsTables: true,
    // Google accounts may not have a phone number yet, so phone becomes optional (still unique).
    // SQLite can't drop NOT NULL in place: rebuild both tables, keeping ids so bookings still match.
    sql: `
CREATE TABLE customers_new (
  id INTEGER PRIMARY KEY,
  phone TEXT UNIQUE,
  name TEXT,
  email TEXT,
  google_sub TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO customers_new (id, phone, name, created_at) SELECT id, phone, name, created_at FROM customers;
DROP TABLE customers;
ALTER TABLE customers_new RENAME TO customers;

CREATE TABLE drivers_new (
  id INTEGER PRIMARY KEY,
  phone TEXT UNIQUE,
  name TEXT,
  email TEXT,
  google_sub TEXT UNIQUE,
  license_no TEXT,
  skill TEXT NOT NULL DEFAULT 'manual' CHECK (skill IN ('manual','automatic','both')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended')),
  is_online INTEGER NOT NULL DEFAULT 0,
  lat REAL,
  lng REAL,
  location_updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO drivers_new (id, phone, name, license_no, skill, status, is_online, lat, lng, location_updated_at, created_at)
  SELECT id, phone, name, license_no, skill, status, is_online, lat, lng, location_updated_at, created_at FROM drivers;
DROP TABLE drivers;
ALTER TABLE drivers_new RENAME TO drivers;
`,
  },
  {
    id: 3,
    name: 'online_payments',
    rebuildsTables: true,
    // One row per Razorpay order. Amounts in whole rupees, like everywhere else.
    // Ledger: positive = driver owes us, negative = we owe the driver.
    //   earning_due (negative): driver's share of a fare the customer paid us online
    //   payout (positive): money we paid the driver
    sql: `
CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  provider TEXT NOT NULL DEFAULT 'razorpay',
  order_id TEXT NOT NULL UNIQUE,
  payment_id TEXT,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  paid_at TEXT
);
CREATE INDEX payments_booking ON payments(booking_id);

CREATE TABLE driver_ledger_new (
  id INTEGER PRIMARY KEY,
  driver_id INTEGER NOT NULL REFERENCES drivers(id),
  booking_id INTEGER REFERENCES bookings(id),
  type TEXT NOT NULL CHECK (type IN ('commission_due','settlement','earning_due','payout','adjustment')),
  amount INTEGER NOT NULL,
  note TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO driver_ledger_new SELECT * FROM driver_ledger;
DROP TABLE driver_ledger;
ALTER TABLE driver_ledger_new RENAME TO driver_ledger;
CREATE INDEX driver_ledger_driver ON driver_ledger(driver_id);
`,
  },
];
