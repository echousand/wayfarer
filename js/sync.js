// Family sharing: Google sign-in and one shared set of trips for the whole family.
//
// Data in Firestore:
//   families/{familyId}                 name, roles {uid: owner|editor|viewer}, memberUids, members {uid: {name,email,photo}},
//                                       invites {email: role}, inviteEmails
//   families/{familyId}/trips/{id}      a trip's details (dates, travelers, ...)
//   families/{familyId}/entries/{id}    one itinerary item, note or packing item: {kind, tripId, ...}
//   families/{familyId}/templates/{id}  a packing template
// Every trip and entry carries createdBy/updatedBy {uid, name} so the family can see who changed what.
//
// The app keeps working from the copy on the phone. This file sends local changes up and
// folds the family's changes back into that copy.
import * as S from './store.js';
import { firebaseConfig } from './cloud-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
const EMULATOR = localStorage.getItem('wayfarer.emulator'); // developer testing only
const ROLES = ['owner', 'editor', 'viewer'];
export const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'View only' };
export const ROLE_HELP = {
  owner: 'Edits everything, deletes trips, manages the family',
  editor: 'Adds and edits trips, plans, notes and packing',
  viewer: 'Sees everything, changes nothing',
};

let fb = null;          // loaded Firebase modules + app objects
let famId = '';
let unsubs = [];
const remote = { trips: new Map(), entries: new Map(), templates: new Map() };
let firstSnaps = new Set();
let onError = msg => console.warn(msg);
let userRun = 0;        // counts sign-in checks, so an older one stops when a newer one starts

export const isConfigured = () => !!(firebaseConfig || EMULATOR);
export const setErrorHandler = fn => { onError = fn; };

function setStatus(status) { S.session.status = status; S.notify('session'); }

/* ---------------- The login screen ----------------
   Where family sharing is set up, the app stays behind the login screen until we know this person
   is in the family. A phone that already joined (it has a cloudFamilyId) may open its saved copy
   without waiting for the network, so the app still works offline while traveling. */
let unlocked = false;
export const isLocked = () => isConfigured() && !unlocked;
const WAIT_FOR_SIGN_IN = 3000; // on a slow connection, how long a joined phone waits before opening its saved copy
function unlockSavedCopy() {
  if (!S.state.cloudFamilyId || unlocked) return;
  unlocked = true; S.notify('session');
}

