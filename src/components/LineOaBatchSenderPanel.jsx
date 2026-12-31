import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  MessageCircle, CheckSquare, Square, Send, RefreshCw, Copy,
  Search, CheckCircle2, Clock, AlertCircle, Save, Eye, X, FileImage, FileText, Download, ClipboardCopy, Share2
} from 'lucide-react';
import ReceiptHalfA4 from './ReceiptHalfA4.jsx';
import { formatCurrency, toArabicDigits } from '../utils/bahtText.js';
import {
  renderHalfA4ElementToJpegAndPdf,
  copyReceiptImageToClipboard,
  downloadBlobFile,
  canNativeShareFiles
} from '../utils/pdfGenerator.js';

export default function LineOaBatchSenderPanel({
  settings,
  zones = [],
  billingMonth,
  billingYearBe,
  showToast
}) {
  const [loading, setLoading] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchProgress, setDispatchProgress] = useState('');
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
  const [attachHalfA4Jpeg, setAttachHalfA4Jpeg] = useState(true);
  const [attachHalfA4Pdf, setAttachHalfA4Pdf] = useState(true);
  const [customFooter, setCustomFooter] = useState('โอนแล้วกรุณาส่งสลิปกลับมาในแชทนี้ได้เลยครับ');

  // Inline LINE ID editor state: { [tenantId]: { line_id, line_user_id } }
  const [editingLine, setEditingLine] = useState({});
  const [savingLineId, setSavingLineId] = useState('');

  // Per-room generated Half-A4 JPEG + PDF cache & busy states
  const [roomAssetsCache, setRoomAssetsCache] = useState({});
  const [busyRoomNumber, setBusyRoomNumber] = useState('');
  const [preparingPreview, setPreparingPreview] = useState(false);

  // Off-screen single-room Half-A4 receipt capture refs (mounted for ALL rooms so any room can share 1-click!)
  const receiptRefs = useRef({});
  const modalReceiptRef = useRef(null);

  // Batch results & preview modal
  const [batchResult, setBatchResult] = useState(null);
  const [previewRoom, setPreviewRoom] = useState(null);

  const getRoomCacheKey = useCallback(
    (roomNumber) => `${billingYearBe}-${billingMonth}-${roomNumber}`,
    [billingMonth, billingYearBe]
  );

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
    setRoomAssetsCache({});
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

  const selectedRoomObjects = useMemo(() => {
    const set = new Set(selectedRooms);
    return (data.items || []).filter((i) => set.has(i.room_number));
  }, [data.items, selectedRooms]);

  /**
   * Generate Half-A4 Receipt (JPEG + PDF) from live DOM and upload to Supabase Storage
   * so EVERY share/push/preview ALWAYS carries BOTH the Half-A4 image/PDF files AND live HTTPS URLs!
   */
  const ensureRoomReceiptAssets = useCallback(
    async (rmObj, { forceRegenerate = false, recordPrepared = false, elementOverride = null } = {}) => {
      if (!rmObj?.room_number) throw new Error('ไม่พบข้อมูลห้องพัก');
      const cacheKey = getRoomCacheKey(rmObj.room_number);
      const cached = roomAssetsCache[cacheKey];
      if (cached && !forceRegenerate && cached.jpegBlob && cached.pdfBlob && cached.receiptImageUrl && cached.receiptPdfUrl) {
        return cached;
      }

      const el = elementOverride || receiptRefs.current[rmObj.room_number] || modalReceiptRef.current;
      if (!el) {
        throw new Error(`ยังไม่พบแม่แบบใบเสร็จครึ่ง A4 ของห้อง ${rmObj.room_number}`);
      }

      const { jpegDataUrl, jpegBase64, jpegBlob, pdfBase64, pdfBlob } = await renderHalfA4ElementToJpegAndPdf({
        element: el,
        includeJpeg: true,
        includePdf: true,
        jpegQuality: 0.90
      });

      const upRes = await fetch('/api/line/upload-receipt-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_number: rmObj.room_number,
          billing_month: billingMonth,
          billing_year_be: billingYearBe,
          jpeg_base64: jpegBase64,
          pdf_base64: pdfBase64,
          include_payload: true,
          record_prepared: recordPrepared,
          custom_footer: customFooter,
          send_mode: sendMode
        })
      });
      const upJson = await upRes.json();
      if (!upRes.ok) {
        throw new Error(`ห้อง ${rmObj.room_number}: ${upJson.error || 'อัปโหลดใบเสร็จไม่สำเร็จ'}`);
      }

      const assetBundle = {
        roomNumber: rmObj.room_number,
        jpegDataUrl,
        jpegBase64,
        jpegBlob,
        pdfBase64,
        pdfBlob,
        receiptImageUrl: upJson.receipt_image_url || '',
        receiptPdfUrl: upJson.receipt_pdf_url || '',
        textMessage: upJson.text_message || rmObj.text_message || '',
        shareUrl: upJson.share_url || rmObj.share_url || '',
        flexTemplate: upJson.flex_message_template || null
      };

      setRoomAssetsCache((prev) => ({ ...prev, [cacheKey]: assetBundle }));

      // Also sync the room row in memory so URLs & text_message update immediately
      setData((prev) => ({
        ...prev,
        items: (prev.items || []).map((item) =>
          item.room_number === rmObj.room_number
            ? {
                ...item,
                receipt_image_url: assetBundle.receiptImageUrl,
                receipt_pdf_url: assetBundle.receiptPdfUrl,
                text_message: assetBundle.textMessage,
                share_url: assetBundle.shareUrl,
                last_dispatch: item.last_dispatch || {
                  status: 'queued_template',
                  receipt_image_url: assetBundle.receiptImageUrl,
                  receipt_pdf_url: assetBundle.receiptPdfUrl
                }
              }
            : item
        )
      }));

      return assetBundle;
    },
    [billingMonth, billingYearBe, customFooter, getRoomCacheKey, roomAssetsCache, sendMode]
  );

  // Auto-prepare Half-A4 JPEG + PDF as soon as the Preview Modal opens (so files are ready synchronously for Web Share!)
  useEffect(() => {
    if (!previewRoom) return;
    let cancelled = false;
    const cacheKey = getRoomCacheKey(previewRoom.room_number);
    if (roomAssetsCache[cacheKey]?.receiptImageUrl && roomAssetsCache[cacheKey]?.jpegBlob) {
      return;
    }

    const timer = setTimeout(async () => {
      setPreparingPreview(true);
      try {
        await ensureRoomReceiptAssets(previewRoom, {
          elementOverride: modalReceiptRef.current || receiptRefs.current[previewRoom.room_number]
        });
      } catch (err) {
        if (!cancelled && showToast) showToast(err.message, 'error');
      } finally {
        if (!cancelled) setPreparingPreview(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [previewRoom, getRoomCacheKey, roomAssetsCache, ensureRoomReceiptAssets, showToast]);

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

  /**
   * Smart Single-Room LINE Share WITH Half-A4 Receipt (JPEG / PDF):
   * 1) Ensures Half-A4 JPEG + PDF are generated & uploaded (so HTTPS links are embedded in text & share_url)
   * 2) On Mobile / Safari (Web Share Level 2): shares the ACTUAL Half-A4 JPEG and/or PDF File(s) + text into LINE app!
   * 3) On Desktop (Chrome/Edge): copies Half-A4 Receipt Image to clipboard (for 1-step Cmd+V/Ctrl+V paste in LINE)
   *    or downloads PDF (if PDF mode), AND opens LINE Share with the message that ALREADY contains BOTH JPEG + PDF links!
   */
  const handleShareSingleRoomWithReceipt = async (rmObj, preferredFormat = 'auto') => {
    if (!rmObj?.room_number) return;
    setBusyRoomNumber(rmObj.room_number);
    try {
      const asset = await ensureRoomReceiptAssets(rmObj, { recordPrepared: true });
      const safeRoom = String(rmObj.room_number).replace(/[^a-zA-Z0-9_-]/g, '_');
      const jpegFilename = `ใบเสร็จครึ่งA4_ห้อง${safeRoom}_${billingMonth}_${billingYearBe}.jpg`;
      const pdfFilename = `ใบเสร็จครึ่งA4_ห้อง${safeRoom}_${billingMonth}_${billingYearBe}.pdf`;

      const wantJpeg =
        preferredFormat === 'jpeg' ||
        preferredFormat === 'both' ||
        (preferredFormat === 'auto' && attachHalfA4Jpeg);
      const wantPdf =
        preferredFormat === 'pdf' ||
        preferredFormat === 'both' ||
        (preferredFormat === 'auto' && attachHalfA4Pdf);

      const filesToShare = [];
      if (wantJpeg && asset.jpegBlob) {
        filesToShare.push(new File([asset.jpegBlob], jpegFilename, { type: 'image/jpeg' }));
      }
      if (wantPdf && asset.pdfBlob) {
        filesToShare.push(new File([asset.pdfBlob], pdfFilename, { type: 'application/pdf' }));
      }
      if (filesToShare.length === 0 && asset.jpegBlob) {
        filesToShare.push(new File([asset.jpegBlob], jpegFilename, { type: 'image/jpeg' }));
      }

      // Path 1: Native OS Share Sheet (iOS / Android / iPad / macOS Safari) — directly attaches binary JPEG/PDF file into LINE!
      if (canNativeShareFiles(filesToShare)) {
        try {
          await navigator.clipboard.writeText(asset.textMessage).catch(() => {});
          await navigator.share({
            title: `ใบเสร็จค่าเช่าห้อง ${rmObj.room_number} (${billingMonth} ${billingYearBe})`,
            text: asset.textMessage,
            files: filesToShare
          });
          if (showToast) {
            showToast(
              `เปิดหน้าต่างแชร์ไฟล์ใบเสร็จครึ่ง A4 (${filesToShare.map((f) => (f.type.includes('pdf') ? 'PDF' : 'JPEG')).join(' + ')}) ห้อง ${rmObj.room_number} เข้า LINE แล้ว!`
            );
          }
          return;
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') return;
          // Fall through to desktop flow if native share rejects
        }
      }

      // Path 2: Desktop Browser (Chrome/Edge/Firefox) — Copy Half-A4 image to clipboard + download PDF if requested + open LINE Share WITH JPEG & PDF links!
      let copiedImg = false;
      if (preferredFormat === 'pdf') {
        if (asset.pdfBlob) downloadBlobFile(asset.pdfBlob, pdfFilename);
      } else {
        copiedImg = await copyReceiptImageToClipboard(asset.jpegDataUrl);
        if (preferredFormat === 'both' && asset.pdfBlob) {
          downloadBlobFile(asset.pdfBlob, pdfFilename);
        }
      }

      if (asset.shareUrl) {
        window.open(asset.shareUrl, '_blank', 'noopener,noreferrer');
      }

      if (showToast) {
        if (preferredFormat === 'pdf') {
          showToast(
            `ดาวน์โหลดไฟล์ PDF ครึ่ง A4 ห้อง ${rmObj.room_number} และเปิด LINE Share พร้อมลิงก์ใบเสร็จแล้ว (ลากไฟล์ PDF ลงแชท LINE ได้ทันที)`
          );
        } else if (copiedImg) {
          showToast(
            `เปิด LINE Share พร้อมลิงก์ใบเสร็จ JPEG+PDF แล้ว และคัดลอกรูปใบเสร็จครึ่ง A4 ลงคลิปบอร์ดแล้ว — กด ⌘V / Ctrl+V ในแชท LINE เพื่อส่งรูปได้ทันที!`
          );
        } else {
          if (asset.jpegBlob) downloadBlobFile(asset.jpegBlob, jpegFilename);
          showToast(
            `ดาวน์โหลดรูปใบเสร็จ JPEG ครึ่ง A4 ห้อง ${rmObj.room_number} และเปิด LINE Share พร้อมลิงก์ใบเสร็จแล้ว!`
          );
        }
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setBusyRoomNumber('');
    }
  };

  const handleCopyRoomReceiptImage = async (rmObj) => {
    if (!rmObj?.room_number) return;
    setBusyRoomNumber(rmObj.room_number);
    try {
      const asset = await ensureRoomReceiptAssets(rmObj, { recordPrepared: false });
      const ok = await copyReceiptImageToClipboard(asset.jpegDataUrl);
      if (ok) {
        if (showToast) {
          showToast(`คัดลอกรูปใบเสร็จครึ่ง A4 ห้อง ${rmObj.room_number} แล้ว! กด ⌘V หรือ Ctrl+V ในแชท LINE เพื่อวางส่งได้ทันที`);
        }
      } else {
        const safeRoom = String(rmObj.room_number).replace(/[^a-zA-Z0-9_-]/g, '_');
        downloadBlobFile(asset.jpegBlob, `ใบเสร็จครึ่งA4_ห้อง${safeRoom}_${billingMonth}_${billingYearBe}.jpg`);
        if (showToast) showToast(`เบราว์เซอร์ไม่รองรับคัดลอกภาพ จึงบันทึกรูป JPEG ห้อง ${rmObj.room_number} ให้แทนครับ`);
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setBusyRoomNumber('');
    }
  };

  const handleDownloadSingleRoomReceipt = async (rmObj, format = 'jpeg') => {
    if (!rmObj?.room_number) return;
    setBusyRoomNumber(rmObj.room_number);
    try {
      const asset = await ensureRoomReceiptAssets(rmObj, { recordPrepared: false });
      const safeRoom = String(rmObj.room_number).replace(/[^a-zA-Z0-9_-]/g, '_');
      if (format === 'pdf') {
        downloadBlobFile(asset.pdfBlob, `ใบเสร็จครึ่งA4_ห้อง${safeRoom}_${billingMonth}_${billingYearBe}.pdf`);
        if (showToast) showToast(`ดาวน์โหลด PDF ใบเสร็จครึ่ง A4 ห้อง ${rmObj.room_number} เรียบร้อย!`);
      } else {
        downloadBlobFile(asset.jpegBlob, `ใบเสร็จครึ่งA4_ห้อง${safeRoom}_${billingMonth}_${billingYearBe}.jpg`);
        if (showToast) showToast(`ดาวน์โหลดรูป JPEG ใบเสร็จครึ่ง A4 ห้อง ${rmObj.room_number} เรียบร้อย!`);
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setBusyRoomNumber('');
    }
  };

  const handleDispatchBatch = async () => {
    if (selectedRooms.length === 0) {
      if (showToast) showToast('กรุณาติ๊กเลือกอย่างน้อย 1 ห้องก่อนส่ง LINE OA', 'error');
      return;
    }
    if (!attachHalfA4Jpeg && !attachHalfA4Pdf) {
      if (showToast) showToast('กรุณาติ๊กแนบใบเสร็จครึ่ง A4 อย่างน้อย 1 รูปแบบ (JPEG หรือ PDF)', 'error');
      return;
    }

    setDispatching(true);
    setDispatchProgress('');
    try {
      const receiptAssets = {};

      // Step 1: Render Half-A4 Receipt JPEG + Single-Room PDF for EVERY selected room and upload to Supabase Storage
      await new Promise((r) => setTimeout(r, 100));
      for (let idx = 0; idx < selectedRoomObjects.length; idx++) {
        const rmObj = selectedRoomObjects[idx];
        const el = receiptRefs.current[rmObj.room_number];
        if (!el) continue;

        setDispatchProgress(
          `กำลังสร้างและอัปโหลดใบเสร็จครึ่ง A4 ห้อง ${rmObj.room_number} (${idx + 1}/${selectedRoomObjects.length})...`
        );

        const asset = await ensureRoomReceiptAssets(rmObj, {
          forceRegenerate: true,
          recordPrepared: false,
          elementOverride: el
        });

        receiptAssets[rmObj.room_number] = {
          receipt_image_url: attachHalfA4Jpeg ? asset.receiptImageUrl : '',
          receipt_pdf_url: attachHalfA4Pdf ? asset.receiptPdfUrl : ''
        };
      }

      // Step 2: Dispatch LINE OA batch (sends Message #1 Half-A4 JPEG image + Message #2 Text/Flex with PDF & JPEG links)
      setDispatchProgress('กำลังส่งข้อมูลแจ้งบิลพร้อมใบเสร็จครึ่ง A4 และบันทึกลงฐานข้อมูล LINE OA...');
      const res = await fetch('/api/line/dispatch-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billing_month: billingMonth,
          billing_year_be: billingYearBe,
          room_numbers: selectedRooms,
          send_mode: sendMode,
          custom_footer: customFooter,
          receipt_assets: receiptAssets
        })
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'ส่ง LINE OA ไม่สำเร็จ');
      setBatchResult(out);
      if (showToast) {
        showToast(
          out.sent_count > 0
            ? `ส่งบิลพร้อมใบเสร็จครึ่ง A4 ผ่าน LINE API สำเร็จ ${out.sent_count} ห้อง (พร้อมแชร์ ${out.template_ready_count} ห้อง)`
            : `สร้างไฟล์ใบเสร็จครึ่ง A4 (JPEG + PDF) และข้อความแจ้งบิล LINE OA ครบ ${out.total_selected} ห้องแล้ว! กดส่งเข้าแชทลูกค้าแต่ละห้องด้านล่างได้เลย`
        );
      }
      await fetchLineRooms();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setDispatching(false);
      setDispatchProgress('');
    }
  };

  const copyText = async (txt, label = '') => {
    try {
      await navigator.clipboard.writeText(txt);
      if (showToast) showToast(`คัดลอกข้อความบิลพร้อมลิงก์ใบเสร็จ${label ? ` ห้อง ${label}` : ''} เรียบร้อย!`);
    } catch {
      if (showToast) showToast('ไม่สามารถคัดลอกอัตโนมัติได้', 'error');
    }
  };

  const previewAsset = previewRoom ? roomAssetsCache[getRoomCacheKey(previewRoom.room_number)] : null;
  const previewTextMessage = previewAsset?.textMessage || previewRoom?.text_message || '';

  return (
    <div className="space-y-4">
      {/* Top Status & Mode Header */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#06C755]" />
                <span>ส่งแจ้งบิลผ่าน LINE OA + แนบใบเสร็จครึ่ง A4 เฉพาะห้อง (JPEG &amp; PDF)</span>
              </h3>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                data.line_oa_configured
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}>
                {data.line_oa_configured ? '✓ เชื่อม LINE Messaging API แล้ว' : 'โหมดแชร์ไฟล์ & ลิงก์ใบเสร็จครึ่ง A4 (พร้อมเชื่อม LINE API)'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              ส่งครบ <strong>ใบเสร็จรับเงินครึ่ง A4 (JPEG / PDF) + ข้อความสรุปบิล</strong> ทุกห้อง: บนมือถือ/แท็บเล็ตส่งไฟล์รูป/PDF เข้าแอป LINE โดยตรง • บนคอมพิวเตอร์คัดลอกรูปใบเสร็จให้วาง (`⌘V`/`Ctrl+V`) ในแชท LINE ทันที พร้อมแนบลิงก์เปิดรูป JPEG และดาวน์โหลด PDF ในข้อความ • หากเชื่อม LINE OA API จะยิงรูปใบเสร็จครึ่ง A4 เข้าแชทอัตโนมัติ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fetchLineRooms}
              disabled={loading || dispatching}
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
                  ? dispatchProgress || 'กำลังสร้างใบเสร็จครึ่ง A4 และส่ง LINE OA...'
                  : `สร้าง & ส่งบิล + ใบเสร็จครึ่ง A4 (${toArabicDigits(selectedRooms.length)} ห้อง)`}
              </span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-slate-500 font-bold">ห้องทั้งหมด</div>
            <div className="text-lg font-black text-slate-900 mt-0.5">{toArabicDigits(data.summary?.total_rooms || 0)} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-blue-50 border border-blue-200 p-3">
            <div className="text-blue-700 font-bold">ติ๊กเลือกอยู่</div>
            <div className="text-lg font-black text-[#0066EE] mt-0.5">{toArabicDigits(selectedRooms.length)} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
            <div className="text-emerald-700 font-bold">มีข้อมูล LINE แล้ว</div>
            <div className="text-lg font-black text-emerald-700 mt-0.5">{toArabicDigits(data.summary?.with_line_count || 0)} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-teal-50 border border-teal-200 p-3">
            <div className="text-teal-700 font-bold">ส่งผ่าน API แล้ว</div>
            <div className="text-lg font-black text-teal-800 mt-0.5">{toArabicDigits(data.summary?.sent_count || 0)} ห้อง</div>
          </div>
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
            <div className="text-amber-800 font-bold">สร้างใบเสร็จ LINE แล้ว</div>
            <div className="text-lg font-black text-amber-900 mt-0.5">{toArabicDigits(data.summary?.prepared_count || 0)} ห้อง</div>
          </div>
        </div>

        {/* Attachment Format Controls (JPEG + PDF Half-A4) & Message Options */}
        <div className="rounded-2xl bg-emerald-50/60 border border-emerald-200 p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-extrabold text-emerald-950">ไฟล์แนบใบเสร็จครึ่ง A4 เฉพาะห้อง:</span>
              <label className="inline-flex items-center gap-1.5 font-extrabold text-emerald-900 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-emerald-300">
                <input
                  type="checkbox"
                  checked={attachHalfA4Jpeg}
                  onChange={(e) => setAttachHalfA4Jpeg(e.target.checked)}
                  className="w-4 h-4 accent-[#06C755]"
                />
                <FileImage className="w-3.5 h-3.5 text-[#06C755]" />
                <span>แนบรูปใบเสร็จครึ่ง A4 (JPEG • แนะนำ/เสถียรสุดบน LINE)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-extrabold text-sky-900 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-sky-300">
                <input
                  type="checkbox"
                  checked={attachHalfA4Pdf}
                  onChange={(e) => setAttachHalfA4Pdf(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
                <FileText className="w-3.5 h-3.5 text-sky-600" />
                <span>แนบไฟล์ PDF ครึ่ง A4 เฉพาะห้อง</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-emerald-200/70">
            <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-slate-700">รูปแบบข้อความ API:</span>
              <button
                type="button"
                onClick={() => setSendMode('flex')}
                className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                  sendMode === 'flex' ? 'bg-[#06C755] text-white' : 'bg-white border border-slate-300 text-slate-700'
                }`}
              >
                รูป JPEG + Flex การ์ด
              </button>
              <button
                type="button"
                onClick={() => setSendMode('text')}
                className={`px-3 py-1.5 rounded-xl font-extrabold cursor-pointer ${
                  sendMode === 'text' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'
                }`}
              >
                รูป JPEG + ข้อความ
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
        </div>

        {/* Filter & Multi-Select Buttons */}
        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={selectAllFiltered} className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold cursor-pointer">
              ✓ เลือกทั้งหมด ({toArabicDigits(filteredItems.filter((i) => !i.is_vacant).length)})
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
              <option value="">ทุกโซน ({toArabicDigits(zones.length)})</option>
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
                <th className="p-3 text-center">สถานะใบเสร็จครึ่ง A4</th>
                <th className="p-3 text-center">ส่งใบเสร็จครึ่ง A4 + LINE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredItems.map((it) => {
                const isSelected = selectedRooms.includes(it.room_number);
                const draft = editingLine[it.tenant_id];
                const isEditing = Boolean(draft);
                const isBusy = busyRoomNumber === it.room_number;
                const cached = roomAssetsCache[getRoomCacheKey(it.room_number)];
                const jpgUrl = cached?.receiptImageUrl || it.receipt_image_url || it.last_dispatch?.receipt_image_url || '';
                const pdfUrl = cached?.receiptPdfUrl || it.receipt_pdf_url || it.last_dispatch?.receipt_pdf_url || '';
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
                      <div className="font-extrabold text-slate-900 text-sm">ห้อง {toArabicDigits(it.room_number)}</div>
                      <div className="text-[10px] text-slate-500 font-bold">{toArabicDigits(it.zone)}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-slate-800">
                        {it.is_vacant ? '🏠 ห้องว่าง' : (it.tenant_name || '-')}
                      </div>
                      {it.tenant_phone && <div className="text-[11px] text-slate-500">{toArabicDigits(it.tenant_phone)}</div>}
                    </td>
                    <td className="p-3 min-w-[220px]">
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
                                <div className="text-[10px] font-mono text-sky-700 truncate max-w-[150px]">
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
                      {it.last_dispatch || jpgUrl || pdfUrl ? (
                        <div className="flex flex-col items-center gap-1">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            it.last_dispatch?.status === 'sent'
                              ? 'bg-emerald-100 text-emerald-800'
                              : it.last_dispatch?.status === 'failed'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-sky-100 text-sky-800'
                          }`}>
                            {it.last_dispatch?.status === 'sent' ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>ส่ง API แล้ว</span>
                              </>
                            ) : it.last_dispatch?.status === 'failed' ? (
                              <>
                                <AlertCircle className="w-3 h-3" />
                                <span>ส่งไม่สำเร็จ</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3" />
                                <span>ใบเสร็จพร้อมส่ง</span>
                              </>
                            )}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {jpgUrl && (
                              <a
                                href={jpgUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-bold text-emerald-700 underline"
                              >
                                JPEG
                              </a>
                            )}
                            {pdfUrl && (
                              <a
                                href={pdfUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-bold text-sky-700 underline"
                              >
                                PDF
                              </a>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-semibold">รอสร้างใบเสร็จ</span>
                      )}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewRoom(it)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>ดูใบเสร็จ</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || it.is_vacant}
                          onClick={() => handleShareSingleRoomWithReceipt(it, 'auto')}
                          className="px-2.5 py-1.5 rounded-lg bg-[#06C755] hover:brightness-95 disabled:opacity-60 text-white font-extrabold cursor-pointer inline-flex items-center gap-1 shadow-xs"
                          title="สร้างใบเสร็จครึ่ง A4 (JPEG + PDF) และส่งพร้อมข้อความเข้า LINE"
                        >
                          <Share2 className="w-3 h-3" />
                          <span>{isBusy ? 'กำลังเตรียม...' : 'ส่ง LINE+ใบเสร็จ'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || it.is_vacant}
                          onClick={() => handleCopyRoomReceiptImage(it)}
                          className="px-2 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold cursor-pointer inline-flex items-center gap-1"
                          title="คัดลอกรูปใบเสร็จครึ่ง A4 แล้วกด ⌘V / Ctrl+V วางในแชท LINE ทันที"
                        >
                          <ClipboardCopy className="w-3 h-3" />
                          <span>ก๊อปรูป</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Batch Dispatch Results Drawer (Shows uploaded Half-A4 JPEG thumbnail + PDF link + 1-click LINE File Share!) */}
      {batchResult && (
        <div className="bg-emerald-50/70 rounded-3xl p-4 sm:p-5 border-2 border-[#06C755]/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-emerald-950">
              ผลลัพธ์การสร้างใบเสร็จครึ่ง A4 &amp; ส่ง LINE OA ({toArabicDigits(batchResult.total_selected)} ห้อง) — ส่ง API: {toArabicDigits(batchResult.sent_count)} • พร้อมแชร์ไฟล์: {toArabicDigits(batchResult.template_ready_count)} • ล้มเหลว: {toArabicDigits(batchResult.failed_count)}
            </h4>
            <button
              type="button"
              onClick={() => setBatchResult(null)}
              className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              ปิดรายงานผล
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(batchResult.results || []).map((r) => {
              const roomItem = (data.items || []).find((i) => i.room_number === r.room_number) || r;
              const isBusy = busyRoomNumber === r.room_number;
              return (
                <div key={`${r.room_number}-${r.sent_at}`} className="bg-white rounded-2xl p-3 border border-emerald-200 text-xs space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-900">ห้อง {toArabicDigits(r.room_number)} — {r.tenant_name}</span>
                    <span className="font-black text-emerald-700">฿{formatCurrency(r.total_amount)}</span>
                  </div>

                  {r.receipt_image_url && (
                    <a href={r.receipt_image_url} target="_blank" rel="noopener noreferrer" className="block rounded-xl overflow-hidden border border-slate-200 hover:opacity-95">
                      <img
                        src={r.receipt_image_url}
                        alt={`ใบเสร็จครึ่ง A4 ห้อง ${r.room_number}`}
                        className="w-full h-36 object-contain bg-white"
                      />
                    </a>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleShareSingleRoomWithReceipt(roomItem, 'jpeg')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#06C755] hover:brightness-95 text-white font-extrabold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isBusy ? 'กำลังส่ง...' : 'ส่งรูป+ข้อความ LINE'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleShareSingleRoomWithReceipt(roomItem, 'pdf')}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-extrabold cursor-pointer inline-flex items-center gap-1"
                    >
                      <FileText className="w-3 h-3" />
                      <span>ส่ง PDF LINE</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCopyRoomReceiptImage(roomItem)}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-extrabold cursor-pointer inline-flex items-center gap-1"
                    >
                      <ClipboardCopy className="w-3 h-3" />
                      <span>คัดลอกรูป</span>
                    </button>
                    {r.receipt_image_url && (
                      <button
                        type="button"
                        onClick={() => handleDownloadSingleRoomReceipt(roomItem, 'jpeg')}
                        className="px-2 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <FileImage className="w-3 h-3" />
                        <span>โหลด JPEG</span>
                      </button>
                    )}
                    {r.receipt_pdf_url && (
                      <button
                        type="button"
                        onClick={() => handleDownloadSingleRoomReceipt(roomItem, 'pdf')}
                        className="px-2 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>โหลด PDF</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(r.message_preview, r.room_number)}
                      className="px-2 py-1.5 rounded-lg bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>คัดลอกข้อความ</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Preview Single Room Half-A4 Receipt + LINE Message Modal */}
      {previewRoom && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setPreviewRoom(null)}
        >
          <div
            className="bg-white rounded-3xl p-5 max-w-4xl w-full max-h-[92vh] overflow-y-auto space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm sm:text-base">
                  ใบเสร็จรับเงินครึ่ง A4 &amp; ส่ง LINE OA — ห้อง {toArabicDigits(previewRoom.room_number)} ({previewRoom.tenant_name})
                </h4>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {preparingPreview ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold">
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      <span>กำลังสร้างไฟล์ใบเสร็จครึ่ง A4 (JPEG + PDF) เพื่อแนบส่ง LINE...</span>
                    </span>
                  ) : previewAsset?.receiptImageUrl ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>✓ แนบไฟล์ใบเสร็จครึ่ง A4 (JPEG + PDF) พร้อมส่งเข้า LINE แล้ว</span>
                    </span>
                  ) : null}
                </div>
              </div>
              <button onClick={() => setPreviewRoom(null)} className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Half-A4 Receipt Preview (exact image that will be sent as JPEG + PDF) */}
            <div className="overflow-x-auto bg-slate-100 p-3 rounded-2xl border border-slate-200">
              <div
                ref={modalReceiptRef}
                style={{ width: '210mm', height: '148.5mm', margin: '0 auto', backgroundColor: '#ffffff', boxShadow: '0 4px 16px rgba(0,0,0,0.12)' }}
              >
                <ReceiptHalfA4 doc={previewRoom} settings={settings} editable={false} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-extrabold text-slate-700">ข้อความแจ้งบิลที่จะส่งพร้อมใบเสร็จครึ่ง A4 (มีลิงก์รูป JPEG และไฟล์ PDF เฉพาะห้อง):</span>
                {previewAsset?.receiptImageUrl && (
                  <div className="flex items-center gap-2">
                    <a href={previewAsset.receiptImageUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-700 font-bold underline">
                      เปิดรูป JPEG
                    </a>
                    {previewAsset.receiptPdfUrl && (
                      <a href={previewAsset.receiptPdfUrl} target="_blank" rel="noopener noreferrer" className="text-sky-700 font-bold underline">
                        เปิดไฟล์ PDF
                      </a>
                    )}
                  </div>
                )}
              </div>
              <textarea
                readOnly
                rows={9}
                value={previewTextMessage}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={preparingPreview || busyRoomNumber === previewRoom.room_number}
                  onClick={() => handleDownloadSingleRoomReceipt(previewRoom, 'jpeg')}
                  className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
                >
                  <FileImage className="w-3.5 h-3.5" />
                  <span>โหลด JPEG ครึ่ง A4</span>
                </button>
                <button
                  type="button"
                  disabled={preparingPreview || busyRoomNumber === previewRoom.room_number}
                  onClick={() => handleDownloadSingleRoomReceipt(previewRoom, 'pdf')}
                  className="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>โหลด PDF ครึ่ง A4</span>
                </button>
                <button
                  type="button"
                  disabled={preparingPreview || busyRoomNumber === previewRoom.room_number}
                  onClick={() => handleCopyRoomReceiptImage(previewRoom)}
                  className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  <span>คัดลอกรูป (กด ⌘V วางใน LINE)</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText(previewTextMessage, previewRoom.room_number)}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกข้อความ+ลิงก์</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={preparingPreview || busyRoomNumber === previewRoom.room_number}
                  onClick={() => handleShareSingleRoomWithReceipt(previewRoom, 'pdf')}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-sm"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>ส่งไฟล์ PDF + ข้อความเข้า LINE</span>
                </button>
                <button
                  type="button"
                  disabled={preparingPreview || busyRoomNumber === previewRoom.room_number}
                  onClick={() => handleShareSingleRoomWithReceipt(previewRoom, 'jpeg')}
                  className="px-4 py-2 rounded-xl bg-[#06C755] hover:brightness-95 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-md"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>ส่งรูปใบเสร็จ JPEG + ข้อความเข้า LINE</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Off-Screen Single-Room Half-A4 Receipt Staging Container (mounted for ALL rooms so any room can generate & share 1-click!) */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: '0',
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1
        }}
      >
        {(data.items || []).map((rmObj) => (
          <div
            key={`stage-${rmObj.room_number}`}
            ref={(el) => {
              if (el) receiptRefs.current[rmObj.room_number] = el;
              else delete receiptRefs.current[rmObj.room_number];
            }}
            style={{ width: '210mm', height: '148.5mm', backgroundColor: '#ffffff', overflow: 'hidden' }}
          >
            <ReceiptHalfA4 doc={rmObj} settings={settings} editable={false} />
          </div>
        ))}
      </div>
    </div>
  );
}
