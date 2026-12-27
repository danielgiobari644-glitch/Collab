// Collab — Collaboration Marketplace & Project Workspaces
import {
  db, state, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, increment, serverTimestamp,
  getUserProfile
} from "./firebase.js";
import { uploadToCloudinary, optimizeImageUrl, formatBytes } from "./cloudinary.js";
import {
  esc, safeUrl, formatRichText, formatDate, timeAgo, renderAvatar, icon,
  toast, openModal, confirmDialog, navigate, buildSearchTokens,
  COLLAB_CATEGORIES, COUNTRIES, SOCIAL_PLATFORMS
} from "./utils.js";
import { createNotification } from "./notifications.js";
import { openReportModal } from "./profile.js";

// ============================================================
// Collaboration Marketplace
// ============================================================
export function openCreateOpportunityModal(onCreated = null) {
  openModal({
    title: "Post collaboration opportunity",
    size: "lg",
    body: `
      <div class="form-group">
        <label class="form-label" for="opp-title">Title *</label>
        <input class="input" id="opp-title" maxlength="120" required placeholder="e.g. Video editor for weekly tech breakdowns" />
      </div>
      <div class="form-group">
        <label class="form-label" for="opp-desc">Description *</label>
        <textarea class="textarea" id="opp-desc" rows="4" maxlength="2500" placeholder="Describe the project, deliverables, timeline, and ideal collaborator..."></textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="opp-cat">Category</label>
          <select class="select" id="opp-cat">${COLLAB_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="opp-pay">Payment arrangement</label>
          <select class="select" id="opp-pay">
            <option value="negotiable">Negotiable</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid / Revenue share / Credit</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="opp-needed">Collaborators needed</label>
          <input class="input" type="number" min="1" max="50" id="opp-needed" value="1" />
        </div>
        <div class="form-group">
          <label class="form-label" for="opp-deadline">Deadline (optional)</label>
          <input class="input" type="date" id="opp-deadline" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="opp-skills">Required skills (comma separated)</label>
          <input class="input" id="opp-skills" placeholder="DaVinci Resolve, Color Grading" />
        </div>
        <div class="form-group">
          <label class="form-label" for="opp-platforms">Preferred platforms</label>
          <input class="input" id="opp-platforms" placeholder="YouTube, TikTok" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="opp-req">Application requirements</label>
        <input class="input" id="opp-req" maxlength="400" placeholder="e.g. Share 2 editing samples and availability" />
      </div>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-accent" id="opp-save">Publish opportunity</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      el.querySelector("#opp-save").addEventListener("click", async (e) => {
        const title = el.querySelector("#opp-title").value.trim();
        const description = el.querySelector("#opp-desc").value.trim();
        if (title.length < 3 || description.length < 10) {
          return toast("Please add a title and description.", "error");
        }
        e.currentTarget.disabled = true;
        try {
          const p = state.profile || {};
          const skills = el.querySelector("#opp-skills").value.split(",").map((s) => s.trim()).filter(Boolean);
          const platforms = el.querySelector("#opp-platforms").value.split(",").map((s) => s.trim()).filter(Boolean);
          const ref = await addDoc(collection(db, "opportunities"), {
            ownerId: state.user.uid,
            ownerName: p.displayName || "Creator",
            ownerUsername: p.username || "",
            ownerPhoto: p.photoURL || "",
            ownerCountry: p.country || "",
            title,
            description,
            category: el.querySelector("#opp-cat").value,
            requiredSkills: skills,
            preferredPlatforms: platforms,
            collaboratorsNeeded: Number(el.querySelector("#opp-needed").value) || 1,
            paymentType: el.querySelector("#opp-pay").value,
            deadline: el.querySelector("#opp-deadline").value || "",
            requirements: el.querySelector("#opp-req").value.trim(),
            status: "open",
            applicationsCount: 0,
            searchTokens: buildSearchTokens(title, description, skills, platforms),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          toast("Opportunity published!", "success");
          close();
          if (onCreated) onCreated(ref.id);
          else navigate(`opportunity/${ref.id}`);
        } catch (err) {
          toast(err.message, "error");
          e.currentTarget.disabled = false;
        }
      });
    }
  });
}

export async function renderCollaborations(container) {
  let tab = "browse"; // browse | mine | applications

  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Collaborations</h1>
          <p class="page-subtitle">Discover real creator opportunities, send proposals, and turn accepted pitches into workspaces.</p>
        </div>
        <button type="button" class="btn btn-accent btn-sm" id="collab-new-btn">${icon("plus", "icon-sm")} Post opportunity</button>
      </div>

      <div class="tabs-bar">
        <button type="button" class="tab-btn active" data-ctab="browse">Browse open</button>
        <button type="button" class="tab-btn" data-ctab="mine">My listings</button>
        <button type="button" class="tab-btn" data-ctab="applications">My applications</button>
      </div>

      <div id="collab-filters" class="filter-grid">
        <input class="input" id="cf-q" type="search" placeholder="Search title or skill..." />
        <select class="select" id="cf-cat">
          <option value="">All categories</option>
          ${COLLAB_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
        </select>
        <select class="select" id="cf-pay">
          <option value="">Any payment</option>
          <option value="paid">Paid</option>
          <option value="negotiable">Negotiable</option>
          <option value="unpaid">Unpaid</option>
        </select>
        <select class="select" id="cf-country">
          <option value="">Any country</option>
          ${COUNTRIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
        </select>
      </div>

      <div id="collab-body"><div class="loading-row">Loading opportunities...</div></div>
    </div>
  `;

  const bodyEl = container.querySelector("#collab-body");
  const filtersEl = container.querySelector("#collab-filters");

  container.querySelector("#collab-new-btn").addEventListener("click", () => {
    openCreateOpportunityModal(() => load());
  });

  async function load() {
    filtersEl.hidden = tab !== "browse";
    bodyEl.innerHTML = `<div class="loading-row">Loading...</div>`;
    try {
      if (tab === "browse") {
        const snap = await getDocs(query(collection(db, "opportunities"), orderBy("createdAt", "desc"), limit(50)));
        let opps = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o) => o.status === "open");
        const q = container.querySelector("#cf-q").value.trim().toLowerCase();
        const cat = container.querySelector("#cf-cat").value;
        const pay = container.querySelector("#cf-pay").value;
        const country = container.querySelector("#cf-country").value;

        if (q) opps = opps.filter((o) => `${o.title} ${o.description} ${(o.requiredSkills || []).join(" ")}`.toLowerCase().includes(q));
        if (cat) opps = opps.filter((o) => o.category === cat);
        if (pay) opps = opps.filter((o) => o.paymentType === pay);
        if (country) opps = opps.filter((o) => o.ownerCountry === country);

        if (!opps.length) {
          bodyEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("briefcase")}</span><h3>No open opportunities match</h3><p>Publish your own collaboration call to find creative partners.</p><button class="btn btn-primary" id="emp-opp-btn">Post opportunity</button></div>`;
          bodyEl.querySelector("#emp-opp-btn")?.addEventListener("click", () => openCreateOpportunityModal(() => load()));
          return;
        }
        bodyEl.innerHTML = `<div class="card-grid">${opps.map((o) => `
          <article class="creator-card">
            <div class="creator-card-name"><a href="#opportunity/${esc(o.id)}">${esc(o.title)}</a></div>
            <div class="meta-line">
              <span>${esc(o.category)}</span><span class="meta-sep">·</span>
              <span class="meta-accent">${esc(o.paymentType)}</span>
              ${o.ownerCountry ? `<span class="meta-sep">·</span><span>${esc(o.ownerCountry)}</span>` : ""}
            </div>
            <p class="creator-card-bio">${esc(o.description)}</p>
            ${(o.requiredSkills || []).length ? `<div class="meta-line">${esc(o.requiredSkills.slice(0, 3).join(" · "))}</div>` : ""}
            <div class="meta-line"><span>By ${esc(o.ownerName || "Creator")}</span><span class="meta-sep">·</span><span>${o.applicationsCount || 0} applicants</span></div>
            <div class="creator-card-actions">
              <a href="#opportunity/${esc(o.id)}" class="btn btn-primary btn-sm" style="flex:1;">View &amp; apply</a>
            </div>
          </article>
        `).join("")}</div>`;
      } else if (tab === "mine") {
        const snap = await getDocs(query(collection(db, "opportunities"), where("ownerId", "==", state.user.uid), limit(40)));
        const opps = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!opps.length) {
          bodyEl.innerHTML = `<div class="empty-state"><h3>No listings yet</h3><p>Create a collaboration opportunity to invite proposals.</p></div>`;
          return;
        }
        bodyEl.innerHTML = opps.map((o) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">
              <div>
                <h3 style="margin:0 0 4px;"><a href="#opportunity/${esc(o.id)}">${esc(o.title)}</a></h3>
                <div class="meta-line"><span>${esc(o.category)}</span><span class="meta-sep">·</span><span>${esc(o.status)}</span><span class="meta-sep">·</span><span>${o.applicationsCount || 0} applicants</span></div>
              </div>
              <a href="#opportunity/${esc(o.id)}" class="btn btn-secondary btn-sm">Review applicants</a>
            </div>
          </div>
        `).join("");
      } else if (tab === "applications") {
        const snap = await getDocs(query(collection(db, "applications"), where("applicantId", "==", state.user.uid), limit(40)));
        const apps = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!apps.length) {
          bodyEl.innerHTML = `<div class="empty-state"><h3>No applications sent</h3><p>Browse open opportunities and pitch your skills to collaborate.</p></div>`;
          return;
        }
        bodyEl.innerHTML = apps.map((a) => `
          <div class="card">
            <h3 style="margin:0 0 4px;"><a href="#opportunity/${esc(a.opportunityId)}">${esc(a.opportunityTitle || "Opportunity")}</a></h3>
            <div class="meta-line">
              <span class="meta-${a.status === "accepted" ? "success" : a.status === "rejected" ? "danger" : a.status === "shortlisted" ? "accent" : "strong"}">${esc(a.status)}</span>
              <span class="meta-sep">·</span>
              <span>Applied ${esc(timeAgo(a.createdAt))}</span>
            </div>
            <p style="font-size:14px;color:var(--text-secondary);margin:8px 0 0;">${esc(a.proposal || "")}</p>
          </div>
        `).join("");
      }
    } catch (err) {
      bodyEl.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
    }
  }

  container.querySelectorAll("[data-ctab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll("[data-ctab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      tab = btn.dataset.ctab;
      load();
    });
  });

  filtersEl.querySelectorAll("input,select").forEach((el) => el.addEventListener("input", () => load()));
  load();
}

