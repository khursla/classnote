'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  BookOpen,
  Users,
  Calendar,
  FileCheck2,
  Download,
  MessageSquare,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';

interface ManualModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ManualTab = 'overview' | 'students' | 'classes' | 'exams';

export default function ManualModal({ isOpen, onClose }: ManualModalProps) {
  const [tab, setTab] = useState<ManualTab>('overview');

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#161922] border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* 상단 헤더 */}
        <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-400 shrink-0">
              <BookOpen size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white">
                ClassNote 사용설명서
              </h2>
              <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                강사용 수강생 · 클래스 · OMR 자동채점 · 성적 발송 가이드
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-800 transition shrink-0"
            title="닫기"
          >
            <X size={18} />
          </button>
        </div>

        {/* 카테고리 탭 */}
        <div className="px-4 sm:px-5 pt-3 pb-2.5 border-b border-gray-800 bg-[#0f1117]/50 grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`px-2.5 py-2 rounded-lg text-xs font-medium transition truncate ${
              tab === 'overview'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 hover:text-white'
            }`}
          >
            1. 전체 이용 순서
          </button>
          <button
            type="button"
            onClick={() => setTab('students')}
            className={`px-2.5 py-2 rounded-lg text-xs font-medium transition truncate ${
              tab === 'students'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 hover:text-white'
            }`}
          >
            2. 학생 등록 · 승급
          </button>
          <button
            type="button"
            onClick={() => setTab('classes')}
            className={`px-2.5 py-2 rounded-lg text-xs font-medium transition truncate ${
              tab === 'classes'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 hover:text-white'
            }`}
          >
            3. 클래스 · 회차 관리
          </button>
          <button
            type="button"
            onClick={() => setTab('exams')}
            className={`px-2.5 py-2 rounded-lg text-xs font-medium transition truncate ${
              tab === 'exams'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 hover:text-white'
            }`}
          >
            4. OMR 채점 · 발송
          </button>
        </div>

        {/* 본문 스크롤 영역 */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm text-gray-200 leading-relaxed">
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="bg-blue-500/10 border border-blue-500/25 rounded-xl p-4">
                <div className="text-xs font-bold text-blue-300 flex items-center gap-1.5 mb-1">
                  <Sparkles size={14} /> 학기 초부터 매주 수업까지 4단계 핵심 흐름
                </div>
                <p className="text-xs text-gray-300">
                  최초 1회 학생 명단과 클래스를 세팅해 두면, 매주 시험 채점 후 학부모 문자 발송과 누적 성적표 생성이 한 번에 이어집니다.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-blue-400">STEP 1. 학생 명단 등록</div>
                  <p className="text-xs text-gray-300">
                    <strong>[학생 관리]</strong>에서 <strong>샘플 양식 다운로드</strong>로 엑셀 양식을 받아 학생·학부모 연락처를 채운 뒤 일괄 업로드합니다.
                  </p>
                </div>

                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-emerald-400">STEP 2. 클래스 개설 및 반 배정</div>
                  <p className="text-xs text-gray-300">
                    <strong>[클래스 관리]</strong>에서 클래스명·과목·학년을 입력해 반을 만들고 수강생을 체크해 배정합니다. 종강된 기존 반 학생을 그대로 가져올 수도 있습니다.
                  </p>
                </div>

                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-amber-400">STEP 3. 시험지 등록 및 OMR 자동채점</div>
                  <p className="text-xs text-gray-300">
                    <strong>[문제지 · 자동채점]</strong>에서 정답을 등록하고 세로 타원형 <strong>OMR 용지를 인쇄</strong>해 시험을 본 뒤, 스캔본을 올려 자동 채점합니다.
                  </p>
                </div>

                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-purple-400">STEP 4. 수업 회차 기록 및 문자 발송</div>
                  <p className="text-xs text-gray-300">
                    반 상세의 <strong>[수업 회차]</strong>에 진도·공지와 시험지를 연동하면 <strong>문자용 엑셀</strong>을 다운받아 학부모 안내 문자를 일괄 발송할 수 있습니다.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'students' && (
            <div className="space-y-3">
              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Download size={15} className="text-blue-400" /> 엑셀 샘플 양식 및 일괄 업로드
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    수강생이 0명일 때도 우측 상단 <strong>[샘플 양식 다운로드]</strong>를 누르면 <code className="text-blue-300">ClassNote_학생등록_샘플양식.xlsx</code>가 내려받아집니다.
                  </li>
                  <li>
                    열 이름(<strong>이름, 학교, 학년, 학부모 전화번호, 학생 전화번호</strong>)을 유지한 채 명단을 작성해 업로드하세요.
                  </li>
                  <li>
                    업로드 전 <strong>[업로드할 반 선택]</strong>을 지정하면 신규 등록과 동시에 해당 반 수강생으로 자동 배정됩니다.
                  </li>
                </ul>
              </div>

              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <CheckCircle2 size={15} className="text-emerald-400" /> 연도별 자동 승급 & 일괄 삭제
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>연도별 자동 승급:</strong> 등록 당시 학년과 연도를 기준으로 해가 바뀌면 별도 작업 없이 <strong>중1 → 중2 → 중3 → 고1 → 고2 → 고3 → 졸업</strong>으로 자동 승급됩니다.
                  </li>
                  <li>
                    <strong>전체 선택 및 일괄 삭제:</strong> 표 좌측 체크박스 또는 상단 <strong>[전체 선택]</strong> 버튼으로 여러 명을 한 번에 정리할 수 있습니다.
                  </li>
                  <li>
                    <strong>학생 상세 성적표:</strong> 학생 이름을 클릭하면 누적 평균, 최고 점수, 점수 추이 그래프를 확인하고 <strong>누적 성적표 링크</strong>나 <strong>카톡 요약 문자</strong>를 복사할 수 있습니다.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {tab === 'classes' && (
            <div className="space-y-3">
              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Users size={15} className="text-blue-400" /> 클래스 개설 · 종강 · 기존 반 학생 불러오기
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>과목 직접 입력:</strong> 학교별·과정별 특성에 맞게 과목명을 자유롭게 직접 입력해 개설합니다.
                  </li>
                  <li>
                    <strong>과정 종강 처리:</strong> 내신 대비나 특강이 끝나면 반 카드 우측의 <strong>[종강]</strong> 버튼을 눌러 진행중 반과 구분합니다. (종강 반은 목록 하단으로 자동 이동하며 <strong>[진행 재개]</strong>로 언제든 복구 가능합니다.)
                  </li>
                  <li>
                    <strong>기존 반 학생 그대로 가져오기:</strong> 새 반 개설 시 <strong>[기존 반 학생 가져오기]</strong>에서 종강된 반을 선택하면 수강생 명단이 새 반에 그대로 복사됩니다.
                  </li>
                </ul>
              </div>

              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Calendar size={15} className="text-amber-400" /> 수업 회차 관리 및 문자용 엑셀 추출
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    반을 클릭해 펼친 뒤 <strong>[수업 회차]</strong> 탭에서 회차, 수업일, 진도사항, 과제/공지를 입력합니다. 여기서 입력한 진도와 공지는 학생별 누적 성적표에도 함께 표시됩니다.
                  </li>
                  <li>
                    해당 회차에 <strong>연동 시험지</strong>를 선택해 저장하면, 채점 완료 후 <strong>[문자용 엑셀]</strong> 버튼이 활성화됩니다.
                  </li>
                  <li>
                    <strong>[문자용 엑셀]</strong> 클릭 시 <em>학생명 · 학부모 수신번호 · 시험명 · 점수 · 반평균 · 성적표링크</em>가 정리된 엑셀 파일이 생성되어 문자 발송 프로그램에 바로 업로드할 수 있습니다.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {tab === 'exams' && (
            <div className="space-y-3">
              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <FileCheck2 size={15} className="text-emerald-400" /> 세로 타원형 OMR 인쇄 및 자동 채점
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>[문제지 · 자동채점]</strong>에서 시험 제목, 문항 수, 정답 및 배점을 등록합니다.
                  </li>
                  <li>
                    <strong>[OMR 용지 인쇄]</strong>를 누르면 실제 OMR 카드 규격의 <strong>세로 타원형 마킹 칸</strong>이 포함된 전용 답안지가 출력됩니다.
                  </li>
                  <li>
                    학생이 작성한 OMR 답안지를 스캔(이미지/PDF)해 업로드하면 수험번호와 마킹을 자동 판독해 채점 결과와 오답 번호를 저장합니다.
                  </li>
                </ul>
              </div>

              <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <MessageSquare size={15} className="text-amber-400" /> 학부모 성적표 공유 방법
                </h3>
                <ul className="text-xs text-gray-300 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>단체 문자 발송:</strong> 클래스 상세 → <strong>[수업 회차]</strong> → <strong>[문자용 엑셀]</strong>을 내려받아 단체 문자 서비스에 업로드합니다.
                  </li>
                  <li>
                    <strong>개별 카톡 안내:</strong> <strong>[학생 관리]</strong> 또는 클래스 수강생 목록에서 학생 이름을 클릭한 뒤 <strong>[카톡 발송용 문자 복사]</strong>를 누르면 최근 시험 점수·오답·누적 평균·상세 성적표 URL이 요약되어 바로 붙여넣기 할 수 있습니다.
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>

        {/* 하단 닫기 버튼 */}
        <div className="px-5 py-3 border-t border-gray-800 bg-[#0f1117]/60 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition"
          >
            확인
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}