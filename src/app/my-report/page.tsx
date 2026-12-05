'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { Award, TrendingUp, AlertCircle, FileCheck2 } from 'lucide-react';

interface ExamResultRow {
  id: string;
  score: number;
  wrong_numbers: number[] | null;
  created_at: string;
  exams: {
    id: string;
    title: string;
    total_questions: number | null;
  } | null;
}

export default function MyReportPage() {
  const { profile } = useAuth();
  const [studentName, setStudentName] = useState<string>('');
  const [results, setResults] = useState<ExamResultRow[]>([]);
  const [examAvgMap, setExamAvgMap] = useState<Record<string, { avg: number; count: number }>>({});
  const [selectedResultId, setSelectedResultId] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadMyReport = async () => {
      if (!profile?.student_id) {
        setLoading(false);
        return;
      }

      setLoading(true);
      const [{ data: stData }, { data: resData }] = await Promise.all([
        supabase
          .from('students')
          .select('name')
          .eq('id', profile.student_id)
          .single(),
        supabase
          .from('exam_results')
          .select('id, score, wrong_numbers, created_at, exams(id, title, total_questions)')
          .eq('student_id', profile.student_id)
          .order('created_at', { ascending: true }),
      ]);

      if (stData?.name) setStudentName(stData.name);
      if (resData) {
        const list = resData as unknown as ExamResultRow[];
        setResults(list);
        if (list.length > 0) {
          setSelectedResultId(list[list.length - 1].id);
        }

        // 각 회차 시험의 전체 응시생 평균(당회차 평균) 조회
        const examIds = Array.from(
          new Set(
            list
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
          }
        }
      }
      setLoading(false);
    };

    loadMyReport();
  }, [profile?.student_id]);

  if (loading) {
    return <div className="text-sm text-gray-400 p-8">성적표를 불러오는 중...</div>;
  }

  if (!profile?.student_id) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-[#161922] border border-gray-800 rounded-2xl p-8 text-center space-y-3">
        <AlertCircle className="mx-auto text-amber-400" size={36} />
        <h2 className="text-lg font-bold text-white">학생 정보 연결 대기 중</h2>
        <p className="text-sm text-gray-400 leading-relaxed">
          아직 계정이 학생 명단과 연결되지 않았습니다.<br />
          학원 관리자에게 계정 연결을 요청해 주세요.
        </p>
      </div>
    );
  }

  const totalExams = results.length;
  const maxScore =
    totalExams > 0 ? Math.max(...results.map((r) => Number(r.score || 0))) : 0;
  const latestScore = totalExams > 0 ? Number(results[results.length - 1].score || 0) : 0;

  const selectedResult =
    selectedResultId === 'all'
      ? null
      : results.find((r) => r.id === selectedResultId) || null;

  const activeResult =
    selectedResult || (results.length > 0 ? results[results.length - 1] : null);

  const currentRoundStats = activeResult?.exams?.id
    ? examAvgMap[activeResult.exams.id] || null
    : null;

  const displayedResults = selectedResult
    ? [selectedResult]
    : [...results].reverse();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
          <Award className="text-blue-400" size={24} />
          {studentName || profile.name} 학생 성적 리포트
        </h1>
        <p className="text-sm text-gray-400 mt-1">
          회차별 점수 추이 막대를 클릭하면 해당 회차의 평균 점수와 오답 기록을 확인할 수 있습니다.
        </p>
      </div>

      {/* 요약 카드 4개 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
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
          <div className="text-2xl font-bold text-emerald-400 mt-1">{maxScore}점</div>
        </div>
        <div className="bg-[#161922] border border-gray-800 rounded-xl p-4">
          <div className="text-xs text-gray-400">최근 시험 점수</div>
          <div className="text-2xl font-bold text-amber-400 mt-1">{latestScore}점</div>
        </div>
      </div>

      {/* 점수 추이 그래프 */}
      {totalExams > 0 && (
        <div className="bg-[#161922] border border-gray-800 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <TrendingUp size={16} className="text-blue-400" />
              회차별 점수 추이 (막대를 클릭하면 해당 회차 평균과 상세를 볼 수 있습니다)
            </h2>
            {activeResult && currentRoundStats && (
              <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                당회차 평균 {currentRoundStats.avg}점
              </span>
            )}
          </div>
          <div className="flex items-end gap-4 h-48 pt-4 overflow-x-auto pb-1">
            {results.map((r, idx) => {
              const score = Math.min(100, Math.max(0, Number(r.score || 0)));
              const isSelected = selectedResultId === r.id;
              const barStats = r.exams?.id ? examAvgMap[r.exams.id] || null : null;
              const barAvg = barStats ? Math.min(100, Math.max(0, barStats.avg)) : null;

              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedResultId(r.id)}
                  className={`flex flex-col items-center min-w-[76px] h-full justify-end group cursor-pointer px-2 py-1.5 rounded-xl border transition ${
                    isSelected
                      ? 'border-gray-500 bg-white/[0.03]'
                      : 'border-transparent hover:border-gray-800'
                  }`}
                >
                  <span
                    className={`text-xs font-bold mb-1.5 ${
                      isSelected ? 'text-amber-400' : 'text-blue-300'
                    }`}
                  >
                    {score}점
                  </span>
                  <div className="relative w-10 bg-gray-800/80 rounded-t-md h-28 flex items-end overflow-hidden">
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
                    className={`text-[11px] mt-2 truncate max-w-[76px] ${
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

      {/* 상세 시험 기록 목록 */}
      <div className="bg-[#161922] border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 size={16} className="text-blue-400" />
            <h2 className="text-sm font-semibold text-white">시험별 상세 기록</h2>
          </div>
          {totalExams > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedResultId('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                  selectedResultId === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#0f1117] text-gray-400 hover:text-white'
                }`}
              >
                전체 회차 ({totalExams})
              </button>
              {[...results].reverse().map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedResultId(r.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    selectedResultId === r.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#0f1117] text-gray-400 hover:text-white'
                  }`}
                >
                  {r.exams?.title || '시험'} ({r.score}점)
                </button>
              ))}
            </div>
          )}
        </div>
        {totalExams === 0 ? (
          <div className="p-10 text-center text-sm text-gray-400">
            아직 채점된 시험 기록이 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-gray-800/70">
            {displayedResults.map((r) => {
              const wrongs = Array.isArray(r.wrong_numbers) ? r.wrong_numbers : [];
              const dateStr = new Date(r.created_at).toLocaleDateString('ko-KR');
              const rowStats = r.exams?.id ? examAvgMap[r.exams.id] || null : null;
              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedResultId(r.id)}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-gray-800/30 transition"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {r.exams?.title || '시험명 없음'}
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5">
                      {dateStr}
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
                        <span className="text-rose-400 font-medium">
                          {wrongs.join(', ')}번
                        </span>
                      ) : (
                        <span className="text-emerald-400 font-medium">만점!</span>
                      )}
                    </div>
                    <div className="text-lg font-bold text-blue-400 min-w-[54px] text-right">
                      {r.score}점
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}