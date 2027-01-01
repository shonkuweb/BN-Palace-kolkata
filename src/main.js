/* ==========================================================================
   BN Palace · Patra Group — Booking Frontend Controller
   Synced live with Express + SQLite API and Cloudflare R2 media URLs.
   ========================================================================== */

const STORAGE_KEY_REFS = 'bnp_saved_refs_v1';

const state = {
  settings: {},
  rooms: [],
  gallery: [],
  reviews: [],
  filter: 'all',
  galleryFilter: 'all',
  checkIn: '',
  checkOut: '',
  guests: 2,
  selectedRoom: null,
  detailRoom: null,
  detailPhotoIdx: 0,
  lightboxItems: [],
  lightboxIndex: 0,
  lastBooking: null,
};

/* ---------- Date & Formatting Helpers ---------- */

function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

function calcNights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  const a = new Date(`${checkIn}T00:00:00`).getTime();
  const b = new Date(`${checkOut}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function formatINR(num) {
  return `₹${Math.round(Number(num) || 0).toLocaleString('en-IN')}`;
}

function formatPrettyDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.hidden = true;
  }, 3200);
}

/* ---------- Modern Web Guidance: Dialog Light-Dismiss Fallback ---------- */

function initDialogFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    });
  }

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close-dialog]');
    if (!closer) return;
    const targetId = closer.getAttribute('data-close-dialog');
    const dialog = document.getElementById(targetId);
    if (dialog && dialog.open) dialog.close();
  });
}

/* ---------- Modern Web Guidance: :user-invalid ARIA Sync ---------- */

function initFormAriaSync() {
  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.classList.add('visually-hidden');
  document.body.append(announcer);

  let announceTimer;
  let announcedField;
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const spokenText = (node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) =>
      n.replaceWith(`${n.getAttribute('aria-label')}: `),
    );
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  const announceError = (el) => {
    const error = document.getElementById(el.dataset.error);
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + spokenText(error);
    }, 450);
  };

  const syncAria = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea') || !el.dataset.error) return;
    const invalid = CSS.supports('selector(:user-invalid)')
      ? el.matches(':user-invalid')
      : el.classList.contains('user-invalid-fallback');
    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  document.querySelectorAll('[data-error]').forEach((el) => syncAria(el));
  document.addEventListener('blur', (e) => syncAria(e.target, true), true);
  document.addEventListener('input', (e) => {
    if (e.target.hasAttribute?.('aria-invalid')) syncAria(e.target);
  });
  document.addEventListener(
    'invalid',
    (e) => {
      announced.add(e.target);
      syncAria(e.target);
    },
    true,
  );
}

/* ---------- Header, Dock & Scroll Reveals ---------- */

function initScrollEffects() {
  const header = document.getElementById('site-header');
  const hero = document.getElementById('top');
  const dock = document.getElementById('mobile-dock');

  const onScroll = () => {
    const y = window.scrollY;
    header.classList.toggle('is-scrolled', y > 36);
    if (dock && hero) {
      const heroBottom = hero.getBoundingClientRect().bottom;
      dock.classList.toggle('is-visible', heroBottom < 120);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const revealObs = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObs.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
  );
  document.querySelectorAll('.reveal').forEach((el) => revealObs.observe(el));

  const drawer = document.getElementById('mobile-drawer');
  const openBtn = document.getElementById('open-drawer-btn');
  if (openBtn && drawer) {
    openBtn.addEventListener('click', () => {
      openBtn.setAttribute('aria-expanded', 'true');
      drawer.showModal();
    });
    drawer.addEventListener('close', () => {
      openBtn.setAttribute('aria-expanded', 'false');
    });
  }
}

/* ---------- Segmented Control Gliding Thumb ---------- */

function moveSegmentedThumb(container) {
  const thumb = container.querySelector('.segmented-thumb');
  const active = container.querySelector('.segmented-btn.is-active');
  if (!thumb || !active) return;
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.transform = `translateX(${active.offsetLeft - 4}px)`;
}

function initFilterTabs() {
  const bindSegmented = (id, dataAttr, onSelect) => {
    const tabs = document.getElementById(id);
    if (!tabs) return;
    requestAnimationFrame(() => moveSegmentedThumb(tabs));
    window.addEventListener('resize', () => moveSegmentedThumb(tabs), { passive: true });
    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.segmented-btn');
      if (!btn) return;
      tabs.querySelectorAll('.segmented-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      moveSegmentedThumb(tabs);
      onSelect(btn.dataset[dataAttr] || 'all');
    });
  };

  bindSegmented('room-filter-tabs', 'category', (val) => {
    state.filter = val;
    renderRooms();
  });

  bindSegmented('gallery-filter-tabs', 'gcat', (val) => {
    state.galleryFilter = val;
    renderGallery();
  });
}

/* ---------- Saved Local Refs ---------- */

function getSavedRefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_REFS) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function addSavedRef(entry) {
  const refs = getSavedRefs().filter((r) => r.code !== entry.code);
  refs.unshift(entry);
  localStorage.setItem(STORAGE_KEY_REFS, JSON.stringify(refs.slice(0, 12)));
  updateSavedCountBadge();
}

function updateSavedCountBadge() {
  const count = getSavedRefs().length;
  const badge = document.getElementById('saved-bookings-count');
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

/* ---------- Render Settings, Rooms, Gallery, Reviews ---------- */

function applySettings(s) {
  state.settings = s;
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== '') el.textContent = val;
  };

  setText('header-hotel-name', s.hotel_name);
  setText('header-hotel-group', s.hotel_group);
  setText('footer-hotel-name', s.hotel_name);
  setText('footer-hotel-group', `${s.hotel_group} · Kolkata`);
  setText('hero-eyebrow', s.hero_eyebrow);
  setText('hero-title', s.hero_title);
  setText('hero-subtitle', s.hero_subtitle);
  setText('fact-rating', s.rating_score);
  setText('fact-rating-count', s.rating_count);
  setText('reviews-avg', s.rating_score);
  setText('reviews-count', s.rating_count);
  setText('fact-checkin', s.check_in_time);
  setText('fact-checkout', s.check_out_time);
  setText('policy-breakfast-fee', s.breakfast_fee);
  setText('policy-pickup-fee', s.airport_pickup_fee);
  setText('bk-breakfast-rate', s.breakfast_fee);
  setText('bk-pickup-rate', s.airport_pickup_fee);
  setText('loc-line1', s.address_line1);
  setText('loc-line2', s.address_line2);
  setText('loc-city', s.city_postal);

  if (s.hero_image_url) {
    const heroImg = document.getElementById('hero-img');
    if (heroImg && heroImg.src !== s.hero_image_url) heroImg.src = s.hero_image_url;
  }

  const telDigits = String(s.phone || '').replace(/[^+\d]/g, '');
  const waDigits = String(s.whatsapp || '919330467877').replace(/\D+/g, '');
  const callBtn = document.getElementById('loc-call-btn');
  if (callBtn && s.phone) {
    callBtn.href = `tel:${telDigits}`;
    callBtn.textContent = `Call ${s.phone}`;
  }
  const footerPhone = document.getElementById('footer-phone');
  if (footerPhone && s.phone) {
    footerPhone.href = `tel:${telDigits}`;
    footerPhone.textContent = s.phone;
  }
  const waBtn = document.getElementById('loc-whatsapp-btn');
  if (waBtn) {
    waBtn.href = `https://wa.me/${waDigits}?text=${encodeURIComponent('Hello BN Palace, I would like to enquire about room availability.')}`;
  }
  const dirBtn = document.getElementById('loc-directions-btn');
  if (dirBtn && s.map_external_url) dirBtn.href = s.map_external_url;
  const mapFrame = document.getElementById('map-iframe');
  if (mapFrame && s.map_embed_url && mapFrame.src !== s.map_embed_url) {
    mapFrame.src = s.map_embed_url;
  }
  const footerEmail = document.getElementById('footer-email');
  if (footerEmail && s.email) {
    footerEmail.href = `mailto:${s.email}`;
    footerEmail.textContent = s.email;
  }

  const annBar = document.getElementById('announcement-bar');
  if (annBar) {
    if (s.announcement && s.announcement.trim()) {
      annBar.textContent = s.announcement.trim();
      annBar.hidden = false;
      document.body.classList.add('has-announcement');
    } else {
      annBar.hidden = true;
      document.body.classList.remove('has-announcement');
    }
  }
}

