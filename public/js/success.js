'use strict';

(async function init() {
  const root = $('#result');
  const code = new URLSearchParams(location.search).get('code');

  const fail = (message) => {
    root.replaceChildren(
      h('h2', { text: 'Pemesanan tidak ditemukan' }),
      h('p', { class: 'sub', text: message }),
      h('a', { class: 'btn btn-primary', href: '/seats' }, 'Ke Halaman Pilih Kursi'),
    );
  };

  if (!code) return fail('Kode pemesanan tidak tersedia.');

  let data;
  try {
    data = await api(`/api/bookings/${encodeURIComponent(code)}`);
  } catch (err) {
    return fail(err.message);
  }
  const { booking, event } = data;

  const row = (label, value) => h('div', { class: 'summary-row' }, h('span', { text: label }), h('span', { text: value }));

  const details = [
    row('Film', event.movie || event.title),
    event.venue && row('Lokasi', event.venue),
    (event.date || event.time) && row('Jadwal', [event.date, event.time].filter(Boolean).join(', ')),
    row('Nama Pemesan', booking.name),
    row('WhatsApp', formatWa(booking.whatsapp)),
    row('Kursi', booking.seats.join(', ')),
    row('Jumlah Tiket', `${booking.seats.length} kursi`),
    booking.total > 0 && row('Total', rupiah(booking.total)),
    row('Waktu Pemesanan', formatDateTime(booking.createdAt)),
  ];

  root.replaceChildren(
    h('div', { class: 'success-icon', 'aria-hidden': 'true' }, '✓'),
    h('h2', { style: 'font-size:1.6rem' }, 'Pemesanan Berhasil!'),
    h('p', { class: 'sub' }, `Terima kasih, ${booking.name}. Kursi Anda sudah tercatat dan tidak dapat dipesan oleh orang lain.`),
    h('div', { style: 'color:var(--muted);font-size:.85rem' }, 'Kode Pemesanan'),
    h('div', { class: 'booking-code', text: booking.code }),
    h('div', { class: 'ticket' }, details),
    h(
      'p',
      { class: 'notice notice-info', style: 'text-align:left' },
      'Simpan atau screenshot halaman ini dan tunjukkan kode pemesanan kepada panitia saat masuk studio. Panitia dapat menghubungi Anda melalui WhatsApp yang terdaftar.',
    ),
    h(
      'div',
      { class: 'actions', style: 'margin-top:18px' },
      h('button', { class: 'btn btn-outline', type: 'button', onclick: () => window.print() }, 'Cetak / Simpan PDF'),
      h('a', { class: 'btn btn-primary', href: '/seats' }, 'Pesan Kursi Lagi'),
    ),
  );
  toast('Pemesanan berhasil! Kode Anda: ' + booking.code, 'success');
})();
