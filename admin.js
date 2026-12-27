// Collab — Protected Administrative Dashboard (Firebase Custom Claim Required)
import {
  db, state, doc, getDocs, updateDoc, deleteDoc, collection, query,
  where, orderBy, limit, getCountFromServer, serverTimestamp
} from "./firebase.js";
import { esc, formatDate, timeAgo, renderAvatar, icon, toast, confirmDialog } from "./utils.js";

export async function checkAdminClaim() {
  if (!state.user) return false;
  try {
    const token = await state.user.getIdTokenResult(false);
    state.isAdmin = token.claims?.admin === true;
    return state.isAdmin;
  } catch {
    state.isAdmin = false;
    return false;
  }
}

export async function renderAdmin(container) {
  await checkAdminClaim();

  if (!state.isAdmin) {
    container.innerHTML = `
      <div class="page-container">
        <div class="empty-state">
          <span class="empty-icon">${icon("shield")}</span>
          <h3>Administrator access required</h3>
          <p>This dashboard is protected by Firebase Auth custom claims (<code>admin: true</code>) and enforced by Cloud Firestore Security Rules. Client-side emails or usernames cannot grant admin access.</p>
          <div class="card" style="text-align:left;max-width:520px;margin:16px auto 0;">
            <strong style="font-size:13px;">Provision an initial administrator</strong>
            <p class="form-hint" style="margin:6px 0 0;">Using the Firebase Admin SDK in a trusted Node.js script or Cloud Function, run:<br>
              <code style="display:block;margin-top:8px;padding:10px;background:var(--bg);border-radius:6px;overflow-x:auto;font-family:var(--font-mono);font-size:12px;">admin.auth().setCustomUserClaims("&lt;USER_UID&gt;", { admin: true })</code>
              Then sign out and sign back in to refresh your ID token.
            </p>
          </div>
        </div>
      </div>
    `;
    return;
  }

  let tab = "overview";

  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Admin dashboard</h1>
          <p class="page-subtitle">Real Firestore platform counts, user moderation, reports, and support tickets.</p>
        </div>
      </div>
      <div class="tabs-bar">
        <button type="button" class="tab-btn active" data-atab="overview">Overview</button>
        <button type="button" class="tab-btn" data-atab="users">Users</button>
        <button type="button" class="tab-btn" data-atab="reports">Reports</button>
        <button type="button" class="tab-btn" data-atab="content">Content &amp; listings</button>
        <button type="button" class="tab-btn" data-atab="tickets">Support tickets</button>
      </div>
      <div id="admin-body"><div class="loading-row">Loading admin data...</div></div>
    </div>
  `;

  const body = container.querySelector("#admin-body");

  const safeCount = async (qRef) => {
    try {
      const s = await getCountFromServer(qRef);
      return s.data().count;
    } catch {
      return "—";
    }
  };

  const loadTab = async () => {
    body.innerHTML = `<div class="loading-row">Loading...</div>`;
    try {
      if (tab === "overview") {
        const [users, posts, videos, opps, activeProj, doneProj, comms, openReports] = await Promise.all([
          safeCount(collection(db, "users")),
          safeCount(collection(db, "posts")),
          safeCount(query(collection(db, "posts"), where("type", "==", "video"))),
          safeCount(collection(db, "opportunities")),
          safeCount(query(collection(db, "projects"), where("status", "==", "active"))),
          safeCount(query(collection(db, "projects"), where("status", "==", "completed"))),
          safeCount(collection(db, "communities")),
          safeCount(query(collection(db, "reports"), where("status", "==", "open")))
        ]);
        const stats = [
          { label: "Registered users", value: users },
          { label: "Published posts", value: posts },
          { label: "Uploaded videos", value: videos },
          { label: "Opportunities", value: opps },
          { label: "Active projects", value: activeProj },
          { label: "Completed projects", value: doneProj },
          { label: "Communities", value: comms },
          { label: "Open reports", value: openReports }
        ];
        body.innerHTML = `<div class="stats-grid">${stats.map((s) => `<div class="stat-box"><div class="stat-label">${esc(s.label)}</div><div class="stat-value">${esc(s.value)}</div></div>`).join("")}</div>`;
      } else if (tab === "users") {
        const snap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(60)));
        const users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        body.innerHTML = `
          <div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>User</th><th>Handle</th><th>Country</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead>
              <tbody>
                ${users.map((u) => `
                  <tr>
                    <td>${esc(u.displayName)}</td>
                    <td>@${esc(u.username)}</td>
                    <td>${esc(u.country || "—")}</td>
                    <td><span class="meta-${u.status === "banned" ? "danger" : u.status === "suspended" ? "warning" : "success"}">${esc(u.status || "active")}</span></td>
                    <td>${esc(formatDate(u.createdAt))}</td>
                    <td style="display:flex;gap:6px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-u-status="suspended" data-uid="${esc(u.uid)}">Suspend</button>
                      <button type="button" class="btn btn-outline-danger btn-sm" data-u-status="banned" data-uid="${esc(u.uid)}">Ban</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-u-status="active" data-uid="${esc(u.uid)}">Restore</button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        `;
        body.querySelectorAll("[data-u-status]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "users", b.dataset.uid), { status: b.dataset.uStatus, updatedAt: serverTimestamp() });
            toast(`User marked ${b.dataset.uStatus}.`, "success");
            loadTab();
          });
        });
      } else if (tab === "reports") {
        const snap = await getDocs(query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(50)));
        const reps = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!reps.length) {
          body.innerHTML = `<div class="empty-state"><h3>No reports submitted</h3></div>`;
          return;
        }
        body.innerHTML = reps.map((r) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">
              <div>
                <strong>${esc(r.targetType)} report — ${esc(r.reason)}</strong>
                <div class="meta-line"><span>Target: ${esc(r.targetLabel || r.targetId)}</span><span class="meta-sep">·</span><span>${esc(r.status)}</span><span class="meta-sep">·</span><span>${esc(timeAgo(r.createdAt))}</span></div>
                ${r.details ? `<p style="font-size:13.5px;color:var(--text-secondary);margin:6px 0 0;">${esc(r.details)}</p>` : ""}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" data-rep-st="resolved" data-rid="${esc(r.id)}">Resolve</button>
                <button type="button" class="btn btn-ghost btn-sm" data-rep-st="dismissed" data-rid="${esc(r.id)}">Dismiss</button>
              </div>
            </div>
          </div>
        `).join("");
        body.querySelectorAll("[data-rep-st]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "reports", b.dataset.rid), { status: b.dataset.repSt, updatedAt: serverTimestamp() });
            loadTab();
          });
        });
      } else if (tab === "content") {
        const [pSnap, oSnap, cSnap] = await Promise.all([
          getDocs(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(20))),
          getDocs(query(collection(db, "opportunities"), orderBy("createdAt", "desc"), limit(20))),
          getDocs(query(collection(db, "communities"), orderBy("createdAt", "desc"), limit(20)))
        ]);
        body.innerHTML = `
          <h3 class="section-heading">Recent posts</h3>
          ${pSnap.docs.map((d) => {
            const p = d.data();
            return `<div class="card" style="display:flex;justify-content:space-between;gap:12px;"><div><strong>${esc(p.authorName || "Creator")}</strong><div class="meta-line">${esc((p.text || `[${p.type}]`).slice(0, 90))}</div></div><button type="button" class="btn btn-outline-danger btn-sm" data-del-col="posts" data-del-id="${esc(d.id)}">Remove</button></div>`;
          }).join("") || `<p class="form-hint">No posts.</p>`}
          <h3 class="section-heading">Recent opportunities</h3>
          ${oSnap.docs.map((d) => `<div class="card" style="display:flex;justify-content:space-between;gap:12px;"><div><strong>${esc(d.data().title)}</strong></div><button type="button" class="btn btn-outline-danger btn-sm" data-del-col="opportunities" data-del-id="${esc(d.id)}">Remove</button></div>`).join("") || `<p class="form-hint">No opportunities.</p>`}
          <h3 class="section-heading">Recent communities</h3>
          ${cSnap.docs.map((d) => `<div class="card" style="display:flex;justify-content:space-between;gap:12px;"><div><strong>${esc(d.data().name)}</strong></div><button type="button" class="btn btn-outline-danger btn-sm" data-del-col="communities" data-del-id="${esc(d.id)}">Remove</button></div>`).join("") || `<p class="form-hint">No communities.</p>`}
        `;
        body.querySelectorAll("[data-del-col]").forEach((b) => {
          b.addEventListener("click", async () => {
            const ok = await confirmDialog({ title: "Remove content", message: "Permanently remove this item?", confirmLabel: "Remove", danger: true });
            if (!ok) return;
            await deleteDoc(doc(db, b.dataset.delCol, b.dataset.delId));
            toast("Removed.", "info");
            loadTab();
          });
        });
      } else if (tab === "tickets") {
        const snap = await getDocs(query(collection(db, "supportTickets"), orderBy("createdAt", "desc"), limit(50)));
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!list.length) {
          body.innerHTML = `<div class="empty-state"><h3>No support tickets</h3></div>`;
          return;
        }
        body.innerHTML = list.map((t) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>${esc(t.subject)}</strong>
                <div class="meta-line"><span>${esc(t.type)}</span><span class="meta-sep">·</span><span>@${esc(t.username || "user")}</span><span class="meta-sep">·</span><span>${esc(t.status)}</span></div>
                <p style="font-size:13.5px;color:var(--text-secondary);margin:6px 0 0;">${esc(t.message)}</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-tk-close="${esc(t.id)}">Mark resolved</button>
            </div>
          </div>
        `).join("");
        body.querySelectorAll("[data-tk-close]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "supportTickets", b.dataset.tkClose), { status: "resolved" });
            loadTab();
          });
        });
      }
    } catch (err) {
      body.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
    }
  };

  container.querySelectorAll("[data-atab]").forEach((b) => {
    b.addEventListener("click", () => {
      container.querySelectorAll("[data-atab]").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      tab = b.dataset.atab;
      loadTab();
    });
  });
  loadTab();
}
