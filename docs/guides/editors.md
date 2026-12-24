# Editors

Pivot has three editor profiles. Press **Ctrl+Shift+P**, search for **Editor profile**, and pick one.

![The editor profile picker](../media/editor-profile.png)

| Profile | Choose it if | Status |
| --- | --- | --- |
| **Pivot · bundled LazyVim** | You know Vim or want to learn it, or you need completion and diagnostics | Stable. The default. |
| **Personal · installed Neovim configuration** | You already have a Neovim setup you like | Stable, but depends on your configuration |
| **Visual Editor (Prototype)** | You want to click and type | Experimental |

Save your files before switching. LazyVim closes when you switch editors, change projects, or close Pivot, and **Pivot doesn't warn you about unsaved LazyVim changes**. If you lose some, open the same file again: Neovim usually keeps a recovery copy and offers to restore it. Press **r** to recover.

## Visual editor

![The visual editor with an unsaved change](../media/visual-editor.png)

| Keys | Action |
| --- | --- |
| **Ctrl+S** | Save |
| **Ctrl+Z**, **Ctrl+Y** | Undo, redo |
| **Ctrl+F** | Find and replace in this file |
| **Tab**, **Shift+Tab** | Indent, unindent |

It highlights Python, JavaScript, TypeScript, and JSON, and offers basic completion in Python.

Know its limits before you rely on it:

- One file is open at a time. Opening another asks you to discard unsaved changes.
- No language server, so no diagnostics, go to definition, or project-wide rename.
- Files must be UTF-8 text up to 256 KiB, with consistent line endings.

If another program changes the file while you're editing, Pivot refuses to save over it. Copy your changes, choose **Reload**, and apply them again.

## LazyVim

LazyVim is a ready-made setup for Neovim, a keyboard-driven editor. Pivot's copy is separate from any Neovim configuration you already have.

### The first five minutes

Vim has modes. In **Normal** mode, keys are commands. In **Insert** mode, keys type text. The bottom-left corner shows which one you're in.

1. Press **i** to enter Insert mode, and type.
2. Press **Esc** to go back to Normal mode.
3. Type `:w` and press **Enter** to save.

If anything odd happens, press **Esc** a couple of times, then **u** to undo.

### Everyday keys

Press these in Normal mode. `Space f f` means press the three keys one after another.

| Keys | Action |
| --- | --- |
| `i`, `a`, `o` | Insert before the cursor, after it, or on a new line below |
| `w`, `b`, `0`, `$` | Move by word, or to the start or end of the line |
| `gg`, `G` | First or last line |
| `u`, `Ctrl+r` | Undo, redo |
| `v`, `V`, then `y` or `d` | Select text or whole lines, then copy or cut |
| `p` | Paste |
| `dd`, `yy` | Cut or copy the current line |
| `/`, then `n` or `N` | Search this file, then next or previous match |

### Files and navigation

| Keys | Action |
| --- | --- |
| `Space` | Show the available shortcuts |
| `Space f f` | Find a file by name |
| `Space s g` | Search text across the project (needs ripgrep) |
| `Shift+h`, `Shift+l` | Previous or next open file |
| `Space b b`, `Space b d` | Switch to the last file, or close this one |
| `Ctrl+o`, `Ctrl+i` | Jump back or forward |

### Code

These need a language server.

| Keys | Action |
| --- | --- |
| `gd`, `gr`, `K` | Go to definition, find references, show documentation |
| `Space c r`, `Space c a` | Rename a symbol, show code actions |
| `Space c f` | Format the file, if a formatter is installed |

**Focus LazyVim fullscreen** in the command palette gives the editor the whole workspace. For everything else, see the [full LazyVim keymaps](https://www.lazyvim.org/keymaps).

### Completion and diagnostics

Pivot doesn't install language servers. Install the one you need, make sure its command is on your `PATH`, and restart Pivot.

| Language | Command Pivot looks for |
| --- | --- |
| Python | `pyright-langserver` |
| C and C++ | `clangd` |
| Lua | `lua-language-server` |

Type `:LspInfo` in LazyVim to see what's connected.

- **Python:** if Pyright underlines `import mujoco` even though the script runs, it's looking at a different Python. For a project with its own `.venv`, add a `pyrightconfig.json` containing `{ "venvPath": ".", "venv": ".venv" }`.
- **C and C++:** clangd needs a `compile_commands.json` to know your compiler flags and include paths.

Pivot turns off LazyVim's Mason installer and its search-and-replace plugin, and updates plugins only with new Pivot releases. If you want a setup you control, use the Personal profile.

## Your own Neovim

The Personal profile starts the Neovim on your `PATH` with your normal configuration. On Windows, Pivot prefers its bundled Neovim program. Set `PIVOT_NVIM` to the full path of another `nvim.exe` to choose yours.

Your plugins run with your account's permissions, as they do outside Pivot.
