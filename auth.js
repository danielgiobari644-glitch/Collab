// Collab — Authentication & Multi-Step Skippable Onboarding
import {
  auth, db, state, doc, getDoc, setDoc, updateDoc, runTransaction,
  serverTimestamp, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, GoogleAuthProvider, sendPasswordResetEmail, sendEmailVerification,
  updateProfile, signOut, trackEvent, invalidateUserCache
} from "./firebase.js";
import { uploadToCloudinary } from "./cloudinary.js";
import {
  BRAND_LOGO_URL, COUNTRIES, INTERESTS, CREATIVE_ROLES, SKILLS,
  esc, icon, toast, normalizeUsername, isValidUsername, buildSearchTokens, safeUrl
} from "./utils.js";

function mapAuthError(err) {
  const code = err?.code || "";
  const map = {
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password should be at least 6 characters long.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/user-not-found": "No account found with this email.",
    "auth/wrong-password": "Incorrect password.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/popup-closed-by-user": "Google sign-in popup was closed before completing.",
    "auth/popup-blocked": "Sign-in popup was blocked by the browser. Allow popups and try again.",
    "auth/unauthorized-domain": "This domain is not yet authorized in Firebase Console > Authentication > Settings > Authorized domains.",
    "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase Console > Authentication > Sign-in method."
  };
  return map[code] || err?.message || "Authentication failed. Please try again.";
}

export async function logoutUser() {
  try {
    if (state.user) {
      await setDoc(doc(db, "userPresence", state.user.uid), {
        online: false,
        lastSeen: serverTimestamp()
      }, { merge: true }).catch(() => {});
    }
    await signOut(auth);
    toast("You have been signed out.", "info");
  } catch (err) {
    toast(mapAuthError(err), "error");
  }
}

