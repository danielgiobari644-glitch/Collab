// Collab — Real-time Private, Group & Project Messaging + WebRTC Call Signaling
import {
  db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, onSnapshot, increment, arrayUnion,
  arrayRemove, serverTimestamp, directConvId, connectionDocId, getUserProfile,
  registerRouteListener, registerGlobalListener, WEBRTC_ICE_SERVERS, TURN_CONFIGURED
} from "./firebase.js";
import { uploadToCloudinary, optimizeImageUrl, getVideoStreamUrl, formatBytes } from "./cloudinary.js";
import {
  esc, safeUrl, formatRichText, timeAgo, renderAvatar, icon, toast,
  openModal, closeModal, confirmDialog, navigate
} from "./utils.js";
import { createNotification } from "./notifications.js";

const EMOJIS = ["👍", "❤️", "😂", "🔥", "👏", "🙌", "🎉", "🎬", "🎧", "✨", "💯", "🚀", "👀", "🙏", "😍", "🤝"];

let activeCallPeer = null;
let activeLocalStream = null;
let activeCallId = null;
let callUnsub = null;

export function startGlobalMessagingListeners(onUnreadChange) {
  if (!state.user) return;
  // Unread message badge count across conversations
  const convQ = query(
    collection(db, "conversations"),
    where("participantIds", "array-contains", state.user.uid),
    limit(50)
  );
  registerGlobalListener(onSnapshot(convQ, (snap) => {
    let total = 0;
    snap.forEach((d) => {
      const counts = d.data().unreadCounts || {};
      total += Number(counts[state.user.uid] || 0);
    });
    state.unreadMessages = total;
    if (typeof onUnreadChange === "function") onUnreadChange(total);
  }, () => {}));

  // Incoming WebRTC call listener
  const callQ = query(
    collection(db, "calls"),
    where("calleeId", "==", state.user.uid),
    where("status", "==", "ringing"),
    limit(3)
  );
  registerGlobalListener(onSnapshot(callQ, (snap) => {
    snap.docChanges().forEach((ch) => {
      if (ch.type === "added" && !activeCallId) {
        showIncomingCallUI(ch.doc.id, ch.doc.data());
      }
    });
  }, () => {}));
}

export async function canMessageUser(targetUid) {
  if (state.blockedIds.has(targetUid)) return { ok: false, reason: "You have blocked this user." };
  const target = await getUserProfile(targetUid, true);
  if (!target) return { ok: false, reason: "User not found." };
  const privacy = target.messagePrivacy || "everyone";
  if (privacy === "everyone") return { ok: true, target };
  if (privacy === "connections") {
    const c = await getDoc(doc(db, "connections", connectionDocId(state.user.uid, targetUid)));
    if (c.exists()) return { ok: true, target };
    return { ok: false, reason: `${target.displayName} only accepts messages from connections.` };
  }
  if (privacy === "following") {
    const f = await getDoc(doc(db, "follows", `${targetUid}_${state.user.uid}`));
    if (f.exists()) return { ok: true, target };
    return { ok: false, reason: `${target.displayName} only accepts messages from people they follow.` };
  }
  return { ok: true, target };
}

export async function ensureDirectConversation(targetUid) {
  const perm = await canMessageUser(targetUid);
  if (!perm.ok) throw new Error(perm.reason);
  const id = directConvId(state.user.uid, targetUid);
  const ref = doc(db, "conversations", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      type: "direct",
      participantIds: [state.user.uid, targetUid].sort(),
      adminIds: [],
      createdBy: state.user.uid,
      title: "",
      imageUrl: "",
      lastMessage: "",
      lastMessageAt: serverTimestamp(),
      unreadCounts: { [state.user.uid]: 0, [targetUid]: 0 },
      createdAt: serverTimestamp()
    });
  }
  return id;
}

