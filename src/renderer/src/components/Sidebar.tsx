import { SearchField } from '@heroui/react'
import { Archive, ChevronRight, Cloud, Folder, GitBranch, Plus, Tag } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { classify, FLOW_DEFAULTS, type FlowConfig } from '../lib/gitflow'
import type { Branch, RepoState, Stash } from '../lib/types'

export type View = 'status' | 'history'

interface TreeNode {
  name: string
  key: string
  folders: Map<string, TreeNode>
  leaves: Branch[]
}

/** Folder tree of branch names. `strip` drops a leading prefix (e.g. "origin/") before splitting. */
function buildTree(branches: Branch[], keyPrefix: string, strip = 0): TreeNode {
  const root: TreeNode = { name: '', key: keyPrefix, folders: new Map(), leaves: [] }
  for (const b of branches) {
    const parts = b.name.slice(strip).split('/')
    let node = root
    for (const part of parts.slice(0, -1)) {
      let next = node.folders.get(part)
      if (!next) {
        next = { name: part, key: `${node.key}/${part}`, folders: new Map(), leaves: [] }
        node.folders.set(part, next)
      }
      node = next
    }
    node.leaves.push(b)
  }
  return root
}

function loadCollapsed(key: string, fallback: string[] = []): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return new Set(fallback)
    return new Set(JSON.parse(raw))
  } catch {
    return new Set(fallback)
  }
}

const DEFAULT_COLLAPSED = ['section:tags', 'section:remotes']

interface Props {
  repoPath: string
  state: RepoState | null
  onBranchOpen: (b: Branch) => void
  onBranchMenu: (e: MouseEvent, b: Branch) => void
  onRefSelect: (ref: string) => void
  onTagMenu: (e: MouseEvent, tag: string) => void
  onStashOpen: (s: Stash) => void
  onStashMenu: (e: MouseEvent, s: Stash) => void
  onRemoteMenu: (e: MouseEvent, remote: string) => void
  onAddRemote: () => void
  onNewTag: () => void
  /** git-flow config, or null when the repository has no git-flow setup. */
  flow: FlowConfig | null
  /** Opens the “start feature” dialog. */
  onFlowStart: () => void
}

const ROW = 'list-row h-7 pr-2 text-[13px]'

