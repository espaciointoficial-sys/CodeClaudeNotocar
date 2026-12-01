import { useEffect, useRef, useState } from 'react';
import type { AgentEngine, AgentEngineInfo, AgentWorkspace } from '@shared/types';
import { PageHeader } from '../../components/layout/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { useToast } from '../../contexts/ToastContext';
import { startAgentRun } from '../agentRun';
import { errorText, folderName } from '../format';
import { CLAUDE_MODELS, labelOf, type AgentLevel, type Preset } from '../presets';
import { MessageContent } from './Chat';
import styles from './Orchestrator.module.css';

type Worker = AgentEngine;
type Status = 'pending' | 'running' | 'done' | 'error' | 'stopped';
type Phase = 'idle' | 'planning' | 'review' | 'running' | 'synthesizing' | 'done';

interface Subtask {
  id: string;
  title: string;
  prompt: string;
  agent: Worker;
  status: Status;
  output: string;
  live: string | null;
  costUsd: number | null;
  error: string | null;
}

const MAX_SUBTASKS = 6;
/** Lo que se pasa de cada subtarea al sintetizador: suficiente para integrar, acotado para no desbordar. */
const MAX_OUTPUT_FOR_SYNTHESIS = 8000;
const usd = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });

const STATUS_LABEL: Record<Status, string> = {
  pending: 'En cola',
  running: 'Trabajando',
  done: 'Hecha',
  error: 'Con error',
  stopped: 'Detenida',
};

function plannerPrompt(task: string, agents: Worker[]): string {
  const roles: Record<Worker, string> = {
    claude: 'claude: análisis, investigación, documentos y cambios de código',
    codex: 'codex: tareas de programación',
    antigravity: 'antigravity: agente de Google, bueno con código, interfaces y uso del navegador',
  };
  return [
    'Eres el planificador de un equipo de agentes de IA. Divide la tarea en entre 2 y 5 subtareas independientes',
    'que puedan hacerse en paralelo. Cada subtarea debe poder hacerse sin ver las demás: escribe sus',
    'instrucciones completas y autosuficientes, en español.',
    `Agentes disponibles: ${agents.map((agent) => roles[agent]).join('; ')}.`,
    'Responde SOLO con JSON válido, sin texto antes ni después, con esta forma exacta:',
    '{"subtasks":[{"title":"título corto","agent":"claude","prompt":"instrucciones completas"}]}',
    '',
    `Tarea: ${task}`,
  ].join('\n');
}

/** Toma el primer objeto JSON de la respuesta del planificador, aunque venga con texto alrededor. */
function parsePlan(text: string, available: Worker[]): Subtask[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('El planificador no ha devuelto un plan.');
  const parsed = JSON.parse(text.slice(start, end + 1)) as { subtasks?: unknown };
  if (!Array.isArray(parsed.subtasks) || parsed.subtasks.length === 0) throw new Error('El plan está vacío.');
  return parsed.subtasks.slice(0, MAX_SUBTASKS).map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const agent = available.includes(item.agent as Worker) ? (item.agent as Worker) : available[0] ?? 'claude';
    return {
      id: crypto.randomUUID(),
      title: typeof item.title === 'string' && item.title ? item.title : 'Subtarea',
      prompt: typeof item.prompt === 'string' ? item.prompt : '',
      agent,
      status: 'pending',
      output: '',
      live: null,
      costUsd: null,
      error: null,
    };
  });
}

function levelText(level: AgentLevel): string {
  const model = level.engine === 'claude' ? labelOf(CLAUDE_MODELS, level.model).split(' · ')[0] : 'modelo de Codex';
  return `${level.engine === 'claude' ? 'Claude' : 'Codex'} ${model}`;
}

