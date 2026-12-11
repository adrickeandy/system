# HoloCore — Holographic PC Manager

> **Status: complete.** Everything in this specification is implemented, except the items listed under "Intentionally not included". Where the code differs from the spec text, this status section wins.

## Quick start

**Install once:**
1. **Node.js 20 or newer** (LTS) from https://nodejs.org. It includes `npm`.
2. **Git** from https://git-scm.com (to push to GitHub).
3. Optional, for fuller data: **smartmontools** (SMART disk health), **lm-sensors** (Linux temperatures and fans), the **NVIDIA driver** (GPU stats), `wpctl` or `pactl` (Linux volume), `brightnessctl` (Linux brightness), `ufw` (Linux firewall rules).

```bash
npm install          # downloads Electron, Three.js, Vite, systeminformation, electron-updater
npm run dev          # opens the app with hot reload
npm test             # 26 automated tests
npm run smoke        # Linux only (needs xvfb): launches the real app, drives the UI, saves screenshots
npm run dist         # builds an installer for your current OS into dist/
```

**Build for all three systems with GitHub Actions:** create a repository, push this folder, then `git tag v1.0.0 && git push --tags`. The workflow attaches Windows (`.exe` installer and portable), Linux (`.AppImage`, `.deb`) and macOS (`.dmg`, `.zip`) builds to a GitHub Release. Add `"repository": "github:YOUR_NAME/YOUR_REPO"` to `package.json` if electron-builder says it cannot detect the repository.

## Implementation status

| Area | State |
|---|---|
| Window, tray, close-to-mini, single instance, global hotkeys | Done |
| Floating mini window (3 layouts, opacity, corner, click-through, right-click menu) | Done |
| Run at startup (Windows/macOS login item, Linux autostart file, start-minimised, delay) | Done |
| Data worker: fast / medium / slow tiers, demand-based polling, selectable update interval, snapshots, cancellable scans | Done |
| 4 live 3D models, per-level camera zoom, hotspots, dock, breadcrumb, global search, pause | Done |
| Zoom tree: every subsystem in section 3, up to level 6 (folder map as deep as the folders go) | Done |
| **Saved history** (1-minute series kept 1-365 days, persisted to disk) with **zoomable timelines** (1 min to 30 days) for CPU, memory, swap, network, disk I/O, temperature | Done |
| Per-process disk I/O (Linux, Windows), swapped-out processes (Linux), fan list (Linux), service dependencies and log lines (Linux, Windows) | Done |
| Startup items: list and enable/disable (Linux, Windows current-user, macOS user LaunchAgents) | Done |
| Control mode: kill, suspend, resume, priority, power, power plan, DNS flush, Wi-Fi, eject, cleanup, trash, services, drop caches, startup toggle, volume, brightness, block IP, experimental fan control; confirmations, typed confirm for high risk, action log, undo, auto-lock, editable protected-process list | Done |
| Firewall: status, rules list, block/unblock an address | Done (Windows, Linux) |
| Alerts: CPU, memory, swap, disk, temperature, battery, process hog, new listening port, SMART warning, memory-leak suspect; editable thresholds and cooldown; OS notifications on/off | Done |
| SMART: health, attribute table, per-attribute history | Done |
| Wi-Fi channel-congestion chart, reverse DNS (opt-in), JSON report export with privacy redaction | Done |
| Settings: units (°C/°F, SI/IEC), plain 2D mode, privacy mode, all of the above, clear saved data | Done |
| Auto-update from GitHub Releases (`electron-updater`) and a manual "check for updates" button | Done (installed builds only) |
| Code signing and notarization wiring (automatic when secrets are present) | Done |
| GitHub Actions workflow for Windows / Linux / macOS | Done |

### Intentionally not included
Per-process **network bandwidth** (no reliable cross-platform source), overclocking or voltage control, remote monitoring of other machines, antivirus features, and languages other than English.

### What has been tested
- **26 automated tests** pass: navigation-tree walk (every screen builds, up to level 8), action validation including injection attempts, alert engine, history store, worker (live data, snapshots, folder scan, duplicate finder), startup-toggle file edit, treemap.
- The **real Electron app** (both the development build and the packaged `linux-unpacked` build) was launched on Linux under a virtual display and driven through: opening models, drilling to level 4, timeline zoom, per-process disk I/O, fans, plain mode on/off, settings, and the floating mini window. No console errors.
- **Not tested here:** Windows and macOS, real desktop behaviour of the tray and global hotkeys, anything needing administrator approval (UAC / pkexec / macOS prompt), PowerShell helper scripts (volume, startup toggle), and the GitHub Actions run itself. These are written carefully but unverified, so check them on your first build.

