import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

function loadR2Manifest() {
  const manifestPath = path.resolve('server/r2-manifest.json');
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return {};
  }
}

export function assetUrl(manifest, filename) {
  return manifest[filename] || `/images/${filename}`;
}

export function initDatabase() {
  const dbPath = path.resolve(process.env.DB_PATH || './data/bnpalace.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'couple',
      tagline TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      bed_type TEXT NOT NULL DEFAULT 'Queen Bed',
      area_sqft INTEGER NOT NULL DEFAULT 220,
      max_adults INTEGER NOT NULL DEFAULT 2,
      max_children INTEGER NOT NULL DEFAULT 1,
      total_units INTEGER NOT NULL DEFAULT 4,
      base_price INTEGER NOT NULL DEFAULT 1299,
      rack_price INTEGER NOT NULL DEFAULT 1899,
      image_url TEXT NOT NULL,
      gallery_json TEXT NOT NULL DEFAULT '[]',
      amenities_json TEXT NOT NULL DEFAULT '[]',
      badge TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      room_id INTEGER NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      nights INTEGER NOT NULL,
      rooms_count INTEGER NOT NULL DEFAULT 1,
      adults INTEGER NOT NULL DEFAULT 2,
      children INTEGER NOT NULL DEFAULT 0,
      include_breakfast INTEGER NOT NULL DEFAULT 0,
      airport_pickup INTEGER NOT NULL DEFAULT 0,
      room_subtotal INTEGER NOT NULL,
      breakfast_total INTEGER NOT NULL DEFAULT 0,
      pickup_total INTEGER NOT NULL DEFAULT 0,
      tax_amount INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL,
      guest_name TEXT NOT NULL,
      guest_phone TEXT NOT NULL,
      guest_email TEXT NOT NULL DEFAULT '',
      arrival_time TEXT NOT NULL DEFAULT '12:00 PM – 3:00 PM',
      special_requests TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      payment_status TEXT NOT NULL DEFAULT 'pay_at_hotel',
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(room_id, check_in, check_out, status);
    CREATE INDEX IF NOT EXISTS idx_bookings_code ON bookings(code);

    CREATE TABLE IF NOT EXISTS gallery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'rooms',
      caption TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      r2_key TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guest_name TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT '',
      stay_type TEXT NOT NULL DEFAULT 'Verified Stay',
      rating REAL NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      is_featured INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const manifest = loadR2Manifest();

  // 1. Seed default admin if none exists
  const adminCount = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c;
  if (adminCount === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@bnpalacekolkata.com').trim().toLowerCase();
    const envPass = (process.env.ADMIN_PASSWORD || '').trim();
    const password = envPass || crypto.randomBytes(9).toString('base64url');
    const name = process.env.ADMIN_NAME || 'Patra Group Admin';
    db.prepare('INSERT INTO admins (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run(
      name,
      email,
      hashPassword(password),
      'owner',
    );
    if (!envPass) {
      console.log(`[FIRST BOOT] Created admin ${email} with generated password: ${password}`);
    }
  }

  // 2. Seed hotel settings (idempotent per key)
  const defaultSettings = {
    hotel_name: 'BN Palace',
    hotel_group: 'Patra Group',
    hotel_tagline: 'Quiet sanctuary by Belghoria Expressway, minutes from Kolkata Airport.',
    hero_eyebrow: 'Kolkata Airport · Bediapara',
    hero_title: 'Stillness, warmth, and an effortless stay.',
    hero_subtitle: 'Thoughtfully kept rooms near Netaji Subhash Chandra Bose International Airport. Book directly with BN Palace, Patra Group for transparent rates and personal care.',
    hero_image_url: assetUrl(manifest, 'hero.webp'),
    phone: '+91 93304 67877',
    whatsapp: '919330467877',
    email: 'reservations@bnpalacekolkata.com',
    address_line1: 'Plot No. 701, Sukanta Pally West, Near Matkal School',
    address_line2: 'Belghoria Expressway, Bediapara–Rabindra Nagar',
    city_postal: 'Kolkata, West Bengal 700065',
    check_in_time: '12:00 PM',
    check_out_time: '11:00 AM',
    gst_percent: '12',
    breakfast_fee: '199',
    airport_pickup_fee: '499',
    rating_score: '4.1',
    rating_count: '44',
    announcement: '',
    map_embed_url: 'https://www.openstreetmap.org/export/embed.html?bbox=88.395%2C22.642%2C88.425%2C22.662&layer=mapnik&marker=22.6525%2C88.4095',
    map_external_url: 'https://www.google.com/maps/search/?api=1&query=BN+PALACE+PATRA+GROUP+Sukanta+Pally+West+Kolkata+700065',
  };

  const upsertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, String(v));
  }

  // 3. Seed rooms if empty (using crisp restored photos from user's real BN Palace rooms on R2!)
  const roomCount = db.prepare('SELECT COUNT(*) AS c FROM rooms').get().c;
  if (roomCount === 0) {
    const rooms = [
      {
        slug: 'superior-queen',
        name: 'Superior Queen Room',
        category: 'couple',
        tagline: 'Sunlit corner calm with warm walnut joinery',
        description:
          'A quiet, immaculately maintained room featuring glossy marble flooring, golden cove ceiling lighting, crisp white cotton linens, a dedicated vanity mirror, electric kettle tea tray, and generous daylight.',
        bed_type: 'Queen Bed',
        area_sqft: 210,
        max_adults: 2,
        max_children: 1,
        total_units: 6,
        base_price: 1299,
        rack_price: 1799,
        image_url: assetUrl(manifest, 'room-superior.webp'),
        gallery: [
          assetUrl(manifest, 'room-superior.webp'),
          assetUrl(manifest, 'room-corner.webp'),
          assetUrl(manifest, 'bathroom.webp'),
        ],
        amenities: ['Air Conditioning', 'Free Wi-Fi', 'Smart LED TV', 'Tea & Kettle Tray', 'Attached Bath', 'Daily Housekeeping'],
        badge: 'Most Booked',
        sort_order: 1,
      },
      {
        slug: 'deluxe-king',
        name: 'Deluxe Room',
        category: 'couple',
        tagline: 'Refined space with espresso wood finishes',
        description:
          'Generously proportioned for unhurried rest. Dressed in crisp white sheets with espresso accents, a full-height wardrobe, warm cove illumination, flat-screen TV panel, and quiet street orientation.',
        bed_type: 'King Bed',
        area_sqft: 245,
        max_adults: 2,
        max_children: 1,
        total_units: 5,
        base_price: 1699,
        rack_price: 2299,
        image_url: assetUrl(manifest, 'room-deluxe.webp'),
        gallery: [
          assetUrl(manifest, 'room-deluxe.webp'),
          assetUrl(manifest, 'bathroom.webp'),
          assetUrl(manifest, 'breakfast.webp'),
        ],
        amenities: ['Air Conditioning', 'Free Wi-Fi', 'Full Wardrobe', 'Smart LED TV', 'Room Service', 'Complimentary Water'],
        badge: 'Guest Favourite',
        sort_order: 2,
      },
      {
        slug: 'executive-suite',
        name: 'Executive Suite',
        category: 'business',
        tagline: 'Backlit vanity, generous floorplan, serene lighting',
        description:
          'Tailored for business and airport transit travellers seeking quiet focus. Showcases custom patterned recessed ceilings, an illuminated tall vanity mirror, warm walnut headboard, in-room beverage station, and fast Wi-Fi.',
        bed_type: 'King Bed',
        area_sqft: 290,
        max_adults: 2,
        max_children: 1,
        total_units: 3,
        base_price: 2199,
        rack_price: 2899,
        image_url: assetUrl(manifest, 'room-executive.webp'),
        gallery: [
          assetUrl(manifest, 'room-executive.webp'),
          assetUrl(manifest, 'bathroom.webp'),
          assetUrl(manifest, 'reception.webp'),
        ],
        amenities: ['High-Speed Wi-Fi', 'Air Conditioning', 'LED Vanity Mirror', 'Tea & Kettle Station', 'Smart LED TV', 'Priority Check-in'],
        badge: 'Business Choice',
        sort_order: 3,
      },
      {
        slug: 'family-corner-suite',
        name: 'Signature Family Suite',
        category: 'family',
        tagline: 'Expansive sanctuary crafted for families & longer stays',
        description:
          'Our most serene suite with symmetrical warm-toned interiors, spacious luggage room, full-width wardrobe, illuminated dressing mirror, and dual bedside controls for effortless comfort.',
        bed_type: 'King Bed + Extra Mattress Option',
        area_sqft: 320,
        max_adults: 3,
        max_children: 2,
        total_units: 2,
        base_price: 2699,
        rack_price: 3499,
        image_url: assetUrl(manifest, 'room-family.webp'),
        gallery: [
          assetUrl(manifest, 'room-family.webp'),
          assetUrl(manifest, 'room-corner.webp'),
          assetUrl(manifest, 'bathroom.webp'),
          assetUrl(manifest, 'breakfast.webp'),
        ],
        amenities: ['Spacious Layout', 'Air Conditioning', 'Free Wi-Fi', 'Full Wardrobe', '24×7 Room Service', 'Family Friendly'],
        badge: 'Spacious Suite',
        sort_order: 4,
      },
    ];

    const insertRoom = db.prepare(`
      INSERT INTO rooms (
        slug, name, category, tagline, description, bed_type, area_sqft,
        max_adults, max_children, total_units, base_price, rack_price,
        image_url, gallery_json, amenities_json, badge, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of rooms) {
      insertRoom.run(
        r.slug,
        r.name,
        r.category,
        r.tagline,
        r.description,
        r.bed_type,
        r.area_sqft,
        r.max_adults,
        r.max_children,
        r.total_units,
        r.base_price,
        r.rack_price,
        r.image_url,
        JSON.stringify(r.gallery),
        JSON.stringify(r.amenities),
        r.badge,
        r.sort_order,
      );
    }
  }

  // 4. Seed gallery if empty
  const galleryCount = db.prepare('SELECT COUNT(*) AS c FROM gallery').get().c;
  if (galleryCount === 0) {
    const items = [
      {
        title: 'Arrival Courtyard',
        category: 'exterior',
        caption: 'Evening welcome at BN Palace, Sukanta Pally West near Belghoria Expressway.',
        file: 'hero.webp',
      },
      {
        title: 'Superior Queen Room',
        category: 'rooms',
        caption: 'Golden cove lighting, marble-finish floors, and sunlit window.',
        file: 'room-superior.webp',
      },
      {
        title: 'Deluxe Room',
        category: 'rooms',
        caption: 'Calm espresso and ivory interiors tailored for restful nights.',
        file: 'room-deluxe.webp',
      },
      {
        title: 'Executive Suite',
        category: 'rooms',
        caption: 'Backlit vanity mirror, curated art prints, and in-room tea station.',
        file: 'room-executive.webp',
      },
      {
        title: 'Sunlit Corner Room',
        category: 'rooms',
        caption: 'Dual-aspect natural light with quiet neighbourhood views.',
        file: 'room-corner.webp',
      },
      {
        title: 'Signature Family Suite',
        category: 'rooms',
        caption: 'Balanced, spacious room designed for families and extended visits.',
        file: 'room-family.webp',
      },
      {
        title: '24-Hour Reception',
        category: 'spaces',
        caption: 'Attentive Patra Group front desk open day and night for seamless arrivals.',
        file: 'reception.webp',
      },
      {
        title: 'Private En-Suite Bath',
        category: 'spaces',
        caption: 'Spotless modern bath fittings with hot water and fresh linens.',
        file: 'bathroom.webp',
      },
      {
        title: 'Morning Tea & Breakfast',
        category: 'dining',
        caption: 'Optional freshly brewed Darjeeling tea and morning breakfast service.',
        file: 'breakfast.webp',
      },
    ];

    const insertGallery = db.prepare(
      'INSERT INTO gallery (title, category, caption, image_url, r2_key, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    );
    items.forEach((item, idx) => {
      insertGallery.run(
        item.title,
        item.category,
        item.caption,
        assetUrl(manifest, item.file),
        `bn-palace/${item.file}`,
        idx + 1,
      );
    });
  }

  // 5. Seed grounded guest reviews if empty
  const reviewCount = db.prepare('SELECT COUNT(*) AS c FROM reviews').get().c;
  if (reviewCount === 0) {
    const reviews = [
      {
        guest_name: 'Arindam Chatterjee',
        origin: 'Siliguri',
        stay_type: 'Airport Transit',
        rating: 5,
        comment: 'Reaching the airport in under fifteen minutes made an early flight completely stress-free. Rooms are spotless, well-lit, and genuinely quiet.',
      },
      {
        guest_name: 'Priya & Suman Das',
        origin: 'Durgapur',
        stay_type: 'Family Stay',
        rating: 4.5,
        comment: 'Warm hospitality from the Patra Group team. Check-in was smooth even late at night, and the bed linens felt crisp and fresh.',
      },
      {
        guest_name: 'Rohan Malhotra',
        origin: 'New Delhi',
        stay_type: 'Business Visit',
        rating: 4.5,
        comment: 'Clean Executive Suite with reliable Wi-Fi, great cove lighting, and direct access to Belghoria Expressway. Excellent value near CCU.',
      },
    ];
    const insertReview = db.prepare(
      'INSERT INTO reviews (guest_name, origin, stay_type, rating, comment, is_featured) VALUES (?, ?, ?, ?, ?, 1)',
    );
    for (const rv of reviews) {
      insertReview.run(rv.guest_name, rv.origin, rv.stay_type, rv.rating, rv.comment);
    }
  }
}

export function getSettingsMap(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const row of rows) {
    out[row.key] = row.value;
  }
  return out;
}

export function serializeRoom(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    tagline: row.tagline,
    description: row.description,
    bed_type: row.bed_type,
    area_sqft: row.area_sqft,
    max_adults: row.max_adults,
    max_children: row.max_children,
    total_units: row.total_units,
    base_price: row.base_price,
    rack_price: row.rack_price,
    image_url: row.image_url,
    gallery: safeParseArray(row.gallery_json, [row.image_url]),
    amenities: safeParseArray(row.amenities_json, []),
    badge: row.badge,
    sort_order: row.sort_order,
    is_active: Boolean(row.is_active),
  };
}

function safeParseArray(raw, fallback) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function getBookedUnits(db, roomId, checkIn, checkOut) {
  // Overlapping reservation: existing.check_in < new.check_out AND existing.check_out > new.check_in
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(rooms_count), 0) AS booked
       FROM bookings
       WHERE room_id = ?
         AND status IN ('pending', 'confirmed', 'checked_in')
         AND check_in < ?
         AND check_out > ?`,
    )
    .get(roomId, checkOut, checkIn);
  return row ? Number(row.booked) : 0;
}
