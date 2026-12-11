// ============================================================
// VPS Academy – Maximum Security Backend Core v4.0 (OWASP ASVS L2+)
// - HttpOnly + Secure + SameSite=Strict Cookie (HMAC-SHA256)
// - CSRF Origin + Custom Header Enforcement
// - Single Active Session + 30m Server-side Idle Timeout
// - scrypt Password Hashing + Strong Password Policy
// - Dual IP + Email Brute-force Lockout
// - RFC 6238 TOTP 2FA (Google / Microsoft Authenticator)
// - Server-side RBAC, Unit Isolation & Audit Trail
// ============================================================

const crypto = require('crypto');

const COOKIE_NAME = 'vps_auth_token';
const SESSION_TTL_SEC = 4 * 60 * 60;      // Tối đa 4 giờ / phiên
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;   // Tự hết hạn sau 30 phút không tương tác
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;        // Khóa 10 phút khi sai 5 lần
const FULL_ACCESS_ROLES = ['admin', 'ceo', 'general_director'];

const memRateLimits = new Map();

// ─── 1. Strict Security & CORS Headers ────────────────────────
function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'] || '';
  const first = String(fwd).split(',')[0].trim();
  return first || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (origin === 'https://vps-academy.vercel.app') return true;
  if (/^https:\/\/vps-academy-[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

function applySecurityHeaders(req, res) {
  const origin = req.headers.origin || '';
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-VPS-CSRF');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

// Chống CSRF đa lớp cho mọi request ghi (POST)
function verifyCsrf(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return { ok: true };
  const origin = req.headers.origin || '';
  const referer = req.headers.referer || '';
  const csrfHdr = req.headers['x-vps-csrf'] || '';

  // Bắt buộc có custom header X-VPS-CSRF: 1 (chặn hoàn toàn form CSRF cross-site)
  if (csrfHdr !== '1') {
    return { ok: false, error: 'Thiếu chữ ký chống giả mạo CSRF (X-VPS-CSRF)' };
  }
  if (origin && !isAllowedOrigin(origin)) {
    return { ok: false, error: 'Nguồn gửi yêu cầu (Origin) không được phép' };
  }
  if (!origin && referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isAllowedOrigin(refOrigin)) {
        return { ok: false, error: 'Nguồn chuyển tiếp (Referer) không hợp lệ' };
      }
    } catch {
      return { ok: false, error: 'Referer không hợp lệ' };
    }
  }
  return { ok: true };
}

// ─── 2. Server-only Session Secret ────────────────────────────
function getSessionSecret() {
  if (process.env.VPS_SESSION_SECRET && process.env.VPS_SESSION_SECRET.length >= 32) {
    return process.env.VPS_SESSION_SECRET;
  }
  const base = `${process.env.VPS_GH_TOKEN || ''}:${process.env.VPS_GIST_ID || ''}`;
  return crypto.createHmac('sha256', 'VPS_ACADEMY_MAX_HARDENED_V4').update(base).digest('hex');
}

// ─── 3. Password Hashing (scrypt) & Strong Password Policy ────
function isHashedPassword(val) {
  return typeof val === 'string' && val.startsWith('scrypt$') && val.split('$').length === 3;
}

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
  if (!plain || !stored) return { valid: false, needsRehash: false };
  const input = String(plain);

  if (isHashedPassword(stored)) {
    const [, salt, hashHex] = stored.split('$');
    const derived = crypto.scryptSync(input, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return { valid: false, needsRehash: false };
    return { valid: crypto.timingSafeEqual(derived, expected), needsRehash: false };
  }

  const a = Buffer.from(input);
  const b = Buffer.from(String(stored).trim());
  if (a.length !== b.length) return { valid: false, needsRehash: false };
  const ok = crypto.timingSafeEqual(a, b);
  return { valid: ok, needsRehash: ok };
}

function validatePasswordStrength(password) {
  const p = String(password || '');
  if (p.length < 10) return 'Mật khẩu phải có tối thiểu 10 ký tự';
  if (!/[A-Z]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ cái viết HOA (A-Z)';
  if (!/[a-z]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ cái viết thường (a-z)';
  if (!/[0-9]/.test(p)) return 'Mật khẩu phải có ít nhất 1 chữ số (0-9)';
  if (!/[^A-Za-z0-9]/.test(p)) return 'Mật khẩu phải có ít nhất 1 ký tự đặc biệt (!@#$%^&*...)';
  return null;
}

// ─── 4. RFC 6238 TOTP 2FA (Google / Microsoft Authenticator) ──
const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0, value = 0, output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_CHARS[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_CHARS[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_CHARS.indexOf(clean[i]);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function computeTotp(secretBase32, counter) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) |
               ((hmac[offset + 1] & 0xff) << 16) |
               ((hmac[offset + 2] & 0xff) << 8) |
               (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

function verifyTotp(secretBase32, token) {
  const clean = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secretBase32) return false;
  const step = Math.floor(Date.now() / 30000);
  // Cho phép lệch ±1 bước (30s) để chống lệch đồng hồ nhẹ
  for (let w = -1; w <= 1; w++) {
    const expected = computeTotp(secretBase32, step + w);
    const a = Buffer.from(clean);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return false;
}

function buildOtpAuthUri(email, secretBase32) {
  const issuer = encodeURIComponent('VPS Academy');
  const label = encodeURIComponent(`VPS Academy:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// Mã hóa bí mật TOTP trước khi lưu DB bằng AES-256-GCM
function encryptField(plain) {
  const key = crypto.createHash('sha256').update(getSessionSecret()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc$${iv.toString('hex')}$${tag.toString('hex')}$${enc.toString('hex')}`;
}

function decryptField(val) {
  if (!val || typeof val !== 'string') return '';
  if (!val.startsWith('enc$')) return val;
  const parts = val.split('$');
  if (parts.length !== 4) return '';
  try {
    const key = crypto.createHash('sha256').update(getSessionSecret()).digest();
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const enc = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// ─── 5. Signed HttpOnly + SameSite=Strict Cookie Session ──────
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
      map[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  });
  return map;
}

function newSessionId() {
  return crypto.randomBytes(16).toString('hex');
}

function setSessionCookie(req, res, user, sid) {
  const now = Date.now();
  const sessionId = sid || user.activeSessionId || newSessionId();
  const token = signToken({
    type: 'session',
    uid: String(user.id),
    email: (user.email || '').trim().toLowerCase(),
    role: user.role,
    unit: user.unit || 'Văn phòng VPS',
    tv: user.tokenVersion || 1,
    sid: sessionId,
    iat: now,
    exp: now + SESSION_TTL_SEC * 1000
  });

  const isSecure = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${SESSION_TTL_SEC}`
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
  return sessionId;
}

function clearSessionCookie(req, res) {
  const isSecure = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ─── 6. Cloud Database (GitHub Gist Backend) ──────────────────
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
      'User-Agent': 'VPS-Academy-Enterprise/4.0',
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
    return { ...empty, ...JSON.parse(file.content) };
  } catch {
    return empty;
  }
}

async function writeCloudDB(dbObj) {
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

// ─── 7. Authenticate Request (Single Session + Idle Timeout) ──
async function authenticateRequest(req, preloadedDb) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  const payload = verifyToken(token);
  if (!payload || payload.type !== 'session') {
    return { ok: false, error: 'Chưa đăng nhập hoặc phiên đã hết hạn', db: preloadedDb || null };
  }

  const db = preloadedDb || await readCloudDB();
  const user = (db.users || []).find(u => String(u.id) === String(payload.uid));
  if (!user) return { ok: false, error: 'Tài khoản không tồn tại hoặc đã bị xóa', db };
  if (user.status !== 'active') return { ok: false, error: 'Tài khoản đã bị vô hiệu hóa', db };
  if ((user.tokenVersion || 1) !== (payload.tv || 1)) {
    return { ok: false, error: 'Phiên đăng nhập đã bị thu hồi', db };
  }
  // Single Active Session: chặn đăng nhập đồng thời nhiều thiết bị (SEC-11 #10)
  if (user.activeSessionId && payload.sid !== user.activeSessionId) {
    return { ok: false, error: 'Tài khoản vừa đăng nhập từ thiết bị khác. Phiên hiện tại đã được đăng xuất để bảo mật.', db };
  }
  // Server-side Idle Timeout (30 phút không tương tác)
  if (user.lastActiveAt && (Date.now() - Number(user.lastActiveAt) > IDLE_TIMEOUT_MS)) {
    return { ok: false, error: 'Phiên làm việc hết hạn do quá 30 phút không tương tác. Vui lòng đăng nhập lại.', db };
  }

  return { ok: true, user, db, payload };
}

// ─── 8. RBAC & Data Sanitization Helpers ──────────────────────
function hasFullAccess(user) { return !!user && FULL_ACCESS_ROLES.includes(user.role); }
function isUnitDirector(user) { return !!user && user.role === 'unit_director'; }
function canAccessAdmin(user) { return hasFullAccess(user) || isUnitDirector(user); }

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
  const { password, passwordHash, mfaSecret, mfaPendingSecret, activeSessionId, ...safe } = u;
  return {
    ...safe,
    mfaEnabled: !!u.mfaEnabled,
    mustChangePassword: !!u.mustChangePassword
  };
}

function stripQuizAnswers(quizzes) {
  if (!Array.isArray(quizzes)) return quizzes;
  return quizzes.map(q => ({
    ...q,
    questions: Array.isArray(q.questions) ? q.questions.map(({ correct, ...rest }) => rest) : []
  }));
}

function stripLessonAnswers(lessons) {
  if (!Array.isArray(lessons)) return lessons;
  return lessons.map(l => ({
    ...l,
    interactiveQs: Array.isArray(l.interactiveQs) ? l.interactiveQs.map(({ correct, ...rest }) => rest) : []
  }));
}

// ─── 9. Audit Log & Dual IP/Email Rate Limiting ───────────────
function appendAuditLog(db, actor, action, detail, ip) {
  if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
  db.auditLogs.unshift({
    id: Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
    time: new Date().toISOString(),
    actorId: actor ? actor.id : null,
    actorEmail: actor ? actor.email : 'anonymous',
    actorRole: actor ? actor.role : 'guest',
    ip: ip || '',
    action,
    detail: String(detail || '').slice(0, 300)
  });
  if (db.auditLogs.length > 250) db.auditLogs = db.auditLogs.slice(0, 250);
}

function checkLoginRateLimit(db, email, ip) {
  const keys = [`email:${(email || 'global').toLowerCase()}`];
  if (ip && ip !== 'unknown') keys.push(`ip:${ip}`);
  const now = Date.now();
  for (const key of keys) {
    const rec = (db.loginGuards && db.loginGuards[key]) || memRateLimits.get(key);
    if (rec && rec.lockedUntil && now < rec.lockedUntil) {
      const remainSec = Math.ceil((rec.lockedUntil - now) / 1000);
      return {
        allowed: false,
        message: `Hệ thống tạm khóa bảo mật do đăng nhập sai quá ${MAX_FAILED_ATTEMPTS} lần. Thử lại sau ${remainSec} giây.`
      };
    }
  }
  return { allowed: true };
}

function recordLoginFailure(db, email, ip) {
  const keys = [`email:${(email || 'global').toLowerCase()}`];
  if (ip && ip !== 'unknown') keys.push(`ip:${ip}`);
  const now = Date.now();
  if (!db.loginGuards || typeof db.loginGuards !== 'object') db.loginGuards = {};
  let maxRec = { count: 0 };
  for (const key of keys) {
    const prev = db.loginGuards[key] || memRateLimits.get(key) || { count: 0 };
    const count = (prev.lockedUntil && now >= prev.lockedUntil) ? 1 : (prev.count || 0) + 1;
    const rec = { count, lastAt: now };
    if (count >= MAX_FAILED_ATTEMPTS) rec.lockedUntil = now + LOCKOUT_MS;
    db.loginGuards[key] = rec;
    memRateLimits.set(key, rec);
    if (rec.count > maxRec.count) maxRec = rec;
  }
  return maxRec;
}

function clearLoginFailure(db, email, ip) {
  const keys = [`email:${(email || 'global').toLowerCase()}`];
  if (ip && ip !== 'unknown') keys.push(`ip:${ip}`);
  for (const key of keys) {
    if (db.loginGuards && db.loginGuards[key]) delete db.loginGuards[key];
    memRateLimits.delete(key);
  }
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
  getClientIp,
  applySecurityHeaders,
  verifyCsrf,
  hashPassword,
  verifyPassword,
  isHashedPassword,
  validatePasswordStrength,
  generateTotpSecret,
  verifyTotp,
  buildOtpAuthUri,
  encryptField,
  decryptField,
  signToken,
  verifyToken,
  newSessionId,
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
