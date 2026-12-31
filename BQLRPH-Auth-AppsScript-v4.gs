/**
 * BQLRPH Xuân Lộc — Auth + Sheet sources + Thông báo + Activity Log (v4)
 * Deploy: Web app · Execute as: Me · Who has access: Anyone
 * Dán URL /exec vào CONFIG.SCRIPT_URL (menu.html, admin.html)
 *
 * Tabs:
 *   Users       — email|name|pass|status|role|perms|created|approvedAt
 *   ThongBao    — Loại|Tiêu đề|Nội dung|Ngày đăng|Hết hạn|Link file|Ảnh|Người đăng|Ghim|Hiện
 *   ActivityLog — time|email|name|action|module|detail|ip|ua
 *
 * Script Properties: PRESENCE, SHEET_SOURCES, SESSIONS, LOGIN_ATTEMPTS
 *
 * TƯƠNG THÍCH NGƯỢC:
 * - Hash cũ (SHA-256 không salt) vẫn login được.
 * - Client cũ gửi adminPass / _pass vẫn được chấp nhận.
 * - Token phiên mới được trả về khi login; client mới ưu tiên dùng token.
 * - Rate-limit chỉ áp dụng khi login thất bại.
 *
 * LƯU Ý BẢO MẬT:
 * - KHÔNG hard-code mật khẩu admin trong repo công khai.
 * - Sau khi deploy, admin nên đổi mật khẩu ngay.
 */

var SHEET_NAME = 'Users';
var THONGBAO_SHEET = 'ThongBao';
var LOG_SHEET = 'ActivityLog';
var FORGOT_SHEET = 'PasswordRequests';
var CHAT_SHEET = 'UserAdminMessages';
var USER_NOTICE_SHEET = 'UserNotifications';
var ADMIN_EMAIL = 'admin@bqlrph.local';
// Chỉ dùng khi tạo admin lần đầu (sheet trống). Đổi ngay sau deploy.
var ADMIN_PASS_BOOTSTRAP = 'Admin@2026';
var ONLINE_MINUTES = 5;
var RECENT_MINUTES = 60;
var SESSION_TTL_HOURS = 72;
var MAX_LOGIN_ATTEMPTS = 5;
var LOCK_MINUTES = 15;
var VERSION = 10;

/* ===================== Entry ===================== */

function doGet() {
  return jsonOut({ ok: true, service: 'BQLRPH-Auth', version: VERSION });
}

function doPost(e) {
  try {
    var data = {};
    if (e.postData && e.postData.contents) {
      data = JSON.parse(e.postData.contents);
    }
    var action = String(data.action || '').toLowerCase();
    ensureSheet_();

    if (action === 'register') return jsonOut(startRegistration_(data));
    if (action === 'verifyregister') return jsonOut(verifyRegistration_(data));
    if (action === 'sendemailotp') return jsonOut(sendEmailOtp_(data));
    if (action === 'sendverificationreminders') return jsonOut(sendVerificationReminders_(data));
    if (action === 'verifyemailotp') return jsonOut(verifyEmailOtp_(data));
    if (action === 'login') return jsonOut(login_(data));
    if (action === 'list') return jsonOut(list_(data));
    if (action === 'approve') return jsonOut(approve_(data));
    if (action === 'reject') return jsonOut(reject_(data));
    if (action === 'disable') return jsonOut(disable_(data));
    if (action === 'enable') return jsonOut(enable_(data));
    if (action === 'bulksetperms') return jsonOut(bulkSetPerms_(data));
    if (action === 'setperms') return jsonOut(setPerms_(data));
    if (action === 'changepass') return jsonOut(changePass_(data));
    if (action === 'requestforgotpass') return jsonOut(requestForgotPass_(data));
    if (action === 'listforgotrequests') return jsonOut(listForgotRequests_(data));
    if (action === 'resolveforgotrequest') return jsonOut(resolveForgotRequest_(data));
    if (action === 'chatsend') return jsonOut(chatSend_(data));
    if (action === 'chatlist') return jsonOut(chatList_(data));
    if (action === 'resetpass') return jsonOut(resetPass_(data));
    if (action === 'usernotifications') return jsonOut(listUserNotifications_(data));
    if (action === 'notice_read_state') return jsonOut(noticeReadState_(data));
    if (action === 'notice_mark_read') return jsonOut(noticeMarkRead_(data));
    if (action === 'heartbeat') return jsonOut(heartbeat_(data));
    if (action === 'listonline') return jsonOut(listOnline_(data));
    if (action === 'getsheets') return jsonOut(getSheets_(data));
    if (action === 'setsheets') return jsonOut(setSheets_(data));
    if (action === 'addthongbao') return jsonOut(addThongBao_(data));
    if (action === 'listthongbao') return jsonOut(listThongBao_(data));
    if (action === 'hidethongbao') return jsonOut(hideThongBao_(data));
    // v4
    if (action === 'log') return jsonOut(logActivity_(data));
    if (action === 'listlog') return jsonOut(listLog_(data));
    if (action === 'logout') return jsonOut(logout_(data));
    if (action === 'validatesession') return jsonOut(validateSession_(data));
    if (action === 'pcccr_get') return jsonOut(pcccrGet_(data));
    if (action === 'pcccr_get_progress') return jsonOut(pcccrGetProgress_(data));
    if (action === 'pcccr_save_cap') return jsonOut(pcccrSaveCap_(data));

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}


/* ===================== Email template ===================== */
function emailEscape_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
  });
}
function emailBrandedHtml_(heading, contentHtml, preheader) {
  var safeHeading = emailEscape_(heading || 'Thông báo hệ thống');
  var safePreheader = emailEscape_(preheader || heading || 'Thông báo từ hệ thống lâm nghiệp trực tuyến');
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#f2f5f1;font-family:Arial,Helvetica,sans-serif;color:#26332b;">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">'+safePreheader+'</div>' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f2f5f1;padding:28px 12px;"><tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e9e1;border-radius:12px;overflow:hidden;">' +
    '<tr><td style="background:#1f5138;padding:24px 30px;text-align:center;">' +
    '<div style="font-size:19px;line-height:1.35;font-weight:700;letter-spacing:.3px;color:#ffffff;">HỆ THỐNG LÂM NGHIỆP TRỰC TUYẾN</div>' +
    '<div style="font-size:13px;line-height:1.5;margin-top:7px;color:#e1eee5;">BAN QUẢN LÝ RỪNG PHÒNG HỘ XUÂN LỘC</div>' +
    '</td></tr><tr><td style="padding:30px 32px 24px;">' +
    '<h1 style="font-size:20px;line-height:1.4;color:#244b35;margin:0 0 20px;">'+safeHeading+'</h1>' +
    '<div style="font-size:15px;line-height:1.75;color:#37443b;">'+contentHtml+'</div>' +
    '<div style="border-top:1px solid #e8eee8;margin-top:26px;padding-top:16px;font-size:12px;line-height:1.6;color:#778279;">Email được gửi tự động từ Hệ thống Lâm nghiệp trực tuyến. Vui lòng không trả lời trực tiếp email này.</div>' +
    '</td></tr><tr><td style="background:#f7f9f6;padding:16px 24px;text-align:center;font-size:12px;line-height:1.6;color:#68756b;">Ban Quản lý rừng phòng hộ Xuân Lộc</td></tr>' +
    '</table></td></tr></table></body></html>';
}
function sendBrandedEmail_(options) {
  var plain = String(options.body || '');
  MailApp.sendEmail({
    to: options.to,
    subject: options.subject,
    body: plain,
    htmlBody: emailBrandedHtml_(options.heading, options.contentHtml, options.preheader),
    name: 'Hệ thống Lâm nghiệp trực tuyến'
  });
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sh_() {
  return ss_().getSheetByName(SHEET_NAME);
}

/* ===================== Hash (tương thích ngược) ===================== */

/** Hash cũ: SHA-256(plain) — vẫn chấp nhận để không khóa user hiện tại */
function hashLegacy_(s) {
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(s),
    Utilities.Charset.UTF_8
  );
  return raw.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/** Hash mới: SHA-256(salt + plain), format "s1$<salt>$<hex>" */
function hashNew_(plain, salt) {
  salt = salt || Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + String(plain),
    Utilities.Charset.UTF_8
  );
  var hex = raw.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
  return 's1$' + salt + '$' + hex;
}

function verifyPass_(stored, plain) {
  stored = String(stored || '');
  plain = String(plain || '');
  if (stored.indexOf('s1$') === 0) {
    var parts = stored.split('$');
    if (parts.length !== 3) return false;
    var salt = parts[1];
    return hashNew_(plain, salt) === stored;
  }
  // Legacy
  return hashLegacy_(plain) === stored;
}

function hashForStore_(plain) {
  return hashNew_(plain);
}

/* ===================== Sheet Users ===================== */

function ensureSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['email', 'name', 'pass', 'status', 'role', 'perms', 'created', 'approvedAt']);
    sh.setFrozenRows(1);
  }
  var admin = findUser_(ADMIN_EMAIL);
  if (!admin) {
    sh.appendRow([
      ADMIN_EMAIL,
      'Quản trị viên',
      hashForStore_(ADMIN_PASS_BOOTSTRAP),
      'approved',
      'admin',
      'qlbvr,lamba,nhao,mocgioi,trongrung,tasks,tonghop,pdf,thongbao',
      new Date().toISOString(),
      new Date().toISOString()
    ]);
  }
  var headers = sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(function(x){return String(x||'').toLowerCase().trim();});
  if (headers.indexOf('emailverified') < 0) { sh.getRange(1,sh.getLastColumn()+1).setValue('emailVerified'); headers.push('emailverified'); }
  ['lockReason','lockedAt','lockedBy'].forEach(function(h){ if(headers.indexOf(h.toLowerCase())<0){ sh.getRange(1,sh.getLastColumn()+1).setValue(h); headers.push(h.toLowerCase()); } });
  ensureLogSheet_();
}

function colMap_(header) {
  var m = {};
  header.forEach(function (h, i) {
    m[String(h || '').toLowerCase().trim()] = i;
  });
  return m;
}

