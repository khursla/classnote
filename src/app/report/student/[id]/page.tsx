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
  Archive,
} from 'lucide-react';
import WrongNoteModal, { WrongNoteItem } from '@/components/WrongNoteModal';

interface StudentInfo {
  id: string;
  name: string;
  school: string | null;
  grade: string | null;
}

interface ClassInfo {
  id: string;
  name: string;
  status: string;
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

interface SeparatedExamResult extends ExamResultRow {
  activeClassIds: string[];
  completedClassIds: string[];
}

interface SessionItem {
  id: string;
  class_id: string;
  session_no: number;
  session_date: string;
  topic: string | null;
  memo: string | null;
  exam_id: string | null;
}

export default function StudentPublicReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: studentId } = use(params);
  const [student, setStudent] = useState<StudentInfo | null>(null);
  const [activeClasses, setActiveClasses] = useState<ClassInfo[]>([]);
  const [completedClasses, setCompletedClasses] = useState<ClassInfo[]>([]);
  const [activeResults, setActiveResults] = useState<SeparatedExamResult[]>([]);
  const [completedResults, setCompletedResults] = useState<SeparatedExamResult[]>([]);
  const [activeSessions, setActiveSessions] = useState<SessionItem[]>([]);
  const [completedSessions, setCompletedSessions] = useState<SessionItem[]>([]);
  const [examAvgMap, setExamAvgMap] = useState<Record<string, { avg: number; count: number }>>({});

  const [statusTab, setStatusTab] = useState<'active' | 'completed'>('active');
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [selectedResultId, setSelectedResultId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [wrongModalOpen, setWrongModalOpen] = useState(false);
  const [selectedWrongId, setSelectedWrongId] = useState<string | null>(null);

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
      const allClassInfoMap: Record<string, ClassInfo> = {};
      const activeClassMap = new Map<string, ClassInfo>();
      const completedClassMap = new Map<string, ClassInfo>();

      clsRows.forEach((row) => {
        const clsObj = Array.isArray(row.classes) ? row.classes[0] : row.classes;
        const cid = row.class_id || clsObj?.id;
        if (!cid || !clsObj) return;
        const status = String(clsObj.status || '').trim();
        const info: ClassInfo = {
          id: cid,
          name: clsObj.name || '클래스',
          status,
        };
        allClassInfoMap[cid] = info;
        if (status === '종강') {
          completedClassMap.set(cid, info);
        } else {
          activeClassMap.set(cid, info);
        }
      });

      // 진행중 / 종강 반 전체의 수업 회차 조회
      const allClassIds = Array.from(
        new Set([...Array.from(activeClassMap.keys()), ...Array.from(completedClassMap.keys())])
      );
      const activeSessionExamMap: Record<string, string[]> = {};
      const completedSessionExamMap: Record<string, string[]> = {};

      if (allClassIds.length > 0) {
        const { data: sessData } = await supabase
          .from('class_sessions')
          .select('id, class_id, session_no, session_date, topic, memo, exam_id')
          .in('class_id', allClassIds)
          .order('session_date', { ascending: true })
          .order('session_no', { ascending: true });

        if (sessData) {
          const rows = sessData as SessionItem[];
          setActiveSessions(rows.filter((s) => activeClassMap.has(s.class_id)));
          setCompletedSessions(rows.filter((s) => completedClassMap.has(s.class_id)));

          rows.forEach((s) => {
            if (!s.exam_id) return;
            if (activeClassMap.has(s.class_id)) {
              if (!activeSessionExamMap[s.exam_id]) activeSessionExamMap[s.exam_id] = [];
              if (!activeSessionExamMap[s.exam_id].includes(s.class_id)) {
                activeSessionExamMap[s.exam_id].push(s.class_id);
              }
            } else if (completedClassMap.has(s.class_id)) {
              if (!completedSessionExamMap[s.exam_id]) completedSessionExamMap[s.exam_id] = [];
              if (!completedSessionExamMap[s.exam_id].includes(s.class_id)) {
                completedSessionExamMap[s.exam_id].push(s.class_id);
              }
            }
          });
        } else {
          setActiveSessions([]);
          setCompletedSessions([]);
        }
      } else {
        setActiveSessions([]);
        setCompletedSessions([]);
      }

      const nextActiveResults: SeparatedExamResult[] = [];
      const nextCompletedResults: SeparatedExamResult[] = [];

      if (resRes.data) {
        const rawResults = resRes.data as unknown as ExamResultRow[];

        // 현재 수강 목록에 없는 클래스(예: 전반 이전 반)의 이름·종강 여부도 추가 확인
        const examClassIds = Array.from(
          new Set(
            rawResults
              .map((r) => r.exams?.class_id)
              .filter((cid): cid is string => Boolean(cid))
          )
        );
        const missingClassIds = examClassIds.filter((cid) => !(cid in allClassInfoMap));
        if (missingClassIds.length > 0) {
          const { data: extraClasses } = await supabase
            .from('classes')
            .select('id, name, status')
            .in('id', missingClassIds);
          (extraClasses || []).forEach(
            (c: { id: string; name: string | null; status: string | null }) => {
              allClassInfoMap[c.id] = {
                id: c.id,
                name: c.name || '클래스',
                status: String(c.status || '').trim(),
              };
            }
          );
        }

        rawResults.forEach((r) => {
          const examId = r.exams?.id;
          const examClassId = r.exams?.class_id;

          const activeSessIds = examId ? activeSessionExamMap[examId] || [] : [];
          const completedSessIds = examId ? completedSessionExamMap[examId] || [] : [];

          const examClassStatus = examClassId ? allClassInfoMap[examClassId]?.status : undefined;
          const isExamClassCompleted = examClassStatus === '종강';

          const activeClassIds =
            activeSessIds.length > 0
              ? Array.from(new Set(activeSessIds))
              : examClassId && !isExamClassCompleted
              ? [examClassId]
              : [];

          const completedClassIds =
            completedSessIds.length > 0
              ? Array.from(new Set(completedSessIds))
              : examClassId && isExamClassCompleted
              ? [examClassId]
              : [];

          const enriched: SeparatedExamResult = {
            ...r,
            activeClassIds,
            completedClassIds,
          };

          // 1) 진행중 수업 기록 분류
          if (
            activeSessIds.length > 0 ||
            (completedSessIds.length === 0 && !(examClassId && isExamClassCompleted))
          ) {
            nextActiveResults.push(enriched);
            activeClassIds.forEach((cid) => {
              if (allClassInfoMap[cid] && !activeClassMap.has(cid)) {
                activeClassMap.set(cid, allClassInfoMap[cid]);
              }
            });
          }

          // 2) 종강 수업 기록 분류
          if (
            completedSessIds.length > 0 ||
            (activeSessIds.length === 0 && Boolean(examClassId && isExamClassCompleted))
          ) {
            nextCompletedResults.push(enriched);
            completedClassIds.forEach((cid) => {
              if (allClassInfoMap[cid] && !completedClassMap.has(cid)) {
                completedClassMap.set(cid, allClassInfoMap[cid]);
              }
            });
          }
        });

        // 진행중·종강 전체 시험의 당회차 평균 일괄 조회 (1,000행 초과 대비 분할 조회)
        const allExamIds = Array.from(
          new Set(
            [...nextActiveResults, ...nextCompletedResults]
              .map((r) => r.exams?.id)
              .filter((id): id is string => Boolean(id))
          )
        );

        if (allExamIds.length > 0) {
          const allResData: { exam_id: string; score: number | null }[] = [];
          const pageSize = 1000;
          let from = 0;

          while (true) {
            const { data: pageData, error: pageErr } = await supabase
              .from('exam_results')
              .select('exam_id, score')
              .in('exam_id', allExamIds)
              .range(from, from + pageSize - 1);

            if (pageErr || !pageData) break;
            allResData.push(...(pageData as { exam_id: string; score: number | null }[]));
            if (pageData.length < pageSize) break;
            from += pageSize;
          }

          const grouped: Record<string, number[]> = {};
          allResData.forEach((row) => {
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

      const nextActiveClasses = Array.from(activeClassMap.values());
      const nextCompletedClasses = Array.from(completedClassMap.values());

      setActiveClasses(nextActiveClasses);
      setCompletedClasses(nextCompletedClasses);
      setActiveResults(nextActiveResults);
      setCompletedResults(nextCompletedResults);

      // URL 파라미터(?status=completed&classId=...)로 초기 탭·반 자동 선택
      const searchParams =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const paramStatus = searchParams?.get('status');
      const paramClassId = searchParams?.get('classId');

      let initialTab: 'active' | 'completed' = 'active';
      if (paramStatus === 'completed') {
        initialTab = 'completed';
      } else if (paramStatus === 'active') {
        initialTab = 'active';
      } else if (nextActiveResults.length === 0 && nextCompletedResults.length > 0) {
        initialTab = 'completed';
      }

      const initialClassList =
        initialTab === 'completed' ? nextCompletedClasses : nextActiveClasses;
      const initialClassId =
        paramClassId && initialClassList.some((c) => c.id === paramClassId)
          ? paramClassId
          : 'all';

      const initialTabResults =
        initialTab === 'completed' ? nextCompletedResults : nextActiveResults;
      const initialFilteredResults =
        initialClassId === 'all'
          ? initialTabResults
          : initialTabResults.filter((r) =>
              initialTab === 'completed'
                ? r.completedClassIds.includes(initialClassId)
                : r.activeClassIds.includes(initialClassId)
            );

      setStatusTab(initialTab);
      setSelectedClassId(initialClassId);
      setSelectedResultId(
        initialFilteredResults.length > 0
          ? initialFilteredResults[initialFilteredResults.length - 1].id
          : 'all'
      );

      setLoading(false);
    };

    if (studentId) fetchReport();
  }, [studentId]);

  const getResultsFor = (tab: 'active' | 'completed', classId: string) => {
    const base = tab === 'completed' ? completedResults : activeResults;
    if (classId === 'all') return base;
    return base.filter((r) =>
      tab === 'completed'
        ? r.completedClassIds.includes(classId)
        : r.activeClassIds.includes(classId)
    );
  };

  const handleChangeTab = (nextTab: 'active' | 'completed') => {
    if (nextTab === statusTab) return;
    const nextFiltered = getResultsFor(nextTab, 'all');
    setStatusTab(nextTab);
    setSelectedClassId('all');
    setSelectedResultId(
      nextFiltered.length > 0 ? nextFiltered[nextFiltered.length - 1].id : 'all'
    );
    setWrongModalOpen(false);
    setSelectedWrongId(null);
  };

  const handleChangeClassFilter = (nextClassId: string) => {
    const nextFiltered = getResultsFor(statusTab, nextClassId);
    setSelectedClassId(nextClassId);
    setSelectedResultId(
      nextFiltered.length > 0 ? nextFiltered[nextFiltered.length - 1].id : 'all'
    );
    setWrongModalOpen(false);
    setSelectedWrongId(null);
  };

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

  const isCompletedTab = statusTab === 'completed';
  const showStatusTabs =
    completedClasses.length > 0 || completedResults.length > 0 || isCompletedTab;

  const allTabClasses = isCompletedTab ? completedClasses : activeClasses;
  const displayedHeaderClasses =
    selectedClassId === 'all'
      ? allTabClasses
      : allTabClasses.filter((c) => c.id === selectedClassId);

  const results = getResultsFor(statusTab, selectedClassId);
  const allTabSessions = isCompletedTab ? completedSessions : activeSessions;
  const sessions =
    selectedClassId === 'all'
      ? allTabSessions
      : allTabSessions.filter((s) => s.class_id === selectedClassId);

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

  const wrongNoteTitle =
    selectedClassId !== 'all'
      ? `${student.name} (${displayedHeaderClasses[0]?.name || ''})`
      : isCompletedTab
      ? `${student.name} (종강 수업)`
      : student.name;

  return (
    <div className="min-h-screen bg-[#0f1117] text-white py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* 상단 헤더 */}
        <div className="bg-[#161922] border border-gray-800 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-semibold text-blue-400">
                  ClassNote 성적 리포트
                </span>
                {isCompletedTab && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    종강 수업
                  </span>
                )}
              </div>
              <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                <Award
                  className={isCompletedTab ? 'text-amber-400' : 'text-blue-400'}
                  size={24}
                />
                {student.name} 학생
              </h1>
              <p className="text-xs text-gray-400 mt-1">
                {student.school || '학교 미입력'} · {student.grade || '학년 미입력'}
              </p>
            </div>
            {displayedHeaderClasses.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {displayedHeaderClasses.map((c) => (
                  <span
                    key={c.id}
                    className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border ${
                      isCompletedTab
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                        : 'bg-blue-500/15 text-blue-300 border-blue-500/20'
                    }`}
                  >
                    {isCompletedTab ? <Archive size={12} /> : <BookOpen size={12} />} {c.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 진행중 수업 / 종강 수업 탭 분리 */}
        {showStatusTabs && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleChangeTab('active')}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                  !isCompletedTab
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-[#161922] border-gray-800 text-gray-400 hover:text-white hover:border-gray-600'
                }`}
              >
                <BookOpen size={15} />
                진행중 수업
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                    !isCompletedTab ? 'bg-white/20 text-white' : 'bg-gray-800 text-gray-300'
                  }`}
                >
                  {activeResults.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeTab('completed')}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                  isCompletedTab
                    ? 'bg-amber-600/90 border-amber-500 text-white'
                    : 'bg-[#161922] border-gray-800 text-gray-400 hover:text-white hover:border-gray-600'
                }`}
              >
                <Archive size={15} />
                종강 수업
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                    isCompletedTab ? 'bg-white/20 text-white' : 'bg-gray-800 text-gray-300'
                  }`}
                >
                  {completedResults.length}
                </span>
              </button>
            </div>

            {/* 같은 상태의 수업이 2개 이상일 때 반별 필터 */}
            {allTabClasses.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleChangeClassFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    selectedClassId === 'all'
                      ? isCompletedTab
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                        : 'bg-blue-500/20 border-blue-500/40 text-blue-200'
                      : 'bg-[#161922] border-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  전체 ({getResultsFor(statusTab, 'all').length})
                </button>
                {allTabClasses.map((c) => {
                  const count = getResultsFor(statusTab, c.id).length;
                  const active = selectedClassId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleChangeClassFilter(c.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                        active
                          ? isCompletedTab
                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                            : 'bg-blue-500/20 border-blue-500/40 text-blue-200'
                          : 'bg-[#161922] border-gray-800 text-gray-400 hover:text-white'
                      }`}
                    >
                      {c.name} ({count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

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

        {/* 진도사항 & 공지사항 (현재 탭·반 기준) */}
        {activeSession && (activeSession.topic || activeSession.memo) && (
          <div className="bg-[#161922] border border-gray-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span
                className={`flex items-center gap-1.5 font-semibold ${
                  isCompletedTab ? 'text-amber-400' : 'text-blue-400'
                }`}
              >
                {isCompletedTab ? <Archive size={15} /> : <BookOpen size={15} />}
                {isCompletedTab ? '종강 수업 기록' : '수업 안내'} ({activeSession.session_no}회차)
              </span>
              {activeSession.session_date && <span>{activeSession.session_date}</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeSession.topic && (
                <div className="bg-[#0f1117] border border-gray-800/80 rounded-xl p-3.5">
                  <div className="text-xs font-semibold text-emerald-400 mb-1">
                    {isCompletedTab ? '진도사항' : '이번 주 진도사항'}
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
            <div className="text-center text-xs text-gray-500 py-8 space-y-3">
              <div>
                {isCompletedTab
                  ? '종강된 수업의 채점된 시험 기록이 없습니다.'
                  : '진행중인 수업의 채점된 시험 기록이 없습니다.'}
              </div>
              {!isCompletedTab && completedResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleChangeTab('completed')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold transition cursor-pointer"
                >
                  <Archive size={13} /> 종강 수업 성적표 보기 ({completedResults.length}회)
                </button>
              )}
              {isCompletedTab && activeResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleChangeTab('active')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-semibold transition cursor-pointer"
                >
                  <BookOpen size={13} /> 진행중 수업 성적표 보기 ({activeResults.length}회)
                </button>
              )}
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
          studentName={wrongNoteTitle}
          items={allWrongItems}
          initialSelectedId={selectedWrongId}
          onClose={() => setWrongModalOpen(false)}
        />
      )}
    </div>
  );
}