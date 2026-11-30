/* BQLRPH Xuân Lộc — ghi nhật ký thao tác người dùng
 * Không ghi nội dung người dùng nhập, mật khẩu, token hoặc query string.
 */
(function (w, d) {
  'use strict';
  if (w.BQLRPHLog) return;

  var API = 'https://script.google.com/macros/s/AKfycbxuJbK3_-8105VI5dWHkQCiR6BKUMmrf1RM33fQ6hbl9OGh06hGBk62shVWX3h2lBJC7g/exec';
  var SESSION_KEY = 'bqlrph_session_v1';
  var currentModule = '';
  var lastPage = '';
  var recent = {};

  function session() {
    try {
      var raw = w.sessionStorage.getItem(SESSION_KEY) || w.localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function moduleName(m) {
    var names = {
      auth:'Tài khoản',admin:'Quản trị',menu:'Trang chủ',qlbvr:'Quản lý bảo vệ rừng',
      lamba:'Đất đai – Lâm bạ',nhao:'Nhà ở',mocgioi:'Mốc giới',
      trongrung:'Trồng và chăm sóc rừng',tasks:'Nhiệm vụ – Gantt',
      tonghop:'Tổng hợp',pcccr:'PCCCR',pdf:'Công cụ PDF',
      thongbao:'Thông báo',phapluat:'Pháp luật',congcu:'Công cụ',
      bando:'Bản đồ',lamnghiep:'Tiện ích lâm nghiệp'
    };
    return names[m] || m || 'Chưa xác định';
  }
  function clean(s, max) {
    return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max || 180);
  }
  function send(action, detail, module) {
    var u = session();
    if (!u || (!u.token && !u.email)) return;
    var page = clean(w.location.pathname, 180);
    var payload = {
      action:'log', token:u.token || '', email:u.email || '', pass:u._pass || u.pass || '',
      logAction:clean(action, 80),
      module:clean(module || currentModule || 'unknown', 80),
      detail:clean(detail, 500),
      location:page + ' · ' + clean(d.title, 120),
      ua:clean(w.navigator && w.navigator.userAgent, 250)
    };
    try {
      w.fetch(API, {
        method:'POST',
        headers:{'Content-Type':'text/plain;charset=utf-8'},
        body:JSON.stringify(payload),
        redirect:'follow',
        keepalive:true
      }).catch(function(){});
    } catch (e) {}
  }
  function label(el) {
    if (!el) return '';
    var s = el.getAttribute('data-log-label') || el.getAttribute('aria-label') ||
      el.getAttribute('title') || el.innerText || el.textContent || el.value || el.id || el.name || el.tagName;
    return clean(s, 160);
  }
  function once(key) {
    var now = Date.now();
    if (recent[key] && now - recent[key] < 900) return false;
    recent[key] = now;
    return true;
  }

  w.BQLRPHLog = {
    page:function(module) {
      currentModule = module || currentModule || 'unknown';
      var key = w.location.pathname + '|' + currentModule;
      if (lastPage === key) return;
      lastPage = key;
      send('Mở phân hệ', 'Truy cập trang ' + moduleName(currentModule), currentModule);
    },
    action:function(module, action, detail) {
      currentModule = module || currentModule || 'unknown';
      send(action || 'Thao tác', detail || '', currentModule);
    },
    event:function(action, detail) {
      send(action, detail, currentModule);
    }
  };

  // Ghi nhận thao tác thực tế qua nút, liên kết, biểu mẫu và lựa chọn.
  d.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('button,a,[role="button"]') : null;
    if (!el || el.disabled || el.closest('#activityLogBox')) return;
    var inlineAction = el.getAttribute('onclick') || '';
    // Các thao tác quản trị tài khoản đã được Apps Script ghi log sau khi xử lý thành công.
    if (currentModule === 'admin' && /doApprove|doReject|doDisable|doSavePerms|doResetPass/.test(inlineAction)) return;
    var text = label(el);
    if (!text || !once('click|' + currentModule + '|' + (el.id || text))) return;
    var href = el.getAttribute('href') || '';
    var detail = (el.tagName === 'A' ? 'Mở liên kết: ' : 'Nhấn nút: ') + text;
    if (href && !/^javascript:/i.test(href)) detail += ' → ' + clean(href.split('?')[0], 160);
    send(el.tagName === 'A' ? 'Điều hướng' : 'Nhấn thao tác', detail, currentModule);
  }, true);

  d.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !/^(SELECT|INPUT)$/.test(el.tagName)) return;
    if (el.type === 'password' || el.type === 'text' || el.type === 'email' || el.type === 'number' || el.tagName === 'TEXTAREA') return;
    var field = clean(el.getAttribute('aria-label') || el.name || el.id || (el.closest('label') && el.closest('label').innerText) || el.tagName, 100);
    var val = el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 'Bật/chọn' : 'Tắt/bỏ chọn') : 'Đổi lựa chọn';
    if (once('change|' + currentModule + '|' + field)) send('Thay đổi thiết lập', field + ': ' + val, currentModule);
  }, true);

  d.addEventListener('submit', function (e) {
    var f = e.target;
    var formName = clean(f.getAttribute('aria-label') || f.id || f.getAttribute('name') || 'Biểu mẫu', 100);
    send('Gửi biểu mẫu', 'Gửi ' + formName, currentModule);
  }, true);
})(window, document);
