// ============================================================
// VPS Academy – Data Layer v2.0 (localStorage)
// ============================================================

const DB_KEYS = {
  users: 'vps_users', categories: 'vps_categories', courses: 'vps_courses',
  lessons: 'vps_lessons', quizzes: 'vps_quizzes', results: 'vps_results',
  enrollments: 'vps_enrollments', progress: 'vps_progress', session: 'vps_session',
};
const DB_VERSION = '3.0';

// ─── HTML Escape Helper (Chống Stored/Reflected XSS – SEC-08) ─
function escHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
window.escHtml = escHtml;

// ─── Danh sách Đơn vị Thành viên Tập Đoàn VPS ────────────────
const MEMBER_UNITS = [
  'Văn phòng VPS',
  'Công ty Tân Hồng Hà',
  'Công ty Việt',
  'Công ty ITSS',
  'Công ty XESCO',
  'Công ty ITSSS',
];
window.MEMBER_UNITS = MEMBER_UNITS;

// ─── Default Data (SEC-01: KHÔNG lưu mật khẩu / PII trong mã nguồn công khai) ──
const DEFAULT_USERS = [];

const DEFAULT_CATEGORIES = [
  { id: 1, name: 'AI cho Doanh nghiệp', icon: '🤖', color: '#7c3aed', description: 'Ứng dụng trí tuệ nhân tạo để tối ưu quy trình kinh doanh và văn phòng' },
  { id: 2, name: 'Máy photocopy & Máy in', icon: '🖨️', color: '#1a3a6b', description: 'Vận hành và bảo trì máy photocopy, máy in HP, FUJIFILM, Ricoh...' },
  { id: 3, name: 'Thiết bị văn phòng', icon: '💻', color: '#0891b2', description: 'Máy tính, máy scan, máy hủy tài liệu và thiết bị văn phòng đa năng' },
  { id: 4, name: 'Thiết bị họp & Bảo mật', icon: '📹', color: '#059669', description: 'Thiết bị họp trực tuyến, HDD Box và giải pháp bảo mật dữ liệu doanh nghiệp' },
  { id: 5, name: 'Giải pháp in ấn', icon: '🔧', color: '#d97706', description: 'HP Advanced, PaperCut, WXP – Giải pháp quản lý in ấn chuyên nghiệp' },
  { id: 6, name: 'Kỹ năng mềm & Bán hàng', icon: '💡', color: '#f5a623', description: 'Kỹ năng giao tiếp, tư vấn và bán hàng thiết bị văn phòng chuyên nghiệp' },
  { id: 7, name: 'Quy trình Nội bộ', icon: '📋', color: '#28a745', description: 'Quy trình, quy định và văn hóa doanh nghiệp VPS' },
  { id: 8, name: 'Văn hóa Doanh nghiệp', icon: '🏢', color: '#0284c7', description: 'Giá trị cốt lõi, văn hóa doanh nghiệp VPS – Haitech AI và môi trường làm việc chuyên nghiệp' },
];

// SEC-01 / Content Isolation: Khóa học, bài học & bài kiểm tra CHỈ được tải từ Server (/api/db) sau khi đăng nhập hợp lệ
const DEFAULT_COURSES = [];
const DEFAULT_LESSONS = [];
const DEFAULT_QUIZZES = [];

// ─── Storage Helpers ──────────────────────────────────────────
function getDB(key) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } }
function setDB(key, data) { localStorage.setItem(key, JSON.stringify(data)); }

