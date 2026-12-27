// Collab — Shared Safe Utilities, Icons, UI Primitives & Domain Constants

export const BRAND_LOGO_URL = "/assets/aistudio/Neon_Collab_Play_Logo_dd5c4a45.png";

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
  { id: "youtube", label: "YouTube", placeholder: "https://youtube.com/@handle", oauthReady: false, oauthNote: "Requires Google OAuth Client ID and YouTube Data API v3 verification." },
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
// Clean Minimal SVG Icon Set
// ---------------------------------------------------------
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><polygon points="16.2 7.8 14 14 7.8 16.2 10 10 16.2 7.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  "plus-square": '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20l1.2-5A8.5 8.5 0 1 1 21 11.5Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-4 5-6 8-6s6.4 2 8 6"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19c1-3.2 3.5-5 6.5-5s5.5 1.8 6.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14c2.3.2 4.2 1.8 5 4.5"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  bookmark: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>',
  "bookmark-fill": '<path fill="currentColor" d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.7c0 1.7-2.4 2.1-2.4 3.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-9.5-9A5.4 5.4 0 0 1 12 6.8a5.4 5.4 0 0 1 9.5 4.7c-2 4.4-9.5 9-9.5 9Z"/>',
  "heart-fill": '<path fill="currentColor" d="M12 20.5s-7.5-4.6-9.5-9A5.4 5.4 0 0 1 12 6.8a5.4 5.4 0 0 1 9.5 4.7c-2 4.4-9.5 9-9.5 9Z"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  repost: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3Z"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  "volume-on": '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/>',
  "volume-off": '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5-7 7"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 19v3M8 22h8"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 11 18.8 19.5 19.5 0 0 1 5.2 13 19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/>',
  "phone-off": '<path d="M10.7 13.3a16 16 0 0 0 3.4 2.6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2c-3.3-.3-6.4-1.4-9.2-3.2"/><path d="M6.6 10.8A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8"/><line x1="2" y1="2" x2="22" y2="22"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  flag: '<path d="M4 22V4h11l1 2h4v10h-6l-1-2H4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.5-1.5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  back: '<path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a13 13 0 0 1 0 18"/><path d="M12 3a13 13 0 0 0 0 18"/>',
  pin: '<path d="M12 17v5"/><path d="M5 17h14l-2-5V5h1V3H6v2h1v7Z"/>',
  reply: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  forward: '<polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><circle cx="9" cy="9.5" r=".7" fill="currentColor"/><circle cx="15" cy="9.5" r=".7" fill="currentColor"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/>'
};

export function icon(name, cls = "icon") {
  const path = ICONS[name] || "";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
