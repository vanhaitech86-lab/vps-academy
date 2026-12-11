// ============================================================
// VPS Academy – Server/Edge Access Gate (Vercel Routing Middleware)
// Chặn 100% truy cập trái phép vào mọi trang bên trong trước khi
// gửi bất kỳ byte HTML nào về trình duyệt (kể cả khi tắt JS / dùng curl).
// ============================================================

import crypto from 'node:crypto';
import { next } from '@vercel/functions';

const COOKIE_NAME = 'vps_auth_token';
const ADMIN_ROLES = new Set(['admin', 'ceo', 'general_director', 'unit_director']);

function getSessionSecret() {
  if (process.env.VPS_SESSION_SECRET && process.env.VPS_SESSION_SECRET.length >= 32) {
    return process.env.VPS_SESSION_SECRET;
  }
  const base = `${process.env.VPS_GH_TOKEN || ''}:${process.env.VPS_GIST_ID || ''}`;
  return crypto.createHmac('sha256', 'VPS_ACADEMY_MAX_HARDENED_V4').update(base).digest('hex');
}

function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

function verifySessionCookie(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const data = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!data || data.type !== 'session' || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export default function proxy(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const token = parseCookie(request.headers.get('cookie') || '', COOKIE_NAME);
  const session = verifySessionCookie(token);

  const isProtectedScript = pathname === '/js/admin.js' || pathname === '/js/lesson-player.js';
  const isAdminResource = pathname === '/admin.html' || pathname === '/js/admin.js';

  // 1. Chưa đăng nhập hoặc cookie không hợp lệ → CHẶN NGAY TẠI SERVER
  if (!session) {
    if (isProtectedScript) {
      return new Response('Unauthorized', {
        status: 401,
        headers: { 'Cache-Control': 'no-store, private' }
      });
    }
    const authUrl = new URL('/auth.html', url.origin);
    if (pathname !== '/' && pathname !== '/index.html') {
      authUrl.searchParams.set('redirect', pathname + url.search);
    }
    authUrl.searchParams.set('locked', '1');
    return new Response(null, {
      status: 302,
      headers: {
        Location: authUrl.toString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate, private'
      }
    });
  }

  // 2. Đã đăng nhập nhưng không có quyền Quản trị mà truy cập admin.html / js/admin.js
  if (isAdminResource && !ADMIN_ROLES.has(session.role)) {
    if (isProtectedScript) {
      return new Response('Forbidden', {
        status: 403,
        headers: { 'Cache-Control': 'no-store, private' }
      });
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: new URL('/index.html', url.origin).toString(),
        'Cache-Control': 'no-store, private'
      }
    });
  }

  // 3. Hợp lệ → Cho phép tiếp tục (Client tiếp tục xác thực live Single Session với /api/auth?action=me)
  return next();
}
