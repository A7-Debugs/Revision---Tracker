import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Brain, Check, ExternalLink, Flag } from 'lucide-react';
import { TopBar } from '@/components/layout/TopBar';
import { Card, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Stat } from '@/components/viz/Visuals';
import { scoreColor } from '@/components/viz/colors';
import { useData, useMastery } from '@/lib/useData';
import { rollup } from '@/engine/mastery';
import { StatusChip } from '@/components/study/Mastery';
import { setLearned, toggleWeak } from '@/lib/actions';
import { chapterStats, fmt, pct } from '@/lib/analytics';
import { cardRetention, formatInterval, isReviewed } from '@/lib/srs';
import { hubUrl } from '@/data/syllabus';
import { cn } from '@/lib/cn';

export default function ChapterDetail() {
  const { chapter } = useParams();
  const { hash } = useLocation();
  const d = useData();
  const mastery = useMastery(d);
  const ch = d?.exam.chapterByNumber.get(Number(chapter));

  useEffect(() => {
    if (!d || !hash) return;
    document.getElementById(`sec-${hash.slice(1)}`)?.scrollIntoView({ block: 'start' });
  }, [d, hash]);

  if (!d || !mastery) return null;
  if (!ch) return <EmptyState icon={Brain} title="Chapter not found" />;
  const st = chapterStats(d).find((c) => c.number === ch.number)!;

  return (
    <div className="animate-fade-in">
      <TopBar back title={`Ch ${ch.number}. ${ch.title}`} />
      <div className="px-4 py-3 space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <Stat
            label="Mastery"
            value={`${rollup(ch.sections.flatMap((x) => x.subtopics).map((t) => mastery.get(t.id)!)).score}`}
            sub={`${st.learned}/${st.subtopics} learned`}
          />
          <Stat label="Recall now" value={<span style={{ color: scoreColor(st.retention === null ? null : st.retention * 100) }}>{pct(st.retention)}</span>} sub={`${st.inReview} reviewed`} />
          <Stat label="Last quiz" value={pct(st.lastQuiz)} sub={st.quizAvg !== null ? `avg ${pct(st.quizAvg)}` : 'Log in Me tab'} />
        </div>
        {st.weakReason && (
          <Link to={`/review/session?chapter=${ch.number}`} className="flex items-center justify-between rounded-xl bg-warn/10 border border-warn/40 px-3 py-2.5">
            <span className="text-sm text-warn">
              <span className="font-semibold">Weak chapter</span> · {st.weakReason}
              <span className="block text-[11px] text-base-300">Re-learn the flagged subtopics, then drill the whole chapter.</span>
            </span>
            <Brain size={16} className="text-warn shrink-0" />
          </Link>
        )}

        {ch.resources.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {ch.resources.map((r) => (
              <a key={r.label} href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-base-850 border border-base-700 text-xs font-medium text-base-200">
                {r.label} <ExternalLink size={12} />
              </a>
            ))}
          </div>
        )}
        {ch.sections.length === 1 && ch.sections[0].title === 'Whole chapter' && (
          <p className="text-xs text-base-400 leading-relaxed">
            This chapter's subtopics haven't been added yet, so it's tracked as a single item for now.
          </p>
        )}

        {ch.sections.map((sec) => {
          const learned = sec.subtopics.filter((t) => d.stateMap.get(t.id)?.learnedAt).length;
          const due = sec.subtopics.filter((t) => (d.cardMap.get(t.id)?.due ?? '9999') <= d.today).length;
          return (
            <Card key={sec.id} id={`sec-${sec.id}`} className="scroll-mt-16">
              <CardContent className="pt-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] text-base-500 tabular-nums">{sec.code}</p>
                    <p className="text-[15px] font-semibold text-base-50">{sec.title}</p>
                  </div>
                  <div className="flex gap-1">
                    {due > 0 && <Badge variant="warn">{due} due</Badge>}
                    <Badge variant="neutral" className="tabular-nums">
                      {learned}/{sec.subtopics.length}
                    </Badge>
                  </div>
                </div>
                <div className="mt-2.5 space-y-1">
                  {sec.subtopics.map((t) => {
                    const state = d.stateMap.get(t.id);
                    const done = !!state?.learnedAt;
                    const card = d.cardMap.get(t.id);
                    const ret = card && isReviewed(card) ? cardRetention(card, d.today) : null;
                    return (
                      <div key={t.id} className="flex items-center gap-2 py-1">
                        <button
                          onClick={() => setLearned(t.id, !done)}
                          aria-label={done ? 'Mark not learned' : 'Mark learned'}
                          className={cn('h-6 w-6 shrink-0 rounded-md border-2 flex items-center justify-center', done ? 'bg-accent border-accent text-base-950' : 'border-base-600')}
                        >
                          {done && <Check size={14} strokeWidth={3} />}
                        </button>
                        <a href={hubUrl(d.exam, t.slug)} target="_blank" rel="noreferrer" className="flex-1 min-w-0">
                          <span className="block text-sm text-base-100 truncate">
                            <span className="text-base-500 tabular-nums mr-1.5">{t.code}</span>
                            {t.title}
                          </span>
                          <StatusChip status={mastery.get(t.id)!.status} className="mr-1.5" />
                          {card && (
                            <span className="text-[10.5px] text-base-500 tabular-nums">
                              {ret !== null ? (
                                <>
                                  recall <span style={{ color: scoreColor(ret * 100) }}>{pct(ret)}</span> · lasts ~{formatInterval(Math.round(card.stability))}
                                  {card.lapses ? ` · ${card.lapses} lapse${card.lapses > 1 ? 's' : ''}` : ''}
                                </>
                              ) : (
                                'first review'
                              )}
                              {' · '}
                              {card.due <= d.today ? <span className="text-warn">due</span> : `next ${fmt(card.due)}`}
                            </span>
                          )}
                        </a>
                        <button
                          onClick={() => toggleWeak(t.id)}
                          aria-label={state?.weak ? 'Unflag weak' : 'Flag as weak'}
                          className={cn('h-7 w-7 shrink-0 rounded-md flex items-center justify-center', state?.weak ? 'text-warn bg-warn/15' : 'text-base-600 hover:text-base-400')}
                        >
                          <Flag size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {learned > 0 && (
                  <Link to={`/review/session?section=${encodeURIComponent(sec.id)}`} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent">
                    <Brain size={13} /> Review this section now
                  </Link>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
