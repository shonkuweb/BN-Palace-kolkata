import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  initDatabase,
  getSettingsMap,
  serializeRoom,
  getBookedUnits,
} from './db.js';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getSessionFromRequest,
  requireAdmin,
} from './auth.js';
import { getR2Config, uploadImageAuto, deleteFromR2 } from './r2.js';

const PORT = Number(process.env.PORT || 8080);
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './data/uploads');
const DIST_DIR = path.resolve('dist');
const PUBLIC_DIR = path.resolve('public');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = initDatabase();
const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        frameSrc: ["'self'", 'https://www.openstreetmap.org', 'https://maps.google.com', 'https://www.google.com'],
        connectSrc: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
  }),
);
app.use(compression());
app.use(express.json({ limit: '1mb' }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes.' },
});

const bookingLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many booking requests. Please try again shortly.' },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, WebP, or AVIF images are allowed.'));
  },
});

/* ---------- Utilities ---------- */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDate(str) {
  if (typeof str !== 'string' || !ISO_DATE_RE.test(str)) return null;
  const d = new Date(`${str}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function diffNights(checkIn, checkOut) {
  const start = parseIsoDate(checkIn);
  const end = parseIsoDate(checkOut);
  if (!start || !end) return 0;
  return Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

function cleanPhone(phone) {
  return String(phone || '').replace(/\D+/g, '');
}

function slugify(str) {
  return (
    String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `room-${Date.now()}`
  );
}

function generateBookingCode() {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const token = crypto.randomInt(1000, 9999);
  return `BNP-${yy}${mm}-${token}`;
}

function computePricing({ room, nights, roomsCount, adults, includeBreakfast, airportPickup, settings }) {
  const gstPct = Math.max(0, Number(settings.gst_percent ?? 12));
  const breakfastFee = Math.max(0, Number(settings.breakfast_fee ?? 199));
  const pickupFee = Math.max(0, Number(settings.airport_pickup_fee ?? 499));

  const roomSubtotal = room.base_price * nights * roomsCount;
  const breakfastTotal = includeBreakfast ? breakfastFee * adults * nights : 0;
  const pickupTotal = airportPickup ? pickupFee : 0;
  const taxable = roomSubtotal + breakfastTotal;
  const taxAmount = Math.round((taxable * gstPct) / 100);
  const totalAmount = taxable + pickupTotal + taxAmount;

  return {
    gst_percent: gstPct,
    breakfast_fee: breakfastFee,
    pickup_fee: pickupFee,
    room_subtotal: roomSubtotal,
    breakfast_total: breakfastTotal,
    pickup_total: pickupTotal,
    tax_amount: taxAmount,
    total_amount: totalAmount,
  };
}

function serializeBooking(row) {
  return {
    id: row.id,
    code: row.code,
    room_id: row.room_id,
    room_name: row.room_name || '',
    room_image_url: row.room_image_url || '',
    check_in: row.check_in,
    check_out: row.check_out,
    nights: row.nights,
    rooms_count: row.rooms_count,
    adults: row.adults,
    children: row.children,
    include_breakfast: Boolean(row.include_breakfast),
    airport_pickup: Boolean(row.airport_pickup),
    room_subtotal: row.room_subtotal,
    breakfast_total: row.breakfast_total,
    pickup_total: row.pickup_total,
    tax_amount: row.tax_amount,
    total_amount: row.total_amount,
    guest_name: row.guest_name,
    guest_phone: row.guest_phone,
    guest_email: row.guest_email,
    arrival_time: row.arrival_time,
    special_requests: row.special_requests,
    status: row.status,
    payment_status: row.payment_status,
    admin_notes: row.admin_notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/* ---------- Public API ---------- */

app.get('/api/health', (_req, res) => {
  const r2 = getR2Config();
  res.json({
    ok: true,
    service: 'bn-palace-kolkata',
    storage: r2.enabled ? 'r2' : 'local',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/bootstrap', (req, res) => {
  const settings = getSettingsMap(db);
  const checkIn = typeof req.query.checkIn === 'string' ? req.query.checkIn : '';
  const checkOut = typeof req.query.checkOut === 'string' ? req.query.checkOut : '';
  const nights = diffNights(checkIn, checkOut);

  const roomRows = db
    .prepare('SELECT * FROM rooms WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();

  const rooms = roomRows.map((row) => {
    const r = serializeRoom(row);
    if (nights > 0) {
      const booked = getBookedUnits(db, r.id, checkIn, checkOut);
      r.available_units = Math.max(0, r.total_units - booked);
    } else {
      r.available_units = r.total_units;
    }
    return r;
  });

  const gallery = db
    .prepare('SELECT id, title, category, caption, image_url, sort_order FROM gallery ORDER BY sort_order ASC, id ASC')
    .all();

  const reviews = db
    .prepare('SELECT id, guest_name, origin, stay_type, rating, comment, created_at FROM reviews WHERE is_featured = 1 ORDER BY id DESC LIMIT 12')
    .all();

  res.json({ settings, rooms, gallery, reviews });
});

app.get('/api/rooms', (req, res) => {
  const checkIn = typeof req.query.checkIn === 'string' ? req.query.checkIn : '';
  const checkOut = typeof req.query.checkOut === 'string' ? req.query.checkOut : '';
  const guests = Math.max(0, Number(req.query.guests || 0));
  const nights = diffNights(checkIn, checkOut);

  const rows = db
    .prepare('SELECT * FROM rooms WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();

  const rooms = rows
    .map((row) => {
      const r = serializeRoom(row);
      const booked = nights > 0 ? getBookedUnits(db, r.id, checkIn, checkOut) : 0;
      r.available_units = Math.max(0, r.total_units - booked);
      r.meets_guests = guests <= 0 || r.max_adults + r.max_children >= guests;
      return r;
    });

  res.json({ rooms, nights });
});

app.post('/api/bookings', bookingLimiter, (req, res) => {
  const {
    room_id,
    check_in,
    check_out,
    rooms_count = 1,
    adults = 2,
    children = 0,
    include_breakfast = false,
    airport_pickup = false,
    guest_name,
    guest_phone,
    guest_email = '',
    arrival_time = '12:00 PM – 3:00 PM',
    special_requests = '',
  } = req.body || {};

  const roomRow = db
    .prepare('SELECT * FROM rooms WHERE id = ? AND is_active = 1')
    .get(Number(room_id));
  if (!roomRow) {
    return res.status(404).json({ error: 'Selected room is no longer available.' });
  }

  const nights = diffNights(check_in, check_out);
  if (nights < 1 || nights > 60) {
    return res.status(400).json({ error: 'Please select valid check-in and check-out dates (1 to 60 nights).' });
  }

  const roomsNum = Math.max(1, Math.min(10, Math.floor(Number(rooms_count) || 1)));
  const adultsNum = Math.max(1, Math.min(20, Math.floor(Number(adults) || 1)));
  const childrenNum = Math.max(0, Math.min(15, Math.floor(Number(children) || 0)));

  const nameClean = String(guest_name || '').trim();
  if (nameClean.length < 2 || nameClean.length > 120) {
    return res.status(400).json({ error: 'Please enter the guest full name.' });
  }

  const phoneDigits = cleanPhone(guest_phone);
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
  }

  const emailClean = String(guest_email || '').trim().slice(0, 140);
  if (emailClean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  // Real-time inventory check
  const booked = getBookedUnits(db, roomRow.id, check_in, check_out);
  const available = roomRow.total_units - booked;
  if (available < roomsNum) {
    return res.status(409).json({
      error:
        available <= 0
          ? `All ${roomRow.name} units are booked for those dates. Please try another room or date.`
          : `Only ${available} ${roomRow.name} unit(s) available for those dates.`,
    });
  }

  const settings = getSettingsMap(db);
  const pricing = computePricing({
    room: roomRow,
    nights,
    roomsCount: roomsNum,
    adults: adultsNum,
    includeBreakfast: Boolean(include_breakfast),
    airportPickup: Boolean(airport_pickup),
    settings,
  });

  // Ensure unique booking code
  let code = generateBookingCode();
  for (let i = 0; i < 6; i++) {
    const exists = db.prepare('SELECT id FROM bookings WHERE code = ?').get(code);
    if (!exists) break;
    code = generateBookingCode();
  }

  const insert = db.prepare(`
    INSERT INTO bookings (
      code, room_id, check_in, check_out, nights, rooms_count, adults, children,
      include_breakfast, airport_pickup, room_subtotal, breakfast_total, pickup_total,
      tax_amount, total_amount, guest_name, guest_phone, guest_email, arrival_time,
      special_requests, status, payment_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pay_at_hotel')
  `);

  const result = insert.run(
    code,
    roomRow.id,
    check_in,
    check_out,
    nights,
    roomsNum,
    adultsNum,
    childrenNum,
    include_breakfast ? 1 : 0,
    airport_pickup ? 1 : 0,
    pricing.room_subtotal,
    pricing.breakfast_total,
    pricing.pickup_total,
    pricing.tax_amount,
    pricing.total_amount,
    nameClean,
    String(guest_phone).trim().slice(0, 24),
    emailClean,
    String(arrival_time || '12:00 PM – 3:00 PM').trim().slice(0, 60),
    String(special_requests || '').trim().slice(0, 500),
  );

  const saved = db
    .prepare(
      `SELECT b.*, r.name AS room_name, r.image_url AS room_image_url
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE b.id = ?`,
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ booking: serializeBooking(saved) });
});

app.get('/api/bookings/lookup', (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  const phone = cleanPhone(req.query.phone || '');
  if (!code || phone.length < 4) {
    return res.status(400).json({ error: 'Enter your booking code and phone number (last 4+ digits).' });
  }
  const row = db
    .prepare(
      `SELECT b.*, r.name AS room_name, r.image_url AS room_image_url
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE UPPER(b.code) = ?`,
    )
    .get(code);
  if (!row) {
    return res.status(404).json({ error: 'No booking found with that reference code.' });
  }
  const storedDigits = cleanPhone(row.guest_phone);
  if (!storedDigits.endsWith(phone.slice(-4))) {
    return res.status(403).json({ error: 'Phone number does not match this reservation.' });
  }
  res.json({ booking: serializeBooking(row) });
});

app.post('/api/bookings/:code/cancel', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const phone = cleanPhone(req.body?.phone || '');
  const row = db.prepare('SELECT * FROM bookings WHERE UPPER(code) = ?').get(code);
  if (!row) {
    return res.status(404).json({ error: 'Booking not found.' });
  }
  if (phone.length < 4 || !cleanPhone(row.guest_phone).endsWith(phone.slice(-4))) {
    return res.status(403).json({ error: 'Phone number verification failed.' });
  }
  if (row.status === 'cancelled') {
    return res.json({ ok: true, status: 'cancelled' });
  }
  db.prepare(
    `UPDATE bookings SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`,
  ).run(row.id);
  res.json({ ok: true, status: 'cancelled' });
});

/* ---------- Admin Auth ---------- */

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const admin = db.prepare('SELECT * FROM admins WHERE LOWER(email) = ?').get(email);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = signSessionToken({
    sub: admin.id,
    email: admin.email,
    name: admin.name,
  });
  setSessionCookie(res, token);
  res.json({
    admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
  });
});

app.post('/api/admin/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/admin/me', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session) return res.json({ authenticated: false, admin: null });
  const admin = db
    .prepare('SELECT id, name, email, role FROM admins WHERE id = ?')
    .get(session.sub);
  if (!admin) return res.json({ authenticated: false, admin: null });
  const r2 = getR2Config();
  res.json({
    authenticated: true,
    admin,
    storage: {
      mode: r2.enabled ? 'r2' : 'local',
      bucket: r2.enabled ? r2.bucket : null,
      publicUrl: r2.enabled ? r2.publicUrl : null,
    },
  });
});

/* ---------- Admin Dashboard ---------- */

app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);

  const totalUnitsRow = db
    .prepare('SELECT COALESCE(SUM(total_units), 0) AS total FROM rooms WHERE is_active = 1')
    .get();
  const totalUnits = Number(totalUnitsRow.total || 0);

  const occupiedTonightRow = db
    .prepare(
      `SELECT COALESCE(SUM(rooms_count), 0) AS occ FROM bookings
       WHERE status IN ('confirmed', 'checked_in')
         AND check_in <= ? AND check_out > ?`,
    )
    .get(today, today);
  const occupiedTonight = Number(occupiedTonightRow.occ || 0);

  const pendingCount = db
    .prepare(`SELECT COUNT(*) AS c FROM bookings WHERE status = 'pending'`)
    .get().c;

  const arrivalsToday = db
    .prepare(
      `SELECT COUNT(*) AS c FROM bookings
       WHERE check_in = ? AND status IN ('pending', 'confirmed', 'checked_in')`,
    )
    .get(today).c;

  const departuresToday = db
    .prepare(
      `SELECT COUNT(*) AS c FROM bookings
       WHERE check_out = ? AND status IN ('confirmed', 'checked_in', 'completed')`,
    )
    .get(today).c;

  const revenueRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount), 0) AS rev, COUNT(*) AS cnt
       FROM bookings
       WHERE status IN ('confirmed', 'checked_in', 'completed')`,
    )
    .get();

  const recentBookings = db
    .prepare(
      `SELECT b.*, r.name AS room_name, r.image_url AS room_image_url
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       ORDER BY b.created_at DESC, b.id DESC LIMIT 6`,
    )
    .all()
    .map(serializeBooking);

  const roomsSummary = db
    .prepare('SELECT * FROM rooms ORDER BY sort_order ASC, id ASC')
    .all()
    .map((row) => {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const booked = getBookedUnits(db, row.id, today, tomorrow);
      return {
        ...serializeRoom(row),
        booked_tonight: booked,
        available_tonight: Math.max(0, row.total_units - booked),
      };
    });

  const r2 = getR2Config();
  res.json({
    metrics: {
      total_units: totalUnits,
      occupied_tonight: occupiedTonight,
      occupancy_rate: totalUnits > 0 ? Math.round((occupiedTonight / totalUnits) * 100) : 0,
      pending_count: Number(pendingCount),
      arrivals_today: Number(arrivalsToday),
      departures_today: Number(departuresToday),
      confirmed_revenue: Number(revenueRow.rev || 0),
      confirmed_bookings: Number(revenueRow.cnt || 0),
    },
    recent_bookings: recentBookings,
    rooms_summary: roomsSummary,
    storage_mode: r2.enabled ? 'r2' : 'local',
    today,
  });
});

