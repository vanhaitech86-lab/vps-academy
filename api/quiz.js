// ============================================================
// VPS Academy – Server-side Quiz & Interactive Question API
// Khắc phục: SEC-03 (không lộ đáp án, chấm điểm 100% tại server),
//            SEC-07 (kiểm tra quyền khóa & tiến độ 100% bài học),
//            FN-05 (thời gian do server cấp),
//            FN-06 (lưu lịch sử nhiều lần thi, không ghi đè điểm cao hơn)
// ============================================================

const sec = require('./_lib/security');

module.exports = async function handler(req, res) {
  sec.applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const csrf = sec.verifyCsrf(req);
  if (!csrf.ok) {
    return res.status(403).json({ ok: false, error: csrf.error });
  }

  try {
    const auth = await sec.authenticateRequest(req);
    if (!auth.ok) {
      return res.status(401).json({ ok: false, error: auth.error });
    }

    const user = auth.user;
    const db = auth.db;
    const action = (req.query && req.query.action) || '';

    // ── 1. GET /api/quiz?courseId=... (Lấy đề thi KHÔNG có đáp án + kiểm tra điều kiện) ──
    if (req.method === 'GET') {
      const courseId = parseInt(req.query && req.query.courseId, 10);
      if (!courseId || isNaN(courseId)) {
        return res.status(400).json({ ok: false, error: 'Mã khóa học không hợp lệ' });
      }

      const courses = Array.isArray(db.courses) ? db.courses : [];
      const course = courses.find(c => Number(c.id) === courseId);
      if (!course) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy khóa học' });
      }

      // SEC-07: Kiểm tra quyền truy cập khóa học tại server
      if (!sec.canAccessCourse(user, course)) {
        return res.status(403).json({ ok: false, error: 'Bạn không có quyền truy cập bài kiểm tra của khóa học này' });
      }

      // SEC-07: Kiểm tra hoàn thành 100% bài học của khóa trước khi thi (trừ Admin/CEO/TGĐ kiểm thử)
      const lessons = (Array.isArray(db.lessons) ? db.lessons : []).filter(l => Number(l.courseId) === courseId);
      const progressRec = (Array.isArray(db.progress) ? db.progress : [])
        .find(p => String(p.userId) === String(user.id) && Number(p.courseId) === courseId);
      const completedIds = (progressRec && Array.isArray(progressRec.completedLessons)) ? progressRec.completedLessons : [];
      const completedCount = lessons.filter(l => completedIds.includes(l.id)).length;

      if (!sec.hasFullAccess(user) && lessons.length > 0 && completedCount < lessons.length) {
        return res.status(403).json({
          ok: false,
          code: 'LESSONS_INCOMPLETE',
          completedCount,
          totalLessons: lessons.length,
          error: `Bạn cần hoàn thành đủ ${lessons.length}/${lessons.length} bài học trước khi làm bài kiểm tra (hiện đạt ${completedCount}/${lessons.length} bài).`
        });
      }

      const quizzes = Array.isArray(db.quizzes) ? db.quizzes : [];
      const quiz = quizzes.find(q => Number(q.courseId) === courseId);
      if (!quiz) {
        return res.status(404).json({ ok: false, error: 'Khóa học này chưa có bài kiểm tra' });
      }

      // Cấp attemptToken ký bởi server chứa thời điểm bắt đầu (chống F5 reset đồng hồ)
      const startedAt = Date.now();
      const attemptToken = sec.signToken({
        type: 'quiz_attempt',
        uid: String(user.id),
        courseId,
        quizId: quiz.id,
        startedAt,
        exp: startedAt + ((quiz.timeLimit || 15) + 10) * 60 * 1000
      });

      const existingResult = (Array.isArray(db.results) ? db.results : [])
        .find(r => String(r.userId) === String(user.id) && Number(r.courseId) === courseId) || null;

      return res.status(200).json({
        ok: true,
        quiz: {
          id: quiz.id,
          courseId: quiz.courseId,
          title: quiz.title,
          timeLimit: quiz.timeLimit || 15,
          passingScore: quiz.passingScore || 70,
          // SEC-03: Tuyệt đối KHÔNG trả về trường `correct`
          questions: (quiz.questions || []).map(({ correct, ...rest }) => rest)
        },
        attemptToken,
        startedAt,
        existingResult
      });
    }

    // ── 2. POST /api/quiz?action=submit (Chấm điểm 100% tại Server & lưu lịch sử) ──
    if (req.method === 'POST' && action === 'submit') {
      const body = sec.parseBody(req);
      const courseId = parseInt(body.courseId, 10);
      const userAnswers = Array.isArray(body.answers) ? body.answers : [];
      const attemptToken = body.attemptToken || '';

      if (!courseId || isNaN(courseId)) {
        return res.status(400).json({ ok: false, error: 'Mã khóa học không hợp lệ' });
      }

      const courses = Array.isArray(db.courses) ? db.courses : [];
      const course = courses.find(c => Number(c.id) === courseId);
      if (!course || !sec.canAccessCourse(user, course)) {
        return res.status(403).json({ ok: false, error: 'Không có quyền nộp bài cho khóa học này' });
      }

      // Kiểm tra lại tiến độ bài học tại server
      const lessons = (Array.isArray(db.lessons) ? db.lessons : []).filter(l => Number(l.courseId) === courseId);
      const progressRec = (Array.isArray(db.progress) ? db.progress : [])
        .find(p => String(p.userId) === String(user.id) && Number(p.courseId) === courseId);
      const completedIds = (progressRec && Array.isArray(progressRec.completedLessons)) ? progressRec.completedLessons : [];
      if (!sec.hasFullAccess(user) && lessons.length > 0 && lessons.filter(l => completedIds.includes(l.id)).length < lessons.length) {
        return res.status(403).json({ ok: false, error: 'Chưa hoàn thành đủ bài học bắt buộc' });
      }

      const quiz = (Array.isArray(db.quizzes) ? db.quizzes : []).find(q => Number(q.courseId) === courseId);
      if (!quiz || !Array.isArray(quiz.questions) || !quiz.questions.length) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy đề thi' });
      }

      // Xác thực thời gian làm bài từ attemptToken do server cấp
      let timeTaken = 0;
      const verifiedAttempt = sec.verifyToken(attemptToken);
      if (verifiedAttempt && verifiedAttempt.type === 'quiz_attempt' && verifiedAttempt.uid === String(user.id) && Number(verifiedAttempt.courseId) === courseId) {
        timeTaken = Math.max(1, Math.floor((Date.now() - verifiedAttempt.startedAt) / 1000));
      } else {
        timeTaken = Math.max(1, Math.min((quiz.timeLimit || 15) * 60, parseInt(body.timeTaken, 10) || 60));
      }

      // Chấm điểm 100% phía server
      let correctCount = 0;
      const reviewDetails = quiz.questions.map((q, i) => {
        const chosen = (userAnswers[i] !== null && userAnswers[i] !== undefined) ? Number(userAnswers[i]) : null;
        const isCorrect = chosen === Number(q.correct);
        if (isCorrect) correctCount++;
        return {
          questionId: q.id || (i + 1),
          text: q.text,
          chosen,
          isCorrect
        };
      });

      const totalQuestions = quiz.questions.length;
      const score = Math.round((correctCount / totalQuestions) * 100);
      const passed = score >= (quiz.passingScore || 70);
      const submittedAt = new Date().toISOString();

      const attemptRecord = {
        attemptId: Date.now(),
        score,
        correctCount,
        totalQuestions,
        timeTaken,
        passed,
        submittedAt
      };

      // FN-06: Lưu đầy đủ lịch sử các lần thi, không ghi đè mất điểm cao hơn
      if (!Array.isArray(db.results)) db.results = [];
      const existingIdx = db.results.findIndex(r => String(r.userId) === String(user.id) && Number(r.courseId) === courseId);

      let savedResult;
      if (existingIdx >= 0) {
        const prev = db.results[existingIdx];
        const prevAttempts = Array.isArray(prev.attempts)
          ? prev.attempts
          : [{
              attemptId: prev.id || Date.now() - 1000,
              score: prev.score,
              correctCount: prev.correctCount,
              totalQuestions: prev.totalQuestions,
              timeTaken: prev.timeTaken || 0,
              passed: !!prev.passed,
              submittedAt: prev.submittedAt || submittedAt
            }];
        const attempts = [...prevAttempts, attemptRecord];
        const bestAttempt = attempts.reduce((best, cur) => (cur.score >= best.score ? cur : best), attempts[0]);

        savedResult = {
          ...prev,
          quizId: quiz.id,
          score: bestAttempt.score,
          bestScore: bestAttempt.score,
          latestScore: score,
          correctCount: bestAttempt.correctCount,
          totalQuestions,
          timeTaken: bestAttempt.timeTaken,
          passed: attempts.some(a => a.passed),
          attemptCount: attempts.length,
          attempts,
          submittedAt
        };
        db.results[existingIdx] = savedResult;
      } else {
        savedResult = {
          id: Date.now(),
          userId: user.id,
          courseId,
          quizId: quiz.id,
          score,
          bestScore: score,
          latestScore: score,
          correctCount,
          totalQuestions,
          timeTaken,
          passed,
          attemptCount: 1,
          attempts: [attemptRecord],
          submittedAt
        };
        db.results.push(savedResult);
      }

      sec.appendAuditLog(db, user, 'QUIZ_SUBMIT', `Khóa ${courseId}: ${score}% (${correctCount}/${totalQuestions}) - ${passed ? 'ĐẠT' : 'CHƯA ĐẠT'}`);
      await sec.writeCloudDB(db);

      return res.status(200).json({
        ok: true,
        attempt: attemptRecord,
        result: savedResult,
        reviewDetails
      });
    }

    // ── 3. POST /api/quiz?action=check-iq (Chấm câu hỏi tương tác giữa video tại Server) ──
    if (req.method === 'POST' && action === 'check-iq') {
      const body = sec.parseBody(req);
      const lessonId = parseInt(body.lessonId, 10);
      const qId = body.questionId;
      const selected = Number(body.selected);

      const lesson = (Array.isArray(db.lessons) ? db.lessons : []).find(l => Number(l.id) === lessonId);
      if (!lesson) return res.status(404).json({ ok: false, error: 'Không tìm thấy bài học' });

      const iq = (lesson.interactiveQs || []).find(q => String(q.id) === String(qId));
      if (!iq) return res.status(404).json({ ok: false, error: 'Không tìm thấy câu hỏi tương tác' });

      const isCorrect = selected === Number(iq.correct);
      return res.status(200).json({
        ok: true,
        isCorrect
      });
    }

    return res.status(400).json({ ok: false, error: 'Yêu cầu không hợp lệ' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
