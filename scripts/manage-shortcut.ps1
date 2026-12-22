param(
  [ValidateSet('install', 'remove')]
  [string]$Action = 'install',
  [string]$ShortcutName = 'NovaX',
  [string]$AppUserModelId = 'com.novax.terminal'
)

$ErrorActionPreference = 'Stop'

$startMenuPrograms = [Environment]::GetFolderPath('Programs')
if (-not $startMenuPrograms) {
  throw 'Could not resolve the current user Start Menu Programs folder.'
}

$shortcutPath = Join-Path $startMenuPrograms "$ShortcutName.lnk"

if ($Action -eq 'remove') {
  if (Test-Path -LiteralPath $shortcutPath) {
    Remove-Item -LiteralPath $shortcutPath -Force
    Write-Output "Removed Start Menu shortcut: $shortcutPath"
  } else {
    Write-Output "Start Menu shortcut does not exist: $shortcutPath"
  }
  exit 0
}

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electronExe = Join-Path $projectRoot 'node_modules\electron\dist\electron.exe'

if (-not (Test-Path -LiteralPath $electronExe)) {
  Write-Error "Electron executable not found at '$electronExe'. Run 'npm install' first."
  exit 1
}

$iconCandidates = @(
  (Join-Path $projectRoot 'build\icon.ico'),
  (Join-Path $projectRoot 'src\icon.ico')
)
$iconPath = $iconCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (-not (Test-Path -LiteralPath $startMenuPrograms)) {
  New-Item -ItemType Directory -Path $startMenuPrograms -Force | Out-Null
}

$shell = New-Object -ComObject WScript.Shell
try {
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $electronExe
  $shortcut.Arguments = "`"$projectRoot`""
  $shortcut.WorkingDirectory = $projectRoot
  $shortcut.Description = 'NovaX - Terminal, SSH, Telnet, and SFTP Client'
  $shortcut.WindowStyle = 1
  if ($iconPath) {
    $shortcut.IconLocation = "$iconPath,0"
  }
  $shortcut.Save()
} finally {
  if ($shortcut) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($shortcut) }
  if ($shell) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($shell) }
}

if (-not ('NovaXShortcutHelper' -as [type])) {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class NovaXShortcutHelper
{
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct PropertyKey
    {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct PropVariant
    {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(2)] public ushort wReserved1;
        [FieldOffset(4)] public ushort wReserved2;
        [FieldOffset(6)] public ushort wReserved3;
        [FieldOffset(8)] public IntPtr pointerValue;
        [FieldOffset(16)] public IntPtr padding;
    }

    [ComImport]
    [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PropertyKey pkey);
        int GetValue(ref PropertyKey key, out PropVariant pv);
        int SetValue(ref PropertyKey key, ref PropVariant pv);
        int Commit();
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHGetPropertyStoreFromParsingName(
        string pszPath,
        IntPtr pbc,
        int flags,
        ref Guid iid,
        out IPropertyStore propertyStore);

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PropVariant pvar);

    private const int GPS_READWRITE = 2;
    private const ushort VT_LPWSTR = 31;

    public static void SetAppUserModelId(string shortcutPath, string appId)
    {
        Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
        IPropertyStore store;
        int hr = SHGetPropertyStoreFromParsingName(shortcutPath, IntPtr.Zero, GPS_READWRITE, ref iid, out store);
        if (hr != 0 || store == null)
        {
            Marshal.ThrowExceptionForHR(hr);
        }

        PropVariant pv = new PropVariant();
        try
        {
            PropertyKey key = new PropertyKey
            {
                fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),
                pid = 5
            };
            pv.vt = VT_LPWSTR;
            pv.pointerValue = Marshal.StringToCoTaskMemUni(appId);

            hr = store.SetValue(ref key, ref pv);
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);

            hr = store.Commit();
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
        }
        finally
        {
            PropVariantClear(ref pv);
            Marshal.ReleaseComObject(store);
        }
    }
}
"@
}

[NovaXShortcutHelper]::SetAppUserModelId($shortcutPath, $AppUserModelId)

Write-Output "Installed Start Menu shortcut: $shortcutPath"
Write-Output "  Target: $electronExe `"$projectRoot`""
Write-Output "  AppUserModelID: $AppUserModelId"
