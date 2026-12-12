(() => {
  'use strict';

  const CART_KEY = 'crustycrumb_cart';
  const ORDERS_KEY = 'crustycrumb_orders';
  const INQUIRIES_KEY = 'crustycrumb_inquiries';
  const SUBSCRIBERS_KEY = 'crustycrumb_subscribers';
  const API = 'api/'; // Flask/MySQL backend (see README "Backend (Flask)")
  const $ = (id) => document.getElementById(id);
  const fmtKES = (n) => 'KES ' + Number(n).toLocaleString('en-KE');

  function postJSON(url, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    }).then(r => r.json()).finally(() => clearTimeout(timer));
  }
  function on(id, ev, fn) {
    const el = $(id);
    if (el) el.addEventListener(ev, fn);
  }

  const state = {
    cart: loadCart(),
    filter: 'all',
    search: '',
    menu: [],
    deliveryFee: 300 // outside-Nairobi fee, refreshed from the API
  };

  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isValidItem) : [];
    } catch (_) { return []; }
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (_) { /* storage full or blocked */ }
  }
  function isValidItem(i) {
    return i && typeof i.id === 'string' && typeof i.name === 'string' && Number.isFinite(Number(i.price)) && Number(i.qty) > 0;
  }
  function cartCount() { return state.cart.reduce((s, i) => s + i.qty, 0); }
  function cartTotal() { return state.cart.reduce((s, i) => s + (Number(i.price) * i.qty), 0); }

  function addToCart(item) {
    const existing = state.cart.find(i => i.id === item.id);
    if (existing) existing.qty += 1;
    else state.cart.push({ id: item.id, name: item.name, price: Number(item.price), qty: 1 });
    saveCart();
    renderCart();
    showToast(item.name + ' added to cart — tap to view cart');
  }
  function setQty(id, delta) {
    const item = state.cart.find(i => i.id === id);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) state.cart = state.cart.filter(i => i.id !== id);
    saveCart();
    renderCart();
  }
  function removeItem(id) {
    state.cart = state.cart.filter(i => i.id !== id);
    saveCart();
    renderCart();
  }
  function clearCart() {
    state.cart = [];
    saveCart();
    renderCart();
  }

  function renderCart() {
    $('cartCount').textContent = String(cartCount());
    $('cartTotal').textContent = fmtKES(cartTotal());
    renderCartBar();
    // badge pulse so adding is noticeable
    const badge = $('cartCount');
    badge.classList.remove('bump');
    void badge.offsetWidth;
    if (cartCount() > 0) badge.classList.add('bump');
    const wrap = $('cartItems');
    const empty = $('cartEmpty');
    // remove rendered items (keep empty node)
    wrap.querySelectorAll('.cart-item').forEach(n => n.remove());
    if (state.cart.length === 0) {
      empty.style.display = 'block';
    } else {
      empty.style.display = 'none';
      state.cart.forEach(item => {
        const row = document.createElement('div');
        row.className = 'cart-item';
        row.innerHTML = `
          <div class="cart-item-info">
            <p class="cart-item-name"></p>
            <p class="cart-item-price"></p>
          </div>
          <div class="cart-item-controls">
            <button class="qty-btn" data-action="dec" aria-label="Decrease quantity">−</button>
            <span class="cart-qty"></span>
            <button class="qty-btn" data-action="inc" aria-label="Increase quantity">+</button>
            <button class="cart-remove" data-action="remove">Remove</button>
          </div>`;
        row.querySelector('.cart-item-name').textContent = item.name;
        row.querySelector('.cart-item-price').textContent = fmtKES(item.price);
        row.querySelector('.cart-qty').textContent = String(item.qty);
        row.querySelector('[data-action="dec"]').addEventListener('click', () => setQty(item.id, -1));
        row.querySelector('[data-action="inc"]').addEventListener('click', () => setQty(item.id, 1));
        row.querySelector('[data-action="remove"]').addEventListener('click', () => removeItem(item.id));
        wrap.appendChild(row);
      });
    }
    renderCheckoutSummary();
  }

  function renderCheckoutSummary() {
    const box = $('checkoutSummary');
    box.innerHTML = '';
    if (state.cart.length === 0) {
      box.innerHTML = '<p style="color:#7a6d66;font-size:14px;margin:0;">Your cart is empty.</p>';
    } else {
      state.cart.forEach(item => {
        const line = document.createElement('div');
        line.className = 'summary-item';
        const left = document.createElement('span');
        left.textContent = item.name + ' × ' + item.qty;
        const right = document.createElement('span');
        right.textContent = fmtKES(item.price * item.qty);
        line.append(left, right);
        box.appendChild(line);
      });
    }
    const fee = deliveryFee();
    const feeRow = $('feeRow');
    if (feeRow) {
      feeRow.style.display = fee > 0 ? 'flex' : 'none';
      const feeLabel = $('checkoutFee');
      if (feeLabel) feeLabel.textContent = fee > 0 ? fmtKES(fee) : 'Free';
    }
    $('checkoutTotal').textContent = fmtKES(cartTotal() + fee);
  }

  // Cart drawer
  function openCart() {
    $('cartOverlay').classList.add('open');
    $('cartOverlay').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeCart() {
    $('cartOverlay').classList.remove('open');
    $('cartOverlay').setAttribute('aria-hidden', 'true');
    if (!$('checkoutOverlay').classList.contains('open') && !$('successOverlay').classList.contains('open')) document.body.style.overflow = '';
  }

  // Modals
  function openModal(el) { el.classList.add('open'); el.setAttribute('aria-hidden','false'); document.body.style.overflow = 'hidden'; }
  function closeModal(el) { el.classList.remove('open'); el.setAttribute('aria-hidden','true'); if (!$('cartOverlay').classList.contains('open') && !document.querySelector('.modal-overlay.open')) document.body.style.overflow = ''; }

  // Toast
  let toastTimer = null;
  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  // ---- sticky mobile cart bar ----
  function renderCartBar() {
    const bar = $('cartBar');
    if (!bar) return;
    const n = cartCount();
    bar.classList.toggle('show', n > 0);
    bar.setAttribute('aria-hidden', n > 0 ? 'false' : 'true');
    if (n > 0) {
      $('cartBarCount').textContent = n + (n === 1 ? ' item' : ' items');
      $('cartBarTotal').textContent = fmtKES(cartTotal());
    }
  }
  document.addEventListener('click', function (e) {
    const view = e.target && e.target.closest ? e.target.closest('#cartBarView') : null;
    if (view) { openCart(); return; }
    const checkout = e.target && e.target.closest ? e.target.closest('#cartBarCheckout') : null;
    if (checkout) { openCheckout(); return; }
    const toast = e.target && e.target.closest ? e.target.closest('#toast.show') : null;
    if (toast && cartCount() > 0) { openCart(); toast.classList.remove('show'); }
  });

  // Filters + search
  function applyFilters() {
    const q = state.search.trim().toLowerCase();
    let shown = 0;
    const cards = document.querySelectorAll('.product-card');
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.filter === state.filter);
    });
    cards.forEach(card => {
      const cat = card.dataset.category;
      const text = card.textContent.toLowerCase();
      const matchFilter = state.filter === 'all' || cat === state.filter;
      const matchSearch = !q || text.includes(q);
      const show = matchFilter && matchSearch;
      card.classList.toggle('hide', !show);
      if (show) shown += 1;
    });
    const count = $('menuCount');
    if (count) count.textContent = shown + ' item' + (shown === 1 ? '' : 's');
    const empty = $('menuEmpty');
    if (empty) empty.style.display = shown === 0 ? 'block' : 'none';
  }
  function applyFilter(filter) {
    state.filter = filter;
    applyFilters();
  }

  // Menu loaded from MySQL via the PHP API (the static markup in index.html
  // stays as the offline fallback)
  const CATEGORY_LABEL = { bread:'Bread', pastry:'Pastry', cake:'Cake', cookies:'Cookies' };
  const CATEGORY_KEYWORD = { bread:'bread', pastry:'pastry', cake:'cake', cookies:'cookies' };
  function loadMenu() {
    fetch(API + 'products')
      .then(r => r.json())
      .then(function(res){
        if (!res || !res.ok || !Array.isArray(res.data) || !res.data.length) return;
        state.menu = res.data;
        renderMenu(res.data);
      })
      .catch(function(){ /* keep the static menu */ });
  }
  function renderMenu(products) {
    const grid = $('productsGrid');
    if (!grid) return;
    grid.innerHTML = '';
    products.forEach(p => grid.appendChild(menuCard(p)));
    if (window.CrustyCrumbImages) window.CrustyCrumbImages.refresh(grid);
    wireAddToCart();
    applyFilters();
  }
  function menuCard(p) {
    const card = document.createElement('article');
    card.className = 'product-card';
    card.dataset.category = p.category;
    const media = document.createElement('div');
    media.className = 'product-media';
    const illust = document.createElement('div');
    illust.className = 'product-illust';
    illust.setAttribute('aria-hidden', 'true');
    // Real photo loaded from the internet by images.js (see also products.image)
    illust.setAttribute('data-photo', p.image || CATEGORY_KEYWORD[p.category] || 'bakery');
    illust.setAttribute('data-label', p.name);
    media.appendChild(illust);
    if (p.badge) {
      const badge = document.createElement('span');
      badge.className = 'product-badge';
      badge.textContent = p.badge;
      media.appendChild(badge);
    }
    const body = document.createElement('div');
    body.className = 'product-body';
    const cat = document.createElement('p');
    cat.className = 'product-cat';
    cat.textContent = CATEGORY_LABEL[p.category] || p.category;
    const name = document.createElement('h3');
    name.className = 'product-name';
    name.textContent = p.name;
    const desc = document.createElement('p');
    desc.className = 'product-desc';
    desc.textContent = p.description || '';
    const foot = document.createElement('div');
    foot.className = 'product-foot';
    const price = document.createElement('span');
    price.className = 'product-price';
    price.textContent = fmtKES(p.price);
    const actions = document.createElement('div');
    actions.className = 'product-actions';
    const btn = document.createElement('button');
    btn.className = 'btn btn-small btn-primary add-to-cart';
    btn.dataset.id = p.sku;
    btn.dataset.name = p.name;
    btn.dataset.price = String(p.price);
    btn.textContent = 'Add to cart';
    const buy = document.createElement('button');
    buy.className = 'btn btn-small btn-buy buy-now';
    buy.dataset.id = p.sku;
    buy.dataset.name = p.name;
    buy.dataset.price = String(p.price);
    buy.textContent = 'Buy now';
    actions.append(btn, buy);
    foot.append(price, actions);
    body.append(cat, name, desc, foot);
    card.append(media, body);
    return card;
  }
  function wireAddToCart() {
    document.querySelectorAll('.add-to-cart').forEach(btn => {
      btn.addEventListener('click', () => addToCart({ id: btn.dataset.id, name: btn.dataset.name, price: Number(btn.dataset.price) }));
    });
    document.querySelectorAll('.buy-now').forEach(btn => {
      btn.addEventListener('click', () => {
        addToCart({ id: btn.dataset.id, name: btn.dataset.name, price: Number(btn.dataset.price) });
        openCheckout();
      });
    });
  }

  // Checkout
  function openCheckout() {
    if (state.cart.length === 0) { showToast('Your cart is empty. Add some treats first!'); openCart(); return; }
    renderCheckoutSummary();
    closeCart();
    $('checkoutFeedback').textContent = '';
    $('checkoutFeedback').className = 'form-feedback';
    openModal($('checkoutOverlay'));
  }
  function getOrderType() {
    const checked = document.querySelector('input[name="orderType"]:checked');
    return checked ? checked.value : 'Pickup';
  }
  function syncAddressField() {
    const isDelivery = getOrderType() === 'Delivery';
    $('addressField').style.display = isDelivery ? 'flex' : 'none';
    $('orderAddress').required = isDelivery;
    const zone = $('zoneField');
    if (zone) zone.style.display = isDelivery ? 'flex' : 'none';
    renderCheckoutSummary();
  }
  function getDeliveryZone() {
    const sel = $('orderZone');
    return (sel && sel.value === 'outside') ? 'outside' : 'nairobi';
  }
  function deliveryFee() {
    return (getOrderType() === 'Delivery' && getDeliveryZone() === 'outside') ? state.deliveryFee : 0;
  }
  function loadConfig() {
    fetch(API + 'config').then(r => r.json()).then(function(res){
      if (res && res.ok && res.data && Number.isFinite(Number(res.data.delivery_fee_outside))) {
        state.deliveryFee = Number(res.data.delivery_fee_outside);
        const opt = $('orderZoneOutside');
        if (opt) opt.textContent = 'Outside Nairobi — KES ' + state.deliveryFee.toLocaleString('en-KE');
        renderCheckoutSummary();
      }
    }).catch(function(){ /* keep the default fee */ });
  }
  function placeOrder(e) {
    e.preventDefault();
    const fb = $('checkoutFeedback');
    fb.className = 'form-feedback';
    fb.textContent = '';
    const name = $('orderName').value.trim();
    const phone = $('orderPhone').value.trim();
    const type = getOrderType();
    const address = $('orderAddress').value.trim();
    const time = $('orderTime').value.trim();
    const note = $('orderNote').value.trim();

    if (!name) { fb.textContent = 'Please enter your name.'; fb.classList.add('error'); return; }
    if (!phone || phone.replace(/\D/g,'').length < 9) { fb.textContent = 'Please enter a valid phone number.'; fb.classList.add('error'); return; }
    if (type === 'Delivery' && !address) { fb.textContent = 'Please enter a delivery address.'; fb.classList.add('error'); return; }
    if (state.cart.length === 0) { fb.textContent = 'Your cart is empty.'; fb.classList.add('error'); return; }

    const order = {
      ref: 'SC-' + Date.now().toString().slice(-8),
      name, phone, type, address, time, note,
      delivery_zone: getDeliveryZone(),
      items: state.cart.map(i => ({ id:i.id, name:i.name, price:i.price, qty:i.qty })),
      total: cartTotal() + deliveryFee(),
      createdAt: new Date().toISOString()
    };
    try { localStorage.setItem('crustycrumb_last_customer', JSON.stringify({ name, phone, address })); } catch (_) {}
    const redirect = 'order-success.html?ref=' + encodeURIComponent(order.ref);

    const btn = e.target.querySelector('button[type="submit"]');
    if (btn) {
      btn.disabled = true;
      btn.dataset.label = btn.textContent;
      btn.textContent = 'Placing order…';
    }
    const finish = () => {
      clearCart();
      closeModal($('checkoutOverlay'));
      $('checkoutForm').reset();
      syncAddressField();
      window.location.href = redirect;
    };
    // Place the order in MySQL via the PHP API; fall back to localStorage
    // (offline mode) when the backend is not running.
    postJSON(API + 'orders', order)
      .then(function(res){
        if (res && res.ok) { dequeueOrder(order.ref); syncOrders(); finish(); return; }
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || 'Buy'; }
        fb.textContent = (res && res.error) || 'Could not place your order. Please try again.';
        fb.classList.add('error');
      })
      .catch(function(){
        saveOrder(order); // offline fallback: the order waits in the queue
        queueOrder(order);
        showToast('Server unreachable — your order is saved on this device and will send automatically once we\'re back online.');
        finish();
      });
  }
  function saveOrder(order) {
    try {
      const raw = localStorage.getItem(ORDERS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      next.unshift(order);
      localStorage.setItem(ORDERS_KEY, JSON.stringify(next.slice(0, 20)));
    } catch (_) { /* ignore */ }
  }
  // Orders that failed to reach the server wait in this queue until sync
  function queueOrder(order) {
    try {
      const raw = localStorage.getItem('crustycrumb_unsent');
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      if (!next.some(o => o && o.ref === order.ref)) next.push(order);
      localStorage.setItem('crustycrumb_unsent', JSON.stringify(next));
    } catch (_) { /* ignore */ }
  }
  function dequeueOrder(ref) {
    try {
      const raw = localStorage.getItem('crustycrumb_unsent');
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      localStorage.setItem('crustycrumb_unsent', JSON.stringify(next.filter(o => !o || o.ref !== ref)));
    } catch (_) { /* ignore */ }
  }
  function syncOrders() {
    let queue = [];
    try {
      const raw = localStorage.getItem('crustycrumb_unsent');
      queue = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(queue)) queue = [];
    } catch (_) { queue = []; }
    queue.forEach(order => {
      if (!order || !order.ref) return;
      postJSON(API + 'orders', order).then(function(res){
        if (res && res.ok) dequeueOrder(order.ref);
      }).catch(function(){});
    });
  }

  // Custom cake form
  function handleCustomForm(e) {
    e.preventDefault();
    const fb = $('customFormFeedback');
    fb.className = 'form-feedback';
    const name = $('custName').value.trim();
    const phone = $('custPhone').value.trim();
    const details = $('custDetails').value.trim();
    if (!name) { fb.textContent = 'Please enter your name.'; fb.classList.add('error'); return; }
    if (!phone || phone.replace(/\D/g,'').length < 9) { fb.textContent = 'Please enter a valid phone number.'; fb.classList.add('error'); return; }
    if (!details) { fb.textContent = 'Please tell us a bit about the cake you need.'; fb.classList.add('error'); return; }
    const occasion = $('custOccasion').value;
    const date = $('custDate').value;
    const inquiry = { name, phone, occasion, date, details };
    const msg = [
      'Hi CrustyCrumb, I would like to order a custom cake.',
      'Name: ' + name,
      'Phone: ' + phone,
      'Occasion: ' + occasion,
      'Date needed: ' + (date || 'Not specified'),
      'Details: ' + details
    ].join('\n');
    const wa = 'https://wa.me/254702898304?text=' + encodeURIComponent(msg);
    $('customOrderForm').reset();
    fb.innerHTML = 'Thank you! Your inquiry is ready. <a href="'+wa+'" target="_blank" rel="noopener" style="color:#c86b4f;font-weight:600;">Send it on WhatsApp</a> for a faster response.';
    showToast('Inquiry saved. You can send it on WhatsApp now.');
    // Save to MySQL via the API; localStorage stays as offline fallback.
    postJSON(API + 'inquiries', inquiry)
      .catch(function(){ saveInquiry(inquiry); showToast('Server unreachable — inquiry saved on this device only.'); });
    window.open(wa, '_blank', 'noopener');
  }
  function saveInquiry(inquiry) {
    try {
      const raw = localStorage.getItem(INQUIRIES_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      next.unshift(Object.assign({ createdAt: new Date().toISOString() }, inquiry));
      localStorage.setItem(INQUIRIES_KEY, JSON.stringify(next.slice(0, 30)));
    } catch (_) { /* ignore */ }
  }

  // Newsletter
  function handleNewsletter(e) {
    e.preventDefault();
    const fb = $('newsletterFeedback');
    fb.className = 'newsletter-feedback form-feedback';
    const val = $('newsletterContact').value.trim();
    const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val);
    const isPhone = val.replace(/\D/g,'').length >= 9;
    if (!isEmail && !isPhone) { fb.textContent = 'Please enter a valid phone number or email.'; fb.classList.add('error'); return; }
    $('newsletterContact').value = '';
    fb.textContent = 'You\'re in! Thanks for subscribing.';
    showToast('Subscribed successfully.');
    // Save to MySQL via the API; localStorage stays as offline fallback.
    postJSON(API + 'newsletter', { contact: val })
      .catch(function(){ saveSubscriber(val); showToast('Server unreachable — signup saved on this device only.'); });
  }
  function saveSubscriber(val) {
    try {
      const raw = localStorage.getItem(SUBSCRIBERS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      if (!next.includes(val)) next.unshift(val);
      localStorage.setItem(SUBSCRIBERS_KEY, JSON.stringify(next.slice(0, 100)));
    } catch (_) { /* ignore */ }
  }

  // Mobile nav
  function toggleMenu() {
    const nav = $('navLinks');
    const btn = $('menuToggle');
    const open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function closeMenu() {
    $('navLinks').classList.remove('open');
    $('menuToggle').setAttribute('aria-expanded', 'false');
  }

  function wireEvents() {
    on('cartBtn', 'click', openCart);
    on('closeCart', 'click', closeCart);
    on('cartOverlay', 'click', (e) => { if (e.target === $('cartOverlay')) closeCart(); });
    on('emptyCartShop', 'click', (e) => { const m = document.querySelector('#menu'); if (m) { e.preventDefault(); closeCart(); m.scrollIntoView({behavior:'smooth'}); } });

    on('checkoutBtn', 'click', openCheckout);
    on('closeCheckout', 'click', () => closeModal($('checkoutOverlay')));
    on('checkoutOverlay', 'click', (e) => { if (e.target === $('checkoutOverlay')) closeModal($('checkoutOverlay')); });
    on('checkoutForm', 'submit', placeOrder);
    on('cancelCheckout', 'click', () => closeModal($('checkoutOverlay')));
    on('orderZone', 'change', renderCheckoutSummary);
    document.querySelectorAll('input[name="orderType"]').forEach(r => r.addEventListener('change', syncAddressField));

    on('closeSuccess', 'click', () => closeModal($('successOverlay')));
    on('successOverlay', 'click', (e) => { if (e.target === $('successOverlay')) closeModal($('successOverlay')); });

    on('customOrderForm', 'submit', handleCustomForm);
    on('newsletterForm', 'submit', handleNewsletter);

    wireAddToCart();
    // Hero "add to cart" shortcut
    document.querySelectorAll('[data-add-product]').forEach(el => {
      el.addEventListener('click', (e) => {
        const id = el.getAttribute('data-add-product');
        const source = document.querySelector('.add-to-cart[data-id="' + CSS.escape(id) + '"]');
        if (source) { e.preventDefault(); addToCart({ id: source.dataset.id, name: source.dataset.name, price: Number(source.dataset.price) }); openCart(); }
      });
    });

    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => applyFilter(btn.dataset.filter));
    });
    const search = $('menuSearch');
    if (search) {
      search.addEventListener('input', (e) => { state.search = e.target.value || ''; applyFilters(); });
    }

    on('menuToggle', 'click', toggleMenu);
    document.querySelectorAll('.nav-links a').forEach(a => a.addEventListener('click', closeMenu));

    const backToTop = $('backToTop');
    if (backToTop) {
      const toggleBackToTop = () => {
        backToTop.classList.toggle('show', (window.scrollY || window.pageYOffset) > 400);
      };
      window.addEventListener('scroll', toggleBackToTop, { passive: true });
      toggleBackToTop();
      backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeCart();
        closeModal($('checkoutOverlay'));
        closeModal($('successOverlay'));
        closeMenu();
      }
    });
  }

  function prefillCustomer() {
    try {
      const raw = localStorage.getItem('crustycrumb_last_customer');
      const c = raw ? JSON.parse(raw) : null;
      if (c && typeof c === 'object') {
        if (c.name && !$('orderName').value) $('orderName').value = c.name;
        if (c.phone && !$('orderPhone').value) $('orderPhone').value = c.phone;
        if (c.address && !$('orderAddress').value) $('orderAddress').value = c.address;
      }
    } catch (_) {}
  }

  function init() {
    const year = $('year');
    if (year) year.textContent = String(new Date().getFullYear());
    loadConfig(); // outside-Nairobi fee + notification data
    syncOrders(); // send any orders saved while the server was unreachable
    prefillCustomer();
    syncAddressField();
    renderCart();
    applyFilters();
    wireEvents();
    loadMenu();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
