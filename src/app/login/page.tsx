'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { LogIn, UserPlus, Building2, User } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [isSignUp, setIsSignUp] = useState(false);
  const [signupType, setSignupType] = useState<'teacher' | 'student'>('teacher');
  const [name, setName] = useState('');
  const [academyCode, setAcademyCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    if (isSignUp) {
      if (!name.trim()) {
        setErrorMsg('이름을 입력해 주세요.');
        setSubmitting(false);
        return;
      }

      let resolvedAcademyId: string | null = null;
      let resolvedAcademyName: string | null = null;
      const targetRole: 'teacher' | 'student' = signupType;

      // 강사 가입 시 학원번호가 입력된 경우 유효성 확인
      if (signupType === 'teacher' && academyCode.trim()) {
        const cleanCode = academyCode.trim().toUpperCase();
        const { data: academy, error: academyErr } = await supabase
          .from('academies')
          .select('id, name')
          .eq('code', cleanCode)
          .maybeSingle();

        if (academyErr) {
          setErrorMsg('학원번호 확인 중 오류가 발생했습니다: ' + academyErr.message);
          setSubmitting(false);
          return;
        }

        if (!academy) {
          setErrorMsg('존재하지 않는 학원번호입니다. 학원 관리자에게 번호를 확인하거나, 개인 이용 시 비워두세요.');
          setSubmitting(false);
          return;
        }

        resolvedAcademyId = academy.id;
        resolvedAcademyName = academy.name;
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            name: name.trim(),
            role: targetRole,
            academy_id: resolvedAcademyId,
          },
        },
      });

      if (error) {
        setErrorMsg('회원가입 실패: ' + error.message);
        setSubmitting(false);
        return;
      }

      if (data.user) {
        // profiles 테이블에 권한 및 소속 학원 ID 반영
        await supabase.from('profiles').upsert({
          id: data.user.id,
          email: email.trim(),
          name: name.trim(),
          role: targetRole,
          academy_id: resolvedAcademyId,
        });

        setSubmitting(false);

        if (targetRole === 'student') {
          alert('학생/학부모 회원가입이 완료되었습니다!');
          router.replace('/my-report');
        } else if (resolvedAcademyName) {
          alert(`[${resolvedAcademyName}] 소속 강사로 가입되었습니다!`);
          router.replace('/');
        } else {
          alert('개인 강사 계정으로 가입되었습니다!');
          router.replace('/');
        }
      } else {
        setSubmitting(false);
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      setSubmitting(false);
      if (error) {
        setErrorMsg('이메일 또는 비밀번호가 올바르지 않습니다.');
        return;
      }
      if (data.user) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', data.user.id)
          .single();
        router.replace(prof?.role === 'student' ? '/my-report' : '/');
      }
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#161922] border border-gray-800 rounded-2xl p-8 shadow-2xl">
        <div className="text-center mb-7">
          <h1 className="text-3xl font-extrabold text-white tracking-tight">ClassNote</h1>
          <p className="text-sm text-gray-400 mt-1.5">
            {isSignUp ? '새 계정을 만들어 시작하세요.' : '학원 소속 및 개인 계정으로 로그인해 주세요.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {isSignUp && (
            <>
              {/* 가입 유형 선택 */}
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">가입 유형</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSignupType('teacher');
                      setErrorMsg('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg text-xs font-semibold border transition ${
                      signupType === 'teacher'
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#0f1117] border-gray-700 text-gray-400 hover:border-gray-500'
                    }`}
                  >
                    <Building2 size={14} /> 강사 (학원 · 개인)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupType('student');
                      setAcademyCode('');
                      setErrorMsg('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg text-xs font-semibold border transition ${
                      signupType === 'student'
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#0f1117] border-gray-700 text-gray-400 hover:border-gray-500'
                    }`}
                  >
                    <User size={14} /> 학생 · 학부모
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1.5">
                  {signupType === 'teacher' ? '이름 (강사명)' : '이름 (학생/학부모명)'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="홍길동"
                  className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              {signupType === 'teacher' && (
                <div>
                  <label className="block text-xs text-gray-400 mb-1.5">
                    학원번호 <span className="text-gray-500">(선택 — 개인 이용 시 비워두세요)</span>
                  </label>
                  <input
                    type="text"
                    value={academyCode}
                    onChange={(e) => setAcademyCode(e.target.value.toUpperCase())}
                    placeholder="예: FEYNMAN01 (없으면 빈칸 유지)"
                    className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white uppercase placeholder:normal-case focus:outline-none focus:border-blue-500"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    학원번호 입력 시 해당 학원 소속으로 연결되며, 미입력 시 개인 강사 전용 계정으로 생성됩니다.
                  </p>
                </div>
              )}
            </>
          )}

          <div>
            <label className="block text-xs text-gray-400 mb-1.5">이메일</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@email.com"
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1.5">비밀번호 (6자 이상)</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#0f1117] border border-gray-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          {errorMsg && (
            <div className="text-xs text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg p-3">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 transition"
          >
            {isSignUp ? <UserPlus size={16} /> : <LogIn size={16} />}
            {submitting ? '처리 중...' : isSignUp ? '회원가입' : '로그인'}
          </button>
        </form>

        <div className="mt-6 text-center space-y-2">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setErrorMsg('');
            }}
            className="text-xs text-gray-400 hover:text-blue-400 transition"
          >
            {isSignUp ? '이미 계정이 있으신가요? 로그인하기' : '계정이 없으신가요? 회원가입하기'}
          </button>
          {!isSignUp && (
            <p className="text-[11px] text-gray-500">
              학원번호가 없는 개인 강사도 회원가입 후 바로 단독으로 이용할 수 있습니다.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}