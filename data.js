// Accounts, saving and cover reading. app.js uses the small LIB object made here.
{
const cfg = window.SHELF_CONFIG || {}, live = !!(cfg.firebase?.apiKey && cfg.firebase?.projectId), F = window.FB, $ = i => document.getElementById(i);
let auth, fs, model, spare, uid = null, stop = null, stop2 = null, heard = () => {}, told = () => {};
const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch {} }, kept = k => { try { return localStorage.getItem(k) || '' } catch { return '' } };
if (live) {
  const app = F.initializeApp(cfg.firebase);
  if (cfg.coverKey) try {
    F.initializeAppCheck(app, {provider: new F.ReCaptchaEnterpriseProvider(cfg.coverKey), isTokenAutoRefreshEnabled: true});
    const ai = F.getAI(app, {backend: new F.GoogleAIBackend()}), make = m => F.getGenerativeModel(ai, {model: m, generationConfig: {responseMimeType: 'application/json', temperature: .2}}); model = make(cfg.coverModel); if (cfg.backupModel) spare = make(cfg.backupModel);
  } catch (e) { console.error(e) }
  auth = F.initializeAuth(app, {persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence]});
  // Keeps a copy on the device: the shelf opens with no signal and sends changes later.
  fs = F.initializeFirestore(app, {ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({tabManager: F.persistentMultipleTabManager()})});
  if (cfg.test) { F.connectAuthEmulator(auth, cfg.test.auth, {disableWarnings: true}); F.connectFirestoreEmulator(fs, '127.0.0.1', cfg.test.fs) }
}

// ---- saving
const ref = id => F.doc(fs, 'users', uid, 'books', id), member = () => F.doc(fs, 'members', uid);
const bad = e => { console.error(e); window.SHELF_SAY(e.code === 'resource-exhausted' ? 'Today’s free limit is used up. Changes are saved here and will sync tomorrow.' : 'That change couldn’t be saved. Please try it again.') };
let mine = {}, facts = {};
const push = () => { keep('shelf-preview-4', JSON.stringify(mine)); heard(Object.entries(mine).map(([id, d]) => ({...d, id}))) };
const LIB = window.LIB = live ? {
  put: (id, d) => { F.setDoc(ref(id), d).catch(bad) }, patch: (id, p) => { F.updateDoc(ref(id), p).catch(bad) }, del: id => { F.deleteDoc(ref(id)).catch(bad) }
} : {put: (id, d) => { mine[id] = d; push() }, patch: (id, p) => { mine[id] = {...mine[id], ...p}; push() }, del: id => { delete mine[id]; push() }};
LIB.many = o => { if (!live) { Object.assign(mine, o); return push() } const e = Object.entries(o); for (let i = 0; i < e.length; i += 15) { const w = F.writeBatch(fs); e.slice(i, i + 15).forEach(([id, x]) => w.set(ref(id), x)); w.commit().catch(bad) } };
LIB.live = live; LIB.on = f => heard = f; LIB.onInfo = f => told = f;
// Goals, saved recommendations and hidden ones.
LIB.info = (k, d) => { if (live) F.setDoc(F.doc(fs, 'users', uid, 'info', k), d).catch(bad); else { facts[k] = d; keep('shelf-facts-2', JSON.stringify(facts)); told({...facts}) } };