export function renderAuthScreen(root, initialMode = "login") {
  let mode = initialMode; // login | register | reset

  const draw = () => {
    root.innerHTML = `
      <div class="auth-page">
        <section class="auth-showcase" aria-label="About Collab">
          <div class="brand-lockup">
            <img src="${BRAND_LOGO_URL}" alt="Collab" class="brand-logo-img" />
            <span class="brand-wordmark">Collab</span>
          </div>
          <div class="auth-showcase-hero">
            <img src="${BRAND_LOGO_URL}" alt="Collab logo" class="auth-showcase-logo" />
            <h1>Create together. Grow together.</h1>
            <p>A creator-first social platform where anyone — whether starting from zero or running a studio — can share work, meet collaborators, message in real time, and build projects together.</p>
            <div class="auth-features">
              <div class="auth-feature-line"><strong>Social feed &amp; vertical video.</strong> Share posts, photo sets, and video reels without follower-count bias.</div>
              <div class="auth-feature-line"><strong>Real-time messaging &amp; communities.</strong> Direct chats, group spaces, voice notes, and interest communities.</div>
              <div class="auth-feature-line"><strong>Opportunities &amp; workspaces.</strong> Apply to collaborations and manage shared tasks, files, and updates.</div>
            </div>
          </div>
          <div class="auth-showcase-foot">Collab · Open to every creator</div>
        </section>

        <section class="auth-panel">
          <div class="auth-card">
            <div class="auth-mobile-brand">
              <img src="${BRAND_LOGO_URL}" alt="Collab" class="brand-logo-img" />
              <span class="brand-wordmark" style="font-size:19px;font-weight:700;">Collab</span>
            </div>

            ${mode === "reset" ? `
              <h2>Reset your password</h2>
              <p class="auth-sub">Enter the email associated with your account and we'll send a reset link.</p>
              <form id="auth-reset-form">
                <div class="form-group">
                  <label class="form-label" for="reset-email">Email</label>
                  <input class="input" type="email" id="reset-email" name="email" required placeholder="you@example.com" autocomplete="email" />
                </div>
                <p id="auth-error" class="form-error" hidden></p>
                <p id="auth-success" class="form-hint" style="color:var(--success);" hidden></p>
                <button type="submit" class="btn btn-primary btn-block" id="auth-submit-btn">Send reset link</button>
              </form>
              <div class="auth-footer-link">
                <button type="button" id="back-to-login">Back to sign in</button>
              </div>
            ` : `
              <div class="auth-tabs" role="tablist">
                <button type="button" class="auth-tab ${mode === "login" ? "active" : ""}" data-mode="login">Sign in</button>
                <button type="button" class="auth-tab ${mode === "register" ? "active" : ""}" data-mode="register">Create account</button>
              </div>

              <h2>${mode === "login" ? "Welcome back" : "Join Collab"}</h2>
              <p class="auth-sub">${mode === "login" ? "Sign in to continue creating and collaborating." : "Open to everyone. Start connecting in seconds."}</p>

              <button type="button" class="btn btn-secondary btn-block" id="google-auth-btn">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"/>
                </svg>
                Continue with Google
              </button>

              <div class="divider-or">or continue with email</div>

              ${mode === "login" ? `
                <form id="auth-login-form">
                  <div class="form-group">
                    <label class="form-label" for="login-email">Email</label>
                    <input class="input" type="email" id="login-email" required placeholder="you@example.com" autocomplete="email" />
                  </div>
                  <div class="form-group">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <label class="form-label" for="login-password">Password</label>
                      <button type="button" class="inline-link" id="forgot-password-btn" style="font-size:12px;">Forgot password?</button>
                    </div>
                    <input class="input" type="password" id="login-password" required placeholder="Enter your password" autocomplete="current-password" />
                  </div>
                  <p id="auth-error" class="form-error" hidden></p>
                  <button type="submit" class="btn btn-accent btn-block" id="auth-submit-btn">Sign in</button>
                </form>
              ` : `
                <form id="auth-register-form">
                  <div class="form-group">
                    <label class="form-label" for="reg-name">Full name</label>
                    <input class="input" type="text" id="reg-name" required minlength="2" maxlength="80" placeholder="Your full name" autocomplete="name" />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="reg-username">Username</label>
                    <input class="input" type="text" id="reg-username" required minlength="3" maxlength="30" placeholder="unique_handle" autocomplete="username" />
                    <span class="form-hint">3–30 characters: lowercase letters, numbers, underscores, or periods.</span>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="reg-email">Email</label>
                    <input class="input" type="email" id="reg-email" required placeholder="you@example.com" autocomplete="email" />
                  </div>
                  <div class="form-row">
                    <div class="form-group">
                      <label class="form-label" for="reg-password">Password</label>
                      <input class="input" type="password" id="reg-password" required minlength="6" placeholder="Min. 6 characters" autocomplete="new-password" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reg-confirm">Confirm password</label>
                      <input class="input" type="password" id="reg-confirm" required minlength="6" placeholder="Repeat password" autocomplete="new-password" />
                    </div>
                  </div>
                  <p id="auth-error" class="form-error" hidden></p>
                  <button type="submit" class="btn btn-accent btn-block" id="auth-submit-btn">Create account</button>
                </form>
              `}
            `}
          </div>
        </section>
      </div>
    `;

    const showError = (msg) => {
      const el = root.querySelector("#auth-error");
      if (el) { el.textContent = msg; el.hidden = false; }
    };
    const hideError = () => {
      const el = root.querySelector("#auth-error");
      if (el) el.hidden = true;
    };

    root.querySelectorAll(".auth-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        mode = btn.dataset.mode;
        draw();
      });
    });

    const forgotBtn = root.querySelector("#forgot-password-btn");
    if (forgotBtn) forgotBtn.addEventListener("click", () => { mode = "reset"; draw(); });

    const backBtn = root.querySelector("#back-to-login");
    if (backBtn) backBtn.addEventListener("click", () => { mode = "login"; draw(); });

    const googleBtn = root.querySelector("#google-auth-btn");
    if (googleBtn) {
      googleBtn.addEventListener("click", async () => {
        hideError();
        googleBtn.disabled = true;
        try {
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: "select_account" });
          await signInWithPopup(auth, provider);
          trackEvent("login", { method: "google" });
        } catch (err) {
          showError(mapAuthError(err));
          googleBtn.disabled = false;
        }
      });
    }

    const loginForm = root.querySelector("#auth-login-form");
    if (loginForm) {
      loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        hideError();
        const email = root.querySelector("#login-email").value.trim();
        const password = root.querySelector("#login-password").value;
        const btn = root.querySelector("#auth-submit-btn");
        btn.disabled = true;
        btn.textContent = "Signing in...";
        try {
          await signInWithEmailAndPassword(auth, email, password);
          trackEvent("login", { method: "email" });
        } catch (err) {
          showError(mapAuthError(err));
          btn.disabled = false;
          btn.textContent = "Sign in";
        }
      });
    }

    const registerForm = root.querySelector("#auth-register-form");
    if (registerForm) {
      registerForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        hideError();
        const fullName = root.querySelector("#reg-name").value.trim();
        const username = normalizeUsername(root.querySelector("#reg-username").value);
        const email = root.querySelector("#reg-email").value.trim();
        const password = root.querySelector("#reg-password").value;
        const confirm = root.querySelector("#reg-confirm").value;

        if (fullName.length < 2) return showError("Please enter your full name.");
        if (!isValidUsername(username)) {
          return showError("Username must be 3–30 characters using lowercase letters, numbers, underscores, or periods.");
        }
        if (password.length < 6) return showError("Password must be at least 6 characters.");
        if (password !== confirm) return showError("Passwords do not match.");

        const btn = root.querySelector("#auth-submit-btn");
        btn.disabled = true;
        btn.textContent = "Creating account...";

        try {
          // Check username availability first before creating auth account
          const unameRef = doc(db, "usernames", username);
          const unameSnap = await getDoc(unameRef);
          if (unameSnap.exists()) {
            btn.disabled = false;
            btn.textContent = "Create account";
            return showError(`@${username} is already taken. Please choose another username.`);
          }

          const cred = await createUserWithEmailAndPassword(auth, email, password);
          const user = cred.user;
          await updateProfile(user, { displayName: fullName });

          // Atomically reserve unique username & create public profile + private settings
          await runTransaction(db, async (tx) => {
            const check = await tx.get(unameRef);
            if (check.exists()) throw new Error(`@${username} was just taken. Please pick a different username in onboarding.`);
            tx.set(unameRef, { uid: user.uid, createdAt: serverTimestamp() });
            tx.set(doc(db, "users", user.uid), {
              uid: user.uid,
              displayName: fullName,
              username,
              bio: "",
              country: "",
              city: "",
              photoURL: "",
              coverURL: "",
              website: "",
              interests: [],
              skills: [],
              roles: [],
              openToCollab: true,
              followersCount: 0,
              followingCount: 0,
              connectionsCount: 0,
              postsCount: 0,
              role: "user",
              status: "active",
              isVerified: false,
              onboardingCompleted: false,
              profileVisibility: "public",
              messagePrivacy: "everyone",
              connectionPrivacy: "everyone",
              showLocation: true,
              showSocials: true,
              showActivity: true,
              searchTokens: buildSearchTokens(fullName, username),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            tx.set(doc(db, "users", user.uid, "private", "settings"), {
              email,
              emailNotifications: true,
              pushNotifications: true,
              inAppNotifications: true,
              autoplayVideos: true,
              dataSaver: false,
              theme: "dark",
              updatedAt: serverTimestamp()
            });
          });

          const verifyRes = await sendVerificationEmailReal(user);
          trackEvent("sign_up", { method: "email" });
          if (verifyRes.ok) {
            toast(`Account created! We sent a real verification link to ${email}.`, "success", 5500);
          } else {
            toast(`Account created. ${verifyRes.error}`, "warning", 6000);
          }
        } catch (err) {
          showError(mapAuthError(err));
          btn.disabled = false;
          btn.textContent = "Create account";
        }
      });
    }

    const resetForm = root.querySelector("#auth-reset-form");
    if (resetForm) {
      resetForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        hideError();
        const email = root.querySelector("#reset-email").value.trim();
        const btn = root.querySelector("#auth-submit-btn");
        btn.disabled = true;
        try {
          await sendPasswordResetEmail(auth, email);
          const ok = root.querySelector("#auth-success");
          ok.textContent = "Password reset link sent. Check your inbox and spam folder.";
          ok.hidden = false;
        } catch (err) {
          showError(mapAuthError(err));
        } finally {
          btn.disabled = false;
        }
      });
    }
  };

  draw();
}

