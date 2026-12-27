// Collab — Shared Safe Utilities, Icons, UI Primitives & Domain Constants

export const BRAND_LOGO_URL = "./Neon_Collab_Play_Logo_dd5c4a45.png";

export const COUNTRIES = [
  "United States", "United Kingdom", "Canada", "Nigeria", "South Africa", "Kenya", "Ghana",
  "India", "Australia", "New Zealand", "Germany", "France", "Spain", "Italy", "Netherlands",
  "Sweden", "Brazil", "Mexico", "Argentina", "Japan", "South Korea", "Singapore", "Philippines",
  "Indonesia", "United Arab Emirates", "Egypt", "Morocco", "Pakistan", "Bangladesh", "Ireland",
  "Portugal", "Poland", "Turkey", "Colombia", "Chile", "Other"
];

export const INTERESTS = [
  "Video Creation", "Filmmaking", "Short-form Content", "Photography", "Graphic Design",
  "Motion Graphics", "Music Production", "Podcasting", "Writing & Scripting", "Gaming",
  "Tech & Coding", "Education", "Comedy", "Fashion & Beauty", "Fitness & Wellness",
  "Travel", "Food & Cooking", "Business & Startups", "Marketing", "Art & Illustration",
  "Voice Acting", "Animation", "Streaming", "Sports"
];

export const CREATIVE_ROLES = [
  "Creator", "Video Editor", "Filmmaker", "YouTuber", "Streamer", "Podcaster",
  "Photographer", "Graphic Designer", "Motion Designer", "Illustrator", "Music Producer",
  "Audio Engineer", "Writer / Scriptwriter", "Voice Actor", "Social Media Manager",
  "Developer", "Brand Strategist", "Animator", "Producer", "Community Builder"
];

export const SKILLS = [
  "Premiere Pro", "DaVinci Resolve", "After Effects", "Final Cut Pro", "CapCut",
  "Photoshop", "Illustrator", "Figma", "Blender", "Cinema 4D", "Photography",
  "Cinematography", "Color Grading", "Sound Design", "Audio Mixing", "Storytelling",
  "Scriptwriting", "Copywriting", "SEO", "Thumbnail Design", "Live Streaming",
  "Music Production", "Vocal Recording", "Hosting", "Sponsorship Outreach", "Web Development"
];

export const COLLAB_CATEGORIES = [
  "Video collaborations", "YouTube projects", "TikTok collaborations", "Podcast guests",
  "Graphic design", "Video editing", "Photography", "Music", "Writing",
  "Brand partnerships", "Business projects"
];

export const COMMUNITY_CATEGORIES = [
  "Filmmaking & Video", "Design & Art", "Music & Audio", "Gaming & Streaming",
  "Podcasting", "Tech & Startups", "Photography", "Writing & Storytelling",
  "Short-form Creators", "Lifestyle & Wellness", "Business & Marketing", "General"
];

export const SOCIAL_PLATFORMS = [
  { id: "youtube", label: "YouTube", placeholder: "https://youtube.com/@handle", oauthReady: true, oauthNote: "Connect via Google OAuth (youtube.readonly scope) to verify channel ownership and sync real uploads." },
  { id: "tiktok", label: "TikTok", placeholder: "https://tiktok.com/@handle", oauthReady: false, oauthNote: "Requires TikTok Developer app approval and OAuth Login Kit credentials." },
  { id: "instagram", label: "Instagram", placeholder: "https://instagram.com/handle", oauthReady: false, oauthNote: "Requires Meta App Review and Instagram Graph API OAuth backend." },
  { id: "facebook", label: "Facebook", placeholder: "https://facebook.com/handle", oauthReady: false, oauthNote: "Requires Meta App OAuth credentials and backend token exchange." },
  { id: "twitch", label: "Twitch", placeholder: "https://twitch.tv/handle", oauthReady: false, oauthNote: "Requires Twitch Developer Client ID and OAuth redirect handler." },
  { id: "x", label: "X", placeholder: "https://x.com/handle", oauthReady: false, oauthNote: "Requires X Developer OAuth 2.0 PKCE configuration." }
];