function initDB() {
  localStorage.setItem('vps_db_version', DB_VERSION);

  // Chỉ khởi tạo cache cấu trúc nếu chưa có (KHÔNG seed mật khẩu/PII)
  if (!localStorage.getItem(DB_KEYS.users))        setDB(DB_KEYS.users, []);
  if (!localStorage.getItem(DB_KEYS.courses))      setDB(DB_KEYS.courses, DEFAULT_COURSES);
  if (!localStorage.getItem(DB_KEYS.lessons))      setDB(DB_KEYS.lessons, DEFAULT_LESSONS);
  if (!localStorage.getItem(DB_KEYS.quizzes))      setDB(DB_KEYS.quizzes, DEFAULT_QUIZZES);
  if (!localStorage.getItem(DB_KEYS.results))      setDB(DB_KEYS.results, []);
  if (!localStorage.getItem(DB_KEYS.enrollments))  setDB(DB_KEYS.enrollments, []);
  if (!localStorage.getItem(DB_KEYS.progress))     setDB(DB_KEYS.progress, []);

  // Smart merge categories
  const storedCats = getDB(DB_KEYS.categories);
  if (!storedCats.length) {
    setDB(DB_KEYS.categories, DEFAULT_CATEGORIES);
  } else {
    let changed = false;
    DEFAULT_CATEGORIES.forEach(dc => {
      const exists = storedCats.find(sc => sc.id === dc.id || sc.name === dc.name);
      if (!exists) { storedCats.push(dc); changed = true; }
      else if (exists.color === '#e11d48') { exists.color = dc.color; changed = true; }
    });
    if (changed) setDB(DB_KEYS.categories, storedCats);
  }

  // Strip mọi trường password còn sót trong localStorage cũ (SEC-01 & SEC-11 #8)
  const storedUsers = getDB(DB_KEYS.users);
  if (storedUsers.some(u => u && (u.password !== undefined || u.passwordHash !== undefined))) {
    const cleaned = storedUsers.map(u => {
      if (!u) return u;
      const { password, passwordHash, ...safe } = u;
      return safe;
    });
    setDB(DB_KEYS.users, cleaned);
  }
}

// Expose globals for admin.js usage
window.DB_KEYS = DB_KEYS;
window._setDB  = setDB;

// ─── User CRUD (Lưu an toàn không có password ở localStorage, đồng bộ Server) ──
const UserDB = {
  getAll: () => getDB(DB_KEYS.users),
  getById: (id) => getDB(DB_KEYS.users).find(u => String(u.id) === String(id)),
  getByEmail: (email) => {
    const clean = (email || '').trim().toLowerCase();
    return getDB(DB_KEYS.users).find(u => (u.email || '').trim().toLowerCase() === clean);
  },
  create: (data) => {
    const users = getDB(DB_KEYS.users);
    const cleanEmail = (data.email || '').trim().toLowerCase();
    const existingIdx = users.findIndex(x => (x.email || '').trim().toLowerCase() === cleanEmail);
    const id = existingIdx >= 0 ? users[existingIdx].id : Date.now();
    const serverPayload = {
      ...data,
      id,
      email: cleanEmail,
      status: data.status || 'active',
      createdAt: new Date().toISOString().split('T')[0]
    };
    // Không lưu password vào localStorage (SEC-01)
    const { password, passwordHash, ...safeUser } = serverPayload;
    if (existingIdx >= 0) users[existingIdx] = safeUser;
    else users.push(safeUser);
    setDB(DB_KEYS.users, users);
    if (window.CloudDB) window.CloudDB.push({ upsertUser: serverPayload });
    return safeUser;
  },
  update: (id, data) => {
    const users = getDB(DB_KEYS.users);
    const i = users.findIndex(u => String(u.id) === String(id));
    if (i < 0) return null;
    const cleanData = { ...data };
    if (cleanData.email) cleanData.email = cleanData.email.trim().toLowerCase();
    const serverPayload = { ...users[i], ...cleanData, id: users[i].id };
    const { password, passwordHash, ...safeUser } = serverPayload;
    users[i] = safeUser;
    setDB(DB_KEYS.users, users);
    if (window.CloudDB) window.CloudDB.push({ upsertUser: serverPayload });
    return safeUser;
  },
  delete: (id, cascadeDelete = false) => {
    const users = getDB(DB_KEYS.users);
    const filtered = users.filter(u => String(u.id) !== String(id));
    setDB(DB_KEYS.users, filtered);
    if (cascadeDelete) {
      setDB(DB_KEYS.enrollments, getDB(DB_KEYS.enrollments).filter(e => String(e.userId) !== String(id)));
      setDB(DB_KEYS.progress, getDB(DB_KEYS.progress).filter(p => String(p.userId) !== String(id)));
      setDB(DB_KEYS.results, getDB(DB_KEYS.results).filter(r => String(r.userId) !== String(id)));
    }
    if (window.CloudDB) window.CloudDB.push({ deleteUserId: id, cascadeDelete });
  },
};