function readUsers_() {
  var sh = sh_();
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var map = colMap_(values[0]);
  var users = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var email = String(row[map.email] || '').trim().toLowerCase();
    if (!email) continue;
    users.push({
      row: r + 1,
      email: email,
      name: String(row[map.name] || ''),
      pass: String(row[map.pass] || ''),
      status: String(row[map.status] || '').toLowerCase(),
      role: String(row[map.role] || 'user').toLowerCase(),
      perms: String(row[map.perms] || ''),
      created: String(row[map.created] || ''),
      approvedAt: String(row[map.approvedat] || ''),
      emailVerified: String(row[map.emailverified] || '').toLowerCase()==='true' || String(row[map.emailverified] || '')==='1',
      lockReason: map.lockreason==null?'':String(row[map.lockreason]||''),
      lockedAt: map.lockedat==null?'':String(row[map.lockedat]||''),
      lockedBy: map.lockedby==null?'':String(row[map.lockedby]||'')
    });
  }
  return users;
}

function findUser_(email) {
  email = String(email || '').trim().toLowerCase();
  var users = readUsers_();
  for (var i = 0; i < users.length; i++) {
    if (users[i].email === email) return users[i];
  }
  return null;
}

function updateUserRow_(u, fields) {
  var sh = sh_();
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var map = colMap_(header);
  Object.keys(fields).forEach(function (k) {
    var col = map[k.toLowerCase()];
    if (col == null) return;
    sh.getRange(u.row, col + 1).setValue(fields[k]);
  });
}

function parsePerms_(v) {
  var arr = Array.isArray(v) ? v : String(v || '').split(/[,;|]/);
  arr = arr.map(function (s) { return String(s).trim().toLowerCase(); }).filter(Boolean);
  if (arr.indexOf('pdf') < 0) arr.push('pdf');
  return arr;
}

/* ===================== Session token ===================== */

function sessionsMap_() {
  var props = PropertiesService.getScriptProperties();
  try {
    return JSON.parse(props.getProperty('SESSIONS') || '{}') || {};
  } catch (e) {
    return {};
  }
}

function saveSessionsMap_(map) {
  PropertiesService.getScriptProperties().setProperty('SESSIONS', JSON.stringify(map));
}

function createSession_(email, name, role) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  var map = sessionsMap_();
  // Dọn session hết hạn
  var now = Date.now();
  Object.keys(map).forEach(function (k) {
    if (!map[k].exp || map[k].exp < now) delete map[k];
  });
  map[token] = {
    email: email,
    name: name || '',
    role: role || 'user',
    exp: now + SESSION_TTL_HOURS * 3600 * 1000
  };
  saveSessionsMap_(map);
  return token;
}

function getSession_(token) {
  token = String(token || '');
  if (!token) return null;
  var map = sessionsMap_();
  var s = map[token];
  if (!s) return null;
  if (!s.exp || s.exp < Date.now()) {
    delete map[token];
    saveSessionsMap_(map);
    return null;
  }
  return s;
}

function revokeSession_(token) {
  token = String(token || '');
  if (!token) return;
  var map = sessionsMap_();
  if (map[token]) {
    delete map[token];
    saveSessionsMap_(map);
  }
}

function logout_(data) {
  revokeSession_(data.token);
  return { ok: true };
}

function validateSession_(data) {
  var s = getSession_(data.token);
  if (!s) return { ok: false, error: 'Phiên hết hạn hoặc không hợp lệ' };
  var u = findUser_(s.email);
  if (!u || u.status !== 'approved') return { ok: false, error: 'Tài khoản không hợp lệ' };
  if (u.role !== 'admin' && !u.emailVerified) return {ok:false,error:'Email chưa được xác minh'};
  return {
    ok: true,
    user: {
      email: u.email,
      name: u.name,
      role: u.role,
      perms: u.perms,
      status: u.status,
      emailVerified: u.role === 'admin' || u.emailVerified
    }
  };
}

/* ===================== Rate limit login ===================== */

function attemptsMap_() {
  var props = PropertiesService.getScriptProperties();
  try {
    return JSON.parse(props.getProperty('LOGIN_ATTEMPTS') || '{}') || {};
  } catch (e) {
    return {};
  }
}

function saveAttemptsMap_(map) {
  PropertiesService.getScriptProperties().setProperty('LOGIN_ATTEMPTS', JSON.stringify(map));
}

function checkLoginAllowed_(email) {
  var map = attemptsMap_();
  var rec = map[email];
  if (!rec) return true;
  var now = Date.now();
  if (rec.lockUntil && rec.lockUntil > now) {
    var mins = Math.ceil((rec.lockUntil - now) / 60000);
    throw new Error('Quá nhiều lần thử. Thử lại sau ' + mins + ' phút.');
  }
  // Reset nếu đã qua cửa sổ
  if (rec.windowStart && now - rec.windowStart > LOCK_MINUTES * 60000) {
    delete map[email];
    saveAttemptsMap_(map);
  }
  return true;
}

function recordLoginFail_(email) {
  var map = attemptsMap_();
  var now = Date.now();
  var rec = map[email] || { count: 0, windowStart: now };
  if (now - rec.windowStart > LOCK_MINUTES * 60000) {
    rec = { count: 0, windowStart: now };
  }
  rec.count++;
  if (rec.count >= MAX_LOGIN_ATTEMPTS) {
    rec.lockUntil = now + LOCK_MINUTES * 60000;
  }
  map[email] = rec;
  saveAttemptsMap_(map);
}

function clearLoginAttempts_(email) {
  var map = attemptsMap_();
  if (map[email]) {
    delete map[email];
    saveAttemptsMap_(map);
  }
}

/* ===================== Auth helpers ===================== */

/**
 * Xác thực admin: ưu tiên token, fallback mật khẩu (tương thích client cũ).
 */
function requireAdmin_(data) {
  // 1) Token
  var token = String(data.token || data.sessionToken || '');
  if (token) {
    var s = getSession_(token);
    if (s && s.role === 'admin') {
      var u = findUser_(s.email);
      if (u && u.role === 'admin' && u.status === 'approved') return u;
    }
  }
  // 2) Legacy: email + pass
  var email = String(data.adminEmail || data.email || '').trim().toLowerCase();
  var pass = String(data.adminPass || data.pass || '');
  var admin = findUser_(email);
  if (!admin || admin.role !== 'admin' || admin.status !== 'approved') {
    throw new Error('Không có quyền admin');
  }
  if (!verifyPass_(admin.pass, pass)) {
    throw new Error('Xác thực admin thất bại');
  }
  return admin;
}

/**
 * User đã login (bất kỳ role): token hoặc email+pass.
 */
function requireUser_(data) {
  var token = String(data.token || data.sessionToken || '');
  if (token) {
    var s = getSession_(token);
    if (s) {
      var u = findUser_(s.email);
      if (u && u.status === 'approved' && (u.role === 'admin' || u.emailVerified)) return u;
    }
  }
  var email = String(data.email || data.adminEmail || '').trim().toLowerCase();
  var pass = String(data.pass || data._pass || data.adminPass || '');
  if (email && pass) {
    var u2 = findUser_(email);
    if (u2 && u2.status === 'approved' && (u2.role === 'admin' || u2.emailVerified) && verifyPass_(u2.pass, pass)) return u2;
  }
  throw new Error('Cần đăng nhập');
}

/* ===================== Actions ===================== */

/* Đăng ký chỉ tạo tài khoản chờ Admin duyệt; xác minh email thực hiện sau khi được duyệt. */
function startRegistration_(data){
  var name=String(data.name||'').trim(),email=String(data.email||'').trim().toLowerCase(),pass=String(data.pass||'');
  if(name.length<2)throw new Error('Nhập họ tên hợp lệ');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Email không hợp lệ');
  if(pass.length<6)throw new Error('Mật khẩu tối thiểu 6 ký tự');
  if(findUser_(email))throw new Error('Email đã được đăng ký');
  sh_().appendRow([email,name,hashForStore_(pass),'pending','user','pdf',new Date().toISOString(),'','FALSE']);
  return {ok:true,message:'Đã gửi yêu cầu đăng ký. Vui lòng chờ Admin duyệt.'};
}
function verifyRegistration_(data){throw new Error('Xác minh email chỉ thực hiện sau khi tài khoản được Admin duyệt.');}

