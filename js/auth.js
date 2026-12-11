// ============================================================
// VPS Academy – Maximum Security Client Auth Module v4.0
// - 100% Server-side Auth (HttpOnly + Secure + SameSite=Strict)
// - CSRF Header (X-VPS-CSRF: 1) trên mọi POST
// - Không lưu session/PII nhạy cảm vào localStorage (chỉ sessionStorage)
// - Hỗ trợ 2FA (TOTP Google/Microsoft Authenticator)
// - Chính sách mật khẩu mạnh & bắt buộc đổi mật khẩu lần đầu
// - Single Active Session & Thu hồi phiên từ xa
// ============================================================

const VPSSecurity = (() => {
  const SEC_LOG_KEY = 'vps_security_logs';

  function logEvent(level, detail) {
    try {
      const logs = JSON.parse(sessionStorage.getItem(SEC_LOG_KEY) || '[]');
      logs.unshift({ id: Date.now(), time: new Date().toLocaleString('vi-VN'), level, detail });
      sessionStorage.setItem(SEC_LOG_KEY, JSON.stringify(logs.slice(0, 40)));
    } catch {}
  }

  function getLogs() {
    try { return JSON.parse(sessionStorage.getItem(SEC_LOG_KEY) || '[]'); }
    catch { return []; }
  }

  function sanitize(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function isSafeRedirect(target) {
    if (!target || typeof target !== 'string') return false;
    const trimmed = target.trim();
    if (/^(\/\/|[a-zA-Z][a-zA-Z0-9+.-]*:)/.test(trimmed)) return false;
    try {
      const resolved = new URL(trimmed, window.location.origin);
      return resolved.origin === window.location.origin && !trimmed.startsWith('//');
    } catch {
      return false;
    }
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const t = url.trim();
    if (t.startsWith('local:')) return true;
    try {
      const parsed = new URL(t);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function validatePasswordStrength(password) {
    const p = String(password || '');
    if (p.length < 10) return 'Mật khẩu phải có tối thiểu 10 ký tự';
    if (!/[A-Z]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ HOA (A-Z)';
    if (!/[a-z]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ thường (a-z)';
    if (!/[0-9]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ số (0-9)';
    if (!/[^A-Za-z0-9]/.test(p)) return 'Mật khẩu phải có ít nhất 1 ký tự đặc biệt (!@#$%^&*...)';
    return null;
  }

  function initContentProtection() {
    document.addEventListener('keydown', (e) => {
      const key = (e.key || '').toLowerCase();
      const isInspect =
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
        (e.ctrlKey && ['u', 's', 'p'].includes(key));
      if (isInspect) {
        e.preventDefault();
        e.stopPropagation();
        logEvent('WARNING', `Chặn tổ hợp phím: ${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`);
        return false;
      }
    });

    document.addEventListener('contextmenu', (e) => {
      const isProtectedArea =
        document.body.dataset.page === 'lesson' ||
        window.location.pathname.includes('lesson.html') ||
        window.location.pathname.includes('quiz.html') ||
        e.target.closest('video, iframe, .video-wrapper, #lessonDocArea, #quizApp, .course-thumb, .logo-icon');
      if (isProtectedArea) e.preventDefault();
    });

    document.addEventListener('dragstart', (e) => {
      if (e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO') e.preventDefault();
    });
  }

  function initDynamicWatermark() {
    const user = Auth.getCurrentUser();
    const labelName = user ? `${user.name} (${user.email})` : 'VPS Academy';
    const targets = document.querySelectorAll('#videoWrap, #lessonDocArea, .quiz-card');
    if (!targets.length) return;

    targets.forEach((container) => {
      if (container.querySelector('.vps-dynamic-watermark')) return;
      if (window.getComputedStyle(container).position === 'static') container.style.position = 'relative';

      const wm = document.createElement('div');
      wm.className = 'vps-dynamic-watermark';
      container.appendChild(wm);

      function updateWM() {
        const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        wm.textContent = `TẬP ĐOÀN VPS • ${labelName} • ${nowStr}`;
        wm.style.top = (12 + Math.floor(Math.random() * 68)) + '%';
        wm.style.left = (6 + Math.floor(Math.random() * 48)) + '%';
      }
      updateWM();
      setInterval(updateWM, 4500);
    });
  }

  function initSecurityBadge() {
    const existing = document.getElementById('vpsShieldBtn');
    if (existing) existing.remove();
  }

  return {
    logEvent,
    getLogs,
    sanitize,
    isSafeRedirect,
    isSafeUrl,
    validatePasswordStrength,
    initContentProtection,
    initDynamicWatermark,
    initSecurityBadge
  };
})();

window.VPSSecurity = VPSSecurity;

// ============================================================
// Auth Controller (Maximum Security – HttpOnly Cookie + 2FA)
// ============================================================
const Auth = {
  _serverVerified: false,

  getSession() {
    try {
      if (localStorage.getItem(DB_KEYS.session)) localStorage.removeItem(DB_KEYS.session);
      const raw = sessionStorage.getItem(DB_KEYS.session);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return (s && s.userId && s.email) ? s : null;
    } catch {
      return null;
    }
  },

  _saveProfileCache(user) {
    if (!user) return;
    const { password, passwordHash, mfaSecret, ...safe } = user;
    const cache = {
      userId: safe.id,
      name: safe.name,
      email: safe.email,
      role: safe.role,
      unit: safe.unit || 'Văn phòng VPS',
      department: safe.department || '',
      status: safe.status || 'active',
      mfaEnabled: !!safe.mfaEnabled,
      mustChangePassword: !!safe.mustChangePassword,
      cachedAt: Date.now()
    };
    sessionStorage.setItem(DB_KEYS.session, JSON.stringify(cache));
    localStorage.removeItem(DB_KEYS.session);
  },

  _clearLocalAuthData() {
    sessionStorage.removeItem(DB_KEYS.session);
    localStorage.removeItem(DB_KEYS.session);
    localStorage.removeItem(DB_KEYS.users);
    localStorage.removeItem(DB_KEYS.courses);
    localStorage.removeItem(DB_KEYS.lessons);
    localStorage.removeItem(DB_KEYS.quizzes);
    localStorage.removeItem(DB_KEYS.results);
    localStorage.removeItem(DB_KEYS.enrollments);
    localStorage.removeItem(DB_KEYS.progress);
  },

  isLoggedIn() {
    return !!this.getSession();
  },

  getCurrentUser() {
    const session = this.getSession();
    if (!session) return null;
    return {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: session.role,
      unit: session.unit,
      department: session.department,
      status: session.status || 'active',
      mfaEnabled: !!session.mfaEnabled,
      mustChangePassword: !!session.mustChangePassword
    };
  },

  async verifyWithServer() {
    const isAuthPage = window.location.pathname.endsWith('auth.html') || !!document.querySelector('.auth-page');
    try {
      const res = await fetch('/api/auth?action=me&t=' + Date.now(), {
        credentials: 'include',
        cache: 'no-store'
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        this._clearLocalAuthData();
        if (!isAuthPage) {
          if (err.error) sessionStorage.setItem('vps_auth_notice', err.error);
          window.location.href = 'auth.html';
        }
        return null;
      }
      const json = await res.json();
      if (!json || !json.ok || !json.user) {
        this._clearLocalAuthData();
        if (!isAuthPage) window.location.href = 'auth.html';
        return null;
      }
      this._serverVerified = true;
      this._saveProfileCache(json.user);

      if (window.location.pathname.includes('admin.html') && !this.canAccessAdmin(json.user)) {
        window.location.href = 'index.html';
        return null;
      }

      if (window.CloudDB) await window.CloudDB.pull();
      updateHeaderAuth();

      if (json.user.mustChangePassword && !isAuthPage) {
        this.openChangePasswordModal(true);
      }

      return json.user;
    } catch {
      return this.getCurrentUser();
    }
  },

  async loginAsync(email, password) {
    try {
      const res = await fetch('/api/auth?action=login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
        credentials: 'include',
        body: JSON.stringify({
          email: (email || '').trim().toLowerCase(),
          password: (password || '').trim()
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        return { success: false, message: json.error || 'Email hoặc mật khẩu không chính xác' };
      }
      if (json.mfaRequired && json.mfaToken) {
        return { success: true, mfaRequired: true, mfaToken: json.mfaToken };
      }
      this._serverVerified = true;
      this._saveProfileCache(json.user);
      if (window.CloudDB) await window.CloudDB.pull();
      return { success: true, user: json.user };
    } catch {
      return { success: false, message: 'Không thể kết nối máy chủ xác thực.' };
    }
  },

  async verifyMfaLogin(mfaToken, code) {
    try {
      const res = await fetch('/api/auth?action=mfa-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
        credentials: 'include',
        body: JSON.stringify({ mfaToken, code: String(code || '').trim() })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok || !json.user) {
        return { success: false, message: json.error || 'Mã xác thực 6 số không đúng' };
      }
      this._serverVerified = true;
      this._saveProfileCache(json.user);
      if (window.CloudDB) await window.CloudDB.pull();
      return { success: true, user: json.user };
    } catch {
      return { success: false, message: 'Lỗi kết nối máy chủ xác thực 2FA.' };
    }
  },

  async logout() {
    try {
      await fetch('/api/auth?action=logout', {
        method: 'POST',
        headers: { 'X-VPS-CSRF': '1' },
        credentials: 'include'
      });
    } catch {}
    this._clearLocalAuthData();
    window.location.href = 'auth.html';
  },

  hasRole(role) { const u = this.getCurrentUser(); return !!u && u.role === role; },
  hasFullAccess(userObj) { const u = userObj || this.getCurrentUser(); return !!u && ['admin', 'ceo', 'general_director'].includes(u.role); },
  isUnitDirector(userObj) { const u = userObj || this.getCurrentUser(); return !!u && u.role === 'unit_director'; },
  canAccessAdmin(userObj) { const u = userObj || this.getCurrentUser(); return this.hasFullAccess(u) || this.isUnitDirector(u); },
  isAdmin() { return this.canAccessAdmin(); },

  canAccessCourse(course) {
    const user = this.getCurrentUser();
    if (!user || !course) return false;
    if (this.hasFullAccess(user)) return true;
    const roleAllowed = this.isUnitDirector(user) || (course.allowedRoles || []).includes(user.role);
    const unitAllowed = !course.allowedUnits || !course.allowedUnits.length ||
      course.allowedUnits.includes('ALL') || !user.unit || course.allowedUnits.includes(user.unit);
    return roleAllowed && unitAllowed;
  },

  requireLogin() {
    if (!this.isLoggedIn()) {
      window.location.href = 'auth.html';
      return false;
    }
    return true;
  },

  requireAdmin() {
    if (!this.isLoggedIn()) {
      window.location.href = 'auth.html';
      return false;
    }
    if (!this.canAccessAdmin()) {
      showToast('Bạn không có quyền truy cập trang Quản trị!', 'error');
      setTimeout(() => { window.location.href = 'index.html'; }, 700);
      return false;
    }
    return true;
  },

  async changePassword(oldPassword, newPassword) {
    try {
      const res = await fetch('/api/auth?action=change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
        credentials: 'include',
        body: JSON.stringify({ oldPassword, newPassword })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        return { success: false, message: json.error || 'Đổi mật khẩu thất bại' };
      }
      if (json.user) this._saveProfileCache(json.user);
      return { success: true, message: json.message || 'Đổi mật khẩu thành công!' };
    } catch {
      return { success: false, message: 'Lỗi kết nối máy chủ' };
    }
  },

  async revokeUserSession(userId) {
    const res = await fetch('/api/auth?action=revoke-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
      credentials: 'include',
      body: JSON.stringify({ userId })
    });
    return res.json().catch(() => ({ ok: false }));
  },

  async revokeAllSessions() {
    const res = await fetch('/api/auth?action=revoke-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
      credentials: 'include',
      body: JSON.stringify({})
    });
    return res.json().catch(() => ({ ok: false }));
  },

  openChangePasswordModal(forced = false) {
    let modal = document.getElementById('vpsChangePassModal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'vpsChangePassModal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,25,55,0.75);backdrop-filter:blur(8px);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="background:#fff;border-radius:20px;max-width:440px;width:100%;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.4);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <h3 style="margin:0;font-size:18px;font-weight:800;color:#00356b;">🔑 ${forced ? 'Bắt buộc đổi mật khẩu lần đầu' : 'Đổi mật khẩu bảo mật'}</h3>
          ${forced ? '' : '<button type="button" id="cpCloseBtn" aria-label="Đóng" style="background:#f1f5f9;border:none;width:32px;height:32px;border-radius:50%;cursor:pointer;font-weight:700;">✕</button>'}
        </div>
        ${forced ? '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-left:4px solid #0284c7;padding:10px 12px;border-radius:10px;font-size:12.5px;color:#1e3a8a;margin-bottom:14px;">🛡️ Để bảo vệ tài khoản ở mức cao nhất, vui lòng thiết lập mật khẩu riêng trước khi sử dụng hệ thống.</div>' : ''}
        <form id="vpsChangePassForm" autocomplete="off">
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Mật khẩu hiện tại *</label>
            <input type="password" id="cpOldPass" class="form-control" required placeholder="Nhập mật khẩu hiện tại">
          </div>
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Mật khẩu mới *</label>
            <input type="password" id="cpNewPass" class="form-control" required minlength="10" placeholder="Tối thiểu 10 ký tự (HOA, thường, số, ký tự đặc biệt)">
            <div style="font-size:11.5px;color:#64748b;margin-top:4px;">Yêu cầu: ≥ 10 ký tự, có chữ HOA, chữ thường, số và ký tự đặc biệt (!@#$...).</div>
          </div>
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label">Xác nhận mật khẩu mới *</label>
            <input type="password" id="cpConfirmPass" class="form-control" required minlength="10" placeholder="Nhập lại mật khẩu mới">
          </div>
          <div id="cpErr" style="display:none;color:#dc2626;font-size:13px;margin-bottom:12px;background:#fef2f2;padding:8px 12px;border-radius:8px;border:1px solid #fecaca;"></div>
          <div style="display:flex;gap:10px;justify-content:flex-end;">
            ${forced ? '' : '<button type="button" id="cpCancelBtn" class="btn btn-secondary">Hủy</button>'}
            <button type="submit" id="cpSubmitBtn" class="btn btn-primary">💾 Lưu mật khẩu mới</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(modal);
    const close = () => { if (!forced) modal.remove(); };
    if (!forced) {
      modal.querySelector('#cpCloseBtn')?.addEventListener('click', close);
      modal.querySelector('#cpCancelBtn')?.addEventListener('click', close);
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    }

    modal.querySelector('#vpsChangePassForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const oldP = document.getElementById('cpOldPass').value.trim();
      const newP = document.getElementById('cpNewPass').value.trim();
      const cfmP = document.getElementById('cpConfirmPass').value.trim();
      const errEl = document.getElementById('cpErr');
      const btn = document.getElementById('cpSubmitBtn');
      errEl.style.display = 'none';

      const strengthErr = VPSSecurity.validatePasswordStrength(newP);
      if (strengthErr) { errEl.textContent = strengthErr; errEl.style.display = 'block'; return; }
      if (newP !== cfmP) { errEl.textContent = 'Mật khẩu xác nhận không khớp'; errEl.style.display = 'block'; return; }

      btn.disabled = true;
      btn.textContent = '⏳ Đang cập nhật...';
      const r = await Auth.changePassword(oldP, newP);
      btn.disabled = false;
      btn.textContent = '💾 Lưu mật khẩu mới';

      if (r.success) {
        modal.remove();
        showToast('✅ Đổi mật khẩu thành công! Phiên trên các thiết bị khác đã được thu hồi.', 'success', 4000);
      } else {
        errEl.textContent = r.message;
        errEl.style.display = 'block';
      }
    });
  },

  openMfaModal() {
    let modal = document.getElementById('vpsMfaModal');
    if (modal) modal.remove();
    const user = this.getCurrentUser();
    if (!user) return;

    modal = document.createElement('div');
    modal.id = 'vpsMfaModal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,25,55,0.75);backdrop-filter:blur(8px);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="background:#fff;border-radius:20px;max-width:460px;width:100%;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.4);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <h3 style="margin:0;font-size:18px;font-weight:800;color:#00356b;">🛡️ Bảo mật 2 lớp (2FA Authenticator)</h3>
          <button type="button" id="mfaCloseBtn" style="background:#f1f5f9;border:none;width:32px;height:32px;border-radius:50%;cursor:pointer;font-weight:700;">✕</button>
        </div>
        <div id="mfaModalBody"></div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('#mfaCloseBtn').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

    const bodyEl = modal.querySelector('#mfaModalBody');
    if (user.mfaEnabled) {
      bodyEl.innerHTML = `
        <div style="background:#ecfdf5;border:1px solid #a7f3d0;padding:12px 14px;border-radius:12px;color:#065f46;font-size:13.5px;margin-bottom:16px;">
          ✅ <strong>2FA đang được BẬT</strong> cho tài khoản <strong>${VPSSecurity.sanitize(user.email)}</strong>. Mọi lần đăng nhập đều yêu cầu mã OTP 6 số.
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Nhập mật khẩu hiện tại để tắt 2FA (không khuyến nghị)</label>
          <input type="password" id="mfaDisablePass" class="form-control" placeholder="Mật khẩu hiện tại">
        </div>
        <div id="mfaErr" style="display:none;color:#dc2626;font-size:13px;margin-bottom:10px;"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('vpsMfaModal').remove()">Đóng</button>
          <button type="button" id="mfaDisableBtn" class="btn btn-primary" style="background:#dc2626;">Tắt 2FA</button>
        </div>`;
      bodyEl.querySelector('#mfaDisableBtn').addEventListener('click', async () => {
        const pass = document.getElementById('mfaDisablePass').value.trim();
        const err = document.getElementById('mfaErr');
        err.style.display = 'none';
        const res = await fetch('/api/auth?action=mfa-disable', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
          credentials: 'include',
          body: JSON.stringify({ password: pass })
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j.ok) { err.textContent = j.error || 'Không thể tắt 2FA'; err.style.display = 'block'; return; }
        if (j.user) Auth._saveProfileCache(j.user);
        modal.remove();
        showToast('Đã tắt xác thực 2 lớp (2FA)', 'warning');
        window.dispatchEvent(new CustomEvent('vps-cloud-synced'));
      });
    } else {
      bodyEl.innerHTML = `
        <p style="font-size:13.5px;color:#475569;line-height:1.6;margin-bottom:14px;">
          Kích hoạt xác thực 2 lớp với ứng dụng <strong>Google Authenticator</strong> hoặc <strong>Microsoft Authenticator</strong> trên điện thoại để bảo vệ tài khoản Quản trị ở mức tuyệt đối.
        </p>
        <div id="mfaSetupArea" style="text-align:center;">
          <button type="button" id="mfaStartSetupBtn" class="btn btn-primary" style="width:100%;justify-content:center;">🔐 Tạo khóa bí mật 2FA</button>
        </div>`;
      bodyEl.querySelector('#mfaStartSetupBtn').addEventListener('click', async () => {
        const area = document.getElementById('mfaSetupArea');
        area.innerHTML = '<div style="padding:16px;color:#64748b;">⏳ Đang sinh khóa mật mã 2FA...</div>';
        const res = await fetch('/api/auth?action=mfa-setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
          credentials: 'include',
          body: JSON.stringify({})
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j.ok) {
          area.innerHTML = `<div style="color:#dc2626;">${VPSSecurity.sanitize(j.error || 'Lỗi khởi tạo 2FA')}</div>`;
          return;
        }
        area.innerHTML = `
          <div style="text-align:left;background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:14px;margin-bottom:14px;">
            <div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:6px;">BƯỚC 1: Nhập khóa bí mật sau vào ứng dụng Authenticator (chọn "Nhập khóa thiết lập" / Time-based):</div>
            <div style="font-family:monospace;font-size:15px;font-weight:800;letter-spacing:2px;color:#00356b;background:#fff;padding:10px;border-radius:8px;border:1px dashed #0284c7;text-align:center;user-select:all;">${VPSSecurity.sanitize(j.secret)}</div>
            <div style="font-size:11.5px;color:#64748b;margin-top:6px;">Tên tài khoản: <strong>VPS Academy (${VPSSecurity.sanitize(user.email)})</strong></div>
          </div>
          <div style="text-align:left;" class="form-group">
            <label class="form-label">BƯỚC 2: Nhập mã 6 số hiển thị trên ứng dụng để kích hoạt *</label>
            <input type="text" id="mfaVerifyCode" class="form-control" inputmode="numeric" maxlength="6" placeholder="Nhập 6 chữ số (vd: 123456)" style="text-align:center;font-size:18px;letter-spacing:6px;font-weight:700;">
          </div>
          <div id="mfaErr" style="display:none;color:#dc2626;font-size:13px;margin:8px 0;"></div>
          <button type="button" id="mfaConfirmBtn" class="btn btn-primary" style="width:100%;justify-content:center;margin-top:8px;">✅ Xác nhận &amp; Bật 2FA</button>`;

        area.querySelector('#mfaConfirmBtn').addEventListener('click', async () => {
          const code = document.getElementById('mfaVerifyCode').value.trim();
          const err = document.getElementById('mfaErr');
          err.style.display = 'none';
          const r2 = await fetch('/api/auth?action=mfa-enable', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
            credentials: 'include',
            body: JSON.stringify({ code })
          });
          const j2 = await r2.json().catch(() => ({}));
          if (!r2.ok || !j2.ok) { err.textContent = j2.error || 'Mã OTP không đúng'; err.style.display = 'block'; return; }
          if (j2.user) Auth._saveProfileCache(j2.user);
          modal.remove();
          showToast('🛡️ Đã kích hoạt thành công bảo mật 2 lớp (2FA)!', 'success', 4000);
          window.dispatchEvent(new CustomEvent('vps-cloud-synced'));
        });
      });
    }
  }
};

function showToast(message, type = 'success', duration = 3000) {
  const existing = document.querySelector('.vps-toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.className = `vps-toast vps-toast--${type}`;
  toast.setAttribute('role', 'status');
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: '🛡️' };
  const iconSpan = document.createElement('span');
  iconSpan.className = 'toast-icon';
  iconSpan.textContent = icons[type] || 'ℹ️';
  const msgSpan = document.createElement('span');
  msgSpan.textContent = String(message || '');
  toast.appendChild(iconSpan);
  toast.appendChild(msgSpan);
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 400); }, duration);
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.style.display = 'flex';
    modal.scrollTop = 0;
    const inner = modal.querySelector('.modal');
    if (inner) inner.scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) { modal.style.display = 'none'; document.body.style.overflow = ''; }
}

document.addEventListener('click', (e) => {
  if (e.target.classList.contains('modal-overlay') && e.target.id !== 'vpsChangePassModal') {
    e.target.style.display = 'none';
    document.body.style.overflow = '';
  }
});

function updateHeaderAuth() {
  const isAuthPage = window.location.pathname.endsWith('auth.html') || !!document.querySelector('.auth-page');
  if (!isAuthPage && !Auth.isLoggedIn()) return;

  const user = Auth.getCurrentUser();
  const loginBtn = document.getElementById('loginBtn');
  const userMenu = document.getElementById('userMenu');
  const userName = document.getElementById('userName');
  const userAvatar = document.getElementById('userAvatar');
  const adminLink = document.getElementById('adminNavLink');
  const regBtn = document.getElementById('registerNavBtn');
  const roleBadge = document.getElementById('userRoleBadge');

  if (regBtn) regBtn.style.display = 'none';

  if (user) {
    if (loginBtn) loginBtn.style.display = 'none';
    if (userMenu) userMenu.style.display = 'flex';
    if (userName) userName.textContent = user.name;
    if (userAvatar) userAvatar.textContent = (user.name || 'U').charAt(0).toUpperCase();
    if (adminLink) adminLink.style.display = Auth.canAccessAdmin(user) ? 'flex' : 'none';
    if (roleBadge) {
      const rLabel = (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[user.role]) ? ROLE_LABELS[user.role] : user.role;
      roleBadge.textContent = user.unit ? `${rLabel} • ${user.unit}` : rLabel;
    }

    const dropdown = document.getElementById('userDropdown');
    if (dropdown) {
      dropdown.querySelectorAll('a').forEach(a => {
        if ((a.textContent || '').includes('Khóa học của tôi')) {
          a.setAttribute('href', 'courses.html?my=1');
        }
      });
      const logoutItem = dropdown.querySelector('[data-action="logout"]');
      if (!dropdown.querySelector('[data-action="change-password"]')) {
        const cpLink = document.createElement('a');
        cpLink.href = '#';
        cpLink.className = 'dropdown-item';
        cpLink.dataset.action = 'change-password';
        cpLink.innerHTML = '<span class="di-icon">🔑</span> Đổi mật khẩu';
        cpLink.addEventListener('click', (e) => {
          e.preventDefault();
          dropdown.classList.remove('open');
          Auth.openChangePasswordModal(false);
        });
        if (logoutItem && logoutItem.parentNode) logoutItem.parentNode.insertBefore(cpLink, logoutItem);
        else dropdown.appendChild(cpLink);
      }
      if (!dropdown.querySelector('[data-action="setup-mfa"]')) {
        const mfaLink = document.createElement('a');
        mfaLink.href = '#';
        mfaLink.className = 'dropdown-item';
        mfaLink.dataset.action = 'setup-mfa';
        mfaLink.innerHTML = '<span class="di-icon">🛡️</span> Bảo mật 2 lớp (2FA)';
        mfaLink.addEventListener('click', (e) => {
          e.preventDefault();
          dropdown.classList.remove('open');
          Auth.openMfaModal();
        });
        if (logoutItem && logoutItem.parentNode) logoutItem.parentNode.insertBefore(mfaLink, logoutItem);
        else dropdown.appendChild(mfaLink);
      }
    }
  } else {
    if (loginBtn) loginBtn.style.display = 'flex';
    if (userMenu) userMenu.style.display = 'none';
    if (adminLink) adminLink.style.display = 'none';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  updateHeaderAuth();
  VPSSecurity.initContentProtection();
  VPSSecurity.initSecurityBadge();
  setTimeout(() => VPSSecurity.initDynamicWatermark(), 350);

  const isAuthPage = window.location.pathname.endsWith('auth.html') || !!document.querySelector('.auth-page');
  if (!isAuthPage) {
    Auth.verifyWithServer();
  }

  document.querySelectorAll('[data-action="logout"]').forEach(el => {
    el.addEventListener('click', (e) => { e.preventDefault(); Auth.logout(); });
  });

  const userAvatarBtn = document.getElementById('userAvatarBtn');
  const userDropdown = document.getElementById('userDropdown');
  if (userAvatarBtn && userDropdown) {
    userAvatarBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      userDropdown.classList.toggle('open');
    });
    document.addEventListener('click', () => userDropdown.classList.remove('open'));
  }
});
