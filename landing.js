// Collab — Public Homepage (No authentication required)
import { BRAND_LOGO_URL, icon } from "./utils.js";

export const PRIVACY_POLICY_URL = "https://collab-sigma-one.vercel.app/privacy.html";

export function renderLandingPage(root, { onExplore, initialSection = "" } = {}) {
  const scrollToSection = (id) => {
    if (!id) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const target = root.querySelector(`#${id}`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  root.innerHTML = `
    <div class="lp-page">
      <!-- Subtle sweeping purple-to-magenta background ribbon -->
      <svg class="lp-bg-curves" viewBox="0 0 1440 820" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <defs>
          <linearGradient id="lpRibbonA" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#4A00B8" stop-opacity="0" />
            <stop offset="48%" stop-color="#7B1FA2" stop-opacity="0.32" />
            <stop offset="100%" stop-color="#E6007A" stop-opacity="0.58" />
          </linearGradient>
          <linearGradient id="lpRibbonB" x1="15%" y1="100%" x2="95%" y2="10%">
            <stop offset="0%" stop-color="#3A0088" stop-opacity="0" />
            <stop offset="55%" stop-color="#9C14C8" stop-opacity="0.26" />
            <stop offset="100%" stop-color="#FF0080" stop-opacity="0.46" />
          </linearGradient>
          <radialGradient id="lpRightGlow" cx="84%" cy="38%" r="42%">
            <stop offset="0%" stop-color="#D1007E" stop-opacity="0.26" />
            <stop offset="45%" stop-color="#6A00A8" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect width="1440" height="820" fill="url(#lpRightGlow)" />
        <path d="M560 820 C760 560, 960 400, 1440 245 L1440 435 C1060 505, 850 630, 695 820 Z" fill="url(#lpRibbonA)" />
        <path d="M680 820 C880 610, 1110 470, 1440 390 L1440 535 C1180 570, 990 665, 845 820 Z" fill="url(#lpRibbonB)" />
      </svg>

      <!-- Header: ONLY place on the homepage where the official logo & brand name appear -->
      <header class="lp-header" id="lp-header">
        <div class="lp-container lp-header-inner">
          <a href="./" class="lp-brand" id="lp-brand-home" aria-label="Collab Home">
            <img src="${BRAND_LOGO_URL}" alt="Collab" class="lp-brand-img" />
            <span class="lp-brand-name">Collab</span>
          </a>

          <nav class="lp-nav" aria-label="Primary navigation">
            <a href="./" class="lp-nav-link active" data-lp-nav="home">Home</a>
            <a href="#about" class="lp-nav-link" data-lp-nav="about">About</a>
            <a href="#features" class="lp-nav-link" data-lp-nav="features">Features</a>
            <a href="#help" class="lp-nav-link" data-lp-nav="help">Help</a>
            <a href="${PRIVACY_POLICY_URL}" class="lp-nav-link" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
          </nav>

          <div class="lp-header-actions">
            <button type="button" class="lp-cta-btn lp-cta-header" id="lp-header-explore">
              <span>Explore Collab</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
            <button type="button" class="lp-menu-toggle" id="lp-menu-toggle" aria-expanded="false" aria-controls="lp-mobile-drawer" aria-label="Toggle navigation menu">
              ${icon("menu", "icon-sm")}
            </button>
          </div>
        </div>

        <div class="lp-mobile-drawer" id="lp-mobile-drawer" hidden>
          <a href="./" class="lp-drawer-link active" data-lp-nav="home">Home</a>
          <a href="#about" class="lp-drawer-link" data-lp-nav="about">About</a>
          <a href="#features" class="lp-drawer-link" data-lp-nav="features">Features</a>
          <a href="#help" class="lp-drawer-link" data-lp-nav="help">Help</a>
          <a href="${PRIVACY_POLICY_URL}" class="lp-drawer-link" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
          <button type="button" class="lp-cta-btn lp-drawer-cta" id="lp-drawer-explore">
            <span>Explore Collab</span>
            <span aria-hidden="true">&rarr;</span>
          </button>
        </div>
      </header>

      <main class="lp-main">
        <!-- Hero Section (No repeated logo or wordmark) -->
        <section class="lp-hero" id="lp-home">
          <div class="lp-container lp-hero-grid">
            <div class="lp-hero-copy">
              <h1 class="lp-hero-title">
                Connect. <span class="lp-grad-text">Collaborate.</span> Grow.
              </h1>
              <p class="lp-hero-desc">
                Discover amazing people, share your world, build communities, and work together on projects &mdash; all in one place.
              </p>
              <div class="lp-hero-action">
                <button type="button" class="lp-cta-btn lp-cta-hero" id="lp-hero-explore">
                  <span>Explore Collab</span>
                  <span aria-hidden="true">&rarr;</span>
                </button>
              </div>
            </div>

            <!-- Subtle brand-complementary geometric visual (no logo, no text repetition) -->
            <div class="lp-hero-visual" aria-hidden="true">
              <div class="lp-visual-frame">
                <svg class="lp-network-svg" viewBox="0 0 420 340" fill="none">
                  <defs>
                    <linearGradient id="lpArcGrad" x1="0" y1="340" x2="420" y2="0" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#8B1FE8" stop-opacity="0.9" />
                      <stop offset="100%" stop-color="#F00083" stop-opacity="0.95" />
                    </linearGradient>
                    <linearGradient id="lpFrameStroke" x1="0" y1="0" x2="420" y2="340" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#9B24F5" stop-opacity="0.55" />
                      <stop offset="100%" stop-color="#F00083" stop-opacity="0.55" />
                    </linearGradient>
                  </defs>
                  <!-- Outer architectural glass frame -->
                  <rect x="34" y="26" width="352" height="288" rx="44" fill="#0B0911" fill-opacity="0.62" stroke="url(#lpFrameStroke)" stroke-width="1.25" />
                  <!-- Interlocking curved paths representing connection -->
                  <path d="M84 226 C140 94, 260 250, 336 112" stroke="url(#lpArcGrad)" stroke-width="2" stroke-linecap="round" opacity="0.85" />
                  <path d="M84 132 C164 218, 250 100, 336 220" stroke="url(#lpArcGrad)" stroke-width="1.4" stroke-linecap="round" opacity="0.4" />
                  <!-- Minimal geometric play motif -->
                  <rect x="136" y="106" width="148" height="104" rx="28" fill="#13101B" stroke="rgba(255,255,255,0.14)" stroke-width="1.2" />
                  <path d="M196 134 L240 158 L196 182 Z" fill="#FFFFFF" />
                  <!-- Subtle horizontal accent strokes -->
                  <rect x="272" y="132" width="44" height="5" rx="2.5" fill="#9B24F5" />
                  <rect x="292" y="150" width="32" height="5" rx="2.5" fill="#F00083" />
                  <!-- Minimal quiet connection nodes -->
                  <circle cx="84" cy="226" r="5" fill="#9B24F5" />
                  <circle cx="336" cy="112" r="5" fill="#F00083" />
                  <circle cx="84" cy="132" r="3.5" fill="rgba(255,255,255,0.45)" />
                  <circle cx="336" cy="220" r="3.5" fill="rgba(255,255,255,0.45)" />
                  <!-- Bottom subtle layout lines -->
                  <rect x="128" y="242" width="164" height="6" rx="3" fill="rgba(255,255,255,0.16)" />
                  <rect x="164" y="260" width="92" height="5" rx="2.5" fill="rgba(255,255,255,0.09)" />
                </svg>
              </div>
            </div>
          </div>
        </section>

        <!-- Features Strip (5 concise horizontal features with subtle vertical hairlines) -->
        <section class="lp-features" id="features" aria-label="Key features">
          <div class="lp-container">
            <div class="lp-features-row">
              <div class="lp-feature-item">
                <div class="lp-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <h2 class="lp-feature-title">Discover &amp; Connect</h2>
                <p class="lp-feature-desc">Find and connect with interesting people.</p>
              </div>

              <div class="lp-feature-item">
                <div class="lp-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    <line x1="8" y1="9" x2="16" y2="9" />
                    <line x1="8" y1="13" x2="13" y2="13" />
                  </svg>
                </div>
                <h2 class="lp-feature-title">Share Content</h2>
                <p class="lp-feature-desc">Share posts, images and videos with the community.</p>
              </div>

              <div class="lp-feature-item">
                <div class="lp-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="8" r="3" />
                    <circle cx="6" cy="10" r="2.2" />
                    <circle cx="18" cy="10" r="2.2" />
                    <path d="M8 19v-1.2a4 4 0 0 1 8 0V19" />
                    <path d="M2.5 19v-.8a3 3 0 0 1 3-3" />
                    <path d="M21.5 19v-.8a3 3 0 0 0-3-3" />
                  </svg>
                </div>
                <h2 class="lp-feature-title">Build Communities</h2>
                <p class="lp-feature-desc">Create and participate in communities.</p>
              </div>

              <div class="lp-feature-item">
                <div class="lp-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="m11 17 2 2a1 1 0 1 0 3-3" />
                    <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
                    <path d="m21 3 1 11h-2" />
                    <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
                    <path d="M3 4h8" />
                  </svg>
                </div>
                <h2 class="lp-feature-title">Collaborate Together</h2>
                <p class="lp-feature-desc">Connect with people and work together.</p>
              </div>

              <div class="lp-feature-item">
                <div class="lp-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2" />
                    <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                    <line x1="2" y1="12" x2="22" y2="12" />
                  </svg>
                </div>
                <h2 class="lp-feature-title">Manage Projects</h2>
                <p class="lp-feature-desc">Organise and manage collaborative projects.</p>
              </div>
            </div>
          </div>
        </section>

        <!-- Privacy Transparency Section -->
        <section class="lp-privacy-section" id="privacy" aria-labelledby="lp-privacy-title">
          <div class="lp-container">
            <div class="lp-privacy-card">
              <div class="lp-privacy-icon-wrap" aria-hidden="true">
                <svg class="lp-shield-icon" viewBox="0 0 48 48" fill="none">
                  <defs>
                    <linearGradient id="lpShieldStroke" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#B026FF" />
                      <stop offset="100%" stop-color="#FF0080" />
                    </linearGradient>
                    <linearGradient id="lpShieldFill" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#8B1FE8" stop-opacity="0.22" />
                      <stop offset="100%" stop-color="#E6007A" stop-opacity="0.16" />
                    </linearGradient>
                  </defs>
                  <path d="M24 4 8 10.5V22c0 10.4 6.8 18.7 16 22 9.2-3.3 16-11.6 16-22V10.5L24 4Z" fill="url(#lpShieldFill)" stroke="url(#lpShieldStroke)" stroke-width="2.2" />
                  <rect x="17.5" y="21.5" width="13" height="10.5" rx="2.5" fill="#FFFFFF" />
                  <path d="M20.5 21.5v-3a3.5 3.5 0 0 1 7 0v3" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" />
                </svg>
              </div>

              <div class="lp-privacy-body">
                <h2 class="lp-privacy-title" id="lp-privacy-title">Your <span class="lp-grad-text">Privacy</span> Matters</h2>
                <p class="lp-privacy-lead">
                  We collect only the information needed to run core features and protect your account. You remain in control of your visibility settings and data at any time.
                </p>
                <ul class="lp-privacy-list">
                  <li>Account information is used to create and manage your account and email verification.</li>
                  <li>Profile information helps others discover and connect with you.</li>
                  <li>Content and media you upload power posts, images, and video sharing.</li>
                  <li>Messages support private direct chats and group communication.</li>
                  <li>Optional connected social accounts (such as YouTube) are used only for features you authorize.</li>
                  <li>Security information helps protect accounts, enforce access rules, and prevent abuse.</li>
                  <li>You can manage available privacy settings and request access to or deletion of your data anytime.</li>
                </ul>
              </div>

              <div class="lp-privacy-divider" aria-hidden="true"></div>

              <div class="lp-privacy-link-col">
                <svg class="lp-shield-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <div class="lp-privacy-link-copy">
                  <span class="lp-privacy-link-label">Read our</span>
                  <a href="${PRIVACY_POLICY_URL}" target="_blank" rel="noopener noreferrer" class="lp-privacy-link">
                    Privacy Policy <span aria-hidden="true">&rarr;</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- About Section -->
        <section class="lp-info-section" id="about" aria-labelledby="lp-about-title">
          <div class="lp-container lp-info-grid">
            <div class="lp-info-heading-col">
              <h2 class="lp-section-title" id="lp-about-title">About</h2>
              <p class="lp-section-lead">Built for creators, learners, and teams starting from zero or scaling up.</p>
            </div>
            <div class="lp-info-content">
              <p>
                Everyone deserves a straightforward space to meet collaborators, share work, and bring ideas to life without needing a massive audience first.
              </p>
              <p>
                Social discovery, real-time messaging, communities, and shared project workspaces live together under one roof &mdash; backed by Firebase authentication and database security rules, Cloudinary media delivery, and optional read-only YouTube channel verification.
              </p>
            </div>
          </div>
        </section>

        <!-- Help Section -->
        <section class="lp-info-section lp-info-section-last" id="help" aria-labelledby="lp-help-title">
          <div class="lp-container lp-info-grid">
            <div class="lp-info-heading-col">
              <h2 class="lp-section-title" id="lp-help-title">Help</h2>
              <p class="lp-section-lead">Quick answers to common questions before you jump in.</p>
            </div>
            <div class="lp-faq-list">
              <details class="lp-faq-item">
                <summary>Do I need followers or an existing audience to join?</summary>
                <p>No. Anyone can create an account, share posts and videos, join communities, and find people to collaborate with from day one.</p>
              </details>
              <details class="lp-faq-item">
                <summary>Is connecting a YouTube channel required?</summary>
                <p>No. Connecting a YouTube channel is completely optional during sign-up or in Settings, and requests read-only access only to verify ownership and sync your public uploads.</p>
              </details>
              <details class="lp-faq-item">
                <summary>How do I manage my privacy settings or delete my account?</summary>
                <p>Signed-in members can update visibility, messaging, and notification preferences in Settings, disconnect linked social accounts anytime, and delete their account or contact support.</p>
              </details>
              <details class="lp-faq-item">
                <summary>How can I contact support?</summary>
                <p>Once signed in, submit a ticket in Help &amp; Support, or email <a href="mailto:danielgiobari644@gmail.com" class="rich-link">danielgiobari644@gmail.com</a>.</p>
              </details>
            </div>
          </div>
        </section>
      </main>

      <!-- Minimal Footer (No repeated logo or brand wordmark) -->
      <footer class="lp-footer">
        <div class="lp-container lp-footer-inner">
          <p class="lp-copyright">&copy; 2026 All rights reserved.</p>
          <nav class="lp-footer-nav" aria-label="Footer navigation">
            <a href="./" data-lp-nav="home">Home</a>
            <a href="#about" data-lp-nav="about">About</a>
            <a href="#features" data-lp-nav="features">Features</a>
            <a href="#help" data-lp-nav="help">Help</a>
            <a href="${PRIVACY_POLICY_URL}" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
            <a href="./terms.html">Terms of Service</a>
          </nav>
        </div>
      </footer>
    </div>
  `;

  const triggerExplore = () => {
    if (typeof onExplore === "function") onExplore();
    else window.location.hash = "login";
  };

  root.querySelector("#lp-header-explore")?.addEventListener("click", triggerExplore);
  root.querySelector("#lp-hero-explore")?.addEventListener("click", triggerExplore);
  root.querySelector("#lp-drawer-explore")?.addEventListener("click", () => {
    closeDrawer();
    triggerExplore();
  });

  const menuToggle = root.querySelector("#lp-menu-toggle");
  const drawer = root.querySelector("#lp-mobile-drawer");
  const closeDrawer = () => {
    if (!drawer || !menuToggle) return;
    drawer.hidden = true;
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.innerHTML = icon("menu", "icon-sm");
  };
  menuToggle?.addEventListener("click", () => {
    const isOpen = !drawer.hidden;
    if (isOpen) {
      closeDrawer();
    } else {
      drawer.hidden = false;
      menuToggle.setAttribute("aria-expanded", "true");
      menuToggle.innerHTML = icon("x", "icon-sm");
    }
  });

  const setActiveNav = (key) => {
    root.querySelectorAll("[data-lp-nav]").forEach((a) => {
      a.classList.toggle("active", a.dataset.lpNav === key);
    });
  };

  root.querySelector("#lp-brand-home")?.addEventListener("click", (e) => {
    e.preventDefault();
    closeDrawer();
    window.history.replaceState({}, document.title, window.location.pathname);
    setActiveNav("home");
    scrollToSection("");
  });

  root.querySelectorAll("[data-lp-nav]").forEach((link) => {
    link.addEventListener("click", (e) => {
      const target = link.dataset.lpNav;
      e.preventDefault();
      closeDrawer();
      setActiveNav(target);
      if (target === "home") {
        window.history.replaceState({}, document.title, window.location.pathname);
        scrollToSection("");
      } else {
        window.history.replaceState({}, document.title, `${window.location.pathname}#${target}`);
        scrollToSection(target);
      }
    });
  });

  if (initialSection && ["about", "features", "help", "privacy"].includes(initialSection)) {
    setActiveNav(initialSection === "privacy" ? "home" : initialSection);
    requestAnimationFrame(() => scrollToSection(initialSection));
  }
}
