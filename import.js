// Brings in reading history exported from other apps. The file is read on this device.
{
const S = window.SHELF, LIB = window.LIB, $ = i => document.getElementById(i), {esc, norm, last, NAME, DONE} = S;
let rows = [], heads = [], map = {}, name = '';
const flat = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Column names used by different apps, best match first.
const COLS = {
  title: ['Title', ['title', 'book title', 'book', 'name', 'book name']], author: ['Author', ['author', 'authors', 'primary author', 'author s', 'creators', 'creator', 'author name', 'writer', 'author l f']],
  status: ['Status', ['exclusive shelf', 'read status', 'reading status', 'status', 'collections', 'shelf', 'shelves', 'bookshelf', 'bookshelves', 'state', 'list']],
  end: ['Date finished', ['date read', 'last date read', 'date finished', 'finished', 'date completed', 'completed', 'end date', 'finish date', 'date ended', 'read date', 'finished reading', 'completed date']],
  start: ['Date started', ['date started', 'started', 'start date', 'began', 'began date', 'started reading']], rating: ['Rating', ['my rating', 'star rating', 'rating', 'user rating', 'stars', 'your rating', 'score']],
  isbn: ['ISBN', ['isbn13', 'isbn 13', 'ean isbn13', 'isbn uid', 'isbn', 'isbns', 'isbn10', 'isbn 10', 'ean']], notes: ['Notes or review', ['my review', 'review', 'private notes', 'notes', 'comments', 'comment', 'private comment']],
  series: ['Series', ['series', 'series name']], num: ['Number in series', ['series number', 'series position', 'volume', 'number in series', 'book number']], pages: ['Pages', ['number of pages', 'page count', 'pages', 'num pages', 'length']]};
const HID = {isbn2: ['isbn', 'isbn10', 'isbn 10'], notes2: ['private notes', 'notes'], span: ['dates read'], owned: ['owned copies', 'owned'], added: ['date added', 'added', 'entry date', 'date created'], more: ['bookshelves', 'tags']};

function table(t) {
  const first = t.slice(0, (t.search(/\r?\n/) + 1 || t.length + 1) - 1), d = ['\t', ',', ';', '|'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0], out = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c } else if (c === '"' && !f) q = true; else if (c === d) { r.push(f); f = '' } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); f = ''; if (r.some(x => x.trim())) out.push(r); r = [] } else f += c }
  r.push(f); if (r.some(x => x.trim())) out.push(r); return out;
}
const text = v => v == null ? '' : Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : typeof v === 'object' ? String(v.name || v.title || v.fl || v.lf || Object.values(v).map(text).filter(Boolean).join(', ')) : String(v);
function objects(j) { let l = Array.isArray(j) ? j : Object.values(j).find(v => Array.isArray(v) && v.length && typeof v[0] === 'object') || Object.values(j); l = l.filter(x => x && typeof x === 'object').map(x => x.book && typeof x.book === 'object' ? {...x.book, ...x, book: undefined} : x); const h = [...new Set(l.slice(0, 200).flatMap(Object.keys))].filter(k => k !== 'book'); return [h, ...l.map(x => h.map(k => text(x[k])))] }
async function words(f) { const b = new Uint8Array(await f.arrayBuffer()); if (b[0] === 0x50 && b[1] === 0x4b || b[0] === 0xd0 && b[1] === 0xcf) throw {say: 'That’s a spreadsheet or zip file. Open it, save it as CSV, then choose that file.'}; if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b); try { return new TextDecoder('utf-8', {fatal: true}).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) } }

const pad = n => String(n).padStart(2, '0'), real = (y, m, d) => y > 1900 && y < 2100 && m > 0 && m < 13 && d > 0 && d < 32 ? `${y}-${pad(m)}-${pad(d)}` : '';
let dayFirst = false;
function date(s) { s = String(s || '').trim(); let m; if (m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)) return real(+m[1], +m[2], +m[3]); if (m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/)) return dayFirst || +m[1] > 12 ? real(+m[3], +m[2], +m[1]) : real(+m[3], +m[1], +m[2]); if (/[a-z]{3}/i.test(s) && /\d{4}/.test(s) && /\b\d{1,2}\b/.test(s)) { const d = new Date(s); if (!isNaN(d)) return real(d.getFullYear(), d.getMonth() + 1, d.getDate()) } return '' }
function status(s) { s = ' ' + flat(s) + ' '; if (/ dnf | did not finish | didn t finish | didnt finish | not finished | abandon| dropped | gave up | unfinished /.test(s)) return 'dnf'; if (/ currently | in progress | reading now | now reading /.test(s) || s === ' reading ') return 'reading'; if (/ to read | want | wish| tbr | plan | to be read /.test(s)) return 'want'; if (/ unread | not read | not started /.test(s)) return 'have'; if (/ read | finished | complete/.test(s)) return 'read'; if (/ own| have | your library | library /.test(s)) return 'have'; return '' }
const plainText = t => new DOMParser().parseFromString(String(t || '').replace(/<br\s*\/?>/gi, '\n'), 'text/html').body.textContent.trim();
const at = (r, k) => map[k] >= 0 ? String(r[map[k]] ?? '').trim() : '';

