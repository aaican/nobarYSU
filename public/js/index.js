'use strict';

(async function init() {
  const form = $('#register-form');
  const returning = $('#returning');

  const [seatsRes, meRes] = await Promise.allSettled([api('/api/seats'), api('/api/me')]);

  if (seatsRes.status === 'fulfilled') {
    const data = seatsRes.value;
    renderEvent($('#event'), data.event);
    const left = data.totalSeats - data.booked.length;
    const av = $('#availability');
    av.replaceChildren(
      left > 0 ? h('span', {}, 'Sisa kursi: ', h('strong', { text: `${left} dari ${data.totalSeats}` })) : 'Maaf, semua kursi sudah habis dipesan.',
    );
    if (data.ticketPrice > 0) av.append(h('br'), `Harga tiket: ${rupiah(data.ticketPrice)} / kursi`);
  } else {
    toast(seatsRes.reason.message);
  }

  const me = meRes.status === 'fulfilled' ? meRes.value.customer : null;
  if (me) {
    $('#returning-name').textContent = me.name;
    $('#returning-wa').textContent = formatWa(me.whatsapp);
    returning.hidden = false;
    form.hidden = true;
    form.name.value = me.name;
    form.whatsapp.value = formatWa(me.whatsapp).replace(/-/g, '');
  }

  $('#change-data').addEventListener('click', () => {
    returning.hidden = true;
    form.hidden = false;
    form.name.focus();
  });

  function setError(fieldId, message) {
    const field = $(`#${fieldId}`);
    field.classList.toggle('invalid', Boolean(message));
    $('.error', field).textContent = message || '';
  }

  function validate() {
    const name = form.name.value.trim();
    const wa = form.whatsapp.value.replace(/[\s\-().]/g, '');
    let ok = true;
    if (name.length < 2) {
      setError('f-name', 'Nama wajib diisi minimal 2 karakter.');
      ok = false;
    } else setError('f-name');
    if (!/^(\+?62|0)?8\d{7,11}$/.test(wa)) {
      setError('f-whatsapp', 'Masukkan nomor WhatsApp yang valid, contoh: 081234567890');
      ok = false;
    } else setError('f-whatsapp');
    return ok;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validate()) return;
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    btn.textContent = 'Memproses…';
    try {
      await api('/api/register', { method: 'POST', body: { name: form.name.value, whatsapp: form.whatsapp.value } });
      location.href = '/seats';
    } catch (err) {
      const fields = err.data && err.data.fields;
      if (fields) {
        setError('f-name', fields.name);
        setError('f-whatsapp', fields.whatsapp);
      } else toast(err.message);
      btn.disabled = false;
      btn.textContent = 'Lanjut Pilih Kursi →';
    }
  });
})();
