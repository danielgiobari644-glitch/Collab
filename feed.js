// Collab — Home Feed, Post Composer, Drafts, Comments, Interactions & Vertical Video Feed
import {
  db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, startAfter, runTransaction,
  increment, serverTimestamp, getUserProfile, registerRouteListener
} from "./firebase.js";
import {
  uploadToCloudinary, optimizeImageUrl, getVideoStreamUrl, getVideoThumbnailUrl, getDeletionGuidance
} from "./cloudinary.js";
import {
  esc, safeUrl, formatRichText, timeAgo, formatCount, renderAvatar, icon,
  toast, openModal, confirmDialog, navigate, buildSearchTokens, INTERESTS, COLLAB_CATEGORIES
} from "./utils.js";
import { createNotification } from "./notifications.js";
import { openReportModal } from "./profile.js";

const likedCache = new Set();
const repostedCache = new Set();
const savedCache = new Set();

export async function preloadUserPostReactions() {
  if (!state.user) return;
  try {
    const [likesSnap, repSnap, savSnap] = await Promise.all([
      getDocs(query(collection(db, "likes"), where("userId", "==", state.user.uid), limit(200))),
      getDocs(query(collection(db, "reposts"), where("userId", "==", state.user.uid), limit(200))),
      getDocs(query(collection(db, "savedPosts"), where("userId", "==", state.user.uid), limit(200)))
    ]);
    likedCache.clear();
    repostedCache.clear();
    savedCache.clear();
    likesSnap.forEach((d) => likedCache.add(d.data().postId));
    repSnap.forEach((d) => repostedCache.add(d.data().postId));
    savSnap.forEach((d) => {
      if (d.data().itemType === "post" || d.data().itemType === "video") savedCache.add(d.data().itemId);
    });
  } catch {
    // Non-fatal
  }
}

function scoreForYou(post, meProfile) {
  let score = 0;
  const now = Date.now();
  const ts = post.createdAt?.seconds ? post.createdAt.seconds * 1000 : now;
  const hoursOld = Math.max(0.5, (now - ts) / 3600000);

  // Strong recency factor so new creators with zero followers compete fairly
  score += 60 / Math.pow(hoursOld + 1, 0.55);

  // Relationship & interest match
  if (state.followedIds.has(post.authorId)) score += 26;
  if (post.authorId === state.user?.uid) score += 10;

  const myInterests = new Set((meProfile?.interests || []).map((x) => x.toLowerCase()));
  const postTags = (post.tags || []).map((x) => x.toLowerCase());
  const overlap = postTags.filter((t) => myInterests.has(t)).length;
  score += overlap * 18;

  // Content diversity bonus
  if (post.type === "video") score += 8;
  if (post.type === "opportunity") score += 10;

  // Logarithmic engagement boost (avoids giant follower-count dominance)
  const eng = (post.likesCount || 0) + (post.commentsCount || 0) * 2 + (post.repostsCount || 0) * 2;
  score += Math.log2(eng + 1) * 5;

  return score;
}

