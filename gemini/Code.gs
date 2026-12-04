/**
 * Solar Diary™ – ONE backend for the whole website (Code.gs)
 *
 * One Google Sheet, one Apps Script, one web-app URL:
 *   Leads      – enquiries from the contact form on index.html (with separate Phone & Email columns)
 *   Products   – live catalogue + stock (you edit this tab)
 *   Users      – registered customers (instant registration without OTP)
 *   Orders     – ONLY orders with verified Razorpay online payment are recorded here
 *   Rejected   – blocked / spam requests
 *
 * SECRET KEYS:
 *   Fallback test keys are pre-loaded below so you can test immediately,
 *   or override them anytime in Project Settings (gear icon) → Script properties:
 *     RAZORPAY_KEY_ID
 *     RAZORPAY_KEY_SECRET
 */

const CONFIG = {
  SHEET_ID: '1X-LXi5SQ2wunMHWXXSGg0agKzy9ToxD5fblBpHEaE6o',
  NOTIFY_EMAILS: 'solardiaryofficial@gmail.com',
  TOKEN: 'SD-j39JOwYI3AsUl4jdPqFto-46',   // must match TOKEN in store.js and script.js
  BRAND: 'Solar Diary™',
  SHIPPING_FLAT: 0,          // ₹ shipping per order (0 = free shipping)
  FREE_SHIPPING_ABOVE: 0,    // if > 0, orders at/above this subtotal ship free
  SESSION_DAYS: 30,
  // Razorpay Test Mode Credentials (can also be overridden via Script Properties)
  RAZORPAY_KEY_ID: 'rzp_test_U7ZEBjkYZ5Y2sK',
  RAZORPAY_KEY_SECRET: 'fxKSTXputkIaBZkFqirZbSzk'
};

const T = {
  PRODUCTS: 'Products', USERS: 'Users', ORDERS: 'Orders',
  LEADS: 'Leads', REJECT: 'Rejected'
};

const PRODUCT_HEADERS = [
  'Product ID', 'Badge', 'Title', 'Subtitle / Description',
  'Price (₹)', 'MRP / Note', 'Stock Qty', 'Languages (comma-separated)',
  'Visual Type', 'Image URL (optional)', 'Active (YES/NO)'
];
const USER_HEADERS = ['Registered At', 'User ID', 'Full Name', 'Email', 'Phone', 'Password Hash', 'Role'];
// Separate Phone and Email columns for Leads (signature column index 3 = 'Email')
const LEAD_HEADERS = ['Received At', 'Name', 'Phone', 'Email', 'I am a', 'Pincode', 'District', 'State', 'Language', 'Message', 'Page'];
const ORDER_HEADERS = [
  'Order Date', 'Order ID', 'User ID',
  'Recipient Name', 'Care Of (C/o, S/o, D/o, W/o)', 'Recipient Mobile', 'Email',
  'House / Flat / Building & Floor', 'Street / Road / Lane', 'Landmark',
  'Area / Locality / Sector', 'Village / Town / City', 'Post Office',
  'District', 'State', 'PIN Code',
  'Items Ordered', 'Items JSON (internal)', 'Subtotal (₹)', 'Shipping (₹)', 'Total Amount (₹)',
  'Payment Method', 'Razorpay Order ID', 'Razorpay Payment ID',
  'Order Status', 'Paid At', 'India Post Tracking No', 'Notes'
];
// 0-based column positions in the Orders tab
const O = {
  DATE: 0, ID: 1, USER: 2, NAME: 3, CAREOF: 4, MOBILE: 5, EMAIL: 6, HOUSE: 7, STREET: 8,
  LANDMARK: 9, AREA: 10, CITY: 11, PO: 12, DISTRICT: 13, STATE: 14, PIN: 15,
  ITEMS: 16, ITEMS_JSON: 17, SUBTOTAL: 18, SHIPPING: 19, TOTAL: 20,
  METHOD: 21, RZP_ORDER: 22, RZP_PAY: 23, STATUS: 24, PAID_AT: 25, TRACKING: 26, NOTES: 27
};