### Code signing and notarization (optional)
Add these repository secrets (Settings, Secrets and variables, Actions). Without them the build is unsigned and Windows SmartScreen / macOS Gatekeeper will warn on first launch.

| Secret | Used for |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Windows code-signing certificate (`.pfx`, base64 or URL) and its password |
| `CSC_LINK`, `CSC_KEY_PASSWORD` | macOS "Developer ID Application" certificate (`.p12`) and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | macOS notarization (enabled automatically when `APPLE_ID` and `APPLE_TEAM_ID` are set) |

macOS auto-update only works for signed and notarized builds.

---

## 1. Goals and non-goals

### Goals
1. Show **everything useful** about the PC: processes, CPU, GPU, memory, disks, SMART health, temperatures, network, Wi-Fi, startup items, services, battery, hardware identity.
2. Present it as a **holographic 3D interface** with **4 starting models** and **up to 6 zoom levels** from category to item.
3. Provide an optional **Control mode** to modify system settings safely.
4. **Run at startup**, and **minimise to a small always-on-top floating window**.
5. Build installers for **Windows, Linux and macOS** automatically with **GitHub Actions**.
6. Work **fully offline**. Nothing is sent anywhere.

### Non-goals (v1)
- Overclocking, voltage control, or fan-curve control (hardware-specific, risky; maybe experimental later).
- Per-process **network bandwidth** (needs packet capture / kernel hooks; not reliable cross-platform).
- Remote monitoring of other machines.
- Antivirus or malware detection.
- Mobile or web versions.

---

## 2. Interaction model

### 2.1 Zoom levels

| Level | Name | What you see | Example |
|---|---|---|---|
| **0** | Models | 4 rotating holograms + dock | Storage model |
| **1** | Subsystems | The model explodes into labelled parts | Physical Disks, Volumes, Largest Files … |
| **2** | Items | A list/ring of every item in that subsystem | Disk 0, Disk 1, USB drive |
| **3** | Item interface | A full live interface for one item | Disk 0: speed graphs, partition map, health |
| **4** | Item detail | A section inside that item | SMART attributes table, one process's threads |
| **5** | Leaf | One single row/entity with full history | One SMART attribute; one connection; a folder inside the folder map (repeats deeper for each folder level) |

Not every path goes to level 5. Some branches stop at 3 or 4 when there is nothing deeper.

### 2.2 Controls

| Action | Mouse | Touch | Keyboard |
|---|---|---|---|
| Rotate model (level 0) | Drag | Drag | Arrow keys |
| Open part / zoom in | Click glowing hotspot | Tap | Enter |
| Go back one level | Back button, right-click, double-click empty space | Back button, two-finger tap | Esc or Backspace |
| Jump to level 0 | Click breadcrumb root | — | Home |
| Pick model | Click | Tap | 1, 2, 3, 4 |
| Global search | Search box | — | `/` or Ctrl/Cmd+K |
| Mini window | Mini button, tray icon | — | Ctrl/Cmd+Alt+M (configurable) |
| Pause live updates | Pause button | — | Space |
| Freeze/unfreeze rotation | Click | — | R |

- A **breadcrumb** shows the full path, e.g. `PC › STORAGE › Physical Disks › Samsung 970 › SMART › Reallocated Sectors`. Each crumb is clickable.
- **Global search** finds processes, disks, volumes, connections, services, startup items and settings by name, then **flies the camera** through the zoom path to the result.
- Hotspots are DOM markers projected from 3D positions, so they stay sharp and are accessible by keyboard (Tab/Shift+Tab).

### 2.3 Visual language
- Additive-blend wireframes, glow, scanlines, flicker, orbiting rings, a projector base with a beam (the style of the earlier hologram prototypes).
- **Colour = health.** Green normal, amber warning, red critical. A theme option changes the base hue (cyan, green, amber, white) but keeps health colours.
- Every model is **driven by live data**:
  - Processor: each core glows with its load; the die heat-shimmers with temperature.
  - Memory: chips fill with usage; leaking processes make chips pulse.
  - Storage: platters/NAND spin with I/O; the arm moves with read/write activity.
  - Network: globe arcs animate with traffic; antennas pulse with Wi-Fi signal.
- Accessibility: a **Reduce motion** option and a **Plain mode** (2D lists with the same tree) for people who prefer no 3D.

---

## 3. The four models and their zoom trees

