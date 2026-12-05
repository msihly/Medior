import path from "path";
import { execFile } from "child_process";
import { checkFileExists } from "trabecula/utils/server";
import { promisify } from "util";
import { getConfig } from "medior/utils/server";
import { getComfyUrl, getIsComfyLocal } from "medior/utils/server/comfy";

const execFileAsync = promisify(execFile);

/** Win32_ProcessStartup's CREATE_BREAKAWAY_FROM_JOB (16777216), Create_Unicode_Environment (1024), and Create_New_Console (16). */
const CREATE_FLAGS = 16777216 + 1024 + 16;

/** How long ComfyUI's port may take to free up once ComfyUI is stopped. */
const PORT_RELEASE_TIMEOUT_S = 30;

const POWERSHELL_PATH = path.join(
  process.env.SystemRoot,
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);

/** A value as a PowerShell single-quoted string, which PowerShell takes literally. */
const toPowerShellLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;

/**
 * Stops whatever listens on ComfyUI's port on this computer, closing the start script's console window with it when ComfyUI runs under the script, then runs the script again.
 * Windows runs the script through WMI with the job breakaway flag, so ComfyUI keeps running after Medior closes, in its own console window, with the user's temp folders in place of Medior's instance one.
 */
export const restartComfy = async () => {
  const scriptPath = getConfig()
    .comfy.startScript.trim()
    .replace(/^"(.*)"$/, "$1");
  if (!scriptPath) throw new Error("Choose ComfyUI's start script in Settings first.");
  if (!(await checkFileExists(scriptPath)))
    throw new Error(`ComfyUI's start script isn't at ${scriptPath}.`);

  if (!getIsComfyLocal())
    throw new Error("ComfyUI's address isn't this computer, so Medior can't restart it.");
  const url = new URL(getComfyUrl());
  const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);

  const script = `$ErrorActionPreference = 'Stop'

try {
  $port = ${port}
  $script = ${toPowerShellLiteral(scriptPath)}

  # ComfyUI's console window closes with it when ComfyUI runs under the start script's cmd.exe.
  $owners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 4 })

  foreach ($owner in $owners) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $owner"
    $parent = if ($process) { Get-CimInstance Win32_Process -Filter "ProcessId = $($process.ParentProcessId)" }
    $isScriptWindow = $parent -and $parent.Name -eq 'cmd.exe' -and $parent.CommandLine -and $parent.CommandLine.IndexOf($script, [StringComparison]::OrdinalIgnoreCase) -ge 0
    $target = if ($isScriptWindow) { $parent.ProcessId } else { $owner }

    taskkill.exe /PID $target /T /F | Out-Null
  }

  $deadline = (Get-Date).AddSeconds(${PORT_RELEASE_TIMEOUT_S})

  while (@(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue).Count -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 250
  }

  if (@(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue).Count) {
    throw "Port $port is still in use after stopping ComfyUI."
  }

  # The script gets Medior's environment with the user's temp folders, which Windows keeps per user, then per machine.
  $values = @{}
  foreach ($entry in Get-ChildItem Env:) { $values[$entry.Name] = $entry.Value }

  foreach ($name in 'TEMP', 'TMP') {
    $value = [Environment]::GetEnvironmentVariable($name, 'User')
    if (-not $value) { $value = [Environment]::GetEnvironmentVariable($name, 'Machine') }
    if ($value) { $values[$name] = [Environment]::ExpandEnvironmentVariables($value) }
  }

  $startup = New-CimInstance -CimClass (Get-CimClass -ClassName Win32_ProcessStartup -Namespace root/cimv2) -ClientOnly -Property @{
    CreateFlags = [uint32]${CREATE_FLAGS}
    EnvironmentVariables = [string[]]@($values.GetEnumerator() | ForEach-Object { $_.Key + '=' + $_.Value })
    ShowWindow = [uint16]1
  }

  $result = Invoke-CimMethod -ClassName Win32_Process -Namespace root/cimv2 -MethodName Create -Arguments @{
    CommandLine = 'cmd.exe /s /c ""' + $script + '""'
    CurrentDirectory = ${toPowerShellLiteral(path.dirname(scriptPath))}
    ProcessStartupInformation = $startup
  }

  if ($result.ReturnValue -ne 0) {
    throw "Windows couldn't run the start script: Win32_Process.Create returned $($result.ReturnValue)."
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}`;

  try {
    await execFileAsync(
      POWERSHELL_PATH,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { timeout: (PORT_RELEASE_TIMEOUT_S + 30) * 1000, windowsHide: true },
    );
  } catch (error) {
    throw new Error(error.stderr?.trim() || error.message);
  }
};
