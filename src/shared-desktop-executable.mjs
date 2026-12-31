import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {win32} from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const packagedCore = /[\\/]WindowsApps[\\/]OpenAI\.Codex_[^\\/]+__2p2nqsd0c76g0[\\/]app[\\/]resources[\\/]codex\.exe$/i;

export async function resolveSharedDesktopExecutable(original) {
  if (process.platform !== 'win32' || !packagedCore.test(original)) return original;
  const current = await installedWindowsDesktopExecutable();
  if (current) return current;
  if (existsSync(original)) return original;
  throw new Error('未找到当前 Windows Codex 的可执行文件，请检查桌面应用是否已安装。');
}

export async function installedWindowsDesktopExecutable() {
  if (process.platform !== 'win32') return null;
  // App updates retire the versioned install directory. Only follow the same
  // registered desktop package and keep custom CLI paths explicit.
  const script = "Get-AppxPackage -Name 'OpenAI.Codex' | Where-Object PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation";
  try {
    const {stdout} = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {windowsHide:true, timeout:8000});
    const current = win32.join(stdout.trim(), 'app', 'resources', 'codex.exe');
    if (packagedCore.test(current) && win32.isAbsolute(current) && existsSync(current)) return current;
  } catch (error) {
    throw new Error('无法查询当前 Windows Codex 安装，请检查桌面应用是否已安装。', {cause:error});
  }
  return null;
}
