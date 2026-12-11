// ============================================================
// VPS Academy – Authenticated Cloud Database Sync API (/api/db)
// Khắc phục: SEC-01, SEC-02, SEC-03, SEC-09, ARC-01, FN-02, DA-02
// Deny-by-default: Mọi request GET/POST đều yêu cầu phiên hợp lệ.
// ============================================================

const sec = require('./_lib/security');

module.exports = async function handler(req, res) {
  sec.applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Chống CSRF cho mọi POST request
  const csrf = sec.verifyCsrf(req);
  if (!csrf.ok) {
    return res.status(403).json({ ok: false, error: csrf.error });
  }

  try {
    // ── Bắt buộc xác thực cho mọi thao tác trên /api/db ────────
    const auth = await sec.authenticateRequest(req);
    if (!auth.ok) {
      return res.status(401).json({ ok: false, error: auth.error });
    }

    const actor = auth.user;
    const db = auth.db;
    const ip = sec.getClientIp(req);

    // ── GET /api/db: Trả về dữ liệu ĐÃ PHÂN QUYỀN & LÀM SẠCH ──
    if (req.method === 'GET') {
      const isFull = sec.hasFullAccess(actor);
      const isUnitDir = sec.isUnitDirector(actor);
      const isManager = isFull || isUnitDir;

      const allUsers = Array.isArray(db.users) ? db.users : [];
      const allCourses = Array.isArray(db.courses) ? db.courses : null;
      const allLessons = Array.isArray(db.lessons) ? db.lessons : null;
      const allQuizzes = Array.isArray(db.quizzes) ? db.quizzes : null;
      const allResults = Array.isArray(db.results) ? db.results : [];
      const allEnrollments = Array.isArray(db.enrollments) ? db.enrollments : [];
      const allProgress = Array.isArray(db.progress) ? db.progress : [];

      // 1. Lọc danh sách Users theo phạm vi quyền (luôn bỏ password/passwordHash!)
      let scopedUsers = [];
      if (isFull) {
        scopedUsers = allUsers.map(sec.sanitizeUser);
      } else if (isUnitDir) {
        scopedUsers = allUsers
          .filter(u => u && (String(u.id) === String(actor.id) || (u.unit || '') === (actor.unit || '')))
          .map(sec.sanitizeUser);
      } else {
        scopedUsers = [sec.sanitizeUser(actor)];
      }

      const scopedUserIds = new Set(scopedUsers.map(u => String(u.id)));

      // 2. Lọc khóa học, bài học, quiz (học viên KHÔNG bao giờ nhận đáp án `correct`!)
      const scopedCourses = allCourses
        ? (isFull ? allCourses : allCourses.filter(c => sec.canAccessCourse(actor, c)))
        : null;
      const allowedCourseIds = scopedCourses ? new Set(scopedCourses.map(c => Number(c.id))) : null;

      let scopedLessons = allLessons;
      if (scopedLessons && !isFull && allowedCourseIds) {
        scopedLessons = scopedLessons.filter(l => allowedCourseIds.has(Number(l.courseId)));
      }
      if (scopedLessons && !isFull) {
        scopedLessons = sec.stripLessonAnswers(scopedLessons);
      }

      let scopedQuizzes = allQuizzes;
      if (scopedQuizzes && !isFull && allowedCourseIds) {
        scopedQuizzes = scopedQuizzes.filter(q => allowedCourseIds.has(Number(q.courseId)));
      }
      if (scopedQuizzes && !isFull) {
        scopedQuizzes = sec.stripQuizAnswers(scopedQuizzes);
      }

      // 3. Lọc Results, Enrollments, Progress theo phạm vi quyền
      const scopedResults = isFull
        ? allResults
        : allResults.filter(r => scopedUserIds.has(String(r.userId)));
      const scopedEnrollments = isFull
        ? allEnrollments
        : allEnrollments.filter(e => scopedUserIds.has(String(e.userId)));
      const scopedProgress = isFull
        ? allProgress
        : allProgress.filter(p => scopedUserIds.has(String(p.userId)));

      return res.status(200).json({
        ok: true,
        data: {
          users: scopedUsers,
          courses: scopedCourses,
          lessons: scopedLessons,
          quizzes: scopedQuizzes,
          categories: db.categories || null,
          results: scopedResults,
          enrollments: scopedEnrollments,
          progress: scopedProgress,
          settings: db.settings || null,
          auditLogs: isManager ? (db.auditLogs || []).slice(0, 50) : [],
          updatedAt: db.updatedAt || null
        }
      });
    }

    // ── POST /api/db: Kiểm tra quyền chặt chẽ cho từng thao tác ──
    if (req.method === 'POST') {
      const body = sec.parseBody(req);
      const isFull = sec.hasFullAccess(actor);
      const isUnitDir = sec.isUnitDirector(actor);
      let mutated = false;

      // 1. Quản lý tài khoản (chỉ Admin/CEO/TGĐ và Giám đốc Đơn vị trong phạm vi đơn vị)
      if (body.upsertUser && body.upsertUser.email) {
        if (!isFull && !isUnitDir) {
          return res.status(403).json({ ok: false, error: 'Bạn không có quyền quản lý tài khoản' });
        }
        const u = body.upsertUser;
        const cleanEmail = String(u.email).trim().toLowerCase();
        const targetRole = u.role || 'employee_new';
        const targetUnit = isUnitDir ? actor.unit : (u.unit || 'Văn phòng VPS');

        // Giám đốc đơn vị không được tạo/nâng quyền Admin/CEO/TGĐ hoặc sửa user ngoài đơn vị
        if (isUnitDir && (sec.FULL_ACCESS_ROLES.includes(targetRole) || targetRole === 'unit_director')) {
          return res.status(403).json({ ok: false, error: 'Giám đốc đơn vị chỉ được cấp quyền Nhân viên hoặc Khách hàng trong đơn vị mình' });
        }

        const list = Array.isArray(db.users) ? db.users : [];
        const idx = list.findIndex(x => String(x.id) === String(u.id) || (x.email || '').trim().toLowerCase() === cleanEmail);

        if (idx >= 0) {
          const existing = list[idx];
          if (isUnitDir && (existing.unit !== actor.unit || sec.FULL_ACCESS_ROLES.includes(existing.role))) {
            return res.status(403).json({ ok: false, error: 'Không có quyền chỉnh sửa tài khoản ngoài đơn vị' });
          }

          const updated = {
            ...existing,
            name: u.name !== undefined ? String(u.name).trim() : existing.name,
            email: cleanEmail,
            role: targetRole,
            unit: targetUnit,
            phone: u.phone !== undefined ? String(u.phone).trim() : (existing.phone || ''),
            department: u.department !== undefined ? String(u.department).trim() : (existing.department || ''),
            status: u.status || existing.status || 'active',
            updatedAt: new Date().toISOString()
          };

          // Nếu có mật khẩu mới → kiểm tra độ mạnh, băm scrypt và tăng tokenVersion để hủy phiên cũ
          if (u.password && String(u.password).trim()) {
            const pErr = sec.validatePasswordStrength(String(u.password).trim());
            if (pErr) return res.status(400).json({ ok: false, error: pErr });
            updated.passwordHash = sec.hashPassword(String(u.password).trim());
            delete updated.password;
            updated.tokenVersion = (existing.tokenVersion || 1) + 1;
            updated.activeSessionId = null;
          }
          // Nếu đổi trạng thái sang khóa/inactive hoặc đổi role → tăng tokenVersion (FN-11)
          if (updated.status !== existing.status || updated.role !== existing.role) {
            updated.tokenVersion = (updated.tokenVersion || existing.tokenVersion || 1) + 1;
            updated.activeSessionId = null;
          }

          list[idx] = updated;
          sec.appendAuditLog(db, actor, 'USER_UPDATE', `Cập nhật tài khoản ${cleanEmail} (${updated.role} - ${updated.unit} - ${updated.status})`, ip);
        } else {
          if (!u.password || !String(u.password).trim()) {
            return res.status(400).json({ ok: false, error: 'Vui lòng nhập mật khẩu cho tài khoản mới' });
          }
          const pErr = sec.validatePasswordStrength(String(u.password).trim());
          if (pErr) return res.status(400).json({ ok: false, error: pErr });
          const created = {
            id: u.id || Date.now(),
            name: String(u.name || '').trim(),
            email: cleanEmail,
            passwordHash: sec.hashPassword(String(u.password).trim()),
            role: targetRole,
            unit: targetUnit,
            phone: String(u.phone || '').trim(),
            department: String(u.department || '').trim(),
            avatar: '',
            status: u.status || 'active',
            mustChangePassword: true,
            mfaEnabled: false,
            tokenVersion: 1,
            activeSessionId: null,
            createdAt: new Date().toISOString().split('T')[0],
            updatedAt: new Date().toISOString()
          };
          list.push(created);
          sec.appendAuditLog(db, actor, 'USER_CREATE', `Tạo tài khoản ${cleanEmail} (${created.role} - ${created.unit})`, ip);
        }
        db.users = list;
        mutated = true;
      }

      // 2. Xóa tài khoản (FN-02 & DA-02: xóa chuẩn đồng bộ trên server)
      if (body.deleteUserId !== undefined) {
        if (!isFull && !isUnitDir) {
          return res.status(403).json({ ok: false, error: 'Bạn không có quyền xóa tài khoản' });
        }
        const delId = String(body.deleteUserId);
        if (delId === String(actor.id)) {
          return res.status(400).json({ ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập' });
        }
        const target = (db.users || []).find(u => String(u.id) === delId);
        if (target) {
          if (isUnitDir && (target.unit !== actor.unit || sec.FULL_ACCESS_ROLES.includes(target.role) || target.role === 'unit_director')) {
            return res.status(403).json({ ok: false, error: 'Không có quyền xóa tài khoản này' });
          }
          db.users = (db.users || []).filter(u => String(u.id) !== delId);
          // Dọn dữ liệu liên quan nếu có yêu cầu cascade
          if (body.cascadeDelete) {
            db.enrollments = (db.enrollments || []).filter(e => String(e.userId) !== delId);
            db.progress = (db.progress || []).filter(p => String(p.userId) !== delId);
            db.results = (db.results || []).filter(r => String(r.userId) !== delId);
          }
          sec.appendAuditLog(db, actor, 'USER_DELETE', `Xóa tài khoản ${target.email} (ID: ${delId})`);
          mutated = true;
        }
      }

      // 3. Quản lý Khóa học, Bài học, Quiz, Danh mục, Cài đặt (chỉ Toàn quyền Tập đoàn)
      if (Array.isArray(body.courses) || Array.isArray(body.lessons) || Array.isArray(body.quizzes) || Array.isArray(body.categories) || (body.settings && typeof body.settings === 'object')) {
        if (!isFull) {
          return res.status(403).json({ ok: false, error: 'Chỉ Admin/CEO/Tổng Giám đốc mới có quyền chỉnh sửa nội dung đào tạo' });
        }
        if (Array.isArray(body.courses)) { db.courses = body.courses; mutated = true; }
        if (Array.isArray(body.lessons)) { db.lessons = body.lessons; mutated = true; }
        if (Array.isArray(body.quizzes)) { db.quizzes = body.quizzes; mutated = true; }
        if (Array.isArray(body.categories)) { db.categories = body.categories; mutated = true; }
        if (body.settings && typeof body.settings === 'object') { db.settings = body.settings; mutated = true; }
        sec.appendAuditLog(db, actor, 'CONTENT_UPDATE', 'Cập nhật danh mục / khóa học / bài học / bài kiểm tra');
      }

      // 4. Cascade xóa khóa học (FN-09 / DA-02)
      if (body.deleteCourseId !== undefined) {
        if (!isFull) return res.status(403).json({ ok: false, error: 'Không có quyền xóa khóa học' });
        const cid = parseInt(body.deleteCourseId, 10);
        if (Array.isArray(db.courses)) db.courses = db.courses.filter(c => Number(c.id) !== cid);
        if (Array.isArray(db.lessons)) db.lessons = db.lessons.filter(l => Number(l.courseId) !== cid);
        if (Array.isArray(db.quizzes)) db.quizzes = db.quizzes.filter(q => Number(q.courseId) !== cid);
        if (Array.isArray(db.enrollments)) db.enrollments = db.enrollments.filter(e => Number(e.courseId) !== cid);
        if (Array.isArray(db.progress)) db.progress = db.progress.filter(p => Number(p.courseId) !== cid);
        if (Array.isArray(db.results)) db.results = db.results.filter(r => Number(r.courseId) !== cid);
        sec.appendAuditLog(db, actor, 'COURSE_DELETE', `Xóa khóa học ID ${cid} và toàn bộ dữ liệu liên quan`);
        mutated = true;
      }

      // 5. Ghi danh khóa học (Enroll) – chỉ cho phép chính userId đang đăng nhập
      if (body.enrollCourseId !== undefined) {
        const cid = parseInt(body.enrollCourseId, 10);
        const course = (db.courses || []).find(c => Number(c.id) === cid);
        if (course && !sec.canAccessCourse(actor, course)) {
          return res.status(403).json({ ok: false, error: 'Bạn không có quyền ghi danh khóa học này' });
        }
        if (!Array.isArray(db.enrollments)) db.enrollments = [];
        const exists = db.enrollments.some(e => String(e.userId) === String(actor.id) && Number(e.courseId) === cid);
        if (!exists) {
          db.enrollments.push({ id: Date.now(), userId: actor.id, courseId: cid, enrolledAt: new Date().toISOString() });
          if (course) course.enrollCount = (course.enrollCount || 0) + 1;
          mutated = true;
        }
      }

      // 6. Ghi nhận tiến độ hoàn thành bài học – chỉ cho phép chính userId đang đăng nhập
      if (body.completeLesson && body.completeLesson.courseId && body.completeLesson.lessonId) {
        const cid = parseInt(body.completeLesson.courseId, 10);
        const lid = parseInt(body.completeLesson.lessonId, 10);
        const course = (db.courses || []).find(c => Number(c.id) === cid);
        if (course && !sec.canAccessCourse(actor, course)) {
          return res.status(403).json({ ok: false, error: 'Bạn không có quyền học khóa này' });
        }
        if (!Array.isArray(db.progress)) db.progress = [];
        const pIdx = db.progress.findIndex(p => String(p.userId) === String(actor.id) && Number(p.courseId) === cid);
        if (pIdx >= 0) {
          if (!Array.isArray(db.progress[pIdx].completedLessons)) db.progress[pIdx].completedLessons = [];
          if (!db.progress[pIdx].completedLessons.includes(lid)) {
            db.progress[pIdx].completedLessons.push(lid);
          }
          db.progress[pIdx].lastActivity = new Date().toISOString();
        } else {
          db.progress.push({
            id: Date.now(),
            userId: actor.id,
            courseId: cid,
            completedLessons: [lid],
            lastActivity: new Date().toISOString()
          });
        }
        mutated = true;
      }

      if (mutated) {
        await sec.writeCloudDB(db);
      }

      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