/* ---------- Admin Bookings ---------- */

app.get('/api/admin/bookings', requireAdmin, (req, res) => {
  const status = String(req.query.status || 'all').trim();
  const q = String(req.query.q || '').trim().toLowerCase();

  let sql = `
    SELECT b.*, r.name AS room_name, r.image_url AS room_image_url
    FROM bookings b JOIN rooms r ON r.id = b.room_id
    WHERE 1 = 1
  `;
  const params = [];

  if (status && status !== 'all') {
    sql += ' AND b.status = ?';
    params.push(status);
  }
  if (q) {
    sql += ' AND (LOWER(b.code) LIKE ? OR LOWER(b.guest_name) LIKE ? OR LOWER(b.guest_phone) LIKE ? OR LOWER(r.name) LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY b.created_at DESC, b.id DESC LIMIT 250';

  const rows = db.prepare(sql).all(...params);
  res.json({ bookings: rows.map(serializeBooking) });
});

app.patch('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Booking not found.' });

  const allowedStatuses = ['pending', 'confirmed', 'checked_in', 'completed', 'cancelled'];
  const allowedPayments = ['pay_at_hotel', 'partial', 'paid', 'refunded'];

  const nextStatus = req.body?.status && allowedStatuses.includes(req.body.status)
    ? req.body.status
    : existing.status;
  const nextPayment = req.body?.payment_status && allowedPayments.includes(req.body.payment_status)
    ? req.body.payment_status
    : existing.payment_status;
  const nextNotes = typeof req.body?.admin_notes === 'string'
    ? req.body.admin_notes.slice(0, 1000)
    : existing.admin_notes;

  db.prepare(
    `UPDATE bookings
     SET status = ?, payment_status = ?, admin_notes = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(nextStatus, nextPayment, nextNotes, id);

  const updated = db
    .prepare(
      `SELECT b.*, r.name AS room_name, r.image_url AS room_image_url
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE b.id = ?`,
    )
    .get(id);

  res.json({ booking: serializeBooking(updated) });
});

app.delete('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM bookings WHERE id = ?').run(id);
  res.json({ ok: true });
});

/* ---------- Admin Rooms ---------- */

app.get('/api/admin/rooms', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM rooms ORDER BY sort_order ASC, id ASC').all();
  res.json({ rooms: rows.map(serializeRoom) });
});

app.post('/api/admin/rooms', requireAdmin, (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Room name is required.' });

  const slug = slugify(b.slug || name);
  const amenities = Array.isArray(b.amenities)
    ? b.amenities.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const gallery = Array.isArray(b.gallery)
    ? b.gallery.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const imageUrl = String(b.image_url || gallery[0] || '/images/room-superior.webp').trim();
  if (!gallery.length) gallery.push(imageUrl);

  const result = db
    .prepare(
      `INSERT INTO rooms (
        slug, name, category, tagline, description, bed_type, area_sqft,
        max_adults, max_children, total_units, base_price, rack_price,
        image_url, gallery_json, amenities_json, badge, sort_order, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `${slug}-${crypto.randomInt(10, 99)}`,
      name,
      String(b.category || 'couple'),
      String(b.tagline || ''),
      String(b.description || ''),
      String(b.bed_type || 'Queen Bed'),
      Math.max(100, Number(b.area_sqft) || 220),
      Math.max(1, Number(b.max_adults) || 2),
      Math.max(0, Number(b.max_children) || 0),
      Math.max(1, Number(b.total_units) || 1),
      Math.max(100, Number(b.base_price) || 1299),
      Math.max(100, Number(b.rack_price) || Number(b.base_price) || 1799),
      imageUrl,
      JSON.stringify(gallery),
      JSON.stringify(amenities),
      String(b.badge || ''),
      Number(b.sort_order) || 10,
      b.is_active === false ? 0 : 1,
    );

  const created = db.prepare('SELECT * FROM rooms WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ room: serializeRoom(created) });
});

