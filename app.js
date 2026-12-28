// Collab — Application Bootstrapper, SPA Router, Shell, PWA Install & Presence
import {
  auth, db, state, doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where,
  orderBy, limit, onAuthStateChanged, serverTimestamp, clearRouteListeners,
  clearGlobalListeners, applyActionCode
} from "./firebase.js";
import {
  BRAND_LOGO_URL, esc, renderAvatar, icon, toast, openModal,
  navigate, parseRoute
} from "./utils.js";
import {
  renderAuthScreen, renderOnboarding, logoutUser,
  renderEmailVerificationScreen, clearEmailVerificationScreen,
  shouldRequireEmailVerification
} from "./auth.js";
import { renderLandingPage } from "./landing.js";
import { renderHomeFeed, renderVideosFeed, renderPostDetail, openPostComposer } from "./feed.js";
import { renderDiscover } from "./discover.js";
import { renderProfile, acceptConnectionRequest, declineConnectionRequest } from "./profile.js";
import { renderMessaging, startGlobalMessagingListeners } from "./messaging.js";
import {
  renderCollaborations, renderOpportunityDetail, renderProjects, renderProjectDetail,
  openCreateOpportunityModal, openCreateProjectModal
} from "./collaboration.js";
import { renderCommunities, renderCommunityDetail, openCreateCommunityModal } from "./communities.js";
import { renderNotifications, startNotificationBadgeListener } from "./notifications.js";
import { renderSettings, renderSaved, renderHelp, applyTheme } from "./settings.js";
import { renderAdmin, checkAdminClaim } from "./admin.js";

// ============================================================
// Theme, Offline & PWA Install Handling
// ============================================================
try {
  const savedTheme = localStorage.getItem("collab_theme") || "dark";
  applyTheme(savedTheme);
} catch {
  applyTheme("dark");
}

let deferredInstallPrompt = null;
let installInstalled = false;
let installDismissed = false;
try {
  installDismissed = sessionStorage.getItem("collab_install_dismissed") === "1";
} catch {}
const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  renderChrome();
  renderFloatingInstall();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installInstalled = true;
  toast("Collab installed on your device.", "success");
  renderChrome();
  renderFloatingInstall();
});

async function triggerInstall() {
  if (deferredInstallPrompt) {
    await deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      deferredInstallPrompt = null;
      installInstalled = true;
    }
    renderChrome();
    renderFloatingInstall();
    return;
  }
  if (isIOS && !isStandalone) {
    openModal({
      title: "Install Collab on iPhone / iPad",
      size: "sm",
      body: `
        <div class="install-guide">
          <div class="install-guide-step"><span class="install-step-num">1</span><span>Tap the <strong>Share</strong> button in Safari's toolbar.</span></div>
          <div class="install-guide-step"><span class="install-step-num">2</span><span>Scroll down and tap <strong>Add to Home Screen</strong>.</span></div>
          <div class="install-guide-step"><span class="install-step-num">3</span><span>Tap <strong>Add</strong> to launch Collab full-screen like an app.</span></div>
        </div>
      `
    });
    return;
  }
  openModal({
    title: "Install Collab App",
    size: "sm",
    body: `
      <div class="install-guide">
        <p class="install-guide-intro">Install Collab directly from your browser for faster access and a full-screen app experience.</p>
        <div class="install-guide-step"><span class="install-step-num">1</span><span><strong>Chrome / Edge (Desktop):</strong> Click the install icon in the address bar, or open the menu (&#8942;) and select <strong>Install Collab</strong>.</span></div>
        <div class="install-guide-step"><span class="install-step-num">2</span><span><strong>Android (Chrome):</strong> Tap the menu (&#8942;) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span></div>
        <div class="install-guide-step"><span class="install-step-num">3</span><span><strong>Safari (iOS / macOS):</strong> Open Share and select <strong>Add to Home Screen</strong> or <strong>Add to Dock</strong>.</span></div>
      </div>
    `
  });
}