/* =====================  ONE-TIME SETUP (run manually)  ===================== */
function setup() {
  const ss = ss_();
  sheet_(ss, T.PRODUCTS, PRODUCT_HEADERS, -1);
  sheet_(ss, T.USERS, USER_HEADERS, -1);
  sheet_(ss, T.LEADS, LEAD_HEADERS, 3);      // upgrades old single-column Phone/Email Leads tab automatically
  sheet_(ss, T.ORDERS, ORDER_HEADERS, 17);
  sheet_(ss, T.REJECT, ['Timestamp', 'Reason', 'Action', 'Identifier'], -1);

  const pSh = ss.getSheetByName(T.PRODUCTS);
  if (pSh.getLastRow() < 2) {
    pSh.appendRow(['SD-2027', 'Bestseller', 'Solar Diary 2027 – Printed Edition',
      'A5 Wire-O diary, 176 pages, 52 weekly planner pages, service log and CO₂ tracker.',
      499, 'per diary, incl. GST', 100, 'English, Hindi, Marathi', 'diary-classic', '', 'YES']);
  }
  sessionSecret_();
  MailApp.getRemainingDailyQuota();
  UrlFetchApp.fetch('https://api.razorpay.com', { muteHttpExceptions: true });
  checkSetup();
}

function checkSetup() {
  const id = prop_('RAZORPAY_KEY_ID');
  const sec = prop_('RAZORPAY_KEY_SECRET');
  Logger.log('RAZORPAY_KEY_ID: ' + (id ? 'OK (' + id + ')' : 'MISSING'));
  Logger.log('RAZORPAY_KEY_SECRET: ' + (sec ? 'OK' : 'MISSING'));
  if (id) Logger.log('Razorpay mode: ' + (id.indexOf('rzp_test_') === 0 ? 'TEST (no real money)' : 'LIVE'));
}

/* =====================  GET: live products + stock  ===================== */
function doGet(e) {
  try {
    const sh = sheet_(ss_(), T.PRODUCTS, PRODUCT_HEADERS, -1);
    return json_({
      status: 'ok',
      products: readProducts_(sh),
      shipping: { flat: CONFIG.SHIPPING_FLAT, freeAbove: CONFIG.FREE_SHIPPING_ABOVE },
      timestamp: Date.now()
    });
  } catch (err) {
    Logger.log('doGet: ' + err);
    return json_({ status: 'error', message: 'Could not read the Products tab.' });
  }
}

/* =====================  POST router  ===================== */
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ status: 'error', message: 'Server busy, please try again.' });
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (p.website) return reject_('honeypot', p);
    if (p.token !== CONFIG.TOKEN) return reject_('bad_token', p);

    const action = clean_(p.action, 25) || 'lead';
    switch (action) {
      case 'lead': return handleLead_(p);
      case 'register_direct': return handleRegisterDirect_(p);
      case 'login': return handleLogin_(p);
      case 'me': return handleMe_(p);
      case 'create_order': return handleCreateOrder_(p);
      case 'verify_payment': return handleVerifyPayment_(p);
      case 'my_orders': return handleMyOrders_(p);
      default: return json_({ status: 'error', message: 'Invalid action.' });
    }
  } catch (err) {
    Logger.log('doPost: ' + err + '\n' + (err && err.stack));
    return json_({ status: 'error', message: 'Server error. Please try again.' });
  } finally {
    lock.releaseLock();
  }
}

