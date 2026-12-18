'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';
import {
  BookOpen,
  Archive,
  Users,
  FileText,
  LayoutDashboard,
  ShieldCheck,
  Award,
  LogOut,
  PlayCircle,
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Building2,
} from 'lucide-react';
import ManualModal from './ManualModal';

export default function Sidebar() {
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);

  // 모바일에서 메뉴 이동 시 사이드바 자동 닫힘
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (pathname.startsWith('/report') || pathname.startsWith('/login')) return null;

  const role = profile?.role || 'student';

  const menuItems =
    role === 'student'
      ? [{ href: '/my-report', label: '내 누적 성적표', icon: Award }]
      : [
          { href: '/', label: '클래스 관리', icon: BookOpen },
          { href: '/completed-classes', label: '종강 클래스', icon: Archive },
          { href: '/students', label: '학생 관리', icon: Users },
          { href: '/exams', label: '문제지 · 자동채점', icon: FileText },
          { href: '/dashboard', label: '대시보드', icon: LayoutDashboard },
          ...(role === 'admin' || role === 'academy_admin'
            ? [
                {
                  href: '/admin',
                  label: role === 'admin' ? '관리자 · 계정관리' : '학원 · 강사관리',
                  icon: ShieldCheck,
                },
              ]
            : []),
        ];

  const roleLabel =
    role === 'admin'
      ? '최고 관리자'
      : role === 'academy_admin'
      ? '학원 관리자'
      : role === 'teacher'
      ? profile?.academy_id
        ? '소속 강사'
        : '개인 강사'
      : '학생 · 학부모';

  return (
    <>
      {/* 모바일: 사이드바 열기 버튼 (접혀 있을 때 표시) */}
      {!mobileOpen && (
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="메뉴 열기"
          className="md:hidden fixed top-3 left-3 z-40 p-2 rounded-lg bg-[#161922]/90 backdrop-blur border border-gray-700/80 text-gray-300 hover:text-white shadow-lg transition"
        >
          <Menu size={18} />
        </button>
      )}

      {/* PC: 사이드바 펼치기 버튼 (접혀 있을 때 표시) */}
      {!desktopOpen && (
        <button
          type="button"
          onClick={() => setDesktopOpen(true)}
          title="사이드바 펼치기"
          aria-label="사이드바 펼치기"
          className="hidden md:flex fixed top-3.5 left-3.5 z-40 p-2 rounded-lg bg-[#161922]/90 backdrop-blur border border-gray-700/80 text-gray-300 hover:text-white shadow-lg transition"
        >
          <PanelLeftOpen size={18} />
        </button>
      )}

      {/* 모바일: 배경 어둡게 처리 (클릭 시 닫힘) */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
        />
      )}

      {/* 사이드바 본체 */}
      <aside
        className={`bg-[#0b0d14] border-gray-800/80 shrink-0 transition-all duration-200 ease-in-out
          fixed inset-y-0 left-0 z-50 w-60 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
          md:static md:translate-x-0 md:min-h-screen md:overflow-hidden
          ${desktopOpen ? 'md:w-60 md:border-r' : 'md:w-0 md:border-r-0'}`}
      >
        <div className="w-60 h-full min-h-screen flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between mb-8 px-2">
              <div className="text-xl font-extrabold text-white tracking-tight">
                ClassNote
              </div>

              {/* PC 접기 버튼 */}
              <button
                type="button"
                onClick={() => setDesktopOpen(false)}
                title="사이드바 접기"
                aria-label="사이드바 접기"
                className="hidden md:inline-flex p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800/70 transition"
              >
                <PanelLeftClose size={17} />
              </button>

              {/* 모바일 닫기 버튼 */}
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="메뉴 닫기"
                className="md:hidden inline-flex p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800/70 transition"
              >
                <X size={18} />
              </button>
            </div>

            <nav className="space-y-1.5">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                      active
                        ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                        : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
                    }`}
                  >
                    <Icon size={17} />
                    {item.label}
                  </Link>
                );
              })}
              {role !== 'student' && (
                <a
                  href="https://fineman.netlify.app/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-gray-800/50 transition"
                >
                  <span className="flex items-center gap-3">
                    <PlayCircle size={17} />
                    에듀트랙 (강의 진도)
                  </span>
                  <ExternalLink size={13} className="opacity-60" />
                </a>
              )}
            </nav>
          </div>

          {/* 하단 로그인 정보 & 로그아웃 */}
          {profile && (
            <div className="pt-4 border-t border-gray-800/80 space-y-3">
              <div className="px-2 space-y-1">
                {profile.academy_name && (
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600/15 border border-blue-500/30 text-[10px] font-medium text-blue-300 max-w-full truncate">
                    <Building2 size={10} className="shrink-0" />
                    <span className="truncate">{profile.academy_name}</span>
                  </div>
                )}
                <div className="text-sm font-semibold text-white truncate">
                  {profile.name || '사용자'}
                </div>
                <div className="text-[11px] text-blue-400">{roleLabel}</div>
              </div>
              <button
                type="button"
                onClick={() => setIsManualOpen(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-blue-600/15 border border-blue-500/30 text-blue-300 hover:bg-blue-600/25 hover:text-white transition"
              >
                <BookOpen size={15} /> 사용설명서
              </button>
              <button
                onClick={signOut}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-gray-400 hover:text-rose-400 hover:bg-rose-950/30 transition"
              >
                <LogOut size={15} /> 로그아웃
              </button>
            </div>
          )}
          <ManualModal isOpen={isManualOpen} onClose={() => setIsManualOpen(false)} />
        </div>
      </aside>
    </>
  );
}