function renderFloatingInstall() {
  const root = document.getElementById("install-float-root");
  if (!root) return;
  const landingRoot = document.getElementById("landing-root");
  const onLanding = landingRoot && !landingRoot.hidden;
  const shouldShow = !onLanding && !isStandalone && !installInstalled && !installDismissed;
  if (!shouldShow) {
    root.innerHTML = "";
    return;
  }

  root.innerHTML = `
    <div class="install-float" role="region" aria-label="Install Collab app">
      <button type="button" class="install-float-btn" id="floating-install-btn">
        <span class="install-float-icon" aria-hidden="true">
          ${icon("download", "icon-sm")}
        </span>
        <span class="install-float-copy">
          <span class="install-float-title">Install App</span>
          <span class="install-float-sub">Fast &amp; full-screen</span>
        </span>
        <span class="install-float-spark" aria-hidden="true">${icon("sparkles", "icon-sm")}</span>
      </button>
      <button type="button" class="install-float-close" id="floating-install-close" aria-label="Hide install button">&times;</button>
    </div>
  `;

  root.querySelector("#floating-install-btn")?.addEventListener("click", triggerInstall);
  root.querySelector("#floating-install-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    installDismissed = true;
    try {
      sessionStorage.setItem("collab_install_dismissed", "1");
    } catch {}
    renderFloatingInstall();
  });
}

// Register service worker & update banner
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then((reg) => {
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller) {
            const banner = document.getElementById("update-banner");
            if (banner) {
              banner.hidden = false;
              document.getElementById("update-reload-btn")?.addEventListener("click", () => {
                next.postMessage({ type: "SKIP_WAITING" });
                window.location.reload();
              });
            }
          }
        });
      });
    }).catch(() => {});
  });
}

// Online / offline connectivity banner
function syncOnlineStatus() {
  const b = document.getElementById("offline-banner");
  if (b) b.hidden = navigator.onLine;
}
window.addEventListener("online", syncOnlineStatus);
window.addEventListener("offline", syncOnlineStatus);
syncOnlineStatus();

// ============================================================
// Shell Chrome (Sidebar, Mobile Top Bar, Bottom Nav, Right Panel)
// ============================================================
function openCreateMenu() {
  openModal({
    title: "Create",
    size: "sm",
    body: `
      <div class="create-menu-grid">
        <button type="button" class="create-menu-card" data-cm="post">
          ${icon("edit")}
          <strong>Post</strong>
          <span>Text or image update</span>
        </button>
        <button type="button" class="create-menu-card" data-cm="video">
          ${icon("video")}
          <strong>Video</strong>
          <span>Share short or full video</span>
        </button>
        <button type="button" class="create-menu-card" data-cm="opportunity">
          ${icon("briefcase")}
          <strong>Opportunity</strong>
          <span>Find collaborators</span>
        </button>
        <button type="button" class="create-menu-card" data-cm="project">
          ${icon("folder")}
          <strong>Project</strong>
          <span>Start a shared workspace</span>
        </button>
        <button type="button" class="create-menu-card" data-cm="community">
          ${icon("users")}
          <strong>Community</strong>
          <span>Gather a creator group</span>
        </button>
      </div>
    `,
    onMount: (el, close) => {
      el.querySelectorAll("[data-cm]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const kind = btn.dataset.cm;
          close();
          if (kind === "post") openPostComposer({ defaultType: "text", onPublished: () => handleRoute() });
          else if (kind === "video") openPostComposer({ defaultType: "video", onPublished: () => handleRoute() });
          else if (kind === "opportunity") openCreateOpportunityModal();
          else if (kind === "project") openCreateProjectModal();
          else if (kind === "community") openCreateCommunityModal();
        });
      });
    }
  });
}

function updateBadgeDOM() {
  const nBadge = state.unreadNotifications > 0 ? `<span class="nav-count">${state.unreadNotifications > 99 ? "99+" : state.unreadNotifications}</span>` : "";
  const mBadge = state.unreadMessages > 0 ? `<span class="nav-count">${state.unreadMessages > 99 ? "99+" : state.unreadMessages}</span>` : "";
  document.querySelectorAll("[data-badge='notif']").forEach((el) => { el.innerHTML = nBadge; });
  document.querySelectorAll("[data-badge='chat']").forEach((el) => { el.innerHTML = mBadge; });
}

