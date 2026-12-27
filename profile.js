// Collab — User Profiles, Following, Connections, Portfolio, Block & Report
import {
  db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, runTransaction, writeBatch,
  increment, serverTimestamp, connectionDocId, getUserProfile, invalidateUserCache
} from "./firebase.js";
import { uploadToCloudinary, optimizeImageUrl, getDeletionGuidance } from "./cloudinary.js";
import {
  esc, safeUrl, formatRichText, formatDate, formatCount, renderAvatar, icon,
  toast, openModal, confirmDialog, navigate, buildSearchTokens,
  COUNTRIES, INTERESTS, CREATIVE_ROLES, SKILLS, SOCIAL_PLATFORMS
} from "./utils.js";
import { createNotification } from "./notifications.js";
import { renderPostCard } from "./feed.js";
import {
  getSyncedYouTubeVideos, syncYouTubeChannelVideos, importYouTubeVideoToFeed,
  openYouTubePlayerModal, renderYouTubeVideoCard
} from "./youtube.js";

export async function toggleFollow(targetUid) {
  if (!state.user || !targetUid || targetUid === state.user.uid) return false;
  const followRef = doc(db, "follows", `${state.user.uid}_${targetUid}`);
  const meRef = doc(db, "users", state.user.uid);
  const themRef = doc(db, "users", targetUid);

  try {
    const nowFollowing = await runTransaction(db, async (tx) => {
      const snap = await tx.get(followRef);
      if (snap.exists()) {
        tx.delete(followRef);
        tx.update(meRef, { followingCount: increment(-1), updatedAt: serverTimestamp() });
        tx.update(themRef, { followersCount: increment(-1), updatedAt: serverTimestamp() });
        return false;
      } else {
        tx.set(followRef, {
          followerId: state.user.uid,
          targetId: targetUid,
          createdAt: serverTimestamp()
        });
        tx.update(meRef, { followingCount: increment(1), updatedAt: serverTimestamp() });
        tx.update(themRef, { followersCount: increment(1), updatedAt: serverTimestamp() });
        return true;
      }
    });

    if (nowFollowing) {
      state.followedIds.add(targetUid);
      createNotification({
        recipientId: targetUid,
        type: "follow",
        text: "started following you",
        targetUrl: `#profile/${state.user.uid}`,
        dedupeKey: `follow_${state.user.uid}_${targetUid}`
      });
    } else {
      state.followedIds.delete(targetUid);
    }
    invalidateUserCache(state.user.uid);
    invalidateUserCache(targetUid);
    return nowFollowing;
  } catch (err) {
    toast(err.message || "Could not update follow status.", "error");
    return null;
  }
}

export async function getConnectionState(targetUid) {
  if (!state.user || !targetUid || targetUid === state.user.uid) return { status: "self" };
  const connSnap = await getDoc(doc(db, "connections", connectionDocId(state.user.uid, targetUid)));
  if (connSnap.exists()) return { status: "connected" };

  const outSnap = await getDoc(doc(db, "connectionRequests", `${state.user.uid}_${targetUid}`));
  if (outSnap.exists() && outSnap.data().status === "pending") return { status: "sent", id: outSnap.id };

  const inSnap = await getDoc(doc(db, "connectionRequests", `${targetUid}_${state.user.uid}`));
  if (inSnap.exists() && inSnap.data().status === "pending") return { status: "incoming", id: inSnap.id };

  return { status: "none" };
}

