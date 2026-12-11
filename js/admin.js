// ============================================================
// VPS Academy – Admin Panel Logic
// ============================================================

let currentAdminTab = 'dashboard';

// ─── Phân cấp Phạm vi Quản lý theo Đơn vị Thành viên ─────────
function _getAdminScope() {
  const user = Auth.getCurrentUser();
  const isFull = Auth.hasFullAccess(user); // Admin, CEO, Tổng Giám Đốc
  const isUnitDir = Auth.isUnitDirector(user); // Giám đốc Đơn vị
  const unit = user ? (user.unit || 'Văn phòng VPS') : '';
  return { user, isFull, isUnitDir, unit };
}

function _getScopedUsers(unitFilter = '') {
  const { isFull, unit } = _getAdminScope();
  let all = UserDB.getAll();
  if (!isFull) {
    all = all.filter(u => u.unit === unit);
  } else if (unitFilter) {
    all = all.filter(u => u.unit === unitFilter);
  }
  return all;
}

function _getScopedResults(unitFilter = '') {
  const scopedUserIds = new Set(_getScopedUsers(unitFilter).map(u => u.id));
  return ResultDB.getAll().filter(r => scopedUserIds.has(r.userId));
}

function _getScopedEnrollments(unitFilter = '') {
  const scopedUserIds = new Set(_getScopedUsers(unitFilter).map(u => u.id));
  return EnrollmentDB.getAll().filter(e => scopedUserIds.has(e.userId));
}

function initAdmin() {
  if (!Auth.requireAdmin()) return;
  const { isFull } = _getAdminScope();
  // Ẩn tab Cài đặt hệ thống & Danh mục gốc nếu chỉ là Giám đốc Đơn vị
  if (!isFull) {
    ['categories', 'settings', 'courses', 'lessons', 'quizzes'].forEach(t => {
      const navEl = document.querySelector(`.admin-nav-item[data-tab="${t}"]`);
      if (navEl && (t === 'settings' || t === 'categories')) navEl.style.display = 'none';
    });
  }
  loadTab('dashboard');
  // Nav items
  document.querySelectorAll('.admin-nav-item[data-tab]').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav-item').forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      loadTab(item.dataset.tab);
    });
  });

  // Khi CloudDB đồng bộ xong dữ liệu mới từ Cloud, tự động cập nhật giao diện Admin
  window.addEventListener('vps-cloud-synced', () => {
    const openModalEl = document.querySelector('.modal-overlay[style*="flex"]');
    if (!openModalEl) {
      loadTab(currentAdminTab);
    }
  });

  // Dữ liệu đã được đồng bộ an toàn 1 chiều từ Server sau khi Auth.verifyWithServer() xác thực
}

function loadTab(tab) {
  currentAdminTab = tab;
  const content = document.getElementById('adminContent');
  const title = document.getElementById('adminPageTitle');
  if (!content) return;
  const titles = {
    dashboard: '📊 Dashboard', users: '👥 Quản lý người dùng',
    courses: '📚 Quản lý khóa học', lessons: '🎥 Quản lý bài học',
    quizzes: '📝 Quản lý bài kiểm tra', results: '🏆 Kết quả học viên',
    categories: '📂 Danh mục', security: '🛡️ Trung tâm Bảo mật & 2FA', settings: '🌐 Cài đặt website',
  };
  if (title) title.textContent = titles[tab] || tab;
  if (tab === 'dashboard') renderDashboard(content);
  else if (tab === 'users') renderUsers(content);
  else if (tab === 'courses') renderCourses(content);
  else if (tab === 'lessons') renderLessons(content);
  else if (tab === 'quizzes') renderQuizzes(content);
  else if (tab === 'results') renderResults(content);
  else if (tab === 'categories') renderCategories(content);
  else if (tab === 'security') renderSecurityCenter(content);
  else if (tab === 'settings') renderSettings(content);
}

// ─── Dashboard ────────────────────────────────────────────────
window._dashUnitFilter = '';
window.changeDashUnitFilter = function(val) {
  window._dashUnitFilter = val;
  renderDashboard(document.getElementById('adminContent'));
};