function renderChrome() {
  if (!state.user || !state.profile) return;
  const route = parseRoute().name;
  const isActive = (names) => names.includes(route);
  const canShowInstall = !isStandalone && !installInstalled;

  const sidebar = document.getElementById("sidebar");
  sidebar.innerHTML = `
    <div class="sidebar-brand">
      <a href="#home" class="brand-lockup">
        <img src="${BRAND_LOGO_URL}" alt="Collab" class="brand-logo-img" />
        <span class="brand-wordmark">Collab</span>
      </a>
    </div>

    <nav class="sidebar-nav">
      <a href="#home" class="nav-item ${isActive(["home", "post"]) ? "active" : ""}">${icon("home")} <span>Home</span></a>
      <a href="#discover" class="nav-item ${isActive(["discover"]) ? "active" : ""}">${icon("compass")} <span>Discover</span></a>
      <a href="#videos" class="nav-item ${isActive(["videos"]) ? "active" : ""}">${icon("play")} <span>Videos</span></a>
      <a href="#chats" class="nav-item ${isActive(["chats"]) ? "active" : ""}">${icon("chat")} <span>Chats</span> <span data-badge="chat"></span></a>
      <a href="#notifications" class="nav-item ${isActive(["notifications"]) ? "active" : ""}">${icon("bell")} <span>Notifications</span> <span data-badge="notif"></span></a>
      <a href="#profile" class="nav-item ${isActive(["profile"]) ? "active" : ""}">${icon("user")} <span>Profile</span></a>

      <button type="button" class="btn btn-accent btn-block sidebar-create-btn" id="sb-create-btn">${icon("plus", "icon-sm")} Create</button>

      <div class="sidebar-section-label">Explore</div>
      <a href="#communities" class="nav-item ${isActive(["communities", "community"]) ? "active" : ""}">${icon("users")} <span>Communities</span></a>
      <a href="#collaborations" class="nav-item ${isActive(["collaborations", "opportunity"]) ? "active" : ""}">${icon("briefcase")} <span>Collaborations</span></a>
      <a href="#projects" class="nav-item ${isActive(["projects", "project"]) ? "active" : ""}">${icon("folder")} <span>Projects</span></a>
      <a href="#saved" class="nav-item ${isActive(["saved"]) ? "active" : ""}">${icon("bookmark")} <span>Saved</span></a>
      <a href="#settings" class="nav-item ${isActive(["settings"]) ? "active" : ""}">${icon("settings")} <span>Settings</span></a>
      <a href="#help" class="nav-item ${isActive(["help"]) ? "active" : ""}">${icon("help")} <span>Help &amp; support</span></a>
      ${state.isAdmin ? `<a href="#admin" class="nav-item ${isActive(["admin"]) ? "active" : ""}">${icon("shield")} <span>Admin</span></a>` : ""}
    </nav>

    <div class="sidebar-footer">
      ${canShowInstall ? `<button type="button" class="btn btn-install-inline btn-sm btn-block" id="sb-install-btn">${icon("download", "icon-sm")} Install app</button>` : ""}
      <a href="#profile" class="sidebar-profile-row">
        ${renderAvatar(state.profile, "avatar-sm")}
        <div class="sidebar-profile-meta">
          <div class="sidebar-profile-name">${esc(state.profile.displayName || "Creator")}</div>
          <div class="sidebar-profile-handle">@${esc(state.profile.username || "creator")}</div>
        </div>
      </a>
    </div>
  `;

  sidebar.querySelector("#sb-create-btn")?.addEventListener("click", openCreateMenu);
  sidebar.querySelector("#sb-install-btn")?.addEventListener("click", triggerInstall);

  // Mobile Topbar
  const topbar = document.getElementById("mobile-topbar");
  topbar.innerHTML = `
    <a href="#home" class="brand-lockup">
      <img src="${BRAND_LOGO_URL}" alt="Collab" class="brand-logo-img mobile-logo-img" />
      <span class="brand-wordmark mobile-brand-wordmark">Collab</span>
    </a>
    <div class="mobile-topbar-actions">
      <a href="#notifications" class="icon-btn mobile-icon-badge" aria-label="Notifications">${icon("bell", "icon-sm")}<span data-badge="notif"></span></a>
      <button type="button" class="icon-btn" id="mb-menu-btn" aria-label="More destinations">${icon("menu", "icon-sm")}</button>
    </div>
  `;
  topbar.querySelector("#mb-menu-btn")?.addEventListener("click", () => {
    openModal({
      title: "Collab menu",
      size: "sm",
      body: `
        <div style="display:flex;flex-direction:column;gap:6px;">
          <a href="#videos" class="nav-item" data-mc>${icon("play")} Videos</a>
          <a href="#communities" class="nav-item" data-mc>${icon("users")} Communities</a>
          <a href="#collaborations" class="nav-item" data-mc>${icon("briefcase")} Collaborations</a>
          <a href="#projects" class="nav-item" data-mc>${icon("folder")} Projects</a>
          <a href="#saved" class="nav-item" data-mc>${icon("bookmark")} Saved</a>
          <a href="#settings" class="nav-item" data-mc>${icon("settings")} Settings</a>
          <a href="#help" class="nav-item" data-mc>${icon("help")} Help &amp; support</a>
          ${state.isAdmin ? `<a href="#admin" class="nav-item" data-mc>${icon("shield")} Admin</a>` : ""}
          ${canShowInstall ? `<button type="button" class="btn btn-install-inline btn-block" id="mb-install-btn">${icon("download", "icon-sm")} Install app</button>` : ""}
          <button type="button" class="btn btn-outline-danger btn-block" id="mb-logout-btn">${icon("logout", "icon-sm")} Sign out</button>
        </div>
      `,
      onMount: (el, close) => {
        el.querySelectorAll("[data-mc]").forEach((a) => a.addEventListener("click", close));
        el.querySelector("#mb-install-btn")?.addEventListener("click", () => { close(); triggerInstall(); });
        el.querySelector("#mb-logout-btn")?.addEventListener("click", () => { close(); logoutUser(); });
      }
    });
  });

  // Mobile Bottom 5-Tab Nav
  const bnav = document.getElementById("mobile-bottom-nav");
  bnav.innerHTML = `
    <a href="#home" class="bottom-nav-btn ${isActive(["home", "post", "videos"]) ? "active" : ""}">
      <span class="bottom-nav-pill">${icon("home")}</span>
      <span>Home</span>
    </a>
    <a href="#discover" class="bottom-nav-btn ${isActive(["discover"]) ? "active" : ""}">
      <span class="bottom-nav-pill">${icon("compass")}</span>
      <span>Discover</span>
    </a>
    <button type="button" class="bottom-nav-btn bottom-nav-create" id="mb-create-btn" aria-label="Create">
      <span class="bottom-create-circle">${icon("plus")}</span>
      <span>Create</span>
    </button>
    <a href="#chats" class="bottom-nav-btn ${isActive(["chats"]) ? "active" : ""}">
      <span class="bottom-nav-pill">${icon("chat")}</span>
      <span>Chats</span>
      <span data-badge="chat"></span>
    </a>
    <a href="#profile" class="bottom-nav-btn ${isActive(["profile"]) ? "active" : ""}">
      <span class="bottom-nav-pill">${icon("user")}</span>
      <span>Profile</span>
    </a>
  `;
  bnav.querySelector("#mb-create-btn")?.addEventListener("click", openCreateMenu);

  updateBadgeDOM();
  renderFloatingInstall();
}