/* OTP xác minh email sau khi duyệt tài khoản */
var EMAIL_OTP_SHEET='EmailVerificationOTP';
function ensureEmailOtpSheet_(){
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = ss_();
    var sh = ss.getSheetByName(EMAIL_OTP_SHEET);

    // Kiểm tra lại dưới khóa để tránh hai yêu cầu đồng thời cùng tạo một trang tính.
    if (!sh) {
      try {
        sh = ss.insertSheet(EMAIL_OTP_SHEET);
      } catch (e) {
        // Nếu một tiến trình khác vừa tạo xong, lấy lại trang tính thay vì báo trùng tên.
        sh = ss.getSheetByName(EMAIL_OTP_SHEET);
        if (!sh) throw e;
      }
    }

    var headers = ['email','otpHash','createdAt','expiresAt','attempts','lastSentAt'];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    }
    return sh;
  } finally {
    lock.releaseLock();
  }
}
function sendVerificationReminderEmail_(u){
  if(!u||u.status!=='approved')throw new Error('Tài khoản chưa được Admin duyệt.');
  if(u.role==='admin'||u.emailVerified)return {ok:true,verified:true};
  sendBrandedEmail_({
    to:u.email,
    subject:'[BQLRPH Xuân Lộc] Nhắc hoàn tất xác thực tài khoản',
    heading:'Vui lòng hoàn tất xác thực tài khoản',
    preheader:'Tài khoản của bạn chưa hoàn tất xác thực địa chỉ email',
    body:'Xin chào '+u.name+',\n\nBan Quản trị hệ thống BQLRPH Xuân Lộc ghi nhận tài khoản của bạn đã được duyệt nhưng chưa hoàn tất xác thực địa chỉ email.\n\nĐề nghị bạn đăng nhập hệ thống, thực hiện chức năng xác thực email và nhập mã xác minh được gửi đến hộp thư của bạn để hoàn tất quá trình xác thực.\n\nThư này chỉ nhằm nhắc nhở; mã xác minh sẽ được gửi khi bạn chủ động thực hiện xác thực trên hệ thống. Nếu bạn đã xác thực trước khi nhận được thư này, vui lòng bỏ qua thông báo.\n\nTrân trọng,\nBan Quản trị hệ thống BQLRPH Xuân Lộc.',
    contentHtml:'<p>Xin chào '+emailEscape_(u.name)+',</p><p>Ban Quản trị hệ thống BQLRPH Xuân Lộc ghi nhận tài khoản của bạn đã được duyệt nhưng <strong>chưa hoàn tất xác thực địa chỉ email</strong>.</p><p>Đề nghị bạn đăng nhập hệ thống, thực hiện chức năng xác thực email và nhập mã xác minh được gửi đến hộp thư của bạn để hoàn tất quá trình xác thực.</p><p>Thư này chỉ nhằm nhắc nhở; <strong>mã xác minh sẽ được gửi khi bạn chủ động thực hiện xác thực trên hệ thống</strong>. Nếu bạn đã xác thực trước khi nhận được thư này, vui lòng bỏ qua thông báo.</p><p>Trân trọng,<br>Ban Quản trị hệ thống BQLRPH Xuân Lộc.</p>'
  });
  return {ok:true,message:'Đã gửi thư nhắc hoàn tất xác thực.'};
}
function sendEmailOtp_(data){
  var token=String(data.token||data.sessionToken||''),sess=getSession_(token);
  if(!sess)throw new Error('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.');
  var u=findUser_(sess.email);
  if(!u||u.status!=='approved')throw new Error('Tài khoản chưa được Admin duyệt.');
  if(u.role==='admin'||u.emailVerified)return {ok:true,verified:true};
  var sh=ensureEmailOtpSheet_(),last=sh.getLastRow(),row=0,now=Date.now(),vals=last>1?sh.getRange(2,1,last-1,6).getValues():[];
  for(var i=0;i<vals.length;i++)if(String(vals[i][0]||'').toLowerCase()===u.email){row=i+2;break;}
  if(row){var old=sh.getRange(row,1,1,6).getValues()[0],sent=new Date(old[5]).getTime();if(isFinite(sent)&&now-sent<60000)throw new Error('Mã xác minh đã được gửi. Vui lòng kiểm tra hộp thư hoặc chờ 60 giây để gửi lại.');}
  var otp=('000000'+Math.floor(Math.random()*1000000)).slice(-6),created=new Date(now);
  var rec=[u.email,hashLegacy_(otp),created.toISOString(),new Date(now+5*60000).toISOString(),0,created.toISOString()];
  if(row)sh.getRange(row,1,1,6).setValues([rec]);else sh.appendRow(rec);
  try{sendBrandedEmail_({to:u.email,subject:'[BQLRPH Xuân Lộc] Mã xác minh email tài khoản',heading:'Xác minh địa chỉ email',preheader:'Mã xác minh email có hiệu lực trong 5 phút',body:'Xin chào '+u.name+',\n\nMã xác minh email của bạn là: '+otp+'\nMã có hiệu lực trong 5 phút, chỉ sử dụng một lần. Sau khi xác minh, bạn mới được sử dụng các module chuyên môn.\n\nNếu bạn không thực hiện thao tác này, vui lòng liên hệ Admin.',contentHtml:'<p style="margin:0 0 16px;">Xin chào '+emailEscape_(u.name)+',</p><p style="margin:0 0 12px;">Mã xác minh email của bạn:</p><div style="margin:18px 0;padding:18px;text-align:center;background:#f0f6f1;border:1px dashed #8aa995;border-radius:8px;font-size:32px;line-height:1.2;font-weight:700;letter-spacing:8px;color:#1f5138;">'+otp+'</div><p style="margin:0 0 10px;">Mã có hiệu lực trong <strong>5 phút</strong> và chỉ sử dụng một lần.</p><p style="margin:0;">Sau khi xác minh, bạn mới được sử dụng các module chuyên môn. Nếu bạn không thực hiện thao tác này, vui lòng liên hệ Admin.</p>'});}
  catch(e){if(row)sh.deleteRow(row);else sh.deleteRow(sh.getLastRow());throw new Error('Không gửi được OTP. Vui lòng thử lại sau hoặc liên hệ Admin.');}
  return {ok:true,message:'Đã gửi OTP đến email đã đăng ký.'};
}
function sendVerificationReminders_(data){
  var admin=requireAdmin_(data),emails=Array.isArray(data.emails)?data.emails:[data.email],unique=[];
  emails.forEach(function(v){var e=String(v||'').trim().toLowerCase();if(e&&unique.indexOf(e)<0)unique.push(e);});
  if(!unique.length)throw new Error('Chọn ít nhất một tài khoản.');
  if(unique.length>50)throw new Error('Mỗi lần chỉ gửi tối đa 50 tài khoản.');
  var result={ok:true,requested:unique.length,sent:[],skipped:[],failed:[]};
  unique.forEach(function(email){
    var u=findUser_(email);
    if(!u){result.skipped.push({email:email,reason:'Không tìm thấy tài khoản'});return;}
    if(u.status!=='approved'||u.role==='admin'){result.skipped.push({email:email,reason:'Không thuộc nhóm tài khoản đã duyệt cần xác thực'});return;}
    if(u.emailVerified){result.skipped.push({email:email,reason:'Email đã xác thực'});return;}
    try{sendVerificationReminderEmail_(u);result.sent.push(email);}
    catch(err){result.failed.push({email:email,reason:String(err.message||err)});}
  });
  try{logAdminAction_(admin,data,'Gửi thư nhắc xác thực email','Đã gửi '+result.sent.length+'/'+unique.length+' thư; bỏ qua '+result.skipped.length+', lỗi '+result.failed.length+'.');}catch(e){}
  return result;
}
function verifyEmailOtp_(data){
  var token=String(data.token||data.sessionToken||''),sess=getSession_(token),otp=String(data.otp||'').trim();
  if(!sess)throw new Error('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.');
  if(!/^\d{6}$/.test(otp))throw new Error('Mã OTP phải gồm 6 chữ số.');
  var u=findUser_(sess.email);if(!u||u.status!=='approved')throw new Error('Tài khoản chưa được duyệt.');
  if(u.role==='admin'||u.emailVerified)return {ok:true,verified:true};
  var sh=ensureEmailOtpSheet_(),last=sh.getLastRow(),row=0,vals=last>1?sh.getRange(2,1,last-1,6).getValues():[];
  for(var i=0;i<vals.length;i++)if(String(vals[i][0]||'').toLowerCase()===u.email){row=i+2;break;}
  if(!row)throw new Error('Chưa có mã OTP. Vui lòng yêu cầu gửi mã xác minh.');
  var r=sh.getRange(row,1,1,6).getValues()[0],exp=new Date(r[3]).getTime(),attempts=Number(r[4])||0;
  if(!isFinite(exp)||Date.now()>exp){sh.deleteRow(row);throw new Error('Mã OTP đã hết hạn. Vui lòng gửi mã mới.');}
  if(attempts>=5){sh.deleteRow(row);throw new Error('Đã nhập sai quá 5 lần. Vui lòng gửi mã mới.');}
  if(hashLegacy_(otp)!==String(r[1]||'')){sh.getRange(row,5).setValue(attempts+1);throw new Error('Mã OTP không chính xác. Còn '+(4-attempts)+' lần thử.');}
  updateUserRow_(u,{emailverified:'TRUE'});sh.deleteRow(row);
  try{appendLog_({email:u.email,name:u.name,action:'Xác minh email thành công',module:'auth',detail:'Xác minh email lần đầu'});}catch(e){}
  return {ok:true,verified:true};
}

function login_(data) {
  var email = String(data.email || '').trim().toLowerCase();
  var pass = String(data.pass || '');
  checkLoginAllowed_(email);

  var u = findUser_(email);
  if (!u || !verifyPass_(u.pass, pass)) {
    recordLoginFail_(email);
    throw new Error('Email hoặc mật khẩu không đúng');
  }
  if (u.status === 'pending') throw new Error('Tài khoản đang chờ admin duyệt');
  if (u.status === 'rejected') throw new Error('Tài khoản đã bị từ chối.' + latestUserNoticeText_(u.email));
  if (u.status === 'disabled') throw new Error('Tài khoản đã bị khóa');

  clearLoginAttempts_(email);
  var token = createSession_(u.email, u.name, u.role);

  // Tự nâng hash cũ → hash mới khi login thành công (không bắt user đổi pass)
  if (String(u.pass || '').indexOf('s1$') !== 0) {
    try {
      updateUserRow_(u, { pass: hashForStore_(pass) });
    } catch (e) {}
  }

  try {
    appendLog_({
      email: u.email,
      name: u.name,
      action: 'Đăng nhập thành công',
      module: 'auth',
      detail: 'Đăng nhập hệ thống',
      location: String(data.location || ''),
      ua: String(data.ua || '')
    });
  } catch (e) {}

  return {
    ok: true,
    token: token,
    user: {
      email: u.email,
      name: u.name,
      role: u.role,
      perms: u.perms,
      status: u.status,
      emailVerified: u.role === 'admin' || u.emailVerified
    }
  };
}

function list_(data) {
  requireAdmin_(data);
  var users = readUsers_().map(function (u) {
    return {
      email: u.email,
      name: u.name,
      status: u.status,
      role: u.role,
      perms: u.perms,
      created: u.created,
      approvedAt: u.approvedAt,
      emailVerified: u.role === 'admin' || u.emailVerified,
      lockReason: u.lockReason,
      lockedAt: u.lockedAt,
      lockedBy: u.lockedBy
    };
  });
  return { ok: true, users: users };
}

function logAdminAction_(admin, data, action, detail) {
  appendLog_({
    email: admin.email,
    name: admin.name,
    action: action,
    module: 'admin',
    detail: detail,
    location: String(data.location || ''),
    ua: String(data.ua || '')
  });
}

