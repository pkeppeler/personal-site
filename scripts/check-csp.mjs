#!/usr/bin/env node
// Build gate: fails when a built page holds something its Content-Security-Policy
// in dist/_headers would block. Run after `astro build`.
import { glob, readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

const rules = [];
for (const line of (await readFile(resolve(dist, '_headers'), 'utf8')).split('\n')) {
  if (line.startsWith('/')) {
    const source = line
      .trim()
      .replace(/[\\^$.|?+()[\]{}]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/:\w+/g, '[^/]+');
    rules.push({ path: new RegExp(`^${source}$`), lines: [] });
  } else if (/^\s+\S/.test(line)) rules.at(-1).lines.push(line.trim());
}

// Every matching rule applies in turn, as Cloudflare does it.
function policiesFor(url) {
  let policies = [];
  for (const line of rules.filter((r) => r.path.test(url)).flatMap((r) => r.lines)) {
    if (line === '! Content-Security-Policy') policies = [];
    const value = line.match(/^Content-Security-Policy:(.*)$/)?.[1];
    if (value) policies.push(value);
  }
  return policies;
}

// Directives the spec falls back from. form-action and base-uri do not fall back.
const fallbacks = {
  'script-src-elem': ['script-src', 'default-src'],
  'script-src-attr': ['script-src', 'default-src'],
  'style-src-elem': ['style-src', 'default-src'],
  'style-src-attr': ['style-src', 'default-src'],
  'img-src': ['default-src'],
  'media-src': ['default-src'],
  'font-src': ['default-src'],
  'connect-src': ['default-src'],
  'object-src': ['default-src'],
  'manifest-src': ['default-src'],
  'frame-src': ['child-src', 'default-src'],
  'form-action': [],
  'base-uri': [],
};

// Each "tag attribute" that loads or sends to a URL, and what governs it. One
// that is missing here fails the build.
const governedBy = {
  'script src': 'script-src-elem',
  'img src': 'img-src',
  'img srcset': 'img-src',
  'source src': 'media-src',
  'source srcset': 'img-src',
  'video src': 'media-src',
  'video poster': 'img-src',
  'audio src': 'media-src',
  'track src': 'media-src',
  'input src': 'img-src',
  'image href': 'img-src',
  'image xlink:href': 'img-src',
  'use href': 'img-src',
  'use xlink:href': 'img-src',
  'iframe src': 'frame-src',
  'frame src': 'frame-src',
  'object data': 'object-src',
  'embed src': 'object-src',
  'form action': 'form-action',
  'button formaction': 'form-action',
  'input formaction': 'form-action',
  'base href': 'base-uri',
  'a ping': 'connect-src',
};
const urlAttributes = [
  'src', 'srcset', 'srcdoc', 'href', 'xlink:href', 'imagesrcset',
  'data', 'poster', 'action', 'formaction', 'background', 'ping',
];
const relDirectives = {
  stylesheet: 'style-src-elem',
  icon: 'img-src',
  'apple-touch-icon': 'img-src',
  'mask-icon': 'img-src',
  manifest: 'manifest-src',
  modulepreload: 'script-src-elem',
};
const preloadDirectives = {
  script: 'script-src-elem',
  style: 'style-src-elem',
  image: 'img-src',
  font: 'font-src',
  fetch: 'connect-src',
};
const inertRels = ['canonical', 'alternate', 'author', 'license', 'me', 'next', 'prev'];

// `url` is null for inline code. A source this does not understand, such as a
// host name or a hash, matches nothing.
function allows(csp, directive, url) {
  const sources = [directive, ...fallbacks[directive]].map((d) => csp.get(d)).find(Boolean);
  if (!sources) return true;
  if (url === null) return sources.includes("'unsafe-inline'");
  const scheme = url.trim().startsWith('//')
    ? 'https'
    : url.match(/^\s*([a-z][\w+.-]*):/i)?.[1].toLowerCase();
  if (!scheme) return sources.includes("'self'");
  return sources.includes(`${scheme}:`) || (/^https?$/.test(scheme) && sources.includes('*'));
}

function linkDirective(attr) {
  const rels = (attr.get('rel') ?? '').toLowerCase().split(/\s+/);
  const loading = rels.find((rel) => Object.hasOwn(relDirectives, rel));
  if (loading) return relDirectives[loading];
  if (rels.includes('preload')) return preloadDirectives[attr.get('as')];
  return rels.every((rel) => inertRels.includes(rel)) ? null : undefined;
}

const tags = /<([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const attributes = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const srcsetUrls = /[\s,]*(\S*[^\s,])(?:,+|\s+[^,]*)?/g;

function problems(html, csp) {
  const found = new Set();
  const check = (directive, url, what) => {
    if (!allows(csp, directive, url)) found.add(`${directive} blocks ${what}`);
  };
  for (const [, name, rest] of html.matchAll(tags)) {
    const tag = name.toLowerCase();
    const attr = new Map(
      [...rest.matchAll(attributes)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '']),
    );

    if (tag === 'style') check('style-src-elem', null, 'inline <style>');
    if (tag === 'script' && !attr.has('src')) check('script-src-elem', null, 'inline <script>');
    if (attr.has('style')) check('style-src-attr', null, 'style= attribute');
    if ([...attr.keys()].some((key) => key.startsWith('on')))
      check('script-src-attr', null, 'inline event handler');
    // A form without an action submits to its own page.
    if (tag === 'form' && !attr.has('action')) attr.set('action', '');

    for (const key of urlAttributes.filter((k) => attr.has(k))) {
      const value = attr.get(key);
      if (key === 'href' && (tag === 'a' || tag === 'area')) continue;
      if (tag === 'use' && value.startsWith('#')) continue;
      const directive = tag === 'link' ? linkDirective(attr) : governedBy[`${tag} ${key}`];
      if (directive === null) continue;
      if (directive === undefined) {
        found.add(`<${tag} ${key}> is not in check-csp's map`);
        continue;
      }
      const urls = key.endsWith('srcset') ? [...value.matchAll(srcsetUrls)].map((m) => m[1]) : [value];
      for (const url of urls) check(directive, url, `<${tag} ${key}> ${url.slice(0, 60)}`);
    }
  }
  return [...found];
}

const offenders = [];
let pages = 0;
for await (const file of glob('**/*.html', { cwd: dist })) {
  pages += 1;
  const rel = file.split(sep).join('/');
  const policies = policiesFor(`/${rel.replace(/index\.html$/, '')}`);
  if (policies.length !== 1) {
    offenders.push(`dist/${rel}: ${policies.length} policies apply, expected 1`);
    continue;
  }
  const csp = new Map(
    policies[0].split(';').map((part) => {
      const [directive, ...values] = part.trim().split(/\s+/);
      return [directive, values];
    }),
  );
  for (const problem of problems(await readFile(resolve(dist, file), 'utf8'), csp))
    offenders.push(`dist/${rel}: ${problem}`);
}

if (pages === 0) {
  console.error(`check-csp: no HTML files in ${dist}`);
  process.exit(1);
}
if (offenders.length > 0) {
  console.error('check-csp: the Content-Security-Policy in public/_headers would block:');
  for (const offender of offenders.sort()) console.error(`  ${offender}`);
  process.exit(1);
}
console.log(`check-csp: ok (${pages} pages)`);