async function renderRightPanel() {
  const panel = document.getElementById("right-panel");
  if (!panel || !state.user) return;
  panel.innerHTML = `
    <div class="panel-card" id="rp-requests" hidden></div>
    <div class="panel-card">
      <div class="panel-title"><span>Suggested creators</span><a href="#discover" class="panel-link">See all</a></div>
      <div id="rp-creators"><div class="form-hint">Loading...</div></div>
    </div>
    <div class="panel-card">
      <div class="panel-title"><span>Open collaborations</span><a href="#collaborations" class="panel-link">Browse</a></div>
      <div id="rp-opps"><div class="form-hint">Loading...</div></div>
    </div>
  `;

  try {
    // Pending incoming connection requests
    const reqSnap = await getDocs(query(collection(db, "connectionRequests"), where("toId", "==", state.user.uid), where("status", "==", "pending"), limit(4)));
    if (!reqSnap.empty) {
      const box = panel.querySelector("#rp-requests");
      box.hidden = false;
      const items = await Promise.all(reqSnap.docs.map(async (d) => {
        const uSnap = await getDoc(doc(db, "users", d.data().fromId));
        return uSnap.exists() ? { fromId: d.data().fromId, ...uSnap.data() } : null;
      }));
      box.innerHTML = `
        <div class="panel-title"><span>Connection requests</span></div>
        ${items.filter(Boolean).map((u) => `
          <div class="mini-user-row">
            ${renderAvatar(u, "avatar-xs")}
            <div class="mini-user-info">
              <div class="mini-user-name"><a href="#profile/${esc(u.uid)}">${esc(u.displayName)}</a></div>
              <div style="display:flex;gap:6px;margin-top:4px;">
                <button type="button" class="btn btn-primary btn-sm" style="min-height:26px;padding:0 10px;font-size:12px;" data-rp-acc="${esc(u.uid)}">Accept</button>
                <button type="button" class="btn btn-ghost btn-sm" style="min-height:26px;padding:0 8px;font-size:12px;" data-rp-dec="${esc(u.uid)}">Decline</button>
              </div>
            </div>
          </div>
        `).join("")}
      `;
      box.querySelectorAll("[data-rp-acc]").forEach((b) => b.addEventListener("click", async () => { await acceptConnectionRequest(b.dataset.rpAcc); renderRightPanel(); }));
      box.querySelectorAll("[data-rp-dec]").forEach((b) => b.addEventListener("click", async () => { await declineConnectionRequest(b.dataset.rpDec); renderRightPanel(); }));
    }

    // Real suggested creators
    const cSnap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(8)));
    const creators = cSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.uid !== state.user.uid && !state.blockedIds.has(u.uid)).slice(0, 4);
    panel.querySelector("#rp-creators").innerHTML = creators.length ? creators.map((u) => `
      <a href="#profile/${esc(u.uid)}" class="mini-user-row">
        ${renderAvatar(u, "avatar-sm")}
        <div class="mini-user-info">
          <div class="mini-user-name">${esc(u.displayName)}</div>
          <div class="meta-line">@${esc(u.username)}</div>
        </div>
      </a>
    `).join("") : `<p class="form-hint" style="margin:0;">Invite friends to grow the creator network.</p>`;

    // Real open opportunities
    const oSnap = await getDocs(query(collection(db, "opportunities"), where("status", "==", "open"), orderBy("createdAt", "desc"), limit(3)));
    const opps = oSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    panel.querySelector("#rp-opps").innerHTML = opps.length ? opps.map((o) => `
      <a href="#opportunity/${esc(o.id)}" class="mini-user-row" style="display:block;">
        <div class="mini-user-name">${esc(o.title)}</div>
        <div class="meta-line">${esc(o.category)} · <span class="meta-accent">${esc(o.paymentType)}</span></div>
      </a>
    `).join("") : `<p class="form-hint" style="margin:0;">No open opportunities yet.</p>`;
  } catch {
    // Panel errors should not block main view
  }
}

