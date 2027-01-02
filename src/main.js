/* ==========================================================================
   BN Palace · Patra Group — Home Booking Page Controller
   Links to dedicated /room/:slug and /checkout pages, mobile horizontal
   suite carousel, editorial gallery & footer-aware sticky dock.
   ========================================================================== */

import {
  toIsoDate,
  addDays,
  calcNights,
  formatINR,
  formatPrettyDate,
  escapeHtml,
  showToast,
  getSavedRefs,
  buildWhatsappUrl,
  initDialogFallbacks,
  initFormAriaSync,
  initFooterAwareDock,
  renderRoomCardMarkup,
} from './shared.js';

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
  lightboxItems: [],
  lightboxIndex: 0,
};

/* ---------- Header, Drawer & Scroll Reveals ---------- */

function initScrollEffects() {
  const header = document.getElementById('site-header');
  const hero = document.getElementById('top');
  const dock = document.getElementById('mobile-dock');

  const onScroll = () => {
    header.classList.toggle('is-scrolled', window.scrollY > 36);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Hide mobile Reserve dock both on Hero AND the moment Footer enters viewport
  initFooterAwareDock(dock, {
    afterEl: hero,
    footerEl: document.querySelector('.site-footer'),
  });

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

/* ---------- Gliding Segmented Filter Tabs ---------- */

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

/* ---------- Saved Refs Badge ---------- */

function updateSavedCountBadge() {
  const count = getSavedRefs().length;
  const badge = document.getElementById('saved-bookings-count');
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

/* ---------- Settings, Rooms Carousel, Gallery & Reviews ---------- */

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
  const waHref = `https://wa.me/${waDigits}?text=${encodeURIComponent('Hello BN Palace, I would like to enquire about room availability.')}`;
  if (waBtn) waBtn.href = waHref;
  const footerWaBtn = document.getElementById('footer-wa-btn');
  if (footerWaBtn) footerWaBtn.href = waHref;
  const dirBtn = document.getElementById('loc-directions-btn');
  if (dirBtn && s.map_external_url) dirBtn.href = s.map_external_url;
  const footerMapLink = document.getElementById('footer-map-link');
  if (footerMapLink && s.map_external_url) footerMapLink.href = s.map_external_url;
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

function renderRoomsCarouselDots(count) {
  const dotsEl = document.getElementById('rooms-carousel-dots');
  const grid = document.getElementById('rooms-grid');
  if (!dotsEl || !grid) return;

  if (count <= 1) {
    dotsEl.innerHTML = '';
    return;
  }
  dotsEl.innerHTML = Array.from(
    { length: count },
    (_, i) => `<button type="button" class="carousel-dot ${i === 0 ? 'is-active' : ''}" data-carousel-idx="${i}" aria-label="View suite ${i + 1}"></button>`,
  ).join('');

  dotsEl.onclick = (e) => {
    const btn = e.target.closest('[data-carousel-idx]');
    if (!btn) return;
    const card = grid.children[Number(btn.dataset.carouselIdx)];
    if (card) grid.scrollTo({ left: card.offsetLeft - 14, behavior: 'smooth' });
  };
}

function initRoomsCarouselScrollSync() {
  const grid = document.getElementById('rooms-grid');
  const dotsEl = document.getElementById('rooms-carousel-dots');
  if (!grid || !dotsEl) return;

  grid.addEventListener(
    'scroll',
    () => {
      const cards = Array.from(grid.querySelectorAll('.room-card'));
      if (!cards.length) return;
      const center = grid.scrollLeft + 24;
      let activeIdx = 0;
      let bestDist = Infinity;
      cards.forEach((card, i) => {
        const dist = Math.abs(card.offsetLeft - center);
        if (dist < bestDist) {
          bestDist = dist;
          activeIdx = i;
        }
      });
      dotsEl.querySelectorAll('.carousel-dot').forEach((d, i) =>
        d.classList.toggle('is-active', i === activeIdx),
      );
    },
    { passive: true },
  );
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
    renderRoomsCarouselDots(0);
    return;
  }

  grid.innerHTML = filtered
    .map((room) =>
      renderRoomCardMarkup(room, {
        checkIn: state.checkIn,
        checkOut: state.checkOut,
        guests: state.guests,
      }),
    )
    .join('');

  grid.scrollTo({ left: 0 });
  renderRoomsCarouselDots(filtered.length);
}

function getFilteredGallery() {
  return state.gallery.filter((item) =>
    state.galleryFilter === 'all' ? true : item.category === state.galleryFilter,
  );
}

function updateGalleryRailNav() {
  const grid = document.getElementById('gallery-grid');
  const prevBtn = document.getElementById('gallery-prev');
  const nextBtn = document.getElementById('gallery-next');
  if (!grid || !prevBtn || !nextBtn) return;

  const maxScroll = Math.max(0, grid.scrollWidth - grid.clientWidth);
  prevBtn.disabled = grid.scrollLeft <= 6;
  nextBtn.disabled = maxScroll <= 6 || grid.scrollLeft >= maxScroll - 6;
}

function initGalleryRailControls() {
  const grid = document.getElementById('gallery-grid');
  const prevBtn = document.getElementById('gallery-prev');
  const nextBtn = document.getElementById('gallery-next');
  if (!grid || !prevBtn || !nextBtn) return;

  const scrollByCard = (dir) => {
    const firstTile = grid.querySelector('.gallery-tile');
    const step = firstTile ? firstTile.getBoundingClientRect().width + 16 : Math.round(grid.clientWidth * 0.8);
    grid.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  prevBtn.addEventListener('click', () => scrollByCard(-1));
  nextBtn.addEventListener('click', () => scrollByCard(1));
  grid.addEventListener('scroll', updateGalleryRailNav, { passive: true });
  window.addEventListener('resize', updateGalleryRailNav, { passive: true });
}

function renderGallery() {
  const grid = document.getElementById('gallery-grid');
  if (!grid) return;
  const items = getFilteredGallery();
  const note = document.getElementById('gallery-count-note');
  if (note) {
    note.textContent = `${items.length} photograph${items.length === 1 ? '' : 's'} · Swipe to explore · Tap any image for full screen`;
  }

  if (!items.length) {
    grid.innerHTML = `<p class="section-note">No photographs in this category yet.</p>`;
    updateGalleryRailNav();
    return;
  }

  grid.innerHTML = items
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
    `,
    )
    .join('');

  grid.scrollTo({ left: 0 });
  requestAnimationFrame(updateGalleryRailNav);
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
          <a class="btn-pill btn-pill-outline btn-sm" href="${buildWhatsappUrl(booking, state.settings)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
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
  document.getElementById('footer-my-bookings-btn')?.addEventListener('click', openModal);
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
    doLookup(
      document.getElementById('lookup-code').value.trim(),
      document.getElementById('lookup-phone').value.trim(),
    );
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
  strip.innerHTML = state.lightboxItems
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
  if (strip && strip.children.length !== items.length) renderLightboxStrip();
  strip?.querySelectorAll('[data-lb-thumb]').forEach((btn, i) => {
    const active = i === state.lightboxIndex;
    btn.classList.toggle('is-active', active);
    if (active) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  const dialog = document.getElementById('lightbox-dialog');
  if (!dialog.open) dialog.showModal();
}

function initLightbox() {
  document.getElementById('gallery-grid')?.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-lightbox-index]');
    if (!tile) return;
    state.lightboxItems = getFilteredGallery();
    renderLightboxStrip();
    showLightbox(Number(tile.dataset.lightboxIndex));
  });

  document.getElementById('lightbox-strip')?.addEventListener('click', (e) => {
    const thumb = e.target.closest('[data-lb-thumb]');
    if (thumb) showLightbox(Number(thumb.dataset.lbThumb));
  });

  document.getElementById('lightbox-prev')?.addEventListener('click', () => showLightbox(state.lightboxIndex - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => showLightbox(state.lightboxIndex + 1));

  document.getElementById('lightbox-dialog')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showLightbox(state.lightboxIndex - 1);
    if (e.key === 'ArrowRight') showLightbox(state.lightboxIndex + 1);
  });

  const stage = document.getElementById('lightbox-stage');
  let touchStartX = 0;
  stage?.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0]?.clientX || 0;
  }, { passive: true });
  stage?.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX;
    if (Math.abs(dx) > 48) showLightbox(dx < 0 ? state.lightboxIndex + 1 : state.lightboxIndex - 1);
  }, { passive: true });
}

/* ---------- Initialize ---------- */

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

  document.getElementById('footer-year').textContent = String(new Date().getFullYear());
}

document.addEventListener('DOMContentLoaded', () => {
  initDefaults();
  initDialogFallbacks();
  initFormAriaSync();
  initScrollEffects();
  initFilterTabs();
  initRoomsCarouselScrollSync();
  initGalleryRailControls();
  initMyBookings();
  initLightbox();
  updateSavedCountBadge();

  loadBootstrap().catch((err) => {
    console.error(err);
    showToast('Could not connect to reservation server.');
  });
});
