// ============================================================
// VPS Academy – Server-side Security, Auth & Cloud DB Core
// Khắc phục: SEC-01, SEC-02, SEC-03, SEC-09, ARC-01, FN-02, FN-11
// ============================================================

const crypto = require('crypto');

const COOKIE_NAME = 'vps_auth_token';
const SESSION_TTL_SEC = 8 * 60 * 60; // 8 giờ
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 phút
const FULL_ACCESS_ROLES = ['admin', 'ceo', 'general_director'];

// In-memory rate limit cache (bổ sung cho lockout trong DB)
const memRateLimits = new Map();

// ─── 1. Strict CORS (SEC-09) ──────────────────────────────────
function applySecurityHeaders(req, res) {
  const origin = req.headers.origin || '';
  const allowedOrigin = isAllowedOrigin(origin) ? origin : '';

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (origin === 'https://vps-academy.vercel.app') return true;
  if (/^https:\/\/vps-academy-[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

// ─── 2. Secret Key Derivation (Server-only) ───────────────────
function getSessionSecret() {
  if (process.env.VPS_SESSION_SECRET) {
    return process.env.VPS_SESSION_SECRET;
  }
  const base = `${process.env.VPS_GH_TOKEN || ''}:${process.env.VPS_GIST_ID || ''}`;
  return crypto.createHmac('sha256', 'VPS_ACADEMY_ENTERPRISE_KEY_V3').update(base).digest('hex');
}

// ─── 3. Password Hashing (scrypt + Timing-Safe Compare) ───────
function isHashedPassword(val) {
  return typeof val === 'string' && val.startsWith('scrypt$') && val.split('$').length === 3;
}

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
  if (!plain || !stored) return { valid: false, needsRehash: false };
  const input = String(plain);

  if (isHashedPassword(stored)) {
    const [, salt, hashHex] = stored.split('$');
    const derived = crypto.scryptSync(input, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return { valid: false, needsRehash: false };
    return { valid: crypto.timingSafeEqual(derived, expected), needsRehash: false };
  }

  // Legacy plaintext migration: so sánh constant-time rồi đánh dấu cần rehash ngay
  const a = Buffer.from(input);
  const b = Buffer.from(String(stored).trim());
  if (a.length !== b.length) return { valid: false, needsRehash: false };
  const ok = crypto.timingSafeEqual(a, b);
  return { valid: ok, needsRehash: ok };
}

// ─── 4. Signed HttpOnly Cookie Session (SEC-02) ───────────────
function signToken(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const data = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!data || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  });
  return map;
}

function setSessionCookie(req, res, user) {
  const now = Date.now();
  const token = signToken({
    uid: String(user.id),
    email: (user.email || '').trim().toLowerCase(),
    role: user.role,
    unit: user.unit || 'Văn phòng VPS',
    tv: user.tokenVersion || 1,
    iat: now,
    exp: now + SESSION_TTL_SEC * 1000
  });

  const isSecure = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
  return token;
}

function clearSessionCookie(req, res) {
  const isSecure = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ─── 5. Cloud Database (GitHub Gist Backend) ──────────────────
function getGistConfig() {
  const gistId = process.env.VPS_GIST_ID;
  const ghToken = process.env.VPS_GH_TOKEN;
  if (!gistId || !ghToken) {
    throw new Error('Cloud Database chưa được cấu hình (Missing VPS_GIST_ID / VPS_GH_TOKEN)');
  }
  return {
    url: `https://api.github.com/gists/${gistId}`,
    headers: {
      'Authorization': `Bearer ${ghToken}`,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'VPS-Academy-Enterprise/3.0',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  };
}

async function readCloudDB() {
  const cfg = getGistConfig();
  const r = await fetch(cfg.url, { headers: cfg.headers, cache: 'no-store' });
  if (!r.ok) throw new Error(`Cloud DB read failed: ${r.status}`);
  const gist = await r.json();
  const file = gist.files && gist.files['vps_cloud_db.json'];
  const empty = {
    users: [],
    courses: null,
    lessons: null,
    quizzes: null,
    categories: null,
    results: [],
    enrollments: [],
    progress: [],
    settings: null,
    auditLogs: [],
    loginGuards: {}
  };
  if (!file || !file.content) return empty;
  try {
    const parsed = JSON.parse(file.content);
    return { ...empty, ...parsed };
  } catch {
    return empty;
  }
}

async function writeCloudDB(dbObj) {
  // Tự động migrate mọi mật khẩu plaintext còn sót sang scrypt hash trước khi ghi (SEC-01)
  if (Array.isArray(dbObj.users)) {
    dbObj.users = dbObj.users.map(u => {
      if (!u) return u;
      const copy = { ...u };
      if (copy.password && !isHashedPassword(copy.password)) {
        copy.passwordHash = hashPassword(copy.password.trim());
        delete copy.password;
      } else if (copy.password && isHashedPassword(copy.password)) {
        copy.passwordHash = copy.password;
        delete copy.password;
      }
      if (!copy.tokenVersion) copy.tokenVersion = 1;
      return copy;
    });
  }

  dbObj.updatedAt = new Date().toISOString();
  const cfg = getGistConfig();
  const r = await fetch(cfg.url, {
    method: 'PATCH',
    headers: { ...cfg.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: {
        'vps_cloud_db.json': {
          content: JSON.stringify(dbObj)
        }
      }
    })
  });
  if (!r.ok) throw new Error(`Cloud DB write failed: ${r.status}`);
  return dbObj;
}

// ─── 6. Authenticate Request against Live DB (SEC-02, FN-11) ──
async function authenticateRequest(req, preloadedDb) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  const payload = verifyToken(token);
  if (!payload) return { ok: false, error: 'Chưa đăng nhập hoặc phiên đã hết hạn', db: preloadedDb || null };

  const db = preloadedDb || await readCloudDB();
  const user = (db.users || []).find(u => String(u.id) === String(payload.uid));
  if (!user) {
    return { ok: false, error: 'Tài khoản không tồn tại hoặc đã bị xóa', db };
  }
  if (user.status !== 'active') {
    return { ok: false, error: 'Tài khoản đã bị vô hiệu hóa', db };
  }
  if ((user.tokenVersion || 1) !== (payload.tv || 1)) {
    return { ok: false, error: 'Phiên đăng nhập đã bị thu hồi do đổi mật khẩu hoặc cập nhật quyền', db };
  }
  return { ok: true, user, db };
}

// ─── 7. RBAC & Data Sanitization Helpers ──────────────────────
function hasFullAccess(user) {
  return !!user && FULL_ACCESS_ROLES.includes(user.role);
}

function isUnitDirector(user) {
  return !!user && user.role === 'unit_director';
}

function canAccessAdmin(user) {
  return hasFullAccess(user) || isUnitDirector(user);
}

function canAccessCourse(user, course) {
  if (!user || !course) return false;
  if (hasFullAccess(user)) return true;
  if (course.status && course.status !== 'active') return false;
  const roleAllowed = isUnitDirector(user) || (course.allowedRoles || []).includes(user.role);
  const unitAllowed = !course.allowedUnits || !course.allowedUnits.length ||
    course.allowedUnits.includes('ALL') || !user.unit || course.allowedUnits.includes(user.unit);
  return roleAllowed && unitAllowed;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password, passwordHash, ...safe } = u;
  return safe;
}

