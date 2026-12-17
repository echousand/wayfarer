// Family sharing runs on Firebase (free plan): Google sign-in plus a shared database.
// These values identify the app to Firebase and are meant to be public; the rules in
// firestore.rules are what keep the family's trips private.
// authDomain is the app's own web address so sign-in also works from the iPhone Home Screen app.
export const firebaseConfig = {
  apiKey: 'AIzaSyD_k1Dqcv_Fbayq5dDdRcttt7XBc27C8es',
  authDomain: 'little-legs-travel.web.app',
  projectId: 'little-legs-travel',
  storageBucket: 'little-legs-travel.firebasestorage.app',
  messagingSenderId: '405590978593',
  appId: '1:405590978593:web:077c76941c2300e8c2f360',
};
