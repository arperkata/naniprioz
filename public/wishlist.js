(function () {
  var root = document.getElementById('wishapp');
  fetch('/api/products').then(function (r) { return r.json(); }).then(function (j) {
    var ids = window.Wish.read(), items = j.products.filter(function (p) { return ids.indexOf(p.id) > -1; });
    root.replaceChildren();
    if (!items.length) { var p = document.createElement('p'); p.className = 'muted'; p.textContent = T('Nothing saved yet.'); root.appendChild(p); return; }
    var grid = document.createElement('div'); grid.className = 'grid';
    items.forEach(function (p) {
      var art = document.createElement('article'); art.className = 'prod'; art.dataset.id = p.id; art.dataset.stock = p.stock;
      var a = document.createElement('a'); a.className = 'tile'; a.href = '/product/' + p.id;
      if (p.image) { var im = document.createElement('img'); im.src = p.image; im.alt = ''; a.appendChild(im); }
      var meta = document.createElement('div'); meta.className = 'pmeta';
      var h3 = document.createElement('h3'), l = document.createElement('a'); l.href = '/product/' + p.id; l.textContent = (document.body.dataset.lang === 'ar' && p.nameAr) || p.name; h3.appendChild(l);
      var pr = document.createElement('div'); pr.className = 'price'; pr.textContent = j.currency + (p.cents / 100).toFixed(2);
      meta.appendChild(h3); meta.appendChild(pr);
      var add = document.createElement('button'); add.className = 'btn add'; add.textContent = p.stock > 0 ? T('Add to bag') : T('Sold out'); add.disabled = p.stock <= 0;
      var rm = document.createElement('button'); rm.className = 'btn ghost wish-b'; rm.type = 'button'; rm.dataset.wish = p.id; rm.textContent = T('Remove');
      rm.addEventListener('click', function () { setTimeout(function () { location.reload(); }, 50); });
      art.appendChild(a); art.appendChild(meta); art.appendChild(add); art.appendChild(rm); grid.appendChild(art);
    });
    root.appendChild(grid); if (window.SyncCards) window.SyncCards();
  });
})();