export async function renderOpportunityDetail(container, oppId) {
  container.innerHTML = `<div class="page-container"><div class="loading-row">Loading opportunity...</div></div>`;
  try {
    const snap = await getDoc(doc(db, "opportunities", oppId));
    if (!snap.exists()) {
      container.innerHTML = `<div class="page-container"><div class="empty-state"><h3>Opportunity not found</h3><button class="btn btn-primary" onclick="location.hash='#collaborations'">Back to Collaborations</button></div></div>`;
      return;
    }
    const opp = { id: snap.id, ...snap.data() };
    const isOwner = opp.ownerId === state.user.uid;
    const myAppSnap = isOwner ? null : await getDoc(doc(db, "applications", `${oppId}_${state.user.uid}`));
    const alreadyApplied = myAppSnap && myAppSnap.exists();

    container.innerHTML = `
      <div class="page-container">
        <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#collaborations'" style="margin-bottom:12px;">${icon("back", "icon-sm")} All opportunities</button>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div>
              <h1 class="page-title" style="font-size:22px;">${esc(opp.title)}</h1>
              <div class="meta-line" style="margin-top:6px;">
                <span>${esc(opp.category)}</span><span class="meta-sep">·</span>
                <span class="meta-accent">${esc(opp.paymentType)}</span><span class="meta-sep">·</span>
                <span>${esc(opp.status)}</span>
                ${opp.deadline ? `<span class="meta-sep">·</span><span>Due ${esc(opp.deadline)}</span>` : ""}
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="opp-save-bm">${icon("bookmark", "icon-sm")} Save</button>
              ${isOwner ? `<button type="button" class="btn btn-outline-danger btn-sm" id="opp-close-btn">${opp.status === "open" ? "Close listing" : "Reopen"}</button>` : `<button type="button" class="icon-btn" id="opp-report-btn" aria-label="Report opportunity">${icon("flag", "icon-sm")}</button>`}
            </div>
          </div>

          <p class="post-text" style="margin-top:14px;">${formatRichText(opp.description)}</p>
          ${(opp.requiredSkills || []).length ? `<div class="meta-line" style="margin-bottom:8px;"><span class="meta-strong">Required skills:</span> <span>${esc(opp.requiredSkills.join(" · "))}</span></div>` : ""}
          ${(opp.preferredPlatforms || []).length ? `<div class="meta-line" style="margin-bottom:8px;"><span class="meta-strong">Platforms:</span> <span>${esc(opp.preferredPlatforms.join(" · "))}</span></div>` : ""}
          ${opp.requirements ? `<div class="meta-line" style="margin-bottom:8px;"><span class="meta-strong">Requirements:</span> <span>${esc(opp.requirements)}</span></div>` : ""}
          <div class="meta-line" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">
            <a href="#profile/${esc(opp.ownerId)}" class="post-author-link">${renderAvatar({ displayName: opp.ownerName, photoURL: opp.ownerPhoto }, "avatar-xs")} <span>${esc(opp.ownerName || "Creator")}</span></a>
            <span class="meta-sep">·</span><span>${opp.collaboratorsNeeded || 1} needed</span>
            <span class="meta-sep">·</span><span>${opp.applicationsCount || 0} applicants</span>
          </div>
        </div>

        ${isOwner ? `<div id="opp-applicants" style="margin-top:16px;"><div class="loading-row">Loading applicants...</div></div>` : `
          <div class="card" style="margin-top:16px;">
            <h3 style="margin:0 0 10px;font-size:16px;">Apply to collaborate</h3>
            ${alreadyApplied ? `
              <div class="notice-bar notice-success"><span>You have already applied. Status: <strong>${esc(myAppSnap.data().status)}</strong></span></div>
            ` : opp.status !== "open" ? `
              <p class="form-hint">This opportunity is closed to new applications.</p>
            ` : `
              <form id="apply-form">
                <div class="form-group">
                  <label class="form-label" for="app-proposal">Your proposal *</label>
                  <textarea class="textarea" id="app-proposal" required rows="4" maxlength="1500" placeholder="Share why you're a great fit, relevant work, and availability..."></textarea>
                </div>
                <div class="form-group">
                  <label class="form-label" for="app-link">Portfolio or sample link (optional)</label>
                  <input class="input" type="url" id="app-link" placeholder="https://..." />
                </div>
                <button type="submit" class="btn btn-accent">Submit application</button>
              </form>
            `}
          </div>
        `}
      </div>
    `;

    container.querySelector("#opp-save-bm").addEventListener("click", async () => {
      await setDoc(doc(db, "savedPosts", `${state.user.uid}_opportunity_${oppId}`), {
        userId: state.user.uid,
        itemType: "opportunity",
        itemId: oppId,
        title: opp.title,
        subtitle: `${opp.category} · ${opp.paymentType}`,
        createdAt: serverTimestamp()
      });
      toast("Opportunity saved.", "success");
    });

    container.querySelector("#opp-report-btn")?.addEventListener("click", () => {
      openReportModal("opportunity", oppId, opp.title);
    });

    container.querySelector("#opp-close-btn")?.addEventListener("click", async () => {
      const next = opp.status === "open" ? "closed" : "open";
      await updateDoc(doc(db, "opportunities", oppId), { status: next, updatedAt: serverTimestamp() });
      toast(`Listing marked ${next}.`, "info");
      renderOpportunityDetail(container, oppId);
    });

    container.querySelector("#apply-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const proposal = container.querySelector("#app-proposal").value.trim();
      if (proposal.length < 10) return toast("Please write a short proposal (10+ characters).", "error");
      try {
        const p = state.profile || {};
        await setDoc(doc(db, "applications", `${oppId}_${state.user.uid}`), {
          opportunityId: oppId,
          opportunityTitle: opp.title,
          opportunityOwnerId: opp.ownerId,
          applicantId: state.user.uid,
          applicantName: p.displayName || "Creator",
          applicantUsername: p.username || "",
          applicantPhoto: p.photoURL || "",
          proposal,
          portfolioLink: safeUrl(container.querySelector("#app-link").value.trim()),
          status: "pending",
          createdAt: serverTimestamp()
        });
        await updateDoc(doc(db, "opportunities", oppId), { applicationsCount: increment(1), updatedAt: serverTimestamp() });
        createNotification({
          recipientId: opp.ownerId,
          type: "collab_proposal",
          text: `applied to "${opp.title}"`,
          targetUrl: `#opportunity/${oppId}`
        });
        toast("Application submitted!", "success");
        renderOpportunityDetail(container, oppId);
      } catch (err) {
        toast(err.message, "error");
      }
    });

    if (isOwner) {
      const appWrap = container.querySelector("#opp-applicants");
      const appsSnap = await getDocs(query(collection(db, "applications"), where("opportunityId", "==", oppId), orderBy("createdAt", "desc"), limit(50)));
      const apps = appsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!apps.length) {
        appWrap.innerHTML = `<div class="empty-state"><h3>No applicants yet</h3><p>When creators apply, their proposals and profiles appear here.</p></div>`;
      } else {
        appWrap.innerHTML = `<h2 class="section-heading">Applicants (${apps.length})</h2>` + apps.map((a) => `
          <div class="card" data-app-id="${esc(a.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <a href="#profile/${esc(a.applicantId)}" class="post-author-link">
                ${renderAvatar({ displayName: a.applicantName, photoURL: a.applicantPhoto }, "avatar-sm")}
                <div>
                  <div class="post-author-name">${esc(a.applicantName)}</div>
                  <div class="meta-line"><span>@${esc(a.applicantUsername)}</span><span class="meta-sep">·</span><span class="meta-accent">${esc(a.status)}</span></div>
                </div>
              </a>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" data-app-act="shortlisted">Shortlist</button>
                <button type="button" class="btn btn-primary btn-sm" data-app-act="accepted">Accept</button>
                <button type="button" class="btn btn-outline-danger btn-sm" data-app-act="rejected">Reject</button>
                <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#chats?dm=${esc(a.applicantId)}'">Message</button>
              </div>
            </div>
            <p style="font-size:14px;color:var(--text-secondary);margin:10px 0 0;">${esc(a.proposal)}</p>
            ${a.portfolioLink ? `<div class="meta-line" style="margin-top:6px;"><a class="rich-link" href="${esc(safeUrl(a.portfolioLink))}" target="_blank" rel="noopener noreferrer">View sample / portfolio</a></div>` : ""}
            ${a.status === "accepted" ? `<div style="margin-top:10px;"><button type="button" class="btn btn-accent btn-sm" data-launch-proj="${esc(a.applicantId)}">Start project workspace</button></div>` : ""}
          </div>
        `).join("");

        appWrap.querySelectorAll("[data-app-act]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const card = btn.closest("[data-app-id]");
            const app = apps.find((x) => x.id === card.dataset.appId);
            const nextStatus = btn.dataset.appAct;
            await updateDoc(doc(db, "applications", app.id), { status: nextStatus, updatedAt: serverTimestamp() });
            createNotification({
              recipientId: app.applicantId,
              type: "application_decision",
              text: `marked your application for "${opp.title}" as ${nextStatus}`,
              targetUrl: `#opportunity/${oppId}`
            });
            toast(`Applicant ${nextStatus}.`, "success");
            renderOpportunityDetail(container, oppId);
          });
        });

        appWrap.querySelectorAll("[data-launch-proj]").forEach((btn) => {
          btn.addEventListener("click", () => {
            openCreateProjectModal({
              defaultName: opp.title,
              defaultDesc: opp.description,
              inviteUid: btn.dataset.launchProj
            });
          });
        });
      }
    }
  } catch (err) {
    container.innerHTML = `<div class="page-container"><div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div></div>`;
  }
}

