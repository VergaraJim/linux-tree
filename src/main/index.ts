import { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu, powerMonitor } from 'electron'
import { spawn } from 'child_process'
import { join, dirname, resolve } from 'path'
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'fs'
import { askpassEnv, startAskpass, stopAskpass, tmpDir } from './askpass'
import { migrateLegacySettings } from './migrate-settings'

export interface GitResult {
  ok: boolean
  code: number
  stdout: string
  stderr: string
}

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

function loadSettings(): unknown {
  try {
    return JSON.parse(readFileSync(settingsFile(), 'utf8'))
  } catch {
    return { recent: [] }
  }
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0c0c0f',
    title: 'Linux Tree',
    icon: join(__dirname, '../../app-icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.on('focus', () => win.webContents.send('window:focus'))

  // No application menu: its default accelerators would close the window on
  // Ctrl+W and reload the app on Ctrl+R, which the UI uses for tabs/refresh.
  // Keep DevTools and zoom shortcuts explicitly.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return
    const ctrl = input.control || input.meta
    const key = input.key.toLowerCase()
    const wc = win.webContents
    if (input.key === 'F12' || (ctrl && input.shift && key === 'i')) wc.toggleDevTools()
    else if (ctrl && (key === '=' || key === '+')) wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 4))
    else if (ctrl && key === '-') wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3))
    else if (ctrl && key === '0') wc.setZoomLevel(0)
    else return
    e.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// Git is run with an argument array (no shell). `detached` puts git in its own
// session without a controlling terminal, so ssh can never block on a hidden prompt.
// SSH prompts (passphrase, unknown host) are routed to an in-app dialog via SSH_ASKPASS.
interface RunOpts {
  input?: string
  env?: Record<string, string>
}

ipcMain.handle('git:run', (_e, cwd: string, args: string[], opts: RunOpts = {}): Promise<GitResult> => {
  return new Promise((resolve) => {
    const child = spawn('git', args, {
      cwd,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...askpassEnv(), ...(opts.env ?? {}) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(opts.input ?? '')
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (d: Buffer) => out.push(d))
    child.stderr.on('data', (d: Buffer) => err.push(d))
    child.on('error', (e) => resolve({ ok: false, code: -1, stdout: '', stderr: e.message }))
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? -1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8')
      })
    })
  })
})

interface PickOpts {
  title?: string
  buttonLabel?: string
  defaultPath?: string
}
ipcMain.handle('repo:pick', async (e, opts: PickOpts = {}) => {
  const o: Electron.OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'], ...opts }
  const win = BrowserWindow.fromWebContents(e.sender)
  const res = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o)
  return res.canceled ? null : res.filePaths[0]
})
ipcMain.handle('app:home', () => app.getPath('home'))
// Create a folder for a new repository. An existing empty folder is accepted.
// Returns an error message, or null on success.
ipcMain.handle('fs:mkdir', (_e, p: string): string | null => {
  try {
    if (existsSync(p)) {
      if (!statSync(p).isDirectory()) return 'A file with that name already exists.'
      if (readdirSync(p).length) return "A folder with that name already exists and isn't empty."
      return null
    }
    mkdirSync(p)
    return null
  } catch (err) {
    return (err as Error).message
  }
})
ipcMain.handle('settings:get', () => loadSettings())
ipcMain.handle('settings:set', (_e, s: unknown) => {
  mkdirSync(dirname(settingsFile()), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify(s, null, 2))
})
ipcMain.handle('shell:open', (_e, p: string) => shell.openPath(p))
// Write a temp file in the app's private 0700 dir (used for rebase todo / messages).
let tmpCounter = 0
ipcMain.handle('tmp:write', (_e, content: string) => {
  const p = join(tmpDir(), `tmp-${process.pid}-${++tmpCounter}`)
  writeFileSync(p, content, { mode: 0o600 })
  return p
})
ipcMain.handle('fs:exists', (_e, cwd: string, p: string) => existsSync(resolve(cwd, p)))
// File modification time in ms, or null when the file does not exist.
ipcMain.handle('fs:mtime', (_e, cwd: string, p: string): number | null => {
  try {
    return statSync(resolve(cwd, p)).mtimeMs
  } catch {
    return null
  }
})
// Append lines to a file (an ignore file), skipping lines already present exactly.
// Returns an error message, or null on success.
ipcMain.handle('fs:appendLines', (_e, cwd: string, file: string, lines: string[]): string | null => {
  try {
    const p = resolve(cwd, file)
    mkdirSync(dirname(p), { recursive: true })
    let content = existsSync(p) ? readFileSync(p, 'utf8') : ''
    const present = new Set(content.split('\n').map((l) => l.replace(/\r$/, '')))
    const added = lines.filter((l) => l && !present.has(l))
    if (!added.length) return null
    if (content && !content.endsWith('\n')) content += '\n'
    writeFileSync(p, content + added.join('\n') + '\n')
    return null
  } catch (err) {
    return (err as Error).message
  }
})
ipcMain.handle('clipboard:write', (_e, t: string) => clipboard.writeText(t))

// One instance per user: launching again (dock, app grid, terminal) focuses the
// open window instead of starting a second copy of the whole app.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return createWindow()
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })

  app.whenReady().then(() => {
    migrateLegacySettings({
      settingsPath: settingsFile(),
      homeDir: app.getPath('home'),
      sandboxed: !!process.env.FLATPAK_ID
    })
    Menu.setApplicationMenu(null)
    startAskpass()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })

    // Power-off / reboot: logind warns us first (Electron holds a delay lock while
    // this listener exists), so quit cleanly before systemd kills our processes.
    // Otherwise the GPU child dies first, Chromium aborts ("GPU process isn't
    // usable. Goodbye.") and Ubuntu shows a crash report on the next login.
    // Electron 33 bug: if 'shutdown' is the first powerMonitor listener it never
    // takes the lock (its newListener hook is installed one event too late), so
    // attach a no-op listener first.
    powerMonitor.on('resume', () => {})
    powerMonitor.on('shutdown', (e?: Electron.Event) => {
      e?.preventDefault()
      app.quit()
    })
  })

  // Logout or `kill`: systemd sends SIGTERM to every process in our scope at once,
  // so exit right away rather than racing the dying GPU process with a slow quit.
  process.on('SIGTERM', () => {
    stopAskpass()
    app.exit(0)
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
