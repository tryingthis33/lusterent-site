// SEO prerender for lusterent.com. Run after `vite build`:
//   node scripts/seo-prerender.mjs dist/public
// Edit PAGES below to change a page's title, description or crawlable text.
// The portfolio list is a plain-link snapshot of the cards the live site shows
// (names and web addresses only); the cards themselves still come from the
// database at runtime and are not changed by this script.

const OUT_DIR = "dist/public";
const SITE = {
  origin: "https://www.lusterent.com",
  name: "Luster Entertainment Inc.",
  image: "/og-image.jpg",
};

const PORTFOLIO = [
  ["PC Casino", "https://pccasino.online"],
  ["King Engine", "https://kingengine.online"],
  ["Divine Tarots", "https://divinetarots.com"],
  ["Lusters Life Changing", "https://lusterslifechanging.com"],
  ["VappTV", "https://vapptv.com"],
  ["DateCharacter", "https://datecharacter.com"],
  ["Tradeline Listings", "https://tradelinelistings.com"],
  ["PawnCoin PC", "https://pawncoinpc.com"],
  ["Digipawns", "https://digipawns.online"],
  ["QR My Business Card", "https://qrmybusinesscard.com"],
  ["Affiliates Found", "https://affiliatesfound.com"],
  ["Structify Me", "https://structifyme.online"],
  ["MockMe Up", "https://mockmeup.online"],
  ["Race Apex Now", "https://raceapexnow.online"],
  ["Hagenz", "https://hagenz.store"],
  ["People On Podcasts", "https://peopleonpodcasts.com"],
  ["RubiCoin", "https://rucoin.online"],
  ["AI Assist", "https://aiassis.online"],
  ["Self Made Beatz", "https://selfmadebeatz.com"],
  ["PC Travel Members", "https://pctravelmembers.com"],
  ["PC Payments", "https://pcpayments.online"],
];

const NAV = [
  { href: "/", label: "Luster Ent home" },
  { href: "/lent-credit", label: "LENT Credit" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Use" },
  { href: "/refund-policy", label: "Refunds & Payments" },
];

const ORG = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": "https://www.lusterent.com/#organization",
  name: "Luster Entertainment Inc.",
  alternateName: ["Luster Ent Inc", "Luster Ent"],
  url: "https://www.lusterent.com/",
  logo: "https://www.lusterent.com/favicon.png",
  email: "lusterent@gmail.com",
  description: "Holding company that builds and operates digital ventures across entertainment, technology and lifestyle markets.",
};

const WEBSITE = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": "https://www.lusterent.com/#website",
  name: "Luster Entertainment Inc.",
  url: "https://www.lusterent.com/",
  publisher: { "@id": "https://www.lusterent.com/#organization" },
  inLanguage: "en",
};

const PORTFOLIO_LIST = {
  "@context": "https://schema.org",
  "@type": "ItemList",
  name: "Luster Ent portfolio sites",
  itemListElement: PORTFOLIO.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, url })),
};

const portfolioHtml =
  "<ul>" + PORTFOLIO.map(([n, u]) => `<li><a href="${u}" rel="noopener">${n}</a> (${u.replace("https://", "")})</li>`).join("") + "</ul>";

const legalNote = (topic) =>
  `<p>This page is part of lusterent.com, the corporate site of Luster Entertainment Inc. (Luster Ent Inc). Each portfolio site linked from lusterent.com is run under its own terms and policies, so check that site's own ${topic} as well. Questions: <a href="mailto:lusterent@gmail.com">lusterent@gmail.com</a>.</p>`;

