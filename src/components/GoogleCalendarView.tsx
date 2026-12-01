import React, { useMemo, useState } from 'react';
import {
  Activity, CalendarDays, ChevronLeft, ChevronRight, Clock3, GraduationCap,
  Hotel, Package, Plane, RefreshCw, Waves,
} from 'lucide-react';
import type { CourseSession, CustomerRequest, DailyActivity, Invoice, InvoiceItem, Student } from '../types';

type PlannerCategory = 'courses' | 'training' | 'packages' | 'activities' | 'accommodation' | 'transfers' | 'other';
type PlannerView = 'month' | 'week' | 'day';
type PlannerEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  time?: string | null;
  category: PlannerCategory;
  detail: string;
};

const categoryMeta: Record<PlannerCategory, { label: string; color: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  courses: { label: 'Courses', color: '#15803D', icon: GraduationCap },
  training: { label: 'Training', color: '#0E7490', icon: Waves },
  packages: { label: 'Packages', color: '#6D28D9', icon: Package },
  activities: { label: 'Activities', color: '#0369A1', icon: Activity },
  accommodation: { label: 'Accommodation', color: '#4338CA', icon: Hotel },
  transfers: { label: 'Airport Transfer', color: '#C2410C', icon: Plane },
  other: { label: 'Other ERP services', color: '#475569', icon: CalendarDays },
};
const categories = Object.keys(categoryMeta) as PlannerCategory[];
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = (value?: string | null) => /^\d{4}-\d{2}-\d{2}/.test(value || '') ? (value as string).slice(0, 10) : '';
const atNoon = (date: string) => new Date(`${date}T12:00:00`);
const shiftDate = (date: Date, days: number) => { const next = new Date(date); next.setDate(next.getDate() + days); return next; };
const startOfWeek = (date: Date) => shiftDate(date, -date.getDay());
const monthTitle = (date: Date) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(date);
const fullDate = (date: string) => new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(atNoon(date));
const shortDate = (date: string) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(atNoon(date));
const weekday = (date: Date) => new Intl.DateTimeFormat('en', { weekday: 'short' }).format(date);
const formatTime = (time?: string | null) => {
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return '';
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};
const isActiveStatus = (status: string) => !['cancelled', 'cancelled_weather', 'rejected'].includes(status.toLowerCase());
const eventTouchesDate = (event: PlannerEvent, date: string) => event.start <= date && event.end >= date;
const eventSort = (left: PlannerEvent, right: PlannerEvent) => (left.time || '00:00').localeCompare(right.time || '00:00') || left.title.localeCompare(right.title);

interface Props {
  sessions: CourseSession[];
  activities: DailyActivity[];
  students: Student[];
  invoices: Invoice[];
  customerRequests: CustomerRequest[];
}