/* =====================  1. Contact-form enquiries → Leads tab (Both Phone & Email required)  ===================== */
function handleLead_(p) {
  const name = clean_(p.name, 100);
  const phone = clean_(p.phone, 20).replace(/\D/g, '').slice(-10);
  const email = clean_(p.email, 120).toLowerCase();
  const role = clean_(p.role, 60);
  const pincode = clean_(p.pincode, 10).replace(/\D/g, '');
  const district = clean_(p.district, 80);
  const state = clean_(p.state, 80);
  const lang = clean_(p.lang, 40);
  const msg = clean_(p.msg, 1000);
  const page = clean_(p.page, 200);
  const elapsed = Number(p.elapsed) || 0;

  if (elapsed && elapsed < 1500) return reject_('too_fast', p);

  const okPhone = /^[6-9][0-9]{9}$/.test(phone);
  const okEmail = isEmail_(email);
  if (name.length < 2) return err_('Please add your name.');
  if (!okPhone) return err_('Please add a valid 10-digit Indian mobile number.');
  if (!okEmail) return err_('Please add a valid email address.');
  if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) return err_('Please enter a valid 6-digit pincode, or leave it blank.');
  if (!hit_('lead_' + sha256_(phone + '|' + email).slice(0, 16), 3, 3600)) {
    return err_('Too many enquiries from this contact. Please try again later.');
  }

  sheet_(ss_(), T.LEADS, LEAD_HEADERS, 3)
    .appendRow([new Date(), cell_(name), phone, cell_(email), cell_(role), pincode, cell_(district), cell_(state), cell_(lang), cell_(msg), cell_(page)]);

  mail_({
    to: CONFIG.NOTIFY_EMAILS, replyTo: email,
    subject: 'New enquiry – ' + name + ' (' + role + ')',
    body: 'Name: ' + name + '\nMobile: +91 ' + phone + '\nEmail: ' + email + '\nI am a: ' + role +
      '\nPincode: ' + pincode + ' ' + district + ' ' + state +
      '\nLanguage: ' + lang + '\n\nMessage:\n' + msg + '\n\nPage: ' + page
  });
  mail_({
    to: email,
    subject: 'We received your enquiry – ' + CONFIG.BRAND,
    body: 'Hi ' + name + ',\n\nThank you for contacting ' + CONFIG.BRAND + '. We have received your enquiry (Mobile: +91 ' + phone + ') and will get back to you soon.\n\nWarm regards,\n' + CONFIG.BRAND + ' Team\nwww.solardiary.in'
  });
  return json_({ status: 'ok' });
}

/* =====================  2. Direct registration (No OTP required right now)  ===================== */
function handleRegisterDirect_(p) {
  const name = clean_(p.name, 100);
  const email = clean_(p.email, 120).toLowerCase();
  const phone = clean_(p.phone, 20).replace(/\D/g, '').slice(-10);
  const password = String(p.password || '');
  const role = clean_(p.role, 60) || 'Rooftop solar owner';

  if (name.length < 2) return err_('Please enter your full name.');
  if (!/^[6-9][0-9]{9}$/.test(phone)) return err_('Enter a valid 10-digit Indian mobile number.');
  if (!isEmail_(email)) return err_('Please enter a valid email address.');
  if (password.length < 6 || password.length > 72) return err_('Password must be 6 to 72 characters.');

  const uSh = sheet_(ss_(), T.USERS, USER_HEADERS, -1);
  const users = readRows_(uSh);
  for (let i = 0; i < users.length; i++) {
    if (phoneOf_(users[i][4]) === phone) return err_('This mobile number is already registered. Please log in.');
    if (String(users[i][3]).toLowerCase() === email) return err_('This email is already registered. Please log in.');
  }

  const userId = 'USR-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  uSh.appendRow([new Date(), userId, cell_(name), cell_(email), phone, newPasswordHash_(password), cell_(role)]);

  return json_({
    status: 'ok', message: 'Account created!',
    session: makeSession_(userId),
    user: { userId: userId, name: name, email: email, phone: phone, role: role }
  });
}