export function renderPostCard(post, authorOverride = null) {
  const author = authorOverride || {
    uid: post.authorId,
    displayName: post.authorName || "Creator",
    username: post.authorUsername || "creator",
    photoURL: post.authorPhoto || ""
  };
  const isOwner = state.user && post.authorId === state.user.uid;
  const liked = likedCache.has(post.id);
  const reposted = repostedCache.has(post.id);
  const saved = savedCache.has(post.id);
  const media = Array.isArray(post.media) ? post.media : [];
  const images = media.filter((m) => m.kind === "image");
  const videos = media.filter((m) => m.kind === "video");
  const ytVideos = media.filter((m) => m.kind === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(String(m.videoId || "")));

  return `
    <article class="post-card" data-post-id="${esc(post.id)}" data-author-id="${esc(post.authorId)}">
      <div class="post-head">
        <a href="#profile/${esc(post.authorId)}" class="post-author-link">
          ${renderAvatar(author, "avatar-md")}
          <div style="min-width:0;">
            <div class="post-author-name">${esc(author.displayName)}</div>
            <div class="meta-line">
              <span>@${esc(author.username || "creator")}</span>
              <span class="meta-sep">·</span>
              <span>${esc(timeAgo(post.createdAt))}</span>
              ${post.visibility && post.visibility !== "public" ? `<span class="meta-sep">·</span><span>${esc(post.visibility)}</span>` : ""}
              ${post.edited ? `<span class="meta-sep">·</span><span>Edited</span>` : ""}
            </div>
          </div>
        </a>
        <button type="button" class="icon-btn" data-post-menu="${esc(post.id)}" aria-label="Post options">${icon("more")}</button>
      </div>

      ${post.text ? `<p class="post-text">${formatRichText(post.text)}</p>` : ""}

      ${post.type === "opportunity" && post.opportunityTitle ? `
        <div class="post-opp-box">
          <h4>${esc(post.opportunityTitle)}</h4>
          <div class="meta-line" style="margin-bottom:6px;">
            <span>${esc(post.opportunityCategory || "Collaboration")}</span>
            ${post.opportunityPayment ? `<span class="meta-sep">·</span><span class="meta-accent">${esc(post.opportunityPayment)}</span>` : ""}
          </div>
          ${post.opportunityId ? `<a href="#opportunity/${esc(post.opportunityId)}" class="inline-link" style="font-size:13px;">View opportunity</a>` : ""}
        </div>
      ` : ""}

      ${images.length ? `
        <div class="post-media-grid count-${Math.min(images.length, 4)}">
          ${images.map((img) => `
            <img class="post-media-item" src="${esc(optimizeImageUrl(img.url, 960))}" alt="${esc(post.text?.slice(0, 80) || "Post image")}" loading="lazy" referrerpolicy="no-referrer" data-lightbox="${esc(img.url)}" />
          `).join("")}
        </div>
      ` : ""}

      ${videos.length ? `
        <div class="post-video-wrap">
          <video controls playsinline preload="metadata" poster="${esc(videos[0].thumbnailUrl || getVideoThumbnailUrl(videos[0].url))}">
            <source src="${esc(getVideoStreamUrl(videos[0].url))}" />
            Your browser does not support video playback.
          </video>
        </div>
      ` : ""}

      ${ytVideos.length ? `
        <div class="yt-post-facade" data-yt-embed="${esc(ytVideos[0].videoId)}" data-yt-title="${esc(ytVideos[0].title || "YouTube video")}">
          <img src="${esc(safeUrl(ytVideos[0].thumbnailUrl || `https://i.ytimg.com/vi/${ytVideos[0].videoId}/hqdefault.jpg`))}" alt="${esc(ytVideos[0].title || "YouTube video")}" loading="lazy" referrerpolicy="no-referrer" />
          <button type="button" class="yt-facade-play" aria-label="Play YouTube video">${icon("play", "icon-lg")}</button>
          <span class="yt-source-badge">YouTube${ytVideos[0].duration ? ` · ${esc(ytVideos[0].duration)}` : ""}</span>
        </div>
      ` : ""}

      ${(post.tags || []).length ? `
        <div class="meta-line" style="margin-bottom:10px;">
          ${post.tags.slice(0, 5).map((t) => `<a href="#discover?q=${encodeURIComponent(t)}" class="rich-tag">${esc(t)}</a>`).join('<span class="meta-sep">·</span>')}
        </div>
      ` : ""}

      <div class="post-actions">
        <button type="button" class="action-btn ${liked ? "liked" : ""}" data-like="${esc(post.id)}" aria-label="Like post">
          ${icon(liked ? "heart-fill" : "heart", "icon-sm")}
          <span class="like-count">${formatCount(post.likesCount || 0)}</span>
        </button>
        <button type="button" class="action-btn" data-comment="${esc(post.id)}" aria-label="Comments">
          ${icon("comment", "icon-sm")}
          <span class="comment-count">${formatCount(post.commentsCount || 0)}</span>
        </button>
        <button type="button" class="action-btn ${reposted ? "reposted" : ""}" data-repost="${esc(post.id)}" aria-label="Repost">
          ${icon("repost", "icon-sm")}
          <span class="repost-count">${formatCount(post.repostsCount || 0)}</span>
        </button>
        <button type="button" class="action-btn" data-share="${esc(post.id)}" aria-label="Share post">
          ${icon("share", "icon-sm")}
        </button>
        <button type="button" class="action-btn ${saved ? "saved" : ""}" data-bookmark="${esc(post.id)}" data-item-type="${post.type === "video" ? "video" : "post"}" aria-label="Bookmark post">
          ${icon(saved ? "bookmark-fill" : "bookmark", "icon-sm")}
        </button>
      </div>
      ${isOwner ? "" : ""}
    </article>
  `;
}

