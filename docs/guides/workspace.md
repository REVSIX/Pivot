# Workspace and command palette

## Views

| View | Shortcut | Shows |
| --- | --- | --- |
| Code | **Ctrl+1** | Editor and terminal |
| Debug | **Ctrl+2** | Telemetry, variables, logs, serial |
| Simulation | **Ctrl+3** | The robot and its model details |
| Split | **Ctrl+4** | All of them |

A running program keeps going when you change views.

Drag the borders between panels to resize them. Double-click a panel's header to maximize it, and again to restore it. If the layout gets into a state you don't like, run **Restore default layout** from the command palette.

## Command palette

Press **Ctrl+Shift+P**, type part of a command, and press **Enter**. Use the arrow keys to move through the list and **Esc** to close it. You don't need the exact name: `exp mcap` finds **Export telemetry as MCAP**.

![The command palette filtered to simulation commands](../media/command-palette.png)

[Every command and shortcut](../reference/commands-and-shortcuts.md)

## Explorer

- Click a folder to expand it, or a file to open it.
- Right-click for **New File**, **New Folder**, **Rename**, **Move**, **Copy Relative Path**, **Reveal on Disk**, and **Delete**. Pressing **Shift+F10** opens the same menu.
- Drag a file or folder onto another folder to move it. Open editor buffers follow the file to its new location.
- **Find file in project** searches by name.

In the Simulation view, clicking a MuJoCo model loads it as a preview instead of opening it for editing.

**Delete is permanent.** It doesn't use the Recycle Bin. Pivot asks you to confirm, and it only deletes folders that are empty.

Some files are hidden: anything your `.gitignore` excludes, most names that start with a dot, and the folders `node_modules`, `dist`, `build`, `target`, and `__pycache__`. They're still on disk, and you can reach them from a terminal.

## More than one project

Each Pivot window has one project open. On Windows, start Pivot again from the Start menu, or **Shift**-click its taskbar icon, to open a second window. Each window has its own project, terminals, and settings. Closing one stops only its own programs.

A new window starts in the first window's folder until you choose another.
