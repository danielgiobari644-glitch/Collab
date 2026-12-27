// Collab — Real-time Notification Center & FCM Push Integration
import {
  db, state, collection, doc, setDoc, updateDoc, deleteDoc, getDocs,
  query, orderBy, limit, onSnapshot, writeBatch, serverTimestamp,
  registerRouteListener, registerGlobalListener, ensureMessaging, getToken, FCM_VAPID_KEY
} from "./firebase.js";
import { esc, timeAgo, renderAvatar, icon, toast, navigate } from "./utils.js";

const TYPE_LABELS = {
  follow: "started following you",
  connection_request: "sent you a connection request",
  connection_accepted: "accepted your connection request",
  like: "liked your post",
  comment: "commented on your post",
  reply: "replied to your comment",
  repost: "reposted your post",
  message: "sent you a message",
  group_invite: "added you to a group chat",
  collab_proposal: "applied to your collaboration opportunity",
  application_decision: "updated your application status",
  project_update: "posted a project update",
  community_announcement: "posted a community announcement"
};

/**
 * Create a real notification for a target user, deduplicating identical rapid events.
 */
export async function createNotification({ recipientId, type, text = "", targetUrl = "#notifications", dedupeKey = "" }) {
  try {
    if (!state.user || !recipientId || recipientId === state.user.uid) return;
    const notifId = dedupeKey
      ? dedupeKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120)
      : `${type}_${state.user.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const profile = state.profile || {};
    await setDoc(doc(db, "users", recipientId, "notifications", notifId), {
      recipientId,
      actorId: state.user.uid,
      actorName: profile.displayName || "Creator",
      actorUsername: profile.username || "",
      actorPhoto: profile.photoURL || "",
      type,
      text: text || TYPE_LABELS[type] || "interacted with you",
      targetUrl,
      read: false,
      createdAt: serverTimestamp()
    }, { merge: false });
  } catch {
    // Non-critical if notification write fails (e.g. blocked or offline)
  }
}

export function startNotificationBadgeListener(onCountChange) {
  if (!state.user) return;
  const q = query(
    collection(db, "users", state.user.uid, "notifications"),
    orderBy("createdAt", "desc"),
    limit(50)
  );
  const unsub = onSnapshot(q, (snap) => {
    let unread = 0;
    snap.forEach((d) => {
      if (!d.data().read) unread++;
    });
    state.unreadNotifications = unread;
    if (typeof onCountChange === "function") onCountChange(unread);
  }, () => {});
  registerGlobalListener(unsub);
}

export async function requestPushPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { ok: false, unsupported: true, reason: "This browser does not support push notifications." };
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      permission,
      reason: permission === "denied"
        ? "Notifications are blocked in your browser settings. You can enable them anytime from the site permissions icon in your address bar."
        : "Notification permission was dismissed. You can enable it anytime in Settings."
    };
  }

  if (state.user) {
    await setDoc(doc(db, "users", state.user.uid, "private", "settings"), {
      pushNotifications: true,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});
  }

  if (!FCM_VAPID_KEY) {
    return {
      ok: true,
      permission: "granted",
      fcmConnected: false,
      needsConfig: true,
      reason: "Browser notifications allowed! For closed-tab background push delivery, add your Web Push (VAPID) key in firebase.js (Firebase Console > Project Settings > Cloud Messaging)."
    };
  }

  const msg = await ensureMessaging();
  if (!msg) {
    return {
      ok: true,
      permission: "granted",
      fcmConnected: false,
      reason: "Browser notifications allowed, though Firebase Messaging is not supported in this browser context."
    };
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(msg, { vapidKey: FCM_VAPID_KEY, serviceWorkerRegistration: reg });
    if (token && state.user) {
      await setDoc(doc(db, "users", state.user.uid, "private", "push"), {
        fcmToken: token,
        updatedAt: serverTimestamp()
      }, { merge: true });
    }
    return { ok: true, permission: "granted", fcmConnected: true, token };
  } catch (err) {
    return {
      ok: true,
      permission: "granted",
      fcmConnected: false,
      reason: err.message || "Browser notifications allowed, but could not obtain FCM token."
    };
  }
}

export function renderNotifications(container) {
  container.innerHTML = `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Notifications</h1>
          <p class="page-subtitle">Real-time activity across follows, connections, posts, collaborations, and communities.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="notif-mark-all">Mark all read</button>
          <button type="button" class="btn btn-ghost btn-sm" id="notif-push-btn">Enable push</button>
        </div>
      </div>
      <div id="notif-push-status"></div>
      <div class="tabs-bar" role="tablist">
        <button type="button" class="tab-btn active" data-filter="all">All</button>
        <button type="button" class="tab-btn" data-filter="unread">Unread</button>
        <button type="button" class="tab-btn" data-filter="collab">Collaborations</button>
        <button type="button" class="tab-btn" data-filter="social">Social</button>
      </div>
      <div id="notif-list"><div class="loading-row">Loading notifications...</div></div>
    </div>
  `;

  let currentFilter = "all";
  let items = [];

  const listEl = container.querySelector("#notif-list");
  const statusEl = container.querySelector("#notif-push-status");

  container.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.filter;
      draw();
    });
  });

  container.querySelector("#notif-mark-all").addEventListener("click", async () => {
    const unread = items.filter((i) => !i.read);
    if (!unread.length) return toast("All notifications are already read.", "info");
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, "users", state.user.uid, "notifications", n.id), {
          read: true,
          readAt: serverTimestamp()
        });
      });
      await batch.commit();
      toast("Marked all notifications as read.", "success");
    } catch (err) {
      toast(err.message || "Could not update notifications.", "error");
    }
  });

  container.querySelector("#notif-push-btn").addEventListener("click", async () => {
    const res = await requestPushPermission();
    if (res.ok) {
      statusEl.innerHTML = `<div class="notice-bar notice-success"><span>Browser push notifications are enabled.</span></div>`;
    } else {
      statusEl.innerHTML = `<div class="notice-bar notice-warning"><span>${esc(res.reason)}</span></div>`;
    }
  });

  function draw() {
    let visible = items;
    if (currentFilter === "unread") visible = items.filter((n) => !n.read);
    if (currentFilter === "collab") {
      visible = items.filter((n) => ["collab_proposal", "application_decision", "project_update"].includes(n.type));
    }
    if (currentFilter === "social") {
      visible = items.filter((n) => ["follow", "connection_request", "connection_accepted", "like", "comment", "reply", "repost"].includes(n.type));
    }

    if (!visible.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon("bell")}</span>
          <h3>No notifications yet</h3>
          <p>When creators follow you, connect, comment, or respond to your collaboration opportunities, updates appear here live.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = visible.map((n) => `
      <div class="notif-row ${n.read ? "" : "unread"}" data-id="${esc(n.id)}">
        <a href="#profile/${esc(n.actorId)}">${renderAvatar({ displayName: n.actorName, photoURL: n.actorPhoto }, "avatar-sm")}</a>
        <div class="notif-content">
          <div>
            <a href="#profile/${esc(n.actorId)}" class="post-author-name">${esc(n.actorName || "Creator")}</a>
            <span> ${esc(n.text || TYPE_LABELS[n.type] || "sent an update")}</span>
          </div>
          <div class="meta-line" style="margin-top:4px;">
            <span>${esc(timeAgo(n.createdAt))}</span>
            ${n.read ? "" : `<span class="meta-sep">·</span><span class="meta-pink">Unread</span>`}
            ${n.targetUrl ? `<span class="meta-sep">·</span><button type="button" class="inline-link" data-open="${esc(n.targetUrl)}">Open</button>` : ""}
          </div>
        </div>
        <div style="display:flex;gap:4px;">
          ${n.read ? "" : `<button type="button" class="icon-btn" data-read="${esc(n.id)}" title="Mark as read" aria-label="Mark as read">${icon("check", "icon-sm")}</button>`}
          <button type="button" class="icon-btn" data-del="${esc(n.id)}" title="Delete notification" aria-label="Delete notification">${icon("trash", "icon-sm")}</button>
        </div>
      </div>
    `).join("");

    listEl.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-id]");
        if (row) {
          updateDoc(doc(db, "users", state.user.uid, "notifications", row.dataset.id), {
            read: true,
            readAt: serverTimestamp()
          }).catch(() => {});
        }
        navigate(btn.dataset.open);
      });
    });

    listEl.querySelectorAll("[data-read]").forEach((btn) => {
      btn.addEventListener("click", () => {
        updateDoc(doc(db, "users", state.user.uid, "notifications", btn.dataset.read), {
          read: true,
          readAt: serverTimestamp()
        }).catch((err) => toast(err.message, "error"));
      });
    });

    listEl.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        deleteDoc(doc(db, "users", state.user.uid, "notifications", btn.dataset.del))
          .catch((err) => toast(err.message, "error"));
      });
    });
  }

  const q = query(
    collection(db, "users", state.user.uid, "notifications"),
    orderBy("createdAt", "desc"),
    limit(60)
  );
  const unsub = onSnapshot(q, (snap) => {
    items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    draw();
  }, (err) => {
    listEl.innerHTML = `<div class="notice-bar notice-danger"><span>Could not load notifications: ${esc(err.message)}</span></div>`;
  });
  registerRouteListener(unsub);
}