export function renderOnboarding(root, onComplete) {
  const user = state.user;
  const existing = state.profile || {};
  let step = 1;

  const draft = {
    displayName: existing.displayName || user?.displayName || "",
    username: existing.username || normalizeUsername((user?.displayName || user?.email?.split("@")[0] || "creator").slice(0, 20)),
    country: existing.country || "",
    city: existing.city || "",
    bio: existing.bio || "",
    website: existing.website || "",
    photoURL: existing.photoURL || user?.photoURL || "",
    coverURL: existing.coverURL || "",
    interests: new Set(existing.interests || []),
    roles: new Set(existing.roles || []),
    skills: new Set(existing.skills || []),
    openToCollab: existing.openToCollab !== false
  };

  const draw = () => {
    root.innerHTML = `
      <div class="onboarding-page">
        <div class="onboarding-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div class="brand-lockup">
              <img src="${BRAND_LOGO_URL}" alt="Collab" class="brand-logo-img" />
              <span class="brand-wordmark">Collab</span>
            </div>
            <span class="meta-line">Step ${step} of 3</span>
          </div>
          <div class="onboarding-progress">
            <div class="onboarding-step-bar ${step >= 1 ? "done" : ""}"></div>
            <div class="onboarding-step-bar ${step >= 2 ? "done" : ""}"></div>
            <div class="onboarding-step-bar ${step >= 3 ? "done" : ""}"></div>
          </div>

          ${step === 1 ? `
            <h2 style="margin:0 0 4px;">Set up your creator identity</h2>
            <p class="auth-sub">Only these three details are required to join Collab.</p>
            <div class="form-group">
              <label class="form-label" for="ob-name">Display name *</label>
              <input class="input" id="ob-name" value="${esc(draft.displayName)}" required maxlength="80" placeholder="How people see you" />
            </div>
            <div class="form-group">
              <label class="form-label" for="ob-username">Unique username *</label>
              <input class="input" id="ob-username" value="${esc(draft.username)}" required maxlength="30" placeholder="your_handle" />
              <span class="form-hint">Lowercase letters, numbers, underscores, and periods only.</span>
            </div>
            <div class="form-group">
              <label class="form-label" for="ob-country">Country *</label>
              <select class="select" id="ob-country" required>
                <option value="">Select your country</option>
                ${COUNTRIES.map((c) => `<option value="${esc(c)}" ${draft.country === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
              </select>
            </div>
            <p id="ob-error" class="form-error" hidden></p>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;">
              <button type="button" class="btn btn-ghost" id="ob-signout">Sign out</button>
              <button type="button" class="btn btn-accent" id="ob-next">Continue</button>
            </div>
          ` : step === 2 ? `
            <h2 style="margin:0 0 4px;">Personalize your profile</h2>
            <p class="auth-sub">Optional. Upload photos to Cloudinary and introduce yourself.</p>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Profile picture</label>
                <input class="input" type="file" id="ob-avatar-file" accept="image/*" />
                <div id="ob-avatar-prog"></div>
                ${draft.photoURL ? `<img src="${esc(draft.photoURL)}" alt="Preview" style="width:56px;height:56px;border-radius:50%;object-fit:cover;margin-top:8px;" />` : ""}
              </div>
              <div class="form-group">
                <label class="form-label">Cover image</label>
                <input class="input" type="file" id="ob-cover-file" accept="image/*" />
                <div id="ob-cover-prog"></div>
                ${draft.coverURL ? `<img src="${esc(draft.coverURL)}" alt="Cover preview" style="width:100%;height:56px;border-radius:8px;object-fit:cover;margin-top:8px;" />` : ""}
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="ob-bio">Bio</label>
              <textarea class="textarea" id="ob-bio" maxlength="320" placeholder="Tell creators what you make or want to build together.">${esc(draft.bio)}</textarea>
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label" for="ob-city">City</label>
                <input class="input" id="ob-city" value="${esc(draft.city)}" maxlength="80" placeholder="Optional" />
              </div>
              <div class="form-group">
                <label class="form-label" for="ob-website">Website or portfolio</label>
                <input class="input" id="ob-website" type="url" value="${esc(draft.website)}" placeholder="https://..." />
              </div>
            </div>
            <p id="ob-error" class="form-error" hidden></p>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary" id="ob-back">Back</button>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-ghost" id="ob-skip">Skip</button>
                <button type="button" class="btn btn-accent" id="ob-next">Continue</button>
              </div>
            </div>
          ` : `
            <h2 style="margin:0 0 4px;">Interests, roles &amp; skills</h2>
            <p class="auth-sub">Optional. Helps personalize your For You feed and collaborator discovery.</p>
            <div class="form-group">
              <label class="form-label">Interests</label>
              <div class="choice-grid" data-set="interests">
                ${INTERESTS.slice(0, 14).map((item) => `<button type="button" class="choice-btn ${draft.interests.has(item) ? "active" : ""}" data-val="${esc(item)}">${esc(item)}</button>`).join("")}
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Creative roles</label>
              <div class="choice-grid" data-set="roles">
                ${CREATIVE_ROLES.slice(0, 12).map((item) => `<button type="button" class="choice-btn ${draft.roles.has(item) ? "active" : ""}" data-val="${esc(item)}">${esc(item)}</button>`).join("")}
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Skills</label>
              <div class="choice-grid" data-set="skills">
                ${SKILLS.slice(0, 12).map((item) => `<button type="button" class="choice-btn ${draft.skills.has(item) ? "active" : ""}" data-val="${esc(item)}">${esc(item)}</button>`).join("")}
              </div>
            </div>
            <label class="check-row">
              <span><strong>Open to collaboration</strong><br><span class="form-hint">Appear in collaborator recommendations and discovery filters.</span></span>
              <input type="checkbox" id="ob-collab" ${draft.openToCollab ? "checked" : ""} />
            </label>
            <p id="ob-error" class="form-error" hidden></p>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary" id="ob-back">Back</button>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-ghost" id="ob-skip-finish">Skip &amp; finish</button>
                <button type="button" class="btn btn-accent" id="ob-finish">Go to Collab</button>
              </div>
            </div>
          `}
        </div>
      </div>
    `;

    const showErr = (m) => {
      const e = root.querySelector("#ob-error");
      if (e) { e.textContent = m; e.hidden = false; }
    };

    const signoutBtn = root.querySelector("#ob-signout");
    if (signoutBtn) signoutBtn.addEventListener("click", logoutUser);

    const backBtn = root.querySelector("#ob-back");
    if (backBtn) backBtn.addEventListener("click", () => { step--; draw(); });

    if (step === 1) {
      root.querySelector("#ob-next").addEventListener("click", async () => {
        draft.displayName = root.querySelector("#ob-name").value.trim();
        draft.username = normalizeUsername(root.querySelector("#ob-username").value);
        draft.country = root.querySelector("#ob-country").value;

        if (draft.displayName.length < 2) return showErr("Please enter your display name.");
        if (!isValidUsername(draft.username)) return showErr("Username must be 3–30 chars (lowercase letters, numbers, _, .).");
        if (!draft.country) return showErr("Please select your country.");

        const btn = root.querySelector("#ob-next");
        btn.disabled = true;
        try {
          if (draft.username !== existing.username) {
            const snap = await getDoc(doc(db, "usernames", draft.username));
            if (snap.exists() && snap.data().uid !== user.uid) {
              btn.disabled = false;
              return showErr(`@${draft.username} is already taken.`);
            }
          }
          step = 2;
          draw();
        } catch (err) {
          showErr(err.message || "Could not verify username.");
          btn.disabled = false;
        }
      });
    }

    if (step === 2) {
      const bindUpload = (inputId, progId, field) => {
        root.querySelector(inputId).addEventListener("change", async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const progEl = root.querySelector(progId);
          progEl.innerHTML = `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill"></div></div><span class="progress-label">Uploading...</span></div>`;
          try {
            const res = await uploadToCloudinary(file, {
              folder: `collab/profiles/${user.uid}`,
              allowedKinds: ["image"],
              onProgress: (pct) => {
                progEl.querySelector(".progress-fill").style.width = `${pct}%`;
                progEl.querySelector(".progress-label").textContent = `Uploading ${pct}%`;
              }
            });
            draft[field] = res.url;
            draw();
            toast("Image uploaded.", "success");
          } catch (err) {
            progEl.innerHTML = `<span class="form-error">${esc(err.message)}</span>`;
          }
        });
      };
      bindUpload("#ob-avatar-file", "#ob-avatar-prog", "photoURL");
      bindUpload("#ob-cover-file", "#ob-cover-prog", "coverURL");

      root.querySelector("#ob-skip").addEventListener("click", () => { step = 3; draw(); });
      root.querySelector("#ob-next").addEventListener("click", () => {
        draft.bio = root.querySelector("#ob-bio").value.trim();
        draft.city = root.querySelector("#ob-city").value.trim();
        draft.website = safeUrl(root.querySelector("#ob-website").value.trim());
        step = 3;
        draw();
      });
    }

    if (step === 3) {
      root.querySelectorAll(".choice-grid").forEach((grid) => {
        const key = grid.dataset.set;
        grid.querySelectorAll(".choice-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const val = btn.dataset.val;
            if (draft[key].has(val)) { draft[key].delete(val); btn.classList.remove("active"); }
            else { draft[key].add(val); btn.classList.add("active"); }
          });
        });
      });

      const finish = async (btn) => {
        draft.openToCollab = root.querySelector("#ob-collab").checked;
        btn.disabled = true;
        btn.textContent = "Saving profile...";
        try {
          const unameRef = doc(db, "usernames", draft.username);
          await runTransaction(db, async (tx) => {
            const unameSnap = await tx.get(unameRef);
            if (unameSnap.exists() && unameSnap.data().uid !== user.uid) {
              throw new Error(`@${draft.username} is already taken.`);
            }
            if (existing.username && existing.username !== draft.username) {
              tx.delete(doc(db, "usernames", existing.username));
            }
            tx.set(unameRef, { uid: user.uid, createdAt: serverTimestamp() });
            const profileData = {
              uid: user.uid,
              displayName: draft.displayName,
              username: draft.username,
              country: draft.country,
              city: draft.city,
              bio: draft.bio,
              website: draft.website,
              photoURL: draft.photoURL,
              coverURL: draft.coverURL,
              interests: Array.from(draft.interests),
              roles: Array.from(draft.roles),
              skills: Array.from(draft.skills),
              openToCollab: draft.openToCollab,
              followersCount: existing.followersCount || 0,
              followingCount: existing.followingCount || 0,
              connectionsCount: existing.connectionsCount || 0,
              postsCount: existing.postsCount || 0,
              role: existing.role || "user",
              status: existing.status || "active",
              isVerified: existing.isVerified || false,
              profileVisibility: existing.profileVisibility || "public",
              messagePrivacy: existing.messagePrivacy || "everyone",
              connectionPrivacy: existing.connectionPrivacy || "everyone",
              showLocation: existing.showLocation !== false,
              showSocials: existing.showSocials !== false,
              showActivity: existing.showActivity !== false,
              onboardingCompleted: true,
              searchTokens: buildSearchTokens(
                draft.displayName,
                draft.username,
                draft.country,
                draft.city,
                Array.from(draft.interests),
                Array.from(draft.roles),
                Array.from(draft.skills)
              ),
              updatedAt: serverTimestamp()
            };
            if (!existing.createdAt) profileData.createdAt = serverTimestamp();
            tx.set(doc(db, "users", user.uid), profileData, { merge: true });
          });

          await setDoc(doc(db, "users", user.uid, "private", "settings"), {
            email: user.email || "",
            theme: "dark",
            emailNotifications: true,
            pushNotifications: true,
            inAppNotifications: true,
            autoplayVideos: true,
            dataSaver: false,
            updatedAt: serverTimestamp()
          }, { merge: true });

          await updateProfile(user, {
            displayName: draft.displayName,
            photoURL: draft.photoURL || null
          }).catch(() => {});

          invalidateUserCache(user.uid);
          const fresh = await getDoc(doc(db, "users", user.uid));
          state.profile = { id: fresh.id, ...fresh.data() };
          toast("Welcome to Collab!", "success");
          onComplete(state.profile);
        } catch (err) {
          showErr(err.message || "Could not save profile.");
          btn.disabled = false;
          btn.textContent = "Go to Collab";
        }
      };

      root.querySelector("#ob-finish").addEventListener("click", (e) => finish(e.currentTarget));
      root.querySelector("#ob-skip-finish").addEventListener("click", (e) => finish(e.currentTarget));
    }
  };

  draw();
}

