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

function page({ title, desc, path, robots = "index,follow", image = SITE + "/og-image.png", jsonld = null, body = "" }) {
  let h = template;
  const set = (re, val) => { if (!re.test(h)) throw new Error("template is missing " + re); h = h.replace(re, val); };
  set(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  set(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`);
  set(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
  set(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`);
  set(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${SITE}${path}">`);
  set(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image)}">`);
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
const img = (l, slot) => {
  const f = (l.listing_files || []).find(x => x.kind === "image" && x.slot === slot);
  return f ? `${SB_URL}/storage/v1/render/image/public/listing-images/${f.path.split("/").map(encodeURIComponent).join("/")}?width=1200&quality=82` : null;
};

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
const planLinks = listings.map(l => `<li><a href="/plans/${l.slug}">${esc(l.name)}</a>: ${esc(l.style)}, ${l.storeys}-storey, ${l.floor_area} sqm, from ${peso(l.price_complete)}</li>`).join("");
write("index.html", page({
  title: "HouseDesign.ph | House Plans from PRC-Licensed Filipino Architects",
  desc: "Browse and buy complete house plans from PRC-licensed Filipino architects. Instant download after payment, or signed and sealed copies shipped by LBC.",
  path: "/",
  jsonld: { "@context": "https://schema.org", "@graph": [
    { "@type": "WebSite", name: "HouseDesign.ph", url: SITE + "/" },
    { "@type": "Organization", name: "HouseDesign.ph", url: SITE + "/", logo: SITE + "/apple-touch-icon.png" } ] },
  body: `<div class="wrap" style="padding-block:48px"><h1>House plans from PRC-licensed Filipino architects</h1>
    <p>Complete architectural, structural, electrical and plumbing plans, ready the day you buy.</p>
    <p><a href="/browse">Browse plans</a> · <a href="/how-it-works">How it works</a> · <a href="/sell">Sell your plans</a></p>
    ${planLinks ? `<ul>${planLinks}</ul>` : ""}</div>`,
}));

// public routes
for (const [k, [title, desc]] of Object.entries(ROUTES)) {
  write(`${k}.html`, page({ title, desc, path: `/${k}`, body: `<div class="wrap" style="padding-block:48px"><h1>${esc(title.split(" | ")[0])}</h1><p>${esc(desc)}</p></div>` }));
  urls.push({ loc: `/${k}`, lastmod: today });
}
// private routes: served, never indexed
for (const [k, title] of Object.entries(PRIVATE)) {
  write(`${k}.html`, page({ title, desc: "HouseDesign.ph account area.", path: `/${k}`, robots: "noindex,nofollow" }));
}

// one page per live plan
for (const l of listings) {
  const s = l.sellers, path = `/plans/${l.slug}`, main = img(l, "R1");
  const title = `${l.name}: ${l.style} House Plan, ${l.floor_area} sqm | HouseDesign.ph`;
  const desc = `${l.storeys}-storey ${l.style.toLowerCase()} house plan by ${s.shop_name}, ${l.floor_area} sqm floor area, ${l.beds} bedrooms, ${l.baths} toilets, for lots from ${l.lot_w} × ${l.lot_d} m. Complete plans from ${peso(l.price_complete)}.`;
  const images = ["R1", "R2", "R3", "R4", "R5", "FP"].map(k => img(l, k)).filter(Boolean);
  write(`plans/${l.slug}.html`, page({
    title, desc, path, image: main || undefined,
    jsonld: { "@context": "https://schema.org", "@type": "Product", name: `${l.name} house plan`, sku: l.slug, category: "House plans",
      description: l.description || desc, image: images.length ? images : undefined,
      brand: { "@type": "Brand", name: s.shop_name },
      offers: { "@type": "Offer", url: SITE + path, priceCurrency: "PHP", price: String(l.price_complete), availability: "https://schema.org/PreOrder",
        seller: { "@type": "Organization", name: s.shop_name } } },
    body: `<div class="wrap" style="padding-block:48px"><p><a href="/browse">Browse plans</a></p>
      <h1>${esc(l.name)}</h1>
      ${main ? `<img src="${esc(main)}" alt="Exterior of ${esc(l.name)}" style="max-width:100%;height:auto">` : ""}
      <p>${esc(l.style)} · ${l.storeys}-storey · ${l.floor_area} sqm · ${l.beds} bedrooms · ${l.baths} toilets · minimum lot ${l.lot_w} × ${l.lot_d} m</p>
      <p>Complete Plans: ${peso(l.price_complete)}${l.offers_sealed ? ` · Signed &amp; Sealed: ${peso(l.price_sealed)}` : ""}</p>
      <p>Sold by ${esc(s.shop_name)}, PRC-licensed ${esc(s.profession.toLowerCase())}, ${esc(s.place)}.</p>
      ${l.description ? `<p>${esc(l.description)}</p>` : ""}</div>`,
  }));
  urls.push({ loc: path, lastmod: (l.updated_at || today).slice(0, 10) });
}

// fallback for sample plans and unknown addresses: the app still works, search engines skip it
write("404.html", page({ title: "HouseDesign.ph", desc: "House plans from PRC-licensed Filipino architects.", path: "/", robots: "noindex,follow" }));

write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${SITE}${u.loc}</loc><lastmod>${u.lastmod}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /seller-center\nDisallow: /sign-in\nDisallow: /reset-password\nDisallow: /checkout\nDisallow: /orders\n\nSitemap: ${SITE}/sitemap.xml\n`);
for (const a of ASSETS) if (existsSync(a)) copyFileSync(a, join(OUT, a));
console.log(`Built ${listings.length} plan page(s), ${urls.length} sitemap URL(s).`);
