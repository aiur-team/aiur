---
name: aiur-bash
description: Write small Bash commands for Aiur V1 host operations, local verification or tmux integration. Use only for scripts in scope.
---

# Bash

Use Bash when the work is a short sequence of trusted commands. Let TypeScript own reusable policy and state. Pass identifiers as arguments. Never parse structured responses with text patterns.

- Check tool availability and the exit code of each critical operation. Quote expansions, use arrays for arguments and use `--` where supported. Never evaluate text from issues, PRs or configuration.
- Give temporary files a private directory. Clean up only what this invocation created. Avoid printing credentials or enabling tracing over private values.
- Run `bash -n path/to/script.sh` and, if available, `shellcheck path/to/script.sh`. Exercise the actual script on disposable input with a failing command and a path containing spaces. Verify the resulting files, output and status. A syntax check alone cannot do this.

[Shell style](https://github.com/google/styleguide/blob/c0dac57f2c52b7ddd228d5ffdf4040436f4d8880/shellguide.md) · [ShellCheck](https://github.com/koalaman/shellcheck/blob/d41442190ed339cf4b10d13fd3adf65e87c94bd1/README.md)
