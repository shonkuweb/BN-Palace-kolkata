/* ==========================================================================
   BN Palace · Patra Group — Zero-Scroll 3-Step Checkout Wizard (/checkout)
   Steps 1 → 2 → 3 swap smoothly in place inside 100dvh with no page scroll.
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
  step: 1,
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
    hint.textContent = rawAvail <= 0 ? 'Sold out' : rawAvail <= 2 ? `${rawAvail} left` : `${rawAvail} open`;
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
  document.getElementById('co-suite-specs').textContent = `${room.area_sqft} sq ft · ${room.bed_type} · ${formatINR(room.base_price)}/night`;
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
        const avail = typeof r.available_units === 'number' ? r.available_units : r.total_units;
        return `<option value="${r.id}" ${r.id === room.id ? 'selected' : ''} ${avail <= 0 ? 'disabled' : ''}>${escapeHtml(r.name)} · ${formatINR(r.base_price)}/n${avail <= 0 ? ' (Sold out)' : ''}</option>`;
      })
      .join('');
  }
}

function renderSummary() {
  updateStepperBounds();
  const p = getPricing();
  if (!p) return;

  document.getElementById('co-breakfast-live').textContent = `+${formatINR(p.breakfastPotential)}`;
  document.getElementById('co-pickup-live').textContent = `+${formatINR(p.pickupFee)}`;

  document.querySelectorAll('[data-nights-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.nightsPreset) === p.nights);
  });

  const dateLine = `${formatPrettyDate(p.checkIn)} → ${formatPrettyDate(p.checkOut)} · ${p.billNights}N`;
  document.getElementById('co-summary-dates').textContent = `${dateLine} · ${p.roomsCount} room${p.roomsCount > 1 ? 's' : ''}`;
  document.getElementById('co-recap-text').textContent = `${state.room.name} · ${p.billNights}N · ${p.adults + p.children} guest${p.adults + p.children > 1 ? 's' : ''}`;

  document.getElementById('co-total-1').textContent = formatINR(p.totalAmount);
  document.getElementById('co-total-2').textContent = formatINR(p.totalAmount);

  const savingsEl = document.getElementById('co-savings-banner');
  if (p.savingsAmount > 0) {
    savingsEl.textContent = `Save ${formatINR(p.savingsAmount)} with direct rate`;
    savingsEl.hidden = false;
  } else {
    savingsEl.hidden = true;
  }

  document.getElementById('co-fare-breakdown-desktop').innerHTML = `
    <div class="fare-row">
      <span>${formatINR(state.room.base_price)} × ${p.billNights}n × ${p.roomsCount}</span>
      <strong>${formatINR(p.roomSubtotal)}</strong>
    </div>
    ${p.breakfastTotal > 0 ? `<div class="fare-row"><span>Breakfast</span><strong>${formatINR(p.breakfastTotal)}</strong></div>` : ''}
    ${p.pickupTotal > 0 ? `<div class="fare-row"><span>Airport cab</span><strong>${formatINR(p.pickupTotal)}</strong></div>` : ''}
    <div class="fare-row">
      <span>GST (${p.gstPct}%)</span>
      <strong>${formatINR(p.taxAmount)}</strong>
    </div>
    <div class="fare-row is-total">
      <span>Total (Pay at hotel)</span>
      <span>${formatINR(p.totalAmount)}</span>
    </div>
  `;
}

function goToStep(step) {
  state.step = step;
  const p1 = document.getElementById('co-pane-1');
  const p2 = document.getElementById('co-pane-2');
  const p3 = document.getElementById('co-pane-3');

  p1.hidden = step !== 1;
  p2.hidden = step !== 2;
  p3.hidden = step !== 3;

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

  if (step === 2) {
    renderSummary();
    document.getElementById('guest-name')?.focus({ preventScroll: true });
  }
}

function renderConfirmation(booking) {
  const pane = document.getElementById('co-pane-3');
  pane.innerHTML = `
    <div class="cw-done-scroll">
      <div class="cw-done-card">
        <div class="cw-done-hero">
          <div class="bp-check" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1>Booking confirmed</h1>
          <p>Pay at the hotel front desk on check-in.</p>
          <button type="button" class="bp-ref-btn" id="bp-copy-ref" title="Copy reference">
            <span>${escapeHtml(booking.code)}</span>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
          </button>
        </div>

        <div class="cw-done-body">
          <dl class="cw-done-grid">
            <div><dt>Guest</dt><dd>${escapeHtml(booking.guest_name)}</dd></div>
            <div><dt>Suite</dt><dd>${escapeHtml(booking.room_name)} ×${booking.rooms_count}</dd></div>
            <div><dt>Check-in</dt><dd>${formatPrettyDate(booking.check_in)}</dd></div>
            <div><dt>Check-out</dt><dd>${formatPrettyDate(booking.check_out)}</dd></div>
            <div><dt>Arrival</dt><dd>${escapeHtml(booking.arrival_time)}</dd></div>
            <div><dt>Total</dt><dd>${formatINR(booking.total_amount)}</dd></div>
          </dl>

          <div class="cw-done-actions">
            <a class="btn-pill btn-pill-primary btn-sm" href="${buildWhatsappUrl(booking, state.settings)}" target="_blank" rel="noopener noreferrer">WhatsApp Desk</a>
            <button type="button" class="btn-pill btn-pill-outline btn-sm" id="pass-ics-btn">Calendar</button>
            <button type="button" class="btn-pill btn-pill-outline btn-sm" id="pass-print-btn">Print</button>
            <a href="/" class="btn-text">Home</a>
          </div>
        </div>
      </div>
    </div>
  `;

  pane.querySelector('#bp-copy-ref')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(booking.code);
    showToast(`Copied ${booking.code}`);
  });
  pane.querySelector('#pass-ics-btn')?.addEventListener('click', () => {
    downloadBookingIcs(booking, state.settings);
    showToast('Calendar invite downloaded');
  });
  pane.querySelector('#pass-print-btn')?.addEventListener('click', () => window.print());

  goToStep(3);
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

  // Step 1 -> Step 2 in place
  document.getElementById('co-next-btn').addEventListener('click', () => {
    const p = getPricing();
    const err = document.getElementById('co-step1-error');
    if (!p || p.nights < 1) {
      err.textContent = 'Select valid check-in and check-out dates.';
      err.hidden = false;
      return;
    }
    const rawAvail = typeof state.room.available_units === 'number' ? state.room.available_units : state.room.total_units;
    if (rawAvail <= 0) {
      err.textContent = 'Selected suite is sold out for these dates. Choose another suite above.';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    goToStep(2);
  });

  document.getElementById('co-prev-btn').addEventListener('click', () => goToStep(1));
  document.getElementById('co-edit-stay-btn').addEventListener('click', () => goToStep(1));

  // Step 2 -> Submit -> Step 3 in place
  document.getElementById('checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.step === 1) {
      document.getElementById('co-next-btn').click();
      return;
    }

    const nameEl = document.getElementById('guest-name');
    const phoneEl = document.getElementById('guest-phone');
    const emailEl = document.getElementById('guest-email');
    if (!nameEl.checkValidity() || !phoneEl.checkValidity() || !emailEl.checkValidity()) {
      [nameEl, phoneEl, emailEl].find((el) => !el.checkValidity())?.focus({ preventScroll: true });
      e.currentTarget.reportValidity();
      return;
    }

    const p = getPricing();
    const err = document.getElementById('co-submit-error');
    const btn = document.getElementById('co-confirm-btn');
    const lbl = btn.querySelector('.btn-label');
    err.hidden = true;
    btn.disabled = true;
    lbl.textContent = 'Booking…';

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
          guest_name: nameEl.value.trim(),
          guest_phone: phoneEl.value.trim(),
          guest_email: emailEl.value.trim(),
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
      lbl.textContent = 'Confirm';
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
    goToStep(1);
  } catch (err) {
    console.error(err);
    showToast('Could not connect to reservation server.');
  }
}

document.addEventListener('DOMContentLoaded', boot);