/* =====================  3. Login / session check  ===================== */
function handleLogin_(p) {
  const loginId = clean_(p.loginId, 120).toLowerCase();
  const password = String(p.password || '');
  if (!loginId || !password) return err_('Enter your email or mobile and your password.');

  const cache = CacheService.getScriptCache();
  const failKey = 'lf_' + sha256_(loginId).slice(0, 20);
  if (Number(cache.get(failKey) || 0) >= 8) return err_('Too many failed attempts. Please try again in 15 minutes.');

  const phoneLike = /^[+\d\s\-()]+$/.test(loginId) ? loginId.replace(/\D/g, '').slice(-10) : '';
  const sh = sheet_(ss_(), T.USERS, USER_HEADERS, -1);
  const rows = readRows_(sh);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const match = String(r[3]).toLowerCase() === loginId || (phoneLike.length === 10 && phoneOf_(r[4]) === phoneLike);
    if (!match) continue;
    if (checkPassword_(password, r[5])) {
      if (String(r[5]).indexOf('v2:') !== 0) sh.getRange(i + 2, 6).setValue(newPasswordHash_(password));
      cache.remove(failKey);
      return json_({ status: 'ok', session: makeSession_(r[1]), user: publicUser_(r) });
    }
    break;
  }
  cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), 900);
  return err_('Invalid email/mobile or password.');
}

function handleMe_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();
  return json_({ status: 'ok', user: publicUser_(u.row) });
}

/* =====================  4. Create Razorpay payment intent (Does NOT record order in Sheet yet)  ===================== */
function handleCreateOrder_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();

  const a = {
    name: clean_(p.recipientName, 100), careOf: clean_(p.careOf, 100),
    mobile: clean_(p.recipientMobile, 20).replace(/\D/g, '').slice(-10),
    house: clean_(p.houseBuilding, 150), street: clean_(p.streetLane, 150), landmark: clean_(p.landmark, 120),
    area: clean_(p.areaLocality, 120), city: clean_(p.cityTown, 100), po: clean_(p.postOffice, 100),
    district: clean_(p.district, 100), state: clean_(p.state, 80), pin: clean_(p.pincode, 10).replace(/\D/g, '')
  };
  if (!a.name || !/^[6-9][0-9]{9}$/.test(a.mobile) || !a.house || !a.street || !a.area || !a.city || !a.po || !a.district || !a.state || !/^[1-9][0-9]{5}$/.test(a.pin)) {
    return err_('Please fill all required delivery address fields correctly.');
  }

  const built = buildLines_(p.itemsJson);
  if (built.error) return err_(built.error);

  const sub = built.sub;
  const ship = (CONFIG.SHIPPING_FLAT > 0 && !(CONFIG.FREE_SHIPPING_ABOVE > 0 && sub >= CONFIG.FREE_SHIPPING_ABOVE)) ? CONFIG.SHIPPING_FLAT : 0;
  const total = sub + ship;
  if (total < 1) return err_('Order total is invalid.');

  const keyId = prop_('RAZORPAY_KEY_ID');
  if (!keyId || !prop_('RAZORPAY_KEY_SECRET')) return err_('Online payment is not configured yet. Please contact us.');

  const orderId = 'ORD-' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyMMdd') + '-' + Utilities.getUuid().slice(0, 5).toUpperCase();
  const amountPaise = Math.round(total * 100);
  const rz = rzp_('post', '/orders', {
    amount: amountPaise, currency: 'INR', receipt: orderId,
    notes: { orderId: orderId, userId: u.row[1] }
  });
  if (rz.code !== 200 || !rz.json.id) {
    Logger.log('Razorpay create order failed: ' + rz.code + ' ' + JSON.stringify(rz.json));
    return err_('Could not start Razorpay payment. Please try again in a moment.');
  }

  // Store pending checkout payload securely in CacheService (6 hours) — written to Orders sheet ONLY after payment succeeds!
  const pendingPayload = {
    orderId: orderId,
    rzpOrderId: rz.json.id,
    userId: String(u.row[1]),
    userEmail: String(u.row[3] || ''),
    addr: a,
    lines: built.lines,
    sub: sub,
    ship: ship,
    total: total,
    amountPaise: amountPaise
  };
  const checkoutToken = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('chk_' + rz.json.id, JSON.stringify(pendingPayload), 21600);

  return json_({
    status: 'ok', orderId: orderId, rzpOrderId: rz.json.id, amountPaise: amountPaise,
    keyId: keyId, subtotal: sub, shipping: ship, total: total, checkoutToken: checkoutToken,
    prefill: { name: String(u.row[2]), email: String(u.row[3] || ''), contact: a.mobile }
  });
}

