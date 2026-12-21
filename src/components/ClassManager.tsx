'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { exportClassGradeExcel, exportStudentGradeExcel } from '@/lib/exportGradeExcel';
import * as XLSX from 'xlsx';
import {
  Plus,
  Trash2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Users,
  Calendar,
  FileText,
  UserPlus,
  X,
  Search,
  Download,
  ArrowRightLeft,
  ClipboardList,
  Printer,
  Pencil,
  Archive,
  Undo2,
  FileSpreadsheet,
} from 'lucide-react';

interface ClassItem {
  id: string;
  name: string;
  subject: string;
  grade: string;
  status: string;
  teacher_id?: string | null;
  academy_id?: string | null;
}

interface StudentItem {
  id: string;
  name: string;
  school: string;
  grade: string;
  student_phone?: string;
  parent_phone?: string;
  memo?: string;
  created_at?: string;
  teacher_id?: string | null;
  textbook_issued?: boolean;
  textbook_memo?: string;
}

interface SessionItem {
  id: string;
  class_id: string;
  session_no: number;
  session_date: string;
  topic: string;
  memo?: string | null;
  exam_id?: string | null;
}

interface ExamSummary {
  id: string;
  title: string;
  created_at: string;
  resultCount: number;
  avgScore: number | null;
}

type AttendanceStatus = 'present' | 'late' | 'absent' | 'makeup';

const ATTENDANCE_CYCLE: (AttendanceStatus | null)[] = [
  null,
  'present',
  'late',
  'absent',
  'makeup',
];

const ATTENDANCE_META: Record<
  AttendanceStatus,
  { symbol: string; label: string; badgeClass: string; printColor: string }
> = {
  present: {
    symbol: '○',
    label: '출석',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    printColor: '#047857',
  },
  late: {
    symbol: '△',
    label: '지각',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    printColor: '#b45309',
  },
  absent: {
    symbol: '×',
    label: '결석',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    printColor: '#be123c',
  },
  makeup: {
    symbol: '보',
    label: '보강',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    printColor: '#0369a1',
  },
};

const GRADE_ORDER = ['중1', '중2', '중3', '고1', '고2', '고3', '졸업'];
const CLASS_GRADE_OPTIONS = ['고1', '고2', '고3', '중1', '중2', '중3'];

