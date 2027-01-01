import React from 'react';
import { CalendarCheck } from 'lucide-react';

interface AttendanceLegendFooterProps {
  isEn: boolean;
}

export const AttendanceLegendFooter: React.FC<AttendanceLegendFooterProps> = ({ isEn }) => {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-5 gap-y-2 no-print">
      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
        <CalendarCheck className="h-4 w-4 text-teal-700" />
        {isEn ? 'Attendance Codes & Color Legend:' : 'হাজিরা কোড ও রঙ নির্দেশিকা:'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-emerald-300 bg-emerald-100" />
        <strong>{isEn ? 'P / IN-OUT' : 'P / ইন-আউট'}</strong> ={' '}
        {isEn ? 'Present (On Time)' : 'উপস্থিত (সময়মতো)'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-orange-300 bg-orange-100" />
        <strong>{isEn ? 'L<m> (e.g. L15)' : 'L<মি.> (যেমন L15)'}</strong> ={' '}
        {isEn ? 'Late (Orange)' : 'বিলম্ব (কমলা)'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-rose-300 bg-rose-100" />
        <strong>A</strong> = {isEn ? 'Absent' : 'অনুপস্থিত (Absent)'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-amber-300 bg-amber-100" />
        <strong>H</strong> = {isEn ? 'Half Day (0.5 day)' : 'অর্ধদিবস (০.৫ দিন)'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-sky-300 bg-sky-100" />
        <strong>W</strong> = {isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-indigo-300 bg-indigo-100" />
        <strong>L</strong> = {isEn ? 'Paid Leave (Indigo)' : 'সবেতন ছুটি (নীল)'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rounded-sm border border-violet-300 bg-violet-100" />
        <strong>G</strong> = {isEn ? 'Public Holiday' : 'সরকারি ছুটি'}
      </span>
    </div>
  );
};