function stripQuizAnswers(quizzes) {
  if (!Array.isArray(quizzes)) return quizzes;
  return quizzes.map(q => ({
    ...q,
    questions: Array.isArray(q.questions)
      ? q.questions.map(({ correct, ...rest }) => rest)
      : []
  }));
}

function stripLessonAnswers(lessons) {
  if (!Array.isArray(lessons)) return lessons;
  return lessons.map(l => ({
    ...l,
    interactiveQs: Array.isArray(l.interactiveQs)
      ? l.interactiveQs.map(({ correct, ...rest }) => rest)
      : []
  }));
}

// ─── 8. Audit Logging & Rate Limiting ─────────────────────────
function appendAuditLog(db, actor, action, detail) {
  if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
  db.auditLogs.unshift({
    id: Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
    time: new Date().toISOString(),
    actorId: actor ? actor.id : null,
    actorEmail: actor ? actor.email : 'anonymous',
    actorRole: actor ? actor.role : 'guest',
    action,
    detail: String(detail || '').slice(0, 300)
  });
  if (db.auditLogs.length > 200) db.auditLogs = db.auditLogs.slice(0, 200);
}

function checkLoginRateLimit(db, email) {
  const key = (email || 'global').toLowerCase();
  const now = Date.now();
  const rec = (db.loginGuards && db.loginGuards[key]) || memRateLimits.get(key);
  if (!rec) return { allowed: true };
  if (rec.lockedUntil && now < rec.lockedUntil) {
    const remainSec = Math.ceil((rec.lockedUntil - now) / 1000);
    return {
      allowed: false,
      message: `Tài khoản tạm khóa bảo mật do đăng nhập sai quá ${MAX_FAILED_ATTEMPTS} lần. Vui lòng thử lại sau ${remainSec} giây.`
    };
  }
  return { allowed: true };
}

function recordLoginFailure(db, email) {
  const key = (email || 'global').toLowerCase();
  const now = Date.now();
  if (!db.loginGuards || typeof db.loginGuards !== 'object') db.loginGuards = {};
  const prev = db.loginGuards[key] || memRateLimits.get(key) || { count: 0 };
  const count = (prev.lockedUntil && now >= prev.lockedUntil) ? 1 : (prev.count || 0) + 1;
  const rec = { count, lastAt: now };
  if (count >= MAX_FAILED_ATTEMPTS) {
    rec.lockedUntil = now + LOCKOUT_MS;
  }
  db.loginGuards[key] = rec;
  memRateLimits.set(key, rec);
  return rec;
}

function clearLoginFailure(db, email) {
  const key = (email || 'global').toLowerCase();
  if (db.loginGuards && db.loginGuards[key]) delete db.loginGuards[key];
  memRateLimits.delete(key);
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

module.exports = {
  COOKIE_NAME,
  FULL_ACCESS_ROLES,
  MAX_FAILED_ATTEMPTS,
  applySecurityHeaders,
  hashPassword,
  verifyPassword,
  isHashedPassword,
  signToken,
  verifyToken,
  setSessionCookie,
  clearSessionCookie,
  readCloudDB,
  writeCloudDB,
  authenticateRequest,
  hasFullAccess,
  isUnitDirector,
  canAccessAdmin,
  canAccessCourse,
  sanitizeUser,
  stripQuizAnswers,
  stripLessonAnswers,
  appendAuditLog,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailure,
  parseBody
};
