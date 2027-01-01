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
  checkIn: '',
  checkOut: '',
  guests: 2,
  selectedRoom: null,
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
  const tabs = document.getElementById('room-filter-tabs');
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
    state.filter = btn.dataset.category || 'all';
    moveSegmentedThumb(tabs);
    renderRooms();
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

function renderGallery() {
  const grid = document.getElementById('gallery-grid');
  if (!grid) return;
  grid.innerHTML = state.gallery
    .map(
      (item, idx) => `
      <button type="button" class="gallery-tile" data-lightbox-index="${idx}" aria-label="View ${escapeHtml(item.title)}">
        <img
          src="${escapeHtml(item.image_url)}"
          alt="${escapeHtml(item.title)} — ${escapeHtml(item.caption || 'BN Palace Kolkata')}"
          width="1152"
          height="864"
          loading="lazy"
        />
        <span class="gallery-overlay">
          <strong>${escapeHtml(item.title)}</strong>
        </span>
      </button>
    `,
    )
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

function openRoomDetail(roomId) {
  const room = state.rooms.find((r) => r.id === Number(roomId));
  if (!room) return;
  const dialog = document.getElementById('room-detail-dialog');
  const body = document.getElementById('room-detail-content');
  const gallery = (room.gallery?.length ? room.gallery : [room.image_url]).slice(0, 3);
  const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;

  body.innerHTML = `
    <div class="detail-gallery">
      ${gallery.map((url) => `<img src="${escapeHtml(url)}" alt="${escapeHtml(room.name)}" loading="lazy" />`).join('')}
    </div>
    <p class="eyebrow">${escapeHtml(room.category)} · ${room.area_sqft} sq ft</p>
    <h1 class="modal-title" id="room-detail-title">${escapeHtml(room.name)}</h1>
    <p class="lead-copy" style="margin: 10px 0 18px; font-size: 15px;">${escapeHtml(room.description)}</p>
    <ul class="room-chips" style="margin-bottom: 22px;">
      ${(room.amenities || []).map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
    </ul>
    <div class="room-card-footer">
      <div class="room-price-block">
        <div class="room-price-line">
          <span class="room-price-now">${formatINR(room.base_price)}</span>
          ${room.rack_price > room.base_price ? `<span class="room-price-rack">${formatINR(room.rack_price)}</span>` : ''}
        </div>
        <span class="room-price-unit">per night · ${avail} available</span>
      </div>
      <button type="button" class="btn-pill btn-pill-primary" id="detail-reserve-btn" ${avail <= 0 ? 'disabled' : ''}>
        ${avail <= 0 ? 'Sold Out' : 'Reserve This Room'}
      </button>
    </div>
  `;

  body.querySelector('#detail-reserve-btn')?.addEventListener('click', () => {
    dialog.close();
    openBookingModal(room.id);
  });
  dialog.showModal();
}

/* ---------- 3-Step Booking Modal ---------- */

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

  const roomSubtotal = room.base_price * Math.max(1, nights) * roomsCount;
  const breakfastTotal = includeBreakfast ? breakfastFee * adults * Math.max(1, nights) : 0;
  const pickupTotal = airportPickup ? pickupFee : 0;
  const taxable = roomSubtotal + breakfastTotal;
  const taxAmount = Math.round((taxable * gstPct) / 100);
  const totalAmount = taxable + pickupTotal + taxAmount;

  return {
    checkIn,
    checkOut,
    nights,
    roomsCount,
    adults,
    children,
    includeBreakfast,
    airportPickup,
    gstPct,
    roomSubtotal,
    breakfastTotal,
    pickupTotal,
    taxAmount,
    totalAmount,
  };
}

