/**
 * Solar Diary™ – ONE backend for the whole website (Code.gs)
 *
 * One Google Sheet, one Apps Script, one web-app URL:
 *   Leads      – enquiries from the contact form on index.html
 *   Products   – live catalogue + stock (you edit this tab)
 *   Users      – registered customers (mobile verified by OTP)
 *   Orders     – every order, with Razorpay payment details
 *   OTP_Logs   – OTP audit trail (OTPs are stored hashed)
 *   Rejected   – blocked / spam requests
 *
 * SECRET KEYS ARE NOT KEPT IN THIS FILE.
 * Add them in: Project Settings (gear icon) → Script properties:
 *   RAZORPAY_KEY_ID      e.g. rzp_test_xxxxxxxxxxxx   (later rzp_live_...)
 *   RAZORPAY_KEY_SECRET  your Razorpay key secret
 *   RENFLAIR_API_KEY     your Renflair SMS API key
 */

const CONFIG = {
  SHEET_ID: '1X-LXi5SQ2wunMHWXXSGg0agKzy9ToxD5fblBpHEaE6o',
  NOTIFY_EMAILS: 'solardiaryofficial@gmail.com',
  TOKEN: 'SD-j39JOwYI3AsUl4jdPqFto-46',   // must match TOKEN in store.js and script.js
  BRAND: 'Solar Diary™',
  SHIPPING_FLAT: 0,          // ₹ shipping per order (0 = free shipping)
  FREE_SHIPPING_ABOVE: 0,    // if > 0, orders at/above this subtotal ship free
  OTP_EXPIRY_MINS: 10,
  SESSION_DAYS: 30
};

const T = {
  PRODUCTS: 'Products', USERS: 'Users', ORDERS: 'Orders',
  LEADS: 'Leads', OTP: 'OTP_Logs', REJECT: 'Rejected'
};

const PRODUCT_HEADERS = [
  'Product ID', 'Badge', 'Title', 'Subtitle / Description',
  'Price (₹)', 'MRP / Note', 'Stock Qty', 'Languages (comma-separated)',
  'Visual Type', 'Image URL (optional)', 'Active (YES/NO)'
];
const USER_HEADERS = ['Registered At', 'User ID', 'Full Name', 'Email', 'Phone', 'Password Hash', 'Role'];
const LEAD_HEADERS = ['Received At', 'Name', 'Phone / Email', 'I am a', 'Pincode', 'District', 'State', 'Language', 'Message', 'Page'];
const OTP_HEADERS = ['Created At', 'Phone', 'OTP Hash', 'Expires At (ms)', 'Status'];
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
  sheet_(ss, T.LEADS, LEAD_HEADERS, -1);
  sheet_(ss, T.ORDERS, ORDER_HEADERS, 17);   // an old-format Orders tab is renamed automatically
  sheet_(ss, T.OTP, OTP_HEADERS, 2);         // an old plain-text OTP tab is renamed automatically
  sheet_(ss, T.REJECT, ['Timestamp', 'Reason', 'Action', 'Identifier'], -1);

  const pSh = ss.getSheetByName(T.PRODUCTS);
  if (pSh.getLastRow() < 2) {
    pSh.appendRow(['SD-2027', 'Bestseller', 'Solar Diary 2027 – Printed Edition',
      'A5 Wire-O diary, 176 pages, 52 weekly planner pages, service log and CO₂ tracker.',
      499, 'per diary, incl. GST', 100, 'English, Hindi, Marathi', 'diary-classic', '', 'YES']);
  }
  sessionSecret_();
  // These calls make Google ask for all permissions now
  MailApp.getRemainingDailyQuota();
  UrlFetchApp.fetch('https://api.razorpay.com', { muteHttpExceptions: true });
  UrlFetchApp.fetch('https://sms.renflair.in', { muteHttpExceptions: true });
  checkSetup();
}

function checkSetup() {
  ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RENFLAIR_API_KEY'].forEach(function (k) {
    Logger.log(k + ': ' + (prop_(k) ? 'OK' : 'MISSING – add it in Project Settings → Script properties'));
  });
  const id = prop_('RAZORPAY_KEY_ID');
  if (id) Logger.log('Razorpay mode: ' + (id.indexOf('rzp_test_') === 0 ? 'TEST (no real money)' : 'LIVE'));
}

/** Run once: checks every 10 minutes for payments that were made but not confirmed in the browser. */
function installReconcileTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'reconcilePendingOrders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('reconcilePendingOrders').timeBased().everyMinutes(10).create();
  Logger.log('Reconcile trigger installed.');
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
      case 'send_otp': return handleSendOtp_(p);
      case 'register_verified': return handleRegister_(p);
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