const PAGES = [
  {
    path: "/",
    title: "Luster Entertainment Inc. | Premium Venture Portfolio",
    ogTitle: "Luster Entertainment Inc.",
    description:
      "Luster Entertainment Inc. (Luster Ent Inc) is a holding company that builds and runs digital ventures in entertainment, technology, finance and lifestyle.",
    h1: "Luster Ent Inc: a holding company for digital ventures",
    jsonld: [ORG, WEBSITE, PORTFOLIO_LIST],
    body:
      `<p>Defined by Vision. Powered by Innovation.</p>` +
      `<h2>What we do</h2>` +
      `<p>Luster Entertainment Inc. (Luster Ent Inc) is a holding company that builds and operates digital ventures across entertainment, technology and lifestyle markets. Our work rests on three ideas: integrity, meaning careful execution in every venture; vision, meaning finding opportunity in complex markets; and scale, meaning building ventures that can grow across markets.</p>` +
      `<h2>Asset portfolio</h2>` +
      `<p>The Luster Ent portfolio spans gaming, sports, streaming, music, social, retail, travel, credit and finance, crypto and digital assets, and business tools. Each venture runs as its own site:</p>` +
      portfolioHtml +
      `<p>$Pc is accepted at participating affiliates through $PcPay. Our credit brand, <a href="/lent-credit">LENT Credit</a>, is in development.</p>` +
      `<h2>Contact</h2>` +
      `<p>For partnership or executive inquiries, use the inquiry form on this page or email <a href="mailto:lusterent@gmail.com">lusterent@gmail.com</a>. Luster Ent Inc. is a holding company; nothing here is investment, legal or financial advice or an offer of securities.</p>`,
  },
  {
    path: "/lent-credit",
    title: "LENT Credit by Luster Ent | Credit Building, Coming Soon",
    description:
      "LENT Credit is a Luster Ent Inc. brand in development with a licensed lending partner so on-time payments can be reported to the credit bureaus. Not open yet.",
    h1: "LENT Credit is coming soon",
    crumb: "LENT Credit",
    body:
      `<p>LENT Credit is a Luster Ent Inc. brand. We are building LENT Credit with a licensed lending partner so that on-time payments can be reported to the credit bureaus.</p>` +
      `<p>It is not open yet: we are not accepting applications and we are not collecting Social Security numbers at this time. When it opens, LENT Credit is planned to offer credit lines that can be used across the Luster Ent portfolio, with $Pc cashback, and credit-builder memberships that report on-time payments, subject to approval.</p>` +
      `<p>Want to hear when it launches? Email <a href="mailto:lusterent@gmail.com">lusterent@gmail.com</a>. You can also read our <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Use</a>, or go back to the <a href="/">Luster Ent home page</a> to see every venture in the portfolio.</p>`,
  },
  {
    path: "/privacy",
    title: "Privacy Policy | Luster Entertainment Inc.",
    description:
      "How Luster Entertainment Inc. handles inquiry, account, chat and technical data on lusterent.com, advertising cookies, who we share data with and your rights.",
    h1: "Privacy Policy",
    body:
      `<p>This policy explains what Luster Entertainment Inc. ("Luster Ent", "we") collects on lusterent.com, why, and the choices you have.</p>` +
      `<h2>What the policy covers</h2><ul><li>What we collect: inquiry form details, account sign-in data, chat assistant messages and technical data</li><li>How we use it (we do not sell your personal information)</li><li>Advertising and cookies, including Google AdSense</li><li>Who we share it with</li><li>Retention and security</li><li>Your choices and rights</li><li>Children</li><li>Changes and contact</li></ul>` +
      legalNote("privacy policy"),
  },
  {
    path: "/terms",
    title: "Terms of Use | Luster Entertainment Inc.",
    description:
      "Terms for using lusterent.com, the corporate site of Luster Entertainment Inc.: no investment advice, portfolio sites, LENT Credit, use and liability.",
    h1: "Terms of Use",
    body:
      `<p>By using lusterent.com you agree to these terms. If you do not agree, please do not use the site. lusterent.com is the corporate website of Luster Entertainment Inc. It describes our portfolio of ventures, and the content is for general information only.</p>` +
      `<h2>What the terms cover</h2><ul><li>About this site</li><li>Not investment, legal or financial advice</li><li>Portfolio sites and third parties</li><li>LENT Credit</li><li>Acceptable use</li><li>Intellectual property</li><li>Disclaimers and liability</li><li>Changes and contact</li></ul>` +
      legalNote("terms"),
  },
  {
    path: "/refund-policy",
    title: "Refunds & Payments | Luster Entertainment Inc.",
    description:
      "lusterent.com takes no payments. See where refunds are handled for purchases on Luster Ent portfolio sites, including $Pc and other crypto payments, and help.",
    h1: "Refunds & Payments",
    body:
      `<p>lusterent.com does not sell products or services and does not take payments. This page explains where refunds are handled.</p>` +
      `<h2>Purchases on portfolio sites</h2><p>If you bought something on one of our portfolio or affiliate sites, that site's own refund and cancellation policy applies. Contact that site's support first and use the policy shown at its checkout.</p>` +
      `<h2>Cryptocurrency and $Pc payments</h2><p>Blockchain transactions are generally irreversible. Where a portfolio site accepts $Pc, other digital assets or payment apps, any refund is at that site's discretion under its policy.</p>` +
      legalNote("refund policy"),
  },
  {
    path: "/delete-account",
    title: "Delete Your Account | Luster Entertainment Inc.",
    description:
      "How to delete your Luster Ent account on lusterent.com or in the Luster Ent app, what is deleted, what is kept and how long it takes.",
    h1: "Delete your Luster Ent account",
    crumb: "Delete account",
    body:
      `<p>You can delete your Luster Ent account and the data tied to it at any time, on lusterent.com or in the Luster Ent app (More, then Delete account).</p>` +
      `<h2>How to delete it</h2><ol><li>Sign in, open this page and type DELETE to confirm. The account is deleted right away.</li><li>If you can't sign in, send a deletion request from this page with the email on your account, or email <a href="mailto:lusterent@gmail.com">lusterent@gmail.com</a>. We confirm it with you and delete the account within 30 days.</li></ol>` +
      `<h2>What is deleted</h2><p>Your account, name, email address, profile photo, password and saved sign-in sessions.</p>` +
      `<h2>What is kept</h2><p>LENT Credit applications, accounts, payments, statements and credit-bureau reports are financial records we must keep for as long as the law requires. Inquiries you sent through the contact form are kept so we can answer them; ask us to delete them too.</p>`,
  },
];

