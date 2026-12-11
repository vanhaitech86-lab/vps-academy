// ============================================================
// VPS Academy – Enterprise Auth & Security Module v3.0
// Xác thực 100% phía Server (HttpOnly Cookie + HMAC-SHA256)
// Khắc phục: SEC-02, SEC-08, FN-11, FN-12
// ============================================================

const VPSSecurity = (() => {
  const SEC_LOG_KEY = 'vps_security_logs';

  // ── 1. Nhật ký An ninh cục bộ (chỉ hiển thị UI, log chuẩn lưu ở Server) ──
  function logEvent(level, detail) {
    try {
      const logs = JSON.parse(localStorage.getItem(SEC_LOG_KEY) || '[]');
      logs.unshift({
        id: Date.now(),
        time: new Date().toLocaleString('vi-VN'),
        level,
        detail
      });
      localStorage.setItem(SEC_LOG_KEY, JSON.stringify(logs.slice(0, 40)));
    } catch (e) {}
  }

  function getLogs() {
    try { return JSON.parse(localStorage.getItem(SEC_LOG_KEY) || '[]'); }
    catch { return []; }
  }

  // ── 2. Chống XSS (HTML Output Encoder – SEC-08) ─────────────
  function sanitize(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ── 3. Chống Open Redirect / DOM XSS (SEC-04) ───────────────
  function isSafeRedirect(target) {
    if (!target || typeof target !== 'string') return false;
    const trimmed = target.trim();
    // Chặn tuyệt đối protocol-relative (//), javascript:, data:, http:, https:
    if (/^(\/\/|[a-zA-Z][a-zA-Z0-9+.-]*:)/.test(trimmed)) return false;
    try {
      const resolved = new URL(trimmed, window.location.origin);
      return resolved.origin === window.location.origin && !trimmed.startsWith('//');
    } catch {
      return false;
    }
  }

  // ── 4. Bảo vệ nội dung cơ bản (Anti-copy / Watermark) ───────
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
        logEvent('WARNING', `Chặn tổ hợp phím bảo mật: ${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`);
        if (typeof showToast === 'function') {
          showToast('Tính năng lưu/in đã bị hạn chế để bảo vệ tài liệu nội bộ Tập Đoàn VPS!', 'warning');
        }
        return false;
      }
    });

    document.addEventListener('contextmenu', (e) => {
      const isProtectedArea =
        document.body.dataset.page === 'lesson' ||
        window.location.pathname.includes('lesson.html') ||
        window.location.pathname.includes('quiz.html') ||
        e.target.closest('video, iframe, .video-wrapper, #lessonDocArea, #quizApp, .course-thumb, .logo-icon');

      if (isProtectedArea) {
        e.preventDefault();
      }
    });

    document.addEventListener('dragstart', (e) => {
      if (e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO') {
        e.preventDefault();
      }
    });
  }

  // ── 5. Watermark Định danh Động ─────────────────────────────
  function initDynamicWatermark() {
    const user = Auth.getCurrentUser();
    const labelName = user ? `${user.name} (${user.email})` : 'VPS Academy';

    const targets = document.querySelectorAll('#videoWrap, #lessonDocArea, .quiz-card');
    if (!targets.length) return;

    targets.forEach((container) => {
      if (container.querySelector('.vps-dynamic-watermark')) return;
      const computedPos = window.getComputedStyle(container).position;
      if (computedPos === 'static') container.style.position = 'relative';

      const wm = document.createElement('div');
      wm.className = 'vps-dynamic-watermark';
      container.appendChild(wm);

      function updateWM() {
        const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        wm.textContent = `TẬP ĐOÀN VPS • ${labelName} • ${nowStr}`;
        const topPct = 12 + Math.floor(Math.random() * 68);
        const leftPct = 6 + Math.floor(Math.random() * 48);
        wm.style.top = topPct + '%';
        wm.style.left = leftPct + '%';
      }
      updateWM();
      setInterval(updateWM, 4500);
    });
  }

  function initSecurityBadge() {
    const existing = document.getElementById('vpsShieldBtn');
    if (existing) existing.remove();
  }

  // KHÔNG export bất kỳ khóa bí mật hay hàm ký session nào ra client (SEC-02)
  return {
    logEvent,
    getLogs,
    sanitize,
    isSafeRedirect,
    initContentProtection,
    initDynamicWatermark,
    initSecurityBadge
  };
})();

window.VPSSecurity = VPSSecurity;

