'use client';

import { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth, UserProfile } from '@/components/AuthProvider';
import {
  ShieldCheck,
  CheckCircle2,
  RefreshCw,
  Building2,
  Plus,
  Copy,
  Trash2,
  KeyRound,
  UserMinus,
} from 'lucide-react';

interface StudentOption {
  id: string;
  name: string;
  school?: string | null;
}

interface AcademyItem {
  id: string;
  name: string;
  code: string;
  owner_id: string | null;
  created_at?: string;
}

export default function AdminPage() {
  const { profile, refreshProfile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [academies, setAcademies] = useState<AcademyItem[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // 새 학원 등록 폼 상태 (최고 관리자용)
  const [newAcademyName, setNewAcademyName] = useState('');
  const [newAcademyCode, setNewAcademyCode] = useState('');
  const [creatingAcademy, setCreatingAcademy] = useState(false);

  // 계정 목록 필터 ('ALL' | 'PERSONAL' | academy_id)
  const [academyFilter, setAcademyFilter] = useState<string>('ALL');

  const isSuperAdmin = profile?.role === 'admin';
  const isAcademyAdmin = profile?.role === 'academy_admin' && Boolean(profile?.academy_id);

  const fetchData = async () => {
    if (!profile) return;
    setLoading(true);

    const [profileRes, academyRes, studentRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('academies').select('*').order('created_at', { ascending: false }),
      supabase.from('students').select('id, name, school').order('name', { ascending: true }),
    ]);

    if (profileRes.data) setUsers(profileRes.data as UserProfile[]);
    if (academyRes.data) setAcademies(academyRes.data as AcademyItem[]);
    if (studentRes.data) setStudents(studentRes.data as StudentOption[]);
    setLoading(false);
  };

  useEffect(() => {
    if (profile) {
      fetchData();
    }
  }, [profile?.id, profile?.role, profile?.academy_id]);

  // 랜덤 학원번호 자동 생성 (예: CN4829)
  const handleGenerateCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let randomPart = '';
    for (let i = 0; i < 6; i++) {
      randomPart += chars[Math.floor(Math.random() * chars.length)];
    }
    setNewAcademyCode(randomPart);
  };

  // 학원번호 클립보드 복사
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  // 새 학원 생성 (최고 관리자 전용)
  const handleCreateAcademy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;

    const cleanName = newAcademyName.trim();
    const cleanCode = newAcademyCode.trim().toUpperCase().replace(/\s+/g, '');

    if (!cleanName || !cleanCode) {
      alert('학원명과 학원번호를 모두 입력해 주세요.');
      return;
    }

    setCreatingAcademy(true);
    const { data, error } = await supabase
      .from('academies')
      .insert([
        {
          name: cleanName,
          code: cleanCode,
          owner_id: profile?.id || null,
        },
      ])
      .select()
      .single();

    setCreatingAcademy(false);

    if (error) {
      if (error.code === '23505') {
        alert('이미 사용 중인 학원번호입니다. 다른 학원번호를 입력해 주세요.');
      } else {
        alert('학원 등록 실패: ' + error.message);
      }
      return;
    }

    if (data) {
      setAcademies((prev) => [data as AcademyItem, ...prev]);
      setNewAcademyName('');
      setNewAcademyCode('');
      alert(`[${cleanName}] 학원이 등록되었습니다. (학원번호: ${cleanCode})`);
    }
  };

  // 학원 삭제 (최고 관리자 전용)
  const handleDeleteAcademy = async (academy: AcademyItem) => {
    if (!isSuperAdmin) return;
    if (
      !confirm(
        `'${academy.name}' (${academy.code}) 학원을 삭제할까요?\n소속 강사들은 삭제되지 않고 '개인 강사(미소속)' 상태로 전환됩니다.`
      )
    ) {
      return;
    }

    // 소속 학원 관리자는 일반 강사로 전환 후 학원 삭제
    await supabase
      .from('profiles')
      .update({ role: 'teacher', academy_id: null })
      .eq('academy_id', academy.id)
      .eq('role', 'academy_admin');

    const { error } = await supabase.from('academies').delete().eq('id', academy.id);
    if (error) {
      alert('학원 삭제 실패: ' + error.message);
      return;
    }

    setAcademies((prev) => prev.filter((a) => a.id !== academy.id));
    setUsers((prev) =>
      prev.map((u) =>
        u.academy_id === academy.id
          ? {
              ...u,
              academy_id: null,
              role: u.role === 'academy_admin' ? 'teacher' : u.role,
            }
          : u
      )
    );
    if (academyFilter === academy.id) setAcademyFilter('ALL');
  };

  // 사용자 정보(권한, 소속 학원, 연결 학생) 수정
  const handleUpdateUser = async (
    userId: string,
    updates: Partial<Pick<UserProfile, 'role' | 'student_id' | 'academy_id'>>
  ) => {
    const target = users.find((u) => u.id === userId);
    if (!target) return;

    const nextUpdates: Partial<Pick<UserProfile, 'role' | 'student_id' | 'academy_id'>> = {
      ...updates,
    };

    // 학원 관리자로 지정하려는데 소속 학원이 없는 경우 차단
    const resultingAcademyId =
      nextUpdates.academy_id !== undefined ? nextUpdates.academy_id : target.academy_id;
    const resultingRole = nextUpdates.role !== undefined ? nextUpdates.role : target.role;

    if (resultingRole === 'academy_admin' && !resultingAcademyId) {
      alert('학원 관리자로 지정하려면 먼저 소속 학원을 선택해 주세요.');
      return;
    }

    // 소속 학원을 해제(개인 강사 전환)할 때 기존 학원 관리자 권한은 일반 강사로 자동 조정
    if (nextUpdates.academy_id === null && target.role === 'academy_admin' && !nextUpdates.role) {
      nextUpdates.role = 'teacher';
    }

    const { error } = await supabase
      .from('profiles')
      .update(nextUpdates)
      .eq('id', userId);

    if (error) {
      alert('저장 실패: ' + error.message);
      return;
    }

    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, ...nextUpdates } : u))
    );

    if (userId === profile?.id) {
      await refreshProfile();
    }

    setSavedId(userId);
    setTimeout(() => setSavedId(null), 1500);
  };

  // 표시할 사용자 목록 계산
  const visibleUsers = useMemo(() => {
    if (isAcademyAdmin) {
      return users.filter((u) => u.academy_id === profile?.academy_id);
    }

    if (academyFilter === 'ALL') return users;
    if (academyFilter === 'PERSONAL') {
      return users.filter((u) => !u.academy_id && u.role !== 'student');
    }
    return users.filter((u) => u.academy_id === academyFilter);
  }, [users, isAcademyAdmin, profile?.academy_id, academyFilter]);

  if (!isSuperAdmin && !isAcademyAdmin) {
    return (
      <div className="text-sm text-gray-400 p-8">
        최고 관리자 또는 학원 관리자만 접근할 수 있는 페이지입니다.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 상단 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <ShieldCheck className="text-blue-400" size={24} />
            {isSuperAdmin ? '관리자 · 학원 및 계정관리' : `${profile?.academy_name || '학원'} · 강사 및 관리자 설정`}
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            {isSuperAdmin
              ? '학원별 고유 학원번호를 발급하고 학원 관리자를 지정합니다. 학원번호가 없는 강사는 개인 계정으로 독립 운영됩니다.'
              : '우리 학원 소속 강사 목록을 확인하고, 공동 학원 관리자를 지정하거나 소속을 관리합니다.'}
          </p>
        </div>
        <button
          onClick={fetchData}
          className="flex items-center gap-2 px-3.5 py-2 bg-[#161922] border border-gray-800 hover:border-gray-700 rounded-lg text-xs text-gray-300 transition"
        >
          <RefreshCw size={14} /> 새로고침
        </button>
      </div>

      {/* [학원 관리자 전용] 우리 학원번호 안내 카드 */}
      {isAcademyAdmin && profile?.academy_code && (
        <div className="bg-[#161922] border border-blue-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-blue-600/20 text-blue-400">
              <Building2 size={20} />
            </div>
            <div>
              <div className="text-xs text-gray-400">우리 학원 가입용 학원번호</div>
              <div className="text-base font-bold text-white flex items-center gap-2 mt-0.5">
                <span>{profile.academy_name}</span>
                <span className="px-2.5 py-0.5 rounded bg-blue-600/20 border border-blue-500/40 text-blue-300 font-mono text-sm">
                  {profile.academy_code}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopyCode(profile.academy_code!)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition"
          >
            {copiedCode === profile.academy_code ? (
              <>
                <CheckCircle2 size={14} /> 복사 완료
              </>
            ) : (
              <>
                <Copy size={14} /> 학원번호 복사
              </>
            )}
          </button>
        </div>
      )}

      {/* [최고 관리자 전용] 학원 등록 및 학원번호 관리 섹션 */}
      {isSuperAdmin && (
        <div className="bg-[#161922] border border-gray-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Building2 size={17} className="text-blue-400" />
              학원 등록 및 학원번호 발급 ({academies.length}개)
            </h2>
          </div>

          <form onSubmit={handleCreateAcademy} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={newAcademyName}
              onChange={(e) => setNewAcademyName(e.target.value)}
              placeholder="학원명 (예: 분당 파인만학원)"
              className="md:col-span-5 bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
            <div className="md:col-span-5 flex gap-1.5">
              <input
                type="text"
                value={newAcademyCode}
                onChange={(e) => setNewAcademyCode(e.target.value.toUpperCase())}
                placeholder="학원번호 (예: FEYNMAN01)"
                className="flex-1 bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2 text-sm text-white uppercase placeholder:normal-case font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={handleGenerateCode}
                className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs whitespace-nowrap flex items-center gap-1 transition"
                title="임의 학원번호 자동 생성"
              >
                <KeyRound size={13} /> 자동생성
              </button>
            </div>
            <button
              type="submit"
              disabled={creatingAcademy}
              className="md:col-span-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold py-2 px-4 rounded-lg flex items-center justify-center gap-1.5 transition"
            >
              <Plus size={15} /> {creatingAcademy ? '등록 중...' : '학원 추가'}
            </button>
          </form>

          {academies.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
              {academies.map((ac) => {
                const members = users.filter((u) => u.academy_id === ac.id);
                const admins = members.filter((u) => u.role === 'academy_admin');
                return (
                  <div
                    key={ac.id}
                    className="bg-[#0f1117] border border-gray-800 rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-white text-sm">{ac.name}</div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="px-2 py-0.5 rounded bg-blue-600/20 border border-blue-500/30 text-blue-300 font-mono text-xs">
                            {ac.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(ac.code)}
                            className="text-[11px] text-gray-400 hover:text-white flex items-center gap-1 px-1.5 py-0.5 rounded bg-gray-800/80"
                          >
                            {copiedCode === ac.code ? (
                              <>
                                <CheckCircle2 size={11} className="text-emerald-400" /> 복사됨
                              </>
                            ) : (
                              <>
                                <Copy size={11} /> 복사
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAcademy(ac)}
                        className="text-gray-500 hover:text-rose-400 p-1 rounded transition"
                        title="학원 삭제"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="text-[11px] text-gray-400 border-t border-gray-800/80 pt-2 flex items-center justify-between">
                      <span>
                        학원 관리자:{' '}
                        <strong className="text-gray-200">
                          {admins.length > 0
                            ? admins.map((a) => a.name || a.email).join(', ')
                            : '미지정'}
                        </strong>
                      </span>
                      <span className="text-gray-500">소속 {members.length}명</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 계정 목록 필터 탭 (최고 관리자용) */}
      {isSuperAdmin && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAcademyFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              academyFilter === 'ALL'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 border border-gray-800 hover:text-white'
            }`}
          >
            전체 계정 ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setAcademyFilter('PERSONAL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              academyFilter === 'PERSONAL'
                ? 'bg-blue-600 text-white'
                : 'bg-[#161922] text-gray-400 border border-gray-800 hover:text-white'
            }`}
          >
            개인 강사 · 미소속 ({users.filter((u) => !u.academy_id && u.role !== 'student').length})
          </button>
          {academies.map((ac) => (
            <button
              key={ac.id}
              type="button"
              onClick={() => setAcademyFilter(ac.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                academyFilter === ac.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#161922] text-gray-400 border border-gray-800 hover:text-white'
              }`}
            >
              {ac.name} ({users.filter((u) => u.academy_id === ac.id).length})
            </button>
          ))}
        </div>
      )}

      {/* 계정 목록 테이블 */}
      <div className="bg-[#161922] border border-gray-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-gray-400">계정 목록을 불러오는 중...</div>
        ) : visibleUsers.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-400">해당 조건에 등록된 계정이 없습니다.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-800 text-xs text-gray-400 bg-[#0f1117]/60">
                  <th className="py-3.5 px-4 font-medium">이름</th>
                  <th className="py-3.5 px-4 font-medium">이메일</th>
                  <th className="py-3.5 px-4 font-medium">소속 학원</th>
                  <th className="py-3.5 px-4 font-medium">권한 (Role)</th>
                  {isSuperAdmin && (
                    <th className="py-3.5 px-4 font-medium">연결된 학생 (학생 계정용)</th>
                  )}
                  <th className="py-3.5 px-4 font-medium w-24 text-center">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70 text-sm">
                {visibleUsers.map((u) => {
                  const userAcademy = academies.find((a) => a.id === u.academy_id);
                  const isSelf = u.id === profile?.id;

                  return (
                    <tr key={u.id} className="hover:bg-gray-800/20 transition">
                      <td className="py-3.5 px-4 font-medium text-white">
                        {u.name || '이름 없음'}
                        {isSelf && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-600/20 text-blue-300">
                            나
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-gray-400 text-xs">{u.email}</td>

                      {/* 소속 학원 선택/표시 */}
                      <td className="py-3.5 px-4">
                        {isSuperAdmin ? (
                          u.role === 'student' ? (
                            <span className="text-xs text-gray-500">학생 계정</span>
                          ) : (
                            <select
                              value={u.academy_id || ''}
                              onChange={(e) =>
                                handleUpdateUser(u.id, {
                                  academy_id: e.target.value || null,
                                })
                              }
                              className="bg-[#0f1117] border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 min-w-[160px]"
                            >
                              <option value="">개인 (학원 미소속)</option>
                              {academies.map((ac) => (
                                <option key={ac.id} value={ac.id}>
                                  {ac.name} ({ac.code})
                                </option>
                              ))}
                            </select>
                          )
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-200">
                              {userAcademy?.name || profile?.academy_name || '소속 학원'}
                            </span>
                            {!isSelf && u.role !== 'admin' && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    confirm(
                                      `${u.name || u.email} 강사를 우리 학원 소속에서 해제할까요? (개인 강사 계정으로 전환됩니다)`
                                    )
                                  ) {
                                    handleUpdateUser(u.id, {
                                      academy_id: null,
                                      role: 'teacher',
                                    });
                                  }
                                }}
                                className="text-[11px] px-2 py-0.5 rounded bg-gray-800 hover:bg-rose-950/60 text-gray-400 hover:text-rose-300 flex items-center gap-1 transition"
                                title="학원 소속 해제"
                              >
                                <UserMinus size={11} /> 소속 해제
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 권한 (Role) */}
                      <td className="py-3.5 px-4">
                        {isAcademyAdmin && u.role === 'admin' ? (
                          <span className="text-xs text-blue-400 font-semibold">최고 관리자</span>
                        ) : (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              handleUpdateUser(u.id, {
                                role: e.target.value as UserProfile['role'],
                              })
                            }
                            className="bg-[#0f1117] border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                          >
                            {isSuperAdmin && <option value="student">학생 · 학부모</option>}
                            <option value="teacher">
                              {u.academy_id ? '강사 (학원 소속)' : '강사 (개인 이용)'}
                            </option>
                            <option value="academy_admin">학원 관리자</option>
                            {isSuperAdmin && <option value="admin">최고 관리자</option>}
                          </select>
                        )}
                      </td>

                      {/* 연결된 학생 (최고 관리자용) */}
                      {isSuperAdmin && (
                        <td className="py-3.5 px-4">
                          {u.role === 'student' ? (
                            <select
                              value={u.student_id || ''}
                              onChange={(e) =>
                                handleUpdateUser(u.id, {
                                  student_id: e.target.value || null,
                                })
                              }
                              className="bg-[#0f1117] border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 min-w-[180px]"
                            >
                              <option value="">-- 학생 선택 (미연결) --</option>
                              {students.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name} {st.school ? `(${st.school})` : ''}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-gray-500">해당 없음</span>
                          )}
                        </td>
                      )}

                      <td className="py-3.5 px-4 text-center">
                        {savedId === u.id && (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                            <CheckCircle2 size={14} /> 저장됨
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}