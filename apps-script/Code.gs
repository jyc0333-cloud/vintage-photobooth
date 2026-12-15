/**
 * 메리 빈티지 포토부스 — 사진 저장(QR) + 이메일 발송 서버
 * 선생님 구글 계정에서 무료로 돌아가요.
 *
 * 처음 한 번:
 *   1) 위쪽 함수 목록에서 setup 을 고르고 [실행] → 권한 허용
 *   2) [배포] → [새 배포] → 유형: 웹 앱
 *        실행 계정: 나 / 액세스 권한: 모든 사용자 → 배포
 *   3) 나온 웹 앱 URL(…/exec)을 포토부스 설정의 '연결 주소'에 넣기
 */

const FOLDER_NAME = '메리 빈티지 포토부스';
const KEEP_DAYS = 7;          // 이 날짜가 지나면 사진 자동 삭제(휴지통)
const DAILY_MAIL_LIMIT = 90;  // 하루 최대 발송 수(일반 Gmail 한도 100통)
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping') {
    return json_({ ok: true, quota: Math.min(MailApp.getRemainingDailyQuota(), DAILY_MAIL_LIMIT - sentToday_()) });
  }
  return json_({ ok: false, error: '알 수 없는 요청이에요' });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action === 'save') return json_(save_(body));
    if (body.action === 'email') return json_(email_(body));
    return json_({ ok: false, error: '알 수 없는 요청이에요' });
  } catch (err) {
    return json_({ ok: false, error: '서버 오류: ' + err.message });
  }
}

function save_(b) {
  if (!b.image || typeof b.image !== 'string') return { ok: false, error: '사진이 비어 있어요' };
  const bytes = Utilities.base64Decode(b.image);
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: '사진이 너무 커요' };
  const name = String(b.name || 'merry-vintage.jpg').replace(/[^\w.\-]/g, '_').slice(0, 80);
  const file = folder_().createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
  let shared = true;
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    shared = false; // 학교 계정 정책으로 링크 공유가 막힌 경우
  }
  return { ok: true, id: file.getId(), shared: shared };
}

function email_(b) {
  const to = String(b.to || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 120) return { ok: false, error: '이메일 주소를 확인해 주세요' };
  const file = boothFile_(b.id);
  if (!file) return { ok: false, error: '사진을 찾을 수 없어요' };
  if (sentToday_() >= DAILY_MAIL_LIMIT || MailApp.getRemainingDailyQuota() < 1) {
    return { ok: false, error: '오늘 보낼 수 있는 메일을 다 썼어요. QR로 받아 주세요' };
  }
  const blob = file.getBlob().setName('merry-vintage-4cut.jpg');
  const html =
    '<div style="background:#1e3d2b;padding:28px 16px;font-family:\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif">' +
      '<div style="max-width:420px;margin:0 auto;background:#f6eedb;border-radius:16px;padding:24px;text-align:center;color:#2b2018">' +
        '<div style="font-family:Georgia,serif;font-style:italic;font-weight:700;font-size:30px;color:#a32a2f">Merry Christmas</div>' +
        '<p style="margin:10px 0 18px;font-size:15px;line-height:1.6">메리 빈티지 포토부스에서 찍은 네컷 사진이에요.<br>원본 파일은 첨부 파일로도 들어 있어요.</p>' +
        '<img src="cid:photo" alt="네컷 사진" style="max-width:100%;width:300px;display:block;margin:0 auto;box-shadow:0 8px 20px rgba(0,0,0,.3)">' +
        '<p style="margin:18px 0 0;font-size:13px;color:#77664f">즐거운 크리스마스 보내세요!</p>' +
      '</div>' +
    '</div>';
  MailApp.sendEmail({
    to: to,
    subject: '🎄 메리 빈티지 네컷 사진이 도착했어요',
    name: '메리 빈티지 포토부스',
    htmlBody: html,
    inlineImages: { photo: blob },
    attachments: [blob]
  });
  bumpSent_();
  return { ok: true };
}

/** 포토부스 폴더 안의 파일만 허용 */
function boothFile_(id) {
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(String(id || ''))) return null;
  try {
    const file = DriveApp.getFileById(id);
    const fid = folder_().getId();
    const parents = file.getParents();
    while (parents.hasNext()) if (parents.next().getId() === fid) return file;
  } catch (err) {}
  return null;
}

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('folderId');
  if (saved) {
    try { return DriveApp.getFolderById(saved); } catch (err) {}
  }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('folderId', folder.getId());
  return folder;
}

function dayKey_() { return 'mail_' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd'); }
function sentToday_() { return Number(PropertiesService.getScriptProperties().getProperty(dayKey_()) || 0); }
function bumpSent_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const p = PropertiesService.getScriptProperties();
    p.setProperty(dayKey_(), String(sentToday_() + 1));
  } finally { lock.releaseLock(); }
}

/** 매일 새벽: KEEP_DAYS 지난 사진을 휴지통으로 */
function cleanup() {
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const files = folder_().getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getDateCreated().getTime() < cutoff) f.setTrashed(true);
  }
  const p = PropertiesService.getScriptProperties();
  p.getKeys().forEach(function (k) { if (k.indexOf('mail_') === 0 && k !== dayKey_()) p.deleteProperty(k); });
}

/** 처음 한 번 실행: 권한 허용 + 폴더 만들기 + 자동 삭제 예약 */
function setup() {
  folder_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'cleanup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cleanup').timeBased().everyDays(1).atHour(3).create();
  MailApp.getRemainingDailyQuota();
  Logger.log('준비 완료! 이제 [배포] → [새 배포]로 웹 앱을 만들어 주세요.');
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