/* ---------------- Start up ---------------- */
export async function initCloud() {
  if (!isConfigured()) { S.session.status = 'off'; return; }
  setStatus('connecting');
  if (!navigator.onLine) unlockSavedCopy();
  const slow = setTimeout(unlockSavedCopy, WAIT_FOR_SIGN_IN);
  try {
    const [app, auth, fs] = await Promise.all([
      import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
    ]);
    const config = firebaseConfig || { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-wayfarer', appId: 'demo' };
    const fapp = app.initializeApp(config);
    const authI = auth.getAuth(fapp);
    let db;
    try {
      db = fs.initializeFirestore(fapp, {
        ignoreUndefinedProperties: true,
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
      });
    } catch { db = fs.initializeFirestore(fapp, { ignoreUndefinedProperties: true }); }
    if (EMULATOR) {
      auth.connectAuthEmulator(authI, 'http://127.0.0.1:9099', { disableWarnings: true });
      fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    fb = { app, auth, fs, authI, db };
    auth.getRedirectResult(authI).catch(e => onError(signInMessage(e)));
    auth.onAuthStateChanged(authI, u => { clearTimeout(slow); checkUser(u); });
  } catch (e) {
    console.warn('Family sync unavailable', e);
    clearTimeout(slow);
    unlockSavedCopy();
    setStatus(navigator.onLine ? 'error' : 'offline');
  }
}

function signInMessage(e) {
  if (!e || e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return '';
  if (e.code === 'auth/unauthorized-domain') return 'This web address is not allowed to sign in yet. Add it under Authentication > Settings > Authorized domains in Firebase.';
  if (e.code === 'auth/network-request-failed') return 'No connection. Try again when you are online.';
  return `Could not sign in (${e.code || e.message})`;
}

export async function signIn() {
  if (!fb) { onError('Family sync is still loading. Try again in a moment.'); return; }
  const { auth, authI } = fb;
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  try {
    if (standalone) await auth.signInWithRedirect(authI, provider);
    else await auth.signInWithPopup(authI, provider);
  } catch (e) {
    if (e.code === 'auth/popup-blocked') return auth.signInWithRedirect(authI, provider);
    const msg = signInMessage(e); if (msg) onError(msg);
  }
}

export async function signOut() {
  if (!fb) return;
  stopListening();
  await fb.auth.signOut(fb.authI);
}

/* ---------------- Signed in or out ---------------- */
const firstName = s => (s || '').trim().split(/\s+/)[0];

async function checkUser(u) {
  const run = ++userRun;
  try { await onUser(u, () => run !== userRun); }
  catch (e) {
    if (run !== userRun) return;
    if (e.code === 'unavailable') { setStatus('offline'); return; }
    console.error(e);
    onError(`Family sync problem: ${e.code || e.message}`);
    setStatus('error');
  }
}
// Look again, for example after the owner sends an invite or the phone is back online.
export async function checkAgain() {
  if (!fb) { location.reload(); return; }
  await checkUser(fb.authI.currentUser);
}
window.addEventListener('online', () => { if (S.session.status === 'offline' && (fb || isLocked())) checkAgain(); });

// The family's trips stay in the cloud; this phone forgets them until someone in the family signs in.
// Trips that never joined a family exist only on this phone, so those are kept.
function forgetFamily() {
  unlocked = false; famId = '';
  S.session.role = ''; S.session.family = null;
  if (!S.state.cloudFamilyId) return;
  S.state.trips = []; S.state.templates = []; S.state.cloudFamilyId = '';
  S.state.pending = { upserts: [], deletes: [] };
  S.saveFromCloud();
}

async function onUser(u, stale) {
  stopListening();
  if (!u) {
    S.session.user = null;
    forgetFamily();
    setStatus('signed-out');
    return;
  }
  if (S.state.cloudFamilyId) unlocked = true;
  const email = (u.email || '').toLowerCase();
  S.session.user = { uid: u.uid, name: firstName(u.displayName) || email.split('@')[0], fullName: u.displayName || '', email, photo: u.photoURL || '' };
  setStatus('connecting');

  const { fs, db } = fb;
  const families = fs.collection(db, 'families');
  let fam = null, joinedNow = false;
  const mine = await fs.getDocs(fs.query(families, fs.where('memberUids', 'array-contains', u.uid)));
  // If you somehow ended up in more than one, use the one with the most people.
  const list = mine.docs.map(d => ({ id: d.id, data: d.data() })).sort((a, b) => b.data.memberUids.length - a.data.memberUids.length);
  fam = list[0] || null;
  if (stale()) return;
  // Offline, an empty answer only means this phone has no saved copy of the family. Ask again when online.
  if (!fam && mine.metadata.fromCache) { setStatus('offline'); return; }
  let abandon = null;
  if (email) {
    // Before the app was invite-only, someone who signed in early got a family of their own.
    // If that family is just them, an invite moves them into the family that invited them.
    const soloOwner = fam && fam.data.memberUids.length === 1 && fam.data.roles[u.uid] === 'owner';
    if (!fam || (soloOwner && !mine.metadata.fromCache)) {
      const joined = await claimInvite(email);
      if (stale()) return;
      if (joined) {
        if (fam) {
          const oldTrips = await fs.getDocs(fs.query(fs.collection(db, 'families', fam.id, 'trips'), fs.limit(1)));
          // Trips already on this phone come along to the new family; only then is the old one safe to remove.
          if (oldTrips.empty || S.state.cloudFamilyId === fam.id) abandon = fam.id;
        }
        fam = joined; joinedNow = true;
      }
    }
  }
  if (!fam) {
    // Not in the family and not invited: no way in. firestore.rules refuses new families too.
    const wasMember = !!S.state.cloudFamilyId;
    forgetFamily();
    setStatus(wasMember ? 'removed' : 'denied');
    return;
  }

  famId = fam.id;
  const role = fam.data.roles[u.uid];
  S.session.role = role; S.session.family = { id: fam.id, ...fam.data };

  if (S.state.cloudFamilyId !== fam.id) {
    // First time this phone joins the family: bring along the trips already on it.
    const local = S.state.trips;
    const canWrite = role === 'owner' || role === 'editor';
    if (local.length && !canWrite) localStorage.setItem('wayfarer.beforeFamily', JSON.stringify(S.state.trips));
    S.state.cloudFamilyId = fam.id;
    if (!canWrite) S.state.trips = [];
    S.state.templates = []; // the family's templates arrive from the cloud
    const keys = [...S.flatten().keys()];
    S.state.pending = { upserts: canWrite ? keys : [], deletes: [] };
    S.persist();
    S.session.joinedNote = joinedNow ? `You joined ${fam.data.name}` : '';
  }
  unlocked = true;
  S.notify('session');
  await flush();
  listen();
  if (abandon) fs.deleteDoc(fs.doc(db, 'families', abandon)).catch(e => console.warn('Could not remove the old family', e));
}

async function claimInvite(email) {
  const { fs, db } = fb;
  const u = S.session.user;
  const found = await fs.getDocsFromServer(fs.query(fs.collection(db, 'families'), fs.where('inviteEmails', 'array-contains', email), fs.limit(1)));
  if (found.empty) return null;
  const ref = found.docs[0].ref;
  return fs.runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const d = snap.data();
    const role = d.invites?.[email];
    if (!role) return null;
    const invites = { ...d.invites }; delete invites[email];
    const next = {
      roles: { ...d.roles, [u.uid]: role },
      memberUids: [...d.memberUids, u.uid],
      members: { ...d.members, [u.uid]: { name: u.fullName || u.name, email, photo: u.photo } },
      invites, inviteEmails: d.inviteEmails.filter(e => e !== email),
    };
    tx.update(ref, next);
    return { id: ref.id, data: { ...d, ...next } };
  });
}

/* ---------------- Live updates from the family ---------------- */
function stopListening() {
  unsubs.forEach(f => f()); unsubs = [];
  remote.trips.clear(); remote.entries.clear(); remote.templates.clear();
  firstSnaps = new Set();
}

function listen() {
  const { fs, db } = fb;
  const famRef = fs.doc(db, 'families', famId);
  unsubs.push(fs.onSnapshot(famRef, snap => {
    const d = snap.data();
    const uid = S.session.user?.uid;
    if (!d || !d.roles?.[uid]) {
      // A copy saved on the phone can be older than the server's; only the server can say you were removed.
      if (!snap.metadata.fromCache) removedFromFamily();
      return;
    }
    S.session.family = { id: famId, ...d };
    S.session.role = d.roles[uid];
    S.notify('session');
  }, e => {
    // Once you are removed, the family is no longer readable.
    if (e.code === 'permission-denied') removedFromFamily();
    else onError(`Family sync problem: ${e.code || e.message}`);
  }));

  for (const col of ['trips', 'entries', 'templates']) {
    unsubs.push(fs.onSnapshot(fs.collection(famRef, col), snap => {
      for (const ch of snap.docChanges()) {
        if (ch.type === 'removed') remote[col].delete(ch.doc.id);
        else remote[col].set(ch.doc.id, ch.doc.data());
      }
      firstSnaps.add(col);
      if (firstSnaps.size === 3) applyRemote();
    }, e => onError(`Family sync problem: ${e.code || e.message}`)));
  }
}

function removedFromFamily() {
  stopListening();
  forgetFamily();
  setStatus('removed');
}

// Copy b's fields into a, dropping fields b no longer has (except the ones in keep).
function replaceFields(a, b, keep = []) {
  for (const k of Object.keys(a)) if (!(k in b) && !keep.includes(k)) delete a[k];
  Object.assign(a, b);
  return a;
}
const byCreated = (a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0) || a[0].localeCompare(b[0]);

// Rebuild the trips on this phone from the family's data, reusing the same objects
// so a screen that is open keeps pointing at the right trip or item.
function applyRemote() {
  const oldTrips = new Map(S.state.trips.map(t => [t.id, t]));
  const oldEntries = new Map();
  for (const t of S.state.trips) for (const x of [...t.items, ...(t.notes || []), ...t.packing]) oldEntries.set(x.id, x);

  const trips = new Map();
  for (const [id, d] of remote.trips) {
    const t = replaceFields(oldTrips.get(id) || {}, { ...d, id }, ['imports', 'lastPackedFor']);
    t.items = []; t.notes = []; t.packing = []; t.imports ||= []; t.templateIds ||= []; t.travelers ||= [];
    trips.set(id, t);
  }
  for (const [id, d] of [...remote.entries].sort(byCreated)) {
    const t = trips.get(d.tripId); if (!t) continue;
    const { kind, tripId, ...rest } = d;
    const x = replaceFields(oldEntries.get(id) || {}, { ...rest, id });
    (kind === 'item' ? t.items : kind === 'note' ? t.notes : t.packing).push(x);
  }
  const oldTpl = new Map(S.state.templates.map(t => [t.id, t]));
  S.state.templates = [...remote.templates].sort(byCreated).map(([id, d]) => replaceFields(oldTpl.get(id) || {}, { ...d, id }));
  S.state.trips = [...trips.values()];
  S.saveFromCloud();
  if (S.session.status !== 'synced') setStatus('synced');
}

/* ---------------- Sending this phone's changes ---------------- */
S.setLocalChangeHandler(() => { queueMicrotask(() => { flush(); }); });

export async function flush() {
  if (!fb || !famId || !S.session.user) return;
  const p = S.state.pending;
  if (!p.upserts.length && !p.deletes.length) return;
  if (!S.canEdit()) { S.state.pending = { upserts: [], deletes: [] }; S.persist(); return; }
  // Never wait for an earlier send to finish: until a change is handed to Firestore, an update arriving
  // from the family would overwrite it. Firestore keeps the sends in order, also while offline.
  const { fs, db } = fb;
  const me = S.me();
  const flat = S.flatten();
  const ops = [];
  for (const k of p.upserts) {
    const e = flat.get(k); if (!e) continue;
    // Trips made on this phone before signing in were stamped "Me": they are yours.
    for (const f of ['createdBy', 'updatedBy']) if (!e.obj[f] || e.obj[f].uid === 'local') e.obj[f] = me;
    if (e.obj.updatedBy.uid !== me.uid) e.obj.updatedBy = me;
    if (!e.obj.createdAt) e.obj.createdAt = Date.now();
    if (!e.obj.updatedAt) e.obj.updatedAt = Date.now();
    const data = JSON.parse(JSON.stringify({ ...e.data, ...pickMeta(e.obj) }));
    ops.push(b => b.set(fs.doc(db, 'families', famId, e.col, e.id), data));
  }
  for (const k of p.deletes) {
    const [col, id] = k.split('/');
    ops.push(b => b.delete(fs.doc(db, 'families', famId, col, id)));
  }
  S.state.pending = { upserts: [], deletes: [] };
  S.persist();
  const commits = [];
  for (let i = 0; i < ops.length; i += 400) {
    const b = fs.writeBatch(db);
    ops.slice(i, i + 400).forEach(op => op(b));
    commits.push(b.commit());
  }
  // Writes are kept on the phone and sent when online; only a refusal from the server is an error.
  Promise.all(commits).catch(e => {
    console.error(e);
    onError(e.code === 'permission-denied' ? 'The family owner has not given you permission to change this.' : `Could not save to the family: ${e.code || e.message}`);
  });
}
const pickMeta = o => ({ createdBy: o.createdBy, createdAt: o.createdAt, updatedBy: o.updatedBy, updatedAt: o.updatedAt });

/* ---------------- Managing the family (owner) ---------------- */
async function updateFamily(change) {
  const { fs, db } = fb;
  await fs.updateDoc(fs.doc(db, 'families', famId), change);
}
const normEmail = e => String(e || '').trim().toLowerCase();

export async function invite(email, role) {
  email = normEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That does not look like an email address.');
  if (!ROLES.includes(role)) throw new Error('Pick what they can do.');
  const f = S.session.family;
  if (Object.values(f.members || {}).some(m => normEmail(m.email) === email)) throw new Error('They are already in the family.');
  await updateFamily({ invites: { ...f.invites, [email]: role }, inviteEmails: [...new Set([...(f.inviteEmails || []), email])] });
}
export async function cancelInvite(email) {
  const f = S.session.family;
  const invites = { ...f.invites }; delete invites[email];
  await updateFamily({ invites, inviteEmails: (f.inviteEmails || []).filter(e => e !== email) });
}
export async function setRole(uid, role) {
  const f = S.session.family;
  await updateFamily({ roles: { ...f.roles, [uid]: role } });
}
export async function removeMember(uid) {
  const f = S.session.family;
  const roles = { ...f.roles }; delete roles[uid];
  const members = { ...f.members }; delete members[uid];
  await updateFamily({ roles, members, memberUids: f.memberUids.filter(x => x !== uid) });
}
export async function renameFamily(name) {
  if (!name.trim()) return;
  await updateFamily({ name: name.trim() });
}

// Developer testing against the Firebase emulator: sign in as a made-up Google account.
export async function testSignIn(name, email) {
  if (!EMULATOR || !fb) return;
  const cred = fb.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name }));
  await fb.auth.signInWithCredential(fb.authI, cred);
}
