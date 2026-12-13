'use strict';

(async function init() {
  const POLL_MS = 5000;
  let me;
  let config;
  try {
    [{ customer: me }, config] = await Promise.all([api('/api/me'), api('/api/seats')]);
  } catch (err) {
    toast(err.message);
    return;
  }
  if (!me) {
    location.href = '/';
    return;
  }

  $('#user-name').textContent = me.name;
  $('#user-wa').textContent = formatWa(me.whatsapp);
  renderEvent($('#event-line'), config.event);
  $('#event-sub').textContent = ` — ${[config.event.venue, config.event.date, config.event.time].filter(Boolean).join(' · ')}`;
  $('#max-info').textContent = `Maksimal ${config.maxSeatsPerBooking} kursi per pemesanan.`;

  const price = config.ticketPrice;
  if (price > 0) {
    $('#price-row').hidden = false;
    $('#total-row').hidden = false;
    $('#price').textContent = rupiah(price);
  }

  const bookBtn = $('#book-btn');
  const clearBtn = $('#clear-btn');

  const map = createSeatMap($('#seatmap'), {
    rows: config.rows,
    maxCol: config.maxCol,
    mode: 'select',
    maxSelect: config.maxSeatsPerBooking,
    onChange: updateSummary,
    onLimit: () => toast(`Anda hanya dapat memilih maksimal ${config.maxSeatsPerBooking} kursi.`, 'info'),
  });
  map.setBooked(config.booked);

  function updateSummary(seats) {
    $('#count').textContent = seats.length;
    const chips = $('#chips');
    chips.replaceChildren(
      ...(seats.length ? seats.map((s) => h('span', { class: 'chip', text: s })) : [h('span', { class: 'empty', text: 'Belum ada kursi dipilih' })]),
    );
    $('#total').textContent = rupiah(price * seats.length);
    bookBtn.disabled = seats.length === 0;
    clearBtn.disabled = seats.length === 0;
  }

  clearBtn.addEventListener('click', () => map.clearSelection());

  $('#logout').addEventListener('click', async () => {
    try {
      await api('/api/logout', { method: 'POST', body: {} });
    } finally {
      location.href = '/';
    }
  });

  // Perbarui status kursi secara berkala agar kursi yang baru dipesan orang lain langsung terkunci
  async function refresh() {
    try {
      const data = await api('/api/seats');
      const lost = map.setBooked(data.booked);
      if (lost.length) {
        toast(`Kursi ${lost.join(', ')} baru saja dipesan orang lain dan dihapus dari pilihan Anda.`, 'info');
      }
    } catch {
      /* abaikan, coba lagi nanti */
    }
  }
  let timer = setInterval(refresh, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    clearInterval(timer);
    if (!document.hidden) {
      refresh();
      timer = setInterval(refresh, POLL_MS);
    }
  });

  // ---------- Konfirmasi & pemesanan ----------
  const modal = $('#confirm');
  const okBtn = $('#c-ok');

  bookBtn.addEventListener('click', () => {
    const seats = map.getSelected();
    if (!seats.length) return;
    $('#c-name').textContent = me.name;
    $('#c-wa').textContent = formatWa(me.whatsapp);
    $('#c-seats').textContent = seats.join(', ');
    if (price > 0) {
      $('#c-total-row').hidden = false;
      $('#c-total').textContent = rupiah(price * seats.length);
    }
    modal.hidden = false;
    okBtn.focus();
  });

  const closeModal = () => {
    modal.hidden = true;
  };
  $('#c-cancel').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeModal();
  });

  okBtn.addEventListener('click', async () => {
    okBtn.disabled = true;
    okBtn.textContent = 'Memproses…';
    try {
      const { booking } = await api('/api/bookings', { method: 'POST', body: { seats: map.getSelected() } });
      location.href = `/success?code=${encodeURIComponent(booking.code)}`;
      return;
    } catch (err) {
      closeModal();
      if (err.status === 401) {
        toast(err.message);
        setTimeout(() => (location.href = '/'), 1500);
      } else if (err.status === 409 && err.data) {
        map.setBooked(err.data.booked);
        toast(err.message);
      } else {
        toast(err.message);
      }
    }
    okBtn.disabled = false;
    okBtn.textContent = 'Ya, Pesan';
  });
})();
