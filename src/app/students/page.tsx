'use client';

import { useAuth } from '@/components/AuthProvider';
import { useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import * as XLSX from 'xlsx';
import {
    Plus,
    Trash2,
    Pencil,
    Check,
    Upload,
    Download,
    Search,
    X,
    Award,
    BookOpen,
    TrendingUp,
    Phone,
    FileCheck2,
    Link2,
    MessageSquare,
    ArrowRightLeft,
    ChevronDown,
    ChevronUp,
    Users,
} from 'lucide-react';

interface Student {
    id: string;
    name: string;
    school: string;
    grade: string;
    parent_phone: string;
    student_phone: string;
    is_active: boolean;
    created_at?: string;
    teacher_id?: string | null;
    academy_id?: string | null;
}

interface EnrolledClass {
    id: string;
    name: string;
    subject: string;
    grade: string;
}

interface StudentExamResult {
    id: string;
    score: number;
    wrong_numbers: number[] | null;
    created_at: string;
    exams: {
        id: string;
        title: string;
    } | null;
}

interface ClassOption {
    id: string;
    name: string;
    subject?: string;
    grade?: string;
    status?: string;
    teacher_id?: string | null;
    academy_id?: string | null;
}

const GRADE_ORDER = ['중1', '중2', '중3', '고1', '고2', '고3', '졸업'];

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

function toStoredGrade(displayGrade: string, createdAt?: string): string {
    const normalized = displayGrade.replace(/\s+/g, '');
    const idx = GRADE_ORDER.indexOf(normalized);
    if (idx === -1 || !createdAt) return displayGrade;

    const baseYear = new Date(createdAt).getFullYear();
    const currentYear = new Date().getFullYear();
    const diff = currentYear - baseYear;
    if (diff <= 0) return GRADE_ORDER[idx];

    const baseIdx = Math.max(0, idx - diff);
    return GRADE_ORDER[baseIdx];
}

function getTodayStamp(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}${mm}${dd}`;
}

function sanitizeFileName(name: string): string {
    return (name || '명단')
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
}

function makeUniqueSheetName(raw: string, usedNamesLower: Set<string>): string {
    const cleaned =
        (raw || '시트')
            .replace(/[:\\/?*\[\]]/g, '_')
            .replace(/^'+|'+$/g, '')
            .replace(/\s+/g, ' ')
            .trim() || '시트';
    let candidate = cleaned.slice(0, 31);
    let seq = 2;
    while (usedNamesLower.has(candidate.toLowerCase())) {
        const suffix = `_${seq}`;
        candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
        seq += 1;
    }
    usedNamesLower.add(candidate.toLowerCase());
    return candidate;
}

function buildStudentSheet(
    list: Student[],
    getClassNamesLabel: (studentId: string) => string
): XLSX.WorkSheet {
    const sorted = [...list].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'ko')
    );
    const headers = ['이름', '학교', '학년', '학부모 전화번호', '학생 전화번호', '소속 반'];
    const rows = sorted.map((st) => ({
        이름: st.name || '',
        학교: st.school || '',
        학년: st.grade || '',
        '학부모 전화번호': st.parent_phone || '',
        '학생 전화번호': st.student_phone || '',
        '소속 반': getClassNamesLabel(st.id),
    }));

    const ws = XLSX.utils.json_to_sheet(rows, { header: headers });

    // 전화번호 컬럼(D, E)은 앞자리 0 손실 방지를 위해 텍스트 서식(@) 적용
    const ref = ws['!ref'] || 'A1:F1';
    const range = XLSX.utils.decode_range(ref);
    for (let R = 1; R <= range.e.r; R++) {
        [3, 4].forEach((C) => {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            const cell = ws[addr] as XLSX.CellObject | undefined;
            if (cell) {
                cell.t = 's';
                cell.v = String(cell.v ?? '');
                cell.z = '@';
            }
        });
    }

    const maxClassCol = rows.reduce((max, r) => Math.max(max, r['소속 반'].length * 1.6), 18);
    ws['!cols'] = [
        { wch: 12 },
        { wch: 16 },
        { wch: 10 },
        { wch: 18 },
        { wch: 18 },
        { wch: Math.min(Math.max(Math.ceil(maxClassCol), 20), 60) },
    ];
    ws['!autofilter'] = { ref };

    return ws;
}

export default function StudentsPage() {
    const { profile } = useAuth();
    const [students, setStudents] = useState<Student[]>([]);
    const [teacherMap, setTeacherMap] = useState<Record<string, string>>({});
    const [search, setSearch] = useState('');
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [form, setForm] = useState({
        name: '',
        school: '',
        grade: '고1',
        parent_phone: '',
        student_phone: '',
    });

    // 펼쳐진 반 카드 ID ('ALL' | 'UNASSIGNED' | class_id | null)
    const [expandedSection, setExpandedSection] = useState<string | null>(null);

    // 학생 정보 인라인 수정 상태
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editForm, setEditForm] = useState({
        name: '',
        school: '',
        grade: '고1',
        parent_phone: '',
        student_phone: '',
    });
    const fileInputRef = useRef<HTMLInputElement>(null);

    // 선택된 학생 상세 모달 상태
    const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [enrolledClasses, setEnrolledClasses] = useState<EnrolledClass[]>([]);
    const [examResults, setExamResults] = useState<StudentExamResult[]>([]);

    // 개별 / 다중 전반 모달 상태
    const [transferTargets, setTransferTargets] = useState<Student[]>([]);
    const [transferFromClassId, setTransferFromClassId] = useState<string>('');
    const [transferToClassId, setTransferToClassId] = useState<string>('');
    const [transferring, setTransferring] = useState(false);

    const [showAllTeachers, setShowAllTeachers] = useState(false);
    const [classList, setClassList] = useState<ClassOption[]>([]);
    const [classLinks, setClassLinks] = useState<{ class_id: string; student_id: string }[]>([]);
    const [uploadClassId, setUploadClassId] = useState<string>('');

    const isAdminRole = profile?.role === 'admin' || profile?.role === 'academy_admin';

    const fetchStudents = async () => {
        if (!profile?.id) return;

        let classQuery = supabase
            .from('classes')
            .select('id, name, subject, grade, status, teacher_id, academy_id')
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
            classQuery = classQuery.or(
                `academy_id.eq.${profile.academy_id},teacher_id.in.(${memberIds.join(',')})`
            );
        } else {
            classQuery = classQuery.eq('teacher_id', profile.id);
        }

        setTeacherMap(nextTeacherMap);

        const [classRes, linkRes] = await Promise.all([
            classQuery,
            supabase.from('class_students').select('class_id, student_id'),
        ]);

        const loadedClasses = (classRes.data || []) as ClassOption[];
        const loadedLinks = (linkRes.data || []) as { class_id: string; student_id: string }[];

        setClassList(loadedClasses);
        setClassLinks(loadedLinks);

        // 타 강사 학생 명단은 조회하지 않고 본인 담당 학생만 조회 (관리자 전체 보기 모드 제외)
        let studentQuery = supabase.from('students').select('*').order('name', { ascending: true });

        if (profile.role === 'admin' && showAllTeachers) {
            // 최고 관리자 전체 보기
        } else if (profile.role === 'academy_admin' && profile.academy_id && showAllTeachers) {
            const memberIds = Object.keys(nextTeacherMap);
            studentQuery = studentQuery.or(
                `academy_id.eq.${profile.academy_id},teacher_id.in.(${memberIds.join(',')})`
            );
        } else {
            const myClassIds = new Set(
                loadedClasses.filter((c) => c.teacher_id === profile.id).map((c) => c.id)
            );
            const myEnrolledIds = Array.from(
                new Set(
                    loadedLinks
                        .filter((l) => myClassIds.has(l.class_id))
                        .map((l) => l.student_id)
                )
            );
            if (myEnrolledIds.length > 0) {
                studentQuery = studentQuery.or(
                    `teacher_id.eq.${profile.id},id.in.(${myEnrolledIds.join(',')})`
                );
            } else {
                studentQuery = studentQuery.eq('teacher_id', profile.id);
            }
        }

        const studentRes = await studentQuery;
        if (!studentRes.error && studentRes.data) {
            const promotedStudents = (studentRes.data as Student[]).map((s) => ({
                ...s,
                grade: getCurrentGrade(s.grade, s.created_at),
            }));
            setStudents(promotedStudents);
        }
    };

    useEffect(() => {
        if (profile) fetchStudents();
    }, [profile, showAllTeachers]);

    // 반 카드 펼치기 / 접기
    const handleToggleSection = (sectionKey: string) => {
        setSelectedIds([]);
        setEditingId(null);
        setExpandedSection((prev) => (prev === sectionKey ? null : sectionKey));
    };

    // 학생 클릭 시 수강 클래스 + 시험 성적 불러오기
    const handleSelectStudent = async (student: Student) => {
        setSelectedStudent(student);
        setDetailLoading(true);

        const [classRes, examRes] = await Promise.all([
            supabase
                .from('class_students')
                .select('classes(id, name, subject, grade)')
                .eq('student_id', student.id),
            supabase
                .from('exam_results')
                .select('id, score, wrong_numbers, created_at, exams(id, title)')
                .eq('student_id', student.id)
                .order('created_at', { ascending: true }),
        ]);

        if (classRes.data) {
            const allowedClassIds = new Set(classList.map((c) => c.id));
            const list = classRes.data
                .map((row: any) => row.classes)
                .filter((cls: EnrolledClass | null) => cls && (profile?.role === 'admin' || allowedClassIds.has(cls.id))) as EnrolledClass[];
            setEnrolledClasses(list);
        } else {
            setEnrolledClasses([]);
        }

        if (examRes.data) {
            setExamResults(examRes.data as unknown as StudentExamResult[]);
        } else {
            setExamResults([]);
        }

        setDetailLoading(false);
    };

    // 전반 모달 열기 (1명 또는 체크박스 다중 선택 — 타 강사 학생 없이 반 목록만 표시)
    const openTransferModal = (targets: Student[], explicitFromClassId?: string) => {
        if (targets.length === 0) return;

        let defaultFromClassId = explicitFromClassId || '';
        if (!defaultFromClassId) {
            if (targets.length === 1) {
                const stuClassIds = new Set(
                    classLinks.filter((l) => l.student_id === targets[0].id).map((l) => l.class_id)
                );
                const matchedClasses = classList.filter(
                    (c) => stuClassIds.has(c.id) && (showAllTeachers || c.teacher_id === profile?.id)
                );
                if (matchedClasses.length > 0) {
                    defaultFromClassId =
                        matchedClasses.find((c) => c.status !== '종강')?.id || matchedClasses[0].id;
                }
            } else if (
                expandedSection &&
                expandedSection !== 'ALL' &&
                expandedSection !== 'UNASSIGNED'
            ) {
                defaultFromClassId = expandedSection;
            }
        }

        const candidateTargets = classList.filter((c) => c.id !== defaultFromClassId);
        const defaultToClassId =
            candidateTargets.find((c) => c.status !== '종강')?.id ||
            candidateTargets[0]?.id ||
            '';

        setTransferTargets(targets);
        setTransferFromClassId(defaultFromClassId);
        setTransferToClassId(defaultToClassId);
    };

    // 전반 실행
    const handleConfirmTransfer = async (e: React.FormEvent) => {
        e.preventDefault();
        if (transferTargets.length === 0 || !transferToClassId) {
            alert('이동할 반을 선택해 주세요.');
            return;
        }
        if (transferFromClassId && transferFromClassId === transferToClassId) {
            alert('기존 반과 다른 이동할 반을 선택해 주세요.');
            return;
        }

        setTransferring(true);
        try {
            const targetIdSet = new Set(transferTargets.map((s) => s.id));
            const alreadyInDest = new Set(
                classLinks
                    .filter((l) => l.class_id === transferToClassId && targetIdSet.has(l.student_id))
                    .map((l) => l.student_id)
            );

            // 1. 이동할 반에 미등록된 학생만 일괄 추가
            const toInsert = transferTargets
                .filter((s) => !alreadyInDest.has(s.id))
                .map((s) => ({
                    class_id: transferToClassId,
                    student_id: s.id,
                }));

            if (toInsert.length > 0) {
                const { error: insertErr } = await supabase
                    .from('class_students')
                    .insert(toInsert);
                if (insertErr) {
                    alert('전반 등록 실패: ' + insertErr.message);
                    return;
                }
            }

            const destClass = classList.find((c) => c.id === transferToClassId);

            // 2. 기존 반이 지정된 경우 기존 반에서 제외
            if (transferFromClassId) {
                const { error: deleteErr } = await supabase
                    .from('class_students')
                    .delete()
                    .eq('class_id', transferFromClassId)
                    .in(
                        'student_id',
                        transferTargets.map((s) => s.id)
                    );

                if (deleteErr) {
                    alert('새 반 등록은 완료되었으나 기존 반 제외 중 오류가 발생했습니다: ' + deleteErr.message);
                }

                // 타 강사 반으로 완전 이동 시 담당 강사 소유권도 함께 이관
                if (destClass?.teacher_id && destClass.teacher_id !== profile?.id) {
                    await supabase
                        .from('students')
                        .update({ teacher_id: destClass.teacher_id })
                        .in(
                            'id',
                            transferTargets.map((s) => s.id)
                        );
                }
            }

            const label =
                transferTargets.length === 1
                    ? `${transferTargets[0].name} 학생`
                    : `${transferTargets.length}명의 학생`;

            alert(`${label}이 [${destClass?.name || '선택한 반'}](으)로 전반되었습니다.`);

            const movedToOtherTeacher =
                Boolean(transferFromClassId) &&
                Boolean(destClass?.teacher_id) &&
                destClass?.teacher_id !== profile?.id &&
                !showAllTeachers;

            const reopenedStudent =
                !movedToOtherTeacher &&
                selectedStudent &&
                transferTargets.some((s) => s.id === selectedStudent.id)
                    ? selectedStudent
                    : null;

            if (movedToOtherTeacher) {
                setSelectedStudent(null);
            }

            setTransferTargets([]);
            setSelectedIds([]);
            await fetchStudents();
            if (reopenedStudent) {
                await handleSelectStudent(reopenedStudent);
            }
        } finally {
            setTransferring(false);
        }
    };

    // 학생 수정 시작
    const handleStartEdit = (e: React.MouseEvent, st: Student) => {
        e.stopPropagation();
        setEditingId(st.id);
        setEditForm({
            name: st.name || '',
            school: st.school || '',
            grade: st.grade.replace(/\s+/g, '') || '고1',
            parent_phone: st.parent_phone || '',
            student_phone: st.student_phone || '',
        });
    };

    // 학생 수정 취소
    const handleCancelEdit = (e: React.MouseEvent) => {
        e.stopPropagation();
        setEditingId(null);
    };

    // 학생 수정 저장 (다음 연도 자동 승급 기준 유지)
    const handleSaveEdit = async (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        if (!editForm.name.trim()) return alert('이름을 입력해 주세요.');

        const targetStudent = students.find((s) => s.id === id);
        const gradeToSave = toStoredGrade(editForm.grade, targetStudent?.created_at);

        const { error } = await supabase
            .from('students')
            .update({
                name: editForm.name.trim(),
                school: editForm.school.trim(),
                grade: gradeToSave,
                parent_phone: editForm.parent_phone.trim(),
                student_phone: editForm.student_phone.trim(),
            })
            .eq('id', id);

        if (error) {
            alert('수정 실패: ' + error.message);
        } else {
            setEditingId(null);
            fetchStudents();
        }
    };

    const handleAddStudent = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.name.trim()) return alert('이름을 입력해 주세요.');

        const { data: insertedStudent, error } = await supabase
            .from('students')
            .insert([
                {
                    name: form.name.trim(),
                    school: form.school.trim(),
                    grade: form.grade,
                    parent_phone: form.parent_phone.trim(),
                    student_phone: form.student_phone.trim(),
                    is_active: true,
                    teacher_id: profile?.id,
                    academy_id: profile?.academy_id || null,
                },
            ])
            .select('id')
            .single();

        if (error) {
            alert('추가 실패: ' + error.message);
            return;
        }

        // 현재 특정 반 카드가 펼쳐져 있으면 해당 반에도 자동 등록
        if (
            insertedStudent?.id &&
            expandedSection &&
            expandedSection !== 'ALL' &&
            expandedSection !== 'UNASSIGNED'
        ) {
            await supabase.from('class_students').insert([
                {
                    class_id: expandedSection,
                    student_id: insertedStudent.id,
                },
            ]);
        }

        setForm({ name: '', school: '', grade: '고1', parent_phone: '', student_phone: '' });
        fetchStudents();
    };

    const handleDeleteStudent = async (e: React.MouseEvent, id: string, name: string) => {
        e.stopPropagation();
        if (!confirm(`'${name}' 학생을 삭제할까요?`)) return;
        const { error } = await supabase.from('students').delete().eq('id', id);
        if (!error) {
            if (selectedStudent?.id === id) setSelectedStudent(null);
            setSelectedIds((prev) => prev.filter((item) => item !== id));
            fetchStudents();
        }
    };

    // 선택한 학생 일괄 삭제
    const handleBulkDelete = async () => {
        if (selectedIds.length === 0) return;
        if (
            !confirm(
                `선택한 ${selectedIds.length}명의 학생을 삭제할까요?\n(삭제된 학생 정보는 복구할 수 없습니다.)`
            )
        ) {
            return;
        }

        const { error } = await supabase.from('students').delete().in('id', selectedIds);
        if (error) {
            alert('일괄 삭제 실패: ' + error.message);
            return;
        }

        if (selectedStudent && selectedIds.includes(selectedStudent.id)) {
            setSelectedStudent(null);
        }
        setSelectedIds([]);
        fetchStudents();
    };

    // 엑셀 업로드
    const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data);
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet);

        const payload = rows
            .map((r) => ({
                name: String(r['이름'] || r['name'] || '').trim(),
                school: String(r['학교'] || r['school'] || '').trim(),
                grade: String(r['학년'] || r['grade'] || '고1').replace(/\s+/g, '').trim(),
                parent_phone: String(r['학부모 전화번호'] || r['학부모연락처'] || r['parent_phone'] || '').trim(),
                student_phone: String(r['학생 전화번호'] || r['학생연락처'] || r['student_phone'] || '').trim(),
                is_active: true,
                teacher_id: profile?.id,
                academy_id: profile?.academy_id || null,
            }))
            .filter((r) => r.name);

        if (payload.length === 0) {
            alert('엑셀에서 유효한 학생 데이터를 찾지 못했습니다. (열 이름: 이름, 학교, 학년 등)');
            e.target.value = '';
            return;
        }

        const toInsert: typeof payload = [];
        const matchedStudentIds: string[] = [];

        payload.forEach((row) => {
            const existing = students.find(
                (s) =>
                    s.name === row.name &&
                    ((row.parent_phone && s.parent_phone === row.parent_phone) ||
                        (row.student_phone && s.student_phone === row.student_phone) ||
                        (!row.parent_phone && !row.student_phone))
            );
            if (existing) {
                matchedStudentIds.push(existing.id);
            } else {
                toInsert.push(row);
            }
        });

        let insertedIds: string[] = [];
        if (toInsert.length > 0) {
            const { data: insertedData, error } = await supabase
                .from('students')
                .insert(toInsert)
                .select('id');

            if (error) {
                alert('업로드 실패: ' + error.message);
                e.target.value = '';
                return;
            }
            insertedIds = (insertedData || []).map((item: { id: string }) => item.id);
        }

        const targetStudentIds = Array.from(new Set([...matchedStudentIds, ...insertedIds]));

        if (uploadClassId && targetStudentIds.length > 0) {
            const alreadyEnrolled = new Set(
                classLinks.filter((l) => l.class_id === uploadClassId).map((l) => l.student_id)
            );
            const newEnrollments = targetStudentIds
                .filter((sid) => !alreadyEnrolled.has(sid))
                .map((sid) => ({
                    class_id: uploadClassId,
                    student_id: sid,
                }));

            if (newEnrollments.length > 0) {
                const { error: enrollError } = await supabase
                    .from('class_students')
                    .insert(newEnrollments);

                if (enrollError) {
                    alert(`학생 등록은 되었으나 반 배정 중 오류가 발생했습니다: ${enrollError.message}`);
                    fetchStudents();
                    e.target.value = '';
                    return;
                }
            }

            const targetClass = classList.find((c) => c.id === uploadClassId);
            alert(
                `신규 ${insertedIds.length}명 등록 / 총 ${targetStudentIds.length}명이 [${targetClass?.name || '선택한 반'}]에 배정되었습니다.`
            );
        } else {
            alert(`${insertedIds.length}명의 학생이 등록되었습니다.`);
        }

        fetchStudents();
        e.target.value = '';
    };

    const visibleClasses = showAllTeachers
        ? classList
        : classList.filter((c) => c.teacher_id === profile?.id);

    const visibleClassIds = new Set(visibleClasses.map((c) => c.id));
    const visibleClassMap = new Map<string, ClassOption>();
    visibleClasses.forEach((c) => visibleClassMap.set(c.id, c));

    const classToStudentIds = new Map<string, Set<string>>();
    const studentToClasses = new Map<string, ClassOption[]>();
    const visibleClassStudentIds = new Set<string>();
    const allEnrolledStudentIds = new Set<string>();

    classLinks.forEach((l) => {
        allEnrolledStudentIds.add(l.student_id);
        if (!visibleClassIds.has(l.class_id)) return;

        visibleClassStudentIds.add(l.student_id);

        if (!classToStudentIds.has(l.class_id)) {
            classToStudentIds.set(l.class_id, new Set<string>());
        }
        classToStudentIds.get(l.class_id)!.add(l.student_id);

        const clsObj = visibleClassMap.get(l.class_id);
        if (clsObj) {
            const existing = studentToClasses.get(l.student_id) || [];
            if (!existing.some((c) => c.id === clsObj.id)) {
                existing.push(clsObj);
                studentToClasses.set(l.student_id, existing);
            }
        }
    });

    const getClassNamesLabel = (studentId: string): string => {
        const list = studentToClasses.get(studentId) || [];
        return list
            .map((c) => (c.status === '종강' ? `${c.name}(종강)` : c.name))
            .join(', ');
    };

    // 현재 범위에 속한 전체 학생 목록
    const scopedStudents = students.filter((s) => {
        if (showAllTeachers) return true;
        const isInMyClass = visibleClassStudentIds.has(s.id);
        const isMyUnassigned = s.teacher_id === profile?.id && !allEnrolledStudentIds.has(s.id);
        return isInMyClass || isMyUnassigned;
    });

    // 반 미배정 학생 목록
    const unassignedStudents = scopedStudents.filter((s) => !visibleClassStudentIds.has(s.id));

    // 검색어 일치 학생 목록
    const searchQuery = search.trim().toLowerCase();
    const searchMatchedStudents = searchQuery
        ? scopedStudents.filter(
              (s) =>
                  s.name?.toLowerCase().includes(searchQuery) ||
                  s.school?.toLowerCase().includes(searchQuery) ||
                  s.grade?.toLowerCase().includes(searchQuery) ||
                  s.parent_phone?.includes(searchQuery) ||
                  s.student_phone?.includes(searchQuery)
          )
        : [];

    const sortedVisibleClasses = [...visibleClasses].sort((a, b) => {
        const aDone = a.status === '종강' ? 1 : 0;
        const bDone = b.status === '종강' ? 1 : 0;
        return aDone - bDone;
    });

    // 샘플 양식 다운로드
    const handleExcelDownload = () => {
        const sampleData = [
            {
                이름: '홍길동',
                학교: '분당고',
                학년: '고1',
                '학부모 전화번호': '010-1234-5678',
                '학생 전화번호': '010-9876-5432',
            },
            {
                이름: '김철수',
                학교: '한솔고',
                학년: '중3',
                '학부모 전화번호': '010-2345-6789',
                '학생 전화번호': '',
            },
        ];
        const ws = XLSX.utils.json_to_sheet(sampleData);
        ws['!cols'] = [
            { wch: 12 },
            { wch: 15 },
            { wch: 10 },
            { wch: 18 },
            { wch: 18 },
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '학생등록양식');
        XLSX.writeFile(wb, 'ClassNote_학생등록_샘플양식.xlsx');
    };

    // 단일 목록 엑셀 다운로드 (반별 / 미배정 / 검색 결과 / 선택 명단)
    const handleExportSingleList = (list: Student[], label: string) => {
        if (list.length === 0) {
            alert('내보낼 학생 명단이 없습니다.');
            return;
        }
        const wb = XLSX.utils.book_new();
        const usedSheetNames = new Set<string>();
        const ws = buildStudentSheet(list, getClassNamesLabel);
        XLSX.utils.book_append_sheet(
            wb,
            ws,
            makeUniqueSheetName(label, usedSheetNames)
        );
        XLSX.writeFile(wb, `ClassNote_${sanitizeFileName(label)}_${getTodayStamp()}.xlsx`);
    };

    // 전체 명단 엑셀 다운로드 (전체명단 + 반별 시트 + 반 미배정 시트)
    const handleExportMultiSheet = (baseList: Student[]) => {
        if (baseList.length === 0) {
            alert('내보낼 학생 명단이 없습니다.');
            return;
        }

        const wb = XLSX.utils.book_new();
        const usedSheetNames = new Set<string>();

        // 1) 전체명단 시트
        const allSheet = buildStudentSheet(baseList, getClassNamesLabel);
        XLSX.utils.book_append_sheet(
            wb,
            allSheet,
            makeUniqueSheetName('전체명단', usedSheetNames)
        );

        // 2) 반별 시트 (학생이 1명 이상인 반)
        sortedVisibleClasses.forEach((cls) => {
            const memberIds = classToStudentIds.get(cls.id);
            if (!memberIds) return;
            const enrolled = baseList.filter((s) => memberIds.has(s.id));
            if (enrolled.length === 0) return;

            const rawSheetName = cls.status === '종강' ? `[종강]${cls.name}` : cls.name;
            const ws = buildStudentSheet(enrolled, getClassNamesLabel);
            XLSX.utils.book_append_sheet(
                wb,
                ws,
                makeUniqueSheetName(rawSheetName, usedSheetNames)
            );
        });

        // 3) 반 미배정 학생 시트 (있을 때만)
        const unassignedInBase = baseList.filter((s) => !visibleClassStudentIds.has(s.id));
        if (unassignedInBase.length > 0) {
            const ws = buildStudentSheet(unassignedInBase, getClassNamesLabel);
            XLSX.utils.book_append_sheet(
                wb,
                ws,
                makeUniqueSheetName('반 미배정', usedSheetNames)
            );
        }

        const scopeLabel = showAllTeachers
            ? `${profile?.role === 'academy_admin' ? `${profile?.academy_name || '우리학원'}_` : ''}전체학생명단`
            : '내반_학생명단';

        XLSX.writeFile(wb, `ClassNote_${sanitizeFileName(scopeLabel)}_${getTodayStamp()}.xlsx`);
    };

    // 상단 명단 엑셀 다운로드 버튼 동작
    const handleTopRosterExport = () => {
        if (uploadClassId) {
            const targetClass = visibleClasses.find((c) => c.id === uploadClassId);
            if (targetClass) {
                const memberIds = classToStudentIds.get(targetClass.id);
                const enrolled = scopedStudents.filter((s) => memberIds?.has(s.id));
                handleExportSingleList(enrolled, `${targetClass.name}_명단`);
                return;
            }
        }
        handleExportMultiSheet(scopedStudents);
    };

    const totalExams = examResults.length;
    const avgScore =
        totalExams > 0
            ? Math.round((examResults.reduce((sum, r) => sum + Number(r.score || 0), 0) / totalExams) * 10) / 10
            : 0;
    const maxScore =
        totalExams > 0 ? Math.max(...examResults.map((r) => Number(r.score || 0))) : 0;
    const latestScore =
        totalExams > 0 ? Number(examResults[examResults.length - 1].score || 0) : 0;

    const handleCopyReportLink = () => {
        if (!selectedStudent) return;
        const url = `${window.location.origin}/report/student/${selectedStudent.id}`;
        navigator.clipboard.writeText(url);
        alert('누적 성적표 링크가 복사되었습니다!\n' + url);
    };

    const handleCopyKakaoText = () => {
        if (!selectedStudent) return;
        const url = `${window.location.origin}/report/student/${selectedStudent.id}`;
        const latestExam = examResults.length > 0 ? examResults[examResults.length - 1] : null;
        const latestWrongs =
            latestExam && Array.isArray(latestExam.wrong_numbers) && latestExam.wrong_numbers.length > 0
                ? `${latestExam.wrong_numbers.join(', ')}번`
                : '없음 (만점)';

        const lines = [
            `[ClassNote 성적 안내]`,
            `학생명: ${selectedStudent.name} (${selectedStudent.school || ''} ${selectedStudent.grade || ''})`,
            ``,
            latestExam
                ? `■ 최근 시험: ${latestExam.exams?.title || '시험'} (${latestExam.score}점 / 오답: ${latestWrongs})`
                : `■ 최근 시험: 기록 없음`,
            `■ 누적 현황: 총 ${totalExams}회 응시 / 누적 평균 ${avgScore}점 (최고 ${maxScore}점)`,
            ``,
            `▶ 누적 및 회차별 상세 성적표 보기:`,
            url,
        ];

        navigator.clipboard.writeText(lines.join('\n'));
        alert('카톡 발송용 요약 문자가 복사되었습니다! 채팅창에 바로 붙여넣기(Ctrl+V) 하세요.');
    };

    const allStudentsLabel =
        profile?.role === 'academy_admin'
            ? `${profile?.academy_name || '우리 학원'} 전체 학생 보는 중`
            : '전체 학생 보는 중';

    const formatTransferClassLabel = (c: ClassOption) => {
        const isOtherTeacher = c.teacher_id && c.teacher_id !== profile?.id;
        const tName = isOtherTeacher ? teacherMap[c.teacher_id!] : '';
        const suffix = tName ? ` · 담당: ${tName}` : '';
        return `${c.name} (${c.subject || ''} · ${c.grade || ''}${suffix})`;
    };

    // 전반 모달용 반 목록 계산
    const myClassesOnly = classList.filter(
        (c) => showAllTeachers || c.teacher_id === profile?.id
    );
    const singleTargetEnrolledClasses =
        transferTargets.length === 1
            ? myClassesOnly.filter((c) =>
                  classLinks.some(
                      (l) => l.student_id === transferTargets[0].id && l.class_id === c.id
                  )
              )
            : [];

    const transferDestClasses = classList.filter((c) => c.id !== transferFromClassId);
    const transferActiveClasses = transferDestClasses.filter((c) => c.status !== '종강');
    const transferCompletedClasses = transferDestClasses.filter((c) => c.status === '종강');

    // 특정 학생 목록용 테이블 렌더러 (각 반 카드 내부 / 미배정 / 전체 공용)
    const renderStudentTable = (
        rawList: Student[],
        contextClassId?: string,
        exportLabel: string = '학생명단',
        useMultiSheetForAll: boolean = false
    ) => {
        const list = [...rawList].sort((a, b) =>
            (a.name || '').localeCompare(b.name || '', 'ko')
        );

        const allListSelected =
            list.length > 0 && list.every((s) => selectedIds.includes(s.id));

        const handleToggleAllInList = () => {
            if (allListSelected) {
                const listIdSet = new Set(list.map((s) => s.id));
                setSelectedIds((prev) => prev.filter((id) => !listIdSet.has(id)));
            } else {
                const merged = new Set([...selectedIds, ...list.map((s) => s.id)]);
                setSelectedIds(Array.from(merged));
            }
        };

        const selectedInThisList = list.filter((s) => selectedIds.includes(s.id));

        return (
            <div className="space-y-3">
                {/* 테이블 상단 선택/전반/엑셀 다운로드 컨트롤 바 */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-gray-400">
                            수강생 <strong className="text-white">{list.length}</strong>명
                        </span>
                        <button
                            type="button"
                            onClick={handleToggleAllInList}
                            disabled={list.length === 0}
                            className="px-2.5 py-1 rounded-lg text-xs border bg-[#161922] border-gray-700 hover:border-gray-500 disabled:opacity-40 text-gray-200 transition"
                        >
                            {allListSelected ? '전체 해제' : '전체 선택'}
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                useMultiSheetForAll
                                    ? handleExportMultiSheet(list)
                                    : handleExportSingleList(list, exportLabel)
                            }
                            disabled={list.length === 0}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border bg-emerald-600/20 border-emerald-500/40 hover:bg-emerald-600/30 disabled:opacity-40 text-emerald-300 font-medium transition cursor-pointer"
                            title="현재 목록을 엑셀 파일로 다운로드"
                        >
                            <Download size={12} />{' '}
                            {useMultiSheetForAll ? '전체 명단 엑셀 (시트 분리)' : '명단 엑셀'}
                        </button>
                    </div>

                    {selectedInThisList.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setSelectedIds([])}
                                className="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 transition"
                            >
                                선택 해제
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    handleExportSingleList(
                                        selectedInThisList,
                                        `${exportLabel}_선택${selectedInThisList.length}명`
                                    )
                                }
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer"
                            >
                                <Download size={13} /> 선택 {selectedInThisList.length}명 엑셀
                            </button>
                            <button
                                type="button"
                                onClick={() => openTransferModal(selectedInThisList, contextClassId)}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer"
                            >
                                <ArrowRightLeft size={13} /> 선택한 {selectedInThisList.length}명 일괄 전반
                            </button>
                            <button
                                type="button"
                                onClick={handleBulkDelete}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition cursor-pointer"
                            >
                                <Trash2 size={13} /> 일괄 삭제
                            </button>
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
                                        const isEditing = editingId === st.id;
                                        const isSelected = selectedIds.includes(st.id);

                                        return (
                                            <tr
                                                key={st.id}
                                                onClick={() => !isEditing && handleSelectStudent(st)}
                                                className={`border-b border-gray-800/60 transition ${
                                                    isEditing || isSelected
                                                        ? 'bg-blue-500/10'
                                                        : 'hover:bg-blue-500/10 cursor-pointer'
                                                }`}
                                            >
                                                <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() =>
                                                            setSelectedIds((prev) =>
                                                                prev.includes(st.id)
                                                                    ? prev.filter((item) => item !== st.id)
                                                                    : [...prev, st.id]
                                                            )
                                                        }
                                                        className="accent-blue-500 w-4 h-4 rounded cursor-pointer align-middle"
                                                    />
                                                </td>
                                                {isEditing ? (
                                                    <>
                                                        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editForm.name}
                                                                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                                                                className="w-full bg-[#0f1117] border border-blue-500 rounded px-2 py-1 text-sm text-white"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editForm.school}
                                                                onChange={(e) => setEditForm({ ...editForm, school: e.target.value })}
                                                                className="w-full bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-sm text-white"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <select
                                                                value={editForm.grade}
                                                                onChange={(e) => setEditForm({ ...editForm, grade: e.target.value })}
                                                                className="bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-sm text-white"
                                                            >
                                                                <option value="고1">고1</option>
                                                                <option value="고2">고2</option>
                                                                <option value="고3">고3</option>
                                                                <option value="중1">중1</option>
                                                                <option value="중2">중2</option>
                                                                <option value="중3">중3</option>
                                                                <option value="졸업">졸업</option>
                                                            </select>
                                                        </td>
                                                        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editForm.parent_phone}
                                                                onChange={(e) => setEditForm({ ...editForm, parent_phone: e.target.value })}
                                                                className="w-full bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-sm text-white"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editForm.student_phone}
                                                                onChange={(e) => setEditForm({ ...editForm, student_phone: e.target.value })}
                                                                className="w-full bg-[#0f1117] border border-gray-700 rounded px-2 py-1 text-sm text-white"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                                            <div className="inline-flex items-center gap-1.5">
                                                                <button
                                                                    onClick={(e) => handleSaveEdit(e, st.id)}
                                                                    className="p-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white transition"
                                                                    title="저장"
                                                                >
                                                                    <Check size={14} />
                                                                </button>
                                                                <button
                                                                    onClick={handleCancelEdit}
                                                                    className="p-1.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200 transition"
                                                                    title="취소"
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </>
                                                ) : (
                                                    <>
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
                                                                        openTransferModal([st], contextClassId);
                                                                    }}
                                                                    className="px-2 py-1 rounded bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs flex items-center gap-1 transition"
                                                                    title="다른 반으로 전반"
                                                                >
                                                                    <ArrowRightLeft size={12} /> 전반
                                                                </button>
                                                                <button
                                                                    onClick={(e) => handleStartEdit(e, st)}
                                                                    className="text-gray-400 hover:text-blue-400 p-1.5 transition"
                                                                    title="학생 정보 수정"
                                                                >
                                                                    <Pencil size={15} />
                                                                </button>
                                                                <button
                                                                    onClick={(e) => handleDeleteStudent(e, st.id, st.name)}
                                                                    className="text-gray-400 hover:text-rose-400 p-1.5 transition"
                                                                    title="학생 삭제"
                                                                >
                                                                    <Trash2 size={15} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </>
                                                )}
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

    const expandedClassObj =
        expandedSection && expandedSection !== 'ALL' && expandedSection !== 'UNASSIGNED'
            ? visibleClasses.find((c) => c.id === expandedSection) || null
            : null;

    return (
        <div className="space-y-5">
            {/* 상단 요약 + 엑셀 업로드 / 다운로드 */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm text-gray-600">
                        총 <span className="text-gray-900 font-bold">{scopedStudents.length}</span>명의 수강생 · 반 카드를 클릭하면 학생 목록이 펼쳐집니다.
                    </p>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                        연도별 자동 승급 적용
                    </span>

                    {isAdminRole && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowAllTeachers((prev) => !prev);
                                setExpandedSection(null);
                                setSelectedIds([]);
                                setUploadClassId('');
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                                showAllTeachers
                                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                    : 'bg-blue-50 border-blue-300 text-blue-700 hover:bg-blue-100'
                            }`}
                        >
                            {showAllTeachers ? allStudentsLabel : '내 반 학생만 보기'}
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {visibleClasses.length > 0 && (
                        <select
                            value={uploadClassId}
                            onChange={(e) => setUploadClassId(e.target.value)}
                            className="bg-[#161922] border border-gray-700 rounded-lg px-3 py-2 text-xs text-gray-200"
                        >
                            <option value="">반 선택 (미선택 시 전체 / 명단만 등록)</option>
                            {visibleClasses.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    )}

                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleExcelUpload}
                        className="hidden"
                    />
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex items-center gap-1.5 px-3.5 py-2 border rounded-lg text-xs transition cursor-pointer ${
                            uploadClassId
                                ? 'bg-blue-600/20 border-blue-500/50 text-blue-700 font-semibold hover:bg-blue-600/30'
                                : 'bg-[#161922] border-gray-700 hover:border-gray-500 text-gray-200'
                        }`}
                    >
                        <Upload size={14} /> {uploadClassId ? '선택 반에 엑셀 업로드' : '엑셀 업로드'}
                    </button>
                    <button
                        type="button"
                        onClick={handleTopRosterExport}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-600 border border-emerald-600 rounded-lg text-xs font-medium text-white transition cursor-pointer"
                    >
                        <Download size={14} />{' '}
                        {uploadClassId ? '선택 반 명단 다운로드' : '명단 엑셀 다운로드'}
                    </button>
                    <button
                        onClick={handleExcelDownload}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-[#161922] border border-gray-700 hover:border-gray-500 rounded-lg text-xs text-gray-200 transition cursor-pointer"
                    >
                        <Download size={14} /> 샘플 양식 다운로드
                    </button>
                </div>
            </div>

            {/* 학생 추가 폼 */}
            <form
                onSubmit={handleAddStudent}
                className="bg-[#161922] border border-gray-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
            >
                <input
                    type="text"
                    placeholder="이름 *"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <input
                    type="text"
                    placeholder="학교 (예: 분당고)"
                    value={form.school}
                    onChange={(e) => setForm({ ...form, school: e.target.value })}
                    className="bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <select
                    value={form.grade}
                    onChange={(e) => setForm({ ...form, grade: e.target.value })}
                    className="bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                    <option value="고1">고1</option>
                    <option value="고2">고2</option>
                    <option value="고3">고3</option>
                    <option value="중1">중1</option>
                    <option value="중2">중2</option>
                    <option value="중3">중3</option>
                </select>
                <input
                    type="text"
                    placeholder="학부모 전화번호"
                    value={form.parent_phone}
                    onChange={(e) => setForm({ ...form, parent_phone: e.target.value })}
                    className="bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <input
                    type="text"
                    placeholder="학생 전화번호"
                    value={form.student_phone}
                    onChange={(e) => setForm({ ...form, student_phone: e.target.value })}
                    className="bg-[#0f1117] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <button
                    type="submit"
                    className="flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg py-2 transition"
                >
                    <Plus size={16} />
                    {expandedClassObj ? `${expandedClassObj.name.slice(0, 8)}…에 추가` : '추가'}
                </button>
            </form>

            {/* 검색바 */}
            <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                    type="text"
                    value={search}
                    onChange={(e) => {
                        setSearch(e.target.value);
                        setSelectedIds([]);
                    }}
                    placeholder="전체 반에서 이름, 학교, 학년, 전화번호 바로 검색..."
                    className="w-full bg-[#161922] border border-gray-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                {search && (
                    <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                    >
                        <X size={15} />
                    </button>
                )}
            </div>

            {/* 검색어가 입력된 경우 검색 결과 표 즉시 표시 */}
            {searchQuery ? (
                <div className="bg-[#0f1117]/70 border border-blue-500/30 rounded-xl p-4 sm:p-5 space-y-3">
                    <div className="text-xs font-semibold text-blue-300">
                        &lsquo;{search.trim()}&rsquo; 검색 결과 ({searchMatchedStudents.length}명)
                    </div>
                    {renderStudentTable(
                        searchMatchedStudents,
                        undefined,
                        `검색결과_${search.trim()}`
                    )}
                </div>
            ) : (
                /* 큰 반 목록 카드 (클릭하면 해당 반 학생 목록이 펼쳐짐) */
                <div className="space-y-3">
                    {sortedVisibleClasses.map((cls) => {
                        const isOpen = expandedSection === cls.id;
                        const isCompleted = cls.status === '종강';
                        const memberIds = classToStudentIds.get(cls.id);
                        const enrolledInThisClass = scopedStudents.filter((s) =>
                            memberIds?.has(s.id)
                        );

                        return (
                            <div
                                key={cls.id}
                                className={`bg-[#161922] border rounded-xl overflow-hidden transition ${
                                    isOpen
                                        ? 'border-blue-500/60'
                                        : isCompleted
                                        ? 'border-gray-800/70 opacity-75 hover:opacity-100'
                                        : 'border-gray-800'
                                }`}
                            >
                                {/* 큰 반 카드 헤더 */}
                                <div
                                    onClick={() => handleToggleSection(cls.id)}
                                    className="p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer hover:bg-gray-800/30 transition"
                                >
                                    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
                                        <span
                                            className={`text-sm sm:text-base font-bold break-keep ${
                                                isCompleted ? 'text-gray-300' : 'text-white'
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
                                            {cls.status || '진행중'}
                                        </span>
                                        {cls.subject && (
                                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 whitespace-nowrap">
                                                {cls.subject}
                                            </span>
                                        )}
                                        {cls.grade && (
                                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 whitespace-nowrap">
                                                {cls.grade}
                                            </span>
                                        )}
                                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 font-medium whitespace-nowrap">
                                            수강생 {enrolledInThisClass.length}명
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-xs text-gray-400 hidden sm:inline">
                                            {isOpen ? '접기' : '학생 목록 보기'}
                                        </span>
                                        {isOpen ? (
                                            <ChevronUp size={18} className="text-blue-400" />
                                        ) : (
                                            <ChevronDown size={18} className="text-gray-400" />
                                        )}
                                    </div>
                                </div>

                                {/* 펼쳐진 수강생 목록 영역 */}
                                {isOpen && (
                                    <div className="border-t border-gray-800 bg-[#0f1117]/70 p-3 sm:p-5">
                                        {renderStudentTable(
                                            enrolledInThisClass,
                                            cls.id,
                                            `${cls.name}_명단`
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* 반 미배정 학생 카드 (미배정 학생이 있을 때 표시) */}
                    {unassignedStudents.length > 0 && (
                        <div
                            className={`bg-[#161922] border rounded-xl overflow-hidden transition ${
                                expandedSection === 'UNASSIGNED'
                                    ? 'border-amber-500/60'
                                    : 'border-amber-500/30'
                            }`}
                        >
                            <div
                                onClick={() => handleToggleSection('UNASSIGNED')}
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
                                {expandedSection === 'UNASSIGNED' ? (
                                    <ChevronUp size={18} className="text-amber-400 shrink-0" />
                                ) : (
                                    <ChevronDown size={18} className="text-gray-400 shrink-0" />
                                )}
                            </div>
                            {expandedSection === 'UNASSIGNED' && (
                                <div className="border-t border-gray-800 bg-[#0f1117]/70 p-3 sm:p-5">
                                    {renderStudentTable(
                                        unassignedStudents,
                                        undefined,
                                        '반미배정_명단'
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* 전체 수강생 한눈에 보기 카드 */}
                    <div
                        className={`bg-[#161922] border rounded-xl overflow-hidden transition ${
                            expandedSection === 'ALL' ? 'border-blue-500/60' : 'border-gray-800'
                        }`}
                    >
                        <div
                            onClick={() => handleToggleSection('ALL')}
                            className="p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer hover:bg-gray-800/30 transition"
                        >
                            <div className="flex flex-wrap items-center gap-2.5">
                                <Users size={17} className="text-blue-400" />
                                <span className="text-sm sm:text-base font-bold text-white">
                                    전체 수강생 목록 보기
                                </span>
                                <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-800 text-gray-300 font-medium">
                                    총 {scopedStudents.length}명
                                </span>
                            </div>
                            {expandedSection === 'ALL' ? (
                                <ChevronUp size={18} className="text-blue-400 shrink-0" />
                            ) : (
                                <ChevronDown size={18} className="text-gray-400 shrink-0" />
                            )}
                        </div>
                        {expandedSection === 'ALL' && (
                            <div className="border-t border-gray-800 bg-[#0f1117]/70 p-3 sm:p-5">
                                {renderStudentTable(
                                    scopedStudents,
                                    undefined,
                                    '전체_수강생명단',
                                    true
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* 개별 / 다중 전반 모달 (타 강사 학생 노출 없이 반 목록만 표시) */}
            {transferTargets.length > 0 && (
                <div
                    onClick={() => setTransferTargets([])}
                    className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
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
                                    {transferTargets.length === 1
                                        ? `${transferTargets[0].name} 학생 전반`
                                        : `선택한 ${transferTargets.length}명 일괄 전반`}
                                </h3>
                                <p className="text-xs text-gray-400 mt-1">
                                    {transferTargets.length === 1
                                        ? `${transferTargets[0].school || '학교 미입력'} · ${transferTargets[0].grade || ''}`
                                        : transferTargets.map((s) => s.name).join(', ')}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setTransferTargets([])}
                                className="text-gray-400 hover:text-white p-1"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="space-y-3.5">
                            <div>
                                <label className="block text-xs text-gray-400 mb-1.5">
                                    제외할 기존 반 (이동 전 반)
                                </label>
                                <select
                                    value={transferFromClassId}
                                    onChange={(e) => {
                                        const nextFrom = e.target.value;
                                        setTransferFromClassId(nextFrom);
                                        if (transferToClassId === nextFrom) {
                                            const alt = classList.find((c) => c.id !== nextFrom);
                                            setTransferToClassId(alt?.id || '');
                                        }
                                    }}
                                    className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                                >
                                    <option value="">기존 반 유지 (새 반에만 추가 배정)</option>
                                    {(transferTargets.length === 1 && singleTargetEnrolledClasses.length > 0
                                        ? singleTargetEnrolledClasses
                                        : myClassesOnly
                                    ).map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}에서 제외하고 이동
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs text-gray-400 mb-1.5">
                                    이동할 반 선택 *
                                </label>
                                {transferDestClasses.length === 0 ? (
                                    <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                                        배정할 수 있는 클래스가 없습니다.
                                    </div>
                                ) : (
                                    <select
                                        value={transferToClassId}
                                        onChange={(e) => setTransferToClassId(e.target.value)}
                                        required
                                        className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                                    >
                                        {transferActiveClasses.length > 0 && (
                                            <optgroup label="진행중인 클래스">
                                                {transferActiveClasses.map((c) => (
                                                    <option key={c.id} value={c.id}>
                                                        {formatTransferClassLabel(c)}
                                                    </option>
                                                ))}
                                            </optgroup>
                                        )}
                                        {transferCompletedClasses.length > 0 && (
                                            <optgroup label="종강된 클래스">
                                                {transferCompletedClasses.map((c) => (
                                                    <option key={c.id} value={c.id}>
                                                        [종강] {formatTransferClassLabel(c)}
                                                    </option>
                                                ))}
                                            </optgroup>
                                        )}
                                    </select>
                                )}
                            </div>

                            <p className="text-[11px] text-gray-500">
                                ※ 기존 시험 성적 기록과 학부모 성적표 링크는 그대로 유지됩니다.
                            </p>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setTransferTargets([])}
                                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-medium rounded-lg transition"
                            >
                                취소
                            </button>
                            <button
                                type="submit"
                                disabled={transferring || transferDestClasses.length === 0}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
                            >
                                {transferring ? '전반 처리 중...' : '전반 확정'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* 학생 상세 정보 & 성적 모달 */}
            {selectedStudent && (
                <div
                    onClick={() => setSelectedStudent(null)}
                    className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-[#161922] border border-gray-700 rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto shadow-2xl"
                    >
                        {/* 모달 헤더 */}
                        <div className="sticky top-0 bg-[#161922] border-b border-gray-800 px-6 py-4 flex items-center justify-between">
                            <div>
                                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                                    <Award className="text-blue-400" size={20} />
                                    {selectedStudent.name} 학생 상세 정보
                                </h2>
                                <p className="text-xs text-gray-400 mt-0.5">
                                    {selectedStudent.school || '학교 미입력'} · {selectedStudent.grade || '학년 미입력'}
                                </p>
                            </div>
                            <button
                                onClick={() => setSelectedStudent(null)}
                                className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-800 transition"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* 모달 본문 */}
                        <div className="p-6 space-y-6">
                            {/* 성적표 공유 버튼 2종 */}
                            <div className="flex flex-wrap gap-2">
                                <button
                                    onClick={handleCopyReportLink}
                                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
                                >
                                    <Link2 size={15} /> 누적 성적표 링크 복사
                                </button>
                                <button
                                    onClick={handleCopyKakaoText}
                                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-xl transition cursor-pointer"
                                >
                                    <MessageSquare size={15} /> 카톡 발송용 문자 복사
                                </button>
                            </div>

                            {/* 연락처 & 수강 반 */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-1.5">
                                    <div className="text-xs font-medium text-gray-400 flex items-center gap-1.5">
                                        <Phone size={13} className="text-blue-400" /> 연락처
                                    </div>
                                    <div className="text-xs text-gray-300">
                                        학부모: <span className="text-white">{selectedStudent.parent_phone || '-'}</span>
                                    </div>
                                    <div className="text-xs text-gray-300">
                                        학생: <span className="text-white">{selectedStudent.student_phone || '-'}</span>
                                    </div>
                                </div>

                                <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="text-xs font-medium text-gray-400 flex items-center gap-1.5">
                                            <BookOpen size={13} className="text-blue-400" /> 수강 중인 클래스
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => openTransferModal([selectedStudent])}
                                            className="text-[11px] px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 flex items-center gap-1 transition"
                                        >
                                            <ArrowRightLeft size={11} /> 전반 · 반 배정
                                        </button>
                                    </div>
                                    {detailLoading ? (
                                        <div className="text-xs text-gray-500">불러오는 중...</div>
                                    ) : enrolledClasses.length === 0 ? (
                                        <div className="text-xs text-gray-500">등록된 클래스가 없습니다.</div>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {enrolledClasses.map((c) => (
                                                <span
                                                    key={c.id}
                                                    className="text-xs px-2.5 py-1 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/20"
                                                >
                                                    {c.name}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {detailLoading ? (
                                <div className="text-center text-xs text-gray-400 py-8">성적 정보를 불러오는 중...</div>
                            ) : (
                                <>
                                    {/* 성적 요약 4칸 */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                        <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5">
                                            <div className="text-[11px] text-gray-400">총 응시</div>
                                            <div className="text-xl font-bold text-white mt-0.5">{totalExams}회</div>
                                        </div>
                                        <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5">
                                            <div className="text-[11px] text-gray-400">누적 평균</div>
                                            <div className="text-xl font-bold text-blue-400 mt-0.5">{avgScore}점</div>
                                        </div>
                                        <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5">
                                            <div className="text-[11px] text-gray-400">최고 점수</div>
                                            <div className="text-xl font-bold text-emerald-400 mt-0.5">{maxScore}점</div>
                                        </div>
                                        <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5">
                                            <div className="text-[11px] text-gray-400">최근 점수</div>
                                            <div className="text-xl font-bold text-amber-400 mt-0.5">{latestScore}점</div>
                                        </div>
                                    </div>

                                    {/* 점수 추이 그래프 */}
                                    {totalExams > 0 && (
                                        <div className="bg-[#0f1117] border border-gray-800 rounded-xl p-4">
                                            <div className="text-xs font-semibold text-white flex items-center gap-1.5 mb-4">
                                                <TrendingUp size={14} className="text-blue-400" /> 회차별 점수 추이
                                            </div>
                                            <div className="flex items-end gap-4 h-36 overflow-x-auto pt-2">
                                                {examResults.map((r, idx) => {
                                                    const score = Math.min(100, Math.max(0, Number(r.score || 0)));
                                                    return (
                                                        <div key={r.id} className="flex flex-col items-center min-w-[56px] h-full justify-end">
                                                            <span className="text-[11px] font-bold text-blue-300 mb-1">{score}점</span>
                                                            <div className="w-8 bg-gray-800 rounded-t-md h-24 flex items-end overflow-hidden">
                                                                <div
                                                                    className="w-full bg-blue-500 rounded-t-md"
                                                                    style={{ height: `${score}%` }}
                                                                />
                                                            </div>
                                                            <span
                                                                className="text-[10px] text-gray-400 mt-1.5 truncate max-w-[64px]"
                                                                title={r.exams?.title}
                                                            >
                                                                {r.exams?.title || `${idx + 1}회차`}
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* 시험별 상세 기록 */}
                                    <div className="bg-[#0f1117] border border-gray-800 rounded-xl overflow-hidden">
                                        <div className="px-4 py-3 border-b border-gray-800 text-xs font-semibold text-white flex items-center gap-1.5">
                                            <FileCheck2 size={14} className="text-blue-400" /> 시험별 성적 기록
                                        </div>
                                        {totalExams === 0 ? (
                                            <div className="p-6 text-center text-xs text-gray-500">
                                                아직 채점된 시험 기록이 없습니다.
                                            </div>
                                        ) : (
                                            <div className="divide-y divide-gray-800/70">
                                                {[...examResults].reverse().map((r) => {
                                                    const wrongs = Array.isArray(r.wrong_numbers) ? r.wrong_numbers : [];
                                                    return (
                                                        <div
                                                            key={r.id}
                                                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                                        >
                                                            <div>
                                                                <div className="text-sm font-medium text-white">
                                                                    {r.exams?.title || '시험명 없음'}
                                                                </div>
                                                                <div className="text-[11px] text-gray-400">
                                                                    {new Date(r.created_at).toLocaleDateString('ko-KR')}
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
                                                                        <span className="text-emerald-400 font-medium">만점</span>
                                                                    )}
                                                                </div>
                                                                <div className="text-base font-bold text-blue-400 min-w-[48px] text-right">
                                                                    {r.score}점
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}