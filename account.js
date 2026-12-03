// ===== ग्राहक प्रोफाइल: मेरे ऑर्डर + लाइव स्टेटस =====
(function () {
  const STEPS = [['pending', 'Order received'], ['confirmed', 'Confirmed'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered']];
  const when = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  let timer = null, orders = null, tab = 'orders', refunds = {};
  let profile = null, owner = null; // profile = customer_profiles ki row
  const okPhoto = p => typeof p === 'string' && p.startsWith('data:image/');
  const blank = () => ({ name: '', phone: '', photo: null, addresses: [], wishlist: [] });
  const open = new Set();

  const box = document.createElement('div');
  box.className = 'hidden fixed inset-0 z-[55] bg-gray-50 overflow-y-auto';
  box.innerHTML = `<div class="sticky top-0 bg-gray-900 text-white p-4 flex justify-between items-center">
      <h2 class="text-lg font-bold">My Profile</h2>
      <button data-close class="text-3xl w-10 h-10" aria-label="Close">&times;</button></div>
    <div class="max-w-md mx-auto p-4"><div data-me></div>
      <div data-tabs class="grid grid-cols-4 gap-1 mt-3"></div>
      <div data-list class="space-y-3 mt-4"></div>
      <button data-logout class="mt-6 w-full bg-red-50 text-red-600 py-3 rounded-xl font-bold text-sm">Logout</button></div>`;
  document.body.appendChild(box);
  const q = s => box.querySelector(s);

  function tracker(o) {
    const t = o.status_times || {};
    if (o.status === 'cancelled') return `<p class="bg-red-50 text-red-600 font-bold rounded-xl p-3">Order cancelled ${when(t.cancelled)}</p>`;
    const at = STEPS.findIndex(s => s[0] === o.status);
    return STEPS.map(([key, label], i) => `<div class="flex gap-3 items-start py-1.5">
      <span class="w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-xs ${i <= at ? 'bg-emerald-500 text-white' : 'bg-gray-200 text-gray-400'}">${i <= at ? '✓' : i + 1}</span>
      <div><p class="${i <= at ? 'font-bold text-gray-900' : 'text-gray-400'}">${label}</p>
      <p class="text-xs text-gray-500">${i <= at ? when(t[key] || (i === 0 ? o.created_at : null)) : ''}</p></div></div>`).join('');
  }

  const REFUND = { requested: 'Refund requested', refunded: 'Refund sent', rejected: 'Refund request rejected' };
  function refundPart(o) {
    const r = refunds[o.id];
    if (r) return `<p class="mt-2 text-center font-bold text-amber-700">${REFUND[r.status]}</p>`;
    if (!['out_for_delivery', 'delivered', 'cancelled'].includes(o.status)) return '';
    return `<button data-ask="${esc(o.id)}" class="w-full mt-2 border-2 border-gray-200 rounded-xl py-2.5 font-bold">Request a refund</button>`;
  }

  function card(o) {
    const done = o.status === 'delivered' || o.status === 'cancelled';
    const label = o.status === 'cancelled' ? 'Cancelled' : (STEPS.find(s => s[0] === o.status) || [0, o.status])[1];
    return `<details data-id="${esc(o.id)}" ${open.has(String(o.id)) || !done ? 'open' : ''} class="bg-white rounded-2xl shadow p-4 text-sm">
      <summary class="cursor-pointer">
        <span class="font-extrabold">Order #${esc(o.order_no)}</span> <span class="float-right font-extrabold">${rs(o.total)}</span>
        <span class="block text-xs text-gray-500 mt-1">${when(o.created_at)}</span>
        <span class="inline-block mt-1 text-xs font-bold px-2 py-0.5 rounded-full ${o.status === 'cancelled' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}">${esc(label)}</span>
      </summary>
      <div class="mt-3 border-t pt-3">${tracker(o)}</div>
      <div class="mt-3 border-t pt-3 space-y-1">
        ${(o.order_items || []).map(i => `<div class="flex justify-between gap-3"><span>${esc(i.name)} (${esc(i.unit)}) × ${esc(i.qty)}</span><b>${rs(i.price * i.qty)}</b></div>`).join('')}
        ${Number(o.discount) > 0 ? `<div class="flex justify-between text-emerald-600"><span>Discount</span><span>-${rs(o.discount)}</span></div>` : ''}
        <div class="flex justify-between text-gray-600"><span>Delivery</span><span>${Number(o.delivery_fee) ? rs(o.delivery_fee) : 'FREE'}</span></div>
        <p class="text-xs text-gray-500 pt-2">${o.payment_method === 'upi' ? 'UPI' : 'Cash on Delivery'} · ${esc(o.address)}</p>
        <button data-reorder="${esc(o.id)}" class="w-full mt-2 bg-gray-900 text-white rounded-xl py-2.5 font-bold">Order again</button>
        ${refundPart(o)}
      </div></details>`;
  }

  async function load() {
    if (!currentUser || tab !== 'orders') return;
    const { data, error } = await sb.from('orders').select('*, order_items(*)')
      .eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(100);
    const rf = await sb.from('refund_requests').select('order_id,status').eq('user_id', currentUser.id);
    if (!rf.error) refunds = Object.fromEntries((rf.data || []).map(r => [r.order_id, r]));
    // form bhar rahe hon to auto-refresh use na mitaye
    if (tab !== 'orders' || q('[data-refund]')) return;
    const list = q('[data-list]');
    if (error) {
      console.error(error);
      if (!orders) list.innerHTML = '<p class="text-center text-red-600 py-8 font-semibold">Could not load orders. Please try again later.</p>';
      return;
    }
    orders = data;
    const active = data.filter(o => !['delivered', 'cancelled'].includes(o.status));
    const past = data.filter(o => ['delivered', 'cancelled'].includes(o.status));
    const section = (title, arr) => arr.length ? `<h3 class="font-extrabold text-gray-900">${title} (${arr.length})</h3>${arr.map(card).join('')}` : '';
    list.innerHTML = data.length ? section('Active orders', active) + section('Past orders', past)
      : '<p class="text-center text-gray-500 py-8">No orders yet.</p>';
    list.querySelectorAll('details').forEach(d => d.addEventListener('toggle', () => d.open ? open.add(d.dataset.id) : open.delete(d.dataset.id)));
  }

  function close() { box.classList.add('hidden'); clearInterval(timer); document.body.style.overflow = 'auto'; }

  // ---- profile data ----
  async function loadProfile() {
    if (!currentUser) return false;
    if (owner === currentUser.id && profile) return true;
    const id = currentUser.id;
    const { data, error } = await sb.from('customer_profiles').select('*').eq('user_id', id).maybeSingle();
    if (error) { console.error(error); return false; } // load fail ho to purana data overwrite na ho
    owner = id;
    profile = { ...blank(), ...(data || {}) };
    if (!profile.name) profile.name = currentUser.user_metadata?.full_name || currentUser.user_metadata?.name || '';
    return true;
  }
  async function save(patch) {
    if (!(await loadProfile())) { alert('Could not load your profile. Please try again.'); return false; }
    const next = { ...profile, ...patch };
    const { error } = await sb.from('customer_profiles').upsert({
      user_id: owner, name: next.name, phone: next.phone, photo: next.photo,
      addresses: next.addresses, wishlist: next.wishlist, updated_at: new Date().toISOString()
    });
    if (error) { console.error(error); alert('Could not save. Please try again.'); return false; }
    profile = next;
    return true;
  }

  function header() {
    const p = profile || blank();
    const img = okPhoto(p.photo) ? p.photo : currentUser.user_metadata?.avatar_url;
    q('[data-me]').innerHTML = `<div class="bg-white rounded-2xl shadow p-4 flex gap-3 items-center">
      ${img ? `<img src="${esc(img)}" alt="" class="w-14 h-14 rounded-full object-cover border-2 border-emerald-500">` : '<div class="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center text-2xl">👤</div>'}
      <div class="min-w-0"><p class="font-extrabold text-lg">${esc(p.name || 'Customer')}</p><p class="text-sm text-gray-500 break-all">${esc(currentUser.email)}</p></div></div>`;
    q('[data-tabs]').innerHTML = [['orders', 'Orders'], ['address', 'Addresses'], ['wishlist', 'Wishlist'], ['profile', 'Profile']]
      .map(([k, l]) => `<button data-tab="${k}" class="py-2 rounded-xl text-xs font-bold ${tab === k ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 shadow'}">${l}</button>`).join('');
  }

  const inp = 'w-full p-3 border-2 border-gray-200 rounded-xl text-sm';
  const btn = 'w-full btn-primary text-white py-3 rounded-xl font-bold text-sm';
  let gps = null;

  async function show(next) {
    tab = next; header();
    const list = q('[data-list]');
    list.innerHTML = '<p class="text-center text-gray-400 py-8">Loading...</p>';
    if (tab === 'orders') { orders = null; return load(); }
    if (!profile) { list.innerHTML = '<p class="text-center text-red-600 py-8">Could not load your profile. Please reopen it.</p>'; return; }
    if (tab === 'address') {
      gps = null;
      list.innerHTML = profile.addresses.map((a, i) => `<div class="bg-white rounded-2xl shadow p-4 text-sm">
          <p class="font-extrabold">${esc(a.label)}</p><p class="whitespace-pre-line">${esc(a.text)}</p>
          ${a.lat != null ? `<a class="text-emerald-600 font-bold text-xs" target="_blank" rel="noopener" href="https://maps.google.com/?q=${Number(a.lat)},${Number(a.lng)}">📍 View on map</a>` : ''}
          <button data-deladdr="${i}" class="block text-red-600 font-bold text-xs mt-2">Remove</button></div>`).join('')
        + `<form data-addr class="bg-white rounded-2xl shadow p-4 space-y-2"><p class="font-extrabold text-sm">New address</p>
          <select name="label" class="${inp}"><option>Home</option><option>Office</option><option>Other</option></select>
          <textarea name="text" required rows="3" maxlength="300" placeholder="House no, gali, landmark, area" class="${inp}"></textarea>
          <button type="button" data-gps class="text-emerald-600 font-bold text-sm">📍 Add my location</button>
          <button class="${btn}">Save address</button></form>`;
    } else if (tab === 'wishlist') {
      const items = products.filter(p => profile.wishlist.includes(p.id));
      list.innerHTML = items.length ? items.map(p => `<div class="bg-white rounded-2xl shadow p-3 flex gap-3 items-center text-sm">
          <img src="${esc(p.image_url || PLACEHOLDER)}" alt="" class="w-14 h-14 object-contain">
          <div class="flex-1 min-w-0"><p class="font-bold">${esc(p.name)}</p><p class="text-gray-500">${esc(p.unit)} · ${rs(p.price)}</p>
          <button data-heart="${p.id}" class="text-red-600 text-xs font-bold">Remove</button></div>
          <button data-add="${p.id}" ${p.in_stock ? '' : 'disabled'} class="bg-gray-900 text-white px-3 py-2 rounded-xl text-xs font-bold">${p.in_stock ? 'Add to cart' : 'Out of stock'}</button></div>`).join('')
        : '<p class="text-center text-gray-500 py-8">Your wishlist is empty. Tap ♡ on a product.</p>';
    } else {
      list.innerHTML = `<form data-prof class="bg-white rounded-2xl shadow p-4 space-y-3">
        <input name="name" required maxlength="80" value="${esc(profile.name)}" placeholder="Name" class="${inp}">
        <input name="phone" inputmode="numeric" pattern="[0-9]{10}" maxlength="10" value="${esc(profile.phone || '')}" placeholder="10-digit mobile" class="${inp}">
        <label class="block text-sm font-bold">Profile photo (optional)<input name="photo" type="file" accept="image/*" class="block mt-1 text-xs"></label>
        ${profile.photo ? '<label class="block text-xs"><input type="checkbox" name="remove"> Remove photo</label>' : ''}
        <button class="${btn}">Save</button></form>`;
    }
  }

  async function smallPhoto(file) {
    const bmp = await createImageBitmap(file);
    const side = Math.min(bmp.width, bmp.height);
    const c = document.createElement('canvas'); c.width = c.height = 200;
    c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 200, 200);
    return c.toDataURL('image/jpeg', 0.8);
  }

  box.addEventListener('change', e => {
    if (e.target.name !== 'method') return;
    const f = e.target.form, bank = e.target.value === 'bank';
    f.querySelector('[data-upi]').classList.toggle('hidden', bank);
    f.querySelector('[data-bank]').classList.toggle('hidden', !bank);
    f.upi_id.required = !bank;
    ['account_name', 'account_no', 'ifsc'].forEach(n => f[n].required = bank);
  });

  box.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, fd = new FormData(f);
    if (f.matches('[data-refund]')) {
      const v = k => (fd.get(k) || '').trim();
      const bank = v('method') === 'bank';
      const { error } = await sb.from('refund_requests').insert({
        order_id: f.dataset.refund, method: v('method'), reason: v('reason'),
        upi_id: bank ? null : v('upi_id'),
        account_name: bank ? v('account_name') : null,
        account_no: bank ? v('account_no') : null,
        ifsc: bank ? v('ifsc').toUpperCase() : null
      });
      if (error) { console.error(error); alert('Could not send the request. Please check the details.'); return; }
      f.remove(); alert('Refund request sent'); load();
    } else if (f.matches('[data-addr]')) {
      const a = { label: fd.get('label'), text: fd.get('text').trim(), lat: gps?.lat ?? null, lng: gps?.lng ?? null };
      if (a.text && await save({ addresses: [...profile.addresses, a] })) show('address');
    } else {
      const patch = { name: fd.get('name').trim(), phone: fd.get('phone').trim() };
      try {
        if (fd.get('remove')) patch.photo = null;
        if (fd.get('photo')?.size) patch.photo = await smallPhoto(fd.get('photo'));
      } catch (err) { alert('This photo did not work. Please choose another.'); return; }
      if (await save(patch)) { show('profile'); alert('Profile saved'); }
    }
  });

  box.addEventListener('click', async e => {
    const el = e.target.closest('button');
    if (!el) return;
    const d = el.dataset;
    if (d.tab) show(d.tab);
    else if (d.ask) {
      q('[data-refund]')?.remove();
      el.insertAdjacentHTML('afterend', `<form data-refund="${esc(d.ask)}" class="mt-2 space-y-2">
        <textarea name="reason" required minlength="3" maxlength="300" placeholder="What was wrong with the item?" class="${inp}"></textarea>
        <select name="method" class="${inp}"><option value="upi">Refund to UPI</option><option value="bank">Refund to bank account</option></select>
        <div data-upi><input name="upi_id" required pattern=".+@.+" maxlength="80" placeholder="UPI ID (name@bank)" class="${inp}"></div>
        <div data-bank class="hidden space-y-2">
          <input name="account_name" maxlength="80" placeholder="Account holder name" class="${inp}">
          <input name="account_no" inputmode="numeric" pattern="[0-9]{9,18}" maxlength="18" placeholder="Account number" class="${inp}">
          <input name="ifsc" pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" maxlength="11" placeholder="IFSC code" class="${inp}"></div>
        <p class="text-xs text-gray-500">Never share your PIN, OTP or card number.</p>
        <button class="${btn}">Send request</button></form>`);
    }
    else if (d.deladdr != null) {
      if (confirm('Remove this address?') && await save({ addresses: profile.addresses.filter((_, i) => i !== Number(d.deladdr)) })) show('address');
    } else if (d.gps != null) {
      if (!navigator.geolocation) return;
      el.textContent = 'Getting location...';
      navigator.geolocation.getCurrentPosition(
        p => { gps = { lat: p.coords.latitude, lng: p.coords.longitude }; el.textContent = '✓ Location added'; },
        () => { el.textContent = 'Location not found. Tap again.'; });
    } else if (d.heart) { await toggleWish(Number(d.heart)); show('wishlist'); }
    else if (d.add) { updateCart(Number(d.add), 1); el.textContent = '✓ Added'; }
    else if (d.reorder) {
      const o = (orders || []).find(x => String(x.id) === d.reorder);
      let missed = 0;
      (o?.order_items || []).forEach(i => {
        const p = products.find(x => x.name === i.name && x.unit === i.unit && x.in_stock);
        if (p) updateCart(p.id, i.qty); else missed++;
      });
      if (missed) alert(missed + ' item(s) not available right now');
      close(); openCart();
    }
  });

  // ---- product card par ♡ ----
  async function toggleWish(id) {
    if (!currentUser) { loginWithGoogle(); return; }
    if (!(await loadProfile())) return;
    const w = profile.wishlist;
    await save({ wishlist: w.includes(id) ? w.filter(x => x !== id) : [...w, id] });
    paintHearts();
  }
  function paintHearts() {
    document.querySelectorAll('#product-list [data-wish]').forEach(b => {
      const on = !!currentUser && owner === currentUser.id && profile.wishlist.includes(Number(b.dataset.wish));
      b.textContent = on ? '♥' : '♡';
      b.style.color = on ? '#dc2626' : '#6b7280';
    });
  }
  document.getElementById('product-list').addEventListener('click', e => {
    const b = e.target.closest('[data-wish]');
    if (b) toggleWish(Number(b.dataset.wish));
  });
  new MutationObserver(paintHearts).observe(document.getElementById('product-list'), { childList: true });

  // ---- checkout: saved pata ek tap mein ----
  const pick = document.createElement('div');
  pick.className = 'flex flex-wrap gap-2 mb-3';
  document.getElementById('customer-address').before(pick);
  const baseCheckout = window.openCheckout;
  window.openCheckout = async function () {
    baseCheckout();
    pick.innerHTML = '';
    if (!(await loadProfile())) return;
    if (profile.name) $('#customer-name').value ||= profile.name;
    if (profile.phone) $('#customer-phone').value ||= profile.phone;
    profile.addresses.forEach(a => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'px-3 py-2 rounded-xl border-2 border-emerald-200 text-xs font-bold';
      b.textContent = a.label + ': ' + a.text.slice(0, 25);
      b.onclick = () => {
        $('#customer-address').value = a.text;
        userLocation = a.lat != null ? { lat: a.lat, lng: a.lng } : null;
        userAddress = '';
      };
      pick.appendChild(b);
    });
  };

  window.openAccount = async function () {
    if (!currentUser) { loginWithGoogle(); return; }
    box.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    await loadProfile();
    show('orders');
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
  };
  q('[data-close]').onclick = close;
  q('[data-logout]').onclick = () => logout();
  // login hote hi hearts bhar do
  sb?.auth.onAuthStateChange((_e, s) => { if (s?.user) setTimeout(async () => { if (await loadProfile()) paintHearts(); }, 0); });
})();
