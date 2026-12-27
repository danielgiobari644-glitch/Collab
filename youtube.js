// Collab — Real YouTube Channel Verification & Video Sync (Google OAuth + YouTube Data API v3)
import {
  auth, db, state, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc,
  collection, query, where, orderBy, limit, updateDoc, increment,
  serverTimestamp, GoogleAuthProvider, linkWithPopup, reauthenticateWithPopup,
  invalidateUserCache
} from "./firebase.js";
import { esc, safeUrl, formatCount, formatDate, icon, toast, openModal, buildSearchTokens } from "./utils.js";

const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const YT_API_BASE = "https://www.googleapis.com/youtube/v3";

// In-memory short-lived OAuth token (never persisted to Firestore)
let cachedAccessToken = "";
let cachedTokenAt = 0;

export function safeYouTubeId(id) {
  const clean = String(id || "").trim();
  return /^[A-Za-z0-9_-]{11}$/.test(clean) ? clean : "";
}

export function parseYouTubeDuration(iso) {
  const m = String(iso || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return "";
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  if (h > 0) return `${h}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

function mapYouTubeError(err, apiPayload = null) {
  const code = err?.code || "";
  if (code === "auth/popup-closed-by-user") {
    return { message: "Google verification popup was closed before finishing.", setupRequired: false };
  }
  if (code === "auth/popup-blocked") {
    return { message: "Popup blocked by your browser. Please allow popups and try again.", setupRequired: false };
  }
  if (code === "auth/unauthorized-domain") {
    return {
      message: "This domain is not yet authorized in Firebase Console > Authentication > Settings > Authorized domains.",
      setupRequired: true
    };
  }
  if (code === "auth/credential-already-in-use") {
    return {
      message: "That Google account is already linked to another Collab account. Sign in with that Google account or choose a different one.",
      setupRequired: false
    };
  }
  if (code === "auth/user-mismatch") {
    return {
      message: "Please select the same Google account already linked to your Collab login.",
      setupRequired: false
    };
  }
  if (code === "auth/operation-not-allowed") {
    return {
      message: "Google sign-in is not enabled in Firebase Console > Authentication > Sign-in method.",
      setupRequired: true
    };
  }

  const reason = apiPayload?.error?.errors?.[0]?.reason || "";
  const apiMsg = apiPayload?.error?.message || "";
  if (reason === "accessNotConfigured" || /YouTube Data API v3 has not been used|is disabled/i.test(apiMsg)) {
    return {
      message: "YouTube Data API v3 needs to be enabled in Google Cloud Console for project collab-socials (APIs & Services > Library > YouTube Data API v3 > Enable).",
      setupRequired: true
    };
  }
  if (reason === "insufficientPermissions" || /insufficient authentication scopes/i.test(apiMsg)) {
    return {
      message: "Google did not grant YouTube read permission. Try again and make sure the YouTube access checkbox is checked on the Google consent screen.",
      setupRequired: true
    };
  }
  if (reason === "quotaExceeded") {
    return { message: "YouTube Data API daily quota has been reached. Try again later.", setupRequired: false };
  }
  if (reason === "channelNotFound") {
    return { message: "This Google account does not have a YouTube channel yet.", setupRequired: false };
  }
  if (apiMsg) return { message: apiMsg, setupRequired: false };
  return { message: err?.message || "Could not verify YouTube channel.", setupRequired: false };
}

async function obtainYouTubeAccessToken() {
  if (cachedAccessToken && Date.now() - cachedTokenAt < 45 * 60 * 1000) {
    return cachedAccessToken;
  }
  const user = state.user;
  if (!user) throw new Error("Please sign in first.");

  const provider = new GoogleAuthProvider();
  provider.addScope(YOUTUBE_SCOPE);
  provider.setCustomParameters({
    prompt: "select_account consent",
    include_granted_scopes: "true"
  });

  const hasGoogle = (user.providerData || []).some((p) => p.providerId === "google.com");
  const result = hasGoogle
    ? await reauthenticateWithPopup(user, provider)
    : await linkWithPopup(user, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error("Google did not return an OAuth access token. Ensure Google OAuth consent screen includes the YouTube read-only scope.");
  }

  // Refresh ID token so Firestore rules see the newly linked google.com identity
  await user.getIdToken(true);
  cachedAccessToken = accessToken;
  cachedTokenAt = Date.now();
  return accessToken;
}

async function ytFetch(path, accessToken) {
  const res = await fetch(`${YT_API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      cachedAccessToken = "";
      cachedTokenAt = 0;
    }
    const mapped = mapYouTubeError(null, payload);
    const err = new Error(mapped.message);
    err.setupRequired = mapped.setupRequired;
    err.status = res.status;
    throw err;
  }
  return payload;
}