export function Sidebar(p: Props) {
  const storageKey = `sidebarCollapsed:v2:${p.repoPath}`
  const [collapsed, setCollapsed] = useState<Set<string>>(() => loadCollapsed(storageKey, DEFAULT_COLLAPSED))
  const [filter, setFilter] = useState('')

  /** The commit-graph colour of a git-flow role branch, or null for an ordinary branch. */
  const roleColor = (name: string): string | null => {
    const cfg = p.flow ?? FLOW_DEFAULTS
    if (name === cfg.develop) return 'var(--lane-develop, #3ecf7f)'
    if (name === cfg.main || name === 'master') return 'var(--lane-main, #ff9f1c)'
    const kind = classify(name, cfg)?.type
    if (kind === 'release') return 'var(--lane-release, #4fa3ff)'
    if (kind === 'hotfix') return 'var(--lane-hotfix, #e5605a)'
    return null
  }

  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try {
        localStorage.setItem(storageKey, JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
      return next
    })
  }

  const s = p.state
  const local = s?.branches.filter((b) => !b.remote) ?? []
  // Remote-tracking branches grouped by remote (longest name wins, since remote names may contain "/").
  const remoteNames = s?.remotes ?? []
  const byRemote = new Map<string, Branch[]>(remoteNames.map((r) => [r, []]))
  for (const b of s?.branches ?? []) {
    if (!b.remote) continue
    const owner = remoteNames.filter((r) => b.name.startsWith(r + '/')).sort((x, y) => y.length - x.length)[0]
    if (owner) byRemote.get(owner)!.push(b)
  }

  // Filtering replaces the folder trees with flat lists of matching refs.
  const q = filter.trim().toLowerCase()
  const filtering = q.length > 0
  const matches = (name: string) => name.toLowerCase().includes(q)
  const byName = (a: Branch, b: Branch) => a.name.localeCompare(b.name)
  const matchedLocal = filtering ? local.filter((b) => matches(b.name)).sort(byName) : []
  const matchedRemotes = filtering
    ? remoteNames
        .map((r) => ({ remote: r, branches: (byRemote.get(r) ?? []).filter((b) => matches(b.name)).sort(byName) }))
        .filter((x) => x.branches.length > 0)
    : []
  const matchedRemoteCount = matchedRemotes.reduce((n, x) => n + x.branches.length, 0)
  const matchedTags = filtering ? (s?.tags ?? []).filter(matches).sort((a, b) => a.localeCompare(b)) : []
  // Enter checks out the first matching local branch, else the first matching remote branch.
  const target: Branch | undefined = matchedLocal[0] ?? matchedRemotes[0]?.branches[0]

  const branchRow = (b: Branch, label: string, depth: number, highlighted: boolean): ReactNode => {
    // Remote rows carry the remote prefix; the role is decided by the short name.
    const owner = b.remote
      ? remoteNames.filter((r) => b.name.startsWith(r + '/')).sort((x, y) => y.length - x.length)[0]
      : undefined
    const role = roleColor(owner ? b.name.slice(owner.length + 1) : b.name)
    const dot = role ?? 'var(--accent)'
    return (
      <div
        key={b.name}
        className={`${ROW} ${b.current ? 'font-semibold' : ''} ${highlighted ? 'selected' : ''}`}
        style={{ paddingLeft: 26 + depth * 14 }}
        title={b.name + (b.upstream ? ` → ${b.upstream}` : '')}
        onClick={() => p.onRefSelect(b.name)}
        onDoubleClick={() => p.onBranchOpen(b)}
        onContextMenu={(e) => p.onBranchMenu(e, b)}
      >
        {b.current ? (
          <span className="flex size-4 flex-none items-center justify-center">
            <span className="size-2 rounded-full" style={{ background: dot, boxShadow: `0 0 0 4px color-mix(in oklab, ${dot} 25%, transparent)` }} />
          </span>
        ) : role ? (
          <span className="flex size-4 flex-none items-center justify-center">
            <span className="size-2 rounded-full" style={{ background: role }} />
          </span>
        ) : (
          <GitBranch className="size-4 flex-none text-muted" />
        )}
        <span className="truncate">{label}</span>
        <TrackBadges b={b} />
      </div>
    )
  }

  // git-flow is set up but there is no flow branch to finish or continue.
  const hasFlowBranch = p.flow ? local.some((b) => classify(b.name, p.flow) !== null) : false
  const flowHint = p.flow && !filtering && !hasFlowBranch && (
    <div className="mx-1 mt-1 mb-1 rounded-lg border border-dashed border-separator px-2.5 py-2 text-xs text-muted">
      No feature, release or hotfix branch{' · '}
      <button type="button" className="text-accent hover:underline" onClick={p.onFlowStart}>
        Start feature…
      </button>
    </div>
  )

  const highlighted = (b: Branch) => target !== undefined && b.name === target.name

  const renderTree = (node: TreeNode, depth: number): ReactNode => {
    const folders = [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name))
    const leaves = [...node.leaves].sort(byName)
    return (
      <>
        {folders.map((f) => {
          const isOpen = !collapsed.has(f.key)
          return (
            <div key={f.key}>
              <div
                className={ROW}
                style={{ paddingLeft: 8 + depth * 14 }}
                onClick={() => toggle(f.key)}
              >
                <Chevron open={isOpen} />
                <Folder className="size-4 flex-none text-muted" />
                <span className="truncate">{f.name}</span>
              </div>
              {isOpen && renderTree(f, depth + 1)}
            </div>
          )
        })}
        {leaves.map((b) => branchRow(b, b.name.split('/').pop()!, depth, highlighted(b)))}
      </>
    )
  }

  const noMatches = <div className="truncate py-1 pr-2 text-xs text-muted" style={{ paddingLeft: 26 }}>No matches</div>

  return (
    <aside className="flex w-64 flex-none flex-col overflow-y-auto px-2 pt-1 pb-6">
      <SearchField
        aria-label="Filter branches and tags"
        variant="secondary"
        value={filter}
        onChange={setFilter}
        onSubmit={() => target && p.onBranchOpen(target)}
        className="mt-1"
      >
        <SearchField.Group className="h-8 min-h-8">
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Filter branches and tags…" spellCheck={false} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <Section
        collapsed={collapsed}
        toggle={toggle}
        id="branches"
        title="Branches"
        icon={<GitBranch className="size-3.5" />}
        count={filtering ? matchedLocal.length : local.length}
        forceOpen={filtering}
      >
        {filtering ? matchedLocal.map((b) => branchRow(b, b.name, 0, highlighted(b))) : renderTree(buildTree(local, 'local'), 0)}
        {filtering && !matchedLocal.length && noMatches}
        {flowHint}
      </Section>
      <Section
        collapsed={collapsed}
        toggle={toggle}
        id="tags"
        title="Tags"
        icon={<Tag className="size-3.5" />}
        count={filtering ? matchedTags.length : (s?.tags.length ?? 0)}
        summary={s?.tags[0]}
        forceOpen={filtering}
        action={{ label: 'New tag', icon: <Plus className="size-3.5" />, onPress: p.onNewTag }}
      >
        {filtering
          ? matchedTags.map((t) => (
              <div key={t} className={ROW} style={{ paddingLeft: 26 }} title={t} onClick={() => p.onRefSelect(t)} onContextMenu={(e) => p.onTagMenu(e, t)}>
                <Tag className="size-4 flex-none text-muted" />
                <span className="truncate">{t}</span>
              </div>
            ))
          : s?.tags.map((t) => (
              <div key={t} className={ROW} style={{ paddingLeft: 26 }} onClick={() => p.onRefSelect(t)} onContextMenu={(e) => p.onTagMenu(e, t)}>
                <Tag className="size-4 flex-none text-muted" />
                <span className="truncate">{t}</span>
              </div>
            ))}
        {filtering && !matchedTags.length && noMatches}
      </Section>
      <Section
        collapsed={collapsed}
        toggle={toggle}
        id="remotes"
        title="Remotes"
        icon={<Cloud className="size-3.5" />}
        count={filtering ? matchedRemoteCount : remoteNames.length}
        summary={remoteNames.length ? remoteNames.join(', ') : undefined}
        forceOpen={filtering}
        action={{ label: 'Add remote', icon: <Plus className="size-3.5" />, onPress: p.onAddRemote }}
      >
        {filtering ? (
          <>
            {matchedRemotes.map(({ remote: r, branches }) => (
              <div key={r}>
                <div
                  className={ROW}
                  style={{ paddingLeft: 8 }}
                  title={s?.remoteUrls[r] ? `${r}: ${s.remoteUrls[r]}` : r}
                  onContextMenu={(e) => p.onRemoteMenu(e, r)}
                >
                  <Cloud className="size-4 flex-none text-muted" />
                  <span className="truncate">{r}</span>
                </div>
                {branches.map((b) => branchRow(b, b.name, 0, highlighted(b)))}
              </div>
            ))}
            {!matchedRemotes.length && noMatches}
          </>
        ) : (
          <>
            {s && !remoteNames.length && (
              <div className={`${ROW} text-muted hover:text-foreground`} style={{ paddingLeft: 26 }} onClick={p.onAddRemote}>
                <Plus className="size-4 flex-none" />
                <span className="truncate">Add remote…</span>
              </div>
            )}
            {remoteNames.map((r) => {
              const key = `remote/${r}`
              const isOpen = !collapsed.has(key)
              const branches = byRemote.get(r) ?? []
              const url = s?.remoteUrls[r]
              return (
                <div key={r}>
                  <div className={ROW} style={{ paddingLeft: 8 }} title={url ? `${r}: ${url}` : r} onClick={() => toggle(key)} onContextMenu={(e) => p.onRemoteMenu(e, r)}>
                    <Chevron open={isOpen} />
                    <Cloud className="size-4 flex-none text-muted" />
                    <span className="truncate">{r}</span>
                  </div>
                  {isOpen &&
                    (branches.length ? (
                      renderTree(buildTree(branches, key, r.length + 1), 1)
                    ) : (
                      <div className="truncate py-1 pr-2 text-xs text-muted" style={{ paddingLeft: 40 }}>
                        No branches yet — push or fetch
                      </div>
                    ))}
                </div>
              )
            })}
          </>
        )}
      </Section>
      <Section collapsed={collapsed} toggle={toggle} id="stashes" title="Stashes" icon={<Archive className="size-3.5" />} count={s?.stashes.length ?? 0}>
        {s?.stashes.map((st) => (
          <div
            key={st.ref}
            className={ROW}
            style={{ paddingLeft: 26 }}
            title={`${st.ref}: ${st.message}`}
            onDoubleClick={() => p.onStashOpen(st)}
            onContextMenu={(e) => p.onStashMenu(e, st)}
          >
            <Archive className="size-4 flex-none text-muted" />
            <span className="truncate">{st.message}</span>
          </div>
        ))}
      </Section>
    </aside>
  )
}