// Shell for app-only routes (portal, login, dashboards): same app, no homepage canonical, noindex.
const SHELL = {
  file: "spa.html",
  path: "/",
  noindex: true,
  title: "Luster Entertainment Inc.",
  description: "Luster Entertainment Inc. account and partner pages.",
  h1: "",
  body: "",
};

const NOT_FOUND = {
  file: "404.html",
  path: "/404",
  noindex: true,
  breadcrumb: false,
  title: "Page not found | Luster Entertainment Inc.",
  description: "This page does not exist on lusterent.com.",
  h1: "Page not found",
  body: `<p>We couldn't find that page. <a href="/">Go to the Luster Ent home page</a>.</p>`,
};

// ---------------------------------------------------------------------------
// Prerender engine (no dependencies). Reads the built index.html and writes one
// static HTML file per public route, each with its own <title>, description,
// canonical, Open Graph / Twitter tags, JSON-LD and crawlable content inside
// <div id="root">. React's createRoot() replaces that content when the app loads,
// so what visitors see after JS runs is unchanged.
// ---------------------------------------------------------------------------
import fs from "node:fs";
import path from "node:path";

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const abs = (p) => (/^https?:\/\//.test(p) ? p : SITE.origin + (p.startsWith("/") ? p : "/" + p));
const urlFor = (route) => SITE.origin + route;

// Remove the tags this script owns from the template head.
function stripHead(html) {
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+property=["']og:(title|description|url|image|image:alt|type)["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+(name|property)=["']twitter:(card|title|description|image|image:alt|url)["'][^>]*>\s*/gi, "")
    .replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, "");
}

function headFor(page) {
  const lines = [];
  lines.push(`<title>${esc(page.title)}</title>`);
  lines.push(`<meta name="description" content="${esc(page.description)}" />`);
  if (page.noindex) {
    lines.push(`<meta name="robots" content="noindex" />`);
  } else {
    lines.push(`<link rel="canonical" href="${esc(urlFor(page.path))}" />`);
  }
  const image = abs(page.image || SITE.image);
  lines.push(`<meta property="og:type" content="${esc(page.ogType || "website")}" />`);
  if (!page.noindex) lines.push(`<meta property="og:url" content="${esc(urlFor(page.path))}" />`);
  lines.push(`<meta property="og:title" content="${esc(page.ogTitle || page.title)}" />`);
  lines.push(`<meta property="og:description" content="${esc(page.description)}" />`);
  lines.push(`<meta property="og:image" content="${esc(image)}" />`);
  lines.push(`<meta name="twitter:card" content="summary_large_image" />`);
  lines.push(`<meta name="twitter:title" content="${esc(page.ogTitle || page.title)}" />`);
  lines.push(`<meta name="twitter:description" content="${esc(page.description)}" />`);
  lines.push(`<meta name="twitter:image" content="${esc(image)}" />`);
  const ld = [...(page.jsonld || [])];
  if (!page.noindex && page.path !== "/" && page.breadcrumb !== false) {
    ld.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: urlFor("/") },
        { "@type": "ListItem", position: 2, name: page.crumb || page.h1, item: urlFor(page.path) },
      ],
    });
  }
  for (const block of ld) {
    lines.push(`<script type="application/ld+json">${JSON.stringify(block).replace(/</g, "\\u003c")}</script>`);
  }
  return "    " + lines.join("\n    ") + "\n";
}

