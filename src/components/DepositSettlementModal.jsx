import React, { useState, useEffect } from 'react';
import { Wallet, X, Calculator, CheckCircle2, Printer } from 'lucide-react';
import { formatCurrency } from '../utils/bahtText.js';

export default function DepositSettlementModal({
  tenant,
  onClose,
  onSuccess,
  showToast
}) {
  const [form, setForm] = useState({
    settlement_date: new Date().toISOString().slice(0, 10),
    deposit_held: 2500,
    final_room_rate: 0,
    final_water_total: 0,
    final_electric_total: 0,
    cleaning_fee: 0,
    damage_fee: 0,
    other_deductions: 0,
    deduction_notes: '',
    mark_moved_out: true
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    setForm((prev) => ({
      ...prev,
      deposit_held: Number(tenant.deposit_amount ?? 2500),
      settlement_date: new Date().toISOString().slice(0, 10)
    }));
  }, [tenant]);

  if (!tenant) return null;

  const totalCharges =
    Number(form.final_room_rate || 0) +
    Number(form.final_water_total || 0) +
    Number(form.final_electric_total || 0) +
    Number(form.cleaning_fee || 0) +
    Number(form.damage_fee || 0) +
    Number(form.other_deductions || 0);

  const netRefund = Number(form.deposit_held || 0) - totalCharges;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: tenant.id,
          tenant_name: tenant.name,
          room_id: tenant.room_id,
          room_number: tenant.room_number,
          ...form
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'บันทึกสรุปย้ายออกไม่สำเร็จ');
      if (showToast) {
        showToast(
          `บันทึกสรุปย้ายออก "${tenant.name}" (ห้อง ${tenant.room_number}) เรียบร้อย: ${
            netRefund >= 0 ? `คืนมัดจำ ฿${formatCurrency(netRefund)}` : `เก็บเพิ่ม ฿${formatCurrency(Math.abs(netRefund))}`
          }`
        );
      }
      if (onSuccess) onSuccess(data);
      onClose();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const setNum = (k, v) => setForm((prev) => ({ ...prev, [k]: Number(v || 0) }));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold truncate">
                คำนวณย้ายออก &amp; คืน/หักเงินมัดจำ
              </h3>
              <p className="text-xs text-amber-100 truncate">
                ห้อง {tenant.room_number} • {tenant.name}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">วันที่ทำรายการย้ายออก</label>
              <input
                type="date"
                value={form.settlement_date}
                onChange={(e) => setForm({ ...form, settlement_date: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-amber-800 block mb-1">เงินมัดจำที่ถืออยู่ (บาท)</label>
              <input
                type="number"
                value={form.deposit_held}
                onChange={(e) => setNum('deposit_held', e.target.value)}
                className="w-full border-2 border-amber-400 rounded-xl px-3 py-2 text-sm font-black text-right bg-amber-50/50"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
            <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-indigo-600" />
              <span>รายการหักงวดสุดท้าย (บาท)</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { key: 'final_room_rate', label: 'ค่าเช่างวดสุดท้าย' },
                { key: 'final_water_total', label: 'ค่าน้ำงวดสุดท้าย' },
                { key: 'final_electric_total', label: 'ค่าไฟงวดสุดท้าย' },
                { key: 'cleaning_fee', label: 'ค่าทำความสะอาด' },
                { key: 'damage_fee', label: 'ค่าซ่อม/ความเสียหาย' },
                { key: 'other_deductions', label: 'รายการหักอื่นๆ' }
              ].map((f) => (
                <div key={f.key}>
                  <label className="font-semibold text-slate-600 block mb-1">{f.label}</label>
                  <input
                    type="number"
                    min="0"
                    value={form[f.key]}
                    onChange={(e) => setNum(f.key, e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-right font-bold bg-white"
                  />
                </div>
              ))}
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">รายละเอียด / หมายเหตุการหักมัดจำ</label>
              <input
                value={form.deduction_notes}
                onChange={(e) => setForm({ ...form, deduction_notes: e.target.value })}
                placeholder="เช่น หักค่าไฟงวดสุดท้าย + ค่าล้างห้อง 300 บาท..."
                className="w-full border border-slate-300 rounded-xl px-3 py-2 bg-white"
              />
            </div>
          </div>

          {/* Net Settlement Result Box */}
          <div className={`rounded-2xl p-4 border-2 space-y-1.5 ${
            netRefund >= 0 ? 'bg-emerald-50 border-emerald-300 text-emerald-950' : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}>
            <div className="flex justify-between font-bold">
              <span>เงินมัดจำทั้งหมด</span>
              <span>฿{formatCurrency(form.deposit_held)}</span>
            </div>
            <div className="flex justify-between font-bold text-rose-700">
              <span>หักค่าใช้จ่ายรวมทั้งหมด</span>
              <span>− ฿{formatCurrency(totalCharges)}</span>
            </div>
            <div className="pt-2 border-t border-slate-300/60 flex items-center justify-between text-base font-black">
              <span>{netRefund >= 0 ? 'ยอดคืนเงินมัดจำให้ผู้เช่า' : 'ยอดที่ผู้เช่าต้องชำระเพิ่ม'}</span>
              <span className={netRefund >= 0 ? 'text-emerald-700 text-xl' : 'text-rose-700 text-xl'}>
                ฿{formatCurrency(Math.abs(netRefund))}
              </span>
            </div>
          </div>

          <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer bg-cyan-50 border border-cyan-200 rounded-xl px-3 py-2.5">
            <input
              type="checkbox"
              checked={form.mark_moved_out}
              onChange={(e) => setForm({ ...form, mark_moved_out: e.target.checked })}
              className="w-4 h-4 accent-cyan-600"
            />
            <span>ปิดสถานะผู้เช่านี้เป็น "ย้ายออกแล้ว" และตั้งห้อง {tenant.room_number} เป็น "ห้องว่าง" อัตโนมัติ (เก็บประวัติครบถ้วน)</span>
          </label>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>พิมพ์สรุป</span>
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs sm:text-sm font-extrabold shadow cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'กำลังบันทึก...' : 'บันทึกสรุปย้ายออก'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
