'use client';

import React, { useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { supabase } from '@/lib/supabase';

export interface OmrQuestion {
  num: number;
  type: string; // 'mcq' | 'short' | 'essay' 등
  answer: string;
  score: number;
  unit?: string;
}

export interface OmrExam {
  id: string;
  title: string;
  questions: OmrQuestion[];
}

export interface OmrStudent {
  id: string;
  name: string;
  school?: string;
  grade?: string;
}

interface ScannedSheet {
  pageNo: number;
  studentId: string;
  studentName: string;
  mcqAnswers: Record<number, string>; // { 1: '3', 2: '1,4', ... }
  bubbleStatus: Record<number, 'ok' | 'blank' | 'multi'>;
  subjectiveScores: Record<number, string>; // { 21: '8', ... }
  markerWarning: boolean;
  previewUrl: string;
}

interface OmrManagerProps {
  exam: OmrExam | null;
  classNameLabel: string;
  students: OmrStudent[];
  onSaved: () => void | Promise<void>;
}

const ROWS_PER_COL = 15;

// 문항 수에 따른 단 수 계산 (1~30번: 2단 / 31~45번: 3단 / 46~60번: 4단)
function getColumnCount(maxMcqNum: number): number {
  if (maxMcqNum <= 30) return 2;
  if (maxMcqNum <= 45) return 3;
  return 4;
}

// A4(210mm x 297mm) 기준 문항 번호·보기 버블 좌표 계산 (인쇄 & 스캔 공용)
function getColumnLayout(qNum: number, colCount: number) {
  const colIdx = Math.floor((qNum - 1) / ROWS_PER_COL);
  const row = (qNum - 1) % ROWS_PER_COL;
  const yMm = 78 + row * 12.5;

  if (colCount === 2) {
    const isRightCol = colIdx === 1;
    return {
      row,
      yMm,
      numLeftMm: isRightCol ? 112 : 25,
      numWidthMm: 13,
      firstChoiceX: isRightCol ? 129 : 42,
      choiceStepMm: 12,
    };
  }

  const totalBoxLeftMm = 23;
  const totalBoxWidthMm = 164;
  const colWidthMm = totalBoxWidthMm / colCount;
  const colLeftMm = totalBoxLeftMm + colIdx * colWidthMm;

  if (colCount === 3) {
    return {
      row,
      yMm,
      numLeftMm: colLeftMm + 1.5,
      numWidthMm: 9.5,
      firstChoiceX: colLeftMm + 15.5,
      choiceStepMm: 8.5,
    };
  }

  // 4단 (46~60문항)
  return {
    row,
    yMm,
    numLeftMm: colLeftMm + 1.0,
    numWidthMm: 7.5,
    firstChoiceX: colLeftMm + 11.5,
    choiceStepMm: 6.6,
  };
}

function getBubbleCenterMm(qNum: number, choice: number, colCount: number) {
  const layout = getColumnLayout(qNum, colCount);
  const xMm = layout.firstChoiceX + (choice - 1) * layout.choiceStepMm;
  return { xMm, yMm: layout.yMm };
}

// '정답: 4', '④', '1, 4' 등 다양한 형태의 정답에서 순수 번호만 추출
function extractValidAnswers(rawAnswer: unknown): string[] {
  const str = String(rawAnswer ?? '').trim();
  if (!str) return [];

  const cleaned = str.replace(/^(정답|답)\s*[:：]?\s*/i, '').trim();
  const circleMap: Record<string, string> = {
    '①': '1',
    '②': '2',
    '③': '3',
    '④': '4',
    '⑤': '5',
  };
  const mapped = cleaned.replace(/[①②③④⑤]/g, (ch) => circleMap[ch] || ch);

  return mapped
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
}

export default function OmrManager({
  exam,
  classNameLabel,
  students,
  onSaved,
}: OmrManagerProps) {
  const [printing, setPrinting] = useState(false);
  const [blankCount, setBlankCount] = useState(2);
  const [showScanModal, setShowScanModal] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sheets, setSheets] = useState<ScannedSheet[]>([]);
  const [activePreview, setActivePreview] = useState<string | null>(null);

  if (!exam) return null;

  const mcqQuestions = (exam.questions || [])
    .filter((q) => q.type === 'mcq' && q.num <= 60)
    .sort((a, b) => a.num - b.num);
  const subjQuestions = (exam.questions || [])
    .filter((q) => q.type !== 'mcq')
    .sort((a, b) => a.num - b.num);
  const maxMcqNum = mcqQuestions.length > 0 ? Math.max(...mcqQuestions.map((q) => q.num)) : 0;
  const colCount = getColumnCount(maxMcqNum);

  // 문항 배점 합계가 100점 미만일 때 기본점수 자동 계산
  const questionTotalScore = (exam.questions || []).reduce(
    (sum, q) => sum + (Number(q.score) || 0),
    0
  );
  const baseScore =
    questionTotalScore > 0 && questionTotalScore < 100
      ? Math.round((100 - questionTotalScore) * 10) / 10
      : 0;

  // 1. A4 OMR 용지 인쇄 / PDF 저장 창 열기
  const handlePrintOmr = async () => {
    if (maxMcqNum === 0) {
      alert('객관식 문항이 등록된 시험지만 OMR 용지를 생성할 수 있습니다.');
      return;
    }

    setPrinting(true);
    try {
      const targets: { id: string; name: string; sub: string }[] = students.map((st) => ({
        id: st.id,
        name: st.name,
        sub: [st.school, st.grade].filter(Boolean).join(' '),
      }));

      for (let i = 0; i < blankCount; i++) {
        targets.push({
          id: 'BLANK',
          name: '성명 : _______________',
          sub: '예비 OMR (스캔 후 학생 선택)',
        });
      }

      if (targets.length === 0) {
        alert('출력할 대상 학생이 없습니다.');
        return;
      }

      const colWidthMm = 164 / colCount;
      const numFontSizePt = colCount === 2 ? 10 : colCount === 3 ? 9.5 : 8.5;

      let colHeadersHtml = '';
      for (let i = 0; i < colCount; i++) {
        const startQ = i * ROWS_PER_COL + 1;
        const endQ = (i + 1) * ROWS_PER_COL;
        const leftMm = (i * colWidthMm).toFixed(2);
        const widthMm = colWidthMm.toFixed(2);

        colHeadersHtml += `
          <div style="position:absolute; left:${leftMm}mm; top:0; width:${widthMm}mm; height:7mm; line-height:7mm;
                      background:#111; color:#fff; font-size:8.5pt; font-weight:700; text-align:center;
                      box-sizing:border-box; ${i > 0 ? 'border-left:1px solid #fff;' : ''}">
            ${startQ}번 ~ ${endQ}번 답안란
          </div>
        `;

        if (i > 0) {
          colHeadersHtml += `
            <div style="position:absolute; left:${leftMm}mm; top:7mm; width:0; height:190mm; border-left:1px dashed #9ca3af;"></div>
          `;
        }
      }

      const pagesHtml: string[] = [];

      for (const target of targets) {
        const qrDataUrl = await QRCode.toDataURL(`OMR:${exam.id}:${target.id}`, {
          margin: 1,
          width: 220,
          color: { dark: '#000000', light: '#ffffff' },
        });

        let bubblesHtml = '';
        for (let q = 1; q <= maxMcqNum; q++) {
          const layout = getColumnLayout(q, colCount);

          bubblesHtml += `
            <div style="position:absolute; left:${layout.numLeftMm.toFixed(2)}mm; top:${(layout.yMm - 3.4).toFixed(2)}mm;
                        width:${layout.numWidthMm.toFixed(2)}mm; height:6.8mm;
                        line-height:6.8mm; font-size:${numFontSizePt}pt; font-weight:700; text-align:right; padding-right:1.5mm;
                        box-sizing:border-box; background:${layout.row % 2 === 1 ? '#f3f4f6' : 'transparent'}; border-radius:2px;">
              ${q}
            </div>
          `;

          for (let c = 1; c <= 5; c++) {
            const { xMm, yMm: cy } = getBubbleCenterMm(q, c, colCount);
            bubblesHtml += `
              <div style="position:absolute; left:${(xMm - 1.8).toFixed(2)}mm; top:${(cy - 3.2).toFixed(2)}mm;
                          width:3.6mm; height:6.4mm;
                          border:1.1px solid #222; border-radius:999px; box-sizing:border-box;
                          text-align:center; line-height:5.8mm; font-size:6.8pt; color:#9ca3af; font-weight:600;">
                ${c}
              </div>
            `;
          }
        }

        pagesHtml.push(`
          <div class="omr-page">
            <!-- 4개 모서리 기준 마커 (중심: (15,15), (195,15), (15,282), (195,282)) -->
            <div class="marker" style="left:11mm; top:11mm;"></div>
            <div class="marker" style="left:191mm; top:11mm;"></div>
            <div class="marker" style="left:11mm; top:278mm;"></div>
            <div class="marker" style="left:191mm; top:278mm;"></div>

            <!-- 상단 헤더 -->
            <div style="position:absolute; left:24mm; top:18mm; width:132mm; height:42mm;
                        border:1.5px solid #111; border-radius:4px; padding:3.5mm 5mm; box-sizing:border-box;">
              <div style="font-size:9pt; color:#4b5563; font-weight:600;">
                ${classNameLabel || '클래스'} · 객관식 ${mcqQuestions.length}문항${
          subjQuestions.length > 0 ? ` (서술형 ${subjQuestions.length}문항 별도 채점)` : ''
        }
              </div>
              <div style="font-size:14pt; font-weight:800; color:#111; margin-top:1.5mm; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${exam.title}
              </div>
              <div style="margin-top:4mm; display:flex; align-items:baseline; gap:4mm;">
                <span style="font-size:15pt; font-weight:800; color:#000;">${target.name}</span>
                <span style="font-size:9.5pt; color:#4b5563;">${target.sub}</span>
              </div>
              <div style="font-size:8pt; color:#6b7280; margin-top:2.5mm;">
                ※ 컴퓨터용 사인펜 또는 진한 검은색 펜으로 원 안을 빈틈없이 칠해주세요.
              </div>
            </div>

            <!-- 우측 상단 QR 코드 -->
            <div style="position:absolute; left:160mm; top:18mm; width:28mm; height:42mm;
                        border:1.5px solid #111; border-radius:4px; text-align:center; padding-top:2mm; box-sizing:border-box;">
              <img src="${qrDataUrl}" style="width:24mm; height:24mm; display:block; margin:0 auto;" />
              <div style="font-size:7pt; color:#374151; margin-top:1.5mm; font-weight:700;">자동채점 식별코드</div>
              <div style="font-size:6.5pt; color:#6b7280;">훼손 금지</div>
            </div>

            <!-- 답안 영역 외곽선 -->
            <div style="position:absolute; left:23mm; top:66mm; width:164mm; height:197mm;
                        border:1.5px solid #111; border-radius:4px; box-sizing:border-box; overflow:hidden;">
              ${colHeadersHtml}
            </div>

            ${bubblesHtml}

            <div style="position:absolute; left:24mm; top:267mm; width:162mm; text-align:center; font-size:8pt; color:#6b7280;">
              스캔 시 네 모서리의 검은 사각형 기준점이 잘리지 않도록 용지를 바르게 넣어주세요.
            </div>
          </div>
        `);
      }

      const printWin = window.open('', '_blank', 'width=900,height=1000');
      if (!printWin) {
        alert('팝업 차단을 해제한 뒤 다시 눌러주세요.');
        return;
      }

      printWin.document.write(`
        <!doctype html>
        <html lang="ko">
        <head>
          <meta charset="utf-8" />
          <title>${exam.title} - OMR 답안지</title>
          <style>
            @page { size: A4 portrait; margin: 0; }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            body { margin: 0; padding: 0; background: #e5e7eb; font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; }
            .omr-page {
              position: relative;
              width: 210mm;
              height: 297mm;
              background: #ffffff;
              margin: 0 auto 10mm auto;
              page-break-after: always;
              break-after: page;
              overflow: hidden;
            }
            .omr-page:last-child { page-break-after: auto; break-after: auto; }
            .marker {
              position: absolute;
              width: 8mm;
              height: 8mm;
              background: #000000;
            }
            @media print {
              body { background: #ffffff; }
              .omr-page { margin: 0; }
            }
          </style>
        </head>
        <body>
          ${pagesHtml.join('')}
          <script>
            window.onload = function() {
              setTimeout(function() { window.print(); }, 250);
            };
          </script>
        </body>
        </html>
      `);
      printWin.document.close();
    } finally {
      setPrinting(false);
    }
  };

  // 적분 이미지(Summed-Area Table)를 이용한 4개 모서리 검은 사각형 중심 검출
  const detectCorners = (gray: Uint8Array, w: number, h: number, thresh: number) => {
    const integral = new Uint32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const rowOffset = y * w;
      const intRow = (y + 1) * (w + 1);
      const prevIntRow = y * (w + 1);
      for (let x = 0; x < w; x++) {
        rowSum += gray[rowOffset + x] < thresh ? 1 : 0;
        integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
      }
    }

    const box = Math.max(12, Math.round(w * 0.032));
    const searchW = Math.round(w * 0.18);
    const searchH = Math.round(h * 0.18);
    const marginX = Math.round(w * 0.015);
    const marginY = Math.round(h * 0.015);

    const findInRegion = (xStart: number, yStart: number, xEnd: number, yEnd: number) => {
      let bestScore = 0;
      let bestX = -1;
      let bestY = -1;
      const step = 2;

      for (let y = yStart; y <= yEnd - box; y += step) {
        for (let x = xStart; x <= xEnd - box; x += step) {
          const sum =
            integral[(y + box) * (w + 1) + (x + box)] -
            integral[y * (w + 1) + (x + box)] -
            integral[(y + box) * (w + 1) + x] +
            integral[y * (w + 1) + x];
          if (sum > bestScore) {
            bestScore = sum;
            bestX = x;
            bestY = y;
          }
        }
      }

      if (bestScore < box * box * 0.65 || bestX < 0) return null;

      const pad = Math.round(box * 0.35);
      const rx0 = Math.max(0, bestX - pad);
      const ry0 = Math.max(0, bestY - pad);
      const rx1 = Math.min(w - 1, bestX + box + pad);
      const ry1 = Math.min(h - 1, bestY + box + pad);

      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          if (gray[y * w + x] < thresh) {
            sumX += x;
            sumY += y;
            count++;
          }
        }
      }
      if (count === 0) return null;
      return { x: sumX / count, y: sumY / count };
    };

    const tl = findInRegion(marginX, marginY, searchW, searchH);
    const tr = findInRegion(w - searchW, marginY, w - marginX, searchH);
    const bl = findInRegion(marginX, h - searchH, searchW, h - marginY);
    const br = findInRegion(w - searchW, h - searchH, w - marginX, h - marginY);

    return { tl, tr, bl, br };
  };

  // 단일 이미지(Canvas)에서 QR + 전체 객관식 버블 판독
  const processCanvas = (canvas: HTMLCanvasElement, pageNo: number): ScannedSheet => {
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // 1. QR 코드 판독 (우상단 우선 탐색 후 전체 탐색)
    let qrText = '';
    const trX = Math.floor(w * 0.55);
    const trW = w - trX;
    const trH = Math.floor(h * 0.35);
    const trData = ctx.getImageData(trX, 0, trW, trH);
    const qrTopRight = jsQR(trData.data, trW, trH);
    if (qrTopRight?.data) {
      qrText = qrTopRight.data;
    } else {
      const qrFull = jsQR(data, w, h);
      if (qrFull?.data) qrText = qrFull.data;
    }

    let matchedStudentId = '';
    if (qrText.startsWith('OMR:')) {
      const parts = qrText.split(':');
      if (parts[2] && parts[2] !== 'BLANK') {
        matchedStudentId = parts[2];
      }
    }
    const matchedStudent = students.find((s) => s.id === matchedStudentId);

    // 2. 그레이스케일 변환 및 적응형 밝기 임계값 계산
    const gray = new Uint8Array(w * h);
    let sampleSum = 0;
    let sampleCnt = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      gray[p] = lum;
      if ((p & 15) === 0) {
        sampleSum += lum;
        sampleCnt++;
      }
    }
    const meanLum = sampleCnt > 0 ? sampleSum / sampleCnt : 220;
    const thresh = Math.max(115, Math.min(185, Math.round(meanLum * 0.72)));

    // 3. 네 모서리 기준 마커 검출
    const corners = detectCorners(gray, w, h, thresh);
    const markerWarning = !corners.tl || !corners.tr || !corners.bl || !corners.br;

    const tl = corners.tl || { x: (15 / 210) * w, y: (15 / 297) * h };
    const tr = corners.tr || { x: (195 / 210) * w, y: (15 / 297) * h };
    const bl = corners.bl || { x: (15 / 210) * w, y: (282 / 297) * h };
    const br = corners.br || { x: (195 / 210) * w, y: (282 / 297) * h };

    const topSpanPx = Math.hypot(tr.x - tl.x, tr.y - tl.y);
    const radiusMm = colCount >= 3 ? 1.15 : 1.25;
    const sampleRadiusPx = Math.max(4, Math.round((radiusMm / 180) * topSpanPx));

    // 디버그 확인용 미리보기 캔버스 생성
    const prevCanvas = document.createElement('canvas');
    const prevScale = 700 / w;
    prevCanvas.width = 700;
    prevCanvas.height = Math.round(h * prevScale);
    const pCtx = prevCanvas.getContext('2d')!;
    pCtx.drawImage(canvas, 0, 0, prevCanvas.width, prevCanvas.height);

    // 기준점 표시
    pCtx.strokeStyle = markerWarning ? '#ef4444' : '#10b981';
    pCtx.lineWidth = 2;
    [tl, tr, bl, br].forEach((pt) => {
      pCtx.strokeRect(pt.x * prevScale - 8, pt.y * prevScale - 8, 16, 16);
    });

    // 4. 문항별 마킹 판독
    const mcqAnswers: Record<number, string> = {};
    const bubbleStatus: Record<number, 'ok' | 'blank' | 'multi'> = {};

    for (const q of mcqQuestions) {
      const ratios: number[] = [];
      const centers: { px: number; py: number }[] = [];

      for (let c = 1; c <= 5; c++) {
        const { xMm, yMm } = getBubbleCenterMm(q.num, c, colCount);
        const u = (xMm - 15) / 180;
        const v = (yMm - 15) / 267;
        const px =
          (1 - u) * (1 - v) * tl.x +
          u * (1 - v) * tr.x +
          (1 - u) * v * bl.x +
          u * v * br.x;
        const py =
          (1 - u) * (1 - v) * tl.y +
          u * (1 - v) * tr.y +
          (1 - u) * v * bl.y +
          u * v * br.y;
        centers.push({ px, py });

        let dark = 0;
        let total = 0;
        const cx = Math.round(px);
        const cy = Math.round(py);
        const r2 = sampleRadiusPx * sampleRadiusPx;

        for (let dy = -sampleRadiusPx; dy <= sampleRadiusPx; dy++) {
          const yy = cy + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -sampleRadiusPx; dx <= sampleRadiusPx; dx++) {
            if (dx * dx + dy * dy > r2) continue;
            const xx = cx + dx;
            if (xx < 0 || xx >= w) continue;
            total++;
            if (gray[yy * w + xx] < thresh) dark++;
          }
        }
        ratios.push(total > 0 ? dark / total : 0);
      }

      const minRatio = Math.min(...ratios);
      const cutoff = Math.max(0.26, minRatio + 0.16);
      const marked: number[] = [];

      ratios.forEach((r, idx) => {
        if (r >= cutoff) marked.push(idx + 1);
      });

      if (marked.length === 1) {
        mcqAnswers[q.num] = String(marked[0]);
        bubbleStatus[q.num] = 'ok';
      } else if (marked.length === 0) {
        mcqAnswers[q.num] = '';
        bubbleStatus[q.num] = 'blank';
      } else {
        mcqAnswers[q.num] = marked.join(',');
        bubbleStatus[q.num] = 'multi';
      }

      // 미리보기 이미지에 판독된 버블 표시
      centers.forEach((pt, idx) => {
        const isMarked = marked.includes(idx + 1);
        pCtx.beginPath();
        pCtx.arc(pt.px * prevScale, pt.py * prevScale, sampleRadiusPx * prevScale, 0, Math.PI * 2);
        pCtx.strokeStyle = isMarked
          ? marked.length === 1
            ? '#3b82f6'
            : '#ef4444'
          : 'rgba(156, 163, 175, 0.35)';
        pCtx.lineWidth = isMarked ? 2 : 1;
        pCtx.stroke();
      });
    }

    const subjectiveScores: Record<number, string> = {};
    subjQuestions.forEach((sq) => {
      subjectiveScores[sq.num] = '';
    });

    return {
      pageNo,
      studentId: matchedStudent?.id || '',
      studentName: matchedStudent?.name || '',
      mcqAnswers,
      bubbleStatus,
      subjectiveScores,
      markerWarning,
      previewUrl: prevCanvas.toDataURL('image/jpeg', 0.8),
    };
  };

  // 2. 스캔 PDF / 이미지 파일 업로드 처리
  const handleScanFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setScanning(true);
    try {
      const resultsList: ScannedSheet[] = [];
      let pageCounter = 1;

      for (const file of files) {
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const pdfjsLib = await import('pdfjs-dist');
          pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

          const arrayBuffer = await file.arrayBuffer();
          const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

          for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const baseViewport = page.getViewport({ scale: 1 });
            const scale = 1654 / baseViewport.width;
            const viewport = page.getViewport({ scale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            const ctx = canvas.getContext('2d')!;
            await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;

            resultsList.push(processCanvas(canvas, pageCounter++));
          }
        } else if (file.type.startsWith('image/')) {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = reject;
            image.src = URL.createObjectURL(file);
          });

          const canvas = document.createElement('canvas');
          const targetW = 1654;
          const scale = targetW / img.width;
          canvas.width = targetW;
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          resultsList.push(processCanvas(canvas, pageCounter++));
        }
      }

      setSheets(resultsList);
    } catch (err) {
      console.error(err);
      alert('스캔 파일 분석 중 오류가 발생했습니다. PDF 또는 JPG/PNG 파일인지 확인해 주세요.');
    } finally {
      setScanning(false);
      e.target.value = '';
    }
  };

  // 검수 화면에서 개별 객관식 답안 수정
  const updateMcqAnswer = (idx: number, qNum: number, val: string) => {
    setSheets((prev) =>
      prev.map((sh, i) => {
        if (i !== idx) return sh;
        const clean = val.trim();
        return {
          ...sh,
          mcqAnswers: { ...sh.mcqAnswers, [qNum]: clean },
          bubbleStatus: {
            ...sh.bubbleStatus,
            [qNum]: clean === '' ? 'blank' : clean.includes(',') ? 'multi' : 'ok',
          },
        };
      })
    );
  };

  // 검수 화면에서 서술형 점수 수정
  const updateSubjScore = (idx: number, qNum: number, val: string) => {
    setSheets((prev) =>
      prev.map((sh, i) => {
        if (i !== idx) return sh;
        return {
          ...sh,
          subjectiveScores: { ...sh.subjectiveScores, [qNum]: val },
        };
      })
    );
  };

  // 예상 총점 계산 (문항 배점 합계가 100점 미만인 경우 기본점수 자동 합산)
  const calcSheetScore = (sheet: ScannedSheet) => {
    let earnedScore = 0;
    const wrongNumbers: number[] = [];
    const answersMap: Record<string, string> = {};

    for (const q of mcqQuestions) {
      const studentAns = (sheet.mcqAnswers[q.num] || '').trim();
      answersMap[String(q.num)] = studentAns;
      const validAnswers = extractValidAnswers(q.answer);
      const normalizedStudent = studentAns
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .sort()
        .join(',');
      const normalizedTarget = [...validAnswers].sort().join(',');
      const isRight =
        studentAns !== '' &&
        (validAnswers.includes(studentAns) ||
          (validAnswers.length > 1 && normalizedStudent === normalizedTarget));

      if (isRight) {
        earnedScore += Number(q.score || 0);
      } else {
        wrongNumbers.push(q.num);
      }
    }

    for (const sq of subjQuestions) {
      const raw = (sheet.subjectiveScores[sq.num] || '').trim();
      const earned = raw === '' ? 0 : Number(raw);
      answersMap[String(sq.num)] = raw;
      earnedScore += isNaN(earned) ? 0 : earned;
      if (isNaN(earned) || earned < Number(sq.score || 0)) {
        wrongNumbers.push(sq.num);
      }
    }

    const finalTotal = Math.round((earnedScore + baseScore) * 10) / 10;

    return {
      total: finalTotal,
      wrongNumbers: wrongNumbers.sort((a, b) => a - b),
      answersMap,
    };
  };

  // 3. 판독 결과 일괄 DB 저장
  const handleSaveAll = async () => {
    const validSheets = sheets.filter((s) => s.studentId);
    if (validSheets.length === 0) {
      alert('학생이 매칭된 답안지가 없습니다. 예비 OMR인 경우 학생을 먼저 선택해 주세요.');
      return;
    }

    const unmappedCount = sheets.length - validSheets.length;
    if (unmappedCount > 0) {
      const ok = confirm(
        `학생이 지정되지 않은 답안지 ${unmappedCount}장은 제외하고 ${validSheets.length}명만 저장할까요?`
      );
      if (!ok) return;
    }

    setSaving(true);
    try {
      for (const sh of validSheets) {
        const { total, wrongNumbers, answersMap } = calcSheetScore(sh);

        const { data: existing } = await supabase
          .from('exam_results')
          .select('id')
          .eq('exam_id', exam.id)
          .eq('student_id', sh.studentId)
          .maybeSingle();

        if (existing?.id) {
          await supabase
            .from('exam_results')
            .update({
              score: total,
              answers: answersMap,
              wrong_numbers: wrongNumbers,
            })
            .eq('id', existing.id);
        } else {
          await supabase.from('exam_results').insert({
            exam_id: exam.id,
            student_id: sh.studentId,
            score: total,
            answers: answersMap,
            wrong_numbers: wrongNumbers,
          });
        }
      }

      alert(`${validSheets.length}명의 OMR 채점 결과가 저장되었습니다.`);
      setShowScanModal(false);
      setSheets([]);
      await onSaved();
    } catch (err) {
      console.error(err);
      alert('저장 중 오류가 발생했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center bg-[#0f1117] border border-gray-700 rounded-lg px-2 py-1">
          <span className="text-[11px] text-gray-400 mr-1.5">예비</span>
          <input
            type="number"
            min={0}
            max={20}
            value={blankCount}
            onChange={(e) => setBlankCount(Math.max(0, Number(e.target.value)))}
            className="w-9 bg-transparent text-xs text-white text-center focus:outline-none"
          />
          <span className="text-[11px] text-gray-400 mr-2">장</span>
          <button
            type="button"
            onClick={handlePrintOmr}
            disabled={printing}
            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition disabled:opacity-50"
          >
            {printing ? '생성 중...' : 'OMR 용지 인쇄'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowScanModal(true)}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition"
        >
          OMR 스캔 일괄채점
        </button>
      </div>

      {/* OMR 스캔 업로드 및 검수 모달 */}
      {showScanModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#161922] border border-gray-800 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* 모달 헤더 */}
            <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-white">OMR 스캔 일괄 채점 ({exam.title})</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  복합기로 한 번에 스캔한 다중 페이지 PDF 또는 이미지(JPG/PNG) 파일을 선택하세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScanModal(false)}
                className="text-gray-400 hover:text-white text-sm px-2 py-1"
              >
                닫기 ✕
              </button>
            </div>

            {/* 파일 업로드 바 */}
            <div className="px-6 py-3 bg-[#0f1117] border-b border-gray-800 flex flex-wrap items-center justify-between gap-3">
              <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition">
                <span>{scanning ? '스캔본 판독 중...' : '스캔 파일 선택 (PDF / JPG / PNG)'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  multiple
                  disabled={scanning}
                  onChange={handleScanFiles}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-4 text-xs text-gray-400">
                <span>
                  <span className="inline-block w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500 mr-1" />
                  미마킹(빈칸)
                </span>
                <span>
                  <span className="inline-block w-2.5 h-2.5 rounded-sm bg-rose-500/40 border border-rose-500 mr-1" />
                  복수 마킹(2개 이상)
                </span>
              </div>
            </div>

            {/* 판독 결과 검수 테이블 */}
            <div className="flex-1 overflow-auto p-6">
              {sheets.length === 0 ? (
                <div className="h-60 flex flex-col items-center justify-center text-gray-400 text-sm border border-dashed border-gray-800 rounded-xl">
                  <p>스캔된 OMR 파일을 업로드하면 학생별 객관식 답안이 자동으로 채워집니다.</p>
                  <p className="text-xs text-gray-500 mt-1">
                    미마킹·복수마킹 항목만 색상으로 표시되며, 서술형이 있는 경우 오른쪽 칸에 점수를 입력하세요.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-[#0f1117] text-gray-400 border-b border-gray-800">
                        <th className="py-2.5 px-2 whitespace-nowrap">페이지</th>
                        <th className="py-2.5 px-2 whitespace-nowrap">학생 매칭</th>
                        <th className="py-2.5 px-2 whitespace-nowrap">스캔확인</th>
                        {mcqQuestions.map((q) => (
                          <th key={q.num} className="py-2.5 px-1 text-center min-w-[34px]">
                            {q.num}번
                            <div className="text-[10px] text-emerald-400 font-normal">
                              ({extractValidAnswers(q.answer).join(',') || q.answer})
                            </div>
                          </th>
                        ))}
                        {subjQuestions.map((sq) => (
                          <th key={sq.num} className="py-2.5 px-2 text-center whitespace-nowrap text-amber-300">
                            서술 {sq.num}번
                            <div className="text-[10px] text-gray-400 font-normal">(배점 {sq.score})</div>
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">예상총점</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/80">
                      {sheets.map((sh, idx) => {
                        const { total } = calcSheetScore(sh);
                        return (
                          <tr key={idx} className="hover:bg-white/[0.02]">
                            <td className="py-2 px-2 text-gray-400 whitespace-nowrap">
                              #{sh.pageNo}
                              {sh.markerWarning && (
                                <span
                                  title="모서리 기준점 일부가 흐려 기본 여백으로 보정되었습니다."
                                  className="ml-1 text-amber-400"
                                >
                                  ⚠
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <select
                                value={sh.studentId}
                                onChange={(e) => {
                                  const sid = e.target.value;
                                  const st = students.find((s) => s.id === sid);
                                  setSheets((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, studentId: sid, studentName: st?.name || '' }
                                        : item
                                    )
                                  );
                                }}
                                className={`bg-[#0f1117] border rounded px-2 py-1 text-xs ${
                                  sh.studentId
                                    ? 'border-gray-700 text-white'
                                    : 'border-rose-500 text-rose-300'
                                }`}
                              >
                                <option value="">-- 학생 선택 --</option>
                                {students.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setActivePreview(sh.previewUrl)}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px]"
                              >
                                미리보기
                              </button>
                            </td>
                            {mcqQuestions.map((q) => {
                              const st = sh.bubbleStatus[q.num];
                              const val = sh.mcqAnswers[q.num] || '';
                              return (
                                <td key={q.num} className="py-1.5 px-1 text-center">
                                  <input
                                    type="text"
                                    value={val}
                                    onChange={(e) => updateMcqAnswer(idx, q.num, e.target.value)}
                                    className={`w-8 text-center py-1 rounded border text-xs font-semibold focus:outline-none ${
                                      st === 'multi'
                                        ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                                        : st === 'blank'
                                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                                        : 'bg-[#0f1117] border-gray-700 text-white'
                                    }`}
                                  />
                                </td>
                              );
                            })}
                            {subjQuestions.map((sq) => (
                              <td key={sq.num} className="py-1.5 px-2 text-center">
                                <input
                                  type="number"
                                  step="0.5"
                                  min={0}
                                  max={sq.score}
                                  placeholder="점수"
                                  value={sh.subjectiveScores[sq.num] || ''}
                                  onChange={(e) => updateSubjScore(idx, sq.num, e.target.value)}
                                  className="w-14 text-center py-1 rounded bg-[#0f1117] border border-amber-500/50 text-amber-200 text-xs focus:outline-none"
                                />
                              </td>
                            ))}
                            <td className="py-2 px-3 text-right font-bold text-blue-400 whitespace-nowrap">
                              {total}점
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 모달 하단 저장 버튼 */}
            <div className="px-6 py-4 border-t border-gray-800 flex flex-wrap items-center justify-between gap-2 bg-[#12151d]">
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                <span>
                  총 {sheets.length}장 판독됨 (학생 매칭 완료: {sheets.filter((s) => s.studentId).length}명)
                </span>
                {baseScore > 0 && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-medium">
                    기본점수 +{baseScore}점 자동 합산 (문항 배점 합계 {questionTotalScore}점)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowScanModal(false)}
                  className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-medium"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={saving || sheets.length === 0}
                  onClick={handleSaveAll}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'DB 저장 중...' : '일괄 채점 및 저장'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 개별 OMR 판독 영역 시각화 미리보기 팝업 */}
      {activePreview && (
        <div
          onClick={() => setActivePreview(null)}
          className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#161922] border border-gray-700 rounded-xl p-3 max-w-xl w-full"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-200">
                판독 좌표 확인 (파란 원: 인식된 마킹 / 초록 사각형: 모서리 기준점)
              </span>
              <button
                type="button"
                onClick={() => setActivePreview(null)}
                className="text-xs text-gray-400 hover:text-white"
              >
                닫기 ✕
              </button>
            </div>
            <img src={activePreview} alt="OMR 판독 미리보기" className="w-full rounded border border-gray-800" />
          </div>
        </div>
      )}
    </>
  );
}