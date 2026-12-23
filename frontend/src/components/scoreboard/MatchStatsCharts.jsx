import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { BarChart3, TrendingUp } from 'lucide-react';
import { EmptyState } from '../common/States.jsx';

export function MatchStatsCharts({ scorecard }) {
  const overSummaries = scorecard?.current?.overSummaries || [];
  const current = scorecard?.current;

  if (!overSummaries.length) {
    return (
      <div className="card">
        <EmptyState
          title="Statistics will appear after the first over"
          description="Live runs per over, run rate progression, and boundary counts populate automatically from stored deliveries."
          icon={BarChart3}
        />
      </div>
    );
  }

  const statCards = [
    { label: 'Total Runs', value: current?.totalRuns ?? 0 },
    { label: 'Run Rate', value: Number(current?.runRate ?? 0).toFixed(2) },
    { label: 'Fours', value: current?.fours ?? 0 },
    { label: 'Sixes', value: current?.sixes ?? 0 },
    { label: 'Dot Balls', value: current?.dots ?? 0 },
    { label: 'Extras', value: current?.extraRuns ?? 0 },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className="card p-3.5 text-center">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              {s.label}
            </div>
            <div className="mt-1 text-2xl font-mono font-bold text-white">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-pitch-400" />
            <h3 className="text-sm font-bold text-white">Runs per Over</h3>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overSummaries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1c2a47" />
                <XAxis dataKey="over" stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `O${v}`} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0b1220',
                    borderColor: '#26385e',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="runs" name="Runs" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">Run Rate Progression</h3>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={overSummaries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1c2a47" />
                <XAxis dataKey="over" stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `O${v}`} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0b1220',
                    borderColor: '#26385e',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="runRate"
                  name="Run Rate"
                  stroke="#38bdf8"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