// ---- the background helper. It asks only for books that still need details, and never for notes, likes or dates.
const helpRef = () => F.doc(fs, 'config', 'helper'), WANTS = ['title', 'author', 'status', 'isbn', 'about', 'img', 'color', 'pages', 'genre', 'looked', 'sorted', 'series', 'num', 'mates'];
const open = v => 'arrayValue' in v ? (v.arrayValue.values || []).map(open) : 'mapValue' in v ? opened(v.mapValue.fields) : 'integerValue' in v ? +v.integerValue : 'nullValue' in v ? null : Object.values(v)[0], opened = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, open(v)]));
const need = {from: [{collectionId: 'books'}], where: {compositeFilter: {op: 'OR', filters: ['looked', 'sorted'].map(k => ({fieldFilter: {field: {fieldPath: k}, op: 'EQUAL', value: {booleanValue: false}}}))}}};
const askDb = async (u, what, body) => { const r = await fetch(`https://firestore.googleapis.com/v1/projects/${cfg.firebase.projectId}/databases/(default)/documents/users/${u}:${what}`, {method: 'POST', headers: {Authorization: 'Bearer ' + await auth.currentUser.getIdToken(), 'Content-Type': 'application/json'}, body: JSON.stringify(body)}); if (!r.ok) throw Error('The helper can’t open the shelves (' + r.status + '). Check the database rules.'); return r.json() };
if (live) LIB.helper = {
  on: async () => { const s = await F.getDocFromServer(helpRef()).catch(() => null), d = s?.data(); return d?.uid === auth.currentUser?.uid ? d : null },
  readers: async () => (await F.getDocs(F.collection(fs, 'members'))).docs.map(d => d.id).filter(id => id !== auth.currentUser.uid),
  waiting: async u => +((await askDb(u, 'runAggregationQuery', {structuredAggregationQuery: {structuredQuery: need, aggregations: [{alias: 'n', count: {}}]}}))[0]?.result?.aggregateFields?.n?.integerValue || 0),
  visit: async u => { stop?.(); stop2?.(); stop = stop2 = null; const l = (await askDb(u, 'runQuery', {structuredQuery: {...need, select: {fields: WANTS.map(fieldPath => ({fieldPath}))}, limit: 12}})).filter(x => x.document).map(x => ({...opened(x.document.fields), id: x.document.name.split('/').pop()})); uid = u; heard(l); return l },
  saved: () => wait(F.waitForPendingWrites(fs), 15000), done: d => F.updateDoc(helpRef(), d)
};

// ---- reading a photo. Google's model on the real site, Claude in the preview.
const claude = !live && window.claude?.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
const b64 = b => new Promise((ok, no) => { const r = new FileReader; r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b) });
LIB.canRead = async () => !!(model || await claude);
// Google allows a set number of free requests a minute for each model. When one is used up the other takes over, and
// background work (bg) leaves room for the book in someone's hand.
const rest = [0, 0], calls = [], nap = ms => new Promise(r => setTimeout(r, ms));
async function run(parts, bg, alt) {
  for (let t = 0; t < 4; t++) {
    const now = Date.now(); while (calls[0] < now - 60000) calls.shift(); if (bg && calls.length > 9) throw Error('busy');
    const m = [model, spare], i = (alt ? [1, 0] : [0, 1]).find(j => m[j] && rest[j] <= now) ?? -1;
    if (i < 0) { const w = Math.min(...rest.filter((x, j) => m[j])) - now; if (bg || w > 20000) throw Error('429 quota'); await nap(w + 300); continue }
    calls.push(now);
    try { const r = await Promise.race([m[i].generateContent(parts), nap(i ? 25000 : 14000).then(() => { throw Error('slow') })]); return JSON.parse(r.response.text().replace(/^```\w*|```$/g, '')) }
    catch (e) { const x = String(e?.message || e); if (/429|quota|exhausted/i.test(x)) rest[i] = Date.now() + (/PerDay/.test(x) ? 36e5 : Math.min(60, Math.ceil(+(x.match(/retry in ([\d.]+)s/i)?.[1] || 30))) * 1000); else if (/slow|50\d|overloaded|404/.test(x)) rest[i] = Date.now() + 15000; else if (t) throw e }
  }
  throw Error('429 quota');
}
LIB.ask = async (prompt, bg, alt) => { const c = await claude; return c ? c.json(prompt, {modelTier: 'default'}) : run(prompt, bg, alt) };
LIB.read = async (prompt, blob) => { const c = await claude; return c ? c.json(prompt, {images: [].concat(blob), modelTier: 'default'}) : run([prompt, ...await Promise.all([].concat(blob).map(async b => ({inlineData: {mimeType: 'image/jpeg', data: await b64(b)}})))]) };

// ---- sign in
let mode = 'create', working = false, anyone = false;
const joinRef = () => F.doc(fs, 'config', 'join'), codeBox = () => { const on = /create|finish/.test(mode) && !anyone; $('w-code').hidden = !on; $('s-code').disabled = !on; if (mode === 'finish') $('s-p').textContent = anyone ? 'One more tap and your shelf is ready.' : T.finish[1] };
const T = {
  create: ['Create your account', 'Your shelf is private, and it follows you to any phone or computer.', 'Create account', 'email pass code'],
  signin: ['Welcome back', 'Sign in to open your bookshelf.', 'Sign in', 'email pass'],
  finish: ['Almost there', 'Add your invite code to finish.', 'Open my bookshelf', 'code'],
  forgot: ['Reset your password', 'Enter your email and we’ll send a link to choose a new one.', 'Send link', 'email']};
