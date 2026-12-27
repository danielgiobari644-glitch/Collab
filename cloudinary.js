// Collab — Real Cloudinary Unsigned Upload Integration
// Note: API secrets MUST NEVER be placed in frontend code.
// Enforce allowed formats, max file sizes, and moderation inside the Cloudinary "Collab" unsigned preset.

export const CLOUDINARY_CLOUD_NAME = "pjeu6ntp";
export const CLOUDINARY_UPLOAD_PRESET = "Collab";
export const CLOUDINARY_AUTO_ENDPOINT = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`;

const LIMITS = {
  image: {
    maxBytes: 10 * 1024 * 1024, // 10 MB
    types: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    exts: [".jpg", ".jpeg", ".png", ".webp", ".gif"],
    label: "image (JPG, PNG, WebP, GIF up to 10 MB)"
  },
  video: {
    maxBytes: 100 * 1024 * 1024, // 100 MB
    types: ["video/mp4", "video/webm", "video/quicktime", "video/ogg"],
    exts: [".mp4", ".webm", ".mov", ".ogv"],
    label: "video (MP4, WebM, MOV up to 100 MB)"
  },
  audio: {
    maxBytes: 20 * 1024 * 1024, // 20 MB
    types: ["audio/webm", "audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/aac"],
    exts: [".webm", ".mp3", ".m4a", ".ogg", ".wav", ".aac"],
    label: "audio (WebM, MP3, M4A, OGG, WAV up to 20 MB)"
  },
  raw: {
    maxBytes: 25 * 1024 * 1024, // 25 MB
    types: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/plain",
      "application/zip",
      "application/x-zip-compressed"
    ],
    exts: [".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".txt", ".zip"],
    label: "document (PDF, DOCX, PPTX, XLSX, TXT, ZIP up to 25 MB)"
  }
};

export function detectKind(file) {
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (mime.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/.test(name)) return "image";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov|ogv)$/.test(name)) return "video";
  if (mime.startsWith("audio/") || /\.(mp3|m4a|wav|aac|ogg)$/.test(name)) return "audio";
  return "raw";
}

export function validateFile(file, allowedKinds = ["image", "video", "audio", "raw"]) {
  if (!file) return { valid: false, error: "No file selected." };
  const kind = detectKind(file);
  if (!allowedKinds.includes(kind)) {
    const names = allowedKinds.map((k) => LIMITS[k]?.label || k).join(" or ");
    return { valid: false, error: `Unsupported file type. Allowed: ${names}.` };
  }
  const rule = LIMITS[kind];
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  const extMatch = rule.exts.some((ext) => name.endsWith(ext));
  const mimeMatch = mime ? rule.types.includes(mime) : false;

  if (!mimeMatch && !extMatch) {
    return { valid: false, error: `Invalid ${kind} format. Expected ${rule.label}.` };
  }
  if (file.size > rule.maxBytes) {
    const mb = Math.round(rule.maxBytes / (1024 * 1024));
    return { valid: false, error: `File is too large (${formatBytes(file.size)}). Maximum for ${kind} is ${mb} MB.` };
  }
  if (file.size === 0) {
    return { valid: false, error: "The selected file is empty." };
  }
  return { valid: true, kind };
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function endpointForKind(kind) {
  // Cloudinary stores audio under the "video" resource_type endpoint
  if (kind === "image") return `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;
  if (kind === "video" || kind === "audio") return `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/video/upload`;
  if (kind === "raw") return `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/raw/upload`;
  return CLOUDINARY_AUTO_ENDPOINT;
}

/**
 * Upload a File/Blob to Cloudinary with real progress events.
 * @returns {Promise<{url, publicId, resourceType, kind, format, width, height, duration, bytes, originalFilename, thumbnailUrl}>}
 */
export function uploadToCloudinary(file, options = {}) {
  const {
    folder = "collab",
    allowedKinds = ["image", "video", "audio", "raw"],
    onProgress = null,
    signal = null
  } = options;

  const check = validateFile(file, allowedKinds);
  if (!check.valid) {
    return Promise.reject(new Error(check.error));
  }

  const kind = check.kind;
  const endpoint = endpointForKind(kind);

  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
    if (folder) formData.append("folder", folder);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpoint, true);

    if (signal) {
      if (signal.aborted) {
        return reject(new Error("Upload cancelled."));
      }
      signal.addEventListener("abort", () => {
        xhr.abort();
        reject(new Error("Upload cancelled."));
      });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && typeof onProgress === "function") {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        onProgress(pct, ev.loaded, ev.total);
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading to Cloudinary. Check your connection and preset settings."));
    };

    xhr.onload = () => {
      let res = null;
      try {
        res = JSON.parse(xhr.responseText || "{}");
      } catch {
        res = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && res.secure_url) {
        if (typeof onProgress === "function") onProgress(100, file.size, file.size);
        const thumbnailUrl = kind === "video" ? getVideoThumbnailUrl(res.secure_url) : "";
        resolve({
          url: res.secure_url,
          publicId: res.public_id,
          resourceType: res.resource_type || (kind === "audio" ? "video" : kind),
          kind,
          format: res.format || "",
          width: res.width || 0,
          height: res.height || 0,
          duration: res.duration || 0,
          bytes: res.bytes || file.size,
          originalFilename: file.name || res.original_filename || "upload",
          thumbnailUrl
        });
      } else {
        const msg = (res && res.error && res.error.message) || `Upload failed (HTTP ${xhr.status}). Ensure unsigned preset "${CLOUDINARY_UPLOAD_PRESET}" allows this file type and size.`;
        reject(new Error(msg));
      }
    };

    xhr.send(formData);
  });
}

/**
 * Apply responsive Cloudinary image optimization transformations.
 */
export function optimizeImageUrl(url, width = 960, height = 0, crop = "limit") {
  if (!url || typeof url !== "string") return "";
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) return url;
  const parts = ["f_auto", "q_auto"];
  if (width) parts.push(`w_${width}`);
  if (height) parts.push(`h_${height}`);
  if (crop) parts.push(`c_${crop}`);
  return url.replace("/upload/", `/upload/${parts.join(",")}/`);
}

export function getVideoStreamUrl(url) {
  if (!url || typeof url !== "string") return "";
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) return url;
  return url.replace("/upload/", "/upload/f_auto,q_auto/");
}

export function getVideoThumbnailUrl(url, width = 720) {
  if (!url || typeof url !== "string") return "";
  if (!url.includes("res.cloudinary.com") || !url.includes("/video/upload/")) return "";
  const transformed = url.replace("/video/upload/", `/video/upload/so_0,f_jpg,q_auto,w_${width}/`);
  return transformed.replace(/\.(mp4|webm|mov|ogv)(\?.*)?$/i, ".jpg$2");
}

/**
 * Unsigned browser uploads cannot permanently delete assets from Cloudinary without an API secret.
 * This helper documents that boundary honestly and returns metadata for optional backend cleanup.
 */
export function getDeletionGuidance(publicId) {
  return {
    clientReferenceRemoved: true,
    cloudinaryAssetDeleted: false,
    publicId,
    message: "Media reference removed from Collab. Permanent deletion from Cloudinary storage requires a signed server endpoint or Cloudinary Admin API cleanup."
  };
}
