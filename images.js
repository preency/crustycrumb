/* CrustyCrumb Images — loads real photos and icons from the internet at runtime.
   Elements declare what they need:
     data-photo="sourdough"        -> real photo (Wikimedia Commons; Picsum fallback)
     data-icon="mdi:map-marker"    -> real SVG icon (Iconify)
   Both fall back to a generated SVG data-URI, so the site stays intact offline. */
(function () {
  'use strict';

  // Real bakery photos from Wikimedia Commons (see backend/sql/seed-images.sql
  // for the keyword stored on each product).
  var PHOTOS = {
    'sourdough': 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d5/Slices_of_sourdough_bread.jpg/960px-Slices_of_sourdough_bread.jpg',
    'brioche': 'https://upload.wikimedia.org/wikipedia/commons/4/4a/Brioche.jpg',
    'croissant': 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/Freshly_baked_croissants.jpg/960px-Freshly_baked_croissants.jpg',
    'cinnamon-roll': 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c5/Rollo_de_canela_%28Cinnamon_roll%29.jpg/960px-Rollo_de_canela_%28Cinnamon_roll%29.jpg',
    'chocolate-cake': 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Chocolate_layer_cake_slice_with_ice_cream.jpg/960px-Chocolate_layer_cake_slice_with_ice_cream.jpg',
    'strawberry-cake': 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9e/Strawberry_Cake.JPG/960px-Strawberry_Cake.JPG',
    'cookies': 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/16/Choc-Chip-Cookie.jpg/960px-Choc-Chip-Cookie.jpg',
    'danish': 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2d/Danish_pastry_on_a_plate.jpg/960px-Danish_pastry_on_a_plate.jpg',
    'red-velvet-cupcake': 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7d/Delicious_Red_Velvet_Cupcake.jpg/960px-Delicious_Red_Velvet_Cupcake.jpg',
    'banana-bread': 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/45/Banana_bread_cut_into_slices.jpg/960px-Banana_bread_cut_into_slices.jpg',
    'bakery-display': 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Bakery_food_display_area.jpg/960px-Bakery_food_display_area.jpg',
    'celebration-cake': 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/A_birthday_cake_2.jpg/960px-A_birthday_cake_2.jpg',
    'croissant-coffee': 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/Croissant_in_coffee_shop.jpg/960px-Croissant_in_coffee_shop.jpg',
    'hero-cake': 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6e/8-Layer_Chocolate_Hazelnut_Cake.jpg/960px-8-Layer_Chocolate_Hazelnut_Cake.jpg',
    'hero-special': 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cb/Birthday_Cake_%28decorated%29.jpg/960px-Birthday_Cake_%28decorated%29.jpg',
    'feature-bread': 'https://upload.wikimedia.org/wikipedia/commons/a/a4/Joy_the_Nigerian_bread_baker.jpg',
    'feature-delivery': 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/5e/Food_delivery_by_scooter_in_France_%281%29.jpg/960px-Food_delivery_by_scooter_in_France_%281%29.jpg',
    'feature-custom': 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0d/A_well_decorated_mango_flavoured_cake_during_birthday_celebration.jpg/960px-A_well_decorated_mango_flavoured_cake_during_birthday_celebration.jpg',
    'feature-ingredients': 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/46/Cookie_ingredients_like_flour_and_butter.jpg/960px-Cookie_ingredients_like_flour_and_butter.jpg',
    'bullet-birthday': 'https://upload.wikimedia.org/wikipedia/commons/3/3c/Birthday_candles_and_cake.jpg',
    'bullet-wedding': 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ee/Wedding_Cake_2_tier_w_Swiss_butter_cream_and_90_fresh_white_cream_roses_%2814574314081%29.jpg/960px-Wedding_Cake_2_tier_w_Swiss_butter_cream_and_90_fresh_white_cream_roses_%2814574314081%29.jpg',
    'bullet-corporate': 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d1/DFC_4093_Assorted_mini_cream-topped_pastries_drizzled_with_fruit_sauce_and_chocolate_ready_to_tempt_at_the_bakery_counter.jpg/960px-DFC_4093_Assorted_mini_cream-topped_pastries_drizzled_with_fruit_sauce_and_chocolate_ready_to_tempt_at_the_bakery_counter.jpg',
    'about-bakery': 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/5d/Bread_displayed_in_the_bakery_section_of_a_Publix_store.jpg/960px-Bread_displayed_in_the_bakery_section_of_a_Publix_store.jpg',
    'cart-empty': 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3c/Cake_Cafe_New_Orleans_Display_Case_Ap_2017.jpg/960px-Cake_Cafe_New_Orleans_Display_Case_Ap_2017.jpg',
    'avatar-1': 'https://randomuser.me/api/portraits/women/44.jpg',
    'avatar-2': 'https://randomuser.me/api/portraits/men/32.jpg',
    'avatar-3': 'https://randomuser.me/api/portraits/women/68.jpg'
  };


  function photoKey(keyword) {
    return String(keyword || '').trim().toLowerCase().replace(/\s+/g, '-');
  }
  function photoURL(keyword) {
    var key = photoKey(keyword);
    if (PHOTOS[key]) return PHOTOS[key];
    return 'https://picsum.photos/seed/' + encodeURIComponent(key || 'crustycrumb') + '/640/480';
  }
  function iconURL(name, size) {
    var parts = String(name || '').split(':');
    var prefix = parts.length > 1 ? parts[0] : 'mdi';
    var icon = parts.length > 1 ? parts[1] : parts[0];
    return 'https://api.iconify.design/' + prefix + '/' + icon +
      '.svg?width=' + (size || 24) + '&height=' + (size || 24);
  }
  function escapeXml(s) {
    // numeric character references keep the SVG fallback safe for any label
    return String(s).replace(/[<>&"\x27]/g, function (c) {
      return '&#' + c.charCodeAt(0) + ';';
    });
  }
  function svgFallback(label, w, h) {
    var text = String(label || 'CrustyCrumb').slice(0, 28);
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#fff6ee"/><stop offset="1" stop-color="#f6dfcf"/></linearGradient></defs>' +
      '<rect width="100%" height="100%" fill="url(#g)"/>' +
      '<text x="50%" y="50%" font-family="Georgia,serif" font-size="' + Math.max(14, Math.round(w / 12)) + '" ' +
      'fill="#b07a5a" text-anchor="middle" dominant-baseline="middle">' + escapeXml(text) + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function mountPhoto(el) {
    if (el.dataset.mounted) return;
    el.dataset.mounted = '1';
    var img = document.createElement('img');
    img.className = 'remote-photo';
    img.alt = el.dataset.label || '';
    img.loading = 'lazy';
    img.addEventListener('load', function () { img.classList.add('is-loaded'); });
    img.addEventListener('error', function () {
      if (img.dataset.retried) {
        if (img.dataset.fallback) return;
        img.dataset.fallback = '1';
        img.src = svgFallback(el.dataset.label || 'CrustyCrumb', 640, 480);
        return;
      }
      img.dataset.retried = '1';
      setTimeout(function () { img.src = photoURL(el.dataset.photo); }, 800); // one retry for network blips
    });
    img.src = photoURL(el.dataset.photo);
    el.textContent = '';
    el.appendChild(img);
  }
  function mountIcon(el) {
    if (el.dataset.mounted) return;
    el.dataset.mounted = '1';
    var img = document.createElement('img');
    img.className = 'icon-img';
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.addEventListener('error', function () {
      if (img.dataset.fallback) return;
      img.dataset.fallback = '1';
      img.src = svgFallback('•', 24, 24);
    });
    img.src = iconURL(el.dataset.icon, el.dataset.size || 24);
    el.appendChild(img);
  }
  function refresh(root) {
    (root || document).querySelectorAll('[data-photo]').forEach(mountPhoto);
    (root || document).querySelectorAll('[data-icon]').forEach(mountIcon);
  }

  window.CrustyCrumbImages = { refresh: refresh, photoURL: photoURL, iconURL: iconURL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { refresh(); });
  else refresh();
})();