/* =====================  5. Verify Razorpay payment & ONLY THEN record order in Google Sheet  ===================== */
function handleVerifyPayment_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();

  const orderId = clean_(p.orderId, 40);
  const rzpOrderId = clean_(p.razorpay_order_id, 60);
  const payId = clean_(p.razorpay_payment_id, 60);
  const sig = clean_(p.razorpay_signature, 128);
  if (!orderId || !rzpOrderId || !payId || !sig) return err_('Incomplete payment details.');

  // 1. Verify HMAC-SHA256 signature from Razorpay
  const expected = hmac_(rzpOrderId + '|' + payId, prop_('RAZORPAY_KEY_SECRET'));
  if (!safeEq_(expected, sig)) {
    return err_('Payment signature could not be verified. Order was not placed.');
  }

  const oSh = sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17);

  // Idempotency check: if already recorded for this orderId / paymentId, return success immediately
  const existing = findOrder_(oSh, orderId);
  if (existing) {
    return json_({ status: 'ok', orderId: orderId, total: Number(existing.row[O.TOTAL]) });
  }

  // 2. Retrieve checkout details from cache
  const cache = CacheService.getScriptCache();
  const rawCached = cache.get('chk_' + rzpOrderId);
  if (!rawCached) {
    return err_('Checkout session expired. Please contact support with Payment ID: ' + payId);
  }
  const chk = JSON.parse(rawCached);
  if (String(chk.userId) !== String(u.row[1]) || String(chk.orderId) !== orderId) {
    return err_('Order details mismatch.');
  }

  // 3. Server-to-server check with Razorpay API to confirm exact paid amount & status (captured / authorized)
  const payCheck = rzp_('get', '/payments/' + encodeURIComponent(payId));
  if (payCheck.code !== 200 || !payCheck.json || payCheck.json.order_id !== rzpOrderId) {
    return err_('Could not confirm payment status with Razorpay.');
  }
  const rzpStatus = String(payCheck.json.status || '');
  const rzpAmount = Number(payCheck.json.amount || 0);
  if ((rzpStatus !== 'captured' && rzpStatus !== 'authorized') || rzpAmount !== Number(chk.amountPaise)) {
    return err_('Payment amount or status did not match the order total.');
  }

  // 4. Payment verified for full amount! Deduct stock and write directly to Orders sheet
  const need = {};
  chk.lines.forEach(function (l) { need[l.productId] = (need[l.productId] || 0) + Number(l.qty); });

  const pSh = ss_().getSheetByName(T.PRODUCTS);
  const pData = pSh.getDataRange().getValues();
  const short = [];
  Object.keys(need).forEach(function (pid) {
    let found = false;
    for (let i = 1; i < pData.length; i++) {
      if (String(pData[i][0]).trim() === pid) {
        found = true;
        const cur = Number(pData[i][6]) || 0;
        if (cur < need[pid]) short.push(pData[i][2] + ' (needed ' + need[pid] + ', had ' + cur + ')');
        pSh.getRange(i + 1, 7).setValue(Math.max(0, cur - need[pid]));
        break;
      }
    }
    if (!found) short.push(pid + ' (product missing)');
  });

  const a = chk.addr;
  const orderStatus = short.length ? 'Paid – STOCK SHORT' : 'Paid';
  const row = new Array(ORDER_HEADERS.length).fill('');
  row[O.DATE] = new Date();
  row[O.ID] = chk.orderId;
  row[O.USER] = chk.userId;
  row[O.NAME] = cell_(a.name);
  row[O.CAREOF] = cell_(a.careOf);
  row[O.MOBILE] = a.mobile;
  row[O.EMAIL] = cell_(chk.userEmail);
  row[O.HOUSE] = cell_(a.house);
  row[O.STREET] = cell_(a.street);
  row[O.LANDMARK] = cell_(a.landmark);
  row[O.AREA] = cell_(a.area);
  row[O.CITY] = cell_(a.city);
  row[O.PO] = cell_(a.po);
  row[O.DISTRICT] = cell_(a.district);
  row[O.STATE] = cell_(a.state);
  row[O.PIN] = a.pin;
  row[O.ITEMS] = chk.lines.map(function (l) { return l.title + ' (' + l.lang + ') × ' + l.qty + ' = ₹' + (l.price * l.qty); }).join('; ');
  row[O.ITEMS_JSON] = JSON.stringify(chk.lines.map(function (l) { return { productId: l.productId, qty: l.qty, lang: l.lang }; }));
  row[O.SUBTOTAL] = chk.sub;
  row[O.SHIPPING] = chk.ship;
  row[O.TOTAL] = chk.total;
  row[O.METHOD] = 'Razorpay (Online)';
  row[O.RZP_ORDER] = chk.rzpOrderId;
  row[O.RZP_PAY] = payId;
  row[O.STATUS] = orderStatus;
  row[O.PAID_AT] = new Date();
  if (short.length) row[O.NOTES] = 'Stock short: ' + short.join('; ') + ' – restock or refund.';

  oSh.appendRow(row);
  SpreadsheetApp.flush();
  cache.remove('chk_' + rzpOrderId);

  notifyPaid_(row, short);
  return json_({ status: 'ok', orderId: chk.orderId, total: Number(chk.total) });
}