const VERIFY_COOLDOWN_MS = 60000;
const VERIFY_COOLDOWN_KEY = "collab_email_verify_sent_at";

export function getVerificationCooldownLeft() {
  try {
    const last = Number(sessionStorage.getItem(VERIFY_COOLDOWN_KEY) || 0);
    const left = Math.ceil((last + VERIFY_COOLDOWN_MS - Date.now()) / 1000);
    return left > 0 ? left : 0;
  } catch {
    return 0;
  }
}

export async function sendVerificationEmailReal(user = state.user) {
  if (!user) return { ok: false, error: "Please sign in first." };
  if (user.emailVerified) return { ok: true, alreadyVerified: true };

  const cooldown = getVerificationCooldownLeft();
  if (cooldown > 0) {
    return { ok: false, cooldown, error: `Please wait ${cooldown}s before requesting another verification email.` };
  }

  const actionCodeSettings = {
    url: `${window.location.origin}${window.location.pathname}#home`,
    handleCodeInApp: false
  };

  try {
    await sendEmailVerification(user, actionCodeSettings);
  } catch (err) {
    // Fallback without continue URL if current host is not yet on Firebase authorized domains
    if (err?.code === "auth/unauthorized-continue-uri" || err?.code === "auth/invalid-continue-uri") {
      try {
        await sendEmailVerification(user);
      } catch (fallbackErr) {
        return { ok: false, error: mapAuthError(fallbackErr) };
      }
    } else {
      return { ok: false, error: mapAuthError(err) };
    }
  }

  try {
    sessionStorage.setItem(VERIFY_COOLDOWN_KEY, String(Date.now()));
  } catch {}
  return { ok: true, email: user.email };
}