app.put('/api/admin/rooms/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Room not found.' });

  const b = req.body || {};
  const amenities = Array.isArray(b.amenities)
    ? b.amenities.map((s) => String(s).trim()).filter(Boolean)
    : JSON.parse(existing.amenities_json || '[]');
  const gallery = Array.isArray(b.gallery)
    ? b.gallery.map((s) => String(s).trim()).filter(Boolean)
    : JSON.parse(existing.gallery_json || '[]');
  const imageUrl = String(b.image_url ?? existing.image_url).trim();

  db.prepare(
    `UPDATE rooms SET
      name = ?, category = ?, tagline = ?, description = ?, bed_type = ?,
      area_sqft = ?, max_adults = ?, max_children = ?, total_units = ?,
      base_price = ?, rack_price = ?, image_url = ?, gallery_json = ?,
      amenities_json = ?, badge = ?, sort_order = ?, is_active = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    String(b.name ?? existing.name).trim(),
    String(b.category ?? existing.category),
    String(b.tagline ?? existing.tagline),
    String(b.description ?? existing.description),
    String(b.bed_type ?? existing.bed_type),
    Math.max(80, Number(b.area_sqft ?? existing.area_sqft)),
    Math.max(1, Number(b.max_adults ?? existing.max_adults)),
    Math.max(0, Number(b.max_children ?? existing.max_children)),
    Math.max(1, Number(b.total_units ?? existing.total_units)),
    Math.max(100, Number(b.base_price ?? existing.base_price)),
    Math.max(100, Number(b.rack_price ?? existing.rack_price)),
    imageUrl,
    JSON.stringify(gallery.length ? gallery : [imageUrl]),
    JSON.stringify(amenities),
    String(b.badge ?? existing.badge),
    Number(b.sort_order ?? existing.sort_order),
    b.is_active === undefined ? existing.is_active : b.is_active ? 1 : 0,
    id,
  );

  const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  res.json({ room: serializeRoom(updated) });
});

app.delete('/api/admin/rooms/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const refs = db
    .prepare('SELECT COUNT(*) AS c FROM bookings WHERE room_id = ?')
    .get(id).c;
  if (refs > 0) {
    // Preserve historical bookings by deactivating instead of breaking foreign keys
    db.prepare(`UPDATE rooms SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(id);
    return res.json({ ok: true, deactivated: true });
  }
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
  res.json({ ok: true });
});