// ---------------------------------------------------------
// Security: HTML Escaping & URL Validation
// ---------------------------------------------------------
export function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeUrl(url) {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return "";
  } catch {
    return "";
  }
}

export function formatRichText(raw) {
  const escaped = esc(raw || "");
  return escaped
    .replace(/(https?:\/\/[^\s<]+)/g, (m) => {
      const clean = safeUrl(m.replace(/&amp;/g, "&"));
      if (!clean) return m;
      return `<a href="${esc(clean)}" target="_blank" rel="noopener noreferrer" class="rich-link">${m}</a>`;
    })
    .replace(/(^|\s)@([a-zA-Z0-9_.]{3,30})/g, (_, lead, handle) => {
      return `${lead}<a href="#profile/${esc(handle.toLowerCase())}" class="rich-mention">@${esc(handle)}</a>`;
    })
    .replace(/(^|\s)#([a-zA-Z0-9_]{2,40})/g, (_, lead, tag) => {
      return `${lead}<a href="#discover?q=${encodeURIComponent(tag)}" class="rich-tag">#${esc(tag)}</a>`;
    })
    .replace(/\n/g, "<br>");
}

// ---------------------------------------------------------
// Search Token Strategy (Firestore Prefix + Token Index)
// ---------------------------------------------------------
export function buildSearchTokens(...fields) {
  const tokens = new Set();
  for (const field of fields) {
    if (!field) continue;
    const str = Array.isArray(field) ? field.join(" ") : String(field);
    const words = str.toLowerCase().replace(/[^a-z0-9_.\s-]/g, " ").split(/\s+/).filter(Boolean);
    for (const w of words.slice(0, 20)) {
      if (w.length >= 2) tokens.add(w);
      // Add short prefixes for instant prefix search
      for (let i = 2; i <= Math.min(w.length, 6); i++) {
        tokens.add(w.slice(0, i));
      }
    }
  }
  return Array.from(tokens).slice(0, 40);
}

export function normalizeUsername(val) {
  return String(val || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_.]/g, "");
}

export function isValidUsername(val) {
  return /^[a-z0-9_.]{3,30}$/.test(val);
}

// ---------------------------------------------------------
// Dates, Counts, Timing
// ---------------------------------------------------------
export function toDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  if (ts.seconds) return new Date(ts.seconds * 1000);
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}

export function timeAgo(ts) {
  const d = toDate(ts);
  if (!d) return "just now";
  const diff = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diff < 45) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDate(ts, opts = { year: "numeric", month: "short", day: "numeric" }) {
  const d = toDate(ts);
  if (!d) return "—";
  return d.toLocaleDateString(undefined, opts);
}

export function formatCount(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(num);
}

export function debounce(fn, wait = 260) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function uidShort() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------------------------------------------------------
// Avatar & Media Fallback (Zero Broken Images)
// ---------------------------------------------------------
export function initials(name) {
  const clean = String(name || "?").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function renderAvatar(user, sizeClass = "avatar-md") {
  const name = (user && (user.displayName || user.name || user.username)) || "Creator";
  const photo = safeUrl(user && (user.photoURL || user.avatarUrl || user.imageUrl));
  if (photo) {
    const src = photo.includes("res.cloudinary.com")
      ? photo.replace("/upload/", "/upload/f_auto,q_auto,w_180,h_180,c_fill,g_face/")
      : photo;
    return `<span class="avatar ${sizeClass}" data-initials="${esc(initials(name))}"><img src="${esc(src)}" alt="${esc(name)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.parentElement.classList.add('avatar-fallback');this.remove();" /></span>`;
  }
  return `<span class="avatar avatar-fallback ${sizeClass}" aria-label="${esc(name)}">${esc(initials(name))}</span>`;
}

// ---------------------------------------------------------
// Toast, Modal & Dialog System (never uses window.alert/confirm)
// ---------------------------------------------------------
export function toast(message, type = "info", duration = 3800) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.innerHTML = `<span class="toast-msg">${esc(message)}</span><button class="toast-close" aria-label="Dismiss">&times;</button>`;
  const close = () => {
    el.classList.add("toast-exit");
    setTimeout(() => el.remove(), 220);
  };
  el.querySelector(".toast-close").addEventListener("click", close);
  root.appendChild(el);
  if (duration > 0) setTimeout(close, duration);
}