// ─── Course CRUD ──────────────────────────────────────────────
const CourseDB = {
  getAll: () => getDB(DB_KEYS.courses),
  getById: (id) => getDB(DB_KEYS.courses).find(c => c.id === parseInt(id, 10)),
  getByRole: (role, unit) => getDB(DB_KEYS.courses).filter(c => {
    if (c.status !== 'active') return false;
    if (['admin', 'ceo', 'general_director'].includes(role)) return true;
    const roleAllowed = role === 'unit_director' || (c.allowedRoles || []).includes(role);
    const unitAllowed = !c.allowedUnits || !c.allowedUnits.length || c.allowedUnits.includes('ALL') || !unit || c.allowedUnits.includes(unit);
    return roleAllowed && unitAllowed;
  }),
  create: (data) => { const courses = getDB(DB_KEYS.courses); const c = { ...data, id: Date.now(), enrollCount: 0, createdAt: new Date().toISOString().split('T')[0] }; courses.push(c); setDB(DB_KEYS.courses, courses); if (window.CloudDB) window.CloudDB.push({ courses }); return c; },
  update: (id, data) => { const courses = getDB(DB_KEYS.courses); const i = courses.findIndex(c => c.id === parseInt(id, 10)); if (i < 0) return null; courses[i] = { ...courses[i], ...data }; setDB(DB_KEYS.courses, courses); if (window.CloudDB) window.CloudDB.push({ courses }); return courses[i]; },
  delete: (id) => {
    const cid = parseInt(id, 10);
    setDB(DB_KEYS.courses, getDB(DB_KEYS.courses).filter(c => c.id !== cid));
    setDB(DB_KEYS.lessons, getDB(DB_KEYS.lessons).filter(l => l.courseId !== cid));
    setDB(DB_KEYS.quizzes, getDB(DB_KEYS.quizzes).filter(q => q.courseId !== cid));
    setDB(DB_KEYS.enrollments, getDB(DB_KEYS.enrollments).filter(e => e.courseId !== cid));
    setDB(DB_KEYS.progress, getDB(DB_KEYS.progress).filter(p => p.courseId !== cid));
    setDB(DB_KEYS.results, getDB(DB_KEYS.results).filter(r => r.courseId !== cid));
    if (window.CloudDB) window.CloudDB.push({ deleteCourseId: cid });
  },
};

// ─── Lesson CRUD ──────────────────────────────────────────────
const LessonDB = {
  getAll: () => getDB(DB_KEYS.lessons),
  getById: (id) => getDB(DB_KEYS.lessons).find(l => l.id === parseInt(id, 10)),
  getByCourse: (courseId) => getDB(DB_KEYS.lessons).filter(l => l.courseId === parseInt(courseId, 10)).sort((a,b) => a.order - b.order),
  create: (data) => { const l = getDB(DB_KEYS.lessons); const n = { ...data, id: Date.now() }; l.push(n); setDB(DB_KEYS.lessons, l); if (window.CloudDB) window.CloudDB.push({ lessons: l }); return n; },
  update: (id, data) => { const l = getDB(DB_KEYS.lessons); const i = l.findIndex(x => x.id === parseInt(id, 10)); if (i < 0) return null; l[i] = { ...l[i], ...data }; setDB(DB_KEYS.lessons, l); if (window.CloudDB) window.CloudDB.push({ lessons: l }); return l[i]; },
  delete: (id) => { const l = getDB(DB_KEYS.lessons).filter(l => l.id !== parseInt(id, 10)); setDB(DB_KEYS.lessons, l); if (window.CloudDB) window.CloudDB.push({ lessons: l }); },
};

// ─── Quiz CRUD ────────────────────────────────────────────────
const QuizDB = {
  getAll: () => getDB(DB_KEYS.quizzes),
  getByCourse: (courseId) => getDB(DB_KEYS.quizzes).find(q => q.courseId === parseInt(courseId, 10)),
  getById: (id) => getDB(DB_KEYS.quizzes).find(q => q.id === parseInt(id, 10)),
  create: (data) => { const q = getDB(DB_KEYS.quizzes); const n = { ...data, id: Date.now() }; q.push(n); setDB(DB_KEYS.quizzes, q); if (window.CloudDB) window.CloudDB.push({ quizzes: q }); return n; },
  update: (id, data) => { const q = getDB(DB_KEYS.quizzes); const i = q.findIndex(x => x.id === parseInt(id, 10)); if (i < 0) return null; q[i] = { ...q[i], ...data }; setDB(DB_KEYS.quizzes, q); if (window.CloudDB) window.CloudDB.push({ quizzes: q }); return q[i]; },
  delete: (id) => { const q = getDB(DB_KEYS.quizzes).filter(q => q.id !== parseInt(id, 10)); setDB(DB_KEYS.quizzes, q); if (window.CloudDB) window.CloudDB.push({ quizzes: q }); },
};

