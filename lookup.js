// Finds a book's ISBN, synopsis and cover online. The cover stays on the web: only its address is saved.
{
const cfg = window.SHELF_CONFIG || {}, G = 'https://www.googleapis.com/books/v1/volumes', O = 'https://openlibrary.org';
const get = async u => { const r = await fetch(u, {signal: AbortSignal.timeout(9000)}); if (!r.ok) throw Error('lookup ' + r.status); return r.json() };
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|a|an) /, '');
const good = s => { s = String(s || '').replace(/[^0-9X]/gi, '').toUpperCase(); if (s.length === 10 && [...s].reduce((t, c, i) => t + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0) { s = '978' + s.slice(0, 9); return s + (10 - [...s].reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10) % 10 }
  return s.length === 13 && !s.includes('X') && [...s].reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10 === 0 ? s : '' };
const pickIsbn = l => { const a = (l || []).map(good).filter(Boolean); return a.find(x => /^978[01]/.test(x)) || a[0] || '' };
const tidy = t => { const d = new DOMParser().parseFromString(String(t || '').replace(/<(br|\/p)[^>]*>/gi, '\n'), 'text/html').body.textContent.split(/\n\s*-{4,}|\(\[source/i)[0].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__/g, '').replace(/\n{3,}/g, '\n\n').trim(); return d.length > 9000 ? d.slice(0, 9000).replace(/\s\S*$/, '') + '…' : d };
const head = t => norm(String(t || '').split(/[:(]/)[0]), same = (a, b) => norm(a) === norm(b) || (head(a) && head(a) === head(b));
const who = a => norm(String(a || '').split(/ and |,|&/)[0]).split(' ').pop(), by = (list, a) => !a || !list?.length || list.some(x => norm(x).split(' ').includes(who(a)));
// Search results carry a shortened synopsis, so the full one is fetched from the book's own listing.
const K = () => 'country=US&key=' + encodeURIComponent(cfg.booksKey), nums = v => v.industryIdentifiers?.map(x => x.identifier);
const search = async q => ((await get(`${G}?q=${encodeURIComponent(q)}&maxResults=10&printType=books&${K()}`)).items || []).map(x => ({id: x.id, ...x.volumeInfo}));
const full = async v => { try { const d = (await get(`${G}/${encodeURIComponent(v.id)}?${K()}`)).volumeInfo || {}; return {...v, ...d, description: tidy(d.description).length >= tidy(v.description).length ? d.description : v.description} } catch (e) { console.error(e); return v } };
async function google(b, isbn) {
  if (!cfg.booksKey) return null;
  let v = null, about = ''; if (isbn) { v = (await search('isbn:' + isbn))[0]; if (v) { v = await full(v); about = tidy(v.description) } }
  const t = b.title || v?.title, a = b.author || v?.authors?.[0] || '';
  if (about.length < 400 && t) { const l = (await search(`intitle:"${t.split(':')[0]}"${a ? ' inauthor:' + who(a) : ''}`)).filter(x => same(x.title, t) && by(x.authors, a)).sort((p, q) => !!pickIsbn(nums(q)) - !!pickIsbn(nums(p)) || (q.description || '').length - (p.description || '').length);
    for (const x of l.slice(0, 2)) { const y = await full(x), d = tidy(y.description); v ||= y; if (d.length > about.length) about = d; if (about.length >= 400) break } }
  return v && {title: v.title, author: (v.authors || []).slice(0, 3).join(' and '), pages: v.pageCount || 0, isbn: isbn || pickIsbn(nums(v)), about, img: String(v.imageLinks?.thumbnail || '').replace(/^http:/, 'https:').replace('&edge=curl', '')};
}
async function open(b, isbn) {
  const q = isbn ? 'isbn=' + isbn : 'title=' + encodeURIComponent(b.title.split(':')[0]) + (b.author ? '&author=' + encodeURIComponent(b.author.split(/ and |&/)[0].trim()) : '');
  const r = await get(`${O}/search.json?${q}&limit=10&lang=en&fields=key,title,author_name,cover_i,isbn,number_of_pages_median,editions,editions.isbn,editions.cover_i`), l = r.docs || [], d = isbn ? l[0] : l.find(x => same(x.title, b.title) && by(x.author_name, b.author)); if (!d) return null;
  const e = d.editions?.docs?.[0] || {}, c = e.cover_i || d.cover_i; let about = '';
  if (/^\/works\/\w+$/.test(d.key || '')) try { const w = await get(O + d.key + '.json'); about = tidy(w.description?.value || w.description) } catch (x) { console.error(x) }
  return {title: d.title.trim(), author: (d.author_name || []).slice(0, 2).join(' and '), pages: d.number_of_pages_median || 0, isbn: isbn || pickIsbn(e.isbn) || pickIsbn(d.isbn), about, img: c > 0 ? `https://covers.openlibrary.org/b/id/${+c}-M.jpg` : ''};
}
// What's really for sale by this author today, so new books in a series aren't missed. Titles only out in the future are left out.
const HINT = /\b(series|sequel|prequel|trilogy|saga|instal?lment|stand-?alone|novella|short story|book (\d+|one|two|three|four|five|six|seven|eight|nine|ten)|(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|final|next|latest) (book|novel|chapter|entry))\b/i;
async function listings(b, light) {
  const a = String(b.author || '').split(/ and |,|&/)[0].trim(), now = new Date().toISOString().slice(0, 10), all = {}; if (!a) return [];
  const add = (t, sub, d, about) => { const k = head(t); if (!k) return; const x = all[k] ||= {t: '', hint: '', d: '', y: ''}; t = t.trim(); if (!x.t || (/^the /i.test(t) && !/^the /i.test(x.t))) x.t = t;
    for (const s of [sub, ...tidy(about).split(/(?<=[.!?])\s+|\n/)]) if (s && HINT.test(s) && x.hint.length < 220 && !x.hint.includes(s.trim().slice(0, 40))) x.hint += (x.hint ? ' / ' : '') + s.trim().slice(0, 160);
    d = String(d || '').slice(0, 10); const f = d.length === 10 ? 'd' : 'y'; if (d && (!x[f] || d < x[f])) x[f] = d };
  const g = q => cfg.booksKey && !light ? get(`${G}?q=${encodeURIComponent(q)}&maxResults=40&printType=books&langRestrict=en&${K()}`).then(r => (r.items || []).map(x => x.volumeInfo).filter(v => /^en/.test(v.language || 'en') && by(v.authors, a)).forEach(v => add(v.title || '', v.subtitle, v.publishedDate, v.description))) : null;
  await Promise.allSettled([g(`"${(b.series || b.title).split(':')[0]}" inauthor:"${a}"`), g(`inauthor:"${a}"`),
    get(`${O}/search.json?author=${encodeURIComponent(a)}&limit=60&fields=title,author_name,first_publish_year,language`).then(r => (r.docs || []).filter(x => (!x.language || x.language.includes('eng')) && by(x.author_name, a) && x.author_name?.length < 5).forEach(x => add(x.title, '', x.first_publish_year)))]);
  return Object.values(all).map(x => ({t: x.t, hint: x.hint, d: x.d || x.y})).filter(x => !x.d || x.d <= now).slice(0, 90);
}
window.LOOKUP = {good, same, listings, find: async (b, isbn = '') => {
  const [g, o] = await Promise.allSettled([google(b, isbn), open(b, isbn)]); if (g.status === 'rejected') console.error(g.reason);
  if (o.status === 'rejected' && !g.value) throw o.reason;
  const a = g.value || {}, z = o.value || {}, r = {title: String(z.title || a.title || '').slice(0, 300), author: String(z.author || a.author || '').slice(0, 200), pages: Math.min(9999, Math.max(0, Math.round(a.pages || z.pages || 0))), isbn: isbn || a.isbn || z.isbn || '', about: (a.about || '').length < 400 && (z.about || '').length > (a.about || '').length ? z.about : a.about || '', img: z.img || a.img || ''};
  return r.title ? r : null;
}};
}
