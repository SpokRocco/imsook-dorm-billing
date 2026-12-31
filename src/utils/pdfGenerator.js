import { jsPDF } from 'jspdf';
import { toPng, toJpeg } from 'html-to-image';

let cachedSarabunFontCss = null;

/**
 * Fetch and inline Google Fonts `Sarabun` CSS (with base64 woff2 data URIs)
 * so html-to-image embeds the exact Thai/Arabic Sarabun font in PDF/JPEG
 * with ZERO CORS errors and exact 1:1 font size matching print preview!
 */
async function getEmbeddedSarabunCss() {
  if (cachedSarabunFontCss !== null) return cachedSarabunFontCss;
  try {
    const cssUrl =
      'https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&display=swap';
    const res = await fetch(cssUrl);
    if (!res.ok) throw new Error('Font CSS fetch failed');
    let cssText = await res.text();

    const urlMatches = [...cssText.matchAll(/url\((https:\/\/[^)]+)\)/g)];
    const uniqueUrls = [...new Set(urlMatches.map((m) => m[1]))];

    await Promise.all(
      uniqueUrls.map(async (fontUrl) => {
        try {
          const fRes = await fetch(fontUrl);
          if (!fRes.ok) return;
          const blob = await fRes.blob();
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          if (dataUrl) {
            cssText = cssText.split(fontUrl).join(dataUrl);
          }
        } catch {
          // ignore individual font subset error
        }
      })
    );

    cachedSarabunFontCss = cssText;
    return cachedSarabunFontCss;
  } catch {
    cachedSarabunFontCss = '';
    return '';
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Render an array of A4 DOM elements into a multi-page A4 PDF file at EXACT 1:1 scale
 * matching the browser print preview (never shrinks font width when content is tall).
 */
export async function exportA4ElementsToPdf({
  elements,
  filename = 'report.pdf',
  orientation = 'portrait',
  onProgress = null,
  returnBlobUrl = false,
  returnBase64 = false
}) {
  if (!elements || elements.length === 0) {
    throw new Error('ไม่มีหน้าเอกสารสำหรับสร้างไฟล์ PDF');
  }

  // Wait for custom Thai fonts (Sarabun) and all embedded images (e.g. QR codes)
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const fontEmbedCSS = await getEmbeddedSarabunCss();

  for (const el of elements) {
    const imgs = Array.from(el.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })
    );
  }

  const isLandscape = orientation === 'landscape';
  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageWidthMm = isLandscape ? 297 : 210;
  const pageHeightMm = isLandscape ? 210 : 297;
  let pdfPageCount = 0;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (onProgress) onProgress(i + 1, elements.length);

    const rect = el.getBoundingClientRect();
    const elW = Math.max(Math.round(el.scrollWidth || el.offsetWidth || rect.width || (isLandscape ? 1122 : 794)), 1);
    const elH = Math.max(Math.round(el.scrollHeight || el.offsetHeight || rect.height || (isLandscape ? 794 : 1122)), 1);

    const captureOpts = {
      quality: 0.98,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      width: elW,
      height: elH,
      style: {
        margin: '0',
        marginLeft: '0',
        marginRight: '0',
        marginTop: '0',
        marginBottom: '0',
        boxShadow: 'none',
        border: 'none',
        transform: 'none'
      },
      cacheBust: false,
      skipFonts: false
    };
    if (fontEmbedCSS) {
      captureOpts.fontEmbedCSS = fontEmbedCSS;
    }

    const dataUrl = await toPng(el, captureOpts);

    // Always render at FULL A4 width (1:1 scale with print preview — NEVER shrink fonts!)
    const drawW = pageWidthMm;
    const totalDrawH = pageWidthMm * (elH / elW);

    if (totalDrawH <= pageHeightMm + 4) {
      if (pdfPageCount > 0) {
        pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
      }
      const fitH = Math.min(totalDrawH, pageHeightMm);
      pdf.addImage(dataUrl, 'PNG', 0, 0, drawW, fitH, undefined, 'FAST');
      pdfPageCount++;
    } else {
      // Content taller than 1 A4 page: slice vertically into multiple full-width 1:1 pages instead of shrinking font!
      const img = await loadImage(dataUrl);
      const pxPerMm = img.width / pageWidthMm;
      const slicePxH = Math.floor(pageHeightMm * pxPerMm);
      let yPx = 0;

      while (yPx < img.height - 4) {
        const curSliceH = Math.min(slicePxH, img.height - yPx);
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = curSliceH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, yPx, img.width, curSliceH, 0, 0, img.width, curSliceH);

        const sliceUrl = canvas.toDataURL('image/png');
        const sliceMmH = curSliceH / pxPerMm;

        if (pdfPageCount > 0) {
          pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
        }
        pdf.addImage(sliceUrl, 'PNG', 0, 0, pageWidthMm, sliceMmH, undefined, 'FAST');
        pdfPageCount++;
        yPx += slicePxH;
      }
    }
  }

  if (returnBase64) {
    const dataUri = pdf.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    return { pdf, base64 };
  }

  if (returnBlobUrl) {
    const blob = pdf.output('blob');
    const url = URL.createObjectURL(blob);
    return { pdf, blob, url };
  }

  pdf.save(filename);
  return { pdf };
}

