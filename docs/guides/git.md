# Git

Pivot covers the everyday Git steps: review, stage, commit, branch, and sync. Use a terminal for merges, rebases, stashes, and conflicts.

You need [Git](https://git-scm.com/downloads), and the open folder must be the top folder of the repository. In a subfolder, you can see changes but not commit them.

If you've never used Git on this computer, set your name and email in a terminal first:

```sh
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

## Review and commit

![Source control with a side-by-side comparison of a changed gain](../media/source-control.png)

1. Click the branch icon at the left edge to open **Source control**.
2. Click a file to compare the old and new versions.
3. Click **+** to stage the file, or **−** to unstage it.
4. Type a message and press **Ctrl+Enter**, or click **Commit**.

A commit includes everything that's staged, including files you staged in another program.

## Branch and sync

Click the branch name in the title bar to create or switch branches, fetch, pull, or push.

- Commit or stash your changes before you switch branches or pull. Pivot won't do either while the panel lists a modified, staged, or conflicted file. New files Git isn't tracking don't block them. If Git would overwrite one of those files, Pivot shows Git's message with the file names and leaves the file unchanged.
- Pull only fast-forwards. If your branch and the remote have both changed, Pivot shows Git's error, and you finish the job in a terminal.
- Push never forces.

## Sign in to GitHub

Pivot uses the credentials Git already has, and can't show a password prompt. If a private repository fails, sign in once from a terminal and try again.

With the [GitHub CLI](https://cli.github.com/) installed, run **GitHub · sign in** from the command palette. It opens a terminal and finishes in your browser. If Git still asks for a password afterwards, run `gh auth setup-git`.

## Clone

Run **Clone Git repository** and enter an HTTPS or SSH address. Don't put a password or token in the address. Pivot rejects those so they don't end up in your repository settings.

Clones and other network actions stop after two minutes. Use a terminal for very large repositories.