/* =====================  1. Contact-form enquiries → Leads tab  ===================== */
function handleLead_(p) {
  const name = clean_(p.name, 100);
  const contact = clean_(p.contact, 120);
  const role = clean_(p.role, 60);
  const pincode = clean_(p.pincode, 10).replace(/\D/g, '');
  const district = clean_(p.district, 80);
  const state = clean_(p.state, 80);
  const lang = clean_(p.lang, 40);
  const msg = clean_(p.msg, 1000);
  const page = clean_(p.page, 200);
  const elapsed = Number(p.elapsed) || 0;

  if (elapsed && elapsed < 1500) return reject_('too_fast', p);

  const digits = contact.replace(/\D/g, '');
  const okEmail = isEmail_(contact);
  const okPhone = /^[+\d\s\-()]+$/.test(contact) && digits.length >= 10 && digits.length <= 13;
  if (name.length < 2) return err_('Please add your name.');
  if (!okEmail && !okPhone) return err_('Please add a valid 10-digit phone number or an email address.');
  if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) return err_('Please enter a valid 6-digit pincode, or leave it blank.');
  if (!hit_('lead_' + sha256_(contact.toLowerCase()).slice(0, 16), 3, 3600)) {
    return err_('Too many enquiries from this contact. Please try again later.');
  }

  sheet_(ss_(), T.LEADS, LEAD_HEADERS, -1)
    .appendRow([new Date(), cell_(name), cell_(contact), cell_(role), pincode, cell_(district), cell_(state), cell_(lang), cell_(msg), cell_(page)]);

  mail_({
    to: CONFIG.NOTIFY_EMAILS, replyTo: okEmail ? contact : CONFIG.NOTIFY_EMAILS,
    subject: 'New enquiry – ' + name + ' (' + role + ')',
    body: 'Name: ' + name + '\nContact: ' + contact + '\nI am a: ' + role + '\nPincode: ' + pincode + ' ' + district + ' ' + state +
      '\nLanguage: ' + lang + '\n\nMessage:\n' + msg + '\n\nPage: ' + page
  });
  if (okEmail) {
    mail_({
      to: contact,
      subject: 'We received your enquiry – ' + CONFIG.BRAND,
      body: 'Hi ' + name + ',\n\nThank you for contacting ' + CONFIG.BRAND + '. We have received your enquiry and will get back to you soon.\n\nWarm regards,\n' + CONFIG.BRAND + ' Team\nwww.solardiary.in'
    });
  }
  return json_({ status: 'ok' });
}

/* =====================  2. Send OTP  ===================== */
function handleSendOtp_(p) {
  const phone = clean_(p.phone, 20).replace(/\D/g, '').slice(-10);
  const email = clean_(p.email, 120).toLowerCase();
  if (!/^[6-9][0-9]{9}$/.test(phone)) return err_('Enter a valid 10-digit Indian mobile number.');
  if (email && !isEmail_(email)) return err_('Enter a valid email address.');

  const ss = ss_();
  const users = readRows_(sheet_(ss, T.USERS, USER_HEADERS, -1));
  for (let i = 0; i < users.length; i++) {
    if (phoneOf_(users[i][4]) === phone) return err_('This mobile number is already registered. Please log in.');
    if (email && String(users[i][3]).toLowerCase() === email) return err_('This email is already registered. Please log in.');
  }

  const cache = CacheService.getScriptCache();
  if (cache.get('otp_last_' + phone)) return err_('Please wait 30 seconds before requesting another OTP.');
  if (!hit_('otp_cnt_' + phone, 5, 3600)) return err_('Too many OTP requests. Please try again after an hour.');

  const otp = String(100000 + (parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000));
  const otpSh = sheet_(ss, T.OTP, OTP_HEADERS, 2);
  otpSh.appendRow([new Date(), phone, otpHash_(otp, phone), Date.now() + CONFIG.OTP_EXPIRY_MINS * 60000, 'PENDING']);
  const rowNum = otpSh.getLastRow();

  const sms = sendOtpSms_(phone, otp);
  if (!sms.ok) {
    otpSh.getRange(rowNum, 5).setValue('SMS_FAILED');
    return err_(sms.error);
  }
  cache.put('otp_last_' + phone, '1', 30);
  cache.remove('otp_try_' + phone);
  return json_({ status: 'ok', message: '6-digit OTP sent to +91 ' + phone });
}