/* ---------- Admin Uploads (Cloudflare R2 + Local Fallback) ---------- */

app.post('/api/admin/upload', requireAdmin, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please choose an image file to upload.' });
    }
    const uploaded = await uploadImageAuto({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      contentType: req.file.mimetype,
      uploadDir: UPLOAD_DIR,
    });
    res.status(201).json(uploaded);
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: err.message || 'Image upload failed.' });
  }
});

/* ---------- Admin Gallery ---------- */

app.get('/api/admin/gallery', requireAdmin, (_req, res) => {
  const items = db.prepare('SELECT * FROM gallery ORDER BY sort_order ASC, id DESC').all();
  res.json({ gallery: items });
});

app.post('/api/admin/gallery', requireAdmin, (req, res) => {
  const { title, category = 'rooms', caption = '', image_url, r2_key = '' } = req.body || {};
  if (!image_url) return res.status(400).json({ error: 'Image URL is required.' });
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM gallery').get().m;
  const result = db
    .prepare(
      'INSERT INTO gallery (title, category, caption, image_url, r2_key, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(
      String(title || 'BN Palace').trim(),
      String(category || 'rooms'),
      String(caption || '').trim(),
      String(image_url).trim(),
      String(r2_key || '').trim(),
      Number(maxOrder) + 1,
    );
  const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ item });
});