function getCurrentGrade(storedGrade: string, createdAt?: string): string {
  if (!storedGrade) return '';
  const normalized = storedGrade.replace(/\s+/g, '');
  const idx = GRADE_ORDER.indexOf(normalized);
  if (idx === -1 || !createdAt) return storedGrade;

  const baseYear = new Date(createdAt).getFullYear();
  const currentYear = new Date().getFullYear();
  const diff = currentYear - baseYear;
  if (diff <= 0) return GRADE_ORDER[idx];

  const nextIdx = Math.min(idx + diff, GRADE_ORDER.length - 1);
  return GRADE_ORDER[nextIdx];
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }
  return dateStr;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default function ClassManager({
  mode = 'active',
}: {
  mode?: 'active' | 'completed';
}) {
  const isCompletedView = mode === 'completed';

  const { profile } = useAuth();
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [academyAllClasses, setAcademyAllClasses] = useState<ClassItem[]>([]);
  const [scopedStudents, setScopedStudents] = useState<StudentItem[]>([]);
  const [classLinks, setClassLinks] = useState<{ class_id: string; student_id: string }[]>([]);
  const [teacherMap, setTeacherMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [showAllTeachers, setShowAllTeachers] = useState(false);

  // ON/OFF 스위치 상태 & 되돌리기 토스트
  const [togglingClassId, setTogglingClassId] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<{
    classId: string;
    className: string;
    prevStatus: string;
    nextStatus: '진행중' | '종강';
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [grade, setGrade] = useState('고1');
  const [copyFromClassId, setCopyFromClassId] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentItem | null>(null);
  const [selectedStudentClass, setSelectedStudentClass] = useState<ClassItem | null>(null);
  const [showAddStudents, setShowAddStudents] = useState(false);

  // 성적 엑셀(차트 포함) 생성 중 상태
  const [exportingClassGrades, setExportingClassGrades] = useState(false);
  const [exportingStudentGrades, setExportingStudentGrades] = useState(false);

  // 클래스 정보 수정 모달 상태
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassSubject, setEditClassSubject] = useState('');
  const [editClassGrade, setEditClassGrade] = useState('고1');
  const [savingClassEdit, setSavingClassEdit] = useState(false);

  // 개별 / 다중 학생 전반 모달 상태
  const [transferTarget, setTransferTarget] = useState<{
    students: StudentItem[];
    fromClass: ClassItem | null;
  } | null>(null);
  const [transferToClassId, setTransferToClassId] = useState('');
  const [transferRemoveFromCurrent, setTransferRemoveFromCurrent] = useState(true);
  const [transferring, setTransferring] = useState(false);

  // 펼쳐진 카드 ID (class_id | 'UNASSIGNED' | null)
  const [expandedClassId, setExpandedClassId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'students' | 'sessions' | 'exams' | 'attendance'>('students');
  const [detailLoading, setDetailLoading] = useState(false);

  const [allStudents, setAllStudents] = useState<StudentItem[]>([]);
  const [enrolledStudents, setEnrolledStudents] = useState<StudentItem[]>([]);
  const [selectedEnrolledIds, setSelectedEnrolledIds] = useState<string[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [sessionNo, setSessionNo] = useState(1);
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessionTopic, setSessionTopic] = useState('');
  const [sessionMemo, setSessionMemo] = useState('');
  const [selectedSessionExamId, setSelectedSessionExamId] = useState<string>('');
  const [classExams, setClassExams] = useState<ExamSummary[]>([]);

  // 출석부 상태
  const [attendanceMap, setAttendanceMap] = useState<Record<string, Record<number, AttendanceStatus>>>({});
  const [attendanceRounds, setAttendanceRounds] = useState<number>(8);
  const [printBlank, setPrintBlank] = useState<boolean>(false);
  const [printShowSchool, setPrintShowSchool] = useState<boolean>(true);
  const [printShowPhone, setPrintShowPhone] = useState<boolean>(false);
  const [printOrientation, setPrintOrientation] = useState<'landscape' | 'portrait'>('landscape');

  const isAdminRole = profile?.role === 'admin' || profile?.role === 'academy_admin';
  // 관리자(최고·학원 관리자)가 '내 반만 보기' 상태일 때는 본인 반만 전반 대상에 포함
  const transferPoolClasses =
    isAdminRole && !showAllTeachers ? classes : academyAllClasses;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 소속 학원 반 목록 + 수강 연결 + 본인 학생 목록 조회
  const fetchClasses = async () => {
    if (!profile?.id) return;
    setLoading(true);

    let scopeQuery = supabase
      .from('classes')
      .select('*')
      .order('created_at', { ascending: false });

    const nextTeacherMap: Record<string, string> = {};
    if (profile.name) nextTeacherMap[profile.id] = profile.name;

    if (profile.role === 'admin') {
      const { data: allProfiles } = await supabase.from('profiles').select('id, name');
      (allProfiles || []).forEach((p: { id: string; name: string | null }) => {
        if (p.name) nextTeacherMap[p.id] = p.name;
      });
    } else if (profile.academy_id) {
      const { data: members } = await supabase
        .from('profiles')
        .select('id, name')
        .eq('academy_id', profile.academy_id);

      const idSet = new Set<string>([profile.id]);
      (members || []).forEach((m: { id: string; name: string | null }) => {
        idSet.add(m.id);
        if (m.name) nextTeacherMap[m.id] = m.name;
      });
      const memberIds = Array.from(idSet);
      scopeQuery = scopeQuery.or(
        `academy_id.eq.${profile.academy_id},teacher_id.in.(${memberIds.join(',')})`
      );
    } else {
      scopeQuery = scopeQuery.eq('teacher_id', profile.id);
    }

    setTeacherMap(nextTeacherMap);

    const [classRes, linkRes] = await Promise.all([
      scopeQuery,
      supabase.from('class_students').select('class_id, student_id'),
    ]);

    const allScopedClasses = (classRes.data || []) as ClassItem[];
    const allLinks = (linkRes.data || []) as { class_id: string; student_id: string }[];

    setAcademyAllClasses(allScopedClasses);
    setClassLinks(allLinks);

    const visibleCls =
      isAdminRole && showAllTeachers
        ? allScopedClasses
        : allScopedClasses.filter((c) => c.teacher_id === profile.id);
    setClasses(visibleCls);

    // 타 강사 학생 명단은 조회하지 않고 본인 담당 학생만 조회 (관리자 전체 보기 제외)
    let stuQuery = supabase
      .from('students')
      .select('*')
      .order('name', { ascending: true });

    if (profile.role === 'admin' && showAllTeachers) {
      // 최고 관리자 전체 보기
    } else if (profile.role === 'academy_admin' && profile.academy_id && showAllTeachers) {
      const memberIds = Object.keys(nextTeacherMap);
      stuQuery = stuQuery.or(
        `academy_id.eq.${profile.academy_id},teacher_id.in.(${memberIds.join(',')})`
      );
    } else {
      const myClassIds = new Set(
        allScopedClasses.filter((c) => c.teacher_id === profile.id).map((c) => c.id)
      );
      const myEnrolledIds = Array.from(
        new Set(
          allLinks
            .filter((l) => myClassIds.has(l.class_id))
            .map((l) => l.student_id)
        )
      );
      if (myEnrolledIds.length > 0) {
        stuQuery = stuQuery.or(
          `teacher_id.eq.${profile.id},id.in.(${myEnrolledIds.join(',')})`
        );
      } else {
        stuQuery = stuQuery.eq('teacher_id', profile.id);
      }
    }

    const { data: stuData } = await stuQuery;
    if (stuData) {
      const mapped = (stuData as StudentItem[]).map((s) => ({
        ...s,
        grade: getCurrentGrade(s.grade, s.created_at),
      }));
      setScopedStudents(mapped);
    } else {
      setScopedStudents([]);
    }

    setLoading(false);
  };

  useEffect(() => {
    if (profile) {
      fetchClasses();
    }
  }, [profile, showAllTeachers]);

  const fetchClassDetails = async (classId: string) => {
    if (!profile?.id) return;
    setDetailLoading(true);

    let allStuQuery = supabase
      .from('students')
      .select('*')
      .order('name', { ascending: true });

    let examQuery = supabase
      .from('exams')
      .select('id, title, created_at')
      .order('created_at', { ascending: false });

    if (profile.role === 'admin' && showAllTeachers) {
      // 최고 관리자 전체 보기
    } else if (profile.role === 'academy_admin' && profile.academy_id && showAllTeachers) {
      const memberIds = Object.keys(teacherMap);
      const scopeFilter = `academy_id.eq.${profile.academy_id},teacher_id.in.(${memberIds.join(',')})`;
      allStuQuery = allStuQuery.or(scopeFilter);
      examQuery = examQuery.or(scopeFilter);
    } else {
      allStuQuery = allStuQuery.eq('teacher_id', profile.id);
      examQuery = examQuery.eq('teacher_id', profile.id);
    }

    const [allStuRes, enrollRes, sessRes, examRes, attRes] = await Promise.all([
      allStuQuery,
      supabase
        .from('class_students')
        .select('student_id, textbook_issued, textbook_memo, students(*)')
        .eq('class_id', classId),
      supabase
        .from('class_sessions')
        .select('*')
        .eq('class_id', classId)
        .order('session_no', { ascending: true }),
      examQuery,
      supabase
        .from('class_attendance')
        .select('student_id, session_no, status')
        .eq('class_id', classId),
    ]);

    if (allStuRes.data) {
      const mappedAll = (allStuRes.data as StudentItem[]).map((s) => ({
        ...s,
        grade: getCurrentGrade(s.grade, s.created_at),
      }));
      setAllStudents(mappedAll);
    }

    // textbook_issued / textbook_memo 컬럼 추가 전에도 기존 화면이 깨지지 않도록 폴백
    let enrollRows: any[] = [];
    if (enrollRes.error) {
      const fallbackRes = await supabase
        .from('class_students')
        .select('student_id, students(*)')
        .eq('class_id', classId);
      enrollRows = fallbackRes.data || [];
    } else {
      enrollRows = enrollRes.data || [];
    }

    if (enrollRows.length > 0) {
      const list = enrollRows
        .map((row: any) => {
          if (!row.students) return null;
          const stu = row.students as StudentItem;
          return {
            ...stu,
            grade: getCurrentGrade(stu.grade, stu.created_at),
            textbook_issued: Boolean(row.textbook_issued),
            textbook_memo: row.textbook_memo || '',
          };
        })
        .filter(Boolean) as StudentItem[];
      list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));  
      setEnrolledStudents(list);
    } else {
      setEnrolledStudents([]);
    }

    if (sessRes.data) {
      const sList = sessRes.data as SessionItem[];
      setSessions(sList);
      const maxNo = sList.length > 0 ? Math.max(...sList.map((s) => s.session_no)) : 0;
      setSessionNo(maxNo + 1);
      setAttendanceRounds(Math.max(8, maxNo));
    } else {
      setSessions([]);
      setSessionNo(1);
      setAttendanceRounds(8);
    }

    if (!attRes.error && attRes.data) {
      const nextMap: Record<string, Record<number, AttendanceStatus>> = {};
      (attRes.data as { student_id: string; session_no: number; status: AttendanceStatus }[]).forEach(
        (row) => {
          if (!nextMap[row.student_id]) nextMap[row.student_id] = {};
          nextMap[row.student_id][row.session_no] = row.status;
        }
      );
      setAttendanceMap(nextMap);
    } else {
      setAttendanceMap({});
    }

    if (examRes.data && examRes.data.length > 0) {
      const examIds = examRes.data.map((e: any) => e.id);
      const { data: resData } = await supabase
        .from('exam_results')
        .select('exam_id, score')
        .in('exam_id', examIds);

      const summaries: ExamSummary[] = examRes.data.map((ex: any) => {
        const rows = (resData || []).filter((r: any) => r.exam_id === ex.id);
        const avg =
          rows.length > 0
            ? Math.round((rows.reduce((sum: number, r: any) => sum + Number(r.score || 0), 0) / rows.length) * 10) / 10
            : null;
        return {
          id: ex.id,
          title: ex.title,
          created_at: ex.created_at,
          resultCount: rows.length,
          avgScore: avg,
        };
      });
      setClassExams(summaries);
    } else {
      setClassExams([]);
    }

    setDetailLoading(false);
  };

  const handleToggleClass = (classId: string) => {
    if (expandedClassId === classId) {
      setExpandedClassId(null);
      setSelectedEnrolledIds([]);
      return;
    }
    setExpandedClassId(classId);
    setSelectedEnrolledIds([]);

    if (classId === 'UNASSIGNED') {
      return;
    }

    setActiveTab('students');
    setSelectedStudentIds([]);
    setStudentSearch('');
    setSessions([]);
    setClassExams([]);
    setAttendanceMap({});
    fetchClassDetails(classId);
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const { data: createdClass, error } = await supabase
      .from('classes')
      .insert([
        {
          name: name.trim(),
          subject: subject.trim(),
          grade,
          status: '진행중',
          teacher_id: profile?.id,
          academy_id: profile?.academy_id || null,
        },
      ])
      .select('id')
      .single();

    if (error) {
      alert('저장 실패: ' + error.message);
      return;
    }

    if (copyFromClassId && createdClass?.id) {
      const { data: sourceStudents, error: fetchStuErr } = await supabase
        .from('class_students')
        .select('student_id')
        .eq('class_id', copyFromClassId);

      if (fetchStuErr) {
        alert('클래스는 생성되었으나 기존 학생 조회에 실패했습니다: ' + fetchStuErr.message);
      } else if (sourceStudents && sourceStudents.length > 0) {
        const enrollPayload = sourceStudents.map((row: { student_id: string }) => ({
          class_id: createdClass.id,
          student_id: row.student_id,
        }));
        const { error: enrollErr } = await supabase
          .from('class_students')
          .insert(enrollPayload);

        if (enrollErr) {
          alert('클래스는 생성되었으나 학생 등록에 실패했습니다: ' + enrollErr.message);
        } else {
          alert(`새 클래스가 개설되었으며, 기존 반 수강생 ${sourceStudents.length}명이 등록되었습니다.`);
        }
      } else {
        alert('새 클래스가 개설되었습니다. (선택한 기존 반에 등록된 수강생이 없어 빈 반으로 개설되었습니다.)');
      }
    }

    setName('');
    setSubject('');
    setCopyFromClassId('');
    fetchClasses();
  };

  // 클래스 정보 수정 모달 열기
  const openEditClassModal = (e: React.MouseEvent, cls: ClassItem) => {
    e.stopPropagation();
    setEditingClass(cls);
    setEditClassName(cls.name || '');
    setEditClassSubject(cls.subject || '');
    setEditClassGrade(cls.grade || '고1');
  };

  // 클래스명 · 과목 · 학년 수정 저장
  const handleUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClass) return;

    const trimmedName = editClassName.trim();
    const trimmedSubject = editClassSubject.trim();
    if (!trimmedName) {
      alert('클래스명을 입력해 주세요.');
      return;
    }
    if (!trimmedSubject) {
      alert('과목을 입력해 주세요.');
      return;
    }

    if (
      trimmedName === editingClass.name &&
      trimmedSubject === editingClass.subject &&
      editClassGrade === editingClass.grade
    ) {
      setEditingClass(null);
      return;
    }

    setSavingClassEdit(true);
    try {
      const { error } = await supabase
        .from('classes')
        .update({
          name: trimmedName,
          subject: trimmedSubject,
          grade: editClassGrade,
        })
        .eq('id', editingClass.id);

      if (error) {
        alert('클래스 수정 실패: ' + error.message);
        return;
      }

      setClasses((prev) =>
        prev.map((c) =>
          c.id === editingClass.id
            ? { ...c, name: trimmedName, subject: trimmedSubject, grade: editClassGrade }
            : c
        )
      );
      setAcademyAllClasses((prev) =>
        prev.map((c) =>
          c.id === editingClass.id
            ? { ...c, name: trimmedName, subject: trimmedSubject, grade: editClassGrade }
            : c
        )
      );
      setStatusToast((prev) =>
        prev && prev.classId === editingClass.id ? { ...prev, className: trimmedName } : prev
      );
      setEditingClass(null);
    } finally {
      setSavingClassEdit(false);
    }
  };

  // 클래스 진행중 <-> 종강 ON/OFF 스위치 전환
  const updateClassStatus = async (
    cls: ClassItem,
    nextStatus: '진행중' | '종강',
    showUndoToast = true
  ) => {
    if (togglingClassId === cls.id || cls.status === nextStatus) return;

    const prevStatus = cls.status;
    setTogglingClassId(cls.id);

    setClasses((prev) =>
      prev.map((c) => (c.id === cls.id ? { ...c, status: nextStatus } : c))
    );
    setAcademyAllClasses((prev) =>
      prev.map((c) => (c.id === cls.id ? { ...c, status: nextStatus } : c))
    );
    if (expandedClassId === cls.id) {
      setExpandedClassId(null);
      setSelectedEnrolledIds([]);
    }

    const { error } = await supabase
      .from('classes')
      .update({ status: nextStatus })
      .eq('id', cls.id);

    setTogglingClassId(null);

    if (error) {
      setClasses((prev) =>
        prev.map((c) => (c.id === cls.id ? { ...c, status: prevStatus } : c))
      );
      setAcademyAllClasses((prev) =>
        prev.map((c) => (c.id === cls.id ? { ...c, status: prevStatus } : c))
      );
      alert('상태 변경 실패: ' + error.message);
      return;
    }

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }

    if (showUndoToast) {
      setStatusToast({
        classId: cls.id,
        className: cls.name,
        prevStatus,
        nextStatus,
      });
      toastTimerRef.current = setTimeout(() => {
        setStatusToast(null);
      }, 6000);
    } else {
      setStatusToast(null);
    }
  };

  const handleUndoStatus = () => {
    if (!statusToast) return;
    const target = classes.find((c) => c.id === statusToast.classId);
    const restoreStatus: '진행중' | '종강' =
      statusToast.prevStatus === '종강' ? '종강' : '진행중';
    if (target) {
      updateClassStatus(target, restoreStatus, false);
    } else {
      setStatusToast(null);
    }
  };

  const handleDeleteClass = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm('이 클래스를 삭제할까요?')) return;
    const { error } = await supabase.from('classes').delete().eq('id', id);
    if (!error) {
      if (expandedClassId === id) setExpandedClassId(null);
      if (statusToast?.classId === id) setStatusToast(null);
      fetchClasses();
    }
  };

  // 개별 / 다중 학생 전반 모달 열기 ('내 반만 보기'일 때는 본인 반만 표시)
  const openTransferModal = (targets: StudentItem[], fromClass: ClassItem | null) => {
    if (targets.length === 0) return;

    let resolvedFromClass = fromClass;
    if (!resolvedFromClass && targets.length === 1) {
      const stuClassIds = new Set(
        classLinks.filter((l) => l.student_id === targets[0].id).map((l) => l.class_id)
      );
      const matched = classes.filter((c) => stuClassIds.has(c.id));
      if (matched.length > 0) {
        resolvedFromClass = matched.find((c) => c.status !== '종강') || matched[0];
      }
    }

    const candidates = transferPoolClasses.filter((c) => c.id !== resolvedFromClass?.id);
    const defaultTarget =
      candidates.find((c) => c.status !== '종강')?.id || candidates[0]?.id || '';

    setTransferTarget({ students: targets, fromClass: resolvedFromClass });
    setTransferToClassId(defaultTarget);
    setTransferRemoveFromCurrent(Boolean(resolvedFromClass));
  };

  // 개별 / 다중 학생 전반 실행
  const handleConfirmTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferToClassId) {
      alert('이동할 반을 선택해 주세요.');
      return;
    }

    const { students: targetStudents, fromClass } = transferTarget;
    if (fromClass && transferToClassId === fromClass.id) {
      alert('현재 속해 있는 반과 다른 반을 선택해 주세요.');
      return;
    }

    setTransferring(true);
    try {
      const targetIds = targetStudents.map((s) => s.id);

      const { data: existingLinks } = await supabase
        .from('class_students')
        .select('student_id')
        .eq('class_id', transferToClassId)
        .in('student_id', targetIds);

      const alreadySet = new Set(
        (existingLinks || []).map((row: { student_id: string }) => row.student_id)
      );
      const toInsert = targetIds
        .filter((sid) => !alreadySet.has(sid))
        .map((sid) => ({
          class_id: transferToClassId,
          student_id: sid,
        }));

      if (toInsert.length > 0) {
        const { error: insertErr } = await supabase.from('class_students').insert(toInsert);
        if (insertErr) {
          alert('전반 등록 실패: ' + insertErr.message);
          return;
        }
      }

      const targetClassObj = transferPoolClasses.find((c) => c.id === transferToClassId);

      if (fromClass && transferRemoveFromCurrent) {
        const { error: deleteErr } = await supabase
          .from('class_students')
          .delete()
          .eq('class_id', fromClass.id)
          .in('student_id', targetIds);

        if (deleteErr) {
          alert('새 반 등록은 완료되었으나 기존 반 제외 중 오류가 발생했습니다: ' + deleteErr.message);
        }

        if (targetClassObj?.teacher_id && targetClassObj.teacher_id !== profile?.id) {
          await supabase
            .from('students')
            .update({ teacher_id: targetClassObj.teacher_id })
            .in('id', targetIds);
        }
      }

      const label =
        targetStudents.length === 1
          ? `${targetStudents[0].name} 학생`
          : `${targetStudents.length}명의 학생`;

      alert(
        fromClass && transferRemoveFromCurrent
          ? `${label}이 [${targetClassObj?.name || '선택한 반'}](으)로 전반되었습니다.`
          : `${label}이 [${targetClassObj?.name || '선택한 반'}]에 배정되었습니다.`
      );

      setTransferTarget(null);
      setSelectedEnrolledIds([]);
      await fetchClasses();
      if (fromClass) {
        await fetchClassDetails(fromClass.id);
      }
    } finally {
      setTransferring(false);
    }
  };

  // 추가할 수강생 체크박스 개별 토글
  const handleToggleStudentCheck = (studentId: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  // 선택한 학생 일괄 추가
  const handleAddStudentsToClass = async (classId: string) => {
    if (selectedStudentIds.length === 0) return;
    const payload = selectedStudentIds.map((studentId) => ({
      class_id: classId,
      student_id: studentId,
    }));
    const { error } = await supabase.from('class_students').insert(payload);
    if (error) {
      alert('추가 실패: ' + error.message);
      return;
    }
    setSelectedStudentIds([]);
    setStudentSearch('');
    await fetchClasses();
    await fetchClassDetails(classId);
  };

  const handleRemoveStudentFromClass = async (classId: string, studentId: string) => {
    const { error } = await supabase
      .from('class_students')
      .delete()
      .eq('class_id', classId)
      .eq('student_id', studentId);
    if (!error) {
      setSelectedEnrolledIds((prev) => prev.filter((id) => id !== studentId));
      await fetchClasses();
      await fetchClassDetails(classId);
    }
  };

  const handleBulkRemoveFromClass = async (classId: string, studentIds: string[]) => {
    if (studentIds.length === 0) return;
    if (!confirm(`선택한 ${studentIds.length}명의 학생을 이 반에서 제외할까요?`)) return;

    const { error } = await supabase
      .from('class_students')
      .delete()
      .eq('class_id', classId)
      .in('student_id', studentIds);

    if (error) {
      alert('제외 실패: ' + error.message);
      return;
    }
    setSelectedEnrolledIds([]);
    await fetchClasses();
    await fetchClassDetails(classId);
  };

  const handleAddSession = async (e: React.FormEvent, classId: string) => {
    e.preventDefault();
    if (!sessionTopic.trim()) return;
    const { error } = await supabase.from('class_sessions').insert([
      {
        class_id: classId,
        session_no: Number(sessionNo) || 1,
        session_date: sessionDate,
        topic: sessionTopic.trim(),
        memo: sessionMemo.trim() || null,
        exam_id: selectedSessionExamId || null,
      },
    ]);
    if (error) {
      alert('회차 저장 실패: ' + error.message);
      return;
    }
    setSessionTopic('');
    setSessionMemo('');
    setSelectedSessionExamId('');
    fetchClassDetails(classId);
  };

  const handleDeleteSession = async (classId: string, sessionId: string) => {
    const { error } = await supabase.from('class_sessions').delete().eq('id', sessionId);
    if (!error) fetchClassDetails(classId);
  };

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionNo, setEditSessionNo] = useState('');
  const [editSessionDate, setEditSessionDate] = useState('');
  const [editSessionTopic, setEditSessionTopic] = useState('');
  const [editSessionMemo, setEditSessionMemo] = useState('');
  const [editSessionExamId, setEditSessionExamId] = useState('');

  // 반 전체 누적 성적 엑셀(차트 포함) 다운로드
  const handleExportClassGrades = async (cls: ClassItem) => {
    if (exportingClassGrades) return;
    setExportingClassGrades(true);
    try {
      const teacherName = (cls.teacher_id && teacherMap[cls.teacher_id]) || profile?.name || '';
      await exportClassGradeExcel({
        cls,
        students: enrolledStudents,
        sessions,
        exams: classExams,
        teacherName,
      });
    } catch (err: any) {
      alert('성적 엑셀 생성 실패: ' + (err?.message || err));
    } finally {
      setExportingClassGrades(false);
    }
  };

  // 학생 개별 누적 성적 엑셀(차트 포함) 다운로드
  const handleExportStudentGrades = async () => {
    if (!selectedStudent || exportingStudentGrades) return;
    setExportingStudentGrades(true);
    try {
      const teacherName =
        (selectedStudentClass?.teacher_id && teacherMap[selectedStudentClass.teacher_id]) ||
        profile?.name ||
        '';
      await exportStudentGradeExcel({
        student: selectedStudent,
        cls: selectedStudentClass,
        teacherName,
      });
    } catch (err: any) {
      alert('학생 성적 엑셀 생성 실패: ' + (err?.message || err));
    } finally {
      setExportingStudentGrades(false);
    }
  };

  // 교재불출 여부 개별 토글
  const handleToggleTextbook = async (
    classId: string,
    studentId: string,
    currentVal: boolean
  ) => {
    const nextVal = !currentVal;
    setEnrolledStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, textbook_issued: nextVal } : s))
    );

    const { error } = await supabase
      .from('class_students')
      .update({ textbook_issued: nextVal })
      .eq('class_id', classId)
      .eq('student_id', studentId);

    if (error) {
      setEnrolledStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, textbook_issued: currentVal } : s))
      );
      alert(
        '교재불출 저장 실패: ' +
          error.message +
          '\n(Supabase SQL Editor에서 textbook_issued 컬럼 추가 SQL을 먼저 실행해 주세요.)'
      );
    }
  };

  // 전체 수강생 교재불출 일괄 처리
  const handleBulkIssueTextbook = async (classId: string, issued: boolean) => {
    if (enrolledStudents.length === 0) return;
    const msg = issued
      ? `이 반 수강생 전체(${enrolledStudents.length}명)를 '교재 불출' 상태로 변경할까요?`
      : `이 반 수강생 전체(${enrolledStudents.length}명)의 교재 불출 표시를 초기화할까요?`;
    if (!confirm(msg)) return;

    const prevSnapshot = enrolledStudents;
    setEnrolledStudents((prev) => prev.map((s) => ({ ...s, textbook_issued: issued })));

    const { error } = await supabase
      .from('class_students')
      .update({ textbook_issued: issued })
      .eq('class_id', classId);

    if (error) {
      setEnrolledStudents(prevSnapshot);
      alert(
        '일괄 저장 실패: ' +
          error.message +
          '\n(Supabase SQL Editor에서 textbook_issued 컬럼 추가 SQL을 먼저 실행해 주세요.)'
      );
    }
  };

  // 교재 비고 저장 (입력 후 포커스 아웃 시 저장)
  const handleUpdateTextbookMemo = async (
    classId: string,
    studentId: string,
    nextMemo: string
  ) => {
    const trimmed = nextMemo.trim();
    const target = enrolledStudents.find((s) => s.id === studentId);
    const prevMemo = (target?.textbook_memo || '').trim();
    if (trimmed === prevMemo) return;

    setEnrolledStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, textbook_memo: trimmed } : s))
    );

    const { error } = await supabase
      .from('class_students')
      .update({ textbook_memo: trimmed || null })
      .eq('class_id', classId)
      .eq('student_id', studentId);

    if (error) {
      setEnrolledStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, textbook_memo: prevMemo } : s))
      );
      alert(
        '비고 저장 실패: ' +
          error.message +
          '\n(Supabase SQL Editor에서 textbook_memo 컬럼 추가 SQL을 먼저 실행해 주세요.)'
      );
    }
  };

  // 회차별 출석 상태 순환 토글 (빈칸 -> 출석 -> 지각 -> 결석 -> 보강 -> 빈칸)
  const handleCycleAttendance = async (
    classId: string,
    studentId: string,
    targetSessionNo: number
  ) => {
    const currentStatus = attendanceMap[studentId]?.[targetSessionNo] || null;
    const nextIdx = (ATTENDANCE_CYCLE.indexOf(currentStatus) + 1) % ATTENDANCE_CYCLE.length;
    const nextStatus = ATTENDANCE_CYCLE[nextIdx];

    setAttendanceMap((prev) => {
      const next = { ...prev };
      const stuMap = { ...(next[studentId] || {}) };
      if (nextStatus) {
        stuMap[targetSessionNo] = nextStatus;
      } else {
        delete stuMap[targetSessionNo];
      }
      next[studentId] = stuMap;
      return next;
    });

    let error: any = null;
    if (nextStatus) {
      const res = await supabase.from('class_attendance').upsert(
        {
          class_id: classId,
          student_id: studentId,
          session_no: targetSessionNo,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'class_id,student_id,session_no' }
      );
      error = res.error;
    } else {
      const res = await supabase
        .from('class_attendance')
        .delete()
        .eq('class_id', classId)
        .eq('student_id', studentId)
        .eq('session_no', targetSessionNo);
      error = res.error;
    }

    if (error) {
      setAttendanceMap((prev) => {
        const next = { ...prev };
        const stuMap = { ...(next[studentId] || {}) };
        if (currentStatus) {
          stuMap[targetSessionNo] = currentStatus;
        } else {
          delete stuMap[targetSessionNo];
        }
        next[studentId] = stuMap;
        return next;
      });
      alert(
        '출석 저장 실패: ' +
          error.message +
          '\n(Supabase SQL Editor에서 class_attendance 테이블 생성·권한 설정 SQL을 확인해 주세요.)'
      );
    }
  };

  // 출석부 A4 인쇄 / PDF 저장 미리보기 창 열기
  const handlePrintAttendance = (cls: ClassItem) => {
    const sortedList = [...enrolledStudents].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'ko')
    );
    const maxExistingSessionNo =
      sessions.length > 0 ? Math.max(...sessions.map((s) => s.session_no)) : 0;
    const effectiveRounds = Math.max(1, Math.min(30, attendanceRounds), maxExistingSessionNo);
    const columns = Array.from({ length: effectiveRounds }, (_, i) => i + 1);
    const sessionByNo = new Map(sessions.map((s) => [s.session_no, s]));
    const teacherName = (cls.teacher_id && teacherMap[cls.teacher_id]) || profile?.name || '';
    const todayStr = new Date().toLocaleDateString('ko-KR');
    const issuedCount = sortedList.filter((s) => s.textbook_issued).length;

    const roundHeadersHtml = columns
      .map((no) => {
        const sess = sessionByNo.get(no);
        const shortDate = sess?.session_date ? formatShortDate(sess.session_date) : '';
        return `<th class="round-col">${no}회${
          shortDate ? `<div class="sub-date">${escapeHtml(shortDate)}</div>` : ''
        }</th>`;
      })
      .join('');

    const buildRowHtml = (st: StudentItem | null, idx: number) => {
      const noCell = `<td class="center">${idx + 1}</td>`;
      const nameCell = `<td class="name-col">${st ? escapeHtml(st.name) : ''}</td>`;
      const schoolCell = printShowSchool
        ? `<td class="center school-col">${st ? escapeHtml(st.school || '') : ''}</td>
           <td class="center grade-col">${st ? escapeHtml(st.grade || '') : ''}</td>`
        : '';
      const phoneCell = printShowPhone
        ? `<td class="center phone-col">${st ? escapeHtml(st.parent_phone || '') : ''}</td>`
        : '';

      let textbookCell = `<td class="center textbook-col"></td>`;
      if (st) {
        if (printBlank) {
          textbookCell = `<td class="center textbook-col"><span class="box"></span></td>`;
        } else {
          textbookCell = st.textbook_issued
            ? `<td class="center textbook-col issued">☑ 불출</td>`
            : `<td class="center textbook-col unissued">□</td>`;
        }
      }

      const roundCells = columns
        .map((no) => {
          if (!st || printBlank) {
            return `<td class="center round-col"></td>`;
          }
          const status = attendanceMap[st.id]?.[no];
          if (!status) return `<td class="center round-col"></td>`;
          const meta = ATTENDANCE_META[status];
          return `<td class="center round-col" style="color:${meta.printColor};font-weight:700;">${meta.symbol}</td>`;
        })
        .join('');

      const memoCell = `<td class="memo-col">${
        st && !printBlank ? escapeHtml(st.textbook_memo || '') : ''
      }</td>`;

      return `<tr>${noCell}${nameCell}${schoolCell}${phoneCell}${textbookCell}${roundCells}${memoCell}</tr>`;
    };

    const studentRowsHtml = sortedList.map((st, idx) => buildRowHtml(st, idx)).join('');
    const spareRowsHtml = [0, 1, 2]
      .map((offset) => buildRowHtml(null, sortedList.length + offset))
      .join('');

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(cls.name)} 출석부</title>
  <style>
    @page {
      size: A4 ${printOrientation};
      margin: 10mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
      color: #111;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 14px;
      padding-bottom: 10px;
      border-bottom: 1px solid #ddd;
    }
    .toolbar button {
      padding: 7px 14px;
      font-size: 13px;
      font-weight: 600;
      border-radius: 6px;
      cursor: pointer;
      border: 1px solid #cbd5e1;
      background: #fff;
      color: #111;
    }
    .toolbar button.primary {
      background: #2563eb;
      border-color: #2563eb;
      color: #fff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 10px;
      padding-bottom: 8px;
      border-bottom: 2px solid #111;
    }
    .header h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
    }
    .meta {
      font-size: 12px;
      color: #333;
      text-align: right;
      line-height: 1.5;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 11px;
    }
    th, td {
      border: 1px solid #333;
      padding: 5px 3px;
      word-break: keep-all;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    th {
      background: #f1f5f9;
      font-weight: 700;
      text-align: center;
      height: 36px;
    }
    td {
      height: 28px;
    }
    .center { text-align: center; }
    .no-col { width: 28px; }
    .name-col { width: 64px; font-weight: 700; text-align: center; }
    .school-col { width: 64px; font-size: 10.5px; }
    .grade-col { width: 34px; font-size: 10.5px; }
    .phone-col { width: 92px; font-size: 10px; }
    .textbook-col { width: 52px; font-size: 10.5px; }
    .textbook-col.issued { color: #047857; font-weight: 700; }
    .textbook-col.unissued { color: #64748b; }
    .round-col { min-width: 28px; }
    .memo-col { width: 90px; font-size: 10px; text-align: left; padding-left: 5px; }
    .sub-date {
      font-size: 9px;
      font-weight: 400;
      color: #475569;
      margin-top: 1px;
    }
    .box {
      display: inline-block;
      width: 12px;
      height: 12px;
      border: 1px solid #333;
      vertical-align: middle;
    }
    .footer {
      margin-top: 10px;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #333;
    }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="primary" onclick="window.print()">인쇄 / PDF 저장</button>
    <button onclick="window.close()">닫기</button>
  </div>
  <div class="header">
    <div>
      <h1>${escapeHtml(cls.name)} 출석부</h1>
    </div>
    <div class="meta">
      과목: ${escapeHtml(cls.subject)} · 학년: ${escapeHtml(cls.grade)}${
        teacherName ? ` · 담당: ${escapeHtml(teacherName)}` : ''
      }<br />
      수강생: ${sortedList.length}명${
        printBlank ? '' : ` · 교재불출: ${issuedCount} / ${sortedList.length}명`
      } · 출력일: ${escapeHtml(todayStr)}
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="no-col">No</th>
        <th class="name-col">이름</th>
        ${printShowSchool ? '<th class="school-col">학교</th><th class="grade-col">학년</th>' : ''}
        ${printShowPhone ? '<th class="phone-col">학부모 연락처</th>' : ''}
        <th class="textbook-col">교재<br/>불출</th>
        ${roundHeadersHtml}
        <th class="memo-col">비고</th>
      </tr>
    </thead>
    <tbody>
      ${studentRowsHtml}
      ${spareRowsHtml}
    </tbody>
  </table>
  <div class="footer">
    <div>범례: ○ 출석 &nbsp;/&nbsp; △ 지각 &nbsp;/&nbsp; × 결석 &nbsp;/&nbsp; 보 보강</div>
    <div>ClassNote 출석부</div>
  </div>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=1120,height=800');
    if (!printWin) {
      alert('팝업이 차단되었습니다. 브라우저 주소창에서 팝업을 허용해 주세요.');
      return;
    }
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  // 출석부 엑셀 다운로드
  const handleDownloadAttendanceExcel = (cls: ClassItem) => {
    const sortedList = [...enrolledStudents].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'ko')
    );
    if (sortedList.length === 0) {
      return alert('등록된 수강생이 없습니다.');
    }

    const maxExistingSessionNo =
      sessions.length > 0 ? Math.max(...sessions.map((s) => s.session_no)) : 0;
    const effectiveRounds = Math.max(1, Math.min(30, attendanceRounds), maxExistingSessionNo);
    const columns = Array.from({ length: effectiveRounds }, (_, i) => i + 1);
    const sessionByNo = new Map(sessions.map((s) => [s.session_no, s]));

    const rows = sortedList.map((st, idx) => {
      const row: Record<string, string | number> = {
        No: idx + 1,
        이름: st.name,
      };
      if (printShowSchool) {
        row['학교'] = st.school || '';
        row['학년'] = st.grade || '';
      }
      if (printShowPhone) {
        row['학부모연락처'] = st.parent_phone || '';
        row['학생연락처'] = st.student_phone || '';
      }
      row['교재불출'] = printBlank ? '' : st.textbook_issued ? '불출' : '미불출';

      columns.forEach((no) => {
        const sess = sessionByNo.get(no);
        const header = sess?.session_date
          ? `${no}회차(${formatShortDate(sess.session_date)})`
          : `${no}회차`;
        const status = attendanceMap[st.id]?.[no];
        row[header] = printBlank || !status ? '' : ATTENDANCE_META[status].label;
      });

      row['비고'] = printBlank ? '' : st.textbook_memo || '';
      return row;
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '출석부');

    const safeClassName = String(cls.name || '클래스').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(workbook, `${safeClassName}_출석부.xlsx`);
  };

  // 회차별 문자 발송용 성적표 엑셀 다운로드
  const handleDownloadSmsExcel = async (cls: any, session: any) => {
    if (!session?.exam_id) {
      return alert('이 회차에 연동된 시험지가 없습니다.');
    }

    const [resData, csData, examData] = await Promise.all([
      supabase
        .from('exam_results')
        .select('student_id, score')
        .eq('exam_id', session.exam_id),
      supabase
        .from('class_students')
        .select('student_id')
        .eq('class_id', cls.id),
      supabase
        .from('exams')
        .select('title')
        .eq('id', session.exam_id)
        .single(),
    ]);

    const allGraded = (resData.data || []).filter(
      (r: any) => r.score !== null && r.score !== undefined
    );

    if (allGraded.length === 0) {
      return alert('아직 채점 저장된 학생 성적이 없습니다.');
    }

    const enrolledSet = new Set((csData.data || []).map((c: any) => c.student_id));
    const classGraded = allGraded.filter((r: any) => enrolledSet.has(r.student_id));
    const targetRows = classGraded.length > 0 ? classGraded : allGraded;

    const totalScore = targetRows.reduce((acc: number, r: any) => acc + Number(r.score), 0);
    const avgScore = Math.round((totalScore / targetRows.length) * 10) / 10;

    const targetIds = targetRows.map((r: any) => r.student_id);
    const { data: stuList, error: stuError } = await supabase
      .from('students')
      .select('*')
      .in('id', targetIds);

    if (stuError) {
      return alert('학생 정보 조회 실패: ' + stuError.message);
    }

    const stuMap = new Map((stuList || []).map((st: any) => [st.id, st]));
    const examTitle = examData.data?.title || `${session.session_no}회차 시험`;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://classnote-rosy.vercel.app';

    const excelRows: any[] = [];

    targetRows.forEach((r: any) => {
      const stu = stuMap.get(r.student_id);
      if (!stu) return;

      const reportUrl = `${origin}/report/student/${stu.id}`;
      const rawPhones = String(stu.parent_phone || stu.phone || '');
      const splitPhones = rawPhones
        .split(/[,/\n;]+/)
        .map((p) => p.replace(/\([^)]*\)/g, '').replace(/[^0-9-]/g, '').trim())
        .filter((p) => p.replace(/-/g, '').length >= 9);

      const phonesToUse = splitPhones.length > 0 ? splitPhones : [''];

      phonesToUse.forEach((phoneNum) => {
        excelRows.push({
          학생명: stu.name,
          수신번호: phoneNum,
          시험명: examTitle,
          점수: r.score,
          반평균: avgScore,
          성적표링크: reportUrl,
        });
      });
    });

    excelRows.sort((a, b) => a.학생명.localeCompare(b.학생명, 'ko'));

    const worksheet = XLSX.utils.json_to_sheet(excelRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '문자발송');

    const safeClassName = String(cls.name || '클래스').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(workbook, `${safeClassName}_${session.session_no}회차_문자발송용.xlsx`);
  };

  const startEditSession = (s: any) => {
    setEditingSessionId(s.id);
    setEditSessionNo(String(s.session_no || 1));
    setEditSessionDate(s.session_date || '');
    setEditSessionTopic(s.topic || '');
    setEditSessionMemo(s.memo || '');
    setEditSessionExamId(s.exam_id || '');
  };

  const handleUpdateSession = async (classId: string, sessionId: string) => {
    if (!editSessionTopic.trim()) {
      alert('진도사항을 입력해 주세요.');
      return;
    }
    const { error } = await supabase
      .from('class_sessions')
      .update({
        session_no: Number(editSessionNo) || 1,
        session_date: editSessionDate,
        topic: editSessionTopic.trim(),
        memo: editSessionMemo.trim() || null,
        exam_id: editSessionExamId || null,
      })
      .eq('id', sessionId);

    if (error) {
      alert('회차 수정 실패: ' + error.message);
      return;
    }
    setEditingSessionId(null);
    fetchClassDetails(classId);
  };

  const availableStudents = allStudents.filter(
    (st) => !enrolledStudents.some((en) => en.id === st.id)
  );

  const filteredAvailableStudents = availableStudents.filter((st) => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      st.name?.toLowerCase().includes(q) ||
      st.school?.toLowerCase().includes(q) ||
      st.grade?.toLowerCase().includes(q)
    );
  });

  const allFilteredSelected =
    filteredAvailableStudents.length > 0 &&
    filteredAvailableStudents.every((st) => selectedStudentIds.includes(st.id));

  const handleToggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredIds = new Set(filteredAvailableStudents.map((s) => s.id));
      setSelectedStudentIds((prev) => prev.filter((id) => !filteredIds.has(id)));
    } else {
      const merged = new Set([
        ...selectedStudentIds,
        ...filteredAvailableStudents.map((s) => s.id),
      ]);
      setSelectedStudentIds(Array.from(merged));
    }
  };

  // 현재 반의 수업 회차에 실제로 연결된 시험지만 필터링 (시험 정보 탭 표시용)
  const linkedExamIdSet = new Set(
    sessions.map((s) => s.exam_id).filter((id): id is string => Boolean(id))
  );
  const linkedClassExams = classExams.filter((ex) => linkedExamIdSet.has(ex.id));

  // 출석부용 정렬 및 회차 계산
  const sortedAttendanceStudents = [...enrolledStudents].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', 'ko')
  );
  const maxExistingSessionNo =
    sessions.length > 0 ? Math.max(...sessions.map((s) => s.session_no)) : 0;
  const effectiveAttendanceRounds = Math.max(
    1,
    Math.min(30, attendanceRounds),
    maxExistingSessionNo
  );
  const attendanceColumns = Array.from({ length: effectiveAttendanceRounds }, (_, i) => i + 1);
  const sessionByNo = new Map(sessions.map((s) => [s.session_no, s]));
  const textbookIssuedCount = sortedAttendanceStudents.filter((s) => s.textbook_issued).length;

  // 진행중 / 종강 클래스 분리
  const completedClasses = classes.filter((c) => c.status === '종강');
  const activeClasses = classes.filter((c) => c.status !== '종강');
  const displayedClasses = isCompletedView ? completedClasses : activeClasses;

  const visibleClassIds = new Set(classes.map((c) => c.id));
  const visibleClassStudentIds = new Set(
    classLinks.filter((l) => visibleClassIds.has(l.class_id)).map((l) => l.student_id)
  );
  const unassignedStudents = scopedStudents.filter((s) => !visibleClassStudentIds.has(s.id));

  const allTeachersLabel =
    profile?.role === 'academy_admin'
      ? `${profile?.academy_name || '우리 학원'} 전체 반 보는 중`
      : '전체 강사 반 보는 중';

  const formatTransferClassLabel = (c: ClassItem) => {
    const isOtherTeacher = c.teacher_id && c.teacher_id !== profile?.id;
    const tName = isOtherTeacher ? teacherMap[c.teacher_id!] : '';
    const suffix = tName ? ` · 담당: ${tName}` : '';
    return `${c.name} (${c.subject} · ${c.grade}${suffix})`;
  };

  const transferDestinationOptions = transferTarget
    ? transferPoolClasses.filter((c) => c.id !== transferTarget.fromClass?.id)
    : [];
  const transferActiveOptions = transferDestinationOptions.filter((c) => c.status !== '종강');
  const transferCompletedOptions = transferDestinationOptions.filter((c) => c.status === '종강');

  // 학생 관리 화면과 동일한 학생 테이블 렌더러
  const renderStudentTable = (rawList: StudentItem[], contextClass?: ClassItem) => {
    const list = [...rawList].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'ko')
    );
    const allListSelected =
      list.length > 0 && list.every((st) => selectedEnrolledIds.includes(st.id));

    const handleToggleAllInList = () => {
      if (allListSelected) {
        const listIdSet = new Set(list.map((st) => st.id));
        setSelectedEnrolledIds((prev) => prev.filter((id) => !listIdSet.has(id)));
      } else {
        const merged = new Set([...selectedEnrolledIds, ...list.map((st) => st.id)]);
        setSelectedEnrolledIds(Array.from(merged));
      }
    };

    const selectedInThisList = list.filter((st) => selectedEnrolledIds.includes(st.id));

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400">
              수강생 <strong className="text-blue-400 font-bold">{list.length}</strong>명
            </span>
            <button
              type="button"
              onClick={handleToggleAllInList}
              disabled={list.length === 0}
              className="px-2.5 py-1 rounded-lg text-xs border bg-[#161922] border-gray-700 hover:border-gray-500 disabled:opacity-40 text-gray-200 transition"
            >
              {allListSelected ? '전체 해제' : '전체 선택'}
            </button>
          </div>

          {selectedInThisList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedEnrolledIds([])}
                className="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 transition"
              >
                선택 해제
              </button>
              <button
                type="button"
                onClick={() => openTransferModal(selectedInThisList, contextClass || null)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer"
              >
                <ArrowRightLeft size={13} /> 선택한 {selectedInThisList.length}명 일괄 전반
              </button>
              {contextClass && (
                <button
                  type="button"
                  onClick={() =>
                    handleBulkRemoveFromClass(
                      contextClass.id,
                      selectedInThisList.map((s) => s.id)
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition cursor-pointer"
                >
                  <X size={13} /> 반에서 제외
                </button>
              )}
            </div>
          )}
        </div>

        <div className="bg-[#161922] border border-gray-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-800 text-xs text-gray-400 bg-[#0f1117]/60">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={allListSelected}
                      onChange={handleToggleAllInList}
                      disabled={list.length === 0}
                      className="accent-blue-500 w-4 h-4 rounded cursor-pointer align-middle"
                      title="현재 목록 전체 선택"
                    />
                  </th>
                  <th className="py-3 px-4 font-medium">이름</th>
                  <th className="py-3 px-4 font-medium">학교</th>
                  <th className="py-3 px-4 font-medium">학년</th>
                  <th className="py-3 px-4 font-medium">학부모 전화번호</th>
                  <th className="py-3 px-4 font-medium">학생 전화번호</th>
                  <th className="py-3 px-4 font-medium text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70 text-sm">
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-gray-500 text-xs">
                      등록된 학생이 없습니다.
                    </td>
                  </tr>
                ) : (
                  list.map((st) => {
                    const isSelected = selectedEnrolledIds.includes(st.id);

                    return (
                      <tr
                        key={st.id}
                        onClick={() => {
                          setSelectedStudent(st);
                          setSelectedStudentClass(contextClass || null);
                        }}
                        className={`border-b border-gray-800/60 transition cursor-pointer ${
                          isSelected ? 'bg-blue-500/10' : 'hover:bg-blue-500/10'
                        }`}
                      >
                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() =>
                              setSelectedEnrolledIds((prev) =>
                                prev.includes(st.id)
                                  ? prev.filter((item) => item !== st.id)
                                  : [...prev, st.id]
                              )
                            }
                            className="accent-blue-500 w-4 h-4 rounded cursor-pointer align-middle"
                          />
                        </td>
                        <td className="py-3 px-4 font-semibold text-white">
                          <span className="hover:text-blue-400 underline-offset-4 hover:underline">
                            {st.name}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-gray-300">{st.school || '-'}</td>
                        <td className="py-3 px-4 text-gray-300">{st.grade || '-'}</td>
                        <td className="py-3 px-4 text-gray-300">{st.parent_phone || '-'}</td>
                        <td className="py-3 px-4 text-gray-300">{st.student_phone || '-'}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openTransferModal([st], contextClass || null);
                              }}
                              className="px-2 py-1 rounded bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs flex items-center gap-1 transition"
                              title="다른 반으로 전반"
                            >
                              <ArrowRightLeft size={12} /> 전반
                            </button>
                            {contextClass && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveStudentFromClass(contextClass.id, st.id);
                                }}
                                className="text-gray-500 hover:text-rose-400 p-1.5 transition"
                                title="이 반에서 제외"
                              >
                                <X size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* 상단 설명 & 관리자 보기 전환 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        {isCompletedView ? (
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <Archive className="text-amber-600" size={20} />
              종강 클래스
              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 font-semibold">
                {completedClasses.length}개
              </span>
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              종강된 클래스를 모아 보는 공간입니다. 오른쪽 스위치를 켜면(ON){' '}
              <strong className="text-gray-900">클래스 관리</strong>로 돌아갑니다.
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-600">
            운영 중인 클래스를 등록하고 관리합니다. 스위치를 끄면 종강 처리되어{' '}
            <strong className="text-gray-900">종강 클래스</strong> 메뉴로 이동합니다.
          </p>
        )}

        <div className="flex items-center gap-2 shrink-0">
          {isAdminRole && (
            <button
              type="button"
              onClick={() => {
                setShowAllTeachers((prev) => !prev);
                setExpandedClassId(null);
                setSelectedEnrolledIds([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                showAllTeachers
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-[#161922] border-gray-700 text-gray-300 hover:text-white'
              }`}
            >
              {showAllTeachers ? allTeachersLabel : '내 반만 보기'}
            </button>
          )}
          <div className="flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-lg">
            <CheckCircle2 size={14} /> DB 연결됨
          </div>
        </div>
      </div>

      {/* 새 클래스 추가 폼 (진행중 화면) / 안내 배너 (종강 화면) */}
      {!isCompletedView ? (
        <form
          onSubmit={handleAddClass}
          className="bg-[#161922] border border-gray-800 rounded-xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
        >
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs text-gray-400 mb-1.5">클래스명</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 26-2기말대비 고1통과_분당"
              required
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="sm:col-span-1 lg:col-span-2">
            <label className="block text-xs text-gray-400 mb-1.5">과목</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="예: 고1통합과학"
              required
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="sm:col-span-1 lg:col-span-2">
            <label className="block text-xs text-gray-400 mb-1.5">학년</label>
            <select
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            >
              {CLASS_GRADE_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs text-gray-400 mb-1.5">
              기존 반 학생 가져오기 (선택)
            </label>
            <select
              value={copyFromClassId}
              onChange={(e) => setCopyFromClassId(e.target.value)}
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 focus:outline-none focus:border-blue-500"
            >
              <option value="">불러오지 않음 (빈 반으로 개설)</option>
              {completedClasses.length > 0 && (
                <optgroup label="종강된 클래스">
                  {completedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      [종강] {c.name} ({c.subject} · {c.grade})
                    </option>
                  ))}
                </optgroup>
              )}
              {activeClasses.length > 0 && (
                <optgroup label="진행중인 클래스">
                  {activeClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      [진행중] {c.name} ({c.subject} · {c.grade})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <button
            type="submit"
            className="sm:col-span-2 lg:col-span-2 w-full flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2.5 rounded-lg transition whitespace-nowrap"
          >
            <Plus size={16} /> 클래스 추가
          </button>
        </form>
      ) : (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-xs text-amber-950 flex items-center gap-2">
          <Archive size={15} className="shrink-0 text-amber-700" />
          <span>
            종강된 클래스는 <strong className="font-bold text-amber-900">클래스 관리</strong> 화면에서 분리되며, 성적표에서는 <strong className="font-bold text-amber-900">종강 수업</strong> 탭으로 따로 확인할 수 있습니다. 새 반 개설 시 <strong className="font-bold text-amber-900">기존 반 학생 가져오기</strong>로 수강생을 그대로 불러올 수 있습니다.
          </span>
        </div>
      )}

      {/* 클래스 목록 */}
      {loading ? (
        <div className="text-sm text-gray-400 py-8 text-center">클래스 목록을 불러오는 중...</div>
      ) : (
        <div className="space-y-3">
          {displayedClasses.length === 0 ? (
            <div className="bg-[#161922] border border-gray-800 rounded-xl p-10 text-center text-sm text-gray-400">
              {!isCompletedView ? (
                <>
                  진행중인 클래스가 없습니다. 위 입력창에서 새 클래스를 추가하거나 왼쪽{' '}
                  <Link href="/completed-classes" className="text-blue-400 underline">
                    종강 클래스
                  </Link>{' '}
                  메뉴에서 수업을 재개해 주세요.
                </>
              ) : (
                <>
                  종강된 클래스가 없습니다. 왼쪽{' '}
                  <Link href="/" className="text-blue-400 underline">
                    클래스 관리
                  </Link>{' '}
                  메뉴에서 스위치를 끄면 이곳으로 이동합니다.
                </>
              )}
            </div>
          ) : (
            displayedClasses.map((cls) => {
              const isOpen = expandedClassId === cls.id;
              const isCompleted = cls.status === '종강';
              const isToggling = togglingClassId === cls.id;
              const cardStudentCount = scopedStudents.filter((s) =>
                classLinks.some((l) => l.class_id === cls.id && l.student_id === s.id)
              ).length;

              return (
                <div
                  key={cls.id}
                  className={`bg-[#161922] border rounded-xl overflow-hidden transition ${
                    isOpen
                      ? 'border-blue-500/60'
                      : isCompleted
                      ? 'border-gray-800/80 hover:border-gray-600'
                      : 'border-gray-800'
                  }`}
                >
                  {/* 반 카드 헤더 (클릭 시 펼침) */}
                  <div
                    onClick={() => handleToggleClass(cls.id)}
                    className="p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer hover:bg-gray-800/30 transition"
                  >
                    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
                      <span
                        className={`text-sm sm:text-base font-bold break-keep ${
                          isCompleted ? 'text-gray-200' : 'text-white'
                        }`}
                      >
                        {cls.name}
                      </span>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full whitespace-nowrap ${
                          isCompleted
                            ? 'bg-gray-700/80 text-gray-300 border border-gray-600/50'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {cls.status}
                      </span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 whitespace-nowrap">
                        {cls.subject}
                      </span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 whitespace-nowrap">
                        {cls.grade}
                      </span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 font-medium whitespace-nowrap">
                        수강생 {cardStudentCount}명
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => openEditClassModal(e, cls)}
                        className="flex items-center gap-1 text-xs px-2 sm:px-2.5 py-1 rounded-lg border bg-gray-800/80 border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 font-medium transition whitespace-nowrap cursor-pointer"
                        title="반명 · 과목 · 학년 수정"
                      >
                        <Pencil size={12} /> 수정
                      </button>

                      {/* ON/OFF 토글 스위치 (ON: 진행중 / OFF: 종강) */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!isCompleted}
                        aria-label={isCompleted ? `${cls.name} 수업 재개` : `${cls.name} 종강 처리`}
                        disabled={isToggling}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateClassStatus(cls, isCompleted ? '진행중' : '종강', true);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                          !isCompleted
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                            : 'bg-gray-800/90 border-gray-700 text-gray-300 hover:border-gray-500'
                        }`}
                        title={
                          isCompleted
                            ? '스위치를 켜서 수업 재개 (ON)'
                            : '스위치를 꺼서 종강 처리 (OFF)'
                        }
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            !isCompleted ? 'bg-emerald-500' : 'bg-gray-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                              !isCompleted ? 'translate-x-5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                        <span>{!isCompleted ? '진행' : '종강'}</span>
                      </button>

                      <button
                        onClick={(e) => handleDeleteClass(e, cls.id)}
                        className="text-gray-500 hover:text-rose-400 transition p-1 cursor-pointer"
                        title="클래스 삭제"
                      >
                        <Trash2 size={16} />
                      </button>
                      {isOpen ? (
                        <ChevronUp size={18} className="text-blue-400" />
                      ) : (
                        <ChevronDown size={18} className="text-gray-400" />
                      )}
                    </div>
                  </div>

                  {/* 펼쳐진 상세 영역 */}
                  {isOpen && (
                    <div className="border-t border-gray-800 bg-[#0f1117]/70 p-3 sm:p-5 space-y-4 sm:space-y-5">
                      {/* 탭 버튼 */}
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 sm:gap-2 border-b border-gray-800 pb-3">
                        <button
                          onClick={() => setActiveTab('students')}
                          className={`flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition ${
                            activeTab === 'students'
                              ? 'bg-blue-600 text-white'
                              : 'bg-[#161922] text-gray-400 hover:text-white'
                          }`}
                        >
                          <Users size={13} className="shrink-0" /> 수강생 ({enrolledStudents.length})
                        </button>
                        <button
                          onClick={() => setActiveTab('sessions')}
                          className={`flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition ${
                            activeTab === 'sessions'
                              ? 'bg-blue-600 text-white'
                              : 'bg-[#161922] text-gray-400 hover:text-white'
                          }`}
                        >
                          <Calendar size={13} className="shrink-0" /> 수업 회차 ({sessions.length})
                        </button>
                        <button
                          onClick={() => setActiveTab('exams')}
                          className={`flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition ${
                            activeTab === 'exams'
                              ? 'bg-blue-600 text-white'
                              : 'bg-[#161922] text-gray-400 hover:text-white'
                          }`}
                        >
                          <FileText size={13} className="shrink-0" /> 시험 정보 ({detailLoading ? '-' : linkedClassExams.length})
                        </button>
                        <button
                          onClick={() => setActiveTab('attendance')}
                          className={`flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition ${
                            activeTab === 'attendance'
                              ? 'bg-blue-600 text-white'
                              : 'bg-[#161922] text-gray-400 hover:text-white'
                          }`}
                        >
                          <ClipboardList size={13} className="shrink-0" /> 출석부 ({detailLoading ? '-' : enrolledStudents.length})
                        </button>
                      </div>
                      {detailLoading ? (
                        <div className="text-xs text-gray-400 py-6 text-center">불러오는 중...</div>
                      ) : (
                        <>
                          {/* 탭 1: 수강생 목록 */}
                          {activeTab === 'students' && (
                            <div className="space-y-4">
                              <button
                                type="button"
                                onClick={() => setShowAddStudents((prev) => !prev)}
                                className="w-full flex items-center justify-between px-4 py-2.5 bg-[#161922] hover:bg-[#1e2230] border border-gray-800 rounded-xl text-xs font-medium text-gray-200 transition"
                              >
                                <span className="flex items-center gap-2">
                                  <UserPlus size={14} className="text-blue-400" />
                                  수강생 추가하기 ({filteredAvailableStudents.length}명 추가 가능)
                                </span>
                                <span className="text-gray-400">{showAddStudents ? '접기 ▲' : '펼치기 ▼'}</span>
                              </button>

                              {showAddStudents && (
                                <div className="bg-[#161922] border border-gray-800 rounded-xl p-4 space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="relative flex-1">
                                      <Search
                                        size={14}
                                        className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
                                      />
                                      <input
                                        type="text"
                                        value={studentSearch}
                                        onChange={(e) => setStudentSearch(e.target.value)}
                                        placeholder="추가할 학생 이름·학교 검색..."
                                        className="w-full bg-[#0f1117] border border-gray-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                                      />
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={handleToggleSelectAllFiltered}
                                        disabled={filteredAvailableStudents.length === 0}
                                        className="px-3 py-1.5 bg-[#0f1117] border border-gray-700 hover:border-gray-500 disabled:opacity-40 text-xs text-gray-200 rounded-lg transition"
                                      >
                                        {allFilteredSelected ? '전체 해제' : '전체 선택'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleAddStudentsToClass(cls.id)}
                                        disabled={selectedStudentIds.length === 0}
                                        className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-400 text-white text-xs font-semibold rounded-lg transition cursor-pointer"
                                      >
                                        <UserPlus size={14} />
                                        {selectedStudentIds.length > 0
                                          ? `선택한 ${selectedStudentIds.length}명 추가`
                                          : '수강생 추가'}
                                      </button>
                                    </div>
                                  </div>

                                  {filteredAvailableStudents.length === 0 ? (
                                    <div className="text-xs text-gray-500 py-3 text-center">
                                      추가 가능한 학생이 없습니다.
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-52 overflow-y-auto pr-1">
                                      {filteredAvailableStudents.map((st) => {
                                        const checked = selectedStudentIds.includes(st.id);
                                        return (
                                          <label
                                            key={st.id}
                                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition select-none ${
                                              checked
                                                ? 'bg-blue-600/20 border-blue-500 text-white'
                                                : 'bg-[#0f1117] border-gray-800 text-gray-300 hover:border-gray-600'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => handleToggleStudentCheck(st.id)}
                                              className="accent-blue-500 w-3.5 h-3.5 shrink-0"
                                            />
                                            <div className="truncate">
                                              <div className="font-medium truncate">{st.name}</div>
                                              <div className="text-[10px] text-gray-400 truncate">
                                                {st.school || '-'} · {st.grade || '-'}
                                              </div>
                                            </div>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {renderStudentTable(enrolledStudents, cls)}
                            </div>
                          )}

                          {/* 탭 2: 수업 회차 정보 */}
                          {activeTab === 'sessions' && (
                            <div className="space-y-4">
                              <form
                                onSubmit={(e) => handleAddSession(e, cls.id)}
                                className="grid grid-cols-2 sm:grid-cols-12 gap-2"
                              >
                                <input
                                  type="number"
                                  min={1}
                                  value={sessionNo}
                                  onChange={(e) => setSessionNo(Number(e.target.value))}
                                  placeholder="회차"
                                  className="col-span-1 sm:col-span-2 bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
                                />
                                <input
                                  type="date"
                                  value={sessionDate}
                                  onChange={(e) => setSessionDate(e.target.value)}
                                  className="col-span-1 sm:col-span-3 bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
                                />
                                <input
                                  type="text"
                                  value={sessionTopic}
                                  onChange={(e) => setSessionTopic(e.target.value)}
                                  placeholder="수업 진도 / 주제 (예: 산화환원 반응)"
                                  className="col-span-2 sm:col-span-4 bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
                                />
                                <input
                                  type="text"
                                  value={sessionMemo}
                                  onChange={(e) => setSessionMemo(e.target.value)}
                                  placeholder="과제 / 메모 (선택)"
                                  className="col-span-2 sm:col-span-2 bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
                                />
                                <select
                                  value={selectedSessionExamId}
                                  onChange={(e) => setSelectedSessionExamId(e.target.value)}
                                  className="col-span-2 sm:col-span-2 bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-gray-200"
                                >
                                  <option value="">연동 시험지 없음 (선택)</option>
                                  {classExams.map((ex) => (
                                    <option key={ex.id} value={ex.id}>
                                      {ex.title}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="submit"
                                  className="col-span-2 sm:col-span-1 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg py-2.5 sm:py-2 transition"
                                >
                                  추가
                                </button>
                              </form>

                              {sessions.length === 0 ? (
                                <div className="text-xs text-gray-500 py-4 text-center">
                                  등록된 수업 회차가 없습니다.
                                </div>
                              ) : (
                                <div className="space-y-2.5 sm:space-y-2">
                                  {sessions.map((s) =>
                                    editingSessionId === s.id ? (
                                      <div
                                        key={s.id}
                                        className="bg-[#161922] border border-blue-500/50 rounded-lg p-3 space-y-2"
                                      >
                                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                                          <input
                                            type="number"
                                            value={editSessionNo}
                                            onChange={(e) => setEditSessionNo(e.target.value)}
                                            placeholder="회차"
                                            className="col-span-1 sm:col-span-2 bg-[#0f1117] border border-gray-700 rounded px-2.5 py-1.5 text-xs text-white"
                                          />
                                          <input
                                            type="date"
                                            value={editSessionDate}
                                            onChange={(e) => setEditSessionDate(e.target.value)}
                                            className="col-span-1 sm:col-span-3 bg-[#0f1117] border border-gray-700 rounded px-2.5 py-1.5 text-xs text-white"
                                          />
                                          <input
                                            type="text"
                                            value={editSessionTopic}
                                            onChange={(e) => setEditSessionTopic(e.target.value)}
                                            placeholder="이번 주 진도사항 (성적표 표시)"
                                            className="col-span-2 sm:col-span-4 bg-[#0f1117] border border-gray-700 rounded px-2.5 py-1.5 text-xs text-white"
                                          />
                                          <input
                                            type="text"
                                            value={editSessionMemo}
                                            onChange={(e) => setEditSessionMemo(e.target.value)}
                                            placeholder="공지사항 (성적표 표시)"
                                            className="col-span-2 sm:col-span-3 bg-[#0f1117] border border-gray-700 rounded px-2.5 py-1.5 text-xs text-white"
                                          />
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <select
                                            value={editSessionExamId}
                                            onChange={(e) => setEditSessionExamId(e.target.value)}
                                            className="w-full sm:w-auto bg-[#0f1117] border border-gray-700 rounded px-2.5 py-1.5 text-xs text-gray-200"
                                          >
                                            <option value="">연결 시험 없음</option>
                                            {classExams.map((ex) => (
                                              <option key={ex.id} value={ex.id}>
                                                {ex.title}
                                              </option>
                                            ))}
                                          </select>
                                          <div className="flex items-center gap-1.5 ml-auto">
                                            <button
                                              type="button"
                                              onClick={() => setEditingSessionId(null)}
                                              className="px-2.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-gray-300"
                                            >
                                              취소
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleUpdateSession(cls.id, s.id)}
                                              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                                            >
                                              저장
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    ) : (
                                      <div
                                        key={s.id}
                                        className="bg-[#161922] border border-gray-800 rounded-lg px-3.5 py-3 sm:py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-2"
                                      >
                                        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 sm:gap-3 min-w-0">
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-xs font-bold text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded whitespace-nowrap">
                                              {s.session_no}회차
                                            </span>
                                            <span className="text-xs text-gray-400 whitespace-nowrap">
                                              {s.session_date}
                                            </span>
                                          </div>
                                          <span className="text-sm font-medium text-white break-keep">
                                            {s.topic}
                                          </span>
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            {s.memo && (
                                              <span className="text-xs text-amber-300/90 bg-amber-500/10 px-2 py-0.5 rounded">
                                                공지: {s.memo}
                                              </span>
                                            )}
                                            {(() => {
                                              const linkedExam = classExams.find(
                                                (ex) => ex.id === s.exam_id
                                              );
                                              return linkedExam ? (
                                                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                                                  시험: {linkedExam.title}
                                                </span>
                                              ) : null;
                                            })()}
                                          </div>
                                        </div>
                                        <div className="flex items-center justify-end gap-1.5 sm:gap-1 shrink-0 border-t border-gray-800/80 pt-2 sm:border-t-0 sm:pt-0">
                                          {s.exam_id && (
                                            <button
                                              type="button"
                                              onClick={() => handleDownloadSmsExcel(cls, s)}
                                              className="text-xs bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 border border-emerald-500/30 px-2.5 py-1 rounded-md flex items-center gap-1 mr-1 transition whitespace-nowrap"
                                              title="채점 완료된 수강생의 문자 발송용 엑셀 다운로드"
                                            >
                                              <Download size={12} />
                                              문자용 엑셀
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => startEditSession(s)}
                                            className="text-xs text-gray-400 hover:text-blue-400 px-2 py-1 rounded hover:bg-gray-800 transition whitespace-nowrap"
                                          >
                                            수정
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteSession(cls.id, s.id)}
                                            className="text-gray-500 hover:text-rose-400 p-1"
                                          >
                                            <Trash2 size={14} />
                                          </button>
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 탭 3: 시험 정보 (수업 회차에 연결된 시험만 표시 + 누적 성적 엑셀) */}
                          {activeTab === 'exams' && (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161922] border border-gray-800 rounded-xl px-3.5 py-2.5">
                                <div className="text-xs text-gray-400">
                                  연결된 시험{' '}
                                  <strong className="text-blue-400">{linkedClassExams.length}</strong>개
                                  <span className="mx-1.5 text-gray-600">|</span>
                                  수강생 <strong className="text-white">{enrolledStudents.length}</strong>명
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleExportClassGrades(cls)}
                                  disabled={
                                    exportingClassGrades ||
                                    linkedClassExams.length === 0 ||
                                    enrolledStudents.length === 0
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                                  title={
                                    linkedClassExams.length === 0
                                      ? '수업 회차에 연결된 시험지가 없습니다.'
                                      : '상단 차트 + 하단 상세 성적표 엑셀 다운로드'
                                  }
                                >
                                  <FileSpreadsheet size={14} />
                                  {exportingClassGrades
                                    ? '엑셀 생성 중...'
                                    : '누적 성적 엑셀 (차트 포함)'}
                                </button>
                              </div>

                              {linkedClassExams.length === 0 ? (
                                <div className="text-xs text-gray-500 py-4 text-center">
                                  수업 회차에 연결된 시험이 없습니다.{' '}
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('sessions')}
                                    className="text-blue-400 underline cursor-pointer"
                                  >
                                    수업 회차
                                  </button>{' '}
                                  탭에서 회차를 생성하고 시험지를 연결해 주세요.
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {linkedClassExams.map((ex) => {
                                    const linkedSessionNos = sessions
                                      .filter((s) => s.exam_id === ex.id)
                                      .map((s) => `${s.session_no}회차`);

                                    return (
                                      <div
                                        key={ex.id}
                                        className="bg-[#161922] border border-gray-800 rounded-lg px-4 py-3 flex items-center justify-between gap-3"
                                      >
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-2">
                                            {linkedSessionNos.map((label) => (
                                              <span
                                                key={label}
                                                className="text-[11px] font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded whitespace-nowrap"
                                              >
                                                {label}
                                              </span>
                                            ))}
                                            <span className="text-sm font-semibold text-white">
                                              {ex.title}
                                            </span>
                                          </div>
                                          <div className="text-xs text-gray-400 mt-0.5">
                                            등록일: {new Date(ex.created_at).toLocaleDateString('ko-KR')}
                                          </div>
                                        </div>
                                        <div className="flex items-center gap-4 shrink-0">
                                          <div className="text-right">
                                            <div className="text-xs text-gray-400">응시 {ex.resultCount}명</div>
                                            <div className="text-sm font-bold text-blue-400">
                                              {ex.avgScore !== null ? `평균 ${ex.avgScore}점` : '미채점'}
                                            </div>
                                          </div>
                                          <Link
                                            href="/exams"
                                            className="text-xs px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg transition whitespace-nowrap"
                                          >
                                            채점 이동
                                          </Link>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 탭 4: 출석부 */}
                          {activeTab === 'attendance' && (
                            <div className="space-y-4">
                              <div className="bg-[#161922] border border-gray-800 rounded-xl p-3.5 sm:p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2.5">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="text-gray-400">
                                      총원 <strong className="text-white">{sortedAttendanceStudents.length}명</strong>
                                    </span>
                                    <span className="text-gray-600">|</span>
                                    <span className="text-emerald-300">
                                      교재불출 <strong>{textbookIssuedCount}</strong> / {sortedAttendanceStudents.length}명
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleBulkIssueTextbook(cls.id, true)}
                                      disabled={sortedAttendanceStudents.length === 0}
                                      className="px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium disabled:opacity-40 transition"
                                    >
                                      전체 불출
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleBulkIssueTextbook(cls.id, false)}
                                      disabled={sortedAttendanceStudents.length === 0}
                                      className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 text-[11px] disabled:opacity-40 transition"
                                    >
                                      불출 초기화
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadAttendanceExcel(cls)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                                    >
                                      <Download size={13} /> 엑셀 다운로드
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handlePrintAttendance(cls)}
                                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                                    >
                                      <Printer size={13} /> 출석부 인쇄 (A4)
                                    </button>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2.5 border-t border-gray-800/80 text-xs text-gray-300">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-gray-400">회차 칸 수</span>
                                    <input
                                      type="number"
                                      min={Math.max(1, maxExistingSessionNo)}
                                      max={30}
                                      value={effectiveAttendanceRounds}
                                      onChange={(e) =>
                                        setAttendanceRounds(
                                          Math.max(1, Math.min(30, Number(e.target.value) || 1))
                                        )
                                      }
                                      className="w-16 bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-xs text-white text-center focus:outline-none focus:border-blue-500"
                                    />
                                    <span className="text-gray-500">회</span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <span className="text-gray-400">용지 방향</span>
                                    <select
                                      value={printOrientation}
                                      onChange={(e) =>
                                        setPrintOrientation(e.target.value as 'landscape' | 'portrait')
                                      }
                                      className="bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                    >
                                      <option value="landscape">가로 (권장)</option>
                                      <option value="portrait">세로</option>
                                    </select>
                                  </div>

                                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={printShowSchool}
                                      onChange={(e) => setPrintShowSchool(e.target.checked)}
                                      className="accent-blue-500 w-3.5 h-3.5"
                                    />
                                    <span>학교·학년 표시</span>
                                  </label>

                                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={printShowPhone}
                                      onChange={(e) => setPrintShowPhone(e.target.checked)}
                                      className="accent-blue-500 w-3.5 h-3.5"
                                    />
                                    <span>학부모 연락처 포함</span>
                                  </label>

                                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-amber-300">
                                    <input
                                      type="checkbox"
                                      checked={printBlank}
                                      onChange={(e) => setPrintBlank(e.target.checked)}
                                      className="accent-amber-500 w-3.5 h-3.5"
                                    />
                                    <span>수기용 빈 칸으로 출력</span>
                                  </label>
                                </div>
                              </div>

                              <div className="text-[11px] text-gray-400 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
                                <span>※ 회차 칸을 클릭할 때마다 상태가 변경·저장됩니다:</span>
                                <span className="text-emerald-300 font-medium">○ 출석</span>
                                <span className="text-amber-300 font-medium">△ 지각</span>
                                <span className="text-rose-300 font-medium">× 결석</span>
                                <span className="text-sky-300 font-medium">보 보강</span>
                                <span className="text-gray-500">→ 빈칸</span>
                              </div>

                              <div className="bg-[#161922] border border-gray-800 rounded-xl overflow-hidden">
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left border-collapse">
                                    <thead>
                                      <tr className="border-b border-gray-800 text-xs text-gray-400 bg-[#0f1117]/60">
                                        <th className="py-2.5 px-2.5 text-center font-medium w-10 whitespace-nowrap">
                                          No
                                        </th>
                                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                                          이름
                                        </th>
                                        {printShowSchool && (
                                          <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">
                                            학교·학년
                                          </th>
                                        )}
                                        {printShowPhone && (
                                          <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">
                                            학부모 연락처
                                          </th>
                                        )}
                                        <th className="py-2.5 px-2.5 text-center font-medium whitespace-nowrap">
                                          교재불출
                                        </th>
                                        {attendanceColumns.map((no) => {
                                          const sess = sessionByNo.get(no);
                                          const shortDate = sess?.session_date
                                            ? formatShortDate(sess.session_date)
                                            : '';
                                          return (
                                            <th
                                              key={no}
                                              className="py-2 px-1.5 text-center font-medium min-w-[46px] whitespace-nowrap"
                                              title={
                                                sess?.topic
                                                  ? `${no}회차 (${sess.session_date || ''}) ${sess.topic}`
                                                  : `${no}회차`
                                              }
                                            >
                                              <div>{no}회</div>
                                              {shortDate && (
                                                <div className="text-[10px] text-gray-500 font-normal">
                                                  {shortDate}
                                                </div>
                                              )}
                                            </th>
                                          );
                                        })}
                                        <th className="py-2.5 px-3 font-medium min-w-[120px] whitespace-nowrap">
                                          비고 (교재 등)
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-800/70 text-xs">
                                      {sortedAttendanceStudents.length === 0 ? (
                                        <tr>
                                          <td
                                            colSpan={
                                              4 +
                                              (printShowSchool ? 1 : 0) +
                                              (printShowPhone ? 1 : 0) +
                                              attendanceColumns.length
                                            }
                                            className="py-8 text-center text-gray-500"
                                          >
                                            등록된 수강생이 없습니다.
                                          </td>
                                        </tr>
                                      ) : (
                                        sortedAttendanceStudents.map((st, idx) => (
                                          <tr
                                            key={st.id}
                                            className="hover:bg-gray-800/30 transition"
                                          >
                                            <td className="py-2 px-2.5 text-center text-gray-500">
                                              {idx + 1}
                                            </td>
                                            <td className="py-2 px-3 font-semibold text-white whitespace-nowrap">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setSelectedStudent(st);
                                                  setSelectedStudentClass(cls);
                                                }}
                                                className="hover:text-blue-400 underline-offset-4 hover:underline cursor-pointer"
                                              >
                                                {st.name}
                                              </button>
                                            </td>
                                            {printShowSchool && (
                                              <td className="py-2 px-2.5 text-gray-300 whitespace-nowrap">
                                                {st.school || '-'} · {st.grade || '-'}
                                              </td>
                                            )}
                                            {printShowPhone && (
                                              <td className="py-2 px-2.5 text-gray-300 whitespace-nowrap">
                                                {st.parent_phone || '-'}
                                              </td>
                                            )}
                                            <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleToggleTextbook(
                                                    cls.id,
                                                    st.id,
                                                    Boolean(st.textbook_issued)
                                                  )
                                                }
                                                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                                                  st.textbook_issued
                                                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                                                    : 'bg-[#0f1117] border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'
                                                }`}
                                              >
                                                {st.textbook_issued ? '불출완료' : '미불출'}
                                              </button>
                                            </td>
                                            {attendanceColumns.map((no) => {
                                              const status = attendanceMap[st.id]?.[no];
                                              const meta = status ? ATTENDANCE_META[status] : null;
                                              return (
                                                <td key={no} className="py-1.5 px-1 text-center">
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleCycleAttendance(cls.id, st.id, no)
                                                    }
                                                    className={`w-8 h-7 rounded-md border text-xs font-bold transition cursor-pointer ${
                                                      meta
                                                        ? meta.badgeClass
                                                        : 'bg-[#0f1117] border-gray-800 text-gray-600 hover:border-gray-600'
                                                    }`}
                                                    title={
                                                      meta
                                                        ? `${no}회차: ${meta.label} (클릭하여 변경)`
                                                        : `${no}회차: 미체크 (클릭하여 체크)`
                                                    }
                                                  >
                                                    {meta ? meta.symbol : '·'}
                                                  </button>
                                                </td>
                                              );
                                            })}
                                            <td className="py-1.5 px-2.5">
                                              <input
                                                key={`${cls.id}-${st.id}-${st.textbook_memo || ''}`}
                                                type="text"
                                                defaultValue={st.textbook_memo || ''}
                                                onBlur={(e) =>
                                                  handleUpdateTextbookMemo(
                                                    cls.id,
                                                    st.id,
                                                    e.target.value
                                                  )
                                                }
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.currentTarget.blur();
                                                  }
                                                }}
                                                placeholder="메모"
                                                className="w-full min-w-[96px] bg-[#0f1117] border border-gray-800 focus:border-blue-500 rounded px-2 py-1 text-[11px] text-gray-200 placeholder:text-gray-600 focus:outline-none"
                                              />
                                            </td>
                                          </tr>
                                        ))
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* 반 미배정 학생 카드 (클래스 관리 화면에서만 표시) */}
          {!isCompletedView && unassignedStudents.length > 0 && (
            <div
              className={`bg-[#161922] border rounded-xl overflow-hidden transition ${
                expandedClassId === 'UNASSIGNED'
                  ? 'border-amber-500/60'
                  : 'border-amber-500/30'
              }`}
            >
              <div
                onClick={() => handleToggleClass('UNASSIGNED')}
                className="p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer hover:bg-gray-800/30 transition"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm sm:text-base font-bold text-amber-200">
                    반 미배정 학생
                  </span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-medium">
                    {unassignedStudents.length}명
                  </span>
                  <span className="text-xs text-gray-400">
                    아직 반에 배정되지 않은 학생입니다. 클릭 후 전반 버튼으로 반에 배정하세요.
                  </span>
                </div>
                {expandedClassId === 'UNASSIGNED' ? (
                  <ChevronUp size={18} className="text-amber-400 shrink-0" />
                ) : (
                  <ChevronDown size={18} className="text-gray-400 shrink-0" />
                )}
              </div>
              {expandedClassId === 'UNASSIGNED' && (
                <div className="border-t border-gray-800 bg-[#0f1117]/70 p-3 sm:p-5">
                  {renderStudentTable(unassignedStudents)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 종강 / 진행 재개 스위치 전환 알림 토스트 (되돌리기 및 메뉴 이동) */}
      {statusToast && (
        <div className="fixed bottom-5 right-5 left-5 sm:left-auto z-40 max-w-md bg-[#1a1f2e] border border-gray-700 rounded-xl shadow-2xl p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="text-xs text-gray-200 leading-relaxed">
              <strong className="text-white">{statusToast.className}</strong> 반이{' '}
              {statusToast.nextStatus === '종강' ? (
                <>
                  <span className="text-amber-300 font-semibold">종강</span> 처리되어{' '}
                  <strong>종강 클래스</strong>로 이동했습니다.
                </>
              ) : (
                <>
                  <span className="text-emerald-300 font-semibold">진행중</span>으로 재개되어{' '}
                  <strong>클래스 관리</strong>로 이동했습니다.
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStatusToast(null)}
              className="text-gray-400 hover:text-white p-0.5 shrink-0"
              aria-label="알림 닫기"
            >
              <X size={14} />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleUndoStatus}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs font-medium text-gray-200 transition cursor-pointer"
            >
              <Undo2 size={12} /> 되돌리기
            </button>
            <Link
              href={statusToast.nextStatus === '종강' ? '/completed-classes' : '/'}
              onClick={() => setStatusToast(null)}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition"
            >
              {statusToast.nextStatus === '종강' ? '종강 클래스 보기' : '클래스 관리 보기'}
            </Link>
          </div>
        </div>
      )}

      {/* 클래스명 · 과목 · 학년 수정 모달 */}
      {editingClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => {
            if (!savingClassEdit) setEditingClass(null);
          }}
        >
          <form
            onSubmit={handleUpdateClass}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#161922] border border-gray-700 rounded-2xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Pencil size={18} className="text-blue-400" />
                  클래스 정보 수정
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  반명·과목·학년을 수정합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                disabled={savingClassEdit}
                className="text-gray-400 hover:text-white p-1 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">클래스명 *</label>
                <input
                  type="text"
                  autoFocus
                  value={editClassName}
                  onChange={(e) => setEditClassName(e.target.value)}
                  required
                  placeholder="예: 2027 겨울 예비고2 물리학_토5시"
                  className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-400 mb-1.5">과목 *</label>
                  <input
                    type="text"
                    value={editClassSubject}
                    onChange={(e) => setEditClassSubject(e.target.value)}
                    required
                    placeholder="예: 물리학"
                    className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1.5">학년</label>
                  <select
                    value={editClassGrade}
                    onChange={(e) => setEditClassGrade(e.target.value)}
                    className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    {!CLASS_GRADE_OPTIONS.includes(editClassGrade) && editClassGrade && (
                      <option value={editClassGrade}>{editClassGrade}</option>
                    )}
                    {CLASS_GRADE_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-gray-500 leading-relaxed">
                ※ 반명을 수정해도 기존 수강생·수업 회차·시험 성적·출석 기록과 학부모 성적표 링크는 그대로 유지됩니다.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                disabled={savingClassEdit}
                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-300 text-xs font-medium rounded-lg transition"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={savingClassEdit}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition cursor-pointer"
              >
                {savingClassEdit ? '저장 중...' : '저장'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 개별 / 다중 학생 전반 모달 */}
      {transferTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setTransferTarget(null)}
        >
          <form
            onSubmit={handleConfirmTransfer}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#161922] border border-gray-700 rounded-2xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <ArrowRightLeft size={18} className="text-blue-400" />
                  {transferTarget.students.length === 1
                    ? `${transferTarget.students[0].name} 학생 반 이동 (전반)`
                    : `선택한 ${transferTarget.students.length}명 일괄 전반`}
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  {transferTarget.students.length === 1
                    ? `${transferTarget.students[0].school || '학교 미입력'} · ${transferTarget.students[0].grade || ''}`
                    : transferTarget.students.map((s) => s.name).join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="text-gray-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              {transferTarget.fromClass && (
                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5 text-xs">
                  <div className="text-gray-400 mb-1">현재 소속 반</div>
                  <div className="font-semibold text-white">{transferTarget.fromClass.name}</div>
                </div>
              )}

              <div>
                <label className="block text-xs text-gray-400 mb-1.5">이동할 반 선택 *</label>
                {transferDestinationOptions.length === 0 ? (
                  <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                    이동할 수 있는 다른 클래스가 없습니다.
                    {isAdminRole && !showAllTeachers && (
                      <div className="mt-1 text-[11px] text-amber-300/90">
                        다른 강사 반으로 이동하려면 상단의 <strong>내 반만 보기</strong> 버튼을 눌러 전체 보기로 전환해 주세요.
                      </div>
                    )}
                  </div>
                ) : (
                  <select
                    value={transferToClassId}
                    onChange={(e) => setTransferToClassId(e.target.value)}
                    required
                    className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    {transferActiveOptions.length > 0 && (
                      <optgroup label="진행중인 클래스">
                        {transferActiveOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {formatTransferClassLabel(c)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {transferCompletedOptions.length > 0 && (
                      <optgroup label="종강된 클래스">
                        {transferCompletedOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            [종강] {formatTransferClassLabel(c)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                )}
              </div>

              {transferTarget.fromClass && (
                <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={transferRemoveFromCurrent}
                    onChange={(e) => setTransferRemoveFromCurrent(e.target.checked)}
                    className="accent-blue-500 w-4 h-4 rounded"
                  />
                  <span>
                    기존 반({transferTarget.fromClass.name})에서 제외하고 이동 (해제 시 복수 수강)
                  </span>
                </label>
              )}

              <p className="text-[11px] text-gray-500">
                ※ 기존 시험 성적 기록과 학부모 성적표 링크는 그대로 유지됩니다.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-medium rounded-lg transition"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={transferring || transferDestinationOptions.length === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
              >
                {transferring ? '전반 처리 중...' : '전반 확정'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 학생 상세 정보 모달 */}
      {selectedStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            setSelectedStudent(null);
            setSelectedStudentClass(null);
          }}
        >
          <div
            className="w-full max-w-md bg-[#161922] border border-gray-700 rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-white">{selectedStudent.name}</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {selectedStudent.school} · {selectedStudent.grade}
                  {selectedStudentClass ? ` · ${selectedStudentClass.name}` : ''}
                </p>
              </div>
              <button
                onClick={() => {
                  setSelectedStudent(null);
                  setSelectedStudentClass(null);
                }}
                className="text-gray-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 bg-[#0f1117] border border-gray-800 rounded-xl p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-400">학생 연락처</span>
                <span className="text-gray-200">{selectedStudent.student_phone || '미등록'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">학부모 연락처</span>
                <span className="text-gray-200">{selectedStudent.parent_phone || '미등록'}</span>
              </div>
              <div className="pt-2 border-t border-gray-800">
                <div className="text-xs text-gray-400 mb-1">메모</div>
                <div className="text-gray-200 whitespace-pre-wrap text-xs">
                  {selectedStudent.memo || '등록된 메모가 없습니다.'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={(() => {
                  const isTargetCompleted = selectedStudentClass
                    ? selectedStudentClass.status === '종강'
                    : isCompletedView;
                  const params = new URLSearchParams();
                  params.set('status', isTargetCompleted ? 'completed' : 'active');
                  if (selectedStudentClass?.id) {
                    params.set('classId', selectedStudentClass.id);
                  }
                  return `/report/student/${selectedStudent.id}?${params.toString()}`;
                })()}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex-1 min-w-[130px] text-center text-white text-sm font-medium py-2.5 rounded-lg transition ${
                  (selectedStudentClass ? selectedStudentClass.status === '종강' : isCompletedView)
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {(selectedStudentClass ? selectedStudentClass.status === '종강' : isCompletedView)
                  ? '종강 성적표 보기'
                  : '누적 성적표 보기'}
              </a>
              <button
                type="button"
                onClick={handleExportStudentGrades}
                disabled={exportingStudentGrades}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-sm font-medium rounded-lg transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                title={
                  selectedStudentClass
                    ? `${selectedStudentClass.name} 기준 성적표 엑셀 다운로드`
                    : '전체 응시 시험 기준 성적표 엑셀 다운로드'
                }
              >
                <FileSpreadsheet size={15} />
                {exportingStudentGrades ? '생성 중...' : '성적 엑셀'}
              </button>
              <button
                onClick={() => {
                  setSelectedStudent(null);
                  setSelectedStudentClass(null);
                }}
                className="px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg transition"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}