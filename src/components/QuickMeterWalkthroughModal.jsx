import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Footprints, X, ChevronLeft, ChevronRight, Save, AlertTriangle, CheckCircle2, DoorOpen, Droplets, Zap
} from 'lucide-react';
import { formatCurrency } from '../utils/bahtText.js';

export default function QuickMeterWalkthroughModal({
  isOpen,
  onClose,
  allRooms = [],
  billingMonth,
  billingYearBe,
  isPeriodLocked = false,
  onSaved,
  showToast
}) {
  const [onlyPending, setOnlyPending] = useState(true);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [waterCurr, setWaterCurr] = useState('');
  const [electricCurr, setElectricCurr] = useState('');
  const [saving, setSaving] = useState(false);
  const waterInputRef = useRef(null);
  const elecInputRef = useRef(null);

  const queue = useMemo(() => {
    const sorted = [...allRooms].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
    if (!onlyPending) return sorted;
    return sorted.filter((r) => !r.is_recorded && !r.is_vacant);
  }, [allRooms, onlyPending]);

  const currentRoom = queue[currentIdx] || null;

  useEffect(() => {
    if (!isOpen) return;
    if (currentIdx >= queue.length && queue.length > 0) {
      setCurrentIdx(0);
    }
  }, [isOpen, queue.length, currentIdx]);

  useEffect(() => {
    if (!isOpen || !currentRoom) return;
    setWaterCurr(currentRoom.water_curr || '');
    setElectricCurr(currentRoom.electric_curr || '');
    setTimeout(() => {
      if (currentRoom.water_calc_type === 'meter' && waterInputRef.current) {
        waterInputRef.current.focus();
      } else if (elecInputRef.current) {
        elecInputRef.current.focus();
      }
    }, 80);
  }, [isOpen, currentRoom?.room_number]);

  if (!isOpen) return null;

  const isMeterWater = currentRoom?.water_calc_type === 'meter';
  const wPrev = parseFloat(currentRoom?.water_prev);
  const wCurrNum = parseFloat(waterCurr);
  const wUnits = isMeterWater && !isNaN(wPrev) && !isNaN(wCurrNum) ? wCurrNum - wPrev : 0;
  const wNegative = isMeterWater && waterCurr !== '' && !isNaN(wPrev) && !isNaN(wCurrNum) && wCurrNum < wPrev;
  const wRate = Number(currentRoom?.water_unit_price ?? 10);
  const wTotal = isMeterWater ? Math.max(0, wUnits) * wRate : Number(currentRoom?.water_total ?? 0);

  const ePrev = parseFloat(currentRoom?.electric_prev);
  const eCurrNum = parseFloat(electricCurr);
  const eUnits = !isNaN(ePrev) && !isNaN(eCurrNum) ? eCurrNum - ePrev : 0;
  const eNegative = electricCurr !== '' && !isNaN(ePrev) && !isNaN(eCurrNum) && eCurrNum < ePrev;
  const eSpike = eUnits > 250;
  const eRate = Number(currentRoom?.electric_unit_price ?? 8);
  const eTotal = Math.max(0, eUnits) * eRate;

  const roomRate = Number(currentRoom?.room_rate ?? 0);
  const totalEst = roomRate + wTotal + eTotal + Number(currentRoom?.other_amount || 0) - Number(currentRoom?.deposit_deduction || 0);

  const handleSaveAndNext = async (markVacant = false) => {
    if (!currentRoom) return;
    if (isPeriodLocked) {
      if (showToast) showToast(`งวด ${billingMonth} ${billingYearBe} ถูกล็อกปิดงวดแล้ว ไม่สามารถบันทึกได้`, 'error');
      return;
    }
    if (!markVacant && (wNegative || eNegative)) {
      if (showToast) showToast('เลขมิเตอร์หลังจดน้อยกว่าเลขครั้งก่อน กรุณาตรวจสอบอีกครั้ง', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = markVacant
        ? {
            ...currentRoom,
            billing_month: billingMonth,
            billing_year_be: billingYearBe,
            occupancy_status: 'vacant',
            note_status: 'vacant',
            room_rate: 0,
            water_total: 0,
            sync_to_invoice: false
          }
        : {
            ...currentRoom,
            billing_month: billingMonth,
            billing_year_be: billingYearBe,
            occupancy_status: 'occupied',
            water_curr: isMeterWater ? waterCurr : '',
            electric_curr: electricCurr,
            sync_to_invoice: true
          };

      const res = await fetch('/api/meter-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'บันทึกไม่สำเร็จ');

      if (showToast) {
        showToast(
          markVacant
            ? `กำหนดห้อง ${currentRoom.room_number} เป็นห้องว่างเดือน ${billingMonth} แล้ว`
            : `บันทึกห้อง ${currentRoom.room_number} (฿${formatCurrency(totalEst)}) เรียบร้อย`
        );
      }

      if (onSaved) await onSaved();
      if (!onlyPending) {
        if (currentIdx + 1 < queue.length) setCurrentIdx((i) => i + 1);
        else onClose();
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[95vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-600 via-[#0066EE] to-cyan-500 text-white px-5 py-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <Footprints className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold truncate">
                โหมดเดินจดมิเตอร์หน้างาน (Walk-Through)
              </h3>
              <p className="text-xs text-blue-100">
                งวด {billingMonth} {billingYearBe} • คงเหลือในคิว {queue.length} ห้อง
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Queue Filter & Progress */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setOnlyPending(true);
                setCurrentIdx(0);
              }}
              className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                onlyPending ? 'bg-[#0066EE] text-white' : 'bg-white border border-slate-300 text-slate-700'
              }`}
            >
              เฉพาะห้องที่ยังไม่จด
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyPending(false);
                setCurrentIdx(0);
              }}
              className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                !onlyPending ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'
              }`}
            >
              เดินครบทุกห้อง ({allRooms.length})
            </button>
          </div>
          {queue.length > 0 && (
            <span className="font-black text-[#0066EE]">
              ลำดับ {Math.min(currentIdx + 1, queue.length)} / {queue.length}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {!currentRoom ? (
            <div className="py-10 text-center space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="text-lg font-black text-slate-900">จดมิเตอร์ครบทุกห้องในคิวแล้ว!</div>
              <p className="text-xs text-slate-500">
                สามารถสลับไปดู "เดินครบทุกห้อง" หรือไปหน้า "รีพอร์ต A4 &amp; PDF" เพื่อสั่งพิมพ์บิลได้เลย
              </p>
            </div>
          ) : (
            <>
              {/* Current Room Big Banner */}
              <div className="rounded-3xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-cyan-300">{currentRoom.zone}</div>
                  <div className="text-3xl font-black leading-tight mt-0.5">
                    ห้อง {currentRoom.room_number}
                  </div>
                  <div className="text-xs text-slate-200 font-semibold mt-1">
                    {currentRoom.tenant_name || 'ไม่ระบุชื่อผู้เช่า'} • ค่าห้อง ฿{formatCurrency(roomRate)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-300">ยอดเดือนก่อน</div>
                  <div className="text-lg font-black text-amber-300">
                    ฿{formatCurrency(currentRoom.prev_snapshot?.total_amount || 0)}
                  </div>
                  <div className="text-[10px] text-slate-300">
                    ไฟก่อน {currentRoom.prev_snapshot?.electric_units || 0} น.
                  </div>
                </div>
              </div>

              {/* Big Touch Inputs */}
              <div className="space-y-3">
                {isMeterWater ? (
                  <div className={`rounded-2xl border-2 p-4 space-y-2 ${wNegative ? 'border-rose-500 bg-rose-50' : 'border-sky-300 bg-sky-50/70'}`}>
                    <div className="flex items-center justify-between text-xs font-extrabold text-sky-900">
                      <span className="flex items-center gap-1.5">
                        <Droplets className="w-4 h-4 text-sky-600" />
                        <span>มิเตอร์น้ำประปา (เรท {wRate} บ./หน่วย)</span>
                      </span>
                      <span>ครั้งก่อน: <strong className="font-mono text-sm">{currentRoom.water_prev || '-'}</strong></span>
                    </div>
                    <input
                      ref={waterInputRef}
                      type="text"
                      inputMode="decimal"
                      value={waterCurr}
                      onChange={(e) => setWaterCurr(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && elecInputRef.current) elecInputRef.current.focus();
                      }}
                      placeholder="กรอกเลขมิเตอร์น้ำครั้งหลัง..."
                      className="w-full text-2xl font-mono font-black text-center py-3 px-4 rounded-2xl border-2 border-sky-400 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className={wNegative ? 'text-rose-700' : 'text-sky-800'}>
                        {wNegative ? '⚠️ เลขน้อยกว่าครั้งก่อน!' : `ใช้ไป ${Math.max(0, wUnits)} หน่วย`}
                      </span>
                      <span className="text-sky-900 font-black">= ฿{formatCurrency(wTotal)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/60 px-4 py-2.5 flex items-center justify-between text-xs font-bold text-sky-900">
                    <span>💧 ค่าน้ำเหมาจ่าย ({currentRoom.occupant_count || 1} คน)</span>
                    <span className="text-sm font-black">฿{formatCurrency(wTotal)}</span>
                  </div>
                )}

                <div className={`rounded-2xl border-2 p-4 space-y-2 ${eNegative || eSpike ? 'border-rose-500 bg-rose-50' : 'border-amber-300 bg-amber-50/70'}`}>
                  <div className="flex items-center justify-between text-xs font-extrabold text-amber-950">
                    <span className="flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-amber-600" />
                      <span>มิเตอร์ไฟฟ้า (เรท {eRate} บ./หน่วย)</span>
                    </span>
                    <span>ครั้งก่อน: <strong className="font-mono text-sm">{currentRoom.electric_prev || '-'}</strong></span>
                  </div>
                  <input
                    ref={elecInputRef}
                    type="text"
                    inputMode="decimal"
                    value={electricCurr}
                    onChange={(e) => setElectricCurr(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveAndNext(false);
                    }}
                    placeholder="กรอกเลขมิเตอร์ไฟครั้งหลัง..."
                    className="w-full text-2xl font-mono font-black text-center py-3 px-4 rounded-2xl border-2 border-amber-400 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className={eNegative ? 'text-rose-700' : eSpike ? 'text-amber-800' : 'text-amber-900'}>
                      {eNegative
                        ? '⚠️ เลขไฟน้อยกว่าครั้งก่อน (Human Error)!'
                        : eSpike
                          ? `⚠️ ใช้ไฟสูงผิดปกติ (${eUnits} หน่วย) — ตรวจเลขอีกครั้ง`
                          : `ใช้ไป ${Math.max(0, eUnits)} หน่วย`}
                    </span>
                    <span className="text-amber-950 font-black">= ฿{formatCurrency(eTotal)}</span>
                  </div>
                </div>

                {(wNegative || eNegative || eSpike) && (
                  <div className="rounded-xl bg-rose-100 border border-rose-300 px-3 py-2 text-xs font-bold text-rose-800 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>ตรวจพบตัวเลขผิดปกติ กรุณาตรวจสอบหน้าปัดมิเตอร์ก่อนกดบันทึก</span>
                  </div>
                )}

                {/* Estimated Total Bar */}
                <div className="rounded-2xl bg-emerald-600 text-white px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-100">ยอดรวมสุทธิห้อง {currentRoom.room_number}</span>
                  <span className="text-2xl font-black">฿{formatCurrency(totalEst)}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Controls */}
        {currentRoom && (
          <div className="px-5 py-3.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="px-3 py-2.5 rounded-xl bg-white border border-slate-300 disabled:opacity-40 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>ก่อนหน้า</span>
              </button>
              <button
                type="button"
                disabled={currentIdx + 1 >= queue.length}
                onClick={() => setCurrentIdx((i) => Math.min(queue.length - 1, i + 1))}
                className="px-3 py-2.5 rounded-xl bg-white border border-slate-300 disabled:opacity-40 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1"
              >
                <span>ข้าม</span>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveAndNext(true)}
                className="px-3 py-2.5 rounded-xl bg-cyan-50 hover:bg-cyan-100 border border-cyan-300 text-cyan-800 text-xs font-extrabold cursor-pointer flex items-center gap-1"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>ห้องว่าง</span>
              </button>
            </div>

            <button
              type="button"
              disabled={saving || wNegative || eNegative}
              onClick={() => handleSaveAndNext(false)}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 disabled:opacity-50 text-white text-sm font-extrabold shadow-lg cursor-pointer flex items-center gap-1.5 ml-auto"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'กำลังบันทึก...' : 'บันทึก & ห้องถัดไป'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
