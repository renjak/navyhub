// DEMO dataset + mocked Supabase for promo screen recordings. All values are fictional ("Data simulasi").
const UID = '11111111-1111-4111-8111-111111111111', UNIT = '22222222-2222-4222-8222-222222222222';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 * 7 })}.demo`;
const now = new Date(), iso = d => d.toISOString();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'admin@demo.alnav', app_metadata: { provider: 'email' }, user_metadata: {} };
const ALL = ['I', 'III', 'IV', 'V', 'VIII', 'IX'];
const profile = { id: UID, full_name: 'Officer', rank_title: '', unit_id: UNIT, role: 'admin', is_active: true, department_code: null, is_department_head: false, can_access_class_v: true, stock_classes: ALL };
const accounts = [profile,
  { id: 'p2', full_name: 'Komandan Demo', rank_title: 'Mayor Laut', role: 'commander', is_active: true, department_code: null, is_department_head: false, stock_classes: ALL },
  { id: 'p3', full_name: 'Perwira Operasi Demo', rank_title: 'Lettu Laut', role: 'officer', is_active: true, department_code: 'OPS', is_department_head: true, stock_classes: ['I', 'III', 'IV', 'V'] },
  { id: 'p4', full_name: 'Perwira Mesin Demo', rank_title: 'Letda Laut', role: 'officer', is_active: true, department_code: 'SIN', is_department_head: true, stock_classes: ['I', 'III', 'IX'] },
  { id: 'p5', full_name: 'Bintara Logistik Demo', rank_title: 'Serka', role: 'operator', is_active: true, department_code: 'LOG', is_department_head: false, stock_classes: ['I', 'III', 'IV', 'VIII'] },
  { id: 'p6', full_name: 'Tamtama Elektronika Demo', rank_title: 'Kopda', role: 'viewer', is_active: true, department_code: 'EKA', is_department_head: false, stock_classes: ['I'] }];
const ranks = ['Letda Laut', 'Serka', 'Sertu', 'Kopda', 'Koptu', 'Kld', 'Klk', 'Serda', 'Pelda', 'Kopka', 'Klk', 'Kld'];
const posn = ['Perwira Operasi', 'Juru Mesin', 'Juru Radar', 'Juru Mudi', 'Juru Listrik', 'Juru Masak', 'Juru Tembak', 'Juru Komunikasi', 'Juru Kesehatan', 'Juru Mesin', 'Juru Mudi', 'Juru Bahari'];
const deps = ['OPS', 'SIN', 'EKA', 'OPS', 'EKA', 'LOG', 'OPS', 'EKA', 'LOG', 'SIN', 'OPS', 'OPS'];
const personnel = ranks.map((r, i) => ({ id: 'per' + i, unit_id: UNIT, roster_period: today, sequence_no: i + 1, full_name: 'Personel Demo ' + String(i + 1).padStart(2, '0'), rank_title: r, nrp: 'DEMO-' + String(101 + i), position: posn[i], department_code: deps[i], has_nrp: true, created_at: iso(now), updated_at: iso(now) }));
const inv = [
  { id: 'i1', item_code: 'III-01', item_name: 'HSD', category: 'BBM', supply_class: 'III', department_code: 'LOG', capacity_liters: 20000, stock_ready: 12850, stock_unready: 0, unit_of_measure: 'Liter', is_active: true, updated_at: iso(now) },
  { id: 'i2', item_code: 'I-01', item_name: 'Air Tawar', category: 'Air Tawar', supply_class: 'I', department_code: 'LOG', capacity_liters: 8000, stock_ready: 5620, stock_unready: 0, unit_of_measure: 'Liter', is_active: true, updated_at: iso(now) },
  { id: 'i3', item_code: 'IV-01', item_name: 'Selang pemadam', category: 'Class IV · Damage Control', supply_class: 'IV', department_code: 'OPS', stock_ready: 6, stock_unready: 0, unit_of_measure: 'Unit', is_active: true, updated_at: iso(now) },
  { id: 'i4', item_code: 'VIII-01', item_name: 'Kotak P3K', category: 'Class VIII · Medical Stores', supply_class: 'VIII', department_code: 'LOG', stock_ready: 4, stock_unready: 0, unit_of_measure: 'Unit', is_active: true, updated_at: iso(now) },
  { id: 'i5', item_code: 'IX-01', item_name: 'Filter oli mesin utama', category: 'Class IX · Spare Parts', supply_class: 'IX', department_code: 'SIN', stock_ready: 8, stock_unready: 0, unit_of_measure: 'Unit', is_active: true, updated_at: iso(now) }];
const mov = [{ id: 'm1', unit_id: UNIT, item_id: 'i1', movement_type: 'outbound', quantity: 640, movement_date: today, condition_status: 'not_applicable', notes: 'Pemakaian harian (demo)', recorded_by: UID, created_at: iso(now) },
  { id: 'm2', unit_id: UNIT, item_id: 'i2', movement_type: 'inbound', quantity: 1500, movement_date: today, condition_status: 'not_applicable', notes: 'Pengisian di dermaga (demo)', recorded_by: UID, created_at: iso(now) }];
const assets = [{ id: 'a1', asset_code: 'ME-2', asset_name: 'Mesin utama 2', category: 'Mesin', location_label: 'Engine room', condition_label: 'Baik', is_active: true },
  { id: 'a2', asset_code: 'RD-1', asset_name: 'Radar navigasi', category: 'Elektronika', location_label: 'Bridge', condition_label: 'Baik', is_active: true }];
const faults = [{ id: 'f1', asset_id: 'a2', report_date: today, issue_description: '[3D-RADAR] Navigation radar — Medium: tampilan berkedip (demo)', status: 'reported', action_taken: null, created_at: iso(new Date(now - 3600e3)), completed_at: null }];
const track = Array.from({ length: 40 }, (_, i) => ({ position_at: iso(new Date(now - (40 - i) * 60000)), latitude: -5.70 + i * 0.0025, longitude: 107.80 + i * 0.004, speed_knots: 11.5, course_degrees: 58, source: 'onboard_gps', accuracy_m: 5, satellites: 11 }));
const order = { id: 'o1', unit_id: UNIT, activity_date: today, duty_officer: 'Letda Laut (P) Perwira Demo', duty_officer_nrp: 'DEMO-101', duty_division: 'Jaga Darat', duty_nco: 'Serka Bintara Demo, Kls Bintara Demo', duty_messenger: 'Kld Caraka Demo', duty_attire: 'PDL + Baret', situation: 'Kapal sandar di dermaga (data simulasi)', readiness_level: 'Tingkat III', main_task: 'Binpang / Tapkonis', source_file: 'PHST-DEMO.docx' };
const C = [['05:30', 'Selesai waktu istirahat malam'], ['07:00', 'Apel pagi'], ['08:00', 'Upacara penaikan bendera'], ['08:00', 'Pemeriksaan alat teknis dan senjata'], ['10:00', 'Waktu istirahat minum'], ['14:00', 'Apel siang'], ['16:00', 'Selesai istirahat siang'], ['18:00', 'Upacara penurunan bendera'], ['19:00', 'Apel divisi jaga'], ['20:00', 'Penempatan penjagaan'], ['21:00', 'Ronda malam'], ['22:00', 'Pembatasan lampu penerangan']];
const checks = C.map(([t, a], i) => ({ id: 'c' + i, sequence_no: i + 1, scheduled_time: t + ':00', activity_text: a, result: i < 4 ? 'completed' : 'pending', execution_notes: null, checked_at: i < 4 ? iso(new Date(now - (8 - i) * 3600e3)) : null }));
const logs = [
  { category: 'A. SITUASI', title: 'Posisi', description: 'Kapal sandar di dermaga (data simulasi)', created_at: iso(now) },
  { category: 'A. SITUASI', title: 'Tingkat kesiagaan', description: 'Tingkat III', created_at: iso(now) },
  { category: 'B. TUGAS POKOK', title: 'Tugas Pokok', description: 'Binpang / Tapkonis', created_at: iso(now) },
  { category: 'D. KHUSUS', title: 'OPS', description: 'Kegiatan:\n• Olahraga pagi di geladak', created_at: iso(now) },
  { category: 'D. KHUSUS', title: 'SIN', description: 'Kegiatan:\n• Perawatan mesin bantu', created_at: iso(now) },
  { category: 'F. LAIN-LAIN', title: 'Waspada terhadap tamu yang keluar masuk', description: '', created_at: iso(now) },
  { category: 'F. LAIN-LAIN', title: 'Tingkatkan kewaspadaan bahaya kebakaran', description: '', created_at: iso(new Date(now - 1000)) }];
const rot = [{ watch_code: 'PH-MH', division: 'A', set_by: 'p3', updated_at: iso(now) }, { watch_code: 'PT-DH', division: 'B', set_by: 'p3', updated_at: iso(now) }, { watch_code: 'SH-LM', division: 'C', set_by: 'p3', updated_at: iso(now) }];
const reports = Array.from({ length: 5 }, (_, i) => { const d = new Date(now - (i + 1) * 864e5); const ds = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d); return { id: 'r' + i, unit_id: UNIT, duty_date: ds, status: i ? 'approved' : 'submitted', approved_at: i ? iso(d) : null, approved_by: i ? 'p2' : null, created_by: 'p3', report_data: { watch_assignment: { new_watch_name: 'Perwira Demo', new_watch_rank: 'Letda Laut' }, activity_logs: [] }, created_at: iso(d) }; });
function tables() {
  return { profiles: accounts, personnel, personnel_directory: personnel, inventory_items: inv, stock_movements: mov, maintenance_assets: assets, maintenance_records: faults,
    vessel_gps_positions: [...track].reverse(), phst_daily_orders: [order], phst_checklist_items: checks, activity_logs: logs, sea_watch_rotations: rot, daily_watch_reports: reports,
    daily_watch_assignments: [], checklists: [], checklist_items: [], checklist_runs: [], checklist_responses: [], departments: [], units: [{ id: UNIT, name: 'KRI ALAMANG-644' }] };
}
async function setup(ctx) {
  const T = tables();
  await ctx.addInitScript(s => { localStorage.setItem('sb-mock-auth-token', s); sessionStorage.setItem('alnav-intro-seen', '1'); }, JSON.stringify({ access_token: tok, refresh_token: 'r', token_type: 'bearer', expires_in: 604800, expires_at: Math.floor(Date.now() / 1000) + 604800, user }));
  await ctx.route('https://mock.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), obj = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    if (url.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: user });
    if (url.pathname.startsWith('/functions/')) return route.fulfill({ json: { success: true } });
    const t = (url.pathname.match(/\/rest\/v1\/(?:rpc\/)?([a-z_]+)/) || [])[1]; if (!t) return route.fulfill({ json: {} });
    let rows = T[t] || [];
    if (m === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-expose-headers': 'Content-Range', 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' }, body: '' });
    if (m === 'POST' && t === 'maintenance_records') { const b = JSON.parse(req.postData() || '{}'); const row = Array.isArray(b) ? b[0] : b; T.maintenance_records = [{ id: 'f' + Date.now(), status: 'reported', created_at: new Date().toISOString(), ...row }, ...T.maintenance_records]; return route.fulfill({ status: 201, json: obj ? T.maintenance_records[0] : [T.maintenance_records[0]] }); }
    if (m === 'PATCH' && t === 'phst_checklist_items') { const b = JSON.parse(req.postData() || '{}'); const id = (url.searchParams.get('id') || '').replace('eq.', ''); T.phst_checklist_items = T.phst_checklist_items.map(c => c.id === id ? { ...c, ...b } : c); return route.fulfill({ status: 204, body: '' }); }
    if (m !== 'GET' && m !== 'POST') return route.fulfill({ status: 204, body: '' });
    if (m === 'POST' && !url.pathname.includes('/rpc/')) return route.fulfill({ status: 201, json: [] });
    const idf = url.searchParams.get('id'); if (idf && idf.startsWith('eq.')) rows = rows.filter(r => r.id === idf.slice(3));
    const lim = Number(url.searchParams.get('limit') || 0); if (lim) rows = rows.slice(0, lim);
    if (t === 'profiles' && obj) return route.fulfill({ json: idf ? (rows[0] || profile) : profile });
    if (obj) return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    return route.fulfill({ json: rows, headers: { 'access-control-expose-headers': 'Content-Range', 'content-range': rows.length ? `0-${rows.length - 1}/${(T[t] || []).length}` : '*/0' } });
  });
  await ctx.route('**/api/gps', r => r.fulfill({ json: { ok: true, received_at: new Date().toISOString() } }));
}
module.exports = { setup };