function approve_(data) {
  var admin = requireAdmin_(data);
  var u = findUser_(data.email);
  if (!u) throw new Error('Không tìm thấy user');
  var perms = parsePerms_(data.perms);
  updateUserRow_(u, {
    status: 'approved',
    perms: perms.join(','),
    approvedat: new Date().toISOString(),
    emailverified: 'FALSE'
  });
  logAdminAction_(admin, data, 'Duyệt tài khoản', 'Đã duyệt tài khoản: ' + u.email);
  pushUserNotice_(u.email,'account-approved','Tài khoản đã được duyệt','Tài khoản của bạn đã được Ban Quản trị phê duyệt. Bạn có thể đăng nhập. Ở lần đăng nhập đầu tiên, hệ thống sẽ yêu cầu xác minh email trước khi mở các module chuyên môn.');
  return { ok: true };
}

function reject_(data) {
  var admin = requireAdmin_(data);
  var u = findUser_(data.email);
  if (!u) throw new Error('Không tìm thấy user');
  updateUserRow_(u, { status: 'rejected' });
  logAdminAction_(admin, data, 'Từ chối tài khoản', 'Đã từ chối tài khoản: ' + u.email);
  pushUserNotice_(u.email,'account-rejected','Yêu cầu đăng ký chưa được duyệt','Yêu cầu đăng ký tài khoản của bạn đã bị từ chối. Vui lòng liên hệ Admin để biết thêm thông tin.');
  return { ok: true };
}

function revokeUserSessions_(email) {
  var map=sessionsMap_(), changed=false;
  Object.keys(map).forEach(function(k){if(String(map[k].email||'').toLowerCase()===String(email||'').toLowerCase()){delete map[k];changed=true;}});
  if(changed)saveSessionsMap_(map);
}
function disable_(data) {
  var admin = requireAdmin_(data);
  var u = findUser_(data.email);
  if (!u) throw new Error('Không tìm thấy tài khoản');
  if (u.role === 'admin') throw new Error('Không khóa tài khoản admin');
  if (u.status !== 'approved') throw new Error('Chỉ khóa tài khoản đã được duyệt');
  var reason=String(data.reason||'').trim();
  if(reason.length<5)throw new Error('Lý do khóa phải có ít nhất 5 ký tự');
  if(reason.length>1000)throw new Error('Lý do khóa không được vượt quá 1.000 ký tự');
  var now=new Date();
  updateUserRow_(u,{status:'disabled',lockreason:reason,lockedat:now.toISOString(),lockedby:admin.email});
  revokeUserSessions_(u.email);
  logAdminAction_(admin,data,'Khóa tài khoản','Đã khóa '+u.email+'. Lý do: '+reason);
  var mailSent=true,mailError='';
  try{
    sendBrandedEmail_({to:u.email,subject:'Thông báo khóa tài khoản hệ thống BQLRPH Xuân Lộc',heading:'Thông báo khóa tài khoản',preheader:'Tài khoản của bạn đã được quản trị hệ thống khóa',body:'Kính gửi '+(u.name||u.email)+',\n\nTài khoản của bạn trên hệ thống BQLRPH Xuân Lộc đã được Admin khóa.\n\nLý do: '+reason+'\nThời điểm: '+Utilities.formatDate(now,'Asia/Ho_Chi_Minh','dd/MM/yyyy HH:mm:ss')+'\n\nNếu cần trao đổi hoặc đề nghị xem xét lại, vui lòng liên hệ quản trị hệ thống.\n\nTrân trọng.\nBan Quản trị hệ thống',contentHtml:'<p style="margin:0 0 14px;">Kính gửi <strong>'+emailEscape_(u.name||u.email)+'</strong>,</p><p style="margin:0 0 14px;">Tài khoản của bạn trên Hệ thống Lâm nghiệp trực tuyến đã được quản trị hệ thống khóa.</p><div style="margin:18px 0;padding:16px 18px;background:#fff7ed;border-left:4px solid #d97706;border-radius:4px;"><div style="font-size:13px;font-weight:700;color:#92400e;margin-bottom:6px;">LÝ DO KHÓA TÀI KHOẢN</div><div style="white-space:pre-wrap;">'+emailEscape_(reason)+'</div></div><p style="margin:0 0 14px;"><strong>Thời điểm:</strong> '+emailEscape_(Utilities.formatDate(now,'Asia/Ho_Chi_Minh','dd/MM/yyyy HH:mm:ss'))+'</p><p style="margin:0;">Nếu cần trao đổi hoặc đề nghị xem xét lại, vui lòng liên hệ quản trị hệ thống.</p><p style="margin:20px 0 0;">Trân trọng.</p>'});
  }catch(e){mailSent=false;mailError=String(e.message||e);}
  return {ok:true,mailSent:mailSent,mailError:mailError};
}
function enable_(data){
  var admin=requireAdmin_(data),u=findUser_(data.email);
  if(!u)throw new Error('Không tìm thấy tài khoản');
  if(u.role==='admin')throw new Error('Tài khoản admin không thuộc diện mở khóa');
  if(u.status!=='disabled')throw new Error('Tài khoản hiện không bị khóa');
  updateUserRow_(u,{status:'approved'});
  logAdminAction_(admin,data,'Mở khóa tài khoản','Đã mở khóa '+u.email+'; giữ nguyên quyền module và trạng thái xác minh email.');
  var mailSent=true,mailError='';
  try{sendBrandedEmail_({to:u.email,subject:'Thông báo mở khóa tài khoản hệ thống BQLRPH Xuân Lộc',heading:'Tài khoản đã được mở khóa',preheader:'Bạn có thể đăng nhập và tiếp tục sử dụng hệ thống',body:'Kính gửi '+(u.name||u.email)+',\n\nTài khoản của bạn trên hệ thống BQLRPH Xuân Lộc đã được mở khóa. Bạn có thể đăng nhập và tiếp tục sử dụng các chức năng theo quyền được cấp.\n\nTrân trọng.\nBan Quản trị hệ thống',contentHtml:'<p style="margin:0 0 14px;">Kính gửi <strong>'+emailEscape_(u.name||u.email)+'</strong>,</p><p style="margin:0 0 16px;">Tài khoản của bạn trên Hệ thống Lâm nghiệp trực tuyến đã được mở khóa.</p><div style="margin:18px 0;padding:16px 18px;background:#eff7f0;border-left:4px solid #398052;border-radius:4px;color:#245b38;"><strong>Bạn có thể đăng nhập và tiếp tục sử dụng hệ thống</strong> theo các quyền module đã được cấp.</div><p style="margin:20px 0 0;">Trân trọng.</p>'});}catch(e){mailSent=false;mailError=String(e.message||e);}
  return {ok:true,mailSent:mailSent,mailError:mailError};
}
function bulkSetPerms_(data){
  var admin=requireAdmin_(data),emails=Array.isArray(data.emails)?data.emails:[],module=String(data.module||'').trim().toLowerCase();
  var allowed=['qlbvr','lamba','nhao','mocgioi','trongrung','tasks','tonghop','lamnghiep','pcccr','pdf'];
  if(allowed.indexOf(module)<0||module==='pdf')throw new Error('Module cần cấp không hợp lệ');
  if(!emails.length)throw new Error('Chưa chọn tài khoản');
  if(emails.length>300)throw new Error('Mỗi lần chỉ cấp tối đa 300 tài khoản');
  var ok=[],skipped=[];
  emails.forEach(function(email){
    var u=findUser_(email);
    if(!u||u.role==='admin'||u.status!=='approved'){skipped.push(String(email));return;}
    var p=parsePerms_(u.perms);if(p.indexOf(module)<0)p.push(module);
    updateUserRow_(u,{perms:p.join(',')});ok.push(u.email);
  });
  logAdminAction_(admin,data,'Cấp quyền hàng loạt','Module '+module+'; thành công '+ok.length+'; bỏ qua '+skipped.length+'.');
  return {ok:true,updated:ok.length,skipped:skipped};
}

function setPerms_(data) {
  var admin = requireAdmin_(data);
  var u = findUser_(data.email);
  if (!u) throw new Error('Không tìm thấy user');
  var perms = parsePerms_(data.perms);
  updateUserRow_(u, { perms: perms.join(',') });
  logAdminAction_(admin, data, 'Cập nhật quyền', 'Cập nhật quyền truy cập cho ' + u.email + ': ' + perms.join(', '));
  return { ok: true };
}