// ============================================================
// Auth Controller (Server-side HttpOnly Cookie + Profile Cache)
// ============================================================
const Auth = {
  _serverVerified: false,

  // Đọc profile cache (chỉ dùng để hiển thị nhanh trước khi verifyWithServer hoàn tất)
  getSession() {
    try {
      const raw = sessionStorage.getItem(DB_KEYS.session) || localStorage.getItem(DB_KEYS.session);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.userId || !s.email) return null;
      return s;
    } catch {
      return null;
    }
  },

  _saveProfileCache(user) {
    if (!user) return;
    const { password, passwordHash, ...safe } = user;
    const cache = {
      userId: safe.id,
      name: safe.name,
      email: safe.email,
      role: safe.role,
      unit: safe.unit || 'Văn phòng VPS',
      department: safe.department || '',
      status: safe.status || 'active',
      cachedAt: Date.now()
    };
    sessionStorage.setItem(DB_KEYS.session, JSON.stringify(cache));
    localStorage.setItem(DB_KEYS.session, JSON.stringify(cache));
  },

  _clearLocalAuthData() {
    sessionStorage.removeItem(DB_KEYS.session);
    localStorage.removeItem(DB_KEYS.session);
    localStorage.removeItem(DB_KEYS.users);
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
    const fromDb = typeof UserDB !== 'undefined' ? UserDB.getById(session.userId) : null;
    if (fromDb) return fromDb;
    return {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: session.role,
      unit: session.unit,
      department: session.department,
      status: session.status || 'active'
    };
  },

  // Xác thực phiên thật sự với Server (/api/auth?action=me) – vá SEC-02 & FN-11
  async verifyWithServer() {
    const isAuthPage = window.location.pathname.endsWith('auth.html') || !!document.querySelector('.auth-page');
    try {
      const res = await fetch('/api/auth?action=me&t=' + Date.now(), {
        credentials: 'include',
        cache: 'no-store'
      });
      if (!res.ok) {
        this._clearLocalAuthData();
        if (!isAuthPage) {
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

      // Kiểm tra lại quyền nếu đang ở trang admin.html
      if (window.location.pathname.includes('admin.html') && !this.canAccessAdmin(json.user)) {
        window.location.href = 'index.html';
        return null;
      }

      // Đồng bộ dữ liệu đã phân quyền từ Server
      if (window.CloudDB) {
        await window.CloudDB.pull();
      }
      updateHeaderAuth();
      return json.user;
    } catch (e) {
      return this.getCurrentUser();
    }
  },

  // Đăng nhập 100% qua Server (/api/auth?action=login)
  async loginAsync(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();
    try {
      const res = await fetch('/api/auth?action=login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail, password: cleanPass })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok || !json.user) {
        return { success: false, message: json.error || 'Email hoặc mật khẩu không chính xác' };
      }
      this._serverVerified = true;
      this._saveProfileCache(json.user);
      if (window.CloudDB) {
        await window.CloudDB.pull();
      }
      return { success: true, user: json.user };
    } catch (e) {
      return { success: false, message: 'Không thể kết nối máy chủ xác thực. Vui lòng thử lại.' };
    }
  },

  // Logout: xóa HttpOnly cookie trên Server + dọn sạch cache nhạy cảm ở client
  async logout() {
    try {
      await fetch('/api/auth?action=logout', {
        method: 'POST',
        credentials: 'include'
      });
    } catch {}
    this._clearLocalAuthData();
    window.location.href = 'auth.html';
  },

  hasRole(role) {
    const user = this.getCurrentUser();
    return !!user && user.role === role;
  },

  hasFullAccess(userObj) {
    const user = userObj || this.getCurrentUser();
    return !!user && ['admin', 'ceo', 'general_director'].includes(user.role);
  },

  isUnitDirector(userObj) {
    const user = userObj || this.getCurrentUser();
    return !!user && user.role === 'unit_director';
  },

  canAccessAdmin(userObj) {
    const user = userObj || this.getCurrentUser();
    return this.hasFullAccess(user) || this.isUnitDirector(user);
  },

  isAdmin() {
    return this.canAccessAdmin();
  },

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
      setTimeout(() => { window.location.href = 'index.html'; }, 800);
      return false;
    }
    return true;
  },

  // Đổi mật khẩu qua Server (FN-12)
  async changePassword(oldPassword, newPassword) {
    try {
      const res = await fetch('/api/auth?action=change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ oldPassword, newPassword })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        return { success: false, message: json.error || 'Đổi mật khẩu thất bại' };
      }
      return { success: true, message: json.message || 'Đổi mật khẩu thành công!' };
    } catch {
      return { success: false, message: 'Lỗi kết nối máy chủ' };
    }
  },

  // Modal giao diện Đổi mật khẩu (FN-12)
  openChangePasswordModal() {
    let modal = document.getElementById('vpsChangePassModal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'vpsChangePassModal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,25,55,0.65);backdrop-filter:blur(6px);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="background:#fff;border-radius:20px;max-width:420px;width:100%;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.35);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <h3 style="margin:0;font-size:18px;font-weight:800;color:#00356b;">🔑 Đổi mật khẩu</h3>
          <button type="button" id="cpCloseBtn" aria-label="Đóng" style="background:#f1f5f9;border:none;width:32px;height:32px;border-radius:50%;cursor:pointer;font-weight:700;">✕</button>
        </div>
        <form id="vpsChangePassForm" autocomplete="off">
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Mật khẩu hiện tại *</label>
            <input type="password" id="cpOldPass" class="form-control" required placeholder="Nhập mật khẩu hiện tại">
          </div>
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Mật khẩu mới (tối thiểu 8 ký tự) *</label>
            <input type="password" id="cpNewPass" class="form-control" required minlength="8" placeholder="Nhập mật khẩu mới">
          </div>
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label">Xác nhận mật khẩu mới *</label>
            <input type="password" id="cpConfirmPass" class="form-control" required minlength="8" placeholder="Nhập lại mật khẩu mới">
          </div>
          <div id="cpErr" style="display:none;color:#dc2626;font-size:13px;margin-bottom:12px;background:#fef2f2;padding:8px 12px;border-radius:8px;border:1px solid #fecaca;"></div>
          <div style="display:flex;gap:10px;justify-content:flex-end;">
            <button type="button" id="cpCancelBtn" class="btn btn-secondary">Hủy</button>
            <button type="submit" id="cpSubmitBtn" class="btn btn-primary">💾 Lưu mật khẩu mới</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('#cpCloseBtn').addEventListener('click', close);
    modal.querySelector('#cpCancelBtn').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    modal.querySelector('#vpsChangePassForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const oldP = document.getElementById('cpOldPass').value.trim();
      const newP = document.getElementById('cpNewPass').value.trim();
      const cfmP = document.getElementById('cpConfirmPass').value.trim();
      const errEl = document.getElementById('cpErr');
      const btn = document.getElementById('cpSubmitBtn');
      errEl.style.display = 'none';

      if (newP.length < 8) {
        errEl.textContent = 'Mật khẩu mới phải có ít nhất 8 ký tự';
        errEl.style.display = 'block';
        return;
      }
      if (newP !== cfmP) {
        errEl.textContent = 'Mật khẩu xác nhận không khớp';
        errEl.style.display = 'block';
        return;
      }

      btn.disabled = true;
      btn.textContent = '⏳ Đang cập nhật...';
      const r = await Auth.changePassword(oldP, newP);
      btn.disabled = false;
      btn.textContent = '💾 Lưu mật khẩu mới';

      if (r.success) {
        close();
        showToast('✅ Đổi mật khẩu thành công! Các phiên cũ trên thiết bị khác đã được đăng xuất.', 'success', 4000);
      } else {
        errEl.textContent = r.message;
        errEl.style.display = 'block';
      }
    });
  }
};

