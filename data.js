// Accounts, saving and cover reading. app.js uses the small LIB object made here.
{
const cfg = window.SHELF_CONFIG || {}, live = !!(cfg.firebase?.apiKey && cfg.firebase?.projectId), F = window.FB, $ = i => document.getElementById(i);
let auth, fs, model, uid = null, name = '', stop = null, stop2 = null, heard = () => {}, told = () => {};
const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch {} }, kept = k => { try { return localStorage.getItem(k) || '' } catch { return '' } };
if (live) {
  const app = F.initializeApp(cfg.firebase);
  if (cfg.coverKey) try {
    F.initializeAppCheck(app, {provider: new F.ReCaptchaEnterpriseProvider(cfg.coverKey), isTokenAutoRefreshEnabled: true});
    model = F.getGenerativeModel(F.getAI(app, {backend: new F.GoogleAIBackend()}), {model: cfg.coverModel, generationConfig: {responseMimeType: 'application/json'}});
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

// ---- reading a photo. Google's model on the real site, Claude in the preview.
const claude = !live && window.claude?.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
const b64 = b => new Promise((ok, no) => { const r = new FileReader; r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b) });
LIB.canRead = async () => !!(model || await claude);
LIB.ask = async prompt => { const c = await claude; if (c) return c.json(prompt, {modelTier: 'default'}); return JSON.parse((await model.generateContent(prompt)).response.text().replace(/^```\w*|```$/g, '')) };
LIB.read = async (prompt, blob) => {
  const c = await claude; if (c) return c.json(prompt, {images: [blob], modelTier: 'default'});
  const r = await model.generateContent([prompt, {inlineData: {mimeType: 'image/jpeg', data: await b64(blob)}}]);
  return JSON.parse(r.response.text().replace(/^```\w*|```$/g, ''));
};

// ---- sign in
let mode = 'create', working = false;
const T = {
  create: ['Create your account', 'Your shelf is private, and it follows you to any phone or computer.', 'Create account', 'name email pass code'],
  signin: ['Welcome back', 'Sign in to open your bookshelf.', 'Sign in', 'email pass'],
  finish: ['Almost there', 'Add your name and invite code to finish.', 'Open my bookshelf', 'name code'],
  forgot: ['Reset your password', 'Enter your email and we’ll send a link to choose a new one.', 'Send link', 'email']};
const err = t => { $('s-err').textContent = t || ''; $('s-err').hidden = !t }, good = t => { $('s-ok').textContent = t || ''; $('s-ok').hidden = !t };
function screen(m) {
  mode = m; const on = T[m][3].split(' '); $('auth').hidden = false; $('app').hidden = true;
  $('s-h').textContent = T[m][0]; $('s-p').textContent = T[m][1]; $('s-go').textContent = T[m][2];
  for (const k of ['name', 'email', 'pass', 'code']) { $('w-' + k).hidden = !on.includes(k); $('s-' + k).disabled = !on.includes(k) }
  $('s-pass').value = ''; $('s-pass').autocomplete = m === 'signin' ? 'current-password' : 'new-password'; $('s-hint').hidden = m === 'signin';
  $('s-swap').textContent = {create: 'I already have an account', signin: 'Create an account', finish: 'Use a different account', forgot: 'Back to sign in'}[m];
  $('s-forgot').hidden = m !== 'signin'; err(''); good('');
}
const plain = e => ({'auth/email-already-in-use': 'That email already has an account. Try signing in.', 'auth/invalid-credential': 'That email and password don’t match.', 'auth/wrong-password': 'That email and password don’t match.', 'auth/user-not-found': 'That email and password don’t match.', 'auth/weak-password': 'Please choose a longer password.', 'auth/password-does-not-meet-requirements': 'Please choose a stronger password.', 'auth/invalid-email': 'Please check that email address.', 'auth/too-many-requests': 'Too many tries. Please wait a few minutes.', 'auth/network-request-failed': 'No connection. Check your internet and try again.', 'auth/user-disabled': 'This account has been turned off.', 'auth/operation-not-allowed': 'Email sign-in isn’t turned on in Firebase yet.', unavailable: 'No connection. Check your internet and try again.'}[e.code] || e.say || 'That didn’t work. Please try again.');
async function join(user) {
  uid = user.uid; name = $('s-name').value.trim().slice(0, 40);
  try { await F.setDoc(member(), {name, code: $('s-code').value.trim()}) } catch (e) { uid = null; throw e.code === 'permission-denied' ? {code: 'invite', say: 'That invite code isn’t right.'} : e }
}
$('s-form').onsubmit = async e => {
  e.preventDefault(); err(''); good(''); if (working) return; working = true; $('s-go').disabled = true;
  const email = $('s-email').value.trim(), pass = $('s-pass').value;
  try {
    if (/create|finish/.test(mode) && !$('s-name').value.trim()) throw {say: 'Please enter a name.'};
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
const title = () => { $('h').textContent = name ? name + (/s$/i.test(name) ? '’' : '’s') + ' bookshelf' : 'My bookshelf' };
async function enter(user) {
  uid = user.uid; let m; try { m = await wait(F.getDocFromServer(member()), navigator.onLine ? 6000 : 1) } catch (e) { console.error(e) }
  if (m && !m.exists()) return screen('finish');
  if (m) { name = m.data().name; keep('shelf-name-' + uid, name) } else name = kept('shelf-name-' + uid);
  title(); $('auth').hidden = true; $('app').hidden = false; $('p-mail').textContent = user.email;
  stop?.(); stop = F.onSnapshot(F.collection(fs, 'users', uid, 'books'), s => heard(s.docs.map(d => ({...d.data(), id: d.id}))), bad);
  stop2?.(); stop2 = F.onSnapshot(F.collection(fs, 'users', uid, 'info'), s => told(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), bad);
}

// ---- account
$('me').onclick = () => { $('p-name').value = name; $('p-msg').textContent = ''; $('acct').showModal() };
const say = t => $('p-msg').textContent = t, recheck = p => F.reauthenticateWithCredential(auth.currentUser, F.EmailAuthProvider.credential(auth.currentUser.email, p));
const act = f => async e => { e.preventDefault(); const b = e.submitter || e.target; b.disabled = true; say(''); try { await f() } catch (x) { console.error(x); say(plain(x)) } b.disabled = false };
$('p-n').onsubmit = act(async () => { const v = $('p-name').value.trim(); if (!v) return; await F.updateDoc(member(), {name: v}); name = v; keep('shelf-name-' + uid, v); title(); say('Name saved.') });
$('p-p').onsubmit = act(async () => { await recheck($('p-old').value); await F.updatePassword(auth.currentUser, $('p-new').value); $('p-p').reset(); say('Password changed.') });
const leave = async () => { stop?.(); stop2?.(); await F.signOut(auth); await F.terminate(fs); await F.clearIndexedDbPersistence(fs).catch(() => {}); location.reload() };
$('p-out').onclick = act(async () => { if (!await wait(F.waitForPendingWrites(fs).then(() => true), 5000)) return say('Some changes haven’t synced yet. Connect to the internet, then sign out.'); await leave() });
$('p-d').onsubmit = act(async () => { await recheck($('p-dp').value); const s = await F.getDocs(F.collection(fs, 'users', uid, 'books'));
  for (let i = 0; i < s.docs.length; i += 400) { const w = F.writeBatch(fs); s.docs.slice(i, i + 400).forEach(d => w.delete(d.ref)); await w.commit() }
  for (const d of (await F.getDocs(F.collection(fs, 'users', uid, 'info'))).docs) await F.deleteDoc(d.ref);
  await F.deleteDoc(member()); await F.deleteUser(auth.currentUser); await leave() });

// ---- home screen
const onHome = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
if (live && !onHome && (ios || /Android/.test(ua))) { $('a2h').hidden = false;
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