export async function renderMessaging(container, initialConvId = null, routeParams = new URLSearchParams()) {
  let conversations = [];
  let activeConv = null;
  let messages = [];
  let msgUnsub = null;
  let typingUnsub = null;
  let typingTimer = null;
  let replyTarget = null;
  let editingMsgId = null;
  let mediaRecorder = null;
  let recordingChunks = [];
  let msgSearch = "";
  let convSearch = "";

  const dmUid = routeParams.get("dm");
  if (dmUid && dmUid !== state.user.uid) {
    try {
      initialConvId = await ensureDirectConversation(dmUid);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  container.innerHTML = `
    <div class="chat-shell ${initialConvId ? "thread-open" : ""}" id="chat-shell">
      <section class="chat-list-pane">
        <div class="chat-list-head">
          <h1 style="font-size:18px;margin:0;">Chats</h1>
          <div style="display:flex;gap:4px;">
            <button type="button" class="icon-btn" id="chat-new-dm" title="New message" aria-label="New message">${icon("edit", "icon-sm")}</button>
            <button type="button" class="icon-btn" id="chat-new-group" title="New group chat" aria-label="New group chat">${icon("users", "icon-sm")}</button>
          </div>
        </div>
        <div style="padding:8px 12px;border-bottom:1px solid var(--border);">
          <input class="input" id="conv-search" type="search" placeholder="Search conversations..." style="min-height:36px;padding:6px 10px;" />
        </div>
        <div class="chat-list-scroll" id="conv-list"><div class="loading-row">Loading chats...</div></div>
      </section>

      <section class="chat-thread-pane" id="chat-thread-pane">
        <div class="empty-state" style="margin:auto;border:0;background:transparent;">
          <span class="empty-icon">${icon("chat")}</span>
          <h3>Select a conversation</h3>
          <p>Start a direct chat, create a creator group, or open a project workspace chat.</p>
        </div>
      </section>
    </div>
  `;

  const shell = container.querySelector("#chat-shell");
  const convListEl = container.querySelector("#conv-list");
  const threadPane = container.querySelector("#chat-thread-pane");

  const presenceMap = new Map();
  const watchedPresence = new Set();

  function watchPresence(uid) {
    if (!uid || uid === state.user.uid || watchedPresence.has(uid)) return;
    watchedPresence.add(uid);
    registerRouteListener(onSnapshot(doc(db, "userPresence", uid), (s) => {
      presenceMap.set(uid, s.exists() ? !!s.data().online : false);
      drawConvList();
    }, () => {}));
  }

  async function drawConvList() {
    const filtered = conversations.filter((c) => {
      if (!convSearch) return true;
      return (c._displayName || "").toLowerCase().includes(convSearch);
    });
    if (!filtered.length) {
      convListEl.innerHTML = `<div class="loading-row">No conversations yet. Start a new message above.</div>`;
      return;
    }
    convListEl.innerHTML = filtered.map((c) => {
      const unread = Number((c.unreadCounts && c.unreadCounts[state.user.uid]) || 0);
      const isOnline = c.type === "direct" && presenceMap.get(c._otherUid);
      return `
        <button type="button" class="conv-row ${activeConv?.id === c.id ? "active" : ""}" data-conv="${esc(c.id)}">
          <span class="presence-wrap">
            ${renderAvatar({ displayName: c._displayName, photoURL: c._displayPhoto }, "avatar-md")}
            ${isOnline ? `<span class="presence-dot" title="Online"></span>` : ""}
          </span>
          <span class="conv-meta">
            <span class="conv-top">
              <span class="conv-name">${esc(c._displayName || "Conversation")}</span>
              <span class="conv-time">${esc(timeAgo(c.lastMessageAt))}</span>
            </span>
            <span class="conv-preview">${esc(c.lastMessage || "No messages yet")}</span>
          </span>
          ${unread > 0 ? `<span class="nav-count">${unread}</span>` : ""}
        </button>
      `;
    }).join("");

    convListEl.querySelectorAll("[data-conv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = conversations.find((x) => x.id === btn.dataset.conv);
        if (found) openConversation(found);
      });
    });
  }

  async function hydrateConversations(raw) {
    const out = [];
    for (const c of raw) {
      if (c.type === "direct") {
        const otherUid = (c.participantIds || []).find((u) => u !== state.user.uid);
        const p = await getUserProfile(otherUid);
        c._otherUid = otherUid;
        c._displayName = p?.displayName || "Creator";
        c._displayPhoto = p?.photoURL || "";
        watchPresence(otherUid);
      } else {
        c._displayName = c.title || (c.type === "project" ? "Project chat" : "Group chat");
        c._displayPhoto = c.imageUrl || "";
      }
      out.push(c);
    }
    conversations = out.sort((a, b) => (b.lastMessageAt?.seconds || 0) - (a.lastMessageAt?.seconds || 0));
    drawConvList();

    if (initialConvId) {
      const target = conversations.find((c) => c.id === initialConvId);
      if (target) {
        initialConvId = null;
        openConversation(target);
      }
    }
  }

  function clearThreadListeners() {
    if (msgUnsub) { msgUnsub(); msgUnsub = null; }
    if (typingUnsub) { typingUnsub(); typingUnsub = null; }
  }
  registerRouteListener(clearThreadListeners);

  async function openConversation(conv) {
    clearThreadListeners();
    activeConv = conv;
    replyTarget = null;
    editingMsgId = null;
    msgSearch = "";
    shell.classList.add("thread-open");
    drawConvList();

    // Clear unread count for me
    if ((conv.unreadCounts?.[state.user.uid] || 0) > 0) {
      updateDoc(doc(db, "conversations", conv.id), {
        [`unreadCounts.${state.user.uid}`]: 0
      }).catch(() => {});
    }

    const isGroup = conv.type === "group";
    threadPane.innerHTML = `
      <div class="chat-thread-head">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <button type="button" class="icon-btn" id="chat-back-btn" aria-label="Back to conversations">${icon("back", "icon-sm")}</button>
          ${renderAvatar({ displayName: conv._displayName, photoURL: conv._displayPhoto }, "avatar-sm")}
          <div style="min-width:0;">
            <div class="conv-name">${esc(conv._displayName)}</div>
            <div class="meta-line" id="thread-sub">${conv.type === "direct" ? (presenceMap.get(conv._otherUid) ? "Online" : "Direct message") : `${(conv.participantIds || []).length} members`}</div>
          </div>
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="icon-btn" id="chat-msg-search-btn" title="Search messages" aria-label="Search messages">${icon("search", "icon-sm")}</button>
          ${conv.type === "direct" ? `
            <button type="button" class="icon-btn" id="call-audio-btn" title="Audio call" aria-label="Audio call">${icon("phone", "icon-sm")}</button>
            <button type="button" class="icon-btn" id="call-video-btn" title="Video call" aria-label="Video call">${icon("video", "icon-sm")}</button>
          ` : ""}
          ${isGroup ? `<button type="button" class="icon-btn" id="group-manage-btn" title="Manage group" aria-label="Manage group">${icon("settings", "icon-sm")}</button>` : ""}
        </div>
      </div>

      <div id="chat-search-bar" style="padding:8px 14px;border-bottom:1px solid var(--border);background:var(--card);" hidden>
        <input class="input" id="msg-search-input" type="search" placeholder="Search in this conversation..." style="min-height:36px;padding:6px 10px;" />
      </div>
      <div id="pinned-slot"></div>
      <div class="chat-messages" id="chat-messages"><div class="loading-row">Loading messages...</div></div>
      <div class="typing-bar" id="typing-bar"></div>
      <div id="chat-upload-prog" style="padding:0 14px;"></div>
      <div class="chat-composer-reply" id="reply-bar" hidden>
        <span id="reply-bar-text"></span>
        <button type="button" class="inline-link" id="reply-cancel">Cancel</button>
      </div>
      <form class="chat-composer" id="chat-form">
        <label class="icon-btn" title="Attach image, video, or document" style="cursor:pointer;">
          ${icon("image", "icon-sm")}
          <input type="file" id="chat-file-input" hidden accept="image/*,video/*,.pdf,.doc,.docx,.txt,.zip" />
        </label>
        <button type="button" class="icon-btn" id="chat-voice-btn" title="Record voice note" aria-label="Voice message">${icon("mic", "icon-sm")}</button>
        <button type="button" class="icon-btn" id="chat-emoji-btn" title="Emoji" aria-label="Insert emoji">${icon("smile", "icon-sm")}</button>
        <input class="input" id="chat-input" placeholder="Write a message..." autocomplete="off" style="min-height:40px;" />
        <button type="submit" class="btn btn-primary btn-sm" aria-label="Send message">${icon("send", "icon-sm")}</button>
      </form>
    `;

    const msgsEl = threadPane.querySelector("#chat-messages");
    const typingEl = threadPane.querySelector("#typing-bar");
    const pinnedSlot = threadPane.querySelector("#pinned-slot");
    const inputEl = threadPane.querySelector("#chat-input");
    const replyBar = threadPane.querySelector("#reply-bar");
    const replyBarText = threadPane.querySelector("#reply-bar-text");

    threadPane.querySelector("#chat-back-btn").addEventListener("click", () => {
      shell.classList.remove("thread-open");
    });

    threadPane.querySelector("#chat-msg-search-btn").addEventListener("click", () => {
      const sb = threadPane.querySelector("#chat-search-bar");
      sb.hidden = !sb.hidden;
      if (!sb.hidden) threadPane.querySelector("#msg-search-input").focus();
    });
    threadPane.querySelector("#msg-search-input").addEventListener("input", (e) => {
      msgSearch = e.target.value.trim().toLowerCase();
      drawMessages();
    });

    threadPane.querySelector("#call-audio-btn")?.addEventListener("click", () => startWebRTCCall(conv._otherUid, conv._displayName, "audio"));
    threadPane.querySelector("#call-video-btn")?.addEventListener("click", () => startWebRTCCall(conv._otherUid, conv._displayName, "video"));
    threadPane.querySelector("#group-manage-btn")?.addEventListener("click", () => openManageGroupModal(conv));

    threadPane.querySelector("#reply-cancel").addEventListener("click", () => {
      replyTarget = null;
      editingMsgId = null;
      replyBar.hidden = true;
    });

    threadPane.querySelector("#chat-emoji-btn").addEventListener("click", () => {
      openModal({
        title: "Insert emoji",
        size: "sm",
        body: `<div class="emoji-grid">${EMOJIS.map((em) => `<button type="button" class="emoji-btn" data-em="${em}">${em}</button>`).join("")}</div>`,
        onMount: (el, close) => {
          el.querySelectorAll("[data-em]").forEach((b) => {
            b.addEventListener("click", () => {
              inputEl.value += b.dataset.em;
              inputEl.focus();
              close();
            });
          });
        }
      });
    });

    // Real voice message recording via MediaRecorder + Cloudinary upload
    const voiceBtn = threadPane.querySelector("#chat-voice-btn");
    voiceBtn.addEventListener("click", async () => {
      if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        voiceBtn.style.color = "";
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        return toast("Voice recording is not supported in this browser.", "error");
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordingChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recordingChunks.push(ev.data);
        };
        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(recordingChunks, { type: "audio/webm" });
          const file = new File([blob], `voice_${Date.now()}.webm`, { type: "audio/webm" });
          await sendAttachment(file, "audio");
        };
        mediaRecorder.start();
        voiceBtn.style.color = "var(--pink)";
        toast("Recording voice note... click mic again to send.", "info", 4000);
      } catch (err) {
        toast("Microphone permission denied or unavailable.", "error");
      }
    });

    async function sendAttachment(file, forceKind = null) {
      const prog = threadPane.querySelector("#chat-upload-prog");
      prog.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading ${esc(file.name)}...</span></div>`;
      try {
        const res = await uploadToCloudinary(file, {
          folder: `collab/chats/${conv.id}`,
          allowedKinds: forceKind ? [forceKind] : ["image", "video", "audio", "raw"],
          onProgress: (pct) => {
            const f = prog.querySelector(".progress-fill");
            const l = prog.querySelector(".progress-label");
            if (f) f.style.width = `${pct}%`;
            if (l) l.textContent = `Uploading ${pct}%`;
          }
        });
        prog.innerHTML = "";
        await pushMessage({ text: "", attachment: res });
      } catch (err) {
        prog.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
      }
    }

    threadPane.querySelector("#chat-file-input").addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (f) sendAttachment(f);
      e.target.value = "";
    });

    // Typing status emitter
    inputEl.addEventListener("input", () => {
      setDoc(doc(db, "typingStatus", `${conv.id}_${state.user.uid}`), {
        conversationId: conv.id,
        userId: state.user.uid,
        displayName: state.profile?.displayName || "Creator",
        typing: true,
        updatedAt: serverTimestamp()
      }).catch(() => {});
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        setDoc(doc(db, "typingStatus", `${conv.id}_${state.user.uid}`), {
          conversationId: conv.id,
          userId: state.user.uid,
          typing: false,
          updatedAt: serverTimestamp()
        }).catch(() => {});
      }, 2200);
    });

    typingUnsub = onSnapshot(
      query(collection(db, "typingStatus"), where("conversationId", "==", conv.id), where("typing", "==", true)),
      (snap) => {
        const others = snap.docs
          .map((d) => d.data())
          .filter((d) => d.userId !== state.user.uid);
        typingEl.textContent = others.length ? `${others.map((o) => o.displayName).join(", ")} is typing...` : "";
      },
      () => {}
    );

    async function pushMessage({ text, attachment = null }) {
      const p = state.profile || {};
      const msgData = {
        senderId: state.user.uid,
        senderName: p.displayName || "Creator",
        text: text || "",
        attachment: attachment || null,
        replyTo: replyTarget ? { id: replyTarget.id, text: replyTarget.text, senderName: replyTarget.senderName } : null,
        reactions: {},
        readBy: [state.user.uid],
        isPinned: false,
        edited: false,
        createdAt: serverTimestamp()
      };
      await addDoc(collection(db, "conversations", conv.id, "messages"), msgData);

      const preview = text || (attachment ? `[${attachment.kind}]` : "Message");
      const unreadUpdates = {};
      (conv.participantIds || []).forEach((uid) => {
        if (uid !== state.user.uid) {
          unreadUpdates[`unreadCounts.${uid}`] = increment(1);
          createNotification({
            recipientId: uid,
            type: "message",
            text: `sent you a message: "${preview.slice(0, 50)}"`,
            targetUrl: `#chats/${conv.id}`,
            dedupeKey: `msg_${conv.id}_${uid}`
          });
        }
      });
      await updateDoc(doc(db, "conversations", conv.id), {
        lastMessage: preview.slice(0, 120),
        lastMessageAt: serverTimestamp(),
        ...unreadUpdates
      });

      replyTarget = null;
      replyBar.hidden = true;
    }

    threadPane.querySelector("#chat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = inputEl.value.trim();
      if (!text) return;
      inputEl.value = "";
      try {
        if (editingMsgId) {
          await updateDoc(doc(db, "conversations", conv.id, "messages", editingMsgId), {
            text,
            edited: true,
            updatedAt: serverTimestamp()
          });
          editingMsgId = null;
          replyBar.hidden = true;
        } else {
          await pushMessage({ text });
        }
      } catch (err) {
        toast(err.message, "error");
      }
    });

    function drawMessages() {
      const pinned = messages.filter((m) => m.isPinned);
      pinnedSlot.innerHTML = pinned.length
        ? `<div class="pinned-banner">${icon("pin", "icon-sm")} <strong>Pinned:</strong> ${esc(pinned[pinned.length - 1].text || "Media message")}</div>`
        : "";

      const visible = msgSearch
        ? messages.filter((m) => (m.text || "").toLowerCase().includes(msgSearch))
        : messages;

      if (!visible.length) {
        msgsEl.innerHTML = `<div class="loading-row">${msgSearch ? "No matching messages." : "Say hello to start the conversation."}</div>`;
        return;
      }

      msgsEl.innerHTML = visible.map((m) => {
        const mine = m.senderId === state.user.uid;
        const att = m.attachment;
        const seenCount = (m.readBy || []).filter((u) => u !== m.senderId).length;
        const rxEntries = Object.entries(m.reactions || {}).filter(([, arr]) => Array.isArray(arr) && arr.length);

        return `
          <div class="msg-row ${mine ? "mine" : "theirs"}" data-msg-id="${esc(m.id)}">
            ${!mine && conv.type !== "direct" ? `<span class="meta-line" style="margin-bottom:2px;">${esc(m.senderName || "Creator")}</span>` : ""}
            <div class="msg-bubble">
              ${m.replyTo ? `<div class="msg-reply-ref">${esc(m.replyTo.senderName)}: ${esc((m.replyTo.text || "Attachment").slice(0, 50))}</div>` : ""}
              ${m.text ? `<div>${formatRichText(m.text)}</div>` : ""}
              ${att ? (
                att.kind === "image" ? `<img class="msg-media" src="${esc(optimizeImageUrl(att.url, 560))}" alt="Shared image" loading="lazy" />` :
                att.kind === "video" ? `<video class="msg-media" controls playsinline preload="metadata" src="${esc(getVideoStreamUrl(att.url))}"></video>` :
                att.kind === "audio" ? `<audio controls preload="metadata" src="${esc(att.url)}" style="margin-top:6px;max-width:250px;"></audio>` :
                `<a href="${esc(safeUrl(att.url))}" target="_blank" rel="noopener noreferrer" class="rich-link" style="display:inline-flex;align-items:center;gap:6px;margin-top:4px;">${icon("file", "icon-sm")} ${esc(att.originalFilename || "Document")} (${esc(formatBytes(att.bytes))})</a>`
              ) : ""}
            </div>
            ${rxEntries.length ? `
              <div class="msg-reactions">
                ${rxEntries.map(([em, users]) => `<button type="button" class="reaction-btn" data-rx="${esc(em)}">${esc(em)} ${users.length}</button>`).join("")}
              </div>
            ` : ""}
            <div class="msg-meta">
              <span>${esc(timeAgo(m.createdAt))}</span>
              ${m.edited ? `<span>· Edited</span>` : ""}
              ${mine && seenCount > 0 ? `<span>· Read</span>` : ""}
            </div>
            <div class="msg-actions">
              <button type="button" class="msg-act-btn" data-act-reply title="Reply">Reply</button>
              <button type="button" class="msg-act-btn" data-act-react title="React">React</button>
              <button type="button" class="msg-act-btn" data-act-fwd title="Forward">Forward</button>
              ${conv.type !== "direct" ? `<button type="button" class="msg-act-btn" data-act-pin>${m.isPinned ? "Unpin" : "Pin"}</button>` : ""}
              ${mine && m.text ? `<button type="button" class="msg-act-btn" data-act-edit>Edit</button>` : ""}
              ${mine ? `<button type="button" class="msg-act-btn" style="color:var(--danger);" data-act-del>Delete</button>` : ""}
            </div>
          </div>
        `;
      }).join("");

      msgsEl.scrollTop = msgsEl.scrollHeight;

      msgsEl.querySelectorAll("[data-msg-id]").forEach((row) => {
        const m = messages.find((x) => x.id === row.dataset.msgId);
        if (!m) return;

        row.querySelector("[data-act-reply]")?.addEventListener("click", () => {
          editingMsgId = null;
          replyTarget = m;
          replyBarText.textContent = `Replying to ${m.senderName}: ${(m.text || "Attachment").slice(0, 40)}`;
          replyBar.hidden = false;
          inputEl.focus();
        });
        row.querySelector("[data-act-edit]")?.addEventListener("click", () => {
          replyTarget = null;
          editingMsgId = m.id;
          inputEl.value = m.text || "";
          replyBarText.textContent = "Editing message";
          replyBar.hidden = false;
          inputEl.focus();
        });
        row.querySelector("[data-act-del]")?.addEventListener("click", async () => {
          const ok = await confirmDialog({ title: "Delete message", message: "Remove this message for everyone?", confirmLabel: "Delete", danger: true });
          if (!ok) return;
          await deleteDoc(doc(db, "conversations", conv.id, "messages", m.id));
        });
        row.querySelector("[data-act-pin]")?.addEventListener("click", () => {
          updateDoc(doc(db, "conversations", conv.id, "messages", m.id), { isPinned: !m.isPinned });
        });
        row.querySelector("[data-act-react]")?.addEventListener("click", () => {
          openModal({
            title: "React",
            size: "sm",
            body: `<div class="emoji-grid">${EMOJIS.slice(0, 8).map((em) => `<button type="button" class="emoji-btn" data-pick="${em}">${em}</button>`).join("")}</div>`,
            onMount: (el, close) => {
              el.querySelectorAll("[data-pick]").forEach((b) => {
                b.addEventListener("click", async () => {
                  const em = b.dataset.pick;
                  const cur = m.reactions?.[em] || [];
                  const next = cur.includes(state.user.uid)
                    ? cur.filter((u) => u !== state.user.uid)
                    : [...cur, state.user.uid];
                  await updateDoc(doc(db, "conversations", conv.id, "messages", m.id), {
                    [`reactions.${em}`]: next
                  });
                  close();
                });
              });
            }
          });
        });
        row.querySelector("[data-act-fwd]")?.addEventListener("click", () => openForwardModal(m, conversations));
      });
    }

    const mq = query(
      collection(db, "conversations", conv.id, "messages"),
      orderBy("createdAt", "asc"),
      limit(150)
    );
    msgUnsub = onSnapshot(mq, (snap) => {
      messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      // Mark unseen messages from others as read
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.senderId !== state.user.uid && !(data.readBy || []).includes(state.user.uid)) {
          updateDoc(d.ref, { readBy: arrayUnion(state.user.uid) }).catch(() => {});
        }
      });
      drawMessages();
    }, (err) => {
      msgsEl.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
    });
  }

  function openForwardModal(msg, convs) {
    openModal({
      title: "Forward message",
      size: "sm",
      body: convs.map((c) => `<button type="button" class="conv-row" data-fwd-to="${esc(c.id)}">${renderAvatar({ displayName: c._displayName, photoURL: c._displayPhoto }, "avatar-sm")}<span>${esc(c._displayName)}</span></button>`).join(""),
      onMount: (el, close) => {
        el.querySelectorAll("[data-fwd-to]").forEach((b) => {
          b.addEventListener("click", async () => {
            await addDoc(collection(db, "conversations", b.dataset.fwdTo, "messages"), {
              senderId: state.user.uid,
              senderName: state.profile?.displayName || "Creator",
              text: msg.text ? `Forwarded: ${msg.text}` : "",
              attachment: msg.attachment || null,
              reactions: {},
              readBy: [state.user.uid],
              isPinned: false,
              createdAt: serverTimestamp()
            });
            toast("Message forwarded.", "success");
            close();
          });
        });
      }
    });
  }

  function openNewDmModal() {
    openModal({
      title: "Start a conversation",
      size: "sm",
      body: `
        <input class="input" id="dm-search-user" placeholder="Search creators by name or username..." style="margin-bottom:12px;" />
        <div id="dm-user-results"><div class="loading-row">Loading creators...</div></div>
      `,
      onMount: async (el, close) => {
        const resEl = el.querySelector("#dm-user-results");
        const snap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(30)));
        const users = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.uid !== state.user.uid && !state.blockedIds.has(u.uid));

        const render = (term = "") => {
          const list = term ? users.filter((u) => `${u.displayName} ${u.username}`.toLowerCase().includes(term)) : users;
          resEl.innerHTML = list.length ? list.map((u) => `
            <button type="button" class="mini-user-row" style="width:100%;text-align:left;" data-pick-dm="${esc(u.uid)}">
              ${renderAvatar(u, "avatar-sm")}
              <div class="mini-user-info">
                <div class="mini-user-name">${esc(u.displayName)}</div>
                <div class="meta-line">@${esc(u.username)}</div>
              </div>
            </button>
          `).join("") : `<p class="form-hint">No matching creators found.</p>`;

          resEl.querySelectorAll("[data-pick-dm]").forEach((b) => {
            b.addEventListener("click", async () => {
              try {
                const cid = await ensureDirectConversation(b.dataset.pickDm);
                close();
                initialConvId = cid;
                const found = conversations.find((c) => c.id === cid);
                if (found) openConversation(found);
              } catch (err) {
                toast(err.message, "error");
              }
            });
          });
        };
        render();
        el.querySelector("#dm-search-user").addEventListener("input", (e) => render(e.target.value.trim().toLowerCase()));
      }
    });
  }

  function openNewGroupModal() {
    let groupImgUrl = "";
    const selected = new Set();
    openModal({
      title: "Create group chat",
      size: "md",
      body: `
        <div class="form-group">
          <label class="form-label" for="grp-name">Group name *</label>
          <input class="input" id="grp-name" maxlength="60" placeholder="e.g. Weekend Film Crew" />
        </div>
        <div class="form-group">
          <label class="form-label">Group image (optional)</label>
          <input class="input" type="file" id="grp-img" accept="image/*" />
          <div id="grp-img-prog"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Add members</label>
          <div id="grp-users" style="max-height:220px;overflow-y:auto;"><div class="loading-row">Loading creators...</div></div>
        </div>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-accent" id="grp-create">Create group</button>
      `,
      onMount: async (el, close) => {
        el.querySelector("[data-close]").addEventListener("click", close);
        const createBtn = el.querySelector("#grp-create");
        el.querySelector("#grp-img").addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          createBtn.disabled = true;
          try {
            const r = await uploadToCloudinary(f, { folder: "collab/groups", allowedKinds: ["image"] });
            groupImgUrl = r.url;
            el.querySelector("#grp-img-prog").innerHTML = `<span class="form-hint" style="color:var(--success);">Image uploaded.</span>`;
          } catch (err) {
            toast(err.message, "error");
          } finally {
            createBtn.disabled = false;
          }
        });
        const snap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(40)));
        const users = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.uid !== state.user.uid);
        el.querySelector("#grp-users").innerHTML = users.map((u) => `
          <label class="check-row" style="cursor:pointer;">
            <span style="display:flex;align-items:center;gap:8px;">${renderAvatar(u, "avatar-xs")} <span>${esc(u.displayName)} <span class="form-hint">@${esc(u.username)}</span></span></span>
            <input type="checkbox" value="${esc(u.uid)}" class="grp-mem-cb" />
          </label>
        `).join("");
        el.querySelectorAll(".grp-mem-cb").forEach((cb) => {
          cb.addEventListener("change", () => {
            if (cb.checked) selected.add(cb.value);
            else selected.delete(cb.value);
          });
        });
        createBtn.addEventListener("click", async () => {
          const title = el.querySelector("#grp-name").value.trim();
          if (title.length < 2) return toast("Enter a group name.", "error");
          const participants = Array.from(new Set([state.user.uid, ...selected]));
          const unreadCounts = {};
          participants.forEach((id) => { unreadCounts[id] = 0; });
          const ref = await addDoc(collection(db, "conversations"), {
            type: "group",
            title,
            imageUrl: groupImgUrl,
            participantIds: participants,
            adminIds: [state.user.uid],
            createdBy: state.user.uid,
            lastMessage: "Group created",
            lastMessageAt: serverTimestamp(),
            unreadCounts,
            createdAt: serverTimestamp()
          });
          selected.forEach((uid) => {
            createNotification({
              recipientId: uid,
              type: "group_invite",
              text: `added you to group "${title}"`,
              targetUrl: `#chats/${ref.id}`
            });
          });
          toast("Group created.", "success");
          close();
          initialConvId = ref.id;
        });
      }
    });
  }

  function openManageGroupModal(conv) {
    const isAdmin = (conv.adminIds || []).includes(state.user.uid) || conv.createdBy === state.user.uid;
    openModal({
      title: `Manage ${conv.title || "group"}`,
      size: "md",
      body: `<div id="gm-members"><div class="loading-row">Loading members...</div></div>`,
      footer: `<button type="button" class="btn btn-outline-danger" id="gm-leave">Leave group</button>`,
      onMount: async (el, close) => {
        const memEl = el.querySelector("#gm-members");
        const profiles = (await Promise.all((conv.participantIds || []).map((id) => getUserProfile(id)))).filter(Boolean);
        memEl.innerHTML = profiles.map((p) => {
          const pAdmin = (conv.adminIds || []).includes(p.uid) || conv.createdBy === p.uid;
          return `
            <div class="mini-user-row">
              ${renderAvatar(p, "avatar-sm")}
              <div class="mini-user-info">
                <div class="mini-user-name">${esc(p.displayName)} ${pAdmin ? `<span class="meta-accent" style="font-size:11px;">· Admin</span>` : ""}</div>
                <div class="meta-line">@${esc(p.username)}</div>
              </div>
              ${isAdmin && p.uid !== state.user.uid && p.uid !== conv.createdBy ? `
                <button type="button" class="btn btn-ghost btn-sm" data-toggle-adm="${esc(p.uid)}" data-is="${pAdmin ? "1" : "0"}">${pAdmin ? "Remove admin" : "Make admin"}</button>
                <button type="button" class="btn btn-outline-danger btn-sm" data-rm-mem="${esc(p.uid)}">Remove</button>
              ` : ""}
            </div>
          `;
        }).join("");

        memEl.querySelectorAll("[data-toggle-adm]").forEach((b) => {
          b.addEventListener("click", async () => {
            const uid = b.dataset.toggleAdm;
            await updateDoc(doc(db, "conversations", conv.id), {
              adminIds: b.dataset.is === "1" ? arrayRemove(uid) : arrayUnion(uid)
            });
            toast("Role updated.", "success");
            close();
          });
        });
        memEl.querySelectorAll("[data-rm-mem]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "conversations", conv.id), {
              participantIds: arrayRemove(b.dataset.rmMem),
              adminIds: arrayRemove(b.dataset.rmMem)
            });
            toast("Member removed.", "info");
            close();
          });
        });
        el.querySelector("#gm-leave").addEventListener("click", async () => {
          await updateDoc(doc(db, "conversations", conv.id), {
            participantIds: arrayRemove(state.user.uid),
            adminIds: arrayRemove(state.user.uid)
          });
          activeConv = null;
          close();
          toast("You left the group.", "info");
        });
      }
    });
  }

  container.querySelector("#chat-new-dm").addEventListener("click", openNewDmModal);
  container.querySelector("#chat-new-group").addEventListener("click", openNewGroupModal);
  container.querySelector("#conv-search").addEventListener("input", (e) => {
    convSearch = e.target.value.trim().toLowerCase();
    drawConvList();
  });

  const q = query(
    collection(db, "conversations"),
    where("participantIds", "array-contains", state.user.uid),
    limit(60)
  );
  registerRouteListener(onSnapshot(q, (snap) => {
    hydrateConversations(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, (err) => {
    convListEl.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
  }));
}

// ============================================================
// WebRTC 1:1 Audio & Video Calls with Firestore Signaling
// ============================================================
function cleanupCall() {
  if (callUnsub) { callUnsub(); callUnsub = null; }
  if (activeCallPeer) { try { activeCallPeer.close(); } catch {} activeCallPeer = null; }
  if (activeLocalStream) { activeLocalStream.getTracks().forEach((t) => t.stop()); activeLocalStream = null; }
  activeCallId = null;
  const root = document.getElementById("call-root");
  if (root) root.innerHTML = "";
}

function renderCallUI(label, mode, isIncoming = false, onAccept = null, onReject = null) {
  const root = document.getElementById("call-root");
  root.innerHTML = `
    <div class="call-overlay" role="dialog" aria-modal="true" aria-label="${esc(mode)} call">
      <div style="text-align:center;">
        <h2 style="margin:0 0 4px;">${esc(label)}</h2>
        <div class="meta-line" id="call-status" style="justify-content:center;color:#A4A4AE;">
          ${isIncoming ? `Incoming ${esc(mode)} call...` : "Connecting..."}
          ${!TURN_CONFIGURED ? `<span class="meta-sep">·</span><span style="color:#F59E0B;">STUN only (add TURN credentials for cross-NAT reliability)</span>` : ""}
        </div>
      </div>
      <div class="call-stage">
        <video id="call-remote" class="call-remote-video" autoplay playsinline></video>
        <video id="call-local" class="call-local-video" autoplay muted playsinline></video>
      </div>
      <div class="call-controls">
        ${isIncoming ? `
          <button type="button" class="call-btn accept" id="call-accept" title="Accept">${icon("phone")}</button>
          <button type="button" class="call-btn end" id="call-reject" title="Decline">${icon("phone-off")}</button>
        ` : `
          <button type="button" class="call-btn" id="call-mute" title="Mute microphone">${icon("mic")}</button>
          ${mode === "video" ? `<button type="button" class="call-btn" id="call-cam" title="Toggle camera">${icon("video")}</button>` : ""}
          ${mode === "video" ? `<button type="button" class="call-btn" id="call-flip" title="Switch camera">${icon("camera")}</button>` : ""}
          <button type="button" class="call-btn end" id="call-end" title="End call">${icon("phone-off")}</button>
        `}
      </div>
    </div>
  `;

  root.querySelector("#call-accept")?.addEventListener("click", () => onAccept && onAccept());
  root.querySelector("#call-reject")?.addEventListener("click", () => onReject && onReject());

  let muted = false;
  let camOff = false;
  let facing = "user";

  root.querySelector("#call-mute")?.addEventListener("click", (e) => {
    muted = !muted;
    activeLocalStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    e.currentTarget.classList.toggle("muted", muted);
  });
  root.querySelector("#call-cam")?.addEventListener("click", (e) => {
    camOff = !camOff;
    activeLocalStream?.getVideoTracks().forEach((t) => { t.enabled = !camOff; });
    e.currentTarget.classList.toggle("muted", camOff);
  });
  root.querySelector("#call-flip")?.addEventListener("click", async () => {
    facing = facing === "user" ? "environment" : "user";
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: true });
      const newTrack = next.getVideoTracks()[0];
      const sender = activeCallPeer?.getSenders().find((s) => s.track?.kind === "video");
      if (sender && newTrack) sender.replaceTrack(newTrack);
      activeLocalStream?.getVideoTracks().forEach((t) => t.stop());
      activeLocalStream = next;
      const loc = root.querySelector("#call-local");
      if (loc) loc.srcObject = next;
    } catch {
      toast("Could not switch camera on this device.", "warning");
    }
  });
  root.querySelector("#call-end")?.addEventListener("click", async () => {
    if (activeCallId) {
      updateDoc(doc(db, "calls", activeCallId), { status: "ended", endedAt: serverTimestamp() }).catch(() => {});
    }
    cleanupCall();
  });
}