function Chevron({ open }: { open: boolean }) {
  return <ChevronRight className={`size-3.5 flex-none text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
}

function Section(props: {
  collapsed: Set<string>
  toggle: (key: string) => void
  id: string
  title: string
  icon: ReactNode
  count?: number
  /** One-line preview shown in the header while the section is collapsed. */
  summary?: string
  /** Shown open regardless of the stored collapsed state (used while filtering). */
  forceOpen?: boolean
  /** Small button at the end of the header (shown on hover). */
  action?: { label: string; icon: ReactNode; onPress: () => void }
  children: ReactNode
}) {
  const isOpen = props.forceOpen || !props.collapsed.has('section:' + props.id)
  return (
    <div className="mt-3">
      <div
        className={`group flex h-7 items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wider text-muted uppercase hover:text-foreground ${props.forceOpen ? '' : 'cursor-default'}`}
        onClick={() => {
          if (!props.forceOpen) props.toggle('section:' + props.id)
        }}
      >
        <Chevron open={isOpen} />
        {props.icon}
        <span>{props.title}</span>
        {props.summary && !isOpen && (
          <span className="ml-1 min-w-0 truncate text-[11px] font-normal normal-case tracking-normal text-muted">{props.summary}</span>
        )}
        {props.action && (
          <button
            type="button"
            aria-label={props.action.label}
            title={props.action.label}
            className={`ml-auto flex size-5 items-center justify-center rounded-md text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100`}
            onClick={(e) => {
              e.stopPropagation()
              props.action!.onPress()
            }}
          >
            {props.action.icon}
          </button>
        )}
        {props.count !== undefined && <span className={`${props.action ? '' : 'ml-auto'} font-medium tabular-nums`}>{props.count}</span>}
      </div>
      {isOpen && <div className="mt-0.5">{props.children}</div>}
    </div>
  )
}

function TrackBadges({ b }: { b: Branch }) {
  if (!b.ahead && !b.behind && !b.gone) return null
  return (
    <span className="ml-auto flex flex-none gap-1 text-[11px] font-medium tabular-nums">
      {b.ahead > 0 && <span className="rounded bg-success-soft px-1 text-success-soft-foreground">↑{b.ahead}</span>}
      {b.behind > 0 && <span className="rounded bg-warning-soft px-1 text-warning-soft-foreground">↓{b.behind}</span>}
      {b.gone && <span className="rounded bg-danger-soft px-1 text-danger-soft-foreground">gone</span>}
    </span>
  )
}