app.delete('/api/admin/gallery/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Gallery item not found.' });
  db.prepare('DELETE FROM gallery WHERE id = ?').run(id);
  // Only delete uploaded files inside uploads/ prefix, keep core seeded assets safe
  if (item.r2_key && item.r2_key.includes('/uploads/')) {
    deleteFromR2(item.r2_key).catch(() => {});
  }
  res.json({ ok: true });
});

/* ---------- Admin Reviews ---------- */

app.get('/api/admin/reviews', requireAdmin, (_req, res) => {
  const reviews = db.prepare('SELECT * FROM reviews ORDER BY id DESC').all();
  res.json({ reviews: reviews.map((r) => ({ ...r, is_featured: Boolean(r.is_featured) })) });
});

app.post('/api/admin/reviews', requireAdmin, (req, res) => {
  const { guest_name, origin = '', stay_type = 'Guest Stay', rating = 5, comment, is_featured = true } = req.body || {};
  if (!guest_name || !comment) {
    return res.status(400).json({ error: 'Guest name and comment are required.' });
  }
  const result = db
    .prepare(
      'INSERT INTO reviews (guest_name, origin, stay_type, rating, comment, is_featured) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(
      String(guest_name).trim(),
      String(origin).trim(),
      String(stay_type).trim(),
      Math.max(1, Math.min(5, Number(rating) || 5)),
      String(comment).trim(),
      is_featured ? 1 : 0,
    );
  const created = db.prepare('SELECT * FROM reviews WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ review: { ...created, is_featured: Boolean(created.is_featured) } });
});

app.delete('/api/admin/reviews/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM reviews WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- Admin Settings & Password ---------- */

app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  const r2 = getR2Config();
  res.json({
    settings: getSettingsMap(db),
    storage: {
      mode: r2.enabled ? 'r2' : 'local',
      bucket: r2.enabled ? r2.bucket : null,
      publicUrl: r2.enabled ? r2.publicUrl : null,
    },
  });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const allowedKeys = [
    'hotel_name',
    'hotel_group',
    'hotel_tagline',
    'hero_eyebrow',
    'hero_title',
    'hero_subtitle',
    'hero_image_url',
    'phone',
    'whatsapp',
    'email',
    'address_line1',
    'address_line2',
    'city_postal',
    'check_in_time',
    'check_out_time',
    'gst_percent',
    'breakfast_fee',
    'airport_pickup_fee',
    'rating_score',
    'rating_count',
    'announcement',
    'map_embed_url',
    'map_external_url',
  ];

  const upsert = db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  );

  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) {
      upsert.run(key, String(req.body[key] ?? '').trim());
    }
  }
  res.json({ settings: getSettingsMap(db) });
});

