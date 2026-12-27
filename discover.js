// Collab — Searchable Creator, Community, Post, Video, Opportunity & Project Discovery
import {
  db, state, collection, query, where, orderBy, limit, getDocs
} from "./firebase.js";
import {
  esc, formatCount, renderAvatar, icon, debounce, toast,
  COUNTRIES, INTERESTS, CREATIVE_ROLES, SKILLS, SOCIAL_PLATFORMS
} from "./utils.js";
import { toggleFollow, sendConnectionRequest } from "./profile.js";
import { renderPostCard, bindPostCardActions, preloadUserPostReactions } from "./feed.js";

function renderCreatorCard(u) {
  const isMe = u.uid === state.user?.uid;
  const isFollowing = state.followedIds.has(u.uid);
  const roleText = (u.roles || []).slice(0, 2).join(" · ") || "Creator";
  return `
    <article class="creator-card">
      <div class="creator-card-head">
        <a href="#profile/${esc(u.uid)}">${renderAvatar(u, "avatar-md")}</a>
        <div style="min-width:0;flex:1;">
          <div class="creator-card-name"><a href="#profile/${esc(u.uid)}">${esc(u.displayName || "Creator")}</a></div>
          <div class="meta-line">
            <span>@${esc(u.username || "creator")}</span>
            ${u.country ? `<span class="meta-sep">·</span><span>${esc(u.country)}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="meta-line">
        <span>${esc(roleText)}</span>
        ${u.openToCollab ? `<span class="meta-sep">·</span><span class="meta-success">Open to collab</span>` : ""}
      </div>
      <p class="creator-card-bio">${esc(u.bio || "Exploring ideas and looking to create together on Collab.")}</p>
      <div class="meta-line">
        <span>${formatCount(u.followersCount || 0)} followers</span>
        <span class="meta-sep">·</span>
        <span>${formatCount(u.connectionsCount || 0)} connections</span>
      </div>
      ${isMe ? "" : `
        <div class="creator-card-actions">
          <button type="button" class="btn ${isFollowing ? "btn-secondary" : "btn-primary"} btn-sm" style="flex:1;" data-d-follow="${esc(u.uid)}">${isFollowing ? "Following" : "Follow"}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-d-connect="${esc(u.uid)}">Connect</button>
        </div>
      `}
    </article>
  `;
}

export async function renderDiscover(container, routeParams = new URLSearchParams()) {
  let category = routeParams.get("cat") || "creators"; // creators | communities | posts | videos | opportunities | projects
  let searchText = routeParams.get("q") || "";

  container.innerHTML = `
    <div class="page-container-wide">
      <div class="page-header">
        <div>
          <h1 class="page-title">Discover</h1>
          <p class="page-subtitle">Find creators, communities, posts, videos, opportunities, and discoverable projects.</p>
        </div>
      </div>

      <div class="search-bar">
        <span class="search-icon">${icon("search")}</span>
        <input class="input" id="disc-search" type="search" value="${esc(searchText)}" placeholder="Search names, handles, skills, communities, opportunities..." />
      </div>

      <div class="tabs-bar" role="tablist">
        <button type="button" class="tab-btn ${category === "creators" ? "active" : ""}" data-cat="creators">People &amp; Creators</button>
        <button type="button" class="tab-btn ${category === "communities" ? "active" : ""}" data-cat="communities">Communities</button>
        <button type="button" class="tab-btn ${category === "posts" ? "active" : ""}" data-cat="posts">Posts</button>
        <button type="button" class="tab-btn ${category === "videos" ? "active" : ""}" data-cat="videos">Videos</button>
        <button type="button" class="tab-btn ${category === "opportunities" ? "active" : ""}" data-cat="opportunities">Opportunities</button>
        <button type="button" class="tab-btn ${category === "projects" ? "active" : ""}" data-cat="projects">Projects</button>
      </div>

      <div class="filter-grid" id="disc-filters">
        <select class="select" id="f-country">
          <option value="">All countries</option>
          ${COUNTRIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
        </select>
        <select class="select" id="f-interest">
          <option value="">All niches</option>
          ${INTERESTS.map((i) => `<option value="${esc(i)}">${esc(i)}</option>`).join("")}
        </select>
        <select class="select" id="f-role">
          <option value="">All roles</option>
          ${CREATIVE_ROLES.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}
        </select>
        <select class="select" id="f-skill">
          <option value="">All skills</option>
          ${SKILLS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
        </select>
        <select class="select" id="f-collab">
          <option value="">Any availability</option>
          <option value="open">Open to collab</option>
        </select>
      </div>

      <div id="disc-results"><div class="loading-row">Searching Collab...</div></div>
    </div>
  `;

  const resultsEl = container.querySelector("#disc-results");
  const filtersEl = container.querySelector("#disc-filters");
  const searchInput = container.querySelector("#disc-search");

  const bindCardButtons = () => {
    resultsEl.querySelectorAll("[data-d-follow]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await toggleFollow(btn.dataset.dFollow);
        if (res !== null) {
          btn.textContent = res ? "Following" : "Follow";
          btn.className = `btn ${res ? "btn-secondary" : "btn-primary"} btn-sm`;
        }
      });
    });
    resultsEl.querySelectorAll("[data-d-connect]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await sendConnectionRequest(btn.dataset.dConnect);
          btn.textContent = "Requested";
        } catch (err) {
          toast(err.message, "error");
          btn.disabled = false;
        }
      });
    });
  };

  const runSearch = async () => {
    filtersEl.hidden = category !== "creators";
    resultsEl.innerHTML = `<div class="loading-row">Loading...</div>`;
    const term = searchText.trim().toLowerCase();
    const token = term.split(/\s+/).filter(Boolean)[0] || "";

    try {
      if (category === "creators") {
        const country = container.querySelector("#f-country").value;
        const interest = container.querySelector("#f-interest").value;
        const role = container.querySelector("#f-role").value;
        const skill = container.querySelector("#f-skill").value;
        const collab = container.querySelector("#f-collab").value;

        let q;
        if (token.length >= 2) {
          q = query(collection(db, "users"), where("searchTokens", "array-contains", token.slice(0, 6)), limit(40));
        } else {
          q = query(collection(db, "users"), orderBy("createdAt", "desc"), limit(40));
        }
        const snap = await getDocs(q);
        let users = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((u) => u.uid !== state.user.uid && !state.blockedIds.has(u.uid) && u.status !== "banned");

        if (term) {
          users = users.filter((u) =>
            `${u.displayName} ${u.username} ${u.bio} ${(u.roles || []).join(" ")} ${(u.skills || []).join(" ")}`.toLowerCase().includes(term)
          );
        }
        if (country) users = users.filter((u) => u.country === country);
        if (interest) users = users.filter((u) => (u.interests || []).includes(interest));
        if (role) users = users.filter((u) => (u.roles || []).includes(role));
        if (skill) users = users.filter((u) => (u.skills || []).includes(skill));
        if (collab === "open") users = users.filter((u) => u.openToCollab);

        if (!users.length) {
          resultsEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("users")}</span><h3>No matching creators</h3><p>Try broadening your filters or search terms. Only real registered Collab accounts appear here.</p></div>`;
          return;
        }

        // Recommendation sections when browsing without filters
        const hasFilters = term || country || interest || role || skill || collab;
        if (hasFilters) {
          resultsEl.innerHTML = `<div class="card-grid">${users.map(renderCreatorCard).join("")}</div>`;
        } else {
          const myInterests = new Set(state.profile?.interests || []);
          const myCountry = state.profile?.country || "";
          const interestMatch = users.filter((u) => (u.interests || []).some((i) => myInterests.has(i))).slice(0, 6);
          const openCollab = users.filter((u) => u.openToCollab).slice(0, 6);
          const mayKnow = users.filter((u) => myCountry && u.country === myCountry).slice(0, 6);
          const newest = users.slice(0, 6);

          resultsEl.innerHTML = `
            ${openCollab.length ? `<h2 class="section-heading">Open to collaboration</h2><div class="card-grid">${openCollab.map(renderCreatorCard).join("")}</div>` : ""}
            ${interestMatch.length ? `<h2 class="section-heading">Creators in your interests</h2><div class="card-grid">${interestMatch.map(renderCreatorCard).join("")}</div>` : ""}
            ${mayKnow.length ? `<h2 class="section-heading">People you may know (${esc(myCountry)})</h2><div class="card-grid">${mayKnow.map(renderCreatorCard).join("")}</div>` : ""}
            <h2 class="section-heading">New creators</h2>
            <div class="card-grid">${newest.map(renderCreatorCard).join("")}</div>
          `;
        }
        bindCardButtons();
      } else if (category === "communities") {
        const snap = await getDocs(query(collection(db, "communities"), where("type", "==", "public"), orderBy("membersCount", "desc"), limit(30)));
        let list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (term) list = list.filter((c) => `${c.name} ${c.description} ${c.category}`.toLowerCase().includes(term));
        if (!list.length) {
          resultsEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("users")}</span><h3>No public communities found</h3><p>Create your own community to gather creators around a shared topic.</p><button class="btn btn-primary" onclick="location.hash='#communities'">Explore communities</button></div>`;
          return;
        }
        resultsEl.innerHTML = `<div class="card-grid">${list.map((c) => `
          <article class="creator-card">
            ${c.coverUrl ? `<img class="cover-thumb" src="${esc(c.coverUrl)}" alt="${esc(c.name)}" />` : `<div class="cover-placeholder">${esc(c.category || "Community")}</div>`}
            <div class="creator-card-name"><a href="#community/${esc(c.id)}">${esc(c.name)}</a></div>
            <div class="meta-line"><span>${esc(c.category || "General")}</span><span class="meta-sep">·</span><span>${formatCount(c.membersCount || 1)} members</span></div>
            <p class="creator-card-bio">${esc(c.description || "")}</p>
            <a href="#community/${esc(c.id)}" class="btn btn-secondary btn-sm">View community</a>
          </article>
        `).join("")}</div>`;
      } else if (category === "posts" || category === "videos") {
        await preloadUserPostReactions();
        const constraints = category === "videos"
          ? [where("type", "==", "video"), where("visibility", "==", "public"), orderBy("createdAt", "desc"), limit(30)]
          : [where("visibility", "==", "public"), orderBy("createdAt", "desc"), limit(30)];
        const snap = await getDocs(query(collection(db, "posts"), ...constraints));
        let list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => !state.blockedIds.has(p.authorId));
        if (term) list = list.filter((p) => `${p.text} ${(p.tags || []).join(" ")} ${p.authorName}`.toLowerCase().includes(term));
        if (!list.length) {
          resultsEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon(category === "videos" ? "video" : "edit")}</span><h3>No ${category} found</h3><p>Try a different keyword or share new content.</p></div>`;
          return;
        }
        resultsEl.innerHTML = `<div style="max-width:720px;">${list.map((p) => renderPostCard(p)).join("")}</div>`;
        bindPostCardActions(resultsEl);
      } else if (category === "opportunities") {
        const snap = await getDocs(query(collection(db, "opportunities"), where("status", "==", "open"), orderBy("createdAt", "desc"), limit(30)));
        let list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (term) list = list.filter((o) => `${o.title} ${o.description} ${o.category}`.toLowerCase().includes(term));
        if (!list.length) {
          resultsEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("briefcase")}</span><h3>No open opportunities</h3><p>Post a collaboration opportunity to connect with editors, writers, hosts, and designers.</p><button class="btn btn-primary" onclick="location.hash='#collaborations'">Go to collaborations</button></div>`;
          return;
        }
        resultsEl.innerHTML = `<div class="card-grid">${list.map((o) => `
          <article class="creator-card">
            <div class="creator-card-name"><a href="#opportunity/${esc(o.id)}">${esc(o.title)}</a></div>
            <div class="meta-line"><span>${esc(o.category)}</span><span class="meta-sep">·</span><span class="meta-accent">${esc(o.paymentType)}</span></div>
            <p class="creator-card-bio">${esc(o.description || "")}</p>
            <a href="#opportunity/${esc(o.id)}" class="btn btn-primary btn-sm">View &amp; apply</a>
          </article>
        `).join("")}</div>`;
      } else if (category === "projects") {
        const snap = await getDocs(query(collection(db, "projects"), where("isDiscoverable", "==", true), limit(25)));
        let list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (term) list = list.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(term));
        if (!list.length) {
          resultsEl.innerHTML = `<div class="empty-state"><span class="empty-icon">${icon("folder")}</span><h3>No discoverable projects yet</h3><p>Private project workspaces are visible only to members. Mark a project discoverable to share its overview here.</p></div>`;
          return;
        }
        resultsEl.innerHTML = `<div class="card-grid">${list.map((p) => `
          <article class="creator-card">
            <div class="creator-card-name"><a href="#project/${esc(p.id)}">${esc(p.name)}</a></div>
            <div class="meta-line"><span>${esc(p.status || "active")}</span></div>
            <p class="creator-card-bio">${esc(p.description || "")}</p>
            <a href="#project/${esc(p.id)}" class="btn btn-secondary btn-sm">Open project</a>
          </article>
        `).join("")}</div>`;
      }
    } catch (err) {
      resultsEl.innerHTML = `<div class="notice-bar notice-danger"><span>Search failed: ${esc(err.message)}</span></div>`;
    }
  };

  container.querySelectorAll("[data-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll("[data-cat]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      category = btn.dataset.cat;
      runSearch();
    });
  });

  const debounced = debounce(runSearch, 280);
  searchInput.addEventListener("input", () => {
    searchText = searchInput.value;
    debounced();
  });
  filtersEl.querySelectorAll("select").forEach((s) => s.addEventListener("change", runSearch));

  runSearch();
}
