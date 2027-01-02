/* ==========================================================================
   BN Palace · Patra Group — Dedicated Room Details Page (/room/:slug)
   Mobile-first e-commerce PDP with swipeable gallery, live pricing,
   footer-aware sticky dock, and link straight to /checkout.
   ========================================================================== */

import {
  toIsoDate,
  addDays,
  calcNights,
  formatINR,
  formatPrettyDate,
  escapeHtml,
  showToast,
  getAmenityIcon,
  buildCheckoutUrl,
  initDialogFallbacks,
  initFooterAwareDock,
  applyBasicBrandSettings,
  renderRoomCardMarkup,
} from './shared.js';

const params = new URLSearchParams(window.location.search);
const today = toIsoDate(new Date());

const state = {
  settings: {},
  rooms: [],
  room: null,
  gallery: [],
  lbIdx: 0,
  checkIn: params.get('checkIn') || today,
  checkOut: params.get('checkOut') || addDays(params.get('checkIn') || today, 1),
  guests: Math.max(1, Math.min(8, Number(params.get('guests')) || 2)),
};

if (state.checkOut <= state.checkIn) {
  state.checkOut = addDays(state.checkIn, 1);
}

function getSlugFromUrl() {
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  if (pathParts[0] === 'room' && pathParts[1]) return decodeURIComponent(pathParts[1]);
  return params.get('slug') || params.get('room') || '';
}

function updateLightbox(index) {
  const items = state.gallery;
  if (!items.length) return;
  state.lbIdx = ((index % items.length) + items.length) % items.length;
  const url = items[state.lbIdx];
  const img = document.getElementById('lightbox-img');
  img.classList.add('is-swapping');
  setTimeout(() => {
    img.src = url;
    img.alt = `${state.room.name} photograph ${state.lbIdx + 1}`;
    img.classList.remove('is-swapping');
  }, 80);
  document.getElementById('lightbox-title').textContent = state.room.name;
  document.getElementById('lightbox-caption').textContent = state.room.tagline || '';
  document.getElementById('lightbox-counter').textContent = `${String(state.lbIdx + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`;
  document.getElementById('lightbox-category').textContent = state.room.category || 'Suite';

  const strip = document.getElementById('lightbox-strip');
  if (strip.children.length !== items.length) {
    strip.innerHTML = items
      .map(
        (u, i) => `
        <button type="button" class="lb-thumb ${i === state.lbIdx ? 'is-active' : ''}" data-lb-thumb="${i}" aria-label="View photo ${i + 1}">
          <img src="${escapeHtml(u)}" alt="" />
        </button>
      `,
      )
      .join('');
  }
  strip.querySelectorAll('[data-lb-thumb]').forEach((b, i) =>
    b.classList.toggle('is-active', i === state.lbIdx),
  );

  const dialog = document.getElementById('lightbox-dialog');
  if (!dialog.open) dialog.showModal();
}

function updateLivePricing() {
  const room = state.room;
  if (!room) return;
  const nights = Math.max(1, calcNights(state.checkIn, state.checkOut));
  const gstPct = Math.max(0, Number(state.settings.gst_percent ?? 12));
  const roomSub = room.base_price * nights;
  const rackSub = Math.max(room.rack_price || room.base_price, room.base_price) * nights;
  const savings = Math.max(0, rackSub - roomSub);
  const tax = Math.round((roomSub * gstPct) / 100);
  const total = roomSub + tax;

  const summary = document.getElementById('pdp-summary-lines');
  if (summary) {
    summary.innerHTML = `
      <div class="fare-row">
        <span>${formatINR(room.base_price)} × ${nights} night${nights > 1 ? 's' : ''}</span>
        <strong>${formatINR(roomSub)}</strong>
      </div>
      ${savings > 0 ? `<div class="fare-row" style="color:var(--success);"><span>Direct rate savings</span><strong>−${formatINR(savings)}</strong></div>` : ''}
      <div class="fare-row">
        <span>GST (${gstPct}%)</span>
        <strong>${formatINR(tax)}</strong>
      </div>
      <div class="fare-row is-total">
        <span>Total payable at hotel</span>
        <span>${formatINR(total)}</span>
      </div>
    `;
  }

  const checkoutHref = buildCheckoutUrl(room, {
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    guests: state.guests,
  });

  ['pdp-reserve-btn', 'pdp-dock-btn', 'header-reserve-anchor'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && id !== 'header-reserve-anchor') el.href = checkoutHref;
  });
  const dockPrice = document.getElementById('pdp-dock-price');
  if (dockPrice) dockPrice.textContent = formatINR(room.base_price);

  const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
  const soldOut = avail <= 0;
  ['pdp-reserve-btn', 'pdp-dock-btn'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('is-disabled', soldOut);
    el.textContent = soldOut ? 'Sold Out' : id === 'pdp-dock-btn' ? 'Reserve →' : 'Reserve This Suite →';
  });
}