/**
 * Render a SINGLE Half-A4 Receipt DOM element (210mm x 148.5mm) into:
 * 1) High-clarity, compact JPEG (ideal & most stable for LINE OA `type: "image"` push messages)
 * 2) Single-room Half-A4 PDF (exact 210mm x 148.5mm page for archival / printing)
 */
export async function renderHalfA4ElementToJpegAndPdf({
  element,
  includeJpeg = true,
  includePdf = true,
  jpegQuality = 0.90
}) {
  if (!element) throw new Error('ไม่พบองค์ประกอบใบเสร็จครึ่ง A4 สำหรับสร้างไฟล์');

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const fontEmbedCSS = await getEmbeddedSarabunCss();

  const imgs = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
      });
    })
  );

  const elW = Math.max(element.offsetWidth || 794, 1);
  const elH = Math.max(element.offsetHeight || 559, 1);

  const jpegOpts = {
    quality: jpegQuality,
    pixelRatio: 2,
    backgroundColor: '#ffffff',
    width: elW,
    height: elH,
    style: {
      margin: '0',
      boxShadow: 'none',
      border: 'none'
    },
    cacheBust: false,
    skipFonts: false
  };
  if (fontEmbedCSS) {
    jpegOpts.fontEmbedCSS = fontEmbedCSS;
  }

  const jpegDataUrl = await toJpeg(element, jpegOpts);

  const jpegBase64 = includeJpeg ? (jpegDataUrl.split(',')[1] || '') : '';
  const jpegBlob = includeJpeg ? base64ToBlob(jpegBase64, 'image/jpeg') : null;
  let pdfBase64 = '';
  let pdfBlob = null;

  if (includePdf) {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [210, 148.5],
      compress: true
    });
    const ratio = elH / elW;
    let drawW = 210;
    let drawH = 210 * ratio;
    let offsetX = 0;
    if (drawH > 148.5) {
      drawH = 148.5;
      drawW = 148.5 / ratio;
      offsetX = (210 - drawW) / 2;
    }
    pdf.addImage(jpegDataUrl, 'JPEG', offsetX, 0, drawW, drawH, undefined, 'FAST');
    const pdfUri = pdf.output('datauristring');
    pdfBase64 = pdfUri.split(',')[1] || '';
    pdfBlob = pdf.output('blob');
  }

  return { jpegDataUrl, jpegBase64, jpegBlob, pdfBase64, pdfBlob };
}

export function base64ToBlob(base64, mimeType = 'application/octet-stream') {
  if (!base64) return null;
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function convertImageDataUrlToPngBlob(imageDataUrl) {
  const img = await loadImage(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('ไม่สามารถสร้างรูป PNG สำหรับคลิปบอร์ดได้'));
    }, 'image/png');
  });
}

export async function copyReceiptImageToClipboard(imageDataUrl) {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
    return false;
  }
  try {
    const pngBlob = await convertImageDataUrlToPngBlob(imageDataUrl);
    await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export function downloadBlobFile(blob, filename) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function canNativeShareFiles(files) {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      Array.isArray(files) &&
      files.length > 0 &&
      navigator.canShare({ files })
    );
  } catch {
    return false;
  }
}
