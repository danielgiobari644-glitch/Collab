// Collab — Creator Communities, Roles, Moderation, Posts & Announcements
import {
  db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, increment, serverTimestamp, getUserProfile
} from "./firebase.js";
import { uploadToCloudinary, optimizeImageUrl } from "./cloudinary.js";
import {
  esc, formatRichText, formatCount, timeAgo, renderAvatar, icon,
  toast, openModal, confirmDialog, navigate, COMMUNITY_CATEGORIES
} from "./utils.js";
import { createNotification } from "./notifications.js";

export function openCreateCommunityModal(onCreated = null) {
  let coverUrl = "";
  let avatarUrl = "";

  openModal({
    title: "Create community",
    size: "md",
    body: `
      <div class="form-group">
        <label class="form-label" for="cm-name">Community name *</label>
        <input class="input" id="cm-name" maxlength="80" required placeholder="e.g. Indie Filmmakers Collective" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="cm-cat">Category</label>
          <select class="select" id="cm-cat">${COMMUNITY_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="cm-type">Privacy</label>
          <select class="select" id="cm-type">
            <option value="public">Public (discoverable, anyone joins)</option>
            <option value="private">Private (approval required)</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="cm-desc">Description</label>
        <textarea class="textarea" id="cm-desc" rows="3" maxlength="800" placeholder="What is this community about?"></textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Community icon</label>
          <input class="input" type="file" id="cm-avatar" accept="image/*" />
        </div>
        <div class="form-group">
          <label class="form-label">Cover image</label>
          <input class="input" type="file" id="cm-cover" accept="image/*" />
        </div>
      </div>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-accent" id="cm-save">Create community</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      const saveBtn = el.querySelector("#cm-save");
      const bindImg = (id, cb) => {
        el.querySelector(id).addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          saveBtn.disabled = true;
          try {
            const r = await uploadToCloudinary(f, { folder: "collab/communities", allowedKinds: ["image"] });
            cb(r.url);
            toast("Image uploaded.", "success");
          } catch (err) {
            toast(err.message, "error");
          } finally {
            saveBtn.disabled = false;
          }
        });
      };
      bindImg("#cm-avatar", (u) => { avatarUrl = u; });
      bindImg("#cm-cover", (u) => { coverUrl = u; });

      saveBtn.addEventListener("click", async () => {
        const name = el.querySelector("#cm-name").value.trim();
        if (name.length < 2) return toast("Enter a community name.", "error");
        saveBtn.disabled = true;
        try {
          const ref = await addDoc(collection(db, "communities"), {
            name,
            category: el.querySelector("#cm-cat").value,
            type: el.querySelector("#cm-type").value,
            description: el.querySelector("#cm-desc").value.trim(),
            avatarUrl,
            coverUrl,
            ownerId: state.user.uid,
            membersCount: 1,
            postsCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          await setDoc(doc(db, "communityMembers", `${ref.id}_${state.user.uid}`), {
            communityId: ref.id,
            userId: state.user.uid,
            role: "owner",
            joinedAt: serverTimestamp()
          });
          toast("Community created!", "success");
          close();
          if (onCreated) onCreated(ref.id);
          else navigate(`community/${ref.id}`);
        } catch (err) {
          toast(err.message, "error");
          saveBtn.disabled = false;
        }
      });
    }
  });
}

export async function renderCommunities(container) {
  let tab = "discover"; // discover | joined

  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Communities</h1>
          <p class="page-subtitle">Join creator spaces around niches, skills, and shared projects.</p>
        </div>
        <button type="button" class="btn btn-accent btn-sm" id="comm-new-btn">${icon("plus", "icon-sm")} Create community</button>
      </div>
      <div class="tabs-bar">
        <button type="button" class="tab-btn active" data-cmtab="discover">Discover public</button>
        <button type="button" class="tab-btn" data-cmtab="joined">Joined</button>
      </div>
      <div id="comm-grid"><div class="loading-row">Loading communities...</div></div>
    </div>
  `;

  container.querySelector("#comm-new-btn").addEventListener("click", () => openCreateCommunityModal());
  const grid = container.querySelector("#comm-grid");

  const load = async () => {
    grid.innerHTML = `<div class="loading-row">Loading...</div>`;
    try {
      let list = [];
      if (tab === "discover") {
        const snap = await getDocs(query(collection(db, "communities"), where("type", "==", "public"), orderBy("membersCount", "desc"), limit(40)));
        list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } else {
        const memSnap = await getDocs(query(collection(db, "communityMembers"), where("userId", "==", state.user.uid), limit(50)));
        const ids = memSnap.docs.filter((d) => d.data().role !== "pending").map((d) => d.data().communityId);
        const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, "communities", id))));
        list = snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...s.data() }));
      }

      if (!list.length) {
        grid.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("users")}</span><h3>${tab === "joined" ? "You haven't joined any communities yet" : "No public communities yet"}</h3><p>Start a community to connect creators around a topic you care about.</p><button class="btn btn-primary" id="emp-cm-btn">Create community</button></div>`;
        grid.querySelector("#emp-cm-btn")?.addEventListener("click", () => openCreateCommunityModal());
        return;
      }

      grid.innerHTML = `<div class="card-grid">${list.map((c) => `
        <article class="creator-card">
          ${c.coverUrl ? `<img class="cover-thumb" src="${esc(optimizeImageUrl(c.coverUrl, 600))}" alt="${esc(c.name)}" />` : `<div class="cover-placeholder">${esc(c.category || "Community")}</div>`}
          <div class="creator-card-name"><a href="#community/${esc(c.id)}">${esc(c.name)}</a></div>
          <div class="meta-line"><span>${esc(c.category)}</span><span class="meta-sep">·</span><span>${esc(c.type)}</span><span class="meta-sep">·</span><span>${formatCount(c.membersCount || 1)} members</span></div>
          <p class="creator-card-bio">${esc(c.description || "")}</p>
          <a href="#community/${esc(c.id)}" class="btn btn-secondary btn-sm">Open community</a>
        </article>
      `).join("")}</div>`;
    } catch (err) {
      grid.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
    }
  };

  container.querySelectorAll("[data-cmtab]").forEach((b) => {
    b.addEventListener("click", () => {
      container.querySelectorAll("[data-cmtab]").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      tab = b.dataset.cmtab;
      load();
    });
  });

  load();
}

export async function renderCommunityDetail(container, communityId) {
  container.innerHTML = `<div class="page-container"><div class="loading-row">Loading community...</div></div>`;
  try {
    const snap = await getDoc(doc(db, "communities", communityId));
    if (!snap.exists()) {
      container.innerHTML = `<div class="page-container"><div class="empty-state"><h3>Community not found</h3><button class="btn btn-primary" onclick="location.hash='#communities'">Back to Communities</button></div></div>`;
      return;
    }
    const comm = { id: snap.id, ...snap.data() };
    const myMemSnap = await getDoc(doc(db, "communityMembers", `${communityId}_${state.user.uid}`));
    const myRole = myMemSnap.exists() ? myMemSnap.data().role : null;
    const isActiveMember = myRole && myRole !== "pending";
    const isStaff = ["owner", "admin", "moderator"].includes(myRole);
    const isAdmin = ["owner", "admin"].includes(myRole);

    let tab = "discussions";

    container.innerHTML = `
      <div class="page-container">
        <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#communities'" style="margin-bottom:10px;">${icon("back", "icon-sm")} All communities</button>
        <div class="card" style="margin-bottom:16px;">
          ${comm.coverUrl ? `<img class="cover-thumb" style="height:170px;" src="${esc(optimizeImageUrl(comm.coverUrl, 1200))}" alt="${esc(comm.name)}" />` : ""}
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:12px;">
              ${renderAvatar({ displayName: comm.name, photoURL: comm.avatarUrl }, "avatar-lg")}
              <div>
                <h1 class="page-title" style="font-size:22px;">${esc(comm.name)}</h1>
                <div class="meta-line"><span>${esc(comm.category)}</span><span class="meta-sep">·</span><span>${esc(comm.type)}</span><span class="meta-sep">·</span><span>${formatCount(comm.membersCount || 1)} members</span></div>
              </div>
            </div>
            <div>
              ${isActiveMember && myRole !== "owner" ? `<button type="button" class="btn btn-secondary btn-sm" id="comm-leave">Leave</button>` : ""}
              ${myRole === "pending" ? `<button type="button" class="btn btn-secondary btn-sm" disabled>Request pending</button>` : ""}
              ${!myRole ? `<button type="button" class="btn btn-accent btn-sm" id="comm-join">${comm.type === "private" ? "Request to join" : "Join community"}</button>` : ""}
            </div>
          </div>
          ${comm.description ? `<p style="font-size:14px;color:var(--text-secondary);margin:12px 0 0;">${esc(comm.description)}</p>` : ""}
        </div>

        ${comm.type === "private" && !isActiveMember ? `
          <div class="empty-state"><span class="empty-icon">${icon("lock")}</span><h3>Private community</h3><p>Join approval from an administrator is required to view discussions and announcements.</p></div>
        ` : `
          <div class="tabs-bar">
            <button type="button" class="tab-btn active" data-cdtab="discussions">Discussions</button>
            <button type="button" class="tab-btn" data-cdtab="announcements">Announcements</button>
            <button type="button" class="tab-btn" data-cdtab="members">Members</button>
            ${isStaff ? `<button type="button" class="tab-btn" data-cdtab="requests">Requests</button>` : ""}
          </div>
          <div id="comm-body"></div>
        `}
      </div>
    `;

    container.querySelector("#comm-join")?.addEventListener("click", async () => {
      const nextRole = comm.type === "private" ? "pending" : "member";
      await setDoc(doc(db, "communityMembers", `${communityId}_${state.user.uid}`), {
        communityId,
        userId: state.user.uid,
        role: nextRole,
        joinedAt: serverTimestamp()
      });
      if (nextRole === "member") {
        await updateDoc(doc(db, "communities", communityId), { membersCount: increment(1), updatedAt: serverTimestamp() });
        toast("Joined community!", "success");
      } else {
        toast("Join request sent for approval.", "info");
      }
      renderCommunityDetail(container, communityId);
    });

    container.querySelector("#comm-leave")?.addEventListener("click", async () => {
      const ok = await confirmDialog({ title: "Leave community", message: `Leave ${comm.name}?`, confirmLabel: "Leave", danger: true });
      if (!ok) return;
      await deleteDoc(doc(db, "communityMembers", `${communityId}_${state.user.uid}`));
      await updateDoc(doc(db, "communities", communityId), { membersCount: increment(-1), updatedAt: serverTimestamp() });
      toast("Left community.", "info");
      renderCommunityDetail(container, communityId);
    });

    if (comm.type === "private" && !isActiveMember) return;
    const bodyEl = container.querySelector("#comm-body");

    const loadTab = async () => {
      bodyEl.innerHTML = `<div class="loading-row">Loading...</div>`;
      if (tab === "discussions" || tab === "announcements") {
        const snap = await getDocs(query(collection(db, "communityPosts"), where("communityId", "==", communityId), orderBy("createdAt", "desc"), limit(40)));
        const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const posts = tab === "announcements" ? all.filter((p) => p.isAnnouncement) : all.filter((p) => !p.isAnnouncement);

        const canPost = isActiveMember && (tab === "discussions" || isStaff);
        bodyEl.innerHTML = `
          ${canPost ? `
            <form class="card" id="cp-form" style="margin-bottom:14px;">
              <textarea class="textarea" id="cp-text" rows="2" required placeholder="${tab === "announcements" ? "Write an announcement for all members..." : "Start a discussion..."}"></textarea>
              <div style="text-align:right;margin-top:8px;"><button type="submit" class="btn btn-primary btn-sm">Post</button></div>
            </form>
          ` : ""}
          ${posts.length ? posts.map((p) => `
            <div class="card">
              <div class="post-head">
                <a href="#profile/${esc(p.authorId)}" class="post-author-link">
                  ${renderAvatar({ displayName: p.authorName, photoURL: p.authorPhoto }, "avatar-sm")}
                  <div>
                    <div class="post-author-name">${esc(p.authorName || "Member")}</div>
                    <div class="meta-line"><span>${esc(timeAgo(p.createdAt))}</span>${p.isAnnouncement ? `<span class="meta-sep">·</span><span class="meta-pink">Announcement</span>` : ""}</div>
                  </div>
                </a>
                ${isStaff || p.authorId === state.user.uid ? `<button type="button" class="icon-btn" data-del-cp="${esc(p.id)}" aria-label="Delete post">${icon("trash", "icon-sm")}</button>` : ""}
              </div>
              <p class="post-text" style="margin-bottom:0;">${formatRichText(p.text)}</p>
            </div>
          `).join("") : `<div class="empty-state"><h3>No ${tab} yet</h3></div>`}
        `;

        bodyEl.querySelector("#cp-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const text = bodyEl.querySelector("#cp-text").value.trim();
          if (!text) return;
          const p = state.profile || {};
          await addDoc(collection(db, "communityPosts"), {
            communityId,
            authorId: state.user.uid,
            authorName: p.displayName || "Creator",
            authorPhoto: p.photoURL || "",
            text,
            isAnnouncement: tab === "announcements",
            createdAt: serverTimestamp()
          });
          await updateDoc(doc(db, "communities", communityId), { postsCount: increment(1), updatedAt: serverTimestamp() }).catch(() => {});
          loadTab();
        });

        bodyEl.querySelectorAll("[data-del-cp]").forEach((b) => {
          b.addEventListener("click", async () => {
            await deleteDoc(doc(db, "communityPosts", b.dataset.delCp));
            loadTab();
          });
        });
      } else if (tab === "members") {
        const ms = await getDocs(query(collection(db, "communityMembers"), where("communityId", "==", communityId)));
        const list = ms.docs.map((d) => ({ id: d.id, ...d.data() })).filter((m) => m.role !== "pending");
        const profiles = (await Promise.all(list.map((m) => getUserProfile(m.userId)))).filter(Boolean);
        bodyEl.innerHTML = `<div class="card">${list.map((m) => {
          const p = profiles.find((x) => x.uid === m.userId) || { displayName: "Member", username: "" };
          return `
            <div class="mini-user-row">
              ${renderAvatar(p, "avatar-sm")}
              <div class="mini-user-info">
                <div class="mini-user-name">${esc(p.displayName)}</div>
                <div class="meta-line">@${esc(p.username)} · ${esc(m.role)}</div>
              </div>
              ${isAdmin && m.role !== "owner" && m.userId !== state.user.uid ? `
                <select class="select" data-role-for="${esc(m.id)}" style="width:auto;min-height:32px;padding:2px 8px;">
                  ${["member", "moderator", "admin"].map((r) => `<option value="${r}" ${m.role === r ? "selected" : ""}>${r}</option>`).join("")}
                </select>
                <button type="button" class="btn btn-outline-danger btn-sm" data-kick="${esc(m.id)}">Remove</button>
              ` : ""}
            </div>
          `;
        }).join("")}</div>`;

        bodyEl.querySelectorAll("[data-role-for]").forEach((sel) => {
          sel.addEventListener("change", async () => {
            await updateDoc(doc(db, "communityMembers", sel.dataset.roleFor), { role: sel.value });
            toast("Role updated.", "success");
          });
        });
        bodyEl.querySelectorAll("[data-kick]").forEach((b) => {
          b.addEventListener("click", async () => {
            await deleteDoc(doc(db, "communityMembers", b.dataset.kick));
            await updateDoc(doc(db, "communities", communityId), { membersCount: increment(-1) }).catch(() => {});
            loadTab();
          });
        });
      } else if (tab === "requests") {
        const ms = await getDocs(query(collection(db, "communityMembers"), where("communityId", "==", communityId), where("role", "==", "pending")));
        const list = ms.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!list.length) {
          bodyEl.innerHTML = `<div class="empty-state"><h3>No pending requests</h3></div>`;
          return;
        }
        const profiles = (await Promise.all(list.map((m) => getUserProfile(m.userId)))).filter(Boolean);
        bodyEl.innerHTML = `<div class="card">${list.map((m) => {
          const p = profiles.find((x) => x.uid === m.userId) || { displayName: "Creator", username: "" };
          return `
            <div class="mini-user-row">
              ${renderAvatar(p, "avatar-sm")}
              <div class="mini-user-info"><div class="mini-user-name">${esc(p.displayName)}</div><div class="meta-line">@${esc(p.username)}</div></div>
              <button type="button" class="btn btn-primary btn-sm" data-approve="${esc(m.id)}" data-uid="${esc(m.userId)}">Approve</button>
              <button type="button" class="btn btn-outline-danger btn-sm" data-reject="${esc(m.id)}">Decline</button>
            </div>
          `;
        }).join("")}</div>`;
        bodyEl.querySelectorAll("[data-approve]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "communityMembers", b.dataset.approve), { role: "member" });
            await updateDoc(doc(db, "communities", communityId), { membersCount: increment(1) });
            createNotification({ recipientId: b.dataset.uid, type: "community_announcement", text: `approved your request to join "${comm.name}"`, targetUrl: `#community/${communityId}` });
            toast("Member approved.", "success");
            loadTab();
          });
        });
        bodyEl.querySelectorAll("[data-reject]").forEach((b) => {
          b.addEventListener("click", async () => {
            await deleteDoc(doc(db, "communityMembers", b.dataset.reject));
            toast("Request declined.", "info");
            loadTab();
          });
        });
      }
    };

    container.querySelectorAll("[data-cdtab]").forEach((b) => {
      b.addEventListener("click", () => {
        container.querySelectorAll("[data-cdtab]").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        tab = b.dataset.cdtab;
        loadTab();
      });
    });

    loadTab();
  } catch (err) {
    container.innerHTML = `<div class="page-container"><div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div></div>`;
  }
}
