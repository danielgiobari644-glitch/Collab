// Collab — Settings, Social Accounts, Saved Content & Help/Support
import {
  auth, db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, serverTimestamp, updatePassword,
  reauthenticateWithCredential, EmailAuthProvider, sendEmailVerification, deleteUser,
  getUserProfile
} from "./firebase.js";
import {
  esc, safeUrl, timeAgo, formatCount, renderAvatar, icon, toast, confirmDialog,
  navigate, SOCIAL_PLATFORMS
} from "./utils.js";
import { logoutUser, sendVerificationEmailReal, checkEmailVerifiedReal, getVerificationCooldownLeft } from "./auth.js";
import { openEditProfileModal } from "./profile.js";
import { requestPushPermission } from "./notifications.js";
import {
  connectAndVerifyYouTube, syncYouTubeChannelVideos, disconnectYouTubeChannel,
  getSyncedYouTubeVideos, importYouTubeVideoToFeed, openYouTubePlayerModal,
  renderYouTubeVideoCard
} from "./youtube.js";

export function applyTheme(theme = "dark") {
  let effective = theme;
  if (theme === "system") {
    effective = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  document.documentElement.setAttribute("data-theme", effective);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", effective === "light" ? "#F6F6F9" : "#09090D");
  try { localStorage.setItem("collab_theme", theme); } catch {}
}

export async function renderSettings(container, initialSection = "account") {
  let section = initialSection || "account";
  const profile = state.profile || {};
  const priv = state.privateSettings || {};

  const sections = [
    { id: "account", label: "Account" },
    { id: "privacy", label: "Privacy" },
    { id: "notifications", label: "Notifications" },
    { id: "social", label: "Social accounts" },
    { id: "appearance", label: "Appearance" },
    { id: "security", label: "Security & blocks" }
  ];

  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Settings</h1>
          <p class="page-subtitle">Manage your account, privacy, appearance, and connected platforms.</p>
        </div>
      </div>
      <div class="settings-layout">
        <nav class="settings-menu" aria-label="Settings sections">
          ${sections.map((s) => `<button type="button" class="settings-nav-btn ${section === s.id ? "active" : ""}" data-sec="${s.id}">${s.label}</button>`).join("")}
        </nav>
        <div id="settings-body"></div>
      </div>
    </div>
  `;

  const body = container.querySelector("#settings-body");

  const drawSection = async () => {
    container.querySelectorAll(".settings-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.sec === section);
    });

    if (section === "account") {
      body.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 12px;font-size:17px;">Account</h2>
          <div class="mini-user-row" style="padding-bottom:14px;">
            ${renderAvatar(profile, "avatar-md")}
            <div class="mini-user-info">
              <div class="mini-user-name">${esc(profile.displayName || "Creator")}</div>
              <div class="meta-line">@${esc(profile.username || "")} · ${esc(state.user.email || "")}</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="st-edit-prof">Edit profile</button>
          </div>
          <div style="margin-top:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div>
              <strong>Email verification</strong>
              <div class="form-hint">${state.user.emailVerified ? `Your email address (${esc(state.user.email)}) is verified.` : `Verify ${esc(state.user.email)} by clicking the real link sent to your inbox.`}</div>
            </div>
            ${state.user.emailVerified ? `<span class="verified-chip">${icon("check", "icon-sm")} Verified</span>` : `
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" id="st-verify-btn" ${getVerificationCooldownLeft() > 0 ? "disabled" : ""}>${getVerificationCooldownLeft() > 0 ? `Resend (${getVerificationCooldownLeft()}s)` : "Send verification"}</button>
                <button type="button" class="btn btn-primary btn-sm" id="st-check-verify-btn">Check status</button>
              </div>
            `}
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0 0 12px;font-size:16px;">Change password</h3>
          <form id="st-pw-form">
            <div class="form-group">
              <label class="form-label" for="pw-cur">Current password</label>
              <input class="input" type="password" id="pw-cur" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="pw-new">New password</label>
              <input class="input" type="password" id="pw-new" required minlength="6" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Update password</button>
          </form>
        </div>

        <div class="card">
          <h3 style="margin:0 0 6px;font-size:16px;color:var(--danger);">Delete account</h3>
          <p class="form-hint" style="margin:0 0 12px;">Removes your profile, username reservation, and Firebase Authentication login permanently.</p>
          <button type="button" class="btn btn-outline-danger btn-sm" id="st-del-acct">Delete my account</button>
        </div>
      `;

      body.querySelector("#st-edit-prof").addEventListener("click", () => openEditProfileModal(profile, () => drawSection()));
      body.querySelector("#st-verify-btn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = await sendVerificationEmailReal(state.user);
        if (res.ok) {
          toast(`Verification email sent to ${state.user.email}. Check your inbox and spam folder.`, "success");
          drawSection();
        } else {
          toast(res.error, "error");
          btn.disabled = false;
        }
      });
      body.querySelector("#st-check-verify-btn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "Checking...";
        const res = await checkEmailVerifiedReal();
        if (res.verified) {
          toast("Email verified! Your account status is updated.", "success");
          drawSection();
        } else {
          toast(res.error || "Not verified yet. Open the link in your email inbox, then check again.", "info");
          btn.disabled = false;
          btn.textContent = "Check status";
        }
      });
      body.querySelector("#st-pw-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const cur = body.querySelector("#pw-cur").value;
        const next = body.querySelector("#pw-new").value;
        try {
          const cred = EmailAuthProvider.credential(state.user.email, cur);
          await reauthenticateWithCredential(state.user, cred);
          await updatePassword(state.user, next);
          toast("Password updated.", "success");
          e.target.reset();
        } catch (err) {
          toast(err.message || "Could not update password. Google-only accounts manage passwords via Google.", "error");
        }
      });
      body.querySelector("#st-del-acct").addEventListener("click", async () => {
        const ok = await confirmDialog({
          title: "Delete account permanently?",
          message: "Your profile and username will be deleted. You may need to sign in again if your session is old.",
          confirmLabel: "Delete account",
          danger: true
        });
        if (!ok) return;
        try {
          if (profile.username) await deleteDoc(doc(db, "usernames", profile.username)).catch(() => {});
          await deleteDoc(doc(db, "users", state.user.uid, "private", "settings")).catch(() => {});
          await deleteDoc(doc(db, "users", state.user.uid)).catch(() => {});
          await deleteUser(state.user);
          toast("Account deleted.", "info");
        } catch (err) {
          toast(err.message || "Please sign out, sign back in, and retry account deletion.", "error");
        }
      });
    } else if (section === "privacy") {
      body.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 14px;font-size:17px;">Privacy controls</h2>
          <div class="form-group">
            <label class="form-label" for="pv-prof">Profile visibility</label>
            <select class="select" id="pv-prof">
              <option value="public" ${profile.profileVisibility === "public" ? "selected" : ""}>Public — Anyone on Collab</option>
              <option value="followers" ${profile.profileVisibility === "followers" ? "selected" : ""}>Followers only</option>
              <option value="connections" ${profile.profileVisibility === "connections" ? "selected" : ""}>Connections only</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="pv-msg">Who can message me</label>
            <select class="select" id="pv-msg">
              <option value="everyone" ${profile.messagePrivacy === "everyone" ? "selected" : ""}>Everyone</option>
              <option value="following" ${profile.messagePrivacy === "following" ? "selected" : ""}>People I follow</option>
              <option value="connections" ${profile.messagePrivacy === "connections" ? "selected" : ""}>Connections only</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="pv-conn">Who can send connection requests</label>
            <select class="select" id="pv-conn">
              <option value="everyone" ${profile.connectionPrivacy === "everyone" ? "selected" : ""}>Everyone</option>
              <option value="followers" ${profile.connectionPrivacy === "followers" ? "selected" : ""}>Followers only</option>
            </select>
          </div>
          <label class="check-row"><span>Show country &amp; city on profile</span><input type="checkbox" id="pv-loc" ${profile.showLocation !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Show linked social accounts publicly</span><input type="checkbox" id="pv-soc" ${profile.showSocials !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Show online activity status in chats</span><input type="checkbox" id="pv-act" ${profile.showActivity !== false ? "checked" : ""} /></label>
          <div style="margin-top:16px;"><button type="button" class="btn btn-primary btn-sm" id="pv-save">Save privacy settings</button></div>
        </div>
      `;
      body.querySelector("#pv-save").addEventListener("click", async () => {
        const updates = {
          profileVisibility: body.querySelector("#pv-prof").value,
          messagePrivacy: body.querySelector("#pv-msg").value,
          connectionPrivacy: body.querySelector("#pv-conn").value,
          showLocation: body.querySelector("#pv-loc").checked,
          showSocials: body.querySelector("#pv-soc").checked,
          showActivity: body.querySelector("#pv-act").checked,
          updatedAt: serverTimestamp()
        };
        await updateDoc(doc(db, "users", state.user.uid), updates);
        state.profile = { ...state.profile, ...updates };
        toast("Privacy preferences saved.", "success");
      });
    } else if (section === "notifications") {
      body.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 12px;font-size:17px;">Notification &amp; media preferences</h2>
          <label class="check-row"><span>In-app notifications</span><input type="checkbox" id="nf-inapp" ${priv.inAppNotifications !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Browser push notifications</span><input type="checkbox" id="nf-push" ${priv.pushNotifications !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Email notifications (when email backend is connected)</span><input type="checkbox" id="nf-email" ${priv.emailNotifications !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Autoplay videos in vertical feed</span><input type="checkbox" id="nf-auto" ${priv.autoplayVideos !== false ? "checked" : ""} /></label>
          <label class="check-row"><span>Data saver mode (disables autoplay)</span><input type="checkbox" id="nf-saver" ${priv.dataSaver ? "checked" : ""} /></label>
          <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="nf-save">Save preferences</button>
            <button type="button" class="btn btn-secondary btn-sm" id="nf-enable-push">Check push setup</button>
          </div>
          <div id="nf-push-msg" style="margin-top:12px;"></div>
        </div>
      `;
      body.querySelector("#nf-save").addEventListener("click", async () => {
        const next = {
          inAppNotifications: body.querySelector("#nf-inapp").checked,
          pushNotifications: body.querySelector("#nf-push").checked,
          emailNotifications: body.querySelector("#nf-email").checked,
          autoplayVideos: body.querySelector("#nf-auto").checked,
          dataSaver: body.querySelector("#nf-saver").checked,
          updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, "users", state.user.uid, "private", "settings"), next, { merge: true });
        state.privateSettings = { ...state.privateSettings, ...next };
        toast("Preferences saved.", "success");
      });
      body.querySelector("#nf-enable-push").addEventListener("click", async () => {
        const r = await requestPushPermission();
        body.querySelector("#nf-push-msg").innerHTML = `<div class="notice-bar ${r.ok ? "notice-success" : "notice-warning"}"><span>${esc(r.ok ? "Push notifications enabled." : r.reason)}</span></div>`;
      });
    } else if (section === "social") {
      const snap = await getDocs(query(collection(db, "socialAccounts"), where("userId", "==", state.user.uid)));
      const accounts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const verifiedYT = accounts.find((a) => a.platform === "youtube" && a.verified && a.status === "connected");
      const ytVideos = verifiedYT ? await getSyncedYouTubeVideos(state.user.uid, 12) : [];

      body.innerHTML = `
        <div class="card yt-verify-panel">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div>
              <h2 style="margin:0 0 4px;font-size:18px;display:flex;align-items:center;gap:8px;">
                ${icon("play", "icon-sm")} YouTube channel verification
              </h2>
              <p class="form-hint" style="margin:0;">Verify ownership of your real YouTube channel via Google OAuth (<code>youtube.readonly</code>) and sync your real uploaded videos to your profile.</p>
            </div>
            ${verifiedYT ? `<span class="verified-chip">${icon("check", "icon-sm")} Verified via Google</span>` : `<span class="meta-accent" style="font-size:12px;">Real OAuth</span>`}
          </div>

          <div id="yt-status-box" style="margin-top:12px;"></div>

          ${verifiedYT ? `
            <div class="yt-channel-banner">
              ${verifiedYT.thumbnailUrl ? `<img src="${esc(safeUrl(verifiedYT.thumbnailUrl))}" alt="${esc(verifiedYT.title)}" class="yt-channel-avatar" referrerpolicy="no-referrer" />` : `<span class="avatar avatar-lg avatar-fallback">YT</span>`}
              <div class="yt-channel-meta">
                <div class="yt-channel-name">
                  <a href="${esc(safeUrl(verifiedYT.url))}" target="_blank" rel="noopener noreferrer">${esc(verifiedYT.title || verifiedYT.username)}</a>
                  <span class="verified-chip" style="font-size:11px;padding:2px 8px;">${icon("check", "icon-sm")} Verified</span>
                </div>
                <div class="meta-line" style="margin-top:3px;">
                  <span>${esc(verifiedYT.customUrl || verifiedYT.channelId)}</span>
                  ${verifiedYT.subscriberCount !== null && verifiedYT.subscriberCount !== undefined ? `<span class="meta-sep">·</span><span><strong>${formatCount(verifiedYT.subscriberCount)}</strong> subscribers</span>` : ""}
                  <span class="meta-sep">·</span><span><strong>${formatCount(verifiedYT.videoCount || 0)}</strong> videos</span>
                  <span class="meta-sep">·</span><span><strong>${formatCount(verifiedYT.viewCount || 0)}</strong> views</span>
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" id="yt-sync-btn">${icon("repost", "icon-sm")} Sync videos</button>
                <button type="button" class="btn btn-outline-danger btn-sm" id="yt-disconnect-btn">Disconnect</button>
              </div>
            </div>

            ${ytVideos.length ? `
              <h3 style="margin:18px 0 10px;font-size:15px;">Synced videos (${ytVideos.length})</h3>
              <div class="yt-video-grid">
                ${ytVideos.map((v) => renderYouTubeVideoCard(v, { showImport: true })).join("")}
              </div>
            ` : `<p class="form-hint" style="margin:14px 0 0;">No public videos were found on this channel yet. Click <strong>Sync videos</strong> after uploading.</p>`}
          ` : `
            <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn btn-accent" id="yt-connect-btn">
                <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#FFFFFF" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.2 3.6-6.2 3.6Z"/>
                </svg>
                Verify real YouTube channel
              </button>
              <span class="form-hint">Collab only requests read-only channel &amp; video access. Never asks for passwords.</span>
            </div>
          `}
        </div>

        <div class="card">
          <h2 style="margin:0 0 6px;font-size:17px;">Other social links</h2>
          <p class="form-hint" style="margin:0 0 14px;">Link other profiles manually so collaborators can view your work. Manual links are marked <strong>Linked</strong> (never falsely marked verified).</p>
          <form id="soc-add-form" style="margin-bottom:16px;">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label" for="soc-plat">Platform</label>
                <select class="select" id="soc-plat">${SOCIAL_PLATFORMS.map((p) => `<option value="${p.id}">${p.label}</option>`).join("")}</select>
              </div>
              <div class="form-group">
                <label class="form-label" for="soc-user">Handle / username</label>
                <input class="input" id="soc-user" required placeholder="@yourhandle" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="soc-url">Profile URL</label>
              <input class="input" type="url" id="soc-url" required placeholder="https://youtube.com/@yourhandle" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Link account</button>
          </form>

          <h3 style="margin:14px 0 8px;font-size:15px;">Your linked accounts</h3>
          ${accounts.length ? accounts.map((a) => `
            <div class="mini-user-row">
              <div class="mini-user-info">
                <div class="mini-user-name">${esc(SOCIAL_PLATFORMS.find((p) => p.id === a.platform)?.label || a.platform)} — ${esc(a.username || a.title)}</div>
                <div class="meta-line">
                  <span class="${a.verified ? "meta-success" : ""}">${a.verified ? "Verified (Google OAuth)" : a.status === "connected" ? "Connected" : "Linked"}</span>
                  <span class="meta-sep">·</span>
                  <a class="rich-link" href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener noreferrer">Open</a>
                </div>
              </div>
              <button type="button" class="btn btn-outline-danger btn-sm" data-rm-soc="${esc(a.id)}">Remove</button>
            </div>
          `).join("") : `<p class="form-hint">No accounts linked yet.</p>`}
        </div>

        <div class="card">
          <h3 style="margin:0 0 8px;font-size:16px;">Official OAuth connections</h3>
          <p class="form-hint" style="margin:0 0 12px;">Collab never asks for your social media password. YouTube verification uses Google OAuth + YouTube Data API v3 directly; other platforms await approved developer credentials.</p>
          ${SOCIAL_PLATFORMS.map((p) => `
            <div class="mini-user-row">
              <div class="mini-user-info">
                <div class="mini-user-name">${esc(p.label)}</div>
                <div class="form-hint">${esc(p.oauthNote)}</div>
              </div>
              <span class="${p.oauthReady ? "meta-success" : "meta-warning"}" style="font-size:12px;font-weight:600;">${p.oauthReady ? (verifiedYT && p.id === "youtube" ? "Connected" : "Ready") : "Awaiting config"}</span>
            </div>
          `).join("")}
        </div>
      `;

      const ytStatus = body.querySelector("#yt-status-box");
      const showYtError = (res) => {
        ytStatus.innerHTML = `
          <div class="notice-bar ${res.setupRequired ? "notice-warning" : "notice-danger"}">
            <div>
              <strong>${res.setupRequired ? "One-time Google Cloud setup needed" : "Verification failed"}</strong>
              <div style="margin-top:4px;">${esc(res.error)}</div>
            </div>
          </div>
        `;
      };

      body.querySelector("#yt-connect-btn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "Connecting with Google...";
        ytStatus.innerHTML = "";
        const res = await connectAndVerifyYouTube();
        if (res.ok) {
          toast(`Verified "${res.channel.title}" and synced ${res.videos.length} real video${res.videos.length === 1 ? "" : "s"}!`, "success", 5000);
          drawSection();
        } else {
          showYtError(res);
          btn.disabled = false;
          btn.textContent = "Verify real YouTube channel";
        }
      });

      body.querySelector("#yt-sync-btn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "Syncing...";
        ytStatus.innerHTML = "";
        const res = await syncYouTubeChannelVideos(verifiedYT);
        if (res.ok) {
          toast(`Synced ${res.videos.length} video${res.videos.length === 1 ? "" : "s"} from ${res.channel.title}.`, "success");
          drawSection();
        } else {
          showYtError(res);
          btn.disabled = false;
          btn.textContent = "Sync videos";
        }
      });

      body.querySelector("#yt-disconnect-btn")?.addEventListener("click", async () => {
        const ok = await confirmDialog({
          title: "Disconnect YouTube channel?",
          message: "This removes your verified YouTube badge from your profile. Posts already shared to the feed will stay.",
          confirmLabel: "Disconnect",
          danger: true
        });
        if (!ok) return;
        await disconnectYouTubeChannel(verifiedYT.id);
        toast("YouTube channel disconnected.", "info");
        drawSection();
      });

      const videoById = new Map(ytVideos.map((v) => [v.videoId, v]));
      body.querySelectorAll("[data-yt-play]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const v = videoById.get(btn.dataset.ytPlay);
          if (v) openYouTubePlayerModal(v);
        });
      });
      body.querySelectorAll("[data-yt-import]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const v = videoById.get(btn.dataset.ytImport);
          if (!v) return;
          btn.disabled = true;
          btn.textContent = "Sharing...";
          try {
            await importYouTubeVideoToFeed(v);
            btn.textContent = "Shared";
          } catch (err) {
            toast(err.message, "error");
            btn.disabled = false;
            btn.textContent = "Share to feed";
          }
        });
      });

      body.querySelector("#soc-add-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const url = safeUrl(body.querySelector("#soc-url").value.trim());
        if (!url) return toast("Enter a valid https:// profile URL.", "error");
        await addDoc(collection(db, "socialAccounts"), {
          userId: state.user.uid,
          platform: body.querySelector("#soc-plat").value,
          username: body.querySelector("#soc-user").value.trim(),
          url,
          status: "linked",
          verified: false,
          createdAt: serverTimestamp()
        });
        toast("Social account linked.", "success");
        drawSection();
      });

      body.querySelectorAll("[data-rm-soc]").forEach((b) => {
        b.addEventListener("click", async () => {
          await deleteDoc(doc(db, "socialAccounts", b.dataset.rmSoc));
          drawSection();
        });
      });
    } else if (section === "appearance") {
      const current = localStorage.getItem("collab_theme") || priv.theme || "dark";
      body.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 10px;font-size:17px;">Appearance</h2>
          <p class="form-hint" style="margin:0 0 16px;">Choose how Collab looks on this device. Dark mode is the default.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn ${current === "dark" ? "btn-primary" : "btn-secondary"}" data-theme-pick="dark">${icon("moon", "icon-sm")} Dark</button>
            <button type="button" class="btn ${current === "light" ? "btn-primary" : "btn-secondary"}" data-theme-pick="light">${icon("sun", "icon-sm")} Light</button>
            <button type="button" class="btn ${current === "system" ? "btn-primary" : "btn-secondary"}" data-theme-pick="system">System</button>
          </div>
        </div>
      `;
      body.querySelectorAll("[data-theme-pick]").forEach((b) => {
        b.addEventListener("click", async () => {
          const t = b.dataset.themePick;
          applyTheme(t);
          await setDoc(doc(db, "users", state.user.uid, "private", "settings"), { theme: t, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
          toast(`Theme set to ${t}.`, "info");
          drawSection();
        });
      });
    } else if (section === "security") {
      const blockedList = (await Promise.all(Array.from(state.blockedIds).map((id) => getUserProfile(id)))).filter(Boolean);
      body.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 10px;font-size:17px;">Session &amp; security</h2>
          <div class="meta-line" style="margin-bottom:14px;">
            <span>Signed in as <strong>${esc(state.user.email)}</strong></span>
            <span class="meta-sep">·</span>
            <span>Provider: ${esc((state.user.providerData || []).map((p) => p.providerId).join(", ") || "password")}</span>
          </div>
          <button type="button" class="btn btn-outline-danger btn-sm" id="sec-logout">${icon("logout", "icon-sm")} Sign out</button>
        </div>

        <div class="card">
          <h3 style="margin:0 0 10px;font-size:16px;">Blocked accounts</h3>
          ${blockedList.length ? blockedList.map((u) => `
            <div class="mini-user-row">
              ${renderAvatar(u, "avatar-sm")}
              <div class="mini-user-info"><div class="mini-user-name">${esc(u.displayName)}</div><div class="meta-line">@${esc(u.username)}</div></div>
              <button type="button" class="btn btn-secondary btn-sm" data-unblock="${esc(u.uid)}">Unblock</button>
            </div>
          `).join("") : `<p class="form-hint" style="margin:0;">You have not blocked anyone.</p>`}
        </div>
      `;
      body.querySelector("#sec-logout").addEventListener("click", logoutUser);
      body.querySelectorAll("[data-unblock]").forEach((b) => {
        b.addEventListener("click", async () => {
          const uid = b.dataset.unblock;
          await deleteDoc(doc(db, "blocks", `${state.user.uid}_${uid}`));
          state.blockedIds.delete(uid);
          toast("Account unblocked.", "info");
          drawSection();
        });
      });
    }
  };

  container.querySelectorAll(".settings-nav-btn").forEach((b) => {
    b.addEventListener("click", () => {
      section = b.dataset.sec;
      drawSection();
    });
  });

  drawSection();
}

