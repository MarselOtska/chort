import { useState } from 'react';
import { Check, Copy, Layers, RotateCcw, SearchCheck, Smartphone } from 'lucide-react';
import type { Thread } from '../../../shared/code.ts';
import { Section } from '../editor/right/styles/Section.tsx';
import { Button, IconButton, PlainButton, SearchField, Segmented, useCopy } from '../ui/controls.tsx';
import { ThreadCard } from './Panels.tsx';
import type { ProjectState } from './useProject.ts';

function CopySourceBtn({ text }: { text: string }) {
  const [copied, copy] = useCopy();
  return (
    <IconButton
      icon={copied ? Check : Copy}
      size={12}
      label={`Copy ${text}`}
      onClick={() => copy(text)}
    />
  );
}

export function CommentsTab({ state, locate }: { state: ProjectState; locate: (thread: Thread) => void }) {
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [query, setQuery] = useState('');
  const list = state.threads.filter(
    (t) => t.status === filter && [t.source, ...t.messages.map((m) => m.text)].join(' ').toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Section title="Comments">
      <SearchField aria-label="Search comments" placeholder="Search comments" value={query} onChange={setQuery} />
      <Segmented
        row
        fill
        label="Thread status"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      {list.map((t) => (
        <ThreadCard key={t.id} state={state} thread={t} locate={() => locate(t)} />
      ))}
      {!list.length && <p className="code-muted">No {filter} comments</p>}
    </Section>
  );
}