/* =====================  3. Verify OTP + create account  ===================== */
function handleRegister_(p) {
  const name = clean_(p.name, 100);
  const email = clean_(p.email, 120).toLowerCase();
  const phone = clean_(p.phone, 20).replace(/\D/g, '').slice(-10);
  const otp = clean_(p.otp, 10).replace(/\D/g, '');
  const password = String(p.password || '');
  const role = clean_(p.role, 60) || 'Rooftop solar owner';

  if (!/^[6-9][0-9]{9}$/.test(phone)) return err_('Enter a valid 10-digit mobile number.');
  if (otp.length !== 6) return err_('Please enter the 6-digit OTP.');
  if (name.length < 2) return err_('Please enter your full name.');
  if (!isEmail_(email)) return err_('Please enter a valid email address.');
  if (password.length < 6 || password.length > 72) return err_('Password must be 6 to 72 characters.');

  const cache = CacheService.getScriptCache();
  const tryKey = 'otp_try_' + phone;
  if (Number(cache.get(tryKey) || 0) >= 5) return err_('Too many wrong attempts. Please request a new OTP.');

  const ss = ss_();
  const otpSh = sheet_(ss, T.OTP, OTP_HEADERS, 2);
  const found = latestOtp_(otpSh, phone);
  if (!found || String(found.row[4]) !== 'PENDING') return err_('No active OTP found. Click Resend OTP.');
  if (Date.now() > Number(found.row[3])) {
    otpSh.getRange(found.rowNum, 5).setValue('EXPIRED');
    return err_('OTP expired. Please request a new OTP.');
  }
  if (!safeEq_(String(found.row[2]), otpHash_(otp, phone))) {
    const n = Number(cache.get(tryKey) || 0) + 1;
    cache.put(tryKey, String(n), 600);
    if (n >= 5) otpSh.getRange(found.rowNum, 5).setValue('LOCKED');
    return err_('Incorrect OTP. Please check your SMS and try again.');
  }

  const uSh = sheet_(ss, T.USERS, USER_HEADERS, -1);
  const users = readRows_(uSh);
  for (let i = 0; i < users.length; i++) {
    if (phoneOf_(users[i][4]) === phone) return err_('This mobile number is already registered. Please log in.');
    if (String(users[i][3]).toLowerCase() === email) return err_('This email is already registered. Please log in.');
  }

  otpSh.getRange(found.rowNum, 5).setValue('VERIFIED');
  const userId = 'USR-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  uSh.appendRow([new Date(), userId, cell_(name), cell_(email), phone, newPasswordHash_(password), cell_(role)]);

  return json_({
    status: 'ok', message: 'Mobile verified & account created!',
    session: makeSession_(userId),
    user: { userId: userId, name: name, email: email, phone: phone, role: role }
  });
}

/* =====================  4. Login / session check  ===================== */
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
      if (String(r[5]).indexOf('v2:') !== 0) sh.getRange(i + 2, 6).setValue(newPasswordHash_(password)); // upgrade old hash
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

/* =====================  5. Create order + Razorpay order  ===================== */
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
  const rz = rzp_('post', '/orders', {
    amount: Math.round(total * 100), currency: 'INR', receipt: orderId,
    notes: { orderId: orderId, userId: u.row[1] }
  });
  if (rz.code !== 200 || !rz.json.id) {
    Logger.log('Razorpay create order failed: ' + rz.code + ' ' + JSON.stringify(rz.json));
    return err_('Could not start the payment. Please try again in a moment.');
  }

  const row = new Array(ORDER_HEADERS.length).fill('');
  row[O.DATE] = new Date(); row[O.ID] = orderId; row[O.USER] = u.row[1];
  row[O.NAME] = cell_(a.name); row[O.CAREOF] = cell_(a.careOf); row[O.MOBILE] = a.mobile; row[O.EMAIL] = cell_(String(u.row[3] || ''));
  row[O.HOUSE] = cell_(a.house); row[O.STREET] = cell_(a.street); row[O.LANDMARK] = cell_(a.landmark);
  row[O.AREA] = cell_(a.area); row[O.CITY] = cell_(a.city); row[O.PO] = cell_(a.po);
  row[O.DISTRICT] = cell_(a.district); row[O.STATE] = cell_(a.state); row[O.PIN] = a.pin;
  row[O.ITEMS] = built.lines.map(function (l) { return l.title + ' (' + l.lang + ') × ' + l.qty + ' = ₹' + (l.price * l.qty); }).join('; ');
  row[O.ITEMS_JSON] = JSON.stringify(built.lines.map(function (l) { return { productId: l.productId, qty: l.qty, lang: l.lang }; }));
  row[O.SUBTOTAL] = sub; row[O.SHIPPING] = ship; row[O.TOTAL] = total;
  row[O.METHOD] = 'Razorpay'; row[O.RZP_ORDER] = rz.json.id; row[O.STATUS] = 'Awaiting Payment';
  sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17).appendRow(row);

  return json_({
    status: 'ok', orderId: orderId, rzpOrderId: rz.json.id, amountPaise: Math.round(total * 100),
    keyId: keyId, subtotal: sub, shipping: ship, total: total,
    prefill: { name: String(u.row[2]), email: String(u.row[3] || ''), contact: a.mobile }
  });
}