// ─── Results (Lưu cache kết quả từ Server, không ghi đè mất lịch sử) ──
const ResultDB = {
  getAll: () => getDB(DB_KEYS.results),
  getByUser: (userId) => getDB(DB_KEYS.results).filter(r => String(r.userId) === String(userId)),
  getByCourse: (courseId) => getDB(DB_KEYS.results).filter(r => r.courseId === parseInt(courseId, 10)),
  getUserCourseResult: (userId, courseId) => getDB(DB_KEYS.results).find(r => String(r.userId) === String(userId) && r.courseId === parseInt(courseId, 10)),
  saveLocal: (serverResult) => {
    if (!serverResult) return null;
    const results = getDB(DB_KEYS.results);
    const i = results.findIndex(r => String(r.userId) === String(serverResult.userId) && Number(r.courseId) === Number(serverResult.courseId));
    if (i >= 0) results[i] = serverResult;
    else results.push(serverResult);
    setDB(DB_KEYS.results, results);
    return serverResult;
  },
};

// ─── Progress ─────────────────────────────────────────────────
const ProgressDB = {
  get: (userId, courseId) => getDB(DB_KEYS.progress).find(p => String(p.userId) === String(userId) && p.courseId === parseInt(courseId, 10)) || { completedLessons: [] },
  markComplete: (userId, courseId, lessonId) => {
    const cid = parseInt(courseId, 10);
    const lid = parseInt(lessonId, 10);
    const all = getDB(DB_KEYS.progress);
    const i = all.findIndex(p => String(p.userId) === String(userId) && p.courseId === cid);
    if (i >= 0) {
      if (!all[i].completedLessons.includes(lid)) all[i].completedLessons.push(lid);
      all[i].lastActivity = new Date().toISOString();
    } else {
      all.push({ userId, courseId: cid, completedLessons: [lid], lastActivity: new Date().toISOString() });
    }
    setDB(DB_KEYS.progress, all);
    if (window.CloudDB) window.CloudDB.push({ completeLesson: { courseId: cid, lessonId: lid } });
  },
};

// ─── Enrollment ───────────────────────────────────────────────
const EnrollmentDB = {
  getAll: () => getDB(DB_KEYS.enrollments),
  isEnrolled: (userId, courseId) => getDB(DB_KEYS.enrollments).some(e => String(e.userId) === String(userId) && e.courseId === parseInt(courseId, 10)),
  enroll: (userId, courseId) => {
    const cid = parseInt(courseId, 10);
    const e = getDB(DB_KEYS.enrollments);
    if (!e.some(x => String(x.userId) === String(userId) && x.courseId === cid)) {
      e.push({ id: Date.now(), userId, courseId: cid, enrolledAt: new Date().toISOString() });
      setDB(DB_KEYS.enrollments, e);
      const courses = getDB(DB_KEYS.courses);
      const i = courses.findIndex(c => c.id === cid);
      if (i >= 0) { courses[i].enrollCount = (courses[i].enrollCount || 0) + 1; setDB(DB_KEYS.courses, courses); }
      if (window.CloudDB) window.CloudDB.push({ enrollCourseId: cid });
    }
  },
  getByUser: (userId) => getDB(DB_KEYS.enrollments).filter(e => String(e.userId) === String(userId)),
};

// ─── Category CRUD ────────────────────────────────────────────
const CategoryDB = {
  getAll: () => getDB(DB_KEYS.categories),
  getById: (id) => getDB(DB_KEYS.categories).find(c => c.id === parseInt(id, 10)),
  create: (data) => { const c = getDB(DB_KEYS.categories); const n = { ...data, id: Date.now() }; c.push(n); setDB(DB_KEYS.categories, c); if (window.CloudDB) window.CloudDB.push({ categories: c }); return n; },
  update: (id, data) => { const c = getDB(DB_KEYS.categories); const i = c.findIndex(x => x.id === parseInt(id, 10)); if (i < 0) return null; c[i] = { ...c[i], ...data }; setDB(DB_KEYS.categories, c); if (window.CloudDB) window.CloudDB.push({ categories: c }); return c[i]; },
  delete: (id) => { const c = getDB(DB_KEYS.categories).filter(c => c.id !== parseInt(id, 10)); setDB(DB_KEYS.categories, c); if (window.CloudDB) window.CloudDB.push({ categories: c }); },
};

