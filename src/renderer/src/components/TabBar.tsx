import { Button, Tooltip } from '@heroui/react'
import { Clipboard, FolderGit2, FolderOpen, Monitor, Moon, Plus, Sun, X } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { ContextMenu, type MenuItem, type MenuState } from './ContextMenu'
import { AppLogo } from './Home'

const I = 'size-4'
let menuId = 1

export interface TabInfo {
  path: string
  name: string
  head?: string | null
  changes?: number
}

interface Props {
  tabs: TabInfo[]
  active: string | null
  projectCount: number
  onSelect: (path: string | null) => void
  onClose: (path: string) => void
  onCloseOthers: (path: string) => void
  onCloseAll: () => void
  onNew: () => void
  onReorder: (from: number, to: number) => void
  theme: string
  onCycleTheme: () => void
}

/** Display names: folder name, or parent/folder when two open repos share a name. */
export function tabNames(paths: string[]): Map<string, string> {
  const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p
  const counts = new Map<string, number>()
  for (const p of paths) counts.set(base(p), (counts.get(base(p)) ?? 0) + 1)
  return new Map(
    paths.map((p) => {
      const parts = p.split('/').filter(Boolean)
      return [p, (counts.get(base(p)) ?? 0) > 1 && parts.length > 1 ? parts.slice(-2).join('/') : base(p)]
    })
  )
}

export function TabBar({ tabs, active, projectCount, onSelect, onClose, onCloseOthers, onCloseAll, onNew, onReorder, theme, onCycleTheme }: Props) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)

  const tabMenu = (e: MouseEvent, t: TabInfo) => {
    e.preventDefault()
    const items: MenuItem[] = [
      { header: t.name },
      { label: 'Close', action: () => onClose(t.path), icon: <X className={I} /> },
      { label: 'Close other tabs', action: () => onCloseOthers(t.path), disabled: tabs.length < 2, icon: <X className={I} /> },
      { label: 'Close all tabs', action: () => onCloseAll(), icon: <X className={I} /> },
      { separator: true },
      { label: 'Copy path', action: () => window.api.copy(t.path), icon: <Clipboard className={I} /> },
      { label: 'Show in file manager', action: () => window.api.openPath(t.path), icon: <FolderOpen className={I} /> }
    ]
    setMenu({ x: e.clientX, y: e.clientY, items, id: menuId++ })
  }

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor

  return (
    <div className="flex h-11 flex-none items-center gap-1 px-2 pt-1">
      <Tooltip delay={500}>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Projects"
          onPress={() => onSelect(null)}
          className={`h-8 min-w-0 flex-none gap-2 rounded-lg px-2.5 text-[13px] font-semibold ${
            active === null ? 'bg-surface text-foreground shadow-surface' : 'text-muted'
          }`}
        >
          <AppLogo className="size-5" />
          <span>Projects</span>
          <span className="rounded-full bg-default px-1.5 text-[11px] leading-[18px] font-medium text-muted">{projectCount}</span>
        </Button>
        <Tooltip.Content>Projects (Ctrl+T)</Tooltip.Content>
      </Tooltip>

      {tabs.length > 0 && <div className="mx-0.5 h-5 w-px flex-none bg-separator" />}

      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t, i) => {
          const isActive = t.path === active
          return (
            <div
              key={t.path}
              role="tab"
              aria-selected={isActive}
              draggable
              title={`${t.path}${t.head ? `\nBranch: ${t.head}` : ''}${t.changes ? `\n${t.changes} uncommitted change(s)` : ''}`}
              onClick={() => onSelect(t.path)}
              onContextMenu={(e) => tabMenu(e, t)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  onClose(t.path)
                }
              }}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onDragStart={(e) => {
                setDragFrom(i)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                const r = e.currentTarget.getBoundingClientRect()
                setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragFrom !== null && dropAt !== null) onReorder(dragFrom, dropAt > dragFrom ? dropAt - 1 : dropAt)
                setDragFrom(null)
                setDropAt(null)
              }}
              onDragEnd={() => {
                setDragFrom(null)
                setDropAt(null)
              }}
              className={`group relative flex h-8 max-w-56 min-w-28 flex-none cursor-default items-center gap-2 rounded-lg pr-1.5 pl-2.5 text-[13px] transition-colors ${
                isActive ? 'bg-surface font-medium text-foreground shadow-surface' : 'text-muted hover:bg-default/60 hover:text-foreground'
              } ${dragFrom === i ? 'opacity-50' : ''} ${dropAt === i && dragFrom !== null && dragFrom !== i ? 'tab-drop-before' : ''}`}
            >
              <FolderGit2 className={`size-4 flex-none ${isActive ? 'text-accent' : ''}`} />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {!!t.changes && <span className="size-1.5 flex-none rounded-full bg-warning" aria-label="Uncommitted changes" />}
              <button
                type="button"
                aria-label={`Close ${t.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(t.path)
                }}
                className={`flex size-5 flex-none items-center justify-center rounded-md hover:bg-default ${
                  isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-70 hover:opacity-100'
                }`}
              >
                <X className="size-3.5" />
              </button>
            </div>
          )
        })}
        <Tooltip delay={500}>
          <Button variant="ghost" size="sm" isIconOnly aria-label="New tab" onPress={onNew} className="size-8 min-w-8 flex-none rounded-lg text-muted">
            <Plus className="size-4" />
          </Button>
          <Tooltip.Content>Projects: open another repository (Ctrl+T)</Tooltip.Content>
        </Tooltip>
      </div>

      <Tooltip delay={500}>
        <Button variant="ghost" size="sm" isIconOnly aria-label="Change theme" onPress={onCycleTheme} className="size-8 min-w-8 flex-none rounded-lg text-muted">
          <ThemeIcon className="size-4" />
        </Button>
        <Tooltip.Content>Theme: {theme} (click to change)</Tooltip.Content>
      </Tooltip>

      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}
