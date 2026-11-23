import { useState } from 'react';
import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { addUnavailable, removeUnavailable, updateSettings } from '@/lib/actions';
import { levelDef, effectiveLevel, isDayOff } from '@/lib/plan';
import { addDays, todayStr } from '@/lib/id';
import type { Settings } from '@/lib/types';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/**
 * Real study capacity: minutes per weekday, preferred session length, and unavailable periods.
 * Every plan, quota and review capacity is derived from this.
 */
export function AvailabilityCard({ s }: { s: Settings }) {
  const today = todayStr();
  // Until set, show what the level system has been assuming, so switching changes nothing unexpectedly.
  const assumed = ORDER.map(() => 0);
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const wd = new Date(`${date}T12:00:00`).getDay();
    const def = levelDef(effectiveLevel(s, date));
    assumed[wd] = isDayOff(s, date) ? def.dayOff : def.weekday;
  }
  const minutes = s.availability?.weekdayMinutes ?? assumed;
  const session = s.availability?.sessionMinutes ?? 45;
  const weekly = minutes.reduce((a, b) => a + b, 0);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');

  const set = (wd: number, v: number) => {
    const next = [...minutes];
    next[wd] = Math.max(0, Math.min(720, Math.round(v)));
    updateSettings({ availability: { weekdayMinutes: next, sessionMinutes: session } });
  };
  const upcoming = (s.unavailable ?? []).filter((u) => u.to >= addDays(today, -30));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Study time</CardTitle>
        <p className="text-xs text-base-400 mt-1 leading-relaxed">
          Minutes you can realistically study each weekday. Plans, daily learning and review capacity all come from this.
          {!s.availability && ' Currently derived from your level; editing makes it yours.'}
        </p>
      </CardHeader>
      <CardContent className="pt-3 space-y-4">
        <div className="grid grid-cols-7 gap-1.5">
          {ORDER.map((wd) => (
            <label key={wd} className="text-center">
              <span className="block text-[10.5px] text-base-400 mb-1">{DAYS[wd]}</span>
              <Input
                type="number"
                inputMode="numeric"
                value={minutes[wd]}
                onChange={(e) => set(wd, Number(e.target.value) || 0)}
                className="h-10 px-1 text-center text-sm tabular-nums"
                aria-label={`${DAYS[wd]} minutes`}
              />
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-base-400">
            {Math.round(weekly / 6) / 10}h a week · preferred session
          </p>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              inputMode="numeric"
              value={session}
              onChange={(e) => updateSettings({ availability: { weekdayMinutes: minutes, sessionMinutes: Math.max(10, Number(e.target.value) || 45) } })}
              className="h-9 w-16 px-1 text-center text-sm"
              aria-label="Session minutes"
            />
            <span className="text-xs text-base-400">min</span>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold text-base-100 flex items-center gap-2">
            <CalendarOff size={15} className="text-base-400" /> Unavailable
          </p>
          <p className="text-[11px] text-base-500">Illness, holidays, busy weeks. No targets on these days, streaks are protected, and the plan works around them.</p>
          {upcoming.map((u) => (
            <div key={u.id} className="flex items-center gap-2 rounded-lg bg-base-850 border border-base-800 px-3 py-2">
              <span className="text-sm text-base-100 flex-1">
                {u.reason} <span className="text-base-400 text-xs">· {u.from === u.to ? nice(u.from) : `${nice(u.from)} – ${nice(u.to)}`}</span>
              </span>
              <button onClick={() => removeUnavailable(s, u.id)} className="text-base-500 hover:text-danger" aria-label="Remove">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
          </div>
          <div className="flex gap-2">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (e.g. Holiday)" />
            <Button
              variant="secondary"
              onClick={async () => {
                if (!from) return;
                await addUnavailable(s, from, to || from, reason);
                setReason('');
              }}
            >
              <Plus size={15} /> Add
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