async function startWebRTCCall(calleeId, calleeName, mode = "video") {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    return toast("WebRTC calling is not supported in this browser.", "error");
  }
  try {
    activeLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
    renderCallUI(calleeName, mode, false);
    document.getElementById("call-local").srcObject = activeLocalStream;

    const pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
    activeCallPeer = pc;
    activeLocalStream.getTracks().forEach((t) => pc.addTrack(t, activeLocalStream));

    const remoteStream = new MediaStream();
    pc.ontrack = (ev) => {
      ev.streams[0].getTracks().forEach((t) => remoteStream.addTrack(t));
      const rem = document.getElementById("call-remote");
      if (rem) rem.srcObject = remoteStream;
    };

    const callRef = doc(collection(db, "calls"));
    activeCallId = callRef.id;
    const callerCandidates = collection(callRef, "callerCandidates");
    pc.onicecandidate = (ev) => {
      if (ev.candidate) addDoc(callerCandidates, ev.candidate.toJSON()).catch(() => {});
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await setDoc(callRef, {
      callerId: state.user.uid,
      callerName: state.profile?.displayName || "Creator",
      calleeId,
      mode,
      status: "ringing",
      offer: { type: offer.type, sdp: offer.sdp },
      createdAt: serverTimestamp()
    });

    callUnsub = onSnapshot(callRef, (snap) => {
      const data = snap.data();
      if (!data) return;
      const statusEl = document.getElementById("call-status");
      if (data.status === "ended" || data.status === "rejected") {
        toast(`Call ${data.status}.`, "info");
        cleanupCall();
        return;
      }
      if (!pc.currentRemoteDescription && data.answer) {
        pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
        if (statusEl) statusEl.textContent = "Connected";
      }
    });

    onSnapshot(collection(callRef, "calleeCandidates"), (snap) => {
      snap.docChanges().forEach((ch) => {
        if (ch.type === "added") {
          pc.addIceCandidate(new RTCIceCandidate(ch.doc.data())).catch(() => {});
        }
      });
    });
  } catch (err) {
    toast(err.message || "Could not start call. Check camera/microphone permissions.", "error");
    cleanupCall();
  }
}

