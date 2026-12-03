(function () {
  'use strict';

  /* ---- Settings: paste the URL of the STORE Apps Script web app (store.gs), not the lead-form one ---- */
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbzA2PERpetCIUSZ1_o_jMpel-BKlHj_3ih-gt_QkI6oz93bABSAEqftGh6J3BCHhhX2PA/exec';   /* https://script.google.com/macros/s/.../exec */
  /* Text shown on the product cards (prices come from the server, so they can never be tampered with) */
  var CONTENT = {
    diary: {
      icon: '📔', tag: 'The printed Solar Diary, shipped to your door.',
      points: ['Daily generation & cleaning log', 'Bill and maintenance notes', 'Made for rooftop solar owners', 'Delivered across India']
    },
    subscription: {
      icon: '📱', tag: 'Full Solar Diary app access for one year.',
      points: ['1-year plan (365 days)', 'App username & password sent instantly', 'Track generation, savings & service', 'Renew any time, days are added']
    },
    bundle: {
      icon: '🎁', tag: 'The diary and a year of the app, together.',
      points: ['Printed Solar Diary delivered', '1-year app subscription included', 'App login sent right after payment', 'Best value']
    }
  };
  var FALLBACK = [
    { id: 'diary', name: 'Solar Diary (printed)', price: 499, ships: true, subscription: false, maxQty: 5 },
    { id: 'subscription', name: 'Solar Diary App – 1 Year', price: 999, ships: false, subscription: true, maxQty: 1 },
    { id: 'bundle', name: 'Diary + 1-Year App Bundle', price: 1299, ships: true, subscription: true, maxQty: 1 }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var state = { token: load('sd_token'), user: null, products: FALLBACK, shipping: 0, resumeBuy: null, phone: '', order: null };

  function load(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function save(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  function inr(n) { return '₹' + String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function find(id) { return state.products.filter(function (p) { return p.id === id; })[0]; }

  /* ---- API (POST text/plain keeps it a "simple" request, so the browser sends no CORS pre-flight) ---- */
  function api(action, data) {
    if (ENDPOINT.indexOf('PASTE_') === 0) return Promise.resolve({ ok: false, error: 'The store is not connected yet (ENDPOINT is not set in store.js).' });
    var body = JSON.stringify(Object.assign({ action: action, token: state.token }, data || {}));
    return fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.code === 'session') { state.token = ''; state.user = null; save('sd_token', ''); renderAuth(); }
        return j;
      })
      .catch(function () { return { ok: false, error: 'Network problem. Please check your internet and try again.' }; });
  }

  /* ---- modal helpers ---- */
  function open(id) { $(id).hidden = false; document.body.style.overflow = 'hidden'; }
  function close(id) { $(id).hidden = true; if (!document.querySelector('.overlay:not([hidden])')) document.body.style.overflow = ''; }
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { close(b.closest('.overlay').id); });
  });
  document.querySelectorAll('.overlay').forEach(function (o) {
    o.addEventListener('mousedown', function (e) { if (e.target === o) close(o.id); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') document.querySelectorAll('.overlay:not([hidden])').forEach(function (o) { close(o.id); });
  });
  function setMsg(id, text, good) { var m = $(id); m.textContent = text || ''; m.className = 'msg' + (good ? ' good' : ''); }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }

  /* =============================  PRODUCTS  ============================= */
  function renderProducts() {
    var box = $('products'); box.textContent = '';
    var sumSeparate = (find('diary') ? find('diary').price : 0) + (find('subscription') ? find('subscription').price : 0);
    state.products.forEach(function (p) {
      var c = CONTENT[p.id] || { icon: '☀️', tag: '', points: [] };
      var card = el('div', 'card' + (p.id === 'bundle' ? ' best' : ''));
      if (p.id === 'bundle') card.appendChild(el('div', 'badge', 'Best value'));
      card.appendChild(el('div', 'icon', c.icon));
      card.appendChild(el('h3', '', p.name));
      card.appendChild(el('p', 'tag', c.tag));
      var price = el('div', 'price', inr(p.price));
      price.appendChild(el('small', '', p.subscription ? (p.ships ? ' / bundle' : ' / year') : ' each'));
      card.appendChild(price);
      if (p.id === 'bundle' && sumSeparate > p.price) card.appendChild(el('span', 'save', 'Save ' + inr(sumSeparate - p.price) + ' vs buying separately'));
      var ul = el('ul'); c.points.forEach(function (t) { ul.appendChild(el('li', '', t)); }); card.appendChild(ul);
      var b = el('button', 'btn' + (p.id === 'bundle' ? ' orange' : ''), 'Buy now');
      b.type = 'button'; b.addEventListener('click', function () { buy(p.id); });
      card.appendChild(b);
      box.appendChild(card);
    });
  }

  /* =============================  AUTH  ============================= */
  function renderAuth() {
    $('nav-auth').textContent = state.token ? 'My account' : 'Sign in / Register';
  }
  function showStep(id) { ['f-phone', 'f-otp', 'f-profile'].forEach(function (f) { $(f).hidden = f !== id; }); }

  function openLogin(after) {
    state.resumeBuy = after || null;
    setMsg('msg-phone', ''); setMsg('msg-otp', ''); setMsg('msg-profile', '');
    showStep('f-phone'); open('m-login');
    setTimeout(function () { $('in-phone').focus(); }, 50);
  }

  $('in-phone').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 10); });
  $('in-otp').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 6); });

  var resendTimer = null;
  function startResend(sec) {
    var b = $('resend'); clearInterval(resendTimer);
    var left = sec; b.disabled = true; b.textContent = 'Resend OTP in ' + left + 's';
    resendTimer = setInterval(function () {
      left--; if (left <= 0) { clearInterval(resendTimer); b.disabled = false; b.textContent = 'Resend OTP'; }
      else b.textContent = 'Resend OTP in ' + left + 's';
    }, 1000);
  }
  function sendOtp(btn) {
    var phone = $('in-phone').value;
    if (!/^[6-9][0-9]{9}$/.test(phone)) { setMsg('msg-phone', 'Please enter a valid 10-digit mobile number.'); return; }
    state.phone = phone; setMsg('msg-phone', ''); setMsg('msg-otp', '');
    var oldLabel = btn.textContent; busy(btn, true, 'Sending…');
    api('sendOtp', { phone: phone }).then(function (r) {
      busy(btn, false, oldLabel);
      if (!r.ok) { setMsg($('f-otp').hidden ? 'msg-phone' : 'msg-otp', r.error); return; }
      $('otp-to').textContent = '+91 ' + phone; $('in-otp').value = '';
      showStep('f-otp'); startResend(r.resendIn || 60); $('in-otp').focus();
    });
  }
  $('f-phone').addEventListener('submit', function (e) { e.preventDefault(); sendOtp($('btn-phone')); });
  $('resend').addEventListener('click', function () { sendOtp($('resend')); });
  $('change-phone').addEventListener('click', function () { showStep('f-phone'); });

  $('f-otp').addEventListener('submit', function (e) {
    e.preventDefault();
    var otp = $('in-otp').value;
    if (otp.length !== 6) { setMsg('msg-otp', 'Please enter the 6-digit OTP.'); return; }
    var btn = $('btn-otp'); busy(btn, true, 'Verifying…'); setMsg('msg-otp', '');
    api('verifyOtp', { phone: state.phone, otp: otp }).then(function (r) {
      busy(btn, false, 'Verify & continue');
      if (!r.ok) { setMsg('msg-otp', r.error); return; }
      state.token = r.token; save('sd_token', r.token); state.user = r.user; renderAuth();
      if (r.isNew) { $('in-name').value = r.user.name || ''; $('in-email').value = r.user.email || ''; showStep('f-profile'); $('in-name').focus(); }
      else afterLogin();
    });
  });

  $('f-profile').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('btn-profile'); busy(btn, true, 'Saving…'); setMsg('msg-profile', '');
    api('saveProfile', { name: $('in-name').value, email: $('in-email').value }).then(function (r) {
      busy(btn, false, 'Save & continue');
      if (!r.ok) { setMsg('msg-profile', r.error); return; }
      state.user = r.user; afterLogin();
    });
  });

  function afterLogin() {
    close('m-login');
    var resume = state.resumeBuy; state.resumeBuy = null;
    if (resume) resume(); else showAccount();
  }

  $('nav-auth').addEventListener('click', function () { state.token ? showAccount() : openLogin(null); });
  $('nav-shop').addEventListener('click', function () { showShop(); });
  $('logout').addEventListener('click', function () { state.token = ''; state.user = null; save('sd_token', ''); renderAuth(); showShop(); });

  /* =============================  ACCOUNT  ============================= */
  function showShop() { $('account').hidden = true; $('shop-view').hidden = false; }
  function kv(box, k, v) { box.appendChild(el('b', '', k)); box.appendChild(el('span', '', v)); }

  function showAccount() {
    if (!state.token) { openLogin(null); return; }
    $('shop-view').hidden = true; $('account').hidden = false; window.scrollTo(0, 0);
    $('profile-panel').textContent = 'Loading…'; $('sub-panel').textContent = ''; $('orders').textContent = '';
    api('me').then(function (r) {
      if (!r.ok) { $('profile-panel').textContent = ''; if (r.code === 'session') { showShop(); openLogin(null); } else $('profile-panel').textContent = r.error; return; }
      state.user = r.user;

      var pp = $('profile-panel'); pp.textContent = ''; pp.appendChild(el('h3', '', 'Profile'));
      var g = el('div', 'kv'); kv(g, 'Name', r.user.name || '-'); kv(g, 'Mobile', '+91 ' + r.user.phone); kv(g, 'Email', r.user.email || '-'); pp.appendChild(g);

      var sp = $('sub-panel'); sp.textContent = ''; sp.appendChild(el('h3', '', 'App subscription'));
      var s = r.subscription;
      if (!s) {
        sp.appendChild(el('p', '', 'You do not have an app subscription yet.'));
        var b = el('button', 'btn sm orange', 'Get the app – ' + (find('subscription') ? inr(find('subscription').price) : '')); b.type = 'button';
        b.addEventListener('click', function () { showShop(); buy('subscription'); }); sp.appendChild(b);
      } else {
        var g2 = el('div', 'kv'); kv(g2, 'Username', s.username);
        g2.appendChild(el('b', '', 'Status'));
        var st = el('span'); var pill = el('span', 'pill' + (s.active ? (s.daysLeft < 30 ? ' warn' : '') : ' bad'), s.active ? 'Active · ' + s.daysLeft + ' days left' : 'Expired'); st.appendChild(pill); g2.appendChild(st);
        kv(g2, 'Valid till', s.expires); sp.appendChild(g2);
        var row = el('div'); row.style.cssText = 'margin-top:14px;display:flex;gap:10px;flex-wrap:wrap';
        var renew = el('button', 'btn sm orange', s.active ? 'Renew for 1 year' : 'Renew now'); renew.type = 'button';
        renew.addEventListener('click', function () { showShop(); buy('subscription'); });
        var reset = el('button', 'btn sm alt', 'Reset app password'); reset.type = 'button';
        reset.addEventListener('click', function () {
          if (!confirm('Create a new app password? The old one will stop working.')) return;
          reset.disabled = true;
          api('resetAppPassword').then(function (x) {
            reset.disabled = false;
            if (!x.ok) { alert(x.error); return; }
            showCreds('Your new app password', x.credentials);
          });
        });
        row.appendChild(renew); row.appendChild(reset); sp.appendChild(row);
      }

      var ob = $('orders'); ob.textContent = '';
      if (!r.orders.length) ob.appendChild(el('p', '', 'No orders yet. Pick something from the shop!'));
      r.orders.forEach(function (o) {
        var row = el('div', 'order'), left = el('div');
        left.appendChild(el('b', '', o.summary));
        left.appendChild(el('small', '', o.orderId + ' · ' + o.date + (o.tracking ? ' · Tracking: ' + o.tracking : '')));
        var right = el('div'); right.style.textAlign = 'right';
        right.appendChild(el('b', '', inr(o.amount)));
        var cls = o.status === 'Delivered' || o.status === 'Paid' ? 'pill' : (o.status === 'Cancelled' || o.status === 'Refunded' ? 'pill bad' : 'pill warn');
        var pl = el('div'); pl.appendChild(el('span', cls, o.status)); right.appendChild(pl);
        row.appendChild(left); row.appendChild(right); ob.appendChild(row);
      });
    });
  }

  /* =============================  CHECKOUT  ============================= */
  var cart = null;
  function buy(id) {
    if (!state.token) { openLogin(function () { buy(id); }); return; }
    if (!state.user || !state.user.name || !state.user.email) {
      api('me').then(function (r) {
        if (!r.ok) return;
        state.user = r.user;
        if (!r.user.name || !r.user.email) { $('in-name').value = r.user.name || ''; $('in-email').value = r.user.email || ''; state.resumeBuy = function () { buy(id); }; showStep('f-profile'); open('m-login'); }
        else buy(id);
      });
      return;
    }
    var p = find(id); if (!p) return;
    cart = { id: id, qty: 1, product: p };
    $('co-for').textContent = p.name + (p.subscription ? ' · valid for 1 year from payment' : '');
    $('qty-wrap').hidden = p.maxQty <= 1;
    var q = $('in-qty'); q.textContent = '';
    for (var i = 1; i <= p.maxQty; i++) { var o = el('option', '', String(i)); o.value = i; q.appendChild(o); }
    q.value = '1';
    $('addr-wrap').hidden = !p.ships;
    $('a-name').value = (state.user && state.user.name) || '';
    setMsg('msg-co', ''); setMsg('msg-pin', '');
    drawSummary(); busy($('btn-pay'), false); open('m-checkout');
  }
  function total() {
    var p = cart.product, sub = p.price * cart.qty;
    return { sub: sub, ship: p.ships ? state.shipping : 0, all: sub + (p.ships ? state.shipping : 0) };
  }
  function drawSummary() {
    var t = total(), s = $('co-sum'); s.textContent = '';
    var r1 = el('div'); r1.appendChild(el('span', '', cart.product.name + (cart.qty > 1 ? ' × ' + cart.qty : ''))); r1.appendChild(el('span', '', inr(t.sub))); s.appendChild(r1);
    if (cart.product.ships) { var r2 = el('div'); r2.appendChild(el('span', '', 'Shipping')); r2.appendChild(el('span', '', t.ship ? inr(t.ship) : 'Free')); s.appendChild(r2); }
    var r3 = el('div', 'tot'); r3.appendChild(el('span', '', 'Total')); r3.appendChild(el('span', '', inr(t.all))); s.appendChild(r3);
    $('btn-pay').textContent = 'Pay ' + inr(t.all) + ' securely';
  }
  $('in-qty').addEventListener('change', function () { cart.qty = Number(this.value) || 1; drawSummary(); });

  /* pincode -> city/state (India Post), same as the contact form */
  $('a-pin').addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 6); var p = this.value; setMsg('msg-pin', '');
    if (p.length !== 6) return;
    fetch('https://api.postalpincode.in/pincode/' + p).then(function (r) { return r.json(); }).then(function (j) {
      if ($('a-pin').value !== p) return;
      var o = j && j[0] && j[0].Status === 'Success' && j[0].PostOffice && j[0].PostOffice[0];
      if (o) { $('a-city').value = o.District || ''; $('a-state').value = o.State || ''; setMsg('msg-pin', '✓ ' + o.District + ', ' + o.State, true); }
      else setMsg('msg-pin', 'We could not find this pincode. Please check it.');
    }).catch(function () {});
  });

  function loadRazorpay() {
    return new Promise(function (res, rej) {
      if (window.Razorpay) return res();
      var s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = res; s.onerror = function () { rej(new Error('load')); }; document.head.appendChild(s);
    });
  }

  $('btn-pay').addEventListener('click', function () {
    var btn = this, p = cart.product, items = {}; items[cart.id] = cart.qty;
    var address = null;
    if (p.ships) {
      address = { name: $('a-name').value.trim(), line: $('a-line').value.trim(), city: $('a-city').value.trim(), pincode: $('a-pin').value.trim(), state: $('a-state').value.trim() };
      if (address.name.length < 2 || address.line.length < 5 || !address.city || !address.state) { setMsg('msg-co', 'Please fill in your full delivery address.'); return; }
      if (!/^[1-9][0-9]{5}$/.test(address.pincode)) { setMsg('msg-co', 'Please enter a valid 6-digit pincode.'); return; }
    }
    setMsg('msg-co', ''); busy(btn, true, 'Please wait…');
    Promise.all([api('createOrder', { items: items, address: address }), loadRazorpay().then(function () { return true; }, function () { return false; })])
      .then(function (a) {
        var o = a[0];
        if (!o.ok) { busy(btn, false); drawSummary(); if (o.code === 'profile') buy(cart.id); else setMsg('msg-co', o.error); return; }
        if (!a[1]) { busy(btn, false); drawSummary(); setMsg('msg-co', 'Could not load the payment window. Please check your internet connection.'); return; }
        var rz = new window.Razorpay({
          key: o.keyId, amount: o.amountPaise, currency: 'INR', order_id: o.rzpOrderId,
          name: 'Solar Diary', description: p.name, prefill: o.prefill, theme: { color: '#3F7A22' },
          modal: { ondismiss: function () { busy(btn, false); drawSummary(); setMsg('msg-co', 'Payment was not completed. You have not been charged.'); } },
          handler: function (resp) {
            busy(btn, true, 'Confirming payment…');
            api('verifyPayment', { orderId: o.orderId, razorpay_order_id: resp.razorpay_order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature })
              .then(function (v) {
                busy(btn, false); drawSummary();
                if (!v.ok) { setMsg('msg-co', v.error + ' Your order id is ' + o.orderId + '.'); return; }
                close('m-checkout'); showDone(v, p);
              });
          }
        });
        rz.on('payment.failed', function (f) { busy(btn, false); drawSummary(); setMsg('msg-co', (f.error && f.error.description) || 'Payment failed. Please try again.'); });
        rz.open();
      });
  });

  /* =============================  SUCCESS  ============================= */
  function showCreds(title, c) {
    $('done-text').textContent = title;
    var box = $('done-cred'); box.hidden = false; box.textContent = '';
    var add = function (k, v, mono) { var d = el('div'); d.style.margin = '6px 0'; d.appendChild(el('small', '', k + ': ')); d.appendChild(el('span', mono ? 'mono' : '', v)); box.appendChild(d); };
    add('Username', c.username, true);
    if (c.password) add('Password', c.password, true); else box.appendChild(el('div', '', 'Your existing password is unchanged.'));
    add('Valid till', c.expires, false);
    box.appendChild(el('small', '', 'The password is shown only now and is also emailed to you. Please keep it private.'));
    open('m-done');
  }
  function showDone(v, p) {
    $('done-text').textContent = 'Order ' + v.orderId + ' · ' + p.name + '. A confirmation email is on its way.' + (p.ships ? ' We will update the delivery status in My account.' : '');
    var box = $('done-cred'); box.hidden = true;
    if (v.credentials) showCreds('Order ' + v.orderId + ' confirmed. Here is your app login:', v.credentials); else open('m-done');
  }
  $('done-account').addEventListener('click', function () { close('m-done'); showAccount(); });

  /* =============================  START  ============================= */
  $('yr').textContent = new Date().getFullYear();
  renderProducts(); renderAuth();
  api('catalog').then(function (r) { if (r && r.ok) { state.products = r.products; state.shipping = r.shipping || 0; renderProducts(); } });
  if (state.token) api('me').then(function (r) { if (r && r.ok) state.user = r.user; });
})();