// ============================================================
// SPA Router
// ============================================================
async function handleRoute() {
  if (!state.user || !state.profile?.onboardingCompleted) return;
  clearRouteListeners();

  const route = parseRoute();
  const main = document.getElementById("main-content");
  const shell = document.getElementById("app-shell");
  const wideRoutes = ["chats", "discover", "collaborations", "projects", "project", "communities", "settings", "admin"];
  shell.classList.toggle("wide-mode", wideRoutes.includes(route.name));

  renderChrome();
  window.scrollTo({ top: 0, behavior: "instant" });

  switch (route.name) {
    case "home": return renderHomeFeed(main);
    case "videos": return renderVideosFeed(main);
    case "post": return renderPostDetail(main, route.param);
    case "discover": return renderDiscover(main, route.params);
    case "profile": return renderProfile(main, route.param);
    case "chats": return renderMessaging(main, route.param, route.params);
    case "notifications": return renderNotifications(main);
    case "communities": return renderCommunities(main);
    case "community": return renderCommunityDetail(main, route.param);
    case "collaborations": return renderCollaborations(main);
    case "opportunity": return renderOpportunityDetail(main, route.param);
    case "projects": return renderProjects(main);
    case "project": return renderProjectDetail(main, route.param);
    case "saved": return renderSaved(main);
    case "settings": return renderSettings(main, route.param || "account");
    case "help": return renderHelp(main);
    case "admin": return renderAdmin(main);
    default: return renderHomeFeed(main);
  }
}

