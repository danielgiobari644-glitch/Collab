// Collab — Single Firebase Initialization Module (SDK 13.5.1)
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported, logEvent } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  linkWithPopup,
  reauthenticateWithPopup,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  applyActionCode,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  deleteUser
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  writeBatch,
  runTransaction,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  documentId,
  getCountFromServer,
  Timestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getMessaging,
  isSupported as isMessagingSupported,
  getToken,
  onMessage
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging.js";

export const firebaseConfig = {
  apiKey: "AIzaSyBIBne7WV24YUzeZnLPV4Pu3PJ2uWlzy-o",
  authDomain: "collab-socials.firebaseapp.com",
  projectId: "collab-socials",
  storageBucket: "collab-socials.firebasestorage.app",
  messagingSenderId: "568615508209",
  appId: "1:568615508209:web:7f01ac443facfba1e73150",
  measurementId: "G-7ZVWMYVTGH"
};

// Configure your Web Push certificate (VAPID key) from Firebase Console
// Project Settings > Cloud Messaging > Web Push certificates
export const FCM_VAPID_KEY = "BJjuS6m0nUr22IEzlLpp91azbquGR1Zm0L6k_-AhzifL7nQy6RcV-ISRKhKuLItewjXjsmnfLnyetMKNP2bq_QM";

// Optional TURN server configuration for WebRTC production calling across NATs.
// Set via hosting injection or update here when TURN credentials are provisioned.
export const WEBRTC_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];
export const TURN_CONFIGURED = false;

// Initialize Firebase exactly once
export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Keep authentication session persistent across browser restarts
setPersistence(auth, browserLocalPersistence).catch(() => {});

// Gracefully initialize Analytics
export let analytics = null;
(async () => {
  try {
    if (await isAnalyticsSupported()) {
      analytics = getAnalytics(app);
    }
  } catch {
    analytics = null;
  }
})();

// Gracefully initialize Cloud Messaging when supported
export let messaging = null;
export async function ensureMessaging() {
  if (messaging) return messaging;
  try {
    if (await isMessagingSupported()) {
      messaging = getMessaging(app);
      return messaging;
    }
  } catch {
    return null;
  }
  return null;
}

export function trackEvent(name, params = {}) {
  try {
    if (analytics) logEvent(analytics, name, params);
  } catch {
    // Analytics failure should never block app UX
  }
}

// ---------------------------------------------------------
// Shared Auth/Profile State & Listener Lifecycle Registry
// ---------------------------------------------------------
export const state = {
  user: null,
  profile: null,
  privateSettings: null,
  isAdmin: false,
  followedIds: new Set(),
  blockedIds: new Set(),
  unreadNotifications: 0,
  unreadMessages: 0,
  routeListeners: [],
  globalListeners: [],
  userCache: new Map()
};

export function registerRouteListener(unsub) {
  if (typeof unsub === "function") state.routeListeners.push(unsub);
  return unsub;
}

export function clearRouteListeners() {
  while (state.routeListeners.length) {
    const fn = state.routeListeners.pop();
    try { fn(); } catch { /* noop */ }
  }
}

export function registerGlobalListener(unsub) {
  if (typeof unsub === "function") state.globalListeners.push(unsub);
  return unsub;
}

export function clearGlobalListeners() {
  while (state.globalListeners.length) {
    const fn = state.globalListeners.pop();
    try { fn(); } catch { /* noop */ }
  }
}

export async function getUserProfile(uid, force = false) {
  if (!uid) return null;
  if (!force && state.userCache.has(uid)) {
    const entry = state.userCache.get(uid);
    if (Date.now() - entry.at < 60000) return entry.data;
  }
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return null;
    const data = { id: snap.id, ...snap.data() };
    state.userCache.set(uid, { data, at: Date.now() });
    return data;
  } catch {
    return null;
  }
}

export function invalidateUserCache(uid) {
  if (uid) state.userCache.delete(uid);
  else state.userCache.clear();
}

export function connectionDocId(a, b) {
  return [a, b].sort().join("_");
}

export function directConvId(a, b) {
  return "dm_" + [a, b].sort().join("_");
}

// Re-export Firebase SDK symbols so modules share a single version
export {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  linkWithPopup,
  reauthenticateWithPopup,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  applyActionCode,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  deleteUser,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  writeBatch,
  runTransaction,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  documentId,
  getCountFromServer,
  Timestamp,
  getToken,
  onMessage
};
