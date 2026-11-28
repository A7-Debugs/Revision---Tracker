import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Download, ExternalLink, Plus, Trash2, Upload } from 'lucide-react';
import { TopBar } from '@/components/layout/TopBar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toaster';
import { SectionTitle } from '@/components/viz/Visuals';
import { useData, type AppData } from '@/lib/useData';
import { deleteMock, deleteSession, repairCards, saveMock, updateSession, updateSettings } from '@/lib/actions';
import { exportJSON, importJSON, wipeAllData } from '@/lib/backup';
import { ensureSettings } from '@/lib/db';
import { activeExam, currentPhase, effectiveLevel, LEVELS, levelDef, minutesByDate, overdueCount, recommendLevel } from '@/lib/plan';
import { fmt, pct, shortDate } from '@/lib/analytics';
import { todayStr } from '@/lib/id';
import { CHAPTER_REQUIRED, KIND_LABEL, type Level, type MockKind, type MockResult } from '@/lib/types';
import { EXAMS, examOf, type ExamId } from '@/data/syllabus';
import type { ExamPlan } from '@/lib/types';
import { cn } from '@/lib/cn';
import { AvailabilityCard } from '@/components/study/AvailabilityCard';

const MOCK_LABEL: Record<MockKind, string> = {
  'chapter-quiz': 'Chapter quiz',
  'section-a': 'Section A (OT questions)',
  'section-b': 'Section B question',
  'full-mock': 'Full mock exam',
  'past-paper': 'Past paper',
};

export default function Me() {
  const d = useData();
  if (!d) return null;
  return (
    <div className="animate-fade-in">
      <TopBar title="Me" />
      <div className="px-4 py-3 space-y-4">
        <AvailabilityCard s={d.settings} />
        {/* Levels set targets until you enter your own availability; after that, availability is the source of truth. */}
        {!d.settings.availability && <LevelCard d={d} />}
        <Mocks d={d} />
        <StudyLog d={d} />
        <SettingsCard d={d} />
      </div>
    </div>
  );
}

