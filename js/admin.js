/* Admin app: brands, categories and (inside each category) products. Needs a signed-in Supabase user. */
(() => {
  "use strict";

  const CFG = window.STORE_CONFIG || {};
  const $ = (sel) => document.querySelector(sel);
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
  const val = (sel) => $(sel).value.trim();
  const orNull = (v) => (v === "" ? null : v);

  if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY) $("#lm").textContent = "Fill SUPABASE_URL and SUPABASE_ANON_KEY in config.js first.";
  const sb = supabase.createClient(CFG.SUPABASE_URL || "https://x.supabase.co", CFG.SUPABASE_ANON_KEY || "x");

  // pform = { catId, id } while the product form is open (id is null when adding)
  const ADMIN_PAGE_SIZE = 10;                       // products shown per page inside each category
  const state = { pages: {}, brands: [], cats: [], prods: [], bid: null, openId: null, pform: null };
  try { state.bid = localStorage.getItem("admin_brand"); } catch { /* ignore */ }
  const currentBrand = () => state.brands.find((b) => b.id === state.bid);

  /* ---------- UI helpers ---------- */
  function say(message, ok = false) {
    const el = $("#m");
    el.className = "msg" + (ok ? " ok" : "");
    el.textContent = message;
    if (ok) setTimeout(() => { el.textContent = ""; }, 2500);
  }
  const showApp = (on) => { $("#login").hidden = on; $("#app").hidden = !on; };
  function showTab(t) {
    $("#bs").hidden = t !== "b"; $("#cs").hidden = t !== "c";
    $("#tb").classList.toggle("on", t === "b"); $("#tc").classList.toggle("on", t === "c");
  }

  /* ---------- Auth ---------- */
  async function signIn() {
    const { error } = await sb.auth.signInWithPassword({ email: val("#em"), password: $("#pw").value });
    if (error) $("#lm").textContent = error.message; else start();
  }
  async function signOut() { await sb.auth.signOut(); showApp(false); }
  async function start() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return showApp(false);
    showApp(true);
    await load();
  }

  /* ---------- Data ---------- */
  async function load() {
    const b = await sb.from("brands").select("*").order("name");
    if (b.error) return say(b.error.message);
    state.brands = b.data;
    if (!currentBrand()) state.bid = state.brands[0]?.id || null;
    let cats = [], prods = [];
    if (state.bid) {
      const c = await sb.from("categories").select("*").eq("brand_id", state.bid).order("sort");
      if (c.error) return say(c.error.message);
      cats = c.data;
      if (cats.length) {
        const ids = cats.map((x) => x.id);
        let p = await sb.from("products").select("*, product_variants(*)").in("category_id", ids).order("created_at", { ascending: false });
        if (p.error) p = await sb.from("products").select("*").in("category_id", ids).order("created_at", { ascending: false });   // before schema.sql was re-run
        if (p.error) return say(p.error.message);
        prods = p.data;
      }
    }
    Object.assign(state, { cats, prods });
    render();
  }

  /* ---------- Product photos: several per product, first one is the main photo ---------- */
  const MAX_PHOTOS = 8;
  const photosOf = (p) => (Array.isArray(p.images) && p.images.length ? p.images : (p.image_url ? [p.image_url] : []));
  state.gallery = [];
  state.variants = [];                                  // [{ url } for saved photos | { file, preview } for new ones]

  function setGallery(items) {
    for (const g of state.gallery) if (g.file) URL.revokeObjectURL(g.preview);
    state.gallery = items;
    renderGallery();
  }
  function renderGallery() {
    $("#gallery").innerHTML = state.gallery.map((g, i) => `<div class="g-item">
      <img src="${esc(g.preview)}" alt="Photo ${i + 1}">${i === 0 ? '<span class="g-main">Main</span>' : ""}
      <div class="g-acts">
        <button type="button" class="g" data-gmain="${i}" aria-label="Make this the main photo" title="Make main photo" ${i === 0 ? "disabled" : ""}>★</button>
        <button type="button" class="g" data-gmove="${i}:-1" aria-label="Move left" ${i === 0 ? "disabled" : ""}>‹</button>
        <button type="button" class="g" data-gmove="${i}:1" aria-label="Move right" ${i === state.gallery.length - 1 ? "disabled" : ""}>›</button>
        <button type="button" class="d" data-gdel="${i}" aria-label="Remove photo">×</button>
      </div></div>`).join("");
  }
  function addPhotos(files) {
    for (const file of files) {
      if (state.gallery.length >= MAX_PHOTOS) { say(`Maximum ${MAX_PHOTOS} photos per product.`); break; }
      state.gallery.push({ file, preview: URL.createObjectURL(file) });
    }
    renderGallery();
  }
  function onGalleryClick(e) {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.gmain != null) {                         // ★ moves the photo to the front: it becomes the tile photo
      const [chosen] = state.gallery.splice(Number(btn.dataset.gmain), 1);
      state.gallery.unshift(chosen);
    } else if (btn.dataset.gdel != null) {
      const [removed] = state.gallery.splice(Number(btn.dataset.gdel), 1);
      if (removed.file) URL.revokeObjectURL(removed.preview);
    } else if (btn.dataset.gmove != null) {
      const [i, d] = btn.dataset.gmove.split(":").map(Number);
      const j = i + d;
      if (j >= 0 && j < state.gallery.length) [state.gallery[i], state.gallery[j]] = [state.gallery[j], state.gallery[i]];
    }
    renderGallery();
  }

  /* ---------- Colors: picker + code box + name, kept in sync ---------- */
  const NAMED_COLORS = [
    ["Black", "#111111"], ["White", "#ffffff"], ["Grey", "#808080"], ["Silver", "#c0c0c0"], ["Cream", "#f5e6cc"], ["Beige", "#d9c3a0"],
    ["Brown", "#7b4b2a"], ["Maroon", "#800020"], ["Red", "#d32f2f"], ["Pink", "#f48fb1"], ["Hot Pink", "#e91e8c"], ["Peach", "#ffcba4"],
    ["Orange", "#f57c00"], ["Mustard", "#d4a017"], ["Yellow", "#f9d71c"], ["Lime", "#a4c639"], ["Green", "#2e9e4f"], ["Olive", "#708238"],
    ["Teal", "#008080"], ["Turquoise", "#30d5c8"], ["Sky Blue", "#87ceeb"], ["Blue", "#1e63d0"], ["Navy", "#1f2a5c"], ["Purple", "#7b3fa0"],
    ["Lavender", "#b39ddb"], ["Magenta", "#c2185b"],
  ];
  // Accepts "#abc", "abc", "#aabbcc", "aabbcc"; returns "#aabbcc" or null.
  function normalizeHex(value) {
    let s = String(value || "").trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(s)) s = [...s].map((c) => c + c).join("");
    return /^[0-9a-f]{6}$/i.test(s) ? `#${s.toLowerCase()}` : null;
  }
  function nearestColorName(hex) {
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const [r, g, b] = rgb(hex);
    let best = NAMED_COLORS[0][0], bestDist = Infinity;
    for (const [name, h] of NAMED_COLORS) {
      const [r2, g2, b2] = rgb(h);
      const dist = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
      if (dist < bestDist) { bestDist = dist; best = name; }
    }
    return best;
  }
  /* ----- Variants: one card per color with its own photos and stock ----- */
  const MAX_VARIANT_PHOTOS = 8;
  const variantsOfProduct = (p) => (Array.isArray(p?.product_variants) ? [...p.product_variants] : [])
    .sort((a, b) => (a.sort || 0) - (b.sort || 0))
    .map((v) => ({ id: v.id, hex: v.hex, name: v.name || "", stock: v.stock ?? 0, can_restock: v.can_restock !== false,
      items: (Array.isArray(v.images) ? v.images : []).map((url) => ({ url, preview: url })) }));
  const stockInt = (v) => Math.max(0, parseInt(v, 10) || 0);

  function setVariants(list) {
    for (const v of state.variants) for (const g of v.items) if (g.file) URL.revokeObjectURL(g.preview);
    state.variants = list;
    renderVariants();
  }
  function variantHtml(v, i) {
    const hex = normalizeHex(v.hex) || "#800020";
    const thumbs = v.items.map((g, k) => `<div class="g-item"><img src="${esc(g.preview)}" alt="Photo ${k + 1}">${k === 0 ? '<span class="g-main">Main</span>' : ""}
        <div class="g-acts">
          <button type="button" class="g" data-vmain="${i}:${k}" title="Make main photo" aria-label="Make main photo" ${k === 0 ? "disabled" : ""}>★</button>
          <button type="button" class="g" data-vmove="${i}:${k}:-1" aria-label="Move left" ${k === 0 ? "disabled" : ""}>‹</button>
          <button type="button" class="g" data-vmove="${i}:${k}:1" aria-label="Move right" ${k === v.items.length - 1 ? "disabled" : ""}>›</button>
          <button type="button" class="d" data-vgdel="${i}:${k}" aria-label="Remove photo">×</button>
        </div></div>`).join("");
    return `<div class="vcard" data-vi="${i}">
      <div class="crow">
        <input type="color" class="c-pick" value="${hex}" aria-label="Pick a color">
        <input type="text" class="c-hex" value="${esc(v.hex || hex)}" maxlength="7" placeholder="#800020" aria-label="Color code" spellcheck="false">
        <input type="text" class="c-name" value="${esc(v.name)}" placeholder="${esc(nearestColorName(hex))}" aria-label="Color name (optional)">
        <input type="number" class="c-stock" value="${stockInt(v.stock)}" min="0" step="1" aria-label="Stock of this color">
        <button type="button" class="d c-del" data-vrm="${i}" aria-label="Remove this color">×</button>
      </div>
      <label class="v-restock">When this color's stock is 0
        <select class="c-restock" aria-label="When this color's stock is 0">
          <option value="1" ${v.can_restock === false ? "" : "selected"}>Can arrange on request</option>
          <option value="0" ${v.can_restock === false ? "selected" : ""}>Currently unavailable</option>
        </select></label>
      <div class="gallery">${thumbs}</div>
      <input type="file" class="v-file" data-vfile="${i}" accept="image/*" multiple aria-label="Photos of this color">
    </div>`;
  }
  function renderVariants() {
    $("#variant-rows").innerHTML = state.variants.map(variantHtml).join("");
    updateTotalStock();
  }
  function readVariantFields() {                      // copy what was typed back into state before a re-render
    document.querySelectorAll("#variant-rows .vcard").forEach((card, i) => {
      const v = state.variants[i];
      if (!v) return;
      v.hex = card.querySelector(".c-hex").value;
      v.name = card.querySelector(".c-name").value;
      v.stock = card.querySelector(".c-stock").value;
      v.can_restock = card.querySelector(".c-restock").value === "1";
    });
  }
  function updateTotalStock() {                       // with colors, the product's stock is the sum of its colors
    const field = $("#ps2");
    const has = state.variants.length > 0;
    field.readOnly = has;
    $("#prs-wrap").hidden = has;                       // with colors, "can we arrange it" is set per color
    $("#stock-note").textContent = has ? "(total of all colors)" : "";
    if (has) field.value = [...document.querySelectorAll("#variant-rows .c-stock")].reduce((s, el) => s + stockInt(el.value), 0);
  }
  function syncColorRow(row, source) {
    const pick = row.querySelector(".c-pick"), hexInput = row.querySelector(".c-hex"), name = row.querySelector(".c-name");
    if (source === "picker") hexInput.value = pick.value;
    const hex = normalizeHex(hexInput.value);
    hexInput.setAttribute("aria-invalid", String(!hex));
    if (hex) { if (source === "text") pick.value = hex; name.placeholder = nearestColorName(hex); }
  }
  function collectVariants() {
    readVariantFields();
    const seen = new Set();
    return state.variants.map((v, i) => {
      const hex = normalizeHex(v.hex);
      if (!hex) throw new Error(`Color ${i + 1}: "${v.hex}" is not a valid color code. Use a code like #800020.`);
      if (seen.has(hex)) throw new Error(`The color ${hex} is added twice.`);
      seen.add(hex);
      const name = String(v.name || "").trim() || nearestColorName(hex);
      if (!v.items.length) throw new Error(`The color "${name}" needs at least one photo.`);
      return { id: v.id || null, hex, name, stock: stockInt(v.stock), can_restock: v.can_restock !== false, items: v.items, sort: i };
    });
  }
  function onVariantClick(e) {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;
    readVariantFields();
    if (d.vrm != null) {
      const [gone] = state.variants.splice(Number(d.vrm), 1);
      for (const g of gone.items) if (g.file) URL.revokeObjectURL(g.preview);
    } else if (d.vmain != null || d.vmove != null || d.vgdel != null) {
      const [vi, k, dir] = (d.vmain ?? d.vmove ?? d.vgdel).split(":").map(Number);
      const items = state.variants[vi].items;
      if (d.vmain != null) items.unshift(items.splice(k, 1)[0]);
      else if (d.vgdel != null) { const [rm] = items.splice(k, 1); if (rm.file) URL.revokeObjectURL(rm.preview); }
      else if (k + dir >= 0 && k + dir < items.length) [items[k], items[k + dir]] = [items[k + dir], items[k]];
    } else return;
    renderVariants();
  }
  const colorDots = (variants) => (variants || []).filter((v) => normalizeHex(v?.hex))
    .map((v) => `<span class="dot" style="background:${normalizeHex(v.hex)}" title="${esc(v.name)}"></span>`).join("");

  // crypto.randomUUID only exists on https or localhost; this also works when the page is opened via an IP address.
  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Product and category photos are scaled down (max 1600 px, JPEG) before upload to save storage and loading time.
  async function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return file;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size <= 400 * 1024) return file;            // already small
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);   // JPEG has no transparency
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob || (blob.size >= file.size && scale === 1)) return file;
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch { return file; }
  }

  async function uploadImage(original, folder) {
    const file = folder === "products" || folder === "categories" ? await shrinkImage(original) : original;   // logos/banners stay untouched
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${currentBrand()?.slug || "misc"}/${folder}/${uid()}.${ext}`;
    const { error } = await sb.storage.from("products").upload(path, file, { contentType: file.type });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    return sb.storage.from("products").getPublicUrl(path).data.publicUrl;
  }

  /* ---------- Render ---------- */
  function render() {
    $("#brand").innerHTML = state.brands.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("") || '<option value="">No brand yet</option>';
    $("#brand").value = state.bid || "";
    if (!state.bid) showTab("b");

    $("#form-holder").append($("#pf"));      // rescue the product form before the list is rebuilt
    $("#cat-list").innerHTML = state.cats.map(categoryHtml).join("") || '<p class="muted">No categories yet. Use “+ Add category”.</p>';
    if (state.pform) placeProductForm();
    fillBrandForm(currentBrand());
  }

  function categoryHtml(c) {
    const items = state.prods.filter((p) => p.category_id === c.id);
    const open = state.openId === c.id;
    const thumb = c.image_url ? `<img src="${esc(c.image_url)}" alt="">` : '<div class="ph"></div>';
    const pageCount = Math.max(1, Math.ceil(items.length / ADMIN_PAGE_SIZE));
    const page = Math.min(state.pages[c.id] || 1, pageCount);
    const visible = items.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE);
    const pager = pageCount > 1 ? `<div class="apager">
        <button type="button" class="g" data-ppage="${c.id}:${page - 1}" ${page === 1 ? "disabled" : ""}>‹ Prev</button>
        <span>Page ${page} of ${pageCount}</span>
        <button type="button" class="g" data-ppage="${c.id}:${page + 1}" ${page === pageCount ? "disabled" : ""}>Next ›</button></div>` : "";
    const rows = visible.map((p) => `<tr><td>${photosOf(p)[0] ? `<img src="${esc(photosOf(p)[0])}" alt="">` : ""}</td>
      <td><b>${esc(p.name)}</b><br><small>${esc(p.name_ur)}</small>${p.product_variants?.length ? `<br>${colorDots(p.product_variants)}` : ""}</td>
      <td>${p.discounted_price ? `<s>${p.price}</s> <b>${p.discounted_price}</b>` : (p.price ?? "—")}</td>
      <td>${p.product_variants?.length
        ? `<b title="Total of all colors – edit the colors inside the product">${p.product_variants.reduce((s, v) => s + stockInt(v.stock), 0)}</b><span class="muted"> · ${p.product_variants.length} colors</span>`
        : `<input class="qty" type="number" min="0" step="1" value="${Number(p.stock) || 0}" data-stock="${p.id}" aria-label="Stock quantity">`}<span class="tag-out" ${Number(p.stock) > 0 || p.product_variants?.length ? "hidden" : ""}>Out of stock · ${p.can_restock === false ? "unavailable" : "on request"}</span></td>
      <td class="a"><button type="button" class="g" data-ep="${p.id}">Edit</button><button type="button" class="d" data-dp="${p.id}">Delete</button></td></tr>`).join("");
    return `<div class="cat">
      <div class="cat-head" data-toggle="${c.id}">${thumb}
        <div class="grow"><b>${esc(c.name)}</b><br><small>${esc(c.name_ur)} · ${items.length} product${items.length === 1 ? "" : "s"}</small></div>
        <div class="acts">
          <button type="button" data-addp="${c.id}">+ Add product</button>
          <button type="button" class="g" data-ec="${c.id}">Edit</button>
          <button type="button" class="d" data-dc="${c.id}">Delete</button>
          <span class="chev">${open ? "▴" : "▾"}</span>
        </div>
      </div>
      <div class="cat-body" ${open ? "" : "hidden"}>
        <div id="slot-${c.id}"></div>
        ${items.length ? `<table><thead><tr><th></th><th>Product</th><th>Price</th><th>Stock</th><th></th></tr></thead><tbody>${rows}</tbody></table>${pager}`
                       : '<p class="muted">No products yet. Use “+ Add product”.</p>'}
      </div></div>`;
  }

  /* ---------- Brand ---------- */
  const BRAND_TEXT = { "#bn": "name", "#bsl": "slug", "#bu": "name_ur", "#bsg": "slogan", "#bw": "whatsapp", "#bph": "phone",
    "#bad": "address", "#bat": "about_title", "#bab": "about_text", "#bft": "footer_text", "#brs": "restock_note" };
  const BRAND_IMAGES = [["#f-logo", "#pv-logo", "logo_url", "logo"], ["#f-banner", "#pv-banner", "banner_url", "banner"], ["#f-mobile", "#pv-mobile", "banner_mobile_url", "banner"]];

  function fillBrandForm(b = {}) {
    $("#bf").reset();
    $("#bid").value = b.id || "";
    for (const [sel, col] of Object.entries(BRAND_TEXT)) $(sel).value = b[col] || "";
    $("#bpk").value = (b.perks || []).join("\n");
    for (const [, pv, col] of BRAND_IMAGES) { $(pv).hidden = !b[col]; if (b[col]) $(pv).src = b[col]; }
    $("#bdel").hidden = !b.id;
  }

  async function saveBrand(e) {
    e.preventDefault();
    const id = $("#bid").value;
    const row = {};
    for (const [sel, col] of Object.entries(BRAND_TEXT)) row[col] = orNull(val(sel));
    row.name = val("#bn"); row.slug = val("#bsl");
    row.whatsapp = orNull($("#bw").value.replace(/\D/g, ""));
    row.perks = val("#bpk").split("\n").map((s) => s.trim()).filter(Boolean);
    try {
      const existing = currentBrand() || {};
      for (const [input, , col, folder] of BRAND_IMAGES) {
        const file = $(input).files[0];
        if (file) row[col] = await uploadImage(file, folder);
        else if (id) row[col] = existing[col] ?? null;
      }
    } catch (err) { return say(err.message); }
    if (id) {
      const { error } = await sb.from("brands").update(row).eq("id", id);
      if (error) return say(error.message);
    } else {
      const { data, error } = await sb.from("brands").insert(row).select().single();
      if (error) return say(error.message);
      state.bid = data.id;
      try { localStorage.setItem("admin_brand", state.bid); } catch { /* ignore */ }
    }
    say("Brand saved.", true);
    load();
  }

  async function deleteBrand() {
    const b = currentBrand();
    if (!b || !confirm(`Delete brand "${b.name}" with ALL its categories and products?`)) return;
    const { error } = await sb.from("brands").delete().eq("id", b.id);
    if (error) return say(error.message);
    state.bid = null;
    load();
  }

  /* ---------- Categories ---------- */
  function openCategoryForm(c = null) {
    $("#cf").reset();
    $("#cid").value = c?.id || ""; $("#cimg").value = c?.image_url || "";
    $("#cf-title").textContent = c ? "Edit category" : "Add category";
    if (c) { $("#cn").value = c.name; $("#cu").value = c.name_ur || ""; $("#ct").value = c.tagline || ""; $("#co").value = c.sort; }
    $("#pv-cat").hidden = !c?.image_url;
    if (c?.image_url) $("#pv-cat").src = c.image_url;
    $("#cf").hidden = false; $("#cn").focus();
    $("#cf").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function closeCategoryForm() { $("#cf").reset(); $("#cid").value = ""; $("#cimg").value = ""; $("#cf").hidden = true; }

  async function saveCategory(e) {
    e.preventDefault();
    let image_url = $("#cimg").value || null;
    const file = $("#cpic").files[0];
    try { if (file) image_url = await uploadImage(file, "categories"); } catch (err) { return say(err.message); }
    const row = { name: val("#cn"), name_ur: val("#cu"), tagline: val("#ct"), sort: Number($("#co").value) || 0, image_url };
    const id = $("#cid").value;
    const { error } = id ? await sb.from("categories").update(row).eq("id", id) : await sb.from("categories").insert({ ...row, brand_id: state.bid });
    if (error) return say(error.message);
    closeCategoryForm(); say("Category saved.", true); load();
  }

  /* ---------- Products (form is shown inside its category) ---------- */
  function openProductForm(catId, product = null) {
    state.openId = catId;
    state.pform = { catId, id: product?.id || null };
    render();
  }

  function placeProductForm() {
    const { catId, id } = state.pform;
    const slot = $(`#slot-${catId}`);
    if (!slot) { state.pform = null; return; }
    const p = id ? state.prods.find((x) => x.id === id) : null;
    const form = $("#pf");
    form.reset();
    $("#pcat").value = catId; $("#pid").value = p?.id || "";
    $("#pf-title").textContent = p ? "Edit product" : "Add product";
    if (p) {
      $("#pn").value = p.name; $("#pu").value = p.name_ur || ""; $("#pd").value = p.description || "";
      $("#pp").value = p.price ?? ""; $("#pd2").value = p.discounted_price ?? ""; $("#ps2").value = Number(p.stock) || 0; $("#prs").value = p.can_restock === false ? "0" : "1";
    }
    setVariants(variantsOfProduct(p));
    setGallery(p ? photosOf(p).map((url) => ({ url, preview: url })) : []);
    slot.append(form);
    $("#pn").focus();
    form.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function closeProductForm() {
    state.pform = null;
    setVariants([]);
    setGallery([]);
    $("#pf").reset(); $("#pid").value = "";
    $("#form-holder").append($("#pf"));
  }

  const must = ({ error, data }) => { if (error) throw new Error(error.message); return data; };
  const uploadItems = async (items) => {             // new files are uploaded; saved photos keep their URL; order is preserved
    const urls = [];
    for (const item of items) urls.push(item.file ? await uploadImage(item.file, "products") : item.url);
    return urls;
  };

  async function syncVariants(productId, variants) {
    const original = state.prods.find((p) => p.id === productId)?.product_variants || [];
    const keep = new Set(variants.filter((v) => v.id).map((v) => v.id));
    const removed = original.map((v) => v.id).filter((vid) => !keep.has(vid));
    if (removed.length) must(await sb.from("product_variants").delete().in("id", removed));
    const rowOf = (v) => ({ product_id: productId, name: v.name, hex: v.hex, images: v.images, stock: v.stock, can_restock: v.can_restock, sort: v.sort });
    for (const v of variants.filter((x) => x.id)) must(await sb.from("product_variants").update(rowOf(v)).eq("id", v.id));
    const fresh = variants.filter((v) => !v.id).map(rowOf);
    if (fresh.length) must(await sb.from("product_variants").insert(fresh));
  }

  async function saveProduct(e) {
    e.preventDefault();
    let variants;
    try { variants = collectVariants(); } catch (err) { return say(err.message); }
    if (!variants.length && !state.gallery.length) return say("Add at least one product photo.");
    const price = Number($("#pp").value);
    const discounted = $("#pd2").value === "" ? null : Number($("#pd2").value);
    if (discounted != null && discounted >= price) return say("Discounted price must be lower than the price.");
    const submit = $("#pf button[type=submit]");
    submit.disabled = true;
    say("Saving…");
    try {
      const images = await uploadItems(state.gallery);
      for (const v of variants) v.images = await uploadItems(v.items);
      const row = {
        category_id: $("#pcat").value, name: val("#pn"), name_ur: val("#pu"), description: val("#pd"),
        price, discounted_price: discounted,
        image_url: images[0] || variants[0]?.images[0] || null,   // tile photo: first common photo, else the first color's main photo
        images, colors: [],
        stock: variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : stockInt($("#ps2").value),
        can_restock: variants.length ? variants.every((v) => v.can_restock) : $("#prs").value === "1",
      };
      const id = $("#pid").value;
      let productId = id;
      if (id) must(await sb.from("products").update(row).eq("id", id));
      else productId = must(await sb.from("products").insert(row).select("id").single()).id;
      await syncVariants(productId, variants);
    } catch (err) { say(err.message); return; }
    finally { submit.disabled = false; }
    closeProductForm(); say("Product saved.", true); load();
  }

  /* ---------- Quick stock edit (inline number in the product list) ---------- */
  async function onStockChange(e) {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.stock) return;
    const stock = Math.max(0, parseInt(input.value, 10) || 0);
    const { error } = await sb.from("products").update({ stock }).eq("id", input.dataset.stock);
    if (error) return say(error.message);
    const p = state.prods.find((x) => x.id === input.dataset.stock);
    if (p) p.stock = stock;
    input.value = stock;
    input.closest("td").querySelector(".tag-out").hidden = stock > 0;
    say("Stock updated.", true);
  }

  /* ---------- Events ---------- */
  async function onListClick(e) {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const btn = target.closest("button[data-ec],button[data-dc],button[data-addp],button[data-ep],button[data-dp],button[data-ppage]");
    if (btn) {
      const d = btn.dataset;
      if (d.ppage) {
        const [catId, n] = d.ppage.split(":");
        state.pages[catId] = Number(n);
        render();
      } else if (d.ec) { openCategoryForm(state.cats.find((x) => x.id === d.ec)); }
      else if (d.addp) { openProductForm(d.addp); }
      else if (d.ep) { const p = state.prods.find((x) => x.id === d.ep); openProductForm(p.category_id, p); }
      else if (d.dc && confirm("Delete this category AND all its products?")) {
        const { error } = await sb.from("categories").delete().eq("id", d.dc);
        error ? say(error.message) : load();
      } else if (d.dp && confirm("Delete this product?")) {
        const { error } = await sb.from("products").delete().eq("id", d.dp);
        error ? say(error.message) : load();
      }
      return;
    }
    const head = target.closest("[data-toggle]");
    if (head) {
      state.openId = state.openId === head.dataset.toggle ? null : head.dataset.toggle;
      if (state.pform && state.pform.catId !== state.openId) closeProductForm();
      render();
    }
  }

  $("#in").addEventListener("click", signIn);
  $("#pw").addEventListener("keydown", (e) => { if (e.key === "Enter") signIn(); });
  $("#out").addEventListener("click", signOut);
  $("#tb").addEventListener("click", () => showTab("b"));
  $("#tc").addEventListener("click", () => state.bid && showTab("c"));
  $("#brand").addEventListener("change", () => {
    closeCategoryForm(); closeProductForm(); state.openId = null;
    state.bid = $("#brand").value;
    try { localStorage.setItem("admin_brand", state.bid); } catch { /* ignore */ }
    load();
  });
  $("#bnew").addEventListener("click", () => { fillBrandForm({}); $("#bn").focus(); });
  $("#bdel").addEventListener("click", deleteBrand);
  $("#bf").addEventListener("submit", saveBrand);
  $("#cf").addEventListener("submit", saveCategory);
  $("#pf").addEventListener("submit", saveProduct);
  $("#cx").addEventListener("click", closeCategoryForm);
  $("#px").addEventListener("click", closeProductForm);
  $("#pf2").addEventListener("change", (e) => { addPhotos([...e.target.files]); e.target.value = ""; });
  $("#gallery").addEventListener("click", onGalleryClick);
  $("#color-add").addEventListener("click", () => {
    readVariantFields();
    state.variants.push({ id: null, hex: "#800020", name: "", stock: 0, can_restock: true, items: [] });
    renderVariants();
  });
  $("#variant-rows").addEventListener("input", (e) => {
    const row = e.target.closest(".crow");
    if (!row) return;
    if (e.target.classList.contains("c-pick")) syncColorRow(row, "picker");
    else if (e.target.classList.contains("c-hex")) syncColorRow(row, "text");
    else if (e.target.classList.contains("c-stock")) updateTotalStock();
  });
  $("#variant-rows").addEventListener("click", onVariantClick);
  $("#variant-rows").addEventListener("change", (e) => {          // add photos to one color
    const input = e.target.closest(".v-file");
    if (!input) return;
    readVariantFields();
    const v = state.variants[Number(input.dataset.vfile)];
    for (const file of input.files) {
      if (v.items.length >= MAX_VARIANT_PHOTOS) { say(`Maximum ${MAX_VARIANT_PHOTOS} photos per color.`); break; }
      v.items.push({ file, preview: URL.createObjectURL(file) });
    }
    renderVariants();
  });
  $("#cadd").addEventListener("click", () => openCategoryForm());
  $("#cat-list").addEventListener("click", onListClick);
  $("#cat-list").addEventListener("change", onStockChange);

  start();
})();
