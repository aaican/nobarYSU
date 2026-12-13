'use strict';

/**
 * Denah kursi sesuai gambar studio:
 *  - Baris J, H, G, F, E, D, C, B : kursi 3 s.d. 17
 *  - Baris A                      : kursi 1 s.d. 18
 * Urutan dari atas (dekat layar) ke bawah. Tidak ada baris "I".
 */
const ROWS = [
  { row: 'J', from: 3, to: 17 },
  { row: 'H', from: 3, to: 17 },
  { row: 'G', from: 3, to: 17 },
  { row: 'F', from: 3, to: 17 },
  { row: 'E', from: 3, to: 17 },
  { row: 'D', from: 3, to: 17 },
  { row: 'C', from: 3, to: 17 },
  { row: 'B', from: 3, to: 17 },
  { row: 'A', from: 1, to: 18 },
];

const MAX_COL = 18;

const ALL_SEATS = ROWS.flatMap(({ row, from, to }) => {
  const seats = [];
  for (let n = from; n <= to; n++) seats.push(`${row}${n}`);
  return seats;
});

const SEAT_SET = new Set(ALL_SEATS);

function isValidSeat(seat) {
  return typeof seat === 'string' && SEAT_SET.has(seat);
}

function sortSeats(seats) {
  return [...seats].sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    return Number(a.slice(1)) - Number(b.slice(1));
  });
}

module.exports = { ROWS, MAX_COL, ALL_SEATS, TOTAL_SEATS: ALL_SEATS.length, isValidSeat, sortSeats };