function renderFareSummary() {
  const p = getPricingFromBookingModal();
  if (!p) return;
  const html = `
    <div class="fare-row">
      <span>${formatINR(state.selectedRoom.base_price)} × ${Math.max(1, p.nights)} night${p.nights > 1 ? 's' : ''} × ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}</span>
      <strong>${formatINR(p.roomSubtotal)}</strong>
    </div>
    ${p.breakfastTotal > 0 ? `<div class="fare-row"><span>Breakfast (${p.adults} adult${p.adults > 1 ? 's' : ''} × ${Math.max(1, p.nights)}n)</span><strong>${formatINR(p.breakfastTotal)}</strong></div>` : ''}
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
  const target1 = document.getElementById('bk-fare-breakdown');
  const target2 = document.getElementById('bk-fare-breakdown-2');
  if (target1) target1.innerHTML = html;
  if (target2) target2.innerHTML = html;
}

function setBookingStep(step) {
  const s1 = document.getElementById('booking-step-1');
  const s2 = document.getElementById('booking-step-2');
  const s3 = document.getElementById('booking-step-3');
  const label = document.getElementById('booking-step-label');
  const title = document.getElementById('booking-dialog-title');
  const bar = document.getElementById('booking-progress-bar');

  s1.hidden = step !== 1;
  s2.hidden = step !== 2;
  s3.hidden = step !== 3;

  if (step === 1) {
    label.textContent = 'Step 1 of 2 · Review Stay';
    title.textContent = 'Reserve your stay';
    bar.style.width = '50%';
  } else if (step === 2) {
    label.textContent = 'Step 2 of 2 · Guest Details';
    title.textContent = 'Complete your reservation';
    bar.style.width = '88%';
    document.getElementById('guest-name')?.focus();
  } else {
    label.textContent = 'Reservation Confirmed';
    title.textContent = 'We look forward to welcoming you';
    bar.style.width = '100%';
  }
}

function openBookingModal(roomId) {
  const room = state.rooms.find((r) => r.id === Number(roomId));
  if (!room) return;
  state.selectedRoom = room;

  const dialog = document.getElementById('booking-dialog');
  document.getElementById('bk-room-preview').innerHTML = `
    <img src="${escapeHtml(room.image_url)}" alt="${escapeHtml(room.name)}" />
    <div>
      <h3>${escapeHtml(room.name)}</h3>
      <p>${formatINR(room.base_price)} / night · ${escapeHtml(room.bed_type)} · ${room.area_sqft} sq ft</p>
    </div>
  `;

  document.getElementById('bk-checkin').value = state.checkIn;
  document.getElementById('bk-checkout').value = state.checkOut;
  document.getElementById('bk-adults').value = String(Math.min(6, Math.max(1, state.guests)));
  document.getElementById('bk-rooms').value = '1';
  document.getElementById('bk-step1-error').hidden = true;
  document.getElementById('bk-submit-error').hidden = true;

  renderFareSummary();
  setBookingStep(1);
  dialog.showModal();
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
    `• Name: ${booking.guest_name}`,
    `• Phone: ${booking.guest_phone}`,
    `• Total (Pay at Hotel): ${formatINR(booking.total_amount)}`,
  ];
  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function renderConfirmationPass(booking) {
  const body = document.getElementById('booking-confirmation-body');
  body.innerHTML = `
    <div class="pass-header">
      <div class="pass-check" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2 class="modal-title" style="font-size: 28px;">Booking Request Received</h2>
      <p class="section-note" style="margin-top: 6px;">Saved securely. Pay at the hotel front desk upon arrival.</p>
      <div class="pass-code">${escapeHtml(booking.code)}</div>
    </div>

    <dl class="pass-grid">
      <div><dt>Guest</dt><dd>${escapeHtml(booking.guest_name)}</dd></div>
      <div><dt>Room</dt><dd>${escapeHtml(booking.room_name)} × ${booking.rooms_count}</dd></div>
      <div><dt>Check-in</dt><dd>${formatPrettyDate(booking.check_in)} (${escapeHtml(state.settings.check_in_time || '12:00 PM')})</dd></div>
      <div><dt>Check-out</dt><dd>${formatPrettyDate(booking.check_out)} (${escapeHtml(state.settings.check_out_time || '11:00 AM')})</dd></div>
      <div><dt>Guests</dt><dd>${booking.adults} adult${booking.adults > 1 ? 's' : ''}${booking.children ? `, ${booking.children} child` : ''}</dd></div>
      <div><dt>Total Payable</dt><dd>${formatINR(booking.total_amount)}</dd></div>
    </dl>

    <div class="pass-actions">
      <a class="btn-pill btn-pill-primary" href="${buildWhatsappUrl(booking)}" target="_blank" rel="noopener noreferrer">
        Share on WhatsApp
      </a>
      <button type="button" class="btn-pill btn-pill-outline" id="pass-print-btn">Print Receipt</button>
      <button type="button" class="btn-text" data-close-dialog="booking-dialog">Done</button>
    </div>
  `;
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

  ['bk-checkin', 'bk-checkout', 'bk-rooms', 'bk-adults', 'bk-children', 'bk-breakfast', 'bk-pickup'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', syncDates);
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
    submitErr.hidden = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Confirming…';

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
      confirmBtn.textContent = 'Confirm Reservation';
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

/* ---------- Fullscreen Gallery Lightbox ---------- */

function showLightbox(index) {
  if (!state.gallery.length) return;
  state.lightboxIndex = (index + state.gallery.length) % state.gallery.length;
  const item = state.gallery[state.lightboxIndex];
  const img = document.getElementById('lightbox-img');
  img.src = item.image_url;
  img.alt = item.title;
  document.getElementById('lightbox-title').textContent = item.title;
  document.getElementById('lightbox-caption').textContent = item.caption || '';

  const dialog = document.getElementById('lightbox-dialog');
  if (!dialog.open) dialog.showModal();
}

function initLightbox() {
  document.getElementById('gallery-grid')?.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-lightbox-index]');
    if (!tile) return;
    showLightbox(Number(tile.dataset.lightboxIndex));
  });
  document.getElementById('lightbox-prev')?.addEventListener('click', () => showLightbox(state.lightboxIndex - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => showLightbox(state.lightboxIndex + 1));

  const dialog = document.getElementById('lightbox-dialog');
  dialog?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showLightbox(state.lightboxIndex - 1);
    if (e.key === 'ArrowRight') showLightbox(state.lightboxIndex + 1);
  });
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