function changePass_(data) {
  var email = String(data.email || '').trim().toLowerCase();
  var oldPass = String(data.oldPass || data.passOld || '');
  var newPass = String(data.newPass || data.passNew || '');
  if (newPass.length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
  var u = findUser_(email);
  if (!u || !verifyPass_(u.pass, oldPass)) throw new Error('Mật khẩu hiện tại không đúng');
  updateUserRow_(u, { pass: hashForStore_(newPass) });
  // Thu hồi toàn bộ phiên đăng nhập của tài khoản sau khi đổi mật khẩu.
  revokeUserSessions_(email);
  appendLog_({
    email: email,
    name: u.name,
    action: 'changepass',
    module: 'auth',
    detail: 'Đổi mật khẩu'
  });
  return { ok: true };
}


/**
 * Ghi nhận yêu cầu quên mật khẩu. Không tiết lộ mật khẩu và không tự đặt lại.
 * Admin xem yêu cầu trong mục Nhật ký hoạt động.
 */
function requestForgotPass_(data) {
  var email = String(data.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Email không hợp lệ');
  var u = findUser_(email);
  if (!u) throw new Error('Email chưa được đăng ký trong hệ thống');
  if (u.status !== 'approved') throw new Error('Tài khoản chưa được duyệt hoặc đang bị khóa');

  // Cho phép gửi lại khi Admin chưa nhận được hoặc chưa xử lý yêu cầu trước.
  // Mỗi lần gửi thành công được lưu thành một dòng riêng trong hộp thư Admin.
  var sh = ensureForgotSheet_();
  sh.appendRow([
    new Date().toISOString(), u.email, u.name,
    'Chờ xử lý', '', '', 'Người dùng đề nghị Admin đặt lại mật khẩu'
  ]);
  try {
    appendLog_({
      email: u.email,
      name: u.name,
      action: 'Yêu cầu quên mật khẩu',
      module: 'auth',
      detail: 'Đã tạo yêu cầu riêng, đang chờ Admin xử lý'
    });
  } catch (logErr) {
    // Không làm mất yêu cầu đã lưu chỉ vì lỗi ghi nhật ký phụ.
  }
  return { ok: true, message: 'Đã lưu yêu cầu vào hộp thư Admin' };
}

function ensureForgotSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(FORGOT_SHEET);
  var headers = ['Thời gian yêu cầu','Email','Họ tên','Trạng thái','Thời gian xử lý','Admin xử lý','Nội dung'];
  if (!sh) {
    sh = ss.insertSheet(FORGOT_SHEET);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  }
  return sh;
}

function listForgotRequests_(data) {
  requireAdmin_(data);
  var sh = ensureForgotSheet_();
  var last = sh.getLastRow();
  var requests = [];
  if (last < 2) return {ok:true, requests:requests};
  var values = sh.getRange(2,1,last-1,7).getDisplayValues();
  for (var i=values.length-1; i>=0; i--) {
    var r=values[i];
    requests.push({row:i+2,time:r[0],email:r[1],name:r[2],status:r[3]||'Chờ xử lý',handledAt:r[4],handledBy:r[5],detail:r[6]});
  }
  return {ok:true,requests:requests};
}

function resolveForgotRequest_(data) {
  var admin = requireAdmin_(data);
  var row = Number(data.row);
  var sh = ensureForgotSheet_();
  if (!row || row < 2 || row > sh.getLastRow()) throw new Error('Yêu cầu không hợp lệ');
  var email = String(sh.getRange(row,2).getValue()||'');
  if (!email) throw new Error('Không tìm thấy email yêu cầu');
  sh.getRange(row,4,1,3).setValues([['Đã xử lý',new Date().toISOString(),String(admin.name||admin.email)]]);
  logAdminAction_(admin,data,'Xử lý yêu cầu quên mật khẩu','Đã tiếp nhận yêu cầu của '+email);
  pushUserNotice_(email,'forgot-request-received','Yêu cầu đặt lại mật khẩu đã được tiếp nhận','Admin đã tiếp nhận yêu cầu đặt lại mật khẩu của bạn. Mật khẩu mới sẽ được thông báo riêng sau khi Admin hoàn tất thao tác đặt lại.');
  return {ok:true};
}



/* Chạy một lần trong Apps Script để cấp quyền gửi email thông báo. */
function authorizeMailNotifications() {
  var quota = MailApp.getRemainingDailyQuota();
  Logger.log('MailApp đã được cấp quyền. Hạn mức gửi còn lại: ' + quota);
  return quota;
}

/* ===================== Thông báo riêng cho từng tài khoản ===================== */
function ensureUserNoticeSheet_() {
  var ss = ss_(), sh = ss.getSheetByName(USER_NOTICE_SHEET);
  if (!sh) {
    sh = ss.insertSheet(USER_NOTICE_SHEET);
    sh.appendRow(['Mã','Email nhận','Loại','Tiêu đề','Nội dung','Thời gian','Trạng thái']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function pushUserNotice_(email, type, title, body) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return {stored:false,emailSent:false};
  ensureUserNoticeSheet_().appendRow([Utilities.getUuid(),email,String(type||'info'),String(title||''),String(body||''),new Date().toISOString(),'Chưa đọc']);
  // Gửi email để người dùng vẫn nhận được kết quả khi chưa đăng nhập Menu.
  // Lần đầu triển khai cần cấp quyền gửi thư cho Apps Script.
  var emailSent = false;
  try {
    if (typeof MailApp !== 'undefined') {
      var noticeText = String(body||'');
      sendBrandedEmail_({
        to: email,
        subject: '[BQLRPH Xuân Lộc] ' + String(title||'Thông báo tài khoản'),
        heading: String(title||'Thông báo tài khoản'),
        preheader: String(title||'Thông báo tài khoản'),
        body: noticeText + '\\n\\nĐây là thư thông báo tự động từ hệ thống quản lý lâm nghiệp trực tuyến Ban Quản lý rừng phòng hộ Xuân Lộc. Vui lòng không trả lời thư này.',
        contentHtml: '<p style="margin:0;white-space:pre-wrap;">' + emailEscape_(noticeText) + '</p>'
      });
      emailSent = true;
    }
  } catch(mailErr) {
    console.log('Không gửi được email thông báo tới '+email+': '+mailErr.message);
  }
  return {stored:true,emailSent:emailSent};
}
function latestUserNoticeText_(email) {
  try {
    var sh = ensureUserNoticeSheet_(), last = sh.getLastRow();
    if (last < 2) return '';
    var vals = sh.getRange(2,1,last-1,7).getValues();
    for (var i=vals.length-1;i>=0;i--) {
      if (String(vals[i][1]||'').toLowerCase() !== String(email||'').toLowerCase()) continue;
      return '\n\nThông báo từ Admin: ' + String(vals[i][3]||'') + '\n' + String(vals[i][4]||'');
    }
  } catch(e) {}
  return '';
}
function listUserNotifications_(data) {
  var user = requireUser_(data), sh = ensureUserNoticeSheet_(), last = sh.getLastRow(), items = [];
  if (last < 2) return {ok:true,items:[],unread:0};
  var vals = sh.getRange(2,1,last-1,7).getValues(), changed = false, unread = 0;
  for (var i=vals.length-1;i>=0;i--) {
    var r=vals[i];
    if (String(r[1]||'').toLowerCase() !== user.email) continue;
    var isUnread = String(r[6]||'') !== 'Đã đọc';
    if (isUnread) unread++;
    items.push({id:String(r[0]),type:String(r[2]),title:String(r[3]),body:String(r[4]),time:String(r[5]),unread:isUnread});
    if (isUnread && data.markRead === true) { vals[i][6]='Đã đọc'; changed=true; }
  }
  if (changed) sh.getRange(2,1,vals.length,7).setValues(vals);
  return {ok:true,items:items,unread:unread};
}

/* ===================== Trạng thái đã đọc module Thông báo · Niêm yết ===================== */
var NOTICE_READ_SHEET = 'NoticeReadState';
function ensureNoticeReadSheet_(){
  var ss=ss_(), sh=ss.getSheetByName(NOTICE_READ_SHEET);
  if(!sh){
    var lock=LockService.getScriptLock();lock.waitLock(10000);
    try{
      sh=ss.getSheetByName(NOTICE_READ_SHEET);
      if(!sh){try{sh=ss.insertSheet(NOTICE_READ_SHEET);}catch(e){sh=ss.getSheetByName(NOTICE_READ_SHEET);if(!sh)throw e;}}
      if(sh.getLastRow()===0){sh.appendRow(['Email','Mã tin','Thời gian đọc']);sh.setFrozenRows(1);}
    }finally{lock.releaseLock();}
  }
  return sh;
}
function requireNoticeReader_(data){
  var token=String(data.token||data.sessionToken||''), s=token?getSession_(token):null;
  if(s){
    var u=findUser_(s.email);
    if(u&&u.status==='approved')return u;
  }
  var email=String(data.email||'').trim().toLowerCase(),pass=String(data.pass||data._pass||'');
  if(email&&pass){
    var u2=findUser_(email);
    if(u2&&u2.status==='approved'&&verifyPass_(u2.pass,pass))return u2;
  }
  throw new Error('Cần đăng nhập tài khoản đã được phê duyệt');
}
function noticeReadState_(data){
  var user=requireNoticeReader_(data),sh=ensureNoticeReadSheet_(),last=sh.getLastRow(),keys=[];
  if(last>1){
    var vals=sh.getRange(2,1,last-1,2).getValues();
    vals.forEach(function(r){if(String(r[0]||'').toLowerCase()===user.email)keys.push(String(r[1]||''));});
  }
  return {ok:true,keys:keys};
}
function noticeMarkRead_(data){
  var user=requireNoticeReader_(data),sh=ensureNoticeReadSheet_(),keys=Array.isArray(data.keys)?data.keys:[];
  var last=sh.getLastRow(),known={};
  if(last>1)sh.getRange(2,1,last-1,2).getValues().forEach(function(r){if(String(r[0]||'').toLowerCase()===user.email)known[String(r[1]||'')]=true;});
  var now=new Date().toISOString(),rows=[];
  keys.slice(0,500).forEach(function(k){k=String(k||'').slice(0,500);if(k&&!known[k]){known[k]=true;rows.push([user.email,k,now]);}});
  if(rows.length)sh.getRange(sh.getLastRow()+1,1,rows.length,3).setValues(rows);
  return {ok:true,saved:rows.length};
}

/* ===================== Trao đổi trực tiếp User ↔ Admin ===================== */
function ensureChatSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(CHAT_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CHAT_SHEET);
    sh.appendRow(['Mã tin','Thời gian','Email gửi','Tên người gửi','Email nhận','Nội dung','Đã đọc']);
    sh.setFrozenRows(1);
  }
  return sh;
}

/* Dọn các tin nhắn đã lưu quá 2 giờ, không xóa hội thoại mới. */
// Dọn dữ liệu cũ theo thời hạn lưu trữ, chạy tự động mỗi ngày.
var CHAT_RETENTION_DAYS = 90;   // Tin nhắn trao đổi User ↔ Admin
var LOG_RETENTION_DAYS = 180;   // Nhật ký hoạt động
var OTP_RETENTION_DAYS = 1;     // OTP hết hạn

function deleteRowsBeforeDate_(sh, dateColumn, cutoff) {
  if (!sh || sh.getLastRow() < 2) return 0;
  var last = sh.getLastRow();
  var dates = sh.getRange(2, dateColumn, last - 1, 1).getValues();
  var rows = [];
  for (var i = 0; i < dates.length; i++) {
    var v = dates[i][0];
    var t = v instanceof Date ? v.getTime() : Date.parse(String(v || ''));
    if (isFinite(t) && t < cutoff) rows.push(i + 2);
  }
  // Xóa từ dưới lên để số dòng phía trên không bị thay đổi.
  for (var j = rows.length - 1; j >= 0; j--) sh.deleteRow(rows[j]);
  return rows.length;
}

function cleanupOldMessagesAndLogsDaily() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var now = Date.now();
    var chatDeleted = deleteRowsBeforeDate_(
      ensureChatSheet_(), 2, now - CHAT_RETENTION_DAYS * 86400000
    );
    var logDeleted = deleteRowsBeforeDate_(
      ensureLogSheet_(), 1, now - LOG_RETENTION_DAYS * 86400000
    );

    // Chỉ xóa OTP đã hết hạn quá 1 ngày; không ảnh hưởng tài khoản đã xác minh.
    var otp = ss_().getSheetByName(EMAIL_OTP_SHEET);
    var otpDeleted = otp
      ? deleteRowsBeforeDate_(otp, 4, now - OTP_RETENTION_DAYS * 86400000)
      : 0;

    console.log('Dọn dữ liệu: tin nhắn=' + chatDeleted +
      ', log=' + logDeleted + ', OTP=' + otpDeleted);
    return {chatDeleted:chatDeleted, logDeleted:logDeleted, otpDeleted:otpDeleted};
  } finally {
    lock.releaseLock();
  }
}