/* =====================  6. My orders  ===================== */
function handleMyOrders_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();
  const rows = readRows_(sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17));
  const out = [];
  for (let i = rows.length - 1; i >= 0 && out.length < 25; i--) {
    const r = rows[i];
    if (String(r[O.USER]) !== String(u.row[1])) continue;
    out.push({
      orderId: r[O.ID], date: Utilities.formatDate(new Date(r[O.DATE]), 'Asia/Kolkata', 'dd MMM yyyy'),
      items: r[O.ITEMS], total: Number(r[O.TOTAL]), status: String(r[O.STATUS]), tracking: String(r[O.TRACKING] || '')
    });
  }
  return json_({ status: 'ok', orders: out });
}

/* =====================  Order helpers  ===================== */
function buildLines_(raw) {
  let items = [];
  try { items = JSON.parse(String(raw || '[]')); } catch (e) {}
  if (!Array.isArray(items) || !items.length || items.length > 20) return { error: 'Your cart is empty or invalid.' };

  const byId = {};
  readProducts_(ss_().getSheetByName(T.PRODUCTS)).forEach(function (x) { byId[x.id] = x; });
  const need = {}, lines = [];
  let sub = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const prod = byId[String(it.productId || '').trim()];
    if (!prod) return { error: 'A product in your cart is no longer available. Please refresh the page.' };
    const qty = Math.floor(Number(it.qty));
    if (!(qty >= 1 && qty <= 50)) return { error: 'Invalid quantity for "' + prod.title + '".' };
    const lang = String(it.lang || '').trim();
    if (prod.languages.indexOf(lang) < 0) return { error: 'Invalid language selected for "' + prod.title + '".' };
    need[prod.id] = (need[prod.id] || 0) + qty;
    if (need[prod.id] > prod.stock) return { error: 'Only ' + prod.stock + ' left in stock for "' + prod.title + '".' };
    lines.push({ productId: prod.id, title: prod.title, lang: lang, qty: qty, price: prod.price });
    sub += prod.price * qty;
  }
  return { lines: lines, sub: sub };
}