function renderDashboard(el) {
  const { user, isFull, unit } = _getAdminScope();
  const activeUnitFilter = isFull ? (window._dashUnitFilter || '') : unit;
  const users = _getScopedUsers(activeUnitFilter);
  const courses = CourseDB.getAll();
  const results = _getScopedResults(activeUnitFilter);
  const enrollments = _getScopedEnrollments(activeUnitFilter);
  const passedCount = results.filter(r => r.passed).length;
  const avgScore = results.length ? Math.round(results.reduce((a, r) => a + r.score, 0) / results.length) : 0;

  // Chart data (results per course)
  const courseResultCounts = courses.map(c => ({
    name: c.title.substring(0, 20) + '...',
    count: results.filter(r => r.courseId === c.id).length,
  }));
  const maxCount = Math.max(...courseResultCounts.map(c => c.count), 1);

  // Recent results
  const recentResults = [...results].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)).slice(0, 8);

  const unitList = window.MEMBER_UNITS || ['Văn phòng VPS','Công ty Tân Hồng Hà','Công ty Việt','Công ty ITSS','Công ty XESCO','Công ty ITSSS'];

  el.innerHTML = `
    <!-- Scope Banner -->
    <div style="background:linear-gradient(135deg,#002b59 0%,#0054a6 60%,#0284c7 100%);color:white;padding:16px 22px;border-radius:16px;margin-bottom:22px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;box-shadow:0 8px 24px rgba(0,84,166,0.18);">
      <div>
        <div style="font-size:11.5px;color:#7dd3fc;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;">
          ${isFull ? '👑 QUYỀN ĐIỀU HÀNH TOÀN TẬP ĐOÀN (CEO / TỔNG GIÁM ĐỐC / ADMIN)' : '🏢 QUYỀN QUẢN LÝ CẤP ĐƠN VỊ THÀNH VIÊN'}
        </div>
        <div style="font-size:17px;font-weight:800;margin-top:2px;">
          ${isFull
            ? (activeUnitFilter ? `Đang xem dữ liệu: ${activeUnitFilter}` : 'Toàn Tập Đoàn VPS (Tất cả Đơn vị thành viên)')
            : `Đơn vị quản lý: ${unit}`}
        </div>
      </div>
      ${isFull ? `
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-size:12.5px;font-weight:600;color:#e0f2fe;">🏢 Lọc theo đơn vị:</span>
          <select onchange="changeDashUnitFilter(this.value)" style="padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.3);background:rgba(255,255,255,0.95);color:#00356b;font-weight:700;font-size:13px;cursor:pointer;">
            <option value="" ${!activeUnitFilter ? 'selected' : ''}>🌐 Toàn Tập đoàn VPS</option>
            ${unitList.map(uName => `<option value="${uName}" ${activeUnitFilter === uName ? 'selected' : ''}>🏢 ${uName}</option>`).join('')}
          </select>
        </div>
      ` : `<span style="background:rgba(255,255,255,0.18);padding:6px 14px;border-radius:99px;font-size:12px;font-weight:700;">🔒 Chỉ hiển thị dữ liệu của ${unit}</span>`}
    </div>

    <div class="stats-grid fade-in-up">
      <div class="stat-card">
        <div class="stat-icon" style="background:rgba(0,84,166,.1)">👥</div>
        <div class="stat-info"><div class="label">Nhân sự / Học viên</div><div class="value">${users.length}</div><div class="change">▲ ${users.filter(u=>u.role==='employee_new').length} nhân viên mới</div></div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background:rgba(245,166,35,.1)">📚</div>
        <div class="stat-info"><div class="label">Tổng khóa học</div><div class="value">${courses.length}</div><div class="change">▲ ${courses.filter(c=>c.status==='active').length} đang hoạt động</div></div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background:rgba(40,167,69,.1)">📝</div>
        <div class="stat-info"><div class="label">Bài kiểm tra đã nộp</div><div class="value">${results.length}</div><div class="change" style="color:var(--success);">✅ ${passedCount} đạt yêu cầu</div></div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background:rgba(0,198,255,.1)">⭐</div>
        <div class="stat-info"><div class="label">Điểm trung bình</div><div class="value">${avgScore}%</div><div class="change">📊 ${enrollments.length} lượt đăng ký</div></div>
      </div>
    </div>

    ${isFull && !activeUnitFilter ? `
      <div class="admin-table-card" style="margin-bottom:24px;">
        <div class="table-header"><span class="table-title">🏢 Thống kê theo Đơn vị Thành viên Tập Đoàn VPS</span></div>
        <div style="padding:18px 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;">
          ${unitList.map(uName => {
            const uUsers = UserDB.getAll().filter(x => x.unit === uName);
            const uIds = new Set(uUsers.map(x => x.id));
            const uResults = ResultDB.getAll().filter(r => uIds.has(r.userId));
            const dir = uUsers.find(x => x.role === 'unit_director');
            return `
              <div onclick="changeDashUnitFilter('${uName}')" style="background:#f4f9ff;border:1.5px solid #d0e1f5;border-bottom:4px solid #0284c7;border-radius:14px;padding:14px;cursor:pointer;transition:all .2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
                <div style="font-size:13.5px;font-weight:800;color:#00356b;margin-bottom:4px;">🏢 ${uName}</div>
                <div style="font-size:11.5px;color:#526f8e;margin-bottom:8px;">GĐ: <strong>${dir ? dir.name : 'Chưa gán'}</strong></div>
                <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;color:#0284c7;">
                  <span>👥 ${uUsers.length} nhân sự</span>
                  <span>📝 ${uResults.length} bài thi</span>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    ` : ''}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:24px;">
      <!-- Chart -->
      <div class="admin-table-card">
        <div class="table-header"><span class="table-title">📈 Bài nộp theo khóa học</span></div>
        <div style="padding:24px;">
          <div class="chart-bars">
            ${courseResultCounts.map(c => `
              <div class="chart-bar-wrap">
                <div class="chart-bar" style="height:${Math.round((c.count/maxCount)*100)}px" title="${c.count} bài nộp"></div>
                <div class="chart-bar-label" style="font-size:9px;text-align:center;width:40px;">${c.count}</div>
              </div>
            `).join('')}
          </div>
          <div style="display:flex;gap:4px;margin-top:8px;">
            ${courseResultCounts.map((c, i) => `<div style="flex:1;font-size:9px;color:var(--gray-500);text-align:center;overflow:hidden;">${i+1}</div>`).join('')}
          </div>
          <div style="margin-top:8px;font-size:11px;color:var(--gray-400);">Số thứ tự tương ứng với khóa học theo thứ tự</div>
        </div>
      </div>
      <!-- Phân bổ user -->
      <div class="admin-table-card">
        <div class="table-header"><span class="table-title">👥 Phân bổ theo cấp bậc</span></div>
        <div style="padding:24px;">
          ${Object.entries(ROLE_LABELS).map(([role, label]) => {
            const count = users.filter(u => u.role === role).length;
            const pct = Math.round((count / Math.max(users.length, 1)) * 100);
            return `
              <div style="margin-bottom:12px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                  <span style="font-size:12.5px;font-weight:600;color:var(--gray-700);">${label}</span>
                  <span style="font-size:12.5px;color:var(--gray-500);">${count} người (${pct}%)</span>
                </div>
                <div class="progress-bar" style="height:7px;">
                  <div class="progress-fill" style="width:${pct}%;background:${ROLE_COLORS[role] || '#0054a6'}"></div>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    </div>

    <!-- Recent Results -->
    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">🕐 Kết quả gần đây</span>
        <button class="btn btn-primary btn-sm" onclick="loadTab('results')">Xem tất cả</button>
      </div>
      ${recentResults.length ? `
        <table class="data-table">
          <thead><tr><th>Học viên</th><th>Đơn vị</th><th>Khóa học</th><th>Điểm</th><th>Kết quả</th><th>Ngày nộp</th></tr></thead>
          <tbody>
            ${recentResults.map(r => {
              const u = UserDB.getById(r.userId);
              const c = CourseDB.getById(r.courseId);
              return `<tr>
                <td><div class="user-cell"><div class="avatar">${u ? u.name.charAt(0) : '?'}</div><div><div class="u-name">${u ? u.name : 'Đã xóa'}</div><div class="u-email">${u ? u.email : ''}</div></div></div></td>
                <td style="font-size:12.5px;font-weight:600;color:#0054a6;">${u ? (u.unit || '–') : '–'}</td>
                <td style="font-size:13px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${c ? c.title : 'Đã xóa'}</td>
                <td><strong style="font-size:16px;color:${r.passed ? 'var(--success)' : 'var(--danger)'};">${r.score}%</strong></td>
                <td><span class="badge ${r.passed ? 'badge-active' : 'badge-inactive'}">${r.passed ? '✅ Đạt' : '❌ Chưa đạt'}</span></td>
                <td style="font-size:13px;color:var(--gray-500);">${formatDate(r.submittedAt)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>` : `<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">Chưa có kết quả</div></div>`}
    </div>`;
}

// ─── Users (Phân quyền theo Đơn vị Thành viên) ─────────────────
function renderUsers(el) {
  const { isFull, unit } = _getAdminScope();
  const users = _getScopedUsers();
  const unitList = window.MEMBER_UNITS || ['Văn phòng VPS','Công ty Tân Hồng Hà','Công ty Việt','Công ty ITSS','Công ty XESCO','Công ty ITSSS'];

  el.innerHTML = `
    <div class="admin-table-card">
      <div class="table-header" style="flex-wrap:wrap;gap:10px;">
        <span class="table-title" id="usersCountTitle">Danh sách nhân sự ${isFull ? 'Toàn Tập đoàn' : '– ' + unit} (${users.length})</span>
        <div class="table-actions" style="flex-wrap:wrap;gap:8px;">
          ${isFull ? `
            <select class="filter-select" id="userUnitFilter" onchange="filterUsers()">
              <option value="">🏢 Tất cả Đơn vị (${users.length})</option>
              <option value="Toàn Tập đoàn">👑 Toàn Tập đoàn (Lãnh đạo)</option>
              ${unitList.map(uName => `<option value="${uName}">🏢 ${uName}</option>`).join('')}
            </select>
          ` : `<span class="badge" style="background:#e0f2fe;color:#0054a6;padding:6px 12px;font-weight:700;">🏢 Đơn vị: ${unit}</span>`}
          <input type="search" name="vps_search_staff_noautofill" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" class="search-input" id="userSearch" placeholder="🔍 Tìm tên, email, đơn vị..." oninput="filterUsers()">
          <button class="btn btn-primary btn-sm" onclick="openUserModal()">+ Cấp tài khoản mới</button>
        </div>
      </div>
      <table class="data-table" id="usersTable">
        <thead><tr><th>Người dùng</th><th>Cấp bậc / Vai trò</th><th>Đơn vị thành viên</th><th>Phòng ban</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody id="usersBody">${renderUsersRows(users)}</tbody>
      </table>
    </div>
    ${userModal()}`;

  // Chống trình duyệt tự động điền (Autofill) email Admin vào ô tìm kiếm làm ẩn danh sách
  [50, 200, 500].forEach(delay => {
    setTimeout(() => {
      const sInput = document.getElementById('userSearch');
      if (sInput && document.activeElement !== sInput && sInput.value) {
        sInput.value = '';
        filterUsers();
      }
    }, delay);
  });
}

function renderUsersRows(users) {
  const { isFull, user: currentUser } = _getAdminScope();
  if (!users.length) {
    return `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--gray-500);">Không tìm thấy nhân sự phù hợp.</td></tr>`;
  }
  return users.map(u => {
    const canDelete = u.id !== 1 && u.id !== (currentUser && currentUser.id) && (isFull || !['admin','ceo','general_director','unit_director'].includes(u.role));
    const canEdit = isFull || !['admin','ceo','general_director'].includes(u.role);
    return `
    <tr id="user-row-${u.id}">
      <td><div class="user-cell">
        <div class="avatar" style="background:${ROLE_COLORS[u.role] || '#0054a6'}">${escHtml((u.name || 'U').charAt(0))}</div>
        <div><div class="u-name">${escHtml(u.name)}</div><div class="u-email">${escHtml(u.email)}</div></div>
      </div></td>
      <td><span class="badge" style="background:${(ROLE_COLORS[u.role]||'#0054a6')}18;color:${ROLE_COLORS[u.role]||'#0054a6'};font-weight:700;">${escHtml(ROLE_LABELS[u.role] || u.role)}</span></td>
      <td><strong style="font-size:12.5px;color:#00356b;">🏢 ${escHtml(u.unit || 'Văn phòng VPS')}</strong></td>
      <td style="font-size:13px;">${escHtml(u.department || '–')}</td>
      <td><span class="badge badge-${escHtml(u.status)}">${u.status === 'active' ? '✅ Hoạt động' : '❌ Vô hiệu'}</span></td>
      <td><div class="action-btns">
        <button type="button" class="action-btn view" onclick="copyUserLoginInvite(${u.id})" title="Sao chép Link đăng nhập gửi cho nhân sự">🔗 Gửi Link</button>
        ${canEdit ? `<button type="button" class="action-btn edit" onclick="openUserModal(${u.id})">✏️ Sửa</button>` : ''}
        ${isFull && String(u.id) !== String(currentUser && currentUser.id) ? `<button type="button" class="action-btn view" onclick="revokeUserSessionAdmin(${u.id})" title="Đăng xuất khẩn cấp thiết bị của người dùng này">🔒 Đá phiên</button>` : ''}
        ${canDelete ? `<button type="button" class="action-btn del" onclick="deleteUser(${u.id})">🗑️ Xóa</button>` : ''}
      </div></td>
    </tr>`;
  }).join('');
}

// SEC-01 & SEC-06: Chỉ sao chép link đăng nhập sạch (?email=), không đính kèm token tạo/ghi đè TK hay mật khẩu
window.copyUserLoginInvite = function(id) {
  const u = UserDB.getById(id);
  if (!u) return;
  const baseUrl = window.location.origin + window.location.pathname.replace(/admin\.html.*$/i, 'auth.html');
  const loginLink = `${baseUrl}?email=${encodeURIComponent(u.email)}`;
  const msg = `🔐 CỔNG ĐĂNG NHẬP HỆ THỐNG ĐÀO TẠO TẬP ĐOÀN VPS (VPS Academy)\n` +
    `👤 Họ tên: ${u.name}\n` +
    `🏢 Đơn vị: ${u.unit || 'Văn phòng VPS'}\n` +
    `📧 Email: ${u.email}\n` +
    `🌐 Link đăng nhập: ${loginLink}\n` +
    `(Mật khẩu được cấp riêng qua kênh bảo mật; vui lòng đổi mật khẩu ngay sau lần đăng nhập đầu tiên.)`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(msg).then(() => {
      showToast('📋 Đã sao chép Link đăng nhập an toàn cho ' + u.name + '!', 'success', 3500);
    }).catch(() => {
      prompt('Sao chép thông tin đăng nhập bên dưới để gửi cho nhân sự:', msg);
    });
  } else {
    prompt('Sao chép thông tin đăng nhập bên dưới để gửi cho nhân sự:', msg);
  }
};

window.filterUsers = function() {
  const sEl = document.getElementById('userSearch');
  const q = (sEl && !sEl.hasAttribute('readonly') ? sEl.value : '').trim().toLowerCase();
  const unitF = document.getElementById('userUnitFilter')?.value || '';
  const users = _getScopedUsers(unitF).filter(u =>
    !q ||
    (u.name || '').toLowerCase().includes(q) ||
    (u.email || '').toLowerCase().includes(q) ||
    (u.unit || '').toLowerCase().includes(q) ||
    (u.department || '').toLowerCase().includes(q)
  );
  const body = document.getElementById('usersBody');
  if (body) body.innerHTML = renderUsersRows(users);
};

function userModal() {
  const { isFull, unit } = _getAdminScope();
  const unitList = window.MEMBER_UNITS || ['Văn phòng VPS','Công ty Tân Hồng Hà','Công ty Việt','Công ty ITSS','Công ty XESCO','Công ty ITSSS'];

  return `
  <div class="modal-overlay" id="userModal">
    <div class="modal">
      <div class="modal-header">
        <h2 class="modal-title" id="userModalTitle">Cấp tài khoản người dùng</h2>
        <button type="button" class="modal-close" onclick="closeModal('userModal')">✕</button>
      </div>
      <div class="modal-body">
        <form id="adminUserForm" autocomplete="off" onsubmit="event.preventDefault();saveUser();">
          <input type="hidden" id="umId">
          <div class="form-row">
            <div class="form-group"><label class="form-label">Họ và tên <span class="required">*</span></label><input type="text" class="form-control" id="umName" name="vps_new_fullname" autocomplete="off" placeholder="Nguyễn Văn A"></div>
            <div class="form-group"><label class="form-label">Email đăng nhập <span class="required">*</span></label><input type="email" class="form-control" id="umEmail" name="vps_new_email" autocomplete="off" placeholder="email@vpsgroup.vn"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label" id="umPassLabel">Mật khẩu <span class="required">*</span></label><input type="password" class="form-control" id="umPass" name="vps_new_password" autocomplete="new-password" placeholder="Nhập mật khẩu cấp cho nhân sự"></div>
            <div class="form-group"><label class="form-label">Số điện thoại</label><input type="tel" class="form-control" id="umPhone" name="vps_new_phone" autocomplete="off" placeholder="0901234567"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">🏢 Đơn vị thành viên <span class="required">*</span></label>
              <select class="form-control" id="umUnit" ${!isFull ? 'disabled' : ''}>
                ${unitList.map(uName => `<option value="${uName}" ${(!isFull && uName === unit) ? 'selected' : ''}>🏢 ${uName}</option>`).join('')}
                ${isFull ? `<option value="Toàn Tập đoàn">👑 Toàn Tập đoàn VPS (CEO / TGĐ / Admin)</option>` : ''}
              </select>
            </div>
            <div class="form-group"><label class="form-label">🎖️ Cấp bậc / Phân quyền <span class="required">*</span></label>
              <select class="form-control" id="umRole">
                <option value="employee_new">Nhân viên mới</option>
                <option value="employee_old">Nhân viên chính thức</option>
                <option value="customer">Khách hàng</option>
                <option value="unit_director">Giám đốc Đơn vị (Quản lý đơn vị)</option>
                ${isFull ? `
                  <option value="general_director">Tổng Giám Đốc (Toàn quyền)</option>
                  <option value="ceo">CEO Tập đoàn (Toàn quyền)</option>
                  <option value="admin">Admin Hệ thống (Toàn quyền)</option>
                ` : ''}
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Phòng ban / Bộ phận</label><input type="text" class="form-control" id="umDept" autocomplete="off" placeholder="Kinh doanh / Kỹ thuật..."></div>
            <div class="form-group"><label class="form-label">Trạng thái</label>
              <select class="form-control" id="umStatus">
                <option value="active">✅ Hoạt động (Cho phép truy cập)</option>
                <option value="inactive">🔒 Vô hiệu hóa (Khóa truy cập)</option>
              </select>
            </div>
          </div>
        </form>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal('userModal')">Hủy</button>
        <button type="button" class="btn btn-primary" onclick="saveUser()">💾 Lưu tài khoản</button>
      </div>
    </div>
  </div>`;
}

window.openUserModal = function(id) {
  const { isFull, unit } = _getAdminScope();
  const titleEl = document.getElementById('userModalTitle');
  const idEl = document.getElementById('umId');
  const unitEl = document.getElementById('umUnit');
  const passLabel = document.getElementById('umPassLabel');
  const passInput = document.getElementById('umPass');

  if (id) {
    const u = UserDB.getById(id);
    if (!u) return;
    if (!isFull && u.unit !== unit) {
      showToast('Bạn chỉ có quyền chỉnh sửa nhân sự thuộc đơn vị ' + unit, 'error');
      return;
    }
    if (titleEl) titleEl.textContent = 'Chỉnh sửa tài khoản: ' + u.name;
    if (idEl) idEl.value = u.id;
    document.getElementById('umName').value = u.name || '';
    document.getElementById('umEmail').value = u.email || '';
    if (passInput) { passInput.value = ''; passInput.placeholder = 'Để trống nếu giữ nguyên mật khẩu cũ'; }
    if (passLabel) passLabel.innerHTML = 'Mật khẩu mới (để trống = giữ nguyên)';
    document.getElementById('umPhone').value = u.phone || '';
    document.getElementById('umRole').value = u.role || 'employee_new';
    if (unitEl) unitEl.value = u.unit || unit || 'Văn phòng VPS';
    document.getElementById('umDept').value = u.department || '';
    document.getElementById('umStatus').value = u.status || 'active';
  } else {
    if (titleEl) titleEl.textContent = 'Cấp tài khoản mới';
    if (idEl) idEl.value = '';
    ['umName','umEmail','umPass','umPhone','umDept'].forEach(i => {
      const el = document.getElementById(i);
      if (el) el.value = '';
    });
    if (passInput) passInput.placeholder = 'Nhập mật khẩu cấp cho nhân sự';
    if (passLabel) passLabel.innerHTML = 'Mật khẩu <span class="required">*</span>';
    document.getElementById('umRole').value = 'employee_new';
    if (unitEl) unitEl.value = isFull ? 'Văn phòng VPS' : unit;
    document.getElementById('umStatus').value = 'active';
  }
  openModal('userModal');
};

window.saveUser = async function() {
  const { isFull, unit: managerUnit } = _getAdminScope();
  const id = (document.getElementById('umId')?.value || '').trim();
  const name = (document.getElementById('umName')?.value || '').trim();
  const email = (document.getElementById('umEmail')?.value || '').trim().toLowerCase();
  const pass = (document.getElementById('umPass')?.value || '').trim();
  const phone = (document.getElementById('umPhone')?.value || '').trim();
  let role = document.getElementById('umRole')?.value || 'employee_new';
  let unit = isFull ? (document.getElementById('umUnit')?.value || 'Văn phòng VPS') : managerUnit;
  const dept = (document.getElementById('umDept')?.value || '').trim();
  const status = document.getElementById('umStatus')?.value || 'active';

  if (!isFull && ['admin', 'ceo', 'general_director', 'unit_director'].includes(role)) {
    showToast('Giám đốc đơn vị chỉ được cấp quyền Nhân viên hoặc Khách hàng!', 'error');
    return;
  }
  if (['admin', 'ceo', 'general_director'].includes(role)) {
    unit = 'Toàn Tập đoàn';
  }

  if (!name || !email) { showToast('Vui lòng điền đầy đủ Họ tên và Email', 'error'); return; }
  if (!id && !pass) { showToast('Vui lòng nhập mật khẩu cấp cho tài khoản mới', 'error'); return; }

  // Kiểm tra chính sách mật khẩu mạnh (10+ ký tự, HOA, thường, số, ký tự đặc biệt)
  if (pass && window.VPSSecurity) {
    const pErr = window.VPSSecurity.validatePasswordStrength(pass);
    if (pErr) { showToast('🛡️ ' + pErr, 'error', 4500); return; }
  }

  const existing = UserDB.getByEmail(email);
  if (existing && String(existing.id) !== String(id)) {
    showToast('Email "' + email + '" đã tồn tại trong hệ thống!', 'error');
    return;
  }

  const data = { name, email, role, unit, phone, department: dept, status };
  if (pass) data.password = pass;

  const payload = id ? { upsertUser: { ...UserDB.getById(id), ...data, id } } : { upsertUser: { ...data, id: Date.now() } };
  const res = window.CloudDB ? await window.CloudDB.push(payload) : { ok: false };
  if (!res || !res.ok) return;

  if (window.CloudDB) await window.CloudDB.pull();
  showToast(id ? '✅ Đã cập nhật & đồng bộ tài khoản: ' + name : '✅ Đã cấp tài khoản bảo mật cho: ' + name + ' (' + unit + ')', 'success');
  closeModal('userModal');
  renderUsers(document.getElementById('adminContent'));
};

window.revokeUserSessionAdmin = async function(id) {
  const u = UserDB.getById(id);
  if (!confirm(`Thu hồi phiên đăng nhập hiện tại của "${u ? u.name : id}" ngay lập tức?`)) return;
  const r = await Auth.revokeUserSession(id);
  if (r && r.ok) showToast('🔒 Đã thu hồi phiên đăng nhập thành công!', 'success');
  else showToast((r && r.error) || 'Không thể thu hồi phiên', 'error');
};

window.deleteUser = function(id) {
  const { isFull, unit } = _getAdminScope();
  const target = UserDB.getById(id);
  if (!target) return;
  if (!isFull && (target.unit !== unit || ['admin','ceo','general_director','unit_director'].includes(target.role))) {
    showToast('Bạn không có quyền xóa tài khoản này!', 'error');
    return;
  }
  const hasResults = ResultDB.getByUser(id).length > 0;
  const hasEnrolls = EnrollmentDB.getByUser(id).length > 0;
  const warnMsg = (hasResults || hasEnrolls)
    ? `⚠️ Tài khoản "${target.name}" đã có lịch sử học tập/kết quả thi.\nKhuyến nghị chọn "Sửa → Vô hiệu hóa" thay vì xóa.\n\nBạn vẫn muốn XÓA VĨNH VIỄN tài khoản này cùng toàn bộ dữ liệu liên quan?`
    : `Bạn có chắc chắn muốn xóa tài khoản "${target.name}" (${target.email})?`;
  if (!confirm(warnMsg)) return;
  UserDB.delete(id, true);
  showToast('Đã xóa tài khoản & đồng bộ lên máy chủ', 'success');
  renderUsers(document.getElementById('adminContent'));
};

// ─── Courses ───────────────────────────────────────────────────
function renderCourses(el) {
  const courses = CourseDB.getAll();
  const categories = CategoryDB.getAll();
  el.innerHTML = `
    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">Danh sách khóa học (${courses.length})</span>
        <div class="table-actions">
          <input type="search" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" class="search-input" id="courseSearch" placeholder="Tìm kiếm..." oninput="filterCoursesAdmin(this.value)">
          <button class="btn btn-primary btn-sm" onclick="openCourseModal()">+ Thêm khóa học</button>
        </div>
      </div>
      <table class="data-table">
        <thead><tr><th>Khóa học</th><th>Danh mục</th><th>Cấp độ</th><th>Đối tượng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody id="coursesBody">${renderCourseRows(courses, categories)}</tbody>
      </table>
    </div>
    ${courseModal(categories)}`;
}

function renderCourseRows(courses, categories) {
  return courses.map(c => {
    const cat = CategoryDB.getById(c.categoryId);
    return `<tr>
      <td><div style="max-width:280px"><div style="font-weight:600;color:var(--gray-800);font-size:14px;">${escHtml(c.title)}</div><div style="font-size:12px;color:var(--gray-500);">👨‍🏫 ${escHtml(c.instructor)}</div></div></td>
      <td><span style="font-size:13px;">${cat ? escHtml(cat.icon) + ' ' + escHtml(cat.name) : '–'}</span></td>
      <td><span class="badge" style="background:${LEVEL_COLORS[c.level] || '#0284c7'}22;color:${LEVEL_COLORS[c.level] || '#0284c7'};">${escHtml(c.level)}</span></td>
      <td style="font-size:12px;">${(c.allowedRoles || []).map(r => `<span class="badge badge-${escHtml(r)}" style="margin-right:2px;">${escHtml(ROLE_LABELS[r] || r)}</span>`).join('')}</td>
      <td><span class="badge badge-${escHtml(c.status)}">${c.status === 'active' ? '✅ Hoạt động' : '⏸ Ẩn'}</span></td>
      <td><div class="action-btns">
        <button class="action-btn view" onclick="window.location='course-detail.html?id=${c.id}'">👁️ Xem</button>
        <button class="action-btn edit" onclick="openCourseModal(${c.id})">✏️ Sửa</button>
        <button class="action-btn del" onclick="deleteCourse(${c.id})">🗑️</button>
      </div></td>
    </tr>`;
  }).join('');
}

window.filterCoursesAdmin = function(q) {
  const courses = CourseDB.getAll().filter(c => c.title.toLowerCase().includes(q.toLowerCase()) || c.instructor.toLowerCase().includes(q.toLowerCase()));
  const body = document.getElementById('coursesBody');
  if (body) body.innerHTML = renderCourseRows(courses, CategoryDB.getAll());
};

function courseModal(categories) {
  return `
  <div class="modal-overlay" id="courseModal">
    <div class="modal" style="max-width:720px;">
      <div class="modal-header">
        <h2 class="modal-title" id="courseModalTitle">Thêm khóa học</h2>
        <button class="modal-close" onclick="closeModal('courseModal')">✕</button>
      </div>
      <div class="modal-body" style="max-height:75vh;overflow-y:auto;">
        <input type="hidden" id="cmId">

        <!-- Tabs -->
        <div style="display:flex;gap:4px;margin-bottom:20px;background:var(--gray-100);border-radius:8px;padding:4px;">
          <button type="button" onclick="switchCourseTab('basic')" id="tabBasic" class="tab-btn-active" style="flex:1;padding:8px;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;background:white;color:var(--primary);box-shadow:var(--shadow-sm);">📋 Thông tin cơ bản</button>
          <button type="button" onclick="switchCourseTab('content')" id="tabContent" style="flex:1;padding:8px;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;background:transparent;color:var(--gray-500);">📝 Nội dung & Mục tiêu</button>
          <button type="button" onclick="switchCourseTab('access')" id="tabAccess" style="flex:1;padding:8px;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;background:transparent;color:var(--gray-500);">🔐 Phân quyền</button>
        </div>

        <!-- Tab 1: Basic -->
        <div id="courseTabBasic">
          <div class="form-group"><label class="form-label">Tên khóa học <span class="required">*</span></label><input type="text" class="form-control" id="cmTitle" placeholder="Tên khóa học"></div>
          <div class="form-group"><label class="form-label">Mô tả ngắn</label><textarea class="form-control" id="cmDesc" rows="2" placeholder="Mô tả ngắn gọn về khóa học..."></textarea></div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Danh mục</label>
              <select class="form-control" id="cmCat">
                ${categories.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label class="form-label">Cấp độ</label>
              <select class="form-control" id="cmLevel">
                <option value="Cơ bản">Cơ bản</option>
                <option value="Trung cấp">Trung cấp</option>
                <option value="Nâng cao">Nâng cao</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Giảng viên</label><input type="text" class="form-control" id="cmInstructor" placeholder="Tên giảng viên – Chức danh"></div>
            <div class="form-group"><label class="form-label">Thời lượng</label><input type="text" class="form-control" id="cmDuration" placeholder="6 giờ 30 phút"></div>
          </div>
          <div class="form-group"><label class="form-label">🖼️ URL hình ảnh thumbnail (để trống = dùng icon danh mục)</label><input type="url" class="form-control" id="cmThumbnail" placeholder="https://..."></div>
          <div class="form-group"><label class="form-label">Tags (cách nhau bởi dấu phẩy)</label><input type="text" class="form-control" id="cmTags" placeholder="tag1, tag2, tag3"></div>
          <div class="form-group"><label class="form-label">Trạng thái</label>
            <select class="form-control" id="cmStatus">
              <option value="active">✅ Hoạt động (Hiển thị)</option>
              <option value="draft">🔒 Ẩn (Nháp)</option>
            </select>
          </div>
        </div>

        <!-- Tab 2: Content -->
        <div id="courseTabContent" style="display:none;">
          <div class="form-group">
            <label class="form-label">🎯 Mục tiêu khóa học</label>
            <div style="font-size:12px;color:var(--gray-400);margin-bottom:6px;">Liệt kê những gì học viên sẽ đạt được (mỗi dòng một mục tiêu)</div>
            <textarea class="form-control" id="cmObjectives" rows="4" placeholder="- Hiểu được nguyên lý vận hành của máy photocopy&#10;- Biết cách bảo trì định kỳ&#10;- Xử lý được các sự cố thường gặp"></textarea>
          </div>
          <div class="form-group">
            <label class="form-label">📋 Đề cương / Nội dung khóa học</label>
            <div style="font-size:12px;color:var(--gray-400);margin-bottom:6px;">Tóm tắt các chương/phần của khóa học</div>
            <textarea class="form-control" id="cmOutline" rows="6" placeholder="Chương 1: Giới thiệu tổng quan&#10;- Bài 1.1: Lịch sử và phân loại&#10;- Bài 1.2: Các thành phần chính&#10;&#10;Chương 2: Vận hành cơ bản&#10;- Bài 2.1: Khởi động và tắt máy"></textarea>
          </div>
          <div class="form-group">
            <label class="form-label">⚠️ Yêu cầu tiên quyết</label>
            <textarea class="form-control" id="cmPrerequisites" rows="2" placeholder="Không yêu cầu kiến thức nền tảng. Phù hợp cho người mới bắt đầu."></textarea>
          </div>
        </div>

        <!-- Tab 3: Access -->
        <div id="courseTabAccess" style="display:none;">
          <div class="form-group">
            <label class="form-label">🏢 Đơn vị thành viên được học <span class="required">*</span></label>
            <div style="font-size:12px;color:var(--gray-500);margin-bottom:8px;">Không tích chọn đơn vị nào = Áp dụng cho Toàn Tập Đoàn VPS</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px;">
              ${(window.MEMBER_UNITS || ['Văn phòng VPS','Công ty Tân Hồng Hà','Công ty Việt','Công ty ITSS','Công ty XESCO','Công ty ITSSS']).map(uName => `
                <label style="display:flex;align-items:center;gap:10px;padding:10px 14px;border:1.5px solid var(--gray-200);border-radius:10px;cursor:pointer;background:#f8fbff;">
                  <input type="checkbox" value="${uName}" class="cm-unit-cb" style="width:16px;height:16px;cursor:pointer;">
                  <span style="font-size:13px;font-weight:700;color:#00356b;">🏢 ${uName}</span>
                </label>`).join('')}
            </div>
          </div>
          <div class="form-group"><label class="form-label">👥 Cấp bậc / Đối tượng học <span class="required">*</span></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              ${Object.entries(ROLE_LABELS).map(([role, label]) => `
                <label style="display:flex;align-items:center;gap:10px;padding:10px 14px;border:1.5px solid var(--gray-200);border-radius:10px;cursor:pointer;">
                  <input type="checkbox" value="${role}" class="cm-role-cb" style="width:16px;height:16px;cursor:pointer;">
                  <span style="font-size:13px;font-weight:600;color:var(--gray-700);">${label}</span>
                </label>`).join('')}
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModal('courseModal')">Hủy</button>
        <button class="btn btn-primary" onclick="saveCourse()">💾 Lưu khóa học</button>
      </div>
    </div>
  </div>`;
}

window.switchCourseTab = function(tab) {
  ['basic','content','access'].forEach(t => {
    document.getElementById('courseTab' + t.charAt(0).toUpperCase() + t.slice(1)).style.display = t === tab ? 'block' : 'none';
    const btn = document.getElementById('tab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (btn) {
      btn.style.background = t === tab ? 'white' : 'transparent';
      btn.style.color = t === tab ? 'var(--primary)' : 'var(--gray-500)';
      btn.style.boxShadow = t === tab ? 'var(--shadow-sm)' : 'none';
    }
  });
};

window.openCourseModal = function(id) {
  const titleEl = document.getElementById('courseModalTitle');
  const cats = CategoryDB.getAll();
  const catSelect = document.getElementById('cmCat');
  if (catSelect) catSelect.innerHTML = cats.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('');
  // Reset to first tab
  if (window.switchCourseTab) switchCourseTab('basic');
  if (id) {
    const c = CourseDB.getById(id);
    if (!c) return;
    if (titleEl) titleEl.textContent = 'Chỉnh sửa khóa học';
    document.getElementById('cmId').value = c.id;
    document.getElementById('cmTitle').value = c.title;
    document.getElementById('cmDesc').value = c.description;
    document.getElementById('cmCat').value = c.categoryId;
    document.getElementById('cmLevel').value = c.level;
    document.getElementById('cmInstructor').value = c.instructor;
    document.getElementById('cmDuration').value = c.duration;
    document.getElementById('cmTags').value = (c.tags || []).join(', ');
    document.getElementById('cmStatus').value = c.status;
    // New content fields
    const thumbnailEl = document.getElementById('cmThumbnail');
    if (thumbnailEl) thumbnailEl.value = c.thumbnail || '';
    const objEl = document.getElementById('cmObjectives');
    if (objEl) objEl.value = (c.objectives || []).join('\n');
    const outlineEl = document.getElementById('cmOutline');
    if (outlineEl) outlineEl.value = c.outline || '';
    const prereqEl = document.getElementById('cmPrerequisites');
    if (prereqEl) prereqEl.value = c.prerequisites || '';
    document.querySelectorAll('.cm-role-cb').forEach(cb => {
      cb.checked = (c.allowedRoles || []).includes(cb.value);
    });
    document.querySelectorAll('.cm-unit-cb').forEach(cb => {
      cb.checked = (c.allowedUnits || []).includes(cb.value);
    });
  } else {
    if (titleEl) titleEl.textContent = 'Thêm khóa học';
    document.getElementById('cmId').value = '';
    ['cmTitle','cmDesc','cmInstructor','cmDuration','cmTags'].forEach(i => document.getElementById(i).value = '');
    ['cmThumbnail','cmObjectives','cmOutline','cmPrerequisites'].forEach(i => { const el = document.getElementById(i); if(el) el.value=''; });
    document.getElementById('cmLevel').value = 'Cơ bản';
    document.getElementById('cmStatus').value = 'active';
    document.querySelectorAll('.cm-role-cb').forEach(cb => { cb.checked = true; });
    document.querySelectorAll('.cm-unit-cb').forEach(cb => { cb.checked = false; });
  }
  openModal('courseModal');
};

window.saveCourse = function() {
  const id = document.getElementById('cmId').value;
  const title = document.getElementById('cmTitle').value.trim();
  const roles = [...document.querySelectorAll('.cm-role-cb:checked')].map(cb => cb.value);
  const units = [...document.querySelectorAll('.cm-unit-cb:checked')].map(cb => cb.value);
  if (!title) { showToast('Vui lòng nhập tên khóa học', 'error'); return; }
  if (!roles.length) { showToast('Vui lòng chọn ít nhất một đối tượng học', 'error'); return; }
  const data = {
    title,
    description: document.getElementById('cmDesc').value.trim(),
    categoryId: parseInt(document.getElementById('cmCat').value),
    level: document.getElementById('cmLevel').value,
    instructor: document.getElementById('cmInstructor').value.trim(),
    duration: document.getElementById('cmDuration').value.trim(),
    tags: document.getElementById('cmTags').value.split(',').map(t => t.trim()).filter(Boolean),
    status: document.getElementById('cmStatus').value,
    thumbnail: (document.getElementById('cmThumbnail') || {}).value || '',
    objectives: ((document.getElementById('cmObjectives') || {}).value || '').split('\n').filter(l => l.trim()),
    outline: (document.getElementById('cmOutline') || {}).value || '',
    prerequisites: (document.getElementById('cmPrerequisites') || {}).value || '',
    allowedRoles: roles,
    allowedUnits: units.length ? units : ['ALL'],
    rating: 4.5, totalLessons: 0, lessonIds: [],
  };
  if (id) { CourseDB.update(id, data); showToast('Cập nhật khóa học thành công!', 'success'); }
  else { CourseDB.create(data); showToast('Thêm khóa học thành công!', 'success'); }
  closeModal('courseModal');
  renderCourses(document.getElementById('adminContent'));
};

window.deleteCourse = function(id) {
  const resCount = ResultDB.getByCourse(id).length;
  const msg = resCount > 0
    ? `⚠️ Khóa học này đã có ${resCount} kết quả bài thi của học viên.\nXóa khóa học sẽ xóa luôn bài học, bài kiểm tra và kết quả liên quan. Bạn có chắc chắn?`
    : 'Bạn có chắc muốn xóa khóa học này? Tất cả bài học, bài kiểm tra và ghi danh liên quan sẽ được dọn sạch.';
  if (!confirm(msg)) return;
  CourseDB.delete(id);
  showToast('Đã xóa khóa học & dọn sạch dữ liệu liên quan', 'success');
  renderCourses(document.getElementById('adminContent'));
};

// ─── Lessons ───────────────────────────────────────────────────
function renderLessons(el) {
  const courses = CourseDB.getAll();
  const lessons = LessonDB.getAll();
  let selectedCourse = courses[0];
  
  el.innerHTML = `
    <div class="admin-table-card" style="margin-bottom:20px;">
      <div class="table-header">
        <div style="display:flex;align-items:center;gap:12px;">
          <span class="table-title">Chọn khóa học:</span>
          <select class="filter-select" id="lessonCourseFilter" onchange="filterLessonsByCourse(this.value)" style="min-width:260px;">
            ${courses.map(c => `<option value="${c.id}">${c.title}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary btn-sm" onclick="openLessonModal()">+ Thêm bài học</button>
      </div>
    </div>
    <div id="lessonsTableWrap">${renderLessonTable(selectedCourse ? lessons.filter(l => l.courseId === selectedCourse.id) : [], selectedCourse)}</div>
    ${lessonModal(courses)}`;
  
  if (selectedCourse) window._currentLessonCourseId = selectedCourse.id;
}

window.filterLessonsByCourse = function(courseId) {
  window._currentLessonCourseId = parseInt(courseId);
  const lessons = LessonDB.getByCourse(courseId);
  const course = CourseDB.getById(courseId);
  const wrap = document.getElementById('lessonsTableWrap');
  if (wrap) wrap.innerHTML = renderLessonTable(lessons, course);
};

function renderLessonTable(lessons, course) {
  return `
    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">Bài học trong: ${course ? escHtml(course.title) : ''} (${lessons.length} bài)</span>
      </div>
      <table class="data-table">
        <thead><tr><th>#</th><th>Tên bài học</th><th>Thời lượng</th><th>Video URL</th><th>Tài liệu</th><th>Thao tác</th></tr></thead>
        <tbody>${lessons.length ? lessons.map(l => {
          const safeVid = (l.videoUrl && window.VPSSecurity && window.VPSSecurity.isSafeUrl(l.videoUrl) && !l.videoUrl.startsWith('local:'))
            ? `<a href="${escHtml(l.videoUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary);">🎥 Xem</a>`
            : (l.videoUrl && l.videoUrl.startsWith('local:') ? '<span>💾 File cục bộ</span>' : '–');
          return `
          <tr>
            <td style="font-weight:700;color:var(--primary);">${l.order}</td>
            <td><div style="font-weight:600;font-size:14px;">${escHtml(l.title)}</div><div style="font-size:12px;color:var(--gray-500);">${escHtml((l.description || '').substring(0,60))}...</div></td>
            <td style="font-size:13px;">🕐 ${escHtml(l.duration)}</td>
            <td style="font-size:12px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--primary);">${safeVid}</td>
            <td style="font-size:12px;">${l.docName ? '📄 ' + escHtml(l.docName) : '–'}</td>
            <td><div class="action-btns">
              <button class="action-btn edit" onclick="openLessonModal(${l.id})">✏️ Sửa</button>
              <button class="action-btn del" onclick="deleteLesson(${l.id})">🗑️</button>
            </div></td>
          </tr>`;
        }).join('') : '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--gray-500);">Chưa có bài học nào. Nhấn "+ Thêm bài học" để bắt đầu.</td></tr>'}
        </tbody>
      </table>
    </div>`;
}

function lessonModal(courses) {
  return `
  <div class="modal-overlay" id="lessonModal">
    <div class="modal" style="max-width:700px;">
      <div class="modal-header">
        <h2 class="modal-title" id="lessonModalTitle">Thêm bài học</h2>
        <button class="modal-close" onclick="closeModal('lessonModal')">✕</button>
      </div>
      <div class="modal-body" style="max-height:80vh;overflow-y:auto;">
        <input type="hidden" id="lmId">

        <div class="form-row">
          <div class="form-group"><label class="form-label">Khóa học</label>
            <select class="form-control" id="lmCourse">
              ${courses.map(c => `<option value="${c.id}">${c.title}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Số thứ tự</label><input type="number" class="form-control" id="lmOrder" min="1" value="1"></div>
        </div>
        <div class="form-group"><label class="form-label">Tên bài học <span class="required">*</span></label><input type="text" class="form-control" id="lmTitle" placeholder="Bài 1: Giới thiệu..."></div>
        <div class="form-group"><label class="form-label">Mô tả bài học</label><textarea class="form-control" id="lmDesc" rows="2" placeholder="Nội dung bài học..."></textarea></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Thời lượng</label><input type="text" class="form-control" id="lmDuration" placeholder="30 phút"></div>
          <div class="form-group"><label class="form-label">Loại</label>
            <select class="form-control" id="lmType"><option value="video">Video</option><option value="document">Tài liệu</option></select>
          </div>
        </div>

        <!-- ══ VIDEO ══════════════════════════════════════════════ -->
        <hr style="margin:14px 0;border-color:var(--gray-200);">
        <div style="font-size:13px;font-weight:700;color:var(--primary);margin-bottom:12px;">🎥 Cài đặt Video</div>

        <!-- Tab switcher: Upload vs URL -->
        <div style="display:flex;gap:0;border:1px solid var(--gray-200);border-radius:var(--radius-sm);overflow:hidden;margin-bottom:14px;width:fit-content;">
          <button id="videoTabUpload" onclick="switchVideoTab('upload')"
            style="padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;">
            📁 Tải lên từ máy
          </button>
          <button id="videoTabUrl" onclick="switchVideoTab('url')"
            style="padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;">
            🔗 Dán link URL
          </button>
        </div>

        <!-- Upload zone -->
        <div id="videoPanelUpload">
          <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 14px;background:rgba(225,29,72,.06);border:1px solid rgba(225,29,72,.2);border-radius:var(--radius-sm);margin-bottom:12px;">
            <span style="font-size:18px;flex-shrink:0;margin-top:1px;">⚠️</span>
            <div>
              <div style="font-size:13px;font-weight:700;color:#e11d48;margin-bottom:2px;">Lưu ý quan trọng!</div>
              <div style="font-size:12px;color:#b91c1c;line-height:1.6;">Video upload từ máy tính <strong>chỉ xem được trên trình duyệt này</strong>. Người dùng khác hoặc thiết bị khác sẽ <strong>không xem được</strong>.<br>👉 Khuyến nghị: Dùng tab <strong>"Dán link URL"</strong> với YouTube hoặc Google Drive để mọi người đều xem được.</div>
            </div>
          </div>
          <div id="videoDropZone" onclick="document.getElementById('videoFileInput').click()"
            style="border:2px dashed var(--gray-300);border-radius:var(--radius);padding:28px;text-align:center;cursor:pointer;background:var(--gray-50);transition:all .2s;"
            ondragover="event.preventDefault();this.style.borderColor='var(--primary)';this.style.background='rgba(26,58,107,.04)';"
            ondragleave="this.style.borderColor='var(--gray-300)';this.style.background='var(--gray-50)';"
            ondrop="handleVideoFileDrop(event)">
            <div style="font-size:36px;margin-bottom:8px;">🎬</div>
            <div style="font-size:14px;font-weight:600;color:var(--gray-700);">Kéo thả video vào đây hoặc nhấn để chọn file</div>
            <div style="font-size:12px;color:var(--gray-400);margin-top:6px;">Hỗ trợ: MP4, WebM, AVI, MOV · Dung lượng tối đa khuyến nghị 500MB</div>
          </div>
          <input type="file" id="videoFileInput" accept="video/*" style="display:none" onchange="handleVideoFileSelect(this)">
          <div id="videoUploadInfo" style="display:none;margin-top:10px;"></div>
        </div>

        <!-- URL input -->
        <div id="videoPanelUrl" style="display:none;">
          <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 14px;background:rgba(40,167,69,.06);border:1px solid rgba(40,167,69,.2);border-radius:var(--radius-sm);margin-bottom:12px;">
            <span style="font-size:18px;flex-shrink:0;margin-top:1px;">✅</span>
            <div style="font-size:12px;color:#166534;line-height:1.6;"><strong>Khuyến nghị:</strong> Dùng link YouTube hoặc Google Drive để video hoạt động trên <strong>mọi thiết bị</strong> và <strong>mọi người dùng</strong>.</div>
          </div>
          <div class="form-group">
            <label class="form-label">URL Video (YouTube, Google Drive, hoặc link trực tiếp)</label>
            <input type="url" class="form-control" id="lmVideoUrl" placeholder="https://www.youtube.com/watch?v=VIDEO_ID hoặc https://drive.google.com/...">
            <div class="form-hint">
              YouTube: https://www.youtube.com/watch?v=<strong>VIDEO_ID</strong> hoặc https://youtu.be/<strong>VIDEO_ID</strong><br>
              Google Drive: Share → Bất kỳ ai có link → Copy link
            </div>
          </div>
        </div>
        <!-- Hidden field lưu nguồn video -->
        <input type="hidden" id="lmVideoSource" value="url">

        <!-- ══ TÀI LIỆU ═══════════════════════════════════════════ -->
        <hr style="margin:14px 0;border-color:var(--gray-200);">
        <div style="font-size:13px;font-weight:700;color:var(--primary);margin-bottom:12px;">📄 Tài liệu (Chỉ xem online – Không tải về máy)</div>

        <div class="form-group">
          <label class="form-label">Tên hiển thị tài liệu</label>
          <input type="text" class="form-control" id="lmDocName" placeholder="Hướng dẫn cài đặt máy in.pdf">
        </div>

        <!-- Tab: Upload vs URL -->
        <div style="display:flex;gap:0;border:1px solid var(--gray-200);border-radius:var(--radius-sm);overflow:hidden;margin-bottom:14px;width:fit-content;">
          <button id="docTabUpload" onclick="switchDocTab('upload')"
            style="padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;">
            📁 Tải lên từ máy
          </button>
          <button id="docTabUrl" onclick="switchDocTab('url')"
            style="padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;">
            🔗 Dán link URL
          </button>
        </div>

        <!-- Doc upload zone -->
        <div id="docPanelUpload">
          <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 14px;background:rgba(225,29,72,.06);border:1px solid rgba(225,29,72,.2);border-radius:var(--radius-sm);margin-bottom:12px;">
            <span style="font-size:18px;flex-shrink:0;margin-top:1px;">⚠️</span>
            <div style="font-size:12px;color:#b91c1c;line-height:1.6;">Tài liệu upload <strong>chỉ xem được trên trình duyệt này</strong>. Dùng tab <strong>"Dán link URL"</strong> với Google Drive để mọi người đều xem được.</div>
          </div>
          <div id="docDropZone" onclick="document.getElementById('docFileInput').click()"
            style="border:2px dashed var(--gray-300);border-radius:var(--radius);padding:24px;text-align:center;cursor:pointer;background:var(--gray-50);transition:all .2s;"
            ondragover="event.preventDefault();this.style.borderColor='var(--primary)';this.style.background='rgba(26,58,107,.04)';"
            ondragleave="this.style.borderColor='var(--gray-300)';this.style.background='var(--gray-50)';"
            ondrop="handleDocFileDrop(event)">
            <div style="font-size:36px;margin-bottom:8px;">📄</div>
            <div style="font-size:14px;font-weight:600;color:var(--gray-700);">Kéo thả tài liệu vào đây hoặc nhấn để chọn file</div>
            <div style="font-size:12px;color:var(--gray-400);margin-top:6px;">Hỗ trợ: PDF, Word, Excel, PowerPoint · Dung lượng tối đa 50MB</div>
          </div>
          <input type="file" id="docFileInput" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none" onchange="handleDocFileSelect(this)">
          <div id="docUploadInfo" style="display:none;margin-top:10px;"></div>
        </div>

        <!-- Doc URL input -->
        <div id="docPanelUrl" style="display:none;">
          <div class="form-group">
            <label class="form-label">Link tài liệu (Google Drive hoặc URL PDF)</label>
            <input type="url" class="form-control" id="lmDocUrl" placeholder="https://drive.google.com/file/d/ID/view">
            <div class="form-hint">Google Drive: Share → Bất kỳ ai có link → Sao chép link</div>
          </div>
        </div>
        <input type="hidden" id="lmDocSource" value="url">

        <!-- ══ CÂU HỎI TƯƠNG TÁC ═══════════════════════════════════ -->
        <hr style="margin:14px 0;border-color:var(--gray-200);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <div style="font-size:13px;font-weight:700;color:var(--primary);">🎯 Câu hỏi tương tác trong video</div>
          <button type="button" class="btn btn-primary btn-sm" onclick="addInteractiveQ()">+ Thêm câu hỏi</button>
        </div>
        <div style="font-size:12px;color:var(--gray-500);margin-bottom:10px;">Câu hỏi sẽ bật ra tự động tại thời điểm chỉ định. Học viên phải trả lời đúng mới xem tiếp.</div>
        <div id="lmIQList" style="display:flex;flex-direction:column;gap:10px;"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModal('lessonModal')">Hủy</button>
        <button class="btn btn-primary" onclick="saveLesson()">💾 Lưu bài học</button>
      </div>
    </div>
  </div>`;
}

// ── Tab switchers ─────────────────────────────────────────────
window.switchVideoTab = function(tab) {
  const isUpload = tab === 'upload';
  document.getElementById('videoPanelUpload').style.display = isUpload ? 'block' : 'none';
  document.getElementById('videoPanelUrl').style.display    = isUpload ? 'none'  : 'block';
  document.getElementById('videoTabUpload').style.cssText   = isUpload
    ? 'padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;'
    : 'padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;';
  document.getElementById('videoTabUrl').style.cssText      = isUpload
    ? 'padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;'
    : 'padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;';
  document.getElementById('lmVideoSource').value = tab;
};

window.switchDocTab = function(tab) {
  const isUpload = tab === 'upload';
  document.getElementById('docPanelUpload').style.display = isUpload ? 'block' : 'none';
  document.getElementById('docPanelUrl').style.display    = isUpload ? 'none'  : 'block';
  document.getElementById('docTabUpload').style.cssText   = isUpload
    ? 'padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;'
    : 'padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;';
  document.getElementById('docTabUrl').style.cssText      = isUpload
    ? 'padding:8px 20px;font-size:13px;font-weight:600;background:white;color:var(--gray-500);border:none;cursor:pointer;'
    : 'padding:8px 20px;font-size:13px;font-weight:600;background:var(--primary);color:white;border:none;cursor:pointer;';
  document.getElementById('lmDocSource').value = tab;
};

// ── Upload handlers – Video ───────────────────────────────────
window.handleVideoFileDrop = function(e) {
  e.preventDefault();
  document.getElementById('videoDropZone').style.borderColor = 'var(--gray-300)';
  document.getElementById('videoDropZone').style.background  = 'var(--gray-50)';
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('video/')) processVideoFile(file);
  else showToast('Vui lòng chọn file video!', 'error');
};

window.handleVideoFileSelect = function(input) {
  const file = input.files[0];
  if (file) processVideoFile(file);
};

function processVideoFile(file) {
  const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500MB (SEC-10 / FN-10)
  if (!file.type || !file.type.startsWith('video/')) {
    showToast('Định dạng không hợp lệ! Vui lòng chọn tệp video (MP4/WebM).', 'error');
    return;
  }
  if (file.size > MAX_VIDEO_BYTES) {
    showToast('Video vượt quá dung lượng tối đa 500MB!', 'error');
    return;
  }
  const info = document.getElementById('videoUploadInfo');
  info.style.display = 'block';
  info.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(26,58,107,.05);border-radius:var(--radius);border:1px solid var(--gray-200);">
      <span style="font-size:24px;">🎬</span>
      <div style="flex:1;">
        <div style="font-size:13px;font-weight:600;color:var(--gray-800);">${escHtml(file.name)}</div>
        <div style="font-size:12px;color:var(--gray-500);">${FileStore.formatSize(file.size)}</div>
        <div style="font-size:11px;color:var(--warning);margin-top:4px;font-weight:600;">⚠️ Lưu ý: File upload cục bộ chỉ lưu trên trình duyệt này. Để học viên mọi thiết bị xem được, hãy dùng Link YouTube/MP4 hoặc kho lưu trữ tập trung.</div>
      </div>
    </div>`;

  window._pendingVideoFile = file;

  const dur = document.getElementById('lmDuration');
  if (dur && !dur.value) dur.value = '30 phút';
}

// ── Upload handlers – Document ────────────────────────────────
window.handleDocFileDrop = function(e) {
  e.preventDefault();
  document.getElementById('docDropZone').style.borderColor = 'var(--gray-300)';
  document.getElementById('docDropZone').style.background  = 'var(--gray-50)';
  const file = e.dataTransfer.files[0];
  if (file) processDocFile(file);
};

window.handleDocFileSelect = function(input) {
  const file = input.files[0];
  if (file) processDocFile(file);
};

function processDocFile(file) {
  const MAX_DOC_BYTES = 50 * 1024 * 1024; // 50MB (SEC-10 / FN-10)
  const allowedExt = /\.(pdf|docx?|pptx?|xlsx?)$/i;
  if (!allowedExt.test(file.name || '')) {
    showToast('Định dạng không hỗ trợ! Chỉ chấp nhận PDF, Word, PowerPoint, Excel.', 'error');
    return;
  }
  if (file.size > MAX_DOC_BYTES) {
    showToast('Tài liệu vượt quá dung lượng tối đa 50MB!', 'error');
    return;
  }
  const info = document.getElementById('docUploadInfo');
  info.style.display = 'block';
  info.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(26,58,107,.05);border-radius:var(--radius);border:1px solid var(--gray-200);">
      <span style="font-size:24px;">📄</span>
      <div style="flex:1;">
        <div style="font-size:13px;font-weight:600;color:var(--gray-800);">${escHtml(file.name)}</div>
        <div style="font-size:12px;color:var(--gray-500);">${FileStore.formatSize(file.size)}</div>
        <div style="font-size:11px;color:var(--warning);margin-top:4px;font-weight:600;">⚠️ Lưu ý: File upload cục bộ chỉ xem được trên trình duyệt này. Hãy dùng URL tài liệu tập trung để chia sẻ đa thiết bị.</div>
      </div>
    </div>`;

  window._pendingDocFile = file;

  const docNameEl = document.getElementById('lmDocName');
  if (docNameEl && !docNameEl.value) docNameEl.value = file.name;
}


window._iqCounter = 0;
window.addInteractiveQ = function(q) {
  const list = document.getElementById('lmIQList');
  if (!list) return;
  const idx = window._iqCounter++;
  const div = document.createElement('div');
  div.id = 'iqItem_' + idx;
  div.style.cssText = 'border:1px solid var(--gray-200);border-radius:var(--radius);padding:14px;background:var(--gray-50);position:relative;';
  div.innerHTML = `
    <button onclick="document.getElementById('iqItem_${idx}').remove()" style="position:absolute;top:8px;right:8px;background:none;border:none;font-size:16px;cursor:pointer;color:var(--gray-400);">✕</button>
    <div class="form-row" style="margin-bottom:8px;">
      <div class="form-group">
        <label class="form-label" style="font-size:11px;">⏱ Xuất hiện tại giây thứ</label>
        <input type="number" class="form-control" id="iqTs_${idx}" min="1" placeholder="60" value="${q ? q.timestamp : ''}" style="font-size:13px;">
      </div>
      <div class="form-group" style="flex:3;">
        <label class="form-label" style="font-size:11px;">❓ Câu hỏi</label>
        <input type="text" class="form-control" id="iqTxt_${idx}" placeholder="Nội dung câu hỏi..." value="${q ? q.text : ''}" style="font-size:13px;">
      </div>
    </div>
    ${['A','B','C','D'].map((ltr,i) => `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
        <span style="width:22px;height:22px;background:var(--primary-dark);color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;flex-shrink:0;">${ltr}</span>
        <input type="text" class="form-control" id="iqOpt_${idx}_${i}" placeholder="Đáp án ${ltr}" value="${q && q.options[i] ? q.options[i] : ''}" style="font-size:13px;flex:1;">
        <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--gray-600);white-space:nowrap;">
          <input type="radio" name="iqCorrect_${idx}" value="${i}" ${q && q.correct === i ? 'checked' : ''}> Đúng
        </label>
      </div>`).join('')}
  `;
  list.appendChild(div);
};

function collectInteractiveQs() {
  const list = document.getElementById('lmIQList');
  if (!list) return [];
  const items = list.querySelectorAll('[id^="iqItem_"]');
  const result = [];
  items.forEach(item => {
    const idx = item.id.replace('iqItem_', '');
    const ts   = parseInt(document.getElementById('iqTs_'  + idx)?.value);
    const txt  = document.getElementById('iqTxt_' + idx)?.value?.trim();
    const opts = [0,1,2,3].map(i => document.getElementById(`iqOpt_${idx}_${i}`)?.value?.trim() || '');
    const corEl = item.querySelector(`input[name="iqCorrect_${idx}"]:checked`);
    const cor  = corEl ? parseInt(corEl.value) : 0;
    if (ts && txt && opts.some(Boolean)) {
      result.push({ id: Date.now() + Math.random(), timestamp: ts, text: txt, options: opts, correct: cor });
    }
  });
  return result;
}

window.openLessonModal = function(id) {
  const titleEl = document.getElementById('lessonModalTitle');
  const iqList  = document.getElementById('lmIQList');
  window._iqCounter = 0;
  window._pendingVideoFile = null;
  window._pendingDocFile   = null;
  if (iqList) iqList.innerHTML = '';

  // Reset upload UI
  ['videoUploadInfo','docUploadInfo'].forEach(elId => { const el = document.getElementById(elId); if(el) { el.style.display='none'; el.innerHTML=''; } });
  ['videoFileInput','docFileInput'].forEach(elId => { const el = document.getElementById(elId); if(el) el.value=''; });

  if (id) {
    const l = LessonDB.getById(id);
    if (!l) return;
    if (titleEl) titleEl.textContent = 'Chỉnh sửa bài học';
    document.getElementById('lmId').value       = l.id;
    document.getElementById('lmCourse').value   = l.courseId;
    document.getElementById('lmOrder').value    = l.order;
    document.getElementById('lmTitle').value    = l.title;
    document.getElementById('lmDesc').value     = l.description;
    document.getElementById('lmDuration').value = l.duration;
    document.getElementById('lmDocName').value  = l.docName  || '';
    document.getElementById('lmType').value     = l.type     || 'video';

    // Video: kiểm tra local file hay URL
    const videoUrl  = l.videoUrl || '';
    const videoFile = l.videoFileId ? FileStore.getFileMeta(l.videoFileId) : null;
    if (l.videoFileId && videoFile) {
      switchVideoTab('upload');
      const info = document.getElementById('videoUploadInfo');
      if (info) {
        info.style.display = 'block';
        info.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(40,167,69,.06);border-radius:var(--radius);border:1px solid rgba(40,167,69,.2);">
            <span style="font-size:24px;">✅</span>
            <div style="flex:1;">
              <div style="font-size:13px;font-weight:600;color:var(--gray-800);">${videoFile.name}</div>
              <div style="font-size:12px;color:var(--success);">Đã lưu trong CSDL · ${FileStore.formatSize(videoFile.size)}</div>
              <button type="button" onclick="clearVideoUpload('${l.id}')" style="margin-top:6px;font-size:12px;color:#e11d48;background:none;border:none;cursor:pointer;padding:0;">🗑️ Xóa video này</button>
            </div>
          </div>`;
        window._existingVideoFileId = l.videoFileId;
      }
    } else {
      switchVideoTab('url');
      const urlEl = document.getElementById('lmVideoUrl');
      if (urlEl) urlEl.value = videoUrl;
    }

    // Document
    const docUrl  = l.docUrl || '';
    const docFile = l.docFileId ? FileStore.getFileMeta(l.docFileId) : null;
    if (l.docFileId && docFile) {
      switchDocTab('upload');
      const info = document.getElementById('docUploadInfo');
      if (info) {
        info.style.display = 'block';
        info.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(40,167,69,.06);border-radius:var(--radius);border:1px solid rgba(40,167,69,.2);">
            <span style="font-size:24px;">✅</span>
            <div style="flex:1;">
              <div style="font-size:13px;font-weight:600;color:var(--gray-800);">${docFile.name}</div>
              <div style="font-size:12px;color:var(--success);">Đã lưu trong CSDL · ${FileStore.formatSize(docFile.size)}</div>
              <button type="button" onclick="clearDocUpload('${l.id}')" style="margin-top:6px;font-size:12px;color:#e11d48;background:none;border:none;cursor:pointer;padding:0;">🗑️ Xóa tài liệu này</button>
            </div>
          </div>`;
        window._existingDocFileId = l.docFileId;
      }
    } else {
      switchDocTab('url');
      const urlEl = document.getElementById('lmDocUrl');
      if (urlEl) urlEl.value = docUrl;
    }

    // Load interactive questions
    (l.interactiveQs || []).forEach(q => window.addInteractiveQ(q));
  } else {
    if (titleEl) titleEl.textContent = 'Thêm bài học';
    document.getElementById('lmId').value = '';
    if (window._currentLessonCourseId) document.getElementById('lmCourse').value = window._currentLessonCourseId;
    const lessons = window._currentLessonCourseId ? LessonDB.getByCourse(window._currentLessonCourseId) : [];
    document.getElementById('lmOrder').value = lessons.length + 1;
    ['lmTitle','lmDesc','lmDuration','lmDocName'].forEach(i => document.getElementById(i).value = '');
    const urlEl = document.getElementById('lmVideoUrl'); if(urlEl) urlEl.value = '';
    const docUrlEl = document.getElementById('lmDocUrl'); if(docUrlEl) docUrlEl.value = '';
    document.getElementById('lmType').value = 'video';
    switchVideoTab('url');
    switchDocTab('url');
    window._existingVideoFileId = null;
    window._existingDocFileId   = null;
  }
  openModal('lessonModal');
};

window.saveLesson = async function() {
  const id    = document.getElementById('lmId').value;
  const title = document.getElementById('lmTitle').value.trim();
  if (!title) { showToast('Vui lòng nhập tên bài học', 'error'); return; }
  const courseId     = parseInt(document.getElementById('lmCourse').value);
  const videoSource  = (document.getElementById('lmVideoSource') || {}).value || 'url';
  const docSource    = (document.getElementById('lmDocSource')   || {}).value || 'url';

  const modalFooter = document.querySelector('#lessonModal .modal-footer');
  const saveBtn     = modalFooter ? modalFooter.querySelector('.btn-primary') : null;
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '⏳ Đang lưu...'; }

  try {
    const lessonId = id ? parseInt(id) : Date.now();

    // Video: save pending upload directly
    let videoUrl     = '';
    let videoFileId  = window._existingVideoFileId || '';
    if (videoSource === 'upload' && window._pendingVideoFile) {
      const permVideoId = 'video_' + lessonId;
      await FileStore.saveFile(permVideoId, window._pendingVideoFile);
      videoFileId = permVideoId;
      videoUrl    = 'local:' + permVideoId;
    } else if (videoSource === 'upload' && videoFileId) {
      videoUrl = 'local:' + videoFileId;
    } else if (videoSource === 'url') {
      const urlEl = document.getElementById('lmVideoUrl');
      videoUrl    = urlEl ? urlEl.value.trim() : '';
      videoFileId = '';
    }

    // Document: save pending upload directly
    let docUrl    = '';
    let docFileId = window._existingDocFileId || '';
    if (docSource === 'upload' && window._pendingDocFile) {
      const permDocId = 'doc_' + lessonId;
      await FileStore.saveFile(permDocId, window._pendingDocFile);
      docFileId = permDocId;
      docUrl    = 'local:' + permDocId;
    } else if (docSource === 'upload' && docFileId) {
      docUrl = 'local:' + docFileId;
    } else if (docSource === 'url') {
      const urlEl = document.getElementById('lmDocUrl');
      docUrl      = urlEl ? urlEl.value.trim() : '';
      docFileId   = '';
    }

    const data = {
      courseId,
      title,
      description:   document.getElementById('lmDesc').value.trim(),
      duration:      document.getElementById('lmDuration').value.trim() || '30 phút',
      order:         parseInt(document.getElementById('lmOrder').value) || 1,
      videoUrl,
      videoFileId,
      docName:       document.getElementById('lmDocName').value.trim(),
      docUrl,
      docFileId,
      type:          document.getElementById('lmType').value,
      interactiveQs: collectInteractiveQs(),
    };

    if (id) {
      LessonDB.update(id, data);
      showToast('Cập nhật bài học thành công!', 'success');
    } else {
      const lessonData = { ...data, id: lessonId };
      const allLessons = LessonDB.getAll();
      allLessons.push(lessonData);
      const { setDB, DB_KEYS } = _getDBHelpers();
      setDB(DB_KEYS.lessons, allLessons);
      const course = CourseDB.getById(courseId);
      if (course) CourseDB.update(courseId, { totalLessons: LessonDB.getByCourse(courseId).length });
      showToast('Thêm bài học thành công!', 'success');
    }

    // Reset pending
    window._pendingVideoFile    = null;
    window._pendingDocFile      = null;
    window._existingVideoFileId = null;
    window._existingDocFileId   = null;

    closeModal('lessonModal');
    filterLessonsByCourse(courseId);
  } catch (err) {
    showToast('Lỗi lưu bài học: ' + err.message, 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Lưu bài học'; }
  }
};

function _getDBHelpers() {
  return { setDB: window._setDB || ((k,v) => localStorage.setItem(k, JSON.stringify(v))), DB_KEYS: window.DB_KEYS };
}



window.deleteLesson = function(id) {
  if (!confirm('Xóa bài học này?')) return;
  const lesson = LessonDB.getById(id);
  if (!lesson) return;
  const courseId = lesson.courseId;
  LessonDB.delete(id);
  const lessonCount = LessonDB.getByCourse(courseId).length;
  CourseDB.update(courseId, { totalLessons: lessonCount });
  showToast('Đã xóa bài học', 'success');
  filterLessonsByCourse(courseId);
};

// ─── Quizzes ───────────────────────────────────────────────────
function renderQuizzes(el) {
  const quizzes = QuizDB.getAll();
  el.innerHTML = `
    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">Quản lý bài kiểm tra (${quizzes.length})</span>
        <button class="btn btn-primary btn-sm" onclick="openQuizModal()">+ Tạo bài kiểm tra</button>
      </div>
      <table class="data-table">
        <thead><tr><th>Bài kiểm tra</th><th>Khóa học</th><th>Số câu</th><th>Thời gian</th><th>Điểm đạt</th><th>Thao tác</th></tr></thead>
        <tbody>${quizzes.map(q => {
          const c = CourseDB.getById(q.courseId);
          return `<tr>
            <td style="font-weight:600;">${q.title}</td>
            <td style="font-size:13px;">${c ? c.title.substring(0,40) + '...' : '–'}</td>
            <td><span class="badge badge-active">${q.questions.length} câu</span></td>
            <td>⏱ ${q.timeLimit} phút</td>
            <td>${q.passingScore}%</td>
            <td><div class="action-btns">
              <button class="action-btn edit" onclick="openQuizModal(${q.id})">✏️ Sửa</button>
              <button class="action-btn del" onclick="deleteQuiz(${q.id})">🗑️</button>
            </div></td>
          </tr>`;
        }).join('')}
        </tbody>
      </table>
    </div>
    ${quizModalHTML()}`;
}

function quizModalHTML() {
  const courses = CourseDB.getAll();
  return `
  <div class="modal-overlay" id="quizModal">
    <div class="modal" style="max-width:700px;">
      <div class="modal-header">
        <h2 class="modal-title" id="quizModalTitle">Tạo bài kiểm tra</h2>
        <button class="modal-close" onclick="closeModal('quizModal')">✕</button>
      </div>
      <div class="modal-body">
        <input type="hidden" id="qmId">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Tên bài kiểm tra <span class="required">*</span></label><input type="text" class="form-control" id="qmTitle" placeholder="Kiểm tra: Tên khóa học"></div>
          <div class="form-group"><label class="form-label">Khóa học</label>
            <select class="form-control" id="qmCourse">${courses.map(c => `<option value="${c.id}">${c.title}</option>`).join('')}</select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Thời gian (phút)</label><input type="number" class="form-control" id="qmTime" value="20" min="5"></div>
          <div class="form-group"><label class="form-label">Điểm đạt yêu cầu (%)</label><input type="number" class="form-control" id="qmPass" value="70" min="50" max="100"></div>
        </div>
        <div class="divider"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <h4 style="font-weight:700;color:var(--gray-800);">📝 Câu hỏi</h4>
          <button class="btn btn-primary btn-sm" onclick="addQuestion()">+ Thêm câu hỏi</button>
        </div>
        <div id="questionsContainer"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModal('quizModal')">Hủy</button>
        <button class="btn btn-primary" onclick="saveQuiz()">💾 Lưu bài kiểm tra</button>
      </div>
    </div>
  </div>`;
}

let _editQuizQuestions = [];

function renderQuestionsUI() {
  const cont = document.getElementById('questionsContainer');
  if (!cont) return;
  if (!_editQuizQuestions.length) {
    cont.innerHTML = '<div style="text-align:center;padding:24px;color:var(--gray-500);background:var(--gray-50);border-radius:var(--radius);">Chưa có câu hỏi. Nhấn "Thêm câu hỏi" để bắt đầu.</div>';
    return;
  }
  cont.innerHTML = _editQuizQuestions.map((q, qi) => `
    <div style="background:var(--gray-50);border-radius:var(--radius);padding:16px;margin-bottom:16px;border:1px solid var(--gray-200);">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
        <span style="font-weight:700;color:var(--primary);">Câu ${qi + 1}</span>
        <button onclick="removeQuestion(${qi})" style="margin-left:auto;background:var(--danger);color:white;border:none;border-radius:99px;padding:4px 10px;font-size:12px;cursor:pointer;">Xóa</button>
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <input type="text" class="form-control" placeholder="Nội dung câu hỏi..." value="${q.text}" oninput="_editQuizQuestions[${qi}].text=this.value">
      </div>
      ${q.options.map((opt, oi) => `
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
          <input type="radio" name="correct-${qi}" value="${oi}" ${q.correct === oi ? 'checked' : ''} onchange="_editQuizQuestions[${qi}].correct=${oi}" style="width:16px;height:16px;accent-color:var(--success);" title="Đáp án đúng">
          <input type="text" class="form-control" style="flex:1;padding:8px 12px;" placeholder="Đáp án ${String.fromCharCode(65+oi)}..." value="${opt}" oninput="_editQuizQuestions[${qi}].options[${oi}]=this.value">
        </div>`).join('')}
      <div style="font-size:12px;color:var(--gray-500);margin-top:4px;">💡 Click vào radio button để chọn đáp án đúng</div>
    </div>`).join('');
}

window.addQuestion = function() {
  _editQuizQuestions.push({ id: Date.now(), text: '', options: ['', '', '', ''], correct: 0 });
  renderQuestionsUI();
};

window.removeQuestion = function(idx) {
  _editQuizQuestions.splice(idx, 1);
  renderQuestionsUI();
};

window.openQuizModal = function(id) {
  _editQuizQuestions = [];
  if (id) {
    const q = QuizDB.getById(id);
    if (!q) return;
    document.getElementById('quizModalTitle').textContent = 'Chỉnh sửa bài kiểm tra';
    document.getElementById('qmId').value = q.id;
    document.getElementById('qmTitle').value = q.title;
    document.getElementById('qmCourse').value = q.courseId;
    document.getElementById('qmTime').value = q.timeLimit;
    document.getElementById('qmPass').value = q.passingScore;
    _editQuizQuestions = q.questions.map(q => ({ ...q, options: [...q.options] }));
  } else {
    document.getElementById('quizModalTitle').textContent = 'Tạo bài kiểm tra';
    document.getElementById('qmId').value = '';
    ['qmTitle'].forEach(i => document.getElementById(i).value = '');
    document.getElementById('qmTime').value = 20;
    document.getElementById('qmPass').value = 70;
  }
  renderQuestionsUI();
  openModal('quizModal');
};

window.saveQuiz = function() {
  const id = document.getElementById('qmId').value;
  const title = document.getElementById('qmTitle').value.trim();
  if (!title) { showToast('Vui lòng nhập tên bài kiểm tra', 'error'); return; }
  if (!_editQuizQuestions.length) { showToast('Vui lòng thêm ít nhất 1 câu hỏi', 'error'); return; }
  const data = {
    title,
    courseId: parseInt(document.getElementById('qmCourse').value),
    timeLimit: parseInt(document.getElementById('qmTime').value) || 20,
    passingScore: parseInt(document.getElementById('qmPass').value) || 70,
    questions: _editQuizQuestions.map((q, i) => ({ ...q, id: i + 1 })),
  };
  if (id) { QuizDB.update(id, data); showToast('Cập nhật bài kiểm tra thành công!', 'success'); }
  else { QuizDB.create(data); showToast('Tạo bài kiểm tra thành công!', 'success'); }
  closeModal('quizModal');
  renderQuizzes(document.getElementById('adminContent'));
};

window.deleteQuiz = function(id) {
  if (!confirm('Xóa bài kiểm tra này?')) return;
  QuizDB.delete(id);
  showToast('Đã xóa bài kiểm tra', 'success');
  renderQuizzes(document.getElementById('adminContent'));
};

// ─── Results (Phân quyền xem theo Đơn vị Thành viên) ──────────
function renderResults(el) {
  const { isFull, unit } = _getAdminScope();
  const results = [..._getScopedResults()].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  const courses = CourseDB.getAll();
  const unitList = window.MEMBER_UNITS || ['Văn phòng VPS','Công ty Tân Hồng Hà','Công ty Việt','Công ty ITSS','Công ty XESCO','Công ty ITSSS'];

  el.innerHTML = `
    <div class="admin-table-card">
      <div class="table-header" style="flex-wrap:wrap;gap:10px;">
        <span class="table-title">Kết quả học tập &amp; kiểm tra ${isFull ? 'Toàn Tập đoàn' : '– ' + unit} (${results.length} bài nộp)</span>
        <div class="table-actions" style="flex-wrap:wrap;gap:8px;">
          ${isFull ? `
            <select class="filter-select" id="resultUnitFilter" onchange="filterResults()">
              <option value="">🏢 Tất cả Đơn vị</option>
              ${unitList.map(uName => `<option value="${uName}">🏢 ${uName}</option>`).join('')}
            </select>
          ` : `<span class="badge" style="background:#e0f2fe;color:#0054a6;padding:6px 12px;font-weight:700;">🏢 Đơn vị: ${unit}</span>`}
          <select class="filter-select" id="resultRoleFilter" onchange="filterResults()">
            <option value="">Tất cả vai trò</option>
            ${Object.entries(ROLE_LABELS).map(([r, l]) => `<option value="${r}">${l}</option>`).join('')}
          </select>
          <select class="filter-select" id="resultCourseFilter" onchange="filterResults()">
            <option value="">Tất cả khóa học</option>
            ${courses.map(c => `<option value="${c.id}">${c.title.substring(0,40)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div id="resultsTableBody">
        ${renderResultRows(results)}
      </div>
    </div>`;
}

function renderResultRows(results) {
  if (!results.length) return '<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">Chưa có kết quả</div><div class="empty-desc">Chưa có bài kiểm tra nào trong phạm vi đơn vị này.</div></div>';
  return `<table class="data-table">
    <thead><tr><th>Học viên</th><th>Đơn vị thành viên</th><th>Vai trò</th><th>Khóa học</th><th>Điểm</th><th>Kết quả</th><th>Câu đúng</th><th>Thời gian</th><th>Ngày nộp</th></tr></thead>
    <tbody>${results.map(r => {
      const u = UserDB.getById(r.userId);
      const c = CourseDB.getById(r.courseId);
      const mins = Math.floor((r.timeTaken||0)/60);
      const secs = (r.timeTaken||0) % 60;
      return `<tr>
        <td><div class="user-cell"><div class="avatar" style="background:${u ? (ROLE_COLORS[u.role]||'#0054a6') : '#ccc'}">${u ? escHtml((u.name || '?').charAt(0)) : '?'}</div><div><div class="u-name">${u ? escHtml(u.name) : 'Đã xóa'}</div><div class="u-email">${u ? escHtml(u.email) : ''}</div></div></div></td>
        <td><strong style="font-size:12.5px;color:#0054a6;">🏢 ${u ? escHtml(u.unit || '–') : '–'}</strong></td>
        <td>${u ? `<span class="badge" style="background:${(ROLE_COLORS[u.role]||'#0054a6')}18;color:${ROLE_COLORS[u.role]||'#0054a6'};">${escHtml(ROLE_LABELS[u.role] || u.role)}</span>` : '–'}</td>
        <td style="font-size:13px;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${c ? escHtml(c.title) : 'Đã xóa'}</td>
        <td><strong style="font-size:18px;color:${r.passed ? 'var(--success)' : 'var(--danger)'};">${r.bestScore ?? r.score}%</strong>${r.attemptCount > 1 ? `<div style="font-size:11px;color:#64748b;">(${r.attemptCount} lần thi)</div>` : ''}</td>
        <td><span class="badge ${r.passed ? 'badge-active' : 'badge-inactive'}">${r.passed ? '✅ Đạt' : '❌ Chưa đạt'}</span></td>
        <td style="font-size:13px;">${r.correctCount}/${r.totalQuestions} câu</td>
        <td style="font-size:13px;">⏱ ${mins}:${String(secs).padStart(2,'0')}</td>
        <td style="font-size:12px;color:var(--gray-500);">${formatDate(r.submittedAt)}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

window.filterResults = function() {
  const unitF = document.getElementById('resultUnitFilter')?.value || '';
  const roleF = document.getElementById('resultRoleFilter')?.value || '';
  const courseF = document.getElementById('resultCourseFilter')?.value || '';
  let results = [..._getScopedResults(unitF)].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  if (roleF) {
    const uids = _getScopedUsers(unitF).filter(u => u.role === roleF).map(u => u.id);
    results = results.filter(r => uids.includes(r.userId));
  }
  if (courseF) results = results.filter(r => r.courseId === parseInt(courseF));
  const body = document.getElementById('resultsTableBody');
  if (body) body.innerHTML = renderResultRows(results);
};

// ─── Categories ────────────────────────────────────────────────
function renderCategories(el) {
  const cats = CategoryDB.getAll();
  el.innerHTML = `
    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">Danh mục (${cats.length})</span>
        <button class="btn btn-primary btn-sm" onclick="openCatModal()">+ Thêm danh mục</button>
      </div>
      <table class="data-table">
        <thead><tr><th>Danh mục</th><th>Icon</th><th>Màu sắc</th><th>Mô tả</th><th>Thao tác</th></tr></thead>
        <tbody>${cats.map(c => `
          <tr>
            <td style="font-weight:600;">${escHtml(c.name)}</td>
            <td style="font-size:24px;">${escHtml(c.icon)}</td>
            <td><div style="display:flex;align-items:center;gap:8px;"><div style="width:24px;height:24px;border-radius:50%;background:${escHtml(c.color)};"></div><span style="font-size:13px;">${escHtml(c.color)}</span></div></td>
            <td style="font-size:13px;color:var(--gray-500);">${escHtml(c.description || '–')}</td>
            <td><div class="action-btns">
              <button class="action-btn edit" onclick="openCatModal(${c.id})">✏️ Sửa</button>
              <button class="action-btn del" onclick="deleteCat(${c.id})">🗑️</button>
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="modal-overlay" id="catModal">
      <div class="modal" style="max-width:520px;">
        <div class="modal-header"><h2 class="modal-title" id="catModalTitle">Thêm danh mục</h2><button class="modal-close" onclick="closeModal('catModal')">✕</button></div>
        <div class="modal-body">
          <input type="hidden" id="catId">
          <div class="form-group"><label class="form-label">Tên danh mục <span class="required">*</span></label><input type="text" class="form-control" id="catName" placeholder="Tên danh mục"></div>
          
          <!-- Icon Picker -->
          <div class="form-group">
            <label class="form-label">🎨 Chọn icon (click để chọn)</label>
            <div id="catIconPreview" style="font-size:36px;text-align:center;padding:12px;background:var(--gray-50);border-radius:var(--radius);margin-bottom:10px;cursor:default;border:2px solid var(--primary);">📚</div>
            <input type="hidden" id="catIcon" value="📚">
            <div id="iconPickerGrid" style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;max-height:200px;overflow-y:auto;padding:8px;background:var(--gray-50);border-radius:var(--radius);border:1px solid var(--gray-200);">
            </div>
            <div style="font-size:12px;color:var(--gray-400);margin-top:6px;">Hoặc nhập emoji tùy chỉnh:</div>
            <input type="text" class="form-control" id="catIconCustom" placeholder="Nhập emoji bất kỳ..." maxlength="4" style="margin-top:6px;" oninput="updateIconFromCustom(this.value)">
          </div>

          <div class="form-group"><label class="form-label">Màu chủ đạo</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;" id="colorPalette"></div>
            <input type="color" class="form-control" id="catColor" value="#1a3a6b" style="height:40px;" oninput="updateColorPreview(this.value)">
          </div>
          <div class="form-group"><label class="form-label">Mô tả</label><textarea class="form-control" id="catDesc" rows="2" placeholder="Mô tả danh mục..."></textarea></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="closeModal('catModal')">Hủy</button>
          <button class="btn btn-primary" onclick="saveCat()">💾 Lưu</button>
        </div>
      </div>
    </div>`;
}

// ─── Icon Picker Helpers ───────────────────────────────────────
const CATEGORY_ICONS = [
  '🤖','🖨️','💻','📹','🔧','💡','📋','🏢','📚','📊','🎓','🔐','💼','🏆',
  '📱','🖥️','⚙️','🔌','📡','🖱️','⌨️','🖨','📄','📁','🗂️','✏️','📝','🔍',
  '💰','📈','📉','🎯','🎪','🏅','⭐','🌟','💎','🔑','🛡️','⚡','🌐','📡',
  '🎬','🎥','📸','🎙️','🔊','📺','📻','🎮','🕹️','🎲','🎭','🎨','✨','🌈',
  '🏗️','🏭','🏬','🏪','🏫','🏛️','🔬','🧪','🧬','🔭','💊','🌱','♻️','🌍',
];
const COLOR_PALETTE = [
  '#1a3a6b','#7c3aed','#0891b2','#059669','#d97706','#f5a623',
  '#e11d48','#28a745','#dc3545','#6366f1','#0ea5e9','#10b981',
  '#f59e0b','#8b5cf6','#ec4899','#14b8a6','#fb923c','#64748b',
];

function initIconPicker(currentIcon, currentColor) {
  // Render icon grid
  const grid = document.getElementById('iconPickerGrid');
  const preview = document.getElementById('catIconPreview');
  const hiddenInput = document.getElementById('catIcon');
  if (!grid) return;
  grid.innerHTML = CATEGORY_ICONS.map(icon => `
    <button type="button" onclick="selectIcon('${icon}')" title="${icon}"
      style="font-size:22px;padding:6px;border:2px solid ${icon===currentIcon?'var(--primary)':'transparent'};
      border-radius:8px;background:${icon===currentIcon?'rgba(26,58,107,.1)':'transparent'};
      cursor:pointer;transition:all .15s;line-height:1;"
      onmouseover="this.style.background='rgba(26,58,107,.08)'"
      onmouseout="this.style.background='${icon===currentIcon?'rgba(26,58,107,.1)':'transparent'}'">
      ${icon}
    </button>`).join('');
  if (preview) preview.textContent = currentIcon || '📚';
  if (hiddenInput) hiddenInput.value = currentIcon || '📚';

  // Render color palette
  const palette = document.getElementById('colorPalette');
  if (palette) {
    palette.innerHTML = COLOR_PALETTE.map(c => `
      <button type="button" onclick="selectColor('${c}')"
        style="width:28px;height:28px;border-radius:50%;background:${c};
        border:3px solid ${c===currentColor?'var(--gray-800)':'transparent'};
        cursor:pointer;transition:transform .15s;"
        onmouseover="this.style.transform='scale(1.2)'"
        onmouseout="this.style.transform='scale(1)'"
        title="${c}"></button>`).join('');
  }
  document.getElementById('catColor').value = currentColor || '#1a3a6b';
}

window.selectIcon = function(icon) {
  document.getElementById('catIcon').value = icon;
  document.getElementById('catIconPreview').textContent = icon;
  document.getElementById('catIconCustom').value = '';
  // Re-highlight
  document.querySelectorAll('#iconPickerGrid button').forEach(btn => {
    const isSelected = btn.textContent.trim() === icon;
    btn.style.border = isSelected ? '2px solid var(--primary)' : '2px solid transparent';
    btn.style.background = isSelected ? 'rgba(26,58,107,.1)' : 'transparent';
  });
};

window.updateIconFromCustom = function(val) {
  if (val.trim()) {
    document.getElementById('catIcon').value = val.trim();
    document.getElementById('catIconPreview').textContent = val.trim();
    document.querySelectorAll('#iconPickerGrid button').forEach(b => { b.style.border='2px solid transparent'; b.style.background='transparent'; });
  }
};

window.selectColor = function(color) {
  document.getElementById('catColor').value = color;
  document.querySelectorAll('#colorPalette button').forEach(btn => {
    btn.style.border = btn.title === color ? '3px solid var(--gray-800)' : '3px solid transparent';
  });
};

window.updateColorPreview = function(color) {
  document.querySelectorAll('#colorPalette button').forEach(btn => {
    btn.style.border = btn.title === color ? '3px solid var(--gray-800)' : '3px solid transparent';
  });
};

window.openCatModal = function(id) {
  if (id) {
    const c = CategoryDB.getById(id);
    if (!c) return;
    document.getElementById('catModalTitle').textContent = 'Chỉnh sửa danh mục';
    document.getElementById('catId').value = c.id;
    document.getElementById('catName').value = c.name;
    document.getElementById('catDesc').value = c.description || '';
    openModal('catModal');
    setTimeout(() => initIconPicker(c.icon, c.color), 50);
  } else {
    document.getElementById('catModalTitle').textContent = 'Thêm danh mục';
    document.getElementById('catId').value = '';
    ['catName','catDesc'].forEach(i => document.getElementById(i).value = '');
    openModal('catModal');
    setTimeout(() => initIconPicker('📚', '#1a3a6b'), 50);
  }
};

window.saveCat = function() {
  const id = document.getElementById('catId').value;
  const name = document.getElementById('catName').value.trim();
  if (!name) { showToast('Vui lòng nhập tên danh mục', 'error'); return; }
  const data = { name, icon: document.getElementById('catIcon').value || '📚', color: document.getElementById('catColor').value, description: document.getElementById('catDesc').value.trim() };
  if (id) { CategoryDB.update(id, data); showToast('Cập nhật danh mục!', 'success'); }
  else { CategoryDB.create(data); showToast('Thêm danh mục!', 'success'); }
  closeModal('catModal');
  renderCategories(document.getElementById('adminContent'));
};

window.deleteCat = function(id) {
  if (!confirm('Xóa danh mục này?')) return;
  CategoryDB.delete(id);
  showToast('Đã xóa danh mục', 'success');
  renderCategories(document.getElementById('adminContent'));
};

// ─── Settings ─────────────────────────────────────────────────
function getSiteSettings() {
  try { return JSON.parse(localStorage.getItem('vps_site_settings')) || {}; } catch { return {}; }
}
function saveSiteSettings(data) {
  const current = getSiteSettings();
  localStorage.setItem('vps_site_settings', JSON.stringify({ ...current, ...data }));
}

function renderSettings(el) {
  const s = getSiteSettings();
  el.innerHTML = `
    <div class="admin-table-card" style="max-width:700px;margin:0 auto;">
      <div class="table-header">
        <span class="table-title">🌐 Cài đặt mạng xã hội & Liên hệ</span>
      </div>
      <div style="padding:28px;display:flex;flex-direction:column;gap:24px;">

        <div style="background:rgba(26,58,107,.04);border-radius:var(--radius);padding:20px;border:1px solid var(--gray-200);">
          <div style="font-size:15px;font-weight:700;color:var(--primary);margin-bottom:16px;">📱 Mạng xã hội</div>
          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">🌐 Facebook Page URL</label>
              <input type="url" id="settingFb" class="form-control" placeholder="https://facebook.com/tenpage" value="${s.facebook||''}">
              <div style="font-size:12px;color:var(--gray-400);margin-top:4px;">Nhập URL trang Facebook của công ty</div>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">▶ YouTube Channel URL</label>
              <input type="url" id="settingYt" class="form-control" placeholder="https://youtube.com/@tenkenhnh" value="${s.youtube||''}">
              <div style="font-size:12px;color:var(--gray-400);margin-top:4px;">Nhập URL kênh YouTube</div>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">Z Zalo OA URL</label>
              <input type="url" id="settingZalo" class="form-control" placeholder="https://zalo.me/.." value="${s.zalo||''}">
              <div style="font-size:12px;color:var(--gray-400);margin-top:4px;">Nhập link Zalo Official Account</div>
            </div>
          </div>
        </div>

        <div style="background:rgba(26,58,107,.04);border-radius:var(--radius);padding:20px;border:1px solid var(--gray-200);">
          <div style="font-size:15px;font-weight:700;color:var(--primary);margin-bottom:16px;">📞 Thông tin liên hệ</div>
          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">📞 Hotline</label>
              <input type="text" id="settingPhone" class="form-control" placeholder="0988 739 896" value="${s.phone||'0988 739 896'}">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">📧 Email liên hệ</label>
              <input type="email" id="settingEmail" class="form-control" placeholder="contact@vpsgroup.vn" value="${s.email||'contact@vpsgroup.vn'}">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">🌐 Website</label>
              <input type="text" id="settingWeb" class="form-control" placeholder="vpsgroup.vn" value="${s.website||'vpsgroup.vn'}">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">📍 Địa chỉ</label>
              <input type="text" id="settingAddr" class="form-control" placeholder="Hà Nội, Việt Nam" value="${s.address||'Hà Nội, Việt Nam'}">
            </div>
          </div>
        </div>

        <div style="display:flex;gap:12px;">
          <button class="btn btn-primary" onclick="saveSettings()" style="flex:1;">💾 Lưu cài đặt</button>
          <button class="btn btn-secondary" onclick="previewSocialLinks()">👁 Xem trước</button>
        </div>

        <div style="background:rgba(40,167,69,.06);border-radius:var(--radius);padding:16px;border:1px solid rgba(40,167,69,.2);font-size:13px;color:var(--gray-600);">
          ℹ️ <strong>Lưu ý:</strong> Sau khi lưu, các link mạng xã hội sẽ hiển thị ở footer trang chủ khi người dùng truy cập. Cài đặt được lưu vào trình duyệt của máy chủ.
        </div>
      </div>
    </div>`;
}

window.saveSettings = function() {
  const s = {
    facebook: document.getElementById('settingFb').value.trim(),
    youtube: document.getElementById('settingYt').value.trim(),
    zalo: document.getElementById('settingZalo').value.trim(),
    phone: document.getElementById('settingPhone').value.trim(),
    email: document.getElementById('settingEmail').value.trim(),
    website: document.getElementById('settingWeb').value.trim(),
    address: document.getElementById('settingAddr').value.trim(),
  };
  saveSiteSettings(s);
  showToast('✅ Đã lưu cài đặt thành công!', 'success');
};

window.previewSocialLinks = function() {
  const s = getSiteSettings();
  alert(`📱 Mạng xã hội hiện tại:\n
🌐 Facebook: ${s.facebook||'Chưa cài đặt'}\n▶ YouTube: ${s.youtube||'Chưa cài đặt'}\nZ Zalo: ${s.zalo||'Chưa cài đặt'}\n\n📞 ${s.phone||'0988 739 896'} | 📧 ${s.email||'contact@vpsgroup.vn'}`);
};

// ─── Security Center & Server Audit Logs (OWASP ASVS L2+) ───────
function renderSecurityCenter(el) {
  const user = Auth.getCurrentUser();
  const isFull = Auth.hasFullAccess(user);
  const logs = (window.CloudDB && window.CloudDB.getAuditLogs) ? window.CloudDB.getAuditLogs() : [];

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:20px;">
      <div class="admin-table-card" style="padding:20px;">
        <div style="font-size:15px;font-weight:800;color:#00356b;margin-bottom:8px;">🔐 Xác thực 2 lớp (2FA TOTP)</div>
        <p style="font-size:13px;color:var(--gray-600);line-height:1.6;margin-bottom:14px;">
          Trạng thái tài khoản hiện tại:
          <strong style="color:${user && user.mfaEnabled ? '#059669' : '#d97706'};">
            ${user && user.mfaEnabled ? '✅ ĐÃ KÍCH HOẠT 2FA' : '⚠️ Chưa bật 2FA (Khuyến nghị bật ngay cho Admin)'}
          </strong>
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="Auth.openMfaModal()">🛡️ ${user && user.mfaEnabled ? 'Quản lý 2FA' : 'Kích hoạt 2FA ngay'}</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="Auth.openChangePasswordModal(false)">🔑 Đổi mật khẩu mạnh</button>
        </div>
      </div>

      <div class="admin-table-card" style="padding:20px;">
        <div style="font-size:15px;font-weight:800;color:#00356b;margin-bottom:8px;">🚫 Kiểm soát Phiên &amp; Ứng phó Sự cố</div>
        <p style="font-size:13px;color:var(--gray-600);line-height:1.6;margin-bottom:14px;">
          Hệ thống đang áp dụng <strong>Single Active Session</strong> (mỗi tài khoản chỉ 1 thiết bị) &amp; tự hết hạn sau <strong>30 phút</strong> không tương tác.
        </p>
        ${isFull ? `<button type="button" class="btn btn-primary btn-sm" style="background:#dc2626;" onclick="revokeAllSessionsAdmin()">🚨 Đăng xuất khẩn cấp mọi thiết bị khác</button>` : ''}
      </div>
    </div>

    <div class="admin-table-card" style="padding:20px;margin-bottom:20px;">
      <div style="font-size:15px;font-weight:800;color:#00356b;margin-bottom:12px;">✅ 10 Lớp Phòng Thủ Bảo Mật Đang Hoạt Động</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;font-size:12.5px;color:#1e293b;">
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>1. HttpOnly + Secure + SameSite=Strict Cookie</strong> (HMAC-SHA256)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>2. Mã hóa mật khẩu scrypt</strong> (N=16384 + salt ngẫu nhiên, không plaintext)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>3. Chính sách mật khẩu mạnh</strong> (≥10 ký tự, HOA/thường/số/đặc biệt)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>4. Chống CSRF đa lớp</strong> (Origin/Referer + X-VPS-CSRF Header)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>5. Chống Brute-force kép</strong> (Khóa 10 phút theo cả IP &amp; Email)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>6. Phân quyền RBAC &amp; Cô lập đơn vị tại Server</strong> (Deny-by-default)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>7. Chấm bài thi 100% tại Server</strong> (Không lộ đáp án, lưu đủ lịch sử thi)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>8. CSP chặt + HSTS Preload + X-Frame-Options DENY</strong></div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>9. Output Encoding toàn hệ thống</strong> (Chặn Stored &amp; Reflected XSS)</div>
        <div style="padding:10px 12px;background:#f0f9ff;border-radius:10px;border-left:4px solid #0284c7;"><strong>10. Xác thực 2 lớp (2FA TOTP) &amp; Server Audit Log</strong></div>
      </div>
    </div>

    <div class="admin-table-card">
      <div class="table-header">
        <span class="table-title">📋 Nhật ký An ninh Máy chủ (Server Audit Log – ${logs.length} sự kiện gần nhất)</span>
        <button type="button" class="btn btn-secondary btn-sm" onclick="refreshSecurityLogs()">🔄 Làm mới</button>
      </div>
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead><tr><th>Thời gian</th><th>Hành động</th><th>Tài khoản</th><th>IP</th><th>Chi tiết</th></tr></thead>
          <tbody>
            ${logs.length ? logs.map(l => `
              <tr>
                <td style="font-size:12px;white-space:nowrap;color:var(--gray-500);">${escHtml(new Date(l.time).toLocaleString('vi-VN'))}</td>
                <td><span class="badge" style="background:${/FAILED|BLOCKED|REVOKE|RESET/.test(l.action) ? '#fee2e2;color:#b91c1c' : '#e0f2fe;color:#0369a1'};font-weight:700;">${escHtml(l.action)}</span></td>
                <td style="font-size:12.5px;">${escHtml(l.actorEmail || 'anonymous')}</td>
                <td style="font-size:12px;font-family:monospace;color:var(--gray-500);">${escHtml(l.ip || '–')}</td>
                <td style="font-size:12.5px;">${escHtml(l.detail)}</td>
              </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--gray-500);">Chưa có nhật ký sự kiện nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

window.refreshSecurityLogs = async function() {
  if (window.CloudDB) await window.CloudDB.pull();
  renderSecurityCenter(document.getElementById('adminContent'));
  showToast('Đã cập nhật nhật ký bảo mật mới nhất', 'info', 2000);
};

window.revokeAllSessionsAdmin = async function() {
  if (!confirm('🚨 Đăng xuất khẩn cấp TẤT CẢ các tài khoản khác đang đăng nhập trên hệ thống?')) return;
  const r = await Auth.revokeAllSessions();
  if (r && r.ok) {
    showToast(`🔒 Đã thu hồi phiên đăng nhập của ${r.revokedCount || 0} tài khoản!`, 'success', 4000);
    await refreshSecurityLogs();
  } else {
    showToast((r && r.error) || 'Lỗi thu hồi phiên', 'error');
  }
};

// ─── Init ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', initAdmin);