async function fetchMyChannelData(accessToken) {
  const data = await ytFetch(
    "/channels?part=snippet,statistics,contentDetails&mine=true",
    accessToken
  );
  const ch = (data.items || [])[0];
  if (!ch) {
    const err = new Error("No YouTube channel was found for this Google account.");
    err.setupRequired = false;
    throw err;
  }
  const snippet = ch.snippet || {};
  const stats = ch.statistics || {};
  const customUrl = snippet.customUrl || "";
  const thumbs = snippet.thumbnails || {};
  const thumbnailUrl = safeUrl(thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url || "");

  return {
    channelId: ch.id,
    title: snippet.title || "YouTube Channel",
    customUrl,
    username: customUrl || snippet.title || ch.id,
    description: (snippet.description || "").slice(0, 600),
    url: customUrl
      ? `https://www.youtube.com/${customUrl.startsWith("@") ? customUrl : `@${customUrl}`}`
      : `https://www.youtube.com/channel/${ch.id}`,
    thumbnailUrl,
    subscriberCount: stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount || 0),
    videoCount: Number(stats.videoCount || 0),
    viewCount: Number(stats.viewCount || 0),
    uploadsPlaylistId: ch.contentDetails?.relatedPlaylists?.uploads || ""
  };
}

async function fetchChannelUploads(accessToken, uploadsPlaylistId, maxResults = 12) {
  if (!uploadsPlaylistId) return [];
  const pl = await ytFetch(
    `/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=${Math.min(maxResults, 25)}`,
    accessToken
  );
  const items = pl.items || [];
  const ids = items
    .map((it) => safeYouTubeId(it.contentDetails?.videoId || it.snippet?.resourceId?.videoId))
    .filter(Boolean);

  let statsMap = new Map();
  if (ids.length) {
    const vData = await ytFetch(
      `/videos?part=statistics,contentDetails&id=${encodeURIComponent(ids.join(","))}`,
      accessToken
    ).catch(() => ({ items: [] }));
    for (const v of vData.items || []) {
      statsMap.set(v.id, v);
    }
  }

  return items.map((it) => {
    const s = it.snippet || {};
    const videoId = safeYouTubeId(it.contentDetails?.videoId || s.resourceId?.videoId);
    if (!videoId) return null;
    const thumbs = s.thumbnails || {};
    const detail = statsMap.get(videoId) || {};
    const vStats = detail.statistics || {};
    return {
      videoId,
      title: s.title || "Untitled video",
      description: (s.description || "").slice(0, 800),
      thumbnailUrl: safeUrl(thumbs.maxres?.url || thumbs.standard?.url || thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url || ""),
      publishedAt: it.contentDetails?.videoPublishedAt || s.publishedAt || "",
      channelId: s.channelId || "",
      channelTitle: s.channelTitle || "",
      url: `https://www.youtube.com/watch?v=${videoId}`,
      duration: parseYouTubeDuration(detail.contentDetails?.duration || ""),
      viewsCount: Number(vStats.viewCount || 0),
      likesCount: Number(vStats.likeCount || 0),
      commentsCount: Number(vStats.commentCount || 0)
    };
  }).filter(Boolean);
}

