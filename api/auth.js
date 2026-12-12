// ============================================================
// VPS Academy – Maximum Security Auth API (/api/auth)
// Actions: login, mfa-login, logout, me, change-password,
//          mfa-setup, mfa-enable, mfa-disable, revoke-user, revoke-all
// ============================================================

const crypto = require('crypto');
const sec = require('./_lib/security');

module.exports = async function handler(req, res) {
  sec.applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Chống CSRF cho mọi POST request
  const csrf = sec.verifyCsrf(req);
  if (!csrf.ok) {
    return res.status(403).json({ ok: false, error: csrf.error });
  }

  const action = (req.query && req.query.action) || '';
  const ip = sec.getClientIp(req);

  try {
    // ── 1. GET /api/auth?action=me ─────────────────────────────
    if (req.method === 'GET' && action === 'me') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) {
        return res.status(401).json({ ok: false, authenticated: false, error: auth.error });
      }
      // Gia hạn lastActiveAt nếu quá 5 phút từ lần ghi gần nhất (giảm tải ghi Gist)
      const now = Date.now();
      const idx = (auth.db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      if (idx >= 0 && (!auth.user.lastActiveAt || now - Number(auth.user.lastActiveAt) > 5 * 60 * 1000)) {
        auth.db.users[idx].lastActiveAt = now;
        await sec.writeCloudDB(auth.db);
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
      const guard = sec.checkLoginRateLimit(db, cleanEmail, ip);
      if (!guard.allowed) {
        return res.status(429).json({ ok: false, error: guard.message });
      }

      const users = Array.isArray(db.users) ? db.users : [];
      const userIdx = users.findIndex(u => u && (u.email || '').trim().toLowerCase() === cleanEmail);
      const user = userIdx >= 0 ? users[userIdx] : null;
      const genericErr = 'Email hoặc mật khẩu không chính xác';

      if (!user) {
        const rec = sec.recordLoginFailure(db, cleanEmail, ip);
        sec.appendAuditLog(db, null, 'LOGIN_FAILED', `Sai thông tin đăng nhập cho ${cleanEmail} (${rec.count}/${sec.MAX_FAILED_ATTEMPTS})`, ip);
        await sec.writeCloudDB(db);
        return res.status(401).json({ ok: false, error: genericErr });
      }

      const storedSecret = user.passwordHash || user.password || '';
      const check = sec.verifyPassword(cleanPass, storedSecret);
      if (!check.valid) {
        const rec = sec.recordLoginFailure(db, cleanEmail, ip);
        const remain = Math.max(0, sec.MAX_FAILED_ATTEMPTS - rec.count);
        sec.appendAuditLog(db, user, 'LOGIN_FAILED', `Sai mật khẩu (${rec.count}/${sec.MAX_FAILED_ATTEMPTS})`, ip);
        await sec.writeCloudDB(db);
        return res.status(401).json({
          ok: false,
          error: remain > 0
            ? `${genericErr} (Còn ${remain} lần thử trước khi khóa bảo mật)`
            : 'Tài khoản tạm khóa 10 phút do nhập sai quá số lần quy định!'
        });
      }

      if (user.status !== 'active') {
        sec.appendAuditLog(db, user, 'LOGIN_BLOCKED', 'Tài khoản bị vô hiệu hóa cố gắng đăng nhập', ip);
        await sec.writeCloudDB(db);
        return res.status(403).json({ ok: false, error: 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ Quản trị viên.' });
      }

      // Migrate scrypt nếu còn legacy
      if (check.needsRehash || !user.passwordHash || user.password) {
        users[userIdx].passwordHash = sec.hashPassword(cleanPass);
        delete users[userIdx].password;
      }

      // Nếu bật 2FA (TOTP) → yêu cầu xác minh mã 6 số trước khi cấp cookie
      if (users[userIdx].mfaEnabled && users[userIdx].mfaSecret) {
        const mfaToken = sec.signToken({
          type: 'mfa_challenge',
          uid: String(users[userIdx].id),
          exp: Date.now() + 5 * 60 * 1000
        });
        sec.appendAuditLog(db, users[userIdx], 'MFA_CHALLENGE', 'Yêu cầu xác thực 2 lớp (TOTP 6 số)', ip);
        await sec.writeCloudDB(db);
        return res.status(200).json({
          ok: true,
          mfaRequired: true,
          mfaToken
        });
      }

      // Cấp Single Active Session mới (đá phiên ở thiết bị cũ nếu có)
      const sid = sec.newSessionId();
      users[userIdx].activeSessionId = sid;
      users[userIdx].lastActiveAt = Date.now();
      users[userIdx].lastLoginAt = new Date().toISOString();
      if (!users[userIdx].tokenVersion) users[userIdx].tokenVersion = 1;

      sec.clearLoginFailure(db, cleanEmail, ip);
      sec.appendAuditLog(db, users[userIdx], 'LOGIN_SUCCESS', `Đăng nhập thành công (${users[userIdx].role})`, ip);
      await sec.writeCloudDB(db);

      sec.setSessionCookie(req, res, users[userIdx], sid);
      return res.status(200).json({
        ok: true,
        user: sec.sanitizeUser(users[userIdx])
      });
    }

    // ── 3. POST /api/auth?action=mfa-login (Xác minh 2FA bước 2) ──
    if (req.method === 'POST' && action === 'mfa-login') {
      const body = sec.parseBody(req);
      const challenge = sec.verifyToken(body.mfaToken || '');
      const otpCode = String(body.code || '').trim();
      if (!challenge || challenge.type !== 'mfa_challenge') {
        return res.status(401).json({ ok: false, error: 'Phiên xác thực 2 lớp đã hết hạn. Vui lòng đăng nhập lại.' });
      }

      const db = await sec.readCloudDB();
      const idx = (db.users || []).findIndex(u => String(u.id) === String(challenge.uid));
      if (idx < 0 || db.users[idx].status !== 'active') {
        return res.status(401).json({ ok: false, error: 'Tài khoản không hợp lệ' });
      }
      const user = db.users[idx];
      const secret = sec.decryptField(user.mfaSecret);
      if (!sec.verifyTotp(secret, otpCode)) {
        sec.recordLoginFailure(db, user.email, ip);
        sec.appendAuditLog(db, user, 'MFA_FAILED', 'Nhập sai mã xác thực 2 lớp (2FA)', ip);
        await sec.writeCloudDB(db);
        return res.status(401).json({ ok: false, error: 'Mã xác thực 6 số không chính xác hoặc đã hết hạn' });
      }

      const sid = sec.newSessionId();
      user.activeSessionId = sid;
      user.lastActiveAt = Date.now();
      user.lastLoginAt = new Date().toISOString();
      sec.clearLoginFailure(db, user.email, ip);
      sec.appendAuditLog(db, user, 'MFA_LOGIN_SUCCESS', 'Đăng nhập 2FA thành công', ip);
      await sec.writeCloudDB(db);

      sec.setSessionCookie(req, res, user, sid);
      return res.status(200).json({ ok: true, user: sec.sanitizeUser(user) });
    }

    // ── 4. POST /api/auth?action=logout ────────────────────────
    if (req.method === 'POST' && action === 'logout') {
      try {
        const auth = await sec.authenticateRequest(req);
        if (auth.ok && auth.db) {
          const idx = (auth.db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
          if (idx >= 0) {
            auth.db.users[idx].activeSessionId = null;
            auth.db.users[idx].tokenVersion = (auth.db.users[idx].tokenVersion || 1) + 1;
          }
          sec.appendAuditLog(auth.db, auth.user, 'LOGOUT', 'Đăng xuất an toàn & thu hồi token phía máy chủ', ip);
          await sec.writeCloudDB(auth.db);
        }
      } catch {}
      sec.clearSessionCookie(req, res);
      return res.status(200).json({ ok: true });
    }

    // ── 5. POST /api/auth?action=change-password ───────────────
    if (req.method === 'POST' && action === 'change-password') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });

      const body = sec.parseBody(req);
      const oldPass = String(body.oldPassword || '').trim();
      const newPass = String(body.newPassword || '').trim();

      const strengthErr = sec.validatePasswordStrength(newPass);
      if (strengthErr) return res.status(400).json({ ok: false, error: strengthErr });
      if (oldPass === newPass) return res.status(400).json({ ok: false, error: 'Mật khẩu mới phải khác mật khẩu hiện tại' });

      const db = auth.db;
      const idx = (db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      if (idx < 0) return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản' });

      const storedSecret = db.users[idx].passwordHash || db.users[idx].password || '';
      const check = sec.verifyPassword(oldPass, storedSecret);
      if (!check.valid) return res.status(400).json({ ok: false, error: 'Mật khẩu hiện tại không chính xác' });

      const sid = sec.newSessionId();
      db.users[idx].passwordHash = sec.hashPassword(newPass);
      delete db.users[idx].password;
      db.users[idx].mustChangePassword = false;
      db.users[idx].tokenVersion = (db.users[idx].tokenVersion || 1) + 1;
      db.users[idx].activeSessionId = sid;
      db.users[idx].lastActiveAt = Date.now();
      db.users[idx].updatedAt = new Date().toISOString();

      sec.appendAuditLog(db, db.users[idx], 'PASSWORD_CHANGED', 'Đổi mật khẩu mạnh thành công & thu hồi phiên cũ', ip);
      await sec.writeCloudDB(db);

      sec.setSessionCookie(req, res, db.users[idx], sid);
      return res.status(200).json({ ok: true, user: sec.sanitizeUser(db.users[idx]), message: 'Đổi mật khẩu thành công!' });
    }

    // ── 6. POST /api/auth?action=mfa-setup (Khởi tạo bí mật 2FA) ─
    if (req.method === 'POST' && action === 'mfa-setup') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });

      const secret = sec.generateTotpSecret();
      const idx = (auth.db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      auth.db.users[idx].mfaPendingSecret = sec.encryptField(secret);
      await sec.writeCloudDB(auth.db);

      return res.status(200).json({
        ok: true,
        secret,
        otpauthUri: sec.buildOtpAuthUri(auth.user.email, secret)
      });
    }

    // ── 7. POST /api/auth?action=mfa-enable (Kích hoạt 2FA) ────
    if (req.method === 'POST' && action === 'mfa-enable') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });

      const body = sec.parseBody(req);
      const code = String(body.code || '').trim();
      const idx = (auth.db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      const pending = sec.decryptField(auth.db.users[idx].mfaPendingSecret);
      if (!pending) return res.status(400).json({ ok: false, error: 'Chưa khởi tạo mã 2FA. Hãy bấm Tạo mã 2FA trước.' });
      if (!sec.verifyTotp(pending, code)) {
        return res.status(400).json({ ok: false, error: 'Mã OTP 6 số không đúng. Vui lòng kiểm tra lại ứng dụng Authenticator.' });
      }

      auth.db.users[idx].mfaSecret = auth.db.users[idx].mfaPendingSecret;
      delete auth.db.users[idx].mfaPendingSecret;
      auth.db.users[idx].mfaEnabled = true;
      sec.appendAuditLog(auth.db, auth.user, 'MFA_ENABLED', 'Đã kích hoạt bảo mật 2 lớp (2FA TOTP)', ip);
      await sec.writeCloudDB(auth.db);
      return res.status(200).json({ ok: true, user: sec.sanitizeUser(auth.db.users[idx]) });
    }

    // ── 8. POST /api/auth?action=mfa-disable (Tắt 2FA) ─────────
    if (req.method === 'POST' && action === 'mfa-disable') {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });

      const body = sec.parseBody(req);
      const idx = (auth.db.users || []).findIndex(u => String(u.id) === String(auth.user.id));
      const check = sec.verifyPassword(String(body.password || '').trim(), auth.db.users[idx].passwordHash || '');
      if (!check.valid) return res.status(400).json({ ok: false, error: 'Mật khẩu xác nhận không đúng' });

      auth.db.users[idx].mfaEnabled = false;
      delete auth.db.users[idx].mfaSecret;
      delete auth.db.users[idx].mfaPendingSecret;
      sec.appendAuditLog(auth.db, auth.user, 'MFA_DISABLED', 'Đã tắt xác thực 2 lớp (2FA)', ip);
      await sec.writeCloudDB(auth.db);
      return res.status(200).json({ ok: true, user: sec.sanitizeUser(auth.db.users[idx]) });
    }

    // ── 9. POST /api/auth?action=revoke-user / revoke-all (Admin) ──
    if (req.method === 'POST' && (action === 'revoke-user' || action === 'revoke-all')) {
      const auth = await sec.authenticateRequest(req);
      if (!auth.ok) return res.status(401).json({ ok: false, error: auth.error });
      if (!sec.hasFullAccess(auth.user)) {
        return res.status(403).json({ ok: false, error: 'Chỉ Admin/CEO/Tổng Giám đốc mới có quyền thu hồi phiên' });
      }
      const body = sec.parseBody(req);
      let count = 0;
      (auth.db.users || []).forEach(u => {
        if (action === 'revoke-all') {
          if (String(u.id) !== String(auth.user.id)) {
            u.tokenVersion = (u.tokenVersion || 1) + 1;
            u.activeSessionId = null;
            count++;
          }
        } else if (String(u.id) === String(body.userId)) {
          u.tokenVersion = (u.tokenVersion || 1) + 1;
          u.activeSessionId = null;
          count++;
        }
      });
      sec.appendAuditLog(auth.db, auth.user, 'SESSION_REVOKE', action === 'revoke-all' ? `Thu hồi phiên toàn hệ thống (${count} tài khoản)` : `Thu hồi phiên của user ID ${body.userId}`, ip);
      await sec.writeCloudDB(auth.db);
      return res.status(200).json({ ok: true, revokedCount: count });
    }

    // ── 10. POST /api/auth?action=admin-recover (Khôi phục mật khẩu Admin bằng Master Recovery Key) ──
    if (req.method === 'POST' && action === 'admin-recover') {
      const expectedKey = String(process.env.VPS_RECOVERY_KEY || '').trim();
      if (!expectedKey || expectedKey.length < 24) {
        return res.status(503).json({ ok: false, error: 'Tính năng khôi phục chưa được cấu hình (Missing VPS_RECOVERY_KEY)' });
      }

      const body = sec.parseBody(req);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const providedKey = String(body.recoveryKey || '').trim();
      const newPass = String(body.newPassword || '').trim();
      const resetMfa = body.resetMfa === true;

      if (!cleanEmail || !providedKey || !newPass) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ Email Admin, Mã khôi phục và Mật khẩu mới' });
      }

      const db = await sec.readCloudDB();
      const guard = sec.checkLoginRateLimit(db, 'recover:' + cleanEmail, ip);
      if (!guard.allowed) {
        return res.status(429).json({ ok: false, error: guard.message });
      }

      // So sánh Recovery Key an toàn chống Timing Attack
      const a = Buffer.from(expectedKey);
      const b = Buffer.from(providedKey);
      const keyMatch = (a.length === b.length) && crypto.timingSafeEqual(a, b);
      if (!keyMatch) {
        sec.recordLoginFailure(db, 'recover:' + cleanEmail, ip);
        sec.appendAuditLog(db, null, 'ADMIN_RECOVER_FAILED', `Nhập sai Mã khôi phục khẩn cấp cho ${cleanEmail}`, ip);
        await sec.writeCloudDB(db);
        return res.status(403).json({ ok: false, error: 'Mã khôi phục khẩn cấp (Master Recovery Key) không chính xác!' });
      }

      const strengthErr = sec.validatePasswordStrength(newPass);
      if (strengthErr) {
        return res.status(400).json({ ok: false, error: strengthErr });
      }

      const users = Array.isArray(db.users) ? db.users : [];
      const idx = users.findIndex(u => u && (u.email || '').trim().toLowerCase() === cleanEmail && u.role === 'admin');
      if (idx < 0) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản Quản trị viên (admin) khớp với email này' });
      }

      // Đặt lại mật khẩu băm scrypt, mở khóa trạng thái & thu hồi mọi phiên cũ (bảo toàn 100% user & dữ liệu khác)
      users[idx].passwordHash = sec.hashPassword(newPass);
      delete users[idx].password;
      users[idx].status = 'active';
      users[idx].mustChangePassword = body.mustChangePassword === true;
      users[idx].tokenVersion = (users[idx].tokenVersion || 1) + 1;
      users[idx].activeSessionId = null;
      users[idx].updatedAt = new Date().toISOString();
      if (resetMfa) {
        users[idx].mfaEnabled = false;
        delete users[idx].mfaSecret;
        delete users[idx].mfaPendingSecret;
      }

      sec.clearLoginFailure(db, cleanEmail, ip);
      sec.clearLoginFailure(db, 'recover:' + cleanEmail, ip);
      sec.appendAuditLog(db, users[idx], 'ADMIN_RECOVERY_RESET', `Khôi phục mật khẩu Admin thành công bằng Master Recovery Key${resetMfa ? ' (kèm đặt lại 2FA)' : ''}`, ip);
      await sec.writeCloudDB(db);

      return res.status(200).json({
        ok: true,
        message: 'Đã đặt lại mật khẩu Admin thành công! Bạn có thể đăng nhập ngay bằng mật khẩu mới.'
      });
    }

    return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
