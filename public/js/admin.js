'use strict';

(function init() {
  const REFRESH_MS = 15000;
  let data = null;
  let map = null;
  let pendingCancel = null;

  const search = $('#search');
  const statusFilter = $('#status-filter');

  async function load() {
    try {
      data = await api('/api/admin/bookings');
    } catch (err) {
      if (err.status === 401) {
        location.href = '/admin/login';
        return;
      }
      toast(err.message);
      return;
    }
    render();
    $('#updated').textContent = `Diperbarui ${new Date().toLocaleTimeString('id-ID')}`;
  }

  function render() {
    const { event, stats, ticketPrice } = data;
    $('#event-desc').textContent = [event.title, event.movie, event.venue, event.date, event.time].filter(Boolean).join(' · ');

    const pct = stats.totalSeats ? Math.round((stats.bookedSeats / stats.totalSeats) * 100) : 0;
    const stat = (label, value, extra) =>
      h('div', { class: 'stat' }, h('div', { class: 'label', text: label }), h('div', { class: 'value', text: value }), extra);
    const bar = h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` }));
    $('#stats').replaceChildren(...[
      stat('Kursi Terjual', `${stats.bookedSeats} / ${stats.totalSeats}`, bar),
      stat('Keterisian', `${pct}%`),
      stat('Kursi Tersisa', stats.availableSeats),
      stat('Total Pemesanan', stats.confirmedBookings),
      stat('Pemesan Unik', stats.uniqueCustomers),
      stats.cancelledBookings ? stat('Dibatalkan', stats.cancelledBookings) : null,
      ticketPrice > 0 ? stat('Total Pendapatan', rupiah(stats.revenue)) : null,
    ].filter(Boolean));

    if (!map) {
      map = createSeatMap($('#seatmap'), { rows: data.rows, maxCol: data.maxCol, mode: 'admin' });
    }
    map.setBooked(Object.keys(data.owners), data.owners);

    for (const el of document.querySelectorAll('.price-col')) el.hidden = !(ticketPrice > 0);
    renderTable();
  }

  function renderTable() {
    const q = search.value.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const status = statusFilter.value;
    const showPrice = data.ticketPrice > 0;

    const list = data.bookings.filter((b) => {
      if (status !== 'all' && b.status !== status) return false;
      if (!q) return true;
      const hay = [b.code, b.name, b.seats.join(' '), formatWa(b.whatsapp)].join(' ').toLowerCase();
      if (hay.includes(q)) return true;
      if (qDigits.length >= 3) {
        const local = `0${b.whatsapp.slice(2)}`;
        return b.whatsapp.includes(qDigits) || local.includes(qDigits);
      }
      return false;
    });

    const tbody = $('#rows');
    if (!list.length) {
      tbody.replaceChildren(
        h('tr', { class: 'empty-row' }, h('td', { colspan: 10, text: data.bookings.length ? 'Tidak ada pemesanan yang cocok.' : 'Belum ada pemesanan.' })),
      );
      return;
    }

    tbody.replaceChildren(
      ...list.map((b, i) => {
        const ok = b.status === 'confirmed';
        return h(
          'tr',
          { class: ok ? '' : 'is-cancelled' },
          h('td', { text: i + 1 }),
          h('td', { class: 'mono', text: b.code }),
          h('td', { text: b.name }),
          h('td', {}, h('a', { class: 'wa-link', href: `https://wa.me/${b.whatsapp}`, target: '_blank', rel: 'noopener noreferrer', text: formatWa(b.whatsapp) })),
          h('td', { class: 'seats-cell', text: b.seats.join(', ') }),
          h('td', { text: b.seats.length }),
          showPrice ? h('td', { text: rupiah(b.total) }) : null,
          h('td', { text: formatDateTime(b.createdAt) }),
          h('td', {}, h('span', { class: `badge ${ok ? 'ok' : 'cancel'}`, text: ok ? 'Berhasil' : 'Dibatalkan' })),
          h('td', {}, ok ? h('button', { class: 'btn btn-danger', type: 'button', onclick: () => askCancel(b) }, 'Batalkan') : '—'),
        );
      }),
    );
  }

  // ---------- Pembatalan ----------
  const modal = $('#cancel-modal');
  function askCancel(b) {
    pendingCancel = b;
    $('#cancel-text').textContent = `Pemesanan ${b.code} atas nama ${b.name} (kursi ${b.seats.join(', ')}) akan dibatalkan dan kursinya bisa dipesan kembali oleh orang lain.`;
    modal.hidden = false;
  }
  $('#cancel-no').addEventListener('click', () => (modal.hidden = true));
  $('#cancel-yes').addEventListener('click', async () => {
    if (!pendingCancel) return;
    const btn = $('#cancel-yes');
    btn.disabled = true;
    try {
      await api(`/api/admin/bookings/${encodeURIComponent(pendingCancel.id)}/cancel`, { method: 'POST', body: {} });
      toast(`Pemesanan ${pendingCancel.code} dibatalkan.`, 'success');
      await load();
    } catch (err) {
      toast(err.message);
    }
    btn.disabled = false;
    modal.hidden = true;
    pendingCancel = null;
  });

  search.addEventListener('input', () => data && renderTable());
  statusFilter.addEventListener('change', () => data && renderTable());
  $('#refresh').addEventListener('click', load);
  $('#logout').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST', body: {} });
    } finally {
      location.href = '/admin/login';
    }
  });

  load();
  setInterval(() => {
    if (!document.hidden && modal.hidden) load();
  }, REFRESH_MS);
})();