async function persistChannelAndVideos(uid, channel, videos) {
  const accountId = `yt_${uid}_${channel.channelId}`;
  await setDoc(doc(db, "socialAccounts", accountId), {
    userId: uid,
    platform: "youtube",
    channelId: channel.channelId,
    title: channel.title,
    username: channel.username,
    customUrl: channel.customUrl,
    url: channel.url,
    description: channel.description,
    thumbnailUrl: channel.thumbnailUrl,
    subscriberCount: channel.subscriberCount,
    videoCount: channel.videoCount,
    viewCount: channel.viewCount,
    uploadsPlaylistId: channel.uploadsPlaylistId,
    status: "connected",
    verified: true,
    verifiedVia: "google_oauth",
    lastSyncedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp()
  }, { merge: true });

  await Promise.all(
    videos.map((v) =>
      setDoc(doc(db, "users", uid, "youtubeVideos", v.videoId), {
        ...v,
        syncedAt: serverTimestamp()
      }, { merge: true })
    )
  );
  return accountId;
}

export async function connectAndVerifyYouTube() {
  try {
    const accessToken = await obtainYouTubeAccessToken();
    const channel = await fetchMyChannelData(accessToken);
    const videos = await fetchChannelUploads(accessToken, channel.uploadsPlaylistId, 12);
    const accountId = await persistChannelAndVideos(state.user.uid, channel, videos);
    return { ok: true, accountId, channel, videos };
  } catch (err) {
    const mapped = err.setupRequired !== undefined ? err : mapYouTubeError(err);
    return { ok: false, error: mapped.message, setupRequired: Boolean(mapped.setupRequired) };
  }
}

export async function syncYouTubeChannelVideos(channelDoc) {
  try {
    // Try obtaining token (reuses in-memory token if valid, else prompts Google consent)
    let accessToken = await obtainYouTubeAccessToken();
    let channel;
    try {
      channel = await fetchMyChannelData(accessToken);
    } catch (err) {
      if (err.status === 401) {
        accessToken = await obtainYouTubeAccessToken();
        channel = await fetchMyChannelData(accessToken);
      } else {
        throw err;
      }
    }
    const uploadsId = channel.uploadsPlaylistId || channelDoc?.uploadsPlaylistId || "";
    const videos = await fetchChannelUploads(accessToken, uploadsId, 12);
    await persistChannelAndVideos(state.user.uid, channel, videos);
    return { ok: true, channel, videos };
  } catch (err) {
    const mapped = err.setupRequired !== undefined ? err : mapYouTubeError(err);
    return { ok: false, error: mapped.message, setupRequired: Boolean(mapped.setupRequired) };
  }
}

export async function getVerifiedYouTubeAccount(uid) {
  if (!uid) return null;
  try {
    const snap = await getDocs(
      query(
        collection(db, "socialAccounts"),
        where("userId", "==", uid),
        where("platform", "==", "youtube"),
        limit(5)
      )
    );
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return list.find((a) => a.verified && a.status === "connected") || null;
  } catch {
    return null;
  }
}

export async function getSyncedYouTubeVideos(uid, max = 12) {
  if (!uid) return [];
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", uid, "youtubeVideos"),
        orderBy("publishedAt", "desc"),
        limit(max)
      )
    );
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    // Fallback without orderBy if index or mixed field exists
    try {
      const snap = await getDocs(query(collection(db, "users", uid, "youtubeVideos"), limit(max)));
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")));
    } catch {
      return [];
    }
  }
}

export async function disconnectYouTubeChannel(accountId) {
  if (!accountId || !state.user) return;
  await deleteDoc(doc(db, "socialAccounts", accountId));
  cachedAccessToken = "";
  cachedTokenAt = 0;
}