const err = t => { $('s-err').textContent = t || ''; $('s-err').hidden = !t }, good = t => { $('s-ok').textContent = t || ''; $('s-ok').hidden = !t };
function screen(m) {
  mode = m; const on = T[m][3].split(' '); $('auth').hidden = false; $('app').hidden = true;
  $('s-h').textContent = T[m][0]; $('s-p').textContent = T[m][1]; $('s-go').textContent = T[m][2];
  for (const k of ['email', 'pass', 'code']) { $('w-' + k).hidden = !on.includes(k); $('s-' + k).disabled = !on.includes(k) }
  $('s-pass').value = ''; $('s-pass').autocomplete = m === 'signin' ? 'current-password' : 'new-password'; $('s-hint').hidden = m === 'signin';
  $('s-swap').textContent = {create: 'I already have an account', signin: 'Create an account', finish: 'Use a different account', forgot: 'Back to sign in'}[m];
  $('s-forgot').hidden = m !== 'signin'; err(''); good(''); codeBox();
  if (live && /create|finish/.test(m)) F.getDocFromServer(joinRef()).then(s => { anyone = s.data()?.open === true; codeBox() }).catch(() => {});
}
const plain = e => ({'auth/email-already-in-use': 'That email already has an account. Try signing in.', 'auth/invalid-credential': 'That email and password don’t match.', 'auth/wrong-password': 'That email and password don’t match.', 'auth/user-not-found': 'That email and password don’t match.', 'auth/weak-password': 'Please choose a longer password.', 'auth/password-does-not-meet-requirements': 'Please choose a stronger password.', 'auth/invalid-email': 'Please check that email address.', 'auth/too-many-requests': 'Too many tries. Please wait a few minutes.', 'auth/network-request-failed': 'No connection. Check your internet and try again.', 'auth/user-disabled': 'This account has been turned off.', 'auth/operation-not-allowed': 'Email sign-in isn’t turned on in Firebase yet.', unavailable: 'No connection. Check your internet and try again.'}[e.code] || e.say || 'That didn’t work. Please try again.');
async function join(user) {
  uid = user.uid;
  try { await F.setDoc(member(), {code: $('s-code').value.trim(), email: user.email, joined: Date.now()}) } catch (e) { uid = null; throw e.code === 'permission-denied' ? {code: 'invite', say: $('s-code').value.trim() ? 'That invite code isn’t right.' : 'Please enter your invite code.'} : e }
}
$('s-form').onsubmit = async e => {
  e.preventDefault(); err(''); good(''); if (working) return; working = true; $('s-go').disabled = true;
  const email = $('s-email').value.trim(), pass = $('s-pass').value;
  try {
    if (mode === 'forgot') { await F.sendPasswordResetEmail(auth, email); good(`If ${email} has an account, a link is on its way. Check your spam folder too.`) }
    else if (mode === 'signin') await enter((await F.signInWithEmailAndPassword(auth, email, pass)).user);
    else if (mode === 'finish') { await join(auth.currentUser); await enter(auth.currentUser) }
    else { const {user} = await F.createUserWithEmailAndPassword(auth, email, pass);
      try { await join(user) } catch (x) { if (x.code === 'invite') await F.deleteUser(user); throw x }
      await enter(user) }
  } catch (x) { console.error(x); err(plain(x)) } finally { working = false; $('s-go').disabled = false }
};
$('s-swap').onclick = async () => { if (mode === 'finish') await F.signOut(auth); screen(mode === 'create' || mode === 'forgot' || mode === 'finish' ? 'signin' : 'create') };
$('s-forgot').onclick = () => screen('forgot');
async function enter(user) {
  uid = user.uid; let m; try { m = await wait(F.getDocFromServer(member()), navigator.onLine ? 6000 : 1) } catch (e) { console.error(e) }
  if (m && !m.exists()) return screen('finish');
  $('auth').hidden = true; $('app').hidden = false; $('p-mail').textContent = user.email;
  if (m && !m.data().email) F.updateDoc(member(), {email: user.email}).catch(() => {});
  F.getDocFromServer(access()).then(s => { code = s.data()?.code || ''; $('own').hidden = false; return F.getDocFromServer(joinRef()) }).then(s => { anyone = s.data()?.open === true; showOpen() }).catch(() => {});
  stop?.(); stop = F.onSnapshot(F.collection(fs, 'users', uid, 'books'), s => heard(s.docs.map(d => ({...d.data(), id: d.id}))), bad);
  stop2?.(); stop2 = F.onSnapshot(F.collection(fs, 'users', uid, 'info'), s => told(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), bad);
}

