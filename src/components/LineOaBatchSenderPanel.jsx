import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  MessageCircle, CheckSquare, Square, Send, RefreshCw, Copy, ExternalLink,
  Search, CheckCircle2, Clock, AlertCircle, Save, Eye, X
} from 'lucide-react';
import { formatCurrency } from '../utils/bahtText.js';

export default function LineOaBatchSenderPanel({
  zones = [],
  billingMonth,
  billingYearBe,
  showToast
}) {
  const [loading, setLoading] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [data, setData] = useState({
    line_oa_configured: false,
    summary: { total_rooms: 0, recorded_count: 0, with_line_count: 0, sent_count: 0, prepared_count: 0 },
    items: [],
    dispatch_logs: []
  });

  const [zoneFilter, setZoneFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRooms, setSelectedRooms] = useState([]);
  const [sendMode, setSendMode] = useState('flex'); // 'flex' | 'text'
  const [customFooter, setCustomFooter] = useState('โอนแล้วกรุณาส่งสลิปกลับมาในแชทนี้ได้เลยครับ');

  // Inline LINE ID editor state: { [tenantId]: { line_id, line_user_id } }
  const [editingLine, setEditingLine] = useState({});
  const [savingLineId, setSavingLineId] = useState('');

  // Batch results & preview modal
  const [batchResult, setBatchResult] = useState(null);
  const [previewRoom, setPreviewRoom] = useState(null);

  const fetchLineRooms = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        billing_month: billingMonth,
        billing_year_be: String(billingYearBe)
      });
      const res = await fetch(`/api/line/rooms-status?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'โหลดข้อมูล LINE OA ไม่สำเร็จ');
      setData(json);

      // Default select all recorded non-vacant rooms (or all non-vacant rooms if none recorded yet)
      const activeItems = (json.items || []).filter((i) => !i.is_vacant);
      const recorded = activeItems.filter((i) => i.is_recorded);
      setSelectedRooms((recorded.length > 0 ? recorded : activeItems).map((i) => i.room_number));
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [billingMonth, billingYearBe]);

  useEffect(() => {
    fetchLineRooms();
    setBatchResult(null);
  }, [fetchLineRooms]);

  const filteredItems = useMemo(() => {
    return (data.items || []).filter((it) => {
      if (zoneFilter && it.zone !== zoneFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          (it.room_number || '').toLowerCase().includes(q) ||
          (it.tenant_name || '').toLowerCase().includes(q) ||
          (it.tenant_line_id || '').toLowerCase().includes(q) ||
          (it.tenant_phone || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data.items, zoneFilter, searchQuery]);

  const toggleRoom = (roomNumber) => {
    setSelectedRooms((prev) =>
      prev.includes(roomNumber) ? prev.filter((r) => r !== roomNumber) : [...prev, roomNumber]
    );
  };

  const selectAllFiltered = () => {
    setSelectedRooms(filteredItems.filter((i) => !i.is_vacant).map((i) => i.room_number));
  };
  const selectRecorded = () => {
    setSelectedRooms(filteredItems.filter((i) => i.is_recorded && !i.is_vacant).map((i) => i.room_number));
  };
  const selectWithLine = () => {
    setSelectedRooms(filteredItems.filter((i) => i.has_line_contact && !i.is_vacant).map((i) => i.room_number));
  };
  const selectUnsent = () => {
    setSelectedRooms(filteredItems.filter((i) => !i.is_vacant && !i.last_dispatch).map((i) => i.room_number));
  };
  const clearSelection = () => setSelectedRooms([]);

  const handleSaveInlineLineContact = async (item) => {
    if (!item.tenant_id) return;
    const draft = editingLine[item.tenant_id] || {
      line_id: item.tenant_line_id || '',
      line_user_id: item.tenant_line_user_id || ''
    };
    setSavingLineId(item.tenant_id);
    try {
      const res = await fetch(`/api/tenants/${item.tenant_id}/line-contact`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft)
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'บันทึก LINE ID ไม่สำเร็จ');
      if (showToast) showToast(`บันทึก LINE ของห้อง ${item.room_number} (${item.tenant_name}) เรียบร้อย`);
      setEditingLine((prev) => {
        const next = { ...prev };
        delete next[item.tenant_id];
        return next;
      });
      await fetchLineRooms();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setSavingLineId('');
    }
  };

  const handleDispatchBatch = async () => {
    if (selectedRooms.length === 0) {
      if (showToast) showToast('กรุณาติ๊กเลือกอย่างน้อย 1 ห้องก่อนส่ง LINE OA', 'error');
      return;
    }
    setDispatching(true);
    try {
      const res = await fetch('/api/line/dispatch-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billing_month: billingMonth,
          billing_year_be: billingYearBe,
          room_numbers: selectedRooms,
          send_mode: sendMode,
          custom_footer: customFooter
        })
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'ส่ง LINE OA ไม่สำเร็จ');
      setBatchResult(out);
      if (showToast) {
        showToast(
          out.sent_count > 0
            ? `ส่งบิลผ่าน LINE OA API สำเร็จ ${out.sent_count} ห้อง (Template พร้อมแชร์ ${out.template_ready_count} ห้อง)`
            : `เตรียมข้อความแจ้งบิล LINE OA ครบ ${out.total_selected} ห้อง และบันทึกลง Log เรียบร้อย!`
        );
      }
      await fetchLineRooms();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setDispatching(false);
    }
  };

  const copyText = async (txt, label = '') => {
    try {
      await navigator.clipboard.writeText(txt);
      if (showToast) showToast(`คัดลอกข้อความบิล${label ? ` ห้อง ${label}` : ''} เรียบร้อย!`);
    } catch {
      if (showToast) showToast('ไม่สามารถคัดลอกอัตโนมัติได้', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Status & Mode Header */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#06C755]" />
                <span>ส่งแจ้งบิลผ่าน LINE OA (เลือกทั้งหมด หรือ ติ๊กเลือกเฉพาะห้อง)</span>
              </h3>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                data.line_oa_configured
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}>
                {data.line_oa_configured ? '✓ เชื่อม LINE Messaging API แล้ว' : 'โหมด Template & Share (รองรับต่อ LINE OA API)'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              ดึงข้อมูลบิลและรายชื่อผู้เช่างวด <strong>{billingMonth} {billingYearBe}</strong> จากฐานข้อมูล <code>dorm_imsook</code> — หากเพิ่ม <code>LINE_CHANNEL_ACCESS_TOKEN</code> และกรอก <code>LINE User ID (U...)</code> ระบบจะ Push ส่งอัตโนมัติทันที
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fetchLineRooms}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>รีเฟรชข้อมูล</span>
            </button>
            <button
              type="button"
              disabled={dispatching || selectedRooms.length === 0}
              onClick={handleDispatchBatch}
              className="px-5 py-2.5 rounded-2xl bg-[#06C755] hover:brightness-95 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-md cursor-pointer flex items-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>
                {dispatching
                  ? 'กำลังส่งรายการ LINE OA...'
                  : `ส่งบิล LINE OA (${selectedRooms.length} ห้องที่เลือก)`}
              </span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-slate-500 font-bold">ห้องทั้งหมด</div>
            <div className="text-lg font-black text-slate-900 mt-0.5">{data.summary?.total_rooms || 0} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-blue-50 border border-blue-200 p-3">
            <div className="text-blue-700 font-bold">ติ๊กเลือกอยู่</div>
            <div className="text-lg font-black text-[#0066EE] mt-0.5">{selectedRooms.length} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
            <div className="text-emerald-700 font-bold">มีข้อมูล LINE แล้ว</div>
            <div className="text-lg font-black text-emerald-700 mt-0.5">{data.summary?.with_line_count || 0} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-teal-50 border border-teal-200 p-3">
            <div className="text-teal-700 font-bold">ส่งผ่าน API แล้ว</div>
            <div className="text-lg font-black text-teal-800 mt-0.5">{data.summary?.sent_count || 0} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
            <div className="text-amber-800 font-bold">สร้าง Template เดือนนี้</div>
            <div className="text-lg font-black text-amber-900 mt-0.5">{data.summary?.prepared_count || 0} ห้อง</div>
          </div>
        </div>

        {/* Dispatch Options + Quick Selection Toolbar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-slate-700">รูปแบบส่ง:</span>
            <button
              type="button"
              onClick={() => setSendMode('flex')}
              className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                sendMode === 'flex' ? 'bg-[#06C755] text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              Flex การ์ดบิล
            </button>
            <button
              type="button"
              onClick={() => setSendMode('text')}
              className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                sendMode === 'text' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              ข้อความ Text
            </button>
          </div>
          <div className="lg:col-span-8 flex items-center gap-2">
            <span className="font-bold text-slate-600 shrink-0">ข้อความท้ายบิล:</span>
            <input
              value={customFooter}
              onChange={(e) => setCustomFooter(e.target.value)}
              className="flex-1 border border-slate-300 rounded-xl px-3 py-1.5 bg-white font-semibold"
              placeholder="เช่น กรุณาชำระภายในวันที่ 5 ของเดือน..."
            />
          </div>
        </div>

        {/* Filter & Multi-Select Buttons */}
        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={selectAllFiltered} className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold cursor-pointer">
              ✓ เลือกทั้งหมด ({filteredItems.filter((i) => !i.is_vacant).length})
            </button>
            <button type="button" onClick={selectRecorded} className="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-extrabold cursor-pointer">
              เฉพาะห้องที่จดบิลแล้ว
            </button>
            <button type="button" onClick={selectWithLine} className="px-2.5 py-1.5 rounded-xl bg-[#06C755] text-white font-extrabold cursor-pointer">
              เฉพาะห้องที่มี LINE
            </button>
            <button type="button" onClick={selectUnsent} className="px-2.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-extrabold cursor-pointer">
              เฉพาะห้องที่ยังไม่ส่ง
            </button>
            <button type="button" onClick={clearSelection} className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold cursor-pointer">
              ล้างการเลือก
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white font-bold"
            >
              <option value="">ทุกโซน ({zones.length})</option>
              {zones.map((z) => (
                <option key={z.id || z.name} value={z.name}>{z.name}</option>
              ))}
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาห้อง / ชื่อ / LINE..."
                className="pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl bg-white w-48 font-semibold"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Room Selection & Inline LINE Contact Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th className="p-3 text-center w-10">เลือก</th>
                <th className="p-3">ห้อง / โซน</th>
                <th className="p-3">ผู้เช่า &amp; เบอร์โทร</th>
                <th className="p-3">LINE ID / LINE User ID (แก้ไขได้ทันที)</th>
                <th className="p-3 text-right">ยอดบิล ({billingMonth})</th>
                <th className="p-3 text-center">สถานะ LINE เดือนนี้</th>
                <th className="p-3 text-center">ตัวอย่าง / แชร์</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredItems.map((it) => {
                const isSelected = selectedRooms.includes(it.room_number);
                const draft = editingLine[it.tenant_id];
                const isEditing = Boolean(draft);
                return (
                  <tr key={it.room_number} className={`${isSelected ? 'bg-emerald-50/40' : 'hover:bg-slate-50'} ${it.is_vacant ? 'opacity-60' : ''}`}>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        disabled={it.is_vacant}
                        onClick={() => toggleRoom(it.room_number)}
                        className="cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center"
                        aria-label={`เลือกห้อง ${it.room_number}`}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5 text-[#06C755]" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400" />
                        )}
                      </button>
                    </td>
                    <td className="p-3">
                      <div className="font-extrabold text-slate-900 text-sm">ห้อง {it.room_number}</div>
                      <div className="text-[10px] text-slate-500 font-bold">{it.zone}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-slate-800">
                        {it.is_vacant ? '🏠 ห้องว่าง' : (it.tenant_name || '-')}
                      </div>
                      {it.tenant_phone && <div className="text-[11px] text-slate-500">{it.tenant_phone}</div>}
                    </td>
                    <td className="p-3 min-w-[230px]">
                      {it.tenant_id ? (
                        isEditing ? (
                          <div className="space-y-1">
                            <input
                              value={draft.line_id}
                              onChange={(e) => setEditingLine((p) => ({ ...p, [it.tenant_id]: { ...draft, line_id: e.target.value } }))}
                              placeholder="LINE ID (เช่น @name)"
                              className="w-full border border-emerald-400 rounded-lg px-2 py-1 text-[11px] bg-white"
                            />
                            <div className="flex items-center gap-1">
                              <input
                                value={draft.line_user_id}
                                onChange={(e) => setEditingLine((p) => ({ ...p, [it.tenant_id]: { ...draft, line_user_id: e.target.value } }))}
                                placeholder="LINE User ID (Uxxxx...)"
                                className="flex-1 border border-sky-300 rounded-lg px-2 py-1 text-[11px] bg-white font-mono"
                              />
                              <button
                                type="button"
                                disabled={savingLineId === it.tenant_id}
                                onClick={() => handleSaveInlineLineContact(it)}
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer flex items-center gap-0.5"
                              >
                                <Save className="w-3 h-3" />
                                <span>บันทึก</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className={`font-bold ${it.tenant_line_id ? 'text-emerald-700' : 'text-slate-400'}`}>
                                ID: {it.tenant_line_id || 'ยังไม่ระบุ'}
                              </div>
                              {it.tenant_line_user_id && (
                                <div className="text-[10px] font-mono text-sky-700 truncate max-w-[160px]">
                                  UID: {it.tenant_line_user_id}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingLine((p) => ({
                                  ...p,
                                  [it.tenant_id]: {
                                    line_id: it.tenant_line_id || '',
                                    line_user_id: it.tenant_line_user_id || ''
                                  }
                                }))
                              }
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer shrink-0"
                            >
                              ตั้งค่า LINE
                            </button>
                          </div>
                        )
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <div className="font-black text-slate-900">฿{formatCurrency(it.total_amount)}</div>
                      <div className={`text-[10px] font-bold ${it.is_recorded ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {it.is_vacant ? 'ห้องว่าง' : it.is_recorded ? 'จดบิลแล้ว' : 'ยังไม่จดมิเตอร์'}
                      </div>
                    </td>
                    <td className="p-3 text-center">
                      {it.last_dispatch ? (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          it.last_dispatch.status === 'sent'
                            ? 'bg-emerald-100 text-emerald-800'
                            : it.last_dispatch.status === 'failed'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-sky-100 text-sky-800'
                        }`}>
                          {it.last_dispatch.status === 'sent' ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>ส่ง API แล้ว</span>
                            </>
                          ) : it.last_dispatch.status === 'failed' ? (
                            <>
                              <AlertCircle className="w-3 h-3" />
                              <span>ส่งไม่สำเร็จ</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" />
                              <span>สร้าง Template แล้ว</span>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-semibold">ยังไม่ส่ง</span>
                      )}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => setPreviewRoom(it)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>ดูบิล</span>
                      </button>
                      <a
                        href={it.share_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[#06C755]/15 hover:bg-[#06C755]/25 text-emerald-800 font-extrabold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>แชร์ LINE</span>
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Batch Dispatch Results Drawer */}
      {batchResult && (
        <div className="bg-emerald-50/70 rounded-3xl p-4 sm:p-5 border-2 border-[#06C755]/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-emerald-950">
              ผลลัพธ์การส่งบิล LINE OA ({batchResult.total_selected} ห้อง) — ส่ง API: {batchResult.sent_count} • Template พร้อมแชร์: {batchResult.template_ready_count} • ล้มเหลว: {batchResult.failed_count}
            </h4>
            <button
              type="button"
              onClick={() => setBatchResult(null)}
              className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              ปิดรายงานผล
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(batchResult.results || []).map((r) => (
              <div key={`${r.room_number}-${r.sent_at}`} className="bg-white rounded-2xl p-3 border border-emerald-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900">ห้อง {r.room_number} — {r.tenant_name}</span>
                  <span className="font-black text-emerald-700">฿{formatCurrency(r.total_amount)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyText(r.message_preview, r.room_number)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    <span>คัดลอก</span>
                  </button>
                  <a
                    href={r.share_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-[#06C755] text-white font-extrabold inline-flex items-center gap-1"
                  >
                    <Send className="w-3 h-3" />
                    <span>แชร์เข้า LINE</span>
                  </a>
                  {r.direct_chat_url && (
                    <a
                      href={r.direct_chat_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-bold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>เปิดแชท</span>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Preview Single Room LINE Message Modal */}
      {previewRoom && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
          onClick={() => setPreviewRoom(null)}
        >
          <div className="bg-white rounded-3xl p-5 max-w-lg w-full space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-slate-900 text-sm">
                ตัวอย่างข้อความบิล LINE OA — ห้อง {previewRoom.room_number} ({previewRoom.tenant_name})
              </h4>
              <button onClick={() => setPreviewRoom(null)} className="p-1.5 rounded-lg bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              readOnly
              rows={11}
              value={previewRoom.text_message}
              className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => copyText(previewRoom.text_message, previewRoom.room_number)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>คัดลอกข้อความ</span>
              </button>
              <a
                href={previewRoom.share_url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-[#06C755] text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>ส่งผ่าน LINE Share</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
