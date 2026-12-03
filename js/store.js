/* Storefront. All brand content (name, logo, banner, footer…) comes from the database. */
(() => {
  "use strict";

  /* ============ Config ============ */
  const USER_CFG = window.STORE_CONFIG || {};
  const CFG = {
    CURRENCY: "Rs.", WHATSAPP: "", BRAND_SLUG: "", SUPABASE_URL: "", SUPABASE_ANON_KEY: "",
    ...USER_CFG,
    ASSETS: { logo: "", banner: "", bannerMobile: "", ...(USER_CFG.ASSETS || {}) },
  };
  const SLUG = new URLSearchParams(location.search).get("brand") || CFG.BRAND_SLUG;
  const LIVE = Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  const PAGE_SIZE = Math.max(1, Number(CFG.PAGE_SIZE) || 12);   // products per page (optional PAGE_SIZE in config.js)

  /* ============ Helpers ============ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
  const money = (n) => `${CFG.CURRENCY} ${Number(n).toLocaleString()}`;
  // Escape, then give numbers inside Urdu text their own spacing/font so they do not stick to the script.
  const urdu = (v) => esc(v).replace(/\d+/g, (n) => `<span class="num">${n}</span>`);
  const digits = (v) => String(v ?? "").replace(/\D/g, "");
  const text = (v) => String(v ?? "").trim();
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } },
  };

  /* ============ State ============ */
  let brandFromDatabase = false;
  const state = { pick: {}, catId: null, query: "", sort: "newest", brand: {}, cats: [], prods: [], cart: {}, whatsapp: digits(CFG.WHATSAPP) };
  const cartKey = () => `cart:${SLUG || "default"}`;

  /* ============ Data access ============ */
  async function rest(table, query) {
    const key = CFG.SUPABASE_ANON_KEY;
    const res = await fetch(`${CFG.SUPABASE_URL}/rest/v1/${table}?${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
    return res.json();
  }

  async function loadFromDatabase() {
    const [brand] = await rest("brands", `select=*&slug=eq.${encodeURIComponent(SLUG)}&limit=1`);
    if (!brand) throw new Error(`Brand "${SLUG}" not found`);
    const cats = await rest("categories", `select=*&brand_id=eq.${brand.id}&order=sort,name`);
    let prods = [];
    if (cats.length) {
      const ids = cats.map((c) => c.id).join(",");
      try {
        prods = await rest("products", `select=*,product_variants(*)&category_id=in.(${ids})&order=created_at.desc`);
      } catch {                                        // database without the product_variants table yet: load plain products
        prods = await rest("products", `select=*&category_id=in.(${ids})&order=created_at.desc`);
      }
    }
    return { brand, cats, prods };
  }

  function demoData() {
    const rows = [
      ["3 PC Khaddar Suits", "3 پیس کھدر سوٹس", "Light | Breathable | Stylish", "#e9635a"],
      ["3 PC Linen Suits", "3 پیس لینن سوٹس", "Comfortable | Elegant | Classy", "#d98fa0"],
      ["2 PC Khaddar Suits", "2 پیس کھدر سوٹس", "Trendy | Lightweight | Everyday Wear", "#2f9e4f"],
      ["2 PC Linen Suits", "2 پیس لینن سوٹس", "Soft | Sophisticated | Timeless", "#2b4a9a"],
      ["All Over Printed Collection", "آل اوور پرنٹڈ کلیکشن", "Vibrant Prints | Unique Designs", "#f06fa0"],
    ];
    const cats = rows.map(([name, name_ur, tagline, color], i) => ({ id: `c${i}`, name, name_ur, tagline, color }));
    const prods = cats.flatMap((c) => [1, 2, 3].map((n) => ({
      id: `${c.id}p${n}`, category_id: c.id, name: `${c.name} – Design 0${n}`,
      price: 4500 - n * 250, discounted_price: n === 3 ? 3800 : null, created_at: new Date(2026, 0, n).toISOString(),
      product_variants: n === 1 ? [
        { id: "v1", hex: "#800020", name: "Maroon", images: ["assets/banner.jpg", "assets/logo.jpg"], stock: 10, sort: 1 },
        { id: "v2", hex: "#1f2a5c", name: "Navy", images: ["assets/logo.jpg"], stock: 3, sort: 2 },
        { id: "v3", hex: "#008080", name: "Teal", images: ["assets/logo-circle.png"], stock: 0, sort: 3 }] : [],
      stock: n === 3 ? 3 : 10, color: c.color,
    })));
    return { brand: USER_CFG.DEMO_BRAND || { name: "Demo Brand", slogan: "Connect the database to see your brand" }, cats, prods };
  }

  /* ============ Variants (colors), photos, stock ============ */
  const LOW_STOCK = 5;
  const HEX = /^#[0-9a-f]{6}$/i;
  const stockNum = (v) => Math.max(0, parseInt(v, 10) || 0);
  const urlList = (list) => (Array.isArray(list) ? list : []).filter((u) => typeof u === "string" && u.trim());
  const bySort = (a, b) => (a.sort || 0) - (b.sort || 0) || String(a.created_at || "").localeCompare(String(b.created_at || ""));

  // A product's colors: rows of product_variants (own photos + own stock), or the legacy `colors` list (shares the product's photos/stock).
  function variantsOf(p) {
    const rows = Array.isArray(p.product_variants) ? p.product_variants : [];
    if (rows.length) {
      return rows.filter((v) => v && HEX.test(v.hex)).sort(bySort)
        .map((v) => ({ id: v.id, hex: v.hex.toLowerCase(), name: text(v.name) || v.hex.toLowerCase(), images: urlList(v.images), stock: stockNum(v.stock), canRestock: v.can_restock !== false }));
    }
    return (Array.isArray(p.colors) ? p.colors : []).filter((c) => c && HEX.test(c.hex))
      .map((c) => ({ id: null, hex: c.hex.toLowerCase(), name: text(c.name) || c.hex.toLowerCase(), images: [], stock: stockNum(p.stock), canRestock: p.can_restock !== false }));
  }
  // Photos shared by every color. image_url is only a fallback for old products: with real color rows it just mirrors
  // the first color's photo, so it must not be treated as a common photo.
  const commonPhotos = (p) => {
    const list = urlList(p.images);
    if (list.length) return list;
    return Array.isArray(p.product_variants) && p.product_variants.length ? [] : urlList([p.image_url]);
  };
  const activeVariant = (p) => { const i = state.pick[p.id]; return i == null ? null : variantsOf(p)[i] || null; };
  const photosFor = (p, v) => [...new Set([...(v ? v.images : []), ...commonPhotos(p)])];

  // Photos shown on the tile / viewer: the chosen color's own photos then the common ones.
  // Before a color is chosen: the common photos, or the first color's photos if there are none.
  function galleryFor(p) {
    const v = activeVariant(p);
    if (v) return photosFor(p, v);
    const common = commonPhotos(p);
    return common.length ? common : (variantsOf(p)[0]?.images || []);
  }

  // The exact quantity is never shown. Low stock shows "Limited stock available"; zero stock shows "Available on request"
  // (we can arrange it) or "Currently unavailable" (we cannot); ordering is settled with the customer on WhatsApp.
  // Whether we can still arrange an item at 0 stock is decided per color (or per product when it has no colors).
  const canRestockFor = (p, v) => (v ? v.canRestock : p.can_restock !== false);
  const unavailableFor = (p, v) => (v ? v.stock : stockNum(p.stock)) === 0 && !canRestockFor(p, v);
  function activeStock(p) {                       // null = a color still has to be chosen
    if (!variantsOf(p).length) return stockNum(p.stock);
    const v = activeVariant(p);
    return v ? v.stock : null;
  }
  const isUnavailable = (p) => { const n = activeStock(p); return n === 0 && !canRestockFor(p, activeVariant(p)); };
  function stockNote(p) {
    const n = activeStock(p);
    if (n === null) return "";
    if (n === 0) {
      if (!canRestockFor(p, activeVariant(p))) return '<div class="stock-low">Currently unavailable – ask us on WhatsApp</div>';
      const note = text(state.brand.restock_note);
      return `<div class="stock-low">Available on request</div>${note ? `<div class="stock-sub">${esc(note)}</div>` : ""}`;
    }
    return n <= LOW_STOCK ? '<div class="stock-low">Limited stock available</div>' : "";
  }
  function askUrl(p) {
    const brand = text(state.brand.name), v = activeVariant(p);
    const msg = `Hello${brand ? " " + brand : ""}, I'd like to ask about "${p.name}"${v ? ` (${v.name})` : ""}. Is it available, or can you suggest a similar design?`;
    return state.whatsapp ? `https://wa.me/${state.whatsapp}?text=${encodeURIComponent(msg)}` : "#";
  }

  // A product with only one color has nothing to choose: select it before the tile (photos, stock) is drawn.
  function preselectSingleColor(p) {
    if (variantsOf(p).length === 1 && state.pick[p.id] == null) state.pick[p.id] = 0;
  }

  function colorPicker(p) {
    const colors = variantsOf(p);
    if (!colors.length) return "";
    if (colors.length === 1 && state.pick[p.id] == null) state.pick[p.id] = 0;   // a single color needs no choice
    const sel = state.pick[p.id];
    const id = esc(p.id);
    return `<div class="colors" data-pid="${id}" role="group" aria-label="Choose a color">${colors.map((c, i) =>
      `<button type="button" class="swatch" data-color="${i}" style="--c:${c.hex}" title="${esc(c.name)}" aria-label="${esc(c.name)}" aria-pressed="${sel === i}"></button>`).join("")}</div>
      <div class="color-name" data-name-for="${id}">${sel != null ? esc(colors[sel].name) : "Select a color"}</div>
      <div class="color-hint" data-hint-for="${id}" hidden>Please choose a color first</div>`;
  }
  // Choosing a color swaps the tile's photos, stock note and button to that color.
  function pickColor(button) {
    const box = button.closest(".colors");
    const pid = box.dataset.pid;
    const p = state.prods.find((x) => x.id === pid);
    state.pick[pid] = Number(button.dataset.color);
    box.querySelectorAll(".swatch").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    const card = box.closest(".card");
    card.querySelector("[data-name-for]").textContent = activeVariant(p).name;
    card.querySelector("[data-hint-for]").hidden = true;
    card.querySelector(".sw").innerHTML = productMedia(p);
    card.querySelector(".extra").innerHTML = extraHtml(p);
  }

  const productAction = (p) => (isUnavailable(p)
    ? `<a class="btn ghost" href="${esc(askUrl(p))}" target="_blank" rel="noopener">Ask on WhatsApp</a>`
    : `<button class="btn" type="button" data-add="${esc(p.id)}">Add to Cart</button>`);
  const extraHtml = (p) => stockNote(p) + productAction(p);

  /* ============ Pricing ============ */
  const hasDiscount = (p) => Number(p.discounted_price) > 0 && Number(p.discounted_price) < Number(p.price);
  const unitPrice = (p) => (hasDiscount(p) ? Number(p.discounted_price) : Number(p.price) || 0);
  function priceHtml(p) {
    if (!Number(p.price)) return "";
    if (!hasDiscount(p)) return money(p.price);
    const off = Math.round(100 - (p.discounted_price * 100) / p.price);
    return `<span class="old">${money(p.price)}</span>${money(p.discounted_price)}<span class="off">-${off}%</span>`;
  }

  /* ============ Theme ============ */
  const THEMES = ["system", "light", "dark"];
  const svg = (inner) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const THEME_ICON = {
    system: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>'),
    light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    dark: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  };
  function initTheme() {
    let theme = store.get("theme", "system");
    const apply = () => {
      const root = document.documentElement;
      if (theme === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", theme);
      const btn = $("#theme");
      btn.innerHTML = THEME_ICON[theme];
      btn.title = `Theme: ${theme} (click to change)`;
      store.set("theme", theme);
    };
    $("#theme").addEventListener("click", () => { theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]; apply(); });
    apply();
  }

  /* ============ Brand (header, hero, perks, about, visit, footer) ============ */
  function setImage(img, url, onFail) {
    img.addEventListener("error", onFail, { once: true });
    img.src = url;
  }

  function renderBrand() {
    const b = state.brand;
    const name = text(b.name);
    document.title = name ? `${name}${b.slogan ? " | " + b.slogan : ""}` : "Store";
    $("#meta-desc").content = text(b.slogan) || text(b.about_text).slice(0, 150);

    // Header
    $("#brand-name").textContent = name;
    const logo = text(b.logo_url) || CFG.ASSETS.logo;
    if (LIVE && brandFromDatabase) store.set(`logo:${SLUG}`, text(b.logo_url));
    if (logo) {
      const img = $("#brand-logo");
      setImage(img, logo, () => { img.hidden = true; });
      img.hidden = false;
      $("#favicon").href = logo;
    }

    // Hero: banner image with a text fallback if no image can be loaded
    const title = $("#hero-title");
    title.textContent = name;
    const bannerUrl = text(b.banner_url) || CFG.ASSETS.banner;
    let heroReady = Promise.resolve();
    if (bannerUrl) {
      const picture = $("#banner"), img = $("#banner-img");
      const mobile = text(b.banner_mobile_url) || (text(b.banner_url) ? "" : CFG.ASSETS.bannerMobile);
      if (mobile) $("#banner-mobile").srcset = mobile; else $("#banner-mobile").remove();
      img.alt = [name, b.slogan].filter(Boolean).join(" – ");
      title.classList.remove("show");
      title.classList.add("sr");
      // Resolves when the banner has loaded (or failed) so the loader can wait for it.
      heroReady = new Promise((resolve) => {
        img.addEventListener("load", () => { picture.hidden = false; resolve(); }, { once: true });
        img.addEventListener("error", () => { title.classList.add("show"); resolve(); }, { once: true });
      });
      img.src = bannerUrl;
    } else {
      title.classList.remove("sr");
    }
    const ur = text(b.name_ur);
    $("#brand-ur").textContent = ur; $("#brand-ur").hidden = !ur;
    const slogan = text(b.slogan);
    $("#slogan").textContent = slogan; $("#slogan").hidden = !slogan;

    // Perks
    const perks = (b.perks || []).map(text).filter(Boolean);
    $("#perks").innerHTML = perks.map((p) => `<div>${esc(p)}</div>`).join("");
    $("#perks-wrap").hidden = !perks.length;

    // About
    const about = text(b.about_text);
    $("#about").hidden = !about; $("#nav-about").hidden = !about;
    $("#about-title").textContent = text(b.about_title); $("#about-title").hidden = !text(b.about_title);
    $("#about-text").textContent = about;

    // Visit / contact
    const address = text(b.address), phone = text(b.phone);
    const wa = digits(b.whatsapp) || state.whatsapp;
    state.whatsapp = wa;
    $("#visit-address").textContent = address; $("#visit-address").hidden = !address;
    $("#visit-phone").textContent = phone; $("#visit-phone").href = `tel:+${digits(phone)}`; $("#visit-phone-wrap").hidden = !phone;
    const link = $("#wa-link");
    link.hidden = !wa;
    if (wa) link.href = `https://wa.me/${wa}?text=${encodeURIComponent(`Hello${name ? " " + name : ""}, I'd like to know more about your collection.`)}`;
    const showVisit = Boolean(address || phone || wa);
    $("#visit").hidden = !showVisit; $("#nav-visit").hidden = !showVisit;

    // Footer
    $("#footer").textContent = text(b.footer_text) || (name ? `© ${new Date().getFullYear()} ${name}` : "");
    return heroReady;
  }

  /* ============ Catalog ============ */
  function swatch(p, zoom = false) {
    const cover = zoom ? galleryFor(p)[0] : p.image_url;
    if (cover) {
      const attrs = zoom ? ` class="zoomable" data-zoom data-pid="${esc(p.id)}" data-i="0" role="button" tabindex="0" aria-label="View larger image"` : "";
      return `<img src="${esc(cover)}" alt="${esc(p.name)}" loading="lazy"${attrs}>`;
    }
    const c = p.color || "var(--gold)";
    return `<div style="height:100%;background:radial-gradient(circle at 25% 30%,${c} 0 14px,transparent 15px),radial-gradient(circle at 70% 65%,${c} 0 18px,transparent 19px),var(--sw);background-size:60px 60px"></div>`;
  }
  // Product tile media: a swipeable carousel when there are several photos, otherwise the single photo (or pattern).
  function productMedia(p) {
    const urls = galleryFor(p);
    if (urls.length < 2) return swatch(p, true);
    const imgs = urls.map((u, i) => `<img src="${esc(u)}" alt="${esc(p.name)} – photo ${i + 1}" ${i ? 'loading="lazy"' : ""} class="zoomable" data-zoom data-pid="${esc(p.id)}" data-i="${i}" draggable="false">`).join("");
    return `<div class="track" tabindex="0" aria-label="${esc(p.name)} photos">${imgs}</div>
      <button type="button" class="car-nav car-prev" data-car="-1" aria-label="Previous photo">‹</button>
      <button type="button" class="car-nav car-next" data-car="1" aria-label="Next photo">›</button>
      <div class="dots" aria-hidden="true">${urls.map((_, i) => `<span${i ? "" : ' class="on"'}></span>`).join("")}</div>`;
  }
  function moveCarousel(button) {
    const track = button.closest(".sw").querySelector(".track");
    const last = track.scrollWidth - track.clientWidth - 2;
    const dir = Number(button.dataset.car);
    if (dir > 0 && track.scrollLeft >= last) track.scrollTo({ left: 0, behavior: "smooth" });                // wrap to the first
    else if (dir < 0 && track.scrollLeft <= 2) track.scrollTo({ left: track.scrollWidth, behavior: "smooth" }); // wrap to the last
    else track.scrollBy({ left: dir * track.clientWidth, behavior: "smooth" });
  }
  function syncDots(track) {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    track.closest(".sw").querySelectorAll(".dots span").forEach((d, n) => d.classList.toggle("on", n === i));
  }

  function renderCategories() {
    $("#cats").innerHTML = state.cats.map((c) => {
      const items = state.prods.filter((p) => p.category_id === c.id);
      // The tile uses only the category's own picture (managed in the admin Category form); never a product photo.
      const cover = c.image_url ? c : { color: c.color };
      const n = items.length;
      return `<div class="card cat" data-cat="${esc(c.id)}" role="button" tabindex="0">
        <div class="sw">${swatch(cover)}</div>
        <div class="b"><h3>${esc(c.name)}</h3>${c.name_ur ? `<div class="ur">${urdu(c.name_ur)}</div>` : ""}<p>${esc(c.tagline)}</p>
        <div class="price">${n} design${n === 1 ? "" : "s"} →</div></div></div>`;
    }).join("") || '<div class="empty">No categories yet.</div>';
  }

  /* ---- Pagination ---- */
  function pageList(current, total) {            // e.g. [1, "…", 4, 5, 6, "…", 20]
    const wanted = [1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total);
    const sorted = [...new Set(wanted)].sort((a, b) => a - b);
    const out = [];
    sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push("…"); out.push(n); });
    return out;
  }
  function renderPager(current, total) {
    const nav = $("#pager");
    nav.hidden = total <= 1;
    if (total <= 1) { nav.innerHTML = ""; return; }
    const btn = (label, page, extra = "") => `<button type="button" data-page="${page}" ${extra}>${label}</button>`;
    nav.innerHTML = btn("‹ Prev", current - 1, `${current === 1 ? "disabled" : ""} aria-label="Previous page"`)
      + pageList(current, total).map((n) => (n === "…" ? '<span class="gap">…</span>' : btn(n, n, n === current ? 'aria-current="page"' : ""))).join("")
      + btn("Next ›", current + 1, `${current === total ? "disabled" : ""} aria-label="Next page"`);
  }

  /* ---- Browsing: category, search and sort ---- */
  const norm = (v) => String(v ?? "").toLowerCase().normalize("NFKC");
  const byPrice = (dir) => (a, b) => {
    const pa = unitPrice(a), pb = unitPrice(b);
    if (!pa && !pb) return 0;
    if (!pa) return 1;                       // products without a price always go last
    if (!pb) return -1;
    return dir * (pa - pb);
  };
  const byDate = (dir) => (a, b) => dir * (new Date(a.created_at || 0) - new Date(b.created_at || 0));
  const SORTS = { newest: byDate(-1), oldest: byDate(1), "price-asc": byPrice(1), "price-desc": byPrice(-1) };

  function matchesQuery(p, tokens) {
    const category = state.cats.find((c) => c.id === p.category_id);
    const haystack = norm([p.name, p.name_ur, p.description, category?.name, ...variantsOf(p).map((v) => v.name)].join(" "));
    return tokens.every((t) => haystack.includes(t));
  }
  function visibleProducts() {
    let items = state.catId ? state.prods.filter((p) => p.category_id === state.catId) : state.prods;
    const tokens = norm(state.query).split(/\s+/).filter(Boolean);
    if (tokens.length) items = items.filter((p) => matchesQuery(p, tokens));
    return [...items].sort(SORTS[state.sort] || SORTS.newest);
  }

  // One renderer for every product view: a category, or search results (inside a category or across all).
  function renderShop(page = 1) {
    const browsing = Boolean(state.catId);          // search, sort and pagination exist only once a category is open
    $("#shop-head").hidden = browsing; $("#catview").hidden = browsing;
    $("#prodview").hidden = !browsing;
    if (!browsing) return;

    const cat = state.cats.find((c) => c.id === state.catId);
    const all = visibleProducts();
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    const current = Math.min(Math.max(1, page), pages);
    $("#cat-title").textContent = cat.name;
    $("#cat-sub").textContent = state.query ? `${all.length} result${all.length === 1 ? "" : "s"} for “${state.query}”` : text(cat.tagline);
    renderPager(current, pages);
    $("#pv-scroll").scrollTop = 0;                  // a new page / filter always starts at the top of the product area
    $("#grid").innerHTML = all.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((p) => (preselectSingleColor(p), `<div class="card"><div class="sw">${productMedia(p)}</div>
      <div class="b"><h3>${esc(p.name)}</h3>${p.name_ur ? `<div class="ur">${urdu(p.name_ur)}</div>` : ""}${p.description ? `<p>${esc(p.description)}</p>` : ""}
      <div class="price">${priceHtml(p)}</div>${colorPicker(p)}<div class="extra">${extraHtml(p)}</div></div></div>`)).join("")
      || `<div class="empty" style="grid-column:1/-1">${state.query ? "No designs match your search." : "No designs in this category yet."}</div>`;
  }

  function setQuery(value) { state.query = value; $("#search").value = value; }
  function openCategory(id) {
    if (!state.cats.some((c) => c.id === id)) return;
    state.catId = id; setQuery("");
    renderShop(1);
    $("#prodview").scrollIntoView();
  }
  function backToCategories() {
    state.catId = null; setQuery("");
    renderShop(1);
    $("#shop").scrollIntoView();
  }
  let searchTimer;
  function onSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.query = text($("#search").value); renderShop(1); }, 180);
  }

  /* ============ Cart ============ */
  const cartIds = () => Object.keys(state.cart);
  const saveCart = () => store.set(cartKey(), state.cart);

  function syncCartWithCatalog() {
    for (const key of cartIds()) {
      const line = state.cart[key];
      const pid = line.pid || key.split("|")[0];
      const p = state.prods.find((x) => x.id === pid);
      let v = null;
      if (p && line.c) v = variantsOf(p).find((x) => (line.c.id && x.id === line.c.id) || x.hex === line.c.hex) || null;
      if (!p || (line.c && !v) || unavailableFor(p, v)) { delete state.cart[key]; continue; }   // removed, color withdrawn, or no longer obtainable
      Object.assign(line, { pid, n: p.name, p: unitPrice(p), c: v ? { id: v.id, name: v.name, hex: v.hex } : null, i: photosFor(p, v)[0] || line.i || "" });
    }
  }

  function renderCart() {
    const ids = cartIds();
    $("#cart-count").textContent = ids.reduce((sum, id) => sum + state.cart[id].q, 0);
    $("#items").innerHTML = ids.length ? ids.map((id) => {
      const c = state.cart[id];
      return `<div class="it">${c.i ? `<img class="thumb" src="${esc(c.i)}" alt="" loading="lazy">` : ""}<div class="n">${esc(c.n)}<small>${c.c ? `<span class="dot" style="background:${c.c.hex}"></span>${esc(c.c.name)}${c.p ? " · " : ""}` : ""}${c.p ? money(c.p) + " each" : ""}</small></div>
        <div class="q"><button type="button" aria-label="Decrease" data-dec="${esc(id)}">−</button><b>${c.q}</b><button type="button" aria-label="Increase" data-inc="${esc(id)}">+</button></div></div>`;
    }).join("") : '<div class="empty">Your cart is empty.</div>';
    const allPriced = ids.length > 0 && ids.every((id) => state.cart[id].p);
    $("#total-row").hidden = !allPriced;
    if (allPriced) $("#total").textContent = money(ids.reduce((s, id) => s + state.cart[id].p * state.cart[id].q, 0));
    $("#checkout").style.display = ids.length ? "grid" : "none";
    saveCart();
  }

  function addToCart(id) {
    const p = state.prods.find((x) => x.id === id);
    if (!p) return;
    const variants = variantsOf(p);
    let v = null;
    if (variants.length) {
      v = variants[state.pick[id]];
      if (!v) {                                       // a color must be chosen first
        const hint = document.querySelector(`[data-hint-for="${CSS.escape(id)}"]`);
        if (hint) hint.hidden = false;
        return;
      }
    }
    if (unavailableFor(p, v)) return;
    const key = v ? `${id}|${v.id || v.hex}` : id;
    const line = state.cart[key] || (state.cart[key] = {
      pid: id, n: p.name, p: unitPrice(p), q: 0,
      c: v ? { id: v.id, name: v.name, hex: v.hex } : null, i: photosFor(p, v)[0] || "",
    });
    line.q += 1;
    renderCart(); toggleCart(true);
  }
  function changeQty(id, delta) {
    const line = state.cart[id];
    if (!line) return;
    line.q += delta;
    if (line.q <= 0) delete state.cart[id];
    renderCart();
  }
  function toggleCart(open) {
    $("#cart").classList.toggle("on", open);
    $("#overlay").classList.toggle("on", open);
  }

  function sendOrder() {
    const name = text($("#f-name").value), address = text($("#f-address").value);
    const phone = text($("#f-phone").value), notes = text($("#f-notes").value);
    const error = $("#form-error");
    if (!name || !address) { error.textContent = "Please enter your name and delivery address."; return; }
    if (!state.whatsapp) { error.textContent = "Ordering is not available right now."; return; }
    error.textContent = "";
    let total = 0, allPriced = true;
    const lines = cartIds().map((id, i) => {
      const c = state.cart[id];
      if (c.p) total += c.p * c.q; else allPriced = false;
      return `${i + 1}. ${c.n}${c.c ? ` (${c.c.name})` : ""} x ${c.q}${c.p ? ` – ${money(c.p * c.q)}` : ""}`;
    });
    const msg = [
      `*New Order${state.brand.name ? " – " + state.brand.name : ""}*`, "", ...lines,
      ...(allPriced && lines.length ? ["", `*Total: ${money(total)}*`] : []), "",
      `*Name:* ${name}`, ...(phone ? [`*Phone:* ${phone}`] : []), `*Address:* ${address}`,
      ...(notes ? [`*Notes:* ${notes}`] : []),
    ].join("\n");
    window.open(`https://wa.me/${state.whatsapp}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
  }

  /* ============ Events ============ */
  /* ============ Image viewer (gallery) ============ */
  const viewer = { urls: [], i: 0, name: "" };
  function renderViewer() {
    const n = viewer.urls.length;
    $("#lb-img").src = viewer.urls[viewer.i];
    $("#lb-img").alt = viewer.name;
    $("#lb-cap").textContent = n > 1 ? `${viewer.name} – ${viewer.i + 1} / ${n}` : viewer.name;
    $("#lb-prev").hidden = $("#lb-next").hidden = n < 2;
    $("#lb-thumbs").innerHTML = n < 2 ? "" : viewer.urls.map((u, i) =>
      `<button type="button" data-lb="${i}" aria-label="Photo ${i + 1}" ${i === viewer.i ? 'aria-current="true"' : ""}><img src="${esc(u)}" alt=""></button>`).join("");
  }
  function openLightbox(pid, index = 0) {
    const p = state.prods.find((x) => x.id === pid);
    if (!p || !galleryFor(p).length) return;
    Object.assign(viewer, { urls: galleryFor(p), i: index, name: p.name });
    renderViewer();
    $("#lightbox").hidden = false;
    document.body.style.overflow = "hidden";
    $("#lb-close").focus();
  }
  function stepViewer(delta) {
    const n = viewer.urls.length;
    if (n < 2) return;
    viewer.i = (viewer.i + delta + n) % n;
    renderViewer();
  }
  function closeLightbox() {
    if ($("#lightbox").hidden) return;
    $("#lightbox").hidden = true;
    $("#lb-img").removeAttribute("src");
    document.body.style.overflow = "";
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const carBtn = t.closest("button[data-car]"); if (carBtn) return moveCarousel(carBtn);
      const swatchBtn = t.closest("button[data-color]"); if (swatchBtn) return pickColor(swatchBtn);
      const pageBtn = t.closest("[data-page]"); if (pageBtn) { if (!pageBtn.disabled) { renderShop(Number(pageBtn.dataset.page)); $("#prodview").scrollIntoView(); } return; }
      const thumb = t.closest("button[data-lb]"); if (thumb) { viewer.i = Number(thumb.dataset.lb); return renderViewer(); }
      const zoom = t.closest("img[data-zoom]"); if (zoom) return openLightbox(zoom.dataset.pid, Number(zoom.dataset.i) || 0);
      const cat = t.closest("[data-cat]"); if (cat) return openCategory(cat.dataset.cat);
      const add = t.closest("[data-add]"); if (add) return addToCart(add.dataset.add);
      const inc = t.closest("[data-inc]"); if (inc) return changeQty(inc.dataset.inc, 1);
      const dec = t.closest("[data-dec]"); if (dec) return changeQty(dec.dataset.dec, -1);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeLightbox(); toggleCart(false); }
      const zoomImg = e.target instanceof Element && e.target.closest("img[data-zoom]");
      if (zoomImg && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openLightbox(zoomImg.dataset.pid); }
      if (!$("#lightbox").hidden) { if (e.key === "ArrowRight") stepViewer(1); if (e.key === "ArrowLeft") stepViewer(-1); }
      if (zoomImg && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openLightbox(zoomImg.currentSrc || zoomImg.src, zoomImg.alt); }
      const cat = e.target instanceof Element && e.target.closest("[data-cat]");
      if (cat && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openCategory(cat.dataset.cat); }
    });
    document.addEventListener("scroll", (e) => { if (e.target instanceof Element && e.target.classList.contains("track")) syncDots(e.target); }, true);
    $("#back").addEventListener("click", backToCategories);
    $("#search").addEventListener("input", onSearchInput);
    $("#sort").addEventListener("change", () => { state.sort = $("#sort").value; renderShop(1); });
    $("#lightbox").addEventListener("click", (e) => { if (e.target.id === "lightbox" || e.target.closest("#lb-close")) closeLightbox(); });   // backdrop or × closes
    $("#lb-prev").addEventListener("click", () => stepViewer(-1));
    $("#lb-next").addEventListener("click", () => stepViewer(1));
    let touchX = null;                                   // swipe left/right on the photo to change it
    $("#lightbox").addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; }, { passive: true });
    $("#lightbox").addEventListener("touchend", (e) => {
      if (touchX == null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) > 50) stepViewer(dx < 0 ? 1 : -1);
    });
    $("#open-cart").addEventListener("click", () => toggleCart(true));
    $("#close-cart").addEventListener("click", () => toggleCart(false));
    $("#overlay").addEventListener("click", () => toggleCart(false));
    $("#send").addEventListener("click", sendOrder);
  }

  /* ============ Loader ============ */
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Order: logo remembered from the last visit (brand logo from the database) → config fallback → assets/logo-circle.png.
  // If none exists the loader simply shows the ring.
  function showLoaderLogo() {
    const url = store.get(`logo:${SLUG}`, "") || CFG.ASSETS.logo || "assets/logo-circle.png";
    const img = $("#loader-logo");
    img.addEventListener("error", () => { img.hidden = true; }, { once: true });
    img.src = url;
    img.hidden = false;
  }
  function hideLoader() {
    const el = $("#loader");
    document.body.classList.remove("loading");
    if (!el) return;
    el.classList.add("done");
    setTimeout(() => el.remove(), 700);
  }

  /* ============ Boot ============ */
  async function boot() {
    initTheme();
    bindEvents();
    showLoaderLogo();
    let data;
    try {
      if (!LIVE) throw new Error("Database not configured");
      data = await loadFromDatabase();
      brandFromDatabase = true;
    } catch (err) {
      console.warn(`${err.message} – showing demo content`);
      data = demoData();
    }
    Object.assign(state, data);
    state.cart = store.get(cartKey(), {});
    syncCartWithCatalog();
    const heroReady = renderBrand();
    renderCategories();
    renderCart();
    // Keep the loader up until the banner is ready (max 6 s) and for at least 0.5 s to avoid a flash.
    await Promise.all([Promise.race([heroReady, wait(6000)]), wait(500)]);
  }
  boot().catch((err) => console.error(err)).finally(hideLoader);
})();