function findOrder_(oSh, orderId) {
  const last = oSh.getLastRow();
  if (last < 2) return null;
  const ids = oSh.getRange(2, 2, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === orderId) {
      return { rowNum: i + 2, row: oSh.getRange(i + 2, 1, 1, ORDER_HEADERS.length).getValues()[0] };
    }
  }
  return null;
}

function notifyPaid_(r, short) {
  const orderId = r[O.ID], total = r[O.TOTAL], items = r[O.ITEMS];
  const label = addressLabel_(r);

  mail_({
    to: CONFIG.NOTIFY_EMAILS,
    subject: 'New PAID order ' + orderId + ' – ₹' + total + (short.length ? ' (STOCK SHORT)' : ''),
    body: 'Order ID: ' + orderId + '\nUser ID: ' + r[O.USER] + '\nItems: ' + items + '\nTotal: ₹' + total +
      '\nRazorpay Order ID: ' + r[O.RZP_ORDER] + '\nRazorpay Payment ID: ' + r[O.RZP_PAY] +
      (short.length ? '\n!! STOCK SHORT: ' + short.join('; ') + '\n' : '') +
      '\n--- INDIA POST ADDRESS LABEL ---\n' + label
  });
  if (r[O.EMAIL]) {
    mail_({
      to: String(r[O.EMAIL]),
      subject: 'Order confirmed: ' + orderId + ' – ' + CONFIG.BRAND,
      body: 'Hi ' + r[O.NAME] + ',\n\nThank you for ordering from ' + CONFIG.BRAND + '! Your online payment was received and your order is confirmed.\n\nOrder ID: ' + orderId +
        '\nItems: ' + items + '\nTotal paid: ₹' + total + '\n\nDelivery address:\n' + label +
        '\n\nWe will dispatch via India Post and share the tracking number in "My Orders" on www.solardiary.in/store.html.\n\nWarm regards,\n' + CONFIG.BRAND + ' Team'
    });
  }
}

function addressLabel_(r) {
  return [
    r[O.NAME], r[O.CAREOF] ? 'C/o ' + r[O.CAREOF] : '', 'Mob: +91 ' + r[O.MOBILE],
    r[O.HOUSE], r[O.STREET], r[O.LANDMARK] ? 'Landmark: ' + r[O.LANDMARK] : '', r[O.AREA],
    r[O.CITY] + ', PO: ' + r[O.PO], 'Dist: ' + r[O.DISTRICT] + ', ' + r[O.STATE] + ' - ' + r[O.PIN]
  ].filter(Boolean).join('\n');
}

/* =====================  Razorpay  ===================== */
function rzp_(method, path, payload) {
  const opt = {
    method: method, muteHttpExceptions: true,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(prop_('RAZORPAY_KEY_ID') + ':' + prop_('RAZORPAY_KEY_SECRET')) }
  };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  const r = UrlFetchApp.fetch('https://api.razorpay.com/v1' + path, opt);
  let j = {};
  try { j = JSON.parse(r.getContentText()); } catch (e) {}
  return { code: r.getResponseCode(), json: j };
}

/* =====================  Users / sessions / passwords  ===================== */
function userBySession_(token) {
  const uid = readSession_(token);
  if (!uid) return null;
  const rows = readRows_(sheet_(ss_(), T.USERS, USER_HEADERS, -1));
  for (let i = 0; i < rows.length; i++) if (String(rows[i][1]) === uid) return { row: rows[i], rowNum: i + 2 };
  return null;
}
function publicUser_(r) { return { userId: String(r[1]), name: String(r[2]), email: String(r[3]), phone: String(r[4]), role: String(r[6]) }; }

function makeSession_(userId) {
  const payload = userId + '|' + (Date.now() + CONFIG.SESSION_DAYS * 86400000);
  return payload + '|' + hmac_(payload, sessionSecret_());
}
function readSession_(token) {
  const parts = String(token || '').split('|');
  if (parts.length !== 3) return null;
  if (!safeEq_(hmac_(parts[0] + '|' + parts[1], sessionSecret_()), parts[2])) return null;
  if (Date.now() > Number(parts[1])) return null;
  return parts[0];
}
function sessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SESSION_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SESSION_SECRET', s); }
  return s;
}