// Chạy thủ công MỘT LẦN sau khi cập nhật Apps Script để cài lịch dọn hằng ngày.
function setupChatCleanupTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function(t) {
    var fn = t.getHandlerFunction();
    if (fn === 'cleanupChatMessagesEvery2Hours' ||
        fn === 'cleanupOldMessagesAndLogsDaily') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('cleanupOldMessagesAndLogsDaily')
    .timeBased().everyDays(1).atHour(3).create();
  var result = cleanupOldMessagesAndLogsDaily();
  return 'Đã cài lịch dọn dữ liệu hằng ngày lúc khoảng 03:00. ' +
    'Tin nhắn lưu 90 ngày; log lưu 180 ngày; OTP hết hạn quá 1 ngày được xóa. ' +
    'Đã dọn ngay: ' + JSON.stringify(result);
}

function chatSend_(data) {
  var sender, targetEmail, target, isAdmin = false;
  if (String(data.token || data.sessionToken || '')) {
    var tok = getSession_(String(data.token || data.sessionToken || ''));
    if (tok) {
      sender = findUser_(tok.email);
      if (!sender || sender.status !== 'approved') throw new Error('Tài khoản không còn hoạt động');
      isAdmin = sender.role === 'admin';
    } else if (data.adminEmail || data.adminPass) {
      sender = requireAdmin_(data); isAdmin = true;
    } else {
      throw new Error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.');
    }
  } else if (data.adminEmail || data.adminPass) {
    sender = requireAdmin_(data); isAdmin = true;
  } else {
    sender = requireUser_(data); isAdmin = sender.role === 'admin';
  }
  var body = String(data.body || '').trim();
  if (!body || body.length > 3000) throw new Error('Nội dung tin nhắn từ 1 đến 3.000 ký tự');
  if (isAdmin) {
    targetEmail = String(data.targetEmail || '').trim().toLowerCase();
    target = findUser_(targetEmail);
    if (!target || target.role === 'admin') throw new Error('Người nhận không hợp lệ');
  } else {
    target = findUser_(ADMIN_EMAIL) || findUser_('admin@bqlrph.local');
    if (!target || target.role !== 'admin') {
      var all = sh_().getDataRange().getValues();
      for (var i=1;i<all.length;i++) if (String(all[i][4]).toLowerCase()==='admin' && String(all[i][3]).toLowerCase()==='approved') { target=findUser_(all[i][0]); break; }
    }
    if (!target) throw new Error('Chưa cấu hình tài khoản Admin nhận tin nhắn');
    targetEmail = target.email;
  }
  var sh = ensureChatSheet_();
  sh.appendRow([Utilities.getUuid(),new Date().toISOString(),sender.email,sender.name,targetEmail,body,'Chưa đọc']);
  return {ok:true,message:'Đã gửi tin nhắn'};
}

function chatList_(data) {
  var user = requireUser_(data);
  var admin = user.role === 'admin';
  var targetEmail = admin ? String(data.targetEmail || '').trim().toLowerCase() : user.email;
  if (admin && targetEmail) {
    var recipient = findUser_(targetEmail);
    if (!recipient || recipient.role === 'admin') throw new Error('Tài khoản trao đổi không hợp lệ');
  }
  var sh = ensureChatSheet_(), last = sh.getLastRow(), rows = [];
  if (last < 2) return {ok:true,messages:rows,conversations:[],users:admin?readUsers_().filter(function(u){return u.role!=='admin';}).map(function(u){return {email:u.email,name:u.name,status:u.status};}):[]};
  var values = sh.getRange(2,1,last-1,7).getValues();
  var changed = false, unreadCount = 0;
  for (var i=0;i<values.length;i++) {
    var r=values[i], from=String(r[2]||'').toLowerCase(), to=String(r[4]||'').toLowerCase();
    var include = admin ? (!targetEmail ? (from===user.email || to===user.email || findUser_(from)&&findUser_(from).role!=='admin') : (from===targetEmail || to===targetEmail)) : (from===user.email || to===user.email);
    if (!include) continue;
    var incoming = to===user.email && from!==user.email;
    var isUnread = incoming && String(r[6])!=='Đã đọc';
    if (isUnread) unreadCount++;
    var markRead = isUnread && ((admin && !!targetEmail) || (!admin && data.markRead===true));
    rows.push({id:String(r[0]),time:String(r[1]),fromEmail:String(r[2]),fromName:String(r[3]),toEmail:String(r[4]),body:String(r[5]),read:String(r[6]),unread:isUnread});
    if (markRead) { values[i][6]='Đã đọc'; changed=true; }
  }
  if (changed) sh.getRange(2,1,values.length,7).setValues(values);
  rows.sort(function(a,b){return String(a.time).localeCompare(String(b.time));});
  var conv={};
  if (admin) {
    rows.forEach(function(m){
      var email=m.fromEmail===user.email?m.toEmail:m.fromEmail;
      if (!email || email===user.email) return;
      if (!conv[email]) {var u=findUser_(email);conv[email]={email:email,name:u?u.name:email,unread:0,lastTime:m.time,lastBody:m.body};}
      conv[email].lastTime=m.time;conv[email].lastBody=m.body;
      if (m.toEmail===user.email && m.fromEmail!==user.email && m.unread) conv[email].unread++;
    });
  }
  return {ok:true,messages:rows,unread:unreadCount,conversations:Object.keys(conv).map(function(k){return conv[k];}),users:admin?readUsers_().filter(function(u){return u.role!=='admin';}).map(function(u){return {email:u.email,name:u.name,status:u.status};}):[]};
}