function renderRooms() {
  const grid = document.getElementById('rooms-grid');
  if (!grid) return;

  const filtered = state.rooms.filter((r) =>
    state.filter === 'all' ? true : r.category === state.filter,
  );

  const minPrice = state.rooms.reduce((min, r) => Math.min(min, r.base_price), Infinity);
  if (Number.isFinite(minPrice)) {
    const dockPrice = document.getElementById('dock-min-price');
    if (dockPrice) dockPrice.textContent = formatINR(minPrice);
  }

  if (!filtered.length) {
    grid.innerHTML = `<p class="section-note">No rooms in this category right now. Switch to <strong>All</strong> to view available suites.</p>`;
    return;
  }

  const nights = calcNights(state.checkIn, state.checkOut);

  grid.innerHTML = filtered
    .map((room) => {
      const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
      const soldOut = avail <= 0;
      const isLow = avail > 0 && avail <= 2;
      const stayTotal = nights > 0 ? room.base_price * nights : room.base_price;
      const chips = (room.amenities || []).slice(0, 4);

      return `
        <article class="room-card">
          <button
            type="button"
            class="room-card-media"
            data-room-detail="${room.id}"
            aria-label="Inspect ${escapeHtml(room.name)}"
          >
            <img
              src="${escapeHtml(room.image_url)}"
              alt="${escapeHtml(room.name)} at BN Palace Kolkata"
              width="1152"
              height="864"
              loading="lazy"
            />
            ${room.badge ? `<span class="room-badge">${escapeHtml(room.badge)}</span>` : ''}
            <span class="room-avail-pill ${soldOut ? 'is-soldout' : isLow ? 'is-low' : ''}">
              ${soldOut ? 'Sold Out' : isLow ? `Only ${avail} left` : `${avail} available`}
            </span>
          </button>

          <div class="room-card-body">
            <div>
              <div class="room-title-row">
                <h3 class="room-name">${escapeHtml(room.name)}</h3>
              </div>
              <p class="room-specs">${room.area_sqft} sq ft · ${escapeHtml(room.bed_type)} · Up to ${room.max_adults + room.max_children} guests</p>
            </div>

            <p class="room-tagline">${escapeHtml(room.tagline || room.description)}</p>

            <ul class="room-chips">
              ${chips.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
            </ul>

            <div class="room-card-footer">
              <div class="room-price-block">
                <div class="room-price-line">
                  <span class="room-price-now">${formatINR(room.base_price)}</span>
                  ${room.rack_price > room.base_price ? `<span class="room-price-rack">${formatINR(room.rack_price)}</span>` : ''}
                </div>
                <span class="room-price-unit">
                  ${nights > 1 ? `per night · ${formatINR(stayTotal)} for ${nights} nights` : 'per night · excl. taxes'}
                </span>
              </div>

              <div class="room-card-actions">
                <button type="button" class="btn-text" data-room-detail="${room.id}">Details</button>
                <button
                  type="button"
                  class="btn-pill btn-pill-primary btn-sm"
                  data-book-room="${room.id}"
                  ${soldOut ? 'disabled' : ''}
                >
                  ${soldOut ? 'Unavailable' : 'Reserve'}
                </button>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function getFilteredGallery() {
  return state.gallery.filter((item) =>
    state.galleryFilter === 'all' ? true : item.category === state.galleryFilter,
  );
}

function renderGallery() {
  const grid = document.getElementById('gallery-grid');
  if (!grid) return;
  const items = getFilteredGallery();
  const note = document.getElementById('gallery-count-note');
  if (note) {
    note.textContent = `${items.length} photograph${items.length === 1 ? '' : 's'} · Tap any image for full screen`;
  }

  if (!items.length) {
    grid.innerHTML = `<p class="section-note">No photographs in this category yet.</p>`;
    return;
  }

  grid.innerHTML = items
    .map((item, idx) => {
      const spanClass =
        state.galleryFilter === 'all'
          ? idx === 0
            ? 'is-feature'
            : idx === 5
              ? 'is-wide'
              : ''
          : idx === 0 && items.length >= 3
            ? 'is-feature'
            : '';
      return `
      <button type="button" class="gallery-tile ${spanClass}" data-lightbox-index="${idx}" aria-label="View ${escapeHtml(item.title)}">
        <img
          src="${escapeHtml(item.image_url)}"
          alt="${escapeHtml(item.title)} — ${escapeHtml(item.caption || 'BN Palace Kolkata')}"
          width="1152"
          height="864"
          loading="lazy"
        />
        <span class="gallery-expand-btn" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6" />
          </svg>
        </span>
        <span class="gallery-overlay">
          <span class="gallery-cat-label">${escapeHtml(item.category || 'hotel')}</span>
          <strong>${escapeHtml(item.title)}</strong>
          ${item.caption ? `<span class="gallery-cap">${escapeHtml(item.caption)}</span>` : ''}
        </span>
      </button>
    `;
    })
    .join('');
}

function renderReviews() {
  const grid = document.getElementById('reviews-grid');
  if (!grid) return;
  grid.innerHTML = state.reviews
    .slice(0, 3)
    .map((rv) => {
      const starsCount = Math.max(1, Math.min(5, Math.round(Number(rv.rating) || 5)));
      const stars = '★'.repeat(starsCount) + '☆'.repeat(5 - starsCount);
      return `
        <article class="review-card">
          <div class="review-stars" aria-label="${rv.rating} out of 5 stars">${stars}</div>
          <p class="review-quote">“${escapeHtml(rv.comment)}”</p>
          <div class="review-author">
            <strong>${escapeHtml(rv.guest_name)}</strong>
            <span>${escapeHtml(rv.stay_type)}${rv.origin ? ` · ${escapeHtml(rv.origin)}` : ''}</span>
          </div>
        </article>
      `;
    })
    .join('');
}

/* ---------- Data Loading & Availability Sync ---------- */

async function loadBootstrap() {
  const grid = document.getElementById('rooms-grid');
  if (grid && !state.rooms.length) {
    grid.innerHTML = '<div class="skeleton-card"></div><div class="skeleton-card"></div>';
  }
  const params = new URLSearchParams();
  if (state.checkIn && state.checkOut) {
    params.set('checkIn', state.checkIn);
    params.set('checkOut', state.checkOut);
  }
  const res = await fetch(`/api/bootstrap?${params.toString()}`);
  if (!res.ok) throw new Error('Unable to load hotel details.');
  const data = await res.json();
  state.rooms = data.rooms || [];
  state.gallery = data.gallery || [];
  state.reviews = data.reviews || [];
  applySettings(data.settings || {});
  renderRooms();
  renderGallery();
  renderReviews();
}

async function refreshAvailability(scrollToRooms = false) {
  const nights = calcNights(state.checkIn, state.checkOut);
  const note = document.getElementById('rooms-availability-note');
  if (nights < 1) {
    if (note) note.hidden = true;
    showToast('Check-out date must be after check-in date.');
    return;
  }

  const params = new URLSearchParams({
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    guests: String(state.guests),
  });
  const res = await fetch(`/api/rooms?${params.toString()}`);
  if (res.ok) {
    const data = await res.json();
    state.rooms = data.rooms || [];
    renderRooms();
    const summary = document.getElementById('booking-bar-summary');
    if (summary) {
      summary.textContent = `Showing live availability for ${formatPrettyDate(state.checkIn)} – ${formatPrettyDate(state.checkOut)} · ${nights} night${nights > 1 ? 's' : ''}, ${state.guests} guest${state.guests > 1 ? 's' : ''}`;
    }
    if (note) {
      const availableTotal = state.rooms.reduce((s, r) => s + (r.available_units || 0), 0);
      note.textContent = `Live availability: ${availableTotal} rooms open for ${formatPrettyDate(state.checkIn)} → ${formatPrettyDate(state.checkOut)} (${nights} night${nights > 1 ? 's' : ''}).`;
      note.hidden = false;
    }
  }
  if (scrollToRooms) {
    document.getElementById('rooms')?.scrollIntoView({ behavior: 'smooth' });
  }
}

/* ---------- Room Detail Modal ---------- */

function getAmenityIcon(label) {
  const s = String(label || '').toLowerCase();
  if (s.includes('wi-fi') || s.includes('wifi')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12.5a11 11 0 0 1 14 0M8.5 16a6 6 0 0 1 7 0M12 19.5h.01"/></svg>';
  }
  if (s.includes('air') || s.includes('ac')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12h16M7 8h10M8 16h8M6 19l-1 2M12 19v2M18 19l1 2"/></svg>';
  }
  if (s.includes('tv')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  }
  if (s.includes('tea') || s.includes('kettle') || s.includes('beverage') || s.includes('water')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>';
  }
  if (s.includes('bath') || s.includes('shower')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4ZM6 12V6a2 2 0 0 1 4 0"/></svg>';
  }
  if (s.includes('wardrobe') || s.includes('layout') || s.includes('spacious')) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v18M9 11h1M14 11h1"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
}

function renderRoomDetailContent(room, photoIdx = 0) {
  const body = document.getElementById('room-detail-content');
  const gallery = (room.gallery?.length ? room.gallery : [room.image_url]).filter(Boolean);
  state.detailRoom = room;
  state.detailPhotoIdx = ((photoIdx % gallery.length) + gallery.length) % gallery.length;

  const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
  const soldOut = avail <= 0;
  const isLow = avail > 0 && avail <= 2;
  const nights = Math.max(1, calcNights(state.checkIn, state.checkOut));
  const savings = room.rack_price > room.base_price ? room.rack_price - room.base_price : 0;
  const waDigits = String(state.settings.whatsapp || '919330467877').replace(/\D+/g, '');
  const waAsk = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hello BN Palace, I have a question about the ${room.name} (${formatPrettyDate(state.checkIn)} – ${formatPrettyDate(state.checkOut)}).`,
  )}`;

  body.innerHTML = `
    <div class="rd-media-col">
      <div class="rd-stage" id="rd-stage" role="button" tabindex="0" aria-label="Open full-screen photo viewer">
        <img id="rd-main-img" src="${escapeHtml(gallery[state.detailPhotoIdx])}" alt="${escapeHtml(room.name)} photograph ${state.detailPhotoIdx + 1}" />
        ${gallery.length > 1 ? `
          <button type="button" class="rd-stage-nav rd-stage-prev" id="rd-prev" aria-label="Previous room photo">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          </button>
          <button type="button" class="rd-stage-nav rd-stage-next" id="rd-next" aria-label="Next room photo">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
          </button>
        ` : ''}
        <span class="rd-photo-count" id="rd-photo-count">${state.detailPhotoIdx + 1} / ${gallery.length}</span>
      </div>

      ${gallery.length > 1 ? `
        <div class="rd-thumbs" id="rd-thumbs">
          ${gallery
            .map(
              (url, i) => `
            <button type="button" class="rd-thumb ${i === state.detailPhotoIdx ? 'is-active' : ''}" data-rd-thumb="${i}" aria-label="View photo ${i + 1}">
              <img src="${escapeHtml(url)}" alt="" />
            </button>
          `,
            )
            .join('')}
        </div>
      ` : ''}

      <div class="rd-other-rooms">
        <span class="rd-other-label">Compare</span>
        ${state.rooms
          .map(
            (r) => `
          <button type="button" class="rd-switch-pill ${r.id === room.id ? 'is-active' : ''}" data-rd-switch="${r.id}">
            ${escapeHtml(r.name.replace(' Room', '').replace('Signature ', ''))}
          </button>
        `,
          )
          .join('')}
      </div>
    </div>

    <div class="rd-info-col">
      <div class="rd-scroll">
        <div class="rd-top-meta">
          <p class="eyebrow" style="margin:0;">${escapeHtml(room.category)} Suite</p>
          <span class="rd-live-dot ${soldOut ? 'is-soldout' : isLow ? 'is-low' : ''}">
            ${soldOut ? 'Sold Out' : isLow ? `Only ${avail} left` : `${avail} available`}
          </span>
        </div>

        <h1 class="modal-title" id="room-detail-title">${escapeHtml(room.name)}</h1>
        ${room.tagline ? `<p class="rd-tagline">${escapeHtml(room.tagline)}</p>` : ''}

        <div class="rd-spec-grid">
          <div class="rd-spec-tile"><span>Floor Area</span><strong>${room.area_sqft} sq ft</strong></div>
          <div class="rd-spec-tile"><span>Bedding</span><strong>${escapeHtml(room.bed_type)}</strong></div>
          <div class="rd-spec-tile"><span>Occupancy</span><strong>Up to ${room.max_adults + room.max_children} guests</strong></div>
          <div class="rd-spec-tile"><span>Check-in / Out</span><strong>${escapeHtml(state.settings.check_in_time || '12:00 PM')} / ${escapeHtml(state.settings.check_out_time || '11:00 AM')}</strong></div>
        </div>

        <p class="rd-desc">${escapeHtml(room.description)}</p>

        <h2 class="rd-subhead">In-Room Comforts</h2>
        <ul class="rd-amenity-grid">
          ${(room.amenities || []).map((a) => `<li>${getAmenityIcon(a)}<span>${escapeHtml(a)}</span></li>`).join('')}
        </ul>

        <div class="rd-perks">
          <span><svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>Direct rate · Pay at hotel on check-in (zero advance)</span>
          <span><svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>Free cancellation prior to arrival day</span>
          <span><svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>5 km from Kolkata Airport (CCU) · 24×7 front desk</span>
        </div>
      </div>

      <div class="rd-action-bar">
        <div class="room-price-block">
          <div class="room-price-line">
            <span class="room-price-now">${formatINR(room.base_price)}</span>
            ${room.rack_price > room.base_price ? `<span class="room-price-rack">${formatINR(room.rack_price)}</span>` : ''}
            ${savings > 0 ? `<span class="rd-save-pill">Save ${formatINR(savings)}</span>` : ''}
          </div>
          <span class="room-price-unit">per night${nights > 1 ? ` · ${formatINR(room.base_price * nights)} for ${nights}n` : ' · excl. GST'}</span>
        </div>

        <div class="rd-btns">
          <a href="${waAsk}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-outline btn-sm">Ask</a>
          <button type="button" class="btn-pill btn-pill-primary btn-sm" id="detail-reserve-btn" ${soldOut ? 'disabled' : ''}>
            ${soldOut ? 'Sold Out' : 'Reserve →'}
          </button>
        </div>
      </div>
    </div>
  `;

  const swapPhoto = (idx) => {
    state.detailPhotoIdx = ((idx % gallery.length) + gallery.length) % gallery.length;
    const img = body.querySelector('#rd-main-img');
    img.src = gallery[state.detailPhotoIdx];
    img.alt = `${room.name} photograph ${state.detailPhotoIdx + 1}`;
    const count = body.querySelector('#rd-photo-count');
    if (count) count.textContent = `${state.detailPhotoIdx + 1} / ${gallery.length}`;
    body.querySelectorAll('[data-rd-thumb]').forEach((t, i) =>
      t.classList.toggle('is-active', i === state.detailPhotoIdx),
    );
  };

  body.querySelector('#rd-prev')?.addEventListener('click', (e) => {
    e.stopPropagation();
    swapPhoto(state.detailPhotoIdx - 1);
  });
  body.querySelector('#rd-next')?.addEventListener('click', (e) => {
    e.stopPropagation();
    swapPhoto(state.detailPhotoIdx + 1);
  });
  body.querySelectorAll('[data-rd-thumb]').forEach((btn) =>
    btn.addEventListener('click', () => swapPhoto(Number(btn.dataset.rdThumb))),
  );
  body.querySelector('#rd-stage')?.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    openLightboxWithItems(
      gallery.map((url, i) => ({
        image_url: url,
        title: room.name,
        category: room.category,
        caption: `${room.tagline || room.bed_type} · Photo ${i + 1} of ${gallery.length}`,
      })),
      state.detailPhotoIdx,
    );
  });
  body.querySelectorAll('[data-rd-switch]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const next = state.rooms.find((r) => r.id === Number(btn.dataset.rdSwitch));
      if (next) renderRoomDetailContent(next, 0);
    }),
  );
  body.querySelector('#detail-reserve-btn')?.addEventListener('click', () => {
    document.getElementById('room-detail-dialog').close();
    openBookingModal(room.id);
  });
}

function openRoomDetail(roomId) {
  const room = state.rooms.find((r) => r.id === Number(roomId));
  if (!room) return;
  renderRoomDetailContent(room, 0);
  document.getElementById('room-detail-dialog').showModal();
}

/* ---------- 10x Checkout Flow ---------- */

function getPricingFromBookingModal() {
  const room = state.selectedRoom;
  if (!room) return null;
  const checkIn = document.getElementById('bk-checkin').value;
  const checkOut = document.getElementById('bk-checkout').value;
  const nights = calcNights(checkIn, checkOut);
  const roomsCount = Math.max(1, Number(document.getElementById('bk-rooms').value) || 1);
  const adults = Math.max(1, Number(document.getElementById('bk-adults').value) || 2);
  const children = Math.max(0, Number(document.getElementById('bk-children').value) || 0);
  const includeBreakfast = document.getElementById('bk-breakfast').checked;
  const airportPickup = document.getElementById('bk-pickup').checked;

  const gstPct = Math.max(0, Number(state.settings.gst_percent ?? 12));
  const breakfastFee = Math.max(0, Number(state.settings.breakfast_fee ?? 199));
  const pickupFee = Math.max(0, Number(state.settings.airport_pickup_fee ?? 499));

  const billNights = Math.max(1, nights);
  const roomSubtotal = room.base_price * billNights * roomsCount;
  const rackSubtotal = Math.max(room.rack_price || room.base_price, room.base_price) * billNights * roomsCount;
  const savingsAmount = Math.max(0, rackSubtotal - roomSubtotal);
  const breakfastPotential = breakfastFee * adults * billNights;
  const breakfastTotal = includeBreakfast ? breakfastPotential : 0;
  const pickupTotal = airportPickup ? pickupFee : 0;
  const taxable = roomSubtotal + breakfastTotal;
  const taxAmount = Math.round((taxable * gstPct) / 100);
  const totalAmount = taxable + pickupTotal + taxAmount;

  return {
    checkIn,
    checkOut,
    nights,
    billNights,
    roomsCount,
    adults,
    children,
    includeBreakfast,
    airportPickup,
    gstPct,
    breakfastFee,
    pickupFee,
    breakfastPotential,
    roomSubtotal,
    savingsAmount,
    breakfastTotal,
    pickupTotal,
    taxAmount,
    totalAmount,
  };
}

function updateStepperBounds() {
  const room = state.selectedRoom;
  const avail = room
    ? typeof room.available_units === 'number'
      ? Math.max(1, room.available_units)
      : Math.max(1, room.total_units)
    : 4;

  const hint = document.getElementById('bk-avail-hint');
  if (hint && room) {
    const rawAvail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
    hint.textContent = rawAvail <= 2 ? `Only ${rawAvail} suite${rawAvail === 1 ? '' : 's'} left` : `${rawAvail} open`;
  }

  const bounds = {
    'bk-rooms': { min: 1, max: Math.min(10, avail) },
    'bk-adults': { min: 1, max: 12 },
    'bk-children': { min: 0, max: 8 },
  };

  for (const [id, { min, max }] of Object.entries(bounds)) {
    const input = document.getElementById(id);
    const out = document.getElementById(`${id}-out`);
    let val = Number(input.value) || min;
    val = Math.min(max, Math.max(min, val));
    input.value = String(val);
    if (out) out.textContent = String(val);

    document.querySelectorAll(`[data-step-target="${id}"]`).forEach((btn) => {
      const dir = Number(btn.dataset.stepDir);
      btn.disabled = (dir < 0 && val <= min) || (dir > 0 && val >= max);
    });
  }
}

function renderFareSummary() {
  updateStepperBounds();
  const p = getPricingFromBookingModal();
  if (!p) return;

  // Update add-on live price badges
  const bfTag = document.getElementById('bk-breakfast-live');
  if (bfTag) bfTag.textContent = `+${formatINR(p.breakfastPotential)}`;
  const pkTag = document.getElementById('bk-pickup-live');
  if (pkTag) pkTag.textContent = `+${formatINR(p.pickupFee)}`;

  // Highlight active duration preset pill
  document.querySelectorAll('[data-nights-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.nightsPreset) === p.nights);
  });

  const html = `
    <div class="fare-row">
      <span>${formatINR(state.selectedRoom.base_price)} × ${p.billNights} night${p.billNights > 1 ? 's' : ''} × ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}</span>
      <strong>${formatINR(p.roomSubtotal)}</strong>
    </div>
    ${p.breakfastTotal > 0 ? `<div class="fare-row"><span>Breakfast (${p.adults} adult${p.adults > 1 ? 's' : ''} × ${p.billNights}n)</span><strong>${formatINR(p.breakfastTotal)}</strong></div>` : ''}
    ${p.pickupTotal > 0 ? `<div class="fare-row"><span>Airport pickup (CCU)</span><strong>${formatINR(p.pickupTotal)}</strong></div>` : ''}
    <div class="fare-row">
      <span>GST (${p.gstPct}%)</span>
      <strong>${formatINR(p.taxAmount)}</strong>
    </div>
    <div class="fare-row is-total">
      <span>Total payable at hotel</span>
      <span>${formatINR(p.totalAmount)}</span>
    </div>
  `;

  ['bk-fare-breakdown', 'bk-fare-breakdown-2'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  });

  ['bk-savings-banner', 'bk-savings-banner-2'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (p.savingsAmount > 0) {
      el.textContent = `Direct booking perk · You save ${formatINR(p.savingsAmount)} vs rack rate`;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });

  const recap = document.getElementById('bk-stay-recap');
  if (recap) {
    recap.innerHTML = `
      <div>
        <strong>${escapeHtml(state.selectedRoom.name)}</strong> · ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}
        <br />
        <span>${formatPrettyDate(p.checkIn)} → ${formatPrettyDate(p.checkOut)} (${p.billNights}n) · ${p.adults} adult${p.adults > 1 ? 's' : ''}${p.children ? `, ${p.children} child` : ''}</span>
      </div>
      <button type="button" class="btn-link" id="recap-edit-btn">Edit</button>
    `;
    recap.querySelector('#recap-edit-btn')?.addEventListener('click', () => setBookingStep(1));
  }
}

function renderRoomPreviewCard(room) {
  document.getElementById('bk-room-preview').innerHTML = `
    <img src="${escapeHtml(room.image_url)}" alt="${escapeHtml(room.name)}" />
    <div>
      <h3>${escapeHtml(room.name)}</h3>
      <p>${formatINR(room.base_price)} / night · ${escapeHtml(room.bed_type)} · ${room.area_sqft} sq ft</p>
    </div>
  `;
}

function setBookingStep(step) {
  const s1 = document.getElementById('booking-step-1');
  const s2 = document.getElementById('booking-step-2');
  const s3 = document.getElementById('booking-step-3');
  const label = document.getElementById('booking-step-label');
  const title = document.getElementById('booking-dialog-title');

  s1.hidden = step !== 1;
  s2.hidden = step !== 2;
  s3.hidden = step !== 3;

  [1, 2, 3].forEach((n) => {
    const el = document.getElementById(`stepper-${n}`);
    if (!el) return;
    el.classList.toggle('is-active', n === step);
    el.classList.toggle('is-done', n < step);
    if (n === step) el.setAttribute('aria-current', 'step');
    else el.removeAttribute('aria-current');
  });

  const fill1 = document.getElementById('stepper-fill-1');
  const fill2 = document.getElementById('stepper-fill-2');
  if (fill1) fill1.style.width = step >= 2 ? '100%' : '0%';
  if (fill2) fill2.style.width = step >= 3 ? '100%' : '0%';

  if (step === 1) {
    label.textContent = 'Direct Reservation · Step 1 of 2';
    title.textContent = 'Craft your stay';
  } else if (step === 2) {
    label.textContent = 'Direct Reservation · Step 2 of 2';
    title.textContent = 'Guest details';
    document.getElementById('guest-name')?.focus();
  } else {
    label.textContent = 'Booking Confirmed · BN Palace';
    title.textContent = 'Your boarding pass';
  }

  document.getElementById('booking-dialog').scrollTo({ top: 0, behavior: 'smooth' });
}

function openBookingModal(roomId) {
  const room = state.rooms.find((r) => r.id === Number(roomId));
  if (!room) return;
  state.selectedRoom = room;

  renderRoomPreviewCard(room);

  const select = document.getElementById('bk-room-select');
  if (select) {
    select.innerHTML = state.rooms
      .map((r) => {
        const diff = r.base_price - room.base_price;
        const diffLabel = r.id === room.id ? 'Selected' : diff > 0 ? `+${formatINR(diff)}/n` : `-${formatINR(Math.abs(diff))}/n`;
        const avail = typeof r.available_units === 'number' ? r.available_units : r.total_units;
        return `<option value="${r.id}" ${r.id === room.id ? 'selected' : ''} ${avail <= 0 ? 'disabled' : ''}>${escapeHtml(r.name)} — ${formatINR(r.base_price)}/n (${avail <= 0 ? 'Sold out' : diffLabel})</option>`;
      })
      .join('');
  }

  document.getElementById('bk-checkin').value = state.checkIn;
  document.getElementById('bk-checkout').value = state.checkOut;
  document.getElementById('bk-adults').value = String(Math.min(12, Math.max(1, state.guests)));
  document.getElementById('bk-children').value = '0';
  document.getElementById('bk-rooms').value = '1';
  document.getElementById('bk-step1-error').hidden = true;
  document.getElementById('bk-submit-error').hidden = true;

  renderFareSummary();
  setBookingStep(1);
  document.getElementById('booking-dialog').showModal();
}

function buildWhatsappUrl(booking) {
  const wa = String(state.settings.whatsapp || '919330467877').replace(/\D+/g, '');
  const lines = [
    `Hello BN Palace, Patra Group!`,
    `Please confirm my reservation:`,
    `• Ref: ${booking.code}`,
    `• Room: ${booking.room_name} (${booking.rooms_count} room)`,
    `• Check-in: ${formatPrettyDate(booking.check_in)}`,
    `• Check-out: ${formatPrettyDate(booking.check_out)} (${booking.nights} night${booking.nights > 1 ? 's' : ''})`,
    `• Guests: ${booking.adults} adult${booking.adults > 1 ? 's' : ''}${booking.children ? `, ${booking.children} child` : ''}`,
    `• Arrival: ${booking.arrival_time || '12:00 PM – 3:00 PM'}`,
    `• Name: ${booking.guest_name}`,
    `• Phone: ${booking.guest_phone}`,
    `• Total (Pay at Hotel): ${formatINR(booking.total_amount)}`,
  ];
  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function downloadBookingIcs(booking) {
  const cleanDate = (iso) => String(iso).replace(/-/g, '');
  const address = `${state.settings.address_line1 || 'Plot No. 701, Sukanta Pally West'}, ${state.settings.address_line2 || 'Belghoria Expressway'}, ${state.settings.city_postal || 'Kolkata 700065'}`;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BN Palace Patra Group//Booking//EN',
    'BEGIN:VEVENT',
    `UID:${booking.code}@bnpalacekolkata.com`,
    `DTSTART;VALUE=DATE:${cleanDate(booking.check_in)}`,
    `DTEND;VALUE=DATE:${cleanDate(booking.check_out)}`,
    `SUMMARY:Stay at BN Palace (${booking.room_name})`,
    `LOCATION:${address}`,
    `DESCRIPTION:Ref: ${booking.code} | Guest: ${booking.guest_name} | Total (Pay at Hotel): INR ${booking.total_amount}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BN-Palace-${booking.code}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function renderConfirmationPass(booking) {
  const body = document.getElementById('booking-confirmation-body');
  body.innerHTML = `
    <div class="bp-hero">
      <div class="bp-check" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2>Reservation Received</h2>
      <p>Saved directly to our front desk ledger. No prepayment needed — pay at the hotel upon arrival.</p>
      <button type="button" class="bp-ref-btn" id="bp-copy-ref" title="Copy booking reference">
        <span>${escapeHtml(booking.code)}</span>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
      </button>
    </div>

    <div class="bp-tear" aria-hidden="true"><span class="bp-tear-left"></span></div>

    <div class="bp-body">
      <div class="bp-timeline">
        <div>
          <small>Check-in</small>
          <strong>${formatPrettyDate(booking.check_in)}</strong>
          <span>From ${escapeHtml(state.settings.check_in_time || '12:00 PM')}</span>
        </div>
        <span class="bp-nights-pill">${booking.nights} night${booking.nights > 1 ? 's' : ''}</span>
        <div>
          <small>Check-out</small>
          <strong>${formatPrettyDate(booking.check_out)}</strong>
          <span>Until ${escapeHtml(state.settings.check_out_time || '11:00 AM')}</span>
        </div>
      </div>

      <dl class="pass-grid">
        <div><dt>Guest</dt><dd>${escapeHtml(booking.guest_name)}</dd></div>
        <div><dt>Phone</dt><dd>${escapeHtml(booking.guest_phone)}</dd></div>
        <div><dt>Suite</dt><dd>${escapeHtml(booking.room_name)} × ${booking.rooms_count}</dd></div>
        <div><dt>Guests</dt><dd>${booking.adults} adult${booking.adults > 1 ? 's' : ''}${booking.children ? `, ${booking.children} child` : ''}</dd></div>
        <div><dt>Arrival Window</dt><dd>${escapeHtml(booking.arrival_time)}</dd></div>
        <div><dt>Total Payable</dt><dd>${formatINR(booking.total_amount)} (incl. GST)</dd></div>
      </dl>

      <div class="pass-actions">
        <a class="btn-pill btn-pill-primary" href="${buildWhatsappUrl(booking)}" target="_blank" rel="noopener noreferrer">
          Confirm on WhatsApp
        </a>
        <button type="button" class="btn-pill btn-pill-outline" id="pass-ics-btn">Add to Calendar</button>
        <button type="button" class="btn-pill btn-pill-outline" id="pass-print-btn">Print Pass</button>
        <button type="button" class="btn-text" data-close-dialog="booking-dialog">Done</button>
      </div>

      <p class="bp-address-note">
        <strong>BN Palace · Patra Group:</strong> ${escapeHtml(state.settings.address_line1 || 'Plot No. 701, Sukanta Pally West')}, ${escapeHtml(state.settings.city_postal || 'Kolkata 700065')} · Need directions? Call ${escapeHtml(state.settings.phone || '+91 93304 67877')}.
      </p>
    </div>
  `;

  body.querySelector('#bp-copy-ref')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(booking.code);
    showToast(`Copied ${booking.code}`);
  });
  body.querySelector('#pass-ics-btn')?.addEventListener('click', () => {
    downloadBookingIcs(booking);
    showToast('Calendar invite downloaded');
  });
  body.querySelector('#pass-print-btn')?.addEventListener('click', () => window.print());
}

