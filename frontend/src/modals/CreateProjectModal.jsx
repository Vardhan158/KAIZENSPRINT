import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, CalendarDays, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';

const formatDateInput = date => `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
const parseDisplayDate = value => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${yearText}-${monthText}-${dayText}`;
};
const isoToLocalDate = value => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

function CalendarDatePicker({ label, value, onChange, minDate }) {
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selected = isoToLocalDate(parseDisplayDate(value));
    const date = selected || new Date();
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 320;
    const height = 360;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const top = window.innerHeight - rect.bottom < height + 12
      ? Math.max(12, rect.top - height - 8)
      : rect.bottom + 8;
    setPosition({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const handlePointerDown = event => {
      if (!triggerRef.current?.contains(event.target) && !popupRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = event => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePosition]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    const gridStart = new Date(firstDay);
    gridStart.setDate(firstDay.getDate() - firstDay.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(gridStart);
      day.setDate(gridStart.getDate() + index);
      return day;
    });
  }, [visibleMonth]);

  const selectedIso = parseDisplayDate(value);
  const minimumIso = parseDisplayDate(minDate || '');
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 41 }, (_, index) => currentYear - 20 + index);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const chooseDate = date => {
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (minimumIso && iso < minimumIso) return;
    onChange(formatDateInput(date));
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setOpen(false);
  };

  return (
    <div className="relative">
      <span className={labelClass}>{label}</span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          const selected = isoToLocalDate(selectedIso);
          const date = selected || new Date();
          setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
          setOpen(current => !current);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${inputClass} flex items-center justify-between text-left`}
      >
        <span className={value ? 'text-[#0F172A]' : 'text-slate-400'}>{value || 'DD/MM/YYYY'}</span>
        <CalendarDays className="h-4 w-4 text-[#2563EB]" />
      </button>
      {open && createPortal(
        <div
          ref={popupRef}
          role="dialog"
          aria-label={`${label} calendar`}
          className="fixed z-[100] w-80 rounded-2xl border border-blue-100 bg-white p-4 shadow-2xl shadow-slate-900/20 ring-1 ring-slate-900/5"
          style={{ top: position.top, left: position.left }}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setVisibleMonth(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1))} aria-label="Previous month" className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-[#2563EB]"><ChevronLeft className="h-4 w-4" /></button>
            <div className="flex flex-1 items-center justify-center gap-1.5">
              <label className="sr-only" htmlFor="calendar-month">Month</label>
              <select id="calendar-month" value={visibleMonth.getMonth()} onChange={event => setVisibleMonth(new Date(visibleMonth.getFullYear(), Number(event.target.value), 1))} className="rounded-lg border-0 bg-blue-50/70 px-2 py-1.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-blue-200">
                {months.map((month, index) => <option key={month} value={index}>{month}</option>)}
              </select>
              <label className="sr-only" htmlFor="calendar-year">Year</label>
              <select id="calendar-year" value={visibleMonth.getFullYear()} onChange={event => setVisibleMonth(new Date(Number(event.target.value), visibleMonth.getMonth(), 1))} className="rounded-lg border-0 bg-blue-50/70 px-2 py-1.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-blue-200">
                {years.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
            </div>
            <button type="button" onClick={() => setVisibleMonth(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1))} aria-label="Next month" className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-[#2563EB]"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <span key={day} className="py-2">{day}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-y-1">
            {calendarDays.map(day => {
              const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
              const today = new Date();
              const isToday = day.getFullYear() === today.getFullYear() && day.getMonth() === today.getMonth() && day.getDate() === today.getDate();
              const isSelected = iso === selectedIso;
              const disabled = Boolean(minimumIso && iso < minimumIso);
              const inMonth = day.getMonth() === visibleMonth.getMonth();
              return (
                <button key={iso} type="button" disabled={disabled} onClick={() => chooseDate(day)} aria-pressed={isSelected} className={`mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-xs transition ${isSelected ? 'bg-[#2563EB] font-semibold text-white shadow-md shadow-blue-200' : isToday ? 'border border-blue-300 font-semibold text-[#2563EB]' : inMonth ? 'text-slate-700 hover:bg-blue-50 hover:text-[#2563EB]' : 'text-slate-300 hover:bg-slate-50'} disabled:cursor-not-allowed disabled:text-slate-200 disabled:hover:bg-transparent`}>
                  {day.getDate()}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex justify-between border-t border-slate-100 pt-3">
            <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-50">Clear</button>
            <button type="button" onClick={() => { const today = new Date(); if (!minimumIso || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}` >= minimumIso) chooseDate(today); }} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-blue-50">Today</button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