export async function toggleLike(postId, authorId) {
  const likeRef = doc(db, "likes", `${postId}_${state.user.uid}`);
  const postRef = doc(db, "posts", postId);
  const nowLiked = await runTransaction(db, async (tx) => {
    const s = await tx.get(likeRef);
    if (s.exists()) {
      tx.delete(likeRef);
      tx.update(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
      return false;
    } else {
      tx.set(likeRef, { postId, userId: state.user.uid, createdAt: serverTimestamp() });
      tx.update(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
      return true;
    }
  });
  if (nowLiked) {
    likedCache.add(postId);
    createNotification({
      recipientId: authorId,
      type: "like",
      text: "liked your post",
      targetUrl: `#post/${postId}`,
      dedupeKey: `like_${postId}_${state.user.uid}`
    });
  } else {
    likedCache.delete(postId);
  }
  return nowLiked;
}

export async function toggleRepost(postId, authorId) {
  const ref = doc(db, "reposts", `${postId}_${state.user.uid}`);
  const postRef = doc(db, "posts", postId);
  const nowReposted = await runTransaction(db, async (tx) => {
    const s = await tx.get(ref);
    if (s.exists()) {
      tx.delete(ref);
      tx.update(postRef, { repostsCount: increment(-1), updatedAt: serverTimestamp() });
      return false;
    } else {
      tx.set(ref, { postId, userId: state.user.uid, createdAt: serverTimestamp() });
      tx.update(postRef, { repostsCount: increment(1), updatedAt: serverTimestamp() });
      return true;
    }
  });
  if (nowReposted) {
    repostedCache.add(postId);
    createNotification({
      recipientId: authorId,
      type: "repost",
      text: "reposted your post",
      targetUrl: `#post/${postId}`,
      dedupeKey: `repost_${postId}_${state.user.uid}`
    });
  } else {
    repostedCache.delete(postId);
  }
  return nowReposted;
}

export async function toggleBookmark(postId, itemType = "post", title = "") {
  const ref = doc(db, "savedPosts", `${state.user.uid}_${itemType}_${postId}`);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await deleteDoc(ref);
    savedCache.delete(postId);
    toast("Removed from saved.", "info");
    return false;
  } else {
    await setDoc(ref, {
      userId: state.user.uid,
      itemType,
      itemId: postId,
      title: title || "Saved post",
      createdAt: serverTimestamp()
    });
    savedCache.add(postId);
    toast("Saved to your collection.", "success");
    return true;
  }
}

export function bindPostCardActions(root, onRefresh = null) {
  root.querySelectorAll("[data-lightbox]").forEach((img) => {
    img.addEventListener("click", () => {
      openModal({
        title: "Image preview",
        size: "lg",
        body: `<img class="lightbox-img" src="${esc(safeUrl(img.dataset.lightbox))}" alt="Full preview" referrerpolicy="no-referrer" />`
      });
    });
  });

  root.querySelectorAll("[data-yt-embed]").forEach((box) => {
    box.addEventListener("click", () => {
      const vid = box.dataset.ytEmbed || "";
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return;
      const title = box.dataset.ytTitle || "YouTube video";
      box.classList.add("playing");
      box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${esc(vid)}?autoplay=1&rel=0" title="${esc(title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe>`;
    }, { once: true });
  });

  root.querySelectorAll("[data-like]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const postId = btn.dataset.like;
      const card = btn.closest("[data-post-id]");
      const authorId = card?.dataset.authorId || "";
      btn.disabled = true;
      try {
        const liked = await toggleLike(postId, authorId);
        const cntEl = btn.querySelector(".like-count");
        const current = parseInt(cntEl.textContent.replace(/[^\d]/g, ""), 10) || 0;
        const next = Math.max(0, current + (liked ? 1 : -1));
        btn.classList.toggle("liked", liked);
        btn.innerHTML = `${icon(liked ? "heart-fill" : "heart", "icon-sm")}<span class="like-count">${formatCount(next)}</span>`;
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  root.querySelectorAll("[data-repost]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const postId = btn.dataset.repost;
      const authorId = btn.closest("[data-post-id]")?.dataset.authorId || "";
      btn.disabled = true;
      try {
        const rep = await toggleRepost(postId, authorId);
        const cntEl = btn.querySelector(".repost-count");
        const current = parseInt(cntEl.textContent.replace(/[^\d]/g, ""), 10) || 0;
        cntEl.textContent = formatCount(Math.max(0, current + (rep ? 1 : -1)));
        btn.classList.toggle("reposted", rep);
        toast(rep ? "Reposted to your followers." : "Repost removed.", "info");
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  root.querySelectorAll("[data-bookmark]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const postId = btn.dataset.bookmark;
      const card = btn.closest("[data-post-id]");
      const title = card?.querySelector(".post-text")?.textContent?.slice(0, 80) || "Post";
      try {
        const saved = await toggleBookmark(postId, btn.dataset.itemType || "post", title);
        btn.classList.toggle("saved", saved);
        btn.innerHTML = icon(saved ? "bookmark-fill" : "bookmark", "icon-sm");
      } catch (err) {
        toast(err.message, "error");
      }
    });
  });

  root.querySelectorAll("[data-share]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const postId = btn.dataset.share;
      const url = `${window.location.origin}${window.location.pathname}#post/${postId}`;
      try {
        if (navigator.share) {
          await navigator.share({ title: "Collab post", url });
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(url);
          toast("Post link copied.", "success");
        } else {
          toast(url, "info");
        }
        updateDoc(doc(db, "posts", postId), { sharesCount: increment(1) }).catch(() => {});
      } catch {
        // User cancelled share dialog
      }
    });
  });

  root.querySelectorAll("[data-comment]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const postId = btn.dataset.comment;
      const card = btn.closest("[data-post-id]");
      openCommentsModal(postId, card?.dataset.authorId || "", () => {
        const cntEl = btn.querySelector(".comment-count");
        if (cntEl) cntEl.textContent = formatCount((parseInt(cntEl.textContent, 10) || 0) + 1);
      });
    });
  });

  root.querySelectorAll("[data-post-menu]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const postId = btn.dataset.postMenu;
      const snap = await getDoc(doc(db, "posts", postId));
      if (!snap.exists()) return;
      const post = { id: snap.id, ...snap.data() };
      const isMine = post.authorId === state.user.uid;

      openModal({
        title: "Post options",
        size: "sm",
        body: `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-secondary btn-block" id="pm-open">View post details</button>
            ${isMine ? `
              <button type="button" class="btn btn-secondary btn-block" id="pm-edit">${icon("edit", "icon-sm")} Edit post</button>
              <button type="button" class="btn btn-outline-danger btn-block" id="pm-delete">${icon("trash", "icon-sm")} Delete post</button>
            ` : `
              <button type="button" class="btn btn-outline-danger btn-block" id="pm-report">${icon("flag", "icon-sm")} Report post</button>
            `}
          </div>
        `,
        onMount: (el, close) => {
          el.querySelector("#pm-open").addEventListener("click", () => { close(); navigate(`post/${postId}`); });
          el.querySelector("#pm-report")?.addEventListener("click", () => { close(); openReportModal("post", postId, post.text?.slice(0, 60) || "Post"); });
          el.querySelector("#pm-edit")?.addEventListener("click", () => {
            close();
            openEditPostModal(post, () => { if (onRefresh) onRefresh(); });
          });
          el.querySelector("#pm-delete")?.addEventListener("click", async () => {
            close();
            const ok = await confirmDialog({
              title: "Delete post",
              message: "This removes the post from Collab permanently.",
              confirmLabel: "Delete",
              danger: true
            });
            if (!ok) return;
            await deleteDoc(doc(db, "posts", postId));
            await updateDoc(doc(db, "users", state.user.uid), { postsCount: increment(-1), updatedAt: serverTimestamp() }).catch(() => {});
            const firstPub = post.media?.[0]?.publicId;
            if (firstPub) toast(getDeletionGuidance(firstPub).message, "info", 4500);
            else toast("Post deleted.", "info");
            const card = root.querySelector(`[data-post-id="${CSS.escape(postId)}"]`);
            if (card) card.remove();
            if (onRefresh) onRefresh();
          });
        }
      });
    });
  });
}

