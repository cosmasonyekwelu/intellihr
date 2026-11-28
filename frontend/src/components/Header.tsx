import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Menu, Search, Shield } from 'lucide-react';
import { api } from '../services/api';
import { getCurrentUser } from '../services/auth';
import { Avatar } from './ui/Avatar';

interface HeaderProps {
  title: string;
  onMenuClick?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, onMenuClick }) => {
  const navigate = useNavigate();
  const user = getCurrentUser();
  const isHR = user?.role === 'hr';

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isHR) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setOpen(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const data = await api.employees.list({ search: trimmed, limit: 5 });
        setResults(data.employees || []);
        setOpen(true);
      } catch {
        setResults([]);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [query, isHR]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" onClick={onMenuClick} className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden">
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h2 className="truncate text-lg font-bold tracking-tight text-slate-950">{title}</h2>
          <p className="hidden text-sm text-slate-500 sm:block">IntelliHR operations console</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {isHR && (
          <div ref={containerRef} className="relative hidden xl:block">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-600 focus-within:border-indigo-500 focus-within:bg-white">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => results.length > 0 && setOpen(true)}
                placeholder="Search employees..."
                aria-label="Search employees"
                className="w-56 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            {open && (
              <div className="absolute right-0 mt-2 w-72 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                {results.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-slate-500">No matching employees</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {results.map((emp) => (
                      <li key={emp._id}>
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            setQuery('');
                            navigate(`/employees?focus=${encodeURIComponent(emp._id)}`);
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50"
                        >
                          <Avatar name={emp.name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-950">{emp.name}</p>
                            <p className="truncate text-xs text-slate-500">
                              {emp.position} • {emp.department}
                            </p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* User Role Pill */}
        <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 sm:flex">
          <Shield className="h-3.5 w-3.5 text-indigo-600" />
          <span>{isHR ? 'HR Manager' : 'Employee'} Mode</span>
        </div>
        <Avatar name={user?.name} size="sm" />
      </div>
    </header>
  );
};