export async function importYouTubeVideoToFeed(video) {
  if (!state.user || !state.profile) throw new Error("Sign in to share videos.");
  const videoId = safeYouTubeId(video.videoId);
  if (!videoId) throw new Error("Invalid YouTube video ID.");

  const text = video.title + (video.description ? `\n\n${video.description.slice(0, 260)}${video.description.length > 260 ? "…" : ""}` : "");
  const postRef = await addDoc(collection(db, "posts"), {
    authorId: state.user.uid,
    authorName: state.profile.displayName || "Creator",
    authorUsername: state.profile.username || "creator",
    authorPhoto: state.profile.photoURL || "",
    type: "video",
    text,
    visibility: "public",
    tags: ["YouTube"],
    media: [{
      kind: "youtube",
      videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: safeUrl(video.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
      title: video.title || "YouTube Video",
      duration: video.duration || ""
    }],
    source: "youtube",
    youtubeVideoId: videoId,
    likesCount: 0,
    commentsCount: 0,
    repostsCount: 0,
    sharesCount: 0,
    edited: false,
    searchTokens: buildSearchTokens(video.title, state.profile.username, "youtube video"),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  await updateDoc(doc(db, "users", state.user.uid), {
    postsCount: increment(1),
    updatedAt: serverTimestamp()
  }).catch(() => {});
  invalidateUserCache(state.user.uid);
  toast("YouTube video shared to your Collab feed!", "success");
  return postRef.id;
}

export function openYouTubePlayerModal(video) {
  const videoId = safeYouTubeId(video.videoId);
  if (!videoId) return toast("Invalid video link.", "error");

  openModal({
    title: video.title || "YouTube Video",
    size: "lg",
    body: `
      <div class="yt-embed-frame">
        <iframe
          src="https://www.youtube-nocookie.com/embed/${esc(videoId)}?autoplay=1&rel=0"
          title="${esc(video.title || "YouTube video")}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          loading="lazy"
        ></iframe>
      </div>
      <div class="meta-line" style="margin-top:12px;">
        ${video.channelTitle ? `<span class="meta-strong">${esc(video.channelTitle)}</span><span class="meta-sep">·</span>` : ""}
        ${video.viewsCount ? `<span>${formatCount(video.viewsCount)} views</span><span class="meta-sep">·</span>` : ""}
        ${video.likesCount ? `<span>${formatCount(video.likesCount)} likes</span><span class="meta-sep">·</span>` : ""}
        ${video.publishedAt ? `<span>${esc(formatDate(video.publishedAt))}</span>` : ""}
        <a href="https://www.youtube.com/watch?v=${esc(videoId)}" target="_blank" rel="noopener noreferrer" class="rich-link" style="margin-left:auto;">Open on YouTube</a>
      </div>
      ${video.description ? `<p class="form-hint" style="margin:10px 0 0;white-space:pre-line;line-height:1.5;">${esc(video.description)}</p>` : ""}
    `
  });
}

export function renderYouTubeVideoCard(video, { showImport = false } = {}) {
  const videoId = safeYouTubeId(video.videoId);
  if (!videoId) return "";
  const thumb = safeUrl(video.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
  return `
    <article class="yt-video-card" data-yt-card="${esc(videoId)}">
      <button type="button" class="yt-thumb-btn" data-yt-play="${esc(videoId)}" aria-label="Play ${esc(video.title)}">
        <img src="${esc(thumb)}" alt="${esc(video.title)}" loading="lazy" referrerpolicy="no-referrer" />
        <span class="yt-play-badge">${icon("play", "icon-sm")}</span>
        ${video.duration ? `<span class="yt-duration-badge">${esc(video.duration)}</span>` : ""}
      </button>
      <div class="yt-video-body">
        <h4 class="yt-video-title">${esc(video.title)}</h4>
        <div class="meta-line">
          ${video.viewsCount ? `<span>${formatCount(video.viewsCount)} views</span><span class="meta-sep">·</span>` : ""}
          <span>${esc(video.publishedAt ? formatDate(video.publishedAt, { month: "short", day: "numeric", year: "numeric" }) : "YouTube")}</span>
        </div>
        ${showImport ? `
          <div class="yt-video-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-yt-play="${esc(videoId)}">${icon("play", "icon-sm")} Watch</button>
            <button type="button" class="btn btn-primary btn-sm" data-yt-import="${esc(videoId)}">${icon("share", "icon-sm")} Share to feed</button>
          </div>
        ` : ""}
      </div>
    </article>
  `;
}