function openEditPostModal(post, onSaved) {
  openModal({
    title: "Edit post",
    size: "md",
    body: `
      <div class="form-group">
        <label class="form-label" for="edit-post-text">Content</label>
        <textarea class="textarea" id="edit-post-text" rows="5" maxlength="3000">${esc(post.text || "")}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label" for="edit-post-vis">Visibility</label>
        <select class="select" id="edit-post-vis">
          <option value="public" ${post.visibility === "public" ? "selected" : ""}>Public</option>
          <option value="followers" ${post.visibility === "followers" ? "selected" : ""}>Followers only</option>
          <option value="connections" ${post.visibility === "connections" ? "selected" : ""}>Connections only</option>
          <option value="private" ${post.visibility === "private" ? "selected" : ""}>Only me</option>
        </select>
      </div>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="edit-post-save">Save changes</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      el.querySelector("#edit-post-save").addEventListener("click", async () => {
        const text = el.querySelector("#edit-post-text").value.trim();
        const visibility = el.querySelector("#edit-post-vis").value;
        try {
          await updateDoc(doc(db, "posts", post.id), {
            text,
            visibility,
            edited: true,
            searchTokens: buildSearchTokens(text, post.tags || [], post.authorName || ""),
            updatedAt: serverTimestamp()
          });
          toast("Post updated.", "success");
          close();
          if (onSaved) onSaved();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    }
  });
}

export function openCommentsModal(postId, postAuthorId, onAdded = null) {
  let replyToId = null;
  let replyToAuthor = null;

  openModal({
    title: "Comments",
    size: "md",
    body: `
      <div id="cmt-list"><div class="loading-row">Loading comments...</div></div>
      <div id="cmt-reply-bar" class="meta-line" style="margin:8px 0;" hidden>
        <span>Replying to <strong id="cmt-reply-name"></strong></span>
        <button type="button" class="inline-link" id="cmt-cancel-reply">Cancel</button>
      </div>
      <form id="cmt-form" style="display:flex;gap:8px;margin-top:12px;">
        <input class="input" id="cmt-input" placeholder="Write a comment..." maxlength="1500" required />
        <button type="submit" class="btn btn-primary btn-sm">Post</button>
      </form>
    `,
    onMount: async (el, close) => {
      const listEl = el.querySelector("#cmt-list");
      const replyBar = el.querySelector("#cmt-reply-bar");
      const replyName = el.querySelector("#cmt-reply-name");

      el.querySelector("#cmt-cancel-reply").addEventListener("click", () => {
        replyToId = null;
        replyToAuthor = null;
        replyBar.hidden = true;
      });

      const load = async () => {
        try {
          const snap = await getDocs(query(collection(db, "posts", postId, "comments"), orderBy("createdAt", "asc"), limit(100)));
          const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (!all.length) {
            listEl.innerHTML = `<p class="form-hint" style="text-align:center;padding:18px 0;">No comments yet. Start the conversation.</p>`;
            return;
          }
          const roots = all.filter((c) => !c.parentId);
          const replies = all.filter((c) => c.parentId);

          const renderOne = (c, isReply = false) => `
            <div class="comment-item ${isReply ? "comment-reply" : ""}">
              <a href="#profile/${esc(c.authorId)}" data-jump>${renderAvatar({ displayName: c.authorName, photoURL: c.authorPhoto }, "avatar-xs")}</a>
              <div class="comment-body">
                <div class="meta-line">
                  <strong class="meta-strong">${esc(c.authorName || "Creator")}</strong>
                  <span class="meta-sep">·</span>
                  <span>${esc(timeAgo(c.createdAt))}</span>
                </div>
                <p class="comment-text">${formatRichText(c.text)}</p>
                <div class="meta-line">
                  ${!isReply ? `<button type="button" class="inline-link" data-reply="${esc(c.id)}" data-rname="${esc(c.authorName || "Creator")}" data-raid="${esc(c.authorId)}">Reply</button>` : ""}
                  ${c.authorId === state.user.uid || postAuthorId === state.user.uid ? `
                    <button type="button" class="inline-link" style="color:var(--danger);" data-del-cmt="${esc(c.id)}">Delete</button>
                  ` : ""}
                </div>
              </div>
            </div>
          `;

          listEl.innerHTML = roots.map((r) => {
            const kids = replies.filter((k) => k.parentId === r.id);
            return renderOne(r, false) + kids.map((k) => renderOne(k, true)).join("");
          }).join("");

          listEl.querySelectorAll("[data-jump]").forEach((a) => a.addEventListener("click", close));
          listEl.querySelectorAll("[data-reply]").forEach((b) => {
            b.addEventListener("click", () => {
              replyToId = b.dataset.reply;
              replyToAuthor = b.dataset.raid;
              replyName.textContent = b.dataset.rname;
              replyBar.hidden = false;
              el.querySelector("#cmt-input").focus();
            });
          });
          listEl.querySelectorAll("[data-del-cmt]").forEach((b) => {
            b.addEventListener("click", async () => {
              await deleteDoc(doc(db, "posts", postId, "comments", b.dataset.delCmt));
              await updateDoc(doc(db, "posts", postId), { commentsCount: increment(-1) }).catch(() => {});
              load();
            });
          });
        } catch (err) {
          listEl.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
        }
      };

      el.querySelector("#cmt-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = el.querySelector("#cmt-input");
        const text = input.value.trim();
        if (!text) return;
        try {
          const p = state.profile || {};
          await addDoc(collection(db, "posts", postId, "comments"), {
            authorId: state.user.uid,
            authorName: p.displayName || "Creator",
            authorUsername: p.username || "",
            authorPhoto: p.photoURL || "",
            text,
            parentId: replyToId || null,
            createdAt: serverTimestamp()
          });
          await updateDoc(doc(db, "posts", postId), { commentsCount: increment(1), updatedAt: serverTimestamp() });
          if (replyToAuthor && replyToAuthor !== state.user.uid) {
            createNotification({
              recipientId: replyToAuthor,
              type: "reply",
              text: "replied to your comment",
              targetUrl: `#post/${postId}`
            });
          } else {
            createNotification({
              recipientId: postAuthorId,
              type: "comment",
              text: "commented on your post",
              targetUrl: `#post/${postId}`
            });
          }
          input.value = "";
          replyToId = null;
          replyToAuthor = null;
          replyBar.hidden = true;
          if (onAdded) onAdded();
          load();
        } catch (err) {
          toast(err.message, "error");
        }
      });

      load();
    }
  });
}

