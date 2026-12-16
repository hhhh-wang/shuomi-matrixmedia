param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('add', 'remove')]
  [string]$Action,

  [Parameter(Mandatory = $true)]
  [string]$InstallDirectory,

  [ValidateScript({ $_ -eq 'Environment' -or $_ -match '^Software\\MatrixMedia\\NsisPathTests\\[0-9a-fA-F]{32}$' })]
  [string]$RegistrySubKey = 'Environment'
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($InstallDirectory)) {
  throw '安装目录不能为空'
}
if ($InstallDirectory.Contains(';')) {
  throw '安装目录不能包含分号，分号是 PATH 分隔符'
}

function Normalize-DirectoryPath([string]$Path) {
  $fullPath = [System.IO.Path]::GetFullPath($Path.Trim())
  $rootPath = [System.IO.Path]::GetPathRoot($fullPath)
  if (-not [string]::IsNullOrEmpty($rootPath) -and [string]::Equals($fullPath, $rootPath, [StringComparison]::OrdinalIgnoreCase)) {
    return $rootPath
  }
  return $fullPath.TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
}

$installPath = Normalize-DirectoryPath $InstallDirectory
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($RegistrySubKey, $true)
if ($null -eq $key -and $Action -eq 'add') {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($RegistrySubKey)
}
if ($null -eq $key) {
  return
}

try {
  $hasPathValue = $key.GetValueNames() -contains 'Path'
  if ($hasPathValue) {
    $kind = $key.GetValueKind('Path')
    if ($kind -notin @([Microsoft.Win32.RegistryValueKind]::String, [Microsoft.Win32.RegistryValueKind]::ExpandString)) {
      throw "Path 注册表值必须是 REG_SZ 或 REG_EXPAND_SZ，当前类型为 $kind"
    }
    $value = $key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($value -isnot [string]) {
      throw 'Path 注册表值不是字符串，拒绝修改'
    }
    $original = $value
  } else {
    $original = ''
    $kind = $null
  }

  # Path 不存在时使用零个分段；存在的空值和空白值必须保留为原始分段。
  $parts = if ($hasPathValue) { @($original.Split([char]59)) } else { @() }
  $kept = New-Object 'System.Collections.Generic.List[string]'
  $hasInstallPath = $false

  foreach ($part in $parts) {
    $sameInstall = $false
    if (-not [string]::IsNullOrWhiteSpace($part)) {
      try {
        $candidate = [Environment]::ExpandEnvironmentVariables($part.Trim())
        $candidate = Normalize-DirectoryPath $candidate
        $sameInstall = [string]::Equals($candidate, $installPath, [StringComparison]::OrdinalIgnoreCase)
      } catch {
        $sameInstall = $false
      }
    }

    if ($sameInstall) {
      $hasInstallPath = $true
      if ($Action -eq 'remove') { continue }
    }
    $kept.Add($part)
  }

  if ($Action -eq 'add' -and -not $hasInstallPath) { $kept.Add($installPath) }
  $updated = [string]::Join(';', $kept.ToArray())
  if (-not [string]::Equals($updated, $original, [StringComparison]::Ordinal)) {
    if ($Action -eq 'remove' -and $kept.Count -eq 0) {
      $key.DeleteValue('Path', $false)
    } else {
      if (-not $hasPathValue) { $kind = [Microsoft.Win32.RegistryValueKind]::ExpandString }
      $key.SetValue('Path', $updated, $kind)
    }
  }
} finally {
  $key.Close()
}
