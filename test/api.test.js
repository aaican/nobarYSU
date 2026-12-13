'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');

const { createApp, buildConfig, normalizeWhatsapp } = require('../server');

let server;
let base;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nobar-test-'));
  const app = createApp(
    buildConfig({
      dataDir,
      adminUsername: 'admin',
      adminPassword: 'rahasia',
      sessionSecret: 'test-secret',
      maxSeatsPerBooking: 4,
    }),
  );
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Klien HTTP sederhana dengan penyimpanan cookie (seperti satu browser). */
function client() {
  const jar = new Map();
  return async function request(url, { method = 'GET', body } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, {
      method,
      headers,
      redirect: 'manual',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const value = pair.slice(i + 1);
      if (value) jar.set(pair.slice(0, i), value);
      else jar.delete(pair.slice(0, i));
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, data };
  };
}

test('normalisasi nomor WhatsApp', () => {
  assert.equal(normalizeWhatsapp('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWhatsapp('+62 812 3456 7890'), '6281234567890');
  assert.equal(normalizeWhatsapp('81234567890'), '6281234567890');
  assert.equal(normalizeWhatsapp('12345'), null);
  assert.equal(normalizeWhatsapp('0812abc'), null);
});

test('halaman pilih kursi & sukses wajib isi data dulu', async () => {
  const c = client();
  let r = await c('/seats');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/');
  r = await c('/success?code=X');
  assert.equal(r.status, 302);
  r = await c('/api/bookings', { method: 'POST', body: { seats: ['A1'] } });
  assert.equal(r.status, 401);
});

test('pendaftaran menolak data tidak valid', async () => {
  const c = client();
  const r = await c('/api/register', { method: 'POST', body: { name: ' ', whatsapp: '123' } });
  assert.equal(r.status, 400);
  assert.ok(r.data.fields.name);
  assert.ok(r.data.fields.whatsapp);
});

test('denah kursi sesuai gambar (138 kursi)', async () => {
  const r = await client()('/api/seats');
  assert.equal(r.status, 200);
  assert.equal(r.data.totalSeats, 8 * 15 + 18);
  assert.deepEqual(
    r.data.rows.map((x) => x.row),
    ['J', 'H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'],
  );
});

test('alur pemesanan lengkap dan kursi terkunci untuk pemesan lain', async () => {
  const budi = client();
  let r = await budi('/api/register', { method: 'POST', body: { name: 'Budi Santoso', whatsapp: '081234567890' } });
  assert.equal(r.status, 200);

  r = await budi('/seats');
  assert.equal(r.status, 200);

  r = await budi('/api/bookings', { method: 'POST', body: { seats: ['a2', 'A1'] } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.booking.seats, ['A1', 'A2']);
  assert.match(r.data.booking.code, /^YSU-[A-Z0-9]{6}$/);
  const code = r.data.booking.code;

  r = await budi(`/api/bookings/${code}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.booking.name, 'Budi Santoso');

  r = await client()('/api/seats');
  assert.ok(r.data.booked.includes('A1'));
  assert.ok(r.data.booked.includes('A2'));

  // Pemesan lain tidak bisa memesan kursi yang sama
  const sari = client();
  await sari('/api/register', { method: 'POST', body: { name: 'Sari', whatsapp: '085711112222' } });
  r = await sari('/api/bookings', { method: 'POST', body: { seats: ['A2', 'A3'] } });
  assert.equal(r.status, 409);
  assert.deepEqual(r.data.takenSeats, ['A2']);

  // ...dan tidak bisa melihat detail pemesanan orang lain
  r = await sari(`/api/bookings/${code}`);
  assert.equal(r.status, 404);
});

test('kursi tidak dikenal dan melebihi batas ditolak', async () => {
  const c = client();
  await c('/api/register', { method: 'POST', body: { name: 'Tono', whatsapp: '081300000001' } });
  let r = await c('/api/bookings', { method: 'POST', body: { seats: ['J1'] } });
  assert.equal(r.status, 400);
  r = await c('/api/bookings', { method: 'POST', body: { seats: ['A19'] } });
  assert.equal(r.status, 400);
  r = await c('/api/bookings', { method: 'POST', body: { seats: ['B3', 'B4', 'B5', 'B6', 'B7'] } });
  assert.equal(r.status, 400);
  r = await c('/api/bookings', { method: 'POST', body: { seats: [] } });
  assert.equal(r.status, 400);
});

test('pemesanan bersamaan untuk kursi yang sama hanya satu yang berhasil', async () => {
  const users = await Promise.all(
    Array.from({ length: 10 }, async (_, i) => {
      const c = client();
      await c('/api/register', { method: 'POST', body: { name: `User ${i}`, whatsapp: `08120000${String(i).padStart(4, '0')}` } });
      return c;
    }),
  );
  const results = await Promise.all(users.map((c) => c('/api/bookings', { method: 'POST', body: { seats: ['E10'] } })));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 9);
});

test('dashboard admin hanya untuk admin', async () => {
  const admin = client();
  let r = await admin('/admin');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/admin/login');
  r = await admin('/api/admin/bookings');
  assert.equal(r.status, 401);
  r = await admin('/api/admin/export.csv');
  assert.equal(r.status, 401);

  r = await admin('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'salah' } });
  assert.equal(r.status, 401);

  r = await admin('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'rahasia' } });
  assert.equal(r.status, 200);
  r = await admin('/admin');
  assert.equal(r.status, 200);

  r = await admin('/api/admin/bookings');
  assert.equal(r.status, 200);
  const budi = r.data.bookings.find((b) => b.name === 'Budi Santoso');
  assert.ok(budi);
  assert.equal(r.data.owners.A1.name, 'Budi Santoso');
  assert.equal(r.data.stats.bookedSeats, 3); // A1, A2, E10

  r = await admin('/api/admin/export.csv');
  assert.equal(r.status, 200);
  assert.match(r.data, /Budi Santoso/);

  // Pembatalan membebaskan kursi
  r = await admin(`/api/admin/bookings/${budi.id}/cancel`, { method: 'POST', body: {} });
  assert.equal(r.status, 200);
  r = await client()('/api/seats');
  assert.ok(!r.data.booked.includes('A1'));

  // Pemesan biasa tidak bisa memakai API admin
  const c = client();
  await c('/api/register', { method: 'POST', body: { name: 'Iseng', whatsapp: '081311112222' } });
  r = await c('/api/admin/bookings');
  assert.equal(r.status, 401);
});

test('POST non-JSON ditolak (perlindungan CSRF)', async () => {
  const res = await fetch(`${base}/api/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'name=Budi&whatsapp=081234567890',
  });
  assert.equal(res.status, 415);
});

test('data pemesanan tersimpan di file', () => {
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'bookings.json'), 'utf8'));
  assert.ok(saved.bookings.length >= 2);
});
