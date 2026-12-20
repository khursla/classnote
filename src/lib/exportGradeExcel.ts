'use client';

import { supabase } from '@/lib/supabase';

export interface GradeClassInfo {
  id: string;
  name: string;
  subject: string;
  grade: string;
}

export interface GradeStudentInfo {
  id: string;
  name: string;
  school?: string;
  grade?: string;
}

export interface GradeSessionInfo {
  id: string;
  session_no: number;
  session_date?: string;
  topic?: string;
  exam_id?: string | null;
}

export interface GradeExamInfo {
  id: string;
  title: string;
  created_at?: string;
}

interface ExamResultRow {
  exam_id: string;
  student_id: string;
  score: number | string | null;
}

interface LinkedExamColumn {
  examId: string;
  title: string;
  sessionNo: number | null;
  sessionDate: string;
  labelShort: string;
}

interface ClassChartPoint {
  label: string;
  subLabel: string;
  avg: number | null;
  max: number | null;
  min: number | null;
}

interface StudentChartPoint {
  label: string;
  subLabel: string;
  studentScore: number | null;
  classAvg: number | null;
}

const FONT_STACK = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function round1(val: number): number {
  return Math.round((val + Number.EPSILON) * 10) / 10;
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }
  return dateStr;
}

function sanitizeFilename(name: string): string {
  return String(name || '성적표').replace(/[\\/:*?"<>|]/g, '_');
}

function colToLetter(col: number): string {
  let temp = col;
  let letter = '';
  while (temp > 0) {
    const rem = (temp - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    temp = Math.floor((temp - 1) / 26);
  }
  return letter;
}

function truncateText(text: string, maxLen: number): string {
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

async function createWorkbook(): Promise<any> {
  const mod: any = await import('exceljs');
  const WorkbookCtor = mod.Workbook ?? mod.default?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('exceljs Workbook 모듈을 불러오지 못했습니다.');
  }
  return new WorkbookCtor();
}

function downloadExcelBuffer(buffer: ArrayBuffer | Uint8Array, filename: string) {
  const blob = new Blob([buffer as BlobPart], { type: EXCEL_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Supabase PostgREST 기본 1,000행 제한 대응 분할 조회
async function fetchAllExamResultsByExams(examIds: string[]): Promise<ExamResultRow[]> {
  if (examIds.length === 0) return [];
  const allRows: ExamResultRow[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('exam_results')
      .select('exam_id, student_id, score')
      .in('exam_id', examIds)
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error('시험 성적 조회 실패: ' + error.message);
    }
    const batch = (data || []) as ExamResultRow[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
}

function drawRoundedTopRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function computeYMax(values: (number | null)[]): number {
  const nums = values.filter((v): v is number => v !== null && !Number.isNaN(v));
  const rawMax = nums.length > 0 ? Math.max(...nums) : 100;
  if (rawMax <= 100) return 100;
  return Math.ceil(rawMax / 20) * 20;
}

// 반 전체 회차별 성적 추이 차트 (Canvas -> raw base64 PNG)
function drawClassSummaryChart(title: string, points: ClassChartPoint[]): string {
  const W = 880;
  const H = 330;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(dpr, dpr);

  // 배경 & 테두리
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  // 상단 제목
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 15px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateText(title, 38), 24, 28);

  // 범례 (오른쪽 상단)
  const legendItems = [
    { label: '반 평균', color: '#3B82F6', type: 'bar' as const },
    { label: '최고점', color: '#059669', type: 'line' as const },
    { label: '최저점', color: '#E11D48', type: 'line' as const },
  ];
  let lx = W - 24;
  ctx.font = `600 11px ${FONT_STACK}`;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const item = legendItems[i];
    const tw = ctx.measureText(item.label).width;
    lx -= tw;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, lx, 28);
    lx -= 20;
    if (item.type === 'bar') {
      ctx.fillStyle = item.color;
      ctx.fillRect(lx, 23, 14, 10);
    } else {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, 28);
      ctx.lineTo(lx + 14, 28);
      ctx.stroke();
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(lx + 7, 28, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    lx -= 14;
  }

  const hasData = points.some((p) => p.avg !== null);
  const padLeft = 52;
  const padRight = 28;
  const padTop = 62;
  const padBottom = points.length > 10 ? 64 : 52;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;

  const yMax = computeYMax(points.flatMap((p) => [p.avg, p.max, p.min]));
  const yToPx = (v: number) => padTop + plotH - (Math.max(0, v) / yMax) * plotH;

  // 가로 눈금 & Y축 라벨
  const steps = 5;
  ctx.font = `500 11px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= steps; i++) {
    const val = (yMax / steps) * i;
    const y = yToPx(val);
    ctx.strokeStyle = i === 0 ? '#94A3B8' : '#E2E8F0';
    ctx.lineWidth = i === 0 ? 1.2 : 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.fillText(String(Math.round(val)), padLeft - 10, y);
  }

  if (!hasData) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 13px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('채점된 성적 데이터가 아직 없습니다.', padLeft + plotW / 2, padTop + plotH / 2);
    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  }

  const n = points.length;
  const slotW = plotW / Math.max(1, n);
  const barW = Math.min(46, Math.max(14, slotW * 0.46));
  const xAt = (idx: number) => padLeft + slotW * idx + slotW / 2;

  // 1) 반 평균 막대
  points.forEach((p, i) => {
    const cx = xAt(i);
    if (p.avg !== null) {
      const yTop = yToPx(p.avg);
      const barH = Math.max(0, padTop + plotH - yTop);
      ctx.fillStyle = '#3B82F6';
      drawRoundedTopRect(ctx, cx - barW / 2, yTop, barW, barH, 4);
      ctx.fill();

      if (barH >= 24 && n <= 16) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 10.5px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(String(round1(p.avg)), cx, yTop + 6);
      }
    }

    // X축 라벨
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    if (n > 10) {
      ctx.save();
      ctx.translate(cx, padTop + plotH + 10);
      ctx.rotate(-Math.PI / 5);
      ctx.font = `600 10px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(p.label, 8), 0, 0);
      ctx.restore();
    } else {
      ctx.font = `600 11px ${FONT_STACK}`;
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(p.label, 10), cx, padTop + plotH + 9);
      if (p.subLabel) {
        ctx.fillStyle = '#64748B';
        ctx.font = `400 10px ${FONT_STACK}`;
        ctx.fillText(p.subLabel, cx, padTop + plotH + 24);
      }
    }
  });

  // 2) 최고점 · 최저점 꺾은선
  const drawSeriesLine = (
    key: 'max' | 'min',
    color: string,
    labelPos: 'above' | 'below'
  ) => {
    const valid = points
      .map((p, idx) => ({ idx, val: p[key] }))
      .filter((item): item is { idx: number; val: number } => item.val !== null);

    if (valid.length >= 2) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      valid.forEach((item, k) => {
        const x = xAt(item.idx);
        const y = yToPx(item.val);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    valid.forEach((item) => {
      const x = xAt(item.idx);
      const y = yToPx(item.val);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.stroke();

      if (n <= 14) {
        ctx.fillStyle = color;
        ctx.font = `700 10px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        if (labelPos === 'above') {
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(round1(item.val)), x, Math.max(padTop - 2, y - 7));
        } else {
          ctx.textBaseline = 'top';
          ctx.fillText(String(round1(item.val)), x, Math.min(padTop + plotH - 12, y + 7));
        }
      }
    });
  };

  drawSeriesLine('max', '#059669', 'above');
  drawSeriesLine('min', '#E11D48', 'below');

  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

// 학생 개별 누적 성적 비교 차트 (본인 점수 vs 반 평균)
function drawStudentComparisonChart(
  title: string,
  avgLabel: string,
  points: StudentChartPoint[]
): string {
  const W = 880;
  const H = 330;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 15px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateText(title, 38), 24, 28);

  // 범례
  const legends = [
    { label: '본인 점수', color: '#2563EB', dashed: false },
    { label: avgLabel, color: '#F59E0B', dashed: true },
  ];
  let lx = W - 24;
  ctx.font = `600 11px ${FONT_STACK}`;
  for (let i = legends.length - 1; i >= 0; i--) {
    const item = legends[i];
    const tw = ctx.measureText(item.label).width;
    lx -= tw;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, lx, 28);
    lx -= 24;
    ctx.save();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2.4;
    if (item.dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(lx, 28);
    ctx.lineTo(lx + 18, 28);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(lx + 9, 28, 3, 0, Math.PI * 2);
    ctx.fill();
    lx -= 16;
  }

  const hasData = points.some((p) => p.studentScore !== null || p.classAvg !== null);
  const padLeft = 52;
  const padRight = 32;
  const padTop = 62;
  const padBottom = points.length > 10 ? 64 : 52;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;

  const yMax = computeYMax(points.flatMap((p) => [p.studentScore, p.classAvg]));
  const yToPx = (v: number) => padTop + plotH - (Math.max(0, v) / yMax) * plotH;

  const steps = 5;
  ctx.font = `500 11px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= steps; i++) {
    const val = (yMax / steps) * i;
    const y = yToPx(val);
    ctx.strokeStyle = i === 0 ? '#94A3B8' : '#E2E8F0';
    ctx.lineWidth = i === 0 ? 1.2 : 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();
    ctx.fillStyle = '#64748B';
    ctx.fillText(String(Math.round(val)), padLeft - 10, y);
  }

  if (!hasData) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 13px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('표시할 시험 성적이 없습니다.', padLeft + plotW / 2, padTop + plotH / 2);
    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  }

  const n = points.length;
  const xAt = (idx: number) =>
    n === 1 ? padLeft + plotW / 2 : padLeft + (plotW * idx) / (n - 1);

  // 본인 점수 아래 연한 영역 채우기
  const validStu = points
    .map((p, idx) => ({ idx, val: p.studentScore }))
    .filter((item): item is { idx: number; val: number } => item.val !== null);

  if (validStu.length >= 2) {
    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, 'rgba(37, 99, 235, 0.16)');
    grad.addColorStop(1, 'rgba(37, 99, 235, 0.01)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    validStu.forEach((item, k) => {
      const x = xAt(item.idx);
      const y = yToPx(item.val);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xAt(validStu[validStu.length - 1].idx), padTop + plotH);
    ctx.lineTo(xAt(validStu[0].idx), padTop + plotH);
    ctx.closePath();
    ctx.fill();
  }

  // 평균선 (점선)
  const validAvg = points
    .map((p, idx) => ({ idx, val: p.classAvg }))
    .filter((item): item is { idx: number; val: number } => item.val !== null);

  if (validAvg.length >= 2) {
    ctx.save();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    validAvg.forEach((item, k) => {
      const x = xAt(item.idx);
      const y = yToPx(item.val);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 본인 점수선 (실선)
  if (validStu.length >= 2) {
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    validStu.forEach((item, k) => {
      const x = xAt(item.idx);
      const y = yToPx(item.val);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // 점 & 겹침 방지 라벨 + X축 라벨
  points.forEach((p, i) => {
    const x = xAt(i);

    if (p.classAvg !== null) {
      const y = yToPx(p.classAvg);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (p.studentScore !== null) {
      const y = yToPx(p.studentScore);
      ctx.fillStyle = '#2563EB';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (n <= 14) {
      const stuY = p.studentScore !== null ? yToPx(p.studentScore) : null;
      const avgY = p.classAvg !== null ? yToPx(p.classAvg) : null;
      const stuAbove =
        p.studentScore === null || p.classAvg === null || p.studentScore >= p.classAvg;

      ctx.font = `700 10.5px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      if (stuY !== null && p.studentScore !== null) {
        ctx.fillStyle = '#1D4ED8';
        ctx.textBaseline = stuAbove ? 'bottom' : 'top';
        ctx.fillText(
          String(round1(p.studentScore)),
          x,
          stuAbove ? Math.max(padTop - 2, stuY - 8) : Math.min(padTop + plotH - 12, stuY + 8)
        );
      }
      if (avgY !== null && p.classAvg !== null) {
        ctx.fillStyle = '#B45309';
        ctx.textBaseline = stuAbove ? 'top' : 'bottom';
        ctx.fillText(
          String(round1(p.classAvg)),
          x,
          stuAbove ? Math.min(padTop + plotH - 12, avgY + 7) : Math.max(padTop - 2, avgY - 7)
        );
      }
    }

    // X축 라벨
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    if (n > 10) {
      ctx.save();
      ctx.translate(x, padTop + plotH + 10);
      ctx.rotate(-Math.PI / 5);
      ctx.font = `600 10px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(p.label, 8), 0, 0);
      ctx.restore();
    } else {
      ctx.font = `600 11px ${FONT_STACK}`;
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(p.label, 10), x, padTop + plotH + 9);
      if (p.subLabel) {
        ctx.fillStyle = '#64748B';
        ctx.font = `400 10px ${FONT_STACK}`;
        ctx.fillText(p.subLabel, x, padTop + plotH + 24);
      }
    }
  });

  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
const SUBHEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const AVG_ROW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
const MAX_ROW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
const MIN_ROW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };

// ─────────────────────────────────────────────────────────────────
// 1. 반 전체 누적 성적 엑셀 (차트 + 상세 성적표 + 수식 요약 행)
// ─────────────────────────────────────────────────────────────────
export async function exportClassGradeExcel(params: {
  cls: GradeClassInfo;
  students: GradeStudentInfo[];
  sessions: GradeSessionInfo[];
  exams: GradeExamInfo[];
  teacherName?: string;
}) {
  const { cls, students, sessions, exams, teacherName } = params;

  const sortedStudents = [...students].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', 'ko')
  );
  if (sortedStudents.length === 0) {
    alert('등록된 수강생이 없습니다.');
    return;
  }

  const examMap = new Map(exams.map((e) => [e.id, e]));
  const sortedSessions = [...sessions]
    .filter((s) => Boolean(s.exam_id) && examMap.has(s.exam_id!))
    .sort((a, b) => (a.session_no || 0) - (b.session_no || 0));

  const seenExamIds = new Set<string>();
  const examCols: LinkedExamColumn[] = [];
  sortedSessions.forEach((s) => {
    const eid = s.exam_id!;
    if (seenExamIds.has(eid)) return;
    seenExamIds.add(eid);
    const ex = examMap.get(eid)!;
    examCols.push({
      examId: eid,
      title: ex.title,
      sessionNo: s.session_no,
      sessionDate: s.session_date || '',
      labelShort: `${s.session_no}회`,
    });
  });

  if (examCols.length === 0) {
    alert('수업 회차에 연결된 시험이 없습니다.');
    return;
  }

  const results = await fetchAllExamResultsByExams(examCols.map((c) => c.examId));
  const enrolledSet = new Set(sortedStudents.map((s) => s.id));

  // exam_id -> (student_id -> score)
  const scoreMatrix = new Map<string, Map<string, number>>();
  results.forEach((r) => {
    if (!enrolledSet.has(r.student_id)) return;
    if (r.score === null || r.score === undefined || r.score === '') return;
    const num = Number(r.score);
    if (Number.isNaN(num)) return;
    let m = scoreMatrix.get(r.exam_id);
    if (!m) {
      m = new Map();
      scoreMatrix.set(r.exam_id, m);
    }
    m.set(r.student_id, num);
  });

  // 회차별 요약 통계 (차트 & cached result)
  const examStats = examCols.map((col) => {
    const m = scoreMatrix.get(col.examId);
    const vals = m ? Array.from(m.values()) : [];
    const avg = vals.length > 0 ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    const max = vals.length > 0 ? Math.max(...vals) : null;
    const min = vals.length > 0 ? Math.min(...vals) : null;
    return { count: vals.length, avg, max, min };
  });

  // 학생별 개인 통계 (cached result & 석차 계산)
  const stuStats = sortedStudents.map((st) => {
    const scores = examCols
      .map((col) => scoreMatrix.get(col.examId)?.get(st.id) ?? null)
      .filter((v): v is number => v !== null);
    const count = scores.length;
    const avg = count > 0 ? round1(scores.reduce((a, b) => a + b, 0) / count) : null;
    const max = count > 0 ? Math.max(...scores) : null;
    return { student: st, count, avg, max };
  });

  const rankMap = new Map<string, number>();
  const rankedList = stuStats
    .filter((item) => item.avg !== null)
    .sort((a, b) => (b.avg as number) - (a.avg as number));
  let prevAvg: number | null = null;
  let currentRank = 0;
  rankedList.forEach((item, idx) => {
    if (prevAvg === null || item.avg !== prevAvg) {
      currentRank = idx + 1;
      prevAvg = item.avg;
    }
    rankMap.set(item.student.id, currentRank);
  });

  const overallValidAvgs = stuStats.map((s) => s.avg).filter((v): v is number => v !== null);
  const overallAvg =
    overallValidAvgs.length > 0
      ? round1(overallValidAvgs.reduce((a, b) => a + b, 0) / overallValidAvgs.length)
      : null;

  const chartBase64 = drawClassSummaryChart(
    `${cls.name} 회차별 누적 성적 추이`,
    examCols.map((col, idx) => ({
      label: col.labelShort,
      subLabel: formatShortDate(col.sessionDate),
      avg: examStats[idx].avg,
      max: examStats[idx].max,
      min: examStats[idx].min,
    }))
  );

  // ExcelJS 시트 생성
  const workbook = await createWorkbook();
  workbook.creator = 'ClassNote';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('누적성적표', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  // 열 구성: No(1) | 이름(2) | 학교(3) | 학년(4) | exams(5..4+M) | 응시수 | 개인평균 | 최고점 | 석차
  const firstExamCol = 5;
  const lastExamCol = firstExamCol + examCols.length - 1;
  const countCol = lastExamCol + 1;
  const avgCol = lastExamCol + 2;
  const maxCol = lastExamCol + 3;
  const rankCol = lastExamCol + 4;
  const totalCols = rankCol;
  const lastColLetter = colToLetter(totalCols);

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 12;
  ws.getColumn(3).width = 13;
  ws.getColumn(4).width = 8;
  examCols.forEach((_, i) => {
    ws.getColumn(firstExamCol + i).width = 14;
  });
  ws.getColumn(countCol).width = 9;
  ws.getColumn(avgCol).width = 11;
  ws.getColumn(maxCol).width = 10;
  ws.getColumn(rankCol).width = 8;

  // Row 1: 제목
  ws.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = ws.getCell('A1');
  titleCell.value = `${cls.name} 누적 성적표`;
  titleCell.font = { name: '맑은 고딕', size: 17, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 30;

  // Row 2: 메타 정보
  const todayStr = new Date().toLocaleDateString('ko-KR');
  ws.mergeCells(`A2:${lastColLetter}2`);
  const metaCell = ws.getCell('A2');
  metaCell.value = `과목: ${cls.subject}  |  학년: ${cls.grade}${
    teacherName ? `  |  담당: ${teacherName}` : ''
  }  |  수강생: ${sortedStudents.length}명  |  연결 시험: ${examCols.length}회${
    overallAvg !== null ? `  |  누적 평균: ${overallAvg}점` : ''
  }  |  출력일: ${todayStr}`;
  metaCell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF475569' } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left' };
  metaCell.border = { bottom: { style: 'medium', color: { argb: 'FF1E3A8A' } } };
  ws.getRow(2).height = 20;

  // Row 3: 여백
  ws.getRow(3).height = 8;

  // Rows 4..19: 차트 영역 (16행 * 15.5pt = 248pt ≈ 331px)
  for (let r = 4; r <= 19; r++) {
    ws.getRow(r).height = 15.5;
  }
  if (chartBase64) {
    const imageId = workbook.addImage({
      base64: chartBase64,
      extension: 'png',
    });
    ws.addImage(imageId, {
      tl: { col: 0.05, row: 3.1 },
      ext: { width: 820, height: 307 },
      editAs: 'oneCell',
    });
  }

  // Row 20: 여백
  ws.getRow(20).height = 10;

  // Row 21: 상세 성적표 헤더
  const headerRowIdx = 21;
  const headerRow = ws.getRow(headerRowIdx);
  headerRow.height = 38;

  const headers: string[] = [
    'No',
    '이름',
    '학교',
    '학년',
    ...examCols.map((col) => {
      const dateTxt = col.sessionDate ? ` (${formatShortDate(col.sessionDate)})` : '';
      return `${col.labelShort}${dateTxt}\n${truncateText(col.title, 18)}`;
    }),
    '응시수',
    '개인 평균',
    '최고점',
    '석차',
  ];

  headers.forEach((text, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = text;
    cell.font = { name: '맑은 고딕', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Rows 22..: 학생 데이터 행
  const firstDataRow = headerRowIdx + 1;
  const lastDataRow = firstDataRow + sortedStudents.length - 1;
  const firstExamLetter = colToLetter(firstExamCol);
  const lastExamLetter = colToLetter(lastExamCol);
  const avgColLetter = colToLetter(avgCol);

  stuStats.forEach((item, idx) => {
    const rIdx = firstDataRow + idx;
    const row = ws.getRow(rIdx);
    row.height = 22;
    const isAlt = idx % 2 === 1;
    const rowFill = isAlt
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      : undefined;

    const baseVals: (number | string)[] = [
      idx + 1,
      item.student.name,
      item.student.school || '',
      item.student.grade || '',
    ];
    baseVals.forEach((v, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = v;
      cell.font = {
        name: '맑은 고딕',
        size: 10,
        bold: cIdx === 1,
        color: { argb: 'FF0F172A' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
      if (rowFill) cell.fill = rowFill;
    });

    // 시험별 점수 셀
    examCols.forEach((col, eIdx) => {
      const score = scoreMatrix.get(col.examId)?.get(item.student.id);
      const cell = row.getCell(firstExamCol + eIdx);
      cell.value = score !== undefined ? score : null;
      cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.numFmt = 'General';
      cell.border = THIN_BORDER;
      if (rowFill) cell.fill = rowFill;
    });

    // 응시수
    const cntCell = row.getCell(countCol);
    cntCell.value = {
      formula: `COUNT(${firstExamLetter}${rIdx}:${lastExamLetter}${rIdx})`,
      result: item.count,
    };
    cntCell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF475569' } };
    cntCell.alignment = { vertical: 'middle', horizontal: 'center' };
    cntCell.numFmt = '0';
    cntCell.border = THIN_BORDER;
    if (rowFill) cntCell.fill = rowFill;

    // 개인 평균
    const avgCell = row.getCell(avgCol);
    avgCell.value = {
      formula: `IF(COUNT(${firstExamLetter}${rIdx}:${lastExamLetter}${rIdx})>0,ROUND(AVERAGE(${firstExamLetter}${rIdx}:${lastExamLetter}${rIdx}),1),"")`,
      result: item.avg !== null ? item.avg : '',
    };
    avgCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
    avgCell.alignment = { vertical: 'middle', horizontal: 'center' };
    avgCell.numFmt = '0.0';
    avgCell.border = THIN_BORDER;
    avgCell.fill = rowFill || { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };

    // 최고점
    const maxCell = row.getCell(maxCol);
    maxCell.value = {
      formula: `IF(COUNT(${firstExamLetter}${rIdx}:${lastExamLetter}${rIdx})>0,MAX(${firstExamLetter}${rIdx}:${lastExamLetter}${rIdx}),"")`,
      result: item.max !== null ? item.max : '',
    };
    maxCell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF047857' } };
    maxCell.alignment = { vertical: 'middle', horizontal: 'center' };
    maxCell.numFmt = 'General';
    maxCell.border = THIN_BORDER;
    if (rowFill) maxCell.fill = rowFill;

    // 석차
    const rnk = rankMap.get(item.student.id);
    const rankCell = row.getCell(rankCol);
    rankCell.value = {
      formula: `IF(ISNUMBER(${avgColLetter}${rIdx}),RANK(${avgColLetter}${rIdx},$${avgColLetter}$${firstDataRow}:$${avgColLetter}$${lastDataRow},0),"")`,
      result: rnk !== undefined ? rnk : '',
    };
    rankCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    rankCell.alignment = { vertical: 'middle', horizontal: 'center' };
    rankCell.numFmt = '0';
    rankCell.border = THIN_BORDER;
    if (rowFill) rankCell.fill = rowFill;
  });

  // 하단 요약 행: 응시 인원 / 반 평균 / 최고점 / 최저점
  const summaryDefs = [
    {
      label: '응시 인원',
      fill: SUBHEADER_FILL,
      color: 'FF334155',
      numFmt: '0',
      formulaFor: (colL: string) => `COUNT(${colL}${firstDataRow}:${colL}${lastDataRow})`,
      resultFor: (idx: number) => examStats[idx].count,
    },
    {
      label: '반 평균',
      fill: AVG_ROW_FILL,
      color: 'FF1E3A8A',
      numFmt: '0.0',
      formulaFor: (colL: string) =>
        `IF(COUNT(${colL}${firstDataRow}:${colL}${lastDataRow})>0,ROUND(AVERAGE(${colL}${firstDataRow}:${colL}${lastDataRow}),1),"")`,
      resultFor: (idx: number) => (examStats[idx].avg !== null ? examStats[idx].avg : ''),
    },
    {
      label: '최고점',
      fill: MAX_ROW_FILL,
      color: 'FF065F46',
      numFmt: 'General',
      formulaFor: (colL: string) =>
        `IF(COUNT(${colL}${firstDataRow}:${colL}${lastDataRow})>0,MAX(${colL}${firstDataRow}:${colL}${lastDataRow}),"")`,
      resultFor: (idx: number) => (examStats[idx].max !== null ? examStats[idx].max : ''),
    },
    {
      label: '최저점',
      fill: MIN_ROW_FILL,
      color: 'FF9F1239',
      numFmt: 'General',
      formulaFor: (colL: string) =>
        `IF(COUNT(${colL}${firstDataRow}:${colL}${lastDataRow})>0,MIN(${colL}${firstDataRow}:${colL}${lastDataRow}),"")`,
      resultFor: (idx: number) => (examStats[idx].min !== null ? examStats[idx].min : ''),
    },
  ];

  summaryDefs.forEach((def, sIdx) => {
    const rIdx = lastDataRow + 1 + sIdx;
    const row = ws.getRow(rIdx);
    row.height = 23;

    ws.mergeCells(`A${rIdx}:D${rIdx}`);
    const labelCell = ws.getCell(`A${rIdx}`);
    labelCell.value = def.label;
    labelCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: def.color } };
    labelCell.alignment = { vertical: 'middle', horizontal: 'center' };
    for (let c = 1; c <= 4; c++) {
      row.getCell(c).fill = def.fill;
      row.getCell(c).border = THIN_BORDER;
    }

    examCols.forEach((_, eIdx) => {
      const colNum = firstExamCol + eIdx;
      const colL = colToLetter(colNum);
      const cell = row.getCell(colNum);
      cell.value = { formula: def.formulaFor(colL), result: def.resultFor(eIdx) };
      cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: def.color } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.numFmt = def.numFmt;
      cell.fill = def.fill;
      cell.border = THIN_BORDER;
    });

    for (let c = countCol; c <= rankCol; c++) {
      const cell = row.getCell(c);
      cell.fill = def.fill;
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if (sIdx === 1 && c === avgCol) {
        cell.value = {
          formula: `IF(COUNT(${avgColLetter}${firstDataRow}:${avgColLetter}${lastDataRow})>0,ROUND(AVERAGE(${avgColLetter}${firstDataRow}:${avgColLetter}${lastDataRow}),1),"")`,
          result: overallAvg !== null ? overallAvg : '',
        };
        cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: def.color } };
        cell.numFmt = '0.0';
      }
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  downloadExcelBuffer(buffer, `${sanitizeFilename(cls.name)}_누적성적표.xlsx`);
}

// ─────────────────────────────────────────────────────────────────
// 2. 학생 개별 누적 성적 엑셀 (본인 vs 평균 차트 + 상세 성적표)
// ─────────────────────────────────────────────────────────────────
export async function exportStudentGradeExcel(params: {
  student: GradeStudentInfo;
  cls?: GradeClassInfo | null;
  teacherName?: string;
}) {
  const { student, cls, teacherName } = params;

  interface StudentRowData {
    roundLabel: string;
    dateStr: string;
    title: string;
    studentScore: number | null;
    avgScore: number | null;
    maxScore: number | null;
    minScore: number | null;
    rank: number | null;
    totalCount: number;
  }

  let rows: StudentRowData[] = [];
  const avgColumnTitle = cls ? '반 평균' : '응시자 평균';

  if (cls) {
    // 선택된 반 기준: 수업 회차에 연결된 시험 + 해당 반 수강생 통계
    const [sessRes, csRes] = await Promise.all([
      supabase
        .from('class_sessions')
        .select('id, session_no, session_date, exam_id')
        .eq('class_id', cls.id)
        .order('session_no', { ascending: true }),
      supabase.from('class_students').select('student_id').eq('class_id', cls.id),
    ]);

    const sessList = (sessRes.data || []).filter((s: any) => Boolean(s.exam_id));
    if (sessList.length === 0) {
      alert('이 반의 수업 회차에 연결된 시험이 없습니다.');
      return;
    }

    const seen = new Set<string>();
    const uniqueSess: { session_no: number; session_date: string; exam_id: string }[] = [];
    sessList.forEach((s: any) => {
      if (seen.has(s.exam_id)) return;
      seen.add(s.exam_id);
      uniqueSess.push({
        session_no: s.session_no,
        session_date: s.session_date || '',
        exam_id: s.exam_id,
      });
    });

    const examIds = uniqueSess.map((s) => s.exam_id);
    const [examRes, allResults] = await Promise.all([
      supabase.from('exams').select('id, title, created_at').in('id', examIds),
      fetchAllExamResultsByExams(examIds),
    ]);

    const examMap = new Map((examRes.data || []).map((e: any) => [e.id, e]));
    const enrolledSet = new Set((csRes.data || []).map((r: any) => r.student_id));
    enrolledSet.add(student.id);

    rows = uniqueSess.map((s) => {
      const ex = examMap.get(s.exam_id);
      const validMap = new Map<string, number>();
      allResults.forEach((r) => {
        if (r.exam_id !== s.exam_id || !enrolledSet.has(r.student_id)) return;
        if (r.score === null || r.score === undefined || r.score === '') return;
        const num = Number(r.score);
        if (!Number.isNaN(num)) validMap.set(r.student_id, num);
      });

      const vals = Array.from(validMap.values());
      const stuScore = validMap.get(student.id) ?? null;
      const avg = vals.length > 0 ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      const max = vals.length > 0 ? Math.max(...vals) : null;
      const min = vals.length > 0 ? Math.min(...vals) : null;
      const rank =
        stuScore !== null ? vals.filter((v) => v > stuScore).length + 1 : null;

      return {
        roundLabel: `${s.session_no}회`,
        dateStr: s.session_date,
        title: ex?.title || `${s.session_no}회차 시험`,
        studentScore: stuScore,
        avgScore: avg,
        maxScore: max,
        minScore: min,
        rank,
        totalCount: vals.length,
      };
    });
  } else {
    // 반 미배정 학생 등: 본인이 응시한 전체 시험 기준
    const { data: myRes, error } = await supabase
      .from('exam_results')
      .select('exam_id, score')
      .eq('student_id', student.id);

    if (error) {
      alert('학생 성적 조회 실패: ' + error.message);
      return;
    }

    const validMy = (myRes || []).filter(
      (r: any) => r.score !== null && r.score !== undefined && !Number.isNaN(Number(r.score))
    );
    if (validMy.length === 0) {
      alert('저장된 시험 성적이 없습니다.');
      return;
    }

    const examIds = Array.from(new Set(validMy.map((r: any) => r.exam_id as string)));
    const [examRes, allResults] = await Promise.all([
      supabase
        .from('exams')
        .select('id, title, created_at')
        .in('id', examIds)
        .order('created_at', { ascending: true }),
      fetchAllExamResultsByExams(examIds),
    ]);

    const sortedExams = (examRes.data || []) as GradeExamInfo[];
    rows = sortedExams.map((ex, idx) => {
      const validMap = new Map<string, number>();
      allResults.forEach((r) => {
        if (r.exam_id !== ex.id) return;
        if (r.score === null || r.score === undefined || r.score === '') return;
        const num = Number(r.score);
        if (!Number.isNaN(num)) validMap.set(r.student_id, num);
      });
      const vals = Array.from(validMap.values());
      const stuScore = validMap.get(student.id) ?? null;
      const avg = vals.length > 0 ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      const max = vals.length > 0 ? Math.max(...vals) : null;
      const min = vals.length > 0 ? Math.min(...vals) : null;
      const rank =
        stuScore !== null ? vals.filter((v) => v > stuScore).length + 1 : null;

      return {
        roundLabel: `${idx + 1}회`,
        dateStr: ex.created_at ? ex.created_at.split('T')[0] : '',
        title: ex.title,
        studentScore: stuScore,
        avgScore: avg,
        maxScore: max,
        minScore: min,
        rank,
        totalCount: vals.length,
      };
    });
  }

  const stuScores = rows
    .map((r) => r.studentScore)
    .filter((v): v is number => v !== null);
  const stuMean =
    stuScores.length > 0
      ? round1(stuScores.reduce((a, b) => a + b, 0) / stuScores.length)
      : null;
  const stuMax = stuScores.length > 0 ? Math.max(...stuScores) : null;

  const avgScores = rows.map((r) => r.avgScore).filter((v): v is number => v !== null);
  const avgMean =
    avgScores.length > 0
      ? round1(avgScores.reduce((a, b) => a + b, 0) / avgScores.length)
      : null;

  const chartBase64 = drawStudentComparisonChart(
    `${student.name} 학생 누적 성적 추이 (${cls ? cls.name : '전체 시험'})`,
    avgColumnTitle,
    rows.map((r) => ({
      label: r.roundLabel,
      subLabel: formatShortDate(r.dateStr),
      studentScore: r.studentScore,
      classAvg: r.avgScore,
    }))
  );

  const workbook = await createWorkbook();
  workbook.creator = 'ClassNote';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('학생성적표', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
  });

  // 9열: 회차 | 시행일 | 시험명 | 내 점수 | 반 평균 | 최고점 | 최저점 | 석차 | 응시 인원
  const colWidths = [9, 13, 30, 11, 11, 10, 10, 9, 10];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  // Row 1: 제목
  ws.mergeCells('A1:I1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `${student.name} 학생 누적 성적표`;
  titleCell.font = { name: '맑은 고딕', size: 17, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 30;

  // Row 2: 메타 정보
  const todayStr = new Date().toLocaleDateString('ko-KR');
  ws.mergeCells('A2:I2');
  const metaCell = ws.getCell('A2');
  metaCell.value = `${student.school || '학교 미입력'} · ${student.grade || ''}${
    cls ? `  |  클래스: ${cls.name}` : '  |  전체 응시 시험'
  }${teacherName ? `  |  담당: ${teacherName}` : ''}  |  응시: ${stuScores.length}회${
    stuMean !== null ? `  |  평균: ${stuMean}점` : ''
  }${stuMax !== null ? `  |  최고: ${stuMax}점` : ''}  |  출력일: ${todayStr}`;
  metaCell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF475569' } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left' };
  metaCell.border = { bottom: { style: 'medium', color: { argb: 'FF1E3A8A' } } };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;

  for (let r = 4; r <= 19; r++) {
    ws.getRow(r).height = 15.5;
  }
  if (chartBase64) {
    const imageId = workbook.addImage({
      base64: chartBase64,
      extension: 'png',
    });
    ws.addImage(imageId, {
      tl: { col: 0.05, row: 3.1 },
      ext: { width: 820, height: 307 },
      editAs: 'oneCell',
    });
  }

  ws.getRow(20).height = 10;

  const headerRowIdx = 21;
  const headerRow = ws.getRow(headerRowIdx);
  headerRow.height = 28;

  const headers = [
    '회차',
    '시행일',
    '시험명',
    '내 점수',
    avgColumnTitle,
    '최고점',
    '최저점',
    '석차',
    '응시 인원',
  ];
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });

  const firstDataRow = headerRowIdx + 1;
  const lastDataRow = firstDataRow + rows.length - 1;

  rows.forEach((r, idx) => {
    const row = ws.getRow(firstDataRow + idx);
    row.height = 22;
    const isAlt = idx % 2 === 1;
    const rowFill = isAlt
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      : undefined;

    const vals: (string | number | null)[] = [
      r.roundLabel,
      r.dateStr || '-',
      r.title,
      r.studentScore,
      r.avgScore,
      r.maxScore,
      r.minScore,
      r.rank,
      r.totalCount || 0,
    ];

    vals.forEach((v, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = v;
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: cIdx === 2 ? 'left' : 'center',
      };
      if (rowFill) cell.fill = rowFill;

      if (cIdx === 3) {
        cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
        cell.fill = rowFill || { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
        cell.numFmt = 'General';
      } else if (cIdx === 4) {
        cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FFB45309' } };
        cell.numFmt = '0.0';
      } else if (cIdx === 5) {
        cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF047857' } };
        cell.numFmt = 'General';
      } else if (cIdx === 6) {
        cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FFBE123C' } };
        cell.numFmt = 'General';
      } else {
        cell.font = { name: '맑은 고딕', size: 10, bold: cIdx === 0 || cIdx === 7, color: { argb: 'FF0F172A' } };
        if (cIdx === 7 || cIdx === 8) cell.numFmt = '0';
      }
    });
  });

  // 하단 평균/요약 행
  const sumRowIdx = lastDataRow + 1;
  const sumRow = ws.getRow(sumRowIdx);
  sumRow.height = 24;
  ws.mergeCells(`A${sumRowIdx}:C${sumRowIdx}`);
  const sumLabel = ws.getCell(`A${sumRowIdx}`);
  sumLabel.value = '전체 평균 / 응시 요약';
  sumLabel.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
  sumLabel.alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 1; c <= 9; c++) {
    sumRow.getCell(c).fill = AVG_ROW_FILL;
    sumRow.getCell(c).border = THIN_BORDER;
    sumRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
  }

  const dCell = sumRow.getCell(4);
  dCell.value = {
    formula: `IF(COUNT(D${firstDataRow}:D${lastDataRow})>0,ROUND(AVERAGE(D${firstDataRow}:D${lastDataRow}),1),"")`,
    result: stuMean !== null ? stuMean : '',
  };
  dCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
  dCell.numFmt = '0.0';

  const eCell = sumRow.getCell(5);
  eCell.value = {
    formula: `IF(COUNT(E${firstDataRow}:E${lastDataRow})>0,ROUND(AVERAGE(E${firstDataRow}:E${lastDataRow}),1),"")`,
    result: avgMean !== null ? avgMean : '',
  };
  eCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFB45309' } };
  eCell.numFmt = '0.0';

  const fCell = sumRow.getCell(6);
  fCell.value = {
    formula: `IF(COUNT(D${firstDataRow}:D${lastDataRow})>0,MAX(D${firstDataRow}:D${lastDataRow}),"")`,
    result: stuMax !== null ? stuMax : '',
  };
  fCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF047857' } };
  fCell.numFmt = 'General';

  const gCell = sumRow.getCell(7);
  gCell.value = '';

  const hCell = sumRow.getCell(8);
  hCell.value = '응시 회차';
  hCell.font = { name: '맑은 고딕', size: 9, bold: true, color: { argb: 'FF334155' } };

  const iCell = sumRow.getCell(9);
  iCell.value = {
    formula: `COUNT(D${firstDataRow}:D${lastDataRow})`,
    result: stuScores.length,
  };
  iCell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF0F172A' } };
  iCell.numFmt = '0';

  const filename = cls
    ? `${sanitizeFilename(cls.name)}_${sanitizeFilename(student.name)}_성적표.xlsx`
    : `${sanitizeFilename(student.name)}_누적성적표.xlsx`;

  const buffer = await workbook.xlsx.writeBuffer();
  downloadExcelBuffer(buffer, filename);
}