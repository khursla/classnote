'use client';

import { useEffect, useState, use } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Award,
  TrendingUp,
  FileCheck2,
  CheckCircle2,
  XCircle,
  BookOpen,
  Printer,
} from 'lucide-react';
import WrongNoteModal, { WrongNoteItem } from '@/components/WrongNoteModal';

interface StudentInfo {
  id: string;
  name: string;
  school: string | null;
  grade: string | null;
}

interface QuestionItem {
  num: number;
  answer?: string;
  unit?: string;
  score?: number;
  image_url?: string;
}

interface ExamResultRow {
  id: string;
  score: number;
  answers: Record<string, string> | null;
  wrong_numbers: number[] | null;
  created_at: string;
  exams: {
    id: string;
    title: string;
    class_id: string | null;
    questions: QuestionItem[] | null;
  } | null;
}

export default function StudentPublicReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: studentId } = use(params);
  const [student, setStudent] = useState<StudentInfo | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [results, setResults] = useState<ExamResultRow[]>([]);
  const [examAvgMap, setExamAvgMap] = useState<Record<string, { avg: number; count: number }>>({});
  const [selectedResultId, setSelectedResultId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [wrongModalOpen, setWrongModalOpen] = useState(false);
  const [selectedWrongId, setSelectedWrongId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<
    {
      id: string;
      class_id: string;
      session_no: number;
      session_date: string;
      topic: string | null;
      memo: string | null;
      exam_id: string | null;
    }[]
  >([]);

  useEffect(() => {
    const fetchReport = async () => {
      setLoading(true);
      const [stuRes, clsRes, resRes] = await Promise.all([
        supabase
          .from('students')
          .select('id, name, school, grade')
          .eq('id', studentId)
          .single(),
        supabase
          .from('class_students')
          .select('class_id, classes(id, name, status)')
          .eq('student_id', studentId),
        supabase
          .from('exam_results')
          .select('id, score, answers, wrong_numbers, created_at, exams(id, title, class_id, questions)')
          .eq('student_id', studentId)
          .order('created_at', { ascending: true }),
      ]);

      if (stuRes.data) setStudent(stuRes.data as StudentInfo);

      // 진행중 / 종강 클래스 분리
      const clsRows = (clsRes.data || []) as any[];
      const activeClassIds = new Set<string>();
      const completedClassIds = new Set<string>();
      const classStatusMap: Record<string, string | null> = {};
      const activeClassNames: string[] = [];

      clsRows.forEach((row) => {
        const clsObj = Array.isArray(row.classes) ? row.classes[0] : row.classes;
        const cid = row.class_id || clsObj?.id;
        if (!cid || !clsObj) return;
        const status = String(clsObj.status || '').trim();
        classStatusMap[cid] = status || null;
        if (status === '종강') {
          completedClassIds.add(cid);
        } else {
          activeClassIds.add(cid);
          if (clsObj.name) activeClassNames.push(clsObj.name);
        }
      });
      setClasses(activeClassNames);

      // 수업 회차 조회 (안내는 진행중 반만 표시, 시험 필터링용으로 전체 회차 확인)
      const allClassIds = Array.from(
        new Set([...Array.from(activeClassIds), ...Array.from(completedClassIds)])
      );
      const activeSessionExamIds = new Set<string>();
      const completedSessionExamIds = new Set<string>();

      if (allClassIds.length > 0) {
        const { data: sessData } = await supabase
          .from('class_sessions')
          .select('id, class_id, session_no, session_date, topic, memo, exam_id')
          .in('class_id', allClassIds)
          .order('session_date', { ascending: true })
          .order('session_no', { ascending: true });

        if (sessData) {
          setSessions(sessData.filter((s: any) => activeClassIds.has(s.class_id)));

          sessData.forEach((s: any) => {
            if (!s.exam_id) return;
            if (activeClassIds.has(s.class_id)) {
              activeSessionExamIds.add(s.exam_id);
            } else if (completedClassIds.has(s.class_id)) {
              completedSessionExamIds.add(s.exam_id);
            }
          });
        } else {
          setSessions([]);
        }
      } else {
        setSessions([]);
      }

      if (resRes.data) {
        const rawResults = resRes.data as unknown as ExamResultRow[];

        // 현재 수강 목록에 없는 클래스(예: 전반 이전 반)의 종강 여부도 추가 확인
        const examClassIds = Array.from(
          new Set(
            rawResults
              .map((r) => r.exams?.class_id)
              .filter((cid): cid is string => Boolean(cid))
          )
        );
        const missingClassIds = examClassIds.filter((cid) => !(cid in classStatusMap));
        if (missingClassIds.length > 0) {
          const { data: extraClasses } = await supabase
            .from('classes')
            .select('id, status')
            .in('id', missingClassIds);
          (extraClasses || []).forEach((c: { id: string; status: string | null }) => {
            classStatusMap[c.id] = String(c.status || '').trim() || null;
          });
        }

        const visibleResults = rawResults.filter((r) => {
          const examId = r.exams?.id;
          const examClassId = r.exams?.class_id;

          // 1순위: 진행중 수업 회차에 연결된 시험이면 표시
          if (examId && activeSessionExamIds.has(examId)) return true;

          // 2순위: 종강된 수업 회차에 연결된 시험이면 숨김
          if (examId && completedSessionExamIds.has(examId)) return false;

          // 3순위: 회차 미연결 시 시험 자체 소속 클래스가 종강이면 숨김
          if (
            examClassId &&
            (completedClassIds.has(examClassId) || classStatusMap[examClassId] === '종강')
          ) {
            return false;
          }

          return true;
        });

        setResults(visibleResults);
        // 기본값: 가장 최근 시험이 있으면 최근 시험 선택
        if (visibleResults.length > 0) {
          setSelectedResultId(visibleResults[visibleResults.length - 1].id);
        } else {
          setSelectedResultId('all');
        }

        // 노출되는 회차 시험의 전체 응시생 평균(당회차 평균) 조회
        const examIds = Array.from(
          new Set(
            visibleResults
              .map((r) => r.exams?.id)
              .filter((id): id is string => Boolean(id))
          )
        );
        if (examIds.length > 0) {
          const { data: allResData } = await supabase
            .from('exam_results')
            .select('exam_id, score')
            .in('exam_id', examIds);

          if (allResData) {
            const grouped: Record<string, number[]> = {};
            allResData.forEach((row: { exam_id: string; score: number | null }) => {
              if (row.score !== null && row.score !== undefined) {
                if (!grouped[row.exam_id]) grouped[row.exam_id] = [];
                grouped[row.exam_id].push(Number(row.score));
              }
            });

            const nextAvgMap: Record<string, { avg: number; count: number }> = {};
            Object.entries(grouped).forEach(([exId, scores]) => {
              if (scores.length > 0) {
                const sum = scores.reduce((a, b) => a + b, 0);
                nextAvgMap[exId] = {
                  avg: Math.round((sum / scores.length) * 10) / 10,
                  count: scores.length,
                };
              }
            });
            setExamAvgMap(nextAvgMap);
          } else {
            setExamAvgMap({});
          }
        } else {
          setExamAvgMap({});
        }
      } else {
        setResults([]);
        setSelectedResultId('all');
        setExamAvgMap({});
      }

      setLoading(false);
    };

    if (studentId) fetchReport();
  }, [studentId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0f1117] text-gray-400 flex items-center justify-center text-sm">
        성적표를 불러오는 중...
      </div>
    );
  }

  if (!student) {
    return (
      <div className="min-h-screen bg-[#0f1117] text-gray-400 flex items-center justify-center text-sm">
        학생 정보를 찾을 수 없습니다.
      </div>
    );
  }

  const totalExams = results.length;
  const maxScore =
    totalExams > 0 ? Math.max(...results.map((r) => Number(r.score || 0))) : 0;
  const latestScore =
    totalExams > 0 ? Number(results[results.length - 1].score || 0) : 0;

  const selectedResult =
    selectedResultId === 'all'
      ? null
      : results.find((r) => r.id === selectedResultId) || null;

  const activeResult =
    selectedResult || (results.length > 0 ? results[results.length - 1] : null);

  const currentRoundStats = activeResult?.exams?.id
    ? examAvgMap[activeResult.exams.id] || null
    : null;

  const activeSession =
    (selectedResult?.exams?.id
      ? sessions.find((s) => s.exam_id === selectedResult.exams?.id)
      : null) ||
    (sessions.length > 0 ? sessions[sessions.length - 1] : null);

  const allWrongItems: WrongNoteItem[] = [...results].reverse().flatMap((r) => {
    const wrongs = Array.isArray(r.wrong_numbers) ? r.wrong_numbers : [];
    const qs = Array.isArray(r.exams?.questions) ? r.exams!.questions! : [];
    return wrongs.map((wNum) => {
      const q = qs.find((item) => item.num === wNum);
      return {
        id: `${r.id}-${wNum}`,
        examTitle: r.exams?.title || '시험',
        examDate: r.created_at,
        num: wNum,
        unit: q?.unit,
        studentAnswer: r.answers?.[String(wNum)] || '-',
        correctAnswer: q?.answer || '-',
        image_url: q?.image_url,
      };
    });
  });

  return (
    <div className="min-h-screen bg-[#0f1117] text-white py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* 상단 헤더 */}
        <div className="bg-[#161922] border border-gray-800 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-blue-400 mb-1">ClassNote 성적 리포트</div>
              <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                <Award className="text-blue-400" size={24} />
                {student.name} 학생
              </h1>
              <p className="text-xs text-gray-400 mt-1">
                {student.school || '학교 미입력'} · {student.grade || '학년 미입력'}
              </p>
            </div>
            {classes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {classes.map((c, i) => (
                  <span
                    key={i}
                    className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/20"
                  >
                    <BookOpen size={12} /> {c}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 성적 요약 4칸 */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-[#161922] border border-gray-800 rounded-xl p-4">
            <div className="text-xs text-gray-400">총 응시 횟수</div>
            <div className="text-2xl font-bold text-white mt-1">{totalExams}회</div>
          </div>
          <div className="bg-[#161922] border border-gray-800 rounded-xl p-4">
            <div className="text-xs text-gray-400">당회차 평균</div>
            <div className="text-2xl font-bold text-blue-400 mt-1">
              {currentRoundStats ? `${currentRoundStats.avg}점` : '-'}
            </div>
            {activeResult?.exams?.title && (
              <div
                className="text-[11px] text-gray-500 truncate mt-0.5"
                title={activeResult.exams.title}
              >
                {activeResult.exams.title}
              </div>
            )}
          </div>
          <div className="bg-[#161922] border border-gray-800 rounded-xl p-4">
            <div className="text-xs text-gray-400">최고 점수</div>
            <div className="text-2xl font-bold text-emerald-400 mt-1">
              {totalExams > 0 ? `${maxScore}점` : '-'}
            </div>
          </div>
          <div className="bg-[#161922] border border-gray-800 rounded-xl p-4">
            <div className="text-xs text-gray-400">최근 점수</div>
            <div className="text-2xl font-bold text-amber-400 mt-1">
              {totalExams > 0 ? `${latestScore}점` : '-'}
            </div>
          </div>
        </div>

        {/* 이번 주 진도사항 & 공지사항 (진행중 수업만 표시) */}
        {activeSession && (activeSession.topic || activeSession.memo) && (
          <div className="bg-[#161922] border border-gray-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span className="flex items-center gap-1.5 font-semibold text-blue-400">
                <BookOpen size={15} /> 수업 안내 ({activeSession.session_no}회차)
              </span>
              {activeSession.session_date && <span>{activeSession.session_date}</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeSession.topic && (
                <div className="bg-[#0f1117] border border-gray-800/80 rounded-xl p-3.5">
                  <div className="text-xs font-semibold text-emerald-400 mb-1">
                    이번 주 진도사항
                  </div>
                  <div className="text-sm text-gray-200 whitespace-pre-line leading-relaxed">
                    {activeSession.topic}
                  </div>
                </div>
              )}

              {activeSession.memo && (
                <div className="bg-[#0f1117] border border-gray-800/80 rounded-xl p-3.5">
                  <div className="text-xs font-semibold text-amber-400 mb-1">
                    공지사항
                  </div>
                  <div className="text-sm text-gray-200 whitespace-pre-line leading-relaxed">
                    {activeSession.memo}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 회차별 점수 추이 그래프 */}
        {totalExams > 0 && (
          <div className="bg-[#161922] border border-gray-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <TrendingUp size={16} className="text-blue-400" />
                회차별 점수 추이 (막대를 클릭하면 해당 회차 평균과 상세를 볼 수 있습니다)
              </div>
              {activeResult && currentRoundStats && (
                <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                  당회차 평균 {currentRoundStats.avg}점
                </span>
              )}
            </div>
            <div className="flex items-end gap-4 h-44 overflow-x-auto pt-2 pb-1">
              {results.map((r, idx) => {
                const score = Math.min(100, Math.max(0, Number(r.score || 0)));
                const isSelected = selectedResultId === r.id;
                const barStats = r.exams?.id ? examAvgMap[r.exams.id] || null : null;
                const barAvg = barStats ? Math.min(100, Math.max(0, barStats.avg)) : null;

                return (
                  <button
                    key={r.id}
                    onClick={() => setSelectedResultId(r.id)}
                    className={`flex flex-col items-center min-w-[76px] h-full justify-end group cursor-pointer px-2 py-1.5 rounded-xl border transition ${
                      isSelected
                        ? 'border-gray-500 bg-white/[0.03]'
                        : 'border-transparent hover:border-gray-800'
                    }`}
                  >
                    <span
                      className={`text-xs font-bold mb-1 ${
                        isSelected ? 'text-amber-400' : 'text-blue-300'
                      }`}
                    >
                      {score}점
                    </span>
                    <div className="relative w-9 bg-gray-800 rounded-t-md h-24 flex items-end overflow-hidden">
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          isSelected ? 'bg-amber-400' : 'bg-blue-500 group-hover:bg-blue-400'
                        }`}
                        style={{ height: `${score}%` }}
                      />
                      {barAvg !== null && (
                        <div
                          className="absolute left-0 right-0 border-t-2 border-dashed border-white/80 pointer-events-none"
                          style={{ bottom: `${barAvg}%` }}
                          title={`당회차 평균 ${barStats?.avg}점`}
                        />
                      )}
                    </div>
                    <span
                      className={`text-[11px] mt-1.5 truncate max-w-[76px] ${
                        isSelected ? 'text-white font-semibold' : 'text-gray-400'
                      }`}
                      title={r.exams?.title}
                    >
                      {r.exams?.title || `${idx + 1}회차`}
                    </span>
                    {isSelected && barStats && (
                      <span className="text-[10px] font-semibold text-blue-300 mt-0.5 whitespace-nowrap">
                        평균 {barStats.avg}점
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 회차 선택 탭 (전체 보기 / 개별 회차 보기) */}
        <div className="bg-[#161922] border border-gray-800 rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-800 pb-3">
            <button
              onClick={() => setSelectedResultId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                selectedResultId === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#0f1117] text-gray-400 hover:text-white'
              }`}
            >
              전체 회차 요약 ({totalExams})
            </button>
            {[...results].reverse().map((r) => (
              <button
                key={r.id}
                onClick={() => setSelectedResultId(r.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  selectedResultId === r.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#0f1117] text-gray-400 hover:text-white'
                }`}
              >
                {r.exams?.title || '시험'} ({r.score}점)
              </button>
            ))}
            {allWrongItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedWrongId(null);
                  setWrongModalOpen(true);
                }}
                className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-300 transition"
              >
                <Printer size={13} /> 누적 오답 ({allWrongItems.length}문항) · 출력
              </button>
            )}
          </div>

          {totalExams === 0 ? (
            <div className="text-center text-xs text-gray-500 py-8">
              진행중인 수업의 채점된 시험 기록이 없습니다.
            </div>
          ) : selectedResultId === 'all' ? (
            /* 전체 회차 목록 */
            <div className="divide-y divide-gray-800/70">
              {[...results].reverse().map((r) => {
                const wrongs = Array.isArray(r.wrong_numbers) ? r.wrong_numbers : [];
                const rowStats = r.exams?.id ? examAvgMap[r.exams.id] || null : null;
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedResultId(r.id)}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:bg-gray-800/30 px-2 rounded-lg transition"
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {r.exams?.title || '시험명 없음'}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5">
                        응시일: {new Date(r.created_at).toLocaleDateString('ko-KR')}
                        {rowStats && (
                          <span className="ml-2 text-blue-300">
                            · 당회차 평균 {rowStats.avg}점
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-xs text-gray-400">
                        오답:{' '}
                        {wrongs.length > 0 ? (
                          <span className="text-rose-400 font-medium">{wrongs.join(', ')}번</span>
                        ) : (
                          <span className="text-emerald-400 font-medium">만점</span>
                        )}
                      </div>
                      <div className="text-lg font-bold text-blue-400 min-w-[52px] text-right">
                        {r.score}점
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* 선택한 1개 회차 상세 보기 */
            selectedResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0f1117] border border-gray-800 rounded-xl p-4">
                  <div>
                    <div className="text-base font-bold text-white flex items-center gap-2">
                      <FileCheck2 size={16} className="text-blue-400" />
                      {selectedResult.exams?.title || '시험명 없음'}
                    </div>
                    <div className="text-xs text-gray-400 mt-1">
                      응시일: {new Date(selectedResult.created_at).toLocaleDateString('ko-KR')} · 오답:{' '}
                      {Array.isArray(selectedResult.wrong_numbers) &&
                      selectedResult.wrong_numbers.length > 0 ? (
                        <span className="text-rose-400 font-medium">
                          {selectedResult.wrong_numbers.join(', ')}번
                        </span>
                      ) : (
                        <span className="text-emerald-400 font-medium">없음 (만점)</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-blue-400">{selectedResult.score}점</div>
                    {selectedResult.exams?.id && examAvgMap[selectedResult.exams.id] && (
                      <div className="text-xs text-gray-400 mt-0.5">
                        당회차 평균{' '}
                        <span className="text-amber-300 font-semibold">
                          {examAvgMap[selectedResult.exams.id].avg}점
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 문항별 정오표 */}
                {Array.isArray(selectedResult.exams?.questions) &&
                  selectedResult.exams!.questions!.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                      {selectedResult.exams!.questions!.map((q) => {
                        const isWrong =
                          Array.isArray(selectedResult.wrong_numbers) &&
                          selectedResult.wrong_numbers.includes(q.num);
                        const studentAns =
                          selectedResult.answers?.[String(q.num)] ?? '-';
                        return (
                          <div
                            key={q.num}
                            onClick={() => {
                              if (!isWrong) return;
                              setSelectedWrongId(`${selectedResult.id}-${q.num}`);
                              setWrongModalOpen(true);
                            }}
                            className={`rounded-lg p-3 border text-xs transition ${
                              isWrong
                                ? 'bg-rose-500/10 border-rose-500/30 cursor-pointer hover:bg-rose-500/20'
                                : 'bg-emerald-500/10 border-emerald-500/20'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-bold text-white">{q.num}번</span>
                              {isWrong ? (
                                <XCircle size={14} className="text-rose-400" />
                              ) : (
                                <CheckCircle2 size={14} className="text-emerald-400" />
                              )}
                            </div>
                            <div className="text-[11px] text-gray-300">
                              제출: <span className="font-semibold text-white">{studentAns}</span>
                            </div>
                            {isWrong && q.answer && (
                              <div className="text-[11px] text-rose-300">
                                정답: <span className="font-semibold">{q.answer}</span>
                              </div>
                            )}
                            {isWrong && q.image_url && (
                              <div className="mt-1 text-[10px] text-blue-300 font-medium">
                                클릭하여 문제 보기
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            )
          )}
        </div>
      </div>
      {wrongModalOpen && student && (
        <WrongNoteModal
          studentName={student.name}
          items={allWrongItems}
          initialSelectedId={selectedWrongId}
          onClose={() => setWrongModalOpen(false)}
        />
      )}
    </div>
  );
}