function initBookingModal() {
  const checkin = document.getElementById('bk-checkin');
  const checkout = document.getElementById('bk-checkout');

  const syncDates = () => {
    const today = toIsoDate(new Date());
    checkin.min = today;
    if (checkin.value && checkout.value && checkout.value <= checkin.value) {
      checkout.value = addDays(checkin.value, 1);
    }
    if (checkin.value) checkout.min = addDays(checkin.value, 1);
    renderFareSummary();
  };

  ['bk-checkin', 'bk-checkout', 'bk-breakfast', 'bk-pickup'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', syncDates);
  });

  // Inline suite upgrade switcher
  document.getElementById('bk-room-select')?.addEventListener('change', (e) => {
    const next = state.rooms.find((r) => r.id === Number(e.target.value));
    if (!next) return;
    state.selectedRoom = next;
    renderRoomPreviewCard(next);
    renderFareSummary();
  });

  // Quick duration preset pills
  document.querySelectorAll('[data-nights-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = Number(btn.dataset.nightsPreset);
      if (!checkin.value) checkin.value = toIsoDate(new Date());
      checkout.value = addDays(checkin.value, n);
      syncDates();
    });
  });

  // Tactile +/- pill steppers
  document.querySelectorAll('[data-step-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.stepTarget;
      const dir = Number(btn.dataset.stepDir);
      const input = document.getElementById(id);
      input.value = String((Number(input.value) || 0) + dir);
      renderFareSummary();
    });
  });

  // Arrival window pill selector sync
  document.getElementById('arrival-pills')?.addEventListener('change', (e) => {
    if (e.target.name === 'arrival_window') {
      document.getElementById('guest-arrival').value = e.target.value;
    }
  });

  // Special request quick-insert chips
  document.getElementById('request-chips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.req-chip');
    if (!chip) return;
    const area = document.getElementById('guest-requests');
    const addition = chip.dataset.req;
    if (!area.value.includes(addition.trim())) {
      area.value = area.value ? `${area.value.trim()} · ${addition}` : addition;
    }
    area.focus();
  });

  document.getElementById('bk-next-btn')?.addEventListener('click', () => {
    const p = getPricingFromBookingModal();
    const err = document.getElementById('bk-step1-error');
    if (!p || p.nights < 1) {
      err.textContent = 'Please select valid check-in and check-out dates (at least 1 night).';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    renderFareSummary();
    setBookingStep(2);
  });

  document.getElementById('bk-back-btn')?.addEventListener('click', () => setBookingStep(1));

  document.getElementById('booking-step-2')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.querySelector(':invalid')?.focus();
      form.reportValidity();
      return;
    }

    const submitErr = document.getElementById('bk-submit-error');
    const confirmBtn = document.getElementById('bk-confirm-btn');
    const labelSpan = confirmBtn.querySelector('.btn-label');
    submitErr.hidden = true;
    confirmBtn.disabled = true;
    if (labelSpan) labelSpan.textContent = 'Securing your suite…';

    try {
      const p = getPricingFromBookingModal();
      const payload = {
        room_id: state.selectedRoom.id,
        check_in: p.checkIn,
        check_out: p.checkOut,
        rooms_count: p.roomsCount,
        adults: p.adults,
        children: p.children,
        include_breakfast: p.includeBreakfast,
        airport_pickup: p.airportPickup,
        guest_name: document.getElementById('guest-name').value.trim(),
        guest_phone: document.getElementById('guest-phone').value.trim(),
        guest_email: document.getElementById('guest-email').value.trim(),
        arrival_time: document.getElementById('guest-arrival').value,
        special_requests: document.getElementById('guest-requests').value.trim(),
      };

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        submitErr.textContent = data.error || 'Could not complete reservation.';
        submitErr.hidden = false;
        return;
      }

      const booking = data.booking;
      state.lastBooking = booking;
      addSavedRef({
        code: booking.code,
        phone: booking.guest_phone,
        room_name: booking.room_name,
        check_in: booking.check_in,
        check_out: booking.check_out,
        total_amount: booking.total_amount,
      });

      renderConfirmationPass(booking);
      setBookingStep(3);
      refreshAvailability(false);
    } catch {
      submitErr.textContent = 'Network error. Please try again.';
      submitErr.hidden = false;
    } finally {
      confirmBtn.disabled = false;
      if (labelSpan) labelSpan.textContent = 'Confirm Reservation';
    }
  });
}

