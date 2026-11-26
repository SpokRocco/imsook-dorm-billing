import React, { useState, useEffect, useCallback } from 'react';
import {
  Wifi, Printer, RefreshCw, CheckCircle2, X, Plus, AlertCircle, MonitorSmartphone
} from 'lucide-react';

export default function WifiPrintModal({
  isOpen,
  onClose,
  documentTitle = 'รายงานหอพักอิ่มสุข',
  orientation = 'portrait',
  onGeneratePdfBase64,
  onFallbackSystemPrint,
  showToast
}) {
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [addingUri, setAddingUri] = useState('');
  const [printerData, setPrinterData] = useState({
    available: true,
    cloud_mode: false,
    printers: [],
    discovered_wifi: [],
    message: ''
  });
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [copies, setCopies] = useState(1);

  const scanPrinters = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/printers');
      const data = await res.json();
      setPrinterData(data);
      const list = data.printers || [];
      if (list.length > 0) {
        const def = list.find((p) => p.is_default) || list.find((p) => p.connection === 'wifi') || list[0];
        setSelectedPrinter((prev) => (list.some((p) => p.name === prev) ? prev : def.name));
      }
    } catch (err) {
      setPrinterData({
        available: false,
        cloud_mode: false,
        printers: [],
        discovered_wifi: [],
        message: `ไม่สามารถเชื่อมต่อระบบค้นหาปริ้นท์เตอร์ได้ (${err.message})`
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) scanPrinters();
  }, [isOpen, scanPrinters]);

  if (!isOpen) return null;

  const handleConnectDiscovered = async (item) => {
    setAddingUri(item.uri);
    try {
      const res = await fetch('/api/printers/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: item.service_name, uri: item.uri })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'เชื่อมต่อไม่สำเร็จ');
      if (showToast) showToast(`เชื่อมต่อปริ้นท์เตอร์ Wi-Fi "${item.service_name}" เรียบร้อย!`);
      await scanPrinters();
      if (data.printer_name) setSelectedPrinter(data.printer_name);
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setAddingUri('');
    }
  };

  const handleDirectPrint = async () => {
    if (!selectedPrinter) {
      if (showToast) showToast('กรุณาเลือกเครื่องปริ้นท์ก่อนสั่งพิมพ์', 'error');
      return;
    }
    setPrinting(true);
    try {
      const base64 = await onGeneratePdfBase64();
      if (!base64) throw new Error('ไม่สามารถสร้างเอกสาร PDF สำหรับส่งพิมพ์ได้');

      const res = await fetch('/api/printers/print', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printer_name: selectedPrinter,
          pdf_base64: base64,
          copies,
          orientation,
          job_title: documentTitle
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'สั่งพิมพ์ไม่สำเร็จ');

      if (showToast) {
        showToast(`ส่งคำสั่งพิมพ์ไปที่ "${data.display_name || selectedPrinter}" (${copies} ชุด) เรียบร้อย!`);
      }
      onClose();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0066EE] via-indigo-600 to-cyan-600 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold truncate">
                ปริ้นท์ผ่านเครื่องปริ้นท์ Wi-Fi ในบ้าน
              </h3>
              <p className="text-xs text-blue-100 truncate">
                เอกสาร: {documentTitle} ({orientation === 'landscape' ? 'A4 แนวนอน' : 'A4 แนวตั้ง'})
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

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700">
              รายการเครื่องปริ้นท์ที่ค้นหาพบในวง Wi-Fi / เครื่องนี้
            </span>
            <button
              type="button"
              onClick={scanPrinters}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'กำลังสแกน Wi-Fi...' : 'ค้นหาปริ้นท์เตอร์ใหม่'}</span>
            </button>
          </div>

          {printerData.message && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{printerData.message}</span>
            </div>
          )}

          {/* Installed / Ready Printers */}
          {printerData.printers?.length > 0 && (
            <div className="space-y-2">
              {printerData.printers.map((p) => {
                const isSelected = selectedPrinter === p.name;
                return (
                  <label
                    key={p.name}
                    className={`flex items-center justify-between gap-3 p-3 rounded-2xl border-2 cursor-pointer transition ${
                      isSelected
                        ? 'border-[#0066EE] bg-blue-50/70 shadow-xs'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="radio"
                        name="wifi_printer"
                        checked={isSelected}
                        onChange={() => setSelectedPrinter(p.name)}
                        className="w-4 h-4 accent-[#0066EE]"
                      />
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        p.connection === 'wifi' ? 'bg-cyan-100 text-cyan-700' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {p.connection === 'wifi' ? <Wifi className="w-4 h-4" /> : <Printer className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span className="truncate">{p.display_name}</span>
                          {p.is_default && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                              ค่าเริ่มต้น
                            </span>
                          )}
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            p.connection === 'wifi' ? 'bg-cyan-100 text-cyan-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {p.connection === 'wifi' ? 'Wi-Fi / AirPrint' : 'USB / Local'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          สถานะ: {p.status === 'idle' ? 'พร้อมพิมพ์' : p.status === 'printing' ? 'กำลังพิมพ์' : 'ออฟไลน์/หยุดชั่วคราว'}
                        </div>
                      </div>
                    </div>
                    {isSelected && <CheckCircle2 className="w-5 h-5 text-[#0066EE] shrink-0" />}
                  </label>
                );
              })}
            </div>
          )}

          {/* Newly Discovered Wi-Fi Printers on LAN */}
          {printerData.discovered_wifi?.filter((d) => !d.already_installed).length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-extrabold text-cyan-800">
                พบเครื่องปริ้นท์ Wi-Fi ใหม่ในบ้าน (ยังไม่ได้เชื่อมต่อเข้าเครื่อง):
              </div>
              {printerData.discovered_wifi
                .filter((d) => !d.already_installed)
                .map((d) => (
                  <div
                    key={d.uri}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 truncate">{d.service_name}</div>
                      <div className="text-[10px] text-slate-500 truncate">{d.uri}</div>
                    </div>
                    <button
                      type="button"
                      disabled={addingUri === d.uri}
                      onClick={() => handleConnectDiscovered(d)}
                      className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{addingUri === d.uri ? 'กำลังเชื่อม...' : 'เชื่อมต่อเครื่องนี้'}</span>
                    </button>
                  </div>
                ))}
            </div>
          )}

          {/* Copies Selector */}
          {printerData.printers?.length > 0 && (
            <div className="flex items-center justify-between bg-slate-50 rounded-2xl px-4 py-2.5 border border-slate-200 text-xs">
              <span className="font-bold text-slate-700">จำนวนสำเนาที่ต้องการพิมพ์</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  className="w-16 border border-slate-300 rounded-xl px-2 py-1 text-center font-extrabold bg-white"
                />
                <span className="font-bold text-slate-600">ชุด</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onFallbackSystemPrint) onFallbackSystemPrint();
            }}
            className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
          >
            <MonitorSmartphone className="w-4 h-4 text-indigo-600" />
            <span>หน้าต่างปริ้นท์อุปกรณ์ / AirPrint</span>
          </button>

          {printerData.printers?.length > 0 && (
            <button
              type="button"
              disabled={printing || !selectedPrinter}
              onClick={handleDirectPrint}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#0066EE] to-indigo-600 hover:opacity-95 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold shadow-md cursor-pointer flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>{printing ? 'กำลังส่งพิมพ์ผ่าน Wi-Fi...' : 'สั่งปริ้นท์ออก Wi-Fi ทันที'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