// ============================================================
// Collaboration Project Workspaces
// ============================================================
export function openCreateProjectModal({ defaultName = "", defaultDesc = "", inviteUid = null } = {}) {
  let coverUrl = "";
  openModal({
    title: "Create project workspace",
    size: "md",
    body: `
      <div class="form-group">
        <label class="form-label" for="pr-name">Project name *</label>
        <input class="input" id="pr-name" value="${esc(defaultName)}" maxlength="100" required placeholder="e.g. Documentary Short Film" />
      </div>
      <div class="form-group">
        <label class="form-label" for="pr-desc">Description</label>
        <textarea class="textarea" id="pr-desc" rows="3" maxlength="1500">${esc(defaultDesc)}</textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="pr-status">Status</label>
          <select class="select" id="pr-status">
            <option value="planning">Planning</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="pr-deadline">Deadline</label>
          <input class="input" type="date" id="pr-deadline" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Cover image (optional)</label>
        <input class="input" type="file" id="pr-cover" accept="image/*" />
        <div id="pr-cover-prog"></div>
      </div>
      <label class="check-row">
        <span><strong>Discoverable overview</strong><br><span class="form-hint">Allow others to discover this project title in search (tasks, chat, and files remain private to members).</span></span>
        <input type="checkbox" id="pr-disc" />
      </label>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-accent" id="pr-save">Create workspace</button>
    `,
    onMount: (el, close) => {
      el.querySelector("[data-close]").addEventListener("click", close);
      const saveBtn = el.querySelector("#pr-save");
      el.querySelector("#pr-cover").addEventListener("change", async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        saveBtn.disabled = true;
        try {
          const r = await uploadToCloudinary(f, { folder: "collab/projects", allowedKinds: ["image"] });
          coverUrl = r.url;
          el.querySelector("#pr-cover-prog").innerHTML = `<span class="form-hint" style="color:var(--success);">Cover uploaded.</span>`;
        } catch (err) {
          toast(err.message, "error");
        } finally {
          saveBtn.disabled = false;
        }
      });

      saveBtn.addEventListener("click", async () => {
        const name = el.querySelector("#pr-name").value.trim();
        if (name.length < 2) return toast("Enter a project name.", "error");
        saveBtn.disabled = true;
        try {
          const participantIds = inviteUid ? [state.user.uid, inviteUid] : [state.user.uid];
          // Create linked project chat conversation
          const convRef = await addDoc(collection(db, "conversations"), {
            type: "project",
            title: `${name} — Chat`,
            participantIds,
            adminIds: [state.user.uid],
            createdBy: state.user.uid,
            lastMessage: "Project workspace created",
            lastMessageAt: serverTimestamp(),
            unreadCounts: {},
            createdAt: serverTimestamp()
          });

          const prRef = await addDoc(collection(db, "projects"), {
            name,
            description: el.querySelector("#pr-desc").value.trim(),
            coverUrl,
            ownerId: state.user.uid,
            status: el.querySelector("#pr-status").value,
            deadline: el.querySelector("#pr-deadline").value || "",
            isDiscoverable: el.querySelector("#pr-disc").checked,
            chatConversationId: convRef.id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });

          await setDoc(doc(db, "projectMembers", `${prRef.id}_${state.user.uid}`), {
            projectId: prRef.id,
            userId: state.user.uid,
            role: "owner",
            joinedAt: serverTimestamp()
          });

          if (inviteUid) {
            await setDoc(doc(db, "projectMembers", `${prRef.id}_${inviteUid}`), {
              projectId: prRef.id,
              userId: inviteUid,
              role: "member",
              joinedAt: serverTimestamp()
            });
            createNotification({
              recipientId: inviteUid,
              type: "project_update",
              text: `invited you to project workspace "${name}"`,
              targetUrl: `#project/${prRef.id}`
            });
          }

          toast("Workspace created!", "success");
          close();
          navigate(`project/${prRef.id}`);
        } catch (err) {
          toast(err.message, "error");
          saveBtn.disabled = false;
        }
      });
    }
  });
}