/* ---------- My Bookings Portal ---------- */

function renderSavedRefs() {
  const list = document.getElementById('saved-bookings-list');
  const refs = getSavedRefs();
  if (!refs.length) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = `
    <p class="eyebrow" style="margin-top: 8px;">Recent on this device</p>
    ${refs
      .map(
        (r) => `
      <div class="saved-item">
        <div>
          <h3>${escapeHtml(r.code)} · ${escapeHtml(r.room_name)}</h3>
          <p>${formatPrettyDate(r.check_in)} → ${formatPrettyDate(r.check_out)} · ${formatINR(r.total_amount)}</p>
        </div>
        <button type="button" class="btn-pill btn-pill-outline btn-sm" data-quick-lookup="${escapeHtml(r.code)}" data-quick-phone="${escapeHtml(r.phone)}">View</button>
      </div>
    `,
      )
      .join('')}
  `;
}

function renderLookupBooking(booking, phoneForCancel) {
  const container = document.getElementById('lookup-result');
  container.innerHTML = `
    <div class="saved-item" style="flex-direction: column; align-items: stretch;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div>
          <h3>${escapeHtml(booking.code)} — ${escapeHtml(booking.room_name)}</h3>
          <p>${escapeHtml(booking.guest_name)} · ${formatPrettyDate(booking.check_in)} → ${formatPrettyDate(booking.check_out)}</p>
        </div>
        <span class="status-pill is-${escapeHtml(booking.status)}">${escapeHtml(booking.status.replace('_', ' '))}</span>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding-top:10px; border-top:1px solid var(--hairline);">
        <strong>${formatINR(booking.total_amount)} (${escapeHtml(booking.payment_status.replace(/_/g, ' '))})</strong>
        <div style="display:flex; gap:8px;">
          <a class="btn-pill btn-pill-outline btn-sm" href="${buildWhatsappUrl(booking)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
          ${booking.status !== 'cancelled' && booking.status !== 'completed' ? `<button type="button" class="btn-pill btn-pill-danger btn-sm" id="cancel-found-btn">Cancel</button>` : ''}
        </div>
      </div>
    </div>
  `;

  container.querySelector('#cancel-found-btn')?.addEventListener('click', async () => {
    const res = await fetch(`/api/bookings/${encodeURIComponent(booking.code)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneForCancel }),
    });
    if (res.ok) {
      booking.status = 'cancelled';
      renderLookupBooking(booking, phoneForCancel);
      showToast(`Reservation ${booking.code} cancelled.`);
      refreshAvailability(false);
    } else {
      showToast('Could not cancel reservation.');
    }
  });
}

function initMyBookings() {
  const dialog = document.getElementById('my-bookings-dialog');
  const openModal = () => {
    document.getElementById('lookup-error').hidden = true;
    document.getElementById('lookup-result').innerHTML = '';
    renderSavedRefs();
    dialog.showModal();
  };

  document.getElementById('open-my-bookings-btn')?.addEventListener('click', openModal);
  document.getElementById('drawer-my-bookings-btn')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer')?.close();
    openModal();
  });

  const doLookup = async (code, phone) => {
    const err = document.getElementById('lookup-error');
    err.hidden = true;
    const res = await fetch(`/api/bookings/lookup?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`);
    const data = await res.json();
    if (!res.ok) {
      err.textContent = data.error || 'Booking not found.';
      err.hidden = false;
      document.getElementById('lookup-result').innerHTML = '';
      return;
    }
    renderLookupBooking(data.booking, phone);
  };

  document.getElementById('lookup-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = document.getElementById('lookup-code').value.trim();
    const phone = document.getElementById('lookup-phone').value.trim();
    doLookup(code, phone);
  });

  document.getElementById('saved-bookings-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-lookup]');
    if (!btn) return;
    document.getElementById('lookup-code').value = btn.dataset.quickLookup;
    document.getElementById('lookup-phone').value = btn.dataset.quickPhone;
    doLookup(btn.dataset.quickLookup, btn.dataset.quickPhone);
  });
}

/* ---------- Cinema Gallery Lightbox ---------- */

function renderLightboxStrip() {
  const strip = document.getElementById('lightbox-strip');
  if (!strip) return;
  const items = state.lightboxItems;
  strip.innerHTML = items
    .map(
      (it, i) => `
      <button type="button" class="lb-thumb ${i === state.lightboxIndex ? 'is-active' : ''}" data-lb-thumb="${i}" aria-label="View ${escapeHtml(it.title)}">
        <img src="${escapeHtml(it.image_url)}" alt="" />
      </button>
    `,
    )
    .join('');
}

function showLightbox(index) {
  const items = state.lightboxItems.length ? state.lightboxItems : getFilteredGallery();
  if (!items.length) return;
  state.lightboxItems = items;
  state.lightboxIndex = ((index % items.length) + items.length) % items.length;
  const item = items[state.lightboxIndex];

  const img = document.getElementById('lightbox-img');
  img.classList.add('is-swapping');
  setTimeout(() => {
    img.src = item.image_url;
    img.alt = item.title;
    img.classList.remove('is-swapping');
  }, 90);

  document.getElementById('lightbox-title').textContent = item.title || '';
  document.getElementById('lightbox-caption').textContent = item.caption || '';
  document.getElementById('lightbox-counter').textContent = `${String(state.lightboxIndex + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`;
  document.getElementById('lightbox-category').textContent = item.category || 'Hotel';

  const strip = document.getElementById('lightbox-strip');
  if (strip && strip.children.length !== items.length) {
    renderLightboxStrip();
  }
  strip?.querySelectorAll('[data-lb-thumb]').forEach((btn, i) => {
    const active = i === state.lightboxIndex;
    btn.classList.toggle('is-active', active);
    if (active) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  const dialog = document.getElementById('lightbox-dialog');
  if (!dialog.open) dialog.showModal();
}

function openLightboxWithItems(items, startIndex = 0) {
  state.lightboxItems = items;
  renderLightboxStrip();
  showLightbox(startIndex);
}

function initLightbox() {
  document.getElementById('gallery-grid')?.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-lightbox-index]');
    if (!tile) return;
    openLightboxWithItems(getFilteredGallery(), Number(tile.dataset.lightboxIndex));
  });

  document.getElementById('lightbox-strip')?.addEventListener('click', (e) => {
    const thumb = e.target.closest('[data-lb-thumb]');
    if (!thumb) return;
    showLightbox(Number(thumb.dataset.lbThumb));
  });

  document.getElementById('lightbox-prev')?.addEventListener('click', () => showLightbox(state.lightboxIndex - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => showLightbox(state.lightboxIndex + 1));

  const dialog = document.getElementById('lightbox-dialog');
  dialog?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showLightbox(state.lightboxIndex - 1);
    if (e.key === 'ArrowRight') showLightbox(state.lightboxIndex + 1);
  });

  // Smooth touch swipe support
  const stage = document.getElementById('lightbox-stage');
  let touchStartX = 0;
  stage?.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0]?.clientX || 0;
  }, { passive: true });
  stage?.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX;
    if (Math.abs(dx) > 48) {
      showLightbox(dx < 0 ? state.lightboxIndex + 1 : state.lightboxIndex - 1);
    }
  }, { passive: true });
}

/* ---------- Initialize App ---------- */

function initDefaults() {
  const today = toIsoDate(new Date());
  const tomorrow = addDays(today, 1);
  state.checkIn = today;
  state.checkOut = tomorrow;

  const barIn = document.getElementById('bar-checkin');
  const barOut = document.getElementById('bar-checkout');
  const barGuests = document.getElementById('bar-guests');
  barIn.min = today;
  barIn.value = today;
  barOut.min = tomorrow;
  barOut.value = tomorrow;

  barIn.addEventListener('change', () => {
    state.checkIn = barIn.value;
    if (barOut.value <= barIn.value) {
      barOut.value = addDays(barIn.value, 1);
      state.checkOut = barOut.value;
    }
    barOut.min = addDays(barIn.value, 1);
  });

  barOut.addEventListener('change', () => {
    state.checkOut = barOut.value;
  });

  barGuests.addEventListener('change', () => {
    state.guests = Number(barGuests.value) || 2;
  });

  document.getElementById('availability-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.checkIn = barIn.value;
    state.checkOut = barOut.value;
    state.guests = Number(barGuests.value) || 2;
    refreshAvailability(true);
  });

  document.getElementById('rooms-grid')?.addEventListener('click', (e) => {
    const detailBtn = e.target.closest('[data-room-detail]');
    if (detailBtn) {
      openRoomDetail(detailBtn.dataset.roomDetail);
      return;
    }
    const bookBtn = e.target.closest('[data-book-room]');
    if (bookBtn) {
      openBookingModal(bookBtn.dataset.bookRoom);
    }
  });

  document.getElementById('footer-year').textContent = String(new Date().getFullYear());
}

document.addEventListener('DOMContentLoaded', () => {
  initDefaults();
  initDialogFallbacks();
  initFormAriaSync();
  initScrollEffects();
  initFilterTabs();
  initBookingModal();
  initMyBookings();
  initLightbox();
  updateSavedCountBadge();

  loadBootstrap().catch((err) => {
    console.error(err);
    showToast('Could not connect to reservation server.');
  });
});