function renderSignedOutView() {
  const boot = document.getElementById("boot-screen");
  const landingRoot = document.getElementById("landing-root");
  const authRoot = document.getElementById("auth-root");
  const shell = document.getElementById("app-shell");
  if (boot) boot.hidden = true;
  if (shell) shell.hidden = true;

  const rawHash = (window.location.hash || "").replace(/^#\/?/, "").toLowerCase();
  const baseHash = rawHash.split("?")[0].split("/")[0];

  if (["login", "signin", "signup", "register", "auth", "reset"].includes(baseHash)) {
    const mode = baseHash === "signup" || baseHash === "register" ? "register" : baseHash === "reset" ? "reset" : "login";
    if (landingRoot) landingRoot.hidden = true;
    if (authRoot) {
      authRoot.hidden = false;
      renderAuthScreen(authRoot, mode);
    }
    renderFloatingInstall();
    return;
  }

  if (authRoot) authRoot.hidden = true;
  if (landingRoot) {
    landingRoot.hidden = false;
    const section = ["about", "features", "help", "privacy"].includes(baseHash) ? baseHash : "";
    renderLandingPage(landingRoot, {
      initialSection: section,
      onExplore: () => {
        window.location.hash = "login";
      }
    });
  }
  renderFloatingInstall();
}

window.addEventListener("hashchange", () => {
  if (!state.user) {
    renderSignedOutView();
    return;
  }
  handleRoute();
});

// ============================================================
// Auth Boot Sequence & Presence
// ============================================================
async function loadUserSessionData(user) {
  const [profSnap, privSnap, followSnap, blockSnap] = await Promise.all([
    getDoc(doc(db, "users", user.uid)),
    getDoc(doc(db, "users", user.uid, "private", "settings")).catch(() => null),
    getDocs(query(collection(db, "follows"), where("followerId", "==", user.uid), limit(500))).catch(() => ({ docs: [] })),
    getDocs(query(collection(db, "blocks"), where("blockerId", "==", user.uid), limit(200))).catch(() => ({ docs: [] }))
  ]);

  state.profile = profSnap.exists() ? { id: profSnap.id, ...profSnap.data() } : null;
  state.privateSettings = privSnap && privSnap.exists() ? privSnap.data() : {};
  state.followedIds = new Set(followSnap.docs.map((d) => d.data().targetId));
  state.blockedIds = new Set(blockSnap.docs.map((d) => d.data().blockedId));

  if (state.privateSettings.theme) applyTheme(state.privateSettings.theme);
  await checkAdminClaim();
}

function setPresence(online) {
  if (!state.user || state.profile?.showActivity === false) return;
  setDoc(doc(db, "userPresence", state.user.uid), {
    online,
    lastSeen: serverTimestamp()
  }, { merge: true }).catch(() => {});
}

document.addEventListener("visibilitychange", () => {
  if (state.user) setPresence(document.visibilityState === "visible");
});
window.addEventListener("beforeunload", () => {
  if (state.user) setPresence(false);
});

async function handlePendingEmailActionLink() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const oobCode = params.get("oobCode");
  if (mode !== "verifyEmail" || !oobCode) return;

  try {
    await applyActionCode(auth, oobCode);
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
    }
    toast("Your email has been verified! Welcome to Collab.", "success", 5000);
  } catch (err) {
    const code = err?.code || "";
    const msg = code === "auth/invalid-action-code" || code === "auth/expired-action-code"
      ? "That verification link has expired or was already used. Request a fresh link if needed."
      : (err?.message || "Could not verify email link.");
    toast(msg, "error", 6000);
  } finally {
    ["mode", "oobCode", "apiKey", "continueUrl", "lang"].forEach((k) => params.delete(k));
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash || "#home"}`;
    window.history.replaceState({}, document.title, cleanUrl);
  }
}

const pendingEmailActionReady = handlePendingEmailActionLink();

async function continueSignedInFlow(user) {
  const boot = document.getElementById("boot-screen");
  const landingRoot = document.getElementById("landing-root");
  const authRoot = document.getElementById("auth-root");
  const shell = document.getElementById("app-shell");
  const currentUser = auth.currentUser || user;
  state.user = currentUser;
  if (landingRoot) landingRoot.hidden = true;

  try {
    await loadUserSessionData(currentUser);
  } catch (err) {
    toast(err.message || "Could not load your profile.", "error");
  }

  // Keep Firestore emailVerified flag in sync once Firebase Auth confirms ownership
  if (currentUser.emailVerified && state.profile && state.profile.emailVerified !== true) {
    updateDoc(doc(db, "users", currentUser.uid), {
      emailVerified: true,
      emailVerifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }).catch(() => {});
    state.profile.emailVerified = true;
  }

  boot.hidden = true;

  if (state.profile?.status === "banned" || state.profile?.status === "suspended") {
    shell.hidden = true;
    authRoot.hidden = false;
    authRoot.innerHTML = `
      <div class="onboarding-page">
        <div class="onboarding-card" style="text-align:center;">
          <h2>Account ${esc(state.profile.status)}</h2>
          <p class="auth-sub">Your Collab account is currently ${esc(state.profile.status)}. Contact support if you believe this is an error.</p>
          <button type="button" class="btn btn-secondary" id="banned-signout">Sign out</button>
        </div>
      </div>
    `;
    authRoot.querySelector("#banned-signout").addEventListener("click", logoutUser);
    return;
  }

  if (!state.profile || !state.profile.onboardingCompleted) {
    shell.hidden = true;
    authRoot.hidden = false;
    renderOnboarding(authRoot, () => {
      authRoot.hidden = true;
      shell.hidden = false;
      startAppShell();
    });
    return;
  }

  authRoot.hidden = true;
  shell.hidden = false;
  startAppShell();
}

onAuthStateChanged(auth, async (user) => {
  await pendingEmailActionReady;
  clearRouteListeners();
  clearGlobalListeners();
  clearEmailVerificationScreen();

  const boot = document.getElementById("boot-screen");
  const landingRoot = document.getElementById("landing-root");
  const authRoot = document.getElementById("auth-root");
  const shell = document.getElementById("app-shell");

  const activeUser = auth.currentUser || user;
  state.user = activeUser;
  if (!activeUser) {
    state.profile = null;
    state.isAdmin = false;
    state.followedIds.clear();
    state.blockedIds.clear();
    renderSignedOutView();
    return;
  }

  if (landingRoot) landingRoot.hidden = true;

  // Ask email/password users to verify their real email during sign-up (and on login if unverified)
  if (shouldRequireEmailVerification(activeUser)) {
    boot.hidden = true;
    shell.hidden = true;
    authRoot.hidden = false;
    renderEmailVerificationScreen(authRoot, activeUser, () => continueSignedInFlow(activeUser));
    renderFloatingInstall();
    return;
  }

  await continueSignedInFlow(activeUser);
});

function startAppShell() {
  setPresence(true);
  startNotificationBadgeListener(() => updateBadgeDOM());
  startGlobalMessagingListeners(() => updateBadgeDOM());
  renderRightPanel();
  const h = (window.location.hash || "").replace(/^#\/?/, "").toLowerCase();
  if (!h || ["login", "signin", "signup", "register", "auth", "reset", "landing"].includes(h)) navigate("home");
  else handleRoute();
}