export async function checkEmailVerifiedReal() {
  if (!state.user) return { verified: false, error: "Not signed in." };
  try {
    await state.user.reload();
    await state.user.getIdToken(true);
    if (state.user.emailVerified) {
      await updateDoc(doc(db, "users", state.user.uid), {
        emailVerified: true,
        emailVerifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }).catch(() => {});
      if (state.profile) state.profile.emailVerified = true;
      invalidateUserCache(state.user.uid);
      return { verified: true };
    }
    return { verified: false };
  } catch (err) {
    return { verified: false, error: mapAuthError(err) };
  }
}

let activeVerifyFocusListener = null;

export async function refreshEmailVerificationBanner(targetEl) {
  if (!targetEl) return;
  if (activeVerifyFocusListener) {
    document.removeEventListener("visibilitychange", activeVerifyFocusListener);
    activeVerifyFocusListener = null;
  }
  if (!state.user || state.user.emailVerified) {
    targetEl.innerHTML = "";
    return;
  }

  const render = () => {
    const wait = getVerificationCooldownLeft();
    targetEl.innerHTML = `
      <div class="notice-bar notice-warning verify-banner">
        <div class="verify-banner-copy">
          <strong>Verify your email</strong> (${esc(state.user.email)})
          <div class="form-hint" style="margin-top:2px;">Click the real verification link we sent to your inbox (check spam/promotions if missing).</div>
        </div>
        <div class="verify-banner-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="resend-verify-btn" ${wait > 0 ? "disabled" : ""}>${wait > 0 ? `Resend (${wait}s)` : "Resend link"}</button>
          <button type="button" class="btn btn-primary btn-sm" id="check-verify-btn">I've verified</button>
        </div>
      </div>
    `;

    const resendBtn = targetEl.querySelector("#resend-verify-btn");
    const checkBtn = targetEl.querySelector("#check-verify-btn");

    resendBtn?.addEventListener("click", async () => {
      resendBtn.disabled = true;
      const res = await sendVerificationEmailReal(state.user);
      if (res.ok) {
        toast(`Verification email sent to ${state.user.email}.`, "success");
        render();
        const timer = setInterval(() => {
          const left = getVerificationCooldownLeft();
          const b = targetEl.querySelector("#resend-verify-btn");
          if (!b || left <= 0) {
            clearInterval(timer);
            if (b) { b.disabled = false; b.textContent = "Resend link"; }
          } else {
            b.textContent = `Resend (${left}s)`;
          }
        }, 1000);
      } else {
        toast(res.error, "error");
        resendBtn.disabled = false;
      }
    });

    checkBtn?.addEventListener("click", async () => {
      checkBtn.disabled = true;
      checkBtn.textContent = "Checking...";
      const res = await checkEmailVerifiedReal();
      if (res.verified) {
        targetEl.innerHTML = "";
        toast("Email verified! Your account is now confirmed.", "success");
        if (activeVerifyFocusListener) {
          document.removeEventListener("visibilitychange", activeVerifyFocusListener);
          activeVerifyFocusListener = null;
        }
      } else {
        toast(res.error || "Not verified yet. Open the link in your inbox, then tap again.", "info");
        checkBtn.disabled = false;
        checkBtn.textContent = "I've verified";
      }
    });
  };

  render();

  // Auto-detect when user clicks link in inbox and returns to Collab
  activeVerifyFocusListener = async () => {
    if (document.visibilityState !== "visible" || !state.user || state.user.emailVerified) return;
    const res = await checkEmailVerifiedReal();
    if (res.verified) {
      targetEl.innerHTML = "";
      toast("Email verified!", "success");
      document.removeEventListener("visibilitychange", activeVerifyFocusListener);
      activeVerifyFocusListener = null;
    }
  };
  document.addEventListener("visibilitychange", activeVerifyFocusListener);
}