function showIncomingCallUI(callId, data) {
  activeCallId = callId;
  renderCallUI(
    data.callerName || "Incoming call",
    data.mode || "audio",
    true,
    async () => {
      try {
        activeLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: data.mode === "video" });
        renderCallUI(data.callerName || "Call", data.mode || "audio", false);
        document.getElementById("call-local").srcObject = activeLocalStream;
        const pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
        activeCallPeer = pc;
        activeLocalStream.getTracks().forEach((t) => pc.addTrack(t, activeLocalStream));
        const remoteStream = new MediaStream();
        pc.ontrack = (ev) => {
          ev.streams[0].getTracks().forEach((t) => remoteStream.addTrack(t));
          const rem = document.getElementById("call-remote");
          if (rem) rem.srcObject = remoteStream;
        };
        const callRef = doc(db, "calls", callId);
        const calleeCandidates = collection(callRef, "calleeCandidates");
        pc.onicecandidate = (ev) => {
          if (ev.candidate) addDoc(calleeCandidates, ev.candidate.toJSON()).catch(() => {});
        };
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await updateDoc(callRef, {
          status: "active",
          answer: { type: answer.type, sdp: answer.sdp }
        });
        onSnapshot(collection(callRef, "callerCandidates"), (snap) => {
          snap.docChanges().forEach((ch) => {
            if (ch.type === "added") pc.addIceCandidate(new RTCIceCandidate(ch.doc.data())).catch(() => {});
          });
        });
        callUnsub = onSnapshot(callRef, (s) => {
          if (s.data()?.status === "ended") cleanupCall();
        });
      } catch (err) {
        toast(err.message || "Could not answer call.", "error");
        cleanupCall();
      }
    },
    async () => {
      await updateDoc(doc(db, "calls", callId), { status: "rejected" }).catch(() => {});
      cleanupCall();
    }
  );
}
