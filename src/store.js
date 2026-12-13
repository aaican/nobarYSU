'use strict';
const fs = require('fs');
const crypto = require('crypto');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Penyimpanan pemesanan berbasis file JSON.
 *
 * Seluruh operasi bersifat sinkron sehingga pengecekan "kursi sudah dipesan"
 * dan penyimpanan pemesanan baru terjadi dalam satu langkah yang tidak bisa
 * disela permintaan lain (Node.js berjalan di satu thread). Dengan begitu satu
 * kursi tidak mungkin dipesan oleh dua orang sekaligus.
 */
function createStore(file) {
  let data = { bookings: [] };
  if (fs.existsSync(file)) {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data.bookings)) data.bookings = [];
  }

  function persist() {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }

  /** Map kursi -> pemesanan aktif yang memilikinya. */
  function seatOwners() {
    const owners = new Map();
    for (const b of data.bookings) {
      if (b.status !== 'confirmed') continue;
      for (const s of b.seats) owners.set(s, b);
    }
    return owners;
  }

  function generateCode() {
    const used = new Set(data.bookings.map((b) => b.code));
    for (;;) {
      let code = 'YSU-';
      const bytes = crypto.randomBytes(6);
      for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      if (!used.has(code)) return code;
    }
  }

  return {
    list() {
      return data.bookings;
    },

    seatOwners,

    bookedSeats() {
      return [...seatOwners().keys()];
    },

    createBooking({ name, whatsapp, seats, ticketPrice }) {
      const owners = seatOwners();
      const taken = seats.filter((s) => owners.has(s));
      if (taken.length) {
        const err = new Error('Seat already booked');
        err.code = 'SEAT_TAKEN';
        err.seats = taken;
        throw err;
      }
      const booking = {
        id: crypto.randomUUID(),
        code: generateCode(),
        name,
        whatsapp,
        seats,
        ticketPrice,
        total: ticketPrice * seats.length,
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      };
      data.bookings.push(booking);
      try {
        persist();
      } catch (e) {
        data.bookings.pop();
        throw e;
      }
      return booking;
    },

    findByCode(code) {
      return data.bookings.find((b) => b.code === code) || null;
    },

    cancel(id) {
      const booking = data.bookings.find((b) => b.id === id);
      if (!booking || booking.status !== 'confirmed') return null;
      booking.status = 'cancelled';
      booking.cancelledAt = new Date().toISOString();
      try {
        persist();
      } catch (e) {
        booking.status = 'confirmed';
        delete booking.cancelledAt;
        throw e;
      }
      return booking;
    },
  };
}

module.exports = { createStore };
