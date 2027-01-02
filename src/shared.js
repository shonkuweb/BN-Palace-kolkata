/* ==========================================================================
   BN Palace · Patra Group — Shared Public Utilities
   Zero-dependency helpers reused across Home, Room Details, and Checkout.
   ========================================================================== */

export const STORAGE_KEY_REFS = 'bnp_saved_refs_v1';

export function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

export function calcNights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  const a = new Date(`${checkIn}T00:00:00`).getTime();
  const b = new Date(`${checkOut}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function formatINR(num) {
  return `₹${Math.round(Number(num) || 0).toLocaleString('en-IN')}`;
}

export function formatPrettyDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.hidden = true;
  }, 3200);
}

export function getSavedRefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_REFS) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function addSavedRef(entry) {
  const refs = getSavedRefs().filter((r) => r.code !== entry.code);
  refs.unshift(entry);
  localStorage.setItem(STORAGE_KEY_REFS, JSON.stringify(refs.slice(0, 12)));
}

export function buildRoomUrl(room, { checkIn, checkOut, guests } = {}) {
  const params = new URLSearchParams();
  if (checkIn) params.set('checkIn', checkIn);
  if (checkOut) params.set('checkOut', checkOut);
  if (guests) params.set('guests', String(guests));
  const qs = params.toString();
  return `/room/${encodeURIComponent(room.slug)}${qs ? `?${qs}` : ''}`;
}

export function buildCheckoutUrl(room, { checkIn, checkOut, guests, rooms, breakfast, pickup } = {}) {
  const params = new URLSearchParams();
  if (room?.slug) params.set('room', room.slug);
  else if (room?.id) params.set('room', String(room.id));
  if (checkIn) params.set('checkIn', checkIn);
  if (checkOut) params.set('checkOut', checkOut);
  if (guests) params.set('guests', String(guests));
  if (rooms) params.set('rooms', String(rooms));
  if (breakfast) params.set('breakfast', '1');
  if (pickup) params.set('pickup', '1');
  return `/checkout?${params.toString()}`;
}

export function buildWhatsappUrl(booking, settings = {}) {
  const wa = String(settings.whatsapp || '919330467877').replace(/\D+/g, '');
  const lines = [
    'Hello BN Palace, Patra Group!',
    'Please confirm my reservation:',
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

export function downloadBookingIcs(booking, settings = {}) {
  const cleanDate = (iso) => String(iso).replace(/-/g, '');
  const address = `${settings.address_line1 || 'Plot No. 701, Sukanta Pally West'}, ${settings.address_line2 || 'Belghoria Expressway'}, ${settings.city_postal || 'Kolkata 700065'}`;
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

export function getAmenityIcon(label) {
  const s = String(label || '').toLowerCase();
  if (s.includes('wi-fi') || s.includes('wifi')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12.5a11 11 0 0 1 14 0M8.5 16a6 6 0 0 1 7 0M12 19.5h.01"/></svg>';
  }
  if (s.includes('air') || s.includes('ac')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12h16M7 8h10M8 16h8M6 19l-1 2M12 19v2M18 19l1 2"/></svg>';
  }
  if (s.includes('tv')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  }
  if (s.includes('tea') || s.includes('kettle') || s.includes('beverage') || s.includes('water')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>';
  }
  if (s.includes('bath') || s.includes('shower')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4ZM6 12V6a2 2 0 0 1 4 0"/></svg>';
  }
  if (s.includes('wardrobe') || s.includes('layout') || s.includes('spacious')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v18M9 11h1M14 11h1"/></svg>';
  }
  if (s.includes('mirror') || s.includes('vanity')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="6" y="3" width="12" height="18" rx="6"/><path d="M10 8l4-2"/></svg>';
  }
  if (s.includes('service') || s.includes('housekeeping')) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0v5l-2 2v1h16v-1l-2-2Z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
}

export function initDialogFallbacks() {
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

export function initFormAriaSync() {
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

/**
 * Shows a sticky mobile reserve dock only after scrolling past `afterEl`
 * (when provided) AND always hides it smoothly the moment `.site-footer`
 * enters the viewport.
 */
export function initFooterAwareDock(dockEl, { afterEl = null, footerEl = null } = {}) {
  if (!dockEl) return;
  const footer = footerEl || document.querySelector('.site-footer');
  let footerVisible = false;

  const update = () => {
    const pastHero = afterEl ? afterEl.getBoundingClientRect().bottom < 100 : true;
    const shouldShow = pastHero && !footerVisible;
    dockEl.classList.toggle('is-visible', shouldShow);
    dockEl.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
  };

  if (footer && 'IntersectionObserver' in window) {
    const obs = new IntersectionObserver(
      (entries) => {
        footerVisible = entries.some((entry) => entry.isIntersecting);
        update();
      },
      { threshold: 0.01, rootMargin: '0px 0px -8px 0px' },
    );
    obs.observe(footer);
  }

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

export function applyBasicBrandSettings(s = {}) {
  const name = s.hotel_name || 'BN Palace';
  const group = s.hotel_group || 'Patra Group';
  document.querySelectorAll('[data-brand-name]').forEach((el) => {
    el.textContent = name;
  });
  document.querySelectorAll('[data-brand-group]').forEach((el) => {
    el.textContent = group;
  });
  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  const telDigits = String(s.phone || '+91 93304 67877').replace(/[^+\d]/g, '');
  const fPhone = document.getElementById('footer-phone');
  if (fPhone && s.phone) {
    fPhone.href = `tel:${telDigits}`;
    fPhone.textContent = s.phone;
  }
  const fEmail = document.getElementById('footer-email');
  if (fEmail && s.email) {
    fEmail.href = `mailto:${s.email}`;
    fEmail.textContent = s.email;
  }
}

export function renderRoomCardMarkup(room, { checkIn, checkOut, guests } = {}) {
  const avail = typeof room.available_units === 'number' ? room.available_units : room.total_units;
  const soldOut = avail <= 0;
  const isLow = avail > 0 && avail <= 2;
  const nights = calcNights(checkIn, checkOut);
  const stayTotal = nights > 0 ? room.base_price * nights : room.base_price;
  const chips = (room.amenities || []).slice(0, 4);
  const roomHref = buildRoomUrl(room, { checkIn, checkOut, guests });
  const checkoutHref = buildCheckoutUrl(room, { checkIn, checkOut, guests });

  return `
    <article class="room-card">
      <a
        href="${escapeHtml(roomHref)}"
        class="room-card-media"
        aria-label="View details for ${escapeHtml(room.name)}"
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
      </a>

      <div class="room-card-body">
        <div>
          <div class="room-title-row">
            <h3 class="room-name"><a href="${escapeHtml(roomHref)}" class="room-name-link">${escapeHtml(room.name)}</a></h3>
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
              ${nights > 1 ? `per night · ${formatINR(stayTotal)} for ${nights}n` : 'per night · excl. taxes'}
            </span>
          </div>

          <div class="room-card-actions">
            <a href="${escapeHtml(roomHref)}" class="btn-text">Details</a>
            ${soldOut
              ? `<span class="btn-pill btn-pill-primary btn-sm is-disabled" aria-disabled="true">Unavailable</span>`
              : `<a href="${escapeHtml(checkoutHref)}" class="btn-pill btn-pill-primary btn-sm">Reserve</a>`}
          </div>
        </div>
      </div>
    </article>
  `;
}
