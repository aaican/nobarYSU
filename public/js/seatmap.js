'use strict';

/**
 * Menggambar denah kursi bioskop seperti gambar studio.
 *
 * Kolom grid: [label] [lorong kiri] [kursi 1..18] [lorong kanan] [label]
 * Baris grid: [IN/OUT] [J..A] [baris bawah dengan blok pintu]
 *
 * options:
 *   rows, maxCol      : data denah dari server
 *   mode              : 'select' (pemesan) | 'admin' (lihat saja + nama pemesan)
 *   maxSelect         : batas kursi yang bisa dipilih
 *   onChange(seats)   : dipanggil saat pilihan berubah
 *   onLimit()         : dipanggil saat melebihi batas
 */
function createSeatMap(container, options) {
  const { rows, maxCol, mode = 'select', maxSelect = Infinity, onChange = () => {}, onLimit = () => {} } = options;
  const interactive = mode === 'select';
  const booked = new Set();
  const selected = new Set();
  const seatEls = new Map();
  let owners = {};

  const ZOOM_MIN = 18;
  const ZOOM_MAX = 52;
  let size = 32;

  // ---------- Bangun DOM ----------
  const theater = h('div', { class: `theater ${interactive ? '' : 'readonly'} ${mode === 'admin' ? 'admin' : ''}` });

  const help = h(
    'div',
    { class: 'map-help', hidden: true },
    interactive
      ? 'Klik nomor kursi berwarna abu-abu untuk memilih, klik lagi untuk membatalkan. Kursi bergaris sudah dipesan orang lain dan tidak dapat dipilih. Gunakan tombol + / − untuk memperbesar atau memperkecil denah, dan F untuk layar penuh.'
      : 'Kursi berwarna merah sudah dipesan. Arahkan kursor ke kursi untuk melihat nama pemesan.',
  );

  const head = h(
    'div',
    { class: 'theater-head' },
    h(
      'div',
      { class: 'map-tools left' },
      h('button', { type: 'button', class: 'help', title: 'Bantuan', 'aria-label': 'Bantuan', onclick: () => (help.hidden = !help.hidden) }, '?'),
    ),
    h(
      'div',
      { class: 'map-tools right' },
      h('button', { type: 'button', title: 'Layar penuh', 'aria-label': 'Layar penuh', onclick: toggleFullscreen }, 'F'),
      h('button', { type: 'button', title: 'Perbesar', 'aria-label': 'Perbesar', onclick: () => setSize(size + 4) }, '+'),
      h('button', { type: 'button', title: 'Perkecil', 'aria-label': 'Perkecil', onclick: () => setSize(size - 4) }, '-'),
    ),
    h('div', { class: 'screen-bar' }, 'SCREEN'),
    h('div', { class: 'stage' }, 'STAGE'),
  );

  const hall = h('div', { class: 'hall', role: 'grid', 'aria-label': 'Denah kursi' });
  hall.style.setProperty('--cols', maxCol);

  const firstSeatCol = 3; // kursi nomor n ada di kolom grid n + 2
  const rightLaneCol = maxCol + 3;
  const rightLabelCol = maxCol + 4;
  const lastGridRow = rows.length + 2;

  const place = (el, col, row) => {
    el.style.gridColumn = String(col);
    el.style.gridRow = String(row);
    return el;
  };

  // Strip label kiri & kanan di baris paling atas dan bawah
  for (const r of [1, lastGridRow]) {
    hall.append(place(h('div', { class: 'row-label', 'aria-hidden': 'true' }), 1, r));
    hall.append(place(h('div', { class: 'row-label', 'aria-hidden': 'true' }), rightLabelCol, r));
  }
  hall.append(place(h('div', { class: 'inout', title: 'Pintu masuk / keluar' }, 'IN/OUT'), 2, 1));
  hall.append(place(h('div', { class: 'exit-block', title: 'Pintu' }), rightLaneCol, lastGridRow));

  rows.forEach(({ row, from, to }, i) => {
    const gridRow = i + 2;
    hall.append(place(h('div', { class: 'row-label' }, row), 1, gridRow));
    hall.append(place(h('div', { class: 'row-label' }, row), rightLabelCol, gridRow));
    for (let n = from; n <= to; n++) {
      const id = `${row}${n}`;
      const btn = h('button', { type: 'button', class: 'seat', 'data-seat': id }, String(n));
      if (interactive) btn.addEventListener('click', () => toggle(id));
      else btn.tabIndex = -1;
      seatEls.set(id, place(btn, firstSeatCol + n - 1, gridRow));
      hall.append(btn);
    }
  });

  const legend = h(
    'div',
    { class: 'legend' },
    h('span', {}, h('i', { class: 'l-available' }), 'Tersedia'),
    interactive ? h('span', {}, h('i', { class: 'l-selected' }), 'Pilihan Anda') : null,
    h('span', {}, h('i', { class: mode === 'admin' ? 'l-selected' : 'l-booked' }), 'Sudah dipesan'),
    h('span', {}, h('i', { class: 'l-inout' }), 'Pintu masuk/keluar'),
    h('span', {}, h('i', { class: 'l-exit' }), 'Pintu'),
  );

  const scroller = h('div', { class: 'hall-scroll' }, hall);
  theater.append(head, help, scroller, legend);
  container.replaceChildren(theater);

  // Ukuran awal menyesuaikan lebar layar
  const totalCols = maxCol + 2 + 1.4;
  const fit = Math.floor((container.clientWidth - 24) / totalCols) - 3;
  setSize(Math.max(ZOOM_MIN, Math.min(36, fit || 32)));

  // ---------- Perilaku ----------
  function setSize(px) {
    size = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, px));
    theater.style.setProperty('--s', `${size}px`);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (theater.requestFullscreen) theater.requestFullscreen().catch(() => {});
  }

  function toggle(id) {
    if (booked.has(id)) return;
    if (selected.has(id)) {
      selected.delete(id);
    } else {
      if (selected.size >= maxSelect) {
        onLimit();
        return;
      }
      selected.add(id);
    }
    paint(id);
    onChange(getSelected());
  }

  function paint(id) {
    const el = seatEls.get(id);
    if (!el) return;
    const isBooked = booked.has(id);
    const isSelected = selected.has(id);
    el.classList.toggle('is-booked', isBooked);
    el.classList.toggle('is-selected', isSelected);
    if (interactive) el.disabled = isBooked;
    let label = `Kursi ${id}`;
    if (isBooked) {
      const owner = owners[id];
      label += owner ? ` — dipesan oleh ${owner.name} (${owner.code})` : ' — sudah dipesan';
    } else if (isSelected) label += ' — dipilih';
    else label += ' — tersedia';
    el.title = label;
    el.setAttribute('aria-label', label);
    if (interactive) el.setAttribute('aria-pressed', String(isSelected));
  }

  function getSelected() {
    const order = (s) => [s[0], Number(s.slice(1))];
    return [...selected].sort((a, b) => {
      const [ra, na] = order(a);
      const [rb, nb] = order(b);
      return ra === rb ? na - nb : ra < rb ? -1 : 1;
    });
  }

  /** Memperbarui kursi yang sudah dipesan. Mengembalikan kursi pilihan yang ternyata sudah dipesan. */
  function setBooked(list, ownerMap) {
    owners = ownerMap || {};
    booked.clear();
    for (const s of list) booked.add(s);
    const lost = [];
    for (const s of [...selected]) {
      if (booked.has(s)) {
        selected.delete(s);
        lost.push(s);
      }
    }
    for (const id of seatEls.keys()) paint(id);
    if (lost.length) onChange(getSelected());
    return lost;
  }

  function clearSelection() {
    selected.clear();
    for (const id of seatEls.keys()) paint(id);
    onChange([]);
  }

  return { setBooked, getSelected, clearSelection };
}