const isEligibleEmployee = user => {
  const role = String(user.role || '').toLowerCase();
  if (role !== 'employee' || user.deletedAt) return false;
  const statuses = [user.accountStatus, user.status].filter(Boolean).map(value => String(value).trim().toLowerCase());
  if (statuses.some(value => value === 'archived' || value === 'inactive' || value.includes('inactive'))) return false;
  if (user.isActive === false) return false;
  if (user.isActive === true) return true;
  return statuses.includes('active');
};

export default function CreateProjectModal({ token, onClose, onCreated }) {
  const [users, setUsers] = useState([]);
  const [employeesState, setEmployeesState] = useState('loading');
  const [employeesError, setEmployeesError] = useState('');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [lead, setLead] = useState('');
  const [members, setMembers] = useState([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [startDate, setStartDate] = useState(() => formatDateInput(new Date()));
  const [endDate, setEndDate] = useState('');
  const [priority, setPriority] = useState('High');
  const [methodology, setMethodology] = useState('Scrum');
  const [status] = useState('Active');
  const [projectColor] = useState('from-indigo-500 to-purple-500');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [keyManual, setKeyManual] = useState(false);

  const loadEmployees = useCallback(async (signal) => {
    setEmployeesState('loading');
    setEmployeesError('');
    try {
      const response = await fetch(`${API_BASE}/users`, {
        headers: { Authorization: `Bearer ${token}` },
        signal
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load employees.');
      const records = Array.isArray(payload) ? payload : payload?.users;
      if (!Array.isArray(records)) throw new Error('The employee API returned an unexpected response.');
      const eligible = records.filter(isEligibleEmployee);
      setUsers(eligible);
      setEmployeesState(eligible.length ? 'ready' : 'empty');
    } catch (loadError) {
      if (loadError.name === 'AbortError') return;
      setUsers([]);
      setEmployeesError(loadError.message || 'Unable to load employees.');
      setEmployeesState('error');
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => loadEmployees(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadEmployees]);

  const generateKeyFromName = (projectName) => {
    if (!projectName.trim()) return '';
    const words = projectName.trim().split(/\s+/);
    if (words.length >= 2) {
      return words.map(w => w[0]).join('').toUpperCase().slice(0, 5);
    }
    return projectName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'PRJ';
  };

  const handleNameChange = (e) => {
    const val = e.target.value;
    setName(val);
    if (!keyManual) {
      setKey(generateKeyFromName(val));
    }
  };

  const handleKeyChange = (e) => {
    setKey(e.target.value.toUpperCase());
    setKeyManual(true);
  };

  const handleLeadChange = (e) => {
    const newLead = e.target.value;
    setLead(newLead);
    setMembers(prev => newLead && !prev.includes(newLead) ? [...prev, newLead] : prev);
  };

  const handleMemberToggle = (userId) => {
    if (userId === lead) return;
    if (members.includes(userId)) {
      setMembers(members.filter(id => id !== userId));
    } else {
      setMembers([...members, userId]);
    }
  };

  const filteredMembers = users.filter(u =>
    String(u.name || '').toLowerCase().includes(memberSearch.toLowerCase()) ||
    String(u.email || '').toLowerCase().includes(memberSearch.toLowerCase()) ||
    String(u.designation || '').toLowerCase().includes(memberSearch.toLowerCase())
  );

  const parsedStartDate = parseDisplayDate(startDate);
  const parsedEndDate = parseDisplayDate(endDate);
  const formIsValid = Boolean(
    employeesState === 'ready' && name.trim() && /^[A-Z0-9]{2,5}$/.test(key.trim().toUpperCase()) &&
    description.trim() && lead && users.some(user => String(user._id) === String(lead)) &&
    parsedStartDate && parsedEndDate && parsedStartDate <= parsedEndDate
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!formIsValid) {
      const msg = 'Complete all required fields with a valid project key and dates (DD/MM/YYYY).';
      setError(msg);
      toast.warning(msg);
      return;
    }

    const finalMembers = [...new Set([...members, lead])];

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          key: key.toUpperCase().trim(),
          description: description.trim(),
          lead,
          members: finalMembers,
          startDate: parsedStartDate,
          endDate: parsedEndDate,
          priority,
          methodology,
          status,
          projectColor
        })
      });
      const data = await res.json();

      if (res.ok) {
        toast.success('Project created successfully!');
        await onCreated();
        onClose();
      } else {
        const msg = data.error || 'Failed to create project.';
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error creating project. Please try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-8 py-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <Briefcase className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Create New Project</h3>
            <p className="text-xs text-[#475569]">Configure multi-project initiatives, leads, and methodology.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-8 py-5">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label>
                <span className={labelClass}>Project Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={handleNameChange}
                  className={inputClass}
                  placeholder="e.g. Kaizen Cloud OS"
                />
              </label>
            </div>
            <div>
              <label>
                <span className={labelClass}>Project Key *</span>
                <input
                  type="text"
                  required
                  maxLength="5"
                  value={key}
                  onChange={handleKeyChange}
                  className={`${inputClass} uppercase font-mono`}
                  placeholder="KGS"
                />
              </label>
            </div>
          </div>

          <div>
            <label>
              <span className={labelClass}>Description *</span>
              <textarea
                rows="2"
                required
                value={description}
                onChange={e => setDescription(e.target.value)}
                className={inputClass}
                placeholder="Next-gen multi-tenant enterprise architecture..."
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label>
                <span className={labelClass}>Project Lead *</span>
                <select
                  required
                  value={lead}
                  onChange={handleLeadChange}
                  className={inputClass}
                  disabled={employeesState !== 'ready'}
                >
                  <option value="" disabled>
                    {employeesState === 'loading' ? 'Loading employees…' : employeesState === 'error' ? 'Employees unavailable' : employeesState === 'empty' ? 'No active employees' : 'Select Project Lead'}
                  </option>
                  {users.map(u => (
                    <option key={u._id} value={u._id}>
                      {u.name} {u.designation ? `(${u.designation})` : ''}
                    </option>
                  ))}
                </select>
                {employeesState === 'loading' && <p className="mt-1.5 text-xs text-slate-500" role="status">Loading active employees…</p>}
                {employeesState === 'empty' && <p className="mt-1.5 text-xs text-amber-700" role="status">No active employees are available for project assignment.</p>}
                {employeesState === 'error' && (
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-rose-700" role="alert">
                    <span>{employeesError}</span>
                    <button type="button" onClick={() => loadEmployees()} className="shrink-0 font-semibold underline">Retry</button>
                  </div>
                )}
              </label>
            </div>
            <div>
              <label>
                <span className={labelClass}>Methodology</span>
                <select
                  value={methodology}
                  onChange={e => setMethodology(e.target.value)}
                  className={inputClass}
                >
                  <option value="Scrum">Scrum</option>
                  <option value="Kanban">Kanban</option>
                </select>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <CalendarDatePicker
                label="Start Date *"
                value={startDate}
                onChange={nextDate => {
                  setStartDate(nextDate);
                  const nextIso = parseDisplayDate(nextDate);
                  if (parsedEndDate && nextIso && parsedEndDate < nextIso) setEndDate('');
                }}
              />
            </div>
            <div>
              <CalendarDatePicker label="Expected End Date *" value={endDate} onChange={setEndDate} minDate={startDate} />
              {parsedStartDate && parsedEndDate && parsedStartDate > parsedEndDate && <p className="mt-1 text-xs text-rose-600">End date must be on or after the start date.</p>}
            </div>
            <div>
              <label>
                <span className={labelClass}>Priority</span>
                <select
                  value={priority}
                  onChange={e => setPriority(e.target.value)}
                  className={inputClass}
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className={labelClass}>Project Members (Multi-select)</span>
              <span className="text-[11px] text-slate-400 font-medium">Project Lead is auto-included</span>
            </div>
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={e => setMemberSearch(e.target.value)}
                  placeholder="Search members by name, email or role..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <div className="rounded-xl border border-slate-300 bg-slate-50/50 p-3 max-h-40 overflow-y-auto grid grid-cols-2 gap-2">
                {employeesState === 'loading' && <p className="col-span-2 py-3 text-center text-xs text-slate-500" role="status">Loading active employees…</p>}
                {employeesState === 'empty' && <p className="col-span-2 py-3 text-center text-xs text-slate-500">No active employees available.</p>}
                {employeesState === 'error' && <p className="col-span-2 py-3 text-center text-xs text-rose-700">Employee list could not be loaded.</p>}
                {employeesState === 'ready' && filteredMembers.length === 0 && <p className="col-span-2 py-3 text-center text-xs text-slate-500">No employees match this search.</p>}
                {filteredMembers.map(u => {
                  const isLead = String(u._id) === String(lead);
                  return (
                    <label key={u._id} className={`flex items-center space-x-2 text-xs font-medium text-[#0F172A] ${isLead ? 'opacity-85 cursor-not-allowed' : 'cursor-pointer hover:text-[#2563EB]'}`}>
                      <input
                        type="checkbox"
                        checked={isLead || members.some(id => String(id) === String(u._id))}
                        disabled={isLead}
                        onChange={() => handleMemberToggle(u._id)}
                        className="rounded border-slate-300 text-[#2563EB] focus:ring-0 disabled:opacity-60"
                      />
                      <span className="truncate">
                        {u.name} {isLead && <span className="text-[10px] text-blue-600 font-bold ml-1">(Lead)</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          </div>

          <div className="flex shrink-0 justify-end gap-3 border-t border-slate-200 bg-white px-8 py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !formIsValid}
              className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition cursor-pointer shadow-sm"
            >
              {submitting ? 'Creating Project…' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