function navHtml(current) {
  const links = NAV.filter((l) => l.href !== current)
    .map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`)
    .join("");
  return `<nav aria-label="Site pages"><ul>${links}</ul></nav>`;
}

function contentFor(page) {
  return (
    `<div data-prerendered="seo" style="max-width:860px;margin:0 auto;padding:32px 20px;line-height:1.6">` +
    `<header><h1>${esc(page.h1)}</h1></header>` +
    `<main>${page.body}</main>` +
    navHtml(page.path) +
    `</div>`
  );
}

function render(template, page) {
  let html = stripHead(template);
  if (!/<\/head>/i.test(html)) throw new Error("template has no </head>");
  html = html.replace(/<\/head>/i, headFor(page) + "  </head>");
  const rootRe = /<div id="root">\s*<\/div>/;
  if (!rootRe.test(html)) throw new Error('template has no empty <div id="root"></div>');
  if (page.content !== false) {
    html = html.replace(rootRe, `<div id="root">${contentFor(page)}</div>`);
    // The prerendered block replaces any <noscript> fallback that carries its own H1 (one H1 per page).
    html = html.replace(/<noscript>(?:(?!<\/noscript>)[\s\S])*?<h1[\s\S]*?<\/noscript>\s*/gi, "");
  }
  return html;
}

function words(html) {
  return html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
}

function main() {
  const outDir = path.resolve(process.argv[2] || OUT_DIR);
  const templatePath = path.join(outDir, "index.html");
  const template = fs.readFileSync(templatePath, "utf8");
  if (template.includes('data-prerendered="seo"')) throw new Error("index.html is already prerendered; run on a fresh build");
  // Plain app shell (no route-specific head) for private routes, if the site wants one.
  if (typeof SHELL !== "undefined" && SHELL) {
    fs.writeFileSync(path.join(outDir, SHELL.file), render(template, { ...SHELL, content: false }));
    console.log(`[seo-prerender] ${SHELL.file} (app shell, noindex)`);
  }
  if (typeof NOT_FOUND !== "undefined" && NOT_FOUND) {
    fs.writeFileSync(path.join(outDir, NOT_FOUND.file), render(template, NOT_FOUND));
    console.log(`[seo-prerender] ${NOT_FOUND.file} (noindex)`);
  }
  for (const page of PAGES) {
    const html = render(template, page);
    const rel = page.path === "/" ? "index.html" : path.join(page.path.replace(/^\/|\/$/g, ""), "index.html");
    const file = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
    const warn = [];
    if (page.title.length < 50 || page.title.length > 60) warn.push(`title ${page.title.length} chars`);
    if (page.description.length < 140 || page.description.length > 158) warn.push(`description ${page.description.length} chars`);
    console.log(`[seo-prerender] ${rel}  words=${words(page.body)}${warn.length ? "  WARN " + warn.join(", ") : ""}`);
  }
}

main();
