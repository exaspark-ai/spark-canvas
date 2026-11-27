import { useCallback, useEffect, useRef, useState } from 'react';
import { DesignEditor } from './workspace/design/DesignEditor';
import { DesignSystems } from './design-system/DesignSystems';
import { CanvasSettings } from './components/CanvasSettings';
import { readCanvasPreferences, persistCanvasPreferences, DEFAULT_CANVAS_PREFERENCES, type CanvasPreferences } from './workspace/core/canvasPreferences';
import { designUpdates } from './lib/designUpdates';
import { IconSettings } from '@tabler/icons-react';
import { HostedCloudControls } from './components/HostedCloudControls';
import type { CloudBinding } from './lib/hostedCloud';
import { useLocale } from './locale';

export type HostedBinding = { id: string; name: string; readOnly?: boolean; saveMode?: "auto" | "memory"; cloud?: CloudBinding };

/** The trusted host owns repository selection, membership and Git publishing. */
export function HostedCanvas({ binding }: { binding: HostedBinding }) {
  const { text } = useLocale();
  const [view, setView] = useState<'canvas' | 'systems'>('canvas');
  const [preferences, setPreferences] = useState(readCanvasPreferences);
  const [settings, setSettings] = useState(false);
  const [persisted, setPersisted] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [online, setOnline] = useState(true);
  const [focus, setFocus] = useState<{ file: string; requestId: string }>();
  const save = useRef<() => Promise<void>>();
  const switchGuard = useRef<() => Promise<void>>();
  const registerSwitch = useCallback((guard: (() => Promise<void>) | undefined) => { switchGuard.current = guard; }, []);
  const prepare = useCallback(async () => {
    if (view !== 'canvas' || !save.current) throw new Error(text('请先回到画布并等待保存完成。', 'Return to the canvas and wait for its save to finish.'));
    await switchGuard.current?.();
    if (!binding.readOnly && binding.saveMode !== "memory") await save.current();
  }, [view, binding.readOnly, binding.saveMode, text]);
  const registerSave = useCallback((guard: (() => Promise<void>) | undefined) => { save.current = guard; }, []);
  const changePreferences = useCallback((patch: Partial<CanvasPreferences>) => setPreferences(old => ({ ...old, ...patch })), []);
  useEffect(() => { setPersisted(persistCanvasPreferences(preferences)); }, [preferences]);
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = preferences.theme === 'system' ? (system.matches ? 'dark' : 'light') : preferences.theme; };
    apply(); system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [preferences.theme]);
  useEffect(() => { document.title = binding.name + ' · Spark Canvas'; }, [binding.name]);
  useEffect(() => designUpdates.subscribe(update => setOnline(update.online)), []);
  useEffect(() => {
    const handle = async (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'exaspark.canvas.prepare' || typeof event.data.nonce !== 'string') return;
      try {
        await prepare();
        window.parent.postMessage({ type: 'exaspark.canvas.prepared', nonce: event.data.nonce, ok: true }, location.origin);
      } catch (error) {
        window.parent.postMessage({ type: 'exaspark.canvas.prepared', nonce: event.data.nonce, ok: false, message: error instanceof Error ? error.message : 'The design is not saved.' }, location.origin);
      }
    };
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [prepare]);
  return <main className="canvas-app">
    <header className="canvas-header">
      <div><a className="cloud-home" href={binding.cloud?.libraryUrl ?? '/'} target="_blank" rel="noopener noreferrer" title={text('全部画布', 'All canvases')}><strong>Spark Canvas</strong></a><span className="canvas-project-name">{binding.name}</span></div>
      <nav>
        {binding.cloud && <HostedCloudControls cloud={binding.cloud} readOnly={binding.readOnly} temporaryEdits={binding.saveMode === "memory"} prepare={prepare} onBlockingChange={setBlocked} />}
        <div className="canvas-view-switch" aria-label={text('工作区视图', 'Workspace view')}>
          <button disabled={blocked} aria-pressed={view === 'canvas'} onClick={() => setView('canvas')}>{text('画布', 'Canvas')}</button>
          <button disabled={blocked} aria-pressed={view === 'systems'} onClick={() => setView('systems')}>{text('设计系统', 'Design systems')}</button>
        </div>
        {!online && <span role="status">{text('正在重连…', 'Reconnecting…')}</span>}
        <button className="canvas-settings-trigger" disabled={blocked} aria-haspopup="dialog" aria-expanded={settings} onClick={() => setSettings(true)}><IconSettings size={17} />{text('设置', 'Settings')}</button>
      </nav>
    </header>
    <section className="canvas-content">
      <div style={{ height: '100%', display: view === 'canvas' ? undefined : 'none' }}><DesignEditor projectId={binding.id} visible={view === 'canvas'} boardFocusRequest={focus}
        workspace={{ state: { gateway: { phase: online ? 'online' : 'offline' } } }} preferences={preferences} onPreferencesChange={changePreferences}
        readOnly={binding.readOnly && binding.saveMode !== "memory"} persistence={binding.saveMode} interactionsBlocked={settings || blocked || view !== 'canvas'} onDesignSystems={() => setView('systems')} onRegisterSaveGuard={registerSave} onRegisterSwitchGuard={registerSwitch}
        onRequestAgent={async prompt => { await navigator.clipboard.writeText(prompt); return 'copied'; }} requestAgentMode="copy" /></div>
      {view === 'systems' && <DesignSystems projectId={binding.id} visible onCanvas={file => { if (file) setFocus({ file, requestId: crypto.randomUUID() }); setView('canvas'); }} onChat={async prompt => { await navigator.clipboard.writeText(prompt); return 'copied'; }} chatMode={false} />}
    </section>
    {settings && <CanvasSettings preferences={preferences} onChange={changePreferences} onReset={() => setPreferences(old => ({ ...DEFAULT_CANVAS_PREFERENCES, theme: old.theme }))} onClose={() => setSettings(false)} persisted={persisted} />}
  </main>;
}