export function Orchestrator({ active, preset }: { active: boolean; preset: Preset }) {
  const { showToast } = useToast();
  const [engines, setEngines] = useState<AgentEngineInfo[] | null>(null);
  const [workspace, setWorkspace] = useState<AgentWorkspace | null>(null);
  const [task, setTask] = useState('');
  const [folder, setFolder] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [finalText, setFinalText] = useState('');
  const [costs, setCosts] = useState({ planner: 0, synthesis: 0 });
  const [error, setError] = useState<string | null>(null);
  const activeRequests = useRef(new Set<string>());
  const cancelled = useRef(false);

  useEffect(() => {
    if (!active || engines) return;
    Promise.all([window.api.agents.engines(), window.api.agents.workspace()]).then(
      ([loadedEngines, loadedWorkspace]) => {
        setEngines(loadedEngines);
        setWorkspace(loadedWorkspace);
      },
      () => setEngines([]),
    );
  }, [active, engines]);

  const workers: Worker[] = (engines ?? []).filter((engine) => engine.canChat).map((engine) => engine.id);
  const workFolder = folder || workspace?.defaultFolder || '';
  const { planner, worker, concurrency } = preset.orchestrator;
  const totalCost = costs.planner + costs.synthesis + subtasks.reduce((sum, item) => sum + (item.costUsd ?? 0), 0);
  const busy = phase === 'planning' || phase === 'running' || phase === 'synthesizing';

  const patch = (id: string, change: Partial<Subtask>) =>
    setSubtasks((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));

  /** Lanza una petición y la apunta para poder cancelarla con «Detener todo». */
  const run = (level: AgentLevel, prompt: string, onUpdate?: (text: string, tool: string | null) => void) => {
    const { requestId, done } = startAgentRun(
      {
        engine: level.engine,
        folder: workFolder,
        prompt,
        model: level.engine === 'claude' ? level.model : '',
        effort: level.effort,
        permission: preset.agent.permission,
        systemPrompt: preset.instructions,
      },
      onUpdate,
    );
    activeRequests.current.add(requestId);
    return done.finally(() => activeRequests.current.delete(requestId));
  };

  const plan = async () => {
    if (!task.trim() || !workFolder) return;
    cancelled.current = false;
    setError(null);
    setFinalText('');
    setSubtasks([]);
    setCosts({ planner: 0, synthesis: 0 });
    setPhase('planning');
    // El planificador solo piensa: nunca necesita tocar archivos.
    const result = await run(planner, plannerPrompt(task.trim(), workers.length ? workers : ['claude']));
    setCosts((current) => ({ ...current, planner: result.costUsd ?? 0 }));
    if (result.aborted) return setPhase('idle');
    try {
      if (result.error) throw new Error(result.error);
      setSubtasks(parsePlan(result.text, workers.length ? workers : ['claude']));
      setPhase('review');
    } catch (planError) {
      setError(errorText(planError, 'No se ha podido entender el plan.'));
      setPhase('idle');
    }
  };

  const execute = async () => {
    cancelled.current = false;
    setPhase('running');
    const queue = subtasks.filter((item) => item.prompt.trim());
    const results = new Map<string, string>();
    let next = 0;
    const lane = async () => {
      while (next < queue.length && !cancelled.current) {
        const item = queue[next++]!;
        patch(item.id, { status: 'running' });
        const level: AgentLevel = { ...worker, engine: item.agent as AgentEngine, model: item.agent === worker.engine ? worker.model : '' };
        const result = await run(level, item.prompt, (text, tool) => patch(item.id, { output: text, ...(tool ? { live: tool } : {}) }));
        results.set(item.id, result.text);
        patch(item.id, {
          status: result.aborted ? 'stopped' : result.error ? 'error' : 'done',
          output: result.text,
          error: result.error,
          costUsd: result.costUsd,
          live: null,
        });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, lane));
    if (cancelled.current || results.size === 0) return setPhase('done');

    setPhase('synthesizing');
    const sections = queue
      .filter((item) => results.get(item.id))
      .map((item, index) => `## Subtarea ${index + 1}: ${item.title}
${(results.get(item.id) ?? '').slice(0, MAX_OUTPUT_FOR_SYNTHESIS)}`);
    const synthesis = await run(
      planner,
      `Integra los resultados de estas subtareas en una respuesta final, completa y ordenada, para la tarea original. No repitas trabajo: une, resuelve contradicciones y señala lo que haya quedado pendiente.

Tarea original: ${task.trim()}

${sections.join('\n\n')}`,
      (text) => setFinalText(text),
    );
    setFinalText(synthesis.text || synthesis.error || '');
    setCosts((current) => ({ ...current, synthesis: synthesis.costUsd ?? 0 }));
    setPhase('done');
  };

  const stopAll = () => {
    cancelled.current = true;
    activeRequests.current.forEach((requestId) => void window.api.agents.cancel(requestId).catch(() => undefined));
  };


  const chooseFolder = async (value: string) => {
    if (value !== '__elegir__') return setFolder(value);
    const picked = await window.api.agents.chooseFolder().catch(() => null);
    if (!picked) return;
    setWorkspace((ws) => (ws ? { ...ws, folders: [picked, ...ws.folders.filter((item) => item !== picked)] } : ws));
    setFolder(picked);
  };

  return (
    <div>
      <PageHeader
        title="Orquestador"
        description="Un agente planifica, varios trabajan a la vez y otro une los resultados. Revisas el plan antes de que nada se ejecute."
        actions={busy ? <Button icon={<Icon name="square" size={13} />} onClick={stopAll}>Detener todo</Button> : undefined}
      />
      <div className="page-body">
        <section className={styles.card}>
          <div className={styles.cardHead}>
            <h2>Tarea</h2>
            <Badge tone="accent">Modo {preset.name}</Badge>
          </div>
          <textarea
            className="textarea"
            rows={4}
            value={task}
            onChange={(event) => setTask(event.target.value)}
            placeholder="Describe lo que quieres conseguir. Por ejemplo: «Revisa este proyecto, documenta su arquitectura y propón mejoras de rendimiento»."
            disabled={busy}
            aria-label="Tarea"
          />
          <div className={styles.row}>
            <select className="select" value={workFolder} onChange={(event) => void chooseFolder(event.target.value)} disabled={busy} aria-label="Carpeta de trabajo" style={{ width: 'auto' }}>
              {workspace && <option value={workspace.defaultFolder}>Carpeta de Nexus (sin proyecto)</option>}
              {workspace?.folders.map((item) => (
                <option key={item} value={item}>{folderName(item, workspace)}</option>
              ))}
              <option value="__elegir__">Elegir otra carpeta…</option>
            </select>
            <Badge>Planifica: {levelText(planner)}</Badge>
            <Badge>Ejecutan: {levelText(worker)} · {concurrency} a la vez</Badge>
            <span style={{ flex: 1 }} />
            <Button variant="primary" icon={<Icon name="sparkles" size={15} />} onClick={() => void plan()} disabled={!task.trim() || busy || !engines} loading={phase === 'planning'}>
              Planificar
            </Button>
          </div>
          <p className={styles.warning}>
            Cada subtarea es una conversación completa con el agente y consume de tu plan. Con Claude, cada una arranca cargando todos tus
            plugins y skills, así que incluso una tarea pequeña gasta lo suyo: empieza con pocas subtareas.
          </p>
          {error && <p className={styles.warning} role="alert">{error}</p>}
        </section>

        {subtasks.length > 0 && (
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h2>Plan · {subtasks.length} subtareas</h2>
              {totalCost > 0 && <span className={styles.cost}>{usd.format(totalCost)} de uso</span>}
              {phase === 'review' && (
                <Button variant="primary" icon={<Icon name="play" size={14} />} onClick={() => void execute()}>
                  Ejecutar
                </Button>
              )}
            </div>
            <div className={styles.subtasks}>
              {subtasks.map((item, index) => (
                <article key={item.id} className={styles.subtask} data-status={item.status}>
                  <div className={styles.subtaskHead}>
                    <span className={styles.index}>{index + 1}</span>
                    {phase === 'review' ? (
                      <input className={`input ${styles.titleInput}`} value={item.title} onChange={(event) => patch(item.id, { title: event.target.value })} aria-label="Título de la subtarea" />
                    ) : (
                      <strong style={{ flex: 1 }}>{item.title}</strong>
                    )}
                    {phase === 'review' ? (
                      <select className="select" style={{ width: 'auto' }} value={item.agent} onChange={(event) => patch(item.id, { agent: event.target.value as Worker })} aria-label="Agente">
                        {workers.map((agent) => (
                          <option key={agent} value={agent}>{agent === 'claude' ? 'Claude' : agent === 'codex' ? 'Codex' : 'Antigravity'}</option>
                        ))}
                      </select>
                    ) : (
                      <Badge tone={item.status === 'done' ? 'success' : item.status === 'error' ? 'danger' : item.status === 'running' ? 'accent' : 'neutral'}>
                        {STATUS_LABEL[item.status]}
                      </Badge>
                    )}
                    {item.costUsd != null && <span className={styles.cost}>{usd.format(item.costUsd)}</span>}
                    {phase === 'review' && (
                      <Button variant="ghost" size="sm" aria-label="Quitar subtarea" onClick={() => setSubtasks((list) => list.filter((other) => other.id !== item.id))}>
                        <Icon name="x" size={14} />
                      </Button>
                    )}
                  </div>
                  {phase === 'review' ? (
                    <textarea className="textarea" rows={3} value={item.prompt} onChange={(event) => patch(item.id, { prompt: event.target.value })} aria-label="Instrucciones de la subtarea" />
                  ) : (
                    <>
                      {item.status === 'running' && <p className={styles.live}>{item.live ?? 'Pensando…'}</p>}
                      {item.error && <p className={styles.warning}>{item.error}</p>}
                      {item.output && (
                        <div className={styles.output}>
                          <MessageContent text={item.output} onCopy={(text) => void navigator.clipboard.writeText(text)} />
                        </div>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {(phase === 'synthesizing' || finalText) && (
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h2>Resultado final</h2>
              {phase === 'synthesizing' && <Badge tone="accent">Uniendo resultados…</Badge>}
              {finalText && phase === 'done' && (
                <Button variant="ghost" size="sm" icon={<Icon name="copy" size={13} />} onClick={() => void navigator.clipboard.writeText(finalText).then(() => showToast('Copiado al portapapeles.', 'success'))}>
                  Copiar
                </Button>
              )}
            </div>
            <div className={styles.final}>{finalText ? <MessageContent text={finalText} onCopy={(text) => void navigator.clipboard.writeText(text)} /> : null}</div>
          </section>
        )}
      </div>
    </div>
  );
}
