// The programs that run command lines. KentOS searches an image for them, and a command that starts one needs the
// privilege "shell".
export const shells = ["sh", "bash", "ash", "dash", "zsh", "ksh", "mksh", "csh", "tcsh", "fish", "pwsh", "busybox", "toybox"];

export const isShell = (program) => shells.includes(program.replace(/\/+$/, "").split("/").at(-1));