let activeModalCleanup = null;

export function openModal({ title = "", body = "", footer = "", size = "md", onMount = null, onClose = null }) {
  const root = document.getElementById("modal-root");
  if (!root) return null;
  if (activeModalCleanup) {
    activeModalCleanup(false);
    activeModalCleanup = null;
  }

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal modal-${esc(size)}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-header">
        <h2 class="modal-title">${esc(title)}</h2>
        <button type="button" class="icon-btn modal-close-btn" aria-label="Close modal">${icon("x")}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ""}
    </div>
  `;

  const close = (invokeCallback = true) => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    document.body.classList.remove("modal-open");
    activeModalCleanup = null;
    if (invokeCallback && typeof onClose === "function") onClose();
  };

  const onKey = (e) => {
    if (e.key === "Escape") close();
  };

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector(".modal-close-btn").addEventListener("click", () => close());
  document.addEventListener("keydown", onKey);

  root.innerHTML = "";
  root.appendChild(backdrop);
  document.body.classList.add("modal-open");
  activeModalCleanup = close;

  if (typeof onMount === "function") onMount(backdrop, close);
  return { el: backdrop, close };
}

export function closeModal() {
  if (activeModalCleanup) activeModalCleanup(true);
}

export function confirmDialog({ title = "Confirm action", message = "Are you sure?", confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const modal = openModal({
      title,
      size: "sm",
      body: `<p class="modal-confirm-text">${esc(message)}</p>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-act="cancel">Cancel</button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-act="ok">${esc(confirmLabel)}</button>
      `,
      onClose: () => finish(false),
      onMount: (el, close) => {
        el.querySelector('[data-act="cancel"]').addEventListener("click", () => {
          finish(false);
          close(false);
        });
        el.querySelector('[data-act="ok"]').addEventListener("click", () => {
          finish(true);
          close(false);
        });
      }
    });
    if (!modal) finish(false);
  });
}

// ---------------------------------------------------------
// Router Helper (Hash-safe for static hosting & iframe preview)
// ---------------------------------------------------------
export function navigate(path) {
  const clean = String(path || "home").replace(/^#\/?/, "").replace(/^\//, "");
  if (window.location.hash === `#${clean}`) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = `#${clean}`;
  }
}

export function parseRoute() {
  const raw = (window.location.hash || "#home").replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const segments = pathPart.split("/").filter(Boolean);
  const params = new URLSearchParams(queryPart || "");
  return {
    name: segments[0] || "home",
    param: segments[1] ? decodeURIComponent(segments[1]) : null,
    sub: segments[2] ? decodeURIComponent(segments[2]) : null,
    params,
    raw
  };
}

// ---------------------------------------------------------
// Modern Geometric Stroke Icon Set (Offline-Safe Inline SVG)
// ---------------------------------------------------------
const ICONS = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  compass: '<circle cx="12" cy="12" r="9.5"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  "plus-square": '<rect width="18" height="18" x="3" y="3" rx="4"/><path d="M8 12h8"/><path d="M12 8v8"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  briefcase: '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2.5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  "bookmark-fill": '<path fill="currentColor" d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  "heart-fill": '<path fill="currentColor" d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  repost: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/>',
  send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
  video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2.5"/>',
  play: '<circle cx="12" cy="12" r="9.5"/><polygon points="10 8.5 16 12 10 15.5 10 8.5"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  "volume-on": '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
  "volume-off": '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  "phone-off": '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="22" x2="2" y1="2" y2="22"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  edit: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  more: '<circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  smartphone: '<rect width="14" height="20" x="5" y="2" rx="3"/><path d="M12 18h.01"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2.5"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M12 2.5a14.5 14.5 0 0 0 0 19 14.5 14.5 0 0 0 0-19"/><path d="M2.5 12h19"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  reply: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  forward: '<polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
  menu: '<line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2.5"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'
};

export function icon(name, cls = "icon") {
  const path = ICONS[name] || "";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
