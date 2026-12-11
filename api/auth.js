// ============================================================
// VPS Academy – Server-side Authentication API (/api/auth)
// Actions: login, logout, me, change-password
// Khắc phục: SEC-01, SEC-02, FN-11, FN-12
// ============================================================

const sec = require('./_lib/security');

module.exports = async function handler(req, res) {
  sec.applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = (req.query && req.query.action) || '';

  try {
    // ── 1. GET /api/auth?action=me ─────────────────────────────
    if (req.method === 'GET' && action === 'me') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) {
        return res.status(401).json({ ok: false, authenticated: false, error: auth.error });
      }
      return res.status(200).json({
        ok: true,
        authenticated: true,
        user: sec.sanitizeUser(auth.user)
      });
    }

    // ── 2. POST /api/auth?action=login ─────────────────────────
    if (req.method === 'POST' && action === 'login') {
      const body = sec.parseBody(req);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const cleanPass = String(body.password || '').trim();

      if (!cleanEmail || !cleanPass) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ email và mật khẩu' });
      }

      const db = await sec.readCloudDB();
      const guard = sec.checkLoginRateLimit(db, cleanEmail);
      if (!guard.allowed) {
        return res.status(429).json({ ok: false, error: guard.message });
      }

      const users = Array.isArray(db.users) ? db.users : [];
      const userIdx = users.findIndex(u => u && (u.email || '').trim().toLowerCase() === cleanEmail);
      const user = userIdx >= 0 ? users[userIdx] : null;

      // Chống User Enumeration: thông báo lỗi chung cho sai email hoặc sai mật khẩu
      const genericErr = 'Email hoặc mật khẩu không chính xác';

      if (!user) {
        const rec = sec.recordLoginFailure(db, cleanEmail);
        sec.appendAuditLog(db, null, 'LOGIN_FAILED', `Sai thông tin đăng nhập cho ${cleanEmail} (${rec.count}/${sec.MAX_FAILED_ATTEMPTS})`);
        await sec.writeCloudDB(db);
        return res.status(401).json({ ok: false, error: genericErr });
      }

      const storedSecret = user.passwordHash || user.password || '';
      const check = sec.verifyPassword(cleanPass, storedSecret);
      if (!check.valid) {
        const rec = sec.recordLoginFailure(db, cleanEmail);
        const remain = Math.max(0, sec.MAX_FAILED_ATTEMPTS - rec.count);
        sec.appendAuditLog(db, user, 'LOGIN_FAILED', `Sai mật khẩu (${rec.count}/${sec.MAX_FAILED_ATTEMPTS})`);
        await sec.writeCloudDB(db);
        return res.status(401).json({
          ok: false,
          error: remain > 0
            ? `${genericErr} (Còn ${remain} lần thử trước khi khóa tạm thời)`
            : 'Tài khoản tạm khóa 5 phút do nhập sai quá số lần quy định!'
        });
      }

      if (user.status !== 'active') {
        sec.appendAuditLog(db, user, 'LOGIN_BLOCKED', 'Tài khoản đã bị vô hiệu hóa cố gắng đăng nhập');
        await sec.writeCloudDB(db);
        return res.status(403).json({ ok: false, error: 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ Quản trị viên.' });
      }

      // Tự động migrate sang scrypt hash nếu còn plaintext & xóa lockout
      let dbDirty = false;
      if (check.needsRehash || !user.passwordHash || user.password) {
        users[userIdx].passwordHash = sec.hashPassword(cleanPass);
        delete users[userIdx].password;
        dbDirty = true;
      }
      if (!users[userIdx].tokenVersion) {
        users[userIdx].tokenVersion = 1;
        dbDirty = true;
      }
      // Migrate toàn bộ user khác chưa hash nếu còn tồn tại trên Gist
      if (users.some(u => u && u.password && !u.passwordHash)) {
        dbDirty = true;
      }

      sec.clearLoginFailure(db, cleanEmail);
      sec.appendAuditLog(db, users[userIdx], 'LOGIN_SUCCESS', `Đăng nhập thành công (${users[userIdx].role} - ${users[userIdx].unit || 'VPS'})`);
      await sec.writeCloudDB(db);

      sec.setSessionCookie(req, res, users[userIdx]);
      return res.status(200).json({
        ok: true,
        user: sec.sanitizeUser(users[userIdx])
      });
    }

    // ── 3. POST /api/auth?action=logout ────────────────────────
    if (req.method === 'POST' && action === 'logout') {
      try {
        const auth = await sec.authenticateRequest(req);
        if (auth.ok && auth.db) {
          sec.appendAuditLog(auth.db, auth.user, 'LOGOUT', 'Đăng xuất hệ thống');
          await sec.writeCloudDB(auth.db);
        }
      } catch {}
      sec.clearSessionCookie(req, res);
      return res.status(200).json({ ok: true });
    }

    // ── 4. POST /api/auth?action=change-password (FN-12) ───────
    if (req.method === 'POST' && action === 'change-password') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });

      const body = sec.parseBody(req);
      const oldPass = String(body.oldPassword || '').trim();
      const newPass = String(body.newPassword || '').trim();

      if (!oldPass || !newPass) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới' });
      }
      if (newPass.length < 8) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu mới phải có ít nhất 8 ký tự' });
      }
      if (oldPass === newPass) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu mới phải khác mật khẩu hiện tại' });
      }

      const db = auth.db;
      const idx = (db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      if (idx < 0) return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản' });

      const storedSecret = db.users[idx].passwordHash || db.users[idx].password || '';
      const check = sec.verifyPassword(oldPass, storedSecret);
      if (!check.valid) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu hiện tại không chính xác' });
      }

      db.users[idx].passwordHash = sec.hashPassword(newPass);
      delete db.users[idx].password;
      // Tăng tokenVersion để tự động hủy các phiên đăng nhập cũ trên thiết bị khác
      db.users[idx].tokenVersion = (db.users[idx].tokenVersion || 1) + 1;
      db.users[idx].updatedAt = new Date().toISOString();

      sec.appendAuditLog(db, db.users[idx], 'PASSWORD_CHANGED', 'Người dùng tự đổi mật khẩu thành công');
      await sec.writeCloudDB(db);

      // Cấp lại cookie mới cho phiên hiện tại
      sec.setSessionCookie(req, res, db.users[idx]);
      return res.status(200).json({ ok: true, message: 'Đổi mật khẩu thành công!' });
    }

    return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
