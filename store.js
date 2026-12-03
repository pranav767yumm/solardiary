(function () {
  'use strict';

  /* ---- Settings: same web-app URL and TOKEN as script.js (one backend for the whole site) ---- */
  var SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzA2PERpetCIUSZ1_o_jMpel-BKlHj_3ih-gt_QkI6oz93bABSAEqftGh6J3BCHhhX2PA/exec';
  var TOKEN = 'SD-j39JOwYI3AsUl4jdPqFto-46';
  var MAX_QTY = 20;

  var STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
    'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
    'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
    'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
    'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
  function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }

  var state = {
    products: [], shipping: { flat: 0, freeAbove: 0 },
    cart: [], session: store('sd_session') || '', user: null,
    pendingCheckout: false, paying: false, regPhone: ''
  };
  try { state.cart = JSON.parse(store('sd_cart') || '[]'); if (!Array.isArray(state.cart)) state.cart = []; } catch (e) { state.cart = []; }
  try { if (state.session) state.user = JSON.parse(store('sd_user') || 'null'); } catch (e) { state.user = null; }

  /* ============================  API  ============================ */
  function api(action, data) {
    var body = new URLSearchParams();
    body.append('token', TOKEN);
    body.append('action', action);
    if (state.session) body.append('session', state.session);
    Object.keys(data || {}).forEach(function (k) { if (data[k] != null) body.append(k, data[k]); });
    return fetch(SCRIPT_URL, { method: 'POST', body: body })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.code === 'session') clearSession(); return j; })
      .catch(function () { return { status: 'error', message: 'Network problem. Please check your internet and try again.' }; });
  }

  /* ============================  UI helpers  ============================ */
  function openModal(id) { $(id).classList.add('open'); document.body.style.overflow = 'hidden'; }
  function closeModal(id) {
    if (id === 'checkoutModal' && state.paying) return;
    $(id).classList.remove('open');
    if (!document.querySelector('.overlay.open')) document.body.style.overflow = '';
  }
  function showAlert(id, msg, type) { var e = $(id); e.textContent = msg; e.className = 'alert ' + type; e.hidden = false; }
  function hideAlert(id) { $(id).hidden = true; }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }

  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { closeModal(b.getAttribute('data-close')); });
  });
  document.querySelectorAll('.overlay').forEach(function (o) {
    o.addEventListener('mousedown', function (e) { if (e.target === o) closeModal(o.id); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') document.querySelectorAll('.overlay.open').forEach(function (o) { closeModal(o.id); });
  });

  /* ============================  Product art  ============================ */
  function visual(p) {
    if (p.imageUrl && /^https?:\/\//i.test(p.imageUrl)) {
      return '<img src="' + esc(p.imageUrl) + '" alt="' + esc(p.title) + '" loading="lazy">';
    }
    if (p.visualType === 'diary-bundle') {
      return '<svg viewBox="0 0 280 180" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<rect x="64" y="20" width="110" height="142" rx="8" fill="#2E5C18" stroke="#1d3a10" stroke-width="2"/>' +
        '<rect x="76" y="26" width="110" height="142" rx="8" fill="#3F7A22" stroke="#2E5C18" stroke-width="2"/>' +
        '<rect x="88" y="32" width="114" height="140" rx="8" fill="#FFFDF8" stroke="#2E5C18" stroke-width="2.5"/>' +
        '<rect x="88" y="32" width="16" height="140" rx="4" fill="#2E5C18"/>' +
        '<rect x="114" y="48" width="76" height="24" rx="4" fill="#EEF3E8"/>' +
        '<circle cx="152" cy="96" r="18" fill="#EE8A1A"/><circle cx="152" cy="96" r="11" fill="#FFD29D"/>' +
        '<rect x="116" y="126" width="72" height="7" rx="3.5" fill="#2E5C18"/><rect x="124" y="138" width="56" height="5" rx="2.5" fill="#6BA745"/>' +
        '<circle cx="206" cy="44" r="22" fill="#EE8A1A" stroke="#fff" stroke-width="2.5"/>' +
        '<text x="206" y="49" text-anchor="middle" fill="#fff" font-family="Lato,sans-serif" font-weight="900" font-size="13">10x</text></svg>';
    }
    if (p.visualType === 'diary-combo') {
      return '<svg viewBox="0 0 280 180" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<rect x="126" y="18" width="104" height="134" rx="6" fill="#FFFFFF" stroke="#EE8A1A" stroke-width="2.5"/>' +
        '<rect x="136" y="28" width="84" height="16" rx="3" fill="#FFF5E6"/>' +
        '<rect x="136" y="52" width="38" height="28" rx="3" fill="#EEF3E8" stroke="#6BA745"/><rect x="182" y="52" width="38" height="28" rx="3" fill="#EEF3E8" stroke="#6BA745"/>' +
        '<rect x="136" y="88" width="84" height="6" rx="3" fill="#B9CDAB"/><rect x="136" y="100" width="68" height="6" rx="3" fill="#B9CDAB"/>' +
        '<rect x="52" y="30" width="108" height="136" rx="8" fill="#2E5C18" stroke="#1d3a10" stroke-width="2"/>' +
        '<rect x="52" y="30" width="14" height="136" rx="3" fill="#1d3a10"/>' +
        '<circle cx="112" cy="78" r="19" fill="#EE8A1A"/>' +
        '<rect x="78" y="110" width="68" height="8" rx="4" fill="#FFFFFF"/><rect x="86" y="124" width="52" height="5" rx="2.5" fill="#B9CDAB"/>' +
        '<rect x="148" y="30" width="4" height="136" fill="#EE8A1A"/></svg>';
    }
    return '<svg viewBox="0 0 280 180" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="84" y="20" width="118" height="144" rx="10" fill="#DCE7D3"/>' +
      '<rect x="80" y="16" width="118" height="144" rx="10" fill="#FFFDF8" stroke="#2E5C18" stroke-width="2.5"/>' +
      '<rect x="80" y="16" width="18" height="144" rx="5" fill="#2E5C18"/>' +
      '<rect x="184" y="16" width="5" height="144" fill="#EE8A1A"/>' +
      '<circle cx="144" cy="64" r="20" fill="#EE8A1A"/><circle cx="144" cy="64" r="12" fill="#FFE0B2"/>' +
      '<rect x="116" y="94" width="56" height="26" rx="4" fill="#2E5C18"/>' +
      '<line x1="134" y1="94" x2="134" y2="120" stroke="#6BA745" stroke-width="1.5"/><line x1="154" y1="94" x2="154" y2="120" stroke="#6BA745" stroke-width="1.5"/>' +
      '<line x1="116" y1="107" x2="172" y2="107" stroke="#6BA745" stroke-width="1.5"/>' +
      '<rect x="112" y="128" width="64" height="7" rx="3.5" fill="#2E5C18"/><rect x="122" y="140" width="44" height="5" rx="2.5" fill="#6BA745"/></svg>';
  }

  /* ============================  Catalogue  ============================ */
  function loadProducts() {
    return fetch(SCRIPT_URL + '?action=products&t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.status !== 'ok' || !Array.isArray(d.products)) throw new Error(d.message || 'Invalid response');
        state.products = d.products;
        state.shipping = d.shipping || { flat: 0, freeAbove: 0 };
        renderProducts();
        reconcileCart();
      })
      .catch(function (err) {
        $('productsGrid').innerHTML = '<div class="notice err"><strong>Could not load the store right now.</strong><br>' + esc(err.message) +
          '<br><small>Check that the Apps Script is deployed as a Web app with access set to “Anyone”, and that the Products tab exists.</small></div>';
      });
  }

  function renderProducts() {
    var grid = $('productsGrid');
    if (!state.products.length) {
      grid.innerHTML = '<div class="notice">No products are available right now. Please check back soon.</div>';
      return;
    }
    grid.innerHTML = state.products.map(function (p) {
      var out = p.stock <= 0, low = p.stock > 0 && p.stock <= 15;
      var badge = out ? '<span class="stock-pill stock-out">Out of stock</span>'
        : low ? '<span class="stock-pill stock-low">Only ' + p.stock + ' left</span>'
        : '<span class="stock-pill stock-in">In stock</span>';
      var opts = p.languages.map(function (l) { return '<option value="' + esc(l) + '">' + esc(l) + '</option>'; }).join('');
      return '<article class="p-card"><div>' +
        '<div class="p-top-row"><span class="p-tag">' + esc(p.badge || 'Edition') + '</span>' + badge + '</div>' +
        '<div class="p-visual">' + visual(p) + '</div>' +
        '<h3 class="p-title">' + esc(p.title) + '</h3>' +
        '<p class="p-desc">' + esc(p.description) + '</p>' +
        '<label>Edition language<select data-lang ' + (out ? 'disabled' : '') + '>' + opts + '</select></label></div>' +
        '<div class="p-footer"><div class="p-price">' + inr(p.price) + ' <small>' + esc(p.priceNote) + '</small></div>' +
        '<button type="button" class="btn btn-primary" style="width:100%" data-add="' + esc(p.id) + '" ' + (out ? 'disabled' : '') + '>' +
        (out ? 'Currently out of stock' : 'Add to cart') + '</button></div></article>';
    }).join('');
  }

  $('productsGrid').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-add]');
    if (!btn) return;
    var id = btn.getAttribute('data-add');
    var prod = state.products.filter(function (p) { return p.id === id; })[0];
    if (!prod || prod.stock <= 0) return;
    var lang = btn.closest('.p-card').querySelector('select').value;
    if (addToCart(prod, lang)) openCheckout();
  });

  /* ============================  Cart  ============================ */
  function saveCart() { store('sd_cart', JSON.stringify(state.cart)); renderCart(); }

  function addToCart(prod, lang) {
    var key = prod.id + '|' + lang;
    var cap = Math.min(prod.stock, MAX_QTY);
    var ex = state.cart.filter(function (c) { return c.key === key; })[0];
    if (ex) {
      if (ex.qty >= cap) { toast('Only ' + cap + ' available for this edition.'); return false; }
      ex.qty += 1;
    } else {
      state.cart.push({ key: key, productId: prod.id, lang: lang, title: prod.title, price: prod.price, qty: 1, maxQty: cap });
    }
    saveCart();
    return true;
  }

  /** Keep the saved cart in line with the live catalogue (prices, stock, removed products). */
  function reconcileCart() {
    state.cart = state.cart.filter(function (c) {
      var p = state.products.filter(function (x) { return x.id === c.productId; })[0];
      if (!p || p.stock <= 0 || p.languages.indexOf(c.lang) < 0) return false;
      c.title = p.title; c.price = p.price; c.maxQty = Math.min(p.stock, MAX_QTY);
      c.qty = Math.min(Math.max(1, Math.floor(c.qty) || 1), c.maxQty);
      return true;
    });
    saveCart();
  }

  function totals() {
    var sub = state.cart.reduce(function (s, c) { return s + c.price * c.qty; }, 0);
    var f = state.shipping;
    var ship = (f.flat > 0 && !(f.freeAbove > 0 && sub >= f.freeAbove)) ? f.flat : 0;
    return { sub: sub, ship: ship, total: sub + ship };
  }

  function renderCart() {
    var count = state.cart.reduce(function (s, c) { return s + c.qty; }, 0);
    $('cartCount').textContent = count;
    var list = $('cartItemsList');
    var empty = !state.cart.length;
    $('checkoutFormWrapper').style.opacity = empty ? '.5' : '1';
    $('checkoutFormWrapper').style.pointerEvents = empty ? 'none' : 'auto';
    $('totalsBox').hidden = empty;
    if (empty) {
      list.innerHTML = '<p style="color:var(--muted);padding:24px 0;text-align:center">Your cart is empty. Add a Solar Diary edition first.</p>';
      $('payBtn').disabled = true; $('payBtn').textContent = 'Pay securely';
      return;
    }
    list.innerHTML = state.cart.map(function (c, i) {
      return '<div class="cart-item"><div><strong style="font-size:14.5px">' + esc(c.title) + '</strong><br>' +
        '<small style="color:var(--muted)">' + esc(c.lang) + ' · ' + inr(c.price) + ' × ' + c.qty + ' = ' + inr(c.price * c.qty) + '</small></div>' +
        '<div class="qty-box"><button type="button" class="qty-btn" data-act="dec" data-i="' + i + '" aria-label="Decrease">−</button>' +
        '<strong>' + c.qty + '</strong>' +
        '<button type="button" class="qty-btn" data-act="inc" data-i="' + i + '" aria-label="Increase">+</button></div></div>';
    }).join('');
    var t = totals();
    $('cartSub').textContent = inr(t.sub);
    $('cartShip').textContent = t.ship ? inr(t.ship) : 'Free';
    $('cartTotal').textContent = inr(t.total);
    if (!state.paying) { $('payBtn').disabled = false; $('payBtn').textContent = 'Pay ' + inr(t.total) + ' securely'; }
  }

  $('cartItemsList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b || state.paying) return;
    var i = Number(b.getAttribute('data-i')), c = state.cart[i];
    if (!c) return;
    if (b.getAttribute('data-act') === 'inc') {
      if (c.qty >= c.maxQty) { toast('Maximum available quantity reached.'); return; }
      c.qty += 1;
    } else {
      c.qty -= 1;
      if (c.qty <= 0) state.cart.splice(i, 1);
    }
    saveCart();
  });

  /* ============================  Session / user bar  ============================ */
  function setSession(token, user) {
    state.session = token; state.user = user;
    store('sd_session', token); store('sd_user', JSON.stringify(user));
    renderUser();
  }
  function clearSession() {
    state.session = ''; state.user = null;
    store('sd_session', null); store('sd_user', null);
    renderUser();
  }

  function renderUser() {
    var box = $('userControls'), u = state.user;
    if (u) {
      box.innerHTML = '<span class="who">✓ ' + esc((u.name || '').split(' ')[0]) + '</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="orders">My orders</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="logout">Log out</button>';
      $('statusText').innerHTML = '<strong>Verified buyer:</strong> ' + esc(u.name) + ' (+91 ' + esc(u.phone) + ')';
      $('statusBtn').hidden = true;
    } else {
      box.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" data-act="login">Register / log in</button>';
      $('statusText').innerHTML = '<strong>Not logged in:</strong> verify your mobile number with a 6-digit OTP to place an order.';
      $('statusBtn').hidden = false;
    }
  }

  $('userControls').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'login') openAuth('register');
    else if (a === 'logout') { clearSession(); toast('Logged out.'); }
    else if (a === 'orders') openOrders();
  });
  $('statusBtn').addEventListener('click', function () { openAuth('register'); });
  $('cartBtn').addEventListener('click', openCheckout);

  /* ============================  Auth  ============================ */
  var DEFAULT_SUB = 'Verify your 10-digit mobile number once with a 6-digit SMS OTP. You enter your delivery address only when you place an order.';

  function openAuth(tab, msg) {
    $('authSubtitle').textContent = msg || DEFAULT_SUB;
    switchTab(tab || 'register');
    openModal('authModal');
  }
  function switchTab(tab) {
    var reg = tab === 'register';
    $('tabReg').classList.toggle('active', reg);
    $('tabLog').classList.toggle('active', !reg);
    $('registerForm').hidden = !reg;
    $('otpForm').hidden = true;
    $('loginForm').hidden = reg;
    $('authSideTitle').textContent = reg ? 'Quick mobile verification' : 'Welcome back';
    hideAlert('authAlert');
  }
  $('tabReg').addEventListener('click', function () { switchTab('register'); });
  $('tabLog').addEventListener('click', function () { switchTab('login'); });

  ['regPhone', 'otpInput', 'addrMobile', 'addrPin'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      this.value = this.value.replace(/\D/g, '').slice(0, id === 'otpInput' || id === 'addrPin' ? 6 : 10);
    });
  });

  var cooldown = null;
  function startCooldown(sec) {
    var b = $('resendOtp'); clearInterval(cooldown);
    var left = sec; b.disabled = true; b.textContent = 'Resend OTP in ' + left + 's';
    cooldown = setInterval(function () {
      left -= 1;
      if (left <= 0) { clearInterval(cooldown); b.disabled = false; b.textContent = 'Resend OTP'; }
      else b.textContent = 'Resend OTP in ' + left + 's';
    }, 1000);
  }

  function sendOtp(btn) {
    var name = $('regName').value.trim(), phone = $('regPhone').value.trim();
    var email = $('regEmail').value.trim(), pass = $('regPass').value;
    if (name.length < 2) return showAlert('authAlert', 'Please enter your full name.', 'err');
    if (!/^[6-9][0-9]{9}$/.test(phone)) return showAlert('authAlert', 'Please enter a valid 10-digit mobile number.', 'err');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showAlert('authAlert', 'Please enter a valid email address.', 'err');
    if (pass.length < 6) return showAlert('authAlert', 'Password must be at least 6 characters.', 'err');

    hideAlert('authAlert');
    var label = btn.textContent; busy(btn, true, 'Sending…');
    api('send_otp', { phone: phone, email: email }).then(function (r) {
      busy(btn, false, label);
      if (r.status !== 'ok') return showAlert('authAlert', r.message || 'Could not send the OTP.', 'err');
      state.regPhone = phone;
      $('registerForm').hidden = true; $('otpForm').hidden = false;
      $('otpPhoneDisplay').textContent = '+91 ' + phone;
      $('otpInput').value = ''; $('otpInput').focus();
      startCooldown(30);
      showAlert('authAlert', r.message, 'ok');
    });
  }
  $('registerForm').addEventListener('submit', function (e) { e.preventDefault(); sendOtp($('sendOtpBtn')); });
  $('resendOtp').addEventListener('click', function () { sendOtp($('resendOtp')); });
  $('changePhone').addEventListener('click', function () { $('otpForm').hidden = true; $('registerForm').hidden = false; hideAlert('authAlert'); });

  $('otpForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var otp = $('otpInput').value.trim();
    if (otp.length !== 6) return showAlert('authAlert', 'Please enter the 6-digit OTP.', 'err');
    var btn = $('verifyOtpBtn'); busy(btn, true, 'Verifying…'); hideAlert('authAlert');
    api('register_verified', {
      otp: otp, name: $('regName').value, phone: state.regPhone, email: $('regEmail').value,
      role: $('regRole').value, password: $('regPass').value
    }).then(function (r) {
      busy(btn, false, 'Verify OTP & create account');
      if (r.status !== 'ok') return showAlert('authAlert', r.message || 'OTP verification failed.', 'err');
      $('regPass').value = '';
      afterAuth(r);
    });
  });

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var id = $('logId').value.trim(), pass = $('logPass').value;
    if (!id || !pass) return showAlert('authAlert', 'Enter your email or mobile and your password.', 'err');
    var btn = $('loginBtn'); busy(btn, true, 'Logging in…'); hideAlert('authAlert');
    api('login', { loginId: id, password: pass }).then(function (r) {
      busy(btn, false, 'Log in');
      if (r.status !== 'ok') return showAlert('authAlert', r.message || 'Invalid email/mobile or password.', 'err');
      $('logPass').value = '';
      afterAuth(r);
    });
  });

  function afterAuth(r) {
    setSession(r.session, r.user);
    closeModal('authModal');
    toast('Welcome, ' + (r.user.name || '').split(' ')[0] + '!');
    if (state.pendingCheckout) { state.pendingCheckout = false; openCheckout(); }
  }

  /* ============================  Checkout + Razorpay  ============================ */
  $('addrState').innerHTML = '<option value="">Select state / UT</option>' +
    STATES.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');

  function openCheckout() {
    $('orderSuccess').hidden = true; $('checkoutBody').hidden = false;
    hideAlert('orderAlert');
    renderCart();
    if (state.cart.length && !state.user) {
      state.pendingCheckout = true;
      openAuth('register', 'Verify your mobile once to place your order. Your cart is saved.');
      return;
    }
    if (state.user) {
      if (!$('addrName').value) $('addrName').value = state.user.name || '';
      if (!$('addrMobile').value) $('addrMobile').value = state.user.phone || '';
    }
    openModal('checkoutModal');
  }

  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, ''); }

  $('addrPin').addEventListener('input', function () {
    var pin = this.value;
    $('pinMsg').textContent = '';
    if (pin.length !== 6) return;
    fetch('https://api.postalpincode.in/pincode/' + pin).then(function (r) { return r.json(); }).then(function (j) {
      if ($('addrPin').value !== pin) return;
      var res = j && j[0];
      var offices = res && res.Status === 'Success' && res.PostOffice;
      if (!offices || !offices.length) { $('pinMsg').textContent = 'We could not find this PIN code. Please check it.'; return; }
      var o = offices[0];
      $('addrDistrict').value = o.District || '';
      if (!$('addrCity').value) $('addrCity').value = o.District || '';
      var want = norm(o.State);
      Array.prototype.forEach.call($('addrState').options, function (opt) { if (norm(opt.value) === want) $('addrState').value = opt.value; });
      $('poList').innerHTML = offices.map(function (x) { return '<option value="' + esc(x.Name) + '">'; }).join('');
      if (!$('addrPostOffice').value) $('addrPostOffice').value = o.Name || '';
      $('pinMsg').textContent = '✓ ' + o.District + ', ' + o.State;
    }).catch(function () {});
  });

  function loadRazorpay() {
    return new Promise(function (resolve, reject) {
      if (window.Razorpay) return resolve();
      var s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = resolve; s.onerror = function () { reject(new Error('load')); };
      document.head.appendChild(s);
    });
  }

  function endPaying() { state.paying = false; renderCart(); }

  $('orderForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.paying || !state.cart.length) return;
    if (!state.user) { state.pendingCheckout = true; closeModal('checkoutModal'); openAuth('login', 'Please log in to continue.'); return; }

    var req = ['addrName', 'addrMobile', 'addrPin', 'addrHouse', 'addrStreet', 'addrArea', 'addrCity', 'addrPostOffice', 'addrDistrict', 'addrState'];
    for (var i = 0; i < req.length; i++) {
      if (!$(req[i]).value.trim()) { $(req[i]).focus(); return showAlert('orderAlert', 'Please fill all fields marked *.', 'err'); }
    }
    if (!/^[6-9][0-9]{9}$/.test($('addrMobile').value)) return showAlert('orderAlert', 'Enter a valid 10-digit recipient mobile number.', 'err');
    if (!/^[1-9][0-9]{5}$/.test($('addrPin').value)) return showAlert('orderAlert', 'Enter a valid 6-digit PIN code.', 'err');

    hideAlert('orderAlert');
    state.paying = true;
    var btn = $('payBtn'); busy(btn, true, 'Preparing secure payment…');

    api('create_order', {
      recipientName: $('addrName').value.trim(), careOf: $('addrCareOf').value.trim(),
      recipientMobile: $('addrMobile').value.trim(), houseBuilding: $('addrHouse').value.trim(),
      streetLane: $('addrStreet').value.trim(), landmark: $('addrLandmark').value.trim(),
      areaLocality: $('addrArea').value.trim(), cityTown: $('addrCity').value.trim(),
      postOffice: $('addrPostOffice').value.trim(), district: $('addrDistrict').value.trim(),
      state: $('addrState').value, pincode: $('addrPin').value.trim(),
      itemsJson: JSON.stringify(state.cart.map(function (c) { return { productId: c.productId, qty: c.qty, lang: c.lang }; }))
    }).then(function (o) {
      if (o.status !== 'ok') {
        endPaying();
        if (o.code === 'session') { state.pendingCheckout = true; closeModal('checkoutModal'); openAuth('login', 'Your session expired. Please log in again; your cart is saved.'); return; }
        showAlert('orderAlert', o.message || 'Could not create the order.', 'err');
        loadProducts();
        return;
      }
      return loadRazorpay().then(function () {
        openRazorpay(o);
      }, function () {
        endPaying();
        showAlert('orderAlert', 'Could not load the payment window. Please check your internet connection and try again.', 'err');
      });
    });
  });

  function openRazorpay(o) {
    var done = false;
    var rz = new window.Razorpay({
      key: o.keyId, amount: o.amountPaise, currency: 'INR', order_id: o.rzpOrderId,
      name: 'Solar Diary™', description: 'Order ' + o.orderId,
      prefill: o.prefill, notes: { orderId: o.orderId }, theme: { color: '#3F7A22' },
      modal: {
        ondismiss: function () {
          if (done) return;
          endPaying();
          showAlert('orderAlert', 'Payment was not completed. You have not been charged and your cart is saved.', 'err');
        }
      },
      handler: function (resp) {
        done = true;
        busy($('payBtn'), true, 'Confirming payment…');
        api('verify_payment', {
          orderId: o.orderId,
          razorpay_order_id: resp.razorpay_order_id,
          razorpay_payment_id: resp.razorpay_payment_id,
          razorpay_signature: resp.razorpay_signature
        }).then(function (v) {
          endPaying();
          if (v.status === 'ok') return paymentDone(v.orderId);
          showAlert('orderAlert', (v.message || 'We could not confirm the payment yet.') +
            ' Your order ID is ' + o.orderId + '. If money was deducted, the order will be confirmed automatically within about 10 minutes, or contact us on +91 74477 55770.', 'err');
        });
      }
    });
    rz.on('payment.failed', function (f) {
      endPaying();
      showAlert('orderAlert', (f && f.error && f.error.description) || 'Payment failed. Please try again.', 'err');
    });
    rz.open();
  }

  function paymentDone(orderId) {
    state.cart = []; saveCart();
    $('orderForm').reset();
    $('successId').textContent = orderId;
    $('checkoutBody').hidden = true; $('orderSuccess').hidden = false;
    loadProducts();
  }
  $('successOrders').addEventListener('click', function () { closeModal('checkoutModal'); openOrders(); });

  /* ============================  My orders  ============================ */
  function openOrders() {
    if (!state.user) { openAuth('login', 'Log in to see your orders.'); return; }
    $('ordersList').textContent = 'Loading…';
    openModal('ordersModal');
    api('my_orders').then(function (r) {
      if (r.code === 'session') { closeModal('ordersModal'); openAuth('login', 'Your session expired. Please log in again.'); return; }
      if (r.status !== 'ok') { $('ordersList').textContent = r.message || 'Could not load orders.'; return; }
      if (!r.orders.length) { $('ordersList').innerHTML = '<p style="color:var(--muted)">No orders yet. Pick a diary from the store.</p>'; return; }
      $('ordersList').innerHTML = r.orders.map(function (o) {
        var warn = /^Paid/.test(o.status) ? '' : ' warn';
        return '<div class="order-row"><div><strong>' + esc(o.items) + '</strong><br><small style="color:var(--muted)">' + esc(o.orderId) + ' · ' + esc(o.date) +
          (o.tracking ? '<br>India Post tracking: <strong>' + esc(o.tracking) + '</strong>' : '') + '</small></div>' +
          '<div style="text-align:right"><strong>' + inr(o.total) + '</strong><br><span class="pill' + warn + '">' + esc(o.status) + '</span></div></div>';
      }).join('');
    });
  }

  /* ============================  Start  ============================ */
  renderUser();
  renderCart();
  loadProducts();
  if (state.session) {
    api('me').then(function (r) {
      if (r.status === 'ok') { state.user = r.user; store('sd_user', JSON.stringify(r.user)); renderUser(); }
      else if (r.code === 'session') renderUser();
    });
  }
})();