// ---- account
$('me').onclick = () => { $('p-msg').textContent = ''; $('acct').showModal(); if (!$('own').hidden) { $('o-code').value = code; tell(''); readers() } };
const say = t => $('p-msg').textContent = t, recheck = p => F.reauthenticateWithCredential(auth.currentUser, F.EmailAuthProvider.credential(auth.currentUser.email, p));
const act = f => async e => { e.preventDefault(); const b = e.submitter || e.target; b.disabled = true; say(''); try { await f() } catch (x) { console.error(x); say(plain(x)) } b.disabled = false };
$('p-p').onsubmit = act(async () => { await recheck($('p-old').value); await F.updatePassword(auth.currentUser, $('p-new').value); $('p-p').reset(); say('Password changed.') });
const leave = async () => { stop?.(); stop2?.(); await F.signOut(auth); await F.terminate(fs); await F.clearIndexedDbPersistence(fs).catch(() => {}); location.reload() };
$('p-out').onclick = act(async () => { if (!await wait(F.waitForPendingWrites(fs).then(() => true), 5000)) return say('Some changes haven’t synced yet. Connect to the internet, then sign out.'); await leave() });
$('p-d').onsubmit = act(async () => { await recheck($('p-dp').value); const s = await F.getDocs(F.collection(fs, 'users', uid, 'books'));
  for (let i = 0; i < s.docs.length; i += 400) { const w = F.writeBatch(fs); s.docs.slice(i, i + 400).forEach(d => w.delete(d.ref)); await w.commit() }
  for (const d of (await F.getDocs(F.collection(fs, 'users', uid, 'info'))).docs) await F.deleteDoc(d.ref);
  await F.deleteDoc(member()); await F.deleteUser(auth.currentUser); await leave() });

// ---- owner tools: only the owner's email can use these, and the database rules enforce that
const access = () => F.doc(fs, 'config', 'access'), tell = t => { $('o-t').textContent = t };
let code = '';
const showOpen = () => { $('o-open').checked = anyone; $('o-open').disabled = false; $('o-s').textContent = anyone ? 'On. Anyone who finds the link can make an account.' : 'Off. New readers need the invite code.' };
$('o-open').onchange = async e => { const v = e.target.checked; e.target.disabled = true; tell(''); try { await F.setDoc(joinRef(), {open: v}); anyone = v } catch (x) { console.error(x); tell(plain(x)) } showOpen(); $('o-open').focus() };
$('o-c').onsubmit = async e => { e.preventDefault(); const v = $('o-code').value.trim(); if (v.length < 6) return tell('Use at least 6 characters.');
  e.submitter && (e.submitter.disabled = true); try { await F.setDoc(access(), {code: v}); code = v; tell(anyone ? 'Saved. It isn’t needed while anyone can join.' : 'Saved. New readers need this code to join.') } catch (x) { console.error(x); tell(plain(x)) } e.submitter && (e.submitter.disabled = false) };
$('o-inv').onclick = async () => { if (!code && !anyone) return tell('Save an invite code first.'); const t = `Here’s your bookshelf app: ${HOME}${anyone ? '' : '\nYour invite code: ' + code}`;
  try { await navigator.clipboard.writeText(t); tell('Invite copied. Paste it into a text or email.') } catch { tell(t) } };
