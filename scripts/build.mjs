// Builds the public site into _site/: one real page per route and per live plan,
// with its own title, description, preview image and structured data, plus sitemap.xml and robots.txt.
// Run by .github/workflows/deploy.yml on every push and every 30 minutes, so newly approved plans appear.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";

const SITE = "https://housedesign.ph";
const SB_URL = "https://zlvekoinutpgzgfiantf.supabase.co";
const SB_KEY = "sb_publishable_NKPdvJ8Ay8FFTTVJ51tyDg_7H9HHDEq"; // public key; the database rules decide what it can read
const OUT = "_site";
const ASSETS = ["favicon.svg", "apple-touch-icon.png", "og-image.png", "gcash-qr.png", "CNAME", ".nojekyll"];

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const peso = n => "₱" + Math.round(n).toLocaleString("en-PH");
const template = readFileSync("index.html", "utf8");

function page({ title, desc, path, robots = "index,follow", image = SITE + "/og-image.png", imageAlt = "HouseDesign.ph", jsonld = null, body = "" }) {
  let h = template;
  const set = (re, val) => { if (!re.test(h)) throw new Error("template is missing " + re); h = h.replace(re, val); };
  set(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  set(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`);
  set(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
  set(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`);
  set(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${SITE}${path}">`);
  set(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image)}">\n<meta property="og:image:alt" content="${esc(imageAlt)}">`);
  set(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${SITE}${path}">`);
  set(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${robots}">`);
  if (jsonld) h = h.replace("</head>", `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>\n</head>`);
  if (body) set(/<main id="app"><\/main>/, `<main id="app">${body}</main>`);
  return h;
}
function write(rel, html) {
  const f = join(OUT, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, html);
}

async function liveListings() {
  if (process.env.LISTINGS_FILE) return JSON.parse(readFileSync(process.env.LISTINGS_FILE, "utf8")); // local testing only
  const sel = "slug,name,style,storeys,floor_area,lot_w,lot_d,beds,baths,firewall,description,price_complete,offers_sealed,price_sealed,updated_at,sellers(shop_name,profession,prc_no,place,status),listing_files(slot,kind,path)";
  const url = `${SB_URL}/rest/v1/listings?select=${encodeURIComponent(sel)}&status=eq.live&order=updated_at.desc`;
  try {
    const r = await fetch(url, { headers: { apikey: SB_KEY } });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${await r.text()}`);
    const rows = await r.json();
    return rows.filter(l => l.sellers && l.sellers.status === "approved" && /^[a-z0-9-]+$/.test(l.slug));
  } catch (e) {
    console.warn("Could not load live listings, building without plan pages:", e.message);
    return [];
  }
}
const fileOf = (l, slot) => (l.listing_files || []).find(x => x.kind === "image" && x.slot === slot);
const encPath = p => p.split("/").map(encodeURIComponent).join("/");
// resized copy for previews (1200 px)
const img = (l, slot) => { const f = fileOf(l, slot); return f ? `${SB_URL}/storage/v1/render/image/public/listing-images/${encPath(f.path)}?width=1200&quality=82` : null; };
// the watermarked public copy itself (descriptive file name) for the image sitemap and structured data
const imgRaw = (l, slot) => { const f = fileOf(l, slot); return f ? `${SB_URL}/storage/v1/object/public/listing-images/${encPath(f.path)}` : null; };
const SLOTS = [["R1", "Exterior perspective"], ["R2", "Living and dining area"], ["R3", "Kitchen"], ["R4", "Bedroom"], ["R5", "Interior"], ["FP", "Floor plan"]];
const altFor = (l, label) => `${label} of ${l.name}, a ${l.storeys}-storey ${l.style} house plan for a ${l.lot_w} × ${l.lot_d} m lot`;

const ROUTES = {
  browse: ["Browse House Plans by Lot Size | HouseDesign.ph", "Find a house plan that fits your lot. Filter complete plan sets from PRC-licensed architects by lot width and depth, style, storeys and bedrooms."],
  "how-it-works": ["How Buying a House Plan Works | HouseDesign.ph", "Preview every sheet, pay by GCash, and download your complete plan set once payment is confirmed, or order a signed and sealed copy delivered by LBC."],
  sell: ["Sell Your House Plans | HouseDesign.ph", "PRC-licensed architects and civil engineers: open a shop, list complete plan sets, set your own prices and get paid every Monday."],
  waitlist: ["Join the Waitlist | HouseDesign.ph", "Get a launch discount on your first house plan, or apply as one of the first 50 Pioneer Sellers."],
  terms: ["Terms of Service | HouseDesign.ph", "The rules for buying and selling house plans on HouseDesign.ph: licence to build one house, GCash payments, seller duties and commission."],
  refunds: ["Refund Policy | HouseDesign.ph", "When you can get a refund or cancel a house plan order on HouseDesign.ph, and how to ask."],
  privacy: ["Privacy Policy | HouseDesign.ph", "How HouseDesign.ph collects, uses and protects your personal information under the Data Privacy Act of 2012 (RA 10173)."],
};
const PRIVATE = { "seller-center": "Seller Center | HouseDesign.ph", admin: "Admin | HouseDesign.ph", "sign-in": "Sign in | HouseDesign.ph", "reset-password": "Reset password | HouseDesign.ph", checkout: "Checkout | HouseDesign.ph", orders: "My orders | HouseDesign.ph" };

const listings = await liveListings();
if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT, { recursive: true });
const today = new Date().toISOString().slice(0, 10);
const urls = [{ loc: "/", lastmod: today }];

// home
const planCard = l => { const m = img(l, "R1");
  return `<li><a href="/plans/${l.slug}">${m ? `<img src="${esc(m)}" alt="${esc(altFor(l, "Exterior perspective"))}" width="400" loading="lazy" style="max-width:100%;height:auto"><br>` : ""}${esc(l.name)}</a>: ${esc(l.style)}, ${l.storeys}-storey, ${l.floor_area} sqm floor area, ${l.beds} bedrooms, for a ${l.lot_w} × ${l.lot_d} m lot, from ${peso(l.price_complete)}</li>`; };
const planLinks = listings.map(planCard).join("");
write("index.html", page({
  title: "HouseDesign.ph | House Plans from PRC-Licensed Filipino Architects",
  desc: "Browse and buy complete house plans from PRC-licensed Filipino architects. Pay by GCash and download the full set, or order signed and sealed copies shipped by LBC.",
  path: "/",
  jsonld: { "@context": "https://schema.org", "@graph": [
    { "@type": "WebSite", "@id": SITE + "/#website", name: "HouseDesign.ph", url: SITE + "/", inLanguage: "en-PH", publisher: { "@id": SITE + "/#org" } },
    { "@type": "Organization", "@id": SITE + "/#org", name: "HouseDesign.ph", url: SITE + "/", logo: SITE + "/apple-touch-icon.png", areaServed: "PH",
      description: "Online marketplace for complete house plans from PRC-licensed Filipino architects and civil engineers." } ] },
  body: `<div class="wrap" style="padding-block:48px"><h1>House plans from PRC-licensed Filipino architects</h1>
    <p>Complete architectural, structural, electrical and plumbing plans, ready the day you buy.</p>
    <p><a href="/browse">Browse plans</a> · <a href="/how-it-works">How it works</a> · <a href="/sell">Sell your plans</a></p>
    ${planLinks ? `<ul>${planLinks}</ul>` : ""}</div>`,
}));

// public routes
for (const [k, [title, desc]] of Object.entries(ROUTES)) {
  const extra = k === "browse" && planLinks ? `<h2>Verified house plans</h2><ul>${planLinks}</ul>` : "";
  write(`${k}.html`, page({ title, desc, path: `/${k}`, body: `<div class="wrap" style="padding-block:48px"><h1>${esc(title.split(" | ")[0])}</h1><p>${esc(desc)}</p>${extra}</div>` }));
  urls.push({ loc: `/${k}`, lastmod: today });
}
// private routes: served, never indexed
for (const [k, title] of Object.entries(PRIVATE)) {
  write(`${k}.html`, page({ title, desc: "HouseDesign.ph account area.", path: `/${k}`, robots: "noindex,nofollow" }));
}

// one page per live plan
for (const l of listings) {
  const s = l.sellers, path = `/plans/${l.slug}`, main = img(l, "R1");
  const title = `${l.name}: ${l.storeys}-Storey ${l.style} House Plan, ${l.floor_area} sqm | HouseDesign.ph`;
  const desc = `${l.storeys}-storey ${l.style.toLowerCase()} house plan by ${s.shop_name}: ${l.floor_area} sqm floor area, ${l.beds} bedrooms, ${l.baths} toilets and baths, for lots from ${l.lot_w} × ${l.lot_d} m${l.firewall ? ", firewall ready" : ""}. Complete plans from ${peso(l.price_complete)}.`;
  const pics = SLOTS.map(([k, label]) => ({ k, label, url: img(l, k), raw: imgRaw(l, k), alt: altFor(l, label) })).filter(x => x.url);
  const offers = [{ "@type": "Offer", name: "Complete Plans", url: SITE + path, priceCurrency: "PHP", price: String(l.price_complete), availability: "https://schema.org/InStock", seller: { "@type": "Organization", name: s.shop_name } }];
  if (l.offers_sealed && l.price_sealed) offers.push({ "@type": "Offer", name: "Signed & Sealed, shipped by LBC", url: SITE + path, priceCurrency: "PHP", price: String(l.price_sealed), availability: "https://schema.org/InStock", seller: { "@type": "Organization", name: s.shop_name } });
  const prop = (name, value, unit) => ({ "@type": "PropertyValue", name, value, ...(unit ? { unitText: unit } : {}) });
  write(`plans/${l.slug}.html`, page({
    title, desc, path, image: main || undefined, imageAlt: pics[0]?.alt || l.name,
    jsonld: { "@context": "https://schema.org", "@graph": [
      { "@type": "Product", "@id": SITE + path + "#plan", name: `${l.name} house plan`, sku: l.slug, category: "House plans", url: SITE + path,
        description: l.description || desc,
        image: pics.length ? pics.map(p => ({ "@type": "ImageObject", contentUrl: p.raw, url: p.url, caption: p.alt })) : undefined,
        brand: { "@type": "Brand", name: s.shop_name },
        additionalProperty: [prop("Style", l.style), prop("Storeys", l.storeys), prop("Floor area", l.floor_area, "sqm"), prop("Bedrooms", l.beds), prop("Toilets and baths", l.baths),
          prop("Minimum lot", `${l.lot_w} × ${l.lot_d}`, "m"), prop("Firewall ready", l.firewall ? "Yes" : "No"),
          prop("Includes", "Architectural, structural, electrical and plumbing plans (PDF)")],
        offers },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: "Browse plans", item: SITE + "/browse" },
        { "@type": "ListItem", position: 3, name: l.name, item: SITE + path } ] } ] },
    body: `<div class="wrap" style="padding-block:48px">
      <nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/browse">Browse plans</a> / ${esc(l.name)}</nav>
      <h1>${esc(l.name)}</h1>
      <p>${l.storeys}-storey ${esc(l.style)} house plan by ${esc(s.shop_name)}, PRC-licensed ${esc(s.profession.toLowerCase())}, ${esc(s.place)}.</p>
      ${pics.map(p => `<figure><img src="${esc(p.url)}" alt="${esc(p.alt)}" width="1200" loading="lazy" style="max-width:100%;height:auto"><figcaption>${esc(p.label)}</figcaption></figure>`).join("")}
      <h2>Plan details</h2>
      <ul><li>Style: ${esc(l.style)}</li><li>Storeys: ${l.storeys}</li><li>Floor area: ${l.floor_area} sqm</li><li>Bedrooms: ${l.beds}</li><li>Toilets and baths: ${l.baths}</li>
        <li>Minimum lot: ${l.lot_w} × ${l.lot_d} m</li><li>Firewall ready: ${l.firewall ? "Yes" : "No"}</li></ul>
      <h2>What's included</h2>
      <ul><li>Architectural, structural, electrical and plumbing plans, each as its own PDF</li><li>Full-resolution renders</li>
        <li>Complete Plans: ${peso(l.price_complete)}</li>${l.offers_sealed ? `<li>Signed &amp; Sealed, shipped by LBC: ${peso(l.price_sealed)}</li>` : ""}</ul>
      ${l.description ? `<h2>About this plan</h2><p>${esc(l.description)}</p>` : ""}
      <p><a href="/browse">See more house plans</a></p></div>`,
  }));
  urls.push({ loc: path, lastmod: (l.updated_at || today).slice(0, 10), images: pics.map(p => p.raw) });
}

// fallback for sample plans and unknown addresses: the app still works, search engines skip it
write("404.html", page({ title: "HouseDesign.ph", desc: "House plans from PRC-licensed Filipino architects.", path: "/", robots: "noindex,follow" }));

const xesc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.map(u => `  <url><loc>${SITE}${u.loc}</loc><lastmod>${u.lastmod}</lastmod>${(u.images || []).map(i => `<image:image><image:loc>${xesc(i)}</image:loc></image:image>`).join("")}</url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /seller-center\nDisallow: /sign-in\nDisallow: /reset-password\nDisallow: /checkout\nDisallow: /orders\n\nSitemap: ${SITE}/sitemap.xml\n`);
for (const a of ASSETS) if (existsSync(a)) copyFileSync(a, join(OUT, a));
console.log(`Built ${listings.length} plan page(s), ${urls.length} sitemap URL(s).`);
