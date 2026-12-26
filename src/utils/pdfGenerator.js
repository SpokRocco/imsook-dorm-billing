import { jsPDF } from 'jspdf';
import { toPng, toJpeg } from 'html-to-image';

/**
 * Render an array of fixed-size A4 DOM elements into a multi-page A4 PDF file.
 * Guarantee: Each element in `elements` maps 1:1 to exactly ONE PDF page (no cut-off or spillover).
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

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (onProgress) onProgress(i + 1, elements.length);

    const elW = Math.max(el.offsetWidth || 794, 1);
    const elH = Math.max(el.offsetHeight || 1122, 1);

    const dataUrl = await toPng(el, {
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
        border: 'none'
      },
      cacheBust: false,
      skipFonts: false
    });

    if (i > 0) {
      pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
    }

    const ratio = elH / elW;
    const targetRatio = pageHeightMm / pageWidthMm;
    let drawW = pageWidthMm;
    let drawH = pageWidthMm * ratio;
    let offsetX = 0;

    if (drawH > pageHeightMm + 0.5) {
      drawH = pageHeightMm;
      drawW = pageHeightMm / ratio;
      offsetX = (pageWidthMm - drawW) / 2;
    } else if (Math.abs(targetRatio - ratio) < 0.025) {
      drawH = pageHeightMm;
    }

    pdf.addImage(dataUrl, 'PNG', offsetX, 0, drawW, drawH, undefined, 'FAST');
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

  const jpegDataUrl = await toJpeg(element, {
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
  });

  const jpegBase64 = includeJpeg ? (jpegDataUrl.split(',')[1] || '') : '';
  let pdfBase64 = '';

  if (includePdf) {
    // Half-A4 exact size: 210mm wide x 148.5mm tall (A5 Landscape)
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
  }

  return { jpegDataUrl, jpegBase64, pdfBase64 };
}
