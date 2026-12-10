CREATE TABLE users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  salt TEXT NOT NULL, password TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE TABLE recovery_codes (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, digest TEXT NOT NULL
);
CREATE TABLE progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL, completed_at TEXT NOT NULL, PRIMARY KEY(user_id,lesson_id)
);
CREATE TABLE quiz_attempts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(user_id,lesson_id,attempt_id)
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK(direction IN ('in','out')), subject TEXT NOT NULL,
  body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT
);
CREATE INDEX messages_user ON messages(user_id,id DESC);
CREATE TABLE rate_limits (
  key TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(key,bucket)
);
CREATE INDEX rate_expiry ON rate_limits(bucket);
CREATE TABLE admin_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE plan_interest (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY(user_id,plan)
);
CREATE TABLE payments (
  order_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK(plan IN ('plus','pro','premium','intensif')),
  provider TEXT NOT NULL CHECK(provider IN ('qris','midtrans','tripay')),
  amount INTEGER NOT NULL CHECK(amount>0),
  status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created','pending','approved','expired','rejected')),
  sender TEXT, evidence BLOB, evidence_type TEXT,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, submitted_at INTEGER, verified_at INTEGER,
  provider_ref TEXT
);
CREATE UNIQUE INDEX payments_open_amount ON payments(amount) WHERE provider='qris' AND status IN ('created','pending');
CREATE UNIQUE INDEX payments_active_order ON payments(user_id,plan,provider) WHERE status IN ('created','pending');
CREATE UNIQUE INDEX payments_provider_ref ON payments(provider,provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX payments_review ON payments(status,created_at DESC);
CREATE INDEX payments_user ON payments(user_id,created_at DESC);
CREATE TABLE subscriptions (
  order_id TEXT PRIMARY KEY REFERENCES payments(order_id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL, starts_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX subscriptions_user ON subscriptions(user_id,expires_at DESC);

-- One atomic transition for admin approval and verified gateway callbacks.
CREATE TRIGGER activate_subscription AFTER UPDATE OF status ON payments
WHEN NEW.status='approved' AND OLD.status!='approved'
BEGIN
  INSERT INTO subscriptions(order_id,user_id,plan,starts_at,expires_at)
  SELECT NEW.order_id, NEW.user_id, NEW.plan, NEW.verified_at, start_at + 2592000
  FROM (SELECT max(NEW.verified_at,coalesce(max(expires_at),0)) AS start_at
        FROM subscriptions WHERE user_id=NEW.user_id);
  INSERT INTO messages(user_id,direction,subject,body,created_at)
  VALUES (NEW.user_id,'in','Pembayaran dikonfirmasi','Paket diperpanjang 30 hari. Lihat status dan tanggal berlaku di dasbor.',strftime('%Y-%m-%dT%H:%M:%SZ','now'));
END;