app.post('/api/admin/password', requireAdmin, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.sub);
  if (!admin || !verifyPassword(current_password || '', admin.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(
    hashPassword(new_password),
    admin.id,
  );
  res.json({ ok: true });
});

/* ---------- Static Files & SPA Routing ---------- */

app.use(
  '/uploads',
  express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }),
);

const staticRoot = fs.existsSync(DIST_DIR) ? DIST_DIR : PUBLIC_DIR;
app.use(
  '/assets',
  express.static(path.join(staticRoot, 'assets'), { maxAge: '365d', immutable: true }),
);
app.use(
  '/images',
  express.static(path.join(PUBLIC_DIR, 'images'), { maxAge: '30d' }),
);
app.use(express.static(staticRoot, { index: false, maxAge: '1h' }));

app.get(['/admin', '/admin/*'], (_req, res) => {
  const adminHtml = path.join(staticRoot, 'admin.html');
  res.sendFile(fs.existsSync(adminHtml) ? adminHtml : path.resolve('admin.html'));
});

app.get(['/room', '/room/*'], (_req, res) => {
  const roomHtml = path.join(staticRoot, 'room.html');
  res.sendFile(fs.existsSync(roomHtml) ? roomHtml : path.resolve('room.html'));
});

app.get(['/checkout', '/checkout/*'], (_req, res) => {
  const checkoutHtml = path.join(staticRoot, 'checkout.html');
  res.sendFile(fs.existsSync(checkoutHtml) ? checkoutHtml : path.resolve('checkout.html'));
});

app.get('*', (_req, res) => {
  const indexHtml = path.join(staticRoot, 'index.html');
  res.sendFile(fs.existsSync(indexHtml) ? indexHtml : path.resolve('index.html'));
});

// Express error handler
app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Image must be 10 MB or smaller.' });
  }
  console.error(err);
  res.status(400).json({ error: err.message || 'Request failed.' });
});

app.listen(PORT, '0.0.0.0', () => {
  const r2 = getR2Config();
  console.log(`BN Palace server listening on http://localhost:${PORT} (storage: ${r2.enabled ? 'Cloudflare R2' : 'local'})`);
});