export const GoogleCalendarView: React.FC<Props> = ({ sessions, activities, students, invoices, customerRequests }) => {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [view, setView] = useState<PlannerView>('month');
  const [enabled, setEnabled] = useState<Record<PlannerCategory, boolean>>(() => Object.fromEntries(categories.map((category) => [category, true])) as Record<PlannerCategory, boolean>);

  const events = useMemo<PlannerEvent[]>(() => {
    const records: PlannerEvent[] = [];
    const studentById = new Map(students.map((student) => [student.id, student]));

    sessions.filter((session) => session.status !== 'cancelled').forEach((session) => {
      const start = parseDate(session.start_date);
      const end = parseDate(session.end_date) || start;
      if (!start) return;
      records.push({
        id: `session-${session.id}`, title: session.course_title || 'Course session', start, end,
        category: 'courses', detail: [session.instructor_name, session.location, session.enrolled_count ? `${session.enrolled_count} enrolled` : ''].filter(Boolean).join(' · '),
      });
    });

    activities.filter((activity) => isActiveStatus(activity.status)).forEach((activity) => {
      const date = parseDate(activity.activity_date);
      if (!date) return;
      const category: PlannerCategory = activity.activity_type.toLowerCase().includes('train') || activity.activity_type.toLowerCase().includes('depth') ? 'training' : 'activities';
      records.push({
        id: `activity-${activity.id}`, title: activity.title, start: date, end: date, time: activity.start_time,
        category, detail: [activity.end_time ? `Until ${formatTime(activity.end_time)}` : '', activity.location, activity.lead_instructor_name].filter(Boolean).join(' · '),
      });
    });

    const billById = new Map<string, Invoice>(invoices.map((invoice) => [invoice.id, invoice]));
    customerRequests.forEach((request) => { if (!billById.has(request.id)) billById.set(request.id, request); });
    Array.from(billById.values()).filter((request) => request.status !== 'cancelled').forEach((request) => {
      const student = studentById.get(request.student_id);
      const customerName = [request.first_name, request.last_name].filter(Boolean).join(' ') || (student ? `${student.first_name} ${student.last_name}` : 'Customer');
      (request.items || []).forEach((item: InvoiceItem) => {
        const category: PlannerCategory = item.category === 'course' ? 'courses'
          : item.category === 'training' || item.category === 'workshop' ? 'training'
            : item.category === 'package' ? 'packages'
              : item.category === 'activity' ? 'activities'
                : item.category === 'accommodation' ? 'accommodation'
                  : 'other';
        const start = item.category === 'accommodation' ? parseDate(item.check_in_date) : parseDate(item.service_start_date);
        const end = item.category === 'accommodation' ? (parseDate(item.check_out_date) || start) : start;
        if (!start) return;
        records.push({
          id: `invoice-item-${item.id || `${request.id}-${item.description}`}`, title: item.description,
          start, end, time: item.service_start_time,
          category,
          detail: [customerName, item.category === 'accommodation' ? student?.hotel_name : '', item.category === 'accommodation' ? `Check-out ${shortDate(end)}` : ''].filter(Boolean).join(' · '),
        });
      });
    });

    students.forEach((student) => {
      const name = `${student.first_name} ${student.last_name}`.trim();
      (student.activities || []).filter((activity) => isActiveStatus(activity.status)).forEach((activity, index) => {
        const start = parseDate(activity.start_date);
        if (!start) return;
        const end = parseDate(activity.end_date) || start;
        const alreadyShown = records.some((record) => record.category === 'courses' && record.start === start && record.title.toLowerCase() === activity.title.toLowerCase());
        if (!alreadyShown) records.push({ id: `student-activity-${student.id}-${index}`, title: activity.title, start, end, category: 'courses', detail: name });
      });

      if (student.needs_accommodation && student.arrival_date && student.departure_date) {
        const start = parseDate(student.arrival_date);
        const end = parseDate(student.departure_date);
        const alreadyShown = records.some((record) => record.category === 'accommodation' && record.detail.includes(name) && record.start === start);
        if (start && end && !alreadyShown) records.push({ id: `student-stay-${student.id}`, title: student.hotel_name || 'Accommodation stay', start, end, category: 'accommodation', detail: name });
      }

      const transferRequested = Boolean(student.needs_airport_transfer) || ['required', 'arranged'].includes(student.transfer_status || '');
      const flightDateTime = student.flight_arrival_at || '';
      const transferDate = parseDate(flightDateTime) || parseDate(student.arrival_date);
      const transferTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(flightDateTime) ? flightDateTime.slice(11, 16) : null;
      if (transferRequested && transferDate) {
        records.push({
          id: `transfer-${student.id}`, title: `${name} · Airport pickup`, start: transferDate, end: transferDate, time: transferTime,
          category: 'transfers', detail: [student.flight_number, student.airline_name, student.assigned_driver ? `Driver ${student.assigned_driver}` : '', student.transfer_status === 'arranged' ? 'Arranged' : ''].filter(Boolean).join(' · ') || 'Transfer time or flight details not set',
        });
      }
    });

    return records.sort((left, right) => left.start.localeCompare(right.start) || eventSort(left, right));
  }, [sessions, activities, students, invoices, customerRequests]);

  const monthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
  const monthGridStart = startOfWeek(monthStart);
  const monthDays = Array.from({ length: 42 }, (_, index) => shiftDate(monthGridStart, index));
  const weekDays = Array.from({ length: 7 }, (_, index) => shiftDate(startOfWeek(currentDate), index));
  const visibleStart = view === 'month' ? localDate(monthGridStart) : view === 'week' ? localDate(weekDays[0]) : localDate(currentDate);
  const visibleEnd = view === 'month' ? localDate(monthDays[41]) : view === 'week' ? localDate(weekDays[6]) : localDate(currentDate);
  const eventsInView = events.filter((event) => event.end >= visibleStart && event.start <= visibleEnd);
  const filteredEvents = eventsInView.filter((event) => enabled[event.category]);
  const eventsForDay = (date: string) => filteredEvents.filter((event) => eventTouchesDate(event, date)).sort(eventSort);

  const movePeriod = (amount: number) => setCurrentDate((date) => view === 'month'
    ? new Date(date.getFullYear(), date.getMonth() + amount, 1)
    : shiftDate(date, amount * (view === 'week' ? 7 : 1)));
  const goToday = () => setCurrentDate(new Date());
  const title = view === 'month' ? monthTitle(currentDate) : view === 'week'
    ? `${shortDate(localDate(weekDays[0]))} – ${shortDate(localDate(weekDays[6]))}, ${currentDate.getFullYear()}`
    : fullDate(localDate(currentDate));
  const toggleCategory = (category: PlannerCategory) => setEnabled((value) => ({ ...value, [category]: !value[category] }));
  const setAllCategories = (value: boolean) => setEnabled(Object.fromEntries(categories.map((category) => [category, value])) as Record<PlannerCategory, boolean>);
  const countForCategory = (category: PlannerCategory) => eventsInView.filter((event) => event.category === category).length;
  const selectDay = (date: Date) => { setCurrentDate(date); setView('day'); };
  const renderEvent = (event: PlannerEvent, compact = false) => {
    const Icon = categoryMeta[event.category].icon;
    return <button key={event.id} type="button" onClick={() => { setCurrentDate(atNoon(event.start)); setView('day'); }} title={`${formatTime(event.time)} ${event.title}${event.detail ? ` · ${event.detail}` : ''}`} className={`flex w-full min-w-0 items-start gap-1.5 rounded-md border border-white/10 px-2 py-1 text-left text-[11px] leading-4 text-white shadow-sm transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white ${compact ? 'min-h-6' : 'min-h-10'}`} style={{ backgroundColor: categoryMeta[event.category].color }}>
      {event.time && <span className="shrink-0 font-semibold">{formatTime(event.time)}</span>}
      {!event.time && !compact && <Icon size={13} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <span className="min-w-0"><span className="block truncate font-semibold">{event.title}</span>{!compact && event.detail && <span className="block truncate text-white/80">{event.detail}</span>}</span>
    </button>;
  };

  return <main className="mx-auto w-full max-w-[1700px] p-3 sm:p-5">
    <section aria-label="Planner calendar" className="overflow-hidden rounded-2xl border border-slate-700 bg-[#111a2b] text-slate-100 shadow-xl">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-500/15 text-blue-300"><CalendarDays size={21} aria-hidden="true" /></div><div><h1 className="text-xl font-bold text-white sm:text-2xl">Planner</h1><p className="text-xs text-slate-400 sm:text-sm">Customer bookings, training, stays, and transfers in one calendar</p></div></div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={goToday} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 px-3 text-sm font-medium text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">Today</button>
          <button type="button" aria-label="Previous period" onClick={() => movePeriod(-1)} className="grid h-10 w-10 place-items-center rounded-lg border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"><ChevronLeft size={18} /></button>
          <button type="button" aria-label="Next period" onClick={() => movePeriod(1)} className="grid h-10 w-10 place-items-center rounded-lg border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"><ChevronRight size={18} /></button>
          <h2 aria-live="polite" className="min-w-44 px-2 text-center text-sm font-semibold text-white sm:min-w-52 sm:text-base">{title}</h2>
          <div role="group" aria-label="Calendar view" className="flex rounded-lg border border-slate-700 bg-slate-900 p-1">
            {(['month', 'week', 'day'] as const).map((option) => <button key={option} type="button" aria-pressed={view === option} onClick={() => setView(option)} className={`min-h-8 rounded-md px-3 text-xs font-semibold capitalize transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${view === option ? 'bg-blue-600 text-white shadow' : 'text-slate-300 hover:bg-slate-800'}`}>{option}</button>)}
          </div>
        </div>
      </header>

      <div className="flex min-h-[640px]">
        <aside aria-label="Calendar categories" className="hidden w-64 shrink-0 flex-col border-r border-slate-700 bg-[#0d1524] p-4 lg:flex">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-slate-200">Calendars</h2><CalendarDays size={16} className="text-slate-500" aria-hidden="true" /></div>
          <div className="mb-3 flex gap-2 text-[11px]"><button type="button" onClick={() => setAllCategories(true)} className="rounded px-2 py-1 text-blue-300 hover:bg-slate-800">Show all</button><button type="button" onClick={() => setAllCategories(false)} className="rounded px-2 py-1 text-slate-400 hover:bg-slate-800">Hide all</button></div>
          <ul className="space-y-1">{categories.map((category) => {
            const Icon = categoryMeta[category].icon;
            return <li key={category}><button type="button" aria-pressed={enabled[category]} onClick={() => toggleCategory(category)} className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${enabled[category] ? 'text-slate-200' : 'text-slate-500'}`}><span className="h-3 w-3 shrink-0 rounded-sm border border-white/20" style={{ backgroundColor: enabled[category] ? categoryMeta[category].color : 'transparent' }} /><Icon size={15} className="shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{categoryMeta[category].label}</span><span className="tabular-nums text-slate-500">{countForCategory(category)}</span></button></li>;
          })}</ul>
          <div className="mb-4 mt-6 rounded-xl border border-slate-700 bg-slate-800/40 p-3">
            <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold text-slate-200">{monthTitle(currentDate)}</h3><div className="flex gap-1"><button type="button" aria-label="Previous month in mini calendar" onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"><ChevronLeft size={14} /></button><button type="button" aria-label="Next month in mini calendar" onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"><ChevronRight size={14} /></button></div></div>
            <div className="mb-1 grid grid-cols-7 text-center text-[9px] font-medium text-slate-500">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
            <div className="grid grid-cols-7">{monthDays.map((date) => {
              const dateKey = localDate(date);
              const selected = dateKey === localDate(currentDate);
              const hasEvents = eventsForDay(dateKey).length > 0;
              return <button key={dateKey} type="button" aria-label={`Select ${fullDate(dateKey)}${hasEvents ? ', has events' : ''}`} aria-pressed={selected} onClick={() => selectDay(date)} className={`relative grid h-7 place-items-center rounded-md text-[10px] ${date.getMonth() === currentDate.getMonth() ? 'text-slate-300' : 'text-slate-600'} ${selected ? 'bg-blue-600 font-semibold text-white' : 'hover:bg-slate-700'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400`}>{date.getDate()}{hasEvents && <span aria-hidden="true" className="absolute bottom-0.5 h-1 w-1 rounded-full bg-cyan-300" />}</button>;
            })}</div>
          </div>
          <div className="mt-auto rounded-xl border border-slate-700 bg-slate-800/60 p-3"><p className="text-xs font-semibold text-slate-200">Automatic scheduling</p><p className="mt-1 text-[11px] leading-5 text-slate-400">Save a service date and optional start time in the customer row. Accommodation and airport transfers use the customer’s travel details.</p><p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500"><RefreshCw size={12} aria-hidden="true" />Events update from saved ERP records</p></div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="flex gap-2 overflow-x-auto border-b border-slate-700 bg-[#0d1524] p-3 lg:hidden">{categories.map((category) => <button key={category} type="button" aria-pressed={enabled[category]} onClick={() => toggleCategory(category)} className={`flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-medium ${enabled[category] ? 'border-slate-600 bg-slate-800 text-slate-100' : 'border-slate-800 text-slate-500'}`}><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: enabled[category] ? categoryMeta[category].color : '#334155' }} />{categoryMeta[category].label}</button>)}</div>

          {view === 'month' && <div className="overflow-x-auto">
            <div className="min-w-[740px]">
              <div className="grid grid-cols-7 border-b border-slate-700 bg-[#141f32]">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div key={day} className="py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">{day}</div>)}</div>
              <div className="grid grid-cols-7">{monthDays.map((date) => {
                const dateKey = localDate(date);
                const dayEvents = eventsForDay(dateKey);
                const inMonth = date.getMonth() === currentDate.getMonth();
                const today = dateKey === localDate(new Date());
                return <div key={dateKey} className={`min-h-[124px] border-b border-r border-slate-700/80 p-1.5 sm:min-h-[142px] sm:p-2 ${inMonth ? 'bg-[#111a2b]' : 'bg-[#0d1524]'} ${today ? 'shadow-[inset_0_0_0_1px_#3b82f6]' : ''}`}>
                  <button type="button" onClick={() => selectDay(date)} aria-label={`Open ${fullDate(dateKey)}`} className={`mb-1 grid h-7 w-7 place-items-center rounded-full text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${today ? 'bg-blue-600 text-white' : inMonth ? 'text-slate-200 hover:bg-slate-700' : 'text-slate-600 hover:bg-slate-800'}`}>{date.getDate()}</button>
                  <div className="space-y-1">{dayEvents.slice(0, 3).map((event) => renderEvent(event, true))}{dayEvents.length > 3 && <button type="button" onClick={() => selectDay(date)} className="px-1 text-[10px] font-medium text-blue-300 hover:underline">+ {dayEvents.length - 3} more</button>}</div>
                </div>;
              })}</div>
            </div>
          </div>}

          {view === 'week' && <div className="overflow-x-auto"><div className="grid min-w-[860px] grid-cols-7">
            {weekDays.map((date) => {
              const dateKey = localDate(date);
              const dayEvents = eventsForDay(dateKey);
              const today = dateKey === localDate(new Date());
              return <section key={dateKey} aria-label={fullDate(dateKey)} className={`min-h-[560px] border-r border-slate-700 last:border-0 ${today ? 'bg-blue-950/10' : ''}`}>
                <button type="button" onClick={() => selectDay(date)} className={`flex min-h-16 w-full flex-col items-center justify-center border-b border-slate-700 ${today ? 'text-blue-300' : 'text-slate-400'} hover:bg-slate-800/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400`}><span className="text-[10px] uppercase">{weekday(date)}</span><span className={`mt-1 grid h-8 w-8 place-items-center rounded-full text-sm font-semibold ${today ? 'bg-blue-600 text-white' : 'text-slate-100'}`}>{date.getDate()}</span></button>
                <div className="space-y-2 p-1.5">{dayEvents.length ? dayEvents.map((event) => renderEvent(event)) : <div className="pt-5 text-center text-[10px] text-slate-600">No events</div>}</div>
              </section>;
            })}
          </div></div>}

          {view === 'day' && <section aria-label={`Events for ${fullDate(localDate(currentDate))}`} className="min-h-[560px] p-4 sm:p-6">
            <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-slate-300"><Clock3 size={16} className="text-blue-300" aria-hidden="true" />{eventsForDay(localDate(currentDate)).length} scheduled {eventsForDay(localDate(currentDate)).length === 1 ? 'event' : 'events'}</div>
            {eventsForDay(localDate(currentDate)).length === 0 ? <div className="grid min-h-[420px] place-items-center rounded-xl border border-dashed border-slate-700 text-center"><div><CalendarDays className="mx-auto h-9 w-9 text-slate-600" aria-hidden="true" /><p className="mt-3 text-sm font-medium text-slate-300">No events scheduled</p><p className="mt-1 text-xs text-slate-500">Saved customer dates, sessions, activities, and travel details appear here.</p></div></div> : <ol className="mx-auto max-w-3xl space-y-2">{eventsForDay(localDate(currentDate)).map((event) => <li key={event.id} className="grid grid-cols-[72px_minmax(0,1fr)] items-stretch gap-3"><div className="pt-3 text-right text-xs font-medium text-slate-400">{formatTime(event.time) || 'All day'}</div><div className="rounded-r-xl border-l-4 bg-slate-800/60 p-2" style={{ borderColor: categoryMeta[event.category].color }}>{renderEvent(event)}</div></li>)}</ol>}
          </section>}
          <footer aria-live="polite" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700 bg-[#0d1524] px-4 py-3 text-[11px] text-slate-400"><span>{filteredEvents.length} events in this view</span><span>Showing saved customer and ERP schedules</span></footer>
        </div>
      </div>
    </section>
  </main>;
};