export async function sendConnectionRequest(targetUid) {
  if (!state.user || targetUid === state.user.uid) return;
  const reqRef = doc(db, "connectionRequests", `${state.user.uid}_${targetUid}`);
  await setDoc(reqRef, {
    fromId: state.user.uid,
    toId: targetUid,
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  createNotification({
    recipientId: targetUid,
    type: "connection_request",
    text: "sent you a connection request",
    targetUrl: `#profile/${state.user.uid}`,
    dedupeKey: `conn_req_${state.user.uid}_${targetUid}`
  });
  toast("Connection request sent.", "success");
}

export async function acceptConnectionRequest(fromUid) {
  const meUid = state.user.uid;
  const reqRef = doc(db, "connectionRequests", `${fromUid}_${meUid}`);
  const connRef = doc(db, "connections", connectionDocId(meUid, fromUid));
  const batch = writeBatch(db);
  batch.update(reqRef, { status: "accepted", updatedAt: serverTimestamp() });
  batch.set(connRef, {
    users: [meUid, fromUid].sort(),
    createdAt: serverTimestamp()
  });
  batch.update(doc(db, "users", meUid), { connectionsCount: increment(1), updatedAt: serverTimestamp() });
  batch.update(doc(db, "users", fromUid), { connectionsCount: increment(1), updatedAt: serverTimestamp() });
  await batch.commit();
  invalidateUserCache(meUid);
  invalidateUserCache(fromUid);
  createNotification({
    recipientId: fromUid,
    type: "connection_accepted",
    text: "accepted your connection request",
    targetUrl: `#profile/${meUid}`,
    dedupeKey: `conn_acc_${meUid}_${fromUid}`
  });
  toast("Connection accepted!", "success");
}

export async function declineConnectionRequest(fromUid) {
  await updateDoc(doc(db, "connectionRequests", `${fromUid}_${state.user.uid}`), {
    status: "declined",
    updatedAt: serverTimestamp()
  });
  toast("Connection request declined.", "info");
}

export async function cancelConnectionRequest(toUid) {
  await deleteDoc(doc(db, "connectionRequests", `${state.user.uid}_${toUid}`));
  toast("Connection request cancelled.", "info");
}

export async function removeConnection(otherUid) {
  const meUid = state.user.uid;
  const batch = writeBatch(db);
  batch.delete(doc(db, "connections", connectionDocId(meUid, otherUid)));
  batch.update(doc(db, "users", meUid), { connectionsCount: increment(-1), updatedAt: serverTimestamp() });
  batch.update(doc(db, "users", otherUid), { connectionsCount: increment(-1), updatedAt: serverTimestamp() });
  await batch.commit();
  invalidateUserCache(meUid);
  invalidateUserCache(otherUid);
  toast("Connection removed.", "info");
}

export async function openReportModal(targetType, targetId, targetLabel = "") {
  openModal({
    title: `Report ${targetType}`,
    size: "sm",
    body: `
      <form id="report-form">
        <p class="form-hint" style="margin-top:0;">Reporting ${esc(targetLabel || targetType)}. Reports are reviewed by Collab administrators.</p>
        <div class="form-group">
          <label class="form-label" for="rep-reason">Reason</label>
          <select class="select" id="rep-reason" required>
            <option value="spam">Spam or scam</option>
            <option value="harassment">Harassment or abuse</option>
            <option value="fraud">Fraudulent collaboration listing</option>
            <option value="inappropriate">Inappropriate or prohibited content</option>
            <option value="impersonation">Impersonation</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="rep-details">Details</label>
          <textarea class="textarea" id="rep-details" maxlength="1000" placeholder="Add context to help moderators review this report."></textarea>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-danger" id="rep-submit">Submit report</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      el.querySelector("#rep-submit").addEventListener("click", async () => {
        const reason = el.querySelector("#rep-reason").value;
        const details = el.querySelector("#rep-details").value.trim();
        try {
          await addDoc(collection(db, "reports"), {
            reporterId: state.user.uid,
            targetType,
            targetId,
            targetLabel,
            reason,
            details,
            status: "open",
            createdAt: serverTimestamp()
          });
          toast("Report submitted. Thank you for keeping Collab safe.", "success");
          close();
        } catch (err) {
          toast(err.message || "Could not submit report.", "error");
        }
      });
    }
  });
}

async function resolveTargetUid(identifier) {
  if (!identifier) return state.user.uid;
  const direct = await getDoc(doc(db, "users", identifier));
  if (direct.exists()) return direct.id;
  const uname = await getDoc(doc(db, "usernames", identifier.toLowerCase()));
  if (uname.exists()) return uname.data().uid;
  return null;
}

export async function renderProfile(container, identifier = null) {
  container.innerHTML = `<div class="page-container"><div class="loading-row">Loading profile...</div></div>`;

  const targetUid = await resolveTargetUid(identifier);
  if (!targetUid) {
    container.innerHTML = `
      <div class="page-container">
        <div class="empty-state">
          <span class="empty-icon">${icon("user")}</span>
          <h3>Profile not found</h3>
          <p>This creator account may have been removed or the username does not exist.</p>
          <button type="button" class="btn btn-primary" onclick="location.hash='#discover'">Discover creators</button>
        </div>
      </div>
    `;
    return;
  }

  const profile = await getUserProfile(targetUid, true);
  if (!profile) {
    container.innerHTML = `<div class="page-container"><div class="empty-state"><h3>Unavailable</h3><p>Could not load this profile.</p></div></div>`;
    return;
  }

  const isMe = targetUid === state.user.uid;
  const isBlocked = state.blockedIds.has(targetUid);
  const isFollowing = state.followedIds.has(targetUid);
  const connState = isMe ? { status: "self" } : await getConnectionState(targetUid);
  const canSeePrivate = isMe || profile.profileVisibility === "public" ||
    (profile.profileVisibility === "followers" && isFollowing) ||
    (profile.profileVisibility === "connections" && connState.status === "connected");

  const socialSnap = await getDocs(query(collection(db, "socialAccounts"), where("userId", "==", targetUid))).catch(() => ({ docs: [] }));
  const socials = socialSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const verifiedYT = socials.find((s) => s.platform === "youtube" && s.verified && s.status === "connected") || null;

  let activeTab = "posts";

  const drawHeader = () => {
    const coverSrc = safeUrl(profile.coverURL);
    return `
      <div class="profile-header-card">
        <div class="profile-banner">
          ${coverSrc ? `<img src="${esc(optimizeImageUrl(coverSrc, 1200))}" alt="${esc(profile.displayName)} cover" referrerpolicy="no-referrer" />` : ""}
        </div>
        <div class="profile-header-body">
          <div class="profile-avatar-row">
            <div class="profile-avatar-ring">${renderAvatar(profile, "avatar-xl")}</div>
            <div class="profile-actions">
              ${isMe ? `
                <button type="button" class="btn btn-secondary btn-sm" id="prof-edit-btn">${icon("edit", "icon-sm")} Edit profile</button>
                <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#settings'">${icon("settings", "icon-sm")} Settings</button>
              ` : `
                <button type="button" class="btn ${isFollowing ? "btn-secondary" : "btn-primary"} btn-sm" id="prof-follow-btn">${isFollowing ? "Following" : "Follow"}</button>
                ${connState.status === "connected" ? `
                  <button type="button" class="btn btn-secondary btn-sm" id="prof-conn-btn">Connected</button>
                ` : connState.status === "sent" ? `
                  <button type="button" class="btn btn-secondary btn-sm" id="prof-conn-btn">Requested</button>
                ` : connState.status === "incoming" ? `
                  <button type="button" class="btn btn-accent btn-sm" id="prof-accept-btn">Accept request</button>
                  <button type="button" class="btn btn-ghost btn-sm" id="prof-decline-btn">Decline</button>
                ` : `
                  <button type="button" class="btn btn-secondary btn-sm" id="prof-conn-btn">Connect</button>
                `}
                <button type="button" class="btn btn-secondary btn-sm" id="prof-msg-btn">${icon("chat", "icon-sm")} Message</button>
                <button type="button" class="icon-btn" id="prof-more-btn" aria-label="More actions">${icon("more")}</button>
              `}
            </div>
          </div>

          <h1 class="profile-name">
            ${esc(profile.displayName)}
            ${(profile.isVerified || profile.emailVerified || verifiedYT) ? `
              <span class="verified-chip" title="${verifiedYT ? "Verified YouTube channel" : profile.isVerified ? "Verified creator" : "Verified email"}" style="font-size:11px;padding:2px 8px;vertical-align:middle;margin-left:6px;">
                ${icon("check", "icon-sm")} ${verifiedYT ? "YouTube Verified" : "Verified"}
              </span>
            ` : ""}
          </h1>
          <div class="meta-line" style="margin-top:4px;">
            <span>@${esc(profile.username || "creator")}</span>
            ${profile.showLocation !== false && profile.country ? `<span class="meta-sep">·</span><span>${esc(profile.city ? `${profile.city}, ${profile.country}` : profile.country)}</span>` : ""}
            ${profile.openToCollab ? `<span class="meta-sep">·</span><span class="meta-success">Open to collaboration</span>` : ""}
            <span class="meta-sep">·</span>
            <span>Joined ${esc(formatDate(profile.createdAt, { month: "short", year: "numeric" }))}</span>
          </div>

          ${profile.bio ? `<p class="profile-bio">${formatRichText(profile.bio)}</p>` : (isMe ? `<p class="profile-bio" style="color:var(--text-muted);">Add a bio, skills, and creative roles so collaborators know what you build.</p>` : "")}

          ${(profile.roles || []).length ? `
            <div class="meta-line" style="margin-top:6px;">
              <span class="meta-strong">Roles:</span>
              <span>${esc(profile.roles.join(" · "))}</span>
            </div>
          ` : ""}

          ${profile.website && safeUrl(profile.website) ? `
            <div class="meta-line" style="margin-top:6px;">
              <a href="${esc(safeUrl(profile.website))}" target="_blank" rel="noopener noreferrer" class="rich-link">${esc(profile.website)}</a>
            </div>
          ` : ""}

          <div class="profile-stats">
            <button type="button" class="profile-stat-btn" id="stat-followers"><strong>${formatCount(profile.followersCount)}</strong> Followers</button>
            <button type="button" class="profile-stat-btn" id="stat-following"><strong>${formatCount(profile.followingCount)}</strong> Following</button>
            <button type="button" class="profile-stat-btn" id="stat-connections"><strong>${formatCount(profile.connectionsCount)}</strong> Connections</button>
            <span class="profile-stat-btn"><strong>${formatCount(profile.postsCount)}</strong> Posts</span>
          </div>
        </div>
      </div>
    `;
  };

  container.innerHTML = `
    <div class="page-container">
      ${isBlocked ? `<div class="notice-bar notice-warning"><span>You have blocked this account.</span><button type="button" class="btn btn-secondary btn-sm" id="prof-unblock-top">Unblock</button></div>` : ""}
      <div id="prof-header">${drawHeader()}</div>
      ${!canSeePrivate ? `
        <div class="empty-state">
          <span class="empty-icon">${icon("lock")}</span>
          <h3>This profile is private</h3>
          <p>Follow or connect with @${esc(profile.username)} to see their posts, portfolio, and full profile details.</p>
        </div>
      ` : `
        <div class="tabs-bar" role="tablist">
          <button type="button" class="tab-btn active" data-tab="posts">Posts</button>
          <button type="button" class="tab-btn" data-tab="videos">Videos</button>
          <button type="button" class="tab-btn" data-tab="portfolio">Portfolio</button>
          <button type="button" class="tab-btn" data-tab="collaborations">Collaborations</button>
          <button type="button" class="tab-btn" data-tab="about">About</button>
        </div>
        <div id="prof-tab-body"><div class="loading-row">Loading...</div></div>
      `}
    </div>
  `;

  const bindHeader = () => {
    container.querySelector("#prof-unblock-top")?.addEventListener("click", async () => {
      await deleteDoc(doc(db, "blocks", `${state.user.uid}_${targetUid}`));
      state.blockedIds.delete(targetUid);
      toast("Account unblocked.", "info");
      renderProfile(container, targetUid);
    });

    container.querySelector("#prof-edit-btn")?.addEventListener("click", () => {
      openEditProfileModal(profile, () => renderProfile(container, targetUid));
    });

    container.querySelector("#prof-follow-btn")?.addEventListener("click", async () => {
      await toggleFollow(targetUid);
      renderProfile(container, targetUid);
    });

    container.querySelector("#prof-conn-btn")?.addEventListener("click", async () => {
      if (connState.status === "none") await sendConnectionRequest(targetUid);
      else if (connState.status === "sent") await cancelConnectionRequest(targetUid);
      else if (connState.status === "connected") {
        const ok = await confirmDialog({ title: "Remove connection", message: `Remove ${profile.displayName} from your connections?`, confirmLabel: "Remove", danger: true });
        if (ok) await removeConnection(targetUid);
      }
      renderProfile(container, targetUid);
    });

    container.querySelector("#prof-accept-btn")?.addEventListener("click", async () => {
      await acceptConnectionRequest(targetUid);
      renderProfile(container, targetUid);
    });

    container.querySelector("#prof-decline-btn")?.addEventListener("click", async () => {
      await declineConnectionRequest(targetUid);
      renderProfile(container, targetUid);
    });

    container.querySelector("#prof-msg-btn")?.addEventListener("click", () => {
      navigate(`chats?dm=${encodeURIComponent(targetUid)}`);
    });

    container.querySelector("#prof-more-btn")?.addEventListener("click", () => {
      openModal({
        title: profile.displayName,
        size: "sm",
        body: `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-secondary btn-block" id="act-save-prof">${icon("bookmark", "icon-sm")} Save profile</button>
            <button type="button" class="btn btn-secondary btn-block" id="act-block-prof">${isBlocked ? "Unblock user" : "Block user"}</button>
            <button type="button" class="btn btn-outline-danger btn-block" id="act-report-prof">${icon("flag", "icon-sm")} Report account</button>
          </div>
        `,
        onMount: (el, close) => {
          el.querySelector("#act-save-prof").addEventListener("click", async () => {
            await setDoc(doc(db, "savedPosts", `${state.user.uid}_profile_${targetUid}`), {
              userId: state.user.uid,
              itemType: "profile",
              itemId: targetUid,
              title: profile.displayName,
              subtitle: `@${profile.username}`,
              createdAt: serverTimestamp()
            });
            toast("Profile saved.", "success");
            close();
          });
          el.querySelector("#act-block-prof").addEventListener("click", async () => {
            if (isBlocked) {
              await deleteDoc(doc(db, "blocks", `${state.user.uid}_${targetUid}`));
              state.blockedIds.delete(targetUid);
              toast("User unblocked.", "info");
            } else {
              await setDoc(doc(db, "blocks", `${state.user.uid}_${targetUid}`), {
                blockerId: state.user.uid,
                blockedId: targetUid,
                createdAt: serverTimestamp()
              });
              state.blockedIds.add(targetUid);
              toast("User blocked.", "info");
            }
            close();
            renderProfile(container, targetUid);
          });
          el.querySelector("#act-report-prof").addEventListener("click", () => {
            close();
            openReportModal("user", targetUid, `@${profile.username}`);
          });
        }
      });
    });

    container.querySelector("#stat-followers")?.addEventListener("click", () => openRelationModal(targetUid, "followers"));
    container.querySelector("#stat-following")?.addEventListener("click", () => openRelationModal(targetUid, "following"));
    container.querySelector("#stat-connections")?.addEventListener("click", () => openRelationModal(targetUid, "connections"));
  };

  bindHeader();
  if (!canSeePrivate) return;

  const tabBody = container.querySelector("#prof-tab-body");

  const loadTab = async () => {
    tabBody.innerHTML = `<div class="loading-row">Loading...</div>`;
    try {
      if (activeTab === "posts" || activeTab === "videos") {
        const constraints = [
          where("authorId", "==", targetUid),
          orderBy("createdAt", "desc"),
          limit(25)
        ];
        if (activeTab === "videos") constraints.unshift(where("type", "==", "video"));
        const snap = await getDocs(query(collection(db, "posts"), ...constraints));
        const posts = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((p) => isMe || p.visibility === "public" || (p.visibility === "followers" && isFollowing) || (p.visibility === "connections" && connState.status === "connected"));

        const ytVideos = activeTab === "videos" && verifiedYT ? await getSyncedYouTubeVideos(targetUid, 12) : [];

        if (!posts.length && !ytVideos.length) {
          tabBody.innerHTML = `
            <div class="empty-state">
              <span class="empty-icon">${icon(activeTab === "videos" ? "video" : "edit")}</span>
              <h3>No ${activeTab} yet</h3>
              <p>${isMe ? (activeTab === "videos" ? "Upload a video or verify your real YouTube channel in Settings to pull in your videos automatically." : "Share your first post to introduce yourself to the community.") : "This creator has not shared anything here yet."}</p>
              ${isMe && activeTab === "videos" ? `<button type="button" class="btn btn-accent btn-sm" onclick="location.hash='#settings/social'">Verify YouTube channel</button>` : ""}
            </div>
          `;
          return;
        }

        let ytSectionHtml = "";
        if (activeTab === "videos" && ytVideos.length) {
          ytSectionHtml = `
            <div class="card" style="margin-bottom:14px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                  ${verifiedYT.thumbnailUrl ? `<img src="${esc(safeUrl(verifiedYT.thumbnailUrl))}" alt="" class="yt-channel-avatar" style="width:36px;height:36px;" referrerpolicy="no-referrer" />` : ""}
                  <div style="min-width:0;">
                    <div style="font-weight:700;font-size:14.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <a href="${esc(safeUrl(verifiedYT.url))}" target="_blank" rel="noopener noreferrer">${esc(verifiedYT.title || verifiedYT.username)}</a>
                      <span class="verified-chip" style="font-size:10.5px;padding:1px 7px;">${icon("check", "icon-sm")} Verified</span>
                    </div>
                    <div class="meta-line">
                      ${verifiedYT.subscriberCount !== null && verifiedYT.subscriberCount !== undefined ? `<span>${formatCount(verifiedYT.subscriberCount)} subscribers</span><span class="meta-sep">·</span>` : ""}
                      <span>${ytVideos.length} synced videos</span>
                    </div>
                  </div>
                </div>
                ${isMe ? `<button type="button" class="btn btn-secondary btn-sm" id="prof-yt-sync">${icon("repost", "icon-sm")} Sync</button>` : ""}
              </div>
              <div class="yt-video-grid">
                ${ytVideos.map((v) => renderYouTubeVideoCard(v, { showImport: isMe })).join("")}
              </div>
            </div>
          `;
        }

        tabBody.innerHTML = ytSectionHtml + posts.map((p) => renderPostCard(p, profile)).join("");

        if (ytVideos.length) {
          const vMap = new Map(ytVideos.map((v) => [v.videoId, v]));
          tabBody.querySelectorAll("[data-yt-play]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const v = vMap.get(btn.dataset.ytPlay);
              if (v) openYouTubePlayerModal(v);
            });
          });
          tabBody.querySelectorAll("[data-yt-import]").forEach((btn) => {
            btn.addEventListener("click", async () => {
              const v = vMap.get(btn.dataset.ytImport);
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
          tabBody.querySelector("#prof-yt-sync")?.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.textContent = "Syncing...";
            const res = await syncYouTubeChannelVideos(verifiedYT);
            if (res.ok) {
              toast(`Synced ${res.videos.length} videos from YouTube.`, "success");
              loadTab();
            } else {
              toast(res.error, "error");
              btn.disabled = false;
              btn.textContent = "Sync";
            }
          });
        }

        // Attach interactive listeners using feed helper via custom event
        tabBody.querySelectorAll("[data-post-id]").forEach((card) => {
          card.addEventListener("post-deleted", () => card.remove());
        });
        const { bindPostCardActions } = await import("./feed.js");
        bindPostCardActions(tabBody, () => loadTab());
      } else if (activeTab === "portfolio") {
        const snap = await getDocs(query(collection(db, "users", targetUid, "portfolio"), orderBy("createdAt", "desc")));
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        tabBody.innerHTML = `
          ${isMe ? `<div style="display:flex;justify-content:flex-end;margin-bottom:12px;"><button type="button" class="btn btn-primary btn-sm" id="add-portfolio-btn">${icon("plus", "icon-sm")} Add portfolio item</button></div>` : ""}
          ${items.length ? `
            <div class="portfolio-grid">
              ${items.map((it) => `
                <article class="portfolio-card">
                  ${it.imageUrl ? `<img src="${esc(optimizeImageUrl(it.imageUrl, 600))}" alt="${esc(it.title)}" referrerpolicy="no-referrer" />` : `<div class="cover-placeholder" style="margin:0;border-radius:0;">${esc(it.category || "Work")}</div>`}
                  <div class="portfolio-card-body">
                    <h4>${esc(it.title)}</h4>
                    ${it.description ? `<p class="form-hint" style="margin:4px 0 8px;">${esc(it.description)}</p>` : ""}
                    <div class="meta-line">
                      ${it.link && safeUrl(it.link) ? `<a class="rich-link" href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener noreferrer">View work</a>` : ""}
                      ${isMe ? `<button type="button" class="inline-link" style="color:var(--danger);margin-left:auto;" data-del-port="${esc(it.id)}" data-pub-id="${esc(it.publicId || "")}">Remove</button>` : ""}
                    </div>
                  </div>
                </article>
              `).join("")}
            </div>
          ` : `
            <div class="empty-state">
              <span class="empty-icon">${icon("image")}</span>
              <h3>No portfolio items yet</h3>
              <p>${isMe ? "Highlight your best videos, designs, writing, or projects to attract collaborators." : "No portfolio items have been added yet."}</p>
            </div>
          `}
        `;
        tabBody.querySelector("#add-portfolio-btn")?.addEventListener("click", () => openAddPortfolioModal(loadTab));
        tabBody.querySelectorAll("[data-del-port]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const ok = await confirmDialog({ title: "Remove portfolio item", message: "Remove this work from your portfolio?", confirmLabel: "Remove", danger: true });
            if (!ok) return;
            await deleteDoc(doc(db, "users", state.user.uid, "portfolio", btn.dataset.delPort));
            if (btn.dataset.pubId) toast(getDeletionGuidance(btn.dataset.pubId).message, "info", 4500);
            loadTab();
          });
        });
      } else if (activeTab === "collaborations") {
        const snap = await getDocs(query(collection(db, "opportunities"), where("ownerId", "==", targetUid), orderBy("createdAt", "desc"), limit(20)));
        const opps = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!opps.length) {
          tabBody.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("briefcase")}</span><h3>No collaboration opportunities</h3><p>${isMe ? "Post an opportunity to find editors, hosts, designers, or creative partners." : "No open opportunities posted by this creator."}</p>${isMe ? `<button type="button" class="btn btn-primary btn-sm" onclick="location.hash='#collaborations'">Go to collaborations</button>` : ""}</div>`;
          return;
        }
        tabBody.innerHTML = opps.map((o) => `
          <div class="card">
            <h3 style="margin:0 0 6px;font-size:16px;"><a href="#opportunity/${esc(o.id)}">${esc(o.title)}</a></h3>
            <div class="meta-line">
              <span>${esc(o.category)}</span><span class="meta-sep">·</span>
              <span>${esc(o.paymentType)}</span><span class="meta-sep">·</span>
              <span>${esc(o.status)}</span>
            </div>
            <p style="font-size:14px;color:var(--text-secondary);margin:8px 0 0;">${esc((o.description || "").slice(0, 180))}</p>
          </div>
        `).join("");
      } else if (activeTab === "about") {
        const showSocials = isMe || profile.showSocials !== false;
        tabBody.innerHTML = `
          <div class="card">
            <h3 style="margin:0 0 12px;font-size:16px;">About</h3>
            <div class="form-group">
              <div class="form-label">Interests</div>
              <div>${(profile.interests || []).length ? esc(profile.interests.join(" · ")) : `<span class="form-hint">Not listed yet</span>`}</div>
            </div>
            <div class="form-group">
              <div class="form-label">Skills</div>
              <div>${(profile.skills || []).length ? esc(profile.skills.join(" · ")) : `<span class="form-hint">Not listed yet</span>`}</div>
            </div>
            <div class="form-group">
              <div class="form-label">Creative roles</div>
              <div>${(profile.roles || []).length ? esc(profile.roles.join(" · ")) : `<span class="form-hint">Not listed yet</span>`}</div>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <div class="form-label">Collaboration availability</div>
              <div>${profile.openToCollab ? "Open to collaboration" : "Not currently accepting collaborations"}</div>
            </div>
          </div>

          ${showSocials ? `
            <div class="card">
              <h3 style="margin:0 0 12px;font-size:16px;">Social accounts</h3>
              ${socials.length ? socials.map((s) => `
                <div class="mini-user-row">
                  ${s.platform === "youtube" && s.thumbnailUrl ? `<img src="${esc(safeUrl(s.thumbnailUrl))}" alt="${esc(s.title || s.username)}" class="yt-channel-avatar" style="width:40px;height:40px;" referrerpolicy="no-referrer" />` : ""}
                  <div class="mini-user-info">
                    <div class="mini-user-name">${esc(SOCIAL_PLATFORMS.find((p) => p.id === s.platform)?.label || s.platform)} — ${esc(s.title || s.username)}</div>
                    <div class="meta-line">
                      <span class="${s.verified ? "meta-success" : ""}">${s.verified ? "Verified via Google OAuth" : s.status === "connected" ? "Connected" : "Linked (unverified)"}</span>
                      ${s.platform === "youtube" && s.subscriberCount !== null && s.subscriberCount !== undefined ? `<span class="meta-sep">·</span><span>${formatCount(s.subscriberCount)} subscribers</span>` : ""}
                      ${s.platform === "youtube" && s.videoCount ? `<span class="meta-sep">·</span><span>${formatCount(s.videoCount)} videos</span>` : ""}
                      ${safeUrl(s.url) ? `<span class="meta-sep">·</span><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer" class="rich-link">Open channel</a>` : ""}
                    </div>
                  </div>
                </div>
              `).join("") : `<p class="form-hint" style="margin:0;">No social accounts linked yet.${isMe ? ` <button type="button" class="inline-link" onclick="location.hash='#settings/social'">Verify YouTube in Settings</button>` : ""}</p>`}
            </div>
          ` : ""}
        `;
      }
    } catch (err) {
      tabBody.innerHTML = `<div class="notice-bar notice-danger"><span>Could not load ${esc(activeTab)}: ${esc(err.message)}</span></div>`;
    }
  };

  container.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.dataset.tab;
      loadTab();
    });
  });

  loadTab();
}

async function openRelationModal(targetUid, type) {
  const title = type === "followers" ? "Followers" : type === "following" ? "Following" : "Connections";
  openModal({
    title,
    size: "sm",
    body: `<div id="rel-list"><div class="loading-row">Loading...</div></div>`,
    onMount: async (el, close) => {
      const list = el.querySelector("#rel-list");
      try {
        let uids = [];
        if (type === "followers") {
          const snap = await getDocs(query(collection(db, "follows"), where("targetId", "==", targetUid), limit(50)));
          uids = snap.docs.map((d) => d.data().followerId);
        } else if (type === "following") {
          const snap = await getDocs(query(collection(db, "follows"), where("followerId", "==", targetUid), limit(50)));
          uids = snap.docs.map((d) => d.data().targetId);
        } else {
          const snap = await getDocs(query(collection(db, "connections"), where("users", "array-contains", targetUid), limit(50)));
          uids = snap.docs.map((d) => d.data().users.find((u) => u !== targetUid)).filter(Boolean);
        }
        if (!uids.length) {
          list.innerHTML = `<p class="form-hint" style="text-align:center;padding:20px 0;">No ${title.toLowerCase()} yet.</p>`;
          return;
        }
        const profiles = (await Promise.all(uids.map((id) => getUserProfile(id)))).filter(Boolean);
        list.innerHTML = profiles.map((p) => `
          <a href="#profile/${esc(p.uid)}" class="mini-user-row" data-go-prof>
            ${renderAvatar(p, "avatar-sm")}
            <div class="mini-user-info">
              <div class="mini-user-name">${esc(p.displayName)}</div>
              <div class="meta-line">@${esc(p.username)}</div>
            </div>
          </a>
        `).join("");
        list.querySelectorAll("[data-go-prof]").forEach((a) => a.addEventListener("click", close));
      } catch (err) {
        list.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
      }
    }
  });
}

function openAddPortfolioModal(onDone) {
  let uploaded = null;
  openModal({
    title: "Add portfolio item",
    size: "md",
    body: `
      <form id="port-form">
        <div class="form-group">
          <label class="form-label" for="port-title">Title *</label>
          <input class="input" id="port-title" required maxlength="100" placeholder="Project or work title" />
        </div>
        <div class="form-group">
          <label class="form-label" for="port-cat">Category</label>
          <input class="input" id="port-cat" maxlength="50" placeholder="e.g. Video editing, Branding, Podcast" />
        </div>
        <div class="form-group">
          <label class="form-label" for="port-desc">Description</label>
          <textarea class="textarea" id="port-desc" maxlength="500" placeholder="What was your role and outcome?"></textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="port-link">External link</label>
          <input class="input" type="url" id="port-link" placeholder="https://..." />
        </div>
        <div class="form-group">
          <label class="form-label" for="port-file">Preview image (Cloudinary)</label>
          <input class="input" type="file" id="port-file" accept="image/*" />
          <div id="port-prog"></div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="port-save">Save item</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      const saveBtn = el.querySelector("#port-save");
      el.querySelector("#port-file").addEventListener("change", async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        saveBtn.disabled = true;
        const p = el.querySelector("#port-prog");
        p.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading...</span></div>`;
        try {
          uploaded = await uploadToCloudinary(f, {
            folder: `collab/portfolio/${state.user.uid}`,
            allowedKinds: ["image"],
            onProgress: (pct) => {
              p.querySelector(".progress-fill").style.width = `${pct}%`;
              p.querySelector(".progress-label").textContent = `Uploading ${pct}%`;
            }
          });
          p.innerHTML = `<span class="form-hint" style="color:var(--success);">Image uploaded</span>`;
        } catch (err) {
          p.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
        } finally {
          saveBtn.disabled = false;
        }
      });

      saveBtn.addEventListener("click", async () => {
        const title = el.querySelector("#port-title").value.trim();
        if (!title) return toast("Please enter a title.", "error");
        try {
          await addDoc(collection(db, "users", state.user.uid, "portfolio"), {
            title,
            category: el.querySelector("#port-cat").value.trim(),
            description: el.querySelector("#port-desc").value.trim(),
            link: safeUrl(el.querySelector("#port-link").value.trim()),
            imageUrl: uploaded?.url || "",
            publicId: uploaded?.publicId || "",
            createdAt: serverTimestamp()
          });
          toast("Portfolio item added.", "success");
          close();
          if (typeof onDone === "function") onDone();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    }
  });
}

export function openEditProfileModal(profile, onSaved) {
  let photoURL = profile.photoURL || "";
  let coverURL = profile.coverURL || "";
  const interests = new Set(profile.interests || []);
  const roles = new Set(profile.roles || []);
  const skills = new Set(profile.skills || []);

  openModal({
    title: "Edit profile",
    size: "lg",
    body: `
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Profile picture</label>
          <input class="input" type="file" id="ep-avatar" accept="image/*" />
          <div id="ep-avatar-prog"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Cover image</label>
          <input class="input" type="file" id="ep-cover" accept="image/*" />
          <div id="ep-cover-prog"></div>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="ep-name">Display name *</label>
          <input class="input" id="ep-name" value="${esc(profile.displayName)}" maxlength="80" />
        </div>
        <div class="form-group">
          <label class="form-label" for="ep-website">Website</label>
          <input class="input" id="ep-website" type="url" value="${esc(profile.website || "")}" placeholder="https://..." />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="ep-country">Country</label>
          <select class="select" id="ep-country">
            <option value="">Select country</option>
            ${COUNTRIES.map((c) => `<option value="${esc(c)}" ${profile.country === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="ep-city">City</label>
          <input class="input" id="ep-city" value="${esc(profile.city || "")}" maxlength="80" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="ep-bio">Bio</label>
        <textarea class="textarea" id="ep-bio" maxlength="320">${esc(profile.bio || "")}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label">Creative roles</label>
        <div class="choice-grid" data-k="roles">
          ${CREATIVE_ROLES.map((r) => `<button type="button" class="choice-btn ${roles.has(r) ? "active" : ""}" data-v="${esc(r)}">${esc(r)}</button>`).join("")}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Skills</label>
        <div class="choice-grid" data-k="skills">
          ${SKILLS.slice(0, 18).map((s) => `<button type="button" class="choice-btn ${skills.has(s) ? "active" : ""}" data-v="${esc(s)}">${esc(s)}</button>`).join("")}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Interests</label>
        <div class="choice-grid" data-k="interests">
          ${INTERESTS.slice(0, 16).map((i) => `<button type="button" class="choice-btn ${interests.has(i) ? "active" : ""}" data-v="${esc(i)}">${esc(i)}</button>`).join("")}
        </div>
      </div>
      <label class="check-row">
        <span><strong>Open to collaboration</strong></span>
        <input type="checkbox" id="ep-collab" ${profile.openToCollab ? "checked" : ""} />
      </label>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="ep-save">Save changes</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      const saveBtn = el.querySelector("#ep-save");
      const mapSets = { roles, skills, interests };
      el.querySelectorAll(".choice-grid").forEach((g) => {
        const s = mapSets[g.dataset.k];
        g.querySelectorAll(".choice-btn").forEach((b) => {
          b.addEventListener("click", () => {
            const v = b.dataset.v;
            if (s.has(v)) { s.delete(v); b.classList.remove("active"); }
            else { s.add(v); b.classList.add("active"); }
          });
        });
      });

      const handleImg = (inputId, progId, setter) => {
        el.querySelector(inputId).addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          saveBtn.disabled = true;
          const p = el.querySelector(progId);
          p.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading...</span></div>`;
          try {
            const res = await uploadToCloudinary(f, {
              folder: `collab/profiles/${state.user.uid}`,
              allowedKinds: ["image"],
              onProgress: (pct) => {
                p.querySelector(".progress-fill").style.width = `${pct}%`;
                p.querySelector(".progress-label").textContent = `Uploading ${pct}%`;
              }
            });
            setter(res.url);
            p.innerHTML = `<span class="form-hint" style="color:var(--success);">Uploaded</span>`;
          } catch (err) {
            p.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
          } finally {
            saveBtn.disabled = false;
          }
        });
      };
      handleImg("#ep-avatar", "#ep-avatar-prog", (u) => { photoURL = u; });
      handleImg("#ep-cover", "#ep-cover-prog", (u) => { coverURL = u; });

      saveBtn.addEventListener("click", async () => {
        const displayName = el.querySelector("#ep-name").value.trim();
        if (displayName.length < 2) return toast("Display name is required.", "error");
        saveBtn.disabled = true;
        try {
          const updates = {
            displayName,
            website: safeUrl(el.querySelector("#ep-website").value.trim()),
            country: el.querySelector("#ep-country").value,
            city: el.querySelector("#ep-city").value.trim(),
            bio: el.querySelector("#ep-bio").value.trim(),
            photoURL,
            coverURL,
            roles: Array.from(roles),
            skills: Array.from(skills),
            interests: Array.from(interests),
            openToCollab: el.querySelector("#ep-collab").checked,
            searchTokens: buildSearchTokens(
              displayName, profile.username, el.querySelector("#ep-country").value,
              el.querySelector("#ep-city").value.trim(), Array.from(roles), Array.from(skills), Array.from(interests)
            ),
            updatedAt: serverTimestamp()
          };
          await updateDoc(doc(db, "users", state.user.uid), updates);
          invalidateUserCache(state.user.uid);
          state.profile = { ...state.profile, ...updates };
          toast("Profile updated.", "success");
          close();
          if (typeof onSaved === "function") onSaved();
        } catch (err) {
          toast(err.message, "error");
          saveBtn.disabled = false;
        }
      });
    }
  });
}