function build() {
  const like = $('iml').checked, fallback = $('imd').value, max = Math.max(0, ...rows.map(r => parseFloat(at(r, 'rating').replace(',', '.')) || 0)), scale = max > 10 ? 100 : max > 5 ? 10 : 5, seen = new Set, out = [], n = {have: 0, none: 0, bad: 0};
  dayFirst = ['end', 'start', 'added'].some(k => rows.some(r => /^(1[3-9]|2\d|3[01])[-/.]\d{1,2}[-/.]\d{4}/.test(at(r, k))));
  rows.forEach((r, i) => {
    let title = plainText(at(r, 'title')), series = at(r, 'series'), num = parseFloat(at(r, 'num')) || 0, m; if (!title) return n.bad++;
    if (m = title.match(/^(.*?)\s*\(([^()]+?),?\s*(?:#|book |vol\.? ?)(\d+(?:\.\d+)?)[^()]*\)$/i)) { title = m[1]; series ||= m[2]; num ||= +m[3] } if (m = series.match(/^(.*?)[\s,;(]*#?(\d+(?:\.\d+)?)\)?$/)) { series = m[1]; num ||= +m[2] }
    let author = plainText(at(r, 'author')).replace(/\s+/g, ' '); if (m = author.match(/^([^,]+), ([^,]+)$/)) { if (!/ /.test(m[1]) || /^(de|van|von|le|la|du|st\.?) /i.test(m[1])) author = m[2] + ' ' + m[1]; else author = m[1] + ' and ' + m[2] } else author = author.split(/, |;/).slice(0, 3).join(' and ');
    const isbn = [at(r, 'isbn'), at(r, 'isbn2')].flatMap(x => x.replace(/[="'[\]]/g, '').split(/[,;| ]+/)).map(window.LOOKUP.good).find(Boolean) || '';
    const spans = at(r, 'span').split(/[,;]\s*/).filter(Boolean).map(x => { const d = x.match(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/g) || []; return {a: d.length > 1 ? date(d[0]) : '', b: date(d[d.length - 1])} }).filter(x => x.b).sort((p, q) => p.b.localeCompare(q.b)), ends = at(r, 'end').split(/[,;|]\s*(?=\d{4})/).map(date).filter(Boolean).sort();
    let end = ends.at(-1) || spans.at(-1)?.b || '', start = date(at(r, 'start').split(/[,;|]\s*(?=\d{4})/).at(-1)) || (spans.at(-1)?.b === end ? spans.at(-1)?.a : '') || '', st = status(at(r, 'status')) || status(at(r, 'more')); if (!st || (st === 'have' && end)) st = end ? 'read' : st; if (st === 'want' && parseInt(at(r, 'owned')) > 0) st = 'have';
    if (!st) { n.none++; st = fallback } if (!DONE(st)) end = ''; if (st === 'want' || st === 'have' || (start && end && start > end)) start = '';
    const k = isbn || norm(title) + '|' + norm(last(author)), dup = S.books().some(b => (isbn && b.isbn === isbn) || (window.LOOKUP.same(b.title, title) && (!author || !b.author || norm(last(b.author)) === norm(last(author))))); if (dup || seen.has(k)) return n.have++; seen.add(k);
    const v = (parseFloat(at(r, 'rating').replace(',', '.')) || 0) / scale, notes = [at(r, 'notes'), map.notes2 === map.notes ? '' : at(r, 'notes2')].map(plainText).filter(Boolean).join('\n\n'), ad = Date.parse(date(at(r, 'added')));
    out.push({...S.blank, title: title.slice(0, 300), author: author.slice(0, 200), status: st, liked: like && DONE(st) && v ? v >= .8 ? 'yes' : v <= .4 ? 'no' : '' : '', notes: notes.slice(0, 20000), isbn, series: series.slice(0, 120), num: series ? Math.min(999, num) : 0, pages: Math.min(9999, Math.max(0, parseInt(at(r, 'pages')) || 0)), started: start, finished: end, past: st === 'read' ? [...new Set([...ends, ...spans.map(x => x.b)])].filter(x => x !== end).sort().slice(-50) : [], added: (ad || Date.now()) - i});
  });
  return {out, n, rated: max > 0};
}
let made = null;
function show() {
  made = build(); const {out, n, rated} = made, c = {}; for (const b of out) c[b.status] = (c[b.status] || 0) + 1;
  $('ims').textContent = map.title < 0 ? 'Which column holds the titles?' : `${out.length} new book${out.length === 1 ? '' : 's'} found`; $('imc').innerHTML = `<div class="bars">${Object.keys(NAME).filter(k => c[k]).map(k => `<div><span>${NAME[k]}</span><i><b style="width:${c[k] / out.length * 100}%"></b></i><em>${c[k]}</em></div>`).join('')}</div>`;
  $('imdw').hidden = !n.none; $('imlw').hidden = !rated; $('imn').textContent = [rated && $('iml').checked ? '4 stars and up becomes “I liked it”, 2 and under “Not for me”.' : '', n.have ? `${n.have} already on your shelf or repeated, so they’ll be skipped.` : '', n.bad ? `${n.bad} without a title left out.` : ''].filter(Boolean).join(' ');
  $('img').textContent = out.length ? `Add ${out.length} book${out.length === 1 ? '' : 's'}` : 'Nothing to add'; $('img').disabled = !out.length;
}
const reset = () => { $('im1').hidden = false; $('im2').hidden = true; $('ime').textContent = '' };
$('imp').onclick = $('imp2').onclick = () => { if ($('acct').open) $('acct').close(); reset(); $('impd').showModal() };
$('imf').onclick = () => $('imi').click(); $('imb').onclick = reset;
$('imi').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('ime').textContent = 'Reading the file…';
  try { if (f.size > 3e7) throw {say: 'That file is too big to be a book list.'}; const t = (await words(f)).replace(/^\uFEFF/, ''); let l; if (/^\s*[[{]/.test(t)) l = objects(JSON.parse(t)); else l = table(t); if (l.length < 2) throw {say: 'No books were found in that file.'};
    heads = l[0].map(x => x.trim()); rows = l.slice(1); const F = heads.map(flat), find = a => { for (const x of a) { const i = F.indexOf(x); if (i >= 0) return i } return -1 }; map = {}; for (const k in COLS) map[k] = find(COLS[k][1]); for (const k in HID) map[k] = find(HID[k]);
    if (map.title < 0) map.title = F.findIndex(x => /title/.test(x)); if (map.author < 0) map.author = F.findIndex(x => /author/.test(x)); if (map.status >= 0 && !rows.some(r => status(at(r, 'status')))) map.status = -1;
    $('imd').innerHTML = Object.entries(NAME).map(([k, v]) => `<option value="${k}"${k === 'have' ? ' selected' : ''}>${v}</option>`).join(''); $('iml').checked = true;
    $('imx').innerHTML = Object.entries(COLS).map(([k, [n]]) => `<label class="f">${n}<select class="in2" data-k="${k}"><option value="-1">Not in this file</option>${heads.map((x, i) => `<option value="${i}"${i === map[k] ? ' selected' : ''}>${esc(x || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`).join('');
    $('imm').open = map.title < 0; $('im1').hidden = true; $('im2').hidden = false; show() } catch (x) { console.error(x); $('ime').textContent = x.say || 'That file couldn’t be read. Export it as CSV and try again.' } };
$('imx').onchange = e => { map[e.target.dataset.k] = +e.target.value; show() }; $('imd').onchange = $('iml').onchange = show;
$('img').onclick = () => { const o = {}, t = Date.now().toString(36); made.out.forEach((b, i) => o['i' + t + i.toString(36)] = b); LIB.many(o); $('impd').close(); S.toast(`Added ${made.out.length} book${made.out.length === 1 ? '' : 's'}.`, 'Undo', () => Object.keys(o).forEach(id => LIB.del(id))); setTimeout(S.drip, 3000) };
}
