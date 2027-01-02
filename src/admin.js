/* ==========================================================================
   BN Palace · Patra Group — Admin Portal Controller (Mobile-First)
   Real-time sync with SQLite DB, Cloudflare R2, 1-tap check-in/out,
   and inline room price / availability / visibility controls.
   ========================================================================== */

const state = {
  admin: null,
  storage: { mode: 'local' },
  tab: 'overview',
  bookingFilter: 'all',
  bookingSearch: '',
  rooms: [],
  gallery: [],
  reviews: [],
  settings: {},
  bookingsMap: new Map(),
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inr(n) {
  return `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function toast(msg) {
  const el = $('admin-toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2800);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    ...opts,
  });
  if (res.status === 401 && !url.includes('/login') && !url.includes('/me')) {
    showAuth();
    throw new Error('Session expired');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showAuth() {
  $('auth-screen').hidden = false;
  $('admin-shell').hidden = true;
  const bnav = $('mobile-bottom-nav');
  if (bnav) bnav.hidden = true;
}

function showShell() {
  $('auth-screen').hidden = true;
  $('admin-shell').hidden = false;
  const bnav = $('mobile-bottom-nav');
  if (bnav) bnav.hidden = false;

  const chip = $('storage-chip');
  const pill = $('media-storage-pill');
  const mobDot = $('mobile-storage-dot');
  if (state.storage?.mode === 'r2') {
    chip.textContent = `R2 Active · ${state.storage.bucket || 'Cloudflare'}`;
    pill.textContent = 'Cloudflare R2';
    if (mobDot) mobDot.textContent = 'R2 Connected';
  } else {
    chip.textContent = 'Local Storage (Add R2 keys)';
    pill.textContent = 'Local Volume';
    if (mobDot) mobDot.textContent = 'Local Storage';
  }
}

function setPendingBadges(count) {
  const n = Number(count || 0);
  ['nav-pending-badge', 'mob-pending-badge'].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.textContent = String(n);
    el.hidden = n === 0;
  });
}

/* ---------- Navigation ---------- */

const TAB_META = {
  overview: { eyebrow: 'Management Console', title: 'Overview' },
  bookings: { eyebrow: 'Guest Ledger', title: 'Bookings' },
  rooms: { eyebrow: 'Inventory & Pricing', title: 'Rooms & Rates' },
  media: { eyebrow: 'Cloudflare R2 CDN', title: 'Media & Gallery' },
  reviews: { eyebrow: 'Social Proof', title: 'Guest Reviews' },
  settings: { eyebrow: 'Live Sync', title: 'Settings' },
};

async function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.side-link').forEach((b) =>
    b.classList.toggle('is-active', b.dataset.tab === tab),
  );
  document.querySelectorAll('.mob-tab[data-tab]').forEach((b) =>
    b.classList.toggle('is-active', b.dataset.tab === tab),
  );
  const moreTab = $('mob-more-tab');
  if (moreTab) {
    moreTab.classList.toggle('is-active', tab === 'reviews' || tab === 'settings');
  }

  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.hidden = p.id !== `tab-${tab}`;
  });
  $('topbar-eyebrow').textContent = TAB_META[tab].eyebrow;
  $('topbar-title').textContent = TAB_META[tab].title;

  const actions = $('topbar-actions');
  if (tab === 'rooms') {
    actions.innerHTML = '<button type="button" class="btn btn-primary btn-sm" id="add-room-btn">+ Add Room</button>';
    $('add-room-btn')?.addEventListener('click', () => openRoomModal(null));
  } else {
    actions.innerHTML = '<button type="button" class="btn btn-outline btn-sm" id="refresh-tab-btn">Refresh</button>';
    $('refresh-tab-btn')?.addEventListener('click', () => switchTab(tab));
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (tab === 'overview') await loadOverview();
  if (tab === 'bookings') await loadBookings();
  if (tab === 'rooms') await loadRooms();
  if (tab === 'media') await loadMedia();
  if (tab === 'reviews') await loadReviews();
  if (tab === 'settings') await loadSettings();
}

/* ---------- Overview ---------- */

async function loadOverview() {
  const data = await api('/api/admin/dashboard');
  const m = data.metrics;
  setPendingBadges(m.pending_count);

  $('kpi-grid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Revenue</div>
      <div class="kpi-val">${inr(m.confirmed_revenue)}</div>
      <div class="kpi-sub">${m.confirmed_bookings} confirmed</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Occupancy</div>
      <div class="kpi-val">${m.occupancy_rate}%</div>
      <div class="kpi-sub">${m.occupied_tonight} / ${m.total_units} tonight</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending</div>
      <div class="kpi-val">${m.pending_count}</div>
      <div class="kpi-sub">Needs action</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">In / Out</div>
      <div class="kpi-val">${m.arrivals_today} / ${m.departures_today}</div>
      <div class="kpi-sub">Today</div>
    </div>
  `;

  $('recent-bookings-table').innerHTML = renderBookingsView(data.recent_bookings);

  $('inventory-bars').innerHTML = data.rooms_summary
    .map((r) => {
      const pct = r.total_units > 0 ? Math.round((r.booked_tonight / r.total_units) * 100) : 0;
      return `
        <div class="inv-row">
          <div class="inv-meta">
            <strong>${escapeHtml(r.name)}</strong>
            <span>${r.available_tonight} open / ${r.total_units}</span>
          </div>
          <div class="inv-track"><div class="inv-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');
}

/* ---------- Bookings (Table on Desktop, Action Cards on Mobile) ---------- */

function getQuickAction(b) {
  if (b.status === 'pending') return { status: 'confirmed', label: 'Confirm' };
  if (b.status === 'confirmed') return { status: 'checked_in', label: 'Check In' };
  if (b.status === 'checked_in') return { status: 'completed', label: 'Check Out' };
  return null;
}

function getWhatsappLink(b) {
  const digits = String(b.guest_phone || '').replace(/\D+/g, '');
  if (!digits) return '#';
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const statusLabel = String(b.status || 'pending').replace(/_/g, ' ').toUpperCase();
  const msg = `Hello ${b.guest_name || 'Guest'}, your reservation ${b.code || ''} at BN Palace (${b.room_name || 'Room'}, ${b.check_in || ''} to ${b.check_out || ''}) is ${statusLabel}.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

function renderBookingsView(rows, opts = {}) {
  if (!rows || !rows.length) {
    const filtered = opts.isFiltered;
    return `
      <div class="empty-state">
        <strong>${filtered ? 'No matching reservations' : 'No reservations yet'}</strong>
        <p>${filtered ? 'Try another status filter or clear your search term.' : 'New bookings from the website will appear here instantly.'}</p>
        ${filtered ? '<button type="button" class="btn btn-outline btn-sm" data-reset-bk-filters="1">Show All Bookings</button>' : ''}
      </div>
    `;
  }

  rows.forEach((b) => state.bookingsMap.set(Number(b.id), b));

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>Ref</th>
          <th>Guest</th>
          <th>Room</th>
          <th>Dates</th>
          <th>Total</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((b) => {
            const qa = getQuickAction(b);
            const statusText = String(b.status || 'pending').replace(/_/g, ' ');
            return `
              <tr>
                <td><strong>${escapeHtml(b.code)}</strong></td>
                <td>${escapeHtml(b.guest_name)}<br><span class="muted">${escapeHtml(b.guest_phone)}</span></td>
                <td>${escapeHtml(b.room_name || 'Room')} ×${Number(b.rooms_count) || 1}</td>
                <td>${fmtDate(b.check_in)} → ${fmtDate(b.check_out)}</td>
                <td><strong>${inr(b.total_amount)}</strong></td>
                <td><span class="status-pill is-${escapeHtml(b.status || 'pending')}">${escapeHtml(statusText)}</span></td>
                <td>
                  <div class="tbl-actions">
                    ${qa ? `<button type="button" class="btn btn-sm btn-checkin" data-quick-status="${qa.status}" data-bk-id="${b.id}" data-bk-code="${escapeHtml(b.code)}">${qa.label}</button>` : ''}
                    <button type="button" class="btn btn-outline btn-sm" data-edit-booking-id="${b.id}">Manage</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  const cardsHtml = `
    <div class="bookings-cards">
      ${rows
        .map((b) => {
          const qa = getQuickAction(b);
          const tel = String(b.guest_phone || '').replace(/[^+\d]/g, '');
          const statusText = String(b.status || 'pending').replace(/_/g, ' ');
          const payText = String(b.payment_status || 'pay_at_hotel').replace(/_/g, ' ');
          const isPaid = b.payment_status === 'paid';
          return `
            <article class="bk-card">
              <div class="bk-card-top">
                <span class="bk-card-ref">${escapeHtml(b.code)}</span>
                <div class="bk-card-badges">
                  <span class="pay-chip ${isPaid ? 'is-paid' : ''}">${escapeHtml(payText)}</span>
                  <span class="status-pill is-${escapeHtml(b.status || 'pending')}">${escapeHtml(statusText)}</span>
                </div>
              </div>
              <div class="bk-card-guest">
                <strong>${escapeHtml(b.guest_name)}</strong>
                ${tel ? `<a href="tel:${escapeHtml(tel)}" class="bk-card-phone">${escapeHtml(b.guest_phone)}</a>` : ''}
              </div>
              <div class="bk-card-meta">
                <div>
                  <div class="bk-card-room">${escapeHtml(b.room_name || 'Room')} ×${Number(b.rooms_count) || 1}</div>
                  <div class="muted" style="margin:2px 0 0;">${fmtDate(b.check_in)} → ${fmtDate(b.check_out)} · ${Number(b.nights) || 1}n</div>
                </div>
                <strong>${inr(b.total_amount)}</strong>
              </div>
              <div class="bk-card-actions">
                ${qa ? `<button type="button" class="btn btn-primary btn-sm bk-act-primary" data-quick-status="${qa.status}" data-bk-id="${b.id}" data-bk-code="${escapeHtml(b.code)}">${qa.label}</button>` : ''}
                <a href="${getWhatsappLink(b)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">WhatsApp</a>
                <button type="button" class="btn btn-outline btn-sm" data-edit-booking-id="${b.id}">Manage</button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  return tableHtml + cardsHtml;
}

function resetBookingFilters() {
  state.bookingFilter = 'all';
  state.bookingSearch = '';
  const search = $('booking-search');
  if (search) search.value = '';
  document.querySelectorAll('#booking-status-tabs .chip-btn').forEach((b) =>
    b.classList.toggle('is-active', b.dataset.status === 'all'),
  );
  loadBookings();
}

async function loadBookings() {
  const container = $('all-bookings-table');
  const countLabel = $('bookings-count-label');
  const clearBtn = $('bookings-clear-filter');
  const isFiltered = state.bookingFilter !== 'all' || Boolean(state.bookingSearch);
  if (clearBtn) clearBtn.hidden = !isFiltered;

  try {
    const params = new URLSearchParams({
      status: state.bookingFilter,
      q: state.bookingSearch,
    });
    const data = await api(`/api/admin/bookings?${params.toString()}`);
    const list = Array.isArray(data.bookings) ? data.bookings : [];
    if (countLabel) {
      const label = state.bookingFilter === 'all' ? 'total' : state.bookingFilter.replace(/_/g, ' ');
      countLabel.textContent = `${list.length} reservation${list.length === 1 ? '' : 's'} · ${label}`;
    }
    container.innerHTML = renderBookingsView(list, { isFiltered });
    if (!isFiltered) {
      const pending = list.filter((b) => b.status === 'pending').length;
      setPendingBadges(pending);
    }
  } catch (ex) {
    if (countLabel) countLabel.textContent = 'Unable to load bookings';
    container.innerHTML = `
      <div class="empty-state">
        <strong>Could not load bookings</strong>
        <p>${escapeHtml(ex.message || 'Check your connection and try again.')}</p>
        <button type="button" class="btn btn-primary btn-sm" data-retry-bookings="1">Retry</button>
      </div>
    `;
  }
}

async function quickUpdateBookingStatus(id, code, status) {
  const updateBody = { status };
  if (status === 'completed') updateBody.payment_status = 'paid';
  await api(`/api/admin/bookings/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updateBody),
  });
  const labelMap = {
    confirmed: 'Confirmed',
    checked_in: 'Checked in',
    completed: 'Checked out & marked paid',
    cancelled: 'Cancelled',
  };
  toast(`${code}: ${labelMap[status] || status}`);
  if (state.tab === 'overview') await loadOverview();
  else await loadBookings();
}

function openBookingDialog(booking) {
  const dialog = $('booking-edit-dialog');
  const body = $('booking-edit-body');

  body.innerHTML = `
    <dl class="detail-dl">
      <div><dt>Reference</dt><dd>${escapeHtml(booking.code)}</dd></div>
      <div><dt>Total</dt><dd>${inr(booking.total_amount)}</dd></div>
      <div><dt>Guest</dt><dd>${escapeHtml(booking.guest_name)} (${escapeHtml(booking.guest_phone)})</dd></div>
      <div><dt>Room</dt><dd>${escapeHtml(booking.room_name)} × ${booking.rooms_count}</dd></div>
      <div><dt>Stay</dt><dd>${booking.check_in} → ${booking.check_out} (${booking.nights}n)</dd></div>
      <div><dt>Arrival</dt><dd>${escapeHtml(booking.arrival_time)}</dd></div>
      ${booking.include_breakfast ? `<div><dt>Add-on</dt><dd>Breakfast included</dd></div>` : ''}
      ${booking.airport_pickup ? `<div><dt>Add-on</dt><dd>Airport Pickup (CCU)</dd></div>` : ''}
    </dl>
    ${booking.special_requests ? `<p class="muted" style="margin-bottom:14px;"><strong>Guest note:</strong> ${escapeHtml(booking.special_requests)}</p>` : ''}

    <form id="booking-update-form">
      <div class="form-row-2">
        <div class="field">
          <label for="bk-upd-status">Booking Status</label>
          <select id="bk-upd-status">
            ${['pending', 'confirmed', 'checked_in', 'completed', 'cancelled']
              .map((s) => `<option value="${s}" ${booking.status === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label for="bk-upd-pay">Payment Status</label>
          <select id="bk-upd-pay">
            ${['pay_at_hotel', 'partial', 'paid', 'refunded']
              .map((p) => `<option value="${p}" ${booking.payment_status === p ? 'selected' : ''}>${p.replace(/_/g, ' ')}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label for="bk-upd-notes">Internal Staff Notes</label>
        <textarea id="bk-upd-notes" rows="2">${escapeHtml(booking.admin_notes || '')}</textarea>
      </div>
      <div class="dialog-actions" style="flex-wrap:wrap;">
        <button type="submit" class="btn btn-primary">Save Update</button>
        <a href="${getWhatsappLink(booking)}" target="_blank" rel="noopener" class="btn btn-outline">WhatsApp Guest</a>
        <button type="button" class="btn btn-danger" id="bk-del-btn" style="margin-left:auto;">Delete</button>
      </div>
    </form>
  `;

  body.querySelector('#booking-update-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api(`/api/admin/bookings/${booking.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: $('bk-upd-status').value,
        payment_status: $('bk-upd-pay').value,
        admin_notes: $('bk-upd-notes').value,
      }),
    });
    dialog.close();
    toast(`Updated ${booking.code}`);
    if (state.tab === 'overview') loadOverview();
    else loadBookings();
  });

  body.querySelector('#bk-del-btn').addEventListener('click', async () => {
    if (!confirm(`Permanently delete booking ${booking.code}?`)) return;
    await api(`/api/admin/bookings/${booking.id}`, { method: 'DELETE' });
    dialog.close();
    toast('Booking deleted');
    if (state.tab === 'overview') loadOverview();
    else loadBookings();
  });

  dialog.showModal();
}

/* ---------- Rooms & Rates (Inline Quick Price, Units & Live Toggle) ---------- */

async function loadRooms() {
  const data = await api('/api/admin/rooms');
  state.rooms = data.rooms;
  $('rooms-admin-grid').innerHTML = state.rooms
    .map(
      (r) => `
      <article class="room-adm-card">
        <img src="${escapeHtml(r.image_url)}" alt="${escapeHtml(r.name)}" loading="lazy" />
        <div class="room-adm-body">
          <div class="room-adm-meta">
            <h3>${escapeHtml(r.name)}</h3>
            <span class="status-pill ${r.is_active ? 'is-confirmed' : 'is-cancelled'}">${r.is_active ? 'Live' : 'Hidden'}</span>
          </div>
          <p class="muted" style="margin:0;">${r.area_sqft} sq ft · ${escapeHtml(r.bed_type)} · ${escapeHtml(r.category)}</p>

          <div class="room-quick-bar">
            <div class="rq-block">
              <span>Available Units</span>
              <div class="rq-stepper">
                <button type="button" class="rq-step-btn" data-unit-step="-1" data-room-id="${r.id}" aria-label="Decrease rooms">−</button>
                <strong id="rq-units-${r.id}">${r.total_units}</strong>
                <button type="button" class="rq-step-btn" data-unit-step="1" data-room-id="${r.id}" aria-label="Increase rooms">+</button>
              </div>
            </div>

            <div class="rq-block">
              <span>Nightly Rate (₹)</span>
              <div class="rq-price-edit">
                <input type="number" min="100" step="50" id="rq-price-${r.id}" value="${r.base_price}" aria-label="Nightly rate for ${escapeHtml(r.name)}" />
                <button type="button" class="rq-save-price" data-save-price="${r.id}">Save</button>
              </div>
            </div>
          </div>

          <div class="room-adm-actions">
            <button type="button" class="btn btn-primary btn-sm" data-edit-room="${r.id}">Edit Details &amp; Photo</button>
            <button type="button" class="room-toggle-btn" data-toggle-room="${r.id}">
              ${r.is_active ? 'Hide' : 'Show Live'}
            </button>
          </div>
        </div>
      </article>
    `,
    )
    .join('');
}

async function patchRoomQuick(roomId, updates, msg) {
  const room = state.rooms.find((r) => r.id === Number(roomId));
  if (!room) return;
  const res = await api(`/api/admin/rooms/${room.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...room, ...updates }),
  });
  Object.assign(room, res.room);
  toast(msg);
  await loadRooms();
}

function openRoomModal(room) {
  $('red-title').textContent = room ? `Edit ${room.name}` : 'Add New Room Type';
  $('rm-id').value = room ? String(room.id) : '';
  $('rm-name').value = room?.name || '';
  $('rm-category').value = room?.category || 'couple';
  $('rm-tagline').value = room?.tagline || '';
  $('rm-desc').value = room?.description || '';
  $('rm-price').value = room?.base_price ?? 1499;
  $('rm-rack').value = room?.rack_price ?? 1999;
  $('rm-units').value = room?.total_units ?? 2;
  $('rm-sqft').value = room?.area_sqft ?? 220;
  $('rm-adults').value = room?.max_adults ?? 2;
  $('rm-children').value = room?.max_children ?? 1;
  $('rm-bed').value = room?.bed_type || 'Queen Bed';
  $('rm-badge').value = room?.badge || '';
  $('rm-amenities').value = (room?.amenities || []).join(', ');
  $('rm-image-url').value = room?.image_url || '';
  $('rm-active').checked = room ? room.is_active : true;
  $('rm-image-file').value = '';

  const delBtn = $('rm-del-btn');
  if (delBtn) delBtn.hidden = !room;

  $('room-edit-dialog').showModal();
}

async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  return api('/api/admin/upload', { method: 'POST', body: fd });
}

/* ---------- Media & Cloudflare R2 ---------- */

async function loadMedia() {
  const data = await api('/api/admin/gallery');
  state.gallery = data.gallery;
  $('media-grid').innerHTML = state.gallery
    .map(
      (item) => `
      <article class="media-tile">
        <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" loading="lazy" />
        <div class="media-tile-body">
          <strong>${escapeHtml(item.title)}</strong>
          <span class="muted">${escapeHtml(item.category)} · ${escapeHtml(item.caption || '')}</span>
          <div class="media-tile-actions">
            <button type="button" class="btn btn-outline btn-sm" data-copy-url="${escapeHtml(item.image_url)}">Copy URL</button>
            <button type="button" class="btn btn-outline btn-sm" data-set-hero="${escapeHtml(item.image_url)}">Set Hero</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-media="${item.id}">Delete</button>
          </div>
        </div>
      </article>
    `,
    )
    .join('');
}

/* ---------- Reviews ---------- */

async function loadReviews() {
  const data = await api('/api/admin/reviews');
  state.reviews = data.reviews;
  $('reviews-admin-list').innerHTML = state.reviews
    .map(
      (rv) => `
      <div class="card">
        <div class="card-head" style="margin-bottom:8px;">
          <strong>${escapeHtml(rv.guest_name)} · ${rv.rating} ★</strong>
          <button type="button" class="btn btn-danger btn-sm" data-del-review="${rv.id}">Remove</button>
        </div>
        <p class="muted" style="margin:0;">${escapeHtml(rv.comment)}</p>
      </div>
    `,
    )
    .join('');
}

/* ---------- Settings ---------- */

async function loadSettings() {
  const data = await api('/api/admin/settings');
  state.settings = data.settings || {};
  state.storage = data.storage || state.storage;
  const form = $('settings-form');
  for (const el of form.elements) {
    if (el.name && state.settings[el.name] !== undefined) {
      el.value = state.settings[el.name];
    }
  }
}

/* ---------- Dialog Light-Dismiss Fallback ---------- */

function initDialogFallbacks() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
    let downOutside = false;
    dialog.addEventListener('pointerdown', (e) => { downOutside = outside(e, dialog); });
    dialog.addEventListener('pointerup', (e) => { if (downOutside && outside(e, dialog)) dialog.close(); });
  });
}

/* ---------- Wire Events ---------- */

function bindEvents() {
  initDialogFallbacks();

  $('toggle-pw-btn').addEventListener('click', (e) => {
    const input = $('login-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-pressed', String(show));
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('login-error');
    err.hidden = true;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: $('login-email').value.trim(),
          password: $('login-password').value,
        }),
      });
      await checkSession();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });

  const handleLogout = async () => {
    await api('/api/admin/logout', { method: 'POST' });
    $('mobile-more-dialog')?.close();
    showAuth();
  };
  $('logout-btn').addEventListener('click', handleLogout);
  $('mob-logout-btn')?.addEventListener('click', handleLogout);

  // Desktop sidebar + Mobile bottom nav tabs
  document.querySelectorAll('.side-link, .mob-tab[data-tab]').forEach((btn) =>
    btn.addEventListener('click', () => switchTab(btn.dataset.tab)),
  );

  // Mobile More sheet triggers
  const openMore = () => $('mobile-more-dialog')?.showModal();
  $('mob-more-tab')?.addEventListener('click', openMore);
  $('mobile-more-btn')?.addEventListener('click', openMore);

  document.querySelectorAll('[data-more-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      $('mobile-more-dialog')?.close();
      switchTab(btn.dataset.moreTab);
    }),
  );

  document.addEventListener('click', async (e) => {
    const jump = e.target.closest('[data-jump-tab]');
    if (jump) switchTab(jump.dataset.jumpTab);

    const closer = e.target.closest('[data-close-dialog]');
    if (closer) $(closer.dataset.closeDialog)?.close();

    // 1-tap booking status workflow (Confirm / Check In / Check Out)
    const quickStatus = e.target.closest('[data-quick-status]');
    if (quickStatus) {
      try {
        await quickUpdateBookingStatus(
          quickStatus.dataset.bkId,
          quickStatus.dataset.bkCode,
          quickStatus.dataset.quickStatus,
        );
      } catch (ex) {
        toast(ex.message);
      }
      return;
    }

    const editBooking = e.target.closest('[data-edit-booking]');
    if (editBooking) openBookingDialog(JSON.parse(editBooking.dataset.editBooking));

    // Inline room unit +/- stepper
    const stepBtn = e.target.closest('[data-unit-step]');
    if (stepBtn) {
      const id = Number(stepBtn.dataset.roomId);
      const room = state.rooms.find((r) => r.id === id);
      if (!room) return;
      const nextUnits = Math.max(1, Number(room.total_units) + Number(stepBtn.dataset.unitStep));
      try {
        await patchRoomQuick(id, { total_units: nextUnits }, `${room.name}: ${nextUnits} rooms`);
      } catch (ex) {
        toast(ex.message);
      }
      return;
    }

    // Inline room price save
    const priceBtn = e.target.closest('[data-save-price]');
    if (priceBtn) {
      const id = Number(priceBtn.dataset.savePrice);
      const input = $(`rq-price-${id}`);
      const nextPrice = Math.max(100, Number(input?.value) || 0);
      try {
        await patchRoomQuick(id, { base_price: nextPrice }, `Rate updated to ${inr(nextPrice)}/night`);
      } catch (ex) {
        toast(ex.message);
      }
      return;
    }

    // One-tap Live / Hidden room toggle
    const toggleBtn = e.target.closest('[data-toggle-room]');
    if (toggleBtn) {
      const id = Number(toggleBtn.dataset.toggleRoom);
      const room = state.rooms.find((r) => r.id === id);
      if (!room) return;
      try {
        await patchRoomQuick(
          id,
          { is_active: !room.is_active },
          `${room.name} is now ${!room.is_active ? 'Live' : 'Hidden'}`,
        );
      } catch (ex) {
        toast(ex.message);
      }
      return;
    }

    const editRoom = e.target.closest('[data-edit-room]');
    if (editRoom) {
      const room = state.rooms.find((r) => r.id === Number(editRoom.dataset.editRoom));
      if (room) openRoomModal(room);
    }

    const copyBtn = e.target.closest('[data-copy-url]');
    if (copyBtn) {
      navigator.clipboard?.writeText(copyBtn.dataset.copyUrl);
      toast('Image URL copied');
    }

    const heroBtn = e.target.closest('[data-set-hero]');
    if (heroBtn) {
      api('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hero_image_url: heroBtn.dataset.setHero }),
      }).then(() => toast('Hero image updated live!'));
    }

    const delMedia = e.target.closest('[data-del-media]');
    if (delMedia && confirm('Remove this image from the gallery?')) {
      api(`/api/admin/gallery/${delMedia.dataset.delMedia}`, { method: 'DELETE' }).then(() => {
        toast('Removed from gallery');
        loadMedia();
      });
    }

    const delReview = e.target.closest('[data-del-review]');
    if (delReview && confirm('Delete this review?')) {
      api(`/api/admin/reviews/${delReview.dataset.delReview}`, { method: 'DELETE' }).then(() => {
        toast('Review deleted');
        loadReviews();
      });
    }
  });

  $('bookings-clear-filter')?.addEventListener('click', resetBookingFilters);

  $('booking-status-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    document.querySelectorAll('#booking-status-tabs .chip-btn').forEach((b) =>
      b.classList.toggle('is-active', b === btn),
    );
    btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    state.bookingFilter = btn.dataset.status;
    loadBookings();
  });

  let searchTimer;
  $('booking-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.bookingSearch = e.target.value.trim();
      loadBookings();
    }, 220);
  });

  $('room-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = $('rm-save-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      let imageUrl = $('rm-image-url').value.trim();
      const file = $('rm-image-file').files?.[0];
      if (file) {
        const up = await uploadFile(file);
        imageUrl = up.url;
        toast(`Photo uploaded to ${up.storage === 'r2' ? 'Cloudflare R2' : 'local storage'}`);
      }

      const id = $('rm-id').value;
      const payload = {
        name: $('rm-name').value.trim(),
        category: $('rm-category').value,
        tagline: $('rm-tagline').value.trim(),
        description: $('rm-desc').value.trim(),
        base_price: Number($('rm-price').value),
        rack_price: Number($('rm-rack').value || $('rm-price').value),
        total_units: Number($('rm-units').value),
        area_sqft: Number($('rm-sqft').value || 220),
        max_adults: Number($('rm-adults').value || 2),
        max_children: Number($('rm-children').value || 0),
        bed_type: $('rm-bed').value.trim(),
        badge: $('rm-badge').value.trim(),
        amenities: $('rm-amenities').value.split(',').map((s) => s.trim()).filter(Boolean),
        image_url: imageUrl,
        is_active: $('rm-active').checked,
      };

      await api(id ? `/api/admin/rooms/${id}` : '/api/admin/rooms', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      $('room-edit-dialog').close();
      toast('Room saved & synced live!');
      await loadRooms();
    } catch (ex) {
      toast(ex.message);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Room';
    }
  });

  $('rm-del-btn')?.addEventListener('click', async () => {
    const id = $('rm-id').value;
    if (!id || !confirm('Remove this room? If it has bookings, it will be hidden safely instead.')) return;
    try {
      const res = await api(`/api/admin/rooms/${id}`, { method: 'DELETE' });
      $('room-edit-dialog').close();
      toast(res.deactivated ? 'Room hidden (has past bookings)' : 'Room deleted');
      await loadRooms();
    } catch (ex) {
      toast(ex.message);
    }
  });

  $('media-upload-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('media-upload-btn');
    const file = $('media-file').files?.[0];
    if (!file) return;
    btn.disabled = true;
    btn.textContent = 'Uploading…';
    try {
      const up = await uploadFile(file);
      await api('/api/admin/gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: $('media-title').value.trim(),
          category: $('media-category').value,
          caption: $('media-caption').value.trim(),
          image_url: up.url,
          r2_key: up.key,
        }),
      });
      e.target.reset();
      toast(`Uploaded to ${up.storage === 'r2' ? 'Cloudflare R2' : 'local storage'}!`);
      await loadMedia();
    } catch (ex) {
      toast(ex.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload & Publish';
    }
  });

  $('review-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guest_name: $('rv-name').value.trim(),
          origin: $('rv-origin').value.trim(),
          rating: Number($('rv-rating').value),
          comment: $('rv-comment').value.trim(),
        }),
      });
      e.target.reset();
      toast('Review published live!');
      await loadReviews();
    } catch (ex) {
      toast(ex.message);
    }
  });

  $('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {};
    for (const el of e.target.elements) {
      if (el.name) payload[el.name] = el.value;
    }
    try {
      await api('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      toast('Settings saved & live!');
    } catch (ex) {
      toast(ex.message);
    }
  });

  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: $('pw-current').value,
          new_password: $('pw-new').value,
        }),
      });
      e.target.reset();
      toast('Password updated.');
    } catch (ex) {
      toast(ex.message);
    }
  });
}

async function checkSession() {
  try {
    const data = await api('/api/admin/me');
    if (!data.authenticated || !data.admin) {
      showAuth();
      return;
    }
    state.admin = data.admin;
    state.storage = data.storage;
    showShell();
    await switchTab('overview');
  } catch {
    showAuth();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  checkSession();
});
