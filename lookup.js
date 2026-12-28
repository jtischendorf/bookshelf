// Finds a book's ISBN, synopsis and cover online. The cover stays on the web: only its address is saved.
{
const cfg = window.SHELF_CONFIG || {}, G = 'https://www.googleapis.com/books/v1/volumes', O = 'https://openlibrary.org';
// Google's free allowance is 1,000 lookups a day, counted from midnight in California. Synopses and series stop at KEEP, so the rest is only for scanning.
const KEEP = cfg.helper ? 300 : 600, day = () => new Date().toISOString().slice(0, 10), gday = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Los_Angeles'}), spent = () => { try { const [d, n] = (localStorage.getItem('shelf-day') || '').split(' '); return d === gday() ? +n : 0 } catch { return 0 } };
// Google's day starts over at midnight in California. Once it says the day's lookups are gone, it isn't asked again until then.
const nap = ms => new Promise(r => setTimeout(r, ms)), out = () => { try { return Date.now() < +localStorage.getItem('shelf-out') } catch { return false } };
const usedUp = perDay => { let ms = 6e4; if (perDay) { const [h, m] = new Date().toLocaleTimeString('en-GB', {timeZone: 'America/Los_Angeles'}).split(':').map(Number); ms = (1440 - h * 60 - m + 5) * 6e4 } try { localStorage.setItem('shelf-out', Date.now() + ms) } catch {} };
// Open Library blocks a visitor who asks too fast. Everything but a scan waits its turn there, and stays out of the way while books are being scanned.
const SCAN = 5000, blocked = () => Date.now() < cool; let hot = 0, cool = 0, turn = Promise.resolve(), waiting = 0;
const polite = () => { waiting++; return turn = turn.then(async () => { while (Date.now() < Math.max(hot, cool)) await nap(400); await nap(1100) }).finally(() => waiting--) };
const low = () => out() || spent() >= KEEP;
const get = async (u, ms = 9000, scan) => { if (u.startsWith(G) && (scan ? out() : low())) throw Error('quota'); if (u.startsWith(G)) try { localStorage.setItem('shelf-day', gday() + ' ' + (spent() + 1)) } catch {} const r = await fetch(u, {signal: AbortSignal.timeout(ms)}).catch(e => { if (ms === SCAN && u.startsWith(O)) cool = Date.now() + 9e4; throw e }); if (r.status === 429) { if (u.startsWith(G)) usedUp(/per day/i.test(await r.text().catch(() => ''))); else if (u.startsWith(O)) cool = Date.now() + 6e4 } if (!r.ok) throw Error('lookup ' + r.status); return r.json() };
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|a|an) /, '');
const good = s => { s = String(s || '').replace(/[^0-9X]/gi, '').toUpperCase(); if (s.length === 10 && [...s].reduce((t, c, i) => t + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0) { s = '978' + s.slice(0, 9); return s + (10 - [...s].reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10) % 10 }
  return s.length === 13 && !s.includes('X') && [...s].reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10 === 0 ? s : '' };
const pickIsbn = l => { const a = (l || []).map(good).filter(Boolean); return a.find(x => /^978[01]/.test(x)) || a[0] || '' };
const tidy = t => { const d = new DOMParser().parseFromString(String(t || '').replace(/<(br|\/p)[^>]*>/gi, '\n'), 'text/html').body.textContent.split(/\n\s*-{4,}|\(\[source/i)[0].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__/g, '').replace(/\n{3,}/g, '\n\n').trim(); return d.length > 9000 ? d.slice(0, 9000).replace(/\s\S*$/, '') + '…' : d };
const head = t => norm(String(t || '').split(/[:(]/)[0]), same = (a, b) => norm(a) === norm(b) || (head(a) && head(a) === head(b));
const who = a => norm(String(a || '').split(/ and |,|&/)[0]).split(' ').pop(), by = (list, a) => !a || !list?.length || list.some(x => norm(x).split(' ').includes(who(a)));
// Search results carry a shortened synopsis, so the full one is fetched from the book's own listing.
const K = () => 'country=US&key=' + encodeURIComponent(cfg.booksKey), nums = v => v.industryIdentifiers?.map(x => x.identifier);
const search = async (q, scan) => ((await get(`${G}?q=${encodeURIComponent(q)}&maxResults=10&printType=books&${K()}`, 9000, scan)).items || []).map(x => ({id: x.id, ...x.volumeInfo}));
const full = async v => { try { const d = (await get(`${G}/${encodeURIComponent(v.id)}?${K()}`)).volumeInfo || {}; return {...v, ...d, description: tidy(d.description).length >= tidy(v.description).length ? d.description : v.description} } catch (e) { console.error(e); return v } };
async function google(b, isbn) {
  if (!cfg.booksKey) return null;
  let v = null, about = ''; if (isbn) { v = (await search('isbn:' + isbn))[0]; if (v) { v = await full(v); about = tidy(v.description) } }
  const t = b.title || v?.title, a = b.author || v?.authors?.[0] || '';
  if (about.length < 150 && t) { const l = (await search(`intitle:"${t.split(':')[0]}"${a ? ' inauthor:' + who(a) : ''}`)).filter(x => same(x.title, t) && by(x.authors, a)).sort((p, q) => !!pickIsbn(nums(q)) - !!pickIsbn(nums(p)) || (q.description || '').length - (p.description || '').length);
    for (const x of l.slice(0, 2)) { const y = await full(x), d = tidy(y.description); v ||= y; if (d.length > about.length) about = d; if (about.length >= 150) break } }
  return v && {title: v.title, author: (v.authors || []).slice(0, 3).join(' and '), pages: v.pageCount || 0, isbn: isbn || pickIsbn(nums(v)), about, img: String(v.imageLinks?.thumbnail || '').replace(/^http:/, 'https:').replace('&edge=curl', '')};
}
// Open Library sometimes files one ISBN under two books. The record that holds only this ISBN is the right one, and its own page settles any doubt.
async function right(l, isbn, ms) {
  const only = d => new Set((d.editions?.docs?.[0]?.isbn || []).map(good).filter(Boolean)).size || 1, has = l.filter(d => (d.editions?.docs?.[0]?.isbn || []).map(good).includes(isbn)), s = (has.length ? has : l).slice().sort((p, q) => only(p) - only(q)); if (!s.length || (s.length === 1 && only(s[0]) < 2)) return {d: s[0]};
  let t = ''; try { if (!ms) await polite(); t = (await get(`${O}/isbn/${isbn}.json`, ms || 9000)).title || '' } catch (e) { console.error(e) }
  const hit = t && s.find(d => same(d.title, t) || same(d.editions?.docs?.[0]?.title, t)); return {d: hit || s[0], unsure: !hit && (s.length > 1 || !!t), others: s.filter(d => d !== (hit || s[0])).map(d => d.title)};
}
async function open(b, isbn, ms) {
  const q = isbn ? 'isbn=' + isbn : 'title=' + encodeURIComponent(b.title.split(':')[0]) + (b.author ? '&author=' + encodeURIComponent(b.author.split(/ and |&/)[0].trim()) : '');
  if (!ms) await polite(); const r = await get(`${O}/search.json?${q}&limit=10&lang=en&fields=key,title,author_name,cover_i,isbn,number_of_pages_median,editions,editions.title,editions.isbn,editions.cover_i`, ms), l = r.docs || [], sure = isbn ? await right(l, isbn, ms) : {}, d = isbn ? sure.d : l.find(x => same(x.title, b.title) && by(x.author_name, b.author)); if (!d) return null;
  const e = d.editions?.docs?.[0] || {}, c = e.cover_i || d.cover_i; let about = '';
  if (!ms && /^\/works\/\w+$/.test(d.key || '')) try { await polite(); const w = await get(O + d.key + '.json'); about = tidy(w.description?.value || w.description) } catch (x) { console.error(x) }
  return {...(sure.unsure ? {unsure: true} : {}), others: sure.others || [], title: d.title.trim(), author: (d.author_name || []).slice(0, 2).join(' and '), pages: d.number_of_pages_median || 0, isbn: isbn || pickIsbn(e.isbn) || pickIsbn(d.isbn), about, img: c > 0 ? `https://covers.openlibrary.org/b/id/${+c}-M.jpg` : ''};
}
// Open Library often writes a title like a sentence and adds the series in brackets.
const small = /^(a|an|and|as|at|but|by|for|from|in|into|nor|of|on|or|the|to|with)$/, nicer = t => { t = String(t || '').trim(); const s = t.replace(/\s*\([^)]*\)?\s*$/, '') || t, w = s.split(' '); return w.length > 1 && !w.slice(1).some(x => /^\p{Lu}/u.test(x)) ? w.map((x, i) => i && small.test(x) && !/:$/.test(w[i - 1]) ? x : x.charAt(0).toUpperCase() + x.slice(1)).join(' ') : s };
// The fast answer for a scan. Open Library goes first because it has no daily limit. Google and Apple join in if it doesn't know the number or is slow.
async function apple(isbn) { const x = (await get('https://itunes.apple.com/lookup?isbn=' + isbn, 12000)).results?.[0]; return x?.trackName ? {title: x.trackName, author: x.artistName || '', pages: 0, isbn, about: tidy(x.description), img: ''} : null }
// The Internet Archive has scanned a great many paperbacks. Its lists of boxes also hold ISBNs, but those have no author.
const ten = i => { const s = i.slice(3, 12), c = (11 - [...s].reduce((t, x, n) => t + x * (10 - n), 0) % 11) % 11; return s + (c === 10 ? 'X' : c) };
const person = a => { const [l, f] = String(a || '').replace(/\s+(aut|author)\.?$/i, '').split(',').map(x => x.trim()); return f && !/\d/.test(f) ? f + ' ' + l : l };
async function archive(isbn) {
  const r = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`mediatype:texts AND isbn:(${isbn}${isbn.startsWith('978') ? ' OR ' + ten(isbn) : ''})`)}&fl%5B%5D=title&fl%5B%5D=creator&rows=5&output=json`, 7000), d = (r.response?.docs || []).find(x => x.creator && x.title); if (!d) return null;
  return {title: nicer(String([].concat(d.title)[0]).split(/ [:/;] /)[0]).slice(0, 300), author: person([].concat(d.creator)[0]).slice(0, 200), pages: 0, isbn, about: '', img: ''};
}
// Search by title, author or both. Open Library has no daily limit, so it goes first. Google and Apple step in if it fails.
async function seek(q, page = 1) {
  hot = Date.now() + 8000; const done = l => { const seen = new Set; return l.filter(x => x.title && !seen.has(x.k = head(x.title) + '|' + who(x.author)) && seen.add(x.k)) };
  try {
    const r = await get(`${O}/search.json?q=${encodeURIComponent(q)}&page=${page}&limit=20&lang=en&fields=key,title,author_name,cover_i,first_publish_year,editions,editions.title,editions.cover_i,editions.language`, 12000), l = r.docs || [];
    if (l.length || page > 1) return {more: (r.numFound || 0) > page * 20, list: done(l.map(d => { const e = d.editions?.docs?.[0], en = e?.title && (e.language || []).includes('eng'), c = (en && e.cover_i) || d.cover_i; return {title: nicer(en ? e.title : d.title).slice(0, 300), author: (d.author_name || []).slice(0, 2).join(' and ').slice(0, 200), year: d.first_publish_year || '', img: c > 0 ? `https://covers.openlibrary.org/b/id/${+c}-M.jpg` : ''} }))};
  } catch (e) { console.error(e) }
  if (cfg.booksKey && !out()) try { const l = await search(q, true); if (l.length) return {more: false, list: done(l.map(v => ({title: String(v.title || '').slice(0, 300), author: (v.authors || []).slice(0, 2).join(' and ').slice(0, 200), year: String(v.publishedDate || '').slice(0, 4), img: String(v.imageLinks?.thumbnail || '').replace(/^http:/, 'https:').replace('&edge=curl', '')})))} } catch (e) { console.error(e) }
  const a = (await get(`https://itunes.apple.com/search?entity=ebook&country=US&limit=25&term=${encodeURIComponent(q)}`, 9000)).results || []; return {more: false, list: done(a.map(x => ({title: String(x.trackName || '').replace(/\s*\([^)]*\)\s*$/, '').slice(0, 300), author: String(x.artistName || '').slice(0, 200), year: String(x.releaseDate || '').slice(0, 4), img: ''})))};
}
// Barcodes that were found once are remembered on this device, so they never cost a lookup again.
const known = (() => { try { return JSON.parse(localStorage.getItem('shelf-isbn-2')) || {} } catch { return {} } })();
try { localStorage.removeItem('shelf-isbn') } catch {}
const learn = (isbn, r) => { if (r.unsure) return r; delete known[isbn]; known[isbn] = [r.title, r.author, r.pages || 0, r.img || '']; const k = Object.keys(known); if (k.length > 2000) for (const x of k.slice(0, 200)) delete known[x]; try { localStorage.setItem('shelf-isbn-2', JSON.stringify(known)) } catch {} return r };
// Some lists hold a stand-in instead of a title: "Untitled 978...", a publisher's note, or two letters. Those are never used.
const junk = (t, a) => { const n = norm(t).replace(/ /g, ''); return !n || /^(untitled|tb[ad]|title (tb[ad]|to come|to be))\b|\b97[89]\d{10}\b|original english|english.language (work|edition)/i.test(String(t).trim()) || (n.length < 3 && !!a && !norm(a).split(' ').some(w => w.length > 2)) };
async function quick(isbn) {
  if (known[isbn] && junk(known[isbn][0], known[isbn][1])) delete known[isbn];
  if (known[isbn]) { const [title, author, pages, img] = known[isbn]; return {title, author, pages, img, isbn, about: '', part: true} }
  hot = Date.now() + 8000; let off = 0, got = false; const miss = e => { if (e?.message !== 'quota') off++; console.error(e); return null };
  const shut = blocked(), first = (shut ? Promise.resolve(null) : open({title: '', author: ''}, isbn, SCAN)).then(r => r && !junk(r.title, r.author) ? {...r, title: nicer(r.title)} : null).catch(miss), late = Promise.race([first, nap(900)]);
  const second = late.then(r => r || got || !cfg.booksKey ? null : search('isbn:' + isbn, true).then(l => { const v = l.find(x => nums(x)?.some(n => good(n) === isbn)) || (l.length === 1 ? l[0] : null); return v?.title ? {title: v.title.slice(0, 300), author: (v.authors || []).slice(0, 3).join(' and ').slice(0, 200), pages: v.pageCount || 0, isbn, about: tidy(v.description), img: String(v.imageLinks?.thumbnail || '').replace(/^http:/, 'https:').replace('&edge=curl', '')} : null })).catch(miss);
  const third = late.then(r => r || got ? null : apple(isbn)).catch(miss), fourth = late.then(r => r || got ? null : archive(isbn)).catch(miss), need = p => p.then(r => { if (!r || junk(r.title, r.author)) throw 0; return r });
  try { return learn(isbn, {...await Promise.any([need(first), need(second), need(third), need(fourth)]), part: true}) } catch { if (off || shut || out()) throw Error(off || shut ? 'slow' : 'quota'); return null } finally { got = true; hot = Date.now() + 6000 }
}
// Older paperbacks carry the store's price code. Its publisher number and the small five-digit barcode beside it make up the ISBN.
// Only publishers that used one ISBN prefix with their code are listed.
const HOUSE = {'071831': '0425', '070999': '0345', '076783': '0553', '071162': '0451', '071152': '0515', '072742': '0441', '070993': '0446', '076814': '0449', '071009': '0440', '071001': '0380', '014794': '08041', '777506': '0778'};
const fromStore = (code, add) => { let p = HOUSE[String(code).padStart(13, '0').slice(1, 7)]; if (p === '0778' && /^66/.test(add)) p = '1551'; if (!p || !/^\d{5}$/.test(add)) return ''; const s = p + add.slice(p.length - 4), c = (11 - [...s].reduce((t, x, i) => t + x * (10 - i), 0) % 11) % 11; return good(s + (c === 10 ? 'X' : c)) };
// Everything on sale by this author, with the year each title first shows up and what its listing says about itself.
// It keeps series lists complete and in order, since newer books are missing from the model's memory.
const authors = new Map, HINT = /\b(series|sequel|prequel|trilogy|saga|instal?lment|stand-?alone|novella|short story|myster(y|ies)|book (\d+|one|two|three|four|five|six|seven|eight|nine|ten)|(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|final|next|latest) (book|novel|chapter|entry))\b/i, shop = new Map;
async function stock(a, q, scan) {
  const all = {}, now = day(), add = (t, sub, d, about) => { const k = head(t); d = String(d || '').slice(0, 10); if (!k || (d && d > now.slice(0, d.length))) return; const x = all[k] ||= {t: t.trim(), y: '', h: ''}; if (d && (!x.y || d.slice(0, 4) < x.y)) x.y = d.slice(0, 4);
    for (const s of [sub, ...tidy(about).split(/(?<=[.!?])\s+|\n/)]) if (s && HINT.test(s) && x.h.length < 160 && !x.h.includes(s.trim().slice(0, 30))) x.h += (x.h ? ' / ' : '') + s.trim().slice(0, 140) };
  const pull = s => get(`${G}?q=${encodeURIComponent(s)}&maxResults=40&printType=books&langRestrict=en&${K()}`, 9000, scan), g = p => p.then(r => (r.items || []).map(x => x.volumeInfo).filter(v => /^en/.test(v.language || 'en') && by(v.authors, a)).forEach(v => add(v.title || '', v.subtitle, v.publishedDate, v.description)));
  const slow = (waiting > 2 ? Promise.reject() : polite()).then(() => get(`${O}/search.json?author=${encodeURIComponent(a)}&limit=100&fields=title,author_name,first_publish_year,language`)).then(r => (r.docs || []).filter(x => (!x.language || x.language.includes('eng')) && by(x.author_name, a) && x.author_name?.length < 5).forEach(x => add(x.title, '', x.first_publish_year))).catch(() => {});
  const t = Date.now(); if (cfg.booksKey) { if (!authors.has(a)) { const p = pull(`inauthor:"${a}"`); authors.set(a, p); p.catch(() => authors.delete(a)) } await g(authors.get(a)).catch(() => {}); if (!all[head(q)]) await g(pull(`"${q}" inauthor:"${a}"`)).catch(() => {}) } await Promise.race([slow, new Promise(r => setTimeout(r, Math.max(300, 1800 - (Date.now() - t))))]);
  return () => Object.values(all).sort((p, q) => (p.y || '9') < (q.y || '9') ? -1 : 1).slice(0, 110);
}
async function listings(b, scan) { const a = String(b.author || '').split(/ and |,|&/)[0].trim(), q = String(b.series || b.title).split(':')[0], k = norm(a) + '|' + norm(q); if (!a) return []; if (!shop.has(k)) { shop.set(k, stock(a, q, scan)); if (shop.size > 60) shop.delete(shop.keys().next().value) } return (await shop.get(k))() }
// The helper starts from an empty browser each time, so it's told how much of today's allowance it has used already.
const resume = (d, n) => { try { localStorage.setItem('shelf-day', gday() + ' ' + (d === gday() ? n || 0 : 0)) } catch {} }, todayUsed = () => ({day: gday(), used: spent()});
window.LOOKUP = {resume, today: todayUsed, seek, junk, check: isbn => open({title: '', author: ''}, isbn).then(r => r && !junk(r.title, r.author) ? r : null), low, blocked, out, nicer, good, same, listings, quick, fromStore, spent, find: async (b, isbn = '') => {
  const slow = open(b, isbn), one = p => Promise.allSettled([p]).then(r => r[0]), [g] = await Promise.all([one(google(b, isbn))]), o = await one(Promise.race([slow, new Promise((_, n) => setTimeout(() => n(Error('slow')), g.value ? 5000 : 12000))])); if (g.status === 'rejected') console.error(g.reason);
  if (o.status === 'rejected' && !g.value) throw o.reason; if (g.status === 'rejected' && !o.value) throw g.reason;
  const a = g.value || {}, z = o.value || {}, r = {title: String(z.title || a.title || '').slice(0, 300), author: String(z.author || a.author || '').slice(0, 200), pages: Math.min(9999, Math.max(0, Math.round(a.pages || z.pages || 0))), isbn: isbn || a.isbn || z.isbn || '', about: (a.about || '').length < 400 && (z.about || '').length > (a.about || '').length ? z.about : a.about || '', img: z.img || a.img || ''};
  if (r.title && g.status === 'rejected' && r.about.length < 150) r.partial = true; return r.title ? r : null;
}};
}
