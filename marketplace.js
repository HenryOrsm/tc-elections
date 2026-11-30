(function () {
  'use strict';
  var EL = window.EL, h = EL.h, clear = EL.clear;
  var CFG = window.ELECTION_CONFIG;
  var $ = function (id) { return document.getElementById(id); };
  var configured = CFG.supabaseUrl && CFG.supabaseAnonKey &&
    CFG.supabaseUrl.indexOf('PASTE') === -1 && CFG.supabaseAnonKey.indexOf('PASTE') === -1 && window.supabase;
  var sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

  var SKEY = 'mkt-session';
  function loadSession() { try { return JSON.parse(sessionStorage.getItem(SKEY)); } catch (e) { return null; } }
  function saveSession(v) { try { if (v) sessionStorage.setItem(SKEY, JSON.stringify(v)); else sessionStorage.removeItem(SKEY); } catch (e) {} }
  var session = loadSession();
  var wallet = null, mine = null, listings = [], loadFailed = '';
  var filter = { cat: 'all', q: '', sort: 'new', max: '' };
  var openId = null;

  var CATS = [['all', 'All'], ['plot', 'Plots'], ['building', 'Buildings'], ['apartment', 'Apartments'], ['car', 'Cars'], ['vehicle', 'Vehicles'], ['other', 'Other']];
  var CAT_ONE = { plot: 'Plot', building: 'Building', apartment: 'Apartment', car: 'Car', vehicle: 'Vehicle', other: 'Other' };
  var CAT_ICON = { plot: '▦', building: '⌂', apartment: '▤', car: '⚙', vehicle: '✈', other: '✦' };

  function money(n) { return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' gold'; }
  function status(t, err) { var m = $('status'); m.textContent = t || ''; m.className = 'msg' + (err ? ' err' : ''); }
  function ago(ts) {
    var s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  }
  function photoUrl(p) { return String(CFG.supabaseUrl).replace(/\/$/, '') + '/storage/v1/object/public/marketplace/' + p; }

  function rpc(name, args) {
    return sb.rpc(name, args).then(function (r) {
      if (r.error) return { ok: false, error: 'Something went wrong. Try again in a minute.' };
      if (r.data && typeof r.data.error === 'string') r.data.error = r.data.error.replace(/diamonds?/gi, function (m) { return m[0] === 'D' ? 'Gold' : 'gold'; });
      return r.data || { ok: false, error: 'No answer from the server.' };
    }, function () { return { ok: false, error: 'Could not reach the server.' }; });
  }
  var P = function () { return { p_user: session.user, p_pin: session.pin }; };
  function withArgs(extra) { var a = P(); Object.keys(extra).forEach(function (k) { a[k] = extra[k]; }); return a; }

  /* ---------- data ---------- */
  function loadWallet() {
    if (!session) { wallet = null; mine = null; return Promise.resolve(); }
    return Promise.all([rpc('market_login', P()), rpc('mp_me', P())]).then(function (r) {
      if (!r[0].ok) { wallet = null; mine = null; session = null; saveSession(null); return; }
      wallet = { name: r[0].name, balance: Number(r[0].balance) };
      mine = r[1].ok ? r[1] : null;
    });
  }
  function loadListings() {
    return sb.from('mp_listings_view').select('*').order('created_at', { ascending: false }).limit(300).then(function (r) {
      loadFailed = r.error ? (r.error.message || 'unknown error') : '';
      listings = r.error ? [] : r.data;
    }, function () { loadFailed = 'network error'; listings = []; });
  }
  function reload() { return Promise.all([loadWallet(), loadListings()]).then(render); }

  /* ---------- wallet ---------- */
  function renderWallet() {
    var box = $('wallet'); clear(box);
    if (wallet) {
      box.appendChild(h('p', { style: 'margin:0 0 10px' }, 'Signed in as ', h('b', { text: wallet.name }), '. Balance: ', h('b', { text: money(wallet.balance) })));
      box.appendChild(h('button', { 'class': 'btn small ghost', type: 'button', text: 'Log out', onclick: function () { session = null; wallet = null; mine = null; saveSession(null); render(); } }));
      return;
    }
    var u = h('input', { type: 'text', placeholder: 'Minecraft username', autocomplete: 'username', maxlength: 32 });
    var p = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'PIN', maxlength: 8, autocomplete: 'off' });
    var m = h('div', { 'class': 'msg' });
    function go() {
      m.textContent = 'Logging in...'; m.className = 'msg';
      session = { user: u.value.trim(), pin: p.value.trim() };
      rpc('market_login', P()).then(function (r) {
        if (!r.ok) { session = null; m.textContent = r.error || 'Could not log in.'; m.className = 'msg err'; return; }
        saveSession(session); reload();
      });
    }
    p.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    box.appendChild(h('div', { 'class': 'field' }, u)); box.appendChild(h('div', { 'class': 'field' }, p));
    box.appendChild(h('button', { 'class': 'btn small', type: 'button', text: 'Log in', onclick: go })); box.appendChild(m);
    box.appendChild(h('p', { 'class': 'hint' }, 'Same login as the Markets page. No wallet yet? ', h('a', { href: 'markets.html', text: 'Make one there first.' })));
  }

  /* ---------- selling form (built once so typing is never wiped) ---------- */
  var sellBox, sellForm, photos = []; // photos: {blob, url}
  function compress(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1280, w = img.naturalWidth, hh = img.naturalHeight, k = Math.min(1, max / Math.max(w, hh));
        var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(hh * k));
        var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var q = 0.82;
        (function attempt() {
          cv.toBlob(function (b) {
            if (!b) return reject(new Error('bad image'));
            if (b.size > 1400000 && q > 0.4) { q -= 0.15; return attempt(); }
            if (b.size > 1450000) return reject(new Error('too big'));
            resolve(b);
          }, 'image/jpeg', q);
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }
  function rid(n) { var s = '', a = 'abcdefghijklmnopqrstuvwxyz0123456789'; for (var i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
  function uploadAll(blobs) {
    var folder = rid(14), out = [];
    return blobs.reduce(function (chain, b) {
      return chain.then(function () {
        var path = folder + '/' + rid(8) + '-' + rid(8) + '-' + rid(8) + '.jpg';
        return sb.storage.from('marketplace').upload(path, b, { contentType: 'image/jpeg', upsert: false }).then(function (r) {
          if (r.error) throw new Error(r.error.message || 'upload failed');
          out.push(path);
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function buildSell() {
    sellBox = $('sell');
    var cat = h('select', { 'aria-label': 'Category' });
    cat.appendChild(h('option', { value: '', text: 'Category...' }));
    Object.keys(CAT_ONE).forEach(function (k) { cat.appendChild(h('option', { value: k, text: CAT_ONE[k] })); });
    var title = h('input', { type: 'text', placeholder: 'Title (e.g. 2-bed apartment in Aljanna)', maxlength: 80, 'aria-label': 'Title' });
    var price = h('input', { type: 'number', min: '0.01', step: 'any', placeholder: 'Price in gold', 'aria-label': 'Price' });
    var loc = h('input', { type: 'text', placeholder: 'Where is it? (town, coords, warp)', maxlength: 80, 'aria-label': 'Location' });
    var desc = h('textarea', { rows: 3, placeholder: 'Describe it: size, rooms, what is included...', maxlength: 1000, 'aria-label': 'Description' });
    var file = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
    var thumbs = h('div', { 'class': 'mp-thumbs' });
    var msg = h('div', { 'class': 'msg' });
    var btn = h('button', { 'class': 'btn', type: 'button', text: 'List it' });
    function drawThumbs() {
      clear(thumbs);
      photos.forEach(function (p, i) {
        thumbs.appendChild(h('div', { 'class': 'mp-thumb' }, h('img', { src: p.url, alt: 'Photo ' + (i + 1) }),
          h('button', { type: 'button', 'aria-label': 'Remove photo', text: '×', onclick: function () { URL.revokeObjectURL(p.url); photos.splice(i, 1); drawThumbs(); } })));
      });
      if (photos.length < 4) thumbs.appendChild(h('button', { 'class': 'mp-add', type: 'button', onclick: function () { file.click(); } }, '+ Photo'));
    }
    file.addEventListener('change', function () {
      var files = Array.prototype.slice.call(file.files || []); file.value = '';
      var room = 4 - photos.length; files = files.slice(0, room);
      msg.textContent = files.length ? 'Preparing photos...' : ''; msg.className = 'msg';
      files.reduce(function (c, f) {
        return c.then(function () { return compress(f).then(function (b) { photos.push({ blob: b, url: URL.createObjectURL(b) }); }, function () { msg.textContent = 'One of those files is not a usable image.'; msg.className = 'msg err'; }); });
      }, Promise.resolve()).then(function () { if (msg.className === 'msg') msg.textContent = ''; drawThumbs(); });
    });
    btn.onclick = function () {
      if (!session) { msg.textContent = 'Log in first.'; msg.className = 'msg err'; return; }
      if (!cat.value) { msg.textContent = 'Pick a category.'; msg.className = 'msg err'; return; }
      btn.disabled = true; msg.textContent = photos.length ? 'Uploading photos...' : 'Listing...'; msg.className = 'msg';
      uploadAll(photos.map(function (p) { return p.blob; })).then(function (paths) {
        return rpc('mp_create', withArgs({ p_category: cat.value, p_title: title.value, p_desc: desc.value, p_price: Number(price.value), p_location: loc.value, p_photos: paths }));
      }, function (e) { return { ok: false, error: 'Photo upload failed (' + (e && e.message ? e.message : 'error') + '). Did you run the marketplace SQL?' }; }).then(function (r) {
        btn.disabled = false;
        if (!r.ok) { msg.textContent = r.error || 'That did not work.'; msg.className = 'msg err'; return; }
        title.value = ''; price.value = ''; loc.value = ''; desc.value = ''; cat.value = '';
        photos.forEach(function (p) { URL.revokeObjectURL(p.url); }); photos = []; drawThumbs();
        msg.textContent = ''; status('Listed! It is live now.'); reload();
      });
    };
    sellForm = h('div', null,
      h('div', { 'class': 'field' }, cat), h('div', { 'class': 'field' }, title), h('div', { 'class': 'field' }, price),
      h('div', { 'class': 'field' }, loc), h('div', { 'class': 'field' }, desc),
      h('div', { 'class': 'field' }, h('label', { text: 'Photos (up to 4)' }), thumbs, file),
      btn, msg,
      h('p', { 'class': 'hint', id: 'sell-hint' }));
    drawThumbs();
  }
  function renderSell() {
    clear(sellBox);
    if (!wallet) { sellBox.appendChild(h('p', { 'class': 'muted', text: 'Log in to list something.' })); return; }
    sellBox.appendChild(sellForm);
    var fee = mine && Number(mine.fee_pct) > 0 ? ' A ' + mine.fee_pct + '% fee comes off the sale price.' : ' No fee.';
    $('sell-hint').textContent = 'Photos are shrunk before upload.' + fee;
  }

  /* ---------- browse ---------- */
  function renderTop() {
    var live = listings.filter(function (l) { return l.status === 'active'; });
    $('st-n').textContent = live.length;
    $('st-min').textContent = live.length ? money(Math.min.apply(null, live.map(function (l) { return Number(l.price); }))) : '-';
    $('st-bal').textContent = wallet ? money(wallet.balance) : '-';
  }
  function renderFilters() {
    var box = $('filters');
    if (box.getAttribute('data-built')) { markCats(); return; }
    box.setAttribute('data-built', '1');
    var cats = h('div', { 'class': 'mp-cats', id: 'mp-cats' });
    CATS.forEach(function (c) {
      cats.appendChild(h('button', { type: 'button', 'data-cat': c[0], text: c[1], onclick: function () { filter.cat = c[0]; markCats(); renderGrid(); } }));
    });
    var q = h('input', { type: 'search', placeholder: 'Search listings', 'aria-label': 'Search', style: 'flex:1;min-width:160px' });
    q.addEventListener('input', function () { filter.q = q.value.trim().toLowerCase(); renderGrid(); });
    var max = h('input', { type: 'number', min: '0', placeholder: 'Max price', 'aria-label': 'Max price', style: 'width:110px' });
    max.addEventListener('input', function () { filter.max = max.value; renderGrid(); });
    var sort = h('select', { 'aria-label': 'Sort' },
      h('option', { value: 'new', text: 'Newest' }), h('option', { value: 'low', text: 'Price: low to high' }), h('option', { value: 'high', text: 'Price: high to low' }));
    sort.addEventListener('change', function () { filter.sort = sort.value; renderGrid(); });
    box.appendChild(cats);
    box.appendChild(h('div', { 'class': 'mp-bar' }, q, max, sort));
    markCats();
  }
  function markCats() {
    var btns = document.querySelectorAll('#mp-cats button');
    for (var i = 0; i < btns.length; i++) btns[i].className = btns[i].getAttribute('data-cat') === filter.cat ? 'on' : '';
  }
  function cardEl(l) {
    var ph = h('div', { 'class': 'mp-ph' });
    if (l.photos && l.photos.length) ph.appendChild(h('img', { src: photoUrl(l.photos[0]), alt: l.title, loading: 'lazy' }));
    else ph.appendChild(h('span', { 'class': 'mp-ico', text: CAT_ICON[l.category] || '✦' }));
    if (l.photos && l.photos.length > 1) ph.appendChild(h('span', { 'class': 'mp-count', text: l.photos.length + ' photos' }));
    if (l.status !== 'active') ph.appendChild(h('span', { 'class': 'mp-flag ' + l.status, text: l.status === 'sold' ? 'SOLD' : 'PENDING' }));
    return h('button', { 'class': 'mp-card', type: 'button', onclick: function () { openListing(l.id); } }, ph,
      h('div', { 'class': 'mp-info' }, h('div', { 'class': 'mp-price', text: money(l.price) }), h('div', { 'class': 'mp-title', text: l.title }),
        h('div', { 'class': 'mp-sub', text: (l.location ? l.location + ' · ' : '') + ago(l.created_at) })));
  }
  function renderGrid() {
    var box = $('grid'); clear(box);
    if (loadFailed) { box.appendChild(h('p', { 'class': 'msg err', text: 'Could not load listings (' + loadFailed + '). Has the marketplace SQL been run?' })); return; }
    var rows = listings.filter(function (l) {
      if (filter.cat !== 'all' && l.category !== filter.cat) return false;
      if (filter.max !== '' && Number(l.price) > Number(filter.max)) return false;
      if (filter.q && (l.title + ' ' + l.description + ' ' + l.location + ' ' + l.seller_name).toLowerCase().indexOf(filter.q) === -1) return false;
      return true;
    });
    rows.sort(function (a, b) {
      var sa = a.status === 'active' ? 0 : 1, sb2 = b.status === 'active' ? 0 : 1;
      if (sa !== sb2) return sa - sb2;
      if (filter.sort === 'low') return a.price - b.price;
      if (filter.sort === 'high') return b.price - a.price;
      return new Date(b.created_at) - new Date(a.created_at);
    });
    if (!rows.length) { box.appendChild(h('p', { 'class': 'muted', text: listings.length ? 'Nothing matches that.' : 'No listings yet. Be the first to sell something.' })); return; }
    rows.forEach(function (l) { box.appendChild(cardEl(l)); });
  }

  /* ---------- listing popup ---------- */
  function closeOverlay() { openId = null; $('overlay').hidden = true; clear($('overlay')); document.body.style.overflow = ''; }
  function openListing(id) { openId = id; drawOverlay(); }
  function drawOverlay() {
    var ov = $('overlay');
    var l = listings.filter(function (x) { return x.id === openId; })[0];
    if (!l) { closeOverlay(); return; }
    clear(ov); ov.hidden = false; document.body.style.overflow = 'hidden';
    var big = h('div', { 'class': 'mp-big' });
    var strip = h('div', { 'class': 'mp-strip' });
    function show(i) {
      clear(big); big.appendChild(h('img', { src: photoUrl(l.photos[i]), alt: l.title + ' photo ' + (i + 1) }));
      var t = strip.querySelectorAll('button'); for (var k = 0; k < t.length; k++) t[k].className = k === i ? 'on' : '';
    }
    if (l.photos && l.photos.length) {
      l.photos.forEach(function (p, i) { if (l.photos.length > 1) strip.appendChild(h('button', { type: 'button', onclick: function () { show(i); } }, h('img', { src: photoUrl(p), alt: '' }))); });
      show(0);
    } else big.appendChild(h('div', { 'class': 'mp-ph' }, h('span', { 'class': 'mp-ico', text: CAT_ICON[l.category] || '✦' })));
    var buyMsg = h('div', { 'class': 'msg' });
    var own = wallet && wallet.name && l.seller_name && l.seller_name.toLowerCase() === wallet.name.toLowerCase();
    var action;
    if (l.status !== 'active') action = h('p', { 'class': 'muted', text: l.status === 'sold' ? 'This one has sold.' : 'Someone already bought this. If the deal falls through it may come back.' });
    else if (own) action = h('p', { 'class': 'muted', text: 'This is your listing. Manage it under Your deals.' });
    else if (!wallet) action = h('p', { 'class': 'muted', text: 'Log in (top of the page) to buy this.' });
    else action = h('button', { 'class': 'btn', type: 'button', text: 'Buy for ' + money(l.price), onclick: function () {
      if (!confirm('Pay ' + money(l.price) + ' for "' + l.title + '"?\n\nThe gold is held until you confirm you got it.')) return;
      buyMsg.textContent = 'Buying...'; buyMsg.className = 'msg';
      rpc('mp_buy', withArgs({ p_id: l.id, p_price: Number(l.price) })).then(function (r) {
        if (!r.ok) { buyMsg.textContent = r.error || 'That did not work.'; buyMsg.className = 'msg err'; return; }
        closeOverlay(); status('Bought! Message ' + l.seller_name + ' in-game to get your item, then confirm under Your deals.'); reload();
      });
    } });
    ov.appendChild(h('div', { 'class': 'mp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': l.title },
      h('button', { 'class': 'mp-x', type: 'button', 'aria-label': 'Close', text: '×', onclick: closeOverlay }),
      big, strip,
      h('div', { 'class': 'mp-det' },
        h('div', { 'class': 'mp-price', style: 'font-size:28px', text: money(l.price) }),
        h('h3', { text: l.title }),
        h('p', { 'class': 'mp-sub', text: CAT_ONE[l.category] + (l.location ? ' · ' + l.location : '') + ' · listed ' + ago(l.created_at) }),
        l.description ? h('p', { style: 'white-space:pre-wrap;margin:12px 0', text: l.description }) : null,
        h('p', { 'class': 'mp-sub' }, 'Seller: ', h('b', { text: l.seller_name }), '. Sort out the handover with them in-game.'),
        action, buyMsg)));
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openId) closeOverlay(); });
  $('overlay').addEventListener('click', function (e) { if (e.target === $('overlay')) closeOverlay(); });

  /* ---------- your deals ---------- */
  var LABEL = {
    active: 'For sale', pending: 'Paid, waiting for delivery', delivered: 'Marked delivered', disputed: 'In dispute (an admin will decide)', sold: 'Sold'
  };
  function act(name, extra, okText, ask) {
    if (ask && !confirm(ask)) return;
    status('Working...');
    rpc(name, withArgs(extra)).then(function (r) {
      if (r.ok) { status(okText); reload(); } else status(r.error || 'That did not work.', true);
    });
  }
  function dealRow(l, mode) {
    var buyer = mode === 'buy';
    var st = l.status;
    var label = buyer ? ({ pending: 'Paid, waiting for the seller', delivered: 'Seller says it is delivered', disputed: LABEL.disputed, sold: 'Done' })[st] : LABEL[st];
    var btns = h('div', { 'class': 'acts' });
    function b(text, fn, cls) { btns.appendChild(h('button', { 'class': 'btn small' + (cls ? ' ' + cls : ''), type: 'button', text: text, onclick: fn })); }
    var id = l.id;
    if (buyer) {
      if (st === 'pending' || st === 'delivered') b('I got it, release the gold', function () { act('mp_confirm', { p_id: id }, 'Confirmed. The seller has been paid.', 'Confirm you received "' + l.title + '"? The seller gets the gold.'); });
      if (st === 'pending') b('Cancel (if it is late)', function () { act('mp_cancel', { p_id: id }, 'Cancelled. Your gold is back.', 'Cancel and take your gold back?'); }, 'ghost');
      if (st === 'pending' || st === 'delivered') b('Open a dispute', function () { act('mp_dispute', { p_id: id }, 'Dispute opened. An admin will look at it.', 'Open a dispute? An admin will decide who gets the gold.'); }, 'ghost');
    } else {
      if (st === 'active') {
        b('Change price', function () {
          var v = prompt('New price in gold for "' + l.title + '":', l.price); if (v === null) return;
          act('mp_edit', { p_id: id, p_title: l.title, p_desc: l.description || '', p_price: Number(v), p_location: l.location || '' }, 'Price updated.');
        }, 'ghost');
        b('Remove', function () { act('mp_remove', { p_id: id }, 'Listing removed.', 'Remove "' + l.title + '"?'); }, 'ghost');
      }
      if (st === 'pending') b('Mark delivered', function () { act('mp_deliver', { p_id: id }, 'Marked as delivered. Waiting for the buyer to confirm.'); });
      if (st === 'delivered') b('Claim payment', function () { act('mp_claim', { p_id: id }, 'Paid out.'); });
      if (st === 'pending' || st === 'delivered') {
        b('Cancel sale (refund)', function () { act('mp_cancel', { p_id: id }, 'Sale cancelled. The buyer got their gold back.', 'Cancel this sale and refund the buyer?'); }, 'ghost');
        b('Open a dispute', function () { act('mp_dispute', { p_id: id }, 'Dispute opened. An admin will look at it.', 'Open a dispute?'); }, 'ghost');
      }
    }
    var th = h('div', { 'class': 'mp-mini' });
    if (l.photos && l.photos.length) th.appendChild(h('img', { src: photoUrl(l.photos[0]), alt: '' }));
    else th.appendChild(h('span', { text: CAT_ICON[l.category] || '✦' }));
    return h('div', { 'class': 'mp-deal' }, th,
      h('div', { style: 'flex:1;min-width:0' },
        h('div', { 'class': 'mp-title', text: l.title }),
        h('div', { 'class': 'mp-sub', text: money(l.price) + (l.other ? (buyer ? ' · seller ' : ' · buyer ') + l.other : '') + ' · ' + label }),
        btns));
  }
  function renderMine() {
    var sec = $('mine'), box = $('mine-body');
    if (!wallet || !mine) { sec.hidden = true; return; }
    var sel = mine.selling || [], buy = mine.buying || [];
    if (!sel.length && !buy.length) { sec.hidden = true; return; }
    sec.hidden = false; clear(box);
    var hrs = mine.timeout_hours;
    if (buy.length) {
      box.appendChild(h('h3', { text: 'Buying', style: 'margin:8px 0' }));
      buy.forEach(function (l) { box.appendChild(dealRow(l, 'buy')); });
      box.appendChild(h('p', { 'class': 'hint', text: 'You can cancel for a refund if the seller has not delivered after ' + hrs + ' hours.' }));
    }
    if (sel.length) {
      box.appendChild(h('h3', { text: 'Selling', style: 'margin:14px 0 8px' }));
      sel.forEach(function (l) { box.appendChild(dealRow(l, 'sell')); });
      box.appendChild(h('p', { 'class': 'hint', text: 'Once you mark it delivered, you can claim the gold yourself if the buyer has not confirmed after ' + hrs + ' hours.' }));
    }
  }

  function render() { renderTop(); renderWallet(); renderSell(); renderMine(); renderFilters(); renderGrid(); if (openId) drawOverlay(); }

  if (!sb) {
    $('demo-banner').hidden = false;
    $('wallet').appendChild(h('p', { 'class': 'muted', text: 'Needs the live database.' }));
    return;
  }
  buildSell();
  $('refresh').onclick = function () { status(''); reload(); };
  reload().catch(function (e) { if (window.console) console.error(e); var el = $('load-error'); el.hidden = false; el.textContent = 'The marketplace could not load. Try Refresh.'; });
  setInterval(function () { var a = document.activeElement; if (openId || (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'))) return; reload(); }, 45000);
})();