export async function renderProjects(container) {
  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Projects</h1>
          <p class="page-subtitle">Shared collaboration workspaces with tasks, files, updates, and project chat.</p>
        </div>
        <button type="button" class="btn btn-accent btn-sm" id="new-proj-btn">${icon("plus", "icon-sm")} New workspace</button>
      </div>
      <div id="projects-grid"><div class="loading-row">Loading workspaces...</div></div>
    </div>
  `;
  container.querySelector("#new-proj-btn").addEventListener("click", () => openCreateProjectModal());

  const grid = container.querySelector("#projects-grid");
  try {
    const memSnap = await getDocs(query(collection(db, "projectMembers"), where("userId", "==", state.user.uid), limit(50)));
    const projIds = memSnap.docs.map((d) => d.data().projectId);
    if (!projIds.length) {
      grid.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("folder")}</span><h3>No project workspaces yet</h3><p>Create a workspace to manage tasks, files, and updates with collaborators.</p><button class="btn btn-primary" id="emp-pr-btn">Create workspace</button></div>`;
      grid.querySelector("#emp-pr-btn")?.addEventListener("click", () => openCreateProjectModal());
      return;
    }
    const projects = (await Promise.all(projIds.map((id) => getDoc(doc(db, "projects", id))))).filter((s) => s.exists()).map((s) => ({ id: s.id, ...s.data() }));
    grid.innerHTML = `<div class="card-grid">${projects.map((p) => `
      <article class="creator-card">
        ${p.coverUrl ? `<img class="cover-thumb" src="${esc(optimizeImageUrl(p.coverUrl, 600))}" alt="${esc(p.name)}" />` : `<div class="cover-placeholder">${esc(p.status || "Workspace")}</div>`}
        <div class="creator-card-name"><a href="#project/${esc(p.id)}">${esc(p.name)}</a></div>
        <div class="meta-line"><span>${esc(p.status)}</span>${p.deadline ? `<span class="meta-sep">·</span><span>Due ${esc(p.deadline)}</span>` : ""}</div>
        <p class="creator-card-bio">${esc(p.description || "")}</p>
        <a href="#project/${esc(p.id)}" class="btn btn-secondary btn-sm">Open workspace</a>
      </article>
    `).join("")}</div>`;
  } catch (err) {
    grid.innerHTML = `<div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div>`;
  }
}