function resetPass_(data) {
  var admin = requireAdmin_(data);
  var u = findUser_(data.email);
  if (!u) throw new Error('Không tìm thấy user');
  var np = String(data.newPass || data.pass || '');
  if (np.length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
  updateUserRow_(u, { pass: hashForStore_(np) });
  // Thu hồi toàn bộ phiên đang hoạt động của tài khoản được Admin đặt lại mật khẩu.
  revokeUserSessions_(u.email);
  logAdminAction_(admin, data, 'Đặt lại mật khẩu', 'Đã đặt lại mật khẩu cho tài khoản: ' + u.email);
  pushUserNotice_(u.email,'password-reset','Admin đã đặt lại mật khẩu','Mật khẩu mới của bạn là: ' + np + '\n\nVui lòng đăng nhập bằng mật khẩu mới và đổi lại mật khẩu sau khi đăng nhập.');
  return { ok: true };
}

/* ===================== Presence ===================== */

function presenceMap_() {
  var props = PropertiesService.getScriptProperties();
  try {
    return JSON.parse(props.getProperty('PRESENCE') || '{}') || {};
  } catch (e) {
    return {};
  }
}

function savePresenceMap_(map) {
  PropertiesService.getScriptProperties().setProperty('PRESENCE', JSON.stringify(map));
}

function heartbeat_(data) {
  // Ưu tiên token; vẫn chấp nhận email (tương thích)
  var email = '';
  var name = '';
  var token = String(data.token || '');
  if (token) {
    var s = getSession_(token);
    if (s) {
      email = s.email;
      name = s.name;
    }
  }
  if (!email) {
    email = String(data.email || '').trim().toLowerCase();
  }
  if (!email) return { ok: false, error: 'Thiếu email / token' };

  var u = findUser_(email);
  if (!u) return { ok: false, error: 'User không tồn tại' };
  if (u.status !== 'approved') return { ok: false, error: 'Tài khoản chưa được duyệt' };

  var map = presenceMap_();
  map[email] = {
    email: email,
    name: String(data.name || name || u.name || '').trim(),
    unit: String(data.unit || '').trim(),
    page: String(data.page || '').trim(),
    at: new Date().toISOString()
  };
  var now = Date.now();
  Object.keys(map).forEach(function (k) {
    var t = Date.parse(map[k].at || 0);
    if (!t || now - t > 24 * 3600 * 1000) delete map[k];
  });
  savePresenceMap_(map);
  return { ok: true };
}

function listOnline_(data) {
  requireAdmin_(data);
  var map = presenceMap_();
  var now = Date.now();
  var online = [];
  var recent = [];
  Object.keys(map).forEach(function (k) {
    var rec = map[k];
    var t = Date.parse(rec.at || 0);
    if (!t) return;
    var ageMin = (now - t) / 60000;
    if (ageMin <= ONLINE_MINUTES) online.push(rec);
    else if (ageMin <= RECENT_MINUTES) recent.push(rec);
  });
  online.sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
  recent.sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
  return {
    ok: true,
    online: online,
    recent: recent,
    onlineMinutes: ONLINE_MINUTES,
    recentMinutes: RECENT_MINUTES
  };
}

/* ===================== Sheet sources ===================== */

function getSheets_(data) {
  var props = PropertiesService.getScriptProperties();
  var sheets = {};
  try {
    sheets = JSON.parse(props.getProperty('SHEET_SOURCES') || '{}') || {};
  } catch (e) {
    sheets = {};
  }
  // Nguồn PCCCR thống nhất trong tệp BQLRPH-Auth.
  sheets.pcccr = {sid:'1XtE06-U5kUfsiOro4vxuik3uM7NslWDYg8wMPud-pRI',gid:'1792946874',label:'BQLRPH-Auth — PCCCR_TienDo'};
  return { ok: true, sheets: sheets };
}

function setSheets_(data) {
  requireAdmin_(data);
  var sheets = data.sheets;
  if (!sheets || typeof sheets !== 'object') {
    throw new Error('Thiếu sheets');
  }
  // Không cho cấu hình cũ ghi đè nguồn PCCCR đã thống nhất.
  sheets.pcccr = {sid:'1XtE06-U5kUfsiOro4vxuik3uM7NslWDYg8wMPud-pRI',gid:'581631532',label:'BQLRPH-Auth — Tiến độ PCCCR'};
  PropertiesService.getScriptProperties()
    .setProperty('SHEET_SOURCES', JSON.stringify(sheets));
  return { ok: true };
}

/* ===================== Thông báo ===================== */

function ensureThongBaoSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(THONGBAO_SHEET);
  if (!sh) {
    sh = ss.insertSheet(THONGBAO_SHEET);
    sh.appendRow(['Loại', 'Tiêu đề', 'Nội dung', 'Ngày đăng', 'Hết hạn', 'Link file', 'Ảnh', 'Người đăng', 'Ghim', 'Hiện']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function thongBaoFolder_() {
  var name = 'BQLRPH-ThongBao';
  var it = DriveApp.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  var folder = DriveApp.createFolder(name);
  folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return folder;
}

function saveUpload_(upload) {
  if (!upload || !upload.base64) return '';
  var blob = Utilities.newBlob(
    Utilities.base64Decode(upload.base64),
    upload.mime || 'application/octet-stream',
    upload.name || ('file-' + Date.now())
  );
  var file = thongBaoFolder_().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/uc?export=download&id=' + file.getId();
}

function addThongBao_(data) {
  requireAdmin_(data);
  var link = String(data.link || '');
  var image = String(data.image || '');
  if (data.fileUpload) {
    var u = saveUpload_(data.fileUpload);
    if (u) link = u;
  }
  if (data.imageUpload) {
    var u2 = saveUpload_(data.imageUpload);
    if (u2) image = u2;
  }
  var sh = ensureThongBaoSheet_();
  var d = data.date
    ? data.date
    : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy');
  sh.appendRow([
    String(data.type || 'thongbao'),
    String(data.title || ''),
    String(data.body || ''),
    d,
    String(data.exp || ''),
    link,
    image,
    String(data.author || ''),
    data.pin ? '1' : '',
    (data.show === false || data.show === '0') ? '' : '1'
  ]);
  return { ok: true, link: link, image: image };
}

/**
 * Danh sách tin đăng (admin).
 * Cột sheet: Loại|Tiêu đề|Nội dung|Ngày đăng|Hết hạn|Link file|Ảnh|Người đăng|Ghim|Hiện
 * Client admin.html cần: items[{ row, type, title, date, author, link, show, pin, body, exp, image }]
 */
function listThongBao_(data) {
  requireAdmin_(data);
  var sh = ensureThongBaoSheet_();
  var values = sh.getDataRange().getValues();
  var items = [];
  if (values.length < 2) return { ok: true, items: items };

  // Đọc từ cuối (tin mới trước)
  for (var r = values.length - 1; r >= 1; r--) {
    var row = values[r];
    var title = String(row[1] || '').trim();
    if (!title) continue;
    items.push({
      row: r + 1,
      type: String(row[0] || ''),
      title: title,
      body: String(row[2] || ''),
      date: String(row[3] || ''),
      exp: String(row[4] || ''),
      link: String(row[5] || ''),
      image: String(row[6] || ''),
      author: String(row[7] || ''),
      pin: String(row[8] || ''),
      show: String(row[9] || '')
    });
  }
  return { ok: true, items: items };
}

/**
 * Ẩn / hiện tin: cập nhật cột "Hiện" (cột 10).
 * data.row = số dòng sheet (1-based), data.show = 1|0
 */
function hideThongBao_(data) {
  requireAdmin_(data);
  var rowNum = parseInt(data.row, 10);
  if (!rowNum || rowNum < 2) throw new Error('Dòng tin không hợp lệ');
  var sh = ensureThongBaoSheet_();
  if (rowNum > sh.getLastRow()) throw new Error('Không tìm thấy tin');
  var showVal = (data.show === 1 || data.show === '1' || data.show === true) ? '1' : '';
  // Cột 10 = Hiện
  sh.getRange(rowNum, 10).setValue(showVal);
  return { ok: true, row: rowNum, show: showVal };
}

/* ===================== Activity Log ===================== */

function ensureLogSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(LOG_SHEET);
  var headers = ['time', 'email', 'name', 'action', 'module', 'detail', 'location', 'ua'];
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  } else {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sh;
}

function appendLog_(rec) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = ensureLogSheet_();
    sh.appendRow([
      new Date().toISOString(),
      String(rec.email || ''),
      String(rec.name || ''),
      String(rec.action || '').slice(0, 80),
      String(rec.module || '').slice(0, 80),
      String(rec.detail || '').slice(0, 500),
      String(rec.location || ''),
      String(rec.ua || '').slice(0, 250)
    ]);
    // Lưu toàn bộ lịch sử; không tự xóa log cũ để tránh mất dấu vết thao tác.

  } finally {
    lock.releaseLock();
  }
}

function logActivity_(data) {
  // Không nhận log ẩn danh hoặc danh tính do trình duyệt tự khai; bắt buộc xác thực phiên.
  var user = requireUser_(data);
  appendLog_({
    email: user.email,
    name: user.name,
    action: String(data.logAction || data.event || 'interaction'),
    module: String(data.module || data.page || ''),
    detail: String(data.detail || data.note || ''),
    location: String(data.location || ''),
    ua: String(data.ua || '')
  });
  return { ok: true };
}

function listLog_(data) {
  requireAdmin_(data);
  var sh = ensureLogSheet_();
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return { ok: true, logs: [] };

  var limit = Math.min(Math.max(parseInt(data.limit, 10) || 500, 1), 1000);
  var emailFilter = String(data.email || '').trim().toLowerCase();
  var moduleFilter = String(data.module || '').trim().toLowerCase();

  var logs = [];
  for (var r = values.length - 1; r >= 1 && logs.length < limit; r--) {
    var row = values[r];
    var email = String(row[1] || '').toLowerCase();
    var module = String(row[4] || '').toLowerCase();
    if (emailFilter && email.indexOf(emailFilter) < 0) continue;
    if (moduleFilter && module.indexOf(moduleFilter) < 0) continue;
    logs.push({
      time: String(row[0] || ''),
      email: String(row[1] || ''),
      name: String(row[2] || ''),
      action: String(row[3] || ''),
      module: String(row[4] || ''),
      detail: String(row[5] || ''),
      location: String(row[6] || ''),
      ua: String(row[7] || '')
    });
  }
  return { ok: true, logs: logs };
}