export function CheckTab({
  state,
  onSelectSystemItem,
}: {
  state: ProjectState;
  onSelectSystemItem?: (id: string, kind: 'element' | 'component') => void;
}) {
  const usage = state.project?.systemUsage;
  const repeats = state.report?.coverage?.unregisteredRepeats ?? usage?.unregisteredRepeats ?? [];
  const unused = state.report?.coverage?.unusedItems ?? usage?.unusedItems ?? [];
  const violations = state.report?.coverage?.layerViolations ?? usage?.layerViolations ?? [];
  const orphans = state.report?.coverage?.orphanModules ?? usage?.orphanModules ?? [];
  const coverageTotal = repeats.length + unused.length + violations.length + orphans.length;
  const report = state.report;
  const renders = report ? [...report.boards, ...report.elements ?? [], ...report.components ?? []] : [];
  const passed = renders.filter((c) => !c.errors.length && c.findings.every((f) => f.heuristic)).length;
  const [copiedFix, copyFix] = useCopy();

  const buildFixPrompt = () => {
    const file = state.project?.file ?? 'this Code project';
    const lines = [`Fix Code Mode issues in ${file} bottom-up (Foundations -> ui/ -> components/ -> boards/) and verify with \`chort code check --final\`.`];
    if (state.report?.diagnostics) lines.push('', 'TypeScript errors:', state.report.diagnostics.trim());
    if (state.report?.lint.length) {
      lines.push('', 'Lint & architecture issues:');
      for (const l of state.report.lint) lines.push(`- ${l.file}:${l.line} [${l.rule}] ${l.message ?? ''}`.trim());
    } else if (coverageTotal > 0) {
      lines.push('', 'System coverage issues:');
      for (const v of violations) lines.push(`- ${v.file} [${v.rule}] imports ${v.target}`);
      for (const r of repeats) lines.push(`- ${r.source} [unregistered-repeat] imported by ${r.usedBy.join(', ')}`);
      for (const id of unused) lines.push(`- chort.json [unused-system-item] "${id}"`);
      for (const f of orphans) lines.push(`- ${f} [orphan-module]`);
    }
    for (const item of renders) {
      const id = 'boardId' in item ? item.boardId : 'elementId' in item ? item.elementId : item.componentId;
      for (const error of item.errors) lines.push(`- ${id} ${error}`);
      for (const f of item.findings) if (!f.heuristic) lines.push(`- ${id} [${f.rule}] ${f.detail}`);
    }
    return lines.join('\n');
  };

  return (
    <>
      <Section title="System health">
        <div className="code-health-head">
          <Button icon={state.report ? RotateCcw : SearchCheck} disabled={!state.project?.trusted || state.checking} onClick={() => void state.check()}>
            {state.checking ? 'Checking…' : 'Quick check'}
          </Button>
          <Button disabled={!state.project?.trusted || state.checking} onClick={() => void state.check(true)}>Final check</Button>
          {((state.report && !state.report.ok) || coverageTotal > 0) && (
            <Button icon={copiedFix ? Check : Copy} onClick={() => copyFix(buildFixPrompt())}>
              {copiedFix ? 'Copied' : 'Fix prompt'}
            </Button>
          )}
        </div>
        {state.report && (
          <div className="code-health-list">
            <p className="code-muted">{state.report.scope === 'final' ? 'Final · Default and declared states at each size' : 'Quick · Default state at each size'}</p>
            <div className="code-health-row">
              <span>Typecheck</span>
              <span className={`code-health-status${state.report.diagnostics ? ' is-fail' : ' is-pass'}`}>
                <i aria-hidden />
                {state.report.diagnostics ? 'Errors' : 'Pass'}
              </span>
            </div>
            <div className="code-health-row">
              <span>Tokens &amp; lint</span>
              <span className={`code-health-status${state.report.lint.length ? ' is-fail' : ' is-pass'}`}>
                <i aria-hidden />
                {state.report.lint.length ? `${state.report.lint.length} issues` : '0 issues'}
              </span>
            </div>
            {renders.length > 0 && (
              <div className="code-health-row">
                <span className="code-health-label">
                  <Smartphone size={12} strokeWidth={1.5} aria-hidden />
                  Render checks
                </span>
                <span className={`code-health-status${passed === renders.length ? ' is-pass' : ' is-fail'} mono`}>
                  <i aria-hidden />
                  {passed} / {renders.length}
                </span>
              </div>
            )}
          </div>
        )}
      </Section>

      {(coverageTotal > 0 || (usage && Object.keys(usage.items).length > 0)) && (
        <Section title="System coverage">
          {coverageTotal === 0 ? (
            <p className="code-muted">All repeating UI files are registered and in use.</p>
          ) : (
            <div className="code-coverage-list">
              {violations.map((v, idx) => (
                <article key={`${v.file}:${v.target}:${idx}`} className="code-coverage-card is-warn">
                  <div className="code-coverage-top">
                    <span className="code-coverage-dot" aria-hidden />
                    <strong>{v.rule === 'cross-board-import' ? 'Cross-board import' : 'Layer violation'}</strong>
                    <CopySourceBtn text={v.file} />
                  </div>
                  <div className="code-coverage-path mono" title={`${v.file} -> ${v.target}`}>{v.file} → {v.target}</div>
                </article>
              ))}
              {orphans.map((f) => (
                <article key={f} className="code-coverage-card">
                  <div className="code-coverage-top">
                    <span className="code-coverage-dot is-muted" aria-hidden />
                    <strong>Orphan module</strong>
                    <CopySourceBtn text={f} />
                  </div>
                  <div className="code-coverage-path mono" title={f}>{f}</div>
                </article>
              ))}
              {repeats.map((r) => (
                <article key={r.source} className="code-coverage-card is-warn">
                  <div className="code-coverage-top">
                    <span className="code-coverage-dot" aria-hidden />
                    <strong>Unregistered repeat</strong>
                    <CopySourceBtn text={r.source} />
                  </div>
                  <div className="code-coverage-path mono" title={r.source}>{r.source}</div>
                  <div className="code-coverage-foot">
                    <span>Imported by {r.usedBy.length} boards</span>
                    <span className="code-tier-pill mono">
                      <Layers size={11} strokeWidth={1.5} aria-hidden />
                      {r.suggestedKind}
                    </span>
                  </div>
                </article>
              ))}
              {unused.map((id) => {
                const info = usage?.items[id];
                const label = info?.kind === 'component' ? 'Unused component' : 'Unused element';
                const path = info?.source ?? id;
                return (
                  <article key={id} className="code-coverage-card">
                    <div className="code-coverage-top">
                      <span className="code-coverage-dot is-muted" aria-hidden />
                      <strong>{label}</strong>
                      <CopySourceBtn text={path} />
                    </div>
                    <div className="code-coverage-path mono" title={path}>{path}</div>
                    <div className="code-coverage-foot">
                      <span>{info?.missingSource ? 'Source file missing' : '0 boards'}</span>
                      {info && onSelectSystemItem && (
                        <PlainButton className="code-coverage-link interactive" onClick={() => onSelectSystemItem(id, info.kind)}>
                          Inspect
                        </PlainButton>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Section>
      )}

      {state.report && (
        <Section title="Details">
          <div className="code-report">
            {state.report.diagnostics && <pre>{state.report.diagnostics}</pre>}
            {state.report.lint.map((l, i) => (
              <p key={i}>
                {l.rule}
                <small className="mono">
                  {l.file}:{l.line}{l.message ? ` — ${l.message}` : ''}
                </small>
              </p>
            ))}
            {renders.map((item) => {
              const kind = 'boardId' in item ? 'b' : 'elementId' in item ? 'e' : 'c';
              const id = 'boardId' in item ? item.boardId : 'elementId' in item ? item.elementId : item.componentId;
              return (
                <div key={`${kind}:${id}`}>
                  <h3>{id}</h3>
                  {item.errors.map((error, i) => <pre key={i}>{error}</pre>)}
                  {item.findings.map((f, i) => <p key={i}>{f.rule}<small>{f.detail}</small></p>)}
                  {item.portDrift && !item.portDrift.accepted && item.portDrift.diffPct > 0 && (
                    <p>Comparison fingerprint <CopySourceBtn text={item.portDrift.fingerprint} /></p>
                  )}
                  {!item.errors.length && !item.findings.length && <p className="code-muted">Clear</p>}
                </div>
              );
            })}
          </div>
        </Section>
      )}
    </>
  );
}