Data sources are given as `si.*` = the [`systeminformation`](https://www.npmjs.com/package/systeminformation) library, or as "OS tool" where a native command is needed. Items marked ⚠ have platform limits (see §10).

### 3.1 MODEL 1 — PROCESSOR (compute)

A CPU die with a grid of cores, a GPU chip beside it, and heat-sink fins.

| L1 Subsystem | L2 Items | L3 Item interface | L4 / L5 detail |
|---|---|---|---|
| **Cores & Threads** | One per logical core | Live load graph, frequency graph, temperature, per-core history (`si.currentLoad`, `si.cpuCurrentSpeed`, `si.cpuTemperature` ⚠) | CPU info card: brand, model, base/max speed, sockets, physical/logical cores, L1/L2/L3 cache, virtualisation flags (`si.cpu`, `si.cpuCache`, `si.cpuFlags`) |
| **Processes** | Every running process (sortable, filterable, groupable by app) | Process page: CPU & memory history, PID, parent, user, state, priority, start time, path, command line (`si.processes`) | **L4**: Threads ⚠, Network connections (from `si.networkConnections` by PID), Open files ⚠, Loaded modules/libraries ⚠, Environment (hidden by default). **L5**: one thread, one connection, one file |
| **GPU** | Each GPU (`si.graphics`) | Live utilisation, VRAM, clocks, temperature, power ⚠ | **L4**: Displays attached (resolution, refresh rate, connection type); driver and VBIOS info |
| **Thermals & Fans** | Each sensor (CPU package, cores, GPU, drives, board) | Sensor history with threshold line (`si.cpuTemperature`, SMART temps, `sensors` on Linux ⚠) | **L4**: Fan list and RPM ⚠; threshold and alert settings per sensor |
| **Startup & Services** | Startup items; services/daemons | Item card: name, publisher/path, status, startup impact estimate, enabled/disabled (`si.services`, OS tools) | **L4**: Dependencies, last start time, recent log lines ⚠. Actions in Control mode |

### 3.2 MODEL 2 — MEMORY

A RAM stick with chips; a pagefile/swap block beneath.

| L1 Subsystem | L2 Items | L3 Item interface | L4 / L5 detail |
|---|---|---|---|
| **RAM Overview** | Used, Available, Cached, Buffers, Committed | Stacked usage graph and breakdown (`si.mem`) | **L4**: Timeline with zoomable history (1 min → 24 h) |
| **Memory Slots** | One per physical slot (populated or empty) | Slot card: size, type (DDR4/5), speed, voltage, manufacturer, part number (`si.memLayout`; Linux needs root for full detail ⚠) | **L4**: Serial number (hidden unless Privacy mode is off) |
| **Swap / Pagefile** | Each swap device or pagefile | Usage, history, location | **L4**: Which processes are swapped out most ⚠ |
| **Top Consumers** | Processes ranked by memory | Treemap of processes by memory | **L4**: Process memory detail (RSS, virtual, shared, private, growth/min) |
| **Leak Watch** | Processes whose memory only grows | Growth chart, rate per hour, flagged since | **L4**: Compare to baseline; "snapshot now" button |

### 3.3 MODEL 3 — STORAGE

A drive with platters, an actuator arm and a NAND chip bank; tiles representing volumes.

| L1 Subsystem | L2 Items | L3 Item interface | L4 / L5 detail |
|---|---|---|---|
| **Physical Disks** | Each disk (`si.diskLayout`): model, type (SSD / HDD / NVMe), size, interface | Read/write speed graphs, IOPS, queue, partition bar, health status (`si.disksIO`, `si.fsStats`) | **L4**: SMART table ⚠ (needs `smartmontools`): power-on hours, temperature, wear level, reallocated sectors, error counts. **L5**: one attribute with value, threshold and history |
| **Volumes** | Each partition/mount (`si.fsSize`, `si.blockDevices`) | Used/free ring, filesystem type, label, UUID, encryption flag, mount point | **L4: Folder Map**: treemap of folders by size. **L5: click any folder to zoom into it; repeats as deep as the folder tree goes** |
| **Largest Files** | Top N files per volume | Sortable table with path, size, modified date | **L4**: File properties; Control mode: move to trash, reveal in file manager |
| **Cleanup Candidates** | Temp files, caches, trash, logs, package caches | Sizes per category with an exact file preview | **L4**: Per-category file lists. Deleting needs Control mode and dry-run confirmation |
| **Duplicates (opt-in)** | Groups of identical files | Group list; wasted space total | **L4**: Group detail with paths. Hashing runs only when you start it |
| **Removable & USB** | Each USB/removable device (`si.usb`, `si.blockDevices`) | Capacity, vendor, serial (hidden), mount state | **L4**: Control mode: eject |
| **Per-process Disk I/O** ⚠ | Processes by read/write rate | Ranked live list | **L4**: Process page (shared with Processor model) |

### 3.4 MODEL 4 — NETWORK

A globe with arcs and an antenna array.

| L1 Subsystem | L2 Items | L3 Item interface | L4 / L5 detail |
|---|---|---|---|
| **Adapters** | Each interface (`si.networkInterfaces`) | Live up/down graphs, packets, errors, drops (`si.networkStats`) | **L4**: IPs (v4/v6), MAC (hidden by default), gateway, DNS servers, MTU, speed, duplex, DHCP |
| **Connections** | Every open connection (`si.networkConnections`) | Connection card: protocol, local/remote address, state, owning process | **L4**: Owning process page (jumps to Processor › Processes). **L5**: reverse DNS lookup (opt-in; sends a DNS query) |
| **Listening Ports** | Each listening port | Port card: protocol, bind address (`127.0.0.1` vs `0.0.0.0` flagged), owning process | **L4**: Process page; Control mode: stop the process |
| **Wi-Fi** | Current connection and nearby networks (`si.wifiConnections`, `si.wifiNetworks`) | Signal history, channel, band, security | **L4**: Channel congestion chart; BSSID (hidden by default) |
| **Latency & DNS** | Targets (default gateway; optional user-set host) | Ping history, jitter, packet loss (`si.inetLatency`) | **L4**: DNS servers, DNS resolve test |
| **Firewall** | Profiles/status | Read-only status of the OS firewall | **L4**: Rules list ⚠ (read-only in v1) |

### 3.5 Dock (system-wide, always visible)

| Dock icon | Contents |
|---|---|
| **System** | OS name, version, kernel, architecture, hostname, uptime, boot time, logged-in users; BIOS/UEFI and motherboard (`si.osInfo`, `si.bios`, `si.baseboard`, `si.system`, `si.users`) |
| **Power** | Battery % / time left / health / cycles, AC state, current power plan or profile (`si.battery`) |
| **Devices** | USB, Bluetooth, printers, audio devices, displays (`si.usb`, `si.bluetoothDevices`, `si.printer`, `si.audio`) |
| **Alerts** | Active and past alerts with timestamps |
| **Action Log** | Every Control-mode action with result (see §6) |
| **Settings** | All settings (see §9) |
| **Mini** | Switch to the floating window |

---

## 4. Widget library

Reusable pieces so every level is built from the same parts:

| Widget | Used for |
|---|---|
| Ring gauge | Single percentage (CPU, RAM, disk usage) |
| Live line graph (multi-series, zoomable) | Load, speed, temperature, traffic |
| Stacked area chart | Memory breakdown |
| Sortable, filterable, virtualised table | Processes, connections, files, SMART |
| Treemap | Folder sizes, memory by process |
| Partition bar | Disk layout |
| Key-value card | Hardware identity |
| Heat grid | Per-core load |
| Radar / signal meter | Wi-Fi |
| Timeline scrubber | Historical data |
| Confirmation dialog | Control mode actions |

Tables are virtualised so thousands of rows stay smooth.

---

## 5. Mini mode, tray and startup

### 5.1 Floating mini window
- Small **frameless, always-on-top, draggable** window (default about 220 × 110 px).
- Layouts: **Rings** (CPU, RAM, disk, network), **Ticker** (one line of numbers), **Graph** (sparklines).
- Options: opacity (30–100%), snap to a screen corner, remember position per monitor, **click-through** mode (mouse passes through to windows below; toggled with a global hotkey so you can always get it back).
- Hover shows a tooltip with exact values. Double-click expands to the full app. Right-click opens a menu (Open, Layout, Opacity, Click-through, Quit).
- The mini window uses a **lightweight 2D renderer, no WebGL**, to keep CPU/GPU use low.
- Closing the main window (the X) **shrinks to mini mode** instead of quitting (configurable).

### 5.2 System tray
Icon with a menu: **Open**, **Mini mode**, **Pause monitoring**, **Control mode on/off**, **Quit**. The tray icon shows a health colour.

### 5.3 Run at startup
Toggle in Settings. Options: **start minimised to mini window**, **start delay** (seconds).

| OS | Mechanism |
|---|---|
| Windows | `app.setLoginItemSettings` (registry Run key). Works with the installer build; unreliable for the *portable* `.exe` since its path changes |
| macOS | Login item via `app.setLoginItemSettings` |
| Linux | App writes `~/.config/autostart/holocore.desktop` pointing at the AppImage path (`$APPIMAGE`) or the installed binary |

### 5.4 Window-feature limits on Linux
Always-on-top, transparency and click-through depend on the desktop environment. They work on X11; on **Wayland** they can be limited, and **GNOME** needs an extension for tray icons. HoloCore detects this and tells you what is unavailable.

---

## 6. Control mode (modifying system settings)

### 6.1 Principles
1. **Off by default.** Enabled in Settings; a lock icon in the header shows the state. Optional auto-lock after N minutes.
2. **Only a fixed catalogue of actions.** The app never runs arbitrary commands.
3. **Every action** shows what will happen, what it needs (admin?), whether it can be undone, then asks to confirm. High-risk actions ask for typed confirmation.
4. **Dry-run first** for anything that deletes.
5. **Action log** (JSON lines) records time, action, arguments, result and exit code. You can view and export it.
6. **Undo** is offered where it is technically possible.
7. **Protected processes** (e.g. `System`, `csrss`, `lsass`, `init`, `systemd`, `launchd`, `kernel_task`) cannot be killed from the UI.

### 6.2 Elevation (administrator rights)
The app does **not** run as administrator all the time. When an action needs it, only that action is elevated, through the OS's own prompt:

| OS | Prompt mechanism |
|---|---|
| Windows | UAC via a signed-in PowerShell helper script shipped inside the app (`Start-Process -Verb RunAs`) |
| Linux | `pkexec` with a fixed helper script (an optional polkit policy gives a nicer dialog) |
| macOS | `osascript … with administrator privileges` |

All arguments are validated against strict patterns (e.g. PID = integer, service name = allow-listed characters) and passed as **argument arrays, never through a shell string**, so odd process or file names cannot inject commands.

### 6.3 Action catalogue

Legend: **Admin** = needs elevation · **Undo** = reversible · Risk: L low, M medium, H high.

| Area | Action | Windows | Linux | macOS | Admin | Undo | Risk |
|---|---|---|---|---|---|---|---|
| Process | Terminate (graceful, then force) | `taskkill` | `SIGTERM`/`SIGKILL` | `SIGTERM`/`SIGKILL` | Only for other users' processes | No | M |
| Process | Suspend / resume | PowerShell `NtSuspendProcess` | `SIGSTOP`/`SIGCONT` | `SIGSTOP`/`SIGCONT` | No (own) | Yes | L |
| Process | Change priority | `os.setPriority` | `os.setPriority` (raising needs root) | same | Raising only | Yes | L |
| Service | Start / stop | PowerShell `Start/Stop-Service` | `systemctl` | `launchctl` | Yes | Yes | M |
| Service | Enable / disable at boot | `Set-Service` | `systemctl enable/disable` | `launchctl` | Yes | Yes | M |
| Startup | Enable / disable item | Registry `StartupApproved` + Startup folder + logon tasks | `~/.config/autostart` (`Hidden=true`), user units | LaunchAgents / login items | No (user items) | Yes | L |
| Power | Shutdown, restart, sleep, hibernate, lock | `shutdown`, PowerShell | `systemctl` | `shutdown`, `pmset`, `osascript` | Usually no | No | M |
| Power | Power plan / profile | `powercfg /setactive` | `powerprofilesctl` or governor | `pmset` (limited) | Sometimes | Yes | L |
| Disk | Clean temp / cache / trash | Delete in `%TEMP%`, Recycle Bin | `/tmp` (own files), `~/.cache`, journal vacuum, package cache | `~/Library/Caches`, Trash | System caches only | No (trash when possible) | M |
| Disk | Eject / unmount | PowerShell | `udisksctl` | `diskutil eject` | No | Re-plug | L |
| Memory | Drop caches (Linux) | — | `echo 3 > /proc/sys/vm/drop_caches` | — | Yes | No | L |
| Network | Flush DNS | `ipconfig /flushdns` | `resolvectl flush-caches` | `dscacheutil`, `mDNSResponder` | Windows/macOS yes | No | L |
| Network | Turn Wi-Fi / adapter on or off | `netsh interface` | `nmcli` | `networksetup` | Yes | Yes | M |
| Network | Set DNS servers | `netsh` | `nmcli` | `networksetup` | Yes | Yes (stores old value) | M |
| Display | Volume | PowerShell / helper | `wpctl` / `pactl` | `osascript` | No | Yes | L |
| Display | Brightness (laptops) | WMI | `brightnessctl` | needs helper CLI | Sometimes | Yes | L |
| Firewall | View status / rules | `netsh advfirewall` | `ufw` / `nft` (read) | `socketfilterfw` | Read: sometimes | — | — |

Experimental (off by default, later phase): fan control on hardware that exposes it; firewall block rules.

---

## 7. Architecture

```
┌──────────────────────── Electron app ────────────────────────┐
│ Main process (Node)                                           │
│  • windows: main, mini        • tray       • global hotkeys   │
│  • IPC router + validation    • settings store                │
│  • action executor (+ elevation helpers)                      │
│        ▲ IPC (allow-listed)                ▲ messages         │
│ ┌──────┴────────────┐              ┌────────┴───────────────┐  │
│ │ Renderer: main    │              │ Data worker (utility   │  │
│ │ React + Three.js  │              │ process / worker)      │  │
│ │ models, widgets   │              │ polls systeminformation│  │
│ └───────────────────┘              │ folder scanner         │  │
│ ┌───────────────────┐              │ history ring buffers   │  │
│ │ Renderer: mini    │              │ alert engine           │  │
│ │ canvas 2D, no GL  │              └────────────────────────┘  │
│ └───────────────────┘                                          │
└───────────────────────────────────────────────────────────────┘
```

### 7.1 Tech stack
| Layer | Choice |
|---|---|
| Shell | Electron, Node 20+ |
| UI | Plain JavaScript (ES modules), no framework |
| 3D | `three` (bundled locally — works fully offline) |
| Bundler | Vite |
| System data | `systeminformation` (pure JavaScript, no native modules, so CI builds stay simple) |
| Packaging | `electron-builder` |
| Tests | Vitest (unit), Playwright for Electron (smoke, optional) |
| Lint | ESLint + Prettier |

### 7.2 Why a separate data worker
Some queries are slow (the process list on Windows can take hundreds of milliseconds; folder scans take seconds to minutes). They run in a **utility process**, so the UI and the main process never freeze. Scans are cancellable and report progress.

### 7.3 Polling tiers

| Tier | Interval | Metrics |
|---|---|---|
| Fast | 1 s | CPU load, per-core load/frequency, memory, network rates, disk I/O |
| Medium | 3–5 s | Process list, connections, temperatures, battery, GPU utilisation |
| Slow | 30–60 s | Volumes/usage, Wi-Fi connection, services |
| On demand | When opened | Disk layout, memory slots, SMART, OS/BIOS info, Wi-Fi scan, folder scan, duplicates |

Polling **slows down** when the window is hidden (5 s) and when only the mini window is visible (2 s, fast metrics only). Only the data for the **currently visible level** is polled at full speed.

### 7.4 History and storage
- In memory: ring buffers, 1 s resolution for the last hour per metric.
- On disk (optional, default on): down-sampled to 1-minute and 5-minute points in the app's data folder, kept 30 days. Plain JSON-lines files, no database, no native dependency.
- The Action Log and settings live in the same folder. A **Clear all data** button wipes it.

### 7.5 Alert engine (defaults, all editable)

| Rule | Default |
|---|---|
| CPU load | > 90% for 30 s |
| Memory | > 90% |
| Swap | > 80% |
| Disk usage | > 90% |
| CPU temperature | > 85 °C |
| Battery | < 15% and not charging |
| SMART status | Anything other than OK |
| New listening port | Any new port bound to `0.0.0.0` |
| Memory leak suspect | Steady growth over 30 min |
| Process CPU hog | > 50% of a core for 2 min |

Delivery: in-app alert list, OS notification, mini-window flash, tray colour. Each rule has a cooldown and a mute option.

### 7.6 IPC (renderer ⇄ main), allow-listed

| Channel | Direction | Purpose |
|---|---|---|
| `sys:subscribe` / `sys:unsubscribe` | invoke | Start/stop a data topic |
| `sys:snapshot` | invoke | One-off query (e.g. SMART) |
| `sys:tick` | event | Live data push |
| `sys:history` | invoke | Metric history for a range |
| `scan:folder` / `scan:cancel` | invoke | Folder size scan |
| `scan:progress` | event | Scan progress |
| `action:list` / `action:run` / `action:undo` | invoke | Control mode |
| `alert:fired` | event | New alert |
| `settings:get` / `settings:set` | invoke | Settings |
| `win:mini` / `win:clickthrough` | invoke | Window modes |

### 7.7 Planned folder layout
```
holocore/
├─ package.json
├─ electron-builder.yml
├─ .github/workflows/build.yml
├─ electron/
│  ├─ main.js            # windows, tray, hotkeys, lifecycle
│  ├─ preload.js         # contextBridge, channel allow-list
│  ├─ ipc.js             # handlers + payload validation
│  ├─ settings.js
│  ├─ actions/           # action catalogue + executor + elevation
│  └─ worker/            # data worker: pollers, scanner, history, alerts
├─ renderer/
│  ├─ index.html         # main window
│  ├─ mini.html          # mini window
│  └─ src/
│     ├─ models/         # 4 Three.js models + hotspot definitions
│     ├─ tree/           # navigation tree (levels 0–5) as data
│     ├─ widgets/        # gauges, graphs, tables, treemap …
│     ├─ views/          # level views
│     └─ store/
├─ resources/
│  ├─ helpers/           # fixed elevation helper scripts per OS
│  └─ icons/
└─ tests/
```
The navigation tree is **data-driven**: one definition per node (title, level, data topic, widget, children, actions). Adding a new item means adding a node, not new screen code.

---

## 8. Security and privacy

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`. The renderer talks to the system only through the allow-listed preload bridge.
- Strict Content-Security-Policy; **no remote content**; navigation and new windows are denied.
- **No network server** and no telemetry. The only optional network actions are ones you trigger (latency ping target, reverse DNS lookup).
- IPC payloads are validated against schemas; unknown channels are rejected.
- Control-mode commands: fixed catalogue, argument arrays, strict argument validation, no shell strings.
- **Privacy mode** (on by default) hides serial numbers, MAC addresses, BSSIDs, process command lines/environment, and redacts them in exports.
- Single-instance lock so a second launch just opens the existing window.
- Auto-update downloads signed releases from your GitHub Releases page (installed builds only; can be switched off in Settings).

---

## 9. Settings

| Group | Settings |
|---|---|
| General | Theme hue, reduce motion, plain (2D) mode, units (°C/°F, bytes SI/IEC), language (English first) |
| Startup | Run at login, start minimised, start delay |
| Window | Close button behaviour, mini layout, opacity, snap corner, click-through hotkey |
| Data | Poll intervals, history retention, clear data |
| Alerts | Per-rule thresholds, notifications, cooldown, mute |
| Control | Enable Control mode, auto-lock timer, typed-confirmation for high risk, protected-process list |
| Privacy | Privacy mode, allow DNS lookups, ping target |

---

## 10. Platform support matrix

✔ works · ◐ partial / needs extra tool or admin · ✖ not available

| Feature | Windows | Linux | macOS |
|---|---|---|---|
| CPU load, frequency, memory, disks, network rates | ✔ | ✔ | ✔ |
| CPU temperature | ◐ (often needs admin / vendor driver) | ✔ (`lm-sensors`) | ◐ |
| Fan speeds | ✖ | ◐ (`lm-sensors`) | ✖ |
| GPU load, VRAM | ◐ (NVIDIA best) | ◐ (NVIDIA best; AMD/Intel via sysfs) | ◐ |
| SMART disk health | ◐ | ◐ (`smartmontools`, root) | ◐ (`smartmontools`) |
| Memory slot details | ✔ | ◐ (root) | ◐ |
| Process threads / open files / modules | ◐ | ✔ | ◐ |
| Per-process disk I/O | ◐ | ✔ | ✖ |
| Per-process network bandwidth | ✖ | ✖ | ✖ |
| Services control | ✔ | ✔ | ◐ |
| Startup item control | ✔ | ✔ | ◐ |
| Mini window always-on-top | ✔ | ◐ (Wayland limits) | ✔ |
| Click-through mini window | ✔ | ◐ | ✔ |
| Tray icon | ✔ | ◐ (GNOME needs extension) | ✔ |
| Run at login | ✔ | ✔ (autostart file) | ✔ |

The app **detects** missing tools (e.g. `smartctl`) and shows a clear "not available: install X" message instead of empty panels.

---

## 11. Performance targets

| Scenario | Target |
|---|---|
| Idle full window, hologram animating | < 8% of one CPU core; rendering capped at 30 fps when you are not interacting, 60 fps while dragging |
| Window minimised or hidden | 3D rendering paused; polling slowed |
| Mini window | < 1.5% CPU, < 150 MB memory, no WebGL |
| Full window memory | < 350 MB |
| Process table | 2,000+ rows scrolling smoothly (virtualised) |
| Folder scan | Streams results; never blocks the UI; cancellable |

---

## 12. Build, CI and release

### 12.1 Outputs
| OS | Artifacts |
|---|---|
| Windows | NSIS installer `.exe` and a portable `.exe` |
| Linux | `.AppImage` and `.deb` |
| macOS | `.dmg` (x64 and arm64) |

### 12.2 GitHub Actions workflow (planned `.github/workflows/build.yml`)
```yaml
name: Build
on:
  push:
    tags: ['v*']
  workflow_dispatch:

jobs:
  build:
    strategy:
      fail-fast: false
      matrix:
        os: [windows-latest, ubuntu-latest, macos-latest]
    runs-on: ${{ matrix.os }}
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm test --if-present
      - run: npm run build
      - name: Package
        run: npx electron-builder --publish ${{ startsWith(github.ref, 'refs/tags/v') && 'always' || 'never' }}
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - uses: actions/upload-artifact@v4
        with:
          name: holocore-${{ matrix.os }}
          path: |
            dist/*.exe
            dist/*.AppImage
            dist/*.deb
            dist/*.dmg
          if-no-files-found: ignore
```

### 12.3 electron-builder config (planned `electron-builder.yml`)
```yaml
appId: com.holocore.app
productName: HoloCore
directories:
  output: dist
files:
  - electron/**
  - renderer/dist/**
  - package.json
extraResources:
  - from: resources/helpers
    to: helpers
win:
  target: [nsis, portable]
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
linux:
  target: [AppImage, deb]
  category: Utility
mac:
  target:
    - target: dmg
      arch: [x64, arm64]
  category: public.app-category.utilities
```

### 12.4 Releasing
1. Update the version in `package.json`.
2. `git tag v0.1.0 && git push --tags`.
3. The workflow builds on all three systems and attaches the installers to a GitHub Release.

### 12.5 Code signing
Without paid certificates: Windows shows a **SmartScreen** warning ("More info → Run anyway"); macOS blocks the first launch (**right-click → Open**, or allow it in System Settings → Privacy & Security). Linux has no equivalent warning. Signing and notarisation can be added later with certificate secrets in the repository.

### 12.6 Runtime dependencies on the user's PC
| Tool | Needed for | Where |
|---|---|---|
| `smartmontools` | SMART disk health | Linux, macOS, and Windows if you want full detail |
| `lm-sensors` | Temperatures and fans | Linux |
| `nvidia-smi` (driver) | NVIDIA GPU stats | All |
| `brightnessctl`, `nmcli`, `udisksctl`, `pkexec` | Control-mode actions | Linux |

---

## 13. Development

```bash
git clone <your-repo> holocore && cd holocore
npm ci
npm run dev          # Vite + Electron with hot reload
npm run build        # production renderer bundle
npm run dist         # local installer for your current OS
npm test             # unit tests
```

### 13.1 Testing strategy
- **Unit tests:** data transforms, alert rules, ring-buffer/history logic, treemap layout, action argument validation (including injection attempts), navigation-tree integrity (every node reachable, every data topic exists).
- **Mocked data tests:** the data worker is fed recorded `systeminformation` output so tests do not depend on real hardware.
- **Smoke test (optional, Linux CI with a virtual display):** launch the app, open each model, descend to level 3, return.
- **Manual QA checklist per OS** before each release: startup toggle, mini window (all layouts, click-through, hotkey), each Control action with confirm/cancel/undo, elevation prompt, SMART missing-tool message.
- Limitation: automated tests cannot judge how the hologram **looks and feels**; that needs a human running the build.

---

## 14. Roadmap

| Phase | Deliverables | Done when |
|---|---|---|
| **1. Foundation** | Electron shell, tray, mini window, startup toggle, data worker with fast/medium tiers, 4 models with hotspots, levels 0–2, navigation tree engine, breadcrumb, GitHub Actions build for all 3 OS | You can install a build from GitHub, see live data on all 4 models, reach level 2, use mini mode and run-at-login |
| **2. Deep drill-down** | Levels 3–5 for all four models: process pages, disk/SMART, folder map, memory slots, Wi-Fi, connections; history graphs; global search | Every path in §3 works, with missing-tool messages where needed |
| **3. Control mode** | Action catalogue, executor, elevation helpers, confirmations, dry-run, action log, undo | Every action in §6.3 works on your OS with confirm, log and undo where listed |
| **4. Polish** | Alert engine and notifications, history on disk, settings screen, reduce-motion / plain mode, performance tuning, icons, docs | Meets the performance targets in §11 |
| **Later (optional)** | Auto-update, signing, fan control (experimental), firewall rules, more languages | — |

---

## 15. Decisions needed *(open questions)*

1. **Which operating system is your main PC?** This sets which sensors and actions get tested first. All three are planned, but the first build will be verified against the one you use.
2. **App name:** "HoloCore" is a placeholder.
3. **Language and style:** plain JavaScript + React is planned to match your current skills. TypeScript is possible if you prefer.
4. **Control mode in the first release?** Planned for Phase 3; it could move earlier if you want it first.
5. **Admin helper approach on Windows:** per-action UAC prompts (planned) vs. an optional always-elevated "service mode". Per-action is safer and is the default plan.
6. **Licence** for the repository (MIT is typical).

---

## 16. Licence
To be decided (see §15).