export async function renderProjectDetail(container, projectId) {
  container.innerHTML = `<div class="page-container-wide"><div class="loading-row">Loading workspace...</div></div>`;
  try {
    const snap = await getDoc(doc(db, "projects", projectId));
    if (!snap.exists()) {
      container.innerHTML = `<div class="page-container"><div class="empty-state"><h3>Workspace not found</h3><button class="btn btn-primary" onclick="location.hash='#projects'">Back to Projects</button></div></div>`;
      return;
    }
    const proj = { id: snap.id, ...snap.data() };
    const memSnap = await getDocs(query(collection(db, "projectMembers"), where("projectId", "==", projectId)));
    const members = memSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const myMem = members.find((m) => m.userId === state.user.uid);
    const isAdmin = myMem && ["owner", "admin"].includes(myMem.role);
    const isMember = !!myMem;

    let tab = "tasks";

    container.innerHTML = `
      <div class="page-container-wide">
        <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#projects'" style="margin-bottom:10px;">${icon("back", "icon-sm")} All projects</button>
        <div class="card" style="margin-bottom:16px;">
          ${proj.coverUrl ? `<img class="cover-thumb" style="height:160px;" src="${esc(optimizeImageUrl(proj.coverUrl, 1200))}" alt="${esc(proj.name)}" />` : ""}
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div>
              <h1 class="page-title" style="font-size:22px;">${esc(proj.name)}</h1>
              <div class="meta-line" style="margin-top:4px;">
                <span class="meta-accent">${esc(proj.status)}</span>
                <span class="meta-sep">·</span><span>${members.length} members</span>
                ${proj.deadline ? `<span class="meta-sep">·</span><span>Due ${esc(proj.deadline)}</span>` : ""}
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${isMember && proj.chatConversationId ? `<a href="#chats/${esc(proj.chatConversationId)}" class="btn btn-primary btn-sm">${icon("chat", "icon-sm")} Project chat</a>` : ""}
              ${isAdmin ? `<select class="select" id="proj-status-sel" style="width:auto;min-height:34px;padding:4px 10px;">
                ${["planning", "active", "completed", "cancelled"].map((s) => `<option value="${s}" ${proj.status === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>` : ""}
            </div>
          </div>
          ${proj.description ? `<p style="font-size:14px;color:var(--text-secondary);margin:10px 0 0;">${esc(proj.description)}</p>` : ""}
        </div>

        ${!isMember ? `<div class="notice-bar"><span>This is a discoverable project overview. Tasks, files, updates, and chat are private to members.</span></div>` : `
          <div class="tabs-bar">
            <button type="button" class="tab-btn active" data-ptab="tasks">Tasks</button>
            <button type="button" class="tab-btn" data-ptab="files">Files</button>
            <button type="button" class="tab-btn" data-ptab="updates">Updates</button>
            <button type="button" class="tab-btn" data-ptab="members">Members</button>
          </div>
          <div id="proj-tab-body"></div>
        `}
      </div>
    `;

    container.querySelector("#proj-status-sel")?.addEventListener("change", async (e) => {
      await updateDoc(doc(db, "projects", projectId), { status: e.target.value, updatedAt: serverTimestamp() });
      toast(`Status updated to ${e.target.value}.`, "success");
    });

    if (!isMember) return;
    const bodyEl = container.querySelector("#proj-tab-body");

    const loadTab = async () => {
      bodyEl.innerHTML = `<div class="loading-row">Loading...</div>`;
      if (tab === "tasks") {
        const snap = await getDocs(query(collection(db, "projects", projectId, "tasks"), orderBy("createdAt", "desc")));
        const tasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const cols = [
          { id: "todo", label: "To do" },
          { id: "in_progress", label: "In progress" },
          { id: "completed", label: "Completed" }
        ];
        bodyEl.innerHTML = `
          <div style="display:flex;justify-content:flex-end;margin-bottom:12px;"><button type="button" class="btn btn-primary btn-sm" id="add-task-btn">${icon("plus", "icon-sm")} Add task</button></div>
          <div class="task-columns">
            ${cols.map((col) => {
              const items = tasks.filter((t) => t.status === col.id);
              return `
                <div class="task-col">
                  <div class="task-col-head"><span>${col.label}</span><span class="tabular">${items.length}</span></div>
                  ${items.length ? items.map((t) => `
                    <div class="task-card">
                      <h4>${esc(t.title)}</h4>
                      ${t.description ? `<p class="form-hint" style="margin:2px 0 6px;">${esc(t.description)}</p>` : ""}
                      <div class="meta-line" style="margin-bottom:6px;">
                        ${t.dueDate ? `<span>Due ${esc(t.dueDate)}</span>` : `<span>No due date</span>`}
                      </div>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        ${cols.filter((c) => c.id !== col.id).map((c) => `<button type="button" class="inline-link" style="font-size:12px;" data-move="${esc(t.id)}" data-to="${c.id}">→ ${c.label}</button>`).join("")}
                      </div>
                    </div>
                  `).join("") : `<p class="form-hint">No tasks</p>`}
                </div>
              `;
            }).join("")}
          </div>
        `;
        bodyEl.querySelector("#add-task-btn").addEventListener("click", () => {
          openModal({
            title: "New task",
            size: "sm",
            body: `
              <div class="form-group"><label class="form-label">Title *</label><input class="input" id="tk-title" maxlength="100" /></div>
              <div class="form-group"><label class="form-label">Description</label><textarea class="textarea" id="tk-desc" rows="2"></textarea></div>
              <div class="form-group"><label class="form-label">Due date</label><input class="input" type="date" id="tk-due" /></div>
            `,
            footer: `<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" id="tk-save">Add task</button>`,
            onMount: (el, close) => {
              el.querySelector("[data-close]").addEventListener("click", close);
              el.querySelector("#tk-save").addEventListener("click", async () => {
                const title = el.querySelector("#tk-title").value.trim();
                if (!title) return toast("Enter a task title.", "error");
                await addDoc(collection(db, "projects", projectId, "tasks"), {
                  title,
                  description: el.querySelector("#tk-desc").value.trim(),
                  dueDate: el.querySelector("#tk-due").value || "",
                  status: "todo",
                  createdBy: state.user.uid,
                  createdAt: serverTimestamp()
                });
                close();
                loadTab();
              });
            }
          });
        });
        bodyEl.querySelectorAll("[data-move]").forEach((b) => {
          b.addEventListener("click", async () => {
            await updateDoc(doc(db, "projects", projectId, "tasks", b.dataset.move), { status: b.dataset.to });
            loadTab();
          });
        });
      } else if (tab === "files") {
        const snap = await getDocs(query(collection(db, "projects", projectId, "files"), orderBy("createdAt", "desc")));
        const files = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        bodyEl.innerHTML = `
          <div class="card" style="margin-bottom:14px;">
            <label class="form-label">Upload project file (Cloudinary)</label>
            <input class="input" type="file" id="pf-upload" />
            <div id="pf-prog"></div>
          </div>
          ${files.length ? files.map((f) => `
            <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>${esc(f.name)}</strong>
                <div class="meta-line"><span>${esc(f.kind)}</span><span class="meta-sep">·</span><span>${esc(formatBytes(f.bytes))}</span><span class="meta-sep">·</span><span>${esc(timeAgo(f.createdAt))}</span></div>
              </div>
              <a class="btn btn-secondary btn-sm" href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener noreferrer">Open</a>
            </div>
          `).join("") : `<div class="empty-state"><h3>No files uploaded</h3><p>Upload scripts, graphics, videos, or reference documents.</p></div>`}
        `;
        bodyEl.querySelector("#pf-upload").addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const prog = bodyEl.querySelector("#pf-prog");
          prog.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading...</span></div>`;
          try {
            const res = await uploadToCloudinary(f, {
              folder: `collab/projects/${projectId}`,
              onProgress: (pct) => {
                prog.querySelector(".progress-fill").style.width = `${pct}%`;
                prog.querySelector(".progress-label").textContent = `Uploading ${pct}%`;
              }
            });
            await addDoc(collection(db, "projects", projectId, "files"), {
              name: res.originalFilename,
              url: res.url,
              publicId: res.publicId,
              kind: res.kind,
              bytes: res.bytes,
              uploadedBy: state.user.uid,
              createdAt: serverTimestamp()
            });
            toast("File uploaded.", "success");
            loadTab();
          } catch (err) {
            prog.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
          }
        });
      } else if (tab === "updates") {
        const snap = await getDocs(query(collection(db, "projects", projectId, "updates"), orderBy("createdAt", "desc")));
        const updates = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        bodyEl.innerHTML = `
          <form class="card" id="pu-form" style="margin-bottom:14px;">
            <textarea class="textarea" id="pu-text" rows="2" placeholder="Post a progress update for the team..." required></textarea>
            <div style="text-align:right;margin-top:8px;"><button type="submit" class="btn btn-primary btn-sm">Post update</button></div>
          </form>
          ${updates.length ? updates.map((u) => `
            <div class="card">
              <div class="meta-line"><strong>${esc(u.authorName || "Member")}</strong><span class="meta-sep">·</span><span>${esc(timeAgo(u.createdAt))}</span></div>
              <p style="margin:6px 0 0;font-size:14px;">${formatRichText(u.text)}</p>
            </div>
          `).join("") : `<div class="empty-state"><h3>No updates yet</h3></div>`}
        `;
        bodyEl.querySelector("#pu-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const text = bodyEl.querySelector("#pu-text").value.trim();
          if (!text) return;
          await addDoc(collection(db, "projects", projectId, "updates"), {
            authorId: state.user.uid,
            authorName: state.profile?.displayName || "Creator",
            text,
            createdAt: serverTimestamp()
          });
          members.filter((m) => m.userId !== state.user.uid).forEach((m) => {
            createNotification({ recipientId: m.userId, type: "project_update", text: `posted an update in "${proj.name}"`, targetUrl: `#project/${projectId}` });
          });
          loadTab();
        });
      } else if (tab === "members") {
        const profiles = (await Promise.all(members.map((m) => getUserProfile(m.userId)))).filter(Boolean);
        bodyEl.innerHTML = `
          ${isAdmin ? `<div style="display:flex;justify-content:flex-end;margin-bottom:12px;"><button type="button" class="btn btn-primary btn-sm" id="pm-invite-btn">${icon("plus", "icon-sm")} Invite member</button></div>` : ""}
          <div class="card">
            ${members.map((m) => {
              const p = profiles.find((x) => x.uid === m.userId) || { displayName: "Member", username: "" };
              return `
                <div class="mini-user-row">
                  ${renderAvatar(p, "avatar-sm")}
                  <div class="mini-user-info">
                    <div class="mini-user-name">${esc(p.displayName)}</div>
                    <div class="meta-line">@${esc(p.username)} · ${esc(m.role)}</div>
                  </div>
                  ${isAdmin && m.userId !== proj.ownerId ? `<button type="button" class="btn btn-outline-danger btn-sm" data-rm-pm="${esc(m.userId)}">Remove</button>` : ""}
                </div>
              `;
            }).join("")}
          </div>
        `;
        bodyEl.querySelector("#pm-invite-btn")?.addEventListener("click", () => {
          openModal({
            title: "Invite collaborator",
            size: "sm",
            body: `<input class="input" id="inv-handle" placeholder="Enter exact username (e.g. alex_edit)" />`,
            footer: `<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" id="inv-send">Invite</button>`,
            onMount: (el, close) => {
              el.querySelector("[data-close]").addEventListener("click", close);
              el.querySelector("#inv-send").addEventListener("click", async () => {
                const handle = el.querySelector("#inv-handle").value.trim().toLowerCase().replace(/^@/, "");
                const uSnap = await getDoc(doc(db, "usernames", handle));
                if (!uSnap.exists()) return toast("No user found with that username.", "error");
                const uid = uSnap.data().uid;
                await setDoc(doc(db, "projectMembers", `${projectId}_${uid}`), { projectId, userId: uid, role: "member", joinedAt: serverTimestamp() });
                createNotification({ recipientId: uid, type: "project_update", text: `added you to project "${proj.name}"`, targetUrl: `#project/${projectId}` });
                toast("Member added.", "success");
                close();
                renderProjectDetail(container, projectId);
              });
            }
          });
        });
        bodyEl.querySelectorAll("[data-rm-pm]").forEach((b) => {
          b.addEventListener("click", async () => {
            await deleteDoc(doc(db, "projectMembers", `${projectId}_${b.dataset.rmPm}`));
            toast("Member removed.", "info");
            renderProjectDetail(container, projectId);
          });
        });
      }
    };

    container.querySelectorAll("[data-ptab]").forEach((b) => {
      b.addEventListener("click", () => {
        container.querySelectorAll("[data-ptab]").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        tab = b.dataset.ptab;
        loadTab();
      });
    });

    loadTab();
  } catch (err) {
    container.innerHTML = `<div class="page-container"><div class="notice-bar notice-danger"><span>${esc(err.message)}</span></div></div>`;
  }
}