/* ===================== Module PCCCR ===================== */
function pcccrUser_(data) {
  var token = String(data.token || data.sessionToken || '');
  var sess = token ? getSession_(token) : null;
  var user = sess ? findUser_(sess.email) : null;
  if ((!user || user.status !== 'approved') && (data.adminEmail || data.adminPass)) {
    user = requireAdmin_(data);
  }
  if (!user || user.status !== 'approved') {
    throw new Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if(user.role!=='admin'&&!user.emailVerified)throw new Error('Email chưa được xác minh. Vui lòng xác minh email trên Menu trước khi sử dụng PCCCR.');
  var perms = String(user.perms || '').split(/[,;|]/).map(function(x){return x.trim();});
  if (user.role !== 'admin' && perms.indexOf('pcccr') < 0) throw new Error('Tài khoản chưa được cấp quyền PCCCR.');
  return user;
}
function pcccrSheet_(name, headers) {
  var cfg = {};
  try { cfg = JSON.parse(PropertiesService.getScriptProperties().getProperty('SHEET_SOURCES') || '{}') || {}; } catch(e) {}
  // Cấp cháy được lưu trong cùng tệp BQLRPH-Auth, tại tab PCCCR_CapChay.
  // Bảng tiến độ nằm ở tab GID 581631532 trong chính tệp này.
  var sid = '1XtE06-U5kUfsiOro4vxuik3uM7NslWDYg8wMPud-pRI';
  var ss = SpreadsheetApp.openById(sid);
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1,1,1,headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  if (name === 'PCCCR_CapChay') {
    var firstCell = String(sh.getRange(1,1).getDisplayValue() || '').trim();
    // Nếu trước đây bản ghi đầu tiên bị ghi đè lên dòng tiêu đề, chèn lại dòng tiêu đề nhưng giữ nguyên dữ liệu.
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(firstCell)) sh.insertRowBefore(1);
    var currentHeader = String(sh.getRange(1,1).getDisplayValue() || '').trim();
    if (currentHeader !== 'Ngày') sh.getRange(1,1,1,headers.length).setValues([headers]);
  }
  // Bổ sung bảng tra cấp dự báo cháy rừng theo QĐ 47/2026/QĐ-UBND
  // tại cột J:L; không ghi đè nhật ký cập nhật hằng ngày ở cột A:H.
  if (name === 'PCCCR_CapChay') {
    var ref = [
      ['BẢNG TRA CẤP DỰ BÁO CHÁY RỪNG — ĐỒNG NAI','CHỈ TIÊU P NESTEROV','ĐẶC TRƯNG CẤP DỰ BÁO'],
      ['CẤP I — THẤP','< 5.000','Ít có khả năng xảy ra cháy rừng'],
      ['CẤP II — TRUNG BÌNH','5.001 – 10.000','Có khả năng xảy ra cháy rừng'],
      ['CẤP III — CAO','10.001 – 15.000','Có khả năng dễ xảy ra cháy rừng'],
      ['CẤP IV — NGUY HIỂM','15.001 – 20.000','Có khả năng xảy ra cháy rừng lớn'],
      ['CẤP V — CỰC KỲ NGUY HIỂM','> 20.000','Có khả năng cháy lớn ở tất cả các loại rừng, tốc độ lửa lan nhanh']
    ];
    sh.getRange(2,10,7,3).clearContent();
    sh.getRange(1,10,ref.length,3).setValues(ref);
    sh.getRange(1,10,1,3).setFontWeight('bold').setWrap(true).setBackground('#1e3a5f').setFontColor('#ffffff');
    sh.getRange(2,10,5,3).setWrap(true).setVerticalAlignment('middle');
    sh.setColumnWidth(10,220);
    sh.setColumnWidth(11,170);
    sh.setColumnWidth(12,430);
    sh.setRowHeights(1,6,38);
    sh.getRange(8,10).setValue('CÔNG THỨC: P = K × Σ(T13 × D13). K = 1 khi lượng mưa ngày < 5 mm; K = 0 khi lượng mưa ngày > 5 mm hoặc có mưa phùn kéo dài 3–5 ngày theo quy định. T13: nhiệt độ lúc 13 giờ (°C); D13: độ chênh lệch bão hòa lúc 13 giờ (hPa).');
    sh.getRange(8,10,1,3).setWrap(true).setBackground('#fff7ed').setFontColor('#7c2d12');
    sh.setRowHeight(8,70);
  }
  return sh;
}
function pcccrGet_(data) {
  // Dữ liệu cấp cháy được công khai để các đơn vị tra cứu; quyền ghi vẫn chỉ dành cho Admin.
  var user = null;
  try {
    var token = String(data.token || data.sessionToken || '');
    var sess = token ? getSession_(token) : null;
    if (sess) user = findUser_(sess.email);
  } catch (e) { user = null; }
  var tz = 'Asia/Ho_Chi_Minh';
  var todayKey = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  var capSh = pcccrSheet_('PCCCR_CapChay', ['Ngày','Cấp cháy','Nhiệt độ','Độ ẩm','Tốc độ gió','Nguồn','Người cập nhật','Thời điểm cập nhật']);
  var capRows = capSh.getLastRow() > 1 ? capSh.getRange(2,1,capSh.getLastRow()-1,8).getValues() : [];
  function dateKey_(v) {
    if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) return Utilities.formatDate(v, tz, 'yyyyMMdd');
    var s = String(v || '').trim(), m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return m[1] + ('0'+m[2]).slice(-2) + ('0'+m[3]).slice(-2);
    m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (m) return m[3] + ('0'+m[2]).slice(-2) + ('0'+m[1]).slice(-2);
    var d = new Date(s);
    return isNaN(d.getTime()) ? '' : Utilities.formatDate(d, tz, 'yyyyMMdd');
  }
  capRows.sort(function(a,b) {
    var ka = dateKey_(a[0]), kb = dateKey_(b[0]);
    if (ka !== kb) return kb.localeCompare(ka);
    return String(b[7] || '').localeCompare(String(a[7] || ''));
  });
  var history = [], seen = {};
  capRows.forEach(function(r) {
    var key = dateKey_(r[0]);
    if (!key || seen[key]) return;
    seen[key] = true;
    history.push({ngay:key.slice(0,4)+'-'+key.slice(4,6)+'-'+key.slice(6,8),cap:r[1],nhietDo:r[2],doAmKK:r[3],tocDoGio:r[4],nguon:r[5],nguoiCapNhat:r[6],capNhatLuc:r[7]});
  });
  var todayCap = null;
  for (var i=0;i<history.length;i++) if (history[i].ngay.replace(/-/g,'') === todayKey) { todayCap = history[i]; break; }
  return {ok:true,ngayHienTai:Utilities.formatDate(new Date(),tz,'yyyy-MM-dd'),capChay:todayCap,lichSu:history,user:user ? {name:user.name,email:user.email,role:user.role} : null};
}
function pcccrSaveCap_(data) {
  var user = requireAdmin_(data);
  var x = data.capChay || {};
  var ngay = String(x.ngay || '');
  var cap = Number(x.cap);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ngay) || cap < 1 || cap > 5) throw new Error('Ngày hoặc cấp cháy không hợp lệ.');
  var sh = pcccrSheet_('PCCCR_CapChay', ['Ngày','Cấp cháy','Nhiệt độ','Độ ẩm','Tốc độ gió','Nguồn','Người cập nhật','Thời điểm cập nhật']);
  var values = [ngay,cap,x.nhietDo === '' || x.nhietDo == null ? '' : Number(x.nhietDo),x.doAmKK === '' || x.doAmKK == null ? '' : Number(x.doAmKK),x.tocDoGio === '' || x.tocDoGio == null ? '' : Number(x.tocDoGio),String(x.nguon||''),String(user.name||user.email),new Date().toISOString()];
  var last = sh.getLastRow(), found = 0;
  if (last > 1) {
    var dates = sh.getRange(2,1,last-1,1).getDisplayValues();
    for (var i=0;i<dates.length;i++) if (String(dates[i][0])===ngay) { found=i+2; break; }
  }
  if (found) sh.getRange(found,1,1,8).setValues([values]); else sh.appendRow(values);
  return {ok:true,message:'Đã cập nhật biển báo cấp cháy.'};
}

/**
 * Đọc tiến độ PCCCR từ PCCCR_Data (cấu trúc chuẩn hóa).
 * Tương thích ngược với PCCCR_TienDo dạng bảng ngang; không ghi/sửa dữ liệu nguồn.
 */
function pcccrGetProgress_(data) {
  pcccrUser_(data);
  var sid = '1XtE06-U5kUfsiOro4vxuik3uM7NslWDYg8wMPud-pRI';
  var ss = SpreadsheetApp.openById(sid);
  var normalized = ss.getSheetByName('PCCCR_Data');
  var items = [];
  if (normalized && normalized.getLastRow() >= 2) {
    var values = normalized.getDataRange().getValues();
    var headers = values[0].map(function(v) {
      return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]/g,'');
    });
    function col_(names) {
      for (var i=0;i<names.length;i++) { var at=headers.indexOf(names[i]); if(at>=0)return at; }
      return -1;
    }
    var ix = {
      province:col_(['tinh']), station:col_(['phantruong']), group:col_(['nhomcongviec']),
      detail:col_(['hangmucchitiet','hangmuc']), unit:col_(['dvt','donvitinh']),
      plan:col_(['kehoach']), done:col_(['thuchien'])
    };
    if (ix.station<0 || ix.group<0 || ix.plan<0 || ix.done<0) {
      throw new Error('Sheet PCCCR_Data thiếu cột bắt buộc: Phân trường, Nhóm công việc, Kế hoạch, Thực hiện.');
    }
    for (var r=1;r<values.length;r++) {
      var row=values[r], station=String(row[ix.station]||'').trim(), group=String(row[ix.group]||'').trim();
      if(!station || !group) continue;
      var plan=Number(row[ix.plan]||0), done=Number(row[ix.done]||0);
      if(!isFinite(plan))plan=0;if(!isFinite(done))done=0;
      items.push({
        tinh:ix.province>=0?String(row[ix.province]||''):'',
        phanTruong:station,nhomCongViec:group,
        hangMuc:ix.detail>=0?String(row[ix.detail]||group):group,
        dvt:ix.unit>=0?String(row[ix.unit]||''):'',
        keHoach:plan,thucHien:done,conLai:Math.max(plan-done,0),
        tyLe:plan?Math.round(done/plan*1000)/10:0
      });
    }
    return {ok:true,source:'PCCCR_Data',sourceLabel:'PCCCR_Data',items:items};
  }

  // Fallback: bảng PCCCR_TienDo cũ, chỉ lấy dòng chi tiết để không cộng trùng các dòng tổng hợp.
  var sh = ss.getSheetByName('PCCCR_TienDo');
  if (!sh) throw new Error('Không tìm thấy sheet PCCCR_Data hoặc PCCCR_TienDo trong tệp nguồn.');
  var last = Math.min(sh.getLastRow(),36);
  if (last < 4) return {ok:true,source:'PCCCR_TienDo',sourceLabel:'PCCCR_TienDo',items:[]};
  var range=sh.getRange(4,1,last-3,24), values=range.getValues(), formulas=range.getFormulas();
  var stations=['Gia Huynh','Núi Le','Trản Táo','Lán Cát','Gia Phu','Đầm Voi'];
  function groupForRow_(sheetRow) {
    if(sheetRow===4)return 'Ký cam kết PCCCR';
    if((sheetRow>=7&&sheetRow<=15)||(sheetRow>=27&&sheetRow<=32))return 'Làm đường băng';
    if((sheetRow>=17&&sheetRow<=22)||(sheetRow>=34&&sheetRow<=36))return 'Hạ cấp thực bì';
    if(sheetRow===24||sheetRow===25)return 'Xử lý khu vực có nguy cơ cháy lan';
    return '';
  }
  for(var i=0;i<values.length;i++) {
    var sheetRow=i+4, group=groupForRow_(sheetRow), row=values[i], formulaRow=formulas[i];
    if(!group || !String(row[1]||'').trim())continue;
    var hasSubtotalFormula=false;
    for(var j=0;j<6;j++) {
      var base=6+j*3;
      if(formulaRow[base] || formulaRow[base+1]) { hasSubtotalFormula=true; break; }
    }
    if(hasSubtotalFormula)continue;
    var province=sheetRow<=25?'Đồng Nai':'Lâm Đồng';
    for(var k=0;k<6;k++) {
      var c=6+k*3, plan=Number(row[c]||0), done=Number(row[c+1]||0);
      if(!isFinite(plan))plan=0;if(!isFinite(done))done=0;
      items.push({
        tinh:province,phanTruong:stations[k],nhomCongViec:group,
        hangMuc:String(row[1]||''),dvt:String(row[2]||'Ha'),
        keHoach:plan,thucHien:done,conLai:Math.max(plan-done,0),
        tyLe:plan?Math.round(done/plan*1000)/10:0
      });
    }
  }
  return {ok:true,source:'PCCCR_TienDo',sourceLabel:'PCCCR_TienDo (tương thích bảng cũ)',items:items};
}

