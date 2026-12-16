$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'nsis-user-path.ps1'
$registrySubKey = 'Software\MatrixMedia\NsisPathTests\' + [Guid]::NewGuid().ToString('N')
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($registrySubKey)
if ($null -eq $key) { throw '无法创建隔离 PATH 测试注册表项' }
$installDir = Join-Path $env:TEMP "Matrix Media 矩阵（桌面）'s (test)"
$normalizedInstall = [System.IO.Path]::GetFullPath($installDir.Trim()).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)

function Read-PathState {
  $exists = $key.GetValueNames() -contains 'Path'
  $value = if ($exists) { $key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) } else { $null }
  $kind = if ($exists) { $key.GetValueKind('Path') } else { $null }
  return @{ Exists = $exists; Value = $value; Kind = $kind }
}

function Set-PathState($exists, $value, $kind) {
  if ($exists) {
    $key.SetValue('Path', $value, $kind)
  } elseif ($key.GetValueNames() -contains 'Path') {
    $key.DeleteValue('Path', $false)
  }
}

function Assert-PathState($expected, $actual, $label) {
  if ($expected.Exists -ne $actual.Exists -or $expected.Value -cne $actual.Value -or $expected.Kind -ne $actual.Kind) {
    throw "$label : PATH 存在性、值或注册表类型不符"
  }
}

function Invoke-PathAction([string]$action, [string]$directory = $installDir) {
  & $scriptPath $action $directory $registrySubKey
}

function Test-RoundTrip([string]$label, [bool]$exists, [string]$value, $kind) {
  Set-PathState $exists $value $kind
  $original = Read-PathState
  $expectedAdded = if ($exists) { $value + ';' + $normalizedInstall } else { $normalizedInstall }
  $expectedKind = if ($exists) { $kind } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }

  Invoke-PathAction add
  Assert-PathState @{ Exists = $true; Value = $expectedAdded; Kind = $expectedKind } (Read-PathState) "$label add"
  Invoke-PathAction add
  Assert-PathState @{ Exists = $true; Value = $expectedAdded; Kind = $expectedKind } (Read-PathState) "$label 重复 add"
  Invoke-PathAction remove
  Assert-PathState $original (Read-PathState) "$label remove"
  Invoke-PathAction remove
  Assert-PathState $original (Read-PathState) "$label 重复 remove"
}

try {
  Test-RoundTrip 'Path 不存在' $false $null $null
  Test-RoundTrip '空 REG_SZ' $true '' ([Microsoft.Win32.RegistryValueKind]::String)
  Test-RoundTrip '空 REG_EXPAND_SZ' $true '' ([Microsoft.Win32.RegistryValueKind]::ExpandString)
  Test-RoundTrip '纯空白 REG_SZ' $true '   ' ([Microsoft.Win32.RegistryValueKind]::String)
  Test-RoundTrip '普通 REG_SZ' $true 'C:\Tools;C:\Tools' ([Microsoft.Win32.RegistryValueKind]::String)
  Test-RoundTrip '含变量的 REG_EXPAND_SZ' $true '%TEMP%\MatrixMedia;C:\Common' ([Microsoft.Win32.RegistryValueKind]::ExpandString)

  # 用户预先存在多个目标项时，add 不扩增；remove 仍按应用目录清理契约移除所有匹配项。
  Set-PathState $true ($normalizedInstall + ';' + $normalizedInstall + ';C:\Other') ([Microsoft.Win32.RegistryValueKind]::String)
  Invoke-PathAction add
  Assert-PathState @{ Exists = $true; Value = $normalizedInstall + ';' + $normalizedInstall + ';C:\Other'; Kind = [Microsoft.Win32.RegistryValueKind]::String } (Read-PathState) '已有重复目标目录 add'
  Invoke-PathAction remove
  Assert-PathState @{ Exists = $true; Value = 'C:\Other'; Kind = [Microsoft.Win32.RegistryValueKind]::String } (Read-PathState) '已有重复目标目录 remove'

  # 模拟另一个进程在安装后追加 PATH 项，卸载只移除应用目录并保留后来追加的项。
  Set-PathState $false $null $null
  Invoke-PathAction add
  $key.SetValue('Path', $normalizedInstall + ';C:\Later Added Tool', [Microsoft.Win32.RegistryValueKind]::ExpandString)
  Invoke-PathAction remove
  Assert-PathState @{ Exists = $true; Value = 'C:\Later Added Tool'; Kind = [Microsoft.Win32.RegistryValueKind]::ExpandString } (Read-PathState) '保留后来追加的 PATH 项'

  # 盘符根目录必须保持反斜杠，不能被规范化为含义不同的相对路径 C:。
  $driveRoot = [System.IO.Path]::GetPathRoot($env:SystemRoot)
  Set-PathState $false $null $null
  Invoke-PathAction add $driveRoot
  Assert-PathState @{ Exists = $true; Value = $driveRoot; Kind = [Microsoft.Win32.RegistryValueKind]::ExpandString } (Read-PathState) '盘符根目录 add'
  Invoke-PathAction remove $driveRoot
  Assert-PathState @{ Exists = $false; Value = $null; Kind = $null } (Read-PathState) '盘符根目录 remove'

  # 分号目录必须在打开/创建注册表键前拒绝，Path 状态保持不变。
  Set-PathState $true 'C:\Keep;C:\Duplicate' ([Microsoft.Win32.RegistryValueKind]::String)
  $beforeSemicolon = Read-PathState
  $rejected = $false
  try {
    Invoke-PathAction add (Join-Path $env:TEMP 'MatrixMedia;Invalid')
  } catch {
    $rejected = $true
  }
  if (-not $rejected) { throw '含分号的安装目录未被拒绝' }
  Assert-PathState $beforeSemicolon (Read-PathState) '分号路径拒绝'

  # 非字符串注册表类型拒绝写回，不做字符串强制转换。
  $key.SetValue('Path', 42, [Microsoft.Win32.RegistryValueKind]::DWord)
  $beforeNonString = Read-PathState
  $rejected = $false
  try {
    Invoke-PathAction add
  } catch {
    $rejected = $true
  }
  if (-not $rejected) { throw '非字符串 Path 注册表值未被拒绝' }
  Assert-PathState $beforeNonString (Read-PathState) '非字符串注册表值拒绝'

  Write-Output 'test-nsis-user-path: 隔离注册表键、空值语义、重复项、特殊路径及并发追加场景全部通过'
} finally {
  $key.Close()
  [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($registrySubKey, $false)
}
