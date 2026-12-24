#!/usr/bin/env node
// Build the crawler-facing side of the site from data/projects.json.
//
//   node tools/build.mjs
//
// The map itself is drawn by JavaScript, and most crawlers and AI agents read
// only the raw HTML. So this writes the same content in plain form:
//
//   index.html    the project list baked into the page (#m-cards), plus meta
//                 tags and JSON-LD in <head>, between <!-- build:... --> markers
//   llms.txt      a Markdown summary for language models (llmstxt.org format)
//   sitemap.xml   for search engines
//   robots.txt    allows everyone, points at the sitemap
//
// Run it after data/projects.json changes. A GitHub Action runs it on push.
// Published: name, tagline, link, status, tags. Not published: `about` (it
// mixes in notes about the map) and `mars_wrote` (Mars's own words stay put).
// Projects marked "hidden" are left out, as on the site.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://marsrobertson.com/';
const AUTHOR = 'Mars Robertson';
const SAME_AS = [
  'https://twitter.com/marsxrobertson',
  'https://www.linkedin.com/in/marsrobertson/',
  'https://github.com/marsrobertson',
  'https://www.instagram.com/marsrobertson/',
];

const data = JSON.parse(readFileSync(join(ROOT, 'data/projects.json'), 'utf8'));
const projects = data.projects.filter((p) => !p.hidden);
const hq = projects.find((p) => p.name === data.hq) || projects[0];

// Same rules as js/main.js, so the baked list matches the one JS draws.
const slug = (s) => s.toLowerCase()
  .replace(/\(.*?\)/g, '').replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const statusLabel = (s) => (s || '').replace(/-/g, ' ');
const shortName = (s) => s.replace(/\s*\(.*\)/, '');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Only absolute links are published; "/path" ones have no home yet.
const linkOf = (p) => (/^https?:\/\//.test(p.url || '') ? p.url : null);
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

const others = projects.filter((p) => p !== hq).slice(0, 2).map((p) => shortName(p.name));
const description = `${AUTHOR}'s map of ${projects.length} interconnected projects in art, AI and governance: `
  + `${[hq.name, ...others].join(', ')} and more.`;
const title = `${AUTHOR} · Projects Multiverse`;

/* ---------- index.html: head ---------- */
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Person', '@id': `${SITE}#mars`, name: AUTHOR, url: SITE, sameAs: SAME_AS },
    { '@type': 'WebSite', '@id': `${SITE}#site`, url: SITE, name: title, description, author: { '@id': `${SITE}#mars` } },
    {
      '@type': 'ItemList',
      name: 'Projects',
      numberOfItems: projects.length,
      itemListElement: projects.map((p, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'CreativeWork',
          name: p.name,
          ...(p.tagline ? { description: p.tagline } : {}),
          ...(linkOf(p) ? { url: linkOf(p) } : {}),
          ...(p.tags?.length ? { keywords: p.tags.join(', ') } : {}),
          creativeWorkStatus: statusLabel(p.status) || 'active',
          creator: { '@id': `${SITE}#mars` },
        },
      })),
    },
  ],
};
const head = `
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${SITE}">
  <link rel="alternate" type="text/markdown" href="${SITE}llms.txt" title="Plain-text version for language models">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${SITE}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${SITE}og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${SITE}og.png">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
  `;

/* ---------- index.html: the list, baked in (identical to renderList in main.js) ---------- */
const list = projects.map((p, i) => {
  const href = linkOf(p);
  return `      <article class="m-card${p === hq ? ' core' : ''}" id="${slug(p.name)}" style="--i: ${i};">`
    + `<h2><i class="st-dot st-${esc(p.status)}" title="${esc(statusLabel(p.status))}"></i><span>${esc(p.name)}</span></h2>`
    + `<p class="m-tagline">${esc(p.tagline)}</p>`
    + (href ? `<a class="m-visit" target="_blank" rel="noopener" href="${esc(href)}">enter</a>` : '')
    + '</article>';
}).join('\n');

const between = (html, name, body) => {
  const re = new RegExp(`(<!-- build:${name} -->)[\\s\\S]*?(<!-- /build:${name} -->)`);
  if (!re.test(html)) throw new Error(`index.html: missing <!-- build:${name} --> markers`);
  return html.replace(re, `$1${body}$2`);
};
let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
html = between(html, 'head', head);
html = between(html, 'list', `\n${list}\n      `);
writeFileSync(join(ROOT, 'index.html'), html);

/* ---------- llms.txt ---------- */
const entry = (p) => {
  const name = linkOf(p) ? `[${p.name}](${linkOf(p)})` : p.name;
  const meta = [`status: ${statusLabel(p.status) || 'active'}`, p.tags?.length ? `tags: ${p.tags.join(', ')}` : ''].filter(Boolean).join('; ');
  return `- ${name}${p.tagline ? `: ${oneLine(p.tagline)}` : ''} (${meta})`;
};
const clusters = [];
for (const p of projects) {
  const c = p === hq ? 'Headquarters' : (p.cluster ? p.cluster[0].toUpperCase() + p.cluster.slice(1) : 'More');
  let group = clusters.find((g) => g.name === c);
  if (!group) clusters.push(group = { name: c, items: [] });
  group.items.push(p);
}
const llms = `# ${title}

> ${description} The site at ${SITE} is an interactive 3D map; this file is its plain-text version.

${AUTHOR} builds projects at the meeting point of art, AI and governance. ${hq.name} (${linkOf(hq) || ''}) is the headquarters that the other projects connect back to.

${clusters.map((g) => `## ${g.name}\n\n${g.items.map(entry).join('\n')}`).join('\n\n')}

## Elsewhere

- [A rabbit hole to explore](${SITE}rabbit-hole/): ten living artists Mars should meet, suggested by an AI
- [Archive](https://archive.marsrobertson.com/): the previous marsrobertson.com
`;
writeFileSync(join(ROOT, 'llms.txt'), llms);

/* ---------- sitemap.xml and robots.txt ---------- */
writeFileSync(join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}</loc></url>
  <url><loc>${SITE}llms.txt</loc></url>
  <url><loc>${SITE}rabbit-hole/</loc></url>
</urlset>
`);
writeFileSync(join(ROOT, 'robots.txt'), `User-agent: *
Allow: /

Sitemap: ${SITE}sitemap.xml
`);

console.log(`built: index.html (${projects.length} projects), llms.txt, sitemap.xml, robots.txt`);
