'use strict';

/* Utilitas bersama untuk semua halaman */
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(url, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', cache: 'no-store', headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    const err = new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
    err.status = 0;
    throw err;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* bukan JSON */
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Terjadi kesalahan (${res.status}).`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const rupiahFmt = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const rupiah = (n) => rupiahFmt.format(n || 0);

/** 6281234567890 -> 0812-3456-7890 */
function formatWa(wa) {
  const local = `0${String(wa).replace(/^62/, '')}`;
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3');
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const formatDateTime = (iso) => (iso ? dateFmt.format(new Date(iso)) : '-');

function toast(message, type = 'error', ms = 4500) {
  let wrap = $('.toast-wrap');
  if (!wrap) {
    wrap = h('div', { class: 'toast-wrap', role: 'status', 'aria-live': 'polite' });
    document.body.append(wrap);
  }
  const t = h('div', { class: `toast ${type}`, text: message });
  wrap.append(t);
  setTimeout(() => t.remove(), ms);
}

/** Mengisi kartu info acara. */
function renderEvent(root, event) {
  if (!root || !event) return;
  const poster = $('.poster', root);
  if (poster) poster.textContent = event.movie || event.title;
  const title = $('[data-event="movie"]', root);
  if (title) title.textContent = event.movie || event.title;
  const tag = $('[data-event="title"]', root);
  if (tag) tag.textContent = event.title;
  const dl = $('dl', root);
  if (dl) {
    dl.replaceChildren();
    const rows = [
      ['Lokasi', event.venue],
      ['Tanggal', event.date],
      ['Jam', event.time],
    ];
    for (const [k, v] of rows) {
      if (!v) continue;
      dl.append(h('dt', { text: k }), h('dd', { text: v }));
    }
  }
  if (event.title) document.title = `${document.title.split('|')[0].trim()} | ${event.title}`;
}
