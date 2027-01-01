/* ==========================================================================
   BN Palace · Patra Group — Admin Portal Controller
   Real-time sync with Express + SQLite DB and Cloudflare R2 object storage.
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
  toast._t = setTimeout(() => { el.hidden = true; }, 3000);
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
}

function showShell() {
  $('auth-screen').hidden = true;
  $('admin-shell').hidden = false;
  const chip = $('storage-chip');
  const pill = $('media-storage-pill');
  if (state.storage?.mode === 'r2') {
    chip.textContent = `R2 Active · ${state.storage.bucket || 'Cloudflare'}`;
    pill.textContent = 'Cloudflare R2';
  } else {
    chip.textContent = 'Local Storage (Add R2 keys)';
    pill.textContent = 'Local Volume';
  }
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
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.hidden = p.id !== `tab-${tab}`;
  });
  $('topbar-eyebrow').textContent = TAB_META[tab].eyebrow;
  $('topbar-title').textContent = TAB_META[tab].title;

  const actions = $('topbar-actions');
  if (tab === 'rooms') {
    actions.innerHTML = '<button type="button" class="btn btn-primary btn-sm" id="add-room-btn">+ Add Room Type</button>';
    $('add-room-btn')?.addEventListener('click', () => openRoomModal(null));
  } else {
    actions.innerHTML = '<button type="button" class="btn btn-outline btn-sm" id="refresh-tab-btn">Refresh</button>';
    $('refresh-tab-btn')?.addEventListener('click', () => switchTab(tab));
  }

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
  const badge = $('nav-pending-badge');
  badge.textContent = String(m.pending_count);
  badge.hidden = m.pending_count === 0;

  $('kpi-grid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Confirmed Revenue</div>
      <div class="kpi-val">${inr(m.confirmed_revenue)}</div>
      <div class="kpi-sub">${m.confirmed_bookings} confirmed / completed</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Tonight’s Occupancy</div>
      <div class="kpi-val">${m.occupancy_rate}%</div>
      <div class="kpi-sub">${m.occupied_tonight} of ${m.total_units} rooms booked</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Requests</div>
      <div class="kpi-val">${m.pending_count}</div>
      <div class="kpi-sub">Awaiting confirmation</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Today’s Movement</div>
      <div class="kpi-val">${m.arrivals_today} / ${m.departures_today}</div>
      <div class="kpi-sub">Check-ins / Check-outs</div>
    </div>
  `;

  $('recent-bookings-table').innerHTML = renderBookingsTable(data.recent_bookings);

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

/* ---------- Bookings ---------- */

function renderBookingsTable(rows) {
  if (!rows.length) return '<p class="muted">No reservations found.</p>';
  return `
    <table>
      <thead>
        <tr>
          <th>Ref</th>
          <th>Guest</th>
          <th>Room</th>
          <th>Dates</th>
          <th>Total</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (b) => `
          <tr>
            <td><strong>${escapeHtml(b.code)}</strong></td>
            <td>${escapeHtml(b.guest_name)}<br><span class="muted">${escapeHtml(b.guest_phone)}</span></td>
            <td>${escapeHtml(b.room_name)} ×${b.rooms_count}</td>
            <td>${fmtDate(b.check_in)} → ${fmtDate(b.check_out)}</td>
            <td><strong>${inr(b.total_amount)}</strong></td>
            <td><span class="status-pill is-${escapeHtml(b.status)}">${escapeHtml(b.status.replace('_', ' '))}</span></td>
            <td><button type="button" class="btn btn-outline btn-sm" data-edit-booking="${escapeHtml(JSON.stringify(b))}">Manage</button></td>
          </tr>
        `,
          )
          .join('')}
      </tbody>
    </table>
  `;
}

async function loadBookings() {
  const params = new URLSearchParams({
    status: state.bookingFilter,
    q: state.bookingSearch,
  });
  const data = await api(`/api/admin/bookings?${params.toString()}`);
  $('all-bookings-table').innerHTML = renderBookingsTable(data.bookings);
}

function openBookingDialog(booking) {
  const dialog = $('booking-edit-dialog');
  const body = $('booking-edit-body');
  const waDigits = String(booking.guest_phone || '').replace(/\D+/g, '');
  const waUrl = `https://wa.me/${waDigits.length === 10 ? '91' + waDigits : waDigits}?text=${encodeURIComponent(
    `Hello ${booking.guest_name}, your reservation ${booking.code} at BN Palace (${booking.room_name}, ${booking.check_in} to ${booking.check_out}) is ${booking.status.toUpperCase()}.`,
  )}`;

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
        <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-outline">WhatsApp Guest</a>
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

/* ---------- Rooms & Rates ---------- */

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
          <p class="muted">${r.area_sqft} sq ft · ${escapeHtml(r.bed_type)} · ${r.total_units} room unit(s)</p>
          <div class="room-adm-meta">
            <span class="room-adm-price">${inr(r.base_price)} <span class="muted">/ night</span></span>
            <span class="muted">${escapeHtml(r.category)}</span>
          </div>
          <div class="room-adm-actions">
            <button type="button" class="btn btn-primary btn-sm" data-edit-room="${r.id}">Edit Room &amp; Rate</button>
          </div>
        </div>
      </article>
    `,
    )
    .join('');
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

/* ---------- Wire Events ---------- */

function bindEvents() {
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

  $('logout-btn').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' });
    showAuth();
  });

  document.querySelectorAll('.side-link').forEach((btn) =>
    btn.addEventListener('click', () => switchTab(btn.dataset.tab)),
  );

  document.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-jump-tab]');
    if (jump) switchTab(jump.dataset.jumpTab);

    const closer = e.target.closest('[data-close-dialog]');
    if (closer) $(closer.dataset.closeDialog)?.close();

    const editBooking = e.target.closest('[data-edit-booking]');
    if (editBooking) openBookingDialog(JSON.parse(editBooking.dataset.editBooking));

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

  $('booking-status-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    document.querySelectorAll('#booking-status-tabs .chip-btn').forEach((b) =>
      b.classList.toggle('is-active', b === btn),
    );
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