// ─── Authenticated Cloud Database Sync Engine ─────────────────
const CloudDB = {
  _syncing: false,
  _auditLogs: [],

  getAuditLogs() {
    return this._auditLogs || [];
  },

  // Kéo dữ liệu ĐÃ XÁC THỰC & PHÂN QUYỀN từ Server về (FN-02: đồng bộ chuẩn, xóa user là mất ngay trên mọi máy)
  async pull() {
    try {
      const res = await fetch('/api/db?t=' + Date.now(), {
        cache: 'no-store',
        credentials: 'include'
      });
      if (res.status === 401) {
        return false;
      }
      if (!res.ok) return false;
      const json = await res.json();
      if (!json || !json.ok || !json.data) return false;
      const cloud = json.data;

      // 1. Thay thế hoàn toàn danh sách Users theo đúng dữ liệu server (sửa triệt để FN-02!)
      if (Array.isArray(cloud.users)) {
        setDB(DB_KEYS.users, cloud.users);
      }

      // 2. Đồng bộ Courses, Lessons, Quizzes, Categories, Settings
      if (Array.isArray(cloud.courses)) setDB(DB_KEYS.courses, cloud.courses);
      if (Array.isArray(cloud.lessons)) setDB(DB_KEYS.lessons, cloud.lessons);
      if (Array.isArray(cloud.quizzes)) setDB(DB_KEYS.quizzes, cloud.quizzes);
      if (Array.isArray(cloud.categories) && cloud.categories.length) setDB(DB_KEYS.categories, cloud.categories);
      if (cloud.settings && typeof cloud.settings === 'object') {
        localStorage.setItem('vps_site_settings', JSON.stringify(cloud.settings));
      }

      // 3. Thay thế Results, Enrollments, Progress theo chuẩn Server
      if (Array.isArray(cloud.results)) setDB(DB_KEYS.results, cloud.results);
      if (Array.isArray(cloud.enrollments)) setDB(DB_KEYS.enrollments, cloud.enrollments);
      if (Array.isArray(cloud.progress)) setDB(DB_KEYS.progress, cloud.progress);
      if (Array.isArray(cloud.auditLogs)) this._auditLogs = cloud.auditLogs;

      window.dispatchEvent(new CustomEvent('vps-cloud-synced'));
      return true;
    } catch (e) {
      return false;
    }
  },

  // Đẩy thay đổi hợp lệ lên Server (yêu cầu HttpOnly cookie + CSRF header)
  async push(payload) {
    try {
      const res = await fetch('/api/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VPS-CSRF': '1' },
        credentials: 'include',
        body: JSON.stringify(payload || {})
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (typeof showToast === 'function' && json.error) showToast(json.error, 'error', 4500);
        return { ok: false, error: json.error || 'Lỗi lưu dữ liệu' };
      }
      return { ok: true, data: json };
    } catch (e) {
      return { ok: false, error: 'Lỗi kết nối máy chủ' };
    }
  }
};
window.CloudDB = CloudDB;

// ─── Constants ────────────────────────────────────────────────
const ROLE_LABELS = {
  admin: 'Admin Hệ thống',
  ceo: 'CEO Tập đoàn',
  general_director: 'Tổng Giám Đốc',
  unit_director: 'Giám đốc Đơn vị',
  employee_old: 'Nhân viên chính thức',
  employee_new: 'Nhân viên mới',
  customer: 'Khách hàng'
};
const ROLE_COLORS = {
  admin: '#0054a6',
  ceo: '#0284c7',
  general_director: '#0369a1',
  unit_director: '#0d9488',
  employee_old: '#1e3a8a',
  employee_new: '#0ea5e9',
  customer: '#10b981'
};
const LEVEL_COLORS = { 'Cơ bản': '#10b981', 'Trung cấp': '#f59e0b', 'Nâng cao': '#0284c7' };

function formatDate(s) { if (!s) return '—'; const d = new Date(s); return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`; }
function generateStars(r) { let s = ''; for (let i = 0; i < Math.floor(r); i++) s += '★'; if (r % 1 >= 0.5) s += '☆'; return s; }

// Init local cache structure (chỉ pull khi đang có phiên đăng nhập)
initDB();
