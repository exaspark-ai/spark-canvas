import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconArrowUpRight, IconChevronDown, IconCloudUpload, IconGitBranch, IconLink, IconRefresh, IconX } from '@tabler/icons-react';
import { HostedCloudClient, type CloudBinding, type CloudCanvas, type CloudReceipt } from '../lib/hostedCloud';
import './hosted-cloud.css';

function CloudDialog({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { ref.current?.close(); trigger?.focus(); };
  }, []);
  return <dialog ref={ref} className="cloud-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header><h2>{title}</h2><button disabled={busy} aria-label="关闭" onClick={close}><IconX size={18} /></button></header>{children}
  </dialog>;
}

export function HostedCloudControls({ cloud, readOnly, temporaryEdits, prepare, onBlockingChange }: {
  cloud: CloudBinding; readOnly?: boolean; temporaryEdits?: boolean; prepare: () => Promise<void>; onBlockingChange: (blocked: boolean) => void;
}) {
  const client = useMemo(() => new HostedCloudClient(cloud.apiBase), [cloud.apiBase]);
  const [canvas, setCanvas] = useState(cloud.canvas);
  const [modal, setModal] = useState<'switch' | 'publish'>();
  const [busy, setBusy] = useState(false); const lock = useRef(false); const quiet = useRef(false);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<string>(() => { try { return sessionStorage.getItem('spark:cloud-operation:' + cloud.canvas.id) ?? ''; } catch { return ''; } });
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [message, setMessage] = useState('design: update cloud canvas');
  const [items, setItems] = useState<CloudCanvas[]>([]);
  const [repositories, setRepositories] = useState<{ id: string }[]>([]);
  const [branches, setBranches] = useState<{ name: string }[]>([]);
  const [directories, setDirectories] = useState<string[]>([]);
  const [loading, setLoading] = useState(false); const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState({ title: '', repository: '', branch: '', directory: '' });
  const storageKey = 'spark:cloud-operation:' + cloud.canvas.id;
  const prepareRef = useRef(prepare); prepareRef.current = prepare;
  const disabled = busy || Boolean(pending) || unconfirmed;
  useEffect(() => { onBlockingChange(busy || Boolean(pending) || Boolean(modal)); return () => onBlockingChange(false); }, [busy, pending, modal, onBlockingChange]);

  const remember = useCallback((id: string) => {
    setPending(id);
    try { if (id) sessionStorage.setItem(storageKey, id); else sessionStorage.removeItem(storageKey); } catch { /* Receipt still remains in the host's operation history. */ }
  }, [storageKey]);
  const finish = useCallback((receipt: CloudReceipt) => {
    if (receipt.status === 'running') { remember(receipt.id); return; }
    setBusy(false); lock.current = false;
    if (receipt.status === 'unknown') { setPending(''); try { sessionStorage.setItem(storageKey, receipt.id); } catch { /* Available in operation history. */ } } else remember('');
    if (receipt.status === 'succeeded') {
      const resource = receipt.result.resource;
      if (resource && resource.id !== cloud.canvas.id) { location.assign(resource.url); return; }
      if (resource) setCanvas(resource);
      setModal(undefined); setError(''); if (!quiet.current) setNotice('操作完成，云端工作副本已更新。');
    } else {
      setUnconfirmed(receipt.status === 'unknown');
      setError(receipt.status === 'unknown' ? '操作结果尚未确认，请到全部画布的最近操作中核对，避免重复提交。' : '操作未完成。请检查仓库权限、分支和设计保存状态后重试。');
    }
  }, [cloud.canvas.id, remember, storageKey]);
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const receipt = await client.read<CloudReceipt>('/operations/' + encodeURIComponent(pending), controller.signal);
        if (controller.signal.aborted) return;
        if (receipt.status === 'running') timer = setTimeout(poll, 1500); else finish(receipt);
      } catch (reason) { if (!controller.signal.aborted) { setError(reason instanceof Error ? reason.message : '无法读取进度，请重试。'); timer = setTimeout(poll, 8000); } }
    };
    timer = setTimeout(poll, 500); return () => { controller.abort(); clearTimeout(timer); };
  }, [client, pending, finish]);
  const run = useCallback(async (payload: Record<string, unknown>, automatic = false) => {
    if (lock.current || pending || unconfirmed) return;
    lock.current = true; quiet.current = automatic; setBusy(true);
    try {
      await prepareRef.current();
      setError(''); setNotice('');
      finish(await client.operate(payload));
    } catch (reason) {
      if (!automatic) setError(reason instanceof Error ? reason.message : '请求未确认，请重试；将保留原请求编号。');
      setBusy(false); lock.current = false;
    }
  }, [client, pending, unconfirmed, finish]);
  useEffect(() => {
    if (readOnly) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && !modal) void run({ action: 'canvas.sync', id: cloud.canvas.id }, true); }, 60_000);
    return () => clearInterval(timer);
  }, [readOnly, modal, run, cloud.canvas.id]);
  useEffect(() => {
    if (modal !== 'switch') return;
    const controller = new AbortController(); setLoading(true); setError('');
    Promise.all([client.read<{ items: CloudCanvas[] }>('/canvases', controller.signal), client.read<{ items: { id: string }[] }>('/repositories', controller.signal)])
      .then(([canvases, repos]) => { setItems(canvases.items); setRepositories(repos.items); })
      .catch(reason => { if (!controller.signal.aborted) setError(String(reason.message)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [client, modal, retry]);
  useEffect(() => {
    setBranches([]); if (!draft.repository) return;
    const controller = new AbortController();
    client.read<{ items: { name: string }[] }>('/repositories/' + encodeURIComponent(draft.repository) + '/branches', controller.signal)
      .then(result => setBranches(result.items)).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [client, draft.repository, retry]);
  useEffect(() => {
    setDirectories([]); if (!draft.repository || !draft.branch) return;
    const controller = new AbortController();
    client.read<{ directories: string[] }>('/repositories/' + encodeURIComponent(draft.repository) + '/canvases?branch=' + encodeURIComponent(draft.branch), controller.signal)
      .then(result => { setDirectories(result.directories); setDraft(old => ({ ...old, directory: result.directories[0] ?? '' })); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [client, draft.repository, draft.branch, retry]);

  async function openModal(next: 'switch' | 'publish') {
    if (disabled || lock.current) return;
    lock.current = true; setBusy(true);
    try { await prepareRef.current(); setError(''); setModal(next); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '请先保存设计。'); }
    finally { setBusy(false); lock.current = false; }
  }
  async function switchTo(item: CloudCanvas) {
    if (disabled || lock.current || item.id === canvas.id) return;
    lock.current = true; setBusy(true);
    try { await prepareRef.current(); location.assign(item.url); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '请先保存设计。'); setBusy(false); lock.current = false; }
  }
  const feedback = <>{error && <p className="cloud-error" role="alert">{error} <button onClick={() => setRetry(value => value + 1)}>重新读取</button> <a href={cloud.libraryUrl.replace(/\/canvases$/, '')} target="_blank" rel="noopener noreferrer">操作记录 ↗</a></p>}
    {canvas.state.conflict && <p className="cloud-warning" role="status">远端有新版本，当前设计已保留。可切换到新的工作副本查看。</p>}</>;
  return <>
    <div className="cloud-workspace">
      <button className="cloud-branch" disabled={disabled} onClick={() => void openModal('switch')} title={`${canvas.repository} / ${canvas.branch} · ${canvas.directory}`} aria-haspopup="dialog"><IconGitBranch size={15} /><span>{canvas.repository} / {canvas.branch}</span><IconChevronDown size={13} /></button>
      <span className="cloud-status" role="status">{disabled ? unconfirmed ? '待核对' : '处理中…' : readOnly ? temporaryEdits ? '临时编辑 · 不保存' : '只读' : canvas.state.dirty ? '有未提交设计' : '云端自动保存'}</span>
    </div>
    <div className="cloud-actions">
      <button title="复制画布链接" aria-label="复制画布链接" onClick={async () => { try { await navigator.clipboard.writeText(location.origin + canvas.url); setNotice('画布链接已复制。'); } catch { setError('复制失败，请复制浏览器地址栏中的链接。'); } }}><IconLink size={17} /></button>
      {!readOnly && <><button disabled={disabled} onClick={() => void run({ action: 'canvas.sync', id: canvas.id })} title="同步远端"><IconRefresh size={16} /><span>同步</span></button>
        <button className="cloud-publish" disabled={disabled} onClick={() => void openModal('publish')}><IconCloudUpload size={16} /><span>提交设计</span></button></>}
      {canvas.state.compareUrl && <a href={canvas.state.compareUrl} target="_blank" rel="noopener noreferrer">设计 PR <IconArrowUpRight size={13} /></a>}
    </div>
    {(error || canvas.state.conflict || notice) && !modal && <div className="cloud-feedback">{feedback}{notice && <p role="status">{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}><IconX size={14} /></button></p>}</div>}
    {modal && <CloudDialog title={modal === 'publish' ? '提交设计' : '分支与工作副本'} busy={busy || Boolean(pending)} close={() => setModal(undefined)}>
      {feedback}
      {modal === 'publish' ? <form onSubmit={event => { event.preventDefault(); void run({ action: 'canvas.publish', id: canvas.id, message }); }}>
        <p>将 {canvas.directory} 的改动提交到独立设计分支，再通过 PR 合入 {canvas.baseBranch ?? cloud.canvas.branch}。</p>
        <label>提交说明<input autoFocus required maxLength={240} value={message} disabled={disabled} onChange={event => setMessage(event.target.value)} /></label>
        <footer><button type="button" disabled={busy || Boolean(pending)} onClick={() => setModal(undefined)}>取消</button><button className="cloud-primary" disabled={disabled || !message.trim()}>{disabled ? '正在提交…' : '确认提交到设计分支'}</button></footer>
      </form> : <>
        <p>每个分支使用独立工作副本，未提交设计会留在原副本。</p>
        {loading ? <p role="status">正在读取工作副本…</p> : <div className="cloud-worktree-list">{items.map(item => <button key={item.id} disabled={disabled || !item.ready || item.id === canvas.id} onClick={() => void switchTo(item)}><strong>{item.title}{item.id === canvas.id ? ' · 当前' : ''}</strong><small>{item.repository} / {item.branch} · {item.directory}{item.state.dirty ? ' · 有未提交设计' : ''}</small></button>)}</div>}
        {!readOnly && <form className="cloud-create" onSubmit={event => { event.preventDefault(); void run({ action: 'canvas.create', ...draft }); }}><h3>从分支新建工作副本</h3>
          <label>名称<input required maxLength={120} value={draft.title} disabled={disabled} onChange={event => setDraft(old => ({ ...old, title: event.target.value }))} /></label>
          <label>仓库<select required value={draft.repository} disabled={disabled} onChange={event => setDraft(old => ({ ...old, repository: event.target.value, branch: '', directory: '' }))}><option value="">选择仓库</option>{repositories.map(item => <option key={item.id}>{item.id}</option>)}</select></label>
          <label>来源分支<select required value={draft.branch} disabled={disabled || !draft.repository} onChange={event => setDraft(old => ({ ...old, branch: event.target.value, directory: '' }))}><option value="">选择分支</option>{branches.map(item => <option key={item.name}>{item.name}</option>)}</select></label>
          <label>画布目录<select required value={draft.directory} disabled={disabled || !directories.length} onChange={event => setDraft(old => ({ ...old, directory: event.target.value }))}><option value="">选择 design 目录</option>{directories.map(item => <option key={item}>{item}</option>)}</select></label>
          <footer><a href={cloud.libraryUrl} target="_blank" rel="noopener noreferrer">全部画布 ↗</a><button className="cloud-primary" disabled={disabled || !draft.title.trim() || !draft.directory}>{disabled ? '正在创建…' : '创建并打开'}</button></footer>
        </form>}
      </>}
    </CloudDialog>}
  </>;
}