export async function renderSaved(container) {
  container.innerHTML = `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Saved</h1>
          <p class="page-subtitle">Your private collection of bookmarked posts, videos, opportunities, and profiles.</p>
        </div>
      </div>
      <div id="saved-list"><div class="loading-row">Loading saved items...</div></div>
    </div>
  `;
  const listEl = container.querySelector("#saved-list");
  try {
    const snap = await getDocs(query(collection(db, "savedPosts"), where("userId", "==", state.user.uid), orderBy("createdAt", "desc"), limit(60)));
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("bookmark")}</span><h3>Nothing saved yet</h3><p>Bookmark posts, videos, opportunities, or profiles to revisit them anytime.</p></div>`;
      return;
    }
    listEl.innerHTML = items.map((it) => {
      const target = it.itemType === "opportunity" ? `opportunity/${it.itemId}` :
        it.itemType === "profile" ? `profile/${it.itemId}` :
        it.itemType === "project" ? `project/${it.itemId}` : `post/${it.itemId}`;
      return `
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
          <div style="min-width:0;">
            <a href="#${esc(target)}" style="font-weight:600;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.title || "Saved item")}</a>
            <div class="meta-line"><span>${esc(it.itemType)}</span><span class="meta-sep">·</span><span>${esc(timeAgo(it.createdAt))}</span></div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-rm-save="${esc(it.id)}">Remove</button>
        </div>
      `;
    }).join("");
    listEl.querySelectorAll("[data-rm-save]").forEach((b) => {
      b.addEventListener("click", async () => {
        await deleteDoc(doc(db, "savedPosts", b.dataset.rmSave));
        toast("Removed from saved.", "info");
        renderSaved(container);
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
  }
}

export function renderHelp(container) {
  container.innerHTML = `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Help &amp; Support</h1>
          <p class="page-subtitle">Answers, safety reporting, guidelines, and policies.</p>
        </div>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:17px;">Frequently asked questions</h2>
        <details class="faq-item">
          <summary>Do I need followers to join Collab?</summary>
          <p>No. Collab is open to everyone. Your For You feed prioritizes relevance, recency, and shared interests rather than follower count alone.</p>
        </details>
        <details class="faq-item">
          <summary>What is the difference between Following and Connections?</summary>
          <p>Following is one-way and shapes your Following feed. Connections require mutual acceptance and unlock private connection-only visibility and messaging.</p>
        </details>
        <details class="faq-item">
          <summary>Where are my uploaded images and videos stored?</summary>
          <p>Media files are uploaded directly to Cloudinary using the unsigned Collab preset and optimized for fast streaming and responsive delivery. Metadata and URLs are stored in Cloud Firestore.</p>
        </details>
        <details class="faq-item">
          <summary>Why do some social account integrations show "Awaiting config"?</summary>
          <p>Official OAuth verification requires approved platform developer credentials. You can link your profile URLs manually immediately, and Collab labels them honestly as Linked rather than verified.</p>
        </details>
      </div>

      <div class="card">
        <h2 style="margin:0 0 12px;font-size:17px;">Report a problem or contact support</h2>
        <form id="help-ticket-form">
          <div class="form-group">
            <label class="form-label" for="ht-type">Topic</label>
            <select class="select" id="ht-type">
              <option value="bug">Report a bug or technical problem</option>
              <option value="account">Account or login issue</option>
              <option value="safety">Safety or harassment concern</option>
              <option value="feature">Feedback or suggestion</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="ht-subject">Subject *</label>
            <input class="input" id="ht-subject" required maxlength="120" placeholder="Brief summary" />
          </div>
          <div class="form-group">
            <label class="form-label" for="ht-msg">Details *</label>
            <textarea class="textarea" id="ht-msg" required rows="4" maxlength="2000" placeholder="Describe what happened and how we can help..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Submit ticket</button>
        </form>
      </div>

      <div class="card">
        <h2 style="margin:0 0 10px;font-size:17px;">Policies &amp; guidelines</h2>
        <details class="faq-item">
          <summary>Community Guidelines</summary>
          <p>Treat collaborators with respect. Do not post spam, fraudulent paid listings, impersonation, harassment, or unlawful content. Credit collaborators clearly in shared projects.</p>
        </details>
        <details class="faq-item">
          <summary>Terms of Service</summary>
          <p>You retain ownership of content you upload and grant Collab permission to display it according to your chosen visibility settings. Collab may remove prohibited content or suspend abusive accounts. <a href="./terms.html" class="rich-link">Read full Terms of Service</a>.</p>
        </details>
        <details class="faq-item">
          <summary>Privacy Policy</summary>
          <p>Collab stores account credentials securely via Firebase Authentication, private settings in access-restricted Firestore documents, and media assets on Cloudinary. You can update visibility controls or delete your account anytime in Settings. <a href="./privacy.html" class="rich-link">Read full Privacy Policy</a>.</p>
        </details>
      </div>
    </div>
  `;

  container.querySelector("#help-ticket-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await addDoc(collection(db, "supportTickets"), {
        userId: state.user.uid,
        username: state.profile?.username || "",
        type: container.querySelector("#ht-type").value,
        subject: container.querySelector("#ht-subject").value.trim(),
        message: container.querySelector("#ht-msg").value.trim(),
        status: "open",
        createdAt: serverTimestamp()
      });
      toast("Support request submitted. Thank you!", "success");
      e.target.reset();
    } catch (err) {
      toast(err.message, "error");
    }
  });
}