function hashPassword_(pw, salt) {
  let h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pw, Utilities.Charset.UTF_8);
  for (let i = 0; i < 299; i++) h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h);
  return toHex_(h);
}
function newPasswordHash_(pw) {
  const salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  return 'v2:' + salt + ':' + hashPassword_(pw, salt);
}
function checkPassword_(pw, stored) {
  stored = String(stored);
  if (stored.indexOf('v2:') === 0) {
    const parts = stored.split(':');
    return parts.length === 3 && safeEq_(hashPassword_(pw, parts[1]), parts[2]);
  }
  return safeEq_(sha256_(pw + CONFIG.TOKEN), stored);
}

/* =====================  Products  ===================== */
function readProducts_(sh) {
  const data = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const id = String(data[i][0] || '').trim();
    if (!id) continue;
    if (String(data[i][10] || 'YES').trim().toUpperCase() !== 'YES') continue;
    const langs = String(data[i][7] || 'English').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    out.push({
      id: id,
      badge: String(data[i][1] || '').trim(),
      title: String(data[i][2] || '').trim(),
      description: String(data[i][3] || '').trim(),
      price: Number(data[i][4]) || 0,
      priceNote: String(data[i][5] || '').trim(),
      stock: Math.max(0, Math.floor(Number(data[i][6]) || 0)),
      languages: langs.length ? langs : ['English'],
      visualType: String(data[i][8] || 'diary-classic').trim(),
      imageUrl: String(data[i][9] || '').trim()
    });
  }
  return out;
}

/* =====================  Generic helpers  ===================== */
function ss_() { return SpreadsheetApp.openById(CONFIG.SHEET_ID); }
function prop_(k) {
  const v = String(PropertiesService.getScriptProperties().getProperty(k) || '').trim();
  return v || String(CONFIG[k] || '').trim();
}

function sheet_(ss, name, headers, sigIdx) {
  let sh = ss.getSheetByName(name);
  if (sh && sigIdx >= 0 && sh.getLastRow() >= 1) {
    const cur = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    if (String(cur[sigIdx] || '') !== headers[sigIdx]) {
      sh.setName(name + '_old_' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyMMdd_HHmm'));
      sh = null;
    }
  }
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#EEF3E8');
    sh.setFrozenRows(1);
  }
  return sh;
}
function readRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
}

function hit_(key, limit, ttlSec) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get(key) || 0) + 1;
  c.put(key, String(n), ttlSec);
  return n <= limit;
}
function reject_(reason, p) {
  try {
    sheet_(ss_(), T.REJECT, ['Timestamp', 'Reason', 'Action', 'Identifier'], -1)
      .appendRow([new Date(), reason, clean_(p.action, 25), cell_(clean_(p.phone || p.loginId || p.email || '', 40))]);
  } catch (e) {}
  return json_({ status: 'error', message: 'Request blocked.' });
}
function mail_(o) {
  try { MailApp.sendEmail({ to: o.to, subject: o.subject, body: o.body, replyTo: o.replyTo || CONFIG.NOTIFY_EMAILS, name: CONFIG.BRAND }); }
  catch (e) { Logger.log('Mail failed: ' + e); }
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function cell_(v) { v = String(v == null ? '' : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function isEmail_(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s)); }
function phoneOf_(v) { return String(v).replace(/\D/g, '').slice(-10); }

function toHex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join(''); }
function sha256_(s) { return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function hmac_(value, key) { return toHex_(Utilities.computeHmacSha256Signature(String(value), String(key))); }
function safeEq_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function err_(message) { return json_({ status: 'error', message: message }); }
function sessionError_() { return json_({ status: 'error', code: 'session', message: 'Your session has expired. Please log in again.' }); }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