/* =====================  6. Verify Razorpay payment  ===================== */
function handleVerifyPayment_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();

  const orderId = clean_(p.orderId, 40);
  const rzpOrderId = clean_(p.razorpay_order_id, 60);
  const payId = clean_(p.razorpay_payment_id, 60);
  const sig = clean_(p.razorpay_signature, 128);
  if (!orderId || !rzpOrderId || !payId || !sig) return err_('Incomplete payment details.');

  const oSh = sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17);
  const found = findOrder_(oSh, orderId);
  if (!found) return err_('Order not found.');
  if (String(found.row[O.USER]) !== String(u.row[1])) return err_('This order does not belong to your account.');
  if (String(found.row[O.RZP_ORDER]) !== rzpOrderId) return err_('Payment does not match this order.');

  const expected = hmac_(rzpOrderId + '|' + payId, prop_('RAZORPAY_KEY_SECRET'));
  if (!safeEq_(expected, sig)) {
    oSh.getRange(found.rowNum, O.NOTES + 1).setValue('Signature mismatch for payment ' + payId);
    return err_('Payment could not be verified. If money was deducted it will be reviewed by our team.');
  }
  finalizeOrder_(oSh, found.rowNum, payId);
  return json_({ status: 'ok', orderId: orderId, total: Number(found.row[O.TOTAL]) });
}

/* =====================  7. My orders  ===================== */
function handleMyOrders_(p) {
  const u = userBySession_(p.session);
  if (!u) return sessionError_();
  const rows = readRows_(sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17));
  const out = [];
  for (let i = rows.length - 1; i >= 0 && out.length < 25; i--) {
    const r = rows[i];
    if (String(r[O.USER]) !== String(u.row[1])) continue;
    const st = String(r[O.STATUS]);
    if (st === 'Awaiting Payment' || st === 'Abandoned') continue;
    out.push({
      orderId: r[O.ID], date: Utilities.formatDate(new Date(r[O.DATE]), 'Asia/Kolkata', 'dd MMM yyyy'),
      items: r[O.ITEMS], total: Number(r[O.TOTAL]), status: st, tracking: String(r[O.TRACKING] || '')
    });
  }
  return json_({ status: 'ok', orders: out });
}

/* =====================  Order helpers  ===================== */
/** Validates the cart against the live Products tab. Prices ALWAYS come from the sheet, never from the browser. */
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

/** Marks an order paid, deducts stock, sends SMS + emails. Safe to call twice (idempotent). */
function finalizeOrder_(oSh, rowNum, paymentId) {
  const row = oSh.getRange(rowNum, 1, 1, ORDER_HEADERS.length).getValues()[0];
  if (String(row[O.STATUS]).indexOf('Paid') === 0) return { already: true };

  let lines = [];
  try { lines = JSON.parse(String(row[O.ITEMS_JSON])); } catch (e) {}
  const need = {};
  lines.forEach(function (l) { need[l.productId] = (need[l.productId] || 0) + Number(l.qty); });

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

  const status = short.length ? 'Paid – STOCK SHORT' : 'Paid';
  oSh.getRange(rowNum, O.RZP_PAY + 1, 1, 3).setValues([[paymentId, status, new Date()]]);
  if (short.length) oSh.getRange(rowNum, O.NOTES + 1).setValue('Stock short: ' + short.join('; ') + ' – restock or refund.');
  SpreadsheetApp.flush();

  notifyPaid_(row, short);
  return { already: false };
}