// One account can keep everyone's books filled in while the app is closed. A scheduled job on GitHub signs in as it.
let folks = [], aide = null; const nameOf = id => folks.find(r => r.id === id)?.email || 'a reader who left';
function showAide() {
  const on = !!aide?.uid, t = aide?.ran && new Date(aide.ran).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); $('o-hx').hidden = !on; $('o-h').hidden = on;
  $('o-hs').textContent = !on ? 'Off. Books are only filled in while someone has the app open.' : !t ? `On, using ${nameOf(aide.uid)}. It hasn’t run yet.` : Date.now() - aide.ran > 864e5 ? `It hasn’t run since ${t}. Check the Actions page on GitHub.` : `On, using ${nameOf(aide.uid)}. Last ran ${t} and filled in ${aide.did === 1 ? '1 book' : (aide.did || 0) + ' books'}. ${aide.left ? aide.left + ' still waiting.' : 'Nothing is waiting.'}`;
}
$('o-h').onsubmit = async e => { e.preventDefault(); const m = $('o-he').value.trim().toLowerCase(), r = folks.find(r => (r.email || '').toLowerCase() === m); if (!r) return tell('No reader here has that email. Create the helper’s account first.'); if (r.id === uid) return tell('Use a separate account, not your own.');
  if (!confirm(`Make ${r.email} the background helper? That account will be able to open every reader’s shelf.`)) return; tell(''); try { await F.setDoc(helpRef(), {uid: r.id}); aide = {uid: r.id}; $('o-he').value = ''; await readers() } catch (x) { console.error(x); tell(plain(x)) } };
$('o-hx').onclick = async () => { try { await F.deleteDoc(helpRef()); aide = null; tell('The background helper is off.'); await readers() } catch (x) { console.error(x); tell(plain(x)) } };
async function readers() {
  const box = $('o-l'); try {
    const all = (await F.getDocs(F.collection(fs, 'members'))).docs.map(d => ({id: d.id, ref: d.ref, ...d.data()})).sort((a, b) => (b.id === uid) - (a.id === uid) || (a.joined || 0) - (b.joined || 0));
    folks = all; aide = (await F.getDocFromServer(helpRef()).catch(() => null))?.data() || null; showAide();
    $('o-n').textContent = all.length === 1 ? '1 reader' : all.length + ' readers';
    box.replaceChildren(...all.map(r => { const li = document.createElement('li'), s = document.createElement('span'), n = document.createElement('small'); s.textContent = r.email || 'Email shows the next time they open the app';
      n.textContent = [r.id === uid && 'You', r.id === aide?.uid && 'Background helper', r.joined && 'Joined ' + new Date(r.joined).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'})].filter(Boolean).join(', '); s.append(n); li.append(s);
      if (r.id !== uid) { const b = document.createElement('button'); b.type = 'button'; b.className = 'plain'; b.textContent = 'Remove'; b.setAttribute('aria-label', 'Remove ' + (r.email || 'this reader')); let sure = false;
        b.onclick = async () => { if (!sure) { sure = true; b.textContent = 'Tap again to remove'; b.removeAttribute('aria-label'); return } b.disabled = true;
          try { await F.deleteDoc(r.ref); await readers(); tell(anyone ? 'Removed. They can rejoin while anyone can join.' : 'Removed. Change the invite code so they can’t rejoin.') } catch (x) { console.error(x); b.disabled = false; tell(plain(x)) } }; li.append(b) }
      return li }));
  } catch (x) { console.error(x); $('o-n').textContent = 'Readers'; tell('The reader list couldn’t load. ' + plain(x)) }
}

// ---- home screen
const onHome = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const old = location.hostname.endsWith('github.io'), HOME = old ? 'https://thebookroom.web.app/' : location.origin + location.pathname; if (live) $('moved').hidden = !old;
if (live && !old && !onHome && (ios || /Android/.test(ua))) { $('a2h').hidden = false;
  $('a2h-t').textContent = ios ? 'In Safari, tap Share, then Add to Home Screen. Open it from the new icon, then create your account there.' : 'In Chrome, tap the three dots, then Add to Home screen. Open it from the new icon.' }
if (live && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

window.START = () => {
  if (live) return auth.authStateReady().then(() => auth.currentUser ? enter(auth.currentUser) : screen('create')).catch(e => { screen('signin'); err(plain(e)) });
  // Preview: no login, sample books, saved in this browser only.
  $('auth').hidden = true; $('app').hidden = false; $('me').hidden = true; $('pre').hidden = false;
  try { mine = JSON.parse(kept('shelf-preview-4')) } catch { mine = window.SAMPLES(); try { for (const o of ['shelf-preview-2', 'shelf-preview-3']) for (const [k, v] of Object.entries(JSON.parse(kept(o) || '{}'))) if (!/^s\d+$/.test(k)) mine[k] = v } catch {} } push();
  try { facts = JSON.parse(kept('shelf-facts-2')) } catch { facts = {goals: {books: 12, month: 1}} } told({...facts});
};
}