export function openPostComposer({ defaultType = "text", onPublished = null } = {}) {
  let postType = defaultType;
  let uploadedMedia = [];
  let uploading = false;

  openModal({
    title: "Create post",
    size: "md",
    body: `
      <div class="tabs-bar" style="margin-bottom:14px;">
        <button type="button" class="tab-btn ${postType === "text" ? "active" : ""}" data-ptype="text">Text</button>
        <button type="button" class="tab-btn ${postType === "image" ? "active" : ""}" data-ptype="image">Images</button>
        <button type="button" class="tab-btn ${postType === "video" ? "active" : ""}" data-ptype="video">Video</button>
        <button type="button" class="tab-btn ${postType === "opportunity" ? "active" : ""}" data-ptype="opportunity">Opportunity</button>
      </div>

      <div class="form-group">
        <textarea class="textarea" id="cmp-text" rows="4" maxlength="3000" placeholder="Share an update, idea, behind-the-scenes moment, or call for collaborators..."></textarea>
      </div>

      <div id="cmp-opp-fields" ${postType === "opportunity" ? "" : "hidden"}>
        <div class="form-group">
          <label class="form-label" for="cmp-opp-title">Opportunity title</label>
          <input class="input" id="cmp-opp-title" maxlength="120" placeholder="e.g. Looking for a motion graphics editor" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="cmp-opp-cat">Category</label>
            <select class="select" id="cmp-opp-cat">
              ${COLLAB_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="cmp-opp-pay">Payment</label>
            <select class="select" id="cmp-opp-pay">
              <option value="negotiable">Negotiable</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
            </select>
          </div>
        </div>
      </div>

      <div id="cmp-media-zone" ${postType === "image" || postType === "video" ? "" : "hidden"}>
        <div class="form-group">
          <label class="form-label" id="cmp-media-label">Upload ${postType === "video" ? "video (MP4, WebM, MOV)" : "images (JPG, PNG, WebP, GIF)"}</label>
          <input class="input" type="file" id="cmp-file" ${postType === "video" ? 'accept="video/*" multiple' : 'accept="image/*" multiple'} />
          <div id="cmp-progress"></div>
        </div>
        <div id="cmp-preview" class="preview-grid"></div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="cmp-tags">Topics (comma separated)</label>
          <input class="input" id="cmp-tags" placeholder="e.g. Filmmaking, Design, YouTube" />
        </div>
        <div class="form-group">
          <label class="form-label" for="cmp-vis">Visibility</label>
          <select class="select" id="cmp-vis">
            <option value="public">Public</option>
            <option value="followers">Followers</option>
            <option value="connections">Connections</option>
            <option value="private">Private (only me)</option>
          </select>
        </div>
      </div>
      <div id="cmp-drafts-wrap" class="meta-line"></div>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" id="cmp-save-draft">Save draft</button>
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-accent" id="cmp-publish">Publish</button>
    `,
    onMount: async (el, close) => {
      const mediaZone = el.querySelector("#cmp-media-zone");
      const oppZone = el.querySelector("#cmp-opp-fields");
      const fileInput = el.querySelector("#cmp-file");
      const mediaLabel = el.querySelector("#cmp-media-label");
      const progEl = el.querySelector("#cmp-progress");
      const prevEl = el.querySelector("#cmp-preview");
      const pubBtn = el.querySelector("#cmp-publish");

      const drawPreviews = () => {
        prevEl.innerHTML = uploadedMedia.map((m, idx) => `
          <div class="preview-tile">
            ${m.kind === "video"
              ? `<video src="${esc(m.url)}" muted playsinline></video>`
              : `<img src="${esc(optimizeImageUrl(m.url, 320))}" alt="Upload preview" />`}
            <button type="button" class="preview-remove" data-rm="${idx}" aria-label="Remove media">&times;</button>
          </div>
        `).join("");
        prevEl.querySelectorAll("[data-rm]").forEach((b) => {
          b.addEventListener("click", () => {
            uploadedMedia.splice(Number(b.dataset.rm), 1);
            drawPreviews();
          });
        });
      };

      el.querySelectorAll("[data-ptype]").forEach((btn) => {
        btn.addEventListener("click", () => {
          el.querySelectorAll("[data-ptype]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          postType = btn.dataset.ptype;
          oppZone.hidden = postType !== "opportunity";
          mediaZone.hidden = !(postType === "image" || postType === "video");
          if (postType === "video") {
            mediaLabel.textContent = "Upload video (MP4, WebM, MOV)";
            fileInput.accept = "video/*";
            fileInput.multiple = true;
          } else {
            mediaLabel.textContent = "Upload images (JPG, PNG, WebP, GIF)";
            fileInput.accept = "image/*";
            fileInput.multiple = true;
          }
          uploadedMedia = [];
          drawPreviews();
        });
      });

      fileInput.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        const toUpload = files;

        uploading = true;
        pubBtn.disabled = true;
        for (const f of toUpload) {
          progEl.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading ${esc(f.name)}...</span></div>`;
          try {
            const res = await uploadToCloudinary(f, {
              folder: `collab/posts/${state.user.uid}`,
              allowedKinds: postType === "video" ? ["video"] : ["image"],
              onProgress: (pct) => {
                const fill = progEl.querySelector(".progress-fill");
                const lbl = progEl.querySelector(".progress-label");
                if (fill) fill.style.width = `${pct}%`;
                if (lbl) lbl.textContent = `Uploading ${f.name} — ${pct}%`;
              }
            });
            uploadedMedia.push(res);
            drawPreviews();
          } catch (err) {
            progEl.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
            uploading = false;
            pubBtn.disabled = false;
            return;
          }
        }
        progEl.innerHTML = `<span class="form-hint" style="color:var(--success);">Media uploaded to Cloudinary.</span>`;
        uploading = false;
        pubBtn.disabled = false;
      });

      // Load drafts
      try {
        const ds = await getDocs(query(collection(db, "drafts"), where("userId", "==", state.user.uid), limit(5)));
        if (!ds.empty) {
          const dw = el.querySelector("#cmp-drafts-wrap");
          dw.innerHTML = `<span>Drafts:</span> ` + ds.docs.map((d) =>
            `<button type="button" class="inline-link" data-load-draft="${esc(d.id)}">${esc((d.data().text || "Untitled").slice(0, 22))}</button>`
          ).join(" · ");
          dw.querySelectorAll("[data-load-draft]").forEach((b) => {
            b.addEventListener("click", () => {
              const found = ds.docs.find((x) => x.id === b.dataset.loadDraft)?.data();
              if (!found) return;
              el.querySelector("#cmp-text").value = found.text || "";
              el.querySelector("#cmp-tags").value = (found.tags || []).join(", ");
              uploadedMedia = found.media || [];
              drawPreviews();
              toast("Draft loaded.", "info");
            });
          });
        }
      } catch { /* ignore */ }

      el.querySelector("#cmp-save-draft").addEventListener("click", async () => {
        const text = el.querySelector("#cmp-text").value.trim();
        const tags = el.querySelector("#cmp-tags").value.split(",").map((s) => s.trim()).filter(Boolean);
        await addDoc(collection(db, "drafts"), {
          userId: state.user.uid,
          type: postType,
          text,
          tags,
          media: uploadedMedia,
          updatedAt: serverTimestamp()
        });
        toast("Draft saved.", "success");
      });

      el.querySelector("[data-close]").addEventListener("click", close);

      pubBtn.addEventListener("click", async () => {
        if (uploading) return toast("Wait for uploads to finish before publishing.", "warning");
        const text = el.querySelector("#cmp-text").value.trim();
        const tags = el.querySelector("#cmp-tags").value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
        const visibility = el.querySelector("#cmp-vis").value;

        if ((postType === "image" || postType === "video") && !uploadedMedia.length) {
          return toast(`Please upload at least one ${postType} before publishing.`, "error");
        }
        if (postType === "text" && !text) {
          return toast("Write something to publish your post.", "error");
        }

        let opportunityId = "";
        let opportunityTitle = "";
        let opportunityCategory = "";
        let opportunityPayment = "";

        pubBtn.disabled = true;
        pubBtn.textContent = "Publishing...";
        try {
          const p = state.profile || {};
          if (postType === "opportunity") {
            opportunityTitle = el.querySelector("#cmp-opp-title").value.trim();
            opportunityCategory = el.querySelector("#cmp-opp-cat").value;
            opportunityPayment = el.querySelector("#cmp-opp-pay").value;
            if (opportunityTitle.length < 3) {
              pubBtn.disabled = false;
              pubBtn.textContent = "Publish";
              return toast("Enter a title for the collaboration opportunity.", "error");
            }
            const oppRef = await addDoc(collection(db, "opportunities"), {
              ownerId: state.user.uid,
              ownerName: p.displayName || "Creator",
              ownerUsername: p.username || "",
              ownerPhoto: p.photoURL || "",
              ownerCountry: p.country || "",
              title: opportunityTitle,
              description: text || opportunityTitle,
              category: opportunityCategory,
              requiredSkills: [],
              preferredPlatforms: [],
              collaboratorsNeeded: 1,
              paymentType: opportunityPayment,
              deadline: "",
              requirements: "",
              status: "open",
              applicationsCount: 0,
              searchTokens: buildSearchTokens(opportunityTitle, opportunityCategory, text),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            opportunityId = oppRef.id;
          }

          await addDoc(collection(db, "posts"), {
            authorId: state.user.uid,
            authorName: p.displayName || "Creator",
            authorUsername: p.username || "",
            authorPhoto: p.photoURL || "",
            type: postType,
            text,
            media: uploadedMedia,
            tags,
            visibility,
            likesCount: 0,
            commentsCount: 0,
            repostsCount: 0,
            sharesCount: 0,
            opportunityId,
            opportunityTitle,
            opportunityCategory,
            opportunityPayment,
            searchTokens: buildSearchTokens(text, tags, opportunityTitle, p.displayName || ""),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });

          await updateDoc(doc(db, "users", state.user.uid), {
            postsCount: increment(1),
            updatedAt: serverTimestamp()
          }).catch(() => {});

          toast("Published!", "success");
          close();
          if (typeof onPublished === "function") onPublished();
        } catch (err) {
          toast(err.message || "Could not publish post.", "error");
          pubBtn.disabled = false;
          pubBtn.textContent = "Publish";
        }
      });
    }
  });
}

export async function renderHomeFeed(container) {
  let feedTab = "forYou"; // forYou | following | latest
  let lastDoc = null;
  let posts = [];
  let hasMore = true;

  container.innerHTML = `
    <div class="page-container">
      <div id="verify-banner-slot"></div>
      <button type="button" class="composer-trigger" id="home-compose-trigger">
        ${renderAvatar(state.profile, "avatar-sm")}
        <span class="composer-trigger-text">Share a post, video, or collaboration idea...</span>
        <span class="btn btn-primary btn-sm">Create</span>
      </button>

      <div class="tabs-bar" role="tablist">
        <button type="button" class="tab-btn active" data-feed-tab="forYou">For You</button>
        <button type="button" class="tab-btn" data-feed-tab="following">Following</button>
        <button type="button" class="tab-btn" data-feed-tab="latest">Latest</button>
        <button type="button" class="tab-btn" onclick="location.hash='#videos'" style="margin-left:auto;">${icon("play", "icon-sm")} Videos</button>
      </div>

      <div id="feed-stream"><div class="loading-row">Loading feed...</div></div>
      <div id="feed-more-wrap" style="text-align:center;margin-top:16px;" hidden>
        <button type="button" class="btn btn-secondary" id="feed-load-more">Load more</button>
      </div>
    </div>
  `;

  import("./auth.js").then((m) => m.refreshEmailVerificationBanner(container.querySelector("#verify-banner-slot")));

  container.querySelector("#home-compose-trigger").addEventListener("click", () => {
    openPostComposer({ onPublished: () => resetAndLoad() });
  });

  const streamEl = container.querySelector("#feed-stream");
  const moreWrap = container.querySelector("#feed-more-wrap");
  const moreBtn = container.querySelector("#feed-load-more");

  const resetAndLoad = () => {
    lastDoc = null;
    posts = [];
    hasMore = true;
    loadPage(true);
  };

  async function loadPage(initial = false) {
    if (initial) streamEl.innerHTML = `<div class="loading-row">Loading feed...</div>`;
    try {
      let snap;
      if (feedTab === "following") {
        const ids = Array.from(state.followedIds).filter((id) => !state.blockedIds.has(id)).slice(0, 10);
        if (!ids.length) {
          streamEl.innerHTML = `
            <div class="empty-state">
              <span class="empty-icon">${icon("users")}</span>
              <h3>Follow creators to build this feed</h3>
              <p>Discover creators across interests, skills, and countries to see their latest posts here.</p>
              <button type="button" class="btn btn-primary" onclick="location.hash='#discover'">Discover creators</button>
            </div>
          `;
          moreWrap.hidden = true;
          return;
        }
        const q = lastDoc
          ? query(collection(db, "posts"), where("authorId", "in", ids), orderBy("createdAt", "desc"), startAfter(lastDoc), limit(15))
          : query(collection(db, "posts"), where("authorId", "in", ids), orderBy("createdAt", "desc"), limit(15));
        snap = await getDocs(q);
      } else {
        const q = lastDoc
          ? query(collection(db, "posts"), where("visibility", "==", "public"), orderBy("createdAt", "desc"), startAfter(lastDoc), limit(20))
          : query(collection(db, "posts"), where("visibility", "==", "public"), orderBy("createdAt", "desc"), limit(20));
        snap = await getDocs(q);
      }

      if (snap.empty) {
        hasMore = false;
      } else {
        lastDoc = snap.docs[snap.docs.length - 1];
        const batch = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((p) => !state.blockedIds.has(p.authorId));
        if (feedTab === "forYou") {
          batch.sort((a, b) => scoreForYou(b, state.profile) - scoreForYou(a, state.profile));
        }
        posts = initial ? batch : posts.concat(batch);
        hasMore = snap.docs.length >= 15;
      }

      if (!posts.length) {
        streamEl.innerHTML = `
          <div class="empty-state">
            <span class="empty-icon">${icon("home")}</span>
            <h3>Your feed is ready</h3>
            <p>Be the first to share a post, photo set, video, or collaboration opportunity with Collab.</p>
            <button type="button" class="btn btn-accent" id="empty-create-btn">Create first post</button>
          </div>
        `;
        streamEl.querySelector("#empty-create-btn")?.addEventListener("click", () => {
          openPostComposer({ onPublished: () => resetAndLoad() });
        });
        moreWrap.hidden = true;
        return;
      }

      streamEl.innerHTML = posts.map((p) => renderPostCard(p)).join("");
      bindPostCardActions(streamEl, () => resetAndLoad());
      moreWrap.hidden = !hasMore;
    } catch (err) {
      streamEl.innerHTML = `
        <div class="notice-bar notice-danger">
          <span>Could not load feed: ${esc(err.message)}. Ensure Firestore rules and composite indexes are deployed.</span>
        </div>
      `;
      moreWrap.hidden = true;
    }
  }

  container.querySelectorAll("[data-feed-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll("[data-feed-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      feedTab = btn.dataset.feedTab;
      resetAndLoad();
    });
  });

  moreBtn.addEventListener("click", () => loadPage(false));

  await preloadUserPostReactions();
  loadPage(true);
}

export async function renderPostDetail(container, postId) {
  container.innerHTML = `<div class="page-container"><div class="loading-row">Loading post...</div></div>`;
  try {
    const snap = await getDoc(doc(db, "posts", postId));
    if (!snap.exists()) {
      container.innerHTML = `<div class="page-container"><div class="empty-state"><h3>Post not found</h3><p>This post may have been deleted or is private.</p><button class="btn btn-primary" onclick="location.hash='#home'">Back to Home</button></div></div>`;
      return;
    }
    const post = { id: snap.id, ...snap.data() };
    await preloadUserPostReactions();
    container.innerHTML = `
      <div class="page-container">
        <button type="button" class="btn btn-ghost btn-sm" onclick="history.back()" style="margin-bottom:12px;">${icon("back", "icon-sm")} Back</button>
        <div id="single-post-wrap">${renderPostCard(post)}</div>
      </div>
    `;
    bindPostCardActions(container.querySelector("#single-post-wrap"), () => navigate("home"));
    openCommentsModal(postId, post.authorId);
  } catch (err) {
    container.innerHTML = `<div class="page-container"><div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div></div>`;
  }
}

export async function renderVideosFeed(container) {
  container.innerHTML = `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Videos</h1>
          <p class="page-subtitle">Vertical video discovery with optimized Cloudinary streaming.</p>
        </div>
        <button type="button" class="btn btn-accent btn-sm" id="vid-upload-btn">${icon("plus", "icon-sm")} Upload video</button>
      </div>
      <div id="videos-stage"><div class="loading-row">Loading videos...</div></div>
    </div>
  `;

  container.querySelector("#vid-upload-btn").addEventListener("click", () => {
    openPostComposer({ defaultType: "video", onPublished: () => renderVideosFeed(container) });
  });

  const stage = container.querySelector("#videos-stage");
  try {
    await preloadUserPostReactions();
    const snap = await getDocs(
      query(collection(db, "posts"), where("type", "==", "video"), where("visibility", "==", "public"), orderBy("createdAt", "desc"), limit(20))
    );
    const videos = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((p) => !state.blockedIds.has(p.authorId) && (p.media || []).some((m) => m.kind === "video"));

    if (!videos.length) {
      stage.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon("video")}</span>
          <h3>No videos uploaded yet</h3>
          <p>Share vertical shorts, behind-the-scenes clips, or landscape breakdowns to appear in Collab Videos.</p>
          <button type="button" class="btn btn-accent" id="empty-vid-btn">Upload first video</button>
        </div>
      `;
      stage.querySelector("#empty-vid-btn")?.addEventListener("click", () => {
        openPostComposer({ defaultType: "video", onPublished: () => renderVideosFeed(container) });
      });
      return;
    }

    const autoplay = state.privateSettings?.autoplayVideos !== false && !state.privateSettings?.dataSaver;
    let muted = true;

    stage.innerHTML = `
      <div class="videos-feed">
        ${videos.map((v) => {
          const media = v.media.find((m) => m.kind === "video");
          const liked = likedCache.has(v.id);
          return `
            <article class="reel-card" data-reel-id="${esc(v.id)}" data-author-id="${esc(v.authorId)}">
              <video class="reel-video" loop muted playsinline preload="metadata" poster="${esc(media.thumbnailUrl || getVideoThumbnailUrl(media.url))}" src="${esc(getVideoStreamUrl(media.url))}"></video>
              <button type="button" class="reel-mute-btn" data-mute-toggle aria-label="Toggle sound">${icon("volume-off", "icon-sm")}</button>
              <div class="reel-actions">
                <button type="button" class="reel-action-btn ${liked ? "liked" : ""}" data-reel-like="${esc(v.id)}">
                  ${icon(liked ? "heart-fill" : "heart", "icon-lg")}
                  <span>${formatCount(v.likesCount || 0)}</span>
                </button>
                <button type="button" class="reel-action-btn" data-reel-comment="${esc(v.id)}">
                  ${icon("comment", "icon-lg")}
                  <span>${formatCount(v.commentsCount || 0)}</span>
                </button>
                <button type="button" class="reel-action-btn" data-reel-save="${esc(v.id)}">
                  ${icon(savedCache.has(v.id) ? "bookmark-fill" : "bookmark", "icon-lg")}
                  <span>Save</span>
                </button>
                <button type="button" class="reel-action-btn" data-reel-share="${esc(v.id)}">
                  ${icon("share", "icon-lg")}
                  <span>Share</span>
                </button>
              </div>
              <div class="reel-scrim">
                <a href="#profile/${esc(v.authorId)}" class="reel-author">
                  ${renderAvatar({ displayName: v.authorName, photoURL: v.authorPhoto }, "avatar-sm")}
                  <span>${esc(v.authorName || "Creator")}</span>
                </a>
                ${v.text ? `<p class="reel-caption">${esc(v.text)}</p>` : ""}
              </div>
              <div class="reel-progress"><div class="reel-progress-bar"></div></div>
            </article>
          `;
        }).join("")}
      </div>
    `;

    // IntersectionObserver autoplay/pause respecting user settings
    const videoEls = stage.querySelectorAll(".reel-video");
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const vid = entry.target;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
          if (autoplay) vid.play().catch(() => {});
        } else {
          vid.pause();
        }
      });
    }, { threshold: [0.25, 0.65] });

    videoEls.forEach((vid) => {
      observer.observe(vid);
      const bar = vid.closest(".reel-card").querySelector(".reel-progress-bar");
      vid.addEventListener("timeupdate", () => {
        if (vid.duration) bar.style.width = `${(vid.currentTime / vid.duration) * 100}%`;
      });
      vid.addEventListener("click", () => {
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      });
    });

    registerRouteListener(() => observer.disconnect());

    stage.querySelectorAll("[data-mute-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        muted = !muted;
        videoEls.forEach((v) => { v.muted = muted; });
        stage.querySelectorAll("[data-mute-toggle]").forEach((b) => {
          b.innerHTML = icon(muted ? "volume-off" : "volume-on", "icon-sm");
        });
      });
    });

    stage.querySelectorAll("[data-reel-like]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.reelLike;
        const authorId = btn.closest("[data-author-id]").dataset.authorId;
        const liked = await toggleLike(id, authorId);
        const span = btn.querySelector("span");
        const cur = parseInt(span.textContent, 10) || 0;
        btn.classList.toggle("liked", liked);
        btn.innerHTML = `${icon(liked ? "heart-fill" : "heart", "icon-lg")}<span>${formatCount(Math.max(0, cur + (liked ? 1 : -1)))}</span>`;
      });
    });

    stage.querySelectorAll("[data-reel-comment]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const authorId = btn.closest("[data-author-id]").dataset.authorId;
        openCommentsModal(btn.dataset.reelComment, authorId);
      });
    });

    stage.querySelectorAll("[data-reel-save]").forEach((btn) => {
      btn.addEventListener("click", () => toggleBookmark(btn.dataset.reelSave, "video", "Saved video"));
    });

    stage.querySelectorAll("[data-reel-share]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const url = `${window.location.origin}${window.location.pathname}#post/${btn.dataset.reelShare}`;
        if (navigator.share) navigator.share({ title: "Collab video", url }).catch(() => {});
        else if (navigator.clipboard) {
          await navigator.clipboard.writeText(url);
          toast("Video link copied.", "success");
        }
      });
    });
  } catch (err) {
    stage.innerHTML = `<div class="notice-bar notice-danger"><span>Could not load videos: ${esc(err.message)}</span></div>`;
  }
}