function renderPage() {
  const room = state.room;
  if (!room) return;
  state.gallery = (room.gallery?.length ? room.gallery : [room.image_url]).filter(Boolean);

  document.title = `${room.name} — BN Palace · Patra Group`;
  document.getElementById('bc-room-name').textContent = room.name;

  const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
  const soldOut = avail <= 0;
  const isLow = avail > 0 && avail <= 2;
  const savings = room.rack_price > room.base_price ? room.rack_price - room.base_price : 0;
  const waDigits = String(state.settings.whatsapp || '919330467877').replace(/\D+/g, '');
  const waAsk = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hello BN Palace, I have a question about the ${room.name} (${formatPrettyDate(state.checkIn)} → ${formatPrettyDate(state.checkOut)}).`,
  )}`;

  const root = document.getElementById('pdp-content');
  root.innerHTML = `
    <section class="pdp-gallery" aria-label="${escapeHtml(room.name)} photographs">
      <div class="pdp-carousel" id="pdp-carousel">
        ${state.gallery
          .map(
            (url, i) => `
          <button type="button" class="pdp-slide" data-open-lb="${i}" aria-label="Expand photo ${i + 1} of ${state.gallery.length}">
            <img src="${escapeHtml(url)}" alt="${escapeHtml(room.name)} view ${i + 1}" width="1152" height="864" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} />
          </button>
        `,
          )
          .join('')}
      </div>

      <span class="pdp-gallery-badge" id="pdp-photo-badge">1 / ${state.gallery.length}</span>

      ${state.gallery.length > 1 ? `
        <div class="pdp-gallery-dots" id="pdp-gallery-dots" aria-hidden="true">
          ${state.gallery.map((_, i) => `<span class="pdp-gdot ${i === 0 ? 'is-active' : ''}"></span>`).join('')}
        </div>
        <div class="pdp-thumb-row" id="pdp-thumb-row">
          ${state.gallery
            .slice(0, 3)
            .map(
              (url, i) => `
            <button type="button" class="pdp-thumb-btn ${i === 0 ? 'is-active' : ''}" data-slide-to="${i}" aria-label="Jump to photo ${i + 1}">
              <img src="${escapeHtml(url)}" alt="" loading="lazy" />
            </button>
          `,
            )
            .join('')}
        </div>
      ` : ''}
    </section>

    <div class="pdp-grid">
      <div>
        <div class="pdp-meta-row">
          <p class="eyebrow" style="margin:0;">${escapeHtml(room.category)} Suite</p>
          <span class="rd-live-dot ${soldOut ? 'is-soldout' : isLow ? 'is-low' : ''}">
            ${soldOut ? 'Sold Out for selected dates' : isLow ? `Only ${avail} left` : `${avail} suites open`}
          </span>
          ${room.badge ? `<span class="direct-badge">${escapeHtml(room.badge)}</span>` : ''}
        </div>

        <h1 class="pdp-title">${escapeHtml(room.name)}</h1>
        ${room.tagline ? `<p class="pdp-tagline">${escapeHtml(room.tagline)}</p>` : ''}

        <div class="pdp-specs">
          <div class="pdp-spec"><span>Floor Area</span><strong>${room.area_sqft} sq ft</strong></div>
          <div class="pdp-spec"><span>Bedding</span><strong>${escapeHtml(room.bed_type)}</strong></div>
          <div class="pdp-spec"><span>Occupancy</span><strong>Up to ${room.max_adults + room.max_children} guests</strong></div>
          <div class="pdp-spec"><span>Check-in</span><strong>${escapeHtml(state.settings.check_in_time || '12:00 PM')}</strong></div>
        </div>

        <div class="pdp-section" style="margin-top: 24px;">
          <h2>About this suite</h2>
          <p class="pdp-desc">${escapeHtml(room.description)}</p>
        </div>

        <div class="pdp-section">
          <h2>In-room comforts</h2>
          <ul class="pdp-amenities">
            ${(room.amenities || []).map((a) => `<li>${getAmenityIcon(a)}<span>${escapeHtml(a)}</span></li>`).join('')}
          </ul>
        </div>

        <div class="pdp-section">
          <h2>Stay policies &amp; perks</h2>
          <div class="rd-perks">
            <span><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>Direct booking rate — pay at hotel front desk on check-in</span>
            <span><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>Free cancellation before arrival day · 24×7 reception</span>
            <span><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>Check-out until ${escapeHtml(state.settings.check_out_time || '11:00 AM')} · Family &amp; couple friendly</span>
            <span><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M16 6l-8 8-4-4"/></svg>5 km from Kolkata Airport (CCU) · Optional cab pickup available</span>
          </div>
        </div>
      </div>

      <aside id="pdp-book-card" class="pdp-book-card" aria-label="Book this suite">
        <div class="pdp-price-head">
          <div>
            <span class="pdp-price-big">${formatINR(room.base_price)}</span>
            <span class="pdp-price-sub">/ night</span>
          </div>
          ${savings > 0 ? `<span class="rd-save-pill">Save ${formatINR(savings)}</span>` : ''}
        </div>

        <div class="pdp-date-box">
          <div class="pdp-date-cell">
            <label for="pdp-checkin">Check-in</label>
            <input type="date" id="pdp-checkin" min="${today}" value="${escapeHtml(state.checkIn)}" />
          </div>
          <div class="pdp-date-cell">
            <label for="pdp-checkout">Check-out</label>
            <input type="date" id="pdp-checkout" min="${addDays(state.checkIn, 1)}" value="${escapeHtml(state.checkOut)}" />
          </div>
        </div>

        <div class="pdp-guests-cell">
          <label for="pdp-guests">Guests</label>
          <select id="pdp-guests">
            ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === state.guests ? 'selected' : ''}>${n} Guest${n > 1 ? 's' : ''}</option>`).join('')}
          </select>
        </div>

        <div id="pdp-summary-lines" class="pdp-summary-lines"></div>

        <a href="/checkout" id="pdp-reserve-btn" class="btn-pill btn-pill-primary full-w">Reserve This Suite →</a>
        <a href="${waAsk}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-outline full-w">Ask on WhatsApp</a>
        <p class="fare-note" style="text-align:center;">No card required · Instant booking reference</p>
      </aside>
    </div>
  `;

  // Wire gallery scroll sync + desktop thumbs + lightbox
  const carousel = document.getElementById('pdp-carousel');
  const badge = document.getElementById('pdp-photo-badge');
  const dots = document.querySelectorAll('#pdp-gallery-dots .pdp-gdot');
  const thumbs = document.querySelectorAll('#pdp-thumb-row .pdp-thumb-btn');

  const syncGalleryIdx = (i) => {
    badge.textContent = `${i + 1} / ${state.gallery.length}`;
    dots.forEach((d, idx) => d.classList.toggle('is-active', idx === i));
    thumbs.forEach((t, idx) => t.classList.toggle('is-active', idx === i));
  };

  carousel?.addEventListener(
    'scroll',
    () => {
      const idx = Math.round(carousel.scrollLeft / Math.max(1, carousel.clientWidth));
      syncGalleryIdx(Math.min(state.gallery.length - 1, Math.max(0, idx)));
    },
    { passive: true },
  );

  thumbs.forEach((btn) =>
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.slideTo);
      carousel.scrollTo({ left: i * carousel.clientWidth, behavior: 'smooth' });
      syncGalleryIdx(i);
    }),
  );

  carousel?.addEventListener('click', (e) => {
    const slide = e.target.closest('[data-open-lb]');
    if (!slide) return;
    updateLightbox(Number(slide.dataset.openLb));
  });

  // Wire live date & guest inputs
  const ci = document.getElementById('pdp-checkin');
  const co = document.getElementById('pdp-checkout');
  const gs = document.getElementById('pdp-guests');

  const refreshDates = async () => {
    state.checkIn = ci.value || today;
    if (co.value <= state.checkIn) {
      co.value = addDays(state.checkIn, 1);
    }
    co.min = addDays(state.checkIn, 1);
    state.checkOut = co.value;
    state.guests = Number(gs.value) || 2;
    const res = await fetch(`/api/rooms?checkIn=${encodeURIComponent(state.checkIn)}&checkOut=${encodeURIComponent(state.checkOut)}`);
    if (res.ok) {
      const data = await res.json();
      const updated = (data.rooms || []).find((r) => r.id === state.room.id);
      if (updated) state.room = updated;
    }
    updateLivePricing();
    renderOtherRooms();
  };

  ci.addEventListener('change', refreshDates);
  co.addEventListener('change', refreshDates);
  gs.addEventListener('change', () => {
    state.guests = Number(gs.value) || 2;
    updateLivePricing();
  });

  updateLivePricing();
  renderOtherRooms();
}

function renderOtherRooms() {
  const grid = document.getElementById('other-rooms-grid');
  if (!grid) return;
  const others = state.rooms.filter((r) => r.id !== state.room?.id);
  grid.innerHTML = others
    .map((r) =>
      renderRoomCardMarkup(r, {
        checkIn: state.checkIn,
        checkOut: state.checkOut,
        guests: state.guests,
      }),
    )
    .join('');
}

function initLightboxControls() {
  document.getElementById('lightbox-prev')?.addEventListener('click', () => updateLightbox(state.lbIdx - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => updateLightbox(state.lbIdx + 1));
  document.getElementById('lightbox-strip')?.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lb-thumb]');
    if (t) updateLightbox(Number(t.dataset.lbThumb));
  });
  document.getElementById('lightbox-dialog')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') updateLightbox(state.lbIdx - 1);
    if (e.key === 'ArrowRight') updateLightbox(state.lbIdx + 1);
  });
  const stage = document.getElementById('lightbox-stage');
  let startX = 0;
  stage?.addEventListener('touchstart', (e) => {
    startX = e.changedTouches[0]?.clientX || 0;
  }, { passive: true });
  stage?.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches[0]?.clientX || 0) - startX;
    if (Math.abs(dx) > 48) updateLightbox(dx < 0 ? state.lbIdx + 1 : state.lbIdx - 1);
  }, { passive: true });
}

async function boot() {
  initDialogFallbacks();
  initLightboxControls();
  initFooterAwareDock(document.getElementById('pdp-mobile-dock'), {
    afterEl: null,
    footerEl: document.querySelector('.site-footer'),
  });

  try {
    const qs = new URLSearchParams({ checkIn: state.checkIn, checkOut: state.checkOut });
    const res = await fetch(`/api/bootstrap?${qs.toString()}`);
    if (!res.ok) throw new Error('Failed to load suite');
    const data = await res.json();
    state.settings = data.settings || {};
    state.rooms = data.rooms || [];
    applyBasicBrandSettings(state.settings);

    const slug = getSlugFromUrl();
    state.room =
      state.rooms.find((r) => r.slug === slug || String(r.id) === slug) || state.rooms[0];
    if (!state.room) throw new Error('Suite not found');

    renderPage();
  } catch (err) {
    console.error(err);
    document.getElementById('pdp-content').innerHTML =
      '<p class="section-note">Could not load this suite. <a href="/">Return to homepage</a>.</p>';
    showToast('Unable to load suite details.');
  }
}

document.addEventListener('DOMContentLoaded', boot);
