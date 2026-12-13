'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');

const layout = require('./src/layout');
const auth = require('./src/auth');
const { createStore } = require('./src/store');

const VIEWS_DIR = path.join(__dirname, 'views');
const PUBLIC_DIR = path.join(__dirname, 'public');

const CUSTOMER_COOKIE = 'nobar_customer';
const ADMIN_COOKIE = 'nobar_admin';
const CUSTOMER_TTL = 24 * 60 * 60 * 1000; // 1 hari
const ADMIN_TTL = 8 * 60 * 60 * 1000; // 8 jam
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;

function intFromEnv(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function buildConfig(overrides = {}) {
  const env = process.env;
  return {
    dataDir: env.DATA_DIR || path.join(__dirname, 'data'),
    adminUsername: env.ADMIN_USERNAME || 'admin',
    adminPassword: env.ADMIN_PASSWORD || 'admin123',
    sessionSecret: env.SESSION_SECRET || '',
    secureCookies: env.COOKIE_SECURE === 'true',
    ticketPrice: intFromEnv(env.TICKET_PRICE, 0, 0, 100_000_000),
    maxSeatsPerBooking: intFromEnv(env.MAX_SEATS_PER_BOOKING, 6, 1, 50),
    event: {
      title: env.EVENT_TITLE || 'Nobar YSU',
      movie: env.EVENT_MOVIE || 'The Sun Gazer',
      venue: env.EVENT_VENUE || 'CGV Cinema fX Sudirman',
      date: env.EVENT_DATE || 'Sabtu, 26 Desember 2026',
      time: env.EVENT_TIME || '09.30 WIB',
    },
    ...overrides,
  };
}

function loadSecret(dataDir) {
  const file = path.join(dataDir, '.secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing;
  } catch {
    /* belum ada, buat baru */
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

/** Menormalkan nomor WhatsApp Indonesia ke format 628xxxxxxxxx. */
function normalizeWhatsapp(input) {
  if (typeof input !== 'string') return null;
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  else if (d.startsWith('8')) d = `62${d}`;
  return /^628\d{7,11}$/.test(d) ? d : null;
}

function cleanName(input) {
  if (typeof input !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const name = input.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60) return null;
  if (!/\p{L}/u.test(name)) return null;
  return name;
}

function publicBooking(b) {
  return {
    code: b.code,
    name: b.name,
    whatsapp: b.whatsapp,
    seats: b.seats,
    ticketPrice: b.ticketPrice,
    total: b.total,
    status: b.status,
    createdAt: b.createdAt,
  };
}

function csvCell(value) {
  let s = value == null ? '' : String(value);
  // Cegah formula injection saat dibuka di Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function createApp(config = buildConfig()) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const secret = config.sessionSecret || loadSecret(config.dataDir);
  const store = createStore(path.join(config.dataDir, 'bookings.json'));
  const loginAttempts = new Map();

  const cookieOptions = (maxAge) => ({
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    maxAge,
    path: '/',
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  // Header keamanan dasar
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // Baca sesi pemesan & admin dari cookie bertanda tangan
  app.use((req, res, next) => {
    const cookies = auth.parseCookies(req.headers.cookie);
    req.customer = auth.verify(cookies[CUSTOMER_COOKIE], secret, 'customer');
    req.isAdmin = Boolean(auth.verify(cookies[ADMIN_COOKIE], secret, 'admin'));
    next();
  });

  // Semua request API yang mengubah data wajib JSON (melindungi dari CSRF via form)
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Content-Type harus application/json' });
    }
    next();
  });

  app.use('/assets', express.static(PUBLIC_DIR, { index: false }));

  // ---------- Halaman ----------
  const sendPage = (res, name) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(VIEWS_DIR, name));
  };

  app.get('/', (req, res) => sendPage(res, 'index.html'));
  app.get('/seats', (req, res) => (req.customer ? sendPage(res, 'seats.html') : res.redirect('/')));
  app.get('/success', (req, res) => (req.customer ? sendPage(res, 'success.html') : res.redirect('/')));
  app.get('/admin/login', (req, res) => (req.isAdmin ? res.redirect('/admin') : sendPage(res, 'admin-login.html')));
  app.get('/admin', (req, res) => (req.isAdmin ? sendPage(res, 'admin.html') : res.redirect('/admin/login')));

  // ---------- API Pemesan ----------
  app.get('/api/me', (req, res) => {
    res.json({ customer: req.customer ? { name: req.customer.name, whatsapp: req.customer.whatsapp } : null });
  });

  app.post('/api/register', (req, res) => {
    const name = cleanName(req.body?.name);
    const whatsapp = normalizeWhatsapp(req.body?.whatsapp);
    const errors = {};
    if (!name) errors.name = 'Nama wajib diisi (2–60 karakter).';
    if (!whatsapp) errors.whatsapp = 'Nomor WhatsApp tidak valid. Contoh: 081234567890';
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: Object.values(errors).join(' '), fields: errors });
    }
    const token = auth.sign({ typ: 'customer', name, whatsapp }, secret, CUSTOMER_TTL);
    res.cookie(CUSTOMER_COOKIE, token, cookieOptions(CUSTOMER_TTL));
    res.json({ customer: { name, whatsapp } });
  });

  app.post('/api/logout', (req, res) => {
    res.clearCookie(CUSTOMER_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/seats', (req, res) => {
    res.json({
      event: config.event,
      ticketPrice: config.ticketPrice,
      maxSeatsPerBooking: config.maxSeatsPerBooking,
      rows: layout.ROWS,
      maxCol: layout.MAX_COL,
      totalSeats: layout.TOTAL_SEATS,
      booked: store.bookedSeats(),
    });
  });

  app.post('/api/bookings', (req, res) => {
    if (!req.customer) {
      return res.status(401).json({ error: 'Sesi Anda berakhir. Silakan isi nama dan nomor WhatsApp kembali.' });
    }
    const input = req.body?.seats;
    if (!Array.isArray(input) || input.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 kursi.' });
    }
    const seats = [...new Set(input.map((s) => String(s).trim().toUpperCase()))];
    if (seats.length > config.maxSeatsPerBooking) {
      return res
        .status(400)
        .json({ error: `Maksimal ${config.maxSeatsPerBooking} kursi dalam satu kali pemesanan.` });
    }
    const invalid = seats.filter((s) => !layout.isValidSeat(s));
    if (invalid.length) {
      return res.status(400).json({ error: `Kursi tidak dikenal: ${invalid.join(', ')}` });
    }
    try {
      const booking = store.createBooking({
        name: req.customer.name,
        whatsapp: req.customer.whatsapp,
        seats: layout.sortSeats(seats),
        ticketPrice: config.ticketPrice,
      });
      res.status(201).json({ booking: publicBooking(booking) });
    } catch (err) {
      if (err.code === 'SEAT_TAKEN') {
        return res.status(409).json({
          error: `Maaf, kursi ${err.seats.join(', ')} baru saja dipesan orang lain. Silakan pilih kursi lain.`,
          takenSeats: err.seats,
          booked: store.bookedSeats(),
        });
      }
      throw err;
    }
  });

  app.get('/api/bookings/:code', (req, res) => {
    if (!req.customer) return res.status(401).json({ error: 'Sesi Anda berakhir.' });
    const booking = store.findByCode(String(req.params.code).toUpperCase());
    if (!booking || booking.whatsapp !== req.customer.whatsapp) {
      return res.status(404).json({ error: 'Pemesanan tidak ditemukan.' });
    }
    res.json({ booking: publicBooking(booking), event: config.event });
  });

  // ---------- API Admin ----------
  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'unknown';
    const record = loginAttempts.get(ip);
    if (record?.lockedUntil > Date.now()) {
      const minutes = Math.ceil((record.lockedUntil - Date.now()) / 60000);
      return res.status(429).json({ error: `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.` });
    }
    const userOk = auth.safeEqual(req.body?.username ?? '', config.adminUsername);
    const passOk = auth.safeEqual(req.body?.password ?? '', config.adminPassword);
    if (!(userOk && passOk)) {
      const fails = (record?.fails || 0) + 1;
      loginAttempts.set(
        ip,
        fails >= LOGIN_MAX_FAILS ? { fails: 0, lockedUntil: Date.now() + LOGIN_LOCK_MS } : { fails },
      );
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    loginAttempts.delete(ip);
    res.cookie(ADMIN_COOKIE, auth.sign({ typ: 'admin' }, secret, ADMIN_TTL), cookieOptions(ADMIN_TTL));
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (req, res) => {
    res.clearCookie(ADMIN_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  const requireAdmin = (req, res, next) => {
    if (!req.isAdmin) return res.status(401).json({ error: 'Silakan login sebagai admin.' });
    next();
  };

  app.get('/api/admin/bookings', requireAdmin, (req, res) => {
    const bookings = [...store.list()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const confirmed = bookings.filter((b) => b.status === 'confirmed');
    const owners = {};
    for (const [seat, b] of store.seatOwners()) owners[seat] = { name: b.name, code: b.code };
    const bookedSeats = Object.keys(owners).length;
    res.json({
      event: config.event,
      ticketPrice: config.ticketPrice,
      rows: layout.ROWS,
      maxCol: layout.MAX_COL,
      owners,
      bookings,
      stats: {
        totalSeats: layout.TOTAL_SEATS,
        bookedSeats,
        availableSeats: layout.TOTAL_SEATS - bookedSeats,
        confirmedBookings: confirmed.length,
        cancelledBookings: bookings.length - confirmed.length,
        uniqueCustomers: new Set(confirmed.map((b) => b.whatsapp)).size,
        revenue: confirmed.reduce((sum, b) => sum + (b.total || 0), 0),
      },
    });
  });

  app.post('/api/admin/bookings/:id/cancel', requireAdmin, (req, res) => {
    const booking = store.cancel(String(req.params.id));
    if (!booking) return res.status(404).json({ error: 'Pemesanan tidak ditemukan atau sudah dibatalkan.' });
    res.json({ booking });
  });

  app.get('/api/admin/export.csv', requireAdmin, (req, res) => {
    const header = ['Kode', 'Nama', 'WhatsApp', 'Kursi', 'Jumlah Kursi', 'Total (Rp)', 'Status', 'Waktu Pesan', 'Waktu Batal'];
    const lines = [header.map(csvCell).join(',')];
    const bookings = [...store.list()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const b of bookings) {
      lines.push(
        [
          b.code,
          b.name,
          b.whatsapp,
          b.seats.join(' '),
          b.seats.length,
          b.total,
          b.status === 'confirmed' ? 'Berhasil' : 'Dibatalkan',
          b.createdAt,
          b.cancelledAt || '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="laporan-pemesanan-nobar.csv"',
    });
    res.send(`﻿${lines.join('\r\n')}\r\n`);
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Format data tidak valid.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Data terlalu besar.' });
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan pada server. Silakan coba lagi.' });
  });

  return app;
}

module.exports = { createApp, buildConfig, normalizeWhatsapp, cleanName };

if (require.main === module) {
  const config = buildConfig();
  const port = Number(process.env.PORT) || 3000;
  createApp(config).listen(port, () => {
    console.log(`Nobar YSU berjalan di http://localhost:${port}`);
    console.log(`Dashboard admin: http://localhost:${port}/admin`);
    if (!process.env.ADMIN_PASSWORD) {
      console.warn('PERINGATAN: ADMIN_PASSWORD belum diatur, memakai password bawaan "admin123". Segera ganti!');
    }
  });
}