function notifyPaid_(r, short) {
  const orderId = r[O.ID], total = r[O.TOTAL], items = r[O.ITEMS];
  const label = addressLabel_(r);

  const smsKey = prop_('RENFLAIR_API_KEY');
  if (smsKey) {
    try {
      UrlFetchApp.fetch('https://sms.renflair.in/V3.php?API=' + encodeURIComponent(smsKey) +
        '&PHONE=' + encodeURIComponent(String(r[O.MOBILE])) +
        '&CNAME=' + encodeURIComponent(String(r[O.NAME]).split(' ')[0]) +
        '&OID=' + encodeURIComponent(orderId), { muteHttpExceptions: true });
    } catch (e) { Logger.log('SMS failed: ' + e); }
  }

  mail_({
    to: CONFIG.NOTIFY_EMAILS,
    subject: 'New PAID order ' + orderId + ' – ₹' + total + (short.length ? ' (STOCK SHORT)' : ''),
    body: 'Order ID: ' + orderId + '\nUser ID: ' + r[O.USER] + '\nItems: ' + items + '\nTotal: ₹' + total +
      '\nPayment: Razorpay ' + r[O.RZP_ORDER] + '\n' + (short.length ? '\n!! STOCK SHORT: ' + short.join('; ') + '\n' : '') +
      '\n--- INDIA POST ADDRESS LABEL ---\n' + label
  });
  if (r[O.EMAIL]) {
    mail_({
      to: String(r[O.EMAIL]),
      subject: 'Order confirmed: ' + orderId + ' – ' + CONFIG.BRAND,
      body: 'Hi ' + r[O.NAME] + ',\n\nThank you for ordering from ' + CONFIG.BRAND + '! Your payment was received.\n\nOrder ID: ' + orderId +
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

/**
 * Safety net (runs every 10 min after installReconcileTrigger()):
 * if a customer paid but closed the browser before confirmation, this finds the payment at
 * Razorpay and completes the order. Unpaid orders older than 48 h become "Abandoned".
 */
function reconcilePendingOrders() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    if (!prop_('RAZORPAY_KEY_ID')) return;
    const oSh = sheet_(ss_(), T.ORDERS, ORDER_HEADERS, 17);
    const last = oSh.getLastRow();
    if (last < 2) return;
    const data = oSh.getRange(2, 1, last - 1, ORDER_HEADERS.length).getValues();
    let done = 0;
    for (let i = 0; i < data.length && done < 30; i++) {
      const r = data[i];
      if (String(r[O.STATUS]) !== 'Awaiting Payment') continue;
      const age = Date.now() - new Date(r[O.DATE]).getTime();
      if (age < 3 * 60000) continue;
      done++;
      const rzId = String(r[O.RZP_ORDER]);
      if (rzId) {
        const res = rzp_('get', '/orders/' + encodeURIComponent(rzId) + '/payments');
        const items = (res.json && res.json.items) || [];
        const cap = items.filter(function (x) { return x.status === 'captured'; })[0];
        if (cap) { finalizeOrder_(oSh, i + 2, cap.id); continue; }
      }
      if (age > 48 * 3600000) oSh.getRange(i + 2, O.STATUS + 1).setValue('Abandoned');
    }
  } finally {
    lock.releaseLock();
  }
}

/* =====================  Razorpay / SMS  ===================== */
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

function sendOtpSms_(phone, otp) {
  const key = prop_('RENFLAIR_API_KEY');
  if (!key) return { ok: false, error: 'SMS service is not configured yet. Please contact us.' };
  try {
    const r = UrlFetchApp.fetch('https://sms.renflair.in/V1.php?API=' + encodeURIComponent(key) +
      '&PHONE=' + encodeURIComponent(phone) + '&OTP=' + encodeURIComponent(otp), { muteHttpExceptions: true });
    const body = r.getContentText();
    if (r.getResponseCode() !== 200) { Logger.log('Renflair HTTP ' + r.getResponseCode() + ' ' + body); return { ok: false, error: 'Could not send the SMS. Please try again.' }; }
    try {
      const j = JSON.parse(body);
      if (j.return === false) { Logger.log('Renflair rejected: ' + body); return { ok: false, error: 'Could not send the SMS. Please try again.' }; }
    } catch (e) {}
    return { ok: true };
  } catch (e) {
    Logger.log('Renflair error: ' + e);
    return { ok: false, error: 'Could not send the SMS. Please try again.' };
  }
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
  return safeEq_(sha256_(pw + CONFIG.TOKEN), stored); // old accounts, upgraded on next login
}

function otpHash_(otp, phone) { return sha256_(otp + '|' + phone + '|' + sessionSecret_()); }
function latestOtp_(sh, phone) {
  const last = sh.getLastRow();
  if (last < 2) return null;
  const start = Math.max(2, last - 299);
  const rows = sh.getRange(start, 1, last - start + 1, 5).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (phoneOf_(rows[i][1]) === phone) return { rowNum: start + i, row: rows[i] };
  }
  return null;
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
function prop_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }

/** Finds/creates a tab. sigIdx>=0: if that header differs from expected, the old tab is renamed (data kept) and a fresh one created. */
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
      .appendRow([new Date(), reason, clean_(p.action, 25), cell_(clean_(p.phone || p.loginId || p.contact || '', 40))]);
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
/** Stops spreadsheet formula injection (cells starting with = + - @). */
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