function LevelCard({ d }: { d: AppData }) {
  const toast = useToast();
  const s = d.settings;
  const active = activeExam(s, d.today);
  const phase = currentPhase(s.exams[active], active, d.today);
  const eff = effectiveLevel(s, d.today);
  const rec = recommendLevel(s, minutesByDate(d.sessions), overdueCount(d.cards, d.today), d.today);

  const setLevel = async (l: Level) => {
    await updateSettings({ level: l, levelSince: d.today });
    toast(`Level ${l} — ${levelDef(l).name}`);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Study level</CardTitle>
          <Badge variant="accent">
            L{eff} · {levelDef(eff).name}
          </Badge>
        </div>
        {eff > s.level && (
          <p className="text-xs text-warn mt-1">
            {examOf(active).code} {phase.name} phase raises your floor to Level {phase.floor}. Your own level is {s.level}. Time to trade some gym sessions for revision.
          </p>
        )}
      </CardHeader>
      <CardContent className="pt-3 space-y-3">
        <div className={cn('rounded-xl border p-3', rec.status === 'level-up' ? 'border-accent/50 bg-accent-bg' : rec.status === 'ease-off' ? 'border-warn/40 bg-warn/10' : 'border-base-800 bg-base-850')}>
          <p className="text-sm font-semibold text-base-50">{rec.headline}</p>
          <p className="text-xs text-base-400 mt-0.5">{rec.detail}</p>
          {rec.criteria.length > 0 && (
            <div className="mt-2 space-y-1">
              {rec.criteria.map((c) => (
                <div key={c.label} className="flex items-center gap-2 text-xs">
                  {c.met ? <CheckCircle2 size={13} className="text-accent shrink-0" /> : <Circle size={13} className="text-base-500 shrink-0" />}
                  <span className="text-base-300 flex-1">{c.label}</span>
                  <span className="text-base-400 tabular-nums">{c.current}</span>
                </div>
              ))}
            </div>
          )}
          {rec.next && (
            <Button size="sm" className="mt-3" variant={rec.status === 'level-up' ? 'primary' : 'secondary'} onClick={() => setLevel(rec.next!)}>
              Apply Level {rec.next}
            </Button>
          )}
        </div>

        <div className="space-y-1.5">
          {LEVELS.map((l) => (
            <button
              key={l.level}
              onClick={() => l.level !== s.level && setLevel(l.level)}
              className={cn('w-full text-left rounded-xl border px-3 py-2 transition-colors', l.level === s.level ? 'border-accent/50 bg-accent-bg' : 'border-base-800 bg-base-900')}
            >
              <div className="flex items-baseline justify-between">
                <span className={cn('text-sm font-semibold', l.level === s.level ? 'text-accent' : 'text-base-100')}>
                  L{l.level} · {l.name}
                </span>
                <span className="text-xs text-base-400 tabular-nums">
                  {l.weekday}m / {l.dayOff}m
                </span>
              </div>
              <p className="text-[11px] text-base-400">{l.summary}</p>
            </button>
          ))}
          <p className="text-[11px] text-base-500 px-1">
            Work day / day off targets. Half the target counts as a "minimum" day and keeps the streak going. Tap a level to set it manually.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

/** Results that are about one chapter must say which, or they can't feed chapter stats and weak flags. */
const MOCK_NEEDS_CHAPTER: MockKind[] = ['chapter-quiz', 'section-b'];

function Mocks({ d }: { d: AppData }) {
  const [editing, setEditing] = useState<MockResult | null | 'new'>(null);
  const list = [...d.mocks].reverse();
  return (
    <div>
      <SectionTitle
        right={
          <Button size="sm" variant="ghost" onClick={() => setEditing('new')}>
            <Plus size={14} /> Add
          </Button>
        }
      >
        {d.exam.code} mocks & quizzes
      </SectionTitle>
      {list.length === 0 ? (
        <p className="text-sm text-base-400 rounded-xl border border-dashed border-base-700 p-4 text-center">
          Log Study Hub chapter quizzes and mocks here. Tick the questions you missed and link them to subtopics, and the app will tell you what to re-study.
        </p>
      ) : (
        <div className="space-y-1.5">
          {list.map((m) => {
            const p = m.maxScore ? m.score / m.maxScore : null;
            const missingChapter = MOCK_NEEDS_CHAPTER.includes(m.kind) && !m.chapter;
            return (
              <div key={m.id} className="flex items-center gap-3 rounded-xl bg-base-900 border border-base-800 px-3 py-2.5">
                <button className="flex-1 min-w-0 text-left" onClick={() => setEditing(m)}>
                  <p className="text-sm font-medium text-base-50 truncate">{m.title || MOCK_LABEL[m.kind]}</p>
                  <p className="text-[11px] text-base-400">
                    {shortDate(m.date)} · {MOCK_LABEL[m.kind]}
                    {m.chapter ? ` · Ch ${m.chapter}` : ''}
                    {m.missed?.length ? ` · missed ${m.missed.map((x) => `Q${x.q}`).join(', ')}` : ''}
                    {missingChapter && <span className="text-warn"> · tap to set chapter</span>}
                  </p>
                </button>
                <span className={cn('text-sm font-bold tabular-nums', p === null ? 'text-base-400' : p >= 0.5 ? 'text-accent' : 'text-danger')}>{pct(p)}</span>
                <button onClick={() => deleteMock(m.id)} className="text-base-600 hover:text-danger" aria-label="Delete">
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <MockDialog d={d} editing={editing === 'new' ? null : editing} open={editing !== null} onOpenChange={(v) => !v && setEditing(null)} />
    </div>
  );
}

function MockDialog({ d, editing, open, onOpenChange }: { d: AppData; editing: MockResult | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<MockKind>('chapter-quiz');
  const [chapter, setChapter] = useState('none');
  const [score, setScore] = useState('');
  const [max, setMax] = useState('5');
  const [date, setDate] = useState(todayStr());
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [missed, setMissed] = useState<Map<number, string | null>>(new Map());

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setKind(editing.kind);
      setChapter(editing.chapter ? String(editing.chapter) : 'none');
      setScore(String(editing.score));
      setMax(String(editing.maxScore));
      setDate(editing.date);
      setTitle(editing.title);
      setNotes(editing.notes);
      setMissed(new Map((editing.missed ?? []).map((x) => [x.q, x.subtopicId])));
    } else {
      // Default to the chapter you learned most recently — usually the one whose quiz you just did.
      const last = [...d.states].filter((x) => x.learnedAt).sort((a, b) => a.learnedAt!.localeCompare(b.learnedAt!)).at(-1);
      const lastCh = last ? d.exam.subtopics.find((t) => t.id === last.id)?.chapter : undefined;
      setKind('chapter-quiz');
      setChapter(lastCh ? String(lastCh) : 'none');
      setScore('');
      setMax('5');
      setDate(todayStr());
      setTitle('');
      setNotes('');
      setMissed(new Map());
    }
  }, [open, editing, d]);

  const mx = Number(max);
  const sc = Number(score);
  const chapterObj = chapter === 'none' ? null : d.exam.chapterByNumber.get(Number(chapter));
  const subtopicOptions = chapterObj ? chapterObj.sections.flatMap((s) => s.subtopics).map((t) => ({ value: t.id, label: `${t.code} ${t.title}` })) : [];
  const needsChapter = MOCK_NEEDS_CHAPTER.includes(kind) && chapter === 'none';
  const canTick = mx > 0 && mx <= 40 && Number.isInteger(mx);
  const expectedMissed = score !== '' && Number.isInteger(mx - sc) ? mx - sc : null;

  const toggleQ = (q: number) =>
    setMissed((m) => {
      const n = new Map(m);
      if (n.has(q)) n.delete(q);
      else n.set(q, null);
      return n;
    });

  const save = async () => {
    if (!(mx > 0) || !(sc >= 0) || needsChapter) return;
    const list = [...missed.entries()].filter(([q]) => q <= mx).sort((a, b) => a[0] - b[0]).map(([q, subtopicId]) => ({ q, subtopicId }));
    const flagged = await saveMock({
      id: editing?.id,
      exam: d.exam.id,
      kind,
      chapter: chapter === 'none' ? null : Number(chapter),
      score: sc,
      maxScore: mx,
      date,
      title: title.trim(),
      notes: notes.trim(),
      missed: list,
    });
    toast(`Saved — ${Math.round((sc / mx) * 100)}%${flagged ? ` · ${flagged} subtopic${flagged > 1 ? 's' : ''} to re-study` : ''}`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={editing ? 'Edit result' : `Log a ${d.exam.code} result`}>
      <div className="space-y-3">
        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v as MockKind);
            if (v === 'full-mock' || v === 'past-paper') setMax('100');
          }}
          options={Object.entries(MOCK_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <div>
          <label className={cn('text-xs mb-1 block', needsChapter ? 'text-warn' : 'text-base-400')}>
            Chapter {MOCK_NEEDS_CHAPTER.includes(kind) ? '(required)' : '(optional)'}
          </label>
          <Select
            value={chapter}
            onValueChange={setChapter}
            options={[
              ...(MOCK_NEEDS_CHAPTER.includes(kind) ? [] : [{ value: 'none', label: 'Whole syllabus / mixed' }]),
              ...d.exam.chapters.map((c) => ({ value: String(c.number), label: `${c.number}. ${c.title}` })),
            ]}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-base-400 mb-1 block">Score</label>
            <Input type="number" inputMode="decimal" value={score} onChange={(e) => setScore(e.target.value)} placeholder="e.g. 3" />
          </div>
          <div>
            <label className="text-xs text-base-400 mb-1 block">Out of</label>
            <Input type="number" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
          </div>
        </div>

        {canTick && (
          <div>
            <label className="text-xs text-base-400 mb-1.5 block">
              Questions you got wrong{expectedMissed !== null && expectedMissed > 0 ? ` (${missed.size}/${expectedMissed} ticked)` : ''}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: mx }, (_, i) => i + 1).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => toggleQ(q)}
                  className={cn('h-8 min-w-8 px-2 rounded-lg text-xs font-semibold border tabular-nums', missed.has(q) ? 'bg-danger/20 border-danger/50 text-danger' : 'bg-base-850 border-base-700 text-base-300')}
                >
                  {q}
                </button>
              ))}
            </div>
            {missed.size > 0 && (
              <div className="mt-2 space-y-1.5">
                {[...missed.keys()]
                  .sort((a, b) => a - b)
                  .map((q) => (
                    <div key={q} className="flex items-center gap-2">
                      <span className="text-xs text-danger font-semibold w-8 shrink-0">Q{q}</span>
                      <div className="flex-1 min-w-0">
                        <Select
                          value={missed.get(q) ?? 'none'}
                          onValueChange={(v) => setMissed((m) => new Map(m).set(q, v === 'none' ? null : v))}
                          options={[{ value: 'none', label: chapterObj ? 'Which subtopic did it test?' : 'Pick a chapter first' }, ...subtopicOptions]}
                          className="h-9 text-sm"
                        />
                      </div>
                    </div>
                  ))}
                <p className="text-[11px] text-base-500">Linked subtopics get flagged weak and come up for review today.</p>
              </div>
            )}
          </div>
        )}

        <Input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (optional), e.g. Ch 2 quiz retake" />
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else about where marks went" />
        <Button className="w-full" onClick={save} disabled={score === '' || !(mx > 0) || needsChapter}>
          Save
        </Button>
      </div>
    </Dialog>
  );
}

function StudyLog({ d }: { d: AppData }) {
  const recent = [...d.sessions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 12);
  if (!recent.length) return null;
  const chapterOptions = (examId: ExamId) => examOf(examId).chapters.map((c) => ({ value: String(c.number), label: `Ch ${c.number}. ${c.title}` }));
  return (
    <div>
      <SectionTitle>Recent study</SectionTitle>
      <div className="space-y-1.5">
        {recent.map((s) => {
          const missing = CHAPTER_REQUIRED.includes(s.kind) && !s.chapter;
          return (
            <div key={s.id} className={cn('rounded-xl bg-base-900 border px-3 py-2', missing ? 'border-warn/40' : 'border-base-800')}>
              <div className="flex items-center gap-3">
                <span className="text-xs text-base-500 w-14 shrink-0">{shortDate(s.date)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-base-100 truncate">
                    {KIND_LABEL[s.kind]}
                    {s.chapter ? ` · ${examOf(s.exam).code} Ch ${s.chapter}` : ''}
                  </p>
                  {s.note && <p className="text-[11px] text-base-400 truncate">{s.note}</p>}
                </div>
                <span className="text-sm font-semibold text-base-50 tabular-nums">{s.minutes}m</span>
                <button onClick={() => deleteSession(s.id)} className="text-base-600 hover:text-danger" aria-label="Delete">
                  <Trash2 size={15} />
                </button>
              </div>
              {missing && (
                <div className="mt-2">
                  <Select value="" placeholder="Which chapter was this?" onValueChange={(v) => updateSession(s.id, { chapter: Number(v) })} options={chapterOptions(s.exam)} className="h-9 text-sm" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function SettingsCard({ d }: { d: AppData }) {
  const toast = useToast();
  const s = d.settings;
  const file = useRef<HTMLInputElement>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const toggleDay = (i: number) => updateSettings({ daysOff: s.daysOff.includes(i) ? s.daysOff.filter((x) => x !== i) : [...s.daysOff, i].sort() });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
      </CardHeader>
      <CardContent className="pt-3 space-y-4">
        {EXAMS.map((e) => {
          const plan = s.exams[e.id];
          const set = (patch: Partial<ExamPlan>) => updateSettings({ exams: { ...s.exams, [e.id]: { ...plan, ...patch } } as Record<ExamId, ExamPlan> });
          return (
            <div key={e.id} className="space-y-2">
              <p className="text-sm font-semibold text-base-100">
                {e.code} · {e.name}
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-base-400 mb-1 block">Start</label>
                  <Input type="date" value={plan.startFrom} className="px-2 text-sm" onChange={(ev) => ev.target.value && set({ startFrom: ev.target.value })} />
                </div>
                <div>
                  <label className="text-[11px] text-base-400 mb-1 block">Learn by</label>
                  <Input type="date" value={plan.learnBy} className="px-2 text-sm" onChange={(ev) => ev.target.value && set({ learnBy: ev.target.value })} />
                </div>
                <div>
                  <label className="text-[11px] text-base-400 mb-1 block">Exam</label>
                  <Input type="date" value={plan.examDate} className="px-2 text-sm" onChange={(ev) => ev.target.value && set({ examDate: ev.target.value })} />
                </div>
              </div>
              <p className="text-[11px] text-base-500">
                New content {fmt(plan.startFrom)} → {fmt(plan.learnBy)}, then question practice and mocks until the exam on {fmt(plan.examDate)}.
              </p>
              <div className="grid grid-cols-[1fr_88px] gap-2">
                <div>
                  <label className="text-[11px] text-base-400 mb-1 block">Exam format</label>
                  <Input
                    defaultValue={plan.format ?? ''}
                    placeholder="e.g. 3h CBE: OT questions + scenarios"
                    className="px-2 text-sm"
                    onBlur={(ev) => set({ format: ev.target.value.trim() || undefined })}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-base-400 mb-1 block">Target %</label>
                  <Input
                    type="number"
                    inputMode="numeric"
                    defaultValue={plan.targetScore ?? 50}
                    className="px-2 text-sm text-center"
                    onBlur={(ev) => set({ targetScore: Math.max(1, Math.min(100, Number(ev.target.value) || 50)) })}
                  />
                </div>
              </div>
              {plan.preview && (
                <div className="flex items-center gap-3 rounded-xl bg-base-850 border border-base-800 px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-base-100">Read-ahead Ch {plan.preview.chapters.join('–')}</p>
                    <p className="text-[11px] text-base-400">
                      {plan.preview.perDayOff}/day off, {fmt(plan.preview.from)} → {fmt(plan.preview.to)}, only while the earlier exam is on pace
                    </p>
                  </div>
                  <Switch checked={plan.preview.enabled} onCheckedChange={(v) => set({ preview: { ...plan.preview!, enabled: v } })} />
                </div>
              )}
            </div>
          );
        })}

        <div>
          <label className="text-xs text-base-400 mb-1.5 block">Usual days off (bigger targets)</label>
          <div className="grid grid-cols-7 gap-1.5">
            {DAYS.map((l, i) => (
              <button
                key={i}
                onClick={() => toggleDay(i)}
                className={cn('h-10 rounded-xl text-sm font-semibold border', s.daysOff.includes(i) ? 'bg-accent text-base-950 border-accent' : 'bg-base-850 text-base-300 border-base-700')}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs text-base-400 mb-1 block">Target recall</label>
          <Select
            value={s.retentionMode === 'fixed' ? String(s.desiredRetention) : 'adaptive'}
            onValueChange={(v) =>
              v === 'adaptive' ? updateSettings({ retentionMode: 'adaptive' }) : updateSettings({ retentionMode: 'fixed', desiredRetention: Number(v) })
            }
            options={[
              { value: 'adaptive', label: 'Adaptive — 85% until 8 weeks out, then 90% (recommended)' },
              { value: '0.85', label: '85% — fewer reviews' },
              { value: '0.9', label: '90% — more reviews' },
              { value: '0.95', label: '95% — many more reviews' },
            ]}
          />
          <p className="text-[11px] text-base-500 mt-1">
            How likely you should be to remember an item when it comes up. Lower means longer gaps and fewer reviews. Adaptive saves about a quarter of review time while
            the exam is far off, then tightens for the final stretch.
          </p>
        </div>

        {EXAMS.filter((e) => e.hubBase).map((e) => (
          <a key={e.id} href={e.hubBase} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-200">
            Open ACCA {e.code} Study Hub <ExternalLink size={14} />
          </a>
        ))}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => exportJSON()}>
            <Download size={16} /> Backup
          </Button>
          <Button variant="secondary" onClick={() => file.current?.click()}>
            <Upload size={16} /> Restore
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                await importJSON(f);
                await repairCards();
                toast('Backup restored');
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Restore failed', 'warn');
              }
            }}
          />
        </div>
        <p className="text-[11px] text-base-500">Data lives only on this device. Back up now and then, especially before switching phones.</p>

        <Button variant="danger" className="w-full" onClick={() => setConfirmWipe(true)}>
          <Trash2 size={16} /> Erase all data
        </Button>
        <Dialog open={confirmWipe} onOpenChange={setConfirmWipe} title="Erase everything?" description="Learning progress, reviews, study log and mocks. This can't be undone.">
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setConfirmWipe(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await wipeAllData();
                await ensureSettings();
                setConfirmWipe(false);
                toast('All data erased', 'info');
              }}
            >
              Erase
            </Button>
          </div>
        </Dialog>
      </CardContent>
    </Card>
  );
}