// ─── Toast Notification (An toàn chống XSS – dùng textContent) ─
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

// ─── Modal Helper ─────────────────────────────────────────────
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
  if (e.target.classList.contains('modal-overlay')) {
    e.target.style.display = 'none';
    document.body.style.overflow = '';
  }
});

// ─── Update Header Auth State ─────────────────────────────────
function updateHeaderAuth() {
  const isAuthPage = window.location.pathname.endsWith('auth.html') || !!document.querySelector('.auth-page');
  if (!isAuthPage && !Auth.isLoggedIn()) {
    window.location.href = 'auth.html';
    return;
  }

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

    // Tự động chèn mục "Đổi mật khẩu" và sửa link "Khóa học của tôi" trong userDropdown (FN-08, FN-12)
    const dropdown = document.getElementById('userDropdown');
    if (dropdown) {
      dropdown.querySelectorAll('a').forEach(a => {
        if ((a.textContent || '').includes('Khóa học của tôi')) {
          a.setAttribute('href', 'courses.html?my=1');
        }
      });
      if (!dropdown.querySelector('[data-action="change-password"]')) {
        const logoutItem = dropdown.querySelector('[data-action="logout"]');
        const cpLink = document.createElement('a');
        cpLink.href = '#';
        cpLink.className = 'dropdown-item';
        cpLink.dataset.action = 'change-password';
        cpLink.innerHTML = '<span class="di-icon">🔑</span> Đổi mật khẩu';
        cpLink.addEventListener('click', (e) => {
          e.preventDefault();
          dropdown.classList.remove('open');
          Auth.openChangePasswordModal();
        });
        if (logoutItem && logoutItem.parentNode) {
          logoutItem.parentNode.insertBefore(cpLink, logoutItem);
        } else {
          dropdown.appendChild(cpLink);
        }
      }
    }
  } else {
    if (loginBtn) loginBtn.style.display = 'flex';
    if (userMenu) userMenu.style.display = 'none';
    if (adminLink) adminLink.style.display = 'none';
  }
}

// Initialize Auth & Security on DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
  updateHeaderAuth();
  VPSSecurity.initContentProtection();
  VPSSecurity.initSecurityBadge();
  setTimeout(() => VPSSecurity.initDynamicWatermark(), 350);

  // Luôn xác thực phiên thật với Server mỗi lần tải trang (trừ trang auth.html)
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
