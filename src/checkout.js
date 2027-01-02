/* ==========================================================================
   BN Palace · Patra Group — Dedicated Checkout Page Controller (/checkout)
   Full-page booking experience synced live with SQLite backend & R2 CDN.
   ========================================================================== */

import {
  toIsoDate,
  addDays,
  calcNights,
  formatINR,
  formatPrettyDate,
  escapeHtml,
  showToast,
  addSavedRef,
  buildRoomUrl,
  buildWhatsappUrl,
  downloadBookingIcs,
  initFormAriaSync,
  applyBasicBrandSettings,
} from './shared.js';

const params = new URLSearchParams(window.location.search);
const today = toIsoDate(new Date());

const state = {
  settings: {},
  rooms: [],
  room: null,
};

function getPricing() {
  const room = state.room;
  if (!room) return null;
  const checkIn = document.getElementById('co-checkin').value;
  const checkOut = document.getElementById('co-checkout').value;
  const nights = calcNights(checkIn, checkOut);
  const billNights = Math.max(1, nights);
  const roomsCount = Math.max(1, Number(document.getElementById('co-rooms').value) || 1);
  const adults = Math.max(1, Number(document.getElementById('co-adults').value) || 2);
  const children = Math.max(0, Number(document.getElementById('co-children').value) || 0);
  const includeBreakfast = document.getElementById('co-breakfast').checked;
  const airportPickup = document.getElementById('co-pickup').checked;

  const gstPct = Math.max(0, Number(state.settings.gst_percent ?? 12));
  const breakfastFee = Math.max(0, Number(state.settings.breakfast_fee ?? 199));
  const pickupFee = Math.max(0, Number(state.settings.airport_pickup_fee ?? 499));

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
  const room = state.room;
  const rawAvail = room
    ? typeof room.available_units === 'number'
      ? room.available_units
      : room.total_units
    : 4;
  const hint = document.getElementById('co-avail-hint');
  if (hint && room) {
    hint.textContent = rawAvail <= 0 ? 'Sold out for these dates' : rawAvail <= 2 ? `Only ${rawAvail} suite${rawAvail === 1 ? '' : 's'} left` : `${rawAvail} open`;
  }

  const bounds = {
    'co-rooms': { min: 1, max: Math.max(1, Math.min(10, rawAvail || 1)) },
    'co-adults': { min: 1, max: 12 },
    'co-children': { min: 0, max: 8 },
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

function renderRoomVisuals() {
  const room = state.room;
  if (!room) return;
  document.getElementById('co-suite-img').src = room.image_url;
  document.getElementById('co-suite-img').alt = room.name;
  document.getElementById('co-suite-name').textContent = room.name;
  document.getElementById('co-suite-specs').textContent = `${room.area_sqft} sq ft · ${room.bed_type} · Up to ${room.max_adults + room.max_children} guests · ${formatINR(room.base_price)}/night`;
  document.getElementById('co-summary-img').src = room.image_url;
  document.getElementById('co-summary-img').alt = room.name;
  document.getElementById('co-summary-name').textContent = room.name;

  const backLink = document.getElementById('co-back-link');
  if (backLink) {
    backLink.href = buildRoomUrl(room, {
      checkIn: document.getElementById('co-checkin').value,
      checkOut: document.getElementById('co-checkout').value,
      guests: Number(document.getElementById('co-adults').value) || 2,
    });
  }

  const select = document.getElementById('co-room-select');
  if (select) {
    select.innerHTML = state.rooms
      .map((r) => {
        const diff = r.base_price - room.base_price;
        const diffLabel =
          r.id === room.id
            ? 'Selected'
            : diff > 0
              ? `+${formatINR(diff)}/n`
              : `-${formatINR(Math.abs(diff))}/n`;
        const avail = typeof r.available_units === 'number' ? r.available_units : r.total_units;
        return `<option value="${r.id}" ${r.id === room.id ? 'selected' : ''} ${avail <= 0 ? 'disabled' : ''}>${escapeHtml(r.name)} · ${formatINR(r.base_price)}/n${avail <= 0 ? ' (Sold out)' : r.id === room.id ? '' : ` (${diffLabel})`}</option>`;
      })
      .join('');
  }
}

function renderSummary() {
  updateStepperBounds();
  const p = getPricing();
  if (!p) return;

  document.getElementById('co-breakfast-rate').textContent = String(p.breakfastFee);
  document.getElementById('co-pickup-rate').textContent = String(p.pickupFee);
  document.getElementById('co-breakfast-live').textContent = `+${formatINR(p.breakfastPotential)}`;
  document.getElementById('co-pickup-live').textContent = `+${formatINR(p.pickupFee)}`;

  document.querySelectorAll('[data-nights-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.nightsPreset) === p.nights);
  });

  document.getElementById('co-summary-dates').textContent = `${formatPrettyDate(p.checkIn)} → ${formatPrettyDate(p.checkOut)} · ${p.billNights} night${p.billNights > 1 ? 's' : ''} · ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}`;

  const savingsEl = document.getElementById('co-savings-banner');
  if (p.savingsAmount > 0) {
    savingsEl.textContent = `Direct booking perk · You save ${formatINR(p.savingsAmount)} vs rack rate`;
    savingsEl.hidden = false;
  } else {
    savingsEl.hidden = true;
  }

  document.getElementById('co-fare-breakdown').innerHTML = `
    <div class="fare-row">
      <span>${formatINR(state.room.base_price)} × ${p.billNights} night${p.billNights > 1 ? 's' : ''} × ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}</span>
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
}

function setProgress(step) {
  [1, 2, 3].forEach((n) => {
    const el = document.getElementById(`co-step-ind-${n}`);
    if (!el) return;
    el.classList.toggle('is-active', n === step);
    el.classList.toggle('is-done', n < step);
    if (n === step) el.setAttribute('aria-current', 'step');
    else el.removeAttribute('aria-current');
  });
  document.getElementById('co-fill-1').style.width = step >= 2 ? '100%' : '0%';
  document.getElementById('co-fill-2').style.width = step >= 3 ? '100%' : '0%';
}

function renderConfirmation(booking) {
  document.getElementById('co-eyebrow').textContent = 'Reservation Confirmed · BN Palace';
  document.getElementById('co-title').textContent = 'We look forward to welcoming you';
  setProgress(3);

  document.getElementById('checkout-form').hidden = true;
  const wrap = document.getElementById('checkout-confirmation');
  wrap.hidden = false;

  wrap.innerHTML = `
    <div class="boarding-pass">
      <div class="bp-hero">
        <div class="bp-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2>Reservation Confirmed</h2>
        <p>Saved directly with BN Palace, Patra Group. Pay at the front desk upon arrival — no prepayment needed.</p>
        <button type="button" class="bp-ref-btn" id="bp-copy-ref" title="Copy booking reference">
          <span>${escapeHtml(booking.code)}</span>
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
        </button>
      </div>

      <div class="bp-tear" aria-hidden="true"><span class="bp-tear-left"></span></div>

      <div class="bp-body">
        ${booking.room_image_url ? `
          <div class="co-confirm-media">
            <img src="${escapeHtml(booking.room_image_url)}" alt="${escapeHtml(booking.room_name)}" />
          </div>
        ` : ''}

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
          <a class="btn-pill btn-pill-primary" href="${buildWhatsappUrl(booking, state.settings)}" target="_blank" rel="noopener noreferrer">
            Confirm on WhatsApp
          </a>
          <button type="button" class="btn-pill btn-pill-outline" id="pass-ics-btn">Add to Calendar</button>
          <button type="button" class="btn-pill btn-pill-outline" id="pass-print-btn">Print Pass</button>
          <a href="/" class="btn-text">← Return Home</a>
        </div>

        <p class="bp-address-note">
          <strong>BN Palace · Patra Group:</strong> ${escapeHtml(state.settings.address_line1 || 'Plot No. 701, Sukanta Pally West')}, ${escapeHtml(state.settings.city_postal || 'Kolkata 700065')} · Need directions? Call ${escapeHtml(state.settings.phone || '+91 93304 67877')}.
        </p>
      </div>
    </div>
  `;

  wrap.querySelector('#bp-copy-ref')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(booking.code);
    showToast(`Copied ${booking.code}`);
  });
  wrap.querySelector('#pass-ics-btn')?.addEventListener('click', () => {
    downloadBookingIcs(booking, state.settings);
    showToast('Calendar invite downloaded');
  });
  wrap.querySelector('#pass-print-btn')?.addEventListener('click', () => window.print());
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function refreshAvailability() {
  const ci = document.getElementById('co-checkin').value;
  const co = document.getElementById('co-checkout').value;
  if (!ci || !co || co <= ci) return;
  const res = await fetch(`/api/rooms?checkIn=${encodeURIComponent(ci)}&checkOut=${encodeURIComponent(co)}`);
  if (!res.ok) return;
  const data = await res.json();
  state.rooms = data.rooms || [];
  const next = state.rooms.find((r) => r.id === state.room?.id) || state.rooms[0];
  if (next) state.room = next;
  renderRoomVisuals();
  renderSummary();
}

function bindEvents() {
  const ci = document.getElementById('co-checkin');
  const co = document.getElementById('co-checkout');

  const syncDates = () => {
    ci.min = today;
    if (ci.value && co.value && co.value <= ci.value) {
      co.value = addDays(ci.value, 1);
    }
    if (ci.value) co.min = addDays(ci.value, 1);
    refreshAvailability();
  };

  ci.addEventListener('change', syncDates);
  co.addEventListener('change', syncDates);
  document.getElementById('co-breakfast').addEventListener('change', renderSummary);
  document.getElementById('co-pickup').addEventListener('change', renderSummary);

  document.getElementById('co-room-select').addEventListener('change', (e) => {
    const next = state.rooms.find((r) => r.id === Number(e.target.value));
    if (!next) return;
    state.room = next;
    renderRoomVisuals();
    renderSummary();
  });

  document.querySelectorAll('[data-nights-preset]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!ci.value) ci.value = today;
      co.value = addDays(ci.value, Number(btn.dataset.nightsPreset));
      syncDates();
    }),
  );

  document.querySelectorAll('[data-step-target]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.stepTarget;
      const input = document.getElementById(id);
      input.value = String((Number(input.value) || 0) + Number(btn.dataset.stepDir));
      renderSummary();
    }),
  );

  document.getElementById('arrival-pills').addEventListener('change', (e) => {
    if (e.target.name === 'arrival_window') {
      document.getElementById('guest-arrival').value = e.target.value;
    }
  });

  document.getElementById('request-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.req-chip');
    if (!chip) return;
    const area = document.getElementById('guest-requests');
    const addition = chip.dataset.req;
    if (!area.value.includes(addition.trim())) {
      area.value = area.value ? `${area.value.trim()} · ${addition}` : addition;
    }
    area.focus();
  });

  // Update stepper to step 2 as guest fills personal details
  document.getElementById('co-section-guest').addEventListener('focusin', () => setProgress(2), { once: true });

  document.getElementById('checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      setProgress(2);
      form.querySelector(':invalid')?.focus();
      form.reportValidity();
      return;
    }

    const p = getPricing();
    const err = document.getElementById('co-submit-error');
    const btn = document.getElementById('co-confirm-btn');
    const lbl = btn.querySelector('.btn-label');
    err.hidden = true;

    if (!p || p.nights < 1) {
      err.textContent = 'Please select valid check-in and check-out dates.';
      err.hidden = false;
      return;
    }

    btn.disabled = true;
    lbl.textContent = 'Securing your suite…';

    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_id: state.room.id,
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        err.textContent = data.error || 'Could not complete reservation.';
        err.hidden = false;
        return;
      }

      addSavedRef({
        code: data.booking.code,
        phone: data.booking.guest_phone,
        room_name: data.booking.room_name,
        check_in: data.booking.check_in,
        check_out: data.booking.check_out,
        total_amount: data.booking.total_amount,
      });
      renderConfirmation(data.booking);
    } catch {
      err.textContent = 'Network error. Please try again.';
      err.hidden = false;
    } finally {
      btn.disabled = false;
      lbl.textContent = 'Confirm Reservation';
    }
  });
}

async function boot() {
  initFormAriaSync();

  const initCi = params.get('checkIn') || today;
  let initCo = params.get('checkOut') || addDays(initCi, 1);
  if (initCo <= initCi) initCo = addDays(initCi, 1);

  document.getElementById('co-checkin').min = today;
  document.getElementById('co-checkin').value = initCi;
  document.getElementById('co-checkout').min = addDays(initCi, 1);
  document.getElementById('co-checkout').value = initCo;
  document.getElementById('co-adults').value = String(Math.max(1, Math.min(12, Number(params.get('guests')) || 2)));
  document.getElementById('co-rooms').value = String(Math.max(1, Math.min(4, Number(params.get('rooms')) || 1)));
  if (params.get('breakfast') === '1') document.getElementById('co-breakfast').checked = true;
  if (params.get('pickup') === '1') document.getElementById('co-pickup').checked = true;

  try {
    const qs = new URLSearchParams({ checkIn: initCi, checkOut: initCo });
    const res = await fetch(`/api/bootstrap?${qs.toString()}`);
    if (!res.ok) throw new Error('Unable to load checkout');
    const data = await res.json();
    state.settings = data.settings || {};
    state.rooms = data.rooms || [];
    applyBasicBrandSettings(state.settings);

    const requested = params.get('room') || '';
    state.room =
      state.rooms.find((r) => r.slug === requested || String(r.id) === requested) ||
      state.rooms[0];

    renderRoomVisuals();
    renderSummary();
    bindEvents();
  } catch (err) {
    console.error(err);
    showToast('Could not connect to reservation server.');
  }
}

document.addEventListener('DOMContentLoaded